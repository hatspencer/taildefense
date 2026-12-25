// Package web is the game as a player sees it: a page in the browser, served by td on this
// machine, talking to td over a WebSocket. td relays to the host over the tailnet, so the
// host still sees a tailnet peer it can whois, and the browser never leaves localhost.
//
//	browser ──WebSocket, localhost──▶ td ──TCP, and UDP for frames, tailnet──▶ host
//
// The page is the client in web/, built into dist/ and embedded here.
package web

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"embed"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"html"
	"io/fs"
	"math"
	"mime"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"taildefense/internal/config"
	"taildefense/internal/game"
	"taildefense/internal/netplay"
	"taildefense/internal/tailnet"
)

//go:embed all:dist
var dist embed.FS

// The music under dist/music is Ogg Opus, which Go's own table of types does not know, and
// a machine's mime.types may not either; served as anything else, a nosniff browser may
// refuse it. The same goes for the HUD's font under dist/fonts.
func init() {
	_ = mime.AddExtensionType(".ogg", "audio/ogg")
	_ = mime.AddExtensionType(".woff2", "font/woff2")
}

// Options are how a player joins a game in the browser.
type Options struct {
	Addr    string // the host, host:port; netplay.DefaultPort is added when missing
	Name    string // display name; the host may shorten it
	Version string // this build, sent in the hello
	Host    string // what to call the host in the page
	Hosting bool   // this td is the host: leaving ends the game for everyone
	Hint    string // how friends join, for the page
	// TauntLines is the player's TAUNTS, sent in the hello: the lines their survivor shouts,
	// heard by everyone. nil sends none, which the host takes as game.DefaultTauntLines.
	TauntLines *uint16
	// TauntFavourite is the name of the line a double tap of J shouts (game.TauntLines), the
	// TAUNT_FAVOURITE setting; "" is a random one. For the page alone: the taunt it sends
	// carries the line.
	TauntFavourite string
	// Status is an optional line for the page, such as who is connected, asked every 2 s.
	Status func() string
	// Browser is the BROWSER setting to open the page with; "" opens nothing.
	Browser string
	// Ready is called once the page is served and the browser started, before anything
	// waits on a browser. The caller says where the game is.
	Ready func(Page)
	// Log, when set, takes a line about the link worth telling the player in the terminal,
	// such as the frames moving from UDP to TCP and back.
	Log func(format string, a ...any)
	// Notice is shown in the page once it is up, such as that td is out of date.
	Notice string
	// KeepShot, when set, is handed the final scoreboard's PNG once the page's picture of it is
	// kept on disk (shot.go), with the wave the game reached: the host posts it to Slack. It
	// must return at once; the slice is the caller's to keep.
	KeepShot func(png []byte, wave int)
	// Volume is the page's sound, 0 (off) to 100, the VOLUME setting. SaveVolume, when set,
	// keeps a volume the player chose in the page's menu, so the next game starts with it.
	Volume     int
	SaveVolume func(int) error
	// Music is the page's music, 0 (off) to 100 of the volume, the MUSIC setting; SaveMusic
	// keeps it as SaveVolume does the volume.
	Music     int
	SaveMusic func(int) error
	// Reticle is whether the page draws the reticle on the ground under the cursor, the
	// RETICLE setting, and ReticleSize its size in percent, RETICLE_SIZE, 0 for the default;
	// SaveReticle and SaveReticleSize keep them as SaveVolume does the volume.
	Reticle         bool
	ReticleSize     int
	SaveReticle     func(bool) error
	SaveReticleSize func(int) error
	// Soundbite is this player's MP3 (the END_SOUND setting, already checked), sent to the host
	// once on joining and played for everyone when this player is the game's MVP; nil for none.
	Soundbite []byte
	// Listen overrides where the page is served, for tests.
	Listen string
	// PathTo says how packets reach the host's address, for the page's link badge; nil is
	// tailnet.PathTo, which answers loopback as local without asking tailscale. Tests stand
	// in for tailscale here.
	PathTo func(ctx context.Context, ip string) (path, via string, err error)
}

// Page is where the game is being served, for the terminal to say.
type Page struct {
	URL     string // the game, for any browser
	Opened  string // where Browser opened it, such as "Google Chrome, full screen"; "" for nowhere
	OpenErr error  // why it was not opened, nil when it was or nothing was asked
	Links   []Link // one per installed browser: following it starts the game there
}

// Link starts the game in one browser when followed, in whatever browser follows it: a
// terminal hyperlink opens the system's browser, which asks td to start this one.
type Link struct {
	Browser Browser
	URL     string
}

// Result is how a session ended.
type Result struct {
	Wave   int    // the wave reached
	Best   int    // waves survived, when the game was lost
	Kills  uint64 // this player's kills
	Reason string // why the session ended: "left", or the host's last word
}

