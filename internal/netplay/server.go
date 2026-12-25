package netplay

import (
	"bufio"
	"compress/flate"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net"
	"net/netip"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unicode/utf8"

	"taildefense/internal/endsound"
	"taildefense/internal/game"
	"taildefense/internal/plain"
	"taildefense/internal/tailnet"
)

// Hello is the first message a client sends.
type Hello struct {
	Proto   int    `json:"proto"`
	Version string `json:"version"`
	Name    string `json:"name"`
	Probe   bool   `json:"probe,omitempty"`
	// TauntLines is the lines the player's survivor shouts on a taunt, a bit a line
	// (game.TauntLines): their TAUNTS. Absent is game.DefaultTauntLines, as from a td before it.
	TauntLines *uint16 `json:"tauntLines,omitempty"`
	// UDP asks for frames over UDP when the host offers it (see udp.go).
	UDP bool `json:"udp,omitempty"`
	// UDPVia sends the client's datagrams here instead of the host's UDP port, for tests
	// that put an impaired path in between.
	UDPVia string `json:"-"`
	// Idle is how long the client waits for anything from the host before it takes the host
	// for gone; 0 is idleWait. For tests.
	Idle time.Duration `json:"-"`
}

// Info answers a probe: what a game is, for the join list.
type Info struct {
	Proto   int      `json:"proto"`
	Version string   `json:"version"`
	Host    string   `json:"host"`
	Owner   string   `json:"owner"`
	Players []string `json:"players"`
	Max     int      `json:"max"`
	Wave    int      `json:"wave"`
	Diff    string   `json:"difficulty,omitempty"`
	Mode    string   `json:"mode,omitempty"`
	Phase   string   `json:"phase"`
	Creeps  int      `json:"creeps"`
	Started int64    `json:"started"`
}

// ServerConfig is how a host runs.
type ServerConfig struct {
	Addrs      []string // listen addresses, host:port
	Seed       uint64
	Difficulty game.Difficulty
	FogOfWar   bool
	Mode       game.Mode       // standard, or blades: no guns
	Wipe       game.Wipe       // what every survivor down at once does: the difficulty's rule, over or respawn
	Evac       game.EvacMode   // how the game is got out of: the Huey to the pad by the generator, or radioed for from the mast
	SecondLoot game.SecondLoot // how often searching a site deeper finds anything
	LastWave   int             // the wave that ends the game with the evac; 0 endless
	TauntCool  int             // the seconds between a survivor's taunts; 0 is game.DefaultTauntCool
	Version    string
	Host       string // this machine's name, for the join list
	Owner      string // the hosting login
	// Local identity for loopback connections: the host's own player.
	LocalLogin, LocalName string
	// Whois names a tailnet connection; nil accepts the name a client gives (tests, LAN).
	Whois func(ctx context.Context, addr string) (tailnet.Identity, error)
	// Log receives one line per event worth knowing on a dedicated server; nil discards.
	Log func(format string, a ...any)
	// Bots is how many survivors the host plays itself, 0 to MaxBots. They join after the
	// first person does, so the host keeps the first player's colour, and play every tick.
	Bots int
	// NoUDP keeps every frame on TCP: no UDP socket, no offer (see udp.go). EnvNoUDP does too.
	NoUDP bool
	// Idle is how long the host waits for anything from a player before it lets them go, and
	// two thirds of it for them to take what it writes; 0 is idleWait. For tests.
	Idle time.Duration
	// GameOver is told how a game ended, once per game: when it ends, and again for each game
	// after a restart. It runs on the tick goroutine, so it must return at once; nil discards.
	GameOver func(GameEnd)
}

// GameEnd is how a game ended, as far as the world says cheaply: for a line in Slack.
type GameEnd struct {
	Wave     int      // the waves held out (World.Best)
	LastWave int      // the wave that calls the evac; 0 endless
	Kills    uint32   // every survivor's kills together
	Players  []string // everyone who played it, bots included, in the order they joined
	Bots     int      // how many of Players are bots
	Evac     bool     // it ended with the Huey leaving, not with the generator falling
	Uncalled bool     // with Evac: a radio game's call deadline ran out, and the Huey never came
	Aboard   int      // how many rode out with the Huey
}

// Server is a running host.
type Server struct {
	cfg     ServerConfig
	world   *game.World
	enc     Encoder
	lns     []net.Listener
	joinCh  chan *peer
	leaveCh chan *peer
	cmdCh   chan cmdMsg
	echoCh  chan cmdMsg // Cmd.Text is the echo's payload
	peers   []*peer
	bots    []*Bot // in the game once someone has joined
	info    atomic.Pointer[Info]
	done    chan struct{}
	wg      sync.WaitGroup
	started time.Time
	once    sync.Once
	hs      handshakes
	// When the last tick ran, the time between ticks, and when the players were last sent
	// their stats.
	lastTick, lastStats time.Time
	tickGap             Window
	// overTold is whether this game's end went to cfg.GameOver; a restart clears it.
	overTold bool
	// holding is whether the world is held, nobody being connected: no tick runs, bots and
	// all, until someone is (tick). True from the start.
	holding bool
	// Each player's soundbite by ID (soundbite.go), kept when they leave and over a restart, as
	// the field report keeps citing them; a player's next connection starts without one. The
	// readers hand them over on biteCh, checked.
	bites  [game.MaxPlayers][]byte
	biteCh chan biteMsg

	// Frames over UDP (udp.go): a socket per listener (nil where there is none), what they
	// read, the players by token, and what numbers the frames: the seq of this tick's, the
	// epoch (restarts so far), the deltas a unit may repeat and when each recent seq went out.
	udps   []*net.UDPConn
	udpCh  chan udpIn
	ctlCh  chan ctlMsg
	byTok  map[uint64]*peer
	toks   sync.Map // byTok's keys, for the UDP readers to drop strangers' datagrams early
	seq    uint32
	epoch  uint16
	hist   []seqFrame
	packer unitPacker
	sentAt [64]struct {
		seq uint32
		at  time.Time
	}
}

type ctlMsg struct {
	p   *peer
	typ byte
}

type outMsg struct {
	typ     byte
	payload []byte
}

// outCap is how many messages a player's out queue holds: 1.2 s of frames, which rides out
// a stall on a slow link before frames are dropped and a keyframe resyncs it, and no more,
// so a client that cannot keep up is caught up rather than shown an ever older world.
const outCap = 6 * game.TickRate / 5

