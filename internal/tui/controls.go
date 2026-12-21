package tui

import (
	"cmp"
	"fmt"
	"math"
	"os"
	"strings"

	"charm.land/lipgloss/v2"
	"github.com/charmbracelet/x/ansi"

	"taildefense/internal/config"
	"taildefense/internal/ui"
)

// The controls of the settings, host and Taunts screens: the workbench's knobs. Each draws
// the same in shape with colour off, so a slider, a switch and a picker read by their glyphs
// alone; the colour only says which is picked out and where a value came from.
//
//	volume •        ━━━━━━━━━━━━━━╸─────   70%    a slider: a slim bar, the number after it
//	reticle         ━━● on                        a switch: the knob at the right end is on
//	difficulty      ◂ normal ▸                    a picker: the arrows only on the one picked out
//	end_sound •     ~/Music/in-the-end.mp3        text, a path cut in the middle
//
// The dot after a name is a value saved in the prefs file; a yellow diamond is one the shell
// or a flag overrides. A default has neither: what it is, and how a saved one goes back to it,
// is said on the line under the setting picked out.

// shade is a style of one colour mixed from the theme's: a over b by frac (0 is a). With
// colour off it is a plain style.
func shade(a, b string, frac float64) lipgloss.Style { return ink(ui.Mix(a, b, frac)) }

// palette is the theme's colours as #rrggbb, for mixing: the accent, the text, the dim
// shade and the background effects are drawn on.
type palette struct{ accent, text, dim, bg string }

func themeColours() palette {
	return palette{ui.Hex(ui.ColorAccent), ui.Hex(ui.ColorText), ui.Hex(ui.ColorGray), ui.Background()}
}

// faint is a style a shade quieter than dim: the arrows and tracks of a control not picked
// out.
func faint() lipgloss.Style {
	p := themeColours()
	return shade(p.dim, p.bg, 0.45)
}

// sliderBar is a level as a slim bar width cells long, frac of it filled with a heavy line
// that brightens along its length, the rest a thin track. Half a cell shows (╸), so a step of
// 5 in 100 moves the end on a bar of 20. The one picked out is brighter and carries a knob at
// its end, which also says where the level is with colour off.
func sliderBar(frac float64, width int, picked bool) string {
	frac = min(max(frac, 0), 1)
	p := themeColours()
	from, to := ui.Mix(p.accent, p.bg, 0.5), ui.Mix(p.accent, p.bg, 0.1)
	track := faint()
	if picked {
		from, to = ui.Mix(p.accent, p.bg, 0.3), ui.Mix(p.accent, p.text, 0.15)
		track = shade(p.dim, p.bg, 0.2)
	}
	cells := frac * float64(width)
	full := int(cells)
	half := cells-float64(full) >= 0.5
	knob := -1
	if picked {
		knob = min(int(math.Round(cells)), width-1)
		full, half = knob, false
	}
	var b strings.Builder
	rest := track.Render("─")
	for i := range width {
		t := 0.0
		if width > 1 {
			t = float64(i) / float64(width-1)
		}
		switch {
		case i == knob:
			b.WriteString(paint(ui.Mix(p.accent, p.text, 0.35), "", colorOn()).Render("●"))
		case i < full:
			b.WriteString(shade(from, to, t).Render("━"))
		case i == full && half:
			b.WriteString(shade(from, to, t).Render("╸"))
		default:
			b.WriteString(rest)
		}
	}
	return b.String()
}

// switchView is an on/off setting: the knob at the right end of the track and the word on,
// or at the left and off.
func switchView(on, picked bool) string {
	word := ui.StyleDim
	if picked {
		word = ui.StyleBold
	}
	if on {
		return ui.StyleAccent.Render("━━●") + " " + word.Render("on")
	}
	return faint().Render("○──") + " " + ui.StyleDim.Render("off")
}

// pickerView is one of a few values: between arrows on the row picked out, where ← → step it;
// lined up with them, without, on the others.
func pickerView(value string, picked bool) string {
	if !picked {
		return "  " + value
	}
	return ui.StyleAccent.Render("◂ ") + ui.StyleBold.Render(value) + ui.StyleAccent.Render(" ▸")
}

