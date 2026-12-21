package tui

import (
	"fmt"
	"math"
	"strings"
	"sync"
	"time"

	"charm.land/lipgloss/v2"

	"taildefense/internal/ui"
)

// The boot splash, the terminal twin of the browser's (web/src/hud/splash.ts): the wordmark is
// laid brick by brick like a base wall on a strip of ground, a searchlight crosses the word,
// and the tagline types in under it. Drawn in half-block pixels, two to a cell, in the theme's colours.
// Every frame is a pure function of the elapsed time, so `td frame --view splash --at S` shows
// any moment of it. Any key skips it.

// SplashFor is how long the boot plays: the splash, then from handoffAt its handoff into the
// launcher (motion.go), which has settled by then.
const SplashFor = 2050 * time.Millisecond

// splashTick is the splash's frame interval: falling bricks want more than the spinner's ten
// frames a second.
const splashTick = 40 * time.Millisecond

// Tagline is typed in under the wordmark, the same as in the browser.
const Tagline = "hold the base · loot the dark · bring everyone home"

// The wordmark font: 6x7 blocks with 2-wide strokes, I a 2-wide bar. Every '#' is a brick.
var splashGlyphs = map[rune][7]string{
	'T': {"######", "######", "..##..", "..##..", "..##..", "..##..", "..##.."},
	'A': {".####.", "##..##", "##..##", "######", "##..##", "##..##", "##..##"},
	'I': {"##", "##", "##", "##", "##", "##", "##"},
	'L': {"##....", "##....", "##....", "##....", "##....", "######", "######"},
	'D': {"#####.", "##..##", "##..##", "##..##", "##..##", "##..##", "#####."},
	'E': {"######", "##....", "##....", "#####.", "##....", "##....", "######"},
	'F': {"######", "##....", "##....", "#####.", "##....", "##....", "##...."},
	'N': {"##..##", "###.##", "######", "##.###", "##..##", "##..##", "##..##"},
	'S': {".#####", "##....", "##....", ".####.", "....##", "....##", "#####."},
}

// "tail" is laid in the text colour, "defense" in the accent.
const splashWord, splashSplit = "TAILDEFENSE", 4

type brick struct {
	x, y   int
	at     float64 // when it lands, seconds
	accent bool
	letter int // which letter of the word it belongs to
}

var bricks, brickW = func() ([]brick, int) {
	var out []brick
	x := 0
	for i, r := range splashWord {
		g := splashGlyphs[r]
		for y, row := range g {
			for c, ch := range row {
				if ch == '#' {
					out = append(out, brick{x: x + c, y: y, accent: i >= splashSplit, letter: i})
				}
			}
		}
		x += len(g[0]) + 1
	}
	w := x - 1
	// Laid left to right, bottom course first within a stretch, with some scatter, the way a
	// wall goes up.
	for i := range out {
		b := &out[i]
		col := float64(b.x) / float64(w)
		b.at = splashT.lay0 + (splashT.lay1-splashT.lay0)*(0.8*col+0.12*float64(6-b.y)/6+0.08*hash01(uint64(i), 1))
	}
	return out, w
}()

const brickH = 7

// The timeline, in seconds.
var splashT = struct {
	lay0, lay1, fall, cool, sweep0, sweep1, type0, type1 float64
}{
	lay0: 0.08, lay1: 1.0, fall: 0.2, cool: 0.4,
	sweep0: 0.95, sweep1: 1.4,
	type0: 0.55, type1: 1.25,
}

// splashFits reports whether the splash has room: the word plus a margin, and rows for the
// word, the ground and the tagline.
func splashFits(w, h int) bool { return w >= brickW+4 && h >= 12 }

// hash01 is a stable pseudo-random number in [0, 1) for an id and a salt.
func hash01(id, salt uint64) float64 {
	x := id*0x9e3779b97f4a7c15 ^ salt*0xbf58476d1ce4e5b9
	x ^= x >> 31
	x *= 0x94d049bb133111eb
	x ^= x >> 29
	return float64(x>>11) / float64(1<<53)
}

func clamp01(v float64) float64 { return math.Max(0, math.Min(1, v)) }

