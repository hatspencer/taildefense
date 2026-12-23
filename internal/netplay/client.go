package netplay

import (
	"bufio"
	"compress/flate"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net"
	"os"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"taildefense/internal/game"
	"taildefense/internal/plain"
	"taildefense/internal/tailnet"
)

// Msg is one message from the host, or the error that ended the connection (Type 0).
type Msg struct {
	Type    byte
	Payload []byte
	Err     error
}

// Welcome is what a host says when a player is let in.
type Welcome struct {
	Proto   int
	Version string
	You     uint8
	W, H    int
	Seed    uint64
	Diff    game.Difficulty
	Fog     bool // fog of war
	Mode    game.Mode
	// LastWave is the wave that ends the game with the evac, 0 for an endless game; PadX,
	// PadY the helipad's middle.
	LastWave   int
	PadX, PadY float32
	// Evac is how the evac is had: the pad's, or radioed for from the mast at MastX, MastY
	// (0, 0 on a pad game). Call is the radio's call deadline in seconds (0 on a pad game),
	// Inbound the Huey's flight in and Wait its wait on the pad, this game's.
	Evac                game.EvacMode
	MastX, MastY        float32
	Call, Inbound, Wait float32
	TauntCool           float32 // the seconds between a survivor's taunts in this game
	Terrain             []game.Tile
	Sites               []game.Site
	Rails               []game.RailLine // the railway, for the page to lay its track (expanse.go)
}

// DecodeWelcome reads a welcome payload.
func DecodeWelcome(p []byte) (Welcome, error) {
	d := &dec{b: p}
	// The version is the host's word and goes into a refusal td join prints: plain text only.
	w := Welcome{Proto: int(d.u8()), Version: plain.Line(d.str()), You: d.u8(), W: int(d.u16()), H: int(d.u16())}
	lo, hi := d.u32(), d.u32()
	w.Seed = uint64(hi)<<32 | uint64(lo)
	w.Diff = game.Difficulty(d.u8())
	w.Fog = d.u8() != 0
	w.Mode = game.Mode(d.u8())
	w.LastWave = int(d.u8())
	w.PadX, w.PadY = unq(d.u16()), unq(d.u16())
	w.Evac = game.EvacMode(d.u8())
	w.MastX, w.MastY = unq(d.u16()), unq(d.u16())
	w.Call, w.Inbound, w.Wait = float32(d.u16())/10, float32(d.u16())/10, float32(d.u16())/10
	w.TauntCool = float32(d.u8())
	t := d.bytes()
	if d.err != nil {
		return w, d.err
	}
	if len(t) != w.W*w.H {
		return w, fmt.Errorf("welcome: terrain is %d tiles, want %dx%d", len(t), w.W, w.H)
	}
	w.Terrain = make([]game.Tile, len(t))
	for i, v := range t {
		w.Terrain[i] = game.Tile(v)
	}
	n := int(d.uv())
	for i := 0; i < n && d.err == nil && i < 4096; i++ {
		s := game.Site{Kind: game.SiteKind(d.u8()), X: int16(d.u16()), Y: int16(d.u16()), W: d.u8(), H: d.u8()}
		s.SX, s.SY, s.Tier, s.Guard = unq(d.u16()), unq(d.u16()), d.u8(), d.u8()
		s.Yaw = float32(d.u8()) / 256 * 2 * math.Pi
		s.Ruin = game.RuinKind(d.u8())
		w.Sites = append(w.Sites, s)
	}
	n = int(d.uv())
	for i := 0; i < n && d.err == nil && i < 16; i++ {
		var l game.RailLine
		pair := func(cap int) [][2]float32 {
			var out [][2]float32
			m := int(d.uv())
			for j := 0; j < m && d.err == nil && j < cap; j++ {
				out = append(out, [2]float32{unq(d.u16()), unq(d.u16())})
			}
			return out
		}
		l.Pts, l.Torn = pair(4096), pair(64)
		for _, c := range pair(256) {
			l.Crossings = append(l.Crossings, game.RailCrossing{At: c[0], Width: c[1]})
		}
		w.Rails = append(w.Rails, l)
	}
	return w, d.err
}

