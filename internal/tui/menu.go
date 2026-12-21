package tui

import (
	"fmt"
	"math"
	"strings"

	"charm.land/lipgloss/v2"

	"taildefense/internal/cli"
	"taildefense/internal/ui"
)

// The menu is four groups, in the order they are wanted: the pair people come for (Host a
// game, Join a game), the kit (Settings, Keys, Screenshots), td itself (Changelog, Doctor,
// Help & links, the update, Uninstall), and Quit. Up and down go through them as one list.
func menuGroup(it menuItem) int {
	switch it {
	case itemHost, itemJoin:
		return 0
	case itemSettings, itemKeys, itemScreenshots:
		return 1
	case itemQuit:
		return 3
	}
	return 2
}

// menuLook is how roomy the menu is drawn: hints says the pair's hints show whether picked
// out or not; air is where empty lines go, airAll between every two groups, airPair only
// under the pair, airNone nowhere.
type menuLook struct {
	hints bool
	air   int
}

const (
	airNone = iota
	airPair
	airAll
)

// menuLooks are the menu's looks from the roomiest; menuView takes the first that fits.
var menuLooks = []menuLook{{true, airAll}, {false, airAll}, {false, airPair}, {false, airNone}}

// menuView is the menu laid out to w in room lines. Where the items do not fit in the tightest
// look, what follows them goes, the notice last, and then the items scroll to keep the one
// picked out, and its hint, in view.
func (m *Model) menuView(w, room int) []string {
	items := m.menu()
	if m.cursor >= len(items) {
		m.cursor = len(items) - 1
	}
	tight := menuLooks[len(menuLooks)-1]
	notice, news := m.menuTail()
	tail := append(notice, news...)
	if menuHeight(items, tight)+len(tail) > room {
		tail = notice
		if room-len(tail) < 4 {
			tail = nil
		}
	}
	look := menuLookFor(items, len(tail), room)
	rows, at := m.menuRows(items, look)
	return append(m.scrolled(rows, at, room-len(tail)), tail...)
}

// menuLookFor is the roomiest look whose rows and tail lines fit in room, the tightest when
// none does.
func menuLookFor(items []menuItem, tail, room int) menuLook {
	for _, lk := range menuLooks {
		if menuHeight(items, lk)+tail <= room {
			return lk
		}
	}
	return menuLooks[len(menuLooks)-1]
}

// airBefore is whether the look puts an empty line before item i: at the top of its group.
func airBefore(items []menuItem, i int, lk menuLook) bool {
	if i == 0 || menuGroup(items[i]) == menuGroup(items[i-1]) {
		return false
	}
	return lk.air == airAll || lk.air == airPair && menuGroup(items[i]) == 1
}

// menuHeight is the most lines the menu's rows take in a look, wherever the cursor is: the
// look must not change as the cursor moves, or the rows would jump under it.
func menuHeight(items []menuItem, lk menuLook) int {
	n := len(items) + 1 // and the picked-out row's hint
	for i, it := range items {
		if airBefore(items, i, lk) {
			n++
		}
		if lk.hints && menuGroup(it) == 0 {
			n++
		}
	}
	return n
}

// menuRows draws the items: the picked-out one marked and its label in the accent's gradient,
// its hint under it; the bar in the gutter beside it, or on its way there. at is the row of
// the one picked out.
func (m *Model) menuRows(items []menuItem, lk menuLook) (out []string, at int) {
	rowOf := make([]int, len(items))
	glide := m.glideAt()
	for i, it := range items {
		if airBefore(items, i, lk) {
			out = append(out, "")
		}
		label := itemLabels[it]
		if it == itemUpdate && m.updateWaiting() {
			label = "Update td now"
		}
		rowOf[i] = len(out)
		near := clamp01(1 - math.Abs(glide-float64(i)))
		out = append(out, gutter+m.menuLabel(label, i == m.cursor, menuGroup(it) == 0, near))
		// The hint on its own line under the choice, so a narrow window keeps the end of it
		// (the join command, on Host a game) rather than cutting it off.
		if i == m.cursor || lk.hints && menuGroup(it) == 0 {
			if desc := m.itemHint(it); desc != "" {
				out = append(out, gutter+itemNote(desc))
			}
		}
	}
	at = rowOf[min(max(m.cursor, 0), len(rowOf)-1)]
	if !colorOn() {
		return out, at
	}
	// The bar, at half a line's precision: a whole cell on a row, or two quarter cells across
	// the line between two.
	line := menuLineAt(rowOf, glide)
	r := int(math.Floor(line))
	bar := ink(rampHex(accentRest))
	put := func(y int, g string) {
		if y >= 0 && y < len(out) {
			out[y] = bar.Render(g) + strings.TrimPrefix(out[y], " ")
		}
	}
	switch f := line - float64(r); {
	case f < 0.25:
		put(r, "▌")
	case f > 0.75:
		put(r+1, "▌")
	default:
		put(r, "▖")
		put(r+1, "▘")
	}
	return out, at
}

