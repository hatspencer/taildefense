package tui

import (
	"slices"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"
)

// The menu is four groups in the order people want them, and up and down go through them as
// one list, round the ends.
func TestTheMenuIsGroupedAndOneList(t *testing.T) {
	m := menuModel(t)
	m.sess.Installed = true
	items := m.menu()
	want := []menuItem{itemHost, itemJoin, itemSettings, itemKeys, itemScreenshots, itemChangelog, itemDoctor, itemLinks,
		itemUpdate, itemUninstall, itemQuit}
	if !slices.Equal(items, want) {
		t.Fatalf("menu %v, want %v", items, want)
	}
	for i := 1; i < len(items); i++ {
		if menuGroup(items[i]) < menuGroup(items[i-1]) {
			t.Errorf("%v (group %d) after %v (group %d)", items[i], menuGroup(items[i]), items[i-1], menuGroup(items[i-1]))
		}
	}
	for i := range items {
		if m.cursor != i {
			t.Fatalf("down %d times: cursor %d", i, m.cursor)
		}
		send(m, tea.KeyPressMsg{Code: tea.KeyDown})
	}
	if m.cursor != 0 {
		t.Errorf("down from Quit: cursor %d, want Host a game", m.cursor)
	}
	send(m, tea.KeyPressMsg{Code: tea.KeyUp})
	if items[m.cursor] != itemQuit {
		t.Errorf("up from Host a game: %v, want Quit", items[m.cursor])
	}
}

// At 80x24, with a finished game's error and the restart offered, every item is on screen,
// with air before each group after the pair, and the pair's hints always shown.
func TestTheGroupedMenuFitsEightyByTwentyFour(t *testing.T) {
	isolate(t)
	lines := strings.Split(framePlain(Frame(Options{}, 80, 24, FrameMenu)), "\n")
	at := func(label string) int {
		for i, l := range lines {
			if strings.TrimSpace(strings.TrimPrefix(strings.TrimSpace(l), "▶")) == label {
				return i
			}
		}
		t.Fatalf("%q not on screen:\n%s", label, strings.Join(lines, "\n"))
		return -1
	}
	for _, label := range []string{"Host a game", "Join a game", "Settings", "Keys", "Screenshots", "Changelog", "Doctor",
		"Help & links", "Restart into the new td", "Uninstall", "Quit"} {
		at(label)
	}
	for _, label := range []string{"Settings", "Changelog", "Quit"} {
		if i := at(label); strings.TrimSpace(lines[i-1]) != "" {
			t.Errorf("no air before %s: %q", label, lines[i-1])
		}
	}
	if j := at("Join a game"); !strings.Contains(lines[j+1], "find games on your tailnet") {
		t.Errorf("Join a game's hint is not under it: %q", lines[j+1])
	}
}

// The look does not change with the cursor: the rows stay put while the bar moves.
func TestTheMenuLookHoldsAsTheCursorMoves(t *testing.T) {
	isolate(t)
	m := menuModel(t)
	m.width, m.height = 80, 24
	items := m.menu()
	first := menuLookFor(items, 0, m.height-len(m.header(80, m.height))-len(m.footer()))
	for i := range items {
		m.cursor = i
		if lk := menuLookFor(items, 0, m.height-len(m.header(80, m.height))-len(m.footer())); lk != first {
			t.Errorf("cursor on %v: look %+v, was %+v", items[i], lk, first)
		}
	}
}

// With motion, a move sends the bar on a spring: the launcher ticks, also in a window with no
// watch, until the bar is on its row, and then it stops asking for frames.
func TestTheSelectionGlidesAndSettles(t *testing.T) {
	withColour(t, true, true)
	m := menuModel(t)
	if m.watchShown() || m.animating() {
		t.Fatal("a narrow idle launcher animates")
	}
	if cmd := send(m, tea.KeyPressMsg{Code: tea.KeyDown}); cmd == nil || !m.ticking || !m.glide.moving {
		t.Fatalf("a move did not start the glide: command %v, ticking %v, moving %v", cmd != nil, m.ticking, m.glide.moving)
	}
	// A second move turns the bar under way; it starts no second loop.
	if cmd := send(m, tea.KeyPressMsg{Code: tea.KeyDown}); cmd != nil {
		t.Error("a move during the glide started a second tick")
	}
	t0, last := time.Unix(1000, 0), 0.0
	ticks := 0
	for ; m.glide.moving && ticks < 60; ticks++ {
		cmd := send(m, tickMsg(t0.Add(time.Duration(ticks+1)*glideTick)))
		if m.glide.pos < last {
			t.Errorf("tick %d: the bar went back from %.3f to %.3f", ticks, last, m.glide.pos)
		}
		last = m.glide.pos
		if m.glide.moving && cmd == nil {
			t.Fatalf("tick %d: the glide stopped asking for frames on its way", ticks)
		}
		if !m.glide.moving && (cmd != nil || m.ticking) {
			t.Errorf("settled, the launcher still ticks")
		}
	}
	if m.glide.moving || m.glideAt() != 2 {
		t.Fatalf("after %d ticks: moving %v at %.3f, want settled on 2", ticks, m.glide.moving, m.glideAt())
	}
	if d := time.Duration(ticks) * glideTick; d < 80*time.Millisecond || d > 250*time.Millisecond {
		t.Errorf("the glide took %v", d)
	}
}

// Without motion, or round the ends of the menu, the bar jumps, and nothing ticks.
func TestTheSelectionJumpsWithoutMotion(t *testing.T) {
	withColour(t, true, false)
	m := menuModel(t)
	if cmd := send(m, tea.KeyPressMsg{Code: tea.KeyDown}); cmd != nil || m.ticking || m.glide.moving || m.glideAt() != 1 {
		t.Errorf("without motion: command %v, ticking %v, moving %v, at %.2f", cmd != nil, m.ticking, m.glide.moving, m.glideAt())
	}
	withColour(t, true, true)
	m = menuModel(t)
	if cmd := send(m, tea.KeyPressMsg{Code: tea.KeyUp}); cmd != nil || m.glide.moving || m.glideAt() != float64(len(m.menu())-1) {
		t.Errorf("round the end: command %v, moving %v, at %.2f", cmd != nil, m.glide.moving, m.glideAt())
	}
	// Leaving the menu mid-glide ends it at the next tick.
	send(m, tea.KeyPressMsg{Code: tea.KeyUp})
	m.screen = screenSettings
	if cmd := send(m, tickMsg(time.Unix(1000, 0))); cmd != nil || m.glide.moving {
		t.Errorf("off the menu: command %v, moving %v", cmd != nil, m.glide.moving)
	}
}

// The status block puts the tailnet and td on one line when they fit, two when not, and
// the error after them whole.
func TestTheStatusBlock(t *testing.T) {
	isolate(t)
	wide := strings.Split(framePlain(Frame(Options{}, 120, 36, FrameMenu)), "\n")
	narrow := strings.Split(framePlain(Frame(Options{}, 80, 24, FrameMenu)), "\n")
	one := func(lines []string) bool {
		for _, l := range lines {
			if strings.Contains(l, "100.64.0.7") {
				return strings.Contains(l, "td abc1234")
			}
		}
		t.Fatal("no tailnet line")
		return false
	}
	if !one(wide) || !one(narrow) {
		t.Errorf("tailnet and td not on one line at 80 or 120 wide")
	}
	f := strings.Join(narrow, "\n")
	if !strings.Contains(f, "could not join pal: this host runs game protocol 2 and you run 1;") || !strings.Contains(f, "is older: td update") {
		t.Errorf("the error is not whole:\n%s", f)
	}
}
