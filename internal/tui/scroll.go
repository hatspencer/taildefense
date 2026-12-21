package tui

import (
	"fmt"
	"strings"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"

	"taildefense/internal/ui"
)

// The reading screens' shared pieces: the scroller under the Changelog, Doctor and Keys
// screens, and the keycap that draws a key wherever the launcher names one in a list.

// scrollPage is how far pgup and pgdn move a list, in lines.
const scrollPage = 10

// scrollKey moves a list's first shown line, at, by a key: a line up or down, a page, or to
// the top. It reports whether the key was one of those. The view stops at at the end, since
// only the view knows how many lines show; a mouse wheel arrives as the arrows.
func scrollKey(k tea.KeyPressMsg, at *int) bool {
	switch {
	case is(k, keys.Up):
		*at = max(*at-1, 0)
	case is(k, keys.Down):
		*at = max(*at, 0) + 1
	case is(k, keys.PageUp):
		*at = max(*at-scrollPage, 0)
	case is(k, keys.PageDown):
		*at = max(*at, 0) + scrollPage
	case is(k, keys.Top):
		*at = 0
	default:
		return false
	}
	return true
}

// scrollList is a list of lines that may be longer than its room: each line, and the item it
// belongs to (-1 for a line of none, such as a heading or a gap), so the position note can
// count items, not lines.
type scrollList struct {
	rows  []string
	items []int
	total int    // the items in the whole list
	noun  string // what an item is, plural: "commits", "keys"
}

// add appends a line of item i (-1 for none).
func (l *scrollList) add(row string, i int) {
	l.rows = append(l.rows, row)
	l.items = append(l.items, i)
}

// view is the list in room lines, from line *at on, *at kept in bounds. A list that fits is
// its lines as they are. One that does not has a thin scroll track at the right edge of
// width, and under it a dim note of the items in view, "commits 4–12 of 24", when room has
// a line to spare for it.
func (l *scrollList) view(at *int, room, width int) []string {
	if room <= 0 {
		return nil
	}
	if len(l.rows) <= room {
		*at = 0
		return l.rows
	}
	shown := room
	if room >= 3 {
		shown-- // the note's line
	}
	*at = min(max(*at, 0), len(l.rows)-shown)
	out := withScrollbar(l.rows[*at:*at+shown], *at, len(l.rows), width)
	if shown < room {
		out = append(out, gutter+"  "+ui.StyleDim.Render(l.note(*at, *at+shown)))
	}
	return out
}

// note says which items lines from to to show: the first and last item seen, of all.
func (l *scrollList) note(from, to int) string {
	lo, hi := -1, -1
	for _, i := range l.items[from:to] {
		if i < 0 {
			continue
		}
		if lo < 0 || i < lo {
			lo = i
		}
		hi = max(hi, i)
	}
	if lo < 0 {
		return fmt.Sprintf("%d %s", l.total, l.noun)
	}
	return fmt.Sprintf("%s %d–%d of %d", l.noun, lo+1, hi+1, l.total)
}

// keycap draws a key as the launcher names it in a list: the key's text on the theme's
// surface, a cell of room each side, like the top of a key. A trailing "hold", "twice" or
// "tap" says how it is pressed, so it stays outside the cap, dim. With colour off it is the
// text alone, which its own column keeps legible.
func keycap(k string) string {
	how := ""
	for _, w := range []string{" hold", " twice", " tap"} {
		if strings.HasSuffix(k, w) {
			k, how = strings.TrimSuffix(k, w), w
			break
		}
	}
	if !colorOn() {
		return k + how
	}
	return ui.StyleSurfaceBold.Render(" "+k+" ") + ui.StyleDim.Render(how)
}

// keycapWidth is the cells keycap(k) takes.
func keycapWidth(k string) int { return ansi.StringWidth(keycap(k)) }

// hanging wraps text to width and indents every line after the first by indent cells, for a
// line whose first part sits in a column before it. A last line of one word is wrapped away:
// the lines are wrapped a little narrower, as many of them, until the last has two words.
func hanging(text string, width, indent int) []string {
	width = max(width, 8)
	lines := wrapped(text, width)
	if n := len(lines); n > 1 && widow(lines[n-1]) {
		for w := width - 1; w >= width*2/3; w-- {
			try := wrapped(text, w)
			if len(try) != n {
				break
			}
			if !widow(try[n-1]) {
				lines = try
				break
			}
		}
	}
	for i := 1; i < len(lines); i++ {
		lines[i] = strings.Repeat(" ", indent) + lines[i]
	}
	return lines
}

// wrapped is text wrapped to width, as lines.
func wrapped(text string, width int) []string {
	return strings.Split(ansi.Wrap(text, width, ""), "\n")
}

// widow is whether a wrapped line is one word alone.
func widow(line string) bool {
	return !strings.Contains(strings.TrimSpace(ansi.Strip(line)), " ")
}
