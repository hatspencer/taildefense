package scene

import "math"

// radio is ModeRadio's actor, up while the player is on the join screen and td scans the
// tailnet for games: the game's radio mast, a red-and-white lattice on its guys with its hut
// at the foot, stands beside the wall and transmits. A soft pair of arcs leaves the antenna
// every two seconds and fades as it crosses the sky. A Ping sends a bright ring at once, and
// a moment later one or two faint answers come in out of the dark to the mast.
type radio struct {
	// seen is the last pingT this actor has answered.
	seen float64
	// answers are the replies coming in to the last ping.
	answers []answer
}

// answer is one reply on its way in from the dark: it leaves the right edge at t0 at height
// y0 (a fraction of the sky between the antenna and the ground) and reaches the antenna after
// dur seconds, bowing up or down by bow on the way.
type answer struct {
	t0, dur, y0, bow float64
}

const (
	// radioBeat is the time between two of the calm arcs, radioLife how long one travels.
	radioBeat = 2.0
	radioLife = 3.8
	// pingLife is how long a Ping's ring travels; answerFlash how long an answer's arrival
	// shows at the antenna.
	pingLife    = 2.0
	answerFlash = 0.7
)

func (a *radio) idle(*world) bool { return len(a.answers) == 0 }

// busy is a Ping's ring and its answers: the calm arcs go on the calm steps.
func (a *radio) busy(w *world, _ float64) bool {
	return len(a.answers) > 0 || w.t-w.pingT < pingLife
}

func (a *radio) caption(*world) string { return "the radio mast" }

func (a *radio) step(w *world, on float64) {
	if w.pingT > a.seen {
		a.seen = w.pingT
		// A ping heard late, when the mode came up long after, gets no answer.
		if on > 0 && w.t-w.pingT < 0.5 {
			n := 1
			if w.rng.f() < 0.6 {
				n = 2
			}
			at := w.pingT + w.rng.rangef(0.7, 1.0)
			for i := 0; i < n; i++ {
				a.answers = append(a.answers, answer{
					t0: at, dur: w.rng.rangef(1.7, 2.4),
					y0: w.rng.rangef(0.05, 0.6), bow: w.rng.rangef(-0.12, 0.12),
				})
				at += w.rng.rangef(0.5, 1.1)
			}
		}
	}
	out := a.answers[:0]
	for _, b := range a.answers {
		if w.t < b.t0+b.dur+answerFlash {
			out = append(out, b)
		}
	}
	a.answers = out
	if on > 0.5 {
		// The turret has nothing to shoot: it looks out into the dark, turning slowly.
		w.tur.goal = aim{d: 0.88 + 0.08*math.Sin(w.t*0.11), e: 7 + 3*math.Sin(w.t*0.07+1)}
	}
}

// radioInk is the radio's own colours: a rusted red-and-white lattice, a concrete hut, a warm
// lamp in its window, a red aviation light and a pale green signal. On a light terminal the
// lights go deep, where pale ones would vanish into the paper.
type radioInk struct {
	red, white, brace, wire    rgb
	hut, hutLit, roof, door    rgb
	lamp, beacon, beaconOff    rgb
	signal, pingCol, answerCol rgb
}

func newRadioInk(k *ink) radioInk {
	// The lattice and the hut are materials in their day colours, tinted toward the theme as
	// the rest of the picture is: the night darkens them and the lights show them.
	t := func(hex string) rgb { return k.tint(hex, 0.1) }
	r := radioInk{
		red:       k.rust.mix(t("#b0402a"), 0.6),
		white:     t("#d8d0be"),
		brace:     k.metal.mix(k.rust, 0.3),
		wire:      k.metal,
		hut:       t("#6e685e"),
		hutLit:    t("#8a8478"),
		roof:      k.stone,
		door:      k.leg,
		lamp:      hexRGB("#f4b45e"),
		beacon:    hexRGB("#ff4a36"),
		beaconOff: hexRGB("#5a2a22"),
		signal:    hexRGB("#8fd9a0"),
		pingCol:   hexRGB("#d4ffd8"),
		answerCol: hexRGB("#f2d08a"),
	}
	if !k.dark {
		r.lamp = hexRGB("#c87a1c")
		r.beacon = hexRGB("#d0281a")
		r.beaconOff = hexRGB("#8a5a50")
		r.signal = hexRGB("#2f8a52")
		r.pingCol = hexRGB("#1e6e3e")
		r.answerCol = hexRGB("#b07414")
	}
	return r
}

