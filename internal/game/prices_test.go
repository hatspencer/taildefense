package game

import (
	"errors"
	"testing"
)

// The armory is dearer the harder the game: Easy no dearer than Normal's prices, Normal at
// them, each step up dearer, Brutal the dearest; and a price is the one Normal asks times the
// difficulty's, to the nearest 5 gold.
func TestPricesRiseWithTheDifficulty(t *testing.T) {
	if Difficulties[DiffEasy].Prices > 1 || Difficulties[DiffNormal].Prices != 1 {
		t.Fatalf("easy at %v, normal at %v", Difficulties[DiffEasy].Prices, Difficulties[DiffNormal].Prices)
	}
	for d := DiffEasy + 1; d < NumDifficulties; d++ {
		if Difficulties[d].Prices <= Difficulties[d-1].Prices {
			t.Errorf("%s no dearer than %s", d, d-1)
		}
	}
	for d := range NumDifficulties {
		for k := range NumWeapons {
			if k == WPistol {
				continue
			}
			if got := d.WeaponPrice(k); d.Price(Weapons[k].Price) != got || got%5 != 0 && d != DiffNormal {
				t.Errorf("%s: the %s at %d", d, Weapons[k].Name, got)
			}
			for l := uint8(0); l < MaxLevel; l++ {
				n, got := UpgradeCost(k, l), d.UpgradeCost(k, l)
				if d == DiffNormal && got != n || d > DiffNormal && got <= n || d < DiffNormal && got > n {
					t.Errorf("%s: the %s from level %d at %d, %d on Normal", d, Weapons[k].Name, l, got, n)
				}
			}
		}
	}
	if got := DiffBrutal.UpgradeCost(WShotgun, 0); got != 195 { // (60+250/4)*1.6 = 196
		t.Errorf("brutal's first shotgun upgrade at %d", got)
	}
	if got := DiffBrutal.WeaponPrice(WRifle); got != 1040 {
		t.Errorf("brutal's rifle at %d", got)
	}
	if got := DiffEasy.GearCost(GearArmor, 0); got != 85 { // 90*.95 = 85.5
		t.Errorf("easy's first armor at %d", got)
	}
}

// What the armory charges is the priced one, on every buy it makes.
func TestTheArmoryChargesTheDifficultysPrice(t *testing.T) {
	for d := range NumDifficulties {
		w := newBare(7)
		w.Diff = d
		p := mustJoin(t, w, "ana")
		a := &w.Structs[w.Armory]
		p.X, p.Y = a.CX(), a.CY()+2
		pay := func(what string, want int32, buy func() error) {
			t.Helper()
			g := p.Gold
			if err := buy(); err != nil {
				t.Fatalf("%s: %s: %v", d, what, err)
			}
			if g-p.Gold != want {
				t.Errorf("%s: %s cost %d, not %d", d, what, g-p.Gold, want)
			}
		}
		p.Gold = 1e6
		pay("the SMG", d.WeaponPrice(WSMG), func() error { return w.BuyWeapon(p, WSMG) })
		pay("an SMG upgrade", d.UpgradeCost(WSMG, 0), func() error { return w.Upgrade(p, WSMG, 0) })
		pay("boots", d.GearCost(GearBoots, 0), func() error { return w.BuyGear(p, GearBoots) })
		pay("a grenade", d.AbilityCost(AbGrenade, 0), func() error { return w.BuyAbility(p, AbGrenade) })
		p.Weapons[WSMG].Lv = [NumTracks]uint8{3, 3, 3, 3}
		pay("the SMG's evolution", d.EvoCost(WSMG), func() error { return w.EvolveWeapon(p, WSMG, 1) })
		// Worldbreaker is 10000 on every difficulty.
		p.Weapons[WGreat] = WeaponState{Owned: true, Evo: 1, Lv: [NumTracks]uint8{MaxLevel, MaxLevel, MaxLevel, MaxLevel}}
		pay("Worldbreaker", 10000, func() error { return w.EvolveWeapon(p, WGreat, breakerBranch) })
	}
}

// On Brutal the survivors start with the crowbar and no gold, and the pistol is for sale like
// any gun, for about what the first wave pays a lone survivor who kills half of it by hand; on
// the others it is the gun everyone starts with.
func TestBrutalSellsThePistol(t *testing.T) {
	for d := range NumDifficulties {
		if got := d.WeaponPrice(WPistol); (got > 0) != Difficulties[d].Melee {
			t.Errorf("%s sells the pistol for %d", d, got)
		}
	}
	price := DiffBrutal.WeaponPrice(WPistol)
	if price != 80 {
		t.Errorf("brutal's pistol at %d", price)
	}

	w := NewGame(5, DiffBrutal)
	w.free = true
	w.PhaseLeft = 1e6
	w.Creeps, w.freeIDs = w.Creeps[:0], w.freeIDs[:0]
	for i := MaxCreeps - 1; i >= 0; i-- {
		w.freeIDs = append(w.freeIDs, uint16(i))
	}
	p := mustJoin(t, w, "ana")
	a := &w.Structs[w.Armory]
	p.X, p.Y = a.CX(), a.CY()+2
	if err := w.BuyWeapon(p, WPistol); !errors.Is(err, errBroke) {
		t.Fatalf("a pistol with no gold: %v", err)
	}

	// What wave 1 pays: a walker's bounty, and the wave's bonus.
	w.Wave, w.Phase = 1, PhaseWave
	w.SpawnCreep(CWalker, p.X+30, p.Y)
	w.Creeps[0].HP, w.Creeps[0].LastHit = 0, int8(p.ID)
	w.reap()
	kill := p.Gold
	w.endWave()
	bonus := p.Gold - kill
	half := int32(Budget(1, 1) * Difficulties[DiffBrutal].Count / 2)
	if kill <= 0 || bonus <= 0 || bonus+kill*half < price {
		t.Fatalf("wave 1 pays %d a kill and %d at its end: half its %d walkers and the bonus come short of %d", kill, bonus, 2*half, price)
	}
	p.Gold = price
	if err := w.BuyWeapon(p, WPistol); err != nil || p.Gold != 0 || !p.Weapons[WPistol].Owned {
		t.Fatalf("the pistol for %d: %v, %d left", price, err, p.Gold)
	}
}
