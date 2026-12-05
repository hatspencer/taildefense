package game

import (
	"math"
	"testing"
)

// A survivor's own damage fills the meter; a turret's does not.
func TestDamageChargesTheUltimate(t *testing.T) {
	w := newBare(3)
	p, _ := w.Join("ana", "ana@example")
	w.Queue = []Spawn{{At: 1e9}}
	w.SpawnCreep(CBoss, p.X+6, p.Y)
	i := int32(len(w.Creeps) - 1)
	w.turretFire = true
	w.damage(i, 500, int8(p.ID))
	w.turretFire = false
	if p.Ult != 0 {
		t.Fatalf("a turret's damage charged %.3f", p.Ult)
	}
	w.damage(i, 500, int8(p.ID))
	if p.Ult <= 0 {
		t.Fatal("no charge from 500 damage")
	}
	// Nothing fills it while one runs.
	before := p.Ult
	p.Buff, p.BuffLeft = WSMG, 5
	w.damage(i, 500, int8(p.ID))
	if p.Ult != before {
		t.Fatal("charged while an ultimate ran")
	}
}

// Dead Eye marks, holds fire, then kills every walker in sight and hurts a brute.
func TestDeadEyeShootsEverythingInSight(t *testing.T) {
	w := newBare(3)
	p, _ := w.Join("ana", "ana@example")
	w.Queue = []Spawn{{At: 1e9}}
	for k := 0; k < 4; k++ {
		w.SpawnCreep(CWalker, p.X+3+float32(k), p.Y+2)
	}
	w.SpawnCreep(CBrute, p.X-5, p.Y)
	for i := range w.Creeps {
		w.Creeps[i].Asleep = true
	}
	p.Ult = 1
	if err := w.Cast(p, AbUltimate, p.X, p.Y); err != nil {
		t.Fatal(err)
	}
	if !p.marking() {
		t.Fatal("not marking")
	}
	run(w, TickRate*2, func() bool { return !p.marking() })
	walkers, brute := 0, false
	for i := range w.Creeps {
		c := &w.Creeps[i]
		if c.Kind == CWalker {
			walkers++
		}
		if c.Kind == CBrute {
			brute = true
			if c.HP >= Creeps[CBrute].HP {
				t.Fatal("the brute was not hit")
			}
		}
	}
	if walkers > 0 || !brute {
		t.Fatalf("%d walkers left, brute alive %v", walkers, brute)
	}
}

// The rifle's ultimate goes through a whole line, and no round is spent under an ultimate.
func TestRailgunPiercesEverything(t *testing.T) {
	w := newBare(3)
	p, _ := w.Join("ana", "ana@example")
	w.Queue = []Spawn{{At: 1e9}}
	p.Weapons[WRifle] = WeaponState{Owned: true, Ammo: 5}
	p.Cur = WRifle
	p.Buff, p.BuffLeft = WRifle, 10
	for k := 0; k < 8; k++ {
		w.SpawnCreep(CWalker, p.X+2+float32(k)*.9, p.Y)
	}
	w.grid.build(w.Creeps)
	st := w.playerStats(p)
	w.hitscan(int8(p.ID), p.X, p.Y, 0, 20, 1, st.Pierce, 0, uint8(WRifle)+TracerUlt, plainShot)
	for i := range w.Creeps {
		if w.Creeps[i].HP >= Creeps[CWalker].HP {
			t.Fatalf("walker %d of 8 not hit", i+1)
		}
	}
}

// The MIRV splits into bomblets over its point.
func TestClusterRocketSplits(t *testing.T) {
	w := newBare(3)
	p, _ := w.Join("ana", "ana@example")
	w.Queue = []Spawn{{At: 1e9}}
	p.Weapons[WLauncher] = WeaponState{Owned: true, Ammo: 4}
	p.Cur, p.Ult = WLauncher, 1
	if err := w.Cast(p, AbUltimate, p.X+8, p.Y); err != nil {
		t.Fatal(err)
	}
	if !run(w, TickRate*2, func() bool {
		n := 0
		for _, e := range w.Effects {
			if e.Kind == EffGrenade {
				n++
			}
		}
		return n == mirvBomblets
	}) {
		t.Fatal("no bomblets")
	}
}

