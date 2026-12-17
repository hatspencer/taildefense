package netplay

import (
	"testing"

	"taildefense/internal/game"
)

// The line a taunt chose goes from the command (A, i+1 for line i) through the host to
// another player's replica, with the count in the same frame; a line off in the taunter's
// mask or past the last arrives as the walk (0), and so does a taunt with no choice after a
// chosen one.
func TestTheLineChosenReachesAnotherClient(t *testing.T) {
	w := game.NewGame(5, game.DiffNormal)
	ana, _ := w.Join("ana", "ana@example")
	if _, err := w.Join("bo", "bo@example"); err != nil {
		t.Fatal(err)
	}
	ana.SetTauntLines(1<<2 | 1<<13)
	var e Encoder
	r := NewReplica(w.W, w.H, w.Terrain, 1, w.Seed) // bo's
	if err := r.Apply(e.Key(w, nil)); err != nil {
		t.Fatal(err)
	}
	for i, c := range []struct{ a, want uint8 }{{3, 3}, {0, 0}, {14, 14}, {2, 0}, {3, 3}, {15, 0}, {200, 0}} {
		ana.TauntCool = 0
		if _, err := Exec(w, ana, Cmd{Op: OpTaunt, A: c.a}); err != nil {
			t.Fatalf("taunt %d: %v", i, err)
		}
		w.Step()
		if err := r.Apply(e.Delta(w, nil)); err != nil {
			t.Fatal(err)
		}
		v := &r.Players[0]
		if v.Taunts != uint8(i+1) || v.TauntLine != c.want {
			t.Errorf("taunt %d chose %d: bo's replica has count %d line %d, want %d and %d", i, c.a, v.Taunts, v.TauntLine, i+1, c.want)
		}
	}
}

// A bot's taunt chooses a line of its own about two times in three and the walk otherwise,
// never one off in its mask, and only the walk with every line off.
func TestABotChoosesItsOwnLines(t *testing.T) {
	for i := range 4 {
		p := &game.Player{ID: uint8(i), TauntLines: BotTauntLines(i)}
		chose, walk := 0, 0
		for n := range 300 {
			p.Taunts = uint8(n)
			l := botTauntLine(p, uint32(n*37))
			switch {
			case l == 0:
				walk++
			case game.TauntChoice(p.TauntLines, l) != l:
				t.Fatalf("bot %d chose line %d, off in %015b", i, l-1, p.TauntLines)
			default:
				chose++
			}
		}
		if p.TauntLines == 0 && chose > 0 || p.TauntLines != 0 && (chose < 100 || walk < 50) {
			t.Errorf("bot %d (%015b): chose %d, walked %d", i, p.TauntLines, chose, walk)
		}
	}
}
