package scene

import "math"

// air is the sky's rare events, in every mode: a Huey that crosses now and then with its
// searchlight down on the ground, a shooting star, and a spell of weather (light rain, or a
// bank of weather fog low over the ground). Most of the time the sky is just the sky.
//
// It draws from its own rng stream, seeded from the world's seed, so the other actors' draws
// are the same with it as without it.
type air struct {
	rng     rng
	started bool

	// The Huey: a pass runs from hueyT0 for hueyDur seconds, from the left when hueyDir is
	// 1 and from the right when it is -1. nextHuey is when the next one is due.
	huey             bool
	hueyT0, hueyDur  float64
	hueyDir          float64
	hueyAlt, hueyPh  float64
	nextHuey         float64
	starT0, nextStar float64
	starX, starY     float64
	starDir          float64
	star             bool

	// Weather: one kind at a time, a spell from wxT0 for wxDur seconds, eased in and out.
	wx          int
	wxT0, wxDur float64
	nextWx      float64
}

const (
	wxNone = iota
	wxRain
	wxFog
)

const (
	// hueyGap is the seconds between one pass's start and the next one's.
	hueyGap0, hueyGap1 = 40.0, 90.0
	// starLife is how long a shooting star is seen.
	starLife = 1.0 / 3
	// wxEase is how long a spell of weather takes to come and to go.
	wxEase = 4.0
)

func (a *air) caption(*world) string { return "" }

func (a *air) idle(w *world) bool { return !a.huey && !a.star && a.wx == wxNone }

// busy is the Huey, a shooting star or rain, on now or due within soon. A bank of weather
// fog drifts on the calm steps.
func (a *air) busy(w *world, soon float64) bool {
	if !a.started {
		return false
	}
	t := w.t + soon
	return a.huey || a.star || a.wx == wxRain || t >= a.nextHuey || t >= a.nextStar ||
		t >= a.nextWx && a.wx == wxNone
}

// begin seeds the actor's own stream and its first events, once.
func (a *air) begin(w *world) {
	if a.started {
		return
	}
	a.started = true
	a.rng = rng{s: w.seed*0x9e3779b97f4a7c15 ^ 0xa17a17}
	a.nextHuey = a.rng.rangef(20, 60)
	a.nextStar = a.rng.rangef(25, 90)
	a.nextWx = a.rng.rangef(45, 200)
}

func (a *air) step(w *world, on float64) {
	a.begin(w)
	t := w.t
	if a.huey && t-a.hueyT0 >= a.hueyDur {
		a.huey = false
	}
	if !a.huey && t >= a.nextHuey {
		a.flyHuey(w, 0)
	}
	if a.star && t-a.starT0 >= starLife {
		a.star = false
	}
	if !a.star && t >= a.nextStar {
		a.shootStar(w)
	}
	if a.wx != wxNone && t-a.wxT0 >= a.wxDur {
		a.wx = wxNone
	}
	if a.wx == wxNone && t >= a.nextWx {
		kind := wxRain
		if a.rng.f() < 0.5 {
			kind = wxFog
		}
		a.weather(w, kind, a.rng.rangef(20, 40))
	}
}

// flyHuey starts a pass now: dir 1 from the left, -1 from the right, 0 for the rng's pick.
// The next one is due hueyGap0 to hueyGap1 seconds after this one started.
func (a *air) flyHuey(w *world, dir float64) {
	a.begin(w)
	if dir == 0 {
		dir = 1
		if a.rng.f() < 0.5 {
			dir = -1
		}
	}
	a.huey, a.hueyT0, a.hueyDir = true, w.t, dir
	a.hueyDur = a.rng.rangef(6, 8)
	a.hueyAlt = a.rng.rangef(0, 1)
	a.hueyPh = a.rng.rangef(0, 2*math.Pi)
	a.nextHuey = w.t + a.rng.rangef(hueyGap0, hueyGap1)
}

