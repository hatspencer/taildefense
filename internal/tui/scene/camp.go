package scene

import "math"

// camp is ModeCamp's actor: the base at rest between waves, up while the player is in the
// settings. In front of the wall a small fire burns and breathes its light on the ground,
// the wall and the people round it. The medic sits by it, warming her hands, and now and
// then turns her head or feeds the fire, which flares. The mechanic taps at an ammo crate by
// the wall, a few blows at a time, and a spark jumps now and then: someone is tuning the kit.
// Out toward the dark the rifleman stands watch, his flashlight sweeping slowly.
//
// It must stay calm beside a list someone is editing: nothing moves fast but the flames, and
// every other motion comes at long intervals.
type camp struct {
	started bool
	lastT   float64
	// sparks are the fire's, in pixels from the middle of its logs, y up.
	sparks []campSpark
	sparkT float64
	// feedT is when the medic last fed the fire; feedAt when she next will.
	feedT, feedAt float64
	// lookT is when the medic last turned her head; lookAt when she next will.
	lookT, lookAt float64
	// The mechanic works in bursts of taps: tapT is when the current blow began, taps how
	// many are left, restAt when the next burst starts, flashT when the hammer last struck a
	// spark.
	tapT, restAt, flashT float64
	taps                 int
	// glanceT is when the rifleman last looked back at the fire; glanceAt when he next will.
	glanceT, glanceAt float64
}

type campSpark struct {
	x, y, vx, vy float64
	age, life    float64
}

// Timings, in seconds.
const (
	campTap      = 0.5 // one hammer blow, up and down
	campFeed     = 2.6 // a feeding, from the reach to the end of the flare
	campLook     = 2.2
	campGlance   = 2.8
	campMaxSpark = 14
)

func (a *camp) idle(*world) bool { return len(a.sparks) == 0 }

// busy is never: the camp is calm by design, its flames and sparks on the calm steps.
func (a *camp) busy(*world, float64) bool { return false }

func (a *camp) caption(*world) string { return "camp by the wall" }

// schedule sets the first idle motions, and sets them again after the camp was away, so a
// return to the settings does not fire every one at once.
func (a *camp) schedule(w *world) {
	a.feedT, a.lookT, a.flashT, a.glanceT, a.tapT = -100, -100, -100, -100, -100
	a.feedAt = w.t + w.rng.rangef(9, 16)
	a.lookAt = w.t + w.rng.rangef(4, 8)
	a.glanceAt = w.t + w.rng.rangef(12, 20)
	a.restAt = w.t + w.rng.rangef(0.8, 2)
	a.taps = 0
	a.sparkT = 0.3
}

func (a *camp) step(w *world, on float64) {
	if !a.started || w.t-a.lastT > 1 {
		a.started = true
		a.schedule(w)
	}
	a.lastT = w.t
	if on > 0.5 {
		// The turret on the wall keeps its own lazy watch.
		w.tur.goal = aim{sweep: true, slow: 2.4}
	}

	// The medic: a head turn now and then, and every so often a stick on the fire.
	if w.t >= a.lookAt {
		a.lookT = w.t
		a.lookAt = w.t + w.rng.rangef(9, 17)
	}
	if w.t >= a.feedAt && w.t-a.lookT > campLook {
		a.feedT = w.t
		a.feedAt = w.t + w.rng.rangef(20, 32)
	}
	// The rifleman glances back at the fire.
	if w.t >= a.glanceAt {
		a.glanceT = w.t
		a.glanceAt = w.t + w.rng.rangef(16, 28)
	}
	// The mechanic: bursts of three to five blows, then a pause to look at the work.
	if a.taps == 0 && w.t >= a.restAt {
		a.taps = 3 + int(w.rng.f()*3)
		a.tapT = w.t
	}
	if a.taps > 0 && w.t-a.tapT >= campTap {
		a.taps--
		if a.taps > 0 {
			a.tapT = w.t
		} else {
			a.restAt = w.t + w.rng.rangef(1.8, 4.5)
		}
	}
	// A blow lands at 0.3 of its cycle; one in three strikes a spark.
	if a.taps > 0 {
		if u := (w.t - a.tapT) / campTap; u >= 0.3 && u-tick/campTap < 0.3 && w.rng.f() < 0.35 {
			a.flashT = w.t
		}
	}

	// The fire's sparks: a slow trickle, a burst when it is fed.
	flare := a.flare(w.t)
	a.sparkT -= tick * (1 + 3*flare)
	if a.sparkT <= 0 && len(a.sparks) < campMaxSpark {
		a.sparkT = w.rng.rangef(0.35, 1.1)
		a.sparks = append(a.sparks, campSpark{
			x: w.rng.rangef(-0.8, 0.8), y: w.rng.rangef(2, 3.5),
			vx: w.rng.rangef(-1.5, 3), vy: w.rng.rangef(5, 10) * (1 + 0.4*flare),
			life: w.rng.rangef(0.7, 1.6),
		})
	}
	out := a.sparks[:0]
	for _, s := range a.sparks {
		s.age += tick
		if s.age >= s.life {
			continue
		}
		s.vy -= 3 * tick
		s.vx += math.Sin(s.age*6+s.life*9) * 4 * tick
		s.x += s.vx * tick
		s.y += s.vy * tick
		out = append(out, s)
	}
	a.sparks = out
}

