package tui

import (
	"fmt"
	"strings"
	"time"

	"charm.land/lipgloss/v2"
	"github.com/charmbracelet/x/ansi"

	"taildefense/internal/cli"
	"taildefense/internal/ui"
)

// The reading screens: the changelog as a timeline, the doctor's checks as a checklist, the
// game's keys as cards. Each scrolls on a scrollList (scroll.go).

// changelogView lists the latest commits on the branch td follows as a timeline, newest first:
// the day once, at its first commit; commits newer than this td in the accent, this td's own
// on a band across the row, the ones it already has dim. A td behind says so first, with the
// key that updates it. room is the lines it has.
func (m *Model) changelogView(elapsed time.Duration, room int) []string {
	c, err, reading := m.sess.changelog()
	note := ""
	switch {
	case reading:
		note = ui.StyleCyan.Render(spinner(elapsed) + " reading the latest commits")
	case c != nil:
		note = ui.StyleDim.Render(fmt.Sprintf("latest %s on %s", plural(len(c.Commits), "commit"), c.Source))
	}
	out := []string{gutter + sectionTitle("Changelog", "") + "  " + note, ""}
	switch {
	case err != nil && !reading:
		return append(out, gutter+ui.StyleRed.Render("✘ could not read the changelog: ")+oneLine(err.Error()),
			gutter+ui.StyleDim.Render("r tries again"))
	case c == nil:
		return out
	}

	ver := m.o.Version
	switch {
	case c.Local == 0:
		out = append(out, gutter+ui.StyleGreen.Render("✔ td "+ver+" is the latest"))
	case c.Local > 0:
		out = append(out, gutter+ui.StyleWarn.Render(fmt.Sprintf("▲ td %s is %s behind", ver, plural(c.Local, "commit")))+
			"   "+keycap("u")+ui.StyleDim.Render(" updates now"))
	default:
		out = append(out, gutter+ui.StyleYellow.Render("td "+ver+" is not among these")+
			ui.StyleDim.Render(" · older than all of them, or built from elsewhere"))
	}
	out = append(out, "")

	width := m.bodyWidth() - 2 // the scroll track's room, kept whether it shows or not
	list := scrollList{total: len(c.Commits), noun: "commits"}
	day := ""
	for i, e := range c.Commits {
		date := strings.Repeat(" ", len(e.Date))
		if e.Date != day {
			date, day = e.Date, e.Date
		}
		list.add(commitRow(e, date, i, c.Local, width), i)
	}
	// Open with this td's own commit in view, a third of the way down, then scroll from there.
	shown := max(room-len(out)-1, 1)
	if m.lscroll < 0 {
		m.lscroll = 0
		if c.Local >= shown {
			m.lscroll = c.Local - shown/3
		}
	}
	return append(out, list.view(&m.lscroll, room-len(out), m.bodyWidth())...)
}

// commitRow is one commit of the timeline, width cells at most: its date (blank after the
// day's first), a mark, the hash as a small chip and the subject, cut to fit. local is the
// index of this td's commit, -1 when it is not among them.
func commitRow(e cli.Commit, date string, i, local, width int) string {
	const here = "◀ this td"
	if i == local {
		// You are here: a band across the row, where colour is on.
		band := ui.StyleSurface
		lead := gutter + date + "  " + "◆ " + e.Hash + "  "
		subject := ansi.Truncate(e.Subject, max(width-ansi.StringWidth(lead)-len([]rune(here))-3, 1), "…")
		fill := max(width-ansi.StringWidth(lead+subject)-len([]rune(here))-1, 2)
		if !colorOn() {
			return lead + subject + strings.Repeat(" ", fill) + here
		}
		on := func(st lipgloss.Style) lipgloss.Style { return st.Background(band.GetBackground()) }
		return gutter + on(ui.StyleDim).Render(date+"  ") + on(ui.StyleGreen).Render("◆ ") +
			on(ui.StyleSurfaceDim).Render(e.Hash) + on(ui.StyleDim).Render("  ") +
			on(ui.StyleBold).Render(subject+strings.Repeat(" ", fill)) + on(ui.StylePass).Render(here+" ")
	}
	room := width - ansi.StringWidth(gutter+date+"  ● "+e.Hash+"  ")
	switch {
	case local >= 0 && i > local:
		// Older than this td: it has these already.
		return gutter + ui.StyleDim.Render(date+"  · ") + hashChip(e.Hash) + "  " +
			ui.StyleDim.Render(ansi.Truncate(e.Subject, max(room, 1), "…"))
	default:
		// Newer than this td: what an update brings.
		return gutter + ui.StyleDim.Render(date+"  ") + ui.StyleAccent.Render("● ") + hashChip(e.Hash) + "  " +
			ansi.Truncate(e.Subject, max(room, 1), "…")
	}
}

