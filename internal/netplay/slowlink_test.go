package netplay

import (
	"bufio"
	"bytes"
	"compress/flate"
	"context"
	"fmt"
	"math/rand/v2"
	"net"
	"strings"
	"sync"
	"testing"
	"time"

	"taildefense/internal/endsound"
	"taildefense/internal/game"
	"taildefense/internal/netsim"
)

// slowIdle is the idle wait of these tests, and slowRate a link in bytes a second on which a
// full soundbite takes four times that while its bytes never stop for long.
const (
	slowIdle = 500 * time.Millisecond
	slowRate = 512 << 10
)

// fullBite is a soundbite as large as one may be, near enough: 160 kbps frames at 48 kHz, their
// bodies noise, so the host's deflate takes nothing off it.
func fullBite(t *testing.T) []byte {
	t.Helper()
	rng := rand.New(rand.NewPCG(1, 2))
	b := make([]byte, endsound.MaxBytes/480*480)
	for i := range b {
		b[i] = byte(rng.Uint32())
	}
	for i := 0; i < len(b); i += 480 {
		copy(b[i:], []byte{0xFF, 0xFB, 0xA4, 0x00})
	}
	if _, err := endsound.Check(b); err != nil {
		t.Fatalf("the test's soundbite %v", err)
	}
	return b
}

// logLines is a host's log for a test to look through.
type logLines struct {
	mu sync.Mutex
	b  strings.Builder
}

func (l *logLines) add(f string, a ...any) {
	l.mu.Lock()
	defer l.mu.Unlock()
	fmt.Fprintf(&l.b, f+"\n", a...)
}

func (l *logLines) has(s string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	return strings.Contains(l.b.String(), s)
}

func slowHost(t *testing.T) (*Server, *logLines) {
	t.Helper()
	l := &logLines{}
	s, err := Listen(ServerConfig{Addrs: []string{"127.0.0.1:0"}, Seed: 3, Version: "test", Host: "box", LocalLogin: "me", LocalName: "me",
		NoUDP: true, Idle: slowIdle, Log: l.add})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(s.Close)
	return s, l
}

// A full soundbite going up a slow link takes far longer than the idle wait, and the client's
// keepalives wait behind it. Its bytes are word from the player all the same: they stay, and
// the host has the soundbite in the end.
func TestASlowSoundbiteKeepsItsPlayer(t *testing.T) {
	t.Parallel()
	s, l := slowHost(t)
	px, err := netsim.Listen(s.Addrs()[0], netsim.Profile{Bandwidth: slowRate}, netsim.Profile{}, 1)
	if err != nil {
		t.Fatal(err)
	}
	defer px.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	c, _, err := Dial(ctx, px.Addr(), Hello{Name: "me", Version: "test", Idle: slowIdle})
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	start := time.Now()
	go func() { _ = c.SendSoundbite(fullBite(t)) }()
	for {
		select {
		case m := <-c.Msgs():
			if m.Err != nil {
				t.Fatalf("dropped %v into the upload: %v (host said so: %v)", time.Since(start), m.Err, l.has("nothing from me"))
			}
			if m.Type == MsgSoundbites && m.Payload[0] != 0 {
				if d := time.Since(start); d < 2*slowIdle {
					t.Fatalf("the upload took %v: not the slow link this test is for", d)
				}
				return
			}
		case <-ctx.Done():
			t.Fatal("the soundbite never arrived")
		}
	}
}

// A player whose bytes stop partway through a soundbite is gone, as one who says nothing is.
func TestASoundbiteThatStopsLosesItsPlayer(t *testing.T) {
	t.Parallel()
	s, l := slowHost(t)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	c, br, bw, err := dial(ctx, s.Addrs()[0], Hello{Proto: Proto, Name: "me", Version: "test"})
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	if typ, _, err := readMsg(br); err != nil || typ != MsgWelcome {
		t.Fatalf("joined with %d: %v", typ, err)
	}
	var whole bytes.Buffer
	_ = writeMsg(&whole, MsgSoundbite, fullBite(t))
	if _, err := bw.Write(whole.Bytes()[:whole.Len()/2]); err != nil {
		t.Fatal(err)
	}
	if err := bw.Flush(); err != nil {
		t.Fatal(err)
	}
	for !l.has("nothing from me for " + slowIdle.String()) {
		if ctx.Err() != nil {
			t.Fatal("a player whose soundbite stopped halfway is still in the game")
		}
		time.Sleep(20 * time.Millisecond)
	}
}

