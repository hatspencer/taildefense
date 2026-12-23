package scene

import "math"

// view is the picture's layout for one pane size, in pixels. The base is a fixed size,
// anchored to the bottom left: a band of ground along the bottom, the wall with the turret on
// it, the lamp in front. A bigger pane shows more of the world around it: a wider field, a
// longer pool of light, a wreck and a far lamp out in the dark, more sky. It is worked out
// for every frame from the size alone.
type view struct {
	// w and h are the picture in pixels.
	w, h int
	// ground is the top row of the ground: the dead stand on it (v.at with e 0 is the row
	// above). horizon is where the far land meets the sky, a few rows higher.
	ground, horizon int
	// wallX is the wall's right face, wallTop its top course.
	wallX, wallTop int
	// tx is the middle of the turret's sandbags, half their half width; px, py the barrel's
	// pivot, barrel its length.
	tx, half int
	px, py   float64
	barrel   float64
	// lampX, lampY is the lamp's bulb, hung from a post just in front of the wall under the
	// turret's line of fire; poolX is the middle of the pool of light it throws on the ground,
	// poolR its half width.
	lampX, lampY int
	poolX, poolR float64
	// The field runs from x0 (d = 0, the wall's foot) to x1 (d = 1, past the right edge).
	x0, x1 float64
	// wreck is the left edge of a burnt-out car on the field and farX a far lamp post, -1
	// where the field is too short for them.
	wreck, farX int
	// big is a pane with room for the full turret; small one so short that detail is
	// dropped (no moths, no treeline).
	big, small bool
}

func iclamp(v, lo, hi int) int { return max(lo, min(hi, v)) }

func iround(f float64) int { return int(math.Round(f)) }

// layout is the view for a pane of w by h pixels.
func layout(w, h int) view {
	v := view{w: w, h: h, wreck: -1, farX: -1}
	v.small = h < 36
	v.big = w >= 34 && h >= 44
	// A tall pane gets a deeper foreground and more far land, so the land is not a strip
	// under a sky of nothing.
	tall := max(0, h-80)
	v.ground = h - iclamp(iround(float64(h)*0.13), 4, 8) - tall/8
	v.horizon = v.ground - iclamp(iround(float64(h)*0.06), 2, 5) - tall/12
	// The wall is as high as the pane is tall; below a big pane no higher than it is wide
	// either: in a narrow pane a full-height wall, with no room for its broken end, is a
	// block of brick under the gun.
	wallH := float64(h) * 0.24
	if !v.big {
		wallH = math.Min(wallH, float64(w)*0.3-1)
	}
	v.wallTop = v.ground - iclamp(iround(wallH), 5, 14)
	v.half = 5
	if v.big {
		v.half = 7
	}
	// The broken end of the wall, left of the sandbags, gets what room the pane has.
	v.tx = v.half + 1 + iclamp((w-28)/3, 0, 10)
	v.wallX = v.tx + v.half + 2
	v.px = float64(v.tx + 1)
	v.py = float64(v.wallTop - 8)
	v.barrel = 8
	if v.big {
		v.py = float64(v.wallTop - 10)
		v.barrel = 11
		if w >= 60 {
			v.barrel = 12
		}
	}
	v.lampX, v.lampY = v.wallX+5, v.wallTop+1
	v.x0 = float64(v.wallX + 1)
	v.x1 = float64(w + 2)
	field := v.x1 - v.x0
	v.poolR = math.Max(5, math.Min(20, 0.3*field))
	v.poolX = v.x0 + 0.9*v.poolR
	if field >= 34 && !v.small {
		// The wreck stands at the far edge of the pool, half in its light.
		v.wreck = iround(v.poolX + 0.55*v.poolR)
		if x := v.wreck + 17; x < w-5 {
			v.farX = x
		}
	}
	return v
}

// at is the pixel for a place on the field: d along it, x pixels on from there, e up.
func (v *view) at(d, x, e float64) (float64, float64) {
	return v.x0 + d*(v.x1-v.x0) + x, float64(v.ground) - 1 - e
}