// hashChip is a commit's hash as a small dim chip on the theme's surface; its text alone
// with colour off.
func hashChip(h string) string {
	if !colorOn() {
		return h
	}
	return ui.StyleSurfaceDim.Render(h)
}

// The doctor's checklist: td doctor's report (cli.DoctorReport) read back line by line, each
// check a row with its mark, its details dim under its words, the verdict at the top.

// check is one line of the doctor's report: what kind it is and its words.
type check struct {
	kind byte // 'p' pass, 'f' fail, 'w' warn, 'i' info, 'k' the closing tick, 'd' detail, 0 other
	text string
}

// readCheck sorts a line of the report by the word or mark ui.Printer starts it with.
func readCheck(line string) check {
	s := ansi.Strip(line)
	for _, p := range []struct {
		pre  string
		kind byte
	}{{"  PASS ", 'p'}, {"  FAIL ", 'f'}, {"  INFO ", 'i'}, {"  ▲ ", 'w'}, {"  ✔ ", 'k'}} {
		if strings.HasPrefix(s, p.pre) {
			return check{p.kind, strings.TrimPrefix(s, p.pre)}
		}
	}
	if strings.HasPrefix(s, "    ") {
		return check{'d', strings.TrimSpace(s)}
	}
	return check{0, strings.TrimSpace(s)}
}

// checkMark is a check's mark: its shape says pass, fail, warn or note without colour.
func checkMark(kind byte) string {
	switch kind {
	case 'p', 'k':
		return ui.StylePass.Render("✔")
	case 'f':
		return ui.StyleFail.Render("✘")
	case 'w':
		return ui.StyleWarn.Render("▲")
	}
	return ui.StyleInfo.Render("•")
}

// doctorView shows td doctor's report as a checklist, scrolled to dscroll: the verdict at the
// top, the checks as they come in while they run, a spinner where the next one is being
// made. room is the lines it has.
func (m *Model) doctorView(elapsed time.Duration, room int) []string {
	lines, ok, running := m.sess.doctor()
	checks := make([]check, 0, len(lines))
	fails, warns := 0, 0
	verdict := ""
	for _, l := range lines {
		c := readCheck(l)
		switch {
		case c.kind == 'k':
			verdict = c.text
			continue
		case c.kind == 'f' && !running && fails > 0 && strings.Contains(c.text, "to fix before friends can join"):
			verdict = c.text // the count of failures, said last
			continue
		case c.kind == 0 && c.text == "":
			continue
		case c.kind == 'f':
			fails++
		case c.kind == 'w':
			warns++
		}
		checks = append(checks, c)
	}

	title := gutter + sectionTitle("Doctor", "")
	switch {
	case running:
		title += "  " + ui.StyleCyan.Render(spinner(elapsed)+" checking this machine")
	case lines != nil && ok:
		title += "  " + ui.StylePass.Render("✔ ready to host and join")
	case lines != nil:
		title += "  " + ui.StyleFail.Render("✘ friends cannot join yet")
	}
	out := []string{title}
	if !running && lines != nil {
		sum := ui.StyleDim.Render(verdict)
		if warns > 0 {
			sum += ui.StyleDim.Render(" · ") + ui.StyleWarn.Render(plural(warns, "warning"))
		}
		for _, l := range hanging(sum, m.bodyWidth()-len(gutter)-2, 0) {
			out = append(out, gutter+l)
		}
	}
	out = append(out, "")

	width := m.bodyWidth() - 2
	// A line of air between checks where they all fit with it.
	list := doctorList(checks, width, running, elapsed, true)
	if len(list.rows) > room-len(out) {
		list = doctorList(checks, width, running, elapsed, false)
	}
	return append(out, list.view(&m.dscroll, room-len(out), m.bodyWidth())...)
}