// shootStar starts a shooting star now, and sets the next one a minute or two on.
func (a *air) shootStar(w *world) {
	a.begin(w)
	a.star, a.starT0 = true, w.t
	a.starX, a.starY = a.rng.rangef(0.15, 0.85), a.rng.rangef(0.05, 0.45)
	a.starDir = 1
	if a.rng.f() < 0.5 {
		a.starDir = -1
	}
	a.nextStar = w.t + a.rng.rangef(60, 120)
}

// weather starts a spell of a kind now, for dur seconds, and sets the next one a few minutes
// after it ends.
func (a *air) weather(w *world, kind int, dur float64) {
	a.begin(w)
	a.wx, a.wxT0, a.wxDur = kind, w.t, dur
	a.nextWx = w.t + dur + a.rng.rangef(120, 300)
}

// wxAmount is how far the spell of weather is in, 0 to 1.
func (a *air) wxAmount(t float64) float64 {
	if a.wx == wxNone {
		return 0
	}
	u := t - a.wxT0
	return smooth(0, wxEase, u) * (1 - smooth(a.wxDur-wxEase, a.wxDur, u))
}

// The air's own colours. The hull, its glass and its skids are materials in their day
// colours, as the wall is: the moon shows them dimly as a shape against the night and the
// lights reveal them. The lights and the rain are their own. On paper the lights go deep.
type airInk struct {
	hull, hullLit, glass, skid, rotor rgb
	beam, lamp, red, green            rgb
	rain, streak                      rgb
}

func airColours(k *ink) airInk {
	t := func(hex string) rgb { return k.tint(hex, 0.1) }
	a := airInk{
		hull:    t("#56603e"),
		hullLit: t("#8a9466"),
		glass:   t("#7fa6bc"),
		skid:    k.metal,
		rotor:   k.metalLit.mix(k.void, 0.35),
		beam:    hexRGB("#fff0c8"),
		lamp:    hexRGB("#fffbe8"),
		red:     hexRGB("#ff4a3d"),
		green:   hexRGB("#3dff7a"),
		rain:    hexRGB("#b8cce0"),
		streak:  hexRGB("#f4f7ff"),
	}
	if !k.dark {
		a.rotor = k.metal.mix(k.bg, 0.3)
		a.beam = hexRGB("#e0a52c")
		a.lamp = hexRGB("#c98a10")
		a.red = hexRGB("#d0261c")
		a.green = hexRGB("#13a04a")
		a.rain = hexRGB("#4a5d74")
		a.streak = hexRGB("#3a4250")
	}
	return a
}

// The Huey's side, nose to the right: # hull, w glass, s skids, M the rotor's hub on the
// mast, T the tail rotor, L the searchlight, R and G the red and the green light.
var (
	hueySmall = []string{
		"........M....",
		"T......###...",
		"##....#####..",
		".##########ww",
		"R.....######w",
		".......###LG.",
		"........s..s.",
		".....sssssss.",
	}
	hueyBig = []string{
		"............M......",
		"...........###.....",
		"T.........#####....",
		"##.......#######...",
		".##.....#########ww",
		"..###############ww",
		"R........#########w",
		".........########LG",
		"...........s....s..",
		"........ssssssssss.",
	}
)

func (a *air) draw(c *canvas, v *view, w *world, on float64) {
	if on <= 0 {
		return
	}
	ak := airColours(c.k)
	if am := a.wxAmount(w.t); am > 0 {
		switch a.wx {
		case wxRain:
			a.drawRain(c, v, w, ak, am*on)
		case wxFog:
			a.drawFogBank(c, v, w, am*on)
		}
	}
	if a.star {
		a.drawStar(c, v, w, ak, on)
	}
	if a.huey {
		a.drawHuey(c, v, w, ak, on)
	}
}

// airSurface is the top of what a thing falling at column x lands on: the wall's top course
// over the wall, the ground past it.
func airSurface(v *view, x int) int {
	if x <= v.wallX {
		return v.wallTop
	}
	return v.ground
}

