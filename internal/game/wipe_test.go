package game

import (
	"math"
	"testing"
)

// On hard and brutal, every survivor down at once ends the game as if the generator fell; on
// easy and normal they wait out the revive, and a survivor who has left doesn't hold it up.
// The host's rule overrides it: over ends every difficulty's game, respawn none, and the
// downed come back at the base once their revive runs out, Brutal's too.
func TestTeamDownEndsHardGames(t *testing.T) {
	for r := Wipe(0); r < NumWipes; r++ {
		for d := Difficulty(0); d < NumDifficulties; d++ {
			w := NewGame(3, d)
			w.Wipe = r
			a, _ := w.Join("ann", "ann@example")
			b, _ := w.Join("bo", "bo@example")
			c, _ := w.Join("cy", "cy@example")
			w.Leave(c)
			w.Step()
			w.hurtPlayer(a, 1e6)
			w.Step()
			if w.Phase == PhaseOver {
				t.Fatalf("%s, %s: over with %s still standing", r, w.diff().Name, b.Name)
			}
			w.hurtPlayer(b, 1e6)
			w.Step()
			over := w.Phase == PhaseOver
			want := map[Wipe]bool{WipeDifficulty: Difficulties[d].Wipe, WipeOver: true, WipeRespawn: false}[r]
			if over != want || w.Wipes() != want {
				t.Fatalf("%s, %s: everyone down, game over %v, Wipes %v", r, w.diff().Name, over, w.Wipes())
			}
			if over && w.Structs[w.Core].HP > 0 {
				t.Fatalf("%s, %s: over with the generator standing", r, w.diff().Name)
			}
			if err := w.Check(); err != nil {
				t.Fatalf("%s, %s: %v", r, w.diff().Name, err)
			}
			if over {
				continue
			}
			// Nobody is left to revive them: they wait out the revive and come back at the base.
			for i := 0; i < int((Difficulties[d].Revive+2)*TickRate) && !(a.Alive && b.Alive); i++ {
				w.Step()
			}
			if !a.Alive || !b.Alive || w.Phase == PhaseOver {
				t.Fatalf("%s, %s: after the revive ran out, ann alive %v, bo %v, phase %s", r, w.diff().Name, a.Alive, b.Alive, w.Phase)
			}
			if d := math.Hypot(float64(a.X-w.CoreX), float64(a.Y-w.CoreY)); d > baseRadius {
				t.Fatalf("%s, %s: ann came back %.0f tiles from the generator", r, w.diff().Name, d)
			}
		}
	}
	if !Difficulties[DiffHard].Wipe || !Difficulties[DiffBrutal].Wipe || Difficulties[DiffNormal].Wipe || Difficulties[DiffEasy].Wipe {
		t.Fatal("a team wipe should end hard and brutal games, and only those")
	}
}

// The host's rule is kept through a restart and a change of difficulty.
func TestTheWipeRuleOutlivesARestartAndADifficulty(t *testing.T) {
	w := NewGame(3, DiffBrutal)
	w.Wipe = WipeRespawn
	p, _ := w.Join("ann", "ann@example")
	if w.Wipes() {
		t.Fatal("respawn on brutal ends the game")
	}
	if err := w.SetDifficulty(p, DiffNormal); err != nil {
		t.Fatal(err)
	}
	w.Wipe = WipeOver
	if !w.Wipes() {
		t.Fatal("over on normal does not end the game")
	}
	if nw := w.Restart(4); nw.Wipe != WipeOver || !nw.Wipes() {
		t.Fatalf("a restart forgot the rule: %s", nw.Wipe)
	}
	for _, s := range []string{"", "difficulty", "OVER", "respawn", "2"} {
		if _, err := ParseWipe(s); err != nil {
			t.Errorf("%q: %v", s, err)
		}
	}
	if _, err := ParseWipe("never"); err == nil {
		t.Error("never read as a rule")
	}
}
