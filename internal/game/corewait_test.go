package game

import (
	"strings"
	"testing"
)

// siegeWorld is a wave at the generator: the generator at half, three survivors rich enough
// to mend anything standing at its east side, and n brutes that do not die at its west side,
// too far from the survivors to go for them. No other creep comes.
func siegeWorld(t *testing.T, n int) (w *World, ps []*Player) {
	t.Helper()
	w = newBare(5)
	w.Phase = PhaseWave
	w.Queue = []Spawn{{At: 1e9}}
	core := &w.Structs[w.Core]
	core.HP = core.MaxHP / 2
	for _, name := range []string{"ana", "ben", "cy"} {
		p := mustJoin(t, w, name)
		p.Gold = 1e6
		p.X, p.Y = core.CX()+float32(core.W)/2+1.2, core.CY()-1+float32(len(ps))
		ps = append(ps, p)
	}
	for i := 0; i < n; i++ {
		x := float32(core.X) - 1
		y := float32(core.Y) + .5 + float32(i)*1.3
		if !w.SpawnCreep(CBrute, x, y) {
			t.Fatal("no creep spawned")
		}
		c := &w.Creeps[len(w.Creeps)-1]
		c.HP, c.MaxHP = 1e9, 1e9
	}
	return w, ps
}

// besiege keeps every creep on the generator, whatever noise the survivors make.
func besiege(w *World) {
	for i := range w.Creeps {
		c := &w.Creeps[i]
		c.Hunt, c.Siege, c.SiegeLeft = -1, int16(w.Core), 10
	}
}

// The cheat the owner met: creeps hit the generator while the survivors order it repaired
// over and over, as fast as they can press E. Three survivors mend 240 hit points a second,
// more than a few walkers take off; the generator must still only go down while it is hit.
func TestCreepsHittingTheGeneratorAreNotOutRepaired(t *testing.T) {
	w, ps := siegeWorld(t, 4)
	core := &w.Structs[w.Core]
	// The creeps get their first blows in before anyone presses.
	run(w, TickRate*2, func() bool { besiege(w); return false })
	start := core.HP
	if start >= core.MaxHP/2 {
		t.Fatalf("the creeps never hit the generator: %.0f of %.0f", core.HP, core.MaxHP)
	}
	for i := 0; i < TickRate*10; i++ {
		for _, p := range ps {
			_ = w.OrderRepair(p, w.Core)
		}
		besiege(w)
		hp := core.HP
		w.Step()
		if core.HP > hp {
			t.Fatalf("tick %d: the generator, under attack, went from %.1f to %.1f", i, hp, core.HP)
		}
	}
	if core.HP >= start {
		t.Fatalf("ten seconds of blows took nothing: %.0f, was %.0f", core.HP, start)
	}
}

