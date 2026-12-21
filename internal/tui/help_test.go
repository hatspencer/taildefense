package tui

import (
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"
)

// With room, the help floats over the screen it was asked on; without, it has the window.
func TestTheHelpFloatsWhereItFits(t *testing.T) {
	isolate(t)
	withColour(t, true, false)
	for _, c := range []struct {
		w, h  int
		float bool
	}{{120, 36, true}, {104, 26, true}, {90, 30, true}, {80, 24, false}, {120, 20, false}} {
		f := framePlain(Frame(Options{}, c.w, c.h, FrameHelp))
		lines := strings.Split(strings.TrimSuffix(f, "\n"), "\n")
		if len(lines) != c.h {
			t.Errorf("%dx%d: %d lines", c.w, c.h, len(lines))
		}
		for i, l := range lines {
			if ansi.StringWidth(l) > c.w {
				t.Errorf("%dx%d line %d is %d wide", c.w, c.h, i, ansi.StringWidth(l))
			}
		}
		floats := strings.Contains(f, "╭") && !strings.Contains(f, "launcher keys")
		if floats != c.float || !strings.Contains(f, "ctrl+c ctrl+z") {
			t.Errorf("%dx%d: floats %v, want %v:\n%s", c.w, c.h, floats, c.float, f)
		}
		// The footer's last words, before the watch's caption at its right end.
		if foot := lines[len(lines)-1]; !strings.Contains(foot, "any key closes") {
			t.Errorf("%dx%d: the footer does not say what closes the help:\n%s", c.w, c.h, f)
		}
	}
	// Any key closes it, and the screen under it is the one it was asked on.
	m := wideModel(t)
	m.screen = screenJoin
	send(m, tea.KeyPressMsg{Code: '?', Text: "?"})
	if !m.help || !strings.Contains(ansi.Strip(m.frame()), "Join a game") {
		t.Fatalf("help over join:\n%s", ansi.Strip(m.frame()))
	}
	send(m, tea.KeyPressMsg{Code: 'x', Text: "x"})
	if m.help || m.screen != screenJoin {
		t.Errorf("a key left help %v on screen %v", m.help, m.screen)
	}
}

// The watch stands still under the floating help, so the dimmed frame is drawn once, and it
// moves again when the help closes.
func TestTheWatchStandsStillUnderTheHelp(t *testing.T) {
	isolate(t)
	colourful(t)
	withColour(t, true, true)
	m := shiftModel(t, 120, 36)
	now := time.Now()
	tick := func() string {
		now = now.Add(watchTick)
		send(m, tickMsg(now))
		return m.View().Content
	}
	moved := func() bool {
		first := tick()
		for range 200 {
			if tick() != first {
				return true
			}
		}
		return false
	}
	if !moved() {
		t.Fatal("the watch does not move on the menu")
	}
	send(m, tea.KeyPressMsg{Code: '?', Text: "?"})
	// The tick that was on its way arrives, and the clock stops with it.
	if cmd := send(m, tickMsg(now.Add(watchTick))); !m.help || cmd != nil || m.animating() {
		t.Fatalf("the clock runs under the help with nothing to move (help %v, animating %v)", m.help, m.animating())
	}
	if cmd := send(m, tea.KeyPressMsg{Code: '?', Text: "?"}); m.help || cmd == nil {
		t.Fatalf("closing the help must start the clock again (help %v, cmd nil %v)", m.help, cmd == nil)
	}
	if !moved() {
		t.Error("the watch does not move again after the help closed")
	}
}