// Client is a connection to a host.
type Client struct {
	conn net.Conn
	wmu  sync.Mutex // the TCP writer is shared by Send, Echo and the client's own messages
	bw   *bufio.Writer
	msgs chan Msg
	ev   chan event // from the TCP and UDP readers to dispatch, which owns what follows
	ctl  chan byte  // MsgUDPOK and MsgResync, for writeControl to send; see control
	done chan struct{}
	once sync.Once

	// The UDP path. Only dispatch touches these, but for udp, which Close closes too, and
	// the atomics, which the hello loop and Transport read: when the host offered UDP, when a
	// datagram last came from it and a frame last came as one (unix nanos, 0 for never), and
	// whether it ever answered a hello.
	udpVia      string
	mu          sync.Mutex
	closed      bool
	udp         *net.UDPConn
	udpOffered  atomic.Int64
	udpHeard    atomic.Int64
	udpFrameAt  atomic.Int64
	udpAnswered atomic.Bool
	token       uint64
	seqMode     bool // the host offered UDP, so frames are numbered on both paths
	flow        frameFlow
	parts       reassembler
	newest      uint32 // the newest unit seq received over UDP
	askedKey    time.Time
	resyncAt    atomic.Int64 // when Resync last asked (unix nanos), from the caller's goroutine
}

// event is a message read from TCP or a datagram from UDP.
type event struct {
	m  Msg
	dg *datagram
}

// RejectError is a host's refusal, worded by the host.
type RejectError struct{ Reason string }

func (e *RejectError) Error() string { return e.Reason }

// SameVersion is the rule for who plays together: a host and its players run the same td.
// Builds that agree on the protocol can still differ in the simulation, so the commit decides.
func SameVersion(host, player string) bool {
	return strings.EqualFold(strings.TrimSpace(host), strings.TrimSpace(player))
}

// versionRefusal is the refusal for a player whose td is not the host's.
func versionRefusal(host, player string) string {
	return fmt.Sprintf("host and players must run the same td: the host runs %s and you run %s; run td update on both machines, then join again", host, player)
}

// IsVersionMismatch reports whether err is a refusal because the two td versions differ.
func IsVersionMismatch(err error) bool {
	return err != nil && strings.Contains(err.Error(), "must run the same td")
}

// WithPort adds the default port to an address that has none.
func WithPort(addr string) string {
	if _, _, err := net.SplitHostPort(addr); err == nil {
		return addr
	}
	return net.JoinHostPort(strings.Trim(addr, "[]"), strconv.Itoa(DefaultPort))
}

func dial(ctx context.Context, addr string, h Hello) (*idleConn, *bufio.Reader, *bufio.Writer, error) {
	var d net.Dialer
	nc, err := d.DialContext(ctx, "tcp", WithPort(addr))
	if err != nil {
		return nil, nil, nil, err
	}
	if tc, ok := nc.(*net.TCPConn); ok {
		_ = tc.SetNoDelay(true)
	}
	c := &idleConn{Conn: nc}
	bw := bufio.NewWriter(c)
	b, _ := json.Marshal(h)
	if err := writeMsg(bw, MsgHello, b); err != nil {
		c.Close()
		return nil, nil, nil, err
	}
	if err := bw.Flush(); err != nil {
		c.Close()
		return nil, nil, nil, err
	}
	return c, bufio.NewReaderSize(flate.NewReader(bufio.NewReaderSize(c, 64<<10)), 64<<10), bw, nil
}

