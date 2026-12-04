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
