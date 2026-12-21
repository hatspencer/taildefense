package tui

import (
	"cmp"
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"taildefense/internal/config"
	"taildefense/internal/ui"
)

// screensDir is where TestDumpScreens writes frames: TD_TUI_DUMP, or -dump after -args when
// the environment does not reach the test (./build.sh go test ./internal/tui -run
// TestDumpScreens -args -dump DIR).
var screensDir = flag.String("dump", "", "write launcher frames as ANSI text files to this directory")

// TestDumpScreens writes the settings, host and Taunts screens in states td frame cannot
// show, a setting being typed among them, as raw ANSI text, a file a frame, for
// tools/termshot.py --ansi. It does nothing unless asked.
func TestDumpScreens(t *testing.T) {
	dir := os.Getenv("TD_TUI_DUMP")
	if *screensDir != "" {
		dir = *screensDir
	}
	if dir == "" {
		t.Skip("set TD_TUI_DUMP or -dump to write frames")
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	themes := strings.Split(cmp.Or(os.Getenv("TD_TUI_THEMES"), "default,ember,paper"), ",")
	sizes := [][2]int{{80, 24}, {104, 26}, {120, 36}, {160, 45}}
	for _, theme := range themes {
		name, dark := theme, true
		if theme == "default" {
			name = ui.DefaultTheme
		}
		if th, ok := ui.LookupTheme(name); ok && th.Full() {
			dark = th.Dark
		}
		t.Setenv(ui.EnvForceColor, "1")
		t.Setenv(ui.EnvColorProfile, "truecolor")
		t.Setenv(ui.EnvDarkBackground, map[bool]string{true: "1", false: "0"}[dark])
		t.Setenv("NO_COLOR", "")
		if err := ui.SetTheme(name); err != nil {
			t.Fatal(err)
		}
		withColour(t, true, false)
		states := map[string]func(m *Model){
			"settings": func(m *Model) { pick(t, m, config.KeyVolume) },
			"saved": func(m *Model) {
				for k, v := range map[string]string{config.KeyMusic: "40", config.KeyEndSound: "", config.KeyReticle: "off"} {
					if _, err := config.Set(k, v); err != nil {
						t.Fatal(err)
					}
				}
				m.prefs.Reload()
				pick(t, m, config.KeyMusic)
			},
			"browser": func(m *Model) { pick(t, m, config.KeyBrowser) },
			"override": func(m *Model) {
				t.Setenv("TAILDEFENSE_VOLUME", "30")
				m.prefs.Reload()
				t.Setenv("TAILDEFENSE_VOLUME", "")
				pick(t, m, config.KeyVolume)
			},
			"short": func(m *Model) {
				m.screen = screenHost
				m.height = 14
			},
			"editing": func(m *Model) {
				pick(t, m, config.KeyName)
				send(m, keyEnter)
				typeIn(m, " the Brave")
			},
			"host": func(m *Model) { m.screen = screenHost },
			"hostset": func(m *Model) {
				m.screen = screenHost
				pick(t, m, config.KeyWipe)
			},
			"taunts": func(m *Model) {
				m.screen, m.tcursor = screenTaunts, 3
				m.shout = &shoutPlay{line: 3}
				m.say(false, "saved taunts = turtles,name,creep")
			},
		}
		for state, set := range states {
			for _, sz := range sizes {
				m := menuModel(t)
				m.width, m.height = sz[0], sz[1]
				set(m)
				p := filepath.Join(dir, fmt.Sprintf("%s-%s-%dx%d.ans", theme, state, sz[0], sz[1]))
				if err := os.WriteFile(p, []byte(m.frame()+"\n"), 0o644); err != nil {
					t.Fatal(err)
				}
			}
		}
	}
	_ = ui.SetTheme(ui.DefaultTheme)
}

// pick puts the cursor on the setting name, on the screen it is listed on.
func pick(t *testing.T, m *Model, name string) {
	t.Helper()
	m.screen = screenSettings
	if key, ok := config.Lookup(name); ok && key.Host {
		m.screen = screenHost
	}
	for i, k := range m.settingList() {
		if k.Name == name {
			*m.cursorAt() = i + m.startRow()
			return
		}
	}
	t.Fatalf("no setting %s", name)
}
