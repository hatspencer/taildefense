package game

import "testing"

func TestBrutalStartsWithOnlyACrowbar(t *testing.T) {
	w := NewGame(5, DiffBrutal)
	w.PhaseLeft = 1e6
	w.Creeps, w.freeIDs = w.Creeps[:0], w.freeIDs[:0]
	for i := MaxCreeps - 1; i >= 0; i-- {
		w.freeIDs = append(w.freeIDs, uint16(i))
	}
	p, _ := w.Join("ana", "ana@example")
	if p.Cur != WCrowbar || p.Weapons[WPistol].Owned || !p.Weapons[WCrowbar].Owned {
		t.Fatalf("a brutal survivor starts with %s", Weapons[p.Cur].Name)
	}
	if p.Gold != 0 {
		t.Fatalf("a brutal survivor starts with %d gold", p.Gold)
	}
	if g := w.Restart(6).Players[0].Gold; g != 0 {
		t.Fatalf("a brutal survivor starts again with %d gold", g)
	}
	if w.BuyWeapon(p, WCrowbar) == nil {
		t.Fatal("a crowbar for sale")
	}
	if q, _ := NewGame(5, DiffNormal).Join("bo", "bo@example"); q.Cur != WPistol || q.Weapons[WCrowbar].Owned || q.Gold != 150 {
		t.Fatal("a normal survivor without the pistol and 150 gold")
	}
	// It hits what is in reach, never what is not, and never runs dry.
	p.HP, p.MaxHP = 1e6, 1e6
	p.X, p.Y = w.CoreX+40, w.CoreY // clear of the base's turrets
	for !w.openWalk(p.X, p.Y, p.X+6, p.Y, -1) || !CanStand(w, p.X, p.Y) {
		p.Y++
	}
	w.SpawnCreep(CWalker, p.X+5, p.Y)
	hp := w.Creeps[0].HP
	w.Step()
	if w.Creeps[0].HP < hp {
		t.Fatal("a crowbar reached five tiles")
	}
	kills := p.Kills
	for k := 0; k < 4; k++ {
		w.SpawnCreep(CWalker, p.X+1, p.Y)
	}
	run(w, TickRate*15, func() bool { return p.Kills >= kills+4 })
	if p.Kills < kills+4 {
		t.Fatalf("%d kills with the crowbar", p.Kills-kills)
	}
	if ws := p.Weapons[WCrowbar]; ws.Reload > 0 || ws.Ammo <= 0 {
		t.Fatal("the crowbar ran out")
	}
}

// The bar is weak in the hand it is dealt in and catches up as it is levelled: fully bought it
// is the bar it was before, 88 damage at 3.3 swings a second.
func TestTheCrowbarCatchesUpWhenLevelled(t *testing.T) {
	near := func(a, b float32) bool { return a-b < 1e-3 && b-a < 1e-3 }
	s := WeaponStats(WCrowbar, [NumTracks]uint8{})
	if !near(s.Damage, 32) || !near(s.Rate, 1.7) {
		t.Errorf("a new crowbar: %.2f damage at %.3f a second, want 32 at 1.7", s.Damage, s.Rate)
	}
	var lv [NumTracks]uint8
	lv[TrackDamage], lv[TrackRate] = MaxLevel, MaxLevel
	s = WeaponStats(WCrowbar, lv)
	if !near(s.Damage, 88) || !near(s.Rate, 3.315) {
		t.Errorf("a fully bought crowbar: %.2f damage at %.3f a second, want 88 at 3.315", s.Damage, s.Rate)
	}
	// The other blades keep the usual tracks.
	k := WeaponStats(WKatana, lv)
	if want := Weapons[WKatana].Damage * (1 + .22*MaxLevel); !near(k.Damage, want) {
		t.Errorf("a fully bought katana: %.2f damage, want %.2f", k.Damage, want)
	}
}