// doctorList is the checks as the lines of a list width cells wide, with a line of air
// between checks or not; while they run, a spinner where the next one is being made.
func doctorList(checks []check, width int, running bool, elapsed time.Duration, air bool) scrollList {
	const indent = 4 // the mark, a space, and the gutter's two: where a check's words start
	list := scrollList{noun: "checks"}
	n := -1
	for _, c := range checks {
		switch c.kind {
		case 'd', 0:
			for _, l := range hanging(c.text, width-len(gutter)-indent, 0) {
				list.add(gutter+strings.Repeat(" ", indent)+ui.StyleDim.Render(l), max(n, 0))
			}
		default:
			n++
			text := c.text
			if c.kind == 'f' {
				text = ui.StyleBold.Render(text)
			}
			if n > 0 && air {
				list.add("", -1)
			}
			for i, l := range hanging(text, width-len(gutter)-indent, indent) {
				if i == 0 {
					l = "  " + checkMark(c.kind) + " " + l
				}
				list.add(gutter+l, n)
			}
		}
	}
	if running {
		if n >= 0 && air {
			list.add("", -1)
		}
		list.add(gutter+"  "+ui.StyleCyan.Render(spinner(elapsed))+" "+ui.StyleDim.Render("checking…"), -1)
	}
	list.total = n + 1
	return list
}

// The game's keys as reference cards: a card a group, its title above, each key a keycap and
// what it does after it. Two columns of cards side by side where the column is wide enough.

// keysCardMin is the narrowest a card is laid out in a column of two.
const keysCardMin = 52

// keysView is the game's keys (cli.GameKeys) as cards under the screen's title, scrolled to
// kscroll. room is the lines it has.
func (m *Model) keysView(room int) []string {
	out := []string{gutter + sectionTitle("Keys", "the game's keys, in the browser · td keys prints them"), ""}
	width := m.bodyWidth() - len(gutter) - 2 // the gutter, and the scroll track's room
	capW := 0
	for _, k := range cli.GameKeys {
		capW = max(capW, keycapWidth(k.Keys))
	}
	type card struct {
		rows  []string
		items []int
	}
	cardOf := func(group string, from, to, w int) card {
		c := card{rows: []string{sectionTitle(strings.ToUpper(group[:1])+group[1:], "")}, items: []int{-1}}
		for i := from; i < to; i++ {
			k := cli.GameKeys[i]
			for j, l := range hanging(k.Does, w-capW-4, capW+4) {
				if j == 0 {
					l = "  " + padTo(keycap(k.Keys), capW) + "  " + l
				}
				c.rows = append(c.rows, l)
				c.items = append(c.items, i)
			}
		}
		return c
	}
	cols := 1
	if width >= 2*keysCardMin+4 {
		cols = 2
	}
	cw := width
	if cols == 2 {
		cw = (width - 4) / 2
	}
	var cards []card
	for from := 0; from < len(cli.GameKeys); {
		to := from
		for to < len(cli.GameKeys) && cli.GameKeys[to].Group == cli.GameKeys[from].Group {
			to++
		}
		cards = append(cards, cardOf(cli.GameKeys[from].Group, from, to, cw))
		from = to
	}

	list := scrollList{total: len(cli.GameKeys), noun: "keys"}
	for i := 0; i < len(cards); i += cols {
		if i > 0 {
			list.add("", -1)
		}
		left := cards[i]
		if cols == 1 || i+1 >= len(cards) {
			for j, r := range left.rows {
				list.add(gutter+r, left.items[j])
			}
			continue
		}
		right := cards[i+1]
		for j := range max(len(left.rows), len(right.rows)) {
			l, r, item := "", "", -1
			if j < len(left.rows) {
				l, item = left.rows[j], left.items[j]
			}
			if j < len(right.rows) {
				r = right.rows[j]
				if item < 0 {
					item = right.items[j]
				}
			}
			list.add(gutter+padTo(ansi.Truncate(l, cw, "…"), cw+4)+r, item)
		}
	}
	return append(out, list.view(&m.kscroll, room-len(out), m.bodyWidth())...)
}