type peer struct {
	conn    net.Conn
	id      tailnet.Identity
	name    string
	lines   uint16 // the hello's TauntLines, given to the survivor on joining
	player  *game.Player
	out     chan outMsg
	needKey bool
	gone    bool       // left; its out channel is closed
	result  chan error // the join's answer
	// The last command applied and whether it is yet to be acked.
	seq      uint16
	seqDirty bool
	// For the player's stats: frames dropped and keyframes sent to catch up after them, a drop
	// still to be made good, and the deepest the out queue got since the last stats.
	dropped, resyncs uint32
	dropKey          bool
	qMax             int
	// UDP (udp.go): the listener it came in on, whether it asked for UDP, whether it was
	// offered it (so its frames are numbered), its token and bound address, whether its
	// frames go that way now, since when, how often in a row they fell back to TCP, until
	// when its hellos go unanswered for it and when one was last answered while its frames
	// went over TCP, when it last acked a datagram, the smoothed round
	// trip, when it was last sent a keyframe, its seq and whether it went over TCP, the seq the
	// player's last ack datagram said it applied (noSeq for none this epoch), and whether the
	// next keyframe must go over TCP to stay behind a welcome.
	ln         int
	wantUDP    bool
	seqFrames  bool
	udpTok     uint64
	udpAddr    netip.AddrPort
	udpOn      bool
	udpSince   time.Time
	udpFalls   int
	udpHoldTo  time.Time
	udpHelloAt time.Time
	udpAck     time.Time
	srtt       time.Duration
	keyAt      time.Time
	keySeq     uint32
	keyByTCP   bool
	applied    uint32
	keyTCP     bool
	// When its chat is free again (chatEvery), and when a move of its UDP port was last logged.
	chatFree   time.Time
	udpMovedAt time.Time
	// What it is yet to be told, each said in one message and never again unless it changes:
	// the difficulty, the last wave, who has a soundbite (notices).
	tellDiff, tellWaves, tellBites bool
	// The welcomes a restart owes it that its queue had no room for yet (welcomed).
	owed int
}

type cmdMsg struct {
	p   *peer
	cmd Cmd
}

// Listen starts a host on every configured address.
func Listen(cfg ServerConfig) (*Server, error) {
	if cfg.Log == nil {
		cfg.Log = func(string, ...any) {}
	}
	if cfg.Bots < 0 || cfg.Bots > MaxBots {
		return nil, fmt.Errorf("bots: 0 to %d, not %d", MaxBots, cfg.Bots)
	}
	s := &Server{
		cfg:     cfg,
		world:   game.NewGameEvac(cfg.Seed, cfg.Difficulty, cfg.Evac),
		joinCh:  make(chan *peer),
		leaveCh: make(chan *peer, 16),
		cmdCh:   make(chan cmdMsg, 256),
		echoCh:  make(chan cmdMsg, 16),
		biteCh:  make(chan biteMsg),
		done:    make(chan struct{}),
		udpCh:   make(chan udpIn, 256),
		ctlCh:   make(chan ctlMsg, 16),
		byTok:   map[uint64]*peer{},
		started: time.Now(),
		tickGap: Window{Span: 10 * time.Second},
		holding: true,
	}
	s.world.FogOfWar = cfg.FogOfWar
	s.lastStats = s.started // the first stats once there are 2 s of ticks to tell of
	s.world.Mode = cfg.Mode
	s.world.Wipe = cfg.Wipe
	s.world.SecondLoot = cfg.SecondLoot
	s.world.LastWave = cfg.LastWave
	s.world.TauntCool = float32(cfg.TauntCool)
	for _, a := range cfg.Addrs {
		ln, err := net.Listen("tcp", a)
		if err != nil {
			for _, l := range s.lns {
				l.Close()
			}
			return nil, fmt.Errorf("listen on %s: %w", a, err)
		}
		s.lns = append(s.lns, ln)
	}
	if len(s.lns) == 0 {
		return nil, errors.New("no address to listen on")
	}
	s.listenUDP()
	s.publishInfo()
	for i, ln := range s.lns {
		s.wg.Add(1)
		go s.acceptLoop(ln, i)
	}
	s.wg.Add(1)
	go s.tickLoop()
	return s, nil
}

// Addrs are the bound addresses.
func (s *Server) Addrs() []string {
	var out []string
	for _, l := range s.lns {
		out = append(out, l.Addr().String())
	}
	return out
}

// Info is the latest probe answer.
func (s *Server) Info() Info { return *s.info.Load() }

// Close stops the host and disconnects everyone.
func (s *Server) Close() {
	s.once.Do(func() {
		close(s.done)
		for _, l := range s.lns {
			l.Close()
		}
		for _, pc := range s.udps {
			if pc != nil {
				pc.Close()
			}
		}
	})
	s.wg.Wait()
}

// What a peer may cost the host, each set well above what honest play does so that no player,
// probe, bot or test ever meets one (docs/architecture.md, "What a peer may cost the host").
const (
	// A hello is a line of JSON, a hundred bytes or so; it is read with its own small cap, and
	// nothing more is allocated for a connection until it has parsed.
	maxHello = 4 << 10
	// The hello must come within helloWait of the connection; the rest of the handshake, the
	// whois and the join, then has handshakeWait.
	helloWait     = 5 * time.Second
	handshakeWait = 10 * time.Second
	// Connections still in their handshake, in all and from one address. Loopback (the host's
	// own player, the tests, netsim's proxy) is held only to the total.
	maxHandshakes      = 128
	maxHandshakesPerIP = 8
	// After the join: a command is at most 268 bytes (its text is cut to 255), an echo 12,
	// MsgUDPOK and MsgResync empty. A soundbite is at most endsound.MaxBytes, and one a
	// connection: a second ends it, as a message over its cap does.
	maxCmdMsg   = 512
	maxSmallMsg = 64
	// Every message a player sends spends a token of the first bucket; a command that walks a
	// path (A*, up to 12 ms for one across the map) spends one of the second too. A message
	// with no token left waits for one in that player's reader, so a flood slows only the
	// connection it comes on. The honest peaks are a steer every rendered frame while WASD is
	// held and the camera turns (240 a second on a 240 Hz screen) and clicks, at most about 15
	// a second; the bursts hold several seconds of either queued behind a stalled link (5 s of
	// steers at 360 Hz, 6 s of clicks).
	msgRate, msgBurst   = 1000, 2000
	pathRate, pathBurst = 30, 90
	// Chat lines: chatBurst back to back, then one every chatEvery; past that a line is not
	// sent and the sender is told.
	chatEvery = time.Second
	chatBurst = 5
	// After the join each side takes the other for gone once not a byte has come from it over
	// TCP for idleWait, and the host lets a player go who takes nothing it writes for two
	// thirds of that (idleConn). The host sends every player its stats every 2 s whatever
	// else it sends, and a client an empty echo every keepaliveEvery whether or not its
	// player does anything; a machine that slept or lost its network would otherwise hold its
	// connection until the kernel gave up retransmitting to it, minutes later: a client frozen
	// on a host gone, and a host refusing a player's rejoin as "already in this game".
	idleWait       = 15 * time.Second
	keepaliveEvery = idleWait / 5
)

