package scene

import "math"

// The simulation. Everything here moves in fixed ticks and knows nothing of the pane's size:
// a place on the field is d, from 0 at the wall's foot to 1 at the right edge of the picture,
// and a height is e, pixels above the ground. The view (view.go) turns those into pixels when
// a frame is drawn, so a resize changes the picture but never the game.

// tick is the fixed step: 1/32 s is exact in nanoseconds, so any slicing of the same time
// gives the same ticks.
const (
	tickNS = 31_250_000
	tick   = 1.0 / 32
)

// rng is splitmix64: small, seeded, the scene's own.
type rng struct{ s uint64 }

func (r *rng) next() uint64 {
	r.s += 0x9e3779b97f4a7c15
	z := r.s
	z = (z ^ z>>30) * 0xbf58476d1ce4e5b9
	z = (z ^ z>>27) * 0x94d049bb133111eb
	return z ^ z>>31
}

// f is a number in [0, 1).
func (r *rng) f() float64 { return float64(r.next()>>11) / (1 << 53) }

// rangef is a number in [a, b).
func (r *rng) rangef(a, b float64) float64 { return a + (b-a)*r.f() }

// hash01 is a stable number in [0, 1) for an id and a salt, for things that are not
// simulated: where a star is, a brick's shade.
func hash01(id, salt uint64) float64 {
	x := id*0x9e3779b97f4a7c15 ^ salt*0xbf58476d1ce4e5b9
	x ^= x >> 31
	x *= 0x94d049bb133111eb
	x ^= x >> 29
	return float64(x>>11) / float64(1<<53)
}

// world is the scene's state: what every mode shares (the turret, its rounds, the bits that
// fly, the flares) and the actors that make one mode differ from another.
type world struct {
	seed  uint64
	rng   rng
	t     float64
	ticks int64
	mode  Mode

	slots []*slot
	tur   turret
	// creeps are the dead on the field. The wall's actor brings them; the turret and its
	// rounds act on them, so they live here.
	creeps []*creep
	nextID int
	kills  int
	// bodies are the dead that went down: they drop, lie a while and leave a smear.
	bodies  []body
	tracers []tracer
	parts   []particle
	flares  []flare
	// pingT is when Ping was last called, for whatever answers it.
	pingT float64
}

// actor is what one mode adds to the shared night: the wall's waves of the dead, the quiet
// watch's weather fog, the radio tower, the camp, and the sky's rare events in every mode.
//
// To give a mode actors of its own:
//
//  1. Write a type with the five methods below, in its own file (radio.go, camp.go).
//  2. Add it to the list in newWorld with the modes it belongs to: slotFor(a, ModeRadio).
//
// The world eases each slot's weight, on, toward 1 while its mode is up and toward 0 after,
// over about half a second; step and draw are called while on > 0 and should fade their
// pixels with it, so a mode change crossfades rather than cuts. An actor that wants the
// turret sets w.tur.goal in step (the turret steps after the actors); one that answers Ping
// reads w.pingT. A light it draws is a c.addLight; the flare and the turret's flash light it
// for free if it paints into c.paint.
type actor interface {
	// step advances one tick (the constant tick, in seconds).
	step(w *world, on float64)
	// draw paints the actor into the frame.
	draw(c *canvas, v *view, w *world, on float64)
	// caption is the actor's line under the picture while its mode is up, "" for none.
	caption(w *world) string
	// idle reports whether the actor has nothing left to show, so the world can stop
	// stepping it once its mode is gone and its weight is zero.
	idle(w *world) bool
	// busy reports whether the actor shows something fast now or within soon seconds:
	// something that needs every frame rather than one each calm step (world.calm).
	busy(w *world, soon float64) bool
}

type slot struct {
	a     actor
	modes uint8
	on    float64
}

func slotFor(a actor, modes ...Mode) *slot {
	s := &slot{a: a}
	for _, m := range modes {
		s.modes |= 1 << m
	}
	return s
}

func newWorld(seed uint64) *world {
	w := &world{seed: seed, rng: rng{s: seed ^ 0x5ce4e}, pingT: -100}
	w.slots = []*slot{
		slotFor(&waves{}, ModeWall),
		slotFor(&watch{}, ModeQuiet),
		slotFor(&radio{}, ModeRadio),
		slotFor(&camp{}, ModeCamp),
		slotFor(&air{}, ModeWall, ModeRadio, ModeCamp, ModeQuiet),
	}
	w.tur = newTurret()
	for _, s := range w.slots {
		if s.modes&(1<<w.mode) != 0 {
			s.on = 1
		}
	}
	return w
}

// modeEase is how fast a slot's weight moves: half a second end to end.
const modeEase = 2.0

