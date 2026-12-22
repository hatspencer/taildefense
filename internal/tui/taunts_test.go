package tui

import (
	"strings"
	"testing"

	"github.com/charmbracelet/x/ansi"

	"taildefense/internal/config"
	"taildefense/internal/game"
)

// TAUNTS is a row in Settings that opens the Taunts screen, not a field to type the list in:
// it shows how many lines are on, and enter, space or → opens it.
func TestTheTauntsRowOpensItsScreen(t *testing.T) {
	for name, k := range map[string]any{"enter": keyEnter, "space": keySpace, "right": keyRight, "l": typed('l')} {
		m := settingsModel(t, config.KeyTaunts)
		m.width, m.height = 100, 40
		f := ansi.Strip(m.frame())
		if !strings.Contains(f, "taunts             12 of 14 on ▸") || strings.Contains(f, "taunts •") {
			t.Errorf("the taunts row:\n%s", f)
		}
		if strings.Contains(f, "turtles,name") {
			t.Errorf("the raw value is on Settings:\n%s", f)
		}
		send(m, k)
		if m.screen != screenTaunts || m.editing {
			t.Errorf("%s on the taunts row: screen %v editing %v", name, m.screen, m.editing)
		}
	}
	// ← does nothing there, and saves nothing.
	m := settingsModel(t, config.KeyTaunts)
	send(m, keyLeft)
	if m.screen != screenSettings || saved(t, config.KeyTaunts) != "(default) turtles,name,creep,brother,scum,bankruptcy,cookie,britney,christmas,english,lobby,loot" {
		t.Errorf("← on the taunts row: screen %v, %q", m.screen, saved(t, config.KeyTaunts))
	}
}

// A switch a line, with its words; each flip is saved at once; esc goes back to Settings.
func TestTheTauntsScreenFlipsAndSaves(t *testing.T) {
	m := settingsModel(t, config.KeyTaunts)
	m.width, m.height = 120, 40
	send(m, keyEnter)
	f := ansi.Strip(m.frame())
	for i, l := range game.TauntLines {
		// A filled mark before the name is on, a ring off.
		state := "● "
		if game.DefaultTauntLines&(1<<i) == 0 {
			state = "○ "
		}
		found := false
		for _, row := range strings.Split(f, "\n") {
			if strings.Contains(row, state+l.Name+" ") && strings.Contains(row, l.Text) {
				found = true
			}
		}
		if !found {
			t.Errorf("no row for %s %q %s:\n%s", l.Name, l.Text, state, f)
		}
	}
	if !strings.Contains(f, "12 of 14 on · default") || !strings.Contains(f, "from your next join") {
		t.Errorf("the screen does not say where the value comes from or when it applies:\n%s", f)
	}
	// The first line, Fuck you!, is off by default: enter turns it on.
	send(m, keyEnter)
	if got := saved(t, config.KeyTaunts); got != "fuck-you,turtles,name,creep,brother,scum,bankruptcy,cookie,britney,christmas,english,lobby,loot" {
		t.Errorf("enter on fuck-you: %q", got)
	}
	// Down to starwarz, space: all fourteen.
	for range 4 {
		send(m, keyDown)
	}
	send(m, keySpace)
	if got := saved(t, config.KeyTaunts); got != "all" {
		t.Errorf("space on starwarz: %q", got)
	}
	if m.bad || !strings.Contains(m.notice, "saved taunts = all") {
		t.Errorf("notice %q bad %v", m.notice, m.bad)
	}
	// ← and → flip too; up wraps to the last line.
	send(m, keyLeft)
	send(m, keyRight)
	send(m, typed('k'))
	send(m, typed('k'))
	send(m, typed('k'))
	send(m, typed('k'))
	send(m, typed('k'))
	send(m, keyLeft)
	if m.tcursor != game.NumTauntLines-1 {
		t.Errorf("up from the first line: line %d", m.tcursor)
	}
	if got := saved(t, config.KeyTaunts); got != "fuck-you,turtles,name,creep,starwarz,brother,scum,bankruptcy,cookie,britney,christmas,english,lobby" {
		t.Errorf("← on loot: %q", got)
	}
	// Every line off is a choice too.
	for i := range game.NumTauntLines {
		m.tcursor = i
		if m.prefs.Taunts()&(1<<i) != 0 {
			send(m, keyEnter)
		}
	}
	if got := saved(t, config.KeyTaunts); got != "none" {
		t.Errorf("every line off: %q", got)
	}
	send(m, keyEsc)
	if m.screen != screenSettings {
		t.Errorf("esc: screen %v", m.screen)
	}
	if f := ansi.Strip(m.frame()); !strings.Contains(f, "0 of 14 on") {
		t.Errorf("back on Settings:\n%s", f)
	}
	if got := ansi.Strip(strings.Join(m.footer(), "")); !strings.Contains(got, "→ enter open") {
		t.Errorf("the taunts row's footer: %q", got)
	}
}

// TAILDEFENSE_TAUNTS in the shell is said on the screen, and a flip saved with the warning that
// the shell's value still wins.
func TestTheTauntsScreenSaysTheEnvironmentOverrides(t *testing.T) {
	m := settingsModel(t, config.KeyTaunts)
	t.Setenv("TAILDEFENSE_TAUNTS", "scum")
	m.prefs.Reload()
	m.width, m.height = 100, 40
	if f := ansi.Strip(m.frame()); !strings.Contains(f, "taunts ◆") || !strings.Contains(f, "1 of 14 on ▸") ||
		!strings.Contains(f, "TAILDEFENSE_TAUNTS overrides it in this shell") {
		t.Errorf("no override on Settings:\n%s", f)
	}
	send(m, keyEnter)
	if f := ansi.Strip(m.frame()); !strings.Contains(f, "1 of 14 on · TAILDEFENSE_TAUNTS overrides them in this shell") {
		t.Errorf("no override on the Taunts screen:\n%s", f)
	}
	send(m, keyEnter)
	if !m.bad || !strings.Contains(m.notice, "TAILDEFENSE_TAUNTS overrides it") {
		t.Errorf("notice %q bad %v", m.notice, m.bad)
	}
	t.Setenv("TAILDEFENSE_TAUNTS", "")
	if got := saved(t, config.KeyTaunts); got != "fuck-you,scum" {
		t.Errorf("saved %q", got)
	}
}