// idle is the wait set, or idleWait.
func idle(d time.Duration) time.Duration {
	if d <= 0 {
		return idleWait
	}
	return d
}

// msgLimit is the most bytes a joined player's message of type typ may claim.
func msgLimit(typ byte) uint64 {
	switch typ {
	case MsgCmd:
		return maxCmdMsg
	case MsgSoundbite:
		return endsound.MaxBytes
	}
	return maxSmallMsg
}

// routes says whether a command plans a path at once (game.World.order).
func routes(op uint8) bool {
	switch op {
	case OpMove, OpAttackMove, OpBuild, OpRepair, OpLoot, OpRevive, OpPickup, OpBoard, OpGate:
		return true
	}
	return false
}

// bucket is a token bucket: rate tokens a second, up to burst saved.
type bucket struct {
	rate, burst float64
	tokens      float64
	at          time.Time
}

// take spends a token and says how long to wait before acting on it: zero while one was saved.
// A token not yet there is owed, so what waits pays for itself.
func (b *bucket) take(now time.Time) time.Duration {
	if b.at.IsZero() {
		b.tokens = b.burst
	} else {
		b.tokens = min(b.burst, b.tokens+now.Sub(b.at).Seconds()*b.rate)
	}
	b.at = now
	b.tokens--
	if b.tokens >= 0 {
		return 0
	}
	return time.Duration(-b.tokens / b.rate * float64(time.Second))
}

// handshakes counts the connections still in their handshake.
type handshakes struct {
	mu   sync.Mutex
	all  int
	byIP map[netip.Addr]int
}

// admit counts in a connection from ip, or says it is one too many. Loopback counts only to the
// total.
func (h *handshakes) admit(ip netip.Addr) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.all >= maxHandshakes {
		return false
	}
	if !ip.IsLoopback() {
		if h.byIP[ip] >= maxHandshakesPerIP {
			return false
		}
		if h.byIP == nil {
			h.byIP = map[netip.Addr]int{}
		}
		h.byIP[ip]++
	}
	h.all++
	return true
}

func (h *handshakes) done(ip netip.Addr) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.all--
	if !ip.IsLoopback() {
		if h.byIP[ip]--; h.byIP[ip] <= 0 {
			delete(h.byIP, ip)
		}
	}
}

func remoteIP(addr net.Addr) netip.Addr {
	if ta, ok := addr.(*net.TCPAddr); ok {
		if ip, ok := netip.AddrFromSlice(ta.IP); ok {
			return ip.Unmap()
		}
	}
	return netip.Addr{}
}

// acceptWaitMax is the longest acceptLoop waits after an Accept that failed before it tries
// again; it starts at 5 ms and doubles with each failure in a row, as net/http does.
const acceptWaitMax = time.Second

func (s *Server) acceptLoop(ln net.Listener, i int) {
	defer s.wg.Done()
	var wait time.Duration
	for {
		c, err := ln.Accept()
		if err != nil {
			// Closed is the host stopping. Anything else, a process out of file descriptors
			// (EMFILE, which Go does not retry), may pass: a listener that stopped on it would
			// refuse every join and probe on its address from then on.
			if errors.Is(err, net.ErrClosed) {
				return
			}
			wait = min(max(2*wait, 5*time.Millisecond), acceptWaitMax)
			s.cfg.Log("accepting a connection on %s failed, trying again in %v: %v", ln.Addr(), wait, err)
			t := time.NewTimer(wait)
			select {
			case <-t.C:
			case <-s.done:
				t.Stop()
				return
			}
			continue
		}
		wait = 0
		// Over the cap the connection is closed at once, before a goroutine or a byte of
		// buffer is spent on it.
		ip := remoteIP(c.RemoteAddr())
		if !s.hs.admit(ip) {
			c.Close()
			continue
		}
		go func() {
			defer s.hs.done(ip)
			s.handshake(c, i)
		}()
	}
}

func isLoopback(addr net.Addr) bool {
	if ta, ok := addr.(*net.TCPAddr); ok {
		return ta.IP.IsLoopback()
	}
	return false
}

// handshake reads the hello, answers a probe, or identifies the player and hands them to the
// tick loop.
func (s *Server) handshake(nc net.Conn, ln int) {
	c := &idleConn{Conn: nc}
	_ = c.SetDeadline(time.Now().Add(helloWait))
	br := bufio.NewReader(c)
	// The writers, a 64 KB buffer and a deflater, are made once there is something to send.
	var bw *bufio.Writer
	var zw *flate.Writer
	writers := func() {
		if zw == nil {
			bw = bufio.NewWriterSize(c, 64<<10)
			zw, _ = flate.NewWriter(bw, flate.BestSpeed)
		}
	}
	send := func(typ byte, p []byte) error {
		writers()
		if err := writeMsg(zw, typ, p); err != nil {
			return err
		}
		if err := zw.Flush(); err != nil {
			return err
		}
		return bw.Flush()
	}
	reject := func(format string, a ...any) {
		_ = send(MsgReject, []byte(fmt.Sprintf(format, a...)))
		c.Close()
	}
	typ, p, err := readMsgMax(br, func(byte) uint64 { return maxHello })
	if err != nil || typ != MsgHello {
		c.Close()
		return
	}
	_ = c.SetDeadline(time.Now().Add(handshakeWait))
	var h Hello
	if err := json.Unmarshal(p, &h); err != nil {
		reject("bad hello: %v", err)
		return
	}
	if h.Probe {
		b, _ := json.Marshal(s.Info())
		_ = send(MsgInfo, b)
		c.Close()
		return
	}
	if h.Proto != Proto {
		reject("this host runs game protocol %d (td %s) and you run %d (td %s); whoever is older: td update",
			Proto, s.cfg.Version, h.Proto, h.Version)
		return
	}
	if !SameVersion(s.cfg.Version, h.Version) {
		reject("%s", versionRefusal(s.cfg.Version, h.Version))
		return
	}
	var id tailnet.Identity
	switch {
	case isLoopback(c.RemoteAddr()):
		id = tailnet.Identity{Login: s.cfg.LocalLogin, Name: s.cfg.LocalName, Host: s.cfg.Host}
	case s.cfg.Whois != nil:
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		id, err = s.cfg.Whois(ctx, c.RemoteAddr().String())
		cancel()
		if err != nil {
			reject("the host could not tell who you are on the tailnet: %v", err)
			return
		}
	default:
		id = tailnet.Identity{Login: "guest:" + h.Name + "@" + c.RemoteAddr().String(), Name: h.Name}
	}
	name := cleanName(h.Name)
	if name == "" {
		name = cleanName(id.Name)
	}
	if name == "" {
		name = "survivor"
	}
	lines := game.DefaultTauntLines
	if h.TauntLines != nil {
		lines = *h.TauntLines & game.AllTauntLines // bits past the last line mean nothing
	}
	pr := &peer{conn: c, id: id, name: name, lines: lines, out: make(chan outMsg, outCap), result: make(chan error, 1), ln: ln, wantUDP: h.UDP, applied: noSeq}
	select {
	case s.joinCh <- pr:
	case <-s.done:
		c.Close()
		return
	}
	if err := <-pr.result; err != nil {
		reject("%v", err)
		return
	}
	_ = c.SetDeadline(time.Time{})
	c.readWait = idle(s.cfg.Idle)
	c.writeWait = c.readWait * 2 / 3
	s.cfg.Log("%s", joinLine(name, id, c.RemoteAddr().String()))
	writers()
	go s.writer(pr, zw, bw)
	go s.reader(pr, br)
}

