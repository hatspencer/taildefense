package tui

import (
	"fmt"
	"image/color"
	"math"
	"strings"
	"sync"

	"charm.land/lipgloss/v2"
	"github.com/charmbracelet/colorprofile"
	"github.com/charmbracelet/x/ansi"

	"taildefense/internal/ui"
)

// The launcher's shared pieces of look. A screen builds its lines from these, so the screens
// stay one family: a status chip, a screen's title line, a list row picked out or not, a
// scroll track, and the width to lay out to. Each returns styled text that reads the same,
// without its colour, when colour is off; none adds the gutter, which the screen puts first.

// bodyWidth is the launcher column's width: what a screen lays its lines out to, rather than
// the window's. It is the whole window, or the part left of the watch (watch.go).
func (m *Model) bodyWidth() int { return m.layout().left }

// chip is a small status chip, a label and its value, such as "td abc1234" or "box
// 100.64.0.7": with colour on, two segments on the theme's surface, the label dim; with colour
// off, the two words. value is plain text: a style inside it would cut the surface short.
func chip(label, value string) string {
	if !colorOn() {
		return label + " " + value
	}
	return ui.StyleSurfaceDim.Render(" "+label) + ui.StyleSurfaceBold.Render(" "+value+" ")
}

// sectionTitle is a screen's title line: the title bold and, after two spaces, a note on it
// dim, such as "Help & links  each opens in your browser". An empty note leaves the title.
func sectionTitle(title, note string) string {
	if note == "" {
		return ui.StyleBold.Render(title)
	}
	return ui.StyleBold.Render(title) + "  " + ui.StyleDim.Render(note)
}

// selectMark is the mark before the row picked out in a list, and selectPad the room it takes
// before every other row, so the labels line up.
const (
	selectMark = "▶ "
	selectPad  = "  "
)

// selected is the row picked out in a list: the accent mark and the label in the accent,
// bold. label may carry a colour of its own (a red "Uninstall and remove everything").
func selected(label string) string {
	return ui.StyleAccent.Render(selectMark) + ui.StyleAccentBold.Render(label)
}

// plainItem is a row of a list not picked out, lined up with selected.
func plainItem(label string) string {
	return selectPad + label
}

// itemNote is the line under the row picked out that says what it does, dim, indented under
// the label.
func itemNote(note string) string {
	return selectPad + "  " + ui.StyleDim.Render(note)
}

// scrollbar is a thin track for the right edge of a list of total rows, height rows tall, the
// shown rows from at on: one cell per row, the thumb in the accent on a dim track. A list that
// fits has no track: every cell is a space.
func scrollbar(at, shown, total, height int) []string {
	out := make([]string, max(height, 0))
	if total <= shown || height <= 0 {
		for i := range out {
			out[i] = " "
		}
		return out
	}
	thumb := min(max(int(math.Round(float64(height*shown)/float64(total))), 1), height)
	top := 0
	if span := total - shown; span > 0 {
		top = int(math.Round(float64((height-thumb)*min(max(at, 0), span)) / float64(span)))
	}
	for i := range out {
		if i >= top && i < top+thumb {
			out[i] = ui.StyleAccent.Render("┃")
		} else {
			out[i] = ui.StyleDim.Render("│")
		}
	}
	return out
}

// withScrollbar puts a scrollbar on the last cell of rows laid out to width (bodyWidth, the
// gutter included), the shown rows from at on of total: each row cut to leave a blank cell
// and the track's.
func withScrollbar(rows []string, at, total, width int) []string {
	bar := scrollbar(at, len(rows), total, len(rows))
	out := make([]string, len(rows))
	for i, r := range rows {
		out[i] = padTo(ansi.Truncate(r, max(width-2, 1), "…"), width-1) + bar[i]
	}
	return out
}

// ink is a theme colour as a style's foreground, after ui.Color: nothing with colour off.
func ink(hex string) lipgloss.Style { return paint(hex, "", false) }

// paint is a style of a foreground and a background, each #rrggbb or "" for none, bold when
// bold. A frame draws many cells in few colours, so the styles are kept, under the profile
// they are drawn in: a style holds its colours already brought down to the terminal's.
func paint(fg, bg string, bold bool) lipgloss.Style {
	k := paintKey{fg, bg, bold, ui.Profile()}
	paints.Lock()
	defer paints.Unlock()
	st, ok := paints.m[k]
	if !ok {
		st = lipgloss.NewStyle()
		if fg != "" {
			st = st.Foreground(hexColor(fg))
		}
		if bg != "" {
			st = st.Background(hexColor(bg))
		}
		if bold {
			st = st.Bold(true)
		}
		paints.m[k] = st
	}
	return st
}

type paintKey struct {
	fg, bg string
	bold   bool
	p      colorprofile.Profile
}

