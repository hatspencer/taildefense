// Package scene is the launcher's watch: a small living picture of the game, drawn beside the
// menu when the window has room. A turret on the base wall holds off what comes out of the
// dark, the radio tower sweeps for games, the camp rests between waves.
//
// The picture is half-block pixels, two to a cell, the same as the boot splash, in the game's
// own colours (docs/art-direction.md) tinted a little toward the theme: olive ground, brick,
// sandbags, the dead in torn shirts, and a lamp whose warm pool is the brightest thing in the
// night. A light terminal gets a dusk instead of a night. A bigger pane shows more of the
// world, not bigger figures. It is a fixed-step simulation from a seed:
// the same seed and the same calls give the same frames, so a golden frame and `td frame` can
// show any moment of it.
//
// The launcher owns the clock. It calls Step with the time that passed, tells the scene what
// the player did (Fire, Ping, Flare) and which screen is up (SetMode), and asks for rows.
package scene

import (
	"math"
	"strings"
	"time"
)

// Mode is what the watch shows, picked by the launcher from the screen that is up.
type Mode int

const (
	// ModeWall is the menu: a turret on the wall, creeps out of the dark, tracers.
	ModeWall Mode = iota
	// ModeRadio is the join screen: the radio tower sweeps the tailnet for games.
	ModeRadio
	// ModeCamp is settings, the host's settings and taunts: the base at rest.
	ModeCamp
	// ModeQuiet is the reading screens (changelog, doctor, keys, links, uninstall): a calm
	// night watch that does not pull the eye from the text.
	ModeQuiet
)

// Scene is one watch. The zero value is not usable; make one with New.
//
// Inside, a world (world.go) steps in fixed ticks of 1/32 s and knows nothing of the pane's
// size; Render lays it out for the size asked (view.go) and draws it in layers that are lit
// and composed once (canvas.go), in the theme's palette (ink.go). What a mode adds to the
// shared night is an actor: see the actor interface in world.go to add one.
type Scene struct {
	w *world
	// acc is time not yet stepped, in nanoseconds, so any slicing of the same time gives the
	// same ticks.
	acc int64
}

// New makes a scene from a seed.
func New(seed uint64) *Scene { return &Scene{w: newWorld(seed)} }

// SetMode changes what the watch shows. The picture moves over to it, it does not cut.
func (s *Scene) SetMode(m Mode) {
	if m < ModeWall || m > ModeQuiet {
		return
	}
	s.w.mode = m
}

// maxStep is the most one Step call simulates: a launcher that slept for a minute catches up
// five seconds, not a minute.
const maxStep = 5.0

// Step advances the scene by dt seconds. A dt of zero or less does nothing.
func (s *Scene) Step(dt float64) {
	if !(dt > 0) {
		return
	}
	s.acc += int64(math.Round(math.Min(dt, maxStep) * 1e9))
	for s.acc >= tickNS {
		s.acc -= tickNS
		s.w.step()
	}
}

// Fire has the turret snap off a shot: the player moved in a list. Calls in quick succession
// queue a short burst.
func (s *Scene) Fire() {
	if s.w.tur.queued < maxQueued {
		s.w.tur.queued++
	}
}

// Ping sends a pulse out from the radio tower: a scan for games began. On the wall the
// turret's antenna blinks.
func (s *Scene) Ping() { s.w.pingT = s.w.t }

// maxFlares is how many flares may be up at once.
const maxFlares = 3

// Flare sends a flare up: the player chose something.
func (s *Scene) Flare() {
	w := s.w
	if len(w.flares) >= maxFlares {
		return
	}
	w.flares = append(w.flares, flare{t0: w.t, x0: w.rng.rangef(0.22, 0.34), drift: w.rng.rangef(0.25, 0.45)})
}

// CalmFrame is the frame interval that shows all of a calm scene: what moves while Busy is
// false (the stars, the grass, the lamp, the weather fog, the dead walking in) changes at
// most this often, on whole steps of it. The launcher redraws a calm scene at this interval
// and a busy one at its full rate.
const CalmFrame = time.Second / calmRate

// Busy reports whether something fast is on the watch, or is due within two calm frames:
// a shot, a round, flying bits, a body going down, a flare, a Ping's answer, a runner, the
// Huey, a shooting star, rain, or a change of mode. While it is false the picture changes
// only on CalmFrame steps.
func (s *Scene) Busy() bool { return s.w.busy() }

// Caption is a few words naming what the watch shows, such as "the radio mast", for the
// launcher to print small near the picture. It is never game data: no wave, no count, no
// status. It has no colour and may be empty.
func (s *Scene) Caption() string { return s.w.caption() }

// Render draws the scene as h rows of exactly w cells each, styled for the terminal's colour
// profile and the theme (internal/ui). It changes nothing: two calls in a row give the same
// rows.
func (s *Scene) Render(w, h int) []string {
	if w <= 0 || h <= 0 {
		out := make([]string, max(h, 0))
		for i := range out {
			out[i] = strings.Repeat(" ", max(w, 0))
		}
		return out
	}
	inkCache.Lock()
	defer inkCache.Unlock()
	k, sgr := inkLocked()
	return s.frame(w, h, k).rows(sgr)
}

// frame lays out, draws and composes the scene for w by h cells in the palette k.
func (s *Scene) frame(w, h int, k *ink) *canvas {
	v := layout(w, 2*h)
	c := newCanvas(w, 2*h, k)
	draw(c, &v, s.w)
	c.compose()
	return c
}
