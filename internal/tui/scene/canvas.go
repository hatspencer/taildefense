package scene

import (
	"math"
	"strings"

	"charm.land/lipgloss/v2"

	"taildefense/internal/ui"
)

// canvas is one frame in half-block pixels, two to a cell, built in layers and composed once:
//
//   - back is the sky behind everything: the treeline, the moon, the stars.
//   - mat is what reflects light: the wall, the ground, the turret, the dead. It is painted in
//     its day colour: the moon lights it dimly, falling off toward the dark on the right and
//     down into the earth, and every light adds to it in its own colour.
//   - emi is what gives light: tracers, flashes, sparks, a flare, the lamp. Nothing dims it.
//   - haze is weather fog: a veil over both, lit by the same lights.
//
// A pixel is one terminal pixel: a bigger pane shows more of the world, not bigger figures.
// Lights are collected while drawing and applied in compose, so the order of the draws does not
// decide what is lit.
//
// The picture has no edge. The terminal's background is not known for every theme (one that
// follows the terminal keeps the terminal's own), so a fade to the edge cannot be a fade of
// colour toward it alone: compose also thins the pixels out with an ordered dither where the
// land sinks into the dark, at the left and at the bottom, and leaves the rest empty. A light
// theme with a background of its own (ink.blend) fades by colour instead: on paper the dither
// is a band of dark dots, where on a dark terminal it sinks out of sight.
type canvas struct {
	w, h   int
	k      *ink
	back   []rgb
	backA  []float64
	mat    []rgb
	matA   []float64
	emi    []rgb
	emiA   []float64
	haze   []float64
	lights []light
	// dark is where the ambient light starts to fall off toward the right and where it is
	// gone, in pixels; deep0 and deep1 the same downward, into the earth.
	dark0, dark1 float64
	deep0, deep1 float64
	// sky is the row above which everything gets at least skyAmb of the moon: what flies is
	// a shape against the night, wherever it is.
	sky    int
	skyAmb float64
	// floor is the ambient light in the full dark, lift a flat light on everything (a flare).
	floor, lift float64
	// fadeL is how many pixels the left edge takes to sink into the background.
	fadeL float64
	// out is the composed frame: a packed colour, or empty.
	out []uint32
	set []bool
}

// light is a point light: k at the centre falling to nothing at r. ry, when set, squashes it
// to an ellipse ry high, a pool on the ground. air is how much of it shows on empty sky
// within airR, as a glow.
type light struct {
	x, y, r, k float64
	col        rgb
	air, airR  float64
	ry         float64
}

func newCanvas(w, h int, k *ink) *canvas {
	n := w * h
	return &canvas{
		w: w, h: h, k: k,
		back: make([]rgb, n), backA: make([]float64, n),
		mat: make([]rgb, n), matA: make([]float64, n),
		emi: make([]rgb, n), emiA: make([]float64, n),
		haze: make([]float64, n),
		out:  make([]uint32, n), set: make([]bool, n),
		dark0: float64(w), dark1: float64(w) + 1, deep0: float64(h), deep1: float64(h) + 1,
		floor: 1, fadeL: 1,
	}
}

// backdrop lays a sky pixel, behind everything.
func (c *canvas) backdrop(x, y int, col rgb, a float64) {
	i := c.idx(x, y)
	if i < 0 || a <= 0 {
		return
	}
	blend(&c.back[i], &c.backA[i], col, a)
}

// star lays a pin-point of the sky.
func (c *canvas) star(x, y float64, col rgb, a float64) {
	c.backdrop(int(math.Floor(x+0.5)), int(math.Floor(y+0.5)), col, a)
}

func (c *canvas) idx(x, y int) int {
	if x < 0 || y < 0 || x >= c.w || y >= c.h {
		return -1
	}
	return y*c.w + x
}

// paint lays a material pixel.
func (c *canvas) paint(x, y int, col rgb, a float64) {
	i := c.idx(x, y)
	if i < 0 || a <= 0 {
		return
	}
	blend(&c.mat[i], &c.matA[i], col, a)
}

// paintf lays a material pixel at a rounded position.
func (c *canvas) paintf(x, y float64, col rgb, a float64) {
	c.paint(int(math.Floor(x+0.5)), int(math.Floor(y+0.5)), col, a)
}

// glow lays an emissive pixel.
func (c *canvas) glow(x, y int, col rgb, a float64) {
	i := c.idx(x, y)
	if i < 0 || a <= 0 {
		return
	}
	blend(&c.emi[i], &c.emiA[i], col, a)
}

