package game

import "math"

// The grab: a mauler or a goliath that gets close enough to a survivor stops and reaches for
// them, arms out (lunge seconds, the dodge: a step back out of reach and its hands close on
// nothing; and enough damage on it while it reaches makes it flinch and drop its arms, and
// any blow from a survivor puts its next reach off a moment), and if it gets its hands on them picks them up, holds them overhead a moment and
// hurls them away behind it, back the way it came and into whatever follows it. Whoever is caught can do nothing; the team can,
// as enough damage on the creep while it holds them makes it let go. The throw ends in a fall
// that hurts and stuns, or sooner against a wall, which hurts the same. Both are faster than
// the brute and the abomination, and charge (sprint.go) to close in, so keeping clear of them
// takes running, not walking.
//
// Whoever is held is in the creep's hands on every tick, within its reach (World.Check): what
// moves the creep takes them along (carry), and what takes or kills it frees them (letGo).

// grabDef is a kind's grab.
type grabDef struct {
	reach  float32 // tiles past its radius and the survivor's that it reaches to grab
	lunge  float32 // seconds it reaches, arms out, before its hands close
	miss   float32 // seconds after its hands close on nothing before it can reach again
	flinch float32 // the share of its max health that, dealt while it reaches, stops the reach
	hold   float32 // seconds it holds them up before the throw
	throw  float32 // tiles thrown
	hurt   float32 // the fall
	stun   float32 // seconds stunned where they land
	every  float32 // seconds after a throw before it can grab again
	free   float32 // the share of its max health that, shot off it while it holds, frees them
}

// grabs is indexed by creep kind; a zero reach is a kind that does not grab.
var grabs = [NumCreepKinds]grabDef{
	CMauler:  {reach: .6, lunge: .4, miss: 1.5, flinch: .05, hold: .9, throw: 7, hurt: 35, stun: 1.2, every: 6, free: .12},
	CGoliath: {reach: .8, lunge: .5, miss: 1.2, flinch: .02, hold: 1.1, throw: 10, hurt: 55, stun: 1.8, every: 5, free: .06},
}

// throwFlight is the seconds a thrown survivor is in the air, whatever the distance; the
// page arcs them over it (THROW_FLIGHT in web/src/protocol.ts).
const throwFlight = .7

// grabFlinch is the seconds a blow from a survivor puts off a grabber's next reach.
const grabFlinch = .35

// creepGrab runs the grab of c going after tp, and reports whether it took the creep's tick:
// it stands while it has someone in its hands.
func (w *World) creepGrab(c *Creep, d *CreepDef, tp *Player) bool {
	gd := &grabs[c.Kind]
	if gd.reach == 0 {
		return false
	}
	if c.grip > 0 {
		p := w.holding(c)
		if p == nil {
			return false
		}
		c.Swing = SwingWindup
		if !w.carry(c, p) {
			return true
		}
		if c.hold -= Dt; c.hold > 0 {
			return true
		}
		// Over its shoulder, behind it.
		ax, ay := float32(math.Cos(float64(c.Face))), float32(math.Sin(float64(c.Face)))
		c.grip, c.grab = 0, gd.every
		c.Swing = SwingStrike
		p.held = false
		p.fly, p.flyX, p.flyY = throwFlight, -ax*gd.throw/throwFlight, -ay*gd.throw/throwFlight
		p.flyHurt, p.flyStun = gd.hurt, gd.stun
		return true
	}
	if c.lunge > 0 {
		// Reaching, arms out; then its hands close on whoever is still in reach.
		if c.HP < c.gripHP-gd.flinch*c.MaxHP {
			// Hurt enough while it reached: it flinches and drops its arms.
			c.lunge, c.grab = 0, gd.miss
			return true
		}
		c.Swing = SwingWindup
		if c.lunge -= Dt; c.lunge > 0 {
			return true
		}
		if i := int(c.lungeAt) - 1; i < len(w.Players) && w.grabbable(c, d, w.Players[i]) {
			w.grabHold(c, d, w.Players[i])
		} else {
			c.grab = gd.miss
		}
		return true
	}
	if c.grab > 0 {
		c.grab -= Dt
		return false
	}
	// Not in the middle of a slam.
	if sd := &slams[c.Kind]; sd.radius > 0 && c.slam > sd.every-sd.windup {
		return false
	}
	if !w.grabbable(c, d, tp) {
		return false
	}
	c.lunge, c.lungeAt, c.gripHP = gd.lunge, tp.ID+1, c.HP
	c.Face = float32(math.Atan2(float64(tp.Y-c.Y), float64(tp.X-c.X)))
	c.Swing = SwingWindup
	return true
}

