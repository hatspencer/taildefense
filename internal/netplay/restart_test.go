package netplay

import (
	"context"
	"math/rand/v2"
	"net"
	"strings"
	"testing"
	"time"

	"taildefense/internal/game"
)

// closeConn is a player's TCP connection that only notes it was closed.
type closeConn struct {
	net.Conn
	closed bool
}

func (c *closeConn) Close() error { c.closed = true; return nil }

// A restart finds a player's queue full: the MVP's soundbite is still going down a slow link,
// the frames behind it. The player stays, and once there is room is sent a welcome for each
// restart, as a client counts the host's epochs by them, then who has a soundbite, then a
// keyframe. Nothing of the new game goes ahead of its welcome.
func TestARestartWaitsForAFullQueue(t *testing.T) {
	for _, restarts := range []int{1, 2} {
		s := slotServer(0)
		c := &closeConn{}
		p := &peer{name: "slow", conn: c, seqFrames: true, applied: noSeq, out: make(chan outMsg, outCap), result: make(chan error, 1)}
		p.id.Login = "slow"
		s.join(p)
		if err := <-p.result; err != nil {
			t.Fatal(err)
		}
		welcomed(t, p) // the join's
		s.bites[p.player.ID] = []byte{1}
		for range 2 * outCap {
			s.tick()
		}
		if len(p.out) != cap(p.out) {
			t.Fatalf("%d of %d queued before the restart", len(p.out), cap(p.out))
		}
		old := s.seq
		for range restarts {
			s.restart(false)
			// Still stuck: ticks pass, and what a notice says changes.
			for range 10 {
				s.tick()
			}
			s.tellBites()
		}
		if c.closed {
			t.Fatal("the host hung up on a player whose queue was full")
		}
		// The writer is slow still: it takes two messages a tick, the old game's first.
		var flow frameFlow
		welcomes, bites := 0, -1
		for i := range 2 * outCap {
			if i%2 == 0 {
				s.tick()
			}
			m := <-p.out
			switch m.typ {
			case MsgWelcome:
				wel, err := DecodeWelcome(m.payload)
				if err != nil {
					t.Fatal(err)
				}
				if wel.Seed != s.world.Seed || wel.You != p.player.ID {
					t.Fatalf("welcomed to seed %d as %d, not %d as %d", wel.Seed, wel.You, s.world.Seed, p.player.ID)
				}
				welcomes++
				bites = -1
				flow.welcome(Msg{Type: m.typ, Payload: m.payload})
			case MsgSoundbites:
				bites = int(m.payload[0])
			case MsgSeqFrame:
				sf, err := decodeSeqFrame(m.payload)
				if err != nil {
					t.Fatal(err)
				}
				if sf.seq > old && welcomes != restarts {
					t.Fatalf("a frame of the new game after %d of %d welcomes", welcomes, restarts)
				}
				flow.frame(sf.seq, sf.p, false)
			}
		}
		if welcomes != restarts || flow.epoch != s.epoch {
			t.Fatalf("%d welcomes for %d restarts, epoch %d of %d", welcomes, restarts, flow.epoch, s.epoch)
		}
		if bites != 1<<p.player.ID {
			t.Fatalf("soundbites %b after the last welcome", bites)
		}
		if !flow.valid || flow.wantKey {
			t.Fatalf("no keyframe after the welcome: valid %v, wants one %v", flow.valid, flow.wantKey)
		}
	}
}