// Berserk shrugs off slows and stuns.
func TestBerserkShrugsOffStuns(t *testing.T) {
	w := newBare(3)
	p, _ := w.Join("ana", "ana@example")
	p.Weapons[WCrowbar].Owned = true
	p.Cur, p.Buff, p.BuffLeft = WCrowbar, WCrowbar, 8
	p.slow(2)
	p.stun(2)
	if p.slowLeft > 0 || p.Stunned() {
		t.Fatal("slowed or stunned while berserk")
	}
}

// A grenade from level 4 leaves the ground burning.
func TestAHighGrenadeLeavesFire(t *testing.T) {
	w := newBare(3)
	p, _ := w.Join("ana", "ana@example")
	w.Queue = []Spawn{{At: 1e9}}
	p.Abil[AbGrenade].Lv = 4
	if err := w.Cast(p, AbGrenade, p.X+6, p.Y); err != nil {
		t.Fatal(err)
	}
	if !run(w, TickRate*2, func() bool {
		for _, e := range w.Effects {
			if e.Kind == EffNapalm {
				return true
			}
		}
		return false
	}) {
		t.Fatal("no fire")
	}
	p.Gold = 1e6
	a := &w.Structs[w.Armory]
	p.X, p.Y = a.CX(), a.CY()+2
	if err := w.BuyAbility(p, AbGrenade); err != nil {
		t.Fatal(err)
	}
	if w.BuyAbility(p, AbGrenade) == nil {
		t.Fatal("a grenade past level 5")
	}
	if w.BuyAbility(p, AbDash) != nil || w.BuyAbility(p, AbDash) != nil || w.BuyAbility(p, AbDash) != nil || w.BuyAbility(p, AbDash) == nil {
		t.Fatal("dash does not stop at level 3")
	}
}

// A structure the creeps destroy leaves a ghost; FixAll rebuilds it and mends the rest, and
// not once the game is over.
func TestFixAllRebuildsAndRepairs(t *testing.T) {
	w := New(5)
	w.PhaseLeft = 1e6
	p, _ := w.Join("ana", "ana@example")
	wall, turret := -1, -1
	for i := range w.Structs {
		switch w.Structs[i].Kind {
		case SWall:
			if wall < 0 {
				wall = i
			}
		case STurretGun:
			if turret < 0 {
				turret = i
			}
		}
	}
	wx, wy := w.Structs[wall].X, w.Structs[wall].Y
	w.Structs[wall].HP = 0
	w.Structs[turret].HP = w.Structs[turret].MaxHP / 2
	w.Step()
	if s := &w.Structs[wall]; s.Alive || !s.Ghost {
		t.Fatalf("destroyed wall: alive %v ghost %v", s.Alive, s.Ghost)
	}
	cost := w.FixCost(p)
	if cost <= p.Price(SWall) {
		t.Fatalf("fix cost %d", cost)
	}
	p.Gold = 1000
	rebuilt, mended, err := w.FixAll(p)
	if err != nil || rebuilt != 1 || mended != 1 {
		t.Fatalf("rebuilt %d mended %d: %v", rebuilt, mended, err)
	}
	if spent := 1000 - p.Gold; spent != cost {
		t.Fatalf("spent %d, quoted %d", spent, cost)
	}
	if si := w.StructAt(int(wx), int(wy)); si < 0 || w.Structs[si].Kind != SWall {
		t.Fatal("the wall is not back")
	}
	if !w.Structs[turret].mended() {
		t.Fatal("the turret is not mended")
	}
	if _, _, err := w.FixAll(p); err == nil {
		t.Fatal("fixed a whole base")
	}
	// A ghost built over is gone.
	si := w.StructAt(int(wx), int(wy))
	w.Structs[si].HP = 0
	w.Step()
	if _, err := w.Sell(p, si); err == nil {
		t.Fatal("sold a destroyed wall")
	}
	w.place(SGate, int(wx), int(wy), int8(p.ID))
	for i := range w.Structs {
		if w.Structs[i].Ghost {
			t.Fatal("a ghost under a gate")
		}
	}
	w.Structs[turret].HP = 1
	w.Phase = PhaseOver
	if _, _, err := w.FixAll(p); err == nil || w.Structs[turret].mended() {
		t.Fatalf("fixed a game that is over: %v", err)
	}
}

