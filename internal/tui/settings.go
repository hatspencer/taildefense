package tui

import (
	"cmp"
	"fmt"
	"math/bits"
	"strconv"
	"strings"

	"charm.land/bubbles/v2/progress"
	"charm.land/bubbles/v2/textinput"
	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"

	"taildefense/internal/config"
	"taildefense/internal/game"
	"taildefense/internal/ui"
)

// The settings screen and the host screen draw each setting as the control its kind takes, in
// one list each: the host screen the settings only a hosted game reads (config.Key.Host), under
// a Start hosting row, and Settings the rest.
//
//	a number in a range (VOLUME, MUSIC, RETICLE_SIZE)  a slider: ← → step it, enter types one
//	on or off (FOG, RETICLE)                           a switch: ← → enter space flip it
//	one of a few values (DIFFICULTY, WAVES, MODE,      a picker: ← → step, enter space advance
//	WIPE, EVAC)
//	BROWSER                                            a picker that also takes a command,
//	                                                   typed after enter
//	anything else (NAME, PORT, END_SOUND, Slack)       text, typed after enter
//	TAUNTS                                             a row that opens the Taunts screen, a
//	                                                   switch a line (taunts.go)
//
// Every change is saved at once through save, as typing one and pressing enter always was.

// settingList is the settings the screen lists: the host's on the host screen, the rest on
// Settings.
func (m *Model) settingList() []config.Key {
	host := m.screen == screenHost
	var out []config.Key
	for _, k := range config.Keys {
		if k.Host == host {
			out = append(out, k)
		}
	}
	return out
}

// startRow is how many rows come before the settings: Start hosting, on the host screen.
func (m *Model) startRow() int {
	if m.screen == screenHost {
		return 1
	}
	return 0
}

// cursorAt is the screen's row picked out: each screen keeps its own.
func (m *Model) cursorAt() *int {
	if m.screen == screenHost {
		return &m.hostCursor
	}
	return &m.scursor
}

// pickedKey is the setting picked out, and false on Start hosting.
func (m *Model) pickedKey() (config.Key, bool) {
	list := m.settingList()
	i := *m.cursorAt() - m.startRow()
	if i < 0 || i >= len(list) {
		return config.Key{}, false
	}
	return list[i], true
}

// control is the kind of control a setting is drawn and driven as.
type control int

const (
	controlText control = iota
	controlSwitch
	controlSlider
	controlPicker
	controlLines // TAUNTS: a screen of switches of its own
)

func controlOf(k config.Key) control {
	switch {
	case k.Lines:
		return controlLines
	case k.Bool:
		return controlSwitch
	case k.Ranged():
		return controlSlider
	case k.Choices != nil:
		return controlPicker
	}
	return controlText
}

func (m *Model) settingsKey(k tea.KeyPressMsg) (tea.Model, tea.Cmd) {
	n := len(m.settingList()) + m.startRow()
	cur := m.cursorAt()
	key, ok := m.pickedKey()
	switch keyName(k) {
	case "up", "k":
		*cur = (*cur + n - 1) % n
		return m, nil
	case "down", "j", "tab":
		*cur = (*cur + 1) % n
		return m, nil
	case "q", "esc":
		m.screen = screenMenu
		return m, nil
	case "y":
		// The host's settings are the one place the join command is copied from.
		if m.screen == screenHost {
			if cmd, ok := m.joinCommand(); ok {
				m.say(false, "copied: %s", cmd)
				return m, copyText(cmd)
			}
			return m, nil
		}
	}
	if !ok {
		// Start hosting: what Host a game on the menu did at once before it had a screen.
		if name := keyName(k); name == "enter" || name == "space" {
			return m.quit(Action{Kind: ActionHost})
		}
		return m, nil
	}
	c := controlOf(key)
	if c == controlLines {
		switch keyName(k) {
		case "right", "l", "enter", "space":
			m.screen, m.tcursor, m.notice = screenTaunts, 0, ""
		}
		return m, nil
	}
	switch keyName(k) {
	case "left", "h":
		m.adjust(key, -1)
	case "right", "l":
		m.adjust(key, 1)
	case "space":
		// Space flips and steps like enter, and is enter elsewhere: on BROWSER it steps
		// where enter types a command.
		if c == controlSwitch || c == controlPicker {
			m.adjust(key, 1)
			return m, nil
		}
		return m, m.openEdit(key)
	case "enter":
		if c == controlSwitch || (c == controlPicker && !key.Custom) {
			m.adjust(key, 1)
			return m, nil
		}
		return m, m.openEdit(key)
	}
	return m, nil
}