// pixels is a grid two rows per cell; "" is an empty pixel. Brighter writes win.
type pixels struct {
	w, h int
	c    []string
	lv   []float64
}

func newPixels(w, h int) *pixels {
	p := &pixels{w: w, h: h, c: make([]string, w*h), lv: make([]float64, w*h)}
	for i := range p.lv {
		p.lv[i] = -1
	}
	return p
}

func (p *pixels) set(x, y int, c string, lv float64) {
	if x < 0 || y < 0 || x >= p.w || y >= p.h || lv < p.lv[y*p.w+x] {
		return
	}
	p.c[y*p.w+x], p.lv[y*p.w+x] = c, lv
}

func (p *pixels) setf(x, y float64, c string, lv float64) {
	p.set(int(math.Floor(x+0.5)), int(math.Floor(y+0.5)), c, lv)
}

// cellStyle is the style of a cell of pixels: its foreground and background, each "" for none.
func cellStyle(fg, bg string) lipgloss.Style { return paint(fg, bg, false) }

// cell is the glyph of cell x on row r and its colours, foreground then background: a space
// and no colours where both pixels are empty.
func (p *pixels) cell(x, r int) (string, [2]string) {
	top, bot := p.c[2*r*p.w+x], p.c[(2*r+1)*p.w+x]
	switch {
	case top == "" && bot == "":
		return " ", [2]string{}
	case bot == "":
		return "▀", [2]string{top, ""}
	case top == "":
		return "▄", [2]string{bot, ""}
	case top == bot:
		return "█", [2]string{top, ""}
	}
	return "▀", [2]string{top, bot}
}

// rows renders the grid as cells: ▀ for a lit top, ▄ for a lit bottom, █ when both match,
// and ▀ over a background when they differ. Runs of one style are painted once.
func (p *pixels) rows() []string {
	out := make([]string, p.h/2)
	for r := range out {
		var b, run strings.Builder
		var cur [2]string
		flush := func() {
			if run.Len() == 0 {
				return
			}
			if cur == [2]string{} {
				b.WriteString(run.String())
			} else {
				b.WriteString(cellStyle(cur[0], cur[1]).Render(run.String()))
			}
			run.Reset()
		}
		for x := 0; x < p.w; x++ {
			g, k := p.cell(x, r)
			if k != cur && !(g == " " && cur[1] == "") {
				flush()
				cur = k
			}
			run.WriteString(g)
		}
		flush()
		out[r] = b.String()
	}
	return out
}

// splashInk is the palette, from the theme, so a light terminal gets a light-terminal splash.
type splashInk struct {
	ramp                     []string
	rest, hot, text, dim, bg string
	ground                   string
}

func newSplashInk() splashInk {
	k := splashInk{bg: ui.Background(), text: ui.Hex(ui.ColorText), dim: ui.Hex(ui.ColorGray)}
	for _, c := range ui.AccentRamp {
		k.ramp = append(k.ramp, ui.Hex(c))
	}
	if len(k.ramp) == 0 {
		k.ramp = []string{ui.Hex(ui.ColorAccent)}
	}
	k.rest, k.hot = k.ramp[ui.RampRest(len(k.ramp))], k.ramp[len(k.ramp)-1]
	k.ground = ui.Mix(k.dim, k.bg, 0.55)
	return k
}

// brick is brick i's settled colour: "tail" in the text colour, "defense" in the accent, each
// brick a shade off its neighbours.
func (k splashInk) brick(i int) string {
	if bricks[i].accent {
		return ui.Mix(k.rest, k.bg, 0.2*hash01(uint64(i), 5))
	}
	return ui.Mix(k.text, k.dim, 0.15+0.25*hash01(uint64(i), 5))
}

// brickMarkRows is the settled brick wordmark as it ends the splash, for the launcher's
// header: indent cells in, four rows, the word flush with the bottom of the last. The rows are
// shared: a caller must not change them.
//
// They are built once for the theme's colours and the profile they are drawn in, which are the
// key, so a theme or profile changed under the launcher builds them again.
func brickMarkRows(indent int) []string {
	k := newSplashInk()
	key := fmt.Sprint(indent, ui.Profile(), k.ramp, k.text, k.dim, k.bg)
	brickMarks.Lock()
	defer brickMarks.Unlock()
	if brickMarks.key != key {
		brickMarks.key, brickMarks.rows = key, buildBrickMark(k, indent)
	}
	return brickMarks.rows
}

