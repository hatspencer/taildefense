package playtest

import (
	"testing"

	"taildefense/internal/game"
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
