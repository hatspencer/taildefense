package netplay

import (
	"bytes"
	"context"
	"encoding/json"
	"net"
	"os"
	"strings"
	"testing"
	"time"

	"taildefense/internal/endsound"
	"taildefense/internal/game"
)

// The host's MVP is the field report's, case for case: web/test/mvp.mts holds the page to the
// same fixture.
func TestTheMVPIsTheReports(t *testing.T) {
	b, err := os.ReadFile("../../web/test/mvp-fixture.json")
	if err != nil {
		t.Fatal(err)
	}
	var fx struct {
		Cases []struct {
			Name    string
			Players []struct {
				ID            uint8
				Flags         int
				Kills, Damage uint32
			}
			MVP int
		}
	}
	if err := json.Unmarshal(b, &fx); err != nil {
		t.Fatal(err)
	}
	if len(fx.Cases) < 5 {
		t.Fatalf("%d cases", len(fx.Cases))
	}
	for _, c := range fx.Cases {
		var ps []standing
		for _, p := range c.Players {
			ps = append(ps, standing{ID: p.ID, Connected: p.Flags&pConnected != 0, Kills: p.Kills, Damage: p.Damage})
		}
		got := -1
		if id, ok := mvp(ps); ok {
			got = int(id)
		}
		if got != c.MVP {
			t.Errorf("%s: MVP %d, want %d", c.Name, got, c.MVP)
		}
	}
}

func cue(t *testing.T) []byte {
	t.Helper()
	b, err := os.ReadFile("../../web/src/sound/cues/victory.mp3")
	if err != nil {
		t.Fatal(err)
	}
	return b
}

// bitesFrom reads the host's messages until it says who has a soundbite, or a toast, or the
// connection ends.
func bitesFrom(t *testing.T, c *Client) (mask int, toast string, ended bool) {
	t.Helper()
	deadline := time.After(3 * time.Second)
	for {
		select {
		case m, ok := <-c.Msgs():
			if !ok || m.Err != nil {
				return -1, "", true
			}
			switch m.Type {
			case MsgSoundbites:
				if m.Payload[0] != 0 {
					return int(m.Payload[0]), "", false
				}
			case MsgToast:
				_, toast = DecodeToast(m.Payload)
				return -1, toast, false
			}
		case <-deadline:
			return -1, "", false
		}
	}
}

// A player's soundbite reaches the host and everyone is told they have one; one that is not an
// MP3 is refused with a word to its sender and the game goes on; a second on the same
// connection, or one over the cap, ends the connection.
func TestASoundbiteIsUploadedOnce(t *testing.T) {
	t.Parallel()
	s, err := Listen(ServerConfig{Addrs: []string{"127.0.0.1:0"}, Seed: 3, Version: "test", Host: "box"})
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	dial := func() *Client {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		for range 50 {
			c, _, err := Dial(ctx, s.Addrs()[0], Hello{Name: "tester", Version: "test"})
			if err == nil {
				return c
			}
			time.Sleep(50 * time.Millisecond)
		}
		t.Fatal("could not join")
		return nil
	}

	c := dial()
	if err := c.SendSoundbite([]byte(strings.Repeat("not a sound ", 1000))); err != nil {
		t.Fatal(err)
	}
	if mask, toast, ended := bitesFrom(t, c); ended || mask >= 0 || !strings.Contains(toast, "not an MP3") {
		t.Fatalf("not an MP3: mask %d, toast %q, ended %v", mask, toast, ended)
	}
	// The connection had its one: a second, good or not, ends it.
	_ = c.SendSoundbite(cue(t))
	if _, _, ended := bitesFrom(t, c); !ended {
		t.Fatal("a second soundbite was taken")
	}
	c.Close()

	c = dial()
	_ = c.SendSoundbite(cue(t))
	if mask, toast, ended := bitesFrom(t, c); ended || mask != 1 {
		t.Fatalf("a good soundbite: mask %d, toast %q, ended %v", mask, toast, ended)
	}
	c.Close()

	c = dial()
	defer c.Close()
	_ = c.writeTCP(MsgSoundbite, make([]byte, endsound.MaxBytes+1))
	if _, _, ended := bitesFrom(t, c); !ended {
		t.Fatal("a soundbite over the cap was read")
	}
}

// A hand-driven host with players and no sockets, as gameover_test.go has.
func biteServer(t *testing.T, n int) (*Server, []*peer) {
	t.Helper()
	s := &Server{
		cfg:     ServerConfig{Seed: 3, Version: "test", Host: "box", Log: func(string, ...any) {}},
		world:   game.NewGame(3, game.DiffNormal),
		byTok:   map[uint64]*peer{},
		udps:    make([]*net.UDPConn, 1),
		tickGap: Window{Span: 10 * time.Second},
		started: time.Now(),
		holding: true,
	}
	s.publishInfo()
	var ps []*peer
	for i := range n {
		p := &peer{name: string(rune('a' + i)), out: make(chan outMsg, 4096), result: make(chan error, 1)}
		p.id.Login = p.name
		s.join(p)
		if err := <-p.result; err != nil {
			t.Fatal(err)
		}
		ps = append(ps, p)
	}
	return s, ps
}