// flare is how much the fire is up from being fed at t: 0 at rest, about 1 at the peak.
func (a *camp) flare(t float64) float64 {
	u := t - a.feedT - 0.7
	switch {
	case u < 0 || u > campFeed-0.7:
		return 0
	case u < 0.25:
		return u / 0.25
	}
	return math.Pow(1-(u-0.25)/(campFeed-0.95), 2)
}

// campLayout is where everything stands for one view, in pixels.
type campLayout struct {
	big bool
	// fx is the middle of the fire's logs; base the row they lie on.
	fx, base int
	// The left edges of the figures and props, -1 for one left out at this size; crateW is
	// the crate's width.
	crate, crateW, mech, medic, kase, watch int
}

// campPlace lays the camp out from the wall to the right: the crate and the mechanic against
// the wall, the fire, the medic and her case, the rifleman. What does not fit goes in this
// order: the case, the rifleman, the mechanic. The rifleman stands as far left as he can, so
// his beam has room.
func campPlace(v *view) campLayout {
	l := campLayout{big: v.ground-v.wallTop >= 7, base: v.ground - 1, crate: -1, mech: -1, kase: -1, watch: -1}
	x0 := v.wallX + 1
	f := v.w - x0
	if l.big {
		l.crateW = 2
		if f >= 36 {
			l.crateW = 3
		}
		l.fx = x0 + 6
		if f >= 24 {
			l.crate, l.mech = x0+1, x0+l.crateW+1
			l.fx = max(l.mech+7, x0+int(math.Round(float64(f)*0.34)))
		}
		l.medic = l.fx + 3
		next := l.medic + 6
		if f >= 34 {
			l.kase, next = next, next+4
		}
		if f >= 26 {
			l.watch = max(next, x0+int(math.Round(float64(f)*0.6)))
		}
		return l
	}
	l.crateW = 2
	l.fx = x0 + max(4, int(math.Round(float64(f)*0.3)))
	if f >= 28 {
		l.crate, l.mech = x0+1, x0+3
		l.fx = max(l.fx, l.mech+5)
	}
	l.medic = l.fx + 3
	next := l.medic + 4
	if f >= 18 {
		l.kase, next = next, next+3
	}
	if f >= 22 {
		l.watch = max(next, x0+int(math.Round(float64(f)*0.62)))
	}
	return l
}