// browser is one page's connection; only the newest is kept. What goes to the page waits in
// three queues, sent in this order: what must arrive, in order (the welcome, the terrain, the
// end, what changes the game); what may be dropped when the page is behind (acks, the link's
// readouts, the status line); and the newest frames.
type browser struct {
	ws    *wsConn
	out   chan []byte // binary frames; the newest wins when the page is slow
	text  chan []byte // droppable text
	mu    sync.Mutex
	must  [][]byte      // must arrive; a leading 0 marks a binary message
	wake  chan struct{} // a token when must has something
	gone  chan struct{}
	ready bool // welcome and terrain queued
}

func newBrowser(ws *wsConn) *browser {
	return &browser{ws: ws, out: make(chan []byte, 4), text: make(chan []byte, 64),
		wake: make(chan struct{}, 1), gone: make(chan struct{})}
}

// push queues a message that must arrive. The queue has no bound: a page that stops reading is
// hung up on by the socket's write deadline, and the session forgets it.
func (b *browser) push(p []byte) {
	b.mu.Lock()
	b.must = append(b.must, p)
	b.mu.Unlock()
	select {
	case b.wake <- struct{}{}:
	default:
	}
}

// next takes the oldest message that must arrive, if any.
func (b *browser) next() ([]byte, bool) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if len(b.must) == 0 {
		return nil, false
	}
	p := b.must[0]
	b.must[0] = nil
	b.must = b.must[1:]
	return p, true
}

// forget drops the frames and droppable text still waiting for the page: on a restart they are
// the last game's, and would reach the page after the new game's welcome.
func (b *browser) forget() {
	for {
		select {
		case <-b.out:
		case <-b.text:
		default:
			return
		}
	}
}

type inbound struct {
	b   *browser
	msg []byte
	err error // the page went away
}

// Run joins the game and serves it to the browser until the player leaves, the host goes
// away, or ctx ends.
func Run(ctx context.Context, o Options) (Result, error) {
	dctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	cl, wel, err := netplay.Dial(dctx, o.Addr, netplay.Hello{Name: o.Name, Version: o.Version, UDP: true, TauntLines: o.TauntLines})
	cancel()
	if err != nil {
		return Result{}, err
	}
	defer cl.Close()
	if len(o.Soundbite) > 0 {
		// Off to the side: a megabyte to a host far away must not hold up the page. It holds
		// the connection while it goes, so the session's own writes go through toHost.
		go func() { _ = cl.SendSoundbite(o.Soundbite) }()
	}

	listen := o.Listen
	if listen == "" {
		listen = "127.0.0.1:0"
	}
	ln, err := net.Listen("tcp", listen)
	if err != nil {
		return Result{}, fmt.Errorf("serve the game page: %w", err)
	}
	if ta, ok := ln.Addr().(*net.TCPAddr); !ok || !ta.IP.IsLoopback() {
		ln.Close()
		return Result{}, fmt.Errorf("the game page must be served on loopback, not %s", ln.Addr())
	}
	token := newToken()
	port := ln.Addr().(*net.TCPAddr).Port
	conns := make(chan *browser)
	in := make(chan inbound, 64)
	done := make(chan struct{})
	defer close(done)
	url := fmt.Sprintf("http://127.0.0.1:%d/#%s", port, token)
	var browsers launcher
	srv := &http.Server{Handler: handler(token, port, conns, in, done, &browsers, url, o.KeepShot), ReadHeaderTimeout: 10 * time.Second}
	go func() { _ = srv.Serve(ln) }()
	defer srv.Close()
	defer browsers.closeSoon(1500 * time.Millisecond)

	page := Page{URL: url}
	if o.Browser != "" {
		page.Opened, page.OpenErr = browsers.open(o.Browser, url)
	}
	for _, b := range Browsers() {
		page.Links = append(page.Links, Link{b, fmt.Sprintf("http://127.0.0.1:%d/launch/%s?token=%s", port, b.ID, token)})
	}
	if o.Ready != nil {
		o.Ready(page)
	}

	s := &session{o: o, cl: cl, up: sendToHost(cl, done), askKey: cl.Resync, start: time.Now(), cmds: newCmdLog(), net: newNetStats()}
	s.reset(wel)
	status := time.NewTicker(2 * time.Second)
	defer status.Stop()
	echo := time.NewTicker(time.Second)
	defer echo.Stop()
	// How packets reach the host. Soon after joining, as the echoes and frames have made
	// tailscale pick a path by then, and every pathEvery after. The lookup runs the tailscale
	// CLI, so it goes in a goroutine, one at a time, and the loop only takes its answer.
	pathT := time.NewTimer(pathFirst)
	defer pathT.Stop()
	paths := make(chan *pathMsg, 1)
	pctx, pcancel := context.WithCancel(ctx)
	defer pcancel()
	defer func() {
		if s.b != nil {
			close(s.b.out)
		}
	}()
	for {
		select {
		case <-ctx.Done():
			s.end("td was stopped in the terminal")
			return s.result("left"), nil
		case b := <-conns:
			if s.b != nil {
				s.say(s.b, map[string]any{"t": "end", "reason": "the game was opened in another tab"})
				close(s.b.out)
			}
			s.b = b
			s.greet()
		case m := <-in:
			if m.b != s.b {
				continue
			}
			if m.err != nil {
				close(s.b.out)
				s.b = nil
				continue
			}
			if s.command(m.msg) {
				s.end("you left the game")
				return s.result("left"), nil
			}
		case m, ok := <-cl.Msgs():
			if !ok || m.Err != nil {
				reason := "the host ended the game or went away"
				if ok && m.Err != nil {
					reason = m.Err.Error()
				}
				s.end(reason)
				return s.result(reason), nil
			}
			if reason := s.hostSafely(m, o.Log); reason != "" {
				s.end(reason)
				return s.result(reason), nil
			}
		case <-status.C:
			if o.Status != nil && s.b != nil {
				s.text(s.b, map[string]any{"t": "status", "text": o.Status()})
			}
			// How the frames come, said in the terminal whenever it changes, so a player
			// whose game stutters can tell what the link was doing at the time.
			if via := cl.Transport(); via != s.net.via {
				if o.Log != nil {
					o.Log("frames from the host come over %s", via)
				}
				s.net.via = via
			}
			if s.b != nil && s.b.ready {
				s.text(s.b, s.net.msg(time.Now()))
			}
		case <-pathT.C:
			go func() { paths <- lookupPath(pctx, o) }()
		case p := <-paths:
			pathT.Reset(pathEvery)
			if p != nil {
				s.path = p
				if s.b != nil && s.b.ready {
					s.text(s.b, p)
				}
			}
		case <-echo.C:
			// Time since start, which the host sends back: monotonic, unlike the wall clock.
			// Then a count, so an echo that never comes back is noticed.
			// One still waiting to go (the soundbite going up) is not followed by another.
			if len(s.up.echoes) == 0 {
				p := binary.LittleEndian.AppendUint64(nil, uint64(time.Since(s.start)))
				s.up.echoes <- binary.LittleEndian.AppendUint32(p, s.net.echo())
			}
		}
	}
}

