package game

import "testing"

// grabbed sets up a mauler or a goliath on open ground with a survivor in its reach, who
// neither shoots nor dies, and steps until it has them.
func grabbed(t *testing.T, k CreepKind) (*World, *Player, *Creep, float32) {
	t.Helper()
	w, p, x, y := stoodOut(t, 14)
	cx := x + 11
	if !w.SpawnCreep(k, cx, y) {
		t.Fatal("no creep")
	}
	p.X, p.Y = cx+Creeps[k].Radius+PlayerRadius+.3, y
	for i := 0; i < TickRate && !p.Held(); i++ {
		w.Step()
	}
	if !p.Held() || !p.Stunned() {
		t.Fatalf("%s: not grabbed, or not stopped while held", Creeps[k].Name)
	}
	return w, p, &w.Creeps[0], cx
}

// A mauler that gets its hands on a survivor holds them up, then throws them away behind it,
// and the fall hurts and stuns.
func TestTheMaulerGrabsAndThrows(t *testing.T) {
	w, p, _, cx := grabbed(t, CMauler)
	flew := false
	for i := 0; i < TickRate*3 && (p.Held() || p.Airborne() || !flew); i++ {
		w.Step()
		flew = flew || p.Airborne()
	}
	gd := grabs[CMauler]
	if !flew || p.X > cx-gd.throw*.6 {
		t.Fatalf("thrown %v, landed at %.1f, %.1f behind the mauler", flew, p.X, cx-p.X)
	}
	if lost := p.MaxHP - p.HP; lost < gd.hurt {
		t.Fatalf("the fall took %.0f, want at least %.0f", lost, gd.hurt)
	}
	if !p.Stunned() {
		t.Fatal("not stunned on landing")
	}
}

// Enough damage on a goliath while it holds a survivor makes it let go of them.
func TestShootingTheGrabberFreesTheSurvivor(t *testing.T) {
	w, p, c, _ := grabbed(t, CGoliath)
	w.damage(0, c.MaxHP*grabs[CGoliath].free+Creeps[CGoliath].Armor+1, 0)
	w.Step()
	if p.Held() || p.Airborne() {
		t.Fatal("still held, or thrown, after it was shot loose")
	}
	if c.grab <= 0 {
		t.Fatal("it may grab again at once")
	}
}

// A mauler reaching for a survivor stands, arms out, a moment before its hands close: one who
// steps back out of reach in that moment is not caught, and it waits before it reaches again.
func TestAStepBackDodgesTheGrab(t *testing.T) {
	w := newBare(4)
	p := mustJoin(t, w, "ana")
	x, y := openRow(w, 14)
	if x == 0 || !w.SpawnCreep(CMauler, x+11, y) {
		t.Fatal("no ground or no creep")
	}
	c, d := &w.Creeps[0], &Creeps[CMauler]
	p.X, p.Y = c.X+d.Radius+PlayerRadius+.3, y
	if !w.creepGrab(c, d, p) || p.held || c.lunge <= 0 {
		t.Fatalf("did not reach first: held %v lunge %.2f", p.held, c.lunge)
	}
	p.X += 2
	for i := 0; i < TickRate && c.lunge > 0; i++ {
		w.creepGrab(c, d, p)
	}
	if p.held || c.grab <= 0 {
		t.Fatalf("held %v, may reach again in %.2fs", p.held, c.grab)
	}
}

// Hurt enough while it reaches, a mauler flinches and drops its arms; a blow before it reaches
// puts the reach off.
func TestHurtingAMaulerStopsItsReach(t *testing.T) {
	w := newBare(4)
	p := mustJoin(t, w, "ana")
	x, y := openRow(w, 14)
	if x == 0 || !w.SpawnCreep(CMauler, x+11, y) {
		t.Fatal("no ground or no creep")
	}
	c, d := &w.Creeps[0], &Creeps[CMauler]
	c.HP, c.MaxHP = 1e4, 1e4
	p.X, p.Y = c.X+d.Radius+PlayerRadius+.3, y
	w.noArmor = true
	w.damage(0, 1, int8(p.ID))
	if w.creepGrab(c, d, p) || c.lunge > 0 {
		t.Fatal("reached at once after a blow")
	}
	c.grab = 0
	if !w.creepGrab(c, d, p) || c.lunge <= 0 {
		t.Fatal("did not reach")
	}
	w.damage(0, grabs[CMauler].flinch*c.MaxHP+1, int8(p.ID))
	w.noArmor = false
	for i := 0; i < TickRate && c.lunge > 0; i++ {
		w.creepGrab(c, d, p)
	}
	if p.held || c.grab <= 0 {
		t.Fatalf("held %v after it was hurt reaching, may reach again in %.2fs", p.held, c.grab)
	}
}