// shortPath is a path in at most w cells: the home directory as ~, then the middle cut out
// with … so the file's name survives.
func shortPath(p string, w int) string {
	if home, err := os.UserHomeDir(); err == nil && home != "" && home != "/" && strings.HasPrefix(p, home+"/") {
		p = "~" + p[len(home):]
	}
	if w < 8 || ansi.StringWidth(p) <= w {
		return ansi.Truncate(p, max(w, 1), "…")
	}
	base := p[strings.LastIndexByte(p, '/')+1:]
	if bw := ansi.StringWidth(base); bw+2 >= w {
		return "…" + ansi.TruncateLeft(base, bw-(w-1), "")
	}
	head := w - 1 - ansi.StringWidth(base) - 1
	return ansi.Truncate(p, head, "") + "…/" + base
}

// sourceMark is the mark after a setting's name, two cells or none: a dot in the accent for a value saved
// in the prefs file, a yellow diamond for one the shell or a flag overrides, and nothing for
// a default.
func sourceMark(v config.Value) string {
	switch v.Source {
	case config.SourceFile:
		return " " + ui.StyleAccent.Render("•")
	case config.SourceEnv, config.SourceFlag:
		return " " + ui.StyleYellow.Render("◆")
	}
	return ""
}

// sourceNote says where the picked-out setting's value comes from and, for a saved one, how it
// goes back to the default: in words, with the warning colour where the file is not what wins.
func sourceNote(k config.Key, v config.Value) string {
	name := strings.ToLower(k.Name)
	switch v.Source {
	case config.SourceEnv:
		return ui.StyleYellow.Render(k.Env + " overrides it in this shell")
	case config.SourceFlag:
		return ui.StyleYellow.Render("--" + name + " overrides it for this run")
	case config.SourceFile:
		s := "saved"
		// The default in words where it is a short value and costs nothing to work out: NAME's
		// asks tailscale, and a secret's or a path's says nothing.
		switch controlOf(k) {
		case controlSlider, controlSwitch, controlPicker:
			if d := k.Default(); d != "" {
				s += ", default " + d + unitOf(k)
			}
		}
		return ui.StyleDim.Render(s + " · td config " + name + " --reset")
	}
	return ui.StyleDim.Render("default")
}

// unitOf is the unit after a ranged key's number: its own, or %.
func unitOf(k config.Key) string {
	if !k.Ranged() {
		return ""
	}
	return cmp.Or(k.Unit, "%")
}

// levelText is a slider's number, right-aligned to the widest its range takes.
func levelText(k config.Key, n int) string {
	w := len(fmt.Sprint(k.Max))
	return fmt.Sprintf("%*d%s", w, n, unitOf(k))
}

// startButton is the host screen's one action, a button of 19 cells either way.
func startButton(picked bool) string { return button("Start hosting", picked, false) }

// button is a button, the one thing a screen does or a yes or no: filled when picked out, a
// thin outline otherwise, the same width either way, the mark inside it before the words when
// picked out. It is filled in the accent, or in red when it destroys something. With colour
// off, it is in brackets. Only buttons are filled: a list's rows are marked (selected).
func button(label string, picked, destroys bool) string {
	face := "  " + label + "  "
	if picked {
		face = " ▶ " + label + " "
	}
	if !colorOn() {
		return "[" + face + "]"
	}
	edge, fill := ui.StyleAccent, ui.StyleBadge
	if destroys {
		// Reversed: the terminal's own background is the text, legible on red in any theme.
		edge, fill = ui.StyleFail, ui.StyleFail.Reverse(true)
	}
	if picked {
		return edge.Render("▐") + fill.Render(face) + edge.Render("▌")
	}
	return edge.Render("▕") + edge.Bold(true).Render(face) + edge.Render("▏")
}

// settingGroups names the runs of settings that belong together, by their first key: set
// apart, under a faint label, when the window has rows to spare.
var settingGroups = map[string]string{
	config.KeyName:       "you",
	config.KeyVolume:     "sound",
	config.KeyReticle:    "aiming",
	config.KeyTaunts:     "taunts & browser",
	config.KeyDifficulty: "the game's rules",
	config.KeySlackToken: "slack",
}

// groupLabel is a group's faint label, lined up with the settings' names, a hairline after it
// to the cell end, where every group's ends.
func groupLabel(name string, end int) string {
	rule := max(end-len(gutter)-len(selectPad)-ansi.StringWidth(name)-1, 0)
	return gutter + selectPad + ui.StyleDim.Render(name) + " " + faint().Render(strings.Repeat("╌", rule))
}
