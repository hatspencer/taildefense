package tui

import (
	"fmt"
	"strings"
	"sync"

	"charm.land/lipgloss/v2"
	"github.com/charmbracelet/x/ansi"

	"taildefense/internal/ui"
)

// helpView is the launcher's own keys (Keys): the group named once, dim, on its first row,
// then each binding's keycap and what it does, in columns.
func (m *Model) helpView() []string {
	out := []string{gutter + sectionTitle("Keys", "any key closes"), ""}
	groupW, capW := 0, 0
	for _, k := range Keys {
		groupW = max(groupW, ansi.StringWidth(k.Group))
		capW = max(capW, keycapWidth(k.Keys))
	}
	last := ""
	for _, k := range Keys {
		g := ""
		if k.Group != last {
			g, last = k.Group, k.Group
		}
		out = append(out, gutter+padTo(ui.StyleDim.Render(g), groupW+2)+padTo(keycap(k.Keys), capW+2)+k.Help)
	}
	return out
}

// The help over the screen: with room, ? floats the keys in a bordered panel over the screen
// it was asked on, which stays in place dimmed, the watch still running beside it. A window
// with too little room for the panel and a margin round it gives the help the whole window.

// helpPanel is the keys in their panel, a row of air inside its top and bottom edges unless
// tight.
func (m *Model) helpPanel(tight bool) string {
	k := fmt.Sprint(tight, themeKey())
	helpPanels.Lock()
	defer helpPanels.Unlock()
	p, ok := helpPanels.m[k]
	if !ok {
		p = m.buildHelpPanel(tight)
		helpPanels.m[k] = p
	}
	return p
}

// helpPanels keeps the help's panels, which change only with the colours they are drawn in.
var helpPanels = struct {
	sync.Mutex
	m map[string]string
}{m: map[string]string{}}

// buildHelpPanel draws the panel helpPanel keeps.
func (m *Model) buildHelpPanel(tight bool) string {
	lines := m.helpView()
	for i, l := range lines {
		lines[i] = strings.TrimPrefix(l, gutter)
	}
	return lipgloss.NewStyle().
		Border(lipgloss.RoundedBorder()).
		BorderForeground(ui.StyleAccent.GetForeground()).
		Padding(boolInt(!tight), 2).
		Render(strings.Join(lines, "\n"))
}

// helpFloats is whether the panel fits a w by h window with a margin of two cells each side
// and a row above and below, the footer's row kept clear.
func helpFloats(panel string, w, h int) bool {
	return lipgloss.Width(panel)+4 <= w && lipgloss.Height(panel)+2 <= h-1
}

// floatHelp lays panel over base, a w by h frame, centred in the window. Everything under it
// but the footer, the column and the watch alike, is drawn at one dim brightness, where colour
// is on.
func floatHelp(base, panel string, w, h int) string {
	k := floated{base, panel, w, h, colorOn()}
	lastFloat.Lock()
	defer lastFloat.Unlock()
	if lastFloat.k != k {
		lastFloat.k, lastFloat.frame = k, buildFloatHelp(base, panel, w, h)
	}
	return lastFloat.frame
}

// floated is what a floated help frame is drawn from.
type floated struct {
	base, panel string
	w, h        int
	colour      bool
}

// lastFloat keeps the last floated frame: the watch stands still under the help, so the same
// frame is asked for again until a key or the window changes it.
var lastFloat struct {
	sync.Mutex
	k     floated
	frame string
}

// buildFloatHelp draws the frame floatHelp keeps.
func buildFloatHelp(base, panel string, w, h int) string {
	c := lipgloss.NewCanvas(w, h)
	c.Compose(lipgloss.NewLayer(base))
	if colorOn() {
		for y := range h - 1 {
			for x := range w {
				if cell := c.CellAt(x, y); cell != nil && !cell.IsZero() {
					*cell = fadeCell(*cell, watchDim)
				}
			}
		}
	}
	x := (w - lipgloss.Width(panel)) / 2
	y := max((h-lipgloss.Height(panel))/2, 0)
	c.Compose(lipgloss.NewCompositor(lipgloss.NewLayer(panel).X(x).Y(y).Z(1)))
	lines := strings.Split(c.Render(), "\n")
	for len(lines) < h {
		lines = append(lines, "")
	}
	return strings.Join(lines[:h], "\n")
}