func (c *canvas) glowf(x, y float64, col rgb, a float64) {
	c.glow(int(math.Floor(x+0.5)), int(math.Floor(y+0.5)), col, a)
}

// fog thickens the weather fog at a pixel.
func (c *canvas) fog(x, y int, a float64) {
	if i := c.idx(x, y); i >= 0 {
		c.haze[i] = math.Max(c.haze[i], math.Min(a, 1))
	}
}

func (c *canvas) addLight(l light) {
	if l.k > 0.003 && l.r > 0 {
		c.lights = append(c.lights, l)
	}
}

// blend is the over operator for one layer's pixel.
func blend(dst *rgb, dstA *float64, col rgb, a float64) {
	a = math.Min(a, 1)
	a0 := *dstA
	out := a + a0*(1-a)
	if out <= 0 {
		return
	}
	w0 := a0 * (1 - a) / out
	w1 := a / out
	*dst = rgb{col.r*w1 + dst.r*w0, col.g*w1 + dst.g*w0, col.b*w1 + dst.b*w0}
	*dstA = out
}

func smooth(e0, e1, x float64) float64 {
	if e1 == e0 {
		if x < e0 {
			return 0
		}
		return 1
	}
	t := clamp01((x - e0) / (e1 - e0))
	return t * t * (3 - 2*t)
}

func clamp01(v float64) float64 {
	switch {
	case v < 0:
		return 0
	case v > 1:
		return 1
	}
	return v
}

// compose lights the layers and decides which pixels are drawn at all: a pixel that has
// faded to almost nothing is left empty, so the terminal's own background shows, and where the
// picture sinks into the dark or reaches its edge the pixels thin out by an ordered dither
// rather than meet the background in a line.
func (c *canvas) compose() {
	k := c.k
	// Ambient: moonlight on the base, the dark toward the right and down into the earth; and
	// the edges. Each goes by the column or the row only.
	ambX, edgeX := make([]float64, c.w), make([]float64, c.w)
	for x := range ambX {
		fx := float64(x)
		ambX[x] = 1 - (1-c.floor)*smooth(c.dark0, c.dark1, fx)
		edgeX[x] = smooth(0, c.fadeL, fx) * smooth(float64(c.w)-1, float64(c.w)-3.5, fx)
	}
	ambY, edgeY := make([]float64, c.h), make([]float64, c.h)
	for y := range ambY {
		fy := float64(y)
		ambY[y] = 1 - 0.9*smooth(c.deep0, c.deep1, fy)
		edgeY[y] = smooth(0, 0.5, fy) * smooth(float64(c.h)-1, float64(c.h)-3, fy)
	}
	for y := 0; y < c.h; y++ {
		for x := 0; x < c.w; x++ {
			i := y*c.w + x
			fx, fy := float64(x), float64(y)
			amb := ambX[x] * ambY[y]
			if y < c.sky && amb < c.skyAmb {
				amb = c.skyAmb
			}
			amb += c.lift
			if amb > 1 {
				amb = 1
			}
			var L, airL float64
			var lc, ac rgb
			for li := range c.lights {
				l := &c.lights[li]
				dx, dy := fx-l.x, fy-l.y
				if reach := max(l.r, l.airR); dx > reach || dx < -reach {
					continue
				}
				if l.ry > 0 {
					dy *= l.r / l.ry
				}
				d2 := dx*dx + dy*dy
				if d2 < l.r*l.r {
					f := 1 - d2/(l.r*l.r)
					f *= f * l.k
					L += f
					lc = lc.add(l.col, f)
				}
				if l.air > 0 && d2 < l.airR*l.airR {
					f := 1 - d2/(l.airR*l.airR)
					f *= f * l.air
					airL += f
					ac = ac.add(l.col, f)
				}
			}
			if L > 0 {
				lc = lc.scale(1 / L)
			}
			if airL > 0 {
				ac = ac.scale(1 / airL)
			}

			// What the unlit night sinks to: the background, or on a light terminal a dusk.
			night := k.shade
			col := k.void
			// presence is how much of anything is here; solid how much of it does not sink
			// into the dark (the sky, what gives light, weather fog), and seen how far the
			// material shows out of the night.
			presence, solid, seen := 0.0, 0.0, 0.0
			if a := c.backA[i]; a > 0 {
				col = col.mix(c.back[i], a)
				presence, solid = a, a
			}
			if a := c.matA[i]; a > 0 {
				m := c.mat[i]
				lit := night.mix(m.mul(k.moonL), amb)
				if L > 0 {
					warm := m.mul(lc.mix(rgb{255, 255, 255}, 0.4).scale(1.3 / 255))
					lit = lit.mix(warm, clamp01(L))
					if L > 1 {
						lit = lit.add(lc, math.Min(L-1, 1)*0.12)
					}
				}
				col = col.mix(lit, a)
				seen = clamp01(1.3*amb + 1.4*L)
				presence = math.Max(presence, a*clamp01(amb+L*1.1+0.15))
			}
			if airL > 0 {
				f := clamp01(airL) * (1 - c.matA[i])
				col = col.mix(ac, f)
				presence = math.Max(presence, f)
				solid = math.Max(solid, f)
			}
			if h := c.haze[i]; h > 0 {
				fc := k.void.mix(k.fog, 0.25+0.75*amb)
				if L > 0 {
					fc = fc.mix(lc, clamp01(L*0.7))
				}
				col = col.mix(fc, h)
				presence = math.Max(presence, h*(0.3+0.7*amb))
				solid = math.Max(solid, h)
			}
			if a := c.emiA[i]; a > 0 {
				col = col.mix(c.emi[i], a)
				presence = math.Max(presence, a)
				solid = math.Max(solid, a)
			}
			edge := edgeX[x] * edgeY[y]
			col = k.void.mix(col, edge)
			// Left empty: what has faded to nothing, what the dither thins out where the
			// picture sinks into the dark or the edge, and what is so near the background that
			// drawing it would only show where the picture ends.
			if presence < 0.02 {
				continue
			}
			vis := edge * math.Max(seen, clamp01(solid*4))
			if k.blend {
				// Paper of a known colour: fade into it over a short ramp, since land that
				// sinks into the dusk and half fades is a grey band where a dithered one was air.
				t := clamp01((vis - 0.3) / 0.45)
				col = k.void.mix(col, t*t*(3-2*t))
			} else if vis < 0.98 && vis < 0.04+0.94*(bayer[y&3][x&3]+0.5)/16 {
				continue
			}
			p := col.packAt(x, y)
			if p == k.void.packAt(x, y) {
				continue
			}
			c.out[i], c.set[i] = p, true
		}
	}
}

