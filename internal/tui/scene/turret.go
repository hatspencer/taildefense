package scene

import "math"

// turret is the gun on the wall. Its aim is a point on the field (d, e) that eases toward the
// goal like a heavy mount: the view turns it into a barrel angle. Actors set goal each tick;
// with no goal it sweeps the dark.
type turret struct {
	aimD, aimX, aimE float64
	vD, vX, vE       float64
	goal             aim
	// cool is the time to the next round, burst the rounds left in this one, rounds what was
	// fired since the last reload, reload the time the reload has left.
	cool, reload float64
	burst        int
	rounds       int
	// queued is shots the player asked for with Fire, taken at once.
	queued int
	// flashT is when the last round left, for the muzzle flash and the recoil.
	flashT float64
}

// aim is what an actor wants of the turret: a point to look at and, with fire, a creep to
// shoot. sweep asks for the slow search of the dark instead.
type aim struct {
	d, x, e float64
	target  int
	fire    bool
	sweep   bool
	// slow is how lazy the sweep is: 1 for a watch beside a menu, more for a reading screen.
	slow float64
}

func newTurret() turret {
	return turret{aimD: 0.6, aimE: 4, goal: aim{sweep: true, slow: 1}, flashT: -100}
}

// maxQueued caps a burst of Fire calls.
const maxQueued = 4

// step moves the mount toward its goal and fires when it may. The goal is reset to a sweep
// each tick, so an actor that stops asking lets the turret go back to searching.
func (t *turret) step(w *world) {
	g := t.goal
	t.goal = aim{sweep: true, slow: 1}
	if g.sweep {
		s := math.Max(g.slow, 1)
		g.d = 0.58 + 0.3*math.Sin(w.t*0.21/s) + 0.06*math.Sin(w.t*0.53/s)
		g.e = 5 + 3.5*math.Sin(w.t*0.29/s+1)
	}
	// A critically damped spring: fast enough to track a runner, heavy enough to read as a
	// mount turning. A snap shot turns it hard.
	om := 5.5
	if t.queued > 0 {
		om = 16
	}
	spring := func(x, v *float64, goal float64) {
		a := om*om*(goal-*x) - 2*om**v
		*v += a * tick
		*x += *v * tick
	}
	spring(&t.aimD, &t.vD, g.d)
	spring(&t.aimX, &t.vX, g.x)
	spring(&t.aimE, &t.vE, g.e)

	t.cool -= tick
	if t.reload > 0 {
		t.reload -= tick
	}
	if t.cool > 0 {
		return
	}
	if t.queued > 0 {
		t.queued--
		if g.target > 0 && !g.sweep {
			t.shoot(w, g, 0.92)
		} else {
			t.shoot(w, aim{d: t.aimD + w.rng.rangef(0.1, 0.4), e: t.aimE + w.rng.rangef(-1, 3), target: -1}, 0)
		}
		t.cool = 0.09
		return
	}
	if !g.fire || t.reload > 0 {
		t.burst = 0
		return
	}
	aligned := math.Abs(t.aimD-g.d) < 0.05 && math.Abs(t.aimE-g.e) < 1.5
	if !aligned {
		return
	}
	if t.burst == 0 {
		t.burst = 2 + int(w.rng.f()*2)
	}
	t.shoot(w, g, 0.82)
	t.burst--
	t.rounds++
	switch {
	case t.rounds >= 22:
		t.reload, t.rounds, t.burst = 1.9, 0, 0
		t.cool = 0.4
	case t.burst > 0:
		t.cool = 0.11
	default:
		t.cool = w.rng.rangef(0.8, 1.4)
	}
}

// shoot sends one round at g with the odds of a hit given.
func (t *turret) shoot(w *world, g aim, odds float64) {
	hit := g.target > 0 && w.rng.f() < odds
	to := aim{d: g.d, x: g.x, e: g.e}
	if !hit {
		// A miss goes over or past and on into the dark.
		to.d += w.rng.rangef(0.25, 0.5)
		to.e += w.rng.rangef(1, 4)
	}
	dist := math.Max(to.d, 0.05)
	w.tracers = append(w.tracers, tracer{
		fromD: t.aimD, fromX: t.aimX, fromE: t.aimE, toD: to.d, toX: to.x, toE: to.e,
		target: g.target, hit: hit, dur: 0.1 + 0.2*dist,
	})
	t.flashT = w.t
	w.parts = append(w.parts, particle{
		kind: pCasing, anchor: anMuzzle,
		vx: w.rng.rangef(-22, -12), vy: w.rng.rangef(14, 24), life: 1.2,
	})
}

