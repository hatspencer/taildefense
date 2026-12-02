package tui

import (
	"slices"
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"

	"taildefense/internal/cli"
)

// Uninstall is the last item above Quit, below Support taildefense, which follows the update
// item (or Restart when that is there instead), and only for an installed td: one run from a checkout has nothing to remove.
func TestUninstallIsBelowUpdateWhenInstalled(t *testing.T) {
	m := menuModel(t)
	if slices.Contains(m.menu(), itemUninstall) {
		t.Errorf("not installed, the menu offers to uninstall: %v", m.menu())
	}
	if got := ansi.Strip(strings.Join(m.menuView(80), "\n")); strings.Contains(got, "Uninstall") {
		t.Errorf("not installed, the menu shows Uninstall:\n%s", got)
	}

	m.sess.Installed = true
	items := m.menu()
	if n := len(items); n < 4 || items[n-4] != itemUpdate || items[n-3] != itemSupport || items[n-2] != itemUninstall || items[n-1] != itemQuit {
		t.Errorf("menu = %v, want ... Update, Support, Uninstall, Quit", items)
	}
	m.sess.setUpdate(cli.SelfUpdate{State: cli.UpdateUpdated, Version: "abc1234", After: "def5678"})
	items = m.menu()
	if n := len(items); items[n-4] != itemRestart || items[n-3] != itemSupport || items[n-2] != itemUninstall || items[n-1] != itemQuit {
		t.Errorf("menu after an update = %v, want ... Restart, Support, Uninstall, Quit", items)
	}
	if !NewSession(&cli.UpdateChecker{}).Installed || NewSession(nil).Installed {
		t.Error("a session is installed exactly when it has an update checker")
	}
}

// uninstallScreen is an installed td's launcher, on the uninstall screen Uninstall opens.
func uninstallScreen(t *testing.T) *Model {
	t.Helper()
	m := menuModel(t)
	m.sess.Installed = true
	m.cursor = slices.Index(m.menu(), itemUninstall)
	if cmd := send(m, keyEnter); cmd != nil || m.screen != screenUninstall || m.ucursor != uninstallCancel {
		t.Fatalf("Uninstall did not ask: screen %v, choice %d", m.screen, m.ucursor)
	}
	return m
}

func TestUninstallOffersThreeChoicesCancelFirst(t *testing.T) {
	m := uninstallScreen(t)
	m.width, m.height = 80, 24
	frame := ansi.Strip(m.frame())
	for _, want := range []string{"▶ Cancel", "Uninstall, keep my settings", "settings and screenshots stay",
		"Uninstall and remove everything", "settings, screenshots, browser profiles", "esc cancel"} {
		if !strings.Contains(frame, want) {
			t.Errorf("uninstall screen lacks %q:\n%s", want, frame)
		}
	}
	// Cancel, picked out from the start, is what enter does first; so do esc and q, from any choice.
	for name, keys := range map[string][]tea.KeyPressMsg{
		"enter": {keyEnter}, "space": {keySpace}, "esc": {keyEsc}, "q": {typed('q')},
		"down esc": {typed('j'), keyEsc}, "down down esc": {keyTab, keyTab, keyEsc},
		"round to cancel": {keyTab, keyTab, keyTab, keyEnter}, "up up up": {typed('k'), typed('k'), typed('k'), keyEnter},
	} {
		m := uninstallScreen(t)
		var cmd tea.Cmd
		for _, k := range keys {
			cmd = send(m, k)
		}
		if quits(cmd) || m.action.Kind != ActionQuit || m.screen != screenMenu || !strings.Contains(m.notice, "nothing uninstalled") {
			t.Errorf("%s: action %v, quit %v, screen %v, notice %q", name, m.action.Kind, quits(cmd), m.screen, m.notice)
		}
	}
}

// A way of uninstalling chosen, the screen asks "are you sure?" with No picked out: enter there,
// esc, q and n leave td as it is, and only Yes (moved to, or y) uninstalls.
func TestUninstallAsksAreYouSure(t *testing.T) {
	for name, c := range map[string]struct {
		pick []tea.KeyPressMsg
		yes  string
	}{
		"keep":       {[]tea.KeyPressMsg{typed('j'), keyEnter}, "Yes, uninstall"},
		"everything": {[]tea.KeyPressMsg{typed('k'), keyEnter}, "Yes, remove everything"},
	} {
		for back, keys := range map[string][]tea.KeyPressMsg{
			"enter": {keyEnter}, "space": {keySpace}, "esc": {keyEsc}, "q": {typed('q')}, "n": {typed('n')},
			"yes then esc": {keyTab, keyEsc}, "there and back": {typed('j'), typed('k'), keyEnter},
		} {
			m := uninstallScreen(t)
			m.width, m.height = 80, 24
			var cmd tea.Cmd
			for _, k := range c.pick {
				cmd = send(m, k)
			}
			if quits(cmd) || !m.usure || m.uyes || m.action.Kind == ActionUninstall {
				t.Fatalf("%s: chosen, it did not ask: sure %v, yes %v, action %v", name, m.usure, m.uyes, m.action.Kind)
			}
			frame := ansi.Strip(m.frame())
			for _, want := range []string{"Are you sure?", "▶ No, keep td", c.yes, "y yes"} {
				if !strings.Contains(frame, want) {
					t.Errorf("%s: the question lacks %q:\n%s", name, want, frame)
				}
			}
			for _, k := range keys {
				cmd = send(m, k)
			}
			if quits(cmd) || m.action.Kind != ActionQuit || m.screen != screenMenu || !strings.Contains(m.notice, "nothing uninstalled") {
				t.Errorf("%s, %s: action %v, quit %v, screen %v, notice %q", name, back, m.action.Kind, quits(cmd), m.screen, m.notice)
			}
		}
	}
	// Asked again after a no, it starts from Cancel and No once more.
	m := uninstallScreen(t)
	send(m, typed('j'))
	send(m, keyEnter)
	send(m, keyTab)
	send(m, keyEsc)
	m.cursor = slices.Index(m.menu(), itemUninstall)
	send(m, keyEnter)
	if m.usure || m.uyes || m.ucursor != uninstallCancel {
		t.Errorf("asked again: sure %v, yes %v, choice %d", m.usure, m.uyes, m.ucursor)
	}
}

func TestUninstallChoicesCloseTheLauncher(t *testing.T) {
	for name, c := range map[string]struct {
		keys  []tea.KeyPressMsg
		purge bool
	}{
		"keep":           {[]tea.KeyPressMsg{typed('j'), keyEnter, typed('j'), keyEnter}, false},
		"keep by tab":    {[]tea.KeyPressMsg{keyTab, keySpace, keyTab, keySpace}, false},
		"keep by y":      {[]tea.KeyPressMsg{typed('j'), keyEnter, typed('y')}, false},
		"everything":     {[]tea.KeyPressMsg{typed('j'), typed('j'), keyEnter, typed('k'), keyEnter}, true},
		"everything, up": {[]tea.KeyPressMsg{typed('k'), keyEnter, typed('y')}, true},
	} {
		m := uninstallScreen(t)
		var cmd tea.Cmd
		for _, k := range c.keys {
			cmd = send(m, k)
		}
		if !quits(cmd) || m.action.Kind != ActionUninstall || m.action.Purge != c.purge {
			t.Errorf("%s: action %+v, quit %v", name, m.action, quits(cmd))
		}
	}
}