// toHost writes the session's commands and echoes to the host from a goroutine of its own. A
// write waits for the connection, which the soundbite holds for as long as a megabyte takes to
// go up a slow link; the session goes on sending the page its frames meanwhile, and the
// commands go in order once the connection is free.
type toHost struct {
	cmds   chan netplay.Cmd
	echoes chan []byte // one at a time: only the session sends, and only when it is empty
}

// hostWriter is the half of netplay.Client toHost writes with.
type hostWriter interface {
	Send(netplay.Cmd) error
	Echo([]byte) error
}

func sendToHost(cl hostWriter, done <-chan struct{}) *toHost {
	h := &toHost{cmds: make(chan netplay.Cmd, 1024), echoes: make(chan []byte, 1)}
	go func() {
		for {
			select {
			case c := <-h.cmds:
				_ = cl.Send(c)
			case p := <-h.echoes:
				_ = cl.Echo(p)
			case <-done:
				return
			}
		}
	}()
	return h
}

type session struct {
	o      Options
	cl     *netplay.Client
	up     *toHost
	askKey func() bool // asks the host for a keyframe: netplay.Client.Resync, which never waits
	start  time.Time   // the zero the echoes are timed from
	wel    netplay.Welcome
	r      *netplay.Replica
	b      *browser
	enc    viewEncoder
	core   point
	cmds   *cmdLog   // commands relayed, awaiting their acks
	net    *netStats // for the page's F3 readout
	path   *pathMsg  // how packets reach the host, last asked; nil until known
	bites  uint8     // a bit per player ID with a soundbite, as the host last said
	carpet bool      // whether the page has been told of carpet bombing
}

// bitesMsg is the page's soundbites message; see web/PROTOCOL.md.
type bitesMsg struct {
	T       string `json:"t"`
	Players uint8  `json:"players"`
}

const (
	pathFirst = 2 * time.Second
	pathEvery = 10 * time.Second
)

// pathMsg is the page's path message; see web/PROTOCOL.md.
type pathMsg struct {
	T    string `json:"t"`
	Path string `json:"path"`
	Via  string `json:"via,omitempty"`
}