// drawTurret lays the gun, the hero of the picture: two courses of sandbags on the wall, the
// mount, a round housing that turns on it with the ammo box on its back, and a long barrel
// at its aim, a thick jacket at the root and a muzzle brake at the tip, drawn at the angle so
// it swivels pixel by pixel. A round kicks the barrel back and leaves a warm flash that
// lights the wall and the turret.
func drawTurret(c *canvas, v *view, w *world) {
	k := c.k
	t := &w.tur
	tx, top, hf := v.tx, v.wallTop, v.half
	// Sandbags: bags four pixels long, round-shouldered, lit on top and dark at the seams
	// and underneath; the lower course two rows high, the upper one narrower and offset by
	// half a bag.
	lower := [2][4]float64{{0.55, 0.1, 0, 0.3}, {0.8, 0.45, 0.4, 0.7}}
	for x := tx - hf; x <= tx+hf; x++ {
		i := (x - tx + hf) % 4
		c.paint(x, top-2, k.sand.mix(k.sandDk, lower[0][i]), 1)
		c.paint(x, top-1, k.sand.mix(k.sandDk, lower[1][i]).mix(k.leg, 0.15), 1)
		// The bags' shadow on the wall's top course.
		c.paint(x, top, k.leg, 0.45)
	}
	for x := tx - hf + 2; x <= tx+hf-2; x++ {
		i := (x - tx + hf + 2) % 4
		c.paint(x, top-3, k.sand.mix(k.sandDk, [4]float64{0.6, 0, 0, 0.25}[i]).mix(k.band, 0.15), 1)
	}

	a := v.angle(t.aimD, t.aimX, t.aimE)
	ca, sa := math.Cos(a), math.Sin(a)
	// dir is along the barrel on the screen, up the side of it that faces the sky.
	dx, dy := ca, -sa
	ux, uy := -sa, -ca
	px, py := v.px, v.py

	// The mount: a post from the sandbags to the housing.
	for y := top - 4; float64(y) > py+1; y-- {
		c.paint(v.tx, y, k.metal.mix(k.leg, 0.45), 1)
		c.paint(v.tx+1, y, k.metal.mix(k.leg, 0.25), 1)
	}

	// The ammo box rides on the housing's back, so it swings up as the barrel dips: the
	// housing is seen to turn.
	rh := 2.6
	if v.big {
		rh = 3.4
	}
	bx, by := px-dx*(rh+0.8), py-dy*(rh+0.8)+1
	for j := 0; j < 2; j++ {
		for i := -1; i <= 1; i++ {
			col := k.ammo
			if j == 0 {
				col = k.ammoLt
			}
			if i == -1 {
				col = col.mix(k.leg, 0.3)
			}
			c.paintf(bx+float64(i), by+float64(j), col, 1)
		}
	}
	// The housing: a disc about the pivot, dark under the belly, the roof catching the moon
	// along the side toward the sky, and the gun's shield face lit toward where it looks.
	r2 := rh * rh
	for y := int(py - rh - 1); y <= int(py+rh+1); y++ {
		for x := int(px - rh - 1); x <= int(px+rh+1); x++ {
			fx, fy := float64(x)-px, float64(y)-py
			if fx*fx+fy*fy > r2+0.3 {
				continue
			}
			up := -(fx*0 + fy) / rh
			face := (fx*dx + fy*dy) / rh
			col := k.metal.mix(k.metalLit, 0.25)
			switch {
			case up > 0.5:
				col = k.metalLit
			case up > 0.1:
				col = k.metalLit.mix(k.metal, 0.4)
			case up < -0.55:
				col = k.metal.mix(k.leg, 0.5)
			}
			if face > 0.45 && up > -0.55 {
				col = col.mix(k.metalLit, 0.4)
			}
			c.paint(x, y, col, 1)
		}
	}
	// The vision slit, a pixel on the housing's face toward the aim.
	c.paintf(px+dx*(rh-1.2)+ux*0.8, py+dy*(rh-1.2)+uy*0.8, k.leg, 1)

	// The antenna at the back, which blinks on a Ping in the theme's accent.
	ax := v.tx - 2
	base := int(py - rh)
	tipY := base - 4
	if v.big {
		tipY = base - 5
	}
	for y := tipY + 1; y < base; y++ {
		c.paint(ax, y, k.metal, 1)
	}
	if age := w.t - w.pingT; age >= 0 && age < 1.2 {
		if math.Mod(age, 0.3) < 0.18 {
			c.glow(ax, tipY, k.accent, 1-age/1.2)
			c.addLight(light{x: float64(ax), y: float64(tipY), r: 4, k: 0.4 * (1 - age/1.2), col: k.accent, air: 0.3, airR: 2.5})
		}
	} else {
		c.paint(ax, tipY, k.metalLit, 0.7)
	}

	fire := w.t - t.flashT
	kick := 0.0
	if fire >= 0 && fire < 0.08 {
		kick = 1.5 * (1 - fire/0.08)
	}
	length := v.barrel - kick
	jacket := math.Min(4, length*0.4)
	// The barrel: two pixels thick through the jacket, one beyond, lit along its top.
	for i := rh - 0.5; i <= length; i += 0.5 {
		x, y := px+i*dx, py+i*dy
		if i <= rh+jacket {
			c.paintf(x+ux*0.5, y+uy*0.5, k.metalLit.mix(k.metal, 0.2), 1)
			c.paintf(x-ux*0.5, y-uy*0.5, k.metal.mix(k.leg, 0.4), 1)
			continue
		}
		c.paintf(x, y, k.metalLit.mix(k.metal, 0.35), 1)
	}
	// The brake at the tip, a pixel proud on both sides.
	mx, my := px+length*dx, py+length*dy
	c.paintf(mx+ux*0.9, my+uy*0.9, k.metal, 1)
	c.paintf(mx-ux*0.9, my-uy*0.9, k.metal.mix(k.leg, 0.4), 1)

	// The flash: a warm star at the muzzle for a frame or two, and light on everything near.
	if fire >= 0 && fire < 0.16 {
		u := fire / 0.16
		fx, fy := px+(length+1.3)*dx, py+(length+1.3)*dy
		lx, ly := math.Round(px+(v.barrel+1.3)*dx), math.Round(py+(v.barrel+1.3)*dy)
		f := (1 - u) * (1 - u)
		c.glowf(fx, fy, k.hot, f*1.2)
		c.glowf(fx+dx, fy+dy, k.flash, f*0.9)
		if u < 0.5 {
			c.glowf(fx+ux, fy+uy, k.flash, f*0.6)
			c.glowf(fx-ux, fy-uy, k.flash, f*0.6)
			c.glowf(fx+2*dx, fy+2*dy, k.tail, f*0.5)
		}
		// The light is a blink, not a fade: on, whole pixels from the pivot, until the next
		// round of a burst keeps it on, and gone. A burst redraws what it lights twice
		// rather than on every frame of every flash.
		if fire < 0.12 {
			c.addLight(light{x: lx, y: ly, r: 7, k: 1.1, col: k.flash, air: 0.4, airR: 2.5})
		}
	}
}