// mast is where the radio stands for one pane size, in pixels.
type mast struct {
	x            float64 // the middle of the lattice
	base, top    int     // its foot (the row above the ground) and its top row
	hw           float64 // half its width at the foot
	ax, ay       float64 // the antenna's tip: the light and where the signal leaves
	hut0, hut1   int     // the hut's walls, left and right
	hutTop       int     // the hut's roof
	small, large bool
}

func (a *radio) lay(v *view) (m mast, ok bool) {
	if v.ground < 8 || v.w < 10 {
		return m, false
	}
	field := float64(v.w - v.wallX)
	// Clear of the lamp post in front of the wall.
	x := float64(v.wallX) + math.Max(9, math.Round(field*0.3))
	if x > float64(v.w-3) {
		x = float64(v.w - 3)
	}
	m.x = x
	m.base = v.ground - 1
	sky := float64(v.ground)
	H := int(math.Round(sky * 0.64))
	m.top = m.base - H
	// Not into the moon: where the two are close, the mast stops well under it.
	if mx, my, r := v.moon(); math.Abs(mx-x) < r+7 {
		if low := int(my+r) + 6; m.top < low {
			m.top = min(low, m.base-8)
			H = m.base - m.top
		}
	}
	m.small = H < 16
	m.large = H >= 36
	m.hw = math.Max(0, math.Min(4, math.Round(float64(H)*0.075)))
	whip := 2
	if m.large {
		whip = 3
	}
	m.ax, m.ay = x, float64(m.top-whip)
	hutW := iclamp(int(math.Round(float64(H)*0.17)), 3, 10)
	hutH := iclamp(int(math.Round(float64(hutW)*0.6)), 2, 6)
	m.hut0 = int(x+m.hw) + 2
	m.hut1 = min(m.hut0+hutW-1, v.w-2)
	if m.hut1-m.hut0 < 3 {
		// No room on the right: the hut stands on the mast's other side.
		m.hut1 = int(x-m.hw) - 2
		m.hut0 = max(m.hut1-hutW+1, v.wallX+5)
	}
	m.hutTop = m.base - hutH
	return m, true
}

// half is the lattice's half width at row y.
func (m *mast) half(y float64) float64 {
	f := clamp01((y - float64(m.top)) / float64(m.base-m.top))
	return m.hw * f
}

func (a *radio) draw(c *canvas, v *view, w *world, on float64) {
	m, ok := a.lay(v)
	if !ok || on <= 0 {
		return
	}
	k := newRadioInk(c.k)
	a.drawWires(c, v, &m, &k, on)
	a.drawMast(c, &m, &k, on)
	a.drawHut(c, &m, &k, w, on)
	a.drawBeacon(c, &m, &k, w, on)
	a.drawSignal(c, v, &m, &k, w, on)
	a.drawAnswers(c, v, &m, &k, w, on)
}

// line paints a line of material pixels, each pixel once.
func line(c *canvas, x0, y0, x1, y1 float64, col rgb, a float64, skip func(x, y int) bool) {
	n := int(math.Ceil(math.Max(math.Abs(x1-x0), math.Abs(y1-y0)))) * 2
	px, py := math.MinInt, math.MinInt
	for i := 0; i <= n; i++ {
		u := 0.0
		if n > 0 {
			u = float64(i) / float64(n)
		}
		x := int(math.Floor(x0 + (x1-x0)*u + 0.5))
		y := int(math.Floor(y0 + (y1-y0)*u + 0.5))
		if x == px && y == py {
			continue
		}
		px, py = x, y
		if skip != nil && skip(x, y) {
			continue
		}
		c.paint(x, y, col, a)
	}
}