// lookupPath asks how packets reach the host at o.Addr, nil when nobody can say, such as
// with tailscale not installed or a host on a LAN. A MagicDNS name is resolved first; the
// first of its addresses tailscale knows answers.
func lookupPath(ctx context.Context, o Options) *pathMsg {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	pathTo := o.PathTo
	if pathTo == nil {
		pathTo = tailnet.PathTo
	}
	host, _, err := net.SplitHostPort(o.Addr)
	if err != nil {
		host = strings.Trim(o.Addr, "[]")
	}
	ips := []string{host}
	if net.ParseIP(host) == nil {
		if ips, err = net.DefaultResolver.LookupHost(ctx, host); err != nil {
			return nil
		}
	}
	for _, ip := range ips {
		if path, via, err := pathTo(ctx, ip); err == nil {
			return &pathMsg{T: "path", Path: path, Via: via}
		}
	}
	return nil
}

func (s *session) reset(wel netplay.Welcome) {
	s.wel = wel
	s.r = netplay.NewReplica(wel.W, wel.H, wel.Terrain, wel.You, wel.Seed)
	if s.b != nil {
		s.b.ready = false
		s.b.forget()
	}
}

// hostSafely is host, with a message td cannot read ending the game rather than td: a frame
// from a broken or hostile host that panics in decoding gives a reason to end the session
// with, "" when the message was taken.
func (s *session) hostSafely(m netplay.Msg, log func(string, ...any)) (reason string) {
	defer func() {
		if p := recover(); p != nil {
			if log != nil {
				log("message %d from the host broke td: %v", m.Type, p)
			}
			reason = "the host sent a frame td could not read"
		}
	}()
	s.host(m)
	return ""
}

// host takes one message from the host.
func (s *session) host(m netplay.Msg) {
	switch m.Type {
	case netplay.MsgWelcome:
		// The host restarted, on a new map or the same one.
		if wel, err := netplay.DecodeWelcome(m.Payload); err == nil {
			s.reset(wel)
		}
	case netplay.MsgFrame:
		s.net.frame(time.Now())
		err := s.r.Apply(m.Payload)
		// A frame that failed may have changed the replica partway, and the deltas after it
		// have no base: ask for a keyframe with each frame until one is in (Resync asks at
		// most every 500 ms).
		if s.r.Broken && s.askKey != nil {
			s.askKey()
		}
		if err != nil || !s.r.Synced {
			return
		}
		if s.b == nil {
			s.r.Drain()
			return
		}
		if !s.b.ready {
			s.greet()
		}
		if s.b.ready && s.carpet != s.r.Carpet {
			s.carpet = s.r.Carpet
			s.say(s.b, abilitiesMsg(s.wel.Diff, s.carpet))
		}
		if !offer(s.b.out, append([]byte(nil), s.enc.frame(s.r)...)) {
			s.net.pageDrop++
		}
	case netplay.MsgAck:
		a, err := netplay.DecodeAck(m.Payload)
		if err != nil {
			return
		}
		now := time.Now()
		r := s.cmds.ack(a.Seq, now)
		for _, ms := range r.ms {
			s.net.ackMs.Add(now, ms)
		}
		if s.b != nil && s.b.ready {
			am := map[string]any{"t": "ack", "wire": a.Seq, "tick": a.Tick}
			if r.page != nil {
				am["seq"] = *r.page
			}
			if len(r.ms) > 0 {
				am["ms"] = math.Round(r.ms[len(r.ms)-1]*10) / 10
			}
			s.text(s.b, am)
		}
	case netplay.MsgStats:
		if st, err := netplay.DecodeStats(m.Payload); err == nil {
			s.net.host = &st
		}
	case netplay.MsgDiff:
		// The host changed the difficulty: the page's welcome follows it.
		if len(m.Payload) == 1 {
			s.wel.Diff = game.Difficulty(m.Payload[0])
			if s.b != nil && s.b.ready {
				s.say(s.b, difficultyMsg(s.wel.Diff, s.carpet))
			}
		}
	case netplay.MsgWaves:
		// The host extended the game: the page's welcome follows it, and a page that loads
		// later is welcomed with the new last wave.
		if len(m.Payload) == 1 {
			s.wel.LastWave = int(m.Payload[0])
			if s.b != nil && s.b.ready {
				s.say(s.b, map[string]any{"t": "lastWave", "lastWave": s.wel.LastWave})
			}
		}
	case netplay.MsgSoundbites:
		// Who has a soundbite: the page waits for the MVP's at the end only if they have one.
		if mask, err := netplay.DecodeSoundbites(m.Payload); err == nil {
			s.bites = mask
			if s.b != nil && s.b.ready {
				s.say(s.b, bitesMsg{"soundbites", mask})
			}
		}
	case netplay.MsgMVPSound:
		// The MVP's soundbite, checked as this machine's own setting is: anything else is
		// dropped, and the page plays its own cue.
		id, mp3, err := netplay.DecodeMVPSound(m.Payload)
		if err != nil {
			if s.o.Log != nil {
				s.o.Log("%v; the page plays its own cue", err)
			}
			return
		}
		if s.b != nil && s.b.ready {
			s.send(s.b, append([]byte{viewSoundbite, id}, mp3...))
		}
	case netplay.MsgEcho:
		// The round trip to the host, for the page's F3 readout.
		if len(m.Payload) == 12 {
			now := time.Now()
			rtt := now.Sub(s.start) - time.Duration(binary.LittleEndian.Uint64(m.Payload))
			s.net.echoed(binary.LittleEndian.Uint32(m.Payload[8:]), rtt, now)
			if s.b != nil && s.b.ready {
				s.text(s.b, map[string]any{"t": "net", "rtt": math.Round(rtt.Seconds()*1e4) / 10})
			}
		}
	case netplay.MsgToast:
		level, text := netplay.DecodeToast(m.Payload)
		if s.b != nil {
			s.say(s.b, map[string]any{"t": "toast", "level": level, "text": text})
		}
	}
}

