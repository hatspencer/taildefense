package netplay

import (
	"bufio"
	"compress/flate"
	"context"
	"encoding/binary"
	"fmt"
	"math/rand/v2"
	"net"
	"net/netip"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"testing"
	"time"

	"taildefense/internal/game"
	"taildefense/internal/tailnet"
)

func testFrame(key bool, tick uint32) []byte {
	var b enc
	if key {
		b.u8(frameKey)
	} else {
		b.u8(0)
	}
	b.u32(tick)
	return b.b
}

// A keyframe asked for over UDP may come over TCP, seconds behind the deltas after it on a
// slow link. Those deltas wait for it, and once it is in they follow it, rather than the
// first of them being dropped to make room and the client asking for another keyframe,
// which would come as late again.
func TestDeltasWaitForASlowKeyframe(t *testing.T) {
	var f frameFlow
	f.frame(1, testFrame(true, 1), true)
	// The delta of seq 2 is lost; the next ones come, and the hole makes it want a keyframe.
	// The host makes it at seq 5, but it is a second and a half on its way over TCP.
	key := uint32(5)
	last := key + 3*game.TickRate/2
	for s := uint32(3); s <= last; s++ {
		f.frame(s, testFrame(false, s), true)
	}
	if !f.wantKey {
		t.Fatal("no keyframe wanted for the hole")
	}
	f.frame(key, testFrame(true, key), false)
	if f.wantKey || f.applied() != last {
		t.Fatalf("after the keyframe: applied %d of %d, wants another: %v", f.applied(), last, f.wantKey)
	}
}

// A delta too large for datagrams puts the player back on TCP, and the frame that goes there
// in its place is the keyframe the fallback promised, not that delta: the datagrams just
// before it may still be lost.
func TestAFallbackForABigDeltaSendsAKeyframe(t *testing.T) {
	pc, err := net.ListenUDP("udp", &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1)})
	if err != nil {
		t.Fatal(err)
	}
	defer pc.Close()
	w := newWorldWithCreeps(50)
	s := &Server{world: w, cfg: ServerConfig{Log: func(string, ...any) {}}, udps: []*net.UDPConn{pc}}
	p := &peer{name: "p", seqFrames: true, udpOn: true, udpAddr: netip.MustParseAddrPort("127.0.0.1:9"),
		out: make(chan outMsg, 8), udpAck: time.Now()}
	// Random bytes do not compress: more than maxFrags datagrams' worth.
	rng := rand.New(rand.NewPCG(1, 2))
	big := make([]byte, (maxFrags+8)*fragData)
	for i := range big {
		big[i] = byte(rng.Uint32())
	}
	s.seq = 7
	tf := tickFrames{udp: udpFrames{s: s, seq: 7, delta: func() []byte { return big },
		key: func() []byte { return s.enc.Key(w, nil) }}}
	s.sendFrame(p, &tf, time.Now())
	if p.udpOn {
		t.Fatal("still on UDP after a delta too large for it")
	}
	select {
	case m := <-p.out:
		sf, err := decodeSeqFrame(m.payload)
		if m.typ != MsgSeqFrame || err != nil {
			t.Fatalf("sent message %d: %v", m.typ, err)
		}
		if sf.p[0]&frameKey == 0 {
			t.Fatal("the frame sent over TCP after the fallback is a delta")
		}
	default:
		t.Fatal("nothing sent over TCP")
	}
	if p.needKey {
		t.Fatal("a keyframe is still wanted after one was sent")
	}
}