// lampOn is how bright the lamp is at t: steady, but now and then it dips for a quarter of a
// second, the way a bulb on a generator does. One dip, not a flicker: the lamp lights half
// the picture, and every change of it redraws all of that.
func lampOn(w *world) float64 {
	const every = 7.0
	ep := math.Floor(w.t / every)
	if hash01(uint64(ep), w.seed+51) > 0.55 {
		return 1
	}
	start := ep*every + 1 + hash01(uint64(ep), w.seed+52)*4
	if t := w.calm(calmRate); t < start || t >= start+0.25 {
		return 1
	}
	return 0.35
}

// drawLamp lays the lamp: a post in front of the wall with an arm and a shade, the bulb
// under it, the soft pool of warm light it throws on the ground, and two moths around it.
// This is a night game about light: the pool against the dark is the picture. At camp the
// fire is the light, and the lamp is turned down to a glow.
func drawLamp(c *canvas, v *view, w *world) {
	k := c.k
	px := v.lampX - 2
	for y := v.lampY - 1; y < v.ground; y++ {
		c.paint(px, y, k.metal, 1)
	}
	c.paint(px+1, v.lampY-1, k.metal, 1)
	c.paint(px+2, v.lampY-1, k.metal.mix(k.metalLit, 0.4), 1)
	c.paint(px+3, v.lampY-1, k.metal, 0.7)
	on := lampOn(w) * (1 - 0.85*modeOn[*camp](w))
	bx, by := float64(v.lampX), float64(v.lampY)
	c.glow(v.lampX, v.lampY, k.lamp, 0.3+0.7*on)
	c.addLight(light{x: bx, y: by, r: v.poolR * 1.5, k: 0.7 * on, col: k.lampLight, air: 0.25 * on, airR: 3})
	c.addLight(light{x: v.poolX, y: float64(v.ground) + 1, r: v.poolR, ry: math.Max(3, v.poolR*0.3), k: 0.8 * on, col: k.lampLight})
	// The spill: what stands in the pool is lit too, head to foot.
	c.addLight(light{x: v.poolX + v.poolR*0.2, y: float64(v.ground) - 4, r: v.poolR * 1.25, ry: math.Max(6, v.poolR*0.6), k: 0.45 * on, col: k.lampLight})
	if v.small || on < 0.3 {
		return
	}
	tc := w.calm(calmRate)
	for i := 0; i < 2; i++ {
		ph := float64(i)*2.7 + hash01(uint64(i), w.seed+55)
		mx := bx + 0.5 + 2.6*math.Sin(tc*(1.9+0.4*float64(i))+ph) + 0.6*math.Sin(tc*5.3+ph*3)
		my := by + 1.2 + 1.5*math.Sin(tc*(2.6-0.5*float64(i))+ph*1.7)
		c.glowf(mx, my, k.band.mix(k.lamp, 0.4), 0.55*on)
	}
}