// Back on their feet from a stun, a survivor has a moment before another stun or a grab can
// take them, so a crowd of maulers can't chain them down.
func TestNoStunLandsOnASurvivorJustUp(t *testing.T) {
	w := newBare(4)
	p := mustJoin(t, w, "ana")
	p.stun(1)
	for i := 0; i < TickRate && p.stunLeft > 0; i++ {
		p.tickSlow()
	}
	if p.stun(1); p.stunLeft > 0 {
		t.Fatal("stunned again the moment they were up")
	}
	x, y := openRow(w, 14)
	if x == 0 || !w.SpawnCreep(CMauler, x+11, y) {
		t.Fatal("no ground or no creep")
	}
	c, d := &w.Creeps[0], &Creeps[CMauler]
	p.X, p.Y = c.X+d.Radius+PlayerRadius+.3, y
	if w.creepGrab(c, d, p) {
		t.Fatal("reached for a survivor just up")
	}
	for i := 0; i < 2*TickRate*steadyFor && p.steady > 0; i++ {
		p.tickSlow()
	}
	if p.stun(1); p.stunLeft <= 0 {
		t.Fatal("never stunned again")
	}
}

// A hound chasing a survivor outruns one walking, even in the best boots, but not one
// sprinting, unless it is in a burst.
func TestHoundsOutrunAWalkingSurvivor(t *testing.T) {
	c := Creep{Kind: CHound}
	p := Player{}
	p.Gear[GearBoots] = MaxLevel
	if s := c.sprintSpeed(Creeps[CHound].Speed); s <= p.Speed() || s >= 6*sprintMul {
		t.Fatalf("a hound chases at %.1f, a survivor walks at %.1f in the best boots", s, p.Speed())
	}
}

// The Huey's door gunner covers the survivors: the creep with one in its hands first, then
// the creep closest to one, not the creep closest to the Huey.
func TestTheDoorGunnerCoversTheSurvivors(t *testing.T) {
	w := newBare(4)
	p := mustJoin(t, w, "ana")
	x, y := openRow(w, 14)
	p.X, p.Y = x+12, y
	w.SpawnCreep(CWalker, x+1, y)  // by the Huey
	w.SpawnCreep(CWalker, x+11, y) // by the survivor
	w.SpawnCreep(CMauler, x+6, y)
	w.grid.build(w.Creeps)
	near := []*Player{p}
	if i := w.heliTarget(x, y, near); i != 1 {
		t.Fatalf("shot creep %d, not the one by the survivor", i)
	}
	w.Creeps[2].grip = p.ID + 1
	if i := w.heliTarget(x, y, near); i != 2 {
		t.Fatalf("shot creep %d, not the one holding the survivor", i)
	}
}

// A survivor whose connection drops is out of the fight until they come back (a dropped
// connection costs nothing): no blast hurts them, and a grabber holding them lets go.
func TestASurvivorWhoLeftIsNotHurtNorHeld(t *testing.T) {
	w, p, c := lit(t)
	w.Leave(p)
	p.X, p.Y = c.X+.5, c.Y
	hp := p.HP
	w.burst(c, -1)
	if p.HP != hp {
		t.Fatalf("a burst hurt the survivor who left: %.0f → %.0f", hp, p.HP)
	}
	w, p, c, _ = grabbed(t, CMauler)
	w.Leave(p)
	w.Step()
	if p.Held() || p.Airborne() || c.grip != 0 {
		t.Fatalf("held %v, in the air %v, gripped %d after leaving", p.Held(), p.Airborne(), c.grip)
	}
	w.Join(p.Name, p.Login)
	if p.Stunned() {
		t.Fatal("back, and stunned")
	}
}

// checked steps w and fails the test on a broken invariant, or if p was moved through something
// a survivor can't walk through, or further than a tick's flight carries them.
func checked(t *testing.T, w *World, p *Player) {
	t.Helper()
	x, y := p.X, p.Y
	w.Step()
	if err := w.Check(); err != nil {
		t.Fatal(err)
	}
	if !sweptClear(w, x, y, p.X, p.Y) {
		t.Fatalf("moved through a wall, from %.2f,%.2f to %.2f,%.2f", x, y, p.X, p.Y)
	}
	if d := abs32(p.X-x) + abs32(p.Y-y); d > 1 {
		t.Fatalf("moved %.1f tiles in one tick, from %.2f,%.2f to %.2f,%.2f", d, x, y, p.X, p.Y)
	}
}