// drawHuey lays a pass: the hull, a rotor that flickers between two shapes tick by tick, the
// blinking lights and the searchlight's cone down to the ground, which lights what it falls on.
func (a *air) drawHuey(c *canvas, v *view, w *world, ak airInk, on float64) {
	t := w.t - a.hueyT0
	u := t / a.hueyDur
	tiny := v.w < 30 || v.h < 32
	spr := hueySmall
	if v.w >= 52 && v.h >= 60 {
		spr = hueyBig
	}
	sw, sh := len(spr[0]), len(spr)
	// Across, from beyond one edge to beyond the other; the nose leads.
	margin := float64(sw) + 4
	cx := -margin + u*(float64(v.w)+2*margin)
	if a.hueyDir < 0 {
		cx = float64(v.w) - cx
	}
	// High in the sky, a little up and down as it flies, and under the moon rather than
	// across it, where the sky has the room.
	_, my, mr := v.moon()
	skyTop := math.Max(float64(sh)/2+1, my+mr+float64(sh)/2+2)
	skyLow := math.Max(skyTop, float64(v.wallTop)-float64(sh)/2-8)
	if skyTop > skyLow {
		skyTop = skyLow
	}
	cy := skyTop + (skyLow-skyTop)*(0.1+0.5*a.hueyAlt) + 0.6*math.Sin(t*1.7+a.hueyPh)
	cy = math.Round(cy)
	left := math.Round(cx - float64(sw)/2)
	top := cy - float64(sh)/2
	top = math.Round(top)
	// Fade in and out at the picture's edges, and in time at both ends.
	vis := smooth(-float64(sw)*0.3, 5, cx) * smooth(float64(v.w)+float64(sw)*0.3, float64(v.w)-5, cx)
	vis *= smooth(0, 0.4, t) * smooth(a.hueyDur, a.hueyDur-0.4, t) * on
	if vis <= 0 {
		return
	}
	// px is the pixel for sprite column x, mirrored when the Huey flies to the left.
	px := func(x int) int {
		if a.hueyDir < 0 {
			return int(left) + sw - 1 - x
		}
		return int(left) + x
	}
	var lampX, lampY, hubX, hubY, tailX, tailY, redX, redY, grnX, grnY float64
	for y, row := range spr {
		for x, ch := range row {
			X, Y := px(x), int(top)+y
			switch ch {
			case 'M':
				hubX, hubY = float64(X), float64(Y)
			case 'T':
				tailX, tailY = float64(X), float64(Y)
			case 'L':
				lampX, lampY = float64(X), float64(Y)
			case 'R':
				redX, redY = float64(X), float64(Y)
			case 'G':
				grnX, grnY = float64(X), float64(Y)
			}
			if tiny {
				continue
			}
			var col rgb
			switch ch {
			case '#', 'R', 'G', 'L':
				col = ak.hull
				// The moon catches the top of the hull.
				if y == 0 || spr[y-1][x] == '.' || spr[y-1][x] == 'M' {
					col = ak.hullLit
				}
			case 'w':
				col = ak.glass
			case 's':
				col = ak.skid
			case 'M':
				col = ak.hullLit
			case 'T':
				col = ak.hull
			default:
				continue
			}
			c.paint(X, Y, col, vis)
		}
	}
	if !tiny {
		// The main rotor: a long blur on one tick, a short bright bar and its tips on the next.
		span := float64(sw)*0.55 + 1
		if w.ticks%2 == 0 {
			for d := -span; d <= span; d++ {
				f := 1 - 0.5*math.Abs(d)/span
				c.glowf(hubX+d, hubY-1, ak.rotor, vis*0.75*f)
			}
		} else {
			for d := -span * 0.55; d <= span*0.55; d++ {
				c.glowf(hubX+d, hubY-1, ak.rotor, vis*0.9)
			}
			c.glowf(hubX-span, hubY-1, ak.rotor, vis*0.35)
			c.glowf(hubX+span, hubY-1, ak.rotor, vis*0.35)
		}
		// The tail rotor: up and down on one tick, across on the next.
		if w.ticks%2 == 0 {
			c.glowf(tailX, tailY-1, ak.rotor, vis*0.6)
			c.glowf(tailX, tailY+1, ak.rotor, vis*0.6)
		} else {
			c.glowf(tailX-1, tailY, ak.rotor, vis*0.6)
			c.glowf(tailX+1, tailY, ak.rotor, vis*0.6)
		}
	}
	// The lights: red on the tail and green at the nose, blinking out of step.
	if math.Mod(t+a.hueyPh, 1.0) < 0.22 {
		c.glowf(redX, redY, ak.red, vis)
		c.addLight(light{x: redX, y: redY, r: 3, k: 0.4 * vis, col: ak.red, air: 0.35 * vis, airR: 2})
	}
	if math.Mod(t+a.hueyPh+0.5, 1.0) < 0.22 {
		c.glowf(grnX, grnY, ak.green, vis)
		c.addLight(light{x: grnX, y: grnY, r: 3, k: 0.4 * vis, col: ak.green, air: 0.35 * vis, airR: 2})
	}
	a.drawBeam(c, v, w, ak, lampX, lampY, t, vis)
}