// joinLine is the host's log of a join: the name the player gave and, when it differs, their
// tailnet display name. Never the login, which is usually an email: td serve writes this to a
// terminal or journal that gets pasted into issues (its header leaves the login out too).
func joinLine(name string, id tailnet.Identity, from string) string {
	if dn := plain.Line(id.Name); dn != "" && dn != name {
		return fmt.Sprintf("%s (%s) joined from %s", name, dn, from)
	}
	return fmt.Sprintf("%s joined from %s", name, from)
}

// cleanName keeps a display name printable and short.
func cleanName(n string) string {
	n = strings.Map(func(r rune) rune {
		if r < 32 || r == 127 {
			return -1
		}
		return r
	}, strings.TrimSpace(n))
	if f := strings.Fields(n); len(f) > 0 {
		n = f[0]
	}
	if r := []rune(n); len(r) > 14 {
		n = string(r[:14])
	}
	return n
}

func (s *Server) writer(p *peer, zw *flate.Writer, bw *bufio.Writer) {
	defer p.conn.Close()
	for m := range p.out {
		if err := writeMsg(zw, m.typ, m.payload); err != nil {
			return
		}
		// Flush only once the queue is empty: several queued frames go out in one write.
		if len(p.out) == 0 {
			if err := zw.Flush(); err != nil {
				return
			}
			if err := bw.Flush(); err != nil {
				return
			}
		}
	}
}

func (s *Server) reader(p *peer, br *bufio.Reader) {
	defer func() {
		select {
		case s.leaveCh <- p:
		case <-s.done:
		}
	}()
	msgs := bucket{rate: msgRate, burst: msgBurst}
	paths := bucket{rate: pathRate, burst: pathBurst}
	var cmd Cmd
	bitten := false // the connection's one soundbite came
	quiet := idle(s.cfg.Idle)
	for {
		// A message larger than any a client sends ends the connection, and so does not a byte
		// for the idle wait (idleConn).
		typ, b, err := readMsgMax(br, msgLimit)
		if err != nil {
			if errors.Is(err, os.ErrDeadlineExceeded) {
				s.cfg.Log("nothing from %s for %v: taken for gone", p.name, quiet)
			}
			return
		}
		if typ == MsgCmd {
			if cmd, err = decodeCmd(b); err != nil {
				return
			}
		}
		if typ == MsgSoundbite {
			if bitten {
				return
			}
			bitten = true
		}
		now := time.Now()
		wait := msgs.take(now)
		if typ == MsgCmd && routes(cmd.Op) {
			wait = max(wait, paths.take(now))
		}
		if wait > 0 {
			t := time.NewTimer(wait)
			select {
			case <-t.C:
			case <-s.done:
				t.Stop()
				return
			}
		}
		switch typ {
		case MsgCmd:
			select {
			case s.cmdCh <- cmdMsg{p, cmd}:
			case <-s.done:
				return
			}
		case MsgUDPOK, MsgResync:
			select {
			case s.ctlCh <- ctlMsg{p, typ}:
			case <-s.done:
				return
			}
		case MsgEcho:
			// Answered from the tick loop, behind the frames already queued, as a command would be.
			select {
			case s.echoCh <- cmdMsg{p, Cmd{Text: string(b)}}:
			case <-s.done:
				return
			}
		case MsgSoundbite:
			// Checked here, off the tick: walking a megabyte of frames takes a millisecond or so.
			m := biteMsg{p: p, mp3: b}
			if _, m.err = endsound.Check(b); m.err != nil {
				m.mp3 = nil
			}
			select {
			case s.biteCh <- m:
			case <-s.done:
				return
			}
		}
	}
}

func (s *Server) tickLoop() {
	defer s.wg.Done()
	t := time.NewTicker(time.Second / game.TickRate)
	defer t.Stop()
	defer func() {
		for _, p := range s.peers {
			close(p.out)
		}
	}()
	for {
		select {
		case <-s.done:
			return
		case p := <-s.joinCh:
			s.join(p)
		case p := <-s.leaveCh:
			s.leave(p)
		case m := <-s.cmdCh:
			s.command(m.p, m.cmd)
		case m := <-s.echoCh:
			if !m.p.gone {
				select {
				case m.p.out <- outMsg{MsgEcho, []byte(m.cmd.Text)}:
				default:
				}
			}
		case m := <-s.ctlCh:
			s.control(m.p, m.typ, time.Now())
		case m := <-s.biteCh:
			s.soundbite(m)
		case in := <-s.udpCh:
			s.udpDatagram(in, time.Now())
		case <-t.C:
			s.tick()
		}
	}
}

func (s *Server) welcome(p *peer) outMsg {
	w := s.world
	var b enc
	b.u8(Proto)
	b.str(s.cfg.Version)
	b.u8(p.player.ID)
	b.u16(uint16(w.W))
	b.u16(uint16(w.H))
	b.u32(uint32(w.Seed))
	b.u32(uint32(w.Seed >> 32))
	b.u8(uint8(w.Diff))
	b.flag(w.FogOfWar)
	b.u8(uint8(w.Mode))
	b.u8(uint8(w.LastWave))
	b.u16(qpos(w.PadX))
	b.u16(qpos(w.PadY))
	// How the evac is had, and its clock for this game: on a radio game the mast it is
	// called from and the deadline.
	b.u8(uint8(w.EvacMode))
	var mx, my float32
	if mi, ok := w.RadioMast(); ok {
		mx, my = w.Sites[mi].SX, w.Sites[mi].SY
	}
	b.u16(qpos(mx))
	b.u16(qpos(my))
	call, inbound, wait := w.EvacClock()
	for _, t := range [...]float32{call, inbound, wait} {
		b.u16(uint16(min(max(math.Round(float64(t)*10), 0), 65535)))
	}
	// The seconds between a survivor's taunts in this game, for the HUD's sweep.
	b.u8(uint8(w.TauntCooldown()))
	t := make([]byte, len(w.Terrain))
	for i, v := range w.Terrain {
		t[i] = byte(v)
	}
	b.bytes(t)
	b.uv(uint64(len(w.Sites)))
	for _, st := range w.Sites {
		b.u8(uint8(st.Kind))
		b.u16(uint16(st.X))
		b.u16(uint16(st.Y))
		b.u8(st.W)
		b.u8(st.H)
		b.u16(qpos(st.SX))
		b.u16(qpos(st.SY))
		b.u8(st.Tier)
		b.u8(st.Guard)
		b.u8(uint8(int(math.Round(float64(st.Yaw)/(2*math.Pi)*256)) & 255))
		b.u8(uint8(st.Ruin))
	}
	// The railway (expanse.go): its points, where it is torn up, where roads cross it.
	b.uv(uint64(len(w.Rails)))
	for _, l := range w.Rails {
		b.uv(uint64(len(l.Pts)))
		for _, p := range l.Pts {
			b.u16(qpos(p[0]))
			b.u16(qpos(p[1]))
		}
		b.uv(uint64(len(l.Torn)))
		for _, t := range l.Torn {
			b.u16(qpos(t[0]))
			b.u16(qpos(t[1]))
		}
		b.uv(uint64(len(l.Crossings)))
		for _, c := range l.Crossings {
			b.u16(qpos(c.At))
			b.u16(qpos(c.Width))
		}
	}
	return outMsg{MsgWelcome, b.b}
}

