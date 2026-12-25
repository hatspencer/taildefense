package tui

import (
	"fmt"
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"

	"taildefense/internal/config"
)

// Host a game opens the host's settings with Start hosting picked out: enter there hosts, esc
// goes back to the menu, and nothing is hosted on the way in.
func TestHostAGameOpensItsSettings(t *testing.T) {
	m := menuModel(t)
	if cmd := send(m, keyEnter); quits(cmd) || m.screen != screenHost || m.hostCursor != 0 {
		t.Fatalf("enter on Host a game: screen %v, cursor %d, quit %v", m.screen, m.hostCursor, quits(cmd))
	}
	if _, ok := m.pickedKey(); ok {
		t.Fatal("a setting is picked out on the way in, not Start hosting")
	}
	m.width, m.height = 100, 40
	if f := ansi.Strip(m.frame()); !strings.Contains(f, "▶ Start hosting") || !strings.Contains(f, "Host a game") {
		t.Errorf("the host screen:\n%s", f)
	}
	if m.title() != "td · host a game" {
		t.Errorf("title %q", m.title())
	}
	send(m, keyEsc)
	if m.screen != screenMenu || m.action.Kind == ActionHost {
		t.Fatalf("esc: screen %v, action %v", m.screen, m.action.Kind)
	}
	send(m, keyEnter)
	if cmd := send(m, keyEnter); !quits(cmd) || m.action.Kind != ActionHost {
		t.Errorf("enter on Start hosting: action %v, quit %v", m.action.Kind, quits(cmd))
	}
	// Down past every setting comes round to Start hosting again, which hosts.
	m = menuModel(t)
	send(m, keyEnter)
	for range len(m.settingList()) + 1 {
		send(m, keyDown)
	}
	if m.hostCursor != 0 {
		t.Fatalf("round the list: cursor %d", m.hostCursor)
	}
}

// Every setting is on one screen: the host's (config.Key.Host) on the host screen, the rest in
// Settings; the host screen's are those only a hosted game reads.
func TestTheHostsSettingsAreOnTheHostScreen(t *testing.T) {
	m := menuModel(t)
	m.screen = screenSettings
	set := m.settingList()
	m.screen = screenHost
	host := m.settingList()
	if len(set)+len(host)+1 != len(config.Keys) { // TAUNT_FAVOURITE is on the Taunts screen
		t.Fatalf("%d in Settings and %d on the host screen, and the favourite taunt, of %d", len(set), len(host), len(config.Keys))
	}
	names := func(ks []config.Key) string {
		var s []string
		for _, k := range ks {
			s = append(s, k.Name)
		}
		return strings.Join(s, " ")
	}
	if got := names(host); got != "DIFFICULTY FOG WAVES MODE WIPE SECOND_LOOT EVAC TAUNT_COOLDOWN SLACK_TOKEN SLACK_CHANNEL" {
		t.Errorf("the host screen: %s", got)
	}
	if got := names(set); got != "NAME PORT VOLUME MUSIC END_SOUND RETICLE RETICLE_SIZE TAUNTS BROWSER" {
		t.Errorf("settings: %s", got)
	}
	m.screen = screenSettings
	m.width, m.height = 100, 40
	if f := ansi.Strip(m.frame()); strings.Contains(f, "difficulty") {
		t.Errorf("Settings lists difficulty:\n%s", f)
	}
}

// A setting changed on the host screen is saved as Settings saves one.
func TestAHostSettingSaves(t *testing.T) {
	m := settingsModel(t, config.KeyDifficulty)
	if m.screen != screenHost {
		t.Fatalf("difficulty is on screen %v", m.screen)
	}
	send(m, keyRight)
	if got := saved(t, config.KeyDifficulty); got != "hard" {
		t.Errorf("difficulty →: %q", got)
	}
	m = settingsModel(t, config.KeyFog)
	send(m, keyEnter)
	if got := saved(t, config.KeyFog); got != "on" {
		t.Errorf("fog enter: %q", got)
	}
	m = settingsModel(t, config.KeySlackChannel)
	send(m, keyEnter)
	if !m.editing {
		t.Fatal("enter on the Slack channel did not open the field")
	}
	m.input.SetValue("#games")
	send(m, keyEnter)
	if got := saved(t, config.KeySlackChannel); got != "#games" || m.editing {
		t.Errorf("slack channel: %q, editing %v", got, m.editing)
	}
}

