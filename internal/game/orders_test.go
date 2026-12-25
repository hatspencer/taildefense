package game

import (
	"math"
	"testing"
)

func run(w *World, ticks int, until func() bool) bool {
	for i := 0; i < ticks; i++ {
		w.Step()
		if until() {
			return true
		}
	}
	return false
}

func TestAMoveOrderWalksOutOfTheBaseThroughAGate(t *testing.T) {
	w := newBare(3)
	p, _ := w.Join("ana", "ana@example")
	// Straight north of the generator, well outside the wall.
	gx, gy := w.CoreX+.5, w.CoreY-18
	for w.At(int(gx), int(gy)).Solid() || w.StructAt(int(gx), int(gy)) >= 0 {
		gx++
	}
	w.MoveTo(p, gx, gy, false)
	if len(p.walk.pts) == 0 {
		t.Fatal("no path planned")
	}
	if !run(w, TickRate*20, func() bool { return p.Order.Kind == OrderIdle }) {
		t.Fatalf("still walking after 20s at %.1f,%.1f", p.X, p.Y)
	}
	if dx, dy := p.X-gx, p.Y-gy; dx*dx+dy*dy > .3*.3 {
		t.Fatalf("stopped at %.1f,%.1f, wanted %.1f,%.1f", p.X, p.Y, gx, gy)
	}
}

func TestAnUnreachablePointWalksAsNearAsItGets(t *testing.T) {
	w := newBare(3)
	p, _ := w.Join("ana", "ana@example")
	core := &w.Structs[w.Core]
	w.MoveTo(p, core.CX(), core.CY(), false)
	run(w, TickRate*10, func() bool { return p.Order.Kind == OrderIdle })
	if p.Order.Kind != OrderIdle {
		t.Fatal("never gave up walking into the generator")
	}
	if dx, dy := p.X-core.CX(), p.Y-core.CY(); dx*dx+dy*dy > 4*4 {
		t.Fatalf("stopped %.1f,%.1f away", dx, dy)
	}
}

func TestIdleSurvivorsShootAndAttackMoveStopsToFight(t *testing.T) {
	w := newBare(7)
	p, _ := w.Join("ana", "ana@example")
	w.Phase = PhaseWave
	w.Queue = []Spawn{{At: 1e9}}
	w.SpawnCreep(CWalker, p.X+6, p.Y)
	if !run(w, TickRate*10, func() bool { return len(w.Creeps) == 0 }) {
		t.Fatal("an idle survivor did not kill a walker in range")
	}
	// Attack-move into a creep: the walk pauses while it dies.
	w.SpawnCreep(CWalker, p.X, p.Y+9)
	w.MoveTo(p, p.X, p.Y+12, true)
	if !run(w, TickRate*10, func() bool { return len(w.Creeps) == 0 }) {
		t.Fatal("attack-move did not kill the walker")
	}
	if p.Kills != 2 {
		t.Errorf("kills %d", p.Kills)
	}
}

func TestAttackOrderChasesOneCreep(t *testing.T) {
	w := newBare(7)
	p, _ := w.Join("ana", "ana@example")
	w.Phase = PhaseWave
	w.Queue = []Spawn{{At: 1e9}}
	w.SpawnCreep(CWalker, p.X+4, p.Y)    // nearer, not the target
	w.SpawnCreep(CBrute, p.X+30, p.Y+30) // outside range, through the gate
	w.Step()
	target := w.Creeps[1].ID
	if err := w.AttackCreep(p, target); err != nil {
		t.Fatal(err)
	}
	run(w, TickRate*2, func() bool { return false })
	if w.creepIndex(target) >= 0 && w.Creeps[w.creepIndex(target)].HP == w.Creeps[w.creepIndex(target)].MaxHP && !p.Moving {
		t.Fatal("not chasing the brute")
	}
}