func (s *Server) join(p *peer) {
	pl, err := s.world.Join(p.name, p.id.Login)
	if err != nil {
		p.result <- err
		return
	}
	// Each join brings the player's TAUNTS as it is now; a change made in a game applies from
	// the next.
	pl.SetTauntLines(p.lines)
	p.player = pl
	p.needKey = true
	p.out <- s.welcome(p)
	s.offerUDP(p)
	// A player back on a new connection brings their soundbite again, or none now.
	if s.bites[pl.ID] != nil {
		s.bites[pl.ID] = nil
		s.tellBites()
	}
	p.out <- outMsg{MsgSoundbites, []byte{s.biteMask()}}
	s.peers = append(s.peers, p)
	p.result <- nil
	if len(s.bots) < s.cfg.Bots {
		s.addBots()
		s.publishInfo()
	}
}

// addBots brings the configured bots into the game, each a survivor with a login no person
// has, so nobody joining can take one over.
func (s *Server) addBots() {
	for i := len(s.bots); i < s.cfg.Bots; i++ {
		name := fmt.Sprintf("bot-%d", i+1)
		pl, err := s.world.Join(name, name+"@bots.taildefense")
		if err != nil {
			s.cfg.Log("%s could not join: %v", name, err)
			return
		}
		pl.Bot = true
		pl.TauntLines = BotTauntLines(i)
		s.bots = append(s.bots, s.newBot(pl.ID))
		s.cfg.Log("%s joined", name)
	}
}

func (s *Server) newBot(id uint8) *Bot {
	b := NewBot(id, s.world.Seed)
	b.Live = true
	return b
}

// playBots lets every bot think, before the tick, as a client's commands come in before it.
// A bot goes the way a client's command does, but for what only a person should do: pause,
// restart, the difficulty and the game's length. Nobody is told of a bot's refusals.
func (s *Server) playBots() {
	w := s.world
	for _, b := range s.bots {
		pl := w.Players[b.ID]
		b.Act(w, func(c Cmd) {
			switch c.Op {
			case OpPause, OpRestart, OpDifficulty, OpExtendWaves, OpChat:
				return
			}
			w.Touch(pl)
			_, _ = Exec(w, pl, c)
		})
	}
}

func (s *Server) leave(p *peer) {
	for i, q := range s.peers {
		if q == p {
			s.peers = append(s.peers[:i], s.peers[i+1:]...)
			s.world.Leave(p.player)
			p.gone = true
			delete(s.byTok, p.udpTok)
			s.toks.Delete(p.udpTok)
			close(p.out)
			s.cfg.Log("%s left", p.name)
			return
		}
	}
}

func (s *Server) toast(p *peer, level uint8, format string, a ...any) {
	var b enc
	b.u8(level)
	b.str(fmt.Sprintf(format, a...))
	select {
	case p.out <- outMsg{MsgToast, b.b}:
	default:
	}
}

func (s *Server) command(p *peer, c Cmd) {
	if p.gone {
		return
	}
	// Applied, refused or not: either way the next frame is the answer to it.
	p.seq, p.seqDirty = c.Seq, true
	w, pl := s.world, p.player
	w.Touch(pl)
	var msg string
	var err error
	switch c.Op {
	case OpRestart:
		if w.Phase != game.PhaseOver {
			err = errors.New("the game is still running")
			break
		}
		s.restart(c.A == 1)
	case OpChat:
		if ChatLine(c.Text) == "" {
			break
		}
		// Metered as pings are (game.World.Ping), but here: it is the host's log and every
		// player's frame that a flood of lines would fill.
		now := time.Now()
		free := p.chatFree
		if free.Before(now) {
			free = now
		}
		if free.After(now.Add((chatBurst - 1) * chatEvery)) {
			err = errors.New("chatting too fast: that line was not sent")
			break
		}
		p.chatFree = free.Add(chatEvery)
		msg, err = Exec(w, pl, c)
	case OpDifficulty:
		if s.cfg.Owner == "" || p.id.Login != s.cfg.Owner {
			err = errors.New("only the host can change the difficulty")
			break
		}
		if err = w.SetDifficulty(pl, game.Difficulty(c.A)); err == nil {
			for _, q := range s.peers {
				q.tellDiff = true
				s.notices(q)
			}
		}
	case OpExtendWaves:
		// Who may set the game's length is who sets its difficulty: the host.
		if s.cfg.Owner == "" || p.id.Login != s.cfg.Owner {
			err = errors.New("only the host can extend the game")
			break
		}
		if err = w.ExtendWaves(pl); err == nil {
			for _, q := range s.peers {
				q.tellWaves = true
				s.notices(q)
			}
		}
	default:
		msg, err = Exec(w, pl, c)
	}
	if msg != "" {
		s.toast(p, 1, "%s", msg)
	}
	if err != nil {
		s.toast(p, 2, "%v", err)
	}
}

// notices sends a player what it is yet to be told of the game's settings, each as it is now;
// what its full queue cannot take now goes on a later tick. Nothing else ever says these, as
// a frame says the world, so a notice dropped would leave the page wrong for the game.
func (s *Server) notices(p *peer) {
	// One owed a welcome is told behind it: the soundbites go by the new game's IDs.
	if p.gone || p.owed > 0 {
		return
	}
	try := func(tell *bool, typ, v byte) {
		if !*tell {
			return
		}
		select {
		case p.out <- outMsg{typ, []byte{v}}:
			*tell = false
		default:
		}
	}
	try(&p.tellDiff, MsgDiff, uint8(s.world.Diff))
	try(&p.tellWaves, MsgWaves, uint8(s.world.LastWave))
	try(&p.tellBites, MsgSoundbites, s.biteMask())
}

