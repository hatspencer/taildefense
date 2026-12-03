package game

import "errors"

// The opening, from the start of a game (and of a restarted one) until wave 1 begins, is a
// lobby: everyone stays at the base, shops, builds and picks a role while the slowest readies,
// and nothing out on the map is explored or looted ahead of the rest. A survivor cannot walk
// past a square fence about the base, nor search anything, until wave 1 begins; its last 3 s
// included. The page draws the fence and walks its own prediction by the same rule
// (web/src/predict.ts fence), from the welcome's core and openingReach.

// OpeningReach is how far from the generator's middle, along either axis, a survivor may go
// before wave 1: the fence is a square 2·16 tiles across, aligned with the starting walls.
//
// It is the default view. The page's default zoom (web/src/camera.ts restDist) shows the
// scene 0.0355 tiles of the view plane per scene pixel and the scene is 400 to 650 of them
// tall (web/src/scene/world.ts autoPixel), so 14 to 23 tiles of view plane, which at the 42°
// tilt is 21 to 34 tiles of ground from the top of the screen to the bottom; a 1080p browser
// window sees about 25 tiles deep and 30 across. A survivor standing at the base sees about
// 12 to 15 tiles each way: the fence is a little beyond that, so it takes in the starting
// walls (baseRadius, 14) and a gate's width of ground outside each of them, and anything that
// stands in sight of the base can be built on, while nothing out of sight can be reached.
const OpeningReach = 16

// Opening reports whether the game has yet to reach wave 1: the opening break, while it waits
// for everyone (Waiting) and through its last 3 s. Survivors are held at the base and nothing
// is searched.
func (w *World) Opening() bool { return w.Phase == PhaseBuild && w.Wave == 0 }

// held reports whether the opening holds survivors at the base and keeps them from searching:
// Opening, unless a test of something else, set up before wave 1, has let them go (free).
func (w *World) held() bool { return w.Opening() && !w.free }

// errOpening is a search asked for before wave 1.
var errOpening = errors.New("nothing is searched before wave 1: exploring and looting open once everyone is ready")

// fenceMid is the middle of the opening's fence: the generator's.
func (w *World) fenceMid() (float32, float32) { return w.CoreX + .5, w.CoreY + .5 }

// fence cuts a step dx, dy from x, y so it does not take a survivor further past the opening's
// fence than they are; along it they slide, and a step back in is never cut. Outside the
// opening it is the step as it is.
func (w *World) fence(x, y, dx, dy float32) (float32, float32) {
	if !w.held() {
		return dx, dy
	}
	cx, cy := w.fenceMid()
	return fence1(x-cx, dx), fence1(y-cy, dy)
}

// fence1 is fence along one axis, o being how far from the middle the survivor stands.
func fence1(o, d float32) float32 {
	return max(min(d, max(OpeningReach-o, 0)), min(-OpeningReach-o, 0))
}

// inFence clamps a point into the opening's fence, a little inside it.
func (w *World) inFence(x, y float32) (float32, float32) {
	if !w.held() {
		return x, y
	}
	cx, cy := w.fenceMid()
	const r = OpeningReach - .5
	return clampf(x, cx-r, cx+r), clampf(y, cy-r, cy+r)
}

// keepIn puts back inside the fence, at the end of a tick, a survivor whom anything other than
// a walk took past it: a dash, a weapon art, a creep's throw. Walking is cut at the fence as it
// goes (fence), which the page's prediction follows.
func (w *World) keepIn() {
	if !w.held() {
		return
	}
	cx, cy := w.fenceMid()
	for _, p := range w.Players {
		if !p.Connected || !p.Alive || p.Aboard {
			continue
		}
		// A walk may end a rounding past the line; that one is the walk's own, as predicted.
		if abs32(p.X-cx) <= OpeningReach+.1 && abs32(p.Y-cy) <= OpeningReach+.1 {
			continue
		}
		x := clampf(p.X, cx-OpeningReach, cx+OpeningReach)
		y := clampf(p.Y, cy-OpeningReach, cy+OpeningReach)
		if !CanStand(w, x, y) {
			x, y = w.standNear(x, y)
		}
		p.X, p.Y = x, y
		p.walk.reset()
	}
}

// People is a bit for each connected survivor who is a person, not one of the host's bots:
// those the opening waits for, ready or not.
func (w *World) People() uint8 {
	var m uint8
	for _, p := range w.Players {
		if p.Connected && !p.Bot {
			m |= 1 << p.ID
		}
	}
	return m
}