// Dial joins a game. It returns once the host has answered with a welcome or a refusal.
func Dial(ctx context.Context, addr string, h Hello) (*Client, Welcome, error) {
	h.Proto = Proto
	if udpDisabled() {
		h.UDP = false
	}
	c, br, bw, err := dial(ctx, addr, h)
	if err != nil {
		return nil, Welcome{}, err
	}
	if dl, ok := ctx.Deadline(); ok {
		_ = c.SetReadDeadline(dl)
	} else {
		_ = c.SetReadDeadline(time.Now().Add(15 * time.Second))
	}
	typ, p, err := readMsg(br)
	if err != nil {
		c.Close()
		if errors.Is(err, io.EOF) || errors.Is(err, io.ErrUnexpectedEOF) {
			return nil, Welcome{}, errors.New("the host closed the connection")
		}
		return nil, Welcome{}, err
	}
	switch typ {
	case MsgReject:
		c.Close()
		// The host words its refusal, and td join prints it: plain text only.
		return nil, Welcome{}, &RejectError{plain.Line(string(p))}
	case MsgWelcome:
	default:
		c.Close()
		return nil, Welcome{}, fmt.Errorf("unexpected message %d from the host", typ)
	}
	wel, err := DecodeWelcome(p)
	if err != nil {
		c.Close()
		return nil, Welcome{}, err
	}
	// A host from before the rule lets anyone in; refuse it here instead.
	if !SameVersion(wel.Version, h.Version) {
		c.Close()
		return nil, Welcome{}, &RejectError{versionRefusal(wel.Version, h.Version)}
	}
	_ = c.SetReadDeadline(time.Time{})
	cl := &Client{conn: c, bw: bw, msgs: make(chan Msg, 256), ev: make(chan event, 256), ctl: make(chan byte, ctlQueue),
		done: make(chan struct{}), udpVia: h.UDPVia}
	quiet := idle(h.Idle)
	c.readWait = quiet
	go cl.read(br, quiet)
	go cl.dispatch()
	go cl.writeControl()
	go cl.keepalive(quiet / (idleWait / keepaliveEvery))
	return cl, wel, nil
}

func (c *Client) read(br *bufio.Reader, quiet time.Duration) {
	for {
		// The host sends its stats every 2 s if nothing else: not a byte for the idle wait
		// (idleConn) is a host gone, its machine asleep or off the network.
		typ, p, err := readMsgMax(br, hostLimit)
		if err != nil {
			switch {
			case errors.Is(err, os.ErrDeadlineExceeded):
				err = fmt.Errorf("nothing from the host for %v: it went away", quiet)
			case errors.Is(err, io.EOF) || errors.Is(err, io.ErrUnexpectedEOF) || errors.Is(err, net.ErrClosed):
				err = errors.New("the host ended the game or went away")
			}
			select {
			case c.ev <- event{m: Msg{Err: err}}:
			case <-c.done:
			}
			return
		}
		select {
		case c.ev <- event{m: Msg{Type: typ, Payload: p}}:
		case <-c.done:
			return
		}
	}
}

// keepalive sends the host an empty echo every so often, so a player who does nothing is not
// taken for gone; the host's answer is dropped in dispatch.
func (c *Client) keepalive(every time.Duration) {
	t := time.NewTicker(every)
	defer t.Stop()
	for {
		select {
		case <-t.C:
			_ = c.writeTCP(MsgEcho, nil)
		case <-c.done:
			return
		}
	}
}