// Exec carries out a player's command on the world, all but a restart, a change of
// difficulty and a longer game, which need the server. It returns what to tell the player on
// success. The playtests drive the world through it, so bots and fuzzers take the path a
// client does.
func Exec(w *game.World, pl *game.Player, c Cmd) (string, error) {
	var msg string
	var err error
	switch c.Op {
	case OpMove, OpAttackMove:
		switch {
		case !pl.Alive:
		case c.Op == OpMove && c.A == 1:
			err = w.WalkTo(pl, c.X, c.Y)
		default:
			w.MoveTo(pl, c.X, c.Y, c.Op == OpAttackMove)
		}
	case OpAttack:
		if pl.Alive {
			err = w.AttackCreep(pl, c.T)
		}
	case OpStop, OpHold:
		w.Stop(pl, c.Op == OpHold)
	case OpAbility:
		err = w.Cast(pl, int(c.A), c.X, c.Y)
	case OpBuyAbility:
		if err = w.BuyAbility(pl, int(c.A)); err == nil {
			msg = fmt.Sprintf("%s → level %d", game.AbilityName(int(c.A), pl.Abil[c.A].Lv), pl.Abil[c.A].Lv)
		}
	case OpBuyWeapon:
		if err = w.BuyWeapon(pl, game.WeaponKind(c.A)); err == nil {
			msg = fmt.Sprintf("bought the %s", game.Weapons[c.A].Name)
		}
	case OpUpgrade:
		if err = w.Upgrade(pl, game.WeaponKind(c.A), game.Track(c.B)); err == nil {
			msg = fmt.Sprintf("%s %s → level %d", game.Weapons[c.A].Name, game.TrackNames[c.B], pl.Weapons[c.A].Lv[c.B])
		}
	case OpGear:
		if err = w.BuyGear(pl, game.Gear(c.A)); err == nil {
			msg = fmt.Sprintf("%s → level %d", game.GearNames[c.A], pl.Gear[c.A])
		}
	case OpSelect:
		err = w.Select(pl, game.WeaponKind(c.A))
	case OpReload:
		w.Reload(pl)
	case OpReady:
		w.SetReady(pl, c.A == 1)
	case OpBuild:
		if !pl.Alive {
			err = errors.New("you are down")
		} else {
			err = w.OrderBuildFacing(pl, game.StructKind(c.A), int(c.X), int(c.Y), c.B)
		}
	case OpRepair:
		if pl.Alive {
			err = w.OrderRepair(pl, int(c.T))
		}
	case OpFixAll:
		var rebuilt, mended int
		if rebuilt, mended, err = w.FixAll(pl); err == nil {
			msg = fixed(rebuilt, mended)
		}
	case OpLoot:
		if pl.Alive {
			err = w.OrderLoot(pl, int(c.T))
		}
	case OpTaunt:
		err = w.Taunt(pl, c.A)
	case OpSprint:
		w.SetSprint(pl, c.A == 1)
	case OpPause:
		w.TogglePause(pl)
	case OpPing:
		err = w.Ping(pl, c.X, c.Y, game.PingKind(c.A))
	case OpSteer:
		if pl.Alive {
			w.Steer(pl, float32(c.A)*(2*math.Pi/256), c.B == 1)
		}
	case OpMedkit:
		err = w.UseMedkit(pl)
	case OpBuyMedkit:
		if err = w.BuyMedkit(pl); err == nil {
			msg = fmt.Sprintf("bought a medkit · %d carried", pl.Medkits)
		}
	case OpFlare:
		err = w.DropFlare(pl)
	case OpBuyFlare:
		if err = w.BuyFlare(pl); err == nil {
			msg = fmt.Sprintf("bought a flare · %d carried", pl.Flares)
		}
	case OpBuyGoggles:
		if err = w.BuyGoggles(pl); err == nil {
			msg = "night vision goggles on: you see by night as by day"
		}
	case OpRevive:
		err = w.OrderRevive(pl, int(c.T))
	case OpBoard:
		err = w.OrderBoard(pl)
	case OpGate:
		if pl.Alive {
			err = w.OrderGate(pl, int(c.T))
		}
	case OpPayIn:
		err = w.PayIn(pl)
	case OpEvolve:
		err = w.Evolve(pl, int(c.T), c.A)
	case OpOverload:
		err = w.Overload(pl)
	case OpEvolveWeapon:
		err = w.EvolveWeapon(pl, game.WeaponKind(c.A), c.B)
	case OpPickBlade:
		err = w.PickBlade(pl, game.WeaponKind(c.A))
	case OpPickWeapon:
		err = w.PickOffer(pl, game.WeaponKind(c.A))
	case OpDeeper:
		err = w.SearchDeeper(pl, int(c.T))
	case OpDropWeapon:
		err = w.DropWeapon(pl, game.WeaponKind(c.A))
	case OpPickup:
		if pl.Alive {
			err = w.OrderPickup(pl, c.T)
		}
	case OpUpgradeStruct:
		si := int(c.T)
		if err = w.UpgradeStruct(pl, si, game.Track(c.A)); err == nil {
			st := &w.Structs[si]
			if game.Structs[st.Kind].Turret {
				msg = fmt.Sprintf("%s: %s → %d", game.Structs[st.Kind].Name, game.TurretTrackNames[c.A], st.Lv[c.A])
			} else {
				msg = fmt.Sprintf("%s → level %d", game.Structs[st.Kind].Name, st.Level)
			}
		}
	case OpSell:
		var g int32
		if g, err = w.Sell(pl, int(c.T)); err == nil {
			msg = fmt.Sprintf("sold for %d gold", g)
		}
	case OpGive:
		if err = w.Give(pl, int(c.A), int32(c.T)); err == nil {
			msg = fmt.Sprintf("gave %s %d gold", w.Players[c.A].Name, c.T)
		}
	case OpChat:
		if t := ChatLine(c.Text); t != "" {
			w.Notes = append(w.Notes, game.Note{Text: pl.Name + ": " + t, Level: game.NoteChat})
		}
	}
	return msg, err
}

