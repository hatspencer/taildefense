package game

import (
	"math"
	"slices"
)

// The map the team has found, on a difficulty with a night (hard and brutal): the ground no
// survivor or structure has ever lit stays black for everyone, by day as at night, and what
// one survivor has seen everyone keeps. Night is the waves (Night); a break is day, with
// daySight all round, but it finds the map by the same rules. Each
// page works out what is in sight now from the frames, by the same rules as here (web/src/
// vision.ts); the host keeps the ground found so far, so a survivor who joins late or reloads
// starts from the team's map rather than a blank one.

// Seen is a bit per tile, set once someone has seen it. It is nil when the night is off.
type Seen []uint64

// Has reports whether tile i has been seen.
func (s Seen) Has(i int) bool { return i >= 0 && i>>6 < len(s) && s[i>>6]&(1<<(i&63)) != 0 }

// discover marks the ground in sight now in w.lit, adds it to what has been found, and
// appends the tiles seen for the first time to w.Found. The radii follow the page's, so a
// creep is in sight here exactly when the pages show it.
func (w *World) discover() {
	dark := w.diff().Dark
	if dark <= 0 {
		return
	}
	if w.Seen == nil {
		w.Seen = make(Seen, (w.W*w.H+63)/64)
		w.lit = make(Seen, len(w.Seen))
	}
	clear(w.lit)
	if w.rooms == nil || w.roomsFor != len(w.Sites) {
		w.rooms, w.roomsFor = w.roomGrid(), len(w.Sites)
	}
	mul, see := w.rangeMul(), w.sightMul()
	for _, p := range w.Players {
		r := float32(4)
		if p.Alive {
			r = w.sight(p)
		}
		in := w.roomAt(p.X, p.Y)
		if in >= 0 {
			s := &w.Sites[in]
			w.lightRect(int(s.X)+1, int(s.Y)+1, int(s.W)-2, int(s.H)-2)
		}
		w.lightDisc(p.X, p.Y, r*see, in)
		if c := w.cone(p); p.Alive && c > 0 {
			w.lightCone(p.X, p.Y, p.Aim, c*see, in)
		}
	}
	for i := range w.Structs {
		s := &w.Structs[i]
		if !s.Alive {
			continue
		}
		// The generator lights the whole base; a turret sees a little past what it shoots.
		r := float32(2)
		switch {
		case s.Kind == SCore:
			r = BuildRadius
		case s.Kind == SArmory:
			r = 7
		case Structs[s.Kind].Turret:
			r = StructStats(s).Range*mul + 2
		}
		w.lightDisc(s.CX(), s.CY(), r, -1)
	}
	w.hueyLights(see)
	w.thermal(mul)
	w.revealRadio()
	slices.Sort(w.Found)
	w.findPad()
}

// scope is where a survivor's thermal vision looks from this tick, if they have it.
type scope struct {
	x, y float32
	on   bool
}

// thermal notes who has thermal vision this tick: a living survivor, not aboard the Huey,
// with an evolved rifle (either branch) in hand. It sees creeps' heat out to the rifle's
// reach as fog shortens it (mul, rangeMul); neither evolution changes that reach (gunevo.go).
// Only the carrier may shoot what their own scope shows (hiddenTo); the rest of the team has
// to light it up. The page draws the same creeps as red silhouettes, and lets its own
// survivor pick them, by the same rule: keep this and hideUnseen in web/src/state.ts in step.
func (w *World) thermal(mul float32) {
	w.scopes = w.scopes[:0]
	for _, p := range w.Players {
		on := p.Alive && !p.Aboard && p.Cur == WRifle && p.evo(WRifle) != 0
		w.scopes = append(w.scopes, scope{p.X, p.Y, on})
	}
	r := Weapons[WRifle].Range * mul
	w.scopeR2 = r * r
}

// scoped reports whether owner's own thermal vision shows creep c this tick.
func (w *World) scoped(owner int8, c *Creep) bool {
	if owner < 0 || int(owner) >= len(w.scopes) || !w.scopes[owner].on {
		return false
	}
	e := w.scopes[owner]
	dx, dy := c.X-e.x, c.Y-e.y
	return dx*dx+dy*dy <= w.scopeR2
}

// hueyLight is how far round the ground under it a Huey's searchlight lights, in tiles: the
// page's HUEY_LIGHT (web/src/sight.ts), as far as its pool of light on screen reaches.
const hueyLight = 8

// hueyLights puts the ground under each Huey in the air in sight at night, hueyLight round as
// the weather shortens sight (see, sightMul): a drop's while it flies in and hangs over the
// zone (at night the radio mast's: the supply drop every dropEvery waves comes in the break,
// by day), the evac's from when it comes into sight to when it is gone, on the pad too. Like
// any light from outside, it stops at the walls of a room. What looks lit on screen is in
// sight; the page lights the same discs from the frames (web/src/vision.ts).
func (w *World) hueyLights(see float32) {
	if !w.Night() {
		return
	}
	r := hueyLight * see
	for i := range w.Effects {
		if e := &w.Effects[i]; e.Kind == EffDrop {
			x, y := heliAt(e)
			w.lightDisc(x, y, r, -1)
		}
	}
	if e := &w.Evac; e.Stage == EvacInbound && e.Left <= evacFlight || e.Stage == EvacLanded || e.Stage == EvacDeparting {
		w.lightDisc(e.X, e.Y, r, -1)
	}
}

// rifleSight is how much further a survivor with a rifle in hand sees: the scope.
const rifleSight = 2

// flashCone is half the flashlight's beam, in radians: the page's spotlight has the same.
const flashCone = .45

// daySight is how far a survivor sees by day, as the page has it; night vision goggles give
// it back at night.
const daySight = 12

