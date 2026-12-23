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

// gunShape is the turret's measures in pixels. In the gun's own frame, s runs along the
// barrel from the pivot and u up from its axis.
type gunShape struct {
	// The breech: how far back it reaches, half its thickness.
	breech, body float64
	// The barrels, from gun under the axis to gunUp over it.
	gun, gunUp float64
	// The mount: half its width at the pivot and at the foot.
	neck, foot int
	// The shield: its place before the pivot at the top, how far it stands over the pivot, and
	// how far it slopes out by the foot.
	shield, up, slope int
	// The ammo box, and how far behind the pivot the antenna stands.
	boxW, boxH, mast int
}

var (
	bigGun   = gunShape{breech: -5, body: 2.2, gun: 1.5, gunUp: 1.5, neck: 1, foot: 4, shield: 2, up: 4, slope: 2, boxW: 3, boxH: 3, mast: 8}
	smallGun = gunShape{breech: -3.6, body: 1.5, gun: 0.6, gunUp: 1.2, neck: 1, foot: 2, shield: 2, up: 3, slope: 0, boxW: 2, boxH: 2, mast: 5}
)

// drawTurret lays the gun, the hero of the picture: two courses of sandbags on the wall, a
// squat olive mount with an upright shield, and across it the gun, a thick receiver behind the
// shield and two barrels (one in a small pane) before it, with an ammo box under the breech.
// The gun is drawn at the angle of its aim as one straight piece about the pivot, so it
// swivels pixel by pixel. A round housing with one thin barrel looked like an elephant's head
// and trunk: keep the shape flat-sided, and the gun long on both sides of the pivot. A round
// kicks the barrels back and leaves a warm flash that lights the wall and the turret.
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
	g := smallGun
	if v.big {
		g = bigGun
	}

	// The antenna stands in the sandbags behind the gun and blinks on a Ping in the theme's
	// accent.
	ax, tipY := int(px)-g.mast, int(py)
	for y := tipY + 1; y < top-2; y++ {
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

	// The mount: a squat block of plate on the sandbags, narrower at the pivot, and before it
	// the gun shield, a flat plate that slopes out toward the foot and stands still whatever
	// the gun does.
	y0, y1 := int(py)+1, top-4
	for y := y0; y <= y1; y++ {
		hw := g.neck + (g.foot-g.neck)*(y-y0)/(y1-y0)
		for x := -hw; x <= g.shield+g.slope; x++ {
			col := k.ammo.mix(k.leg, 0.1)
			if y == y1 {
				col = k.ammo.mix(k.ammoLt, 0.4)
			}
			c.paint(int(px)+x, y, col, 1)
		}
	}
	for y, h := int(py)-g.up, y1-int(py)+g.up; y <= y1; y++ {
		x := int(px) + g.shield + (y-int(py)+g.up)*(g.slope+1)/(h+1)
		c.paint(x, y, k.ammoLt, 1)
		c.paint(x+1, y, k.ammoLt.mix(k.band, 0.4), 1)
	}

	// The ammo box, on the sandbags behind the mount, under the breech.
	for j := 0; j < g.boxH; j++ {
		for i := 0; i < g.boxW; i++ {
			col := k.brass.mix(k.leg, 0.65)
			if j == 0 {
				col = k.brass.mix(k.leg, 0.4)
			}
			c.paint(int(px)-3-i, top-3-g.boxH+j, col, 1)
		}
	}

	// The gun is one stiff piece that tips about the pivot. A pixel near it is taken into the
	// gun's own frame, s along the barrel and u up from its axis, and given to the part it
	// falls in. The breech reaches back nearly as far as the barrels do in front, so when
	// the muzzle dips the breech rises: a gun tilts, it does not droop.
	reach := int(v.barrel) + 2
	for y := -reach; y <= reach; y++ {
		for x := -reach; x <= reach; x++ {
			fx, fy := float64(x), float64(y)
			s, u := fx*dx+fy*dy, fx*ux+fy*uy
			var col rgb
			switch {
			case s >= g.breech && x < g.shield && math.Abs(u) <= g.body:
				// The receiver, lit along its top.
				col = k.metal.mix(k.metalLit, 0.3)
				if u > g.body-1 {
					col = k.metalLit
				} else if u < 1-g.body {
					col = k.metal.mix(k.leg, 0.2)
				}
			case x >= g.shield && s <= length && u >= -g.gun && u <= g.gunUp:
				// Two barrels with the dark between them, or in a small pane one, lit above
				// and dark below.
				col = k.metal
				if u >= 0.5 {
					col = k.metalLit
				} else if u > -0.5 || !v.big {
					col = k.metal.mix(k.leg, 0.6)
				}
			default:
				continue
			}
			c.paint(int(px)+x, int(py)+y, col, 1)
		}
	}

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