// restart begins a new game, on the same map or on a new one.
func (s *Server) restart(same bool) {
	seed, on := uint64(time.Now().UnixNano()), "a new map"
	if same {
		seed, on = s.world.Seed, "the same map"
	}
	old := s.world
	nw := old.Restart(seed)
	s.world = nw
	// The new game has only those connected, numbered again (game.World.Restart): each peer,
	// bot and soundbite follows its player by login, and the welcome says the new ID.
	byLogin := map[string]*game.Player{}
	for _, p := range nw.Players {
		byLogin[p.Login] = p
	}
	var bites [game.MaxPlayers][]byte
	for _, p := range old.Players {
		if np := byLogin[p.Login]; np != nil && p.Connected {
			bites[np.ID] = s.bites[p.ID]
		}
	}
	s.bites = bites
	// Nothing sent about the old map is a base for the new one: every peer gets a key frame.
	s.enc = Encoder{}
	s.overTold = false
	s.epoch++
	s.hist = nil
	for _, p := range s.peers {
		p.player = byLogin[p.player.Login]
		p.needKey = true
		p.dropKey = false // the keyframe now is for the new map, not a catch-up
		p.applied = noSeq
		// Over UDP it could arrive before the welcome and be dropped as of a map to come.
		p.keyTCP = true
		p.owed++
		s.welcomed(p)
	}
	// The bots keep their survivors, under their new IDs, and start the new game fresh.
	for i, b := range s.bots {
		s.bots[i] = s.newBot(byLogin[old.Players[b.ID].Login].ID)
	}
	s.cfg.Log("restarted on %s", on)
}

// welcomed sends a player the welcomes a restart owes them, as far as their queue has room, and
// says whether they have them all: until then they get no frame. A queue full at the restart, of
// frames behind the MVP's soundbite on a slow link, is tried again each tick; one that never
// drains ends as ever, by the writer's deadline. Each restart has a welcome of its own, though
// one overtook another, as a client counts the epochs by them (frameFlow.welcome).
func (s *Server) welcomed(p *peer) bool {
	for p.owed > 0 {
		// Only the tick loop fills the queue, so room seen here is still there for the send.
		if len(p.out) == cap(p.out) {
			return false
		}
		p.out <- s.welcome(p)
		p.owed--
		// The welcome says the difficulty and the last wave; after it, who has a soundbite,
		// by the new IDs.
		p.tellDiff, p.tellWaves, p.tellBites = false, false, true
		s.notices(p)
	}
	return true
}

func (s *Server) tick() {
	now := time.Now()
	// With nobody connected the world holds where it is: a game nobody is in is not played,
	// by the bots either. The gap is not a tick running late, and the first tick back is
	// measured from itself.
	if len(s.peers) == 0 {
		if !s.holding {
			s.holding = true
			s.cfg.Log("nobody is connected: the game holds")
			s.publishInfo()
		}
		s.lastTick = time.Time{}
		return
	}
	if s.holding {
		s.holding = false
		if s.world.Tick > 0 {
			s.cfg.Log("the game carries on")
		}
	}
	if !s.lastTick.IsZero() {
		s.tickGap.Add(now, float64(now.Sub(s.lastTick))/float64(time.Millisecond))
	}
	s.lastTick = now
	s.playBots()
	w := s.world
	w.Step()
	for _, n := range w.Notes {
		s.cfg.Log("%s", n.Text)
	}
	if w.Phase == game.PhaseOver && !s.overTold {
		s.overTold = true
		s.sendMVPSound(w)
		if s.cfg.GameOver != nil {
			s.cfg.GameOver(s.gameEnd(w))
		}
	}
	for _, t := range w.Toasts {
		for _, p := range s.peers {
			if p.player.ID == t.Player {
				s.toast(p, t.Level, "%s", t.Text)
			}
		}
	}
	delta := s.enc.Delta(w, w.AtArmory)
	s.seq++
	seq := s.seq
	// Each form of this tick's frame is made once, when the first player needs it.
	var shared, keyFrame []byte
	sharedF := func() []byte {
		if shared == nil {
			shared = append([]byte(nil), delta...)
		}
		return shared
	}
	keyF := func() []byte {
		if keyFrame == nil {
			keyFrame = append([]byte(nil), s.enc.Key(w, w.AtArmory)...)
		}
		return keyFrame
	}
	tf := tickFrames{udp: udpFrames{s: s, seq: seq, delta: sharedF, key: keyF}}
	s.sentAt[seq%uint32(len(s.sentAt))].seq, s.sentAt[seq%uint32(len(s.sentAt))].at = seq, now
	for _, p := range s.peers {
		if !s.welcomed(p) {
			continue
		}
		s.sendFrame(p, &tf, now)
		s.notices(p)
	}
	if len(s.byTok) > 0 {
		s.remember(seq, delta)
	}
	if now.Sub(s.lastStats) >= 2*time.Second {
		s.sendStats(now)
	}
	if w.Tick%game.TickRate == 0 {
		s.publishInfo()
	}
}

// tickFrames is a tick's frame in every form a player may be sent it, each made once, when the
// first player needs it.
type tickFrames struct {
	udp               udpFrames
	sharedSeq, keySeq []byte
}

// sendFrame sends a player this tick's frame: a keyframe if it needs one, over UDP if its
// frames go that way and the frame fits, over TCP if not.
func (s *Server) sendFrame(p *peer, tf *tickFrames, now time.Time) {
	uf := &tf.udp
	s.checkUDP(p, now)
	key := p.needKey
	// A big keyframe goes over TCP for this tick; the player stays on UDP.
	if p.udpOn && !(key && (p.keyTCP || keyOverTCP(uf.keyDgs()))) {
		dgs := uf.deltaDgs()
		if key {
			dgs = uf.keyDgs()
		}
		if s.sendUDP(p, dgs) {
			s.sent(p, key, false, uf.seq, now)
			return
		}
		// Back on TCP the frame is a keyframe: datagrams just before may still be lost.
		s.udpFallback(p, now, "a frame too large for datagrams")
		key = p.needKey
	}
	var m outMsg
	switch {
	case p.seqFrames && key:
		if tf.keySeq == nil {
			tf.keySeq = encodeSeqFrame(uf.seq, uf.key())
		}
		m = outMsg{MsgSeqFrame, tf.keySeq}
	case p.seqFrames:
		if tf.sharedSeq == nil {
			tf.sharedSeq = encodeSeqFrame(uf.seq, uf.delta())
		}
		m = outMsg{MsgSeqFrame, tf.sharedSeq}
	case key:
		m = outMsg{MsgFrame, uf.key()}
	default:
		m = outMsg{MsgFrame, uf.delta()}
	}
	select {
	case p.out <- m:
		s.sent(p, key, true, uf.seq, now)
	default:
		// The client is behind: drop frames until its queue drains, then resync. An ack
		// waits for a frame that gets through.
		p.needKey = true
		p.dropKey = true
		p.dropped++
	}
	p.qMax = max(p.qMax, len(p.out))
}

