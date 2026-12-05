package tui

import (
	"strings"
	"testing"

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
	if len(set)+len(host) != len(config.Keys) {
		t.Fatalf("%d in Settings and %d on the host screen, of %d", len(set), len(host), len(config.Keys))
	}
	names := func(ks []config.Key) string {
		var s []string
		for _, k := range ks {
			s = append(s, k.Name)
		}
		return strings.Join(s, " ")
	}
	if got := names(host); got != "DIFFICULTY FOG WAVES MODE WIPE SLACK_TOKEN SLACK_CHANNEL" {
		t.Errorf("the host screen: %s", got)
	}
	if got := names(set); got != "NAME PORT VOLUME MUSIC END_SOUND RETICLE RETICLE_SIZE BROWSER" {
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
	m.hostCursor = 0
	f = ansi.Strip(m.frame())
	if !strings.Contains(f, "Start hosting") || !strings.Contains(f, "↓ more") {
		t.Errorf("at the top:\n%s", f)
	}
}