// A hit on the generator refuses its repair for CoreRepairWait seconds, saying how long is
// left rounded up; each hit starts the wait over, and after it the repair is had again.
func TestTheGeneratorWaitsAfterEachHit(t *testing.T) {
	if CoreRepairWait != 5 {
		t.Fatalf("the generator waits %vs after a hit", CoreRepairWait)
	}
	w, ps := siegeWorld(t, 0)
	ana := ps[0]
	if w.CoreFixWait() != 0 {
		t.Fatalf("a new game waits %vs", w.CoreFixWait())
	}
	w.hurtStruct(w.Core, 10)
	if w.CoreFixWait() != CoreRepairWait {
		t.Fatalf("waits %vs after a hit", w.CoreFixWait())
	}
	run(w, TickRate*3/2, func() bool { return false })
	err := w.OrderRepair(ana, w.Core)
	if err == nil || err.Error() != "the generator is under attack: repair in 4s" {
		t.Fatalf("1.5s after a hit: %v", err)
	}
	if ana.Order.Kind == OrderRepair {
		t.Fatal("a refused repair was ordered anyway")
	}
	// Another hit starts it over.
	w.hurtStruct(w.Core, 10)
	run(w, TickRate*4, func() bool { return false })
	if err := w.OrderRepair(ana, w.Core); err == nil || !strings.HasSuffix(err.Error(), "repair in 1s") {
		t.Fatalf("4s after the second hit: %v", err)
	}
	// A hit for nothing is no hit.
	at := w.CoreFixAt
	w.hurtStruct(w.Core, 0)
	if w.CoreFixAt != at {
		t.Fatal("a hit for 0 started the wait over")
	}
	run(w, TickRate, func() bool { return false })
	if w.CoreFixWait() != 0 {
		t.Fatalf("still waiting %vs, five seconds on", w.CoreFixWait())
	}
	core := &w.Structs[w.Core]
	if err := w.OrderRepair(ana, w.Core); err != nil {
		t.Fatal(err)
	}
	hp := core.HP
	run(w, TickRate, func() bool { return false })
	if core.HP <= hp {
		t.Fatalf("not mended after the wait: %.0f, was %.0f", core.HP, hp)
	}
	// Other structures are never held: a wall under fire is mended.
	wall := w.place(SWall, int(ana.X)+1, int(ana.Y)+1, int8(ana.ID))
	w.hurtStruct(wall, 100)
	w.hurtStruct(w.Core, 10)
	if err := w.OrderRepair(ana, wall); err != nil {
		t.Fatalf("a wall under fire: %v", err)
	}
	hp = w.Structs[wall].HP
	for i := 0; i < TickRate; i++ {
		w.hurtStruct(wall, 1)
		w.Step()
	}
	if w.Structs[wall].HP <= hp {
		t.Fatalf("a wall under fire was not mended: %.0f, was %.0f", w.Structs[wall].HP, hp)
	}
}

// A hit ends a repair of the generator, running or still on the way there, with one toast,
// and pressing again during the wait mends not a tick's worth.
func TestAHitEndsTheGeneratorsRepair(t *testing.T) {
	for _, walking := range []bool{false, true} {
		w, ps := siegeWorld(t, 0)
		ana, core := ps[0], &w.Structs[w.Core]
		if walking {
			ana.X += 12
		}
		if err := w.OrderRepair(ana, w.Core); err != nil {
			t.Fatal(err)
		}
		run(w, TickRate/2, func() bool { return false })
		if ana.Order.Kind != OrderRepair {
			t.Fatalf("walking %v: the repair ended unhit", walking)
		}
		w.hurtStruct(w.Core, 10)
		hp, toasts := core.HP, 0
		for i := 0; i < TickRate*2; i++ {
			_ = w.OrderRepair(ana, w.Core)
			w.Step()
			for _, to := range w.Toasts {
				if to.Player == ana.ID && strings.Contains(to.Text, "under attack") {
					toasts++
				}
			}
		}
		if ana.Order.Kind == OrderRepair || core.HP != hp {
			t.Fatalf("walking %v: order %d, HP %.2f, was %.2f", walking, ana.Order.Kind, core.HP, hp)
		}
		if toasts != 1 {
			t.Fatalf("walking %v: %d toasts for one ended repair", walking, toasts)
		}
	}
}

// Every way a structure is hurt starts the generator's wait: a creep's blow, a burster, a
// broodmother's bile and acid, a brute's slam. A sapper never hits the generator.
func TestEveryHitOnTheGeneratorStartsTheWait(t *testing.T) {
	for _, hit := range []struct {
		name string
		do   func(w *World)
	}{
		{"blow", func(w *World) {
			c := &w.Creeps[0]
			c.swung, c.Cool = SwingWindup, 0 // wound up, the blow lands now
			w.attackStruct(c, &Creeps[c.Kind], w.Core)
		}},
		{"burst", func(w *World) { w.burst(&w.Creeps[0], -1) }},
		{"acid", func(w *World) {
			s := &w.Structs[w.Core]
			w.structsIn(s.CX(), s.CY(), 1, acidStruct*Dt)
		}},
		{"slam", func(w *World) {
			s := &w.Structs[w.Core]
			w.slamLands(&Effect{X: s.CX(), Y: s.CY(), R: 3, Damage: 50, Lv: uint8(CBrute)})
		}},
	} {
		w, _ := siegeWorld(t, 1)
		hp := w.Structs[w.Core].HP
		hit.do(w)
		if w.Structs[w.Core].HP >= hp || w.CoreFixWait() <= 0 {
			t.Fatalf("%s: HP %.1f, was %.1f, waits %vs", hit.name, w.Structs[w.Core].HP, hp, w.CoreFixWait())
		}
	}
}