// A bait pit that goes off takes the mauler and leaves the survivor it was holding: they are on
// their feet again within the moment a drop takes, where they hung, not pinned until the pit
// lets go nor hauled after the mauler, with open ground between or a wall put up since.
func TestABaitPitFreesWhoTheMaulerHolds(t *testing.T) {
	for _, walled := range []bool{false, true} {
		w, p, c, cx := grabbed(t, CMauler)
		pit := w.place(STrapBait, int(cx)-7, int(c.Y)-1, -1)
		s := &w.Structs[pit]
		for i := range baitMin - 1 {
			w.SpawnCreep(CWalker, s.CX()-1+float32(i), s.CY())
		}
		c = &w.Creeps[0]
		checked(t, w, p)
		if !c.Held() || s.Hold <= 0 {
			t.Fatal("the pit did not take the mauler holding the survivor")
		}
		x, y := p.X, p.Y
		for i := 0; i < int(TickRate*(baitHold+1)); i++ {
			if walled && i == TickRate*3/2 {
				for ty := int(y) - 3; ty <= int(y)+3; ty++ {
					w.place(SWall, int(cx)-2, ty, -1)
				}
			}
			checked(t, w, p)
			if p.Held() {
				t.Fatalf("walled %v: still pinned %.1f s after the pit took the mauler", walled, float32(i+1)*Dt)
			}
			if p.Airborne() {
				t.Fatalf("walled %v: thrown by a mauler in a bait pit", walled)
			}
			if i == TickRate/2 && p.Stunned() {
				t.Fatalf("walled %v: not on their feet half a second after the drop", walled)
			}
		}
		if p.X != x || p.Y != y {
			t.Fatalf("walled %v: moved from %.2f,%.2f to %.2f,%.2f", walled, x, y, p.X, p.Y)
		}
		if c.grip != 0 || c.grab <= 0 {
			t.Fatalf("walled %v: grips %d, may grab again in %.1f s", walled, c.grip, c.grab)
		}
	}
}

// A mauler a bait pit takes while it reaches for a survivor drops its arms: it does not close
// its hands on whoever stands there when the pit lets go, seconds later, with nothing to see.
func TestABaitPitStopsAReach(t *testing.T) {
	w, _, x, y := stoodOut(t, 14)
	w.place(STrapBait, int(x)+4, int(y)-1, -1)
	for i := range baitMin - 1 {
		w.SpawnCreep(CWalker, x+4.5+float32(i), y)
	}
	w.SpawnCreep(CMauler, x+11, y)
	c := &w.Creeps[baitMin-1]
	c.lunge, c.lungeAt, c.gripHP = .3, 1, c.HP
	stepTrapsOnce(w)
	if !c.Held() || c.lunge != 0 || c.grab <= 0 {
		t.Fatalf("held %v, still reaching for %.2f s, may reach again in %.2f", c.Held(), c.lunge, c.grab)
	}
}

// A mauler shoved with a survivor in its hands takes them along; a wall between stops them
// rather than being jumped, and out of its reach they are let go.
func TestAShoveNeverHaulsTheHeldThroughAWall(t *testing.T) {
	for _, walled := range []bool{false, true} {
		w, p, x, y := stoodOut(t, 14)
		w.SpawnCreep(CMauler, x+11, y)
		c := &w.Creeps[0]
		for ty := int(y) - 3; ty <= int(y)+1; ty++ {
			for tx := int(x) + 5; tx <= int(x)+13; tx++ {
				w.Terrain[ty*w.W+tx] = TGrass
			}
		}
		p.X, p.Y = c.X, c.Y-1.4
		w.grabHold(c, &Creeps[CMauler], p)
		w.grid.build(w.Creeps)
		w.indexCreeps()
		checked(t, w, p)
		if walled {
			w.place(SWall, int(c.X)-1, int(p.Y), -1)
		}
		px := p.X
		c.stunLeft = .5 // the blow's own stun: nothing but the shove moves them
		w.push(0, -1, 0, 4)
		if c.X > x+9.5 {
			t.Fatalf("shoved only to %.2f from %.2f", c.X, x+11)
		}
		if err := w.Check(); err != nil {
			t.Fatalf("walled %v: %v", walled, err)
		}
		if p.held == walled || !walled && p.X > px-1.5 || walled && p.X < float32(int(x)+11) {
			t.Fatalf("walled %v: held %v, at %.2f from %.2f, the mauler at %.2f", walled, p.held, p.X, px, c.X)
		}
		for range TickRate {
			checked(t, w, p)
		}
	}
}

// Another creep's slam hurts a survivor in a mauler's hands but does not knock them out of
// them, to be hauled back over whatever stands between.
func TestASlamLeavesTheHeldInItsHands(t *testing.T) {
	w, p, c, _ := grabbed(t, CMauler)
	x, y, hp := p.X, p.Y, p.HP
	w.slamLands(&Effect{Kind: EffSlam, X: c.X - 2, Y: c.Y, R: slams[CBrute].radius, Damage: slams[CBrute].hurt, Lv: uint8(CBrute)})
	if p.HP >= hp || !p.held || p.X != x || p.Y != y {
		t.Fatalf("hp %.0f of %.0f, held %v, moved from %.2f,%.2f to %.2f,%.2f", p.HP, hp, p.held, x, y, p.X, p.Y)
	}
	if err := w.Check(); err != nil {
		t.Fatal(err)
	}
}

// Whoever a dying mauler holds is dropped in the tick it dies, where they hang.
func TestADyingMaulerDropsWhoItHolds(t *testing.T) {
	w, p, c, _ := grabbed(t, CMauler)
	c.Burn, c.BurnDPS, c.HP = 1, 1e6, 1 // of its burns, after the survivors have acted
	x, y := p.X, p.Y
	checked(t, w, p)
	if len(w.Creeps) != 0 || p.held || p.X != x || p.Y != y {
		t.Fatalf("%d creeps left, held %v, moved from %.2f,%.2f to %.2f,%.2f", len(w.Creeps), p.held, x, y, p.X, p.Y)
	}
}
