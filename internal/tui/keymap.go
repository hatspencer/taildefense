package tui

import (
	"charm.land/bubbles/v2/help"
	"charm.land/bubbles/v2/key"
	tea "charm.land/bubbletea/v2"

	"taildefense/internal/ui"
)

// keyMap is every key the launcher's screens take, as Bubbles bindings: the keys each matches
// (by keyName, so enter is enter with shift held and a chord is not its letter) and the words
// the footer shows for it. A screen's handler matches with is; its footer lists bindings with
// the words for that screen (shortHelp).
//
// The help screen (?) lists Keys in keys.go, longer and grouped; a key added here wants a row
// there.
type keyMap struct {
	Up, Down, Move key.Binding // Move is Up and Down together, for the footer
	Left, Right    key.Binding
	Choose         key.Binding // enter, space
	Enter, Space   key.Binding // apart, where they differ (BROWSER in Settings)
	Back           key.Binding // q, esc: back, or quit from the menu
	Help           key.Binding // ?
	Update         key.Binding // u
	Restart        key.Binding // R
	PageUp         key.Binding
	PageDown       key.Binding
	Top            key.Binding // home, g
	Rescan         key.Binding // r: look for games, read the changelog, run the checks again
	Address        key.Binding // a: type an address on the join screen
	Copy           key.Binding // y: copy the join command on the host screen
	Star           key.Binding // f: make a taunt line the favourite
	Play           key.Binding // p: play a taunt line
	Yes, No        key.Binding // y, n: the uninstall's "are you sure?"
	Save, Cancel   key.Binding // enter, esc while a field is typed in
	AnyKey         key.Binding // the footer of the help screen
}

var keys = keyMap{
	Up:       key.NewBinding(key.WithKeys("up", "k"), key.WithHelp("↑", "move")),
	Down:     key.NewBinding(key.WithKeys("down", "j", "tab"), key.WithHelp("↓", "move")),
	Move:     key.NewBinding(key.WithKeys("up", "k", "down", "j", "tab"), key.WithHelp("↑↓", "move")),
	Left:     key.NewBinding(key.WithKeys("left", "h"), key.WithHelp("←", "back a step")),
	Right:    key.NewBinding(key.WithKeys("right", "l"), key.WithHelp("→", "on a step")),
	Choose:   key.NewBinding(key.WithKeys("enter", "space"), key.WithHelp("enter", "choose")),
	Enter:    key.NewBinding(key.WithKeys("enter"), key.WithHelp("enter", "choose")),
	Space:    key.NewBinding(key.WithKeys("space"), key.WithHelp("space", "choose")),
	Back:     key.NewBinding(key.WithKeys("q", "esc"), key.WithHelp("esc", "back")),
	Help:     key.NewBinding(key.WithKeys("?"), key.WithHelp("?", "help")),
	Update:   key.NewBinding(key.WithKeys("u"), key.WithHelp("u", "update")),
	Restart:  key.NewBinding(key.WithKeys("R"), key.WithHelp("R", "restart")),
	PageUp:   key.NewBinding(key.WithKeys("pgup"), key.WithHelp("pgup", "page up")),
	PageDown: key.NewBinding(key.WithKeys("pgdown"), key.WithHelp("pgdn", "page down")),
	Top:      key.NewBinding(key.WithKeys("home", "g"), key.WithHelp("home", "top")),
	Rescan:   key.NewBinding(key.WithKeys("r"), key.WithHelp("r", "rescan")),
	Address:  key.NewBinding(key.WithKeys("a"), key.WithHelp("a", "address")),
	Copy:     key.NewBinding(key.WithKeys("y"), key.WithHelp("y", "copy the join command")),
	Star:     key.NewBinding(key.WithKeys("f"), key.WithHelp("f", "favourite")),
	Play:     key.NewBinding(key.WithKeys("p"), key.WithHelp("p", "play")),
	Yes:      key.NewBinding(key.WithKeys("y"), key.WithHelp("y", "yes")),
	No:       key.NewBinding(key.WithKeys("n"), key.WithHelp("n", "no")),
	Save:     key.NewBinding(key.WithKeys("enter"), key.WithHelp("enter", "save")),
	Cancel:   key.NewBinding(key.WithKeys("esc"), key.WithHelp("esc", "cancel")),
	AnyKey:   key.NewBinding(key.WithKeys("any"), key.WithHelp("any key", "closes")),
}