// The same over real sockets: a player whose link stands still from the game's end presses
// Restart, then reads on. They are still in the game, and get the new one.
func TestASlowPlayerGetsTheRestartedGame(t *testing.T) {
	t.Parallel()
	full, slow := make(chan bool, 1), make(chan *peer, 1)
	var s *Server
	ready := make(chan struct{})
	// The host logs a chat line and a restart from its tick goroutine, so the world and the
	// peers may be touched there.
	log := func(f string, a ...any) {
		switch {
		case strings.HasPrefix(f, "restarted"):
			p := s.peers[0]
			full <- len(p.out) == cap(p.out)
			_ = p.conn.(*idleConn).Conn.(*net.TCPConn).SetWriteBuffer(1 << 20) // the link is well again
		case f == "%s" && len(a) == 1 && a[0] == "me: fall":
			<-ready
			// Little room in the kernel, and an MVP's soundbite that does not compress, so the
			// writer is stuck in it.
			_ = s.peers[0].conn.(*idleConn).Conn.(*net.TCPConn).SetWriteBuffer(128 << 10)
			rng := rand.New(rand.NewPCG(1, 2))
			b := make([]byte, 1<<20)
			for i := range b {
				b[i] = byte(rng.Uint32())
			}
			s.bites[0] = b
			s.world.Players[0].Kills = 10
			s.world.Structs[s.world.Core].HP = 0
		}
	}
	// On the tick goroutine too, the soundbite just queued. The queue is filled at once, not by
	// a second of frames: the writer has only so long for the soundbite, and a busy machine
	// ticks late.
	over := func(GameEnd) {
		p := s.peers[0]
		for len(p.out) < cap(p.out) {
			p.out <- outMsg{MsgStats, nil}
		}
		slow <- p
	}
	s, err := Listen(ServerConfig{Addrs: []string{"127.0.0.1:0"}, Seed: 3, Version: "test", Host: "box", LocalLogin: "me", LocalName: "me",
		NoUDP: true, Log: log, GameOver: over})
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	close(ready)
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()
	c, br, bw, err := dial(ctx, s.Addrs()[0], Hello{Proto: Proto, Name: "me", Version: "test"})
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	_ = c.Conn.(*net.TCPConn).SetReadBuffer(128 << 10)
	_ = c.SetDeadline(time.Now().Add(60 * time.Second))
	send := func(cmd Cmd) {
		if err := writeMsg(bw, MsgCmd, cmd.encode()); err != nil {
			t.Fatal(err)
		}
		if err := bw.Flush(); err != nil {
			t.Fatal(err)
		}
	}
	if typ, _, err := readMsg(br); err != nil || typ != MsgWelcome {
		t.Fatalf("joined with %d: %v", typ, err)
	}
	send(Cmd{Op: OpChat, Text: "fall"})
	var p *peer
	select {
	case p = <-slow:
	case <-ctx.Done():
		t.Fatal("the game did not end")
	}
	// Nothing is read. The writer takes what is ahead of the soundbite and stops in it, and
	// the frames after fill what room that made.
	for n := 0; n < 10; n++ {
		if len(p.out) < cap(p.out) {
			n = 0
		}
		if ctx.Err() != nil {
			t.Fatal("the queue never filled")
		}
		time.Sleep(10 * time.Millisecond)
	}
	send(Cmd{Op: OpRestart, A: 1})
	select {
	case f := <-full:
		if !f {
			t.Fatal("the queue was not full at the restart")
		}
	case <-ctx.Done():
		t.Fatal("no restart")
	}
	_ = c.Conn.(*net.TCPConn).SetReadBuffer(1 << 20)
	var r *Replica
	for frames := 0; frames < 10; {
		typ, b, err := readMsg(br)
		if err != nil {
			t.Fatalf("the host let the player go over a restart: %v", err)
		}
		switch {
		case typ == MsgWelcome:
			wel, err := DecodeWelcome(b)
			if err != nil {
				t.Fatal(err)
			}
			if r != nil {
				t.Fatal("welcomed twice for one restart")
			}
			r = NewReplica(wel.W, wel.H, wel.Terrain, wel.You, wel.Seed)
		case typ == MsgFrame && r != nil:
			if err := r.Apply(b); err != nil || !r.Synced {
				t.Fatalf("frame %d after the welcome: %v, synced %v", frames, err, r.Synced)
			}
			if r.Phase == game.PhaseOver {
				t.Fatal("a frame of the old game after the welcome")
			}
			frames++
		}
	}
}