// Between ticks every creep left alive can be named in an order, those the dead's slots
// were filled with included: the index by id is as the tick left the creeps, not as it
// found them.
func TestACreepMovedUpByTheReapCanBeAttacked(t *testing.T) {
	w := newBare(7)
	p, _ := w.Join("ana", "ana@example")
	w.Phase = PhaseWave
	w.Queue = []Spawn{{At: 1e9}}
	for i := 0; i < 4; i++ {
		w.SpawnCreep(CWalker, p.X+30+float32(i), p.Y+30)
	}
	w.Step()
	last := w.Creeps[len(w.Creeps)-1].ID
	w.Creeps[0].HP = 0
	w.Step()
	if w.Creeps[0].ID != last {
		t.Fatalf("the reap did not move the last creep up: %d first", w.Creeps[0].ID)
	}
	if err := w.AttackCreep(p, last); err != nil {
		t.Fatalf("the creep moved into the dead one's slot: %v", err)
	}
}

func TestABuildOrderWalksThereAndBuilds(t *testing.T) {
	w := newBare(5)
	p, _ := w.Join("bo", "bo@example")
	p.Gold = 1000
	x, y := int(w.CoreX)+8, int(w.CoreY)+8
	for w.At(x, y).Solid() || w.StructAt(x, y) >= 0 {
		x++
	}
	if err := w.OrderBuild(p, STurretGun, x, y); err != nil {
		t.Fatal(err)
	}
	if !run(w, TickRate*10, func() bool { return w.StructKindAt(x, y) == STurretGun }) {
		t.Fatalf("not built; at %.1f,%.1f, order %v, toasts %v", p.X, p.Y, p.Order.Kind, w.Toasts)
	}
	if p.Gold != 1000-p.Price(STurretGun) {
		t.Errorf("gold %d", p.Gold)
	}
	if err := w.OrderBuild(p, STurretGun, int(w.CoreX)+60, int(w.CoreY)); err == nil {
		t.Error("ordered a build outside the build radius")
	}
}

func TestRepairOrderPaysAndHeals(t *testing.T) {
	w := newBare(5)
	p, _ := w.Join("bo", "bo@example")
	si := -1
	for i := range w.Structs {
		if w.Structs[i].Kind == SWall {
			si = i
			break
		}
	}
	s := &w.Structs[si]
	s.HP = s.MaxHP / 2
	gold := p.Gold
	if err := w.OrderRepair(p, si); err != nil {
		t.Fatal(err)
	}
	if !run(w, TickRate*30, func() bool { return s.HP >= s.MaxHP }) {
		t.Fatalf("hp %.0f/%.0f, order %v", s.HP, s.MaxHP, p.Order.Kind)
	}
	if p.Gold >= gold {
		t.Error("repair was free")
	}
}

func TestAbilities(t *testing.T) {
	w := newBare(7)
	p, _ := w.Join("ana", "ana@example")
	w.Phase = PhaseWave
	w.Queue = []Spawn{{At: 1e9}}
	if err := w.Cast(p, AbGrenade, p.X+5, p.Y); err == nil {
		t.Fatal("cast a locked grenade")
	}
	p.Gold = 10000
	a := &w.Structs[w.Armory]
	p.X, p.Y = a.CX(), a.CY()+2
	if err := w.BuyAbility(p, AbGrenade); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 5; i++ {
		w.SpawnCreep(CWalker, p.X+5, p.Y+float32(i)*.3-.6)
	}
	// What the five have left between them: the dead are gone from the list.
	left := func() (hp float32) {
		for i := range w.Creeps {
			hp += w.Creeps[i].HP
		}
		return hp
	}
	p.Order.Kind = OrderHold
	p.Weapons[p.Cur].Ammo = 0 // only the grenade does damage
	p.Weapons[p.Cur].Reload = 100
	w.Step()
	hp := left()
	// Thrown short, at where the walkers will be when it lands: they close on the survivor
	// through its fuse, and how fast is the dice's business.
	if err := w.Cast(p, AbGrenade, p.X+1, p.Y); err != nil {
		t.Fatal(err)
	}
	if err := w.Cast(p, AbGrenade, p.X+1, p.Y); err == nil {
		t.Fatal("cast twice without a cooldown")
	}
	if len(w.Effects) != 1 {
		t.Fatalf("effects %v", w.Effects)
	}
	run(w, TickRate, func() bool { return false })
	if len(w.Effects) != 0 {
		t.Fatal("the grenade never landed")
	}
	if left() >= hp {
		t.Fatal("the grenade did no damage")
	}

	// Every weapon's ultimate casts on a full meter, and not on an empty one.
	for k := WeaponKind(0); k < NumWeapons; k++ {
		p.Weapons[k].Owned = true
		p.Cur = k
		p.BuffLeft, p.Ult, p.Art = 0, .5, ArtNone
		if w.Cast(p, AbUltimate, p.X+4, p.Y) == nil {
			t.Fatalf("%s cast half charged", Ultimates[k].Name)
		}
		p.Ult = 1
		if err := w.Cast(p, AbUltimate, p.X+4, p.Y); err != nil {
			t.Fatalf("%s: %v", Ultimates[k].Name, err)
		}
		if p.Ult != 0 {
			t.Fatalf("%s left the meter at %.2f", Ultimates[k].Name, p.Ult)
		}
		w.Step()
	}
	p.BuffLeft, p.Art = 0, ArtNone

	// A dash stops at walls.
	core := &w.Structs[w.Core]
	p.X, p.Y = core.CX(), core.CY()+4
	p.Abil[AbDash] = AbilityState{Lv: 3}
	if err := w.Cast(p, AbDash, core.CX(), core.CY()); err != nil {
		t.Fatal(err)
	}
	if !CanStand(w, p.X, p.Y) || p.Y < core.CY()+1.5 {
		t.Fatalf("dashed into the generator: %.1f,%.1f", p.X, p.Y)
	}
}