func (w *world) step() {
	w.t += tick
	w.ticks++
	for _, s := range w.slots {
		want := 0.0
		if s.modes&(1<<w.mode) != 0 {
			want = 1
		}
		switch {
		case s.on < want:
			s.on = math.Min(want, s.on+modeEase*tick)
		case s.on > want:
			s.on = math.Max(want, s.on-modeEase*tick)
		}
		if s.on > 0 || !s.a.idle(w) {
			s.a.step(w, s.on)
		}
	}
	w.tur.step(w)
	w.stepTracers()
	w.stepParts()
	w.stepBodies()
	w.stepFlares()
}

// calmRate is the calm steps a second: what moves slowly (the stars, the grass, the lamp,
// the weather fog) takes its time from calm, so it changes the picture on these steps only,
// whatever the frame rate. A turret sweeping and the dead walking in move slowly enough to
// read at this rate too.
const calmRate = 8

// calm is the world's time on the calm steps, or on slower ones of per a second.
func (w *world) calm(per float64) float64 { return math.Floor(w.t*per) / per }

// busySoon is how far ahead busy looks: two calm steps, so a launcher drawing at the calm
// rate is drawing at its full rate before the fast thing starts.
const busySoon = 2.0 / calmRate

// busy is whether anything fast is on or due within busySoon: see Scene.Busy.
func (w *world) busy() bool {
	t := &w.tur
	if t.queued > 0 || w.t-t.flashT < 0.25 || len(w.tracers) > 0 || len(w.flares) > 0 {
		return true
	}
	if w.t-w.pingT < 1.3 {
		return true
	}
	for _, p := range w.parts {
		if !p.still {
			return true
		}
	}
	for _, b := range w.bodies {
		if w.t-b.t0 < bodyDrop+0.1 {
			return true
		}
	}
	for _, s := range w.slots {
		// A mode coming or going crossfades.
		if want := s.modes&(1<<w.mode) != 0; want && s.on < 1 || !want && s.on > 0 {
			return true
		}
		if s.on > 0 && s.a.busy(w, busySoon) {
			return true
		}
	}
	return false
}

func (w *world) caption() string {
	best, on := "", 0.0
	for _, s := range w.slots {
		if s.modes&(1<<w.mode) != 0 && s.on >= on {
			if c := s.a.caption(w); c != "" {
				best, on = c, s.on
			}
		}
	}
	return best
}

func (w *world) creep(id int) *creep {
	for _, c := range w.creeps {
		if c.id == id {
			return c
		}
	}
	return nil
}

// A tracer is one round in flight from the muzzle to where it was aimed. The muzzle is
// where the barrel pointed when it fired (fromD, fromE); a round that hits follows its
// target, one that misses carries on into the dark.
type tracer struct {
	fromD, fromX, fromE float64
	toD, toX, toE       float64
	target              int
	hit                 bool
	age, dur            float64
}

func (w *world) stepTracers() {
	out := w.tracers[:0]
	for _, tr := range w.tracers {
		tr.age += tick
		if c := w.creep(tr.target); c != nil && c.hp > 0 {
			tr.toD, tr.toX, tr.toE = c.d, c.kind.aimX(), c.kind.aimE()
		}
		if tr.age >= tr.dur {
			w.land(tr)
			continue
		}
		out = append(out, tr)
	}
	w.tracers = out
}

// land is a round arriving: sparks and a hit on a live target, a puff of dirt where a miss
// comes down in range.
func (w *world) land(tr tracer) {
	c := w.creep(tr.target)
	if tr.hit && c != nil && c.hp > 0 {
		c.hp--
		c.hitT = w.t
		c.knock = 0.012
		// A spark off a button or a buckle, and blood.
		w.parts = append(w.parts, particle{
			kind: pSpark, d: tr.toD, x: tr.toX, y: tr.toE,
			vx: w.rng.rangef(10, 30), vy: w.rng.rangef(0, 25), life: w.rng.rangef(0.1, 0.2),
		})
		for i := 0; i < 2; i++ {
			w.parts = append(w.parts, particle{
				kind: pDust, role: roleBlood, d: tr.toD, x: tr.toX + 1, y: tr.toE,
				vx: w.rng.rangef(4, 16), vy: w.rng.rangef(-2, 8), life: w.rng.rangef(0.5, 0.9),
			})
		}
		if c.hp <= 0 {
			w.kill(c)
		}
		return
	}
	if tr.toD < 1.1 && tr.toE < 1 {
		for i := 0; i < 2; i++ {
			w.parts = append(w.parts, particle{
				kind: pDust, role: roleGround, d: tr.toD, x: tr.toX, y: 0.5,
				vx: w.rng.rangef(-12, 12), vy: w.rng.rangef(8, 20), life: w.rng.rangef(0.4, 0.7),
			})
		}
	}
}