// A client on UDP wants a keyframe in every ack datagram until one is in. One sent over TCP
// is not lost, only slow, so the wants that come before the client says it applied it are not
// a reason for another, however long past the round trip over UDP; once it has, a want is for
// a new hole and is met.
func TestAKeyframeOverTCPIsNotSentAgainBeforeItArrives(t *testing.T) {
	pc, err := net.ListenUDP("udp", &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1)})
	if err != nil {
		t.Fatal(err)
	}
	defer pc.Close()
	w := newWorldWithCreeps(50)
	s := &Server{world: w, cfg: ServerConfig{Log: func(string, ...any) {}}, udps: []*net.UDPConn{pc}, byTok: map[uint64]*peer{}}
	from := netip.MustParseAddrPort("127.0.0.1:9")
	p := &peer{name: "p", seqFrames: true, udpOn: true, udpAddr: from, udpTok: 42, srtt: 40 * time.Millisecond,
		out: make(chan outMsg, 8)}
	s.byTok[42] = p
	t0 := time.Now()
	p.udpAck = t0
	// The keyframe goes over TCP, as one too big for datagrams or behind a welcome does.
	p.needKey, p.keyTCP = true, true
	s.seq = 10
	tf := tickFrames{udp: udpFrames{s: s, seq: 10, delta: func() []byte { return s.enc.Delta(w, nil) },
		key: func() []byte { return s.enc.Key(w, nil) }}}
	s.sendFrame(p, &tf, t0)
	if m := <-p.out; m.typ != MsgSeqFrame || p.needKey {
		t.Fatalf("the keyframe went as %d, still needed %v", m.typ, p.needKey)
	}
	want := func(applied uint32, at time.Time) {
		s.udpDatagram(udpIn{0, from, datagram{typ: dgAck, token: 42, epoch: s.epoch, seq: applied, newest: 10, flags: ackWantKey}}, at)
	}
	for i := 1; i <= 20; i++ {
		want(8, t0.Add(time.Duration(i)*50*time.Millisecond))
		if p.needKey {
			t.Fatalf("another keyframe %v after one went over TCP, before the client applied it", time.Duration(i)*50*time.Millisecond)
		}
	}
	want(10, t0.Add(time.Second+10*time.Millisecond))
	if !p.needKey {
		t.Fatal("a want after the keyframe was applied is not met")
	}
}

// flakyListener fails its first Accept as a process out of file descriptors does, then
// hands out the connections of the listener inside it.
type flakyListener struct {
	net.Listener
	failed atomic.Bool
}

func (l *flakyListener) Accept() (net.Conn, error) {
	if !l.failed.Swap(true) {
		return nil, &net.OpError{Op: "accept", Net: "tcp", Err: syscall.EMFILE}
	}
	return l.Listener.Accept()
}

// A listener that fails to accept once, for want of file descriptors, still takes players.
func TestAFailedAcceptIsNotTheEnd(t *testing.T) {
	inner, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	var mu sync.Mutex
	var lines []string
	s := &Server{done: make(chan struct{}), joinCh: make(chan *peer), cfg: ServerConfig{Log: func(f string, a ...any) {
		mu.Lock()
		lines = append(lines, fmt.Sprintf(f, a...))
		mu.Unlock()
	}}}
	s.info.Store(&Info{Proto: Proto, Host: "box"})
	s.wg.Add(1)
	go s.acceptLoop(&flakyListener{Listener: inner}, 0)
	defer func() {
		close(s.done)
		inner.Close()
		s.wg.Wait()
	}()
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	in, err := Probe(ctx, inner.Addr().String())
	if err != nil || in.Host != "box" {
		t.Fatalf("probe after a failed accept: %v, %+v", err, in)
	}
	mu.Lock()
	defer mu.Unlock()
	if len(lines) != 1 || !strings.Contains(lines[0], "too many open files") {
		t.Fatalf("logged %q", lines)
	}
}

// Any device on the tailnet can answer a probe on the game port. A reply that claims more than
// an Info could ever be is refused before anything is allocated for it: the launcher probes
// every peer, 32 at once.
func TestAProbeReplyIsSmall(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	go func() {
		c, err := ln.Accept()
		if err != nil {
			return
		}
		defer c.Close()
		if _, _, err := readMsgMax(bufio.NewReader(c), func(byte) uint64 { return maxHello }); err != nil {
			return
		}
		zw, _ := flate.NewWriter(c, flate.BestSpeed)
		var hdr [1 + binary.MaxVarintLen64]byte
		hdr[0] = MsgInfo
		n := binary.PutUvarint(hdr[1:], maxMessage)
		_, _ = zw.Write(hdr[:1+n])
		_ = zw.Flush()
		time.Sleep(2 * time.Second) // and then nothing
	}()
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	_, err = Probe(ctx, ln.Addr().String())
	if err == nil || !strings.Contains(err.Error(), "too large") {
		t.Fatalf("a probe reply of %d bytes: %v", maxMessage, err)
	}
}