// grabbable reports whether c can get its hands on tp: in its reach, on their feet, and
// neither shielded, unstoppable nor just back up from a stun.
func (w *World) grabbable(c *Creep, d *CreepDef, tp *Player) bool {
	if tp == nil || !tp.Alive || !tp.Connected || tp.held || tp.fly > 0 || tp.Shield > 0 || tp.unstoppable() || tp.steady > 0 {
		return false
	}
	return c.reaches(tp, 0)
}

// reaches reports whether p is within c's arms' reach, and slack more.
func (c *Creep) reaches(p *Player, slack float32) bool {
	dx, dy := p.X-c.X, p.Y-c.Y
	r := Creeps[c.Kind].Radius + PlayerRadius + grabs[c.Kind].reach + slack
	return dx*dx+dy*dy <= r*r
}

// holding is the survivor in c's hands, or nil; its hands are empty once they have gone down
// or left the game.
func (w *World) holding(c *Creep) *Player {
	if c.grip == 0 {
		return nil
	}
	p := w.Players[c.grip-1]
	if !p.Alive || !p.Connected || !p.held || p.holder != c.ID {
		c.grip = 0
		return nil
	}
	return p
}

// carryStep is the longest step, in tiles, a held survivor is drawn in by at a time.
const carryStep = .25

// carry draws p, whom c holds, in to its hands, held up in front of it: from where they stood
// when it caught them, and along with it when something shoves it. In small steps, so never
// into a wall nor over one; if what stands between keeps them out of its reach, it lets go,
// and carry reports false.
func (w *World) carry(c *Creep, p *Player) bool {
	r := Creeps[c.Kind].Radius + .2
	dx := c.X + float32(math.Cos(float64(c.Face)))*r - p.X
	dy := c.Y + float32(math.Sin(float64(c.Face)))*r - p.Y
	n := int(sqrt32(dx*dx+dy*dy)/carryStep) + 1
	for range n {
		p.X, p.Y = Move(w, p.X, p.Y, dx/float32(n), dy/float32(n))
	}
	if !c.reaches(p, 0) {
		w.letGo(c, p)
		return false
	}
	return true
}

// letGo has c open its hands: p, whom it holds, is dropped where they hang, a moment to find
// their feet, and it waits before it grabs again.
func (w *World) letGo(c *Creep, p *Player) {
	c.grip, c.grab = 0, grabs[c.Kind].every
	p.held = false
	p.stun(.4)
}

// grabHold has c pick tp up.
func (w *World) grabHold(c *Creep, d *CreepDef, tp *Player) {
	c.grip, c.hold, c.gripHP = tp.ID+1, grabs[c.Kind].hold, c.HP
	c.Face = float32(math.Atan2(float64(tp.Y-c.Y), float64(tp.X-c.X)))
	c.Swing = SwingWindup
	tp.held, tp.holder = true, c.ID
	tp.walk.reset()
	w.note(2, "a %s has %s  ·  shoot it to make it let go", d.Name, tp.Name)
}

// stepHeld runs a survivor in a creep's hands or thrown through the air for one tick. One
// whose holder is gone is dropped where they are; one in the air comes down when the flight
// is over, or sooner against whatever stops them, and the fall hurts and stuns.
func (w *World) stepHeld(p *Player) {
	if p.held {
		// Its holder gone, or shot loose: checked here rather than in the creep's tick, which a
		// hit's stun skips.
		i := w.creepIndex(p.holder)
		if i >= 0 && w.Creeps[i].grip == p.ID+1 {
			c := &w.Creeps[i]
			if c.HP >= c.gripHP-grabs[c.Kind].free*c.MaxHP {
				return
			}
			w.letGo(c, p)
			w.note(1, "%s is free of the %s", p.Name, Creeps[c.Kind].Name)
			return
		}
		p.held = false
		p.stun(.4)
		return
	}
	if p.fly <= 0 {
		return
	}
	p.fly -= Dt
	landed := p.fly <= 0
	// In small steps, so a wall stops the throw rather than being jumped.
	for k := 0; k < 4 && !landed; k++ {
		sx, sy := p.flyX*Dt/4, p.flyY*Dt/4
		nx, ny := Move(w, p.X, p.Y, sx, sy)
		if abs32(nx-p.X-sx)+abs32(ny-p.Y-sy) > 1e-4 {
			landed = true
		}
		p.X, p.Y = nx, ny
	}
	if !landed {
		return
	}
	p.fly = 0
	p.walk.reset()
	w.Blasts = append(w.Blasts, Blast{p.X, p.Y, 1.2, 3})
	w.hurtPlayer(p, p.flyHurt, "the fall")
	p.stun(p.flyStun)
}

// Held reports whether survivor p is in a creep's hands.
func (p *Player) Held() bool { return p.held }

// Holder is the id of the creep survivor p is in the hands of, and whether they are in any.
func (p *Player) Holder() (id uint16, ok bool) { return p.holder, p.held }

// Airborne reports whether survivor p is flying through the air, thrown.
func (p *Player) Airborne() bool { return p.fly > 0 }