// dispatch puts what both paths bring into the one ordered stream of Msgs. Over TCP alone it
// passes everything on as it comes; once the host has offered UDP, frames and acks go through
// the client's frameFlow.
func (c *Client) dispatch() {
	defer close(c.msgs)
	for {
		var e event
		select {
		case e = <-c.ev:
		case <-c.done:
			return
		}
		f := &c.flow
		udpN := f.udpN
		if e.dg != nil {
			c.datagram(*e.dg)
		} else {
			m := e.m
			switch {
			case m.Err != nil:
				f.out = append(f.out, m)
			case m.Type == MsgEcho && len(m.Payload) == 0:
				// The answer to the client's own keepalive.
			case m.Type == MsgUDP:
				if o, err := decodeOffer(m.Payload); err == nil && !c.seqMode {
					c.seqMode = true
					f.epoch = o.Epoch
					c.startUDP(o)
				}
			case m.Type == MsgSeqFrame:
				if sf, err := decodeSeqFrame(m.Payload); err == nil {
					f.frame(sf.seq, sf.p, false)
				}
			case m.Type == MsgAck && c.seqMode:
				f.ack(m)
			case m.Type == MsgWelcome && c.seqMode:
				f.welcome(m)
				c.parts.forget(true, 0)
				c.newest = 0
			default:
				f.out = append(f.out, m)
			}
		}
		if c.seqMode {
			c.askKey()
		}
		if f.udpN != udpN {
			c.udpFrameAt.Store(time.Now().UnixNano())
		}
		for _, m := range f.out {
			select {
			case c.msgs <- m:
			case <-c.done:
				return
			}
			if m.Err != nil {
				return
			}
		}
		f.out = f.out[:0]
	}
}

// udpShown is how lately a frame must have come as a datagram for the frames to be said to
// come over UDP: a keyframe too big for datagrams comes over TCP now and then all the same.
const udpShown = time.Second

// Transport is how frames are coming from the host, and when that is TCP, why: "udp";
// "tcp (udp off)" when either side has UDP off or the host has no UDP socket; "tcp (udp:
// trying)" while the first hellos go unanswered and "tcp (udp: no answer)" once they have
// for helloFor; "tcp (udp: starting)" between the answer and the first datagram frame; and
// "tcp (udp: lost, retrying)" once frames came over UDP and now come over TCP while the
// client says hello again.
func (c *Client) Transport() string { return c.transport(time.Now()) }

func (c *Client) transport(now time.Time) string {
	since := func(t int64) time.Duration { return now.Sub(time.Unix(0, t)) }
	offered, frame := c.udpOffered.Load(), c.udpFrameAt.Load()
	switch {
	case frame != 0 && since(frame) < udpShown:
		return "udp"
	case offered == 0:
		return "tcp (udp off)"
	case frame != 0:
		return "tcp (udp: lost, retrying)"
	case c.udpAnswered.Load():
		return "tcp (udp: starting)"
	case since(offered) < helloFor:
		return "tcp (udp: trying)"
	default:
		return "tcp (udp: no answer)"
	}
}

func (c *Client) writeTCP(typ byte, p []byte) error {
	c.wmu.Lock()
	defer c.wmu.Unlock()
	if err := writeMsg(c.bw, typ, p); err != nil {
		return err
	}
	return c.bw.Flush()
}

// ctlQueue is how many control messages may wait for the writer: a few, as each kind is said
// again while it is still so (an answered hello, a keyframe still wanted).
const ctlQueue = 4

// control has writeControl send the host an empty message of type typ, MsgUDPOK or MsgResync,
// and says whether it was queued; one the queue has no room for is dropped, to be said again.
// These are said from dispatch, and the writer may be held for seconds by a soundbite going up
// a slow link: dispatch waiting for it would hold every frame back for as long.
func (c *Client) control(typ byte) bool {
	select {
	case c.ctl <- typ:
		return true
	default:
		return false
	}
}

// writeControl sends what control queued, in order, until the client closes.
func (c *Client) writeControl() {
	for {
		select {
		case typ := <-c.ctl:
			_ = c.writeTCP(typ, nil)
		case <-c.done:
			return
		}
	}
}

// Msgs delivers everything the host sends, in order; closed after the final error.
func (c *Client) Msgs() <-chan Msg { return c.msgs }

// Send sends a command.
func (c *Client) Send(cmd Cmd) error { return c.writeTCP(MsgCmd, cmd.encode()) }