// says is b with the footer's words for one screen: the same keys, other words.
func says(b key.Binding, keys, desc string) key.Binding {
	b.SetHelp(keys, desc)
	return b
}

// keyNamed is a key's name as a fmt.Stringer, for key.Matches.
type keyNamed string

func (k keyNamed) String() string { return string(k) }

// is reports whether k is one of bs, matched by its keyName.
func is(k tea.KeyPressMsg, bs ...key.Binding) bool {
	return key.Matches(keyNamed(keyName(k)), bs...)
}

// shortHelp is the footer's keys for what is on screen, in the order shown.
func (m *Model) shortHelp() []key.Binding {
	back, help := keys.Back, keys.Help
	switch {
	case m.typing:
		// The address being typed: enter joins it.
		return []key.Binding{says(keys.Save, "enter", "join"), keys.Cancel}
	case m.editing:
		return []key.Binding{keys.Save, keys.Cancel}
	case m.screen == screenUninstall && m.usure:
		return []key.Binding{keys.Move, keys.Choose, keys.Yes, says(keys.Back, "n/esc", "cancel")}
	case m.screen == screenUninstall:
		return []key.Binding{keys.Move, keys.Choose, says(keys.Back, "esc", "cancel")}
	case m.help || m.underHelp:
		return []key.Binding{keys.AnyKey}
	case m.screen == screenJoin:
		return []key.Binding{keys.Move, says(keys.Choose, "enter", "join"), keys.Address, keys.Rescan, back, help}
	case m.screen == screenSettings || m.screen == screenHost:
		return m.settingsHelp()
	case m.screen == screenChangelog:
		return []key.Binding{says(keys.Move, "↑↓", "scroll"), says(keys.Rescan, "r", "read again"), back, help}
	case m.screen == screenDoctor:
		return []key.Binding{says(keys.Move, "↑↓", "scroll"), says(keys.Rescan, "r", "check again"), back, help}
	case m.screen == screenKeys:
		return []key.Binding{says(keys.Move, "↑↓ pgup pgdn", "scroll"), back, help}
	case m.screen == screenLinks:
		return []key.Binding{keys.Move, says(keys.Choose, "enter", "open"), back, help}
	case m.screen == screenTaunts:
		return []key.Binding{keys.Move, says(keys.Choose, "←→ enter", "flip"), keys.Star, keys.Play, back, help}
	}
	return []key.Binding{keys.Move, keys.Choose, says(keys.Back, "q", "quit"), help}
}

// settingsHelp is the footer's keys for the setting picked out.
func (m *Model) settingsHelp() []key.Binding {
	tail := []key.Binding{keys.Back, keys.Help}
	with := func(bs ...key.Binding) []key.Binding { return append(append([]key.Binding{keys.Move}, bs...), tail...) }
	k, ok := m.pickedKey()
	if !ok {
		host := says(keys.Choose, "enter", "host")
		if _, ok := m.joinCommand(); ok {
			return with(host, keys.Copy)
		}
		return with(host)
	}
	switch controlOf(k) {
	case controlLines:
		return with(says(keys.Right, "→ enter", "open"))
	case controlSwitch:
		return with(says(keys.Choose, "←→ enter", "flip"))
	case controlSlider:
		return with(says(keys.Right, "←→", "adjust"), says(keys.Choose, "enter", "type a number"))
	case controlPicker:
		if k.Custom {
			return with(says(keys.Right, "←→ space", "change"), says(keys.Choose, "enter", "type a command"))
		}
		return with(says(keys.Choose, "←→ enter", "change"))
	}
	return with(says(keys.Choose, "enter", "edit"))
}

// helpBar is the footer's help, in the theme: keys in the help screen's colour, the words
// and the dots between dim.
func helpBar(width int) help.Model {
	h := help.New()
	h.ShortSeparator = " · "
	h.Styles = help.Styles{
		Ellipsis:       ui.StyleDim,
		ShortKey:       ui.StyleCyan,
		ShortDesc:      ui.StyleDim,
		ShortSeparator: ui.StyleDim,
	}
	h.SetWidth(width)
	return h
}