// offer queues a frame for the page. With the queue full the page is behind, and the oldest
// frame waiting is dropped rather than this one: each frame is the whole world, so the newest
// is the one worth having, and after a stall the page goes on from now, not from frames
// already a queue old. It reports whether nothing was dropped. Only the session sends on out,
// so the room made is there for the frame.
func offer(out chan []byte, f []byte) bool {
	select {
	case out <- f:
		return true
	default:
	}
	select {
	case <-out:
	default:
	}
	select {
	case out <- f:
	default:
	}
	return false
}

// greet sends a page the welcome and the terrain, once the replica has a keyframe to say
// where the generator is.
func (s *session) greet() {
	b := s.b
	if b == nil || b.ready || !s.r.Synced {
		return
	}
	for _, st := range s.r.Structs {
		if st.Alive && st.Kind == game.SCore {
			s.core = point{float32(st.X) + float32(st.W)/2, float32(st.Y) + float32(st.H)/2}
		}
	}
	m := welcome(s.wel, s.core, s.o.Host, s.o.Hint, s.o.Hosting)
	s.carpet = s.r.Carpet
	m.Abilities = abilities(s.wel.Diff, s.carpet)
	m.Seen = seenBytes(s.r.Seen)
	m.Volume = s.o.Volume
	m.Music = s.o.Music
	m.Reticle = s.o.Reticle
	m.ReticleSize = s.o.ReticleSize
	m.TauntFavourite = s.o.TauntFavourite
	s.say(b, m)
	s.send(b, terrainMsg(s.wel.Terrain))
	s.say(b, bitesMsg{"soundbites", s.bites})
	b.ready = true
	// A tab opened later learns the path now rather than in up to pathEvery.
	if s.path != nil {
		s.text(b, s.path)
	}
	if s.o.Notice != "" {
		s.say(b, map[string]any{"t": "toast", "level": 2, "text": s.o.Notice})
	}
}

// text queues a text message that may be dropped when the page is behind: an ack, the link's
// readouts, the status line, each soon followed by a newer one.
func (s *session) text(b *browser, v any) {
	p, err := json.Marshal(v)
	if err != nil {
		return
	}
	select {
	case b.text <- p:
	default:
	}
}

// say queues a text message that must arrive, such as the welcome or the end.
func (s *session) say(b *browser, v any) {
	if p, err := json.Marshal(v); err == nil {
		b.push(p)
	}
}

// send queues a binary message that must arrive, such as the terrain.
func (s *session) send(b *browser, p []byte) {
	b.push(append([]byte{0}, p...))
}

func (s *session) end(reason string) {
	if s.b == nil {
		return
	}
	s.say(s.b, map[string]any{"t": "end", "reason": reason})
	// Give the writer a moment to deliver it before the socket goes.
	select {
	case <-s.b.gone:
	case <-time.After(300 * time.Millisecond):
	}
}

func (s *session) result(reason string) Result {
	res := Result{Wave: s.r.Wave, Best: s.r.Best, Reason: reason}
	if me := s.r.Me(); me != nil {
		res.Kills = me.Kills
	}
	return res
}