// The MVP's soundbite goes from the host to a player whose link takes it slowly, for longer
// than a write may wait: all of it arrives. A player who takes none of it is let go.
func TestTheHostWritesToASlowPlayer(t *testing.T) {
	t.Parallel()
	bite := append([]byte{0}, fullBite(t)...)
	run := func(read func(net.Conn)) (took time.Duration, written bool) {
		s := &Server{}
		near, far := net.Pipe() // no buffer: a write waits for its reader
		defer far.Close()
		c := &idleConn{Conn: near, writeWait: slowIdle * 2 / 3}
		p := &peer{conn: c, out: make(chan outMsg, 2)}
		p.out <- outMsg{MsgMVPSound, bite}
		bw := bufio.NewWriterSize(c, 64<<10)
		zw, _ := flate.NewWriter(bw, flate.BestSpeed)
		done := make(chan struct{})
		start := time.Now()
		go func() {
			s.writer(p, zw, bw)
			close(done)
		}()
		if read != nil {
			read(far)
			written = true
			close(p.out)
		}
		select {
		case <-done:
		case <-time.After(10 * time.Second):
			t.Fatal("the writer is still waiting on its player")
		}
		return time.Since(start), written
	}

	var got []byte
	var err error
	took, _ := run(func(far net.Conn) {
		var typ byte
		typ, got, err = readMsgMax(bufio.NewReader(flate.NewReader(&slowReader{r: far})), hostLimit)
		if err == nil && typ != MsgMVPSound {
			t.Errorf("message %d", typ)
		}
	})
	if err != nil || !bytes.Equal(got, bite) {
		t.Errorf("cut off after %v with %d of %d bytes: %v", took, len(got), len(bite), err)
	} else if took < 2*slowIdle {
		t.Errorf("the write took %v: not the slow link this test is for", took)
	}

	if took, _ := run(nil); took > 4*slowIdle {
		t.Errorf("a player who takes nothing was let go only after %v", took)
	}
}

// slowReader reads at slowRate, a little at a time.
type slowReader struct{ r net.Conn }

func (s *slowReader) Read(p []byte) (int, error) {
	n, err := s.r.Read(p[:min(len(p), 4<<10)])
	time.Sleep(time.Duration(n) * time.Second / slowRate)
	return n, err
}

// The MVP's soundbite comes down a slow link for longer than the idle wait: the client stays,
// and gets it whole. A host that stops partway through is gone.
func TestAClientWaitsForASlowSoundbite(t *testing.T) {
	t.Parallel()
	bite := append([]byte{0}, fullBite(t)...)
	join := func(t *testing.T, send func(c net.Conn, whole []byte)) *Client {
		ln, err := net.Listen("tcp", "127.0.0.1:0")
		if err != nil {
			t.Fatal(err)
		}
		quit := make(chan struct{})
		t.Cleanup(func() { close(quit); ln.Close() })
		w := game.NewGame(3, game.DiffNormal)
		pl, _ := w.Join("me", "me")
		hs := &Server{world: w, cfg: ServerConfig{Version: "test"}}
		go func() {
			c, err := ln.Accept()
			if err != nil {
				return
			}
			defer c.Close()
			if _, _, err := readMsgMax(bufio.NewReader(c), func(byte) uint64 { return maxHello }); err != nil {
				return
			}
			var b bytes.Buffer
			zw, _ := flate.NewWriter(&b, flate.BestSpeed)
			wel := hs.welcome(&peer{player: pl})
			_ = writeMsg(zw, wel.typ, wel.payload)
			_ = zw.Flush()
			_, _ = c.Write(b.Bytes())
			b.Reset()
			_ = writeMsg(zw, MsgMVPSound, bite)
			_ = zw.Flush()
			send(c, b.Bytes())
			<-quit // and then nothing, the connection open
		}()
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		c, _, err := Dial(ctx, ln.Addr().String(), Hello{Name: "me", Version: "test", Idle: slowIdle})
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(c.Close)
		return c
	}
	next := func(t *testing.T, c *Client) Msg {
		select {
		case m := <-c.Msgs():
			return m
		case <-time.After(15 * time.Second):
			t.Fatal("still waiting on the host")
			return Msg{}
		}
	}

	t.Run("slow", func(t *testing.T) {
		t.Parallel()
		c := join(t, func(c net.Conn, whole []byte) {
			for len(whole) > 0 {
				n := min(len(whole), 4<<10)
				if _, err := c.Write(whole[:n]); err != nil {
					return
				}
				whole = whole[n:]
				time.Sleep(time.Duration(n) * time.Second / slowRate)
			}
		})
		start := time.Now()
		m := next(t, c)
		if m.Err != nil || m.Type != MsgMVPSound || !bytes.Equal(m.Payload, bite) {
			t.Fatalf("after %v: message %d of %d bytes, %v", time.Since(start), m.Type, len(m.Payload), m.Err)
		}
		if d := time.Since(start); d < 2*slowIdle {
			t.Fatalf("the soundbite took %v: not the slow link this test is for", d)
		}
	})
	t.Run("stopped", func(t *testing.T) {
		t.Parallel()
		c := join(t, func(c net.Conn, whole []byte) { _, _ = c.Write(whole[:len(whole)/2]) })
		if m := next(t, c); m.Err == nil || !strings.Contains(m.Err.Error(), "nothing from the host") {
			t.Fatalf("message %d, %v: want the host taken for gone", m.Type, m.Err)
		}
	})
}