// A host whose machine slept or lost its network sends nothing more and closes nothing. The
// client hears nothing for Idle and ends the game, rather than freeze until the kernel gives
// up retransmitting what it sends, minutes later.
func TestAClientLeavesASilentHost(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	w := game.NewGame(3, game.DiffNormal)
	pl, _ := w.Join("me", "me")
	hs := &Server{world: w, cfg: ServerConfig{Version: "test"}}
	quit := make(chan struct{})
	defer close(quit)
	go func() {
		c, err := ln.Accept()
		if err != nil {
			return
		}
		defer c.Close()
		if _, _, err := readMsgMax(bufio.NewReader(c), func(byte) uint64 { return maxHello }); err != nil {
			return
		}
		zw, _ := flate.NewWriter(c, flate.BestSpeed)
		wel := hs.welcome(&peer{player: pl})
		_ = writeMsg(zw, wel.typ, wel.payload)
		_ = zw.Flush()
		<-quit // and then nothing, the connection open
	}()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	c, _, err := Dial(ctx, ln.Addr().String(), Hello{Name: "me", Version: "test", Idle: 300 * time.Millisecond})
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	for {
		select {
		case m := <-c.Msgs():
			if m.Err != nil {
				if !strings.Contains(m.Err.Error(), "nothing from the host") {
					t.Fatalf("ended with %v", m.Err)
				}
				return
			}
		case <-ctx.Done():
			t.Fatal("still waiting on a host that went silent")
		}
	}
}

