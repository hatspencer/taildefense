package tui

import (
	"fmt"
	"math/bits"
	"strconv"
	"strings"

	"charm.land/bubbles/v2/textinput"
	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"

	"taildefense/internal/config"
	"taildefense/internal/game"
	"taildefense/internal/ui"
)

// The settings screen and the host screen draw each setting as the control its kind takes, in
// one list each: the host screen the settings only a hosted game reads (config.Key.Host), over
// a Start hosting button, and Settings the rest. The controls' look is in controls.go.
//
//	a number in a range (VOLUME, MUSIC, RETICLE_SIZE)  a slider: ← → step it, enter types one
//	on or off (FOG, RETICLE)                           a switch: ← → enter space flip it
//	one of a few values (DIFFICULTY, WAVES, MODE,      a picker: ← → step, enter space advance
//	WIPE, SECOND_LOOT, EVAC)
//	BROWSER                                            a picker that also takes a command,
//	                                                   typed after enter
//	anything else (NAME, PORT, END_SOUND, Slack)       text, typed after enter
//	TAUNTS                                             a row that opens the Taunts screen, a
//	                                                   switch a line (taunts.go)
//
// Every change is saved at once through save, as typing one and pressing enter always was.

// settingList is the settings the screen lists: the host's on the host screen, the rest on
// Settings. TAUNT_FAVOURITE is on neither: the Taunts screen picks it.
func (m *Model) settingList() []config.Key {
	host := m.screen == screenHost
	var out []config.Key
	for _, k := range config.Keys {
		if k.Host == host && !k.OnLines {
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
	switch {
	case is(k, keys.Up):
		*cur = (*cur + n - 1) % n
		return m, nil
	case is(k, keys.Down):
		*cur = (*cur + 1) % n
		return m, nil
	case is(k, keys.Back):
		m.screen = screenMenu
		return m, nil
	case is(k, keys.Copy):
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
		if is(k, keys.Choose) {
			return m.quit(Action{Kind: ActionHost})
		}
		return m, nil
	}
	c := controlOf(key)
	if c == controlLines {
		switch {
		case is(k, keys.Right, keys.Choose):
			m.screen, m.tcursor, m.notice = screenTaunts, 0, ""
		}
		return m, nil
	}
	switch {
	case is(k, keys.Left):
		m.adjust(key, -1)
		return m, m.ensureTick()
	case is(k, keys.Right):
		m.adjust(key, 1)
		return m, m.ensureTick()
	case is(k, keys.Space):
		// Space flips and steps like enter, and is enter elsewhere: on BROWSER it steps
		// where enter types a command.
		if c == controlSwitch || c == controlPicker {
			m.adjust(key, 1)
			return m, nil
		}
		return m, m.openEdit(key)
	case is(k, keys.Enter):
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
		if next != n && m.save(key, strconv.Itoa(next)) {
			m.startSlide(key, n)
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

// keyColumn is the width of the settings' names, so every control lines up past them.
func keyColumn() int {
	w := 0
	for _, k := range config.Keys {
		if k.OnLines {
			continue // no row
		}
		w = max(w, len(k.Name))
	}
	return w + 1
}

// controlColumn is the cell a setting's control starts on, its lead first, past the gutter, the
// mark, the name and its source mark; controlWidth is the room past the lead to a cell short of
// the column's edge.
func controlColumn() int { return len(gutter) + len(selectPad) + keyColumn() + 2 }

func (m *Model) controlWidth() int { return max(m.bodyWidth()-controlColumn()-3, 8) }

// fieldPrompt is the mark before a setting being typed. It stands in the control's lead, so the
// typed text starts where the value stood.
const fieldPrompt = "› "

// inputWidth is the cells a setting being typed has past its prompt: the field scrolls
// within it.
func (m *Model) inputWidth() int {
	return max(m.controlWidth()-3, 4)
}

// inputView is the setting being typed, with its cursor: the terminal's own where the
// launcher is running (the mark render turns into it), a reversed cell in a still frame.
func (m *Model) inputView() string {
	if w := m.inputWidth(); m.input.Width() != w {
		m.input.SetWidth(w)
	}
	s := m.input.View()
	c := m.input.Cursor()
	prompt := ui.StyleAccent.Render(fieldPrompt)
	if c == nil {
		return prompt + strings.TrimRight(s, " ")
	}
	x, end := c.X, ansi.StringWidth(s)
	left, right := ansi.Cut(s, 0, x), ansi.Cut(s, x, end)
	if m.markCursor {
		return prompt + left + cursorMark + strings.TrimRight(right, " ")
	}
	at := ansi.Strip(ansi.Cut(s, x, x+1))
	if at == "" {
		at = " "
	}
	return prompt + left + ui.StyleSelected.Render(at) + strings.TrimRight(ansi.Cut(s, x+1, end), " ")
}

// sliderWidth is a slider's bar: wider in a wider window, never so narrow a step does not
// show.
func (m *Model) sliderWidth() int {
	return min(max((m.bodyWidth()-40)/2, 10), 30)
}

// settingValue is a setting's value drawn as its control, in at most controlWidth cells.
func (m *Model) settingValue(k config.Key, v config.Value, picked bool) string {
	if picked && m.editing {
		return m.inputView()
	}
	if c := controlOf(k); c == controlPicker {
		return pickerView(ansi.Truncate(v.Value, max(m.controlWidth()-6, 4), "…"), picked)
	}
	return controlLead + m.controlView(k, v, picked)
}

// controlLead is the two cells before every control but a picker's, which puts its ◂ there, and
// a field's, which puts its prompt there: the values line up whatever they are drawn as.
const controlLead = "  "

// controlView is a setting's control past its lead.
func (m *Model) controlView(k config.Key, v config.Value, picked bool) string {
	w := m.controlWidth()
	switch controlOf(k) {
	case controlSwitch:
		return switchView(config.ParseOnOff(v.Value, false), picked)
	case controlSlider:
		n, err := strconv.Atoi(v.Value)
		if err != nil {
			return v.Value
		}
		num := ui.StyleDim.Render(levelText(k, n))
		if picked {
			num = ui.StyleBold.Render(levelText(k, n))
		}
		return sliderBar(m.sliderLevel(k, n), m.sliderWidth(), picked) + "  " + num
	case controlLines:
		mask, err := config.ParseTaunts(v.Value)
		if err != nil {
			return v.Value
		}
		arrow := faint()
		if picked {
			arrow = ui.StyleAccent
		}
		s := fmt.Sprintf("%d of %d on", bits.OnesCount16(mask), game.NumTauntLines)
		if fav, on := m.favourite(); fav != "" {
			if !on {
				fav += " is off"
			}
			s += " · ★ " + fav
		}
		return ansi.Truncate(s, max(w-2, 4), "…") + " " + arrow.Render("▸")
	}
	if v.Value == "" {
		return faint().Render("—") // nothing set, as the Slack keys are by default
	}
	if k.Name == config.KeyEndSound {
		return shortPath(v.Value, w)
	}
	return ansi.Truncate(k.Show(v.Value), w, "…")
}

// settingHint is the lines under the setting picked out, lines of them at most: what it does
// and where its value comes from, the note after the help where both fit on a line. With
// three, the help wraps to two; with two, the help is cut to one and the note goes under it;
// with one, both share it, the help cut short.
func settingHint(k config.Key, v config.Value, width, lines int) []string {
	indent := gutter + selectPad
	room := max(width-len(indent), 10)
	note := sourceNote(k, v)
	sep := faint().Render(" · ")
	if ansi.StringWidth(k.Help)+3+ansi.StringWidth(note) <= room {
		return []string{indent + ui.StyleDim.Render(k.Help) + sep + note}
	}
	switch {
	case lines <= 1:
		cut := max(room-ansi.StringWidth(note)-3, 8)
		return []string{indent + ui.StyleDim.Render(ansi.Truncate(k.Help, cut, "…")) + sep + note}
	case lines == 2:
		return []string{indent + ui.StyleDim.Render(ansi.Truncate(k.Help, room, "…")), indent + note}
	}
	help := strings.Split(ansi.Wordwrap(k.Help, room, ""), "\n")
	if len(help) > 2 {
		help = help[:2]
		help[1] = ansi.Truncate(help[1]+" …", room, "…")
	}
	var out []string
	for _, l := range help {
		out = append(out, indent+ui.StyleDim.Render(l))
	}
	if last := help[len(help)-1]; ansi.StringWidth(last)+3+ansi.StringWidth(note) <= room {
		out[len(out)-1] += sep + note
		return out
	}
	return append(out, indent+note)
}

// air is how much room the settings are laid out with: the groups under their labels or set
// apart by a blank row, and the lines the picked-out setting's hint may take.
type air struct {
	labels, apart bool
	hint          int
}

// airs is the layouts from the most room to the least: settingsView takes the first that fits.
var airs = [...]air{{true, true, 3}, {false, true, 2}, {false, true, 1}, {false, false, 2}, {false, false, 1}}

// settingsRows is the screen's rows under its title, and the one picked out, laid out with a.
// On the host screen Start hosting comes last, after a blank row, with the command the others
// join with beside it. What the one picked out does is not among them (settingsHint): the
// rows are the same wherever the cursor is.
func (m *Model) settingsRows(a air) (rows []string, at int) {
	cur := *m.cursorAt()
	bw := m.bodyWidth()
	for i, k := range m.settingList() {
		if g, ok := settingGroups[k.Name]; ok && a.apart {
			if i > 0 {
				rows = append(rows, "")
			}
			if a.labels {
				rows = append(rows, groupLabel(g, min(controlColumn()+len(controlLead)+m.sliderWidth()+6, bw-2)))
			}
		}
		picked := i+m.startRow() == cur
		v := m.prefs.Get(k.Name)
		name := strings.ToLower(k.Name)
		label := plainItem(name)
		if picked {
			label = selected(name)
			at = len(rows)
		}
		label = padTo(label+sourceMark(v), len(selectPad)+keyColumn()+2)
		rows = append(rows, gutter+label+m.settingValue(k, v, picked))
	}
	if m.screen == screenHost {
		picked := cur == 0
		rows = append(rows, "")
		if picked {
			at = len(rows)
		}
		rows = append(rows, gutter+selectPad+startButton(picked)+m.joinBeside(bw))
	}
	return rows, at
}

// settingsHint is what the row picked out does, under the rows after a blank one: always
// a.hint lines, blank ones after a shorter hint, so the screen holds still as the cursor moves.
func (m *Model) settingsHint(a air) []string {
	var hint []string
	if k, ok := m.pickedKey(); ok {
		hint = settingHint(k, m.prefs.Get(k.Name), m.bodyWidth(), a.hint)
	} else {
		hint = []string{gutter + selectPad + ui.StyleDim.Render(fmt.Sprintf("hosts on port %d · enter starts the game", m.prefs.Port()))}
	}
	for len(hint) < a.hint {
		hint = append(hint, "")
	}
	return append([]string{""}, hint[:a.hint]...)
}

// joinBeside is what stands beside Start hosting: the command the others type to join, to
// copy with y, or that the game stays on this machine without tailscale.
func (m *Model) joinBeside(width int) string {
	room := width - len(gutter) - len(selectPad) - 19 - 3
	cmd, ok := m.joinCommand()
	if !ok {
		return "   " + ui.StyleDim.Render(ansi.Truncate("this machine only until tailscale is up", max(room, 1), "…"))
	}
	for _, s := range []string{
		ui.StyleDim.Render("the others join with ") + ui.StyleBold.Render(cmd) + faint().Render("  y copies"),
		ui.StyleBold.Render(cmd) + faint().Render("  y copies"),
		ui.StyleBold.Render(cmd),
	} {
		if ansi.StringWidth(s) <= room {
			return "   " + s
		}
	}
	return ""
}

// settingsLaid is the settings' rows in each air, laid out the first time a frame asks for
// them: a frame asks settingsView twice.
type settingsLaid struct {
	m    *Model
	rows [len(airs)][]string
	at   [len(airs)]int
	done [len(airs)]bool
}

func (m *Model) settingsLaid() *settingsLaid { return &settingsLaid{m: m} }

// get is settingsRows with airs[i].
func (l *settingsLaid) get(i int) ([]string, int) {
	if !l.done[i] {
		l.rows[i], l.at[i] = l.m.settingsRows(airs[i])
		l.done[i] = true
	}
	return l.rows[i], l.at[i]
}

// settingsView is the settings screen or the host screen, as many rows as room holds: the
// most air that fits, and past the least the list scrolls to keep the one picked out, and its
// help, in view, so a short window or a long error over it never hides a setting for good.
func (m *Model) settingsView(room int, laid *settingsLaid) []string {
	name := "Settings"
	if m.screen == screenHost {
		name = "Host a game"
	}
	// No save step and nothing to confirm: every change is written as it is made, and says so
	// up front. Shorter where a long path would push the point off the line.
	saves := "changes save as you make them, to " + prefsPath()
	if len(gutter)+len(name)+2+ansi.StringWidth(saves) > m.bodyWidth() {
		saves = "changes save at once, to " + prefsPath()
	}
	if m.screen == screenHost {
		// The file is named in Settings; here a line that fits whatever the path's length.
		saves = "changes save as you make them, as in Settings"
	}
	out := []string{gutter + sectionTitle(name, saves), ""}
	var tail []string
	if m.notice != "" {
		tail = []string{"", gutter + m.noticeText()}
	}
	var rows, hint []string
	at := 0
	for i := range airs {
		rows, at = laid.get(i)
		hint = m.settingsHint(airs[i])
		// A row to spare above the footer for any air at all; the least takes every row.
		if spare := room - len(out) - len(rows) - len(hint) - len(tail); spare >= 1 || spare == 0 && i == len(airs)-1 {
			break
		}
	}
	out = append(out, m.scrolled(rows, at, room-len(out)-len(hint)-len(tail))...)
	out = append(out, hint...)
	return append(out, tail...)
}

// scrolled is rows in fit rows, when they need more: the window moves to keep the row at, and
// the few under it, in view; a row each way says there is more, and a track on the right edge
// shows where the window is.
func (m *Model) scrolled(rows []string, at, fit int) []string {
	total := len(rows)
	if fit < 4 || total <= fit {
		return rows
	}
	start := min(max(at-(fit-2)/2, 0), total-fit)
	rows = append([]string(nil), rows[start:start+fit]...)
	if start > 0 {
		rows[0] = gutter + ui.StyleDim.Render("  ↑ more")
	}
	if start+fit < total {
		rows[len(rows)-1] = gutter + ui.StyleDim.Render("  ↓ more")
	}
	return withScrollbar(rows, start, total, m.bodyWidth())
}
