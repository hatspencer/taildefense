package game

import "testing"

// sleepingGuard puts a sleeping guard of the first site down at x, y with hp health.
func sleepingGuard(t *testing.T, w *World, x, y, hp float32) *Creep {
	t.Helper()
	c := spawnAt(t, w, CWalker, x, y)
	c.HP, c.MaxHP = hp, hp
	c.Home, c.HX, c.HY, c.Asleep = 1, x, y, true
	return c
}

// A turret in range of a sleeping guard wears it down and kills it: being shot wakes it, and
// settling back at its post must not heal what the turret took off.
func TestATurretWearsDownASleepingGuard(t *testing.T) {
	w, s := loneTurret(t, STurretGun)
	w.PhaseLeft = 1e6
	p := mustJoin(t, w, "ana")
	p.X, p.Y = w.CoreX+40, w.CoreY+40 // nowhere near
	dmg := StructStats(s).Damage
	g := sleepingGuard(t, w, s.CX()+4, s.CY(), dmg*12)
	id := g.ID
	alive := func() *Creep {
		for i := range w.Creeps {
			if c := &w.Creeps[i]; c.ID == id && c.HP > 0 {
				return c
			}
		}
		return nil
	}
	low := g.MaxHP
	for i := 0; i < TickRate*30; i++ {
		w.PhaseLeft = 1e6
		w.Step()
		c := alive()
		if c == nil {
			return
		}
		low = min(low, c.HP)
	}
	c := alive()
	t.Fatalf("after 30 s of a turret the guard has %.0f of %.0f (lowest %.0f)", c.HP, c.MaxHP, low)
}

// A grenade or an airstrike on a sleeping guard from far off leaves it hurt; from within
// huntLose it comes for the thrower, from across the map it stays put, hurt.
func TestABlastFromFarOffLeavesAGuardHurt(t *testing.T) {
	for _, tc := range []struct {
		name string
		kind EffectKind
		away float32
		hunt bool
	}{
		{"grenade", EffGrenade, provokeMax + 6, true},
		{"airstrike", EffAirstrike, huntLose + 20, false},
	} {
		w := newBare(5)
		w.PhaseLeft = 1e6
		p := mustJoin(t, w, "ana")
		p.HP, p.MaxHP = 1e6, 1e6
		p.Order.Kind = OrderHold
		p.Weapons[p.Cur].Ammo, p.Weapons[p.Cur].Reload = 0, 1e9
		x, y := w.CoreX+50, w.CoreY
		for w.At(int(x), int(y)).Solid() || w.StructAt(int(x), int(y)) >= 0 {
			y++
		}
		id := sleepingGuard(t, w, x, y, 1000).ID
		guard := func() *Creep { return &w.Creeps[w.creepIndex(id)] }
		p.X, p.Y = x-tc.away, y
		w.Effects = append(w.Effects, Effect{Kind: tc.kind, X0: x, Y0: y, X: x, Y: y, R: 3,
			Left: Dt / 2, Total: 1, Damage: 200, Owner: int8(p.ID)})
		w.Step()
		hurt := guard().HP
		if hurt >= guard().MaxHP {
			t.Fatalf("%s: the blast did nothing", tc.name)
		}
		for i := 0; i < TickRate*2; i++ {
			w.PhaseLeft = 1e6
			w.Step()
			if g := guard(); g.HP > hurt {
				t.Fatalf("%s: the guard healed from %.0f to %.0f in %d ticks", tc.name, hurt, g.HP, i+1)
			}
		}
		g := guard()
		if hunting := g.Hunt == int8(p.ID) || g.Chase == int8(p.ID); hunting != tc.hunt {
			t.Fatalf("%s from %.0f tiles: hunting the thrower %v, asleep %v", tc.name, tc.away, hunting, g.Asleep)
		}
	}
}

// At night a grenade hurts what nobody can see, a sleeping guard and a wanderer alike, while
// an aimed shot still goes through them.
func TestAtNightABlastFindsWhatIsInTheDark(t *testing.T) {
	w := NewGame(5, DiffHard)
	w.PhaseLeft = 1e6
	for _, c := range w.Creeps {
		w.freeIDs = append(w.freeIDs, c.ID)
	}
	w.Creeps = w.Creeps[:0]
	p := mustJoin(t, w, "ana")
	p.X, p.Y = w.CoreX+40, w.CoreY
	for y := p.Y - 3; y < p.Y+4; y++ {
		for x := p.X - 1; x < p.X+20; x++ {
			w.Terrain[int(y)*w.W+int(x)] = TGrass
		}
	}
	g := sleepingGuard(t, w, p.X+15, p.Y, 1e4)
	wd := spawnAt(t, w, CWalker, p.X+15, p.Y+2)
	wd.MaxHP, wd.Wander = 1e4, true
	w.discover()
	w.grid.build(w.Creeps)
	if !w.hidden(g) || !w.hidden(wd) {
		t.Fatal("the creeps are not out in the dark")
	}
	owner := int8(p.ID)
	w.hitscan(owner, p.X, p.Y, 0, 28, 10, 5, 0, 0, plainShot)
	if g.HP < g.MaxHP {
		t.Fatalf("an aimed shot hit the guard in the dark: %.0f", g.HP)
	}
	w.shooter = owner
	w.explode(p.X+15, p.Y+1, 3, 200, owner, 0)
	w.shooter = -1
	if g.HP >= g.MaxHP || wd.HP >= wd.MaxHP {
		t.Fatalf("the grenade missed what is in the dark: guard %.0f, wanderer %.0f", g.HP, wd.HP)
	}
	// Burning ground the same.
	hg, hw := g.HP, wd.HP
	w.Effects = append(w.Effects[:0], Effect{Kind: EffNapalm, X: p.X + 15, Y: p.Y + 1, R: 3, Left: 1, Total: 1,
		Damage: 50, Owner: owner})
	w.stepEffects()
	if g.HP >= hg || wd.HP >= hw {
		t.Fatalf("the fire missed what is in the dark: guard %.0f, wanderer %.0f", g.HP, wd.HP)
	}
}
