package tui

import (
	"testing"

	"charm.land/lipgloss/v2"

	"taildefense/internal/ui"
)

// forgetLooks empties every look the launcher keeps between frames.
func forgetLooks() {
	brickMarks.Lock()
	brickMarks.key, brickMarks.rows = "", nil
	brickMarks.Unlock()
	helpPanels.Lock()
	clear(helpPanels.m)
	helpPanels.Unlock()
	paints.Lock()
	clear(paints.m)
	paints.Unlock()
	hexColors.Lock()
	clear(hexColors.m)
	hexColors.Unlock()
}

// What the launcher keeps between frames is what it would draw afresh, byte for byte, in every
// theme and profile, after another theme's looks were kept: a theme changed under it draws
// in the new one.
func TestKeptLooksAreFreshLooks(t *testing.T) {
	isolate(t)
	t.Cleanup(func() { _ = ui.SetTheme(ui.DefaultTheme); ui.InitColor(false); forgetLooks() })
	t.Setenv(ui.EnvForceColor, "1")
	for _, prof := range []string{"truecolor", "256", "ansi"} {
		t.Setenv("TAILDEFENSE_COLOR_PROFILE", prof)
		for _, theme := range ui.ThemeNames() {
			if err := ui.SetTheme(theme); err != nil {
				t.Fatal(err)
			}
			withColour(t, true, true)
			m := menuModel(t)
			if got, want := brickMarkRows(len(gutter)), buildBrickMark(newSplashInk(), len(gutter)); !equalRows(got, want) {
				t.Errorf("%s %s: the kept wordmark is not a fresh one", prof, theme)
			}
			for _, tight := range []bool{false, true} {
				if m.helpPanel(tight) != m.buildHelpPanel(tight) {
					t.Errorf("%s %s: the kept help panel (tight %v) is not a fresh one", prof, theme, tight)
				}
			}
			for _, hex := range []string{ui.Hex(ui.ColorAccent), ui.Hex(ui.ColorGray), "#123456"} {
				if got, want := paint(hex, "", true).Render("x"), lipgloss.NewStyle().Foreground(ui.Color(hex)).Bold(true).Render("x"); got != want {
					t.Errorf("%s %s: kept ink %s draws %q, fresh %q", prof, theme, hex, got, want)
				}
			}
			for _, view := range allViews {
				kept := Frame(Options{}, 120, 36, view)
				forgetLooks()
				if fresh := Frame(Options{}, 120, 36, view); kept != fresh {
					t.Errorf("%s %s %s: the frame drawn from kept looks differs from a fresh one", prof, theme, view)
				}
			}
		}
	}
}

func equalRows(a, b []string) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}