// fixInPhase knocks two walls down to ghosts and a turret to a third of its health on seed 5,
// puts the world in phase, lets setup do its part, gives the survivor 1000 gold and has them
// fix all. It returns what was quoted and spent and the ghosts' slots.
func fixInPhase(t *testing.T, phase Phase, setup func(w *World, p *Player, ghosts [2]int)) (w *World, quoted, spent int32, rebuilt, mended int, err error, ghosts [2]int) {
	t.Helper()
	w = New(5)
	w.PhaseLeft = 1e6
	p, _ := w.Join("ana", "ana@example")
	n, turret := 0, -1
	for i := range w.Structs {
		switch w.Structs[i].Kind {
		case SWall:
			if n < 2 {
				ghosts[n] = i
				n++
			}
		case STurretGun:
			if turret < 0 {
				turret = i
			}
		}
	}
	for _, i := range ghosts {
		w.Structs[i].HP = 0
	}
	w.Structs[turret].HP = w.Structs[turret].MaxHP / 3
	w.Step()
	for _, i := range ghosts {
		if !w.Structs[i].Ghost {
			t.Fatal("a destroyed wall left no ghost")
		}
	}
	w.Phase = phase
	w.Queue = []Spawn{{At: 1e9}}
	if setup != nil {
		setup(w, p, ghosts)
	}
	p.Gold = 1000
	quoted = w.FixCost(p)
	rebuilt, mended, err = w.FixAll(p)
	return w, quoted, 1000 - p.Gold, rebuilt, mended, err, ghosts
}

// FixAll in a wave is FixAll between waves: the ghosts rebuilt at their price and first level,
// the damaged mended at what repairing them costs, a ghost a creep stands on left a ghost, and
// nothing for a survivor who is down.
func TestFixAllInAWave(t *testing.T) {
	_, quoted, between, rebuilt, mended, err, _ := fixInPhase(t, PhaseBuild, nil)
	if err != nil || rebuilt != 2 || mended != 1 || between != quoted {
		t.Fatalf("between waves: rebuilt %d mended %d spent %d quoted %d: %v", rebuilt, mended, between, quoted, err)
	}
	w, quoted, spent, rebuilt, mended, err, ghosts := fixInPhase(t, PhaseWave, nil)
	if err != nil || rebuilt != 2 || mended != 1 || spent != between || spent != quoted {
		t.Fatalf("in a wave: rebuilt %d mended %d spent %d (between waves %d, quoted %d): %v", rebuilt, mended, spent, between, quoted, err)
	}
	for _, i := range ghosts {
		g := &w.Structs[i]
		si := w.StructAt(int(g.X), int(g.Y))
		if si < 0 || w.Structs[si].Kind != SWall || w.Structs[si].Level != 1 || !w.Structs[si].mended() || w.Structs[si].Ghost {
			t.Fatal("a wall is not back whole at its first level")
		}
	}
	if err := w.Check(); err != nil {
		t.Fatal(err)
	}
	for range 3 * TickRate {
		w.Step()
	}
	if err := w.Check(); err != nil {
		t.Fatal(err)
	}
	// A creep on a ghost's ground: that one stays a ghost and is not paid for; the other
	// comes back.
	var wallPrice int32
	w, _, spent, rebuilt, mended, err, ghosts = fixInPhase(t, PhaseWave, func(w *World, p *Player, ghosts [2]int) {
		wallPrice = p.Price(SWall)
		g := &w.Structs[ghosts[0]]
		if !w.SpawnCreep(CWalker, float32(g.X)+.5, float32(g.Y)+.5) {
			t.Fatal("no creep spawned")
		}
		w.Step() // into the grid the creeps are found by
	})
	if err != nil || rebuilt != 1 || mended != 1 || !w.Structs[ghosts[0]].Ghost {
		t.Fatalf("creep on a ghost: rebuilt %d mended %d ghost %v: %v", rebuilt, mended, w.Structs[ghosts[0]].Ghost, err)
	}
	if spent != between-wallPrice {
		t.Fatalf("spent %d with one ghost left, %d for both", spent, between)
	}
	// Down, nothing.
	_, _, spent, _, _, err, _ = fixInPhase(t, PhaseWave, func(w *World, p *Player, _ [2]int) { p.Alive, p.HP = false, 0 })
	if err == nil || spent != 0 {
		t.Fatalf("fixed while down: spent %d", spent)
	}
	// The evac comes after the last wave: building goes on in it, and so does this.
	_, _, _, rebuilt, _, err, _ = fixInPhase(t, PhaseEvac, nil)
	if err != nil || rebuilt != 2 {
		t.Fatalf("in the evac: rebuilt %d: %v", rebuilt, err)
	}
}