// drawWires lays the guys: thin and faint, from two points up the mast to anchors in the
// ground either side, not over the wall.
func (a *radio) drawWires(c *canvas, v *view, m *mast, k *radioInk, on float64) {
	if m.base-m.top < 24 {
		return
	}
	H := float64(m.base - m.top)
	levels := []float64{0.3, 0.62}
	if !m.large {
		levels = levels[1:]
	}
	skip := func(x, y int) bool { return x <= v.wallX && y >= v.wallTop-2 }
	reach := math.Round(H * 0.4)
	for _, at := range levels {
		y := float64(m.top) + H*at
		hw := m.half(y)
		line(c, m.x-hw, y, m.x-reach, float64(m.base), k.wire, 0.2*on, skip)
		line(c, m.x+hw, y, m.x+reach, float64(m.base), k.wire, 0.2*on, skip)
	}
}

// drawMast lays the lattice in red and white bands: two legs that taper to the top, struts
// across and a zigzag of braces between them where there is room, and the whip above.
func (a *radio) drawMast(c *canvas, m *mast, k *radioInk, on float64) {
	H := float64(m.base - m.top)
	bands := 7.0
	if m.small {
		bands = 5
	}
	band := func(y int) rgb {
		f := clamp01((float64(y) - float64(m.top)) / (H + 1))
		if int(f*bands)%2 == 0 {
			return k.red
		}
		return k.white
	}
	for y := m.top; y <= m.base; y++ {
		hw := m.half(float64(y))
		l := int(math.Floor(m.x - hw + 0.5))
		r := int(math.Floor(m.x + hw + 0.5))
		col := band(y)
		c.paint(l, y, col, on)
		// The leg toward the moon catches a little more of it.
		c.paint(r, y, col.mix(k.white, 0.25), on)
	}
	// Struts and braces, section by section from the foot up: each section about as tall as
	// the lattice is wide there.
	y0 := float64(m.base)
	dir := 1.0
	for y0 > float64(m.top)+2 {
		w0 := 2 * m.half(y0)
		if w0 < 2 {
			break
		}
		y1 := y0 - math.Max(3, math.Round(w0*1.1))
		if y1 < float64(m.top) {
			y1 = float64(m.top)
		}
		hw0, hw1 := m.half(y0), m.half(y1)
		col := band(int(y1)).mix(k.brace, 0.55)
		line(c, m.x-hw0, y1, m.x+hw0, y1, col, 0.9*on, nil)
		line(c, m.x-dir*hw0, y0, m.x+dir*hw1, y1, col, 0.8*on, nil)
		dir = -dir
		y0 = y1
	}
	// The whip.
	for y := int(m.ay) + 1; y < m.top; y++ {
		c.paint(int(math.Floor(m.x+0.5)), y, k.white.mix(k.brace, 0.4), on)
	}
	// A cross-arm near the top on a big pane, the radio's dipoles.
	if m.large {
		y := m.top + 2
		for dx := -2; dx <= 2; dx++ {
			c.paint(int(math.Floor(m.x+0.5))+dx, y, k.white.mix(k.brace, 0.3), on)
		}
		c.paint(int(math.Floor(m.x+0.5))-2, y+1, k.brace, on)
		c.paint(int(math.Floor(m.x+0.5))+2, y+1, k.brace, on)
	}
}