func unpack(p uint32) rgb {
	return rgb{float64(p >> 16 & 0xff), float64(p >> 8 & 0xff), float64(p & 0xff)}
}

// rows renders the composed frame as cells: ▀ for a lit top, ▄ for a lit bottom, █ when both
// match, and ▀ over a background when they differ, the same as the boot splash. Runs of one
// style share one pair of escapes, cached per colour pair.
func (c *canvas) rows(sgr map[uint64][2]string) []string {
	W := c.w
	out := make([]string, c.h/2)
	var b strings.Builder
	for r := range out {
		b.Reset()
		var cur uint64
		open := false
		for x := 0; x < W; x++ {
			ti, bi := 2*r*W+x, (2*r+1)*W+x
			top, bot := c.set[ti], c.set[bi]
			var key uint64
			g := " "
			switch {
			case !top && !bot:
			case !bot:
				key, g = 1<<62|uint64(c.out[ti]), "▀"
			case !top:
				key, g = 1<<62|uint64(c.out[bi]), "▄"
			case c.out[ti] == c.out[bi]:
				key, g = 1<<62|uint64(c.out[ti]), "█"
			default:
				key, g = 1<<62|1<<61|uint64(c.out[ti])<<24|uint64(c.out[bi]), "▀"
			}
			if key != cur {
				if open {
					b.WriteString(sgr[cur][1])
				}
				cur, open = key, key != 0
				if open {
					e, ok := sgr[key]
					if !ok {
						e = escapes(key)
						if len(sgr) > 1<<14 {
							clear(sgr)
						}
						sgr[key] = e
					}
					b.WriteString(e[0])
				}
			}
			b.WriteString(g)
		}
		if open {
			b.WriteString(sgr[cur][1])
		}
		out[r] = b.String()
	}
	return out
}

// escapes is the opening and closing sequences for a style key, made by Lip Gloss so the
// colour profile and colour-off are decided where every other colour in td is.
func escapes(key uint64) [2]string {
	s := lipgloss.NewStyle()
	if key&(1<<61) != 0 {
		s = s.Foreground(ui.Color(hexOf(uint32(key >> 24 & 0xffffff)))).
			Background(ui.Color(hexOf(uint32(key & 0xffffff))))
	} else {
		s = s.Foreground(ui.Color(hexOf(uint32(key & 0xffffff))))
	}
	r := s.Render("X")
	i := strings.IndexByte(r, 'X')
	if i < 0 {
		return [2]string{}
	}
	return [2]string{r[:i], r[i+1:]}
}
