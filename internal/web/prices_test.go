package web

import (
	"encoding/json"
	"reflect"
	"testing"

	"taildefense/internal/game"
	"taildefense/internal/netplay"
)

// The page is sent the prices the host charges: the welcome's tables on the game's difficulty,
// and the same tables with the difficulty when the host changes it.
func TestThePageShowsTheHostsPrices(t *testing.T) {
	for d := range game.NumDifficulties {
		m := welcome(netplay.Welcome{Diff: d}, point{}, "", "", false)
		for k := range game.NumWeapons {
			wd := m.Weapons[k]
			if wd.Price != d.WeaponPrice(k) {
				t.Errorf("%s: the page sells the %s for %d, the host for %d", d, wd.Name, wd.Price, d.WeaponPrice(k))
			}
			for tr := range game.NumTracks {
				for l := uint8(0); l < game.MaxLevel; l++ {
					if got, want := wd.Costs[tr][l], d.UpgradeCost(k, l); got != want {
						t.Errorf("%s: the %s's track %d from %d at %d on the page, %d on the host", d, wd.Name, tr, l, got, want)
					}
				}
			}
			if k.Evolves() && wd.EvoCost != d.EvoCost(k) {
				t.Errorf("%s: the %s evolves for %d on the page, %d on the host", d, wd.Name, wd.EvoCost, d.EvoCost(k))
			}
			if k == game.WGreat && wd.Breaker.Cost != 10000 {
				t.Errorf("%s: Worldbreaker at %d", d, wd.Breaker.Cost)
			}
		}
		for g := range game.NumGear {
			for l := uint8(0); l < game.MaxLevel; l++ {
				if got, want := m.Gear[g].Costs[l], d.GearCost(g, l); got != want {
					t.Errorf("%s: %s from %d at %d on the page, %d on the host", d, m.Gear[g].Name, l, got, want)
				}
			}
		}
		for i, a := range abilities(d, true) {
			for l, got := range a.Costs {
				if want := d.AbilityCost(i, uint8(l)); got != want {
					t.Errorf("%s: %s from %d at %d on the page, %d on the host", d, a.Name, l, got, want)
				}
			}
		}
		if m.Flare.Cost != d.FlarePrice() {
			t.Errorf("%s: a flare at %d on the page, %d on the host", d, m.Flare.Cost, d.FlarePrice())
		}
		// The change of difficulty carries the very tables a welcome on it would.
		b, _ := json.Marshal(difficultyMsg(d, false)["prices"])
		var got pricesDef
		if err := json.Unmarshal(b, &got); err != nil {
			t.Fatal(err)
		}
		for k, wd := range m.Weapons {
			if w := got.Weapons[k]; w.Price != wd.Price || !reflect.DeepEqual(w.Costs, wd.Costs) || w.EvoCost != wd.EvoCost {
				t.Errorf("%s: the %s priced apart from the welcome", d, wd.Name)
			}
		}
		if got.Flare != m.Flare.Cost {
			t.Errorf("%s: the flare priced apart from the welcome", d)
		}
		for g, gd := range m.Gear {
			if !reflect.DeepEqual(got.Gear[g], gd.Costs) {
				t.Errorf("%s: %s priced apart from the welcome", d, gd.Name)
			}
		}
		for i, a := range m.Abilities {
			if !reflect.DeepEqual(got.Abilities[i], a.Costs) {
				t.Errorf("%s: %s priced apart from the welcome", d, a.Name)
			}
		}
	}
}