// The colours of the camp, in worn colour after the survivors of the art direction. They are
// materials: the ambient light and the fire's light decide how they show.
var (
	cCap     = hexRGB("#2b3550")
	cSkin    = hexRGB("#c48c62")
	cGreen   = hexRGB("#2f8f6c")
	cGreenDk = hexRGB("#1f6a50")
	cRed     = hexRGB("#c0352a")
	cWhite   = hexRGB("#e9e2d0")
	cOrange  = hexRGB("#e8742a")
	cBlue    = hexRGB("#3a66aa")
	cBlueDk  = hexRGB("#2c4769")
	cShirt   = hexRGB("#cfc5ad")
	cSteel   = hexRGB("#a4aab0")
	cWood    = hexRGB("#7c5434")
	cCoat    = hexRGB("#80583a")
	cCoatDk  = hexRGB("#5c3f28")
	cTrouser = hexRGB("#3b3f4a")
	cBoot    = hexRGB("#4c3626")
	cLog     = hexRGB("#4e3420")
	cLogLt   = hexRGB("#6e4c2e")
	cCrate   = hexRGB("#8c6c3c")
	cCrateDk = hexRGB("#5f4828")
	cTorch   = hexRGB("#5a5e64")
	cGun     = hexRGB("#3a2f26")
	cStone   = hexRGB("#6c6862")
	cSmoke   = hexRGB("#b4aca0")

	fireCore = hexRGB("#fff2b8")
	fireMid  = hexRGB("#ffab3c")
	fireTip  = hexRGB("#e4532a")
	fireLite = hexRGB("#ff9d45")
	beamCol  = hexRGB("#f6e9c0")
)

// The figures, as pixel sprites facing left; each row a line of pixels from the top, the
// last on the ground. The letters are looked up in campPal.
var (
	// The medic sits on a log facing the fire, hands out to it. Frames: at rest, the head
	// turned away (looking back over the camp), reaching in with a stick.
	medicBig = [3][]string{
		{
			"..kk.",
			"..fk.",
			"..gg.",
			"ffGg.",
			".ddgg",
			".d...",
		},
		{
			"..kk.",
			"..kf.",
			"..gg.",
			"ffGg.",
			".ddgg",
			".d...",
		},
		{
			"...kk",
			"...fk",
			"wffgg",
			"...Gg",
			".ddgg",
			".d...",
		},
	}
	medicSmall = [3][]string{
		{
			".k.",
			".f.",
			"fg.",
			"dg.",
		},
		{
			".k.",
			".k.",
			"fg.",
			"dg.",
		},
		{
			"..k",
			"..f",
			"wfg",
			"dg.",
		},
	}
	// The mechanic faces the crate by the wall: hammer up, hammer down.
	mechBig = [2][]string{
		{
			"m...",
			"Wooo",
			"W.f.",
			".suu",
			"..uu",
			"..uu",
			"..u.",
			"..bb",
		},
		{
			"....",
			".ooo",
			"..f.",
			"Wsuu",
			"m.uu",
			"..uu",
			"..u.",
			"..bb",
		},
	}
	mechSmall = [2][]string{
		{
			"m..",
			"Wo.",
			".su",
			".u.",
			".b.",
		},
		{
			"...",
			".o.",
			"Wsu",
			"mu.",
			".b.",
		},
	}
	// The rifleman faces the dark, the flashlight held out, the rifle slung on his back.
	// Frames: on watch, glancing back at the fire.
	watchBig = [2][]string{
		{
			"n.kk..",
			".nkf..",
			".ccccq",
			".cC...",
			"..cc..",
			"..dd..",
			"..d.d.",
			"..b.b.",
		},
		{
			"n.kk..",
			".nfk..",
			".ccccq",
			".cC...",
			"..cc..",
			"..dd..",
			"..d.d.",
			"..b.b.",
		},
	}
	watchSmall = [2][]string{
		{
			"nk..",
			".f..",
			".ccq",
			".d..",
			".b..",
		},
		{
			"nk..",
			".k..",
			".ccq",
			".d..",
			".b..",
		},
	}
)

// campPal is the colour for a sprite letter.
func campPal(ch byte) (rgb, bool) {
	switch ch {
	case 'k':
		return cCap, true
	case 'f':
		return cSkin, true
	case 'g':
		return cGreen, true
	case 'G':
		return cGreenDk, true
	case 'r':
		return cRed, true
	case 'w':
		return cWood, true
	case 'o':
		return cOrange, true
	case 'u':
		return cBlue, true
	case 'U':
		return cBlueDk, true
	case 's':
		return cShirt, true
	case 'm':
		return cSteel, true
	case 'W':
		return cWood, true
	case 'c':
		return cCoat, true
	case 'C':
		return cCoatDk, true
	case 'd':
		return cTrouser, true
	case 'b':
		return cBoot, true
	case 'q':
		return cTorch, true
	case 'n':
		return cGun, true
	}
	return rgb{}, false
}