// newBare is a world with its loot guards cleared away, for tests that count creeps.
func newBare(seed uint64) *World {
	w := free(New(seed))
	for _, c := range w.Creeps {
		w.freeIDs = append(w.freeIDs, c.ID)
	}
	w.Creeps = w.Creeps[:0]
	w.countGuards()
	return w
}

// free lets a test world's survivors leave the base and search before wave 1, as a test of
// anything but the opening wants (World.held).
func free(w *World) *World {
	w.free = true
	return w
}

// mustJoin joins a survivor named name to w, failing the test if it can't.
func mustJoin(t *testing.T, w *World, name string) *Player {
	t.Helper()
	p, err := w.Join(name, name+"@example")
	if err != nil {
		t.Fatalf("join %s: %v", name, err)
	}
	return p
}

func TestPingsGoOutOnceAndAreMetered(t *testing.T) {
	w := newBare(3)
	p, _ := w.Join("ana", "ana@example")
	for i := 0; i < 5; i++ {
		if err := w.Ping(p, 10, 12, PingDanger); err != nil {
			t.Fatal(err)
		}
	}
	w.Step()
	if len(w.Pings) != pingBurst {
		t.Fatalf("%d pings went out, want the burst of %d", len(w.Pings), pingBurst)
	}
	if g := w.Pings[0]; g.Player != p.ID || g.X != 10 || g.Y != 12 || g.Kind != PingDanger {
		t.Fatalf("ping %+v", g)
	}
	w.Step()
	if len(w.Pings) != 0 {
		t.Fatalf("%d pings carried into the next tick", len(w.Pings))
	}
	run(w, pingCost, func() bool { return false })
	_ = w.Ping(p, 10, 12, PingHere)
	w.Step()
	if len(w.Pings) != 1 {
		t.Fatalf("after a second, %d pings went out, want 1", len(w.Pings))
	}
	if err := w.Ping(p, -1, 12, PingHere); err == nil {
		t.Fatal("a ping off the map was taken")
	}
}

func TestSteeringWalksWhileRepeatedAndLapses(t *testing.T) {
	w := newBare(3)
	p, _ := w.Join("ana", "ana@example")
	x0 := p.X
	for i := 0; i < TickRate; i++ {
		if i%4 == 0 {
			w.Steer(p, 0, true) // east
		}
		w.Step()
	}
	if p.X-x0 < 3 {
		t.Fatalf("walked %.1f east in a second of steering", p.X-x0)
	}
	x1 := p.X
	run(w, TickRate, func() bool { return false })
	if p.Order.Kind != OrderIdle || p.X-x1 > 3 {
		t.Fatalf("still steering without repeats: order %d, %.1f further", p.Order.Kind, p.X-x1)
	}
	w.Steer(p, 0, true)
	w.Steer(p, 0, false)
	if p.Order.Kind != OrderIdle {
		t.Fatal("letting go did not stop")
	}
}