// angle is the barrel's elevation, radians up from level, to look at a place on the field. It
// dips no further than keeps the muzzle clear of the wall: a round at the wall's foot leaves
// a little steeper than the barrel points.
func (v *view) angle(d, x, e float64) float64 {
	X, Y := v.at(d, x, e)
	a := math.Atan2(v.py-Y, X-v.px)
	return math.Max(-0.9, math.Min(0.95, a))
}

// muzzle is the barrel's tip at angle a.
func (v *view) muzzle(a float64) (float64, float64) {
	return v.px + v.barrel*math.Cos(a), v.py - v.barrel*math.Sin(a)
}

// keep is whether the pixel at x, y stays when what is there is thinned out to f, by the same
// ordered dither as compose: for a shape that sinks into the dark without a line.
func keep(x, y int, f float64) bool {
	return f >= 0.98 || f >= 0.04+0.94*(bayer[y&3][x&3]+0.5)/16
}

// thin is how a pixel thinned out to f is laid: by the dither, whole or not at all, or where
// the palette blends (ink.blend) at f itself.
func (c *canvas) thin(x, y int, f float64) (float64, bool) {
	if c.k.blend {
		return clamp01(f), f > 0
	}
	return 1, keep(x, y, f)
}

// modeOn is how far the actor of a type is faded in.
func modeOn[T actor](w *world) float64 {
	for _, s := range w.slots {
		if _, ok := s.a.(T); ok {
			return s.on
		}
	}
	return 0
}

// draw paints one frame of the world.
func draw(c *canvas, v *view, w *world) {
	field := float64(v.w - v.wallX)
	c.dark0 = float64(v.wallX) + 0.3*field
	c.dark1 = float64(v.w) + 2
	c.floor = 0.04
	c.deep0, c.deep1 = float64(v.ground)+1, float64(v.h)
	c.sky, c.skyAmb = v.horizon, 0.62
	c.fadeL = float64(iclamp(v.tx-v.half, 2, 5))
	if !c.k.dark {
		// A dusk, not a night: the land keeps its colour far out, and only the last of it
		// goes into the paper.
		c.dark0 = float64(v.wallX) + 0.55*field
		c.floor = 0.3
	}
	if v.farX >= 0 {
		// The far lamp holds the dark back a little out there.
		c.dark1 += 0.1 * field
	}
	drawSky(c, v, w)
	drawGround(c, v, w)
	drawProps(c, v, w)
	drawBodies(c, v, w)
	drawWall(c, v, w)
	drawLamp(c, v, w)
	for _, s := range w.slots {
		if s.on > 0 {
			s.a.draw(c, v, w, s.on)
		}
	}
	drawTurret(c, v, w)
	drawTracers(c, v, w)
	drawParts(c, v, w)
	drawFlares(c, v, w)
}

// moon is where the moon stands and its radius, for a view.
func (v *view) moon() (mx, my, r float64) {
	r = 1.6
	switch {
	case v.h >= 100:
		r = 4.2
	case v.h >= 76:
		r = 3.3
	case v.h >= 50:
		r = 2.4
	}
	mx = math.Round(float64(v.w)*0.8) + 0.5
	my = math.Max(r+1.5, math.Round(float64(v.horizon)*0.18)) + 0.5
	if r < 2 {
		mx, my = math.Floor(mx), math.Floor(my)
	}
	return mx, my, r
}