// sprite lays rows with their last row on the ground row base and their left edge at x,
// mirrored when flip; night darkens every colour toward the background.
func (camp) sprite(c *canvas, x, base int, rows []string, flip bool, a float64) {
	h := len(rows)
	for j, row := range rows {
		n := len(row)
		for i := 0; i < n; i++ {
			ch := row[i]
			if flip {
				ch = row[n-1-i]
			}
			col, ok := campPal(ch)
			if !ok {
				continue
			}
			c.paint(x+i, base-(h-1-j), campNight(c, col), a)
		}
	}
}

// campNight is a camp colour as a material of the picture: its day colour, tinted toward the
// theme as the palette is. The night darkens it and the fire shows it, in compose.
func campNight(c *canvas, col rgb) rgb {
	if c.k == nil {
		return col
	}
	return c.k.tintRGB(col, 0.1)
}

func (a *camp) draw(c *canvas, v *view, w *world, on float64) {
	if on <= 0 || v.w < 8 || v.ground < 6 {
		return
	}
	l := campPlace(v)
	flare := a.flare(w.t)
	a.drawFire(c, v, w, l, flare, on)
	a.drawPeople(c, v, w, l, on)
}

// drawFire lays the ring of stones, the logs with embers in them, the flames, the sparks
// and the smoke, and the fire's breathing light.
func (a *camp) drawFire(c *canvas, v *view, w *world, l campLayout, flare, on float64) {
	core, mid, tip := campFire(c)
	fx, base := l.fx, l.base
	logs := 2
	if l.big {
		logs = 3
	}
	// Stones at either end, logs between with embers glowing in them.
	c.paint(fx-logs, base, campNight(c, cStone), on)
	c.paint(fx+logs, base, campNight(c, cStone), on)
	for dx := -logs + 1; dx <= logs-1; dx++ {
		col := cLog
		if (dx+logs)%2 == 0 {
			col = cLogLt
		}
		c.paint(fx+dx, base, campNight(c, col), on)
		e := hash01(uint64(w.calm(4)*4)*7+uint64(dx+8), w.seed+41)
		if e > 0.55 {
			c.glow(fx+dx, base, mid.mix(tip, hash01(uint64(dx+8), w.seed+43)), (e-0.4)*on)
		}
	}

	// The flames: three columns (five when big and fed), each a height that flickers about
	// a resting one, white-yellow at the root and red at the tip, leaning with the air.
	cols := []float64{2, 3.6, 2.6}
	if !l.big {
		cols = []float64{1, 2, 1.3}
	}
	tall := 0.0
	step := uint64(w.calm(calmRate) * calmRate)
	for i, rest := range cols {
		dx := i - 1
		fl := hash01(step*13+uint64(i), w.seed+47)
		hgt := rest*(0.75+0.5*fl) + flare*rest*0.9
		tall = math.Max(tall, hgt)
		a.flame(c, fx+dx, base-1, hgt, hash01(step*29+uint64(i), w.seed+53), on)
	}
	if flare > 0.25 {
		for _, dx := range []int{-2, 2} {
			if l.big {
				a.flame(c, fx+dx, base-1, 1.5*flare+hash01(step*17+uint64(dx+4), w.seed+59), 0.5, on)
			}
		}
	}

	// The light: a slow breath, a slight flutter, and the flare when fed. It changes on slow
	// steps and only a little: the light reaches every cell near the fire.
	tq := w.calm(2)
	breath := 0.9 + 0.06*math.Sin(tq*1.4) + 0.03*(hash01(uint64(tq*2), w.seed+61)-0.5)
	r := math.Max(8, math.Min(20, float64(v.w-v.wallX)*0.5))
	if !l.big {
		r = math.Max(6, math.Min(10, float64(v.w-v.wallX)*0.42))
	}
	k := (breath + 0.45*flare) * on
	c.addLight(light{
		x: float64(fx), y: float64(base) - 1.5, r: r * (1 + 0.15*flare), k: k,
		col: fireLite, air: 0.28 * k, airR: 2.5 + (cols[1]*(1+0.9*flare))*0.6,
	})

	// Sparks rise and die.
	for _, s := range a.sparks {
		u := s.age / s.life
		c.glowf(float64(fx)+s.x, float64(base)-s.y, core.mix(tip, u), (1-u*u)*on)
	}

	// Thin smoke: a puff every half second, rising and drifting off toward the dark.
	const every, life = 0.5, 3.4
	rise := 3.2
	if !l.big {
		rise = 2.2
	}
	tc := w.calm(calmRate)
	n0 := int(math.Floor(tc / every))
	for n := n0; n > n0-8; n-- {
		age := tc - float64(n)*every
		if age < 0 || age >= life {
			continue
		}
		u := age / life
		ph := hash01(uint64(n), w.seed+67)
		x := float64(fx) + 0.3 + age*0.9 + 0.7*math.Sin(age*1.6+ph*6.28)
		y := float64(base) - tall - 1.5 - age*rise
		if y < 1 {
			continue
		}
		al := 0.24 * math.Min(1, age*2.5) * (1 - u) * on
		c.paintf(x, y, smokeCol(c), al)
	}
}

