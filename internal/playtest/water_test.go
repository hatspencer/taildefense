package playtest

import (
	"testing"

	"taildefense/internal/game"
)

// A catapult by a lake is played: on a map where a way in passes water, two bots play two waves
// with one throwing into it, every check holding (nothing alive in water among them), and some
// of the waves drown.
func TestACatapultByWaterDrownsAWave(t *testing.T) {
	t.Parallel()
	const seed = 2
	s := New(seed, game.DiffNormal, 2)
	s.Hold, s.NoHash = true, true
	ok, err := s.CatapultByWater()
	if err != nil {
		t.Fatal(err)
	}
	if !ok {
		t.Fatalf("seed %d has no way in past water: pick another", seed)
	}
	res, err := Play(s, []*Bot{NewBot(0, seed), NewBot(1, seed)}, 2, 12*60*game.TickRate)
	if err != nil {
		t.Fatal(err)
	}
	t.Logf("seed %d: %d of %d kills drowned in %d waves", seed, s.Drowned, res.Kills, res.Waves)
	if res.Waves < 2 || s.Drowned == 0 {
		t.Fatalf("seed %d: %d waves played, %d creeps drowned", seed, res.Waves, s.Drowned)
	}
}
