package tui

import (
	"fmt"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"
	uv "github.com/charmbracelet/ultraviolet"
	"github.com/charmbracelet/x/ansi"
)

// Bubble Tea v2.3.0 and later draw only the rows of a frame whose string changed, as long as
// every changed row stands alone (uv.IndependentLine) and at most nine rows in ten changed.
// One row that leaves a style open sends every frame down the whole draw, and nothing on the
// screen shows it. These tests pin both conditions for the launcher's frames.

// standAlone fails for each row of frame that the renderer could not draw by itself.
func standAlone(t *testing.T, what, frame string) {
	t.Helper()
	rows := strings.Split(frame, "\n")
	for y, row := range rows {
		for _, m := range []uv.WidthMethod{ansi.WcWidth, ansi.GraphemeWidth} {
			if !uv.IndependentLine(m, row, y == len(rows)-1) {
				t.Errorf("%s: row %d does not stand alone: %q", what, y, row)
				return
			}
		}
	}
}

func TestEveryRowStandsAlone(t *testing.T) {
	isolate(t)
	colourful(t)
	withColour(t, true, true)
	for _, size := range [][2]int{{80, 24}, {120, 36}, {170, 45}} {
		for _, view := range allViews {
			standAlone(t, view, Frame(Options{}, size[0], size[1], view))
		}
	}
	// The live watch on each of its pictures, and the help panel over it.
	for name, set := range map[string]func(m *Model){
		"menu":     func(m *Model) {},
		"join":     func(m *Model) { m.screen, m.scanned = screenJoin, true; fourGames(m) },
		"settings": func(m *Model) { m.screen = screenSettings },
		"doctor":   func(m *Model) { m.screen = screenDoctor },
		"help":     func(m *Model) { m.help = true },
	} {
		m := shiftModel(t, 120, 36)
		set(m)
		m.followScreen()
		now := time.Now()
		for i := range 120 {
			now = now.Add(watchTick)
			send(m, tickMsg(now))
			standAlone(t, fmt.Sprintf("%s, tick %d", name, i), m.View().Content)
		}
	}
	// A screen change and the way back, while they move.
	m := shiftModel(t, 120, 36)
	for _, k := range []tea.KeyPressMsg{keyEnter, {Code: tea.KeyEscape}} {
		for i, f := range shiftFrames(m, k) {
			standAlone(t, fmt.Sprintf("moving, frame %d", i), f)
		}
	}
}

// The watch on the menu must leave rows as they were: a frame that changes more than nine
// rows in ten gets the whole draw, and the one after it too.
func TestTheWatchLeavesRowsAsTheyWere(t *testing.T) {
	isolate(t)
	colourful(t)
	withColour(t, true, true)
	m := shiftModel(t, 120, 36)
	now := time.Now()
	last := strings.Split(m.View().Content, "\n")
	whole, changed, frames := 0, 0, 0
	for range 60 * 20 { // a minute of the wall
		now = now.Add(watchTick)
		send(m, tickMsg(now))
		rows := strings.Split(m.View().Content, "\n")
		n := 0
		for y := range rows {
			if y >= len(last) || rows[y] != last[y] {
				n++
			}
		}
		if n*10 > len(rows)*9 {
			whole++
		}
		changed += n
		frames++
		last = rows
	}
	t.Logf("rows changed per frame: %.1f of %d; whole draws: %d of %d", float64(changed)/float64(frames), len(last), whole, frames)
	if whole*50 > frames {
		t.Errorf("%d of %d frames changed more than nine rows in ten: the renderer draws those whole", whole, frames)
	}
	if changed*2 > frames*len(last) {
		t.Errorf("a frame changes %.1f of %d rows on average: the watch should leave most rows as they were", float64(changed)/float64(frames), len(last))
	}
}
