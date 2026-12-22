package netplay

import (
	"strings"
	"testing"

	"taildefense/internal/game"
)

// Carpet bombing asked for over the wire while it is locked is refused with the mystery; that
// the team has found it reaches a client in a delta, and one that joins later in its first key
// frame, and both survivors are sold it.
func TestCarpetBombingFoundCrossesTheWire(t *testing.T) {
	w := game.NewGame(21, game.DiffNormal)
	w.PhaseLeft = 1e6
	rich := func(name string) *game.Player {
		p, err := w.Join(name, name+"@example")
		if err != nil {
			t.Fatal(err)
		}
		a := &w.Structs[w.Armory]
		p.X, p.Y = a.CX(), a.CY()+float32(a.H)/2+1
		p.Gold, p.Abil[game.AbAirstrike].Lv = 1e6, 3
		return p
	}
	buy := Cmd{Op: OpBuyAbility, A: game.AbAirstrike}
	ana := rich("ana")
	var e Encoder
	r := NewReplica(w.W, w.H, w.Terrain, 0, w.Seed)
	if err := r.Apply(e.Key(w, nil)); err != nil || r.Carpet {
		t.Fatalf("locked: %v, carpet %v", err, r.Carpet)
	}
	if _, err := Exec(w, ana, buy); err == nil || !strings.HasPrefix(err.Error(), "???") || ana.Gold != 1e6 {
		t.Fatalf("bought while locked: %v, gold %d", err, ana.Gold)
	}
	x, y, ok := w.CarpetMast()
	if !ok {
		t.Fatal("no mast")
	}
	hx, hy := ana.X, ana.Y
	ana.X, ana.Y = x+5, y
	w.Step()
	ana.X, ana.Y = hx, hy
	if err := r.Apply(e.Delta(w, nil)); err != nil || !r.Carpet {
		t.Fatalf("found: %v, carpet %v in a delta", err, r.Carpet)
	}
	bo := rich("bo")
	var fresh Encoder
	r2 := NewReplica(w.W, w.H, w.Terrain, 1, w.Seed)
	if err := r2.Apply(fresh.Key(w, nil)); err != nil || !r2.Carpet {
		t.Fatalf("joined later: %v, carpet %v in a key frame", err, r2.Carpet)
	}
	for _, p := range []*game.Player{ana, bo} {
		if _, err := Exec(w, p, buy); err != nil || p.Abil[game.AbAirstrike].Lv != 4 {
			t.Errorf("%s: %v, level %d", p.Name, err, p.Abil[game.AbAirstrike].Lv)
		}
	}
}
