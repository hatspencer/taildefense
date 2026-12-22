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
// p plays the line under the cursor, on or off (shout.go). f makes it the favourite, the line J
// pressed twice shouts, and on the favourite goes back to a random one: a setting of its own,
// TAUNT_FAVOURITE. A favourite that is off plays a random line, which the title says.

// tauntsKey drives the Taunts screen: ↑↓ move, ← → enter space flip, f favourite, p play, esc
// back to Settings.
func (m *Model) tauntsKey(k tea.KeyPressMsg) (tea.Model, tea.Cmd) {
	n := game.NumTauntLines
	switch {
	case is(k, keys.Up):
		m.tcursor = (m.tcursor + n - 1) % n
	case is(k, keys.Down):
		m.tcursor = (m.tcursor + 1) % n
	case is(k, keys.Star):
		key, _ := config.Lookup(config.KeyTauntFav)
		v := game.TauntLines[m.tcursor].Name
		if v == m.prefs.TauntFavourite() {
			v = config.TauntRandom
		}
		m.save(key, v)
	case is(k, keys.Play):
		return m, m.playShout()
	case is(k, keys.Back):
		m.stopShout(false)
		m.screen = screenSettings
	case is(k, keys.Left, keys.Right, keys.Choose):
		key, _ := config.Lookup(config.KeyTaunts)
		m.save(key, config.FormatTaunts(m.prefs.Taunts()^1<<m.tcursor))
	}
	return m, nil
}

// favourite is the favourite line's name, "" for a random one, and whether it is on.
func (m *Model) favourite() (string, bool) {
	fav := m.prefs.TauntFavourite()
	for i, l := range game.TauntLines {
		if l.Name == fav {
			return fav, m.prefs.Taunts()&(1<<i) != 0
		}
	}
	return "", false
}

// tauntsAbout is what the title says beside it: what the lines are, or with a favourite, what a
// double tap of J does now. In the title so that no window is too short for it.
func (m *Model) tauntsAbout() string {
	fav, on := m.favourite()
	switch {
	case fav == "":
		return ui.StyleDim.Render("the lines your survivor shouts on J; everyone hears them")
	case on:
		return ui.StyleDim.Render("everyone hears them · J twice: ") + ui.StyleAccent.Render("★ "+fav)
	case m.prefs.Taunts() == 0:
		return ui.StyleDim.Render("J twice: ") + ui.StyleWarn.Render("nothing, every line is off")
	}
	return ui.StyleDim.Render("everyone hears them · J twice: ") + ui.StyleWarn.Render("random, as ★ "+fav+" is off")
}

// tauntRows is the Taunts screen's lines, one row each, and how many of them are on.
func (m *Model) tauntRows() (rows []string, on int) {
	mask := m.prefs.Taunts()
	fav, _ := m.favourite()
	width := 0
	for _, l := range game.TauntLines {
		width = max(width, len(l.Name))
	}
	for i, l := range game.TauntLines {
		check, words := faint().Render("○"), ui.StyleDim.Render(l.Text)
		if mask&(1<<i) != 0 {
			check, words = ui.StyleAccent.Render("●"), l.Text
			on++
		}
		// The cursor's mark, then the line's, and a star after the favourite's name:
		// ▶ ● fuck-you   ★  Fuck you!
		mark, name := selectPad, pad(l.Name, width+1)
		if i == m.tcursor {
			mark, name = ui.StyleAccent.Render(selectMark), ui.StyleAccentBold.Render(name)
		}
		star := " "
		if l.Name == fav {
			star = ui.StyleAccent.Render("★")
		}
		play := "  "
		if m.shout != nil && m.shout.line == i {
			play = ui.StyleAccent.Render("♪ ")
		}
		rows = append(rows, gutter+mark+check+" "+name+star+play+words)
	}
	return rows, on
}

// tauntsView is the Taunts screen: a check-list of the lines, a mark and the name in one column
// and the words in the other, the line playing marked; under it how many are on and where
// that comes from, and what the last flip or play said. In fewer than room rows, the hint
// that a change waits for the next join goes first, then the blank rows under the lines, then
// the one under the title, so the notice stays in view: 80x24 under a short header holds all
// fourteen lines and the notice. Past that the lines scroll as Settings does, a row each way
// saying there is more and a track on the right edge, with the cursor's line between. rows and
// on are tauntRows'.
func (m *Model) tauntsView(room int, rows []string, on int) []string {
	out := []string{gutter + sectionTitle("Taunts", "") + "  " + m.tauntsAbout(), ""}
	v := m.prefs.Get(config.KeyTaunts)
	summary := ui.StyleBold.Render(fmt.Sprintf("%d of %d on", on, game.NumTauntLines)) + faint().Render(" · ")
	switch v.Source {
	case config.SourceEnv:
		summary += ui.StyleYellow.Render(v.Key.Env + " overrides them in this shell")
	case config.SourceFlag:
		summary += ui.StyleYellow.Render("--taunts overrides them for this run")
	case config.SourceFile:
		summary += ui.StyleDim.Render("saved · td config taunts --reset")
	default:
		summary += ui.StyleDim.Render("default")
	}
	hint := gutter + ui.StyleDim.Render("a change is heard from your next join")
	tail := []string{"", gutter + summary, hint}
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
	out = append(out, m.scrolled(rows, m.tcursor, room-len(out)-len(tail))...)
	return append(out, tail...)
}