// kill puts a creep down: it becomes a body that drops where it stood, and a little blood
// goes up and lands around it.
func (w *world) kill(c *creep) {
	w.kills++
	c.dieT = w.t
	w.bodies = append(w.bodies, body{d: c.d, kind: c.kind, variant: c.variant, t0: w.t,
		spr: c.sprite(w.t), flip: w.rng.f() < 0.3})
	if len(w.bodies) > maxBodies {
		w.bodies = w.bodies[len(w.bodies)-maxBodies:]
	}
	for i := 0; i < 3; i++ {
		w.parts = append(w.parts, particle{
			kind: pDust, role: roleBlood, d: c.d, x: c.kind.aimX() + w.rng.rangef(-1, 1), y: c.kind.aimE() * 0.6,
			vx: w.rng.rangef(-4, 18), vy: w.rng.rangef(0, 9), life: w.rng.rangef(1.8, 3.2),
		})
	}
}

// body is one of the dead after it went down: for a moment its last frame buckling, then
// lying on the ground, then only a dark smear that fades.
type body struct {
	d       float64
	kind    kind
	variant uint8
	t0      float64
	spr     []string
	// flip lays it down head first toward the wall instead of falling back.
	flip bool
}

const (
	maxBodies = 24
	// bodyDrop is how long the fall takes, bodyLie how long a body lies before it fades,
	// bodyGone when the smear under it is gone too.
	bodyDrop = 0.28
	bodyLie  = 2.6
	bodyGone = 8.0
)

func (w *world) stepBodies() {
	out := w.bodies[:0]
	for _, b := range w.bodies {
		if w.t-b.t0 < bodyGone {
			out = append(out, b)
		}
	}
	w.bodies = out
}

// particle is a pixel on its own: a spark, an ember, a bit of the dead, a spent casing,
// brick dust. x and y are pixels from where it was made (y up); d says where on the field
// that was, or anchor puts it on the turret or the wall instead.
type particle struct {
	kind    uint8
	role    uint8
	variant uint8
	anchor  uint8
	d, x, y float64
	vx, vy  float64
	age     float64
	life    float64
	still   bool
}

const (
	pSpark = iota
	pEmber
	pDust
	pCasing
)

const (
	anField = iota
	anMuzzle
	anWall
)

const gravity = 70.0

// casingFloor is where a spent casing comes to rest, up from the barrel's pivot: on the
// sandbags. The view stretches the way down to it to the height of its pivot (view.go).
const casingFloor = -3.0

func (w *world) stepParts() {
	out := w.parts[:0]
	for _, p := range w.parts {
		p.age += tick
		if p.age >= p.life {
			continue
		}
		if !p.still {
			p.vy -= gravity * tick
			if p.kind == pSpark {
				p.vy += gravity * 0.5 * tick
			}
			p.x += p.vx * tick
			p.y += p.vy * tick
			p.vx *= 1 - 2*tick
			if p.anchor == anMuzzle && p.y <= casingFloor {
				p.y = casingFloor
				if p.vy < -10 {
					p.vy *= -0.35
					p.vx *= 0.5
				} else {
					p.still = true
				}
			}
			if p.anchor == anField && p.y <= 0 {
				p.y = 0
				if p.vy < -12 && p.kind != pSpark {
					p.vy *= -0.3
					p.vx *= 0.5
				} else {
					p.still = true
				}
			}
		}
		out = append(out, p)
	}
	// A long firefight must not grow without end: the oldest go first.
	if len(out) > 400 {
		out = out[len(out)-400:]
	}
	w.parts = out
}

// A flare rises from behind the wall, bursts, lights everything warmly for about a second
// and drifts down under its chute, fading.
type flare struct {
	t0, x0, drift float64
}

const (
	flareRise = 0.75
	flareLife = 4.2
)

func (w *world) stepFlares() {
	out := w.flares[:0]
	for _, f := range w.flares {
		if w.t-f.t0 < flareLife {
			out = append(out, f)
		}
	}
	w.flares = out
}

// at is where a flare is age seconds after launch, as fractions of the picture: fx across,
// fy up from the ground to the top.
func (f flare) at(age float64) (fx, fy float64) {
	if age < flareRise {
		u := age / flareRise
		e := 1 - (1-u)*(1-u)
		return f.x0 + f.drift*0.4*u, 0.12 + 0.7*e
	}
	a := age - flareRise
	return f.x0 + f.drift*0.4 + f.drift*a*0.12 + 0.012*math.Sin(a*2.3), 0.82 - 0.085*a
}

// light is how bright a flare is at age: a sharp burst, a second at full, then a fade.
func (f flare) light(age float64) float64 {
	switch {
	case age < flareRise:
		return 0
	case age < flareRise+0.12:
		return (age - flareRise) / 0.12 * 1.15
	case age < flareRise+1.2:
		return 1.15 - 0.15*(age-flareRise-0.12)/1.08
	}
	return math.Max(0, 1-(age-flareRise-1.2)/(flareLife-flareRise-1.2))
}
