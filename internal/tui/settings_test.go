package tui

import (
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"

	"taildefense/internal/config"
)

var (
	keyLeft  = tea.KeyPressMsg{Code: tea.KeyLeft}
	keyRight = tea.KeyPressMsg{Code: tea.KeyRight}
	keyDown  = tea.KeyPressMsg{Code: tea.KeyDown}
)

// settingsModel is the launcher on its settings screen with name picked out, the prefs in a
// throwaway directory.
func settingsModel(t *testing.T, name string) *Model {
	t.Helper()
	m := menuModel(t)
	m.screen = screenSettings
	if key, ok := config.Lookup(name); ok && key.Host {
		m.screen = screenHost
	}
	cur := m.cursorAt()
	*cur = -1
	for i, k := range m.settingList() {
		if k.Name == name {
			*cur = i + m.startRow()
		}
	}
	if *cur < 0 {
		t.Fatalf("no setting %s", name)
	}
	return m
}

// saved is the value in the prefs file, read afresh.
func saved(t *testing.T, name string) string {
	t.Helper()
	v := config.Load().Get(name)
	if v.Source != config.SourceFile {
		return "(" + string(v.Source) + ") " + v.Value
	}
	return v.Value
}

func typeIn(m *Model, s string) {
	for _, r := range s {
		send(m, typed(r))
	}
}

func TestASliderStepsAndStopsAtItsEnds(t *testing.T) {
	m := settingsModel(t, config.KeyVolume)
	send(m, keyRight)
	if got := saved(t, config.KeyVolume); got != "75" {
		t.Errorf("→ from 70: %q, want 75", got)
	}
	send(m, typed('h'))
	send(m, keyLeft)
	if got := saved(t, config.KeyVolume); got != "65" {
		t.Errorf("h ← from 75: %q, want 65", got)
	}
	for range 30 {
		send(m, typed('l'))
	}
	if got := saved(t, config.KeyVolume); got != "100" {
		t.Errorf("past the top: %q, want 100", got)
	}
	for range 30 {
		send(m, keyLeft)
	}
	if got := saved(t, config.KeyVolume); got != "0" {
		t.Errorf("past the bottom: %q, want 0", got)
	}
	if m.bad || !strings.Contains(m.notice, "saved volume = 0") {
		t.Errorf("notice %q bad %v", m.notice, m.bad)
	}

	// A level off the steps goes to the next one either way.
	if _, err := config.Set(config.KeyVolume, "73"); err != nil {
		t.Fatal(err)
	}
	m.prefs.Reload()
	send(m, keyRight)
	if got := saved(t, config.KeyVolume); got != "75" {
		t.Errorf("→ from 73: %q, want 75", got)
	}

	// The reticle's size steps by 10 between 50 and 300.
	m = settingsModel(t, config.KeyReticleSize)
	send(m, keyRight)
	if got := saved(t, config.KeyReticleSize); got != "110" {
		t.Errorf("→ from 100: %q, want 110", got)
	}
	for range 40 {
		send(m, keyRight)
	}
	if got := saved(t, config.KeyReticleSize); got != "300" {
		t.Errorf("past the top: %q, want 300", got)
	}
	for range 40 {
		send(m, keyLeft)
	}
	if got := saved(t, config.KeyReticleSize); got != "50" {
		t.Errorf("past the bottom: %q, want 50", got)
	}

	// Enter types an exact level.
	send(m, keyEnter)
	if !m.editing {
		t.Fatal("enter on a slider did not open the field")
	}
	send(m, tea.KeyPressMsg{Code: 'u', Mod: tea.ModCtrl})
	typeIn(m, "137")
	send(m, keyEnter)
	if got := saved(t, config.KeyReticleSize); got != "137" || m.editing {
		t.Errorf("typed 137: %q, editing %v", got, m.editing)
	}
}