// cmd is a command from the page; see web/PROTOCOL.md.
type cmd struct {
	Op     string  `json:"op"`
	X      float32 `json:"x"`
	Y      float32 `json:"y"`
	TX     int     `json:"tx"`
	TY     int     `json:"ty"`
	ID     int     `json:"id"`
	S      int     `json:"s"`
	Site   int     `json:"site"`
	P      int     `json:"p"`
	Slot   int     `json:"slot"`
	Kind   int     `json:"kind"`
	Facing int     `json:"facing"`
	W      int     `json:"w"`
	Track  int     `json:"track"`
	Branch int     `json:"branch"`
	G      int     `json:"g"`
	Gold   int     `json:"gold"`
	On     bool    `json:"on"`
	Map    bool    `json:"map"` // move: picked on the map
	V      int     `json:"v"`
	Text   string  `json:"text"`
	// taunt: the line chosen on the wheel, from 0; absent is the walk over the lines on.
	Line *int `json:"line"`
	// The page's own count for the command, echoed in its ack; optional.
	Seq *float64 `json:"seq"`
}

func u8(v int) uint8   { return uint8(min(max(v, 0), 255)) }
func u16(v int) uint16 { return uint16(min(max(v, 0), 65535)) }

// command relays one command from the page to the host. It reports whether the player left.
func (s *session) command(p []byte) bool {
	var c cmd
	if err := json.Unmarshal(p, &c); err != nil {
		return false
	}
	var nc netplay.Cmd
	switch c.Op {
	case "leave":
		return true
	case "volume":
		// This machine's own setting: kept here, never sent to the host.
		s.o.Volume = min(max(c.V, 0), 100)
		if s.o.SaveVolume != nil {
			_ = s.o.SaveVolume(s.o.Volume)
		}
		return false
	case "music":
		s.o.Music = min(max(c.V, 0), 100)
		if s.o.SaveMusic != nil {
			_ = s.o.SaveMusic(s.o.Music)
		}
		return false
	case "reticle":
		s.o.Reticle = c.On
		if s.o.SaveReticle != nil {
			_ = s.o.SaveReticle(s.o.Reticle)
		}
		return false
	case "reticleSize":
		s.o.ReticleSize = min(max(c.V, config.MinReticleSize), config.MaxReticleSize)
		if s.o.SaveReticleSize != nil {
			_ = s.o.SaveReticleSize(s.o.ReticleSize)
		}
		return false
	case "move":
		nc = netplay.Cmd{Op: netplay.OpMove, X: c.X, Y: c.Y}
		if c.Map {
			nc.A = 1
		}
	case "amove":
		nc = netplay.Cmd{Op: netplay.OpAttackMove, X: c.X, Y: c.Y}
	case "attack":
		nc = netplay.Cmd{Op: netplay.OpAttack, T: u16(c.ID)}
	case "stop":
		nc = netplay.Cmd{Op: netplay.OpStop}
	case "hold":
		nc = netplay.Cmd{Op: netplay.OpHold}
	case "ability":
		nc = netplay.Cmd{Op: netplay.OpAbility, A: u8(c.Slot), X: c.X, Y: c.Y}
	case "build":
		nc = netplay.Cmd{Op: netplay.OpBuild, A: u8(c.Kind), B: u8(c.Facing & 7), X: float32(c.TX), Y: float32(c.TY)}
	case "repair":
		nc = netplay.Cmd{Op: netplay.OpRepair, T: u16(c.S)}
	case "fixAll":
		nc = netplay.Cmd{Op: netplay.OpFixAll}
	case "loot":
		nc = netplay.Cmd{Op: netplay.OpLoot, T: u16(c.Site)}
	case "upgradeStruct":
		nc = netplay.Cmd{Op: netplay.OpUpgradeStruct, T: u16(c.S), A: u8(c.Track)}
	case "sell":
		nc = netplay.Cmd{Op: netplay.OpSell, T: u16(c.S)}
	case "buyWeapon":
		nc = netplay.Cmd{Op: netplay.OpBuyWeapon, A: u8(c.W)}
	case "upgrade":
		nc = netplay.Cmd{Op: netplay.OpUpgrade, A: u8(c.W), B: u8(c.Track)}
	case "gear":
		nc = netplay.Cmd{Op: netplay.OpGear, A: u8(c.G)}
	case "buyAbility":
		nc = netplay.Cmd{Op: netplay.OpBuyAbility, A: u8(c.Slot)}
	case "select":
		nc = netplay.Cmd{Op: netplay.OpSelect, A: u8(c.W)}
	case "reload":
		nc = netplay.Cmd{Op: netplay.OpReload}
	case "taunt":
		nc = netplay.Cmd{Op: netplay.OpTaunt}
		// Line i goes as i+1, so 0 stays the walk; one past the lines the host takes as the
		// walk too (game.TauntChoice).
		if c.Line != nil && *c.Line >= 0 && *c.Line < game.NumTauntLines {
			nc.A = uint8(*c.Line + 1)
		}
	case "ping":
		nc = netplay.Cmd{Op: netplay.OpPing, A: u8(c.Kind), X: c.X, Y: c.Y}
	case "pause":
		nc = netplay.Cmd{Op: netplay.OpPause}
	case "sprint":
		nc = netplay.Cmd{Op: netplay.OpSprint}
		if c.On {
			nc.A = 1
		}
	case "steer":
		// X is the angle in radians; On false lets go.
		a := math.Mod(float64(c.X), 2*math.Pi)
		if a < 0 {
			a += 2 * math.Pi
		}
		nc = netplay.Cmd{Op: netplay.OpSteer, A: uint8(int(math.Round(a/(2*math.Pi)*256)) & 255)}
		if c.On {
			nc.B = 1
		}
	case "medkit":
		nc = netplay.Cmd{Op: netplay.OpMedkit}
	case "difficulty":
		nc = netplay.Cmd{Op: netplay.OpDifficulty, A: u8(c.Kind)}
	case "extendWaves":
		nc = netplay.Cmd{Op: netplay.OpExtendWaves}
	case "buyMedkit":
		nc = netplay.Cmd{Op: netplay.OpBuyMedkit}
	case "flare":
		nc = netplay.Cmd{Op: netplay.OpFlare}
	case "buyFlare":
		nc = netplay.Cmd{Op: netplay.OpBuyFlare}
	case "buyGoggles":
		nc = netplay.Cmd{Op: netplay.OpBuyGoggles}
	case "revive":
		nc = netplay.Cmd{Op: netplay.OpRevive, T: u16(c.P)}
	case "drop":
		nc = netplay.Cmd{Op: netplay.OpDropWeapon, A: u8(c.W)}
	case "pickup":
		nc = netplay.Cmd{Op: netplay.OpPickup, T: u16(c.ID)}
	case "board":
		nc = netplay.Cmd{Op: netplay.OpBoard}
	case "give":
		nc = netplay.Cmd{Op: netplay.OpGive, A: u8(c.P), T: u16(c.Gold)}
	case "gate":
		nc = netplay.Cmd{Op: netplay.OpGate, T: u16(c.S)}
	case "payIn":
		nc = netplay.Cmd{Op: netplay.OpPayIn}
	case "evolve":
		nc = netplay.Cmd{Op: netplay.OpEvolve, T: u16(c.S), A: u8(c.Track)}
	case "overload":
		nc = netplay.Cmd{Op: netplay.OpOverload}
	case "evolveWeapon":
		nc = netplay.Cmd{Op: netplay.OpEvolveWeapon, A: u8(c.W), B: u8(c.Branch)}
	case "pickBlade":
		nc = netplay.Cmd{Op: netplay.OpPickBlade, A: u8(c.W)}
	case "pickWeapon":
		nc = netplay.Cmd{Op: netplay.OpPickWeapon, A: u8(c.W)}
	case "deeper":
		nc = netplay.Cmd{Op: netplay.OpDeeper, T: u16(c.Site)}
	case "ready":
		nc = netplay.Cmd{Op: netplay.OpReady}
		if c.On {
			nc.A = 1
		}
	case "restart":
		nc = netplay.Cmd{Op: netplay.OpRestart}
		if c.On {
			nc.A = 1
		}
	case "chat":
		t := netplay.ChatLine(c.Text)
		if t == "" {
			return false
		}
		nc = netplay.Cmd{Op: netplay.OpChat, Text: t}
	default:
		return false
	}
	s.cmds.sent(&nc, c.Seq, time.Now())
	// Past 1024 commands waiting, the session waits for the host too, rather than lose one.
	s.up.cmds <- nc
	return false
}