// adjust moves a setting one step: a slider by its Step, to the next multiple of it and no
// further than its range; a picker to the next or the previous choice, round the end; a
// switch to the other side. A text setting has no steps.
func (m *Model) adjust(key config.Key, dir int) {
	cur := m.prefs.Get(key.Name).Value
	switch controlOf(key) {
	case controlSwitch:
		next := "on"
		if config.ParseOnOff(cur, true) {
			next = "off"
		}
		m.save(key, next)
	case controlSlider:
		n, err := strconv.Atoi(cur)
		if err != nil {
			n = key.Min
		}
		next := stepLevel(n, dir, key.Step, key.Min, key.Max)
		if next != n {
			m.save(key, strconv.Itoa(next))
		}
	case controlPicker:
		choices := key.Choices()
		if len(choices) == 0 {
			return
		}
		at := -1
		for i, c := range choices {
			if strings.EqualFold(c, cur) {
				at = i
			}
		}
		// A value not among them, BROWSER's command, steps onto the first or the last.
		switch {
		case at < 0 && dir > 0:
			at = 0
		case at < 0:
			at = len(choices) - 1
		default:
			at = (at + dir + len(choices)) % len(choices)
		}
		m.save(key, choices[at])
	}
}

// stepLevel is n moved one step up or down, onto a multiple of step (so 73 goes to 75 and
// 70), within lo and hi.
func stepLevel(n, dir, step, lo, hi int) int {
	if dir > 0 {
		n = (n/step + 1) * step
	} else {
		n = ((n+step-1)/step - 1) * step
	}
	return min(max(n, lo), hi)
}

// openEdit starts typing a setting: from its value, or for a secret from an empty field, so
// the stored one is never put on screen and an empty field left as it is changes nothing.
func (m *Model) openEdit(key config.Key) tea.Cmd {
	in := textinput.New()
	in.Prompt = ""
	in.CharLimit = 1024 // room for END_SOUND's path; the field scrolls to keep the cursor in view
	// The terminal's own colours and cursor: no styles, and the cursor is the terminal's,
	// put where Cursor says (inputView).
	in.SetStyles(textinput.Styles{})
	in.SetVirtualCursor(false)
	// A paste arrives from the terminal; ctrl+v reading the clipboard with a tool of its own
	// is one more way for the same text to come in, and one more program run.
	in.KeyMap.Paste.SetEnabled(false)
	in.SetWidth(m.inputWidth())
	if key.Secret {
		// Masked as it is typed or pasted too: a token on screen is a token in a screenshot.
		in.EchoMode = textinput.EchoPassword
		in.EchoCharacter = '•'
	} else {
		in.SetValue(m.prefs.Get(key.Name).Value)
	}
	m.input, m.editing = in, true
	return m.input.Focus()
}

func (m *Model) editSetting(k tea.KeyPressMsg) (tea.Model, tea.Cmd) {
	key, ok := m.pickedKey()
	if !ok {
		m.editing = false
		return m, nil
	}
	switch k.Code {
	case tea.KeyEscape:
		m.editing = false
		return m, nil
	case tea.KeyEnter:
		v := strings.TrimSpace(m.input.Value())
		if key.Secret && v == "" {
			m.editing = false
			m.say(false, "%s unchanged; td config %s --reset clears it", strings.ToLower(key.Name), strings.ToLower(key.Name))
			return m, nil
		}
		if m.save(key, v) {
			m.editing = false
		}
		return m, nil
	}
	m.input.SetWidth(m.inputWidth())
	var cmd tea.Cmd
	m.input, cmd = m.input.Update(k)
	return m, cmd
}

// keyColumn is the width of the settings' names, so every value lines up past them.
func keyColumn() int {
	w := 0
	for _, k := range config.Keys {
		w = max(w, len(k.Name))
	}
	return w + 1
}