// drawSky lays the sky behind everything. On a dark terminal the sky is the terminal: no
// glow, only the moon, stars that twinkle slowly and a low treeline that sinks into the dark
// at either end. On a light one, a dusk: a lilac wash high up and a warm band on the horizon,
// both soft at every edge.
func drawSky(c *canvas, v *view, w *world) {
	k := c.k
	hz := float64(v.horizon)
	if !k.dark {
		glowH := math.Max(6, hz*0.45)
		// Ellipses inside the pane, so no side of either meets its edge.
		cx, rx := 0.52*float64(v.w), 0.48*float64(v.w)
		glow := func(col rgb, ry, peak float64) {
			for y := max(0, int(hz-ry)); y <= v.horizon; y++ {
				dy := (hz - float64(y)) / ry
				for x := 0; x < v.w; x++ {
					dx := (float64(x) - cx) / rx
					if f := 1 - dx*dx - dy*dy; f > 0 {
						if a, ok := c.thin(x, y, f*2); ok {
							c.backdrop(x, y, col, peak*f*f*a)
						}
					}
				}
			}
		}
		glow(hexRGB("#c4b4d4"), glowH*2.2, 0.45)
		glow(k.horizon, glowH, 0.8)
	}

	mx, my, r := v.moon()
	for y := int(my - r - 1); y <= int(my+r+1); y++ {
		for x := int(mx - r - 1); x <= int(mx+r+1); x++ {
			fx, fy := float64(x), float64(y)
			if math.Hypot(fx-mx, fy-my) > r+0.25 {
				continue
			}
			// Gibbous: the shadow is a disc off to the left, lit by earthshine only.
			lit := math.Hypot(fx-(mx-r*1.25), fy-(my+r*0.15)) > r*1.05
			col := k.moon
			if !lit {
				col = k.moon.mix(k.bg, 0.72)
			} else if r > 2 && hash01(uint64(x*31+y), w.seed) < 0.15 {
				col = k.moon.mix(k.horizon, 0.25)
			}
			c.star(fx, fy, col, 1)
		}
	}

	skyH := hz - 2
	if skyH >= 2 && k.dark {
		n := iclamp(int(float64(v.w)*skyH/70), 3, 80)
		for i := 0; i < n; i++ {
			id := uint64(i) + w.seed*131
			x := hash01(id, 1) * float64(v.w)
			y := math.Pow(hash01(id, 2), 1.5) * skyH
			if math.Hypot(x-mx, y-my) < r+3 {
				continue
			}
			b := 0.18 + 0.5*math.Pow(hash01(id, 3), 2)
			b *= 1 - 0.7*smooth(skyH*0.5, skyH, y)
			// Each star steps its twinkle once a second, each on its own calm step, so the
			// sky changes a star or two at a time.
			sp, ph := 0.35+0.9*hash01(id, 4), 6.283*hash01(id, 5)
			ts := math.Floor(w.calm(calmRate)+hash01(id, 6)) - hash01(id, 6)
			tw := 0.5 + 0.5*math.Sin(ts*sp+ph)
			a := b * (0.45 + 0.55*tw*tw)
			c.star(x, y, k.star, a)
		}
	}

	if v.small {
		return
	}
	// The treeline: pines with their tips against the sky, a gap here and there with the
	// posts and sagging wire of a ruined fence, thinning into the dark at the right.
	top := make([]float64, v.w)
	for x := range top {
		top[x] = hz + 1
	}
	wire := make([]bool, v.w)
	for x := -3; x < v.w+3; x++ {
		id := uint64(x + 8)
		if noise(w.seed+25, float64(x)*0.11, 3.5) < 0.32 {
			if x >= 0 && x < v.w {
				switch {
				case x%4 == 0:
					top[x] = math.Min(top[x], hz-2)
				case hash01(id, w.seed+26) < 0.7:
					wire[x] = true
				}
			}
			continue
		}
		if hash01(id, w.seed+27) > 0.42 {
			continue
		}
		th := 2 + math.Floor(hash01(id, w.seed+28)*3)
		if v.h >= 76 {
			th += math.Floor(hash01(id, w.seed+29) * 3)
		}
		for dx := -3; dx <= 3; dx++ {
			xx := x + dx
			if xx < 0 || xx >= v.w {
				continue
			}
			t := hz - th + math.Abs(float64(dx))*1.4
			top[xx] = math.Min(top[xx], t)
		}
	}
	for x := range top {
		f := 1 - 0.8*smooth(0.55*float64(v.w), float64(v.w), float64(x))
		if a, ok := c.thin(x, v.horizon-1, f); wire[x] && ok {
			c.backdrop(x, v.horizon-1, k.tree, 0.6*a)
		}
		for y := int(math.Ceil(top[x])); y <= v.horizon; y++ {
			if a, ok := c.thin(x, y, f); ok {
				c.backdrop(x, y, k.tree, a)
			}
		}
	}
}

