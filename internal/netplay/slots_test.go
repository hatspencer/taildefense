package netplay

import (
	"fmt"
	"net"
	"strings"
	"testing"
	"time"

	"taildefense/internal/game"
)

// slotServer is a hand-driven host with bots and no sockets, as biteServer is.
func slotServer(bots int) *Server {
	s := &Server{
		cfg:     ServerConfig{Seed: 3, Version: "test", Host: "box", Bots: bots, Log: func(string, ...any) {}},
		world:   game.NewGame(3, game.DiffNormal),
		byTok:   map[uint64]*peer{},
		udps:    make([]*net.UDPConn, 1),
		tickGap: Window{Span: 10 * time.Second},
		started: time.Now(),
	}
	s.publishInfo()
	return s
}

// joinAs connects login to s, and says why not.
func joinAs(s *Server, login string) (*peer, error) {
	p := &peer{name: login, out: make(chan outMsg, 4096), result: make(chan error, 1)}
	p.id.Login = login
	s.join(p)
	return p, <-p.result
}

// welcomed drains what p was sent: the ID of the last welcome (-1 none), and the soundbites
// mask sent after it (-1 none).
func welcomed(t *testing.T, p *peer) (you, mask int) {
	t.Helper()
	you, mask = -1, -1
	for len(p.out) > 0 {
		m := <-p.out
		switch m.typ {
		case MsgWelcome:
			w, err := DecodeWelcome(m.payload)
			if err != nil {
				t.Fatal(err)
			}
			you, mask = int(w.You), -1
		case MsgSoundbites:
			mask = int(m.payload[0])
		}
	}
	return you, mask
}

// A host with two bots and six people is full; once people come and go, newcomers take the
// slots of those gone longest, and never a bot's or a connected player's.
func TestANewcomerTakesALeaversSlotNeverABots(t *testing.T) {
	s := slotServer(2)
	ps := map[string]*peer{}
	for i := range game.MaxPlayers - 2 {
		l := fmt.Sprintf("p%d", i)
		p, err := joinAs(s, l)
		if err != nil {
			t.Fatal(err)
		}
		ps[l] = p
	}
	if len(s.world.Players) != game.MaxPlayers || len(s.bots) != 2 {
		t.Fatalf("%d players, %d bots", len(s.world.Players), len(s.bots))
	}
	if _, err := joinAs(s, "late"); err == nil || !strings.Contains(err.Error(), "full") {
		t.Fatalf("a ninth: %v", err)
	}
	botIDs := map[uint8]bool{}
	for _, b := range s.bots {
		botIDs[b.ID] = true
	}
	// Everyone leaves but p0, one tick apart; the bots stay.
	for i := 1; i < game.MaxPlayers-2; i++ {
		s.leave(ps[fmt.Sprintf("p%d", i)])
		s.tick()
	}
	gone := ps["p1"].player.ID
	s.soundbite(biteMsg{p: ps["p0"], mp3: cue(t)})
	for i := range game.MaxPlayers {
		l := fmt.Sprintf("new%d", i)
		p, err := joinAs(s, l)
		if i >= game.MaxPlayers-2-1 {
			if err == nil {
				t.Fatalf("%s got slot %d of a game everyone is in", l, p.player.ID)
			}
			continue
		}
		if err != nil {
			t.Fatalf("%s: %v", l, err)
		}
		if botIDs[p.player.ID] || p.player.ID == ps["p0"].player.ID {
			t.Fatalf("%s took slot %d, a bot's or p0's", l, p.player.ID)
		}
		if i == 0 && p.player.ID != gone {
			t.Fatalf("the first newcomer got slot %d, not p1's %d", p.player.ID, gone)
		}
		if you, _ := welcomed(t, p); you != int(p.player.ID) {
			t.Fatalf("%s was welcomed as %d, not %d", l, you, p.player.ID)
		}
		if s.world.Players[p.player.ID] != p.player || p.player.Login != l {
			t.Fatalf("%s is not in their slot", l)
		}
	}
	if s.biteMask() != 1<<ps["p0"].player.ID {
		t.Fatalf("soundbites %b", s.biteMask())
	}
	for _, b := range s.bots {
		if l := s.world.Players[b.ID].Login; !strings.HasSuffix(l, "@bots.taildefense") {
			t.Fatalf("bot %d plays %s", b.ID, l)
		}
	}
	for range 10 {
		s.tick()
	}
	if err := s.world.Check(); err != nil {
		t.Fatal(err)
	}
}

// A restart keeps only those connected, the bots among them, numbered again: each peer is
// welcomed with its new ID and its soundbite follows it; the bots play on under theirs.
func TestARestartDropsWhoLeft(t *testing.T) {
	s := slotServer(1)
	ps := map[string]*peer{}
	for _, l := range []string{"a", "b", "c", "d"} {
		p, err := joinAs(s, l)
		if err != nil {
			t.Fatal(err)
		}
		ps[l] = p
	}
	// a 0, the bot 1, b 2, c 3, d 4.
	s.soundbite(biteMsg{p: ps["c"], mp3: cue(t)})
	s.soundbite(biteMsg{p: ps["b"], mp3: cue(t)})
	s.leave(ps["b"])
	for range 5 {
		s.tick()
	}
	w := s.world
	w.Structs[w.Core].HP = 0
	for i := 0; i < 10*game.TickRate && w.Phase != game.PhaseOver; i++ {
		s.tick()
	}
	for _, p := range ps {
		welcomed(t, p)
	}
	s.restart(true)
	nw := s.world
	if len(nw.Players) != 4 {
		t.Fatalf("%d players after the restart", len(nw.Players))
	}
	for l, want := range map[string]int{"a": 0, "c": 2, "d": 3} {
		p := ps[l]
		if p.player != nw.Players[want] || p.player.Login != l {
			t.Fatalf("%s is %+v, want slot %d", l, p.player, want)
		}
		you, mask := welcomed(t, p)
		if you != want || mask != 1<<2 {
			t.Fatalf("%s was welcomed as %d with soundbites %b", l, you, mask)
		}
	}
	if b := s.bots[0]; b.ID != 1 || !strings.HasPrefix(nw.Players[1].Login, "bot-1@") {
		t.Fatalf("the bot is %d, %s", b.ID, nw.Players[b.ID].Login)
	}
	if s.biteMask() != 1<<2 {
		t.Fatalf("soundbites %b after the restart", s.biteMask())
	}
	// b comes back to the new game as a newcomer, in a free slot.
	back, err := joinAs(s, "b")
	if err != nil || back.player.ID != 4 || back.player.Gold != nw.Players[0].Gold {
		t.Fatalf("b back: %v, %v", back.player, err)
	}
	for range 2 * game.TickRate {
		s.tick()
	}
	if err := nw.Check(); err != nil {
		t.Fatal(err)
	}
}