func TestASliderIsDrawnAsABar(t *testing.T) {
	m := settingsModel(t, config.KeyMusic)
	m.width, m.height = 80, 40
	f := ansi.Strip(m.frame())
	var row string
	for _, l := range strings.Split(f, "\n") {
		if strings.Contains(l, "music ") && strings.Contains(l, "%") {
			row = l
		}
	}
	// 50 of 100 is half the bar, the knob of the one picked out at its end, the number beside
	// it.
	if !strings.Contains(row, strings.Repeat("━", 10)+"●"+strings.Repeat("─", 9)+"   50%") {
		t.Errorf("music row: %q", row)
	}
	// Not picked out, the bar has no knob and shows half a cell: 70 of 100 is 14 cells, 73 is
	// 14 and a half.
	for level, want := range map[string]string{
		"70": strings.Repeat("━", 14) + strings.Repeat("─", 6) + "   70%",
		"73": strings.Repeat("━", 14) + "╸" + strings.Repeat("─", 5) + "   73%",
	} {
		if _, err := config.Set(config.KeyVolume, level); err != nil {
			t.Fatal(err)
		}
		m.prefs.Reload()
		var vol string
		for _, l := range strings.Split(ansi.Strip(m.frame()), "\n") {
			if strings.Contains(l, "volume") && strings.Contains(l, "%") {
				vol = l
			}
		}
		if !strings.Contains(vol, want) {
			t.Errorf("volume at %s: %q", level, vol)
		}
	}
}

func TestAPickerStepsThroughItsChoices(t *testing.T) {
	m := settingsModel(t, config.KeyDifficulty)
	key, _ := config.Lookup(config.KeyDifficulty)
	choices := key.Choices()
	if strings.Join(choices, " ") != "easy normal hard brutal" {
		t.Fatalf("difficulty choices %q", choices)
	}
	for _, want := range []string{"hard", "brutal", "easy"} { // round the end
		send(m, keyRight)
		if got := saved(t, config.KeyDifficulty); got != want {
			t.Errorf("→: %q, want %q", got, want)
		}
	}
	send(m, keyLeft)
	if got := saved(t, config.KeyDifficulty); got != "brutal" {
		t.Errorf("← from easy: %q, want brutal", got)
	}
	send(m, keyEnter)
	if got := saved(t, config.KeyDifficulty); got != "easy" || m.editing {
		t.Errorf("enter from brutal: %q, editing %v", got, m.editing)
	}
	send(m, keySpace)
	if got := saved(t, config.KeyDifficulty); got != "normal" {
		t.Errorf("space from easy: %q", got)
	}

	m = settingsModel(t, config.KeyWaves)
	for _, want := range []string{"40", "endless", "15", "20"} {
		send(m, keyRight)
		if got := saved(t, config.KeyWaves); got != want {
			t.Errorf("waves →: %q, want %q", got, want)
		}
	}
	m = settingsModel(t, config.KeyMode)
	send(m, keyRight)
	if got := saved(t, config.KeyMode); got != "blades" {
		t.Errorf("mode →: %q", got)
	}
	m = settingsModel(t, config.KeyWipe)
	for _, want := range []string{"over", "respawn", "difficulty"} {
		send(m, keyRight)
		if got := saved(t, config.KeyWipe); got != want {
			t.Errorf("wipe →: %q, want %q", got, want)
		}
	}
	if k, _ := m.pickedKey(); controlOf(k) != controlPicker {
		t.Error("WIPE is not a picker")
	}
	m = settingsModel(t, config.KeySecondLoot)
	for _, want := range []string{"always", "off", "sometimes"} {
		send(m, keyRight)
		if got := saved(t, config.KeySecondLoot); got != want {
			t.Errorf("second loot →: %q, want %q", got, want)
		}
	}
	if k, _ := m.pickedKey(); controlOf(k) != controlPicker {
		t.Error("SECOND_LOOT is not a picker")
	}
	m = settingsModel(t, config.KeyEvac)
	for _, want := range []string{"radio", "pad"} {
		send(m, keyRight)
		if got := saved(t, config.KeyEvac); got != want {
			t.Errorf("evac →: %q, want %q", got, want)
		}
	}
	if k, _ := m.pickedKey(); controlOf(k) != controlPicker {
		t.Error("EVAC is not a picker")
	}
}