// Overkill charges nothing: a hit fills the meter by the hit points it takes.
func TestOverkillDoesNotCharge(t *testing.T) {
	w := newBare(3)
	p := mustJoin(t, w, "ana")
	w.Queue = []Spawn{{At: 1e9}}
	w.SpawnCreep(CWalker, p.X+6, p.Y)
	w.SpawnCreep(CWalker, p.X+6, p.Y+2)
	hp := w.Creeps[0].HP
	w.damage(0, hp, int8(p.ID))
	small := p.Ult
	if small <= 0 {
		t.Fatalf("a walker's health charged %.4f", small)
	}
	w.damage(1, hp*10, int8(p.ID))
	if big := p.Ult - small; big > small*1.001 {
		t.Fatalf("ten times a walker's health charged %.4f, its health %.4f", big, small)
	}
}

// The meter is measured against the wave up to wave 16; past it the wave counts 30 walkers more
// a wave, a swarm counts as a wave and a half, and the difficulty's wave size and creep health
// scale it.
func TestUltimateMeterGrowsSlowerLate(t *testing.T) {
	w := newBare(3)
	full := func(wave int, diff Difficulty) float32 {
		w.Wave, w.Diff = wave, diff
		return w.ultFull()
	}
	near := func(got, want float32) bool { return math.Abs(float64(got/want-1)) < 1e-5 }
	old := func(wave int) float32 {
		return ultWaves * ultShare * Budget(wave, 1) * Creeps[CWalker].HP * HPScale(wave)
	}
	for wave := 1; wave <= 16; wave++ {
		if wave%5 != 0 && !near(full(wave, DiffNormal), old(wave)) {
			t.Fatalf("wave %d: %.0f, was %.0f", wave, full(wave, DiffNormal), old(wave))
		}
	}
	// Wave 3: 70.009 walkers of 40 hit points at 1.316 times, 37% of three waves.
	if got := full(3, DiffNormal); !near(got, 4090.6772) {
		t.Fatalf("wave 3: %.1f", got)
	}
	// Past 16: 597.84 walkers at wave 16, then 30 more a wave, below the whole wave.
	for _, c := range []struct {
		wave int
		want float32
	}{{16, 136039.22}, {17, 154545.86}, {24, 334095.34}} {
		got := full(c.wave, DiffNormal)
		if !near(got, c.want) {
			t.Fatalf("wave %d: %.1f, want %.1f", c.wave, got, c.want)
		}
		if c.wave > 16 && got >= old(c.wave) {
			t.Fatalf("wave %d: %.0f is not below %.0f", c.wave, got, old(c.wave))
		}
	}
	// Wave 20 is a swarm: 717.84 walkers, half again, not the swell's 2.5 times.
	if got := full(20, DiffNormal); !near(got, 330307.94) {
		t.Fatalf("swarm wave 20: %.1f", got)
	}
	if got := ultWave(20); !near(got, 1.5*717.8432) {
		t.Fatalf("swarm wave 20 counts %.2f walkers, not 1.5 times 717.84", got)
	}
	// Hard is 1.3 times the wave at 1.4 times the health.
	d := Difficulties[DiffHard]
	for _, wave := range []int{3, 20, 24} {
		if got, want := full(wave, DiffHard), full(wave, DiffNormal)*d.Count*d.HP; !near(got, want) {
			t.Fatalf("hard wave %d: %.0f, want %.0f", wave, got, want)
		}
	}
	if got := full(24, DiffHard); !near(got, 608053.52) {
		t.Fatalf("hard wave 24: %.1f", got)
	}
}
