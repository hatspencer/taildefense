package tui

import (
	"fmt"
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"

	"taildefense/internal/cli"
)

// listOf is a scrollList of n items, one line each.
func listOf(n int) *scrollList {
	l := &scrollList{total: n, noun: "rows"}
	for i := range n {
		l.add(fmt.Sprintf("row %d", i+1), i)
	}
	return l
}

// A list that fits is its lines, from the top, with no track and no note.
func TestScrollListShortFits(t *testing.T) {
	at := 5
	got := listOf(4).view(&at, 10, 40)
	if at != 0 || len(got) != 4 || got[0] != "row 1" || got[3] != "row 4" {
		t.Errorf("at %d, lines %q", at, got)
	}
}

// A long list shows room lines: room-1 of it and a note of the items in view, kept in bounds
// at both ends.
func TestScrollListLongStaysInBounds(t *testing.T) {
	l := listOf(30)
	for _, c := range []struct {
		at, room, wantAt int
		note             string
	}{
		{0, 10, 0, "rows 1–9 of 30"},
		{-3, 10, 0, "rows 1–9 of 30"},
		{5, 10, 5, "rows 6–14 of 30"},
		{1000, 10, 21, "rows 22–30 of 30"},
		{1000, 3, 28, "rows 29–30 of 30"},
	} {
		at := c.at
		got := l.view(&at, c.room, 40)
		if at != c.wantAt || len(got) != c.room {
			t.Errorf("at %d room %d: at %d, %d lines, want %d and %d", c.at, c.room, at, len(got), c.wantAt, c.room)
		}
		if note := strings.TrimSpace(ansi.Strip(got[len(got)-1])); note != c.note {
			t.Errorf("at %d room %d: note %q, want %q", c.at, c.room, note, c.note)
		}
		for i, r := range got {
			if w := ansi.StringWidth(r); w > 40 {
				t.Errorf("at %d room %d: line %d is %d wide", c.at, c.room, i, w)
			}
		}
	}
}

// Too little room for a note: the lines alone; no room: nothing.
func TestScrollListTinyRoom(t *testing.T) {
	l := listOf(30)
	for room := range 3 {
		at := 1000
		got := l.view(&at, room, 40)
		if len(got) != room {
			t.Errorf("room %d: %d lines", room, len(got))
		}
		if room > 0 && !strings.HasPrefix(ansi.Strip(got[room-1]), fmt.Sprintf("row %d", 30)) {
			t.Errorf("room %d, at the end: last line %q", room, ansi.Strip(got[room-1]))
		}
	}
}

// The note counts items, not lines: headings between them are not counted.
func TestScrollListNoteCountsItems(t *testing.T) {
	l := &scrollList{total: 3, noun: "commits"}
	for i := range 3 {
		l.add("a day", -1)
		l.add(fmt.Sprintf("commit %d", i), i)
		l.add("", -1)
	}
	at := 0
	got := l.view(&at, 4, 40)
	if note := strings.TrimSpace(ansi.Strip(got[3])); note != "commits 1–1 of 3" {
		t.Errorf("note %q", note)
	}
}

// The scroll keys move a line, a page, or to the top, never above it; others are not theirs.
func TestScrollKey(t *testing.T) {
	pgup, pgdn := tea.KeyPressMsg{Code: tea.KeyPgUp}, tea.KeyPressMsg{Code: tea.KeyPgDown}
	home := tea.KeyPressMsg{Code: tea.KeyHome}
	for _, c := range []struct {
		from int
		k    tea.KeyPressMsg
		want int
	}{
		{0, typed('j'), 1}, {0, keyTab, 1}, {3, typed('k'), 2}, {0, typed('k'), 0},
		{-1, typed('j'), 1}, {0, pgdn, scrollPage}, {4, pgup, 0}, {25, pgup, 25 - scrollPage},
		{17, home, 0}, {17, typed('g'), 0},
	} {
		at := c.from
		if !scrollKey(c.k, &at) || at != c.want {
			t.Errorf("%s from %d: %d, want %d", c.k.String(), c.from, at, c.want)
		}
	}
	at := 7
	if scrollKey(typed('r'), &at) || scrollKey(keyEsc, &at) || at != 7 {
		t.Errorf("r or esc scrolled: %d", at)
	}
}

// The changelog, the checks and the keys each scroll to their end and back with the keys,
// and their frames stay the window's size at a tiny height.
func TestReadingScreensScroll(t *testing.T) {
	isolate(t)
	for _, view := range []string{FrameChangelog, FrameDoctor, FrameKeys} {
		for _, size := range [][2]int{{80, 24}, {60, 8}, {30, 6}, {120, 12}} {
			f := Frame(Options{}, size[0], size[1], view)
			lines := strings.Split(f, "\n")
			if len(lines) != size[1] {
				t.Errorf("%s %dx%d: %d lines", view, size[0], size[1], len(lines))
			}
			for i, l := range lines {
				if w := ansi.StringWidth(l); w > size[0] {
					t.Errorf("%s %dx%d: line %d is %d wide", view, size[0], size[1], i, w)
				}
			}
		}
	}
	m := newModel(Options{Session: NewSession(nil), NoSplash: true})
	m.width, m.height, m.screen = 80, 24, screenKeys
	for range 100 {
		send(m, tea.KeyPressMsg{Code: tea.KeyPgDown})
		m.frame()
	}
	end := m.kscroll
	if end == 0 || !strings.Contains(ansi.Strip(m.frame()), fmt.Sprintf("of %d", len(cli.GameKeys))) {
		t.Errorf("keys at the end: scroll %d\n%s", end, ansi.Strip(m.frame()))
	}
	send(m, typed('k'))
	if m.kscroll != end-1 {
		t.Errorf("up from the end: %d, want %d", m.kscroll, end-1)
	}
	send(m, tea.KeyPressMsg{Code: tea.KeyHome})
	if m.kscroll != 0 {
		t.Errorf("home: %d", m.kscroll)
	}
}
