package scene

// waves is ModeWall's actor: the dead come out of the dark in small waves with calm gaps
// between, and the turret holds them. Nobody loses: a creep that reaches the wall claws at
// it until it is shot.
type waves struct {
	wave    int
	left    int
	spawnT  float64
	gap     float64
	inWave  bool
	started bool
}

// engage is how far out the turret opens fire, as field: further out it only watches.
const engage = 0.55

func (a *waves) idle(w *world) bool { return len(w.creeps) == 0 }

// busy is a runner on its way, or any of the dead within soon of where the turret opens
// fire: a walker further out takes calm steps.
func (a *waves) busy(w *world, soon float64) bool {
	for _, c := range w.creeps {
		if c.kind == runner && !c.clawing || c.d-c.kind.speed()*soon < engage {
			return true
		}
	}
	return false
}

// caption names the picture. It counts nothing: a wave number or a kill count beside the
// launcher reads as the state of a real game.
func (a *waves) caption(*world) string { return "the wall at night" }

func (a *waves) step(w *world, on float64) {
	if !a.started {
		a.started, a.gap = true, 2.2
	}
	live := w.mode == ModeWall
	if on <= 0 {
		// The mode is gone and the dead with it; coming back starts with a breath.
		w.creeps = w.creeps[:0]
		a.inWave, a.left, a.gap = false, 0, 2.5
		return
	}
	if live {
		a.direct(w)
	}
	a.walk(w)
	if live && on > 0.5 {
		a.target(w)
	}
}

// direct runs the waves: a gap, then a handful of the dead a second or two apart, then a gap
// once the last is down.
func (a *waves) direct(w *world) {
	if !a.inWave {
		a.gap -= tick
		if a.gap <= 0 {
			a.wave++
			a.inWave = true
			a.left = min(2+a.wave, 7)
			a.spawnT = 0.3
		}
		return
	}
	if a.left > 0 {
		a.spawnT -= tick
		if a.spawnT <= 0 {
			k := a.pick(w)
			a.spawn(w, k)
			a.left--
			a.spawnT = w.rng.rangef(0.7, 1.7)
			if k == runner && w.rng.f() < 0.5 {
				// Runners come in pairs.
				a.spawnT = 0.35
			}
		}
		return
	}
	if len(w.creeps) == 0 {
		a.inWave = false
		a.gap = w.rng.rangef(7, 11)
	}
}

func (a *waves) pick(w *world) kind {
	r := w.rng.f()
	switch {
	case a.wave >= 3 && r < 0.14:
		return brute
	case a.wave >= 2 && r < 0.42:
		return runner
	}
	return walker
}

func (a *waves) spawn(w *world, k kind) {
	w.nextID++
	clawers := 0
	for _, c := range w.creeps {
		if c.d < 0.08 {
			clawers++
		}
	}
	w.creeps = append(w.creeps, &creep{
		id: w.nextID, kind: k, variant: uint8(w.rng.f() * 4), hp: k.hp(),
		d: 1.08 + w.rng.rangef(0, 0.06), slot: w.rng.rangef(0, 0.035) + 0.03*float64(clawers%3),
		phase: w.rng.f(), hitT: -100,
	})
}

// walk moves the dead toward the wall and takes away the ones that are down: their pixels
// are particles by then.
func (a *waves) walk(w *world) {
	out := w.creeps[:0]
	for _, c := range w.creeps {
		if c.hp <= 0 {
			continue
		}
		if c.knock > 0 {
			c.d += c.knock
			c.knock = 0
		}
		// A hit stops a creep for a moment, as in the game.
		if w.t-c.hitT > 0.25 {
			c.d -= c.kind.speed() * tick
		}
		if c.d <= c.slot {
			c.d = c.slot
			if !c.clawing {
				c.clawing = true
			}
			if w.rng.f() < 1.2*tick {
				w.parts = append(w.parts, particle{
					kind: pDust, role: roleBrick, anchor: anWall,
					x: 0, y: w.rng.rangef(2, float64(c.kind.height())),
					vx: w.rng.rangef(4, 14), vy: w.rng.rangef(0, 10), life: w.rng.rangef(0.4, 0.8),
				})
			}
		}
		out = append(out, c)
	}
	w.creeps = out
}

// target points the turret at the nearest of the dead: it opens fire inside engage and only
// tracks beyond, so a creep is seen coming before the first round.
func (a *waves) target(w *world) {
	var near *creep
	for _, c := range w.creeps {
		if near == nil || c.d < near.d {
			near = c
		}
	}
	if near == nil || near.d > 1.02 {
		return
	}
	w.tur.goal = aim{
		d: near.d, x: near.kind.aimX(), e: near.kind.aimE(),
		target: near.id, fire: near.d < engage,
	}
}

// draw lays the dead, each in its walk or claw frame, standing on the ground. A creep just hit
// flares in the round's light for a moment. Out in the dark they are only shapes; in the
// lamp's pool they are the pale heads and torn shirts of the picture.
func (a *waves) draw(c *canvas, v *view, w *world, on float64) {
	for _, cr := range w.creeps {
		hit := w.t - cr.hitT
		drawSprite(c, v, cr.sprite(w.t), cr.d, cr.variant, on, hit >= 0 && hit < 0.1)
	}
}