// Rebuild all leaves the generator during its wait: alone to mend, a press is refused with
// the wait and costs nothing; with more, it mends the rest, says so, and charges what FixCost
// said.
func TestRebuildAllLeavesTheGeneratorUnderAttack(t *testing.T) {
	w, ana, _ := fixWorld(t, DiffNormal)
	harm(w)
	w.hurtStruct(w.Core, 1)
	if c := w.FixCost(ana); c != 0 {
		t.Fatalf("the generator under attack is priced %d", c)
	}
	gold := ana.Gold
	if _, _, err := w.FixAll(ana); err == nil || !strings.HasPrefix(err.Error(), "the generator is under attack: repair in 5s") {
		t.Fatalf("only the generator to mend: %v", err)
	}
	if w.FixWait() != 0 || ana.Gold != gold {
		t.Fatalf("a refused rebuild waits %vs and cost %d", w.FixWait(), gold-ana.Gold)
	}
	wall := w.place(SWall, int(ana.X)+2, int(ana.Y)+2, int8(ana.ID))
	w.Structs[wall].HP /= 2
	cost := w.FixCost(ana)
	if cost == 0 {
		t.Fatal("the wall is not priced")
	}
	w.Toasts = w.Toasts[:0]
	core := w.Structs[w.Core].HP
	_, mended, err := w.FixAll(ana)
	if err != nil || mended != 1 || gold-ana.Gold != cost {
		t.Fatalf("mended %d for %d gold, priced %d: %v", mended, gold-ana.Gold, cost, err)
	}
	if !w.Structs[wall].mended() || w.Structs[w.Core].HP != core {
		t.Fatalf("wall %.0f, generator %.0f, was %.0f", w.Structs[wall].HP, w.Structs[w.Core].HP, core)
	}
	said := false
	for _, to := range w.Toasts {
		said = said || (to.Player == ana.ID && strings.Contains(to.Text, "generator is under attack"))
	}
	if !said {
		t.Fatalf("not told the generator was left: %v", w.Toasts)
	}
	// After the wait, both waits over, the generator is mended and priced again.
	w.FixAt = w.Tick
	run(w, TickRate*CoreRepairWait, func() bool { return false })
	if w.FixCost(ana) == 0 {
		t.Fatal("the generator is not priced once its wait is over")
	}
	if _, mended, err := w.FixAll(ana); err != nil || mended != 1 || !w.Structs[w.Core].mended() {
		t.Fatalf("after the wait: mended %d, %v", mended, err)
	}
}

// The wait holds in the evac too, and a new game starts without it.
func TestTheGeneratorsWaitInTheEvacAndANewGame(t *testing.T) {
	w, ps := siegeWorld(t, 0)
	w.Phase = PhaseEvac
	w.hurtStruct(w.Core, 10)
	if err := w.OrderRepair(ps[0], w.Core); err == nil {
		t.Fatal("repaired in the evac under attack")
	}
	if nw := w.Restart(w.Seed); nw.CoreFixWait() != 0 {
		t.Fatalf("a new game waits %vs", nw.CoreFixWait())
	}
	if err := w.Check(); err != nil {
		t.Fatal(err)
	}
	w.CoreFixAt = w.Tick + CoreRepairWait*TickRate + 1
	if w.Check() == nil {
		t.Fatal("a wait longer than CoreRepairWait passes the check")
	}
}