// inputWidth is the cells a setting being typed has past its name, with the source left to
// fall off the end: the field scrolls within it.
func (m *Model) inputWidth() int {
	return max(m.width-len(gutter)-2-keyColumn()-3, 4)
}

// inputView is the setting being typed, with its cursor: the terminal's own where the
// launcher is running (the mark render turns into it), a reversed cell in a still frame.
func (m *Model) inputView() string {
	if w := m.inputWidth(); m.input.Width() != w {
		m.input.SetWidth(w)
	}
	s := m.input.View()
	c := m.input.Cursor()
	if c == nil {
		return strings.TrimRight(s, " ")
	}
	x, end := c.X, ansi.StringWidth(s)
	left, right := ansi.Cut(s, 0, x), ansi.Cut(s, x, end)
	if m.markCursor {
		return left + cursorMark + strings.TrimRight(right, " ")
	}
	at := ansi.Strip(ansi.Cut(s, x, x+1))
	if at == "" {
		at = " "
	}
	return left + ui.StyleSelected.Render(at) + strings.TrimRight(ansi.Cut(s, x+1, end), " ")
}

// sliderWidth is a slider's bar: wider in a wider window, never so wide the source falls off
// an 80-column one, nor so narrow a step does not show.
func (m *Model) sliderWidth() int {
	return min(max((m.width-40)/2, 10), 30)
}

// settingValue is a setting's value drawn as its control.
func (m *Model) settingValue(k config.Key, v config.Value, picked bool) string {
	if picked && m.editing {
		return m.inputView()
	}
	switch controlOf(k) {
	case controlSwitch:
		if config.ParseOnOff(v.Value, false) {
			return ui.StyleAccent.Render("━━●") + " " + ui.StyleCyan.Render("on")
		}
		return ui.StyleDim.Render("○──") + " " + ui.StyleCyan.Render("off")
	case controlSlider:
		n, err := strconv.Atoi(v.Value)
		if err != nil {
			return ui.StyleCyan.Render(v.Value)
		}
		bar := progress.New(progress.WithoutPercentage(), progress.WithWidth(m.sliderWidth()),
			progress.WithFillCharacters('█', '░'), progress.WithColors(ui.StyleAccent.GetForeground()))
		bar.EmptyColor = ui.StyleDim.GetForeground()
		return bar.ViewAs(float64(n-k.Min)/float64(k.Max-k.Min)) + " " + ui.StyleCyan.Render(fmt.Sprintf("%3d%s", n, cmp.Or(k.Unit, "%")))
	case controlLines:
		mask, err := config.ParseTaunts(v.Value)
		if err != nil {
			return ui.StyleCyan.Render(v.Value)
		}
		arrow := ui.StyleDim
		if picked {
			arrow = ui.StyleAccent
		}
		return ui.StyleCyan.Render(fmt.Sprintf("%d of %d on", bits.OnesCount16(mask), game.NumTauntLines)) + " " + arrow.Render("▸")
	case controlPicker:
		arrow := ui.StyleDim
		if picked {
			arrow = ui.StyleAccent
		}
		return arrow.Render("◂") + " " + ui.StyleCyan.Render(v.Value) + " " + arrow.Render("▸")
	}
	if v.Value == "" {
		return ui.StyleDim.Render("—") // nothing set, as the Slack keys are by default
	}
	return ui.StyleCyan.Render(k.Show(v.Value))
}

// settingsHint is the footer's keys for the setting picked out.
func (m *Model) settingsHint() string {
	key, ok := m.pickedKey()
	if !ok {
		if _, ok := m.joinCommand(); ok {
			return "enter host · y copy the join command · ↑↓ move · esc back · ? help"
		}
		return "enter host · ↑↓ move · esc back · ? help"
	}
	switch controlOf(key) {
	case controlLines:
		return "↑↓ move · → enter open · esc back · ? help"
	case controlSwitch:
		return "↑↓ move · ←→ enter flip · esc back · ? help"
	case controlSlider:
		return "↑↓ move · ←→ adjust · enter type a number · esc back · ? help"
	case controlPicker:
		if key.Custom {
			return "↑↓ move · ←→ space change · enter type a command · esc back · ? help"
		}
		return "↑↓ move · ←→ enter change · esc back · ? help"
	}
	return "↑↓ move · enter edit · esc back · ? help"
}