// drawHut lays the hut at the mast's foot: concrete, a flat roof slab that catches the moon, a
// door, and a window with a lamp lit inside, which flares a little when an answer comes in.
func (a *radio) drawHut(c *canvas, m *mast, k *radioInk, w *world, on float64) {
	if m.hut1-m.hut0 < 2 {
		return
	}
	for y := m.hutTop; y <= m.base; y++ {
		for x := m.hut0; x <= m.hut1; x++ {
			col := k.hut
			if x == m.hut0 {
				col = k.hut.mix(k.door, 0.3)
			}
			c.paint(x, y, col, on)
		}
	}
	for x := m.hut0 - 1; x <= m.hut1+1; x++ {
		c.paint(x, m.hutTop-1, k.roof, on)
	}
	hh := m.base - m.hutTop + 1
	// The door at the right end, two thirds of the wall high.
	if m.hut1-m.hut0 >= 4 {
		for y := m.base - max(1, hh*2/3) + 1; y <= m.base; y++ {
			c.paint(m.hut1-1, y, k.door, on)
		}
	}
	// The window: one pixel on a small hut, two wide on a bigger one.
	wy := m.hutTop + max(0, (hh-2)/2)
	wx := m.hut0 + 1
	ww := 1
	if m.hut1-m.hut0 >= 6 {
		ww = 2
		wx = m.hut0 + 2
	}
	warm := 0.0
	for _, b := range a.answers {
		if t := w.t - (b.t0 + b.dur); t >= 0 && t < answerFlash {
			warm = math.Max(warm, 1-t/answerFlash)
		}
	}
	// A lamp, not a bulb: a slow, slight breathing.
	tq := w.calm(2)
	lit := 0.82 + 0.08*math.Sin(tq*1.3) + 0.04*math.Sin(tq*3.1+2) + 0.25*warm
	for dx := 0; dx < ww; dx++ {
		c.glow(wx+dx, wy, k.lamp, math.Min(1, lit)*on)
	}
	cx := float64(wx) + float64(ww-1)/2
	// The window is a real light: it shows the hut's wall about it and throws a small pool
	// on the ground in front.
	c.addLight(light{x: cx, y: float64(wy), r: float64(m.hut1-m.hut0) + 4, k: (0.55 + 0.3*warm) * on * lit, col: k.lamp, air: 0.25 * on * lit, airR: 2.2})
	c.addLight(light{x: cx + 1, y: float64(m.base) + 1, r: float64(m.hut1-m.hut0) + 3, ry: 2, k: 0.5 * on * lit, col: k.lamp})
}

// beacon is the aviation light's brightness at t: on for most of a second every 2.6 s, with
// an eased rise and a slower fall.
func beacon(t float64) float64 {
	p := math.Mod(t, 2.6) / 2.6
	return smooth(0, 0.07, p) * (1 - smooth(0.24, 0.42, p))
}

// drawBeacon lays the red light at the top, and one halfway up on a big pane, both blinking
// together as a mast's lights do.
func (a *radio) drawBeacon(c *canvas, m *mast, k *radioInk, w *world, on float64) {
	b := beacon(w.calm(calmRate))
	lamps := [][2]float64{{m.ax, m.ay}}
	if m.large {
		y := math.Round(float64(m.top) + float64(m.base-m.top)*0.5)
		lamps = append(lamps, [2]float64{m.x + math.Floor(m.half(y)+0.5) + 1, y})
	}
	for i, p := range lamps {
		s := 1.0
		if i > 0 {
			s = 0.6
		}
		c.paintf(p[0], p[1], k.beaconOff, on)
		c.glowf(p[0], p[1], k.beacon, b*on*s)
		c.addLight(light{x: p[0], y: p[1], r: 7 * s, k: 0.55 * b * on * s, col: k.beacon, air: 0.5 * b * on * s, airR: 3.2 * s})
	}
}

