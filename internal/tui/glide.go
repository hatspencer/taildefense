package tui

import (
	"math"
	"time"

	"github.com/charmbracelet/harmonica"
)

// The menu's selection in motion. A move up or down sends the accent bar beside the menu from
// the row it was on to the new one on a spring, in about 120 ms, and the new label brightens
// as the bar arrives. The glide runs on the launcher's clock (m.now, from the tick loop), so
// Frame and the goldens, which never tick, show it settled. Without motion the bar jumps, as a
// move across the ends of the menu (from Quit round to Host a game) always does.

// glideTick is the frame interval while the bar moves: a smooth slide needs more than the
// watch's 20 frames a second, for the few frames it lasts.
const glideTick = 16 * time.Millisecond

// glideDt is the spring's fixed step; a tick runs as many as the time it covers.
const glideDt = 1.0 / 240

// glideMaxStep is the most time one tick moves the bar, so a starved launcher ends the glide
// rather than skipping it.
const glideMaxStep = 0.1

// glideSpring is critically damped: no overshoot, settled in about 120 ms.
var glideSpring = harmonica.NewSpring(glideDt, 42, 1)

// glide is the bar's place, in menu rows (item indexes, not screen lines), and its speed.
type glide struct {
	pos, vel float64
	last     time.Time // the tick it was last stepped at, zero before the first
	moving   bool
}

// glideFrom starts the bar on its way from row from to the cursor, or puts it there at once
// without motion, or when the move went round the end of the menu.
func (m *Model) glideFrom(from int, wrapped bool) {
	if !motionOn() || wrapped || from == m.cursor {
		m.glide = glide{pos: float64(m.cursor)}
		return
	}
	if !m.glide.moving {
		// A new glide; one under way keeps its place and speed and turns to the new row.
		m.glide = glide{pos: float64(from), moving: true}
	}
}

// stepGlide moves the bar to tick t. It settles, and stops asking for frames, when it is on
// its row and nearly still, or when the menu is gone, motion is off or the terminal has lost
// focus.
func (m *Model) stepGlide(t time.Time) {
	g := &m.glide
	if !g.moving {
		return
	}
	target := float64(m.cursor)
	if m.screen != screenMenu || !motionOn() || !m.focused {
		*g = glide{pos: target}
		return
	}
	dt := glideTick.Seconds()
	if !g.last.IsZero() {
		dt = min(max(t.Sub(g.last).Seconds(), 0), glideMaxStep)
	}
	g.last = t
	for n := max(int(math.Round(dt/glideDt)), 1); n > 0; n-- {
		g.pos, g.vel = glideSpring.Update(g.pos, g.vel, target)
	}
	if math.Abs(g.pos-target) < 0.04 && math.Abs(g.vel) < 0.8 {
		*g = glide{pos: target}
	}
}

// glideAt is where the bar is drawn: its place while it moves, the cursor's row at rest.
func (m *Model) glideAt() float64 {
	if m.glide.moving {
		return m.glide.pos
	}
	return float64(m.cursor)
}
