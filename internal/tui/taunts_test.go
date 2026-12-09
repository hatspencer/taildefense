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
		if !strings.Contains(f, "taunts         6 of 8 on ▸  (default)") {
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
	if m.screen != screenSettings || saved(t, config.KeyTaunts) != "(default) turtles,name,creep,brother,scum,bankruptcy" {
		t.Errorf("← on the taunts row: screen %v, %q", m.screen, saved(t, config.KeyTaunts))
	}
}

// A switch a line, with its words; each flip is saved at once; esc goes back to Settings.
func TestTheTauntsScreenFlipsAndSaves(t *testing.T) {
	m := settingsModel(t, config.KeyTaunts)
	m.width, m.height = 100, 40
	send(m, keyEnter)
	f := ansi.Strip(m.frame())
	for i, l := range game.TauntLines {
		state := "on"
		if game.DefaultTauntLines&(1<<i) == 0 {
			state = "off"
		}
		found := false
		for _, row := range strings.Split(f, "\n") {
			if strings.Contains(row, l.Name+" ") && strings.Contains(row, l.Text) && strings.Contains(row, " "+state+" ") ||
				strings.Contains(row, l.Name+" ") && strings.Contains(row, l.Text) && strings.Contains(row, " "+state+"  ") {
				found = true
			}
		}
		if !found {
			t.Errorf("no row for %s %q %s:\n%s", l.Name, l.Text, state, f)
		}
	}
	if !strings.Contains(f, "(default)") || !strings.Contains(f, "from your next join") {
		t.Errorf("the screen does not say where the value comes from or when it applies:\n%s", f)
	}
	// The first line, Fuck you!, is off by default: enter turns it on.
	send(m, keyEnter)
	if got := saved(t, config.KeyTaunts); got != "fuck-you,turtles,name,creep,brother,scum,bankruptcy" {
		t.Errorf("enter on fuck-you: %q", got)
	}
	// Down to starwarz, space: all eight.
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
	if got := saved(t, config.KeyTaunts); got != "fuck-you,turtles,name,creep,starwarz,brother,scum" {
		t.Errorf("← on bankruptcy: %q", got)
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
	if f := ansi.Strip(m.frame()); !strings.Contains(f, "0 of 8 on") {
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
	if f := ansi.Strip(m.frame()); !strings.Contains(f, "1 of 8 on ▸  (TAILDEFENSE_TAUNTS overrides)") {
		t.Errorf("no override on Settings:\n%s", f)
	}
	send(m, keyEnter)
	if f := ansi.Strip(m.frame()); !strings.Contains(f, "taunts = scum  (TAILDEFENSE_TAUNTS overrides)") {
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