// menuLineAt is the screen line of menu row at, a fraction between two items' lines.
func menuLineAt(rowOf []int, at float64) float64 {
	if len(rowOf) == 0 {
		return 0
	}
	at = min(max(at, 0), float64(len(rowOf)-1))
	i := int(math.Floor(at))
	if i >= len(rowOf)-1 {
		return float64(rowOf[len(rowOf)-1])
	}
	f := at - float64(i)
	return float64(rowOf[i]) + f*float64(rowOf[i+1]-rowOf[i])
}

// menuLabel is one item's row after the gutter. The picked-out label is the accent running
// to a hotter shade, brightening from the text colour as the bar arrives (near 0 to 1); a
// label the bar is leaving keeps a little of the accent until it is gone. The pair is bold.
func (m *Model) menuLabel(label string, picked, pair bool, near float64) string {
	text := ui.Hex(ui.ColorText)
	if picked {
		from := ui.Mix(text, rampHex(accentRest), near)
		to := ui.Mix(text, glowHex(), near)
		return ui.StyleAccent.Render(selectMark) + gradient(label, true, from, to)
	}
	st := lipgloss.NewStyle().Bold(pair && colorOn())
	if near > 0 && colorOn() {
		st = st.Foreground(ui.Color(ui.Mix(text, rampHex(accentRest), 0.7*near)))
	}
	return selectPad + st.Render(label)
}

// menuTail is what follows the items: a notice, and what an update brought.
func (m *Model) menuTail() (notice, out []string) {
	if m.notice != "" {
		notice = []string{"", gutter + m.noticeText()}
	}
	if n := m.whatsNew(); n != nil {
		// The head reads "what's new  abc1234 → def5678  (3 commits)": its first words the
		// title, the rest the note on it.
		title, note, _ := strings.Cut(n.Head, "  ")
		if title != "" {
			title = strings.ToUpper(title[:1]) + title[1:]
		}
		out = append(out, "", gutter+sectionTitle(title, strings.TrimSpace(note)))
		for _, c := range n.Changes {
			out = append(out, gutter+"  "+ui.StyleAccent.Render(c[0])+"  "+c[1])
		}
		if n.More > 0 {
			out = append(out, gutter+"  "+ui.StyleDim.Render(fmt.Sprintf("+ %d more", n.More)))
		}
	}
	return notice, out
}

// startHint is said under Start hosting: how the others join.
func (m *Model) startHint() string {
	if cmd, ok := m.joinCommand(); ok {
		return "host on port " + fmt.Sprint(m.prefs.Port()) + "; the others join with " + cmd
	}
	return fmt.Sprintf("host on port %d, this machine only until tailscale is up", m.prefs.Port())
}

func (m *Model) itemHint(it menuItem) string {
	switch it {
	case itemHost:
		if cmd, ok := m.joinCommand(); ok {
			return "the host's settings, then start; the others join with " + cmd
		}
		return fmt.Sprintf("the host's settings, then start; on port %d, this machine only until tailscale is up", m.prefs.Port())
	case itemJoin:
		return "find games on your tailnet, or type an address"
	case itemSettings:
		return "name " + m.prefs.Name() + " · port " + fmt.Sprint(m.prefs.Port()) + " · browser " + m.prefs.Browser()
	case itemUpdate:
		switch st := m.sess.Update(); {
		case st.State == cli.UpdateFollowing:
			return "td update on the branch you follow, then back here"
		case st.State == cli.UpdatePinned:
			return "td is " + st.Text() + ": td update leaves it there, td update -f returns to main"
		case m.updateWaiting():
			return "a newer td is out · td update, then back here"
		}
		return "td update: gets and installs a newer td if there is one, then back here"
	case itemChangelog:
		return "the latest commits, and which of them this td is"
	case itemKeys:
		return "the game's keys in the browser, and what each does"
	case itemDoctor:
		return "check tailscale, the browser and what updates need"
	case itemScreenshots:
		return "open the folder of finished games' scoreboards"
	case itemLinks:
		return "report a bug, ask a question, the guide, the community, support the author"
	case itemRestart:
		return "start the updated td in place of this one"
	case itemUninstall:
		return "remove td from this machine, keeping your settings or not; asks first"
	}
	return ""
}

// noticeText is the notice as a toast on the surface, its words as they were said.
func (m *Model) noticeText() string { return toast(m.notice, m.bad) }