// gameEnd reads how the game in w ended. It only reads the world, so the game plays the same.
func (s *Server) gameEnd(w *game.World) GameEnd {
	e := GameEnd{Wave: w.Best, LastWave: w.LastWave, Kills: w.TotalKills, Evac: w.Evac.Stage == game.EvacGone, Uncalled: w.Evac.Uncalled}
	bot := map[uint8]bool{}
	for _, b := range s.bots {
		bot[b.ID] = true
	}
	for _, p := range w.Players {
		e.Players = append(e.Players, p.Name)
		if bot[p.ID] {
			e.Bots++
		}
		if p.Aboard {
			e.Aboard++
		}
	}
	return e
}

// sent notes that a player was sent this tick's frame, numbered seq, a keyframe if key, over
// TCP if tcp, and queues the ack of its commands.
func (s *Server) sent(p *peer, key, tcp bool, seq uint32, now time.Time) {
	w := s.world
	p.needKey = false
	if key {
		p.keyAt, p.keyTCP = now, false
		p.keySeq, p.keyByTCP = seq, tcp
		if p.dropKey {
			p.resyncs++
			p.dropKey = false
		}
	}
	// Behind its frame, so the ack never reaches the client before what it acks. A frame
	// over UDP may still be overtaken; the client holds the ack until its frame is in.
	if p.seqDirty {
		select {
		case p.out <- outMsg{MsgAck, Ack{Seq: p.seq, Tick: uint32(w.Tick)}.encode()}:
			p.seqDirty = false
		default:
		}
	}
}

// sendStats tells each player how the host's link to them is doing; see Stats.
func (s *Server) sendStats(now time.Time) {
	s.lastStats = now
	q, _ := s.tickGap.Quantiles(now, 0.5, 0.99, 1)
	tenths := func(ms float64) uint16 { return uint16(min(max(math.Round(ms*10), 0), 65535)) }
	for _, p := range s.peers {
		st := Stats{Dropped: p.dropped, Resyncs: p.resyncs, QMax: uint8(min(p.qMax, 255)), QCap: uint8(min(cap(p.out), 255)),
			TickP50: tenths(q[0]), TickP99: tenths(q[1]), TickMax: tenths(q[2])}
		select {
		case p.out <- outMsg{MsgStats, st.encode()}:
			p.qMax = 0
		default:
		}
	}
}

func (s *Server) publishInfo() {
	w := s.world
	var names []string
	for _, p := range w.Players {
		if p.Connected {
			names = append(names, p.Name)
		}
	}
	s.info.Store(&Info{Proto: Proto, Version: s.cfg.Version, Host: s.cfg.Host, Owner: s.cfg.Owner, Players: names,
		Max: game.MaxPlayers, Wave: w.Wave, Diff: w.Diff.String(), Mode: w.Mode.String(), Phase: w.Phase.String(), Creeps: len(w.Creeps), Started: s.started.Unix()})
}

// Ops a client can ask for.
const (
	OpBuyWeapon uint8 = iota + 1
	OpUpgrade
	OpGear
	OpSelect
	OpReload
	OpReady
	OpBuild // A kind, B facing (0-7, for a kind placed facing a way), X Y tile
	OpUpgradeStruct
	OpSell
	OpRestart // A 1 for the same map, 0 for a new one
	OpChat
	OpMove       // X Y; A 1: picked on the map, checked and snapped (game.World.WalkTo)
	OpAttackMove // X Y
	OpAttack     // T creep id
	OpStop
	OpHold
	OpRepair     // T structure index
	OpAbility    // A slot, X Y
	OpBuyAbility // A slot
	OpLoot       // T site index
	OpTaunt      // A the line chosen, i+1 for line i, 0 the pages' walk (game.TauntChoice)
	OpRevive     // T player id
	OpSprint     // A 1 held, 0 let go
	OpPause      // toggles
	OpPing       // A kind, X Y
	OpSteer      // A angle in 256ths of a turn, B 1 walking, 0 let go
	OpMedkit     // use one
	OpBuyMedkit
	OpDifficulty // A difficulty; the host only
	OpDropWeapon // A weapon kind
	OpPickup     // T the weapon on the ground's id
	OpBuyGoggles
	OpFixAll // rebuild every ghost and repair everything, between waves or in one
	OpBoard  // get aboard the evac Huey on the pad
	OpGive   // A player id, T gold
	OpGate   // T structure index: walk to the gate and open or shut it
	OpPayIn  // put 100 gold into the generator's next tier
	OpEvolve // T structure index, A branch 1 or 2
	OpOverload
	OpEvolveWeapon // A a legendary's weapon kind, B branch 1 or 2
	OpPickBlade    // A the weapon kind a blades game's survivor starts with
	OpExtendWaves  // the last wave one step up the ladder; the host only
	OpFlare        // drop one
	OpBuyFlare
	OpPickWeapon // A the weapon kind taken from a choice of two found (game.World.PickOffer)
	OpDeeper     // T the site just searched: search it again, loudly (game.World.SearchDeeper)

	// NumOps is one past the last op, not an op: keep it last, and the fuzzers in
	// internal/playtest send every op there is.
	NumOps
)

// Cmd is a discrete request from a player. X and Y are tiles, sent to 1/8; T names a creep
// or a structure. Seq counts a client's commands, wrapping; the host acks the last one it
// applied (MsgAck), so a client can tell which of its orders a frame already shows.
type Cmd struct {
	Op, A, B uint8
	X, Y     float32
	T        uint16
	Text     string
	Seq      uint16
}

// MaxChat is the most bytes of a chat line the host keeps.
const MaxChat = 200

// ChatLine is a chat line as the host keeps it: valid UTF-8, trimmed, and at most MaxChat
// bytes, cut at a rune boundary.
func ChatLine(s string) string {
	s = strings.TrimSpace(strings.ToValidUTF8(s, ""))
	if len(s) <= MaxChat {
		return s
	}
	n := MaxChat
	for n > 0 && !utf8.RuneStart(s[n]) {
		n--
	}
	return strings.TrimSpace(s[:n])
}

func (c Cmd) encode() []byte {
	var b enc
	b.u8(c.Op)
	b.u8(c.A)
	b.u8(c.B)
	b.u16(qpos(c.X))
	b.u16(qpos(c.Y))
	b.u16(c.T)
	b.str(c.Text)
	b.u16(c.Seq)
	return b.b
}

func decodeCmd(p []byte) (Cmd, error) {
	d := &dec{b: p}
	c := Cmd{Op: d.u8(), A: d.u8(), B: d.u8(), X: unq(d.u16()), Y: unq(d.u16()), T: d.u16(), Text: d.str(), Seq: d.u16()}
	return c, d.err
}

// fixed says what a FixAll did.
func fixed(rebuilt, mended int) string {
	var parts []string
	if rebuilt > 0 {
		parts = append(parts, fmt.Sprintf("rebuilt %d", rebuilt))
	}
	if mended > 0 {
		parts = append(parts, fmt.Sprintf("repaired %d", mended))
	}
	return strings.Join(parts, " · ")
}