// drawSignal lays what the mast sends: the calm arcs, and a Ping's wider, brighter pair with a
// flash at the antenna.
func (a *radio) drawSignal(c *canvas, v *view, m *mast, k *radioInk, w *world, on float64) {
	cx, cy := m.ax, m.ay
	reach := math.Hypot(float64(v.w), float64(v.ground)) * 0.95
	// The calm arcs, one every radioBeat, from the time alone.
	tc := w.calm(calmRate)
	last := math.Floor(tc/radioBeat) * radioBeat
	for born := last; tc-born < radioLife; born -= radioBeat {
		u := (tc - born) / radioLife
		// Steady, as radio goes, and soft: brightest near the mast, gone at the far side.
		r := 2 + reach*u
		al := 0.6 * math.Pow(1-u, 1.5) * smooth(0, 0.08, u)
		ring(c, v, cx, cy, r, 0.9+1.0*u, k.signal, al*on, 0.85)
	}
	if age := w.t - w.pingT; age >= 0 && age < pingLife {
		u := age / pingLife
		r := 1 + reach*1.15*(1-(1-u)*(1-u))
		al := 1.0 * math.Pow(1-u, 1.2)
		ring(c, v, cx, cy, r, 1.1+0.8*u, k.pingCol, al*on, 1.25)
		if age < 0.35 {
			f := 1 - age/0.35
			c.glowf(cx, cy, k.pingCol, f*on)
			c.addLight(light{x: cx, y: cy, r: 12, k: 0.6 * f * on, col: k.signal, air: 0.5 * f * on, airR: 4})
		}
	}
}

// ring lays a ring of radius r about (cx, cy), soft over thick pixels, in the sky only. With a
// span (radians) it is two arcs about the level, left and right, as a radio's waves are drawn,
// the left a little fainter as it runs back over the wall; with none it is whole.
func ring(c *canvas, v *view, cx, cy, r, thick float64, col rgb, al, span float64) {
	if al < 0.01 {
		return
	}
	y0 := max(0, int(cy-r-thick-1))
	y1 := min(v.ground-1, int(cy+r+thick+1))
	x0 := max(0, int(cx-r-thick-1))
	x1 := min(v.w-1, int(cx+r+thick+1))
	for y := y0; y <= y1; y++ {
		dy := float64(y) - cy
		for x := x0; x <= x1; x++ {
			dx := float64(x) - cx
			d := math.Hypot(dx, dy)
			off := math.Abs(d - r)
			if off >= thick {
				continue
			}
			// Fading out toward the pane's top, so an arc is never cut off by it.
			f := (1 - smooth(0, thick, off)) * smooth(0, 7, float64(y))
			if span > 0 {
				th := math.Abs(math.Atan2(dy, dx))
				side := 1.0
				if th > math.Pi/2 {
					th = math.Pi - th
					side = 0.7
				}
				f *= side * (1 - smooth(span*0.4, span, th))
			}
			if f > 0.01 {
				c.glow(x, y, col, al*f)
			}
		}
	}
}

// drawAnswers lays the replies: a faint point with a short tail coming in out of the dark,
// bowing gently, and on arrival a small ring at the antenna.
func (a *radio) drawAnswers(c *canvas, v *view, m *mast, k *radioInk, w *world, on float64) {
	for _, b := range a.answers {
		age := w.t - b.t0
		if age < 0 {
			continue
		}
		sx := float64(v.w) + 1
		sy := m.ay + b.y0*(float64(v.ground)-m.ay)
		span := float64(m.base - m.top)
		at := func(u float64) (float64, float64) {
			e := smooth(0, 1, u)
			x := sx + (m.ax-sx)*e
			y := sy + (m.ay-sy)*e - b.bow*span*math.Sin(math.Pi*e)
			return x, y
		}
		if u := age / b.dur; u < 1 {
			fade := smooth(0, 0.35, u) * (1 - 0.4*smooth(0.85, 1, u))
			for i, tail := range [4]float64{1, 0.55, 0.3, 0.14} {
				x, y := at(math.Max(0, u-0.022*float64(i)))
				c.glowf(x, y, k.answerCol, 0.9*tail*fade*on)
			}
			x, y := at(u)
			c.addLight(light{x: x, y: y, r: 3, k: 0.2 * fade * on, col: k.answerCol})
			continue
		}
		t := (age - b.dur) / answerFlash
		if t < 1 {
			ring(c, v, m.ax, m.ay, 1+4.5*(1-(1-t)*(1-t)), 1, k.answerCol, 0.7*(1-t)*on, 0)
			c.glowf(m.ax, m.ay, k.answerCol, (1-t)*on)
		}
	}
}