// endGame drops the generator and ticks to the end, then reads what each peer was sent: the
// MVP soundbites, as (ID, MP3).
func endGame(t *testing.T, s *Server, ps []*peer) [][]mvpGot {
	t.Helper()
	w := s.world
	w.Structs[w.Core].HP = 0
	for i := 0; i < 10*game.TickRate && w.Phase != game.PhaseOver; i++ {
		s.tick()
	}
	if w.Phase != game.PhaseOver {
		t.Fatal("the game did not end")
	}
	for range 30 {
		s.tick()
	}
	out := make([][]mvpGot, len(ps))
	for i, p := range ps {
		for len(p.out) > 0 {
			m := <-p.out
			if m.typ == MsgMVPSound {
				id, mp3, err := DecodeMVPSound(m.payload)
				if err != nil {
					t.Fatal(err)
				}
				out[i] = append(out[i], mvpGot{id, mp3})
			}
		}
	}
	return out
}

type mvpGot struct {
	ID  uint8
	MP3 []byte
}

// At a game's end everyone is sent the MVP's soundbite, once, whoever's it is; an MVP with
// none sends nothing, and the page plays its own cue. A restart keeps everyone's soundbite for
// the next game's end.
func TestTheMVPsSoundbiteIsSentAtTheEnd(t *testing.T) {
	s, ps := biteServer(t, 3)
	mine := cue(t)
	s.soundbite(biteMsg{p: ps[1], mp3: mine})
	if s.biteMask() != 2 {
		t.Fatalf("mask %b", s.biteMask())
	}
	w := s.world
	w.Players[0].Kills, w.Players[1].Kills, w.Players[2].Kills = 10, 50, 20
	got := endGame(t, s, ps)
	for i := range ps {
		if len(got[i]) != 1 || got[i][0].ID != 1 || !bytes.Equal(got[i][0].MP3, mine) {
			t.Fatalf("player %d was sent %d soundbites", i, len(got[i]))
		}
	}

	// The next game: its MVP has none, so nothing is sent.
	s.restart(true)
	w = s.world
	for range 5 {
		s.tick()
	}
	w.Players[0].Kills, w.Players[1].Kills, w.Players[2].Kills = 60, 50, 20
	for i, g := range endGame(t, s, ps) {
		if len(g) != 0 {
			t.Fatalf("player %d was sent the soundbite of player %d, not the MVP's", i, g[0].ID)
		}
	}

	// And the one after: the soundbite kept over two restarts plays when its player is MVP again.
	s.restart(false)
	w = s.world
	for range 5 {
		s.tick()
	}
	w.Players[1].Kills = 99
	for i, g := range endGame(t, s, ps) {
		if len(g) != 1 || g[0].ID != 1 {
			t.Fatalf("after two restarts player %d was sent %v", i, g)
		}
	}
}

// A player back on a new connection starts without their soundbite, until they send it again;
// one who left keeps theirs, since the report still names them.
func TestASoundbiteBelongsToAConnection(t *testing.T) {
	s, ps := biteServer(t, 2)
	s.soundbite(biteMsg{p: ps[0], mp3: cue(t)})
	s.soundbite(biteMsg{p: ps[1], mp3: cue(t)})
	s.leave(ps[1])
	if s.biteMask() != 3 {
		t.Fatalf("after leaving, mask %b", s.biteMask())
	}
	back := &peer{name: "b", out: make(chan outMsg, 64), result: make(chan error, 1)}
	back.id.Login = "b"
	s.join(back)
	if err := <-back.result; err != nil {
		t.Fatal(err)
	}
	if s.biteMask() != 1 {
		t.Fatalf("back, mask %b", s.biteMask())
	}
}

func TestTheHostsSoundbiteMessagesAreBounded(t *testing.T) {
	if hostLimit(MsgMVPSound) != 1+endsound.MaxBytes || hostLimit(MsgSoundbites) != 1 || hostLimit(MsgFrame) != maxMessage {
		t.Error("the host's limits")
	}
	if msgLimit(MsgSoundbite) != endsound.MaxBytes || msgLimit(MsgCmd) != maxCmdMsg || msgLimit(MsgEcho) != maxSmallMsg {
		t.Error("a player's limits")
	}
	// Decoding checks the MP3 as the setting does.
	if _, _, err := DecodeMVPSound(append([]byte{0}, "not a sound at all, not at all"...)); err == nil {
		t.Error("a host's text was taken as a soundbite")
	}
	if _, _, err := DecodeMVPSound(append([]byte{game.MaxPlayers}, cue(t)...)); err == nil {
		t.Error("a soundbite for no player was taken")
	}
	if id, mp3, err := DecodeMVPSound(append([]byte{3}, cue(t)...)); err != nil || id != 3 || !bytes.Equal(mp3, cue(t)) {
		t.Errorf("round trip: %d %v", id, err)
	}
}