// drawGround lays the dry olive ground: patches of lit and damp earth a few pixels across,
// bare dirt, stones, and tufts of grass whose heads lean a pixel one way or the other in the
// night air. It runs the whole
// width and down to the bottom row: the night and the earth take it, not an edge.
func drawGround(c *canvas, v *view, w *world) {
	k := c.k
	for y := v.horizon + 1; y < v.h; y++ {
		depth := float64(y - v.ground)
		for x := 0; x < v.w; x++ {
			fx, fy := float64(x), float64(y)
			n := noise(w.seed+31, fx*0.2, fy*0.45)*0.7 + noise(w.seed+37, fx*0.6, fy*1.1)*0.3
			h := hash01(uint64(x*977+y*131), w.seed)
			col := k.ground.mix(k.groundLt, smooth(0.5, 0.75, n)*0.7)
			col = col.mix(k.groundDk, smooth(0.4, 0.2, n)*0.6)
			if noise(w.seed+33, fx*0.18, fy*0.5) > 0.72 {
				col = col.mix(k.dirt, 0.6)
			}
			switch {
			case h > 0.985:
				col = k.stone
			case h > 0.93:
				col = col.mix(k.grass, 0.5)
			}
			if depth < 0 {
				// The far land between the horizon and the field, darker.
				col = col.mix(k.groundDk, 0.5)
			} else {
				col = col.mix(k.groundDk, 0.35*smooth(1, 5, depth))
			}
			c.paint(x, y, col, 1)
		}
	}
	// Grass tufts on the field's edge and a few in the band: a stem and a head that leans
	// with the wind, now on one pixel, now on the next.
	tc := w.calm(calmRate)
	n := max(v.w/3, 1)
	span := float64(v.w-v.wallX) / float64(n)
	for i := 0; i < n; i++ {
		id := uint64(i)*7919 + w.seed
		x := math.Floor(float64(v.wallX) + 1 + (float64(i)+0.15+0.7*hash01(id, 41))*span)
		y := float64(v.ground)
		if hash01(id, 42) < 0.45 {
			y += math.Floor(hash01(id, 43) * math.Min(3, float64(v.h-v.ground-1)))
		}
		col := k.grass.mix(k.grassLt, hash01(id, 44))
		sway := 0.0
		if math.Sin(tc*0.9+x*0.31+math.Sin(tc*0.37+x)*0.8) > 0 {
			sway = 1
		}
		c.paintf(x, y-1, col, 1)
		tall := hash01(id, 45) < 0.5
		if tall {
			c.paintf(x, y-2, col.mix(k.grassLt, 0.3), 1-sway)
			c.paintf(x+1, y-2, col.mix(k.grassLt, 0.3), sway)
		} else {
			c.paintf(x+1, y-1, col, sway*0.8)
		}
	}
}

// drawProps lays what a wide field has room for: a burnt-out car out past the pool, and far
// off a second lamp post, its bulb weak and stuttering, a small pool under it.
func drawProps(c *canvas, v *view, w *world) {
	k := c.k
	if x0 := v.wreck; x0 >= 0 {
		// A sedan on its side-skirts, roof caved, the wheels gone: rust and soot, a pale
		// line where the moon catches the roof.
		body := []string{
			"...rrrrr....",
			"..rgg.grr...",
			".rrrrrrrrrr.",
			"drrrsrrrrrrd",
			".dd.....dd..",
		}
		base := v.ground
		for j, row := range body {
			y := base - (len(body) - 1 - j)
			for i := 0; i < len(row); i++ {
				var col rgb
				switch row[i] {
				case 'r':
					col = k.rust.mix(k.groundDk, 0.25*hash01(uint64(i*7+j), w.seed+71))
					if j == 0 || row[i] == 'r' && j > 0 && body[j-1][i] == '.' {
						col = k.rust.mix(k.metalLit, 0.35)
					}
				case 'g':
					col = k.leg
				case 's':
					col = k.groundDk
				case 'd':
					col = k.leg.mix(k.groundDk, 0.5)
				default:
					continue
				}
				c.paint(x0+i, y, col, 1)
			}
		}
	}
	if x := v.farX; x >= 0 {
		top := v.wallTop + 2
		for y := top; y < v.ground; y++ {
			c.paint(x, y, k.metal, 1)
		}
		c.paint(x+1, top, k.metal, 1)
		c.paint(x+2, top, k.metal, 0.8)
		// A failing bulb: a weak glow, now and then dark for a moment.
		on := 0.6
		if hash01(uint64(w.calm(4)*4), w.seed+73) < 0.05 {
			on = 0.12
		}
		c.glow(x+2, top+1, k.lamp, on)
		c.addLight(light{x: float64(x + 2), y: float64(top + 1), r: 7, k: 0.45 * on, col: k.lampLight, air: 0.2 * on, airR: 2})
		c.addLight(light{x: float64(x + 2), y: float64(v.ground), r: 6, ry: 2.2, k: 0.55 * on, col: k.lampLight})
	}
}