// drawBeam lays the searchlight: a soft cone from the lamp under the nose down to the ground,
// leaning ahead and swaying a little, and a pool of light where it lands. The cone is light,
// not paint: it shows in the air as a glow and on what it falls on (the ground, the wall, the
// dead) as light in its colour, so they are lit rather than washed over.
func (a *air) drawBeam(c *canvas, v *view, w *world, ak airInk, lx, ly, t, vis float64) {
	c.glowf(lx, ly+1, ak.lamp, vis)
	c.addLight(light{x: lx, y: ly + 1, r: 4, k: 0.5 * vis, col: ak.beam, air: 0.5 * vis, airR: 2.2})
	// The axis, as a slope across per pixel down: ahead of the nose, swaying.
	lean := 0.28*a.hueyDir + 0.22*math.Sin(t*0.9+a.hueyPh) + 0.08*math.Sin(t*2.3+2*a.hueyPh)
	const spread = 0.2
	gx := lx + lean*(float64(v.ground)-ly)
	sy := float64(airSurface(v, int(math.Round(gx))))
	drop := sy - ly
	if drop < 2 {
		return
	}
	strength := 0.34
	if !c.k.dark {
		strength = 0.3
	}
	// A chain of soft lights down the axis, each as wide as the cone there.
	for dy := 2.0; dy < drop; dy += 2 {
		hw := 0.8 + spread*dy
		along := 0.25 + 0.75*math.Exp(-dy/(drop*0.45))
		n := 0.85 + 0.3*airNoise(w.seed+21, dy*0.2+w.t*0.6, lx*0.1)
		c.addLight(light{
			x: lx + lean*dy, y: ly + dy, r: hw * 1.3, k: 0.3 * vis * along,
			col: ak.beam, air: strength * vis * along * n, airR: hw,
		})
	}
	// Where it lands: the pool, on the ground or the wall's top.
	gx = lx + lean*drop
	r := 2.2 + spread*drop*1.6
	c.addLight(light{x: gx, y: sy - 0.5, r: r, ry: math.Max(1.5, r*0.35), k: 0.9 * vis, col: ak.beam})
	c.addLight(light{x: gx, y: sy - 3, r: r, ry: 4, k: 0.4 * vis, col: ak.beam})
}

// drawStar lays a shooting star: a three-pixel streak sliding down across the sky for a third
// of a second.
func (a *air) drawStar(c *canvas, v *view, w *world, ak airInk, on float64) {
	u := (w.t - a.starT0) / starLife
	if u < 0 || u >= 1 {
		return
	}
	skyH := float64(v.wallTop - 3)
	if skyH < 3 {
		return
	}
	run := math.Max(6, float64(v.w)*0.22)
	x := a.starX*float64(v.w) + a.starDir*run*u
	y := a.starY*skyH + 0.45*run*u
	f := math.Sin(math.Pi*u) * on
	dx, dy := a.starDir, 0.45
	for i, al := range [3]float64{1, 0.55, 0.22} {
		c.glowf(x-dx*float64(i), y-dy*float64(i), ak.streak, al*math.Min(1, 0.3+f))
	}
}