var paints = struct {
	sync.Mutex
	m map[paintKey]lipgloss.Style
}{m: map[paintKey]lipgloss.Style{}}

// hexColor is ui.Color(hex), kept under the profile it was made for.
func hexColor(hex string) color.Color {
	k := hexKey{hex, ui.Profile()}
	hexColors.Lock()
	defer hexColors.Unlock()
	c, ok := hexColors.m[k]
	if !ok {
		c = ui.Color(hex)
		hexColors.m[k] = c
	}
	return c
}

type hexKey struct {
	hex string
	p   colorprofile.Profile
}

var hexColors = struct {
	sync.Mutex
	m map[hexKey]color.Color
}{m: map[hexKey]color.Color{}}

// themeKey names the colours the launcher draws in now: whether colour is on, the profile and
// the theme's palette. A look kept under it is drawn again when any of them changes.
func themeKey() string {
	return fmt.Sprint(colorOn(), ui.Profile(), ui.Background(), ui.AccentRamp, ui.ColorAccent, ui.ColorOnAccent,
		ui.ColorLink, ui.ColorGreen, ui.ColorRed, ui.ColorYellow, ui.ColorCyan, ui.ColorBlue, ui.ColorText,
		ui.ColorGray, ui.ColorSurface, ui.ColorBg)
}

// rampHex is the accent ramp's shade at frac (0 the darkest, 1 white-hot), as #rrggbb; the
// accent itself when the theme has no ramp.
func rampHex(frac float64) string {
	r := ui.AccentRamp
	if len(r) == 0 {
		return ui.Hex(ui.ColorAccent)
	}
	return ui.Hex(r[min(max(int(math.Round(frac*float64(len(r)-1))), 0), len(r)-1)])
}

// accentRest is where the accent sits on its ramp; accentGlow a few steps hotter and
// accentDeep a few cooler, the far ends the selected label's gradient may run to.
const (
	accentRest = 0.4
	accentGlow = 0.7
	accentDeep = 0.15
)

// glowHex is the far end of the selected label's gradient: the hotter shade on a dark
// background, the deeper one on a light, whichever stands further from the background.
func glowHex() string {
	hot, deep, bg := rampHex(accentGlow), rampHex(accentDeep), luma(ui.Background())
	if math.Abs(luma(hot)-bg) >= math.Abs(luma(deep)-bg) {
		return hot
	}
	return deep
}

// luma is a #rrggbb colour's rough brightness, 0 to 1.
func luma(hex string) float64 {
	var r, g, b int
	if _, err := fmt.Sscanf(strings.TrimPrefix(hex, "#"), "%02x%02x%02x", &r, &g, &b); err != nil {
		return 0
	}
	return (0.2126*float64(r) + 0.7152*float64(g) + 0.0722*float64(b)) / 255
}

// gradient draws s one cell at a time in a blend from one #rrggbb colour to another, in
// CIELAB (Lip Gloss's Blend1D), bold when bold. Plain s, bold or not, with colour off.
func gradient(s string, bold bool, from, to string) string {
	runes := []rune(s)
	if !colorOn() || len(runes) == 0 {
		return lipgloss.NewStyle().Bold(bold && colorOn()).Render(s)
	}
	cols := lipgloss.Blend1D(max(len(runes), 2), lipgloss.Color(from), lipgloss.Color(to))
	var b strings.Builder
	for i, r := range runes {
		b.WriteString(paint(colorHex(cols[i]), "", bold).Render(string(r)))
	}
	return b.String()
}

// colorHex is c as #rrggbb.
func colorHex(c color.Color) string {
	r, g, b, _ := c.RGBA()
	return fmt.Sprintf("#%02x%02x%02x", r>>8, g>>8, b>>8)
}

// signalChip is a chip with a status light before its label, such as the tailnet's green
// "● box 100.64.0.7": the light in its own colour (#rrggbb) on the surface. With colour off,
// the light and the two words.
func signalChip(light, lightHex, label, value string) string {
	if !colorOn() {
		return light + " " + label + " " + value
	}
	on := ui.StyleSurface.Foreground(ui.Color(lightHex))
	return on.Render(" "+light) + chip(label, value)
}

// toast is a short notice on the theme's surface, such as "copied: td join box": a green
// tick or, when bad, a red cross before the text. With colour off the mark and the text.
func toast(text string, bad bool) string {
	mark, c := "✔", ui.ColorGreen
	if bad {
		mark, c = "✘", ui.ColorRed
	}
	if !colorOn() {
		return mark + " " + text
	}
	return ui.StyleSurface.Foreground(ui.Color(ui.Hex(c))).Render(" "+mark+" ") + ui.StyleSurface.Render(text+" ")
}
