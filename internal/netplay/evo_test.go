package netplay

import (
	"testing"

	"taildefense/internal/game"
)

// Every weapon's evolution reaches the page, for every survivor, not only the one it is sent
// to: two bits a weapon, each branch of each weapon on its own and all of them at once.
func TestEveryWeaponsEvolutionCrossesTheWire(t *testing.T) {
	w := game.New(21)
	w.Join("ana", "ana@example")
	w.Join("bo", "bo@example")
	check := func(what string) {
		t.Helper()
		var e Encoder // a fresh one: a key frame repeats what the last delta said
		r := NewReplica(w.W, w.H, w.Terrain, 0, w.Seed)
		if err := r.Apply(e.Key(w, nil)); err != nil {
			t.Fatal(err)
		}
		for _, p := range w.Players {
			var v *PlayerView
			for i := range r.Players {
				if r.Players[i].ID == p.ID {
					v = &r.Players[i]
				}
			}
			if v == nil {
				t.Fatalf("%s: %s is not on the wire", what, p.Name)
			}
			for k := range p.Weapons {
				if got := v.Evo[k]; got != p.Weapons[k].Evo {
					t.Errorf("%s: %s's %s came through as evolution %d, not %d", what, p.Name, game.Weapons[k].Name, got, p.Weapons[k].Evo)
				}
			}
		}
	}
	for k := range game.NumWeapons {
		for _, b := range []uint8{1, 2} {
			for _, p := range w.Players {
				p.Weapons = [game.NumWeapons]game.WeaponState{}
				p.Weapons[game.WPistol].Owned = true
			}
			// The second survivor's, so it is not only one's own that is sent.
			w.Players[1].Weapons[k].Owned, w.Players[1].Weapons[k].Evo = true, b
			check(game.Weapons[k].Name)
		}
	}
	for k := range game.NumWeapons {
		w.Players[0].Weapons[k].Owned, w.Players[0].Weapons[k].Evo = true, uint8(1+k%2)
	}
	check("all of them")
}