func TestMedkitsHealUnlessAHitCutsThemShort(t *testing.T) {
	w := newBare(3)
	p, _ := w.Join("ana", "ana@example")
	w.Phase = PhaseWave // no break-time regen
	w.Queue = []Spawn{{At: 1e9}}
	w.Structs[w.Core].Alive = false // nor the generator's
	if err := w.UseMedkit(p); err == nil {
		t.Fatal("used a medkit at full health")
	}
	p.HP = 20
	if err := w.UseMedkit(p); err != nil || p.Medkits != 0 {
		t.Fatalf("use: %v, %d left", err, p.Medkits)
	}
	run(w, TickRate*medkitTime+2, func() bool { return false })
	if p.HP < 20+p.MaxHP*medkitHeal-1 {
		t.Fatalf("healed to %.0f", p.HP)
	}
	p.HP, p.Medkits = 20, 1
	w.UseMedkit(p)
	w.Step()
	w.hurtPlayer(p, 1, "")
	run(w, TickRate*medkitTime, func() bool { return false })
	if p.HP > 25 {
		t.Fatalf("a hit did not stop the healing: %.0f", p.HP)
	}
	if err := w.UseMedkit(p); err == nil {
		t.Fatal("used a medkit with none left")
	}
}

func TestAWeaponRunDryReloadsWhileAnotherIsInHand(t *testing.T) {
	w := newBare(3)
	p, _ := w.Join("ana", "ana@example")
	p.Weapons[WSMG] = WeaponState{Owned: true, Ammo: Weapons[WSMG].Mag}
	p.Weapons[WPistol].Ammo = 0
	p.Weapons[WPistol].Reload = WeaponStats(WPistol, p.Weapons[WPistol].Lv).Reload
	if err := w.Select(p, WSMG); err != nil {
		t.Fatal(err)
	}
	run(w, int(p.Weapons[WPistol].Reload*TickRate)+2, func() bool { return false })
	if ws := p.Weapons[WPistol]; ws.Reload != 0 || ws.Ammo != WeaponStats(WPistol, ws.Lv).Mag {
		t.Fatalf("the pistol in the holster: reload %.2f, ammo %d", ws.Reload, ws.Ammo)
	}
}

func TestEveryTenthWaveFliesInACrateThatOpensForEveryone(t *testing.T) {
	w := newBare(5)
	a, _ := w.Join("ana", "ana@example")
	b, _ := w.Join("bo", "bo@example")
	w.Wave = 10
	w.endWave()
	if len(w.Effects) != 1 || w.Effects[0].Kind != EffDrop {
		t.Fatalf("no drop called after wave 10: %+v", w.Effects)
	}
	e := w.Effects[0]
	if d := math.Hypot(float64(e.X-w.CoreX), float64(e.Y-w.CoreY)); d < BuildRadius {
		t.Fatalf("the crate comes down inside the walls, %.0f from the generator", d)
	}
	if !run(w, TickRate*(dropFlight+1), func() bool { return len(w.Crates) == 1 }) {
		t.Fatal("the crate never landed")
	}
	b.Medkits = 0
	gold := b.Gold
	a.X, a.Y = w.Crates[0].X+.5, w.Crates[0].Y
	a.Order = Order{Kind: OrderHold}
	if !run(w, TickRate*(crateOpen+1), func() bool { return len(w.Crates) == 0 }) {
		t.Fatal("standing by the crate did not open it")
	}
	if b.Gold <= gold || b.Medkits != b.MedkitMax() {
		t.Fatalf("the teammate got nothing: gold %d → %d, medkits %d", gold, b.Gold, b.Medkits)
	}
	w.Wave = 11
	w.endWave()
	for _, e := range w.Effects {
		if e.Kind == EffDrop {
			t.Fatal("a drop after wave 11")
		}
	}
}

