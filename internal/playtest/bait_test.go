package playtest

import (
	"testing"

	"taildefense/internal/game"
	"taildefense/internal/netplay"
)

// A bait pit takes a mauler with a survivor in its hands: in a game with a pit outside the
// walls, one grabs a survivor there and walkers come into the pit's reach during the hold, over
// and over, every check holding (nobody held by a creep a trap has among them), and the game
// plays on for a wave with bots.
func TestABaitPitTakesAMaulerWithItsHandsFull(t *testing.T) {
	t.Parallel()
	const seed, times = 2, 3
	s := New(seed, game.DiffNormal, 2)
	s.Hold, s.NoHash = true, true
	ok, err := s.BaitByTheGate()
	if err != nil {
		t.Fatal(err)
	}
	if !ok {
		t.Fatalf("seed %d has no place for a bait pit outside the walls: pick another", seed)
	}
	w, p := s.W, s.W.Players[0]
	var pit *game.Structure
	for i := range w.Structs {
		if w.Structs[i].Alive && w.Structs[i].Kind == game.STrapBait {
			pit = &w.Structs[i]
		}
	}
	step := func() {
		t.Helper()
		if w.Phase == game.PhaseBuild {
			_ = s.Do(1, netplay.Cmd{Op: netplay.OpReady, A: 1})
		}
		yardStep(t, s)
	}
	for i := 0; w.Phase != game.PhaseWave; i++ {
		if i > 60*game.TickRate {
			t.Fatal("no wave in a minute")
		}
		step()
	}
	x, y := pit.CX(), pit.CY()
	// Beside its middle, on open ground: the walls are near.
	px, py := x, y
	for _, o := range [][2]float32{{1.5, 0}, {-1.5, 0}, {0, 1.5}, {0, -1.5}} {
		if game.CanStand(w, x+o[0], y+o[1]) {
			px, py = x+o[0], y+o[1]
			break
		}
	}
	for n := 0; n < times; n++ {
		// The last round's dead are cleared away, or the pit goes off on them with no hold on.
		for k := range w.Creeps {
			if c := &w.Creeps[k]; d2(c.X, c.Y, x, y) < 15*15 {
				c.HP = 0
			}
		}
		p.X, p.Y = px, py
		if !w.SpawnCreep(game.CMauler, x, y) {
			t.Fatal("no mauler")
		}
		// The base's turrets reach the pit: they would shoot it down, or loose, first.
		c := &w.Creeps[len(w.Creeps)-1]
		c.HP, c.MaxHP = 1e5, 1e5
		for i := 0; i < 30*game.TickRate && s.Freed == n; i++ {
			p.HP = p.MaxHP
			for _, o := range w.Players {
				o.Weapons[o.Cur].Cool = 1 // both hold fire: a blow puts the mauler's reach off
			}
			if _, charge := pit.TrapCharge(); p.Held() && charge == 15 {
				for range 3 {
					w.SpawnCreep(game.CWalker, x, y)
				}
			} else if !p.Held() && !p.Airborne() {
				p.X, p.Y = px, py // back in its reach
			}
			step()
		}
		if s.Freed != n+1 {
			t.Fatalf("seed %d: the pit freed %d survivors, not %d", seed, s.Freed, n+1)
		}
	}
	wave := w.Wave
	res, err := Play(s, []*Bot{NewBot(0, seed), NewBot(1, seed)}, wave+1, 12*60*game.TickRate)
	if err != nil {
		t.Fatal(err)
	}
	if res.Waves <= wave {
		t.Fatalf("seed %d: the game did not play on past wave %d", seed, wave)
	}
}
