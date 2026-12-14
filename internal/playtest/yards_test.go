package playtest

import (
	"math"
	"testing"

	"taildefense/internal/game"
	"taildefense/internal/netplay"
)

// The yards' rules, played over the wire as a person would, since the bots' own play seldom
// gets to them: on a map that drew each card, a survivor goes to the yard and drops the hulk on
// the dead under it, lets the logs go down a lane full of them, and lights the fair, searches a
// booth lit and switches it off again. Every check holds throughout (Session.Step), and the
// game then plays on for a wave with a bot.
func TestTheYardsRulesArePlayed(t *testing.T) {
	for _, c := range []struct {
		name string
		card game.BigCard
		play func(t *testing.T, s *Session)
	}{
		{"scrapyard", game.CardScrapyard, func(t *testing.T, s *Session) { springTrap(t, s, game.SiteCrane) }},
		{"sawmill", game.CardSawmill, func(t *testing.T, s *Session) { springTrap(t, s, game.SiteLogPile) }},
		{"fairground", game.CardFairground, lightTheFair},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			seed := uint64(1)
			for !game.DrawDeck(seed).Big[c.card] {
				seed++
			}
			s := New(seed, game.DiffNormal, 1)
			s.Hold = true
			// Out of the opening, when a survivor may leave the base.
			for s.W.Phase != game.PhaseWave {
				yardStep(t, s)
			}
			c.play(t, s)
			wave := s.W.Wave
			res, err := Play(s, []*Bot{NewBot(0, seed)}, wave+1, 12*60*game.TickRate)
			if err != nil {
				t.Fatal(err)
			}
			if res.Waves <= wave {
				t.Fatalf("seed %d: the game did not play on past wave %d", seed, wave)
			}
		})
	}
}

func yardStep(t *testing.T, s *Session) {
	t.Helper()
	if s.W.Phase == game.PhaseBuild {
		_ = s.Do(0, netplay.Cmd{Op: netplay.OpReady, A: 1})
	}
	if err := s.Step(); err != nil {
		t.Fatal(err)
	}
}

// site is the first site of kind k on s's map.
func site(t *testing.T, s *Session, k game.SiteKind) int {
	t.Helper()
	for i := range s.W.Sites {
		if s.W.Sites[i].Kind == k {
			return i
		}
	}
	t.Fatalf("seed %d has no %s", s.W.Seed, game.SiteDefs[k].Name)
	return -1
}

// springTrap brings the crane's hulk or the log pile (kind k) down on three of the dead set in
// its way, shooting at them from where the shot strikes it, and checks the dead died and it
// goes only once.
func springTrap(t *testing.T, s *Session, k game.SiteKind) {
	w, p := s.W, s.W.Players[0]
	si := site(t, s, k)
	trap := &w.Sites[si]
	// Where the dead stand: under the hulk, or in the lane a few tiles from the pile.
	var x, y float32
	if k == game.SiteCrane {
		x, y = trap.SX+3*cos(trap.Yaw), trap.SY+3*sin(trap.Yaw)
	} else {
		x, y = trap.SX+4.5*cos(trap.Yaw), trap.SY+4.5*sin(trap.Yaw)
	}
	for i := 0; i < 3; i++ {
		if !w.SpawnCreep(game.CWalker, x+float32(i-1)*.3, y) {
			t.Fatal("no room to spawn the dead")
		}
	}
	kills := w.TotalKills
	// Asked from a few tiles to the side of where the dead stand, the yard's open middle.
	id, sx, sy, ok := w.TrapShot(x-4*sin(trap.Yaw), y+4*cos(trap.Yaw), 20)
	if !ok {
		t.Fatalf("seed %d: no shot to spring the %s", w.Seed, game.SiteDefs[k].Name)
	}
	p.X, p.Y = sx, sy
	p.Weapons[p.Cur].Ammo = max(p.Weapons[p.Cur].Ammo, 1)
	for i := 0; i < 10*game.TickRate && !trap.Searched; i++ {
		if p.Order.Kind != game.OrderAttack {
			_ = s.Do(0, netplay.Cmd{Op: netplay.OpAttack, T: id})
		}
		yardStep(t, s)
	}
	if !trap.Searched {
		t.Fatalf("seed %d: the %s was never set off", w.Seed, game.SiteDefs[k].Name)
	}
	if w.TotalKills < kills+2 {
		t.Errorf("seed %d: the %s killed %d of the three dead in its way", w.Seed, game.SiteDefs[k].Name, w.TotalKills-kills)
	}
	// Once a game: no shot is offered at it again.
	for i := 0; i < 3; i++ {
		w.SpawnCreep(game.CWalker, x, y)
	}
	if _, _, _, ok := w.TrapShot(x, y, 20); ok {
		t.Errorf("seed %d: the %s offers a second shot", w.Seed, game.SiteDefs[k].Name)
	}
}

// lightTheFair throws the fair's generator, searches a booth by its light and throws it back.
func lightTheFair(t *testing.T, s *Session) {
	w, p := s.W, s.W.Players[0]
	gen, booth := site(t, s, game.SiteFairGen), site(t, s, game.SiteBooth)
	loot := func(si int, done func() bool) {
		t.Helper()
		st := &w.Sites[si]
		p.X, p.Y = st.SX+1.6, st.SY
		// A hit starts a search over: the dead round the fair are put down first.
		for k := range w.Creeps {
			if cr := &w.Creeps[k]; cr.HP > 0 && (cr.X-st.SX)*(cr.X-st.SX)+(cr.Y-st.SY)*(cr.Y-st.SY) < 15*15 {
				cr.HP = 0
			}
		}
		for i := 0; i < 30*game.TickRate && !done(); i++ {
			p.HP = p.MaxHP // the fair's dead are awake now: the search is what is tested
			if p.Order.Kind != game.OrderLoot {
				if err := s.Do(0, netplay.Cmd{Op: netplay.OpLoot, T: uint16(si)}); err != nil && i == 0 {
					t.Logf("loot %d: %v", si, err)
				}
			}
			yardStep(t, s)
		}
		if !done() {
			t.Fatalf("seed %d: the %s was never searched (survivor at %.1f,%.1f, order %d, alive %v; site at %.1f,%.1f)",
				w.Seed, game.SiteDefs[st.Kind].Name, p.X, p.Y, p.Order.Kind, p.Alive, st.SX, st.SY)
		}
	}
	loot(gen, func() bool { return w.Sites[gen].Searched })
	if w.FairSwitch(booth) >= 0 {
		t.Fatal("the fair is lit and its booth still waits for the switch")
	}
	loot(booth, func() bool { return w.Sites[booth].Searched })
	loot(gen, func() bool { return !w.Sites[gen].Searched })
}

func cos(a float32) float32 { return float32(math.Cos(float64(a))) }
func sin(a float32) float32 { return float32(math.Sin(float64(a))) }