// drawWall lays the base wall in worn brick: bricks four pixels long in running bond, each a
// shade off its neighbours, dark stains running down, the top course capped, a merlon by the
// turret. Left of it the wall is broken, stepping down into rubble and the dark, so the base
// has no corner.
func drawWall(c *canvas, v *view, w *world) {
	k := c.k
	wallH := max(v.ground-v.wallTop, 1)
	xr := v.tx - v.half - 1
	for x := 0; x <= v.wallX; x++ {
		top := v.wallTop
		if x < xr {
			top += int(float64(xr-x)*1.1 + 2*hash01(uint64(x), w.seed+4))
		}
		for y := top; y < v.ground; y++ {
			course := y - v.wallTop
			off := x + 2*(course%2)
			h := hash01(uint64(off/4*53+course*7), w.seed+3)
			col := k.brick.mix(k.brickLit, 0.5*h)
			if off%4 == 0 || course%3 == 2 && x%2 == 0 {
				col = col.mix(k.groundDk, 0.4)
			}
			// Stains: streaks under a few merlons, darker toward the foot.
			if hash01(uint64(x), w.seed+7) < 0.2 {
				col = col.mix(k.groundDk, 0.25*float64(course)/float64(wallH))
			}
			col = col.mix(k.groundDk, 0.3*float64(course)/float64(wallH))
			switch {
			case y == top:
				col = k.stone.mix(k.brick, 0.35)
			case x == v.wallX:
				col = col.mix(k.brickLit, 0.4)
			}
			c.paint(x, y, col, 1)
		}
	}
	// A merlon left standing by the sandbags.
	c.paint(xr, v.wallTop-1, k.brick.mix(k.brickLit, 0.6), 1)
	c.paint(xr, v.wallTop-2, k.brickLit.mix(k.stone, 0.3), 1)
	// Rubble at the broken end.
	for i := 0; i < 5; i++ {
		x := int(hash01(uint64(i), w.seed+8) * float64(xr-2))
		c.paint(x, v.ground-1, k.brick.mix(k.groundDk, 0.3*hash01(uint64(i), w.seed+9)), 1)
	}
}

// drawTracers lays each round as a hot head with a short orange tail, along its flight from
// the muzzle to where it is going. It gives no light: a light that moves with it would
// redraw every cell it passes, frame by frame, for a glint nobody sees.
func drawTracers(c *canvas, v *view, w *world) {
	k := c.k
	for _, tr := range w.tracers {
		a := v.angle(tr.fromD, tr.fromX, tr.fromE)
		sx, sy := v.muzzle(a)
		ex, ey := v.at(tr.toD, tr.toX, tr.toE)
		u := clamp01(tr.age / tr.dur)
		hx, hy := sx+(ex-sx)*u, sy+(ey-sy)*u
		dx, dy := ex-sx, ey-sy
		l := math.Hypot(dx, dy)
		if l < 0.01 {
			continue
		}
		dx, dy = dx/l, dy/l
		fade := 1.0
		if !tr.hit && u > 0.6 {
			fade = 1 - (u-0.6)/0.4
		}
		travelled := l * u
		for i, al := range [4]float64{1, 0.8, 0.45, 0.2} {
			if float64(i) > travelled {
				break
			}
			col := k.tail
			if i == 0 {
				col = k.tracer
			}
			c.glowf(hx-dx*float64(i), hy-dy*float64(i), col, al*fade)
		}
	}
}