// The host's settings change only on the host screen: on the menu, with Host a game picked
// out, the keys that once stepped them change and save nothing, and the row and its hint name
// none of them.
func TestTheMenuChangesNoHostSetting(t *testing.T) {
	m := menuModel(t)
	if items := m.menu(); items[m.cursor] != itemHost {
		t.Fatalf("the menu opens on %v", items[m.cursor])
	}
	before := []string{m.prefs.Difficulty().String(), fmt.Sprint(m.prefs.Fog()), fmt.Sprint(m.prefs.Waves()), m.prefs.Mode().String()}
	for _, k := range []tea.KeyPressMsg{keyLeft, keyRight, typed('h'), typed('l'), typed('f'), typed('w'), typed('m')} {
		if cmd := send(m, k); cmd != nil || m.screen != screenMenu || m.notice != "" {
			t.Errorf("%s on the menu: screen %v, notice %q, command %v", k, m.screen, m.notice, cmd != nil)
		}
	}
	after := []string{m.prefs.Difficulty().String(), fmt.Sprint(m.prefs.Fog()), fmt.Sprint(m.prefs.Waves()), m.prefs.Mode().String()}
	if strings.Join(after, " ") != strings.Join(before, " ") {
		t.Errorf("settings %v, were %v", after, before)
	}
	for _, k := range config.Keys {
		if v := config.Load().Get(k.Name); v.Source == config.SourceFile {
			t.Errorf("%s saved as %q", k.Name, v.Value)
		}
	}
	m.width, m.height = 120, 36
	f := ansi.Strip(m.frame())
	for _, line := range strings.Split(f, "\n") {
		if !strings.Contains(line, "Host a game") {
			continue
		}
		if strings.TrimSpace(line) != "▶ Host a game" {
			t.Errorf("the Host row: %q", line)
		}
	}
	hint := m.itemHint(itemHost)
	for _, s := range []string{"difficulty", "waves", "fog", "mode", "←", "y copies", m.prefs.Difficulty().String()} {
		if strings.Contains(hint, s) {
			t.Errorf("the hint names %q: %s", s, hint)
		}
	}
	// On the host screen they change as before.
	send(m, keyEnter)
	send(m, keyDown) // difficulty
	send(m, keyRight)
	if got := saved(t, config.KeyDifficulty); got != "hard" {
		t.Errorf("difficulty → on the host screen: %q", got)
	}
}

// y on the host screen does not copy while a setting is typed: it is a letter of it.
func TestYTypesWhileEditingOnTheHostScreen(t *testing.T) {
	m := settingsModel(t, config.KeySlackChannel)
	send(m, keyEnter)
	if !m.editing {
		t.Fatal("enter on the Slack channel did not open the field")
	}
	m.input.SetValue("")
	send(m, typed('y'))
	if !m.editing || m.input.Value() != "y" || strings.HasPrefix(m.notice, "copied") {
		t.Errorf("y while typing: editing %v, value %q, notice %q", m.editing, m.input.Value(), m.notice)
	}
}

// In a short window the host screen scrolls as Settings does: the setting picked out stays in
// view with its help, and the list says there is more.
func TestTheHostScreenScrollsInAShortWindow(t *testing.T) {
	m := settingsModel(t, config.KeySlackChannel)
	m.width, m.height = 80, 14
	f := ansi.Strip(m.frame())
	if lines := strings.Split(f, "\n"); len(lines) != 14 {
		t.Fatalf("%d lines", len(lines))
	}
	if !strings.Contains(f, "slack_channel") || !strings.Contains(f, "↑ more") {
		t.Errorf("scrolled to the end:\n%s", f)
	}
	// Start hosting is the last row, under the settings: picked out, the list is at its end.
	m.hostCursor = 0
	f = ansi.Strip(m.frame())
	if !strings.Contains(f, "▶ Start hosting") || !strings.Contains(f, "↑ more") || strings.Contains(f, "↓ more") {
		t.Errorf("on Start hosting:\n%s", f)
	}
	m.hostCursor = 1 // difficulty, the first setting
	f = ansi.Strip(m.frame())
	if !strings.Contains(f, "difficulty") || !strings.Contains(f, "↓ more") || strings.Contains(f, "↑ more") {
		t.Errorf("at the top:\n%s", f)
	}
}