// A player whose machine vanished is let go once nothing has come from them for Idle, so they
// can join again, rather than stay in the game until a write to them times out; a client that
// sends nothing of its own stays, its keepalives being enough.
func TestAHostLetsASilentPlayerGo(t *testing.T) {
	var mu sync.Mutex
	var lines []string
	s, err := Listen(ServerConfig{Addrs: []string{"127.0.0.1:0"}, Seed: 3, Version: "test", Host: "box", LocalLogin: "me", LocalName: "me",
		NoUDP: true, Idle: 300 * time.Millisecond, Log: func(f string, a ...any) {
			mu.Lock()
			lines = append(lines, fmt.Sprintf(f, a...))
			mu.Unlock()
		}})
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	left := func() bool {
		mu.Lock()
		defer mu.Unlock()
		return strings.Contains(strings.Join(lines, "\n"), "nothing from me for 300ms")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	// A connection that joins and then says nothing, as a machine gone does.
	c, br, _, err := dial(ctx, s.Addrs()[0], Hello{Proto: Proto, Name: "me", Version: "test"})
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	if typ, _, err := readMsg(br); err != nil || typ != MsgWelcome {
		t.Fatalf("joined with %d: %v", typ, err)
	}
	for !left() {
		if ctx.Err() != nil {
			t.Fatal("a player who has said nothing for long past Idle is still in the game")
		}
		time.Sleep(20 * time.Millisecond)
	}
	mu.Lock()
	lines = nil
	mu.Unlock()
	// A client that sends nothing itself stays.
	cl, _, err := Dial(ctx, s.Addrs()[0], Hello{Name: "me", Version: "test", Idle: 300 * time.Millisecond})
	if err != nil {
		t.Fatal(err)
	}
	defer cl.Close()
	end := time.After(1500 * time.Millisecond)
	for {
		select {
		case m := <-cl.Msgs():
			if m.Err != nil {
				t.Fatal(m.Err)
			}
			if m.Type == MsgEcho {
				t.Fatal("the client's keepalive came back to its caller")
			}
		case <-end:
			if left() {
				mu.Lock()
				defer mu.Unlock()
				t.Fatalf("a client with nothing to say was let go: %q", lines)
			}
			return
		}
	}
}

// A frame the replica cannot read may have changed it partway: a keyframe clears the creeps
// before its records, a delta moves them before its structures. The replica no longer counts
// as synced, so no delta after goes on that base, and the next keyframe brings it back.
func TestAFrameThatFailsUnsyncsTheReplica(t *testing.T) {
	w := newWorldWithCreeps(200)
	var e Encoder
	r := NewReplica(w.W, w.H, w.Terrain, 0, w.Seed)
	if err := r.Apply(e.Key(w, nil)); err != nil {
		t.Fatal(err)
	}
	w.Step()
	d := e.Delta(w, nil)
	if err := r.Apply(d[:len(d)*2/3]); err == nil {
		t.Fatal("a delta cut short read")
	}
	if r.Synced || !r.Broken {
		t.Fatalf("after a frame that failed partway: synced %v, broken %v", r.Synced, r.Broken)
	}
	w.Step()
	if err := r.Apply(e.Delta(w, nil)); err != nil || r.Synced {
		t.Fatalf("a delta on a broken base: %v, synced %v", err, r.Synced)
	}
	w.Step()
	e.Delta(w, nil)
	if err := r.Apply(e.Key(w, nil)); err != nil || !r.Synced || r.Broken {
		t.Fatalf("the keyframe after: %v, synced %v, broken %v", err, r.Synced, r.Broken)
	}
	checkReplica(t, w, r)
}

// A client whose replica could not read a frame asks the host for a keyframe, and gets one,
// on TCP alone too; asked again at once it does not send again.
func TestResyncBringsAKeyframe(t *testing.T) {
	s, err := Listen(ServerConfig{Addrs: []string{"127.0.0.1:0"}, Seed: 3, Version: "test", Host: "box", LocalLogin: "me", LocalName: "me", NoUDP: true})
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	c, _, err := Dial(ctx, s.Addrs()[0], Hello{Name: "me", Version: "test"})
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	keys := 0
	asked := false
	start := time.Now()
	for keys < 2 {
		select {
		case m := <-c.Msgs():
			if m.Err != nil {
				t.Fatal(m.Err)
			}
			if m.Type != MsgFrame {
				continue
			}
			if m.Payload[0]&frameKey != 0 {
				keys++
			}
			// A while after the first keyframe, so the host's wait after it is over.
			if !asked && time.Since(start) > 300*time.Millisecond {
				asked = true
				if !c.Resync() {
					t.Fatal("the first resync was not sent")
				}
				if c.Resync() {
					t.Fatal("a second resync at once was sent")
				}
			}
		case <-ctx.Done():
			t.Fatalf("%d keyframes, asked %v", keys, asked)
		}
	}
}

// What only one message says, the difficulty, the last wave and who has a soundbite, reaches
// a player whose queue was full when it changed: it goes on a later tick, with what is so then.
func TestANoticeForAFullQueueIsSentLater(t *testing.T) {
	w := game.NewGame(5, game.DiffNormal)
	w.LastWave = 20
	pl, err := w.Join("me", "me")
	if err != nil {
		t.Fatal(err)
	}
	s := &Server{world: w, cfg: ServerConfig{Owner: "me", Log: func(string, ...any) {}}, byTok: map[uint64]*peer{}}
	p := &peer{name: "me", player: pl, id: tailnet.Identity{Login: "me"}, out: make(chan outMsg, 16), applied: noSeq}
	s.peers = []*peer{p}
	for len(p.out) < cap(p.out) {
		p.out <- outMsg{MsgStats, nil}
	}
	s.command(p, Cmd{Op: OpDifficulty, A: uint8(game.DiffHard)})
	s.command(p, Cmd{Op: OpExtendWaves})
	s.bites[pl.ID] = []byte{1}
	s.tellBites()
	for len(p.out) > 0 {
		<-p.out
	}
	s.tick()
	diff, waves, bites := -1, -1, -1
	for len(p.out) > 0 {
		m := <-p.out
		switch m.typ {
		case MsgDiff:
			diff = int(m.payload[0])
		case MsgWaves:
			waves = int(m.payload[0])
		case MsgSoundbites:
			bites = int(m.payload[0])
		}
	}
	if diff != int(game.DiffHard) || waves != w.LastWave || bites != 1<<pl.ID {
		t.Fatalf("after the queue drained: difficulty %d, last wave %d, soundbites %b", diff, waves, bites)
	}
	// Said once, not again every tick.
	s.tick()
	for len(p.out) > 0 {
		if m := <-p.out; m.typ == MsgDiff || m.typ == MsgWaves || m.typ == MsgSoundbites {
			t.Fatalf("message %d sent again", m.typ)
		}
	}
}
