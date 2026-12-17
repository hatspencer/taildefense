package tui

import (
	"fmt"

	tea "charm.land/bubbletea/v2"

	"taildefense/internal/config"
	"taildefense/internal/game"
	"taildefense/internal/ui"
)

// The Taunts screen, opened from the TAUNTS row in Settings: a switch for each line a taunt
// (J) may shout, which decides the lines this player's survivor shouts, heard by everyone in
// the game. The switches are one setting, TAUNTS, saved the moment one flips as every other
// setting is; the host takes it when the player joins, so a change applies from the next join.
// p plays the line under the cursor, on or off (shout.go).

// tauntsKey drives the Taunts screen: ↑↓ move, ← → enter space flip, p play, esc back to
// Settings.
func (m *Model) tauntsKey(k tea.KeyPressMsg) (tea.Model, tea.Cmd) {
	n := game.NumTauntLines
	switch keyName(k) {
	case "up", "k":
		m.tcursor = (m.tcursor + n - 1) % n
	case "down", "j", "tab":
		m.tcursor = (m.tcursor + 1) % n
	case "p":
		return m, m.playShout()
	case "q", "esc":
		m.stopShout(false)
		m.screen = screenSettings
	case "left", "h", "right", "l", "enter", "space":
		key, _ := config.Lookup(config.KeyTaunts)
		m.save(key, config.FormatTaunts(m.prefs.Taunts()^1<<m.tcursor))
	}
	return m, nil
}

// tauntsView is the Taunts screen: a switch and the words for each line, where the setting
// comes from under them, the line playing, and what the last flip or play said. In fewer than
// room rows, the hint that a change waits for the next join goes first, then the blank rows
// under the lines, then the one under the title, so the notice stays in view: 80x24 under a
// short header holds all fourteen lines and the notice. Past that the lines scroll as Settings
// does, a row each way saying there is more, with the cursor's line between.
func (m *Model) tauntsView(room int) []string {
	out := []string{gutter + ui.StyleBold.Render("Taunts") + "  " + ui.StyleDim.Render("the lines your survivor shouts on J; everyone hears them"), ""}
	var rows []string
	mask := m.prefs.Taunts()
	width := 0
	for _, l := range game.TauntLines {
		width = max(width, len(l.Name))
	}
	for i, l := range game.TauntLines {
		mark := "  "
		if i == m.tcursor {
			mark = ui.StyleAccent.Render("▶ ")
		}
		sw := ui.StyleDim.Render("○──") + " " + ui.StyleCyan.Render("off")
		if mask&(1<<i) != 0 {
			sw = ui.StyleAccent.Render("━━●") + " " + ui.StyleCyan.Render("on ")
		}
		row := fmt.Sprintf("%s%s%s %s  %s", gutter, mark, ui.StyleBold.Render(pad(l.Name, width+1)), sw, l.Text)
		if m.shout != nil && m.shout.line == i {
			row += "  " + ui.StyleAccent.Render("♪ playing")
		}
		rows = append(rows, row)
	}
	v := m.prefs.Get(config.KeyTaunts)
	src := string(v.Source)
	if v.Source == config.SourceEnv {
		src = v.Key.Env + " overrides"
	}
	hint := gutter + ui.StyleDim.Render("a change is heard from your next join")
	tail := []string{"", gutter + ui.StyleDim.Render(fmt.Sprintf("taunts = %s  (%s)", v.Value, src)), hint}
	if m.notice != "" {
		tail = append(tail, "", gutter+m.noticeText())
	}
	for _, drop := range []string{hint, "", ""} {
		if len(out)+len(rows)+len(tail) <= room {
			break
		}
		for i := len(tail) - 1; i >= 0; i-- {
			if tail[i] == drop {
				tail = append(tail[:i], tail[i+1:]...)
				break
			}
		}
	}
	if len(out)+len(rows)+len(tail) > room {
		out = out[:1]
	}
	if fit, total := room-len(out)-len(tail), len(rows); fit >= 4 && total > fit {
		start := min(max(m.tcursor-(fit-2)/2, 0), total-fit)
		rows = rows[start : start+fit]
		if start > 0 {
			rows[0] = gutter + ui.StyleDim.Render("  ↑ more")
		}
		if start+fit < total {
			rows[len(rows)-1] = gutter + ui.StyleDim.Render("  ↓ more")
		}
	}
	out = append(out, rows...)
	return append(out, tail...)
}
