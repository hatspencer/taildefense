package playtest

import (
	"math"
	"testing"

	"taildefense/internal/game"
	"taildefense/internal/netplay"
)

// When wave 20 starts, a shrine's sleeping champion mauler becomes a goliath, and the page's
// replica, built from the wire, sees the goliath too. The soak met it as "replica: creep kind
// 9, world 10" when the goliath kept the mauler's id.
func TestTheShrinesCrownedChampionReachesTheWire(t *testing.T) {
	s := New(3, game.DiffNormal, 1)
	s.Hold = true
	w := s.W
	w.Wave, w.PhaseLeft = 19, 1
	for i := 0; i < 400 && w.Wave < 20; i++ {
		if err := s.Step(); err != nil {
			t.Fatal(err)
		}
	}
	if w.Wave != 20 {
		t.Fatalf("still at wave %d", w.Wave)
	}
	for range 30 {
		if err := s.Step(); err != nil {
			t.Fatal(err)
		}
	}
	goliaths, maulers := 0, 0
	for i := range w.Creeps {
		c := &w.Creeps[i]
		if c.Home == 0 || w.Sites[c.Home-1].Kind != game.SiteShrine {
			continue
		}
		switch c.Kind {
		case game.CGoliath:
			goliaths++
		case game.CMauler:
			maulers++
		}
	}
	if goliaths != 1 || maulers != 0 {
		t.Fatalf("at wave 20 the shrine has %d goliaths and %d maulers", goliaths, maulers)
	}
}

// Bots of a team open the shrine's altar together. Set down outside its gate in a long break,
// armed as for the late game, they fight its guards and its ambushes, one goes to the altar,
// another comes to be the other hand, and it opens to the two of them. Session.Step holds every
// altar a team opens to that, in every playtest.
func TestBotsTakeAShrineTogether(t *testing.T) {
	const games = 4
	took := 0
	for seed := uint64(1); seed <= games; seed++ {
		s := New(seed, game.Difficulty(seed%2)*2, 2+int(seed%2)) // Easy or Hard, two or three
		if err := s.Arm(Kit(len(Blades)) + Kit(seed)); err != nil {
			t.Fatal(err)
		}
		s.Hold = true
		w := s.W
		w.Wave, w.PhaseLeft = 10, 240
		si, team := w.Altar()
		if si < 0 || !team {
			t.Fatalf("seed %d: no altar for a team", seed)
		}
		st := &w.Sites[si]
		sin, cos := math.Sincos(float64(st.Yaw))
		var bots []*Bot
		for i, p := range w.Players {
			bots = append(bots, NewBot(uint8(i), seed))
			// Out in front of the gate, the walls behind it no longer between.
			p.X, p.Y = st.SX+float32(cos)*14, st.SY+float32(sin)*14
			for d := float32(14); d < 24 && !game.CanStand(w, p.X, p.Y); d++ {
				p.X, p.Y = st.SX+float32(cos)*d, st.SY+float32(sin)*d
			}
		}
		for w.Phase == game.PhaseBuild && !st.Searched {
			for _, b := range bots {
				b.Act(w, func(c netplay.Cmd) { _ = s.Do(b.ID, c) })
			}
			if err := s.Step(); err != nil {
				t.Fatalf("seed %d: %v", seed, err)
			}
		}
		t.Logf("seed %d: %d survivors, altar open %v to %d with %.0f s left", seed, len(w.Players), st.Searched, st.Hands, w.PhaseLeft)
		took += s.Altars
	}
	t.Logf("%d shrines of %d taken together", took, games)
	if took < games/2 {
		t.Errorf("only %d shrines of %d taken together", took, games)
	}
}