// Echo sends p to the host, which sends it straight back as a MsgEcho. An empty p is the
// client's own keepalive, whose answer is not passed on.
func (c *Client) Echo(p []byte) error { return c.writeTCP(MsgEcho, p) }

// Close hangs up.
func (c *Client) Close() {
	c.once.Do(func() {
		close(c.done)
		c.conn.Close()
		c.mu.Lock()
		c.closed = true
		if c.udp != nil {
			c.udp.Close()
		}
		c.mu.Unlock()
	})
}

// DecodeToast reads a toast payload.
func DecodeToast(p []byte) (uint8, string) {
	d := &dec{b: p}
	return d.u8(), d.str()
}

// maxInfo is the most a probe's answer may claim: an Info is a few hundred bytes. Anything on
// the tailnet may answer on the game port, and Discover probes every peer at once, so a
// claim of maxMessage would cost 8 MiB a device.
const maxInfo = 64 << 10

// Probe asks a host what game it is running without joining.
func Probe(ctx context.Context, addr string) (Info, error) {
	c, br, _, err := dial(ctx, addr, Hello{Proto: Proto, Probe: true})
	if err != nil {
		return Info{}, err
	}
	defer c.Close()
	if dl, ok := ctx.Deadline(); ok {
		_ = c.SetDeadline(dl)
	}
	typ, p, err := readMsgMax(br, func(byte) uint64 { return maxInfo })
	if err != nil {
		return Info{}, err
	}
	if typ != MsgInfo {
		return Info{}, fmt.Errorf("unexpected message %d", typ)
	}
	var in Info
	if err := json.Unmarshal(p, &in); err != nil {
		return Info{}, err
	}
	return in.cleaned(), nil
}

// cleaned is the reply with every string made one line of plain text. Any device on the
// tailnet can answer on the game port, and what it says is printed by td ls and listed by
// the launcher, so it must not be able to drive the terminal or fake a row of its own.
func (in Info) cleaned() Info {
	in.Version, in.Host, in.Owner = plain.Line(in.Version), plain.Line(in.Host), plain.Line(in.Owner)
	in.Diff, in.Mode, in.Phase = plain.Line(in.Diff), plain.Line(in.Mode), plain.Line(in.Phase)
	if in.Players != nil {
		ps := make([]string, len(in.Players))
		for i, n := range in.Players {
			ps[i] = plain.Line(n)
		}
		in.Players = ps
	}
	return in
}

// Found is a game discovered on the tailnet.
type Found struct {
	Info
	Addr string        `json:"addr"`
	Peer string        `json:"peer"`
	RTT  time.Duration `json:"rttNs"`
}

// Discover probes every online peer, and this machine, for a game on port.
func Discover(ctx context.Context, self tailnet.Self, peers []tailnet.Peer, port int) []Found {
	type target struct{ addr, name string }
	targets := []target{{net.JoinHostPort("127.0.0.1", strconv.Itoa(port)), self.Host + " (this machine)"}}
	for _, p := range peers {
		if p.Online && p.Addr() != "" {
			targets = append(targets, target{net.JoinHostPort(p.Addr(), strconv.Itoa(port)), p.Host})
		}
	}
	var mu sync.Mutex
	var out []Found
	var wg sync.WaitGroup
	sem := make(chan struct{}, 32)
	for _, t := range targets {
		wg.Add(1)
		go func() {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()
			pctx, cancel := context.WithTimeout(ctx, 1500*time.Millisecond)
			defer cancel()
			start := time.Now()
			in, err := Probe(pctx, t.addr)
			if err != nil {
				return
			}
			mu.Lock()
			out = append(out, Found{Info: in, Addr: t.addr, Peer: t.name, RTT: time.Since(start)})
			mu.Unlock()
		}()
	}
	wg.Wait()
	sort.Slice(out, func(i, j int) bool { return out[i].Peer < out[j].Peer })
	return out
}