func newToken() string {
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

// fromPage reports whether a request is this page's own: it has the token, and no other
// server's Origin. It answers one that is not.
func fromPage(w http.ResponseWriter, r *http.Request, token string, origins map[string]bool) bool {
	if subtle.ConstantTimeCompare([]byte(r.URL.Query().Get("token")), []byte(token)) != 1 {
		http.Error(w, "wrong token", http.StatusForbidden)
		return false
	}
	if o := r.Header.Get("Origin"); o != "" && !origins[o] {
		http.Error(w, "foreign origin", http.StatusForbidden)
		return false
	}
	return true
}

// handler serves the page and the socket. The socket wants the token from the page's URL
// and an Origin of this server: any other page open in the browser could otherwise drive
// the game, or read it.
func handler(token string, port int, conns chan<- *browser, in chan<- inbound, done <-chan struct{}, browsers *launcher, url string, keep func([]byte, int)) http.Handler {
	mux := http.NewServeMux()
	// A launch link from the terminal: start the game in that browser, full screen. It needs
	// the token too, or any page could start browsers.
	mux.HandleFunc("/launch/{id}", func(w http.ResponseWriter, r *http.Request) {
		if subtle.ConstantTimeCompare([]byte(r.URL.Query().Get("token")), []byte(token)) != 1 {
			http.Error(w, "wrong token", http.StatusForbidden)
			return
		}
		b, ok := FindBrowser(r.PathValue("id"))
		if !ok {
			http.Error(w, "no such browser here", http.StatusNotFound)
			return
		}
		msg := "Opening the game in " + describe(b) + ". This tab can go."
		if err := browsers.launch(b, url); err != nil {
			msg = "Could not start " + b.Name + ": " + err.Error()
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		fmt.Fprintf(w, launchPage, html.EscapeString(msg))
	})
	origins := map[string]bool{
		"http://127.0.0.1:" + strconv.Itoa(port): true,
		"http://localhost:" + strconv.Itoa(port): true,
	}
	mux.HandleFunc("POST /shot", saveShot(token, origins, keep))
	mux.HandleFunc("GET /flags", readFlags(token, origins))
	mux.HandleFunc("POST /flags", saveFlag(token, origins))
	mux.HandleFunc("/ws", func(w http.ResponseWriter, r *http.Request) {
		if o := r.Header.Get("Origin"); o != "" && !origins[o] {
			http.Error(w, "foreign origin", http.StatusForbidden)
			return
		}
		got := r.URL.Query().Get("token")
		wrong := subtle.ConstantTimeCompare([]byte(got), []byte(token)) != 1
		ws, err := upgrade(w, r)
		if err != nil {
			return
		}
		// A wrong token is this page from an earlier td, or a link from another game. Refused
		// before the handshake, the browser would see only 1006, the same as td being away for
		// a moment, and the page would retry for ever; a 1008 close tells it to stop.
		if wrong {
			ws.refuse(1008, "refused by td: this link is from another game")
			return
		}
		b := newBrowser(ws)
		select {
		case conns <- b:
		case <-done:
			ws.close()
			return
		}
		// Only once the session has the tab: one that comes as it ends has nobody to close
		// its frames, and its writer would wait for them for good.
		go b.writer()
		go func() {
			for {
				op, msg, err := ws.read()
				if op != opText && err == nil {
					continue
				}
				select {
				case in <- inbound{b: b, msg: msg, err: err}:
				case <-done:
					ws.close()
					return
				}
				if err != nil {
					return
				}
			}
		}()
	})
	files, err := fs.Sub(dist, "dist")
	if err != nil {
		panic(err)
	}
	static := http.FileServerFS(files)
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if _, err := fs.Stat(files, "index.html"); err != nil {
			w.Header().Set("Content-Type", "text/plain; charset=utf-8")
			w.WriteHeader(http.StatusServiceUnavailable)
			fmt.Fprintln(w, "This td was built without its browser client. Build it with ./build.sh build.")
			return
		}
		w.Header().Set("Cache-Control", "no-cache")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		static.ServeHTTP(w, r)
	})
	return mux
}