// Night reports whether it is night now: on a difficulty with one (hard and brutal), while a
// wave is fought, the evac flown and after the game. The sun is up in every break, the
// opening before wave 1 included: the dark is for the fight, the break for finding your way.
// By day a survivor sees as far as on easy and normal, but ground nobody has seen stays
// unfound until somebody does. The page has the same rule (Game.night in web/src/state.ts).
func (w *World) Night() bool { return w.diff().Dark > 0 && w.Phase != PhaseBuild }

// sight is how far survivor p sees all round: by day, or with goggles, daySight; at night a
// small pool. With a flashlight (brutal's night) the scope lengthens the beam instead.
func (w *World) sight(p *Player) float32 {
	r, day := w.diff().Dark, p.Goggles || !w.Night()
	if day {
		r = daySight
	}
	if p.Cur == WRifle && (day || w.diff().Cone <= 0) {
		return r * rifleSight
	}
	return r
}

// cone is how far survivor p's flashlight reaches along their aim, 0 without one: goggles
// are worn instead, and by day it stays off.
func (w *World) cone(p *Player) float32 {
	if p.Goggles || !w.Night() {
		return 0
	}
	if p.Cur == WRifle {
		return w.diff().Cone * rifleSight
	}
	return w.diff().Cone
}

// roomGrid is, per tile, the walled site whose inside it is, walls excluded, or -1.
func (w *World) roomGrid() []int16 {
	g := make([]int16, w.W*w.H)
	for i := range g {
		g[i] = -1
	}
	for k, s := range w.Sites {
		if !s.Kind.Walled() {
			continue
		}
		for y := max(0, int(s.Y)+1); y < min(w.H, int(s.Y)+int(s.H)-1); y++ {
			for x := max(0, int(s.X)+1); x < min(w.W, int(s.X)+int(s.W)-1); x++ {
				g[y*w.W+x] = int16(k)
			}
		}
	}
	return g
}

func (w *World) roomAt(x, y float32) int {
	tx, ty := int(x), int(y)
	if x < 0 || y < 0 || tx >= w.W || ty >= w.H {
		return -1
	}
	return int(w.rooms[ty*w.W+tx])
}

func (w *World) see(i int) {
	w.lit[i>>6] |= 1 << (i & 63)
	if w.Seen[i>>6]&(1<<(i&63)) == 0 {
		w.Seen[i>>6] |= 1 << (i & 63)
		w.Found = append(w.Found, int32(i))
	}
}

// hidden reports whether creep c is out in the dark where no survivor can see it, so a
// survivor's shot can't find it. Turrets have their own eyes.
func (w *World) hidden(c *Creep) bool {
	if w.lit == nil || w.turretFire {
		return false
	}
	tx, ty := int(c.X), int(c.Y)
	return c.X < 0 || c.Y < 0 || tx >= w.W || ty >= w.H || !w.lit.Has(ty*w.W+tx)
}

// hiddenTo is hidden for a shot of owner's (-1: nobody's): a creep the team can't see that
// owner's own thermal vision shows is theirs to shoot. Whether the shot gets there is the
// usual rule: auto-aim and an attack order ask clearShot, and a bullet stops at what blocks it.
func (w *World) hiddenTo(c *Creep, owner int8) bool {
	return w.hidden(c) && !w.scoped(owner, c)
}

// HiddenTo reports whether creep ci is hidden to player pl's shots: an attack order on it is
// dropped, so a bot looks past it.
func (w *World) HiddenTo(ci int, pl uint8) bool { return w.hiddenTo(&w.Creeps[ci], int8(pl)) }

func (w *World) lightRect(x0, y0, rw, rh int) {
	for y := max(0, y0); y < min(w.H, y0+rh); y++ {
		for x := max(0, x0); x < min(w.W, x0+rw); x++ {
			w.see(y*w.W + x)
		}
	}
}

// lightDisc marks a disc of open ground, and of the room inside (-1: none) its source stands in.
func (w *World) lightDisc(cx, cy, r float32, inside int) {
	y0, y1 := max(0, int(floor32(cy-r))), min(w.H-1, int(floor32(cy+r)))
	for y := y0; y <= y1; y++ {
		dy := float32(y) + .5 - cy
		span := sqrt32(max(0, r*r-dy*dy))
		x0, x1 := max(0, int(floor32(cx-span+.5))), min(w.W-1, int(floor32(cx+span-.5)))
		for i := y*w.W + x0; i <= y*w.W+x1; i++ {
			if rm := int(w.rooms[i]); rm != -1 && rm != inside {
				continue
			}
			w.see(i)
		}
	}
}

// lightCone marks the flashlight's beam: open ground within r of cx, cy and flashCone of the
// aim, and the room inside (-1: none) the survivor stands in.
func (w *World) lightCone(cx, cy, aim, r float32, inside int) {
	sin, cos := math.Sincos(float64(aim))
	ax, ay, lim := float32(cos), float32(sin), float32(math.Cos(flashCone))
	y0, y1 := max(0, int(floor32(cy-r))), min(w.H-1, int(floor32(cy+r)))
	x0, x1 := max(0, int(floor32(cx-r))), min(w.W-1, int(floor32(cx+r)))
	for y := y0; y <= y1; y++ {
		for x := x0; x <= x1; x++ {
			dx, dy := float32(x)+.5-cx, float32(y)+.5-cy
			d := sqrt32(dx*dx + dy*dy)
			if d > r || dx*ax+dy*ay < lim*d {
				continue
			}
			i := y*w.W + x
			if rm := int(w.rooms[i]); rm != -1 && rm != inside {
				continue
			}
			w.see(i)
		}
	}
}

func floor32(v float32) float32 { return float32(math.Floor(float64(v))) }