// drawRain lays light rain: thin slanted streaks falling at a low alpha, and a pixel of
// splash where each lands on the ground or the wall's top.
func (a *air) drawRain(c *canvas, v *view, w *world, ak airInk, am float64) {
	n := int(float64(v.w*v.h) / 70 * am)
	const speed, slant = 80.0, 0.5
	for i := 0; i < n; i++ {
		id := uint64(i)*7919 + w.seed
		x0 := hash01(id, 31)*(float64(v.w)+20) - 4
		// The column it lands on decides how far it falls.
		land := int(math.Round(x0 - slant*float64(v.ground)))
		floor := float64(airSurface(v, land))
		span := floor + 8
		ph := hash01(id, 32)
		sp := speed * (0.85 + 0.3*hash01(id, 33))
		fall := math.Mod(ph*span+w.t*sp, span) - 8
		al := 0.32 + 0.18*hash01(id, 34)
		if fall < floor-0.5 {
			for j := 0; j < 3; j++ {
				y := fall - float64(j)
				x := x0 - slant*y
				if y < floor && y >= 0 {
					c.glowf(x, y, ak.rain, al*am*(1-0.3*float64(j)))
				}
			}
		}
		// The splash: just after it lands, a pixel up from the surface and a fleck aside.
		since := (fall - (floor - 0.5)) / sp
		if since >= 0 && since < 0.09 {
			x := x0 - slant*(floor-1)
			c.glowf(x, floor-1, ak.rain, 0.5*am)
			c.glowf(x+1, floor-2, ak.rain, 0.25*am)
		}
	}
}

// drawFogBank lays a thick bank of weather fog low over the ground, rolling in from the dark
// and drifting.
func (a *air) drawFogBank(c *canvas, v *view, w *world, am float64) {
	g := float64(v.ground)
	hgt := math.Max(5, float64(v.h)*0.2)
	top := g - hgt
	t := w.calm(4)
	for y := max(int(top-3), 0); y < v.h; y++ {
		fy := float64(y)
		for x := 0; x < v.w; x++ {
			fx := float64(x)
			n := airNoise(w.seed+41, fx*0.08+t*0.35, fy*0.22)*0.65 + airNoise(w.seed+43, fx*0.21+t*0.6, fy*0.5)*0.35
			// The bank's ragged top: higher where the noise is thick.
			edge := top - 3*n
			h := smooth(edge, g+0.5, fy)
			if y > v.ground {
				h *= 0.8
			}
			d := (0.35 + 0.65*smooth(0.25, 0.7, n)) * h * am
			d *= 0.45 + 0.55*smooth(float64(v.wallX)-6, float64(v.w)*0.8, fx)
			if d > 0.03 {
				c.fog(x, y, d*0.75)
			}
		}
	}
}

// airNoise is smooth value noise in [0, 1) over a lattice hashed from the seed.
func airNoise(seed uint64, x, y float64) float64 {
	x0, y0 := math.Floor(x), math.Floor(y)
	fx, fy := x-x0, y-y0
	fx, fy = fx*fx*(3-2*fx), fy*fy*(3-2*fy)
	at := func(i, j float64) float64 {
		return hash01(uint64(int64(i))*0x632be5ab+uint64(int64(j))*0x85297a4d, seed+17)
	}
	p := at(x0, y0) + (at(x0+1, y0)-at(x0, y0))*fx
	q := at(x0, y0+1) + (at(x0+1, y0+1)-at(x0, y0+1))*fx
	return p + (q-p)*fy
}

// sky is the world's air actor, for tests that call an event up.
func (w *world) sky() *air {
	for _, s := range w.slots {
		if a, ok := s.a.(*air); ok {
			return a
		}
	}
	return nil
}