// brickMarks is the last brick wordmark built, under its key.
var brickMarks struct {
	sync.Mutex
	key  string
	rows []string
}

// buildBrickMark draws the brick wordmark in k's colours, indent cells in.
func buildBrickMark(k splashInk, indent int) []string {
	g := newPixels(indent+brickW, 8)
	for i, b := range bricks {
		g.set(indent+b.x, 1+b.y, k.brick(i), 0)
	}
	return g.rows()
}

// brickMarkFits reports whether the header has room for the brick wordmark.
func brickMarkFits(w, h int) bool { return w >= brickW+4 && h >= headMarkH }

// quant rounds a blend to eighths, so cooling bricks share a handful of colours.
func quant(f float64) float64 { return math.Round(clamp01(f)*8) / 8 }

// splashGeom is where the splash draws in a w by h window: the word's top left pixel, the
// ground's pixel row and the tagline's row. The word sits a little above the middle; the
// ground runs three pixels under it and the tagline two cells under that.
func splashGeom(w, h int) (mx, my, ground, tagRow int) {
	mx = (w - brickW) / 2
	my = max((h*2-brickH-14)/2+3, 1)
	ground = my + brickH + 3
	return mx, my, ground, ground/2 + 2
}

// splashView is the splash at t seconds in, exactly w by h cells.
func splashView(w, h int, t float64) string {
	k := newSplashInk()
	ph := h * 2
	g := newPixels(w, ph)
	mx, my, ground, tagRow := splashGeom(w, h)

	// The ground, drawn in from the middle.
	if f := clamp01(t / 0.5); f > 0 {
		half := int(float64(w) / 2 * (1 - math.Pow(1-f, 2)))
		for x := w/2 - half; x < w/2+half; x++ {
			g.set(x, ground, k.ground, 0)
		}
	}

	// Bricks fall into place, land hot and cool to their colour. The searchlight lifts them.
	for i, b := range bricks {
		u := (t - b.at + splashT.fall) / splashT.fall
		if u <= 0 {
			continue
		}
		rest := k.brick(i)
		x, y := float64(mx+b.x), float64(my+b.y)
		if u < 1 {
			y -= 9 * (1 - u) * (1 - u)
			g.setf(x, y, ui.Mix(k.hot, rest, 0.3), 2)
			continue
		}
		c := ui.Mix(k.hot, rest, quant((t-b.at)/splashT.cool))
		if t > splashT.sweep0 && t < splashT.sweep1 {
			s := (t - splashT.sweep0) / (splashT.sweep1 - splashT.sweep0)
			head := -12 + s*float64(brickW+24)
			d := math.Abs(float64(b.x) + 0.8*float64(b.y) - head)
			if d < 8 {
				c = ui.Mix(c, k.hot, quant(math.Pow(1-d/8, 1.5)))
			}
		}
		g.set(int(x), int(y), c, 2)
	}

	lines := g.rows()

	if tagRow < len(lines) {
		lines[tagRow] = taglineRow(k, w, t)
	}
	return strings.Join(lines, "\n")
}

// taglineRow is the tagline's row at t: typed in, centred, the newest letter in the accent and
// a caret after it.
func taglineRow(k splashInk, w int, t float64) string {
	tag := []rune(Tagline)
	if len(tag) > w {
		tag = tag[:w]
	}
	n := int(math.Round(float64(len(tag)) * clamp01((t-splashT.type0)/(splashT.type1-splashT.type0))))
	pad := strings.Repeat(" ", (w-len(tag))/2)
	line := pad + cellStyle(k.dim, "").Render(string(tag[:max(n-1, 0)]))
	if n > 0 {
		last := cellStyle(k.dim, "")
		if n < len(tag) {
			last = cellStyle(k.hot, "")
		}
		line += last.Render(string(tag[n-1]))
	}
	if t > splashT.type0-0.2 && t < splashT.type1+0.3 && int(t/0.26)%2 == 0 {
		line += cellStyle(k.rest, "").Render("▏")
	}
	return line
}