// At 80x24 every line is in view at once, and so are what the last flip said and the footer
// under it. With an error over the header, or a shorter window, the lines scroll, saying so
// each way, and every line is still reached with the cursor's line and the notice in view.
func TestTheTauntsScreenReachesEveryLineAndKeepsTheNoticeIn80x24(t *testing.T) {
	for _, h := range []int{24, 20} {
		m := settingsModel(t, config.KeyTaunts)
		m.width, m.height = 80, h
		send(m, keyEnter)
		send(m, keyEnter)
		seen := map[string]bool{}
		for i := range game.NumTauntLines + 1 {
			f := ansi.Strip(m.frame())
			if n := len(strings.Split(strings.TrimRight(f, "\n"), "\n")); n > h {
				t.Errorf("80x%d line %d: %d rows", h, m.tcursor, n)
			}
			cur := false
			for _, row := range strings.Split(f, "\n") {
				for _, l := range game.TauntLines {
					if strings.Contains(row, l.Text) {
						seen[l.Name] = true
					}
				}
				// The mark, the line's switch and its name together: ▶ ● fuck-you
				name := " " + game.TauntLines[m.tcursor].Name + " "
				if strings.Contains(row, "▶ ●"+name) || strings.Contains(row, "▶ ○"+name) {
					cur = true
				}
			}
			if !cur {
				t.Errorf("80x%d step %d: the cursor's line %s is not in view:\n%s", h, i, game.TauntLines[m.tcursor].Name, f)
			}
			if !strings.Contains(f, "saved taunts = ") || !strings.Contains(f, "↑↓ move") {
				t.Errorf("80x%d step %d: the notice or the footer is cut:\n%s", h, i, f)
			}
			send(m, keyDown)
		}
		if f := ansi.Strip(m.frame()); h == 24 {
			for _, l := range game.TauntLines {
				if !strings.Contains(f, l.Text) {
					t.Errorf("80x24: %q is not in view with the rest:\n%s", l.Text, f)
				}
			}
		}
		if len(seen) != game.NumTauntLines {
			t.Errorf("80x%d: only %d of %d lines seen walking down: %v", h, len(seen), game.NumTauntLines, seen)
		}
		m.tcursor = 0
		top := ansi.Strip(m.frame())
		m.tcursor = game.NumTauntLines - 1
		bottom := ansi.Strip(m.frame())
		scrolls := strings.Contains(top, "↓ more") && !strings.Contains(top, "↑ more") &&
			strings.Contains(bottom, "↑ more") && !strings.Contains(bottom, "↓ more")
		if want := h < 24; scrolls != want {
			t.Errorf("80x%d scrolls %v, want %v:\n%s\n%s", h, scrolls, want, top, bottom)
		}
	}
}

// f makes the line under the cursor the favourite, saved at once, and on the favourite goes
// back to random. A star marks it; the title and the TAUNTS row in Settings say what a double
// tap of J does, also when the favourite is off or no line is on, in a short window too.
func TestTheTauntsScreenPicksTheFavourite(t *testing.T) {
	for _, size := range [][2]int{{120, 40}, {80, 24}, {80, 20}} {
		m := settingsModel(t, config.KeyTaunts)
		m.width, m.height = size[0], size[1]
		send(m, keyEnter)
		says := func(when, title string) {
			t.Helper()
			f := ansi.Strip(m.frame())
			if !strings.Contains(f, title) {
				t.Errorf("%v %s: no %q:\n%s", size, when, title, f)
			}
			for _, row := range strings.Split(f, "\n") {
				if ansi.StringWidth(row) > size[0] {
					t.Errorf("%v %s: too wide: %q", size, when, row)
				}
			}
		}
		if f := ansi.Strip(m.frame()); strings.Contains(f, "★") {
			t.Errorf("%v: a star with no favourite:\n%s", size, f)
		}
		m.tcursor = 7
		send(m, typed('f'))
		if got := saved(t, config.KeyTauntFav); got != "bankruptcy" {
			t.Errorf("f on bankruptcy: %q", got)
		}
		says("on", "J twice: ★ bankruptcy")
		says("on", "● bankruptcy ★")
		send(m, keyEnter)
		says("off", "J twice: random, as ★ bankruptcy is off")
		says("off", "○ bankruptcy ★")
		if got := saved(t, config.KeyTauntFav); got != "bankruptcy" {
			t.Errorf("turning the line off changed the favourite: %q", got)
		}
		send(m, keyEsc)
		says("off, in Settings", "11 of 14 on · ★ bankruptcy is off ▸")
		send(m, keyEnter)
		if _, err := config.Set(config.KeyTaunts, "none"); err != nil {
			t.Fatal(err)
		}
		m.prefs.Reload()
		says("no line on", "J twice: nothing, every line is off")
		m.tcursor = 7
		send(m, typed('f'))
		if got := saved(t, config.KeyTauntFav); got != "random" {
			t.Errorf("f on the favourite: %q", got)
		}
	}
}