// BROWSER steps through its choices, and takes a command typed after enter.
func TestTheBrowserPickerTakesACommand(t *testing.T) {
	m := settingsModel(t, config.KeyBrowser)
	send(m, keyRight)
	if got := saved(t, config.KeyBrowser); got != config.BrowserDefault {
		t.Errorf("→ from auto: %q", got)
	}
	send(m, keyEnter)
	if !m.editing {
		t.Fatal("enter on the browser did not open the field")
	}
	send(m, tea.KeyPressMsg{Code: 'u', Mod: tea.ModCtrl})
	typeIn(m, "my-browser --kiosk")
	send(m, keyEnter)
	if got := saved(t, config.KeyBrowser); got != "my-browser --kiosk" {
		t.Errorf("typed command: %q", got)
	}
	if f := ansi.Strip(m.frame()); !strings.Contains(f, "◂ my-browser --kiosk ▸") {
		t.Errorf("the command is not shown in the picker:\n%s", f)
	}
	send(m, keyRight)
	if got := saved(t, config.KeyBrowser); got != config.BrowserAuto {
		t.Errorf("→ from a command: %q, want auto", got)
	}
}

func TestASwitchFlips(t *testing.T) {
	m := settingsModel(t, config.KeyFog)
	for _, c := range []struct {
		k    tea.KeyPressMsg
		want string
	}{{keyRight, "on"}, {keyLeft, "off"}, {keyEnter, "on"}, {keySpace, "off"}, {typed('l'), "on"}} {
		send(m, c.k)
		if got := saved(t, config.KeyFog); got != c.want {
			t.Errorf("%s: %q, want %q", c.k.String(), got, c.want)
		}
		if m.editing {
			t.Fatalf("%s opened a field on a switch", c.k.String())
		}
	}
	if f := ansi.Strip(m.frame()); !strings.Contains(f, "━━● on") {
		t.Errorf("fog on is not drawn as a switch:\n%s", f)
	}
}

func TestTypingASetting(t *testing.T) {
	m := settingsModel(t, config.KeyPort)
	send(m, keyEnter)
	if !m.editing || m.input.Value() != "7787" {
		t.Fatalf("enter on port: editing %v, field %q", m.editing, m.input.Value())
	}
	send(m, tea.KeyPressMsg{Code: tea.KeyBackspace})
	typeIn(m, "x")
	send(m, keyEnter)
	if !m.editing || !m.bad {
		t.Errorf("a bad port closed the field: notice %q", m.notice)
	}
	send(m, tea.KeyPressMsg{Code: tea.KeyBackspace})
	typeIn(m, "9")
	send(m, keyEnter)
	if got := saved(t, config.KeyPort); got != "7789" || m.editing {
		t.Errorf("port: %q, editing %v", got, m.editing)
	}
	// Esc leaves it as it was.
	send(m, keyEnter)
	typeIn(m, "1")
	if got := ansi.Strip(strings.Join(m.footer(), "")); !strings.Contains(got, "esc cancel") {
		t.Errorf("footer while typing: %q", got)
	}
	send(m, keyEsc)
	if got := saved(t, config.KeyPort); got != "7789" || m.editing {
		t.Errorf("after esc: %q, editing %v", got, m.editing)
	}
	// Arrows move in the field, not the setting.
	send(m, keyEnter)
	send(m, keyLeft)
	typeIn(m, "0")
	if got := m.input.Value(); got != "77809" {
		t.Errorf("← then 0: %q", got)
	}
}