// A walk by path (N twice, the minimap) shoots what comes in range on the way, as WASD does,
// without stopping or giving up the walk.
func TestAMoveOrderShootsOnTheWayAndStillArrives(t *testing.T) {
	w := newBare(3)
	p, _ := w.Join("ana", "ana@example")
	p.HP, p.MaxHP = 1e6, 1e6
	w.Phase = PhaseWave
	w.Queue = []Spawn{{At: 1e9}}
	gx, gy := w.CoreX+.5, w.CoreY-18
	for w.At(int(gx), int(gy)).Solid() || w.StructAt(int(gx), int(gy)) >= 0 {
		gx++
	}
	w.MoveTo(p, gx, gy, false)
	w.SpawnCreep(CBrute, p.X+4, p.Y)
	c := &w.Creeps[0]
	c.HP, c.MaxHP = 1e6, 1e6
	id := c.ID
	run(w, TickRate, func() bool { return false })
	i := w.creepIndex(id)
	if i < 0 || p.Order.Kind != OrderMove {
		t.Fatalf("creep %d, order %v after a second", i, p.Order.Kind)
	}
	if w.Creeps[i].HP >= 1e6 {
		t.Fatal("a survivor walking by path did not shoot the brute beside them")
	}
	if !run(w, TickRate*20, func() bool { return p.Order.Kind == OrderIdle }) {
		t.Fatalf("still walking after 20s at %.1f,%.1f", p.X, p.Y)
	}
	if dx, dy := p.X-gx, p.Y-gy; dx*dx+dy*dy > .3*.3 {
		t.Fatalf("stopped at %.1f,%.1f, wanted %.1f,%.1f", p.X, p.Y, gx, gy)
	}
}

// So does the walk to a loot site (E twice), and the search still begins on arrival.
func TestALootOrderShootsOnTheWayAndStillSearches(t *testing.T) {
	w := newBare(3)
	p, _ := w.Join("ana", "ana@example")
	p.HP, p.MaxHP = 1e6, 1e6
	w.Phase = PhaseWave
	w.Queue = []Spawn{{At: 1e9}}
	// An unguarded site out in the wilds with open ground 8 tiles off it, straight in from there.
	si := -1
	var sx, sy float32
	for i := range w.Sites {
		s := &w.Sites[i]
		dx, dy := s.SX-w.CoreX, s.SY-w.CoreY
		if s.Searched || s.Guard > 0 || s.Kind == SiteChurch || solidSite(s.Kind) || dx*dx+dy*dy < 30*30 {
			continue
		}
		for a := 0; a < 16 && si < 0; a++ {
			sn, cs := math.Sincos(float64(a) * math.Pi / 8)
			x, y := s.SX+8*float32(cs), s.SY+8*float32(sn)
			if CanStand(w, x, y) && CanStand(w, x+3, y) && clearLine(w, x, y, s.SX, s.SY) {
				si, sx, sy = i, x, y
			}
		}
		if si >= 0 {
			break
		}
	}
	if si < 0 {
		t.Fatal("no site with open ground round it")
	}
	s := &w.Sites[si]
	p.X, p.Y = sx, sy
	if err := w.OrderLoot(p, si); err != nil {
		t.Fatal(err)
	}
	w.SpawnCreep(CBrute, p.X+3, p.Y)
	c := &w.Creeps[0]
	c.HP, c.MaxHP = 1e6, 1e6
	id := c.ID
	hurt := false
	if !run(w, TickRate*20, func() bool {
		if siteReached(s, p.X, p.Y) {
			return true
		}
		if i := w.creepIndex(id); i >= 0 && w.Creeps[i].HP < 1e6 {
			hurt = true
		}
		return false
	}) {
		t.Fatalf("never reached the site at %.1f,%.1f (kind %d), at %.1f,%.1f with order %v", s.SX, s.SY, s.Kind, p.X, p.Y, p.Order.Kind)
	}
	if !hurt {
		t.Fatal("a survivor walking to a loot site did not shoot the brute beside them")
	}
	if p.Order.Kind != OrderLoot {
		t.Fatalf("order %v on arrival", p.Order.Kind)
	}
}