// drawParts lays sparks, blood, casings and dust.
func drawParts(c *canvas, v *view, w *world) {
	k := c.k
	sparks := 0
	for _, p := range w.parts {
		u := p.age / p.life
		var x, y float64
		switch p.anchor {
		case anMuzzle:
			x, y = v.px-1+p.x, v.py-p.y
			if p.y < 0 {
				// Down to casingFloor is down to the sandbags, however high the pivot is.
				y = v.py + p.y/casingFloor*(float64(v.wallTop-4)-v.py)
			}
		case anWall:
			x, y = float64(v.wallX)+1+p.x, float64(v.ground)-1-p.y
		default:
			x, y = v.at(p.d, p.x, p.y)
		}
		switch p.kind {
		case pSpark:
			c.glowf(x, y, k.tracer.mix(k.tail, u), 1-u)
			if sparks < 6 {
				c.addLight(light{x: x, y: y, r: 2.5, k: 0.5 * (1 - u), col: k.flash})
				sparks++
			}
		case pEmber:
			c.glowf(x, y, k.tail.mix(k.red, u), (1-u)*0.9)
		case pCasing:
			// Brass catches the light as it tumbles, then lies dull.
			col := k.brass
			if !p.still && int(p.age*24)%2 == 0 {
				c.glowf(x, y, k.brass.mix(k.hot, 0.3), 0.6*(1-u))
			}
			c.paintf(x, y, col, 1-u*u)
		case pDust:
			c.paintf(x, y, roleColor(k, p.role, p.variant), 1-u*u)
		}
	}
}

// roleColor is a sprite letter's colour for a creep of a variant.
func roleColor(k *ink, role, variant uint8) rgb {
	switch role {
	case roleHead:
		return k.skin.mix(k.band, 0.15*float64(variant%2))
	case roleSkin, roleEye:
		return k.skin.mix(k.groundDk, 0.25)
	case roleCloth:
		return k.shirts[variant%4]
	case roleHair:
		return k.hair
	case roleBlood:
		return k.red
	case roleVest:
		return k.hivis
	case roleBand:
		return k.band
	case roleHat:
		return k.hat
	case roleShirt2:
		return k.shirts[2]
	case roleGround:
		return k.groundLt
	case roleBrick:
		return k.brickLit
	}
	return k.leg
}

// drawFlares lays each flare: a rising spark with a trail, then a flickering star under a
// chute that lights the whole night warmly.
func drawFlares(c *canvas, v *view, w *world) {
	k := c.k
	for i, f := range w.flares {
		age := w.t - f.t0
		fx, fy := f.at(age)
		x := fx * float64(v.w)
		y := float64(v.ground) - fy*float64(v.ground-1)
		if age < flareRise {
			px, py := f.at(math.Max(0, age-0.06))
			qx, qy := f.at(math.Max(0, age-0.12))
			c.glowf(x, y, k.hot, 1)
			c.glowf(px*float64(v.w), float64(v.ground)-py*float64(v.ground-1), k.warm, 0.6)
			c.glowf(qx*float64(v.w), float64(v.ground)-qy*float64(v.ground-1), k.warm, 0.25)
			c.addLight(light{x: x, y: y, r: 6, k: 0.5, col: k.warm})
			continue
		}
		L := f.light(age)
		fl := 0.88 + 0.12*hash01(uint64(w.ticks/2)+uint64(i)*977, w.seed+9)
		L *= fl
		c.glowf(x, y, k.hot.mix(k.warm, 0.2), math.Min(1, 0.4+L))
		for _, o := range [4][2]float64{{1, 0}, {-1, 0}, {0, 1}, {0, -1}} {
			c.glowf(x+o[0], y+o[1], k.warm, 0.65*L)
		}
		// The chute, a shade over it.
		c.glowf(x, y-2, k.band, 0.3*math.Min(1, L+0.3))
		big := math.Max(float64(v.w), float64(v.h)) * 1.3
		c.addLight(light{x: x, y: y, r: big, k: 0.75 * L, col: k.warm, air: 0.4 * L, airR: 8})
		c.lift = math.Max(c.lift, 0.3*L)
	}
}