// A secret is typed from an empty field and never shown; enter on the empty field keeps it.
func TestTypingASecret(t *testing.T) {
	m := settingsModel(t, config.KeySlackToken)
	const old = "xoxb-1111-2222-oldsecretvalue"
	if _, err := config.Set(config.KeySlackToken, old); err != nil {
		t.Fatal(err)
	}
	m.prefs.Reload()
	send(m, keyEnter)
	if !m.editing || m.input.Value() != "" {
		t.Fatalf("a secret opened with %q", m.input.Value())
	}
	if f := m.frame(); strings.Contains(f, "oldsecret") {
		t.Errorf("the secret is on screen:\n%s", ansi.Strip(f))
	}
	send(m, keyEnter)
	if got := saved(t, config.KeySlackToken); got != old || m.editing || !strings.Contains(m.notice, "unchanged") {
		t.Errorf("enter on an empty field: %q, editing %v, notice %q", got, m.editing, m.notice)
	}
	send(m, keyEnter)
	send(m, tea.PasteMsg{Content: "xoxb-3333-4444-newsecretvalue"})
	if f := m.frame(); strings.Contains(f, "newsecret") || !strings.Contains(f, "•••") {
		t.Errorf("the secret being typed is on screen, or nothing shows it was:\n%s", ansi.Strip(f))
	}
	send(m, keyEnter)
	if got := saved(t, config.KeySlackToken); got != "xoxb-3333-4444-newsecretvalue" {
		t.Errorf("new secret: %q", got)
	}
	if f := m.frame(); strings.Contains(f, "newsecret") {
		t.Errorf("the saved secret is on screen:\n%s", ansi.Strip(f))
	}
}

// A setting its environment variable overrides says so, and a change is saved to the file
// with a warning that the shell's value still wins.
func TestAnOverriddenSettingSaysSo(t *testing.T) {
	m := settingsModel(t, config.KeyVolume)
	t.Setenv("TAILDEFENSE_VOLUME", "30")
	m.prefs.Reload()
	m.width, m.height = 100, 40
	// On volume's row its level and the mark, and the words in its hint under the list.
	f := ansi.Strip(m.frame())
	rows := strings.Split(f, "\n")
	shown := false
	for i, row := range rows {
		if !strings.Contains(row, "volume ◆") {
			continue
		}
		hint := strings.Join(rows[i+1:], "\n")
		shown = strings.Contains(row, "30%") && strings.Contains(hint, "TAILDEFENSE_VOLUME overrides it in this shell")
		break
	}
	if !shown {
		t.Errorf("no override shown on volume's row:\n%s", f)
	}
	send(m, keyRight)
	t.Setenv("TAILDEFENSE_VOLUME", "")
	if got := saved(t, config.KeyVolume); got != "35" {
		t.Errorf("saved %q, want 35", got)
	}
	if !m.bad || !strings.Contains(m.notice, "TAILDEFENSE_VOLUME overrides it") {
		t.Errorf("notice %q bad %v", m.notice, m.bad)
	}
}

// The screen says up front that there is no save step: a change is written as it is made.
func TestTheSettingsSayChangesSaveAtOnce(t *testing.T) {
	m := settingsModel(t, config.KeyVolume)
	m.width, m.height = 120, 40
	if f := ansi.Strip(m.frame()); !strings.Contains(f, "changes save as you make them, to ") {
		t.Errorf("no word that changes save at once:\n%s", f)
	}
	// Esc on a slider leaves the step it saved; esc in a field drops what was typed.
	send(m, keyRight)
	send(m, keyEsc)
	if got := saved(t, config.KeyVolume); got != "75" || m.screen != screenMenu {
		t.Errorf("esc after a step: %q, screen %v", got, m.screen)
	}
}

// The footer names the keys of the control picked out.
func TestTheFooterFollowsTheControl(t *testing.T) {
	for name, want := range map[string]string{
		config.KeyName:       "enter edit · esc back",
		config.KeyFog:        "←→ enter flip",
		config.KeyVolume:     "←→ adjust",
		config.KeyDifficulty: "←→ enter change",
		config.KeyBrowser:    "enter type a command",
	} {
		m := settingsModel(t, name)
		if got := ansi.Strip(strings.Join(m.footer(), "")); !strings.Contains(got, want) {
			t.Errorf("%s: footer %q, want %q", name, got, want)
		}
	}
}
