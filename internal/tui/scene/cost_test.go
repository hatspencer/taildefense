package scene

import (
	"fmt"
	"testing"

	"taildefense/internal/ui"
)

// The cost of the watch is the cells a terminal has to redraw: every cell whose glyph or
// colours differ from the frame before. These tests count them, frame by frame, as a
// launcher would draw them, and say which layer changed: the sky (stars, the moon), weather
// fog, what gives light, the material itself (a moved pixel) or only the light on it.

// cellKey is a cell as the terminal sees it: its glyph and colours, as canvas.rows makes it.
func cellKey(c *canvas, x, r int) uint64 {
	ti, bi := 2*r*c.w+x, (2*r+1)*c.w+x
	top, bot := c.set[ti], c.set[bi]
	switch {
	case !top && !bot:
		return 0
	case !bot:
		return 1<<62 | uint64(c.out[ti])
	case !top:
		return 1<<62 | 1<<60 | uint64(c.out[bi])
	}
	return 1<<62 | 1<<61 | uint64(c.out[ti])<<24 | uint64(c.out[bi])
}

// costLayers are the causes a changed cell is put down to, in this order: the first layer that
// changed in either of its pixels.
var costLayers = []string{"sky", "weather fog", "glow", "material", "light"}

// cost is what a run of frames made a terminal redraw.
type cost struct {
	frames int
	secs   float64
	cells  int
	// calmSecs and calmCells are the same for the frames drawn while the scene was calm.
	calmSecs  float64
	calmCells int
	bytes     int
	byLayer   map[string]int
}

func (c cost) perSec(n int) float64 { return float64(n) / c.secs }

func (c cost) String() string {
	s := fmt.Sprintf("%.0f cells/s (calm %.0f/s over %.0f s), ~%.1f KB/s, %.1f frames/s:", c.perSec(c.cells),
		float64(c.calmCells)/max(c.calmSecs, 1e-9), c.calmSecs, c.perSec(c.bytes)/1024, c.perSec(c.frames))
	for _, l := range costLayers {
		s += fmt.Sprintf(" %s %.0f", l, c.perSec(c.byLayer[l]))
	}
	return s
}

// layerOf is which layer of pixel i differs between a and b: "light" when none does.
func layerOf(a, b *canvas, i int) string {
	switch {
	case a.back[i] != b.back[i] || a.backA[i] != b.backA[i]:
		return "sky"
	case a.haze[i] != b.haze[i]:
		return "weather fog"
	case a.emi[i] != b.emi[i] || a.emiA[i] != b.emiA[i]:
		return "glow"
	case a.mat[i] != b.mat[i] || a.matA[i] != b.matA[i]:
		return "material"
	}
	return "light"
}

// measure renders s at w by h cells for secs seconds of the scene, a frame every next() of
// scene time, and counts the cells that change from one frame to the next. Bytes are an
// estimate for a renderer that redraws only changed cells: a cursor move for each run of
// changed cells, a style when it differs from the cell before, three bytes a glyph.
func measure(s *Scene, w, h int, secs float64, next func(*Scene) float64) cost {
	inkCache.Lock()
	k, sgr := inkLocked()
	inkCache.Unlock()
	out := cost{byLayer: map[string]int{}}
	prev := s.frame(w, h, k)
	for out.secs < secs {
		calm := !s.Busy()
		dt := next(s)
		s.Step(dt)
		out.secs += dt
		out.frames++
		cur := s.frame(w, h, k)
		before := out.cells
		for r := 0; r < h; r++ {
			run := false
			var style uint64
			for x := 0; x < w; x++ {
				ka, kb := cellKey(prev, x, r), cellKey(cur, x, r)
				if ka == kb {
					run = false
					continue
				}
				out.cells++
				if !run {
					out.bytes += 8
					run = true
				}
				if kb&^(1<<60) != style {
					style = kb &^ (1 << 60)
					out.bytes += len(sgr[style][0]) + len(sgr[style][1])
					if _, ok := sgr[style]; !ok {
						e := escapes(style)
						out.bytes += len(e[0]) + len(e[1])
					}
				}
				out.bytes += 3
				for _, i := range [2]int{2*r*w + x, (2*r+1)*w + x} {
					if prev.out[i] != cur.out[i] || prev.set[i] != cur.set[i] {
						out.byLayer[layerOf(prev, cur, i)]++
						break
					}
				}
			}
		}
		if calm {
			out.calmSecs += dt
			out.calmCells += out.cells - before
		}
		prev = cur
	}
	return out
}

// every is a fixed frame interval.
func every(d float64) func(*Scene) float64 { return func(*Scene) float64 { return d } }

// adaptive is the launcher's clock: the full rate while the scene is busy, the calm one
// while it is not.
func adaptive(s *Scene) float64 {
	if s.Busy() {
		return 0.05
	}
	return CalmFrame.Seconds()
}

// launcherClock is the launcher's clock: the full rate while the scene is busy, the calm
// one while it is not (internal/tui/watch.go).
func launcherClock(s *Scene) float64 {
	if s.Busy() {
		return 0.05
	}
	return CalmFrame.Seconds()
}

// The watch beside an idle menu must be cheap for the terminal. A minute of the wall at the
// pane a 120 by 36 window gives, on the launcher's clock, redrew 635 cells a second before
// the calm clock (about 21 KB/s by measure's estimate, 23 KB/s measured live) and about 240
// after; its calm stretches redraw about 50. The budgets leave some room over that. The other
// modes are logged.
func TestTheWatchIsCheap(t *testing.T) {
	colour(t, ui.DefaultTheme, true)
	for _, m := range []Mode{ModeWall, ModeRadio, ModeCamp, ModeQuiet} {
		s := New(0x7d1ce5)
		s.SetMode(m)
		advance(s, 3)
		c := measure(s, 38, 35, 60, launcherClock)
		t.Logf("38x35 mode %d: %v", m, c)
		if m != ModeWall {
			continue
		}
		if got := c.perSec(c.cells); got > 300 {
			t.Errorf("the wall redraws %.0f cells a second, more than 300", got)
		}
		if got := float64(c.calmCells) / c.calmSecs; c.calmSecs < 10 || got > 90 {
			t.Errorf("the calm wall redraws %.0f cells a second over %.0f s, more than 90", got, c.calmSecs)
		}
	}
}