// writer sends the page its messages: what must arrive first (binary marked by a leading 0),
// then droppable text, then the newest frame.
func (b *browser) writer() {
	defer close(b.gone)
	defer b.ws.close()
	for {
		if p, ok := b.next(); ok {
			if err := b.writeQueued(p); err != nil {
				return
			}
			continue
		}
		select {
		case p := <-b.text:
			if err := b.writeQueued(p); err != nil {
				return
			}
			continue
		default:
		}
		select {
		case <-b.wake:
		case p := <-b.text:
			if err := b.writeQueued(p); err != nil {
				return
			}
		case f, ok := <-b.out:
			if !ok {
				// Flush what is left, such as the end message, then hang up.
				for {
					p, ok := b.next()
					if !ok {
						select {
						case p, ok = <-b.text:
						default:
						}
					}
					if !ok {
						_ = b.ws.write(opClose, nil)
						return
					}
					if b.writeQueued(p) != nil {
						return
					}
				}
			}
			if err := b.ws.write(opBinary, f); err != nil {
				return
			}
		}
	}
}

func (b *browser) writeQueued(p []byte) error {
	if len(p) > 0 && p[0] == 0 {
		return b.ws.write(opBinary, p[1:])
	}
	return b.ws.write(opText, p)
}

// launchPage is what the tab a launch link opened shows, briefly: it closes itself where the
// browser lets it.
const launchPage = `<!doctype html><meta charset="utf-8"><title>taildefense</title>
<body style="margin:0;display:grid;place-items:center;height:100vh;background:#16140f;color:#d8cfb4;font:16px monospace">
<p>%s</p><script>setTimeout(() => window.close(), 1200)</script>`

// seenBytes packs the ground found so far a bit per tile, tile 0 in the low bit of byte 0.
func seenBytes(s game.Seen) []byte {
	if s == nil {
		return nil
	}
	b := make([]byte, 0, len(s)*8)
	for _, v := range s {
		b = binary.LittleEndian.AppendUint64(b, v)
	}
	return b
}