func smokeCol(c *canvas) rgb {
	if c.k != nil && !c.k.dark {
		return cSmoke.mix(c.k.bg, 0.2)
	}
	return cSmoke
}

// campFire is the fire's colours: white-hot to red on a dark terminal; on paper, where white
// would vanish, a deep amber to brick red.
func campFire(c *canvas) (core, mid, tip rgb) {
	if c.k != nil && !c.k.dark {
		return hexRGB("#f0a028"), hexRGB("#e0661e"), hexRGB("#a8321c")
	}
	return fireCore, fireMid, fireTip
}

// flame lays one column of fire hgt pixels tall standing on row y, its tip pushed sideways
// by lean (0 to 1, a half to the left, a half to the right).
func (camp) flame(c *canvas, x, y int, hgt, lean, on float64) {
	core, mid, tip := campFire(c)
	n := int(math.Ceil(hgt))
	for j := 0; j < n; j++ {
		u := float64(j) / math.Max(hgt, 1)
		col := core.mix(mid, smooth(0.1, 0.5, u))
		col = col.mix(tip, smooth(0.5, 1, u))
		al := 1.0
		if j == n-1 {
			al = 0.35 + 0.65*(hgt-float64(n-1))
		}
		dx := 0
		if j >= 2 && j == n-1 {
			switch {
			case lean < 0.2:
				dx = -1
			case lean > 0.75:
				dx = 1
			}
		}
		c.glow(x+dx, y-j, col, al*on)
	}
}

