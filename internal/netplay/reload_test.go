package netplay

import (
	"testing"

	"taildefense/internal/game"
)

// The reload strip starts full for an ex-soldier too: the share left is of the time they take,
// not of everyone's.
func TestASoldiersReloadStripStartsFull(t *testing.T) {
	w := game.New(21)
	for name, r := range map[string]game.Role{"ana": game.RoleSoldier, "bo": game.RoleHunter} {
		p, _ := w.Join(name, name+"@example")
		p.Look = p.Look&^15 | uint32(r)
		p.Weapons[p.Cur].Ammo = 0
		w.Reload(p)
	}
	var e Encoder
	rp := NewReplica(w.W, w.H, w.Terrain, 0, w.Seed)
	if err := rp.Apply(e.Key(w, nil)); err != nil {
		t.Fatal(err)
	}
	if len(rp.Players) != 2 {
		t.Fatalf("%d survivors on the wire", len(rp.Players))
	}
	for _, v := range rp.Players {
		if v.ReloadFrac < .97 {
			t.Errorf("%s's reload strip starts at %.2f", w.Players[v.ID].Name, v.ReloadFrac)
		}
	}
}