// drawPeople lays the medic by the fire with her case, the mechanic at his crate and the
// rifleman with his flashlight.
func (a *camp) drawPeople(c *canvas, v *view, w *world, l campLayout, on float64) {
	core, mid, _ := campFire(c)
	base := l.base

	// The medic, on a log, the red case beside her.
	frame := 0
	if dt := w.t - a.lookT; dt >= 0 && dt < campLook {
		frame = 1
	}
	if dt := w.t - a.feedT; dt >= 0 && dt < 1.0 {
		frame = 2
	}
	if l.big {
		for dx := 2; dx <= 4; dx++ {
			c.paint(l.medic+dx, base, campNight(c, cLogLt.mix(cLog, float64(dx%2))), on)
		}
		a.sprite(c, l.medic, base-1, medicBig[frame], false, on)
		if cx := l.kase; cx >= 0 {
			c.paint(cx, base, campNight(c, cRed), on)
			c.paint(cx+1, base, campNight(c, cRed), on)
			c.paint(cx+2, base, campNight(c, cRed), on)
			c.paint(cx, base-1, campNight(c, cRed), on)
			c.paint(cx+1, base-1, campNight(c, cWhite), on)
			c.paint(cx+2, base-1, campNight(c, cRed), on)
		}
	} else {
		c.paint(l.medic+1, base, campNight(c, cLog), on)
		c.paint(l.medic+2, base, campNight(c, cLogLt), on)
		a.sprite(c, l.medic, base-1, medicSmall[frame], false, on)
		if cx := l.kase; cx >= 0 {
			c.paint(cx, base, campNight(c, cRed), on)
			c.paint(cx+1, base, campNight(c, cRed), on)
		}
	}

	// The mechanic at the ammo crate.
	if l.mech >= 0 {
		// Frame 0 is the hammer up, for the first part of each blow; at rest it is down.
		up := 1
		if a.taps > 0 && (w.t-a.tapT)/campTap < 0.3 {
			up = 0
		}
		cw, ch := l.crateW, 2
		mech := mechSmall[:]
		if l.big {
			ch = 3
			mech = mechBig[:]
		}
		for y := 0; y < ch; y++ {
			for x := 0; x < cw; x++ {
				col := cCrate
				if y == ch-1 || x == 1 && y > 0 {
					col = cCrateDk
				}
				c.paint(l.crate+x, base-y, campNight(c, col), on)
			}
		}
		a.sprite(c, l.mech, base, mech[up], false, on)
		// A spark off the work where the hammer struck.
		if dt := w.t - a.flashT; dt >= 0 && dt < 0.18 {
			f := 1 - dt/0.18
			sx, sy := float64(l.crate+cw-1), float64(base-ch+1)
			c.glowf(sx, sy-1, core, f*on)
			if dt < 0.09 {
				c.glowf(sx-1, sy-2, mid, 0.8*f*on)
				c.glowf(sx+1, sy-2, mid, 0.6*f*on)
			}
			c.addLight(light{x: sx, y: sy - 1, r: 4, k: 0.6 * f * on, col: core, air: 0.2 * f * on, airR: 1.5})
		}
	}

	// The rifleman on watch, and the flashlight's beam sweeping the dark.
	if l.watch >= 0 {
		frame := 0
		if dt := w.t - a.glanceT; dt >= 0 && dt < campGlance {
			frame = 1
		}
		rows := watchSmall[frame][:]
		if l.big {
			rows = watchBig[frame][:]
		}
		a.sprite(c, l.watch, base, rows, false, on)
		// The lens: the q in the third row, at the end.
		hx := float64(l.watch + len(rows[2]) - 1)
		hy := float64(base - (len(rows) - 1) + 2)
		a.beam(c, v, w, hx, hy, l.big, on)
	}
}

// beam draws the flashlight: a lit lens and a short, soft cone down to a pool of light on
// the ground a few steps ahead, which drifts slowly between near and far as he searches.
func (a *camp) beam(c *canvas, v *view, w *world, hx, hy float64, big bool, on float64) {
	room := math.Max(4, float64(v.w)-hx-2)
	tq := w.calm(4)
	far := 0.65 + 0.25*math.Sin(tq*2*math.Pi/19) + 0.08*math.Sin(tq*0.61+2)
	if dt := w.t - a.glanceT; dt >= 0 && dt < campGlance {
		// While he looks back the light drops a little and hangs.
		far -= 0.25 * math.Sin(math.Pi*dt/campGlance)
	}
	ground := float64(v.ground) - 0.5
	reach := math.Min(room, 14) * math.Max(far, 0.3)
	reach = math.Max(reach, 3)
	col := beamCol
	if c.k != nil && !c.k.dark {
		col = hexRGB("#c88a2a")
	}
	c.glowf(hx+1, hy, col, on)
	c.addLight(light{x: hx + 1, y: hy, r: 3, k: 0.4 * on, col: col})
	// The cone: brightest at the lens, soft at its edges, gone before the pool.
	gx, gy := hx+1+reach, ground
	n := int(math.Ceil(reach))
	for i := 1; i < n; i++ {
		u := float64(i) / reach
		x := hx + 1 + float64(i)
		cy := hy + (gy-hy)*u
		half := 0.4 + 1.6*u
		al := 0.32 * (1 - u) * on
		for y := math.Floor(cy - half); y <= math.Ceil(cy+half); y++ {
			if y > ground {
				break
			}
			edge := 1 - math.Abs(y-cy)/(half+0.5)
			if edge > 0 {
				c.glowf(x, y, col, al*edge*edge)
			}
		}
	}
	// The pool where it lands, and the light it puts on what stands there.
	r := 3.5
	if big {
		r = 4.5
	}
	c.addLight(light{x: gx, y: gy + 0.5, r: r, ry: 1.8, k: 0.9 * on, col: col})
	c.addLight(light{x: gx, y: gy - 3, r: r, ry: 4, k: 0.35 * on, col: col})
}
