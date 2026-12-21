package tui

import (
	"fmt"
	"strings"
	"time"

	bspinner "charm.land/bubbles/v2/spinner"
	"charm.land/lipgloss/v2"
	"github.com/charmbracelet/x/ansi"

	"taildefense/internal/cli"
	"taildefense/internal/tailnet"
	"taildefense/internal/ui"
)

// The join screen is the game's radio room: the games heard on the tailnet, each a card of
// two lines when the window has room (whose game, who is in it, the wave, the link), one line
// each when it has not, and the address row under them. A scan shows as a spinner beside the
// title, and the wait for the next one as a thin line that fills.

// joinSweep is the spinner beside the title while a scan listens: three points, one lit,
// passing along like a sweep.
var joinSweep = bspinner.Points

// joinMeterW is the width of the line that fills until the next scan.
const joinMeterW = 12

func (m *Model) joinView(elapsed time.Duration, room int) []string {
	w := m.bodyWidth() - len(gutter)
	out := []string{gutter + m.joinTitle(elapsed), ""}

	// What closes the screen: the address row, its note while typing, and the notes on the
	// games, after a blank line each.
	var notes []string
	incompatible, relayed := false, false
	for _, g := range m.games {
		incompatible = incompatible || !g.Compatible
		relayed = relayed || g.Path == tailnet.PathDERP
	}
	if incompatible {
		notes = append(notes, "", gutter+ui.StyleYellow.Render("✘ another td: host and players must run the same one"),
			gutter+ui.StyleYellow.Render("  td update on both (u here)"))
	}
	if relayed {
		if !incompatible {
			notes = append(notes, "")
		}
		notes = append(notes, gutter+ui.StyleYellow.Render("DERP: relayed, expect extra lag · Doctor says why"))
	}
	if m.notice != "" {
		notes = append(notes, "", gutter+m.noticeText())
	}
	addr := m.addrRows()

	// The list's room is what the title, the address row and one blank line before it leave;
	// the notes come after and are the first to go in a short window.
	listRoom := max(room-len(out)-1-len(addr), 1)
	var list []string
	switch {
	case len(m.games) > 0:
		// Cards while they leave the notes room too; one line a game otherwise.
		list = m.gameRows(w, listRoom, len(notes), 2*len(m.games)+len(notes) <= listRoom)
	case m.scanned && !m.scanning:
		list = m.joinEmpty(w)
	case m.scanning:
		list = []string{gutter + "  " + ui.StyleDim.Render("tuning in to the tailnet…")}
	}
	if len(list) > 0 {
		out = append(out, list...)
		out = append(out, "")
	}
	out = append(out, addr...)
	return append(out, notes...)
}

// joinTitle is the title line: while a scan runs, the sweep and the port it listens on;
// after one, how many games answered and the line filling until the next.
func (m *Model) joinTitle(elapsed time.Duration) string {
	title := ui.StyleBold.Render("Join a game")
	switch {
	case m.scanning:
		sweep := joinSweep.Frames[0]
		if ui.AnimEnabled() {
			sweep = joinSweep.Frames[int(elapsed/joinSweep.FPS)%len(joinSweep.Frames)]
		}
		return title + "  " + ui.StyleCyan.Render(sweep) + "  " + ui.StyleDim.Render("listening on port "+fmt.Sprint(m.prefs.Port()))
	case m.scanned:
		heard := plural(len(m.games), "game") + " on the air"
		if len(m.games) == 0 {
			heard = "nobody on the air"
		}
		title += "  " + ui.StyleDim.Render(heard) + "  "
		if m.meterShown() {
			title += m.rescanMeter() + "  "
		}
		return title + ui.StyleDim.Render("r now")
	}
	return title
}

// meterShown is whether the title draws the rescan meter: only where it can fill, with motion
// and the terminal focused. A meter that cannot move would look frozen.
func (m *Model) meterShown() bool { return motionOn() && m.focused }

// meterLive is whether the rescan meter is filling, which keeps the launcher ticking at
// meterTick until it is full.
func (m *Model) meterLive() bool {
	return m.screen == screenJoin && m.scanned && !m.scanning && m.meterShown() && m.now.Sub(m.scannedAt) < rescanEvery
}

// meterTick is the rescan meter's frame interval: one cell of the meter, no faster.
const meterTick = rescanEvery / joinMeterW

// rescanMeter is the thin line that fills over rescanEvery from the last scan's answer to the
// next scan, drawn from the launcher's clock, which ticks for it while it fills (meterLive).
func (m *Model) rescanMeter() string {
	frac := 0.0
	if !m.scannedAt.IsZero() {
		frac = min(max(float64(m.now.Sub(m.scannedAt))/float64(rescanEvery), 0), 1)
	}
	fill := int(frac*joinMeterW + 0.5)
	if !colorOn() {
		return strings.Repeat("━", fill) + strings.Repeat("─", joinMeterW-fill)
	}
	accent := hexColor(ui.Hex(ui.ColorAccent))
	ramp := lipgloss.Blend1D(joinMeterW, lipgloss.Darken(accent, 0.45), accent)
	var b strings.Builder
	rest := ui.StyleDim.Render("─")
	for i := range joinMeterW {
		if i < fill {
			b.WriteString(lipgloss.NewStyle().Foreground(ramp[i]).Render("━"))
		} else {
			b.WriteString(rest)
		}
	}
	return b.String()
}

// gameRows is the games in at most room lines, extra of them kept for what follows: a card of
// two lines each when cards says they fit and the column is wide enough, else one line each, scrolled to keep the picked one in view
// with a track on the right.
func (m *Model) gameRows(w, room, extra int, cards bool) []string {
	sel := -1
	if !m.typing && m.jcursor < len(m.games) {
		sel = m.jcursor
	}
	if cards && w >= 56 {
		// A blank line between cards when that fits as well, so each reads as one.
		spaced := 3*len(m.games)-1 <= room-extra
		var out []string
		for i, g := range m.games {
			if i > 0 && spaced {
				out = append(out, "")
			}
			out = append(out, m.gameCard(g, i == sel, w)...)
		}
		return out
	}
	rows := make([]string, len(m.games))
	for i, g := range m.games {
		rows[i] = gutter + m.gameLine(g, i == sel, w)
	}
	if len(rows) <= room {
		return rows
	}
	at := 0
	if m.jcursor >= len(m.games) {
		at = len(rows) - room
	} else {
		at = min(max(m.jcursor-room/2, 0), len(rows)-room)
	}
	return withScrollbar(rows[at:at+room], at, len(rows), w+len(gutter))
}

// joinable is why a game cannot be joined, or "" when it can.
func joinable(g cli.LsGame) string {
	switch {
	case !g.Compatible:
		return "another td"
	case g.Max > 0 && len(g.Players) >= g.Max:
		return "full"
	}
	return ""
}

// gameCard is one game as two lines. The first: the host's machine strong and its owner, the
// seats as pips and who sits in them, the wave as a chip at the right. The second, dim: the
// link (signal bars, ping, direct or relayed) and, when the game cannot be joined, why.
func (m *Model) gameCard(g cli.LsGame, sel bool, w int) []string {
	why := joinable(g)
	owner, _, _ := strings.Cut(g.Owner, "@")
	nameW := min(max(w*30/100, 14), 30)
	name := ansi.Truncate(g.Peer, nameW, "…")
	head := ui.StyleBold.Render(name)
	if why != "" {
		head = ui.StyleDim.Render(name)
	}
	if sel {
		head = ui.StyleAccentBold.Render(name)
	}
	if owner != "" && owner != g.Peer && ansi.StringWidth(name)+3+len(owner) <= nameW {
		head += ui.StyleDim.Render(" · " + owner)
	}
	mark := selectPad
	if sel {
		mark = ui.StyleAccent.Render(selectMark)
	}
	waveChip := phaseChip(g.Wave, g.Phase, why != "")
	seats := seatPips(len(g.Players), g.Max, why != "")
	who := ui.StyleDim.Render("nobody yet")
	if len(g.Players) > 0 {
		who = strings.Join(g.Players, ", ")
	}
	left := mark + padTo(head, nameW) + "  " + seats + "  "
	whoW := w - ansi.StringWidth(left) - ansi.StringWidth(waveChip) - 2
	line1 := left + padTo(ansi.Truncate(who, max(whoW, 1), "…"), max(whoW, 0)) + "  " + waveChip

	line2 := selectPad + "  " + linkText(g, false)
	if why != "" {
		reason := "✘ td " + g.Version + " differs from yours"
		if why == "full" {
			reason = "✘ full: every seat is taken"
		}
		line2 += ui.StyleDim.Render("  ·  ") + ui.StyleYellow.Render(reason)
	}
	return []string{gutter + ansi.Truncate(line1, w, "…"), gutter + ansi.Truncate(line2, w, "…")}
}

// gameLine is one game in one line, for a short window or a long list: name, owner, seats,
// wave, link, and the td when it differs.
func (m *Model) gameLine(g cli.LsGame, sel bool, w int) string {
	why := joinable(g)
	owner, _, _ := strings.Cut(g.Owner, "@")
	nameW, ownerW := 14, 8
	if w < 70 {
		nameW, ownerW = 12, 0
	}
	name := pad(g.Peer, nameW)
	switch {
	case sel:
		name = ui.StyleAccentBold.Render(name)
	case why != "":
		name = ui.StyleDim.Render(name)
	default:
		name = ui.StyleBold.Render(name)
	}
	// The mark column says it first: the pick, or ✘ for a game that cannot be joined, so the
	// reason is on screen however much of the line's end is cut.
	mark := selectPad
	switch {
	case sel:
		mark = ui.StyleAccent.Render(selectMark)
	case why != "":
		mark = ui.StyleYellow.Render("✘ ")
	}
	s := mark + name + " "
	if ownerW > 0 {
		s += ui.StyleDim.Render(pad(owner, ownerW)) + " "
	}
	s += padTo(seatPips(len(g.Players), g.Max, why != ""), 4) + " " +
		phaseText(g.Wave, g.Phase, why != "", 15) + " " + linkText(g, true)
	switch why {
	case "full":
		s += " " + ui.StyleYellow.Render("full")
	case "another td":
		s += " " + ui.StyleYellow.Render("td "+g.Version)
	}
	return ansi.Truncate(s, w, "…")
}

// phaseStyle sorts a game's phase by how it feels: calm while building, hot in a wave, urgent
// at the evac, quiet once over or before it has begun.
func phaseStyle(phase string) lipgloss.Style {
	switch phase {
	case "build":
		return ui.StyleCyan
	case "wave", "fight":
		return ui.StyleRed
	case "evac":
		return ui.StyleYellow
	}
	return ui.StyleDim
}

// waveWords is the wave and phase in words, a wave's phase as the fight it is: "wave 7 · fight".
func waveWords(wave int, phase string) string {
	if phase == "wave" {
		phase = "fight"
	}
	return cli.WaveText(wave, phase)
}

// phaseChip is the wave and phase as a chip on the theme's surface in the phase's colour, or
// the words alone with colour off.
func phaseChip(wave int, phase string, dim bool) string {
	text := waveWords(wave, phase)
	if !colorOn() {
		return text
	}
	st := phaseStyle(phase)
	if dim {
		st = ui.StyleDim
	}
	return st.Background(hexColor(ui.Hex(ui.ColorSurface))).Bold(!dim).Render(" " + text + " ")
}

// phaseText is the wave and phase padded to n cells in the phase's colour, for one line.
func phaseText(wave int, phase string, dim bool, n int) string {
	st := phaseStyle(phase)
	if dim {
		st = ui.StyleDim
	}
	return st.Render(pad(waveWords(wave, phase), n))
}

// seatPips is the seats as pips, a full one for each player: ●●○○ for 2 of 4. A game of more
// seats than pips fit says it in numbers.
func seatPips(n, max int, dim bool) string {
	if max <= 0 || max > 8 {
		return pad(fmt.Sprintf("%d/%d", n, max), 4)
	}
	n = min(n, max)
	full, free := strings.Repeat("●", n), strings.Repeat("○", max-n)
	if dim {
		return ui.StyleDim.Render(full + free)
	}
	return ui.StyleGreen.Render(full) + ui.StyleDim.Render(free)
}

// signalBars is the ping as four bars, more for a faster link: ▂▄▆█ under 20 ms, a dot for
// each bar missing. The bars go from red to green with the link's strength.
func signalBars(g cli.LsGame) string {
	bars := 1
	switch ms := g.PingMs; {
	case g.Path == tailnet.PathLocal || ms < 20:
		bars = 4
	case ms < 50:
		bars = 3
	case ms < 120:
		bars = 2
	}
	glyphs := []string{"▂", "▄", "▆", "█"}
	lit := strings.Join(glyphs[:bars], "")
	off := strings.Repeat("·", 4-bars)
	if !colorOn() {
		return lit + off
	}
	// Red through yellow to green, the strength's place on it: green from three bars on.
	ramp := lipgloss.Blend1D(6, hexColor(ui.Hex(ui.ColorRed)), hexColor(ui.Hex(ui.ColorYellow)), hexColor(ui.Hex(ui.ColorGreen)))
	at := [...]int{0, 2, 4, 5}[bars-1]
	return lipgloss.NewStyle().Foreground(ramp[at]).Render(lit) + ui.StyleDim.Render(off)
}

// linkText is how the game is reached: the bars, the ping and the path in words, a relay in
// yellow, since a relay is the usual reason a game lags. "this machine" for a game here. short
// gives the path as td ls names it: "direct", "DERP fra", "relay", "local".
func linkText(g cli.LsGame, short bool) string {
	bars := signalBars(g)
	if g.Path == tailnet.PathLocal {
		if short {
			return bars + " " + ui.StyleDim.Render("local")
		}
		return bars + " " + ui.StyleDim.Render("local · this machine")
	}
	s := bars + " " + fmt.Sprintf("%dms", g.PingMs)
	label := tailnet.PathLabel(g.Path, g.Via)
	if short && label != "" {
		if g.Path == tailnet.PathDERP || g.Path == tailnet.PathPeerRelay {
			return s + " " + ui.StyleYellow.Render(label)
		}
		return s + " " + ui.StyleDim.Render(label)
	}
	switch g.Path {
	case tailnet.PathDERP:
		s += " " + ui.StyleYellow.Render("relayed · "+label)
	case tailnet.PathPeerRelay:
		s += " " + ui.StyleYellow.Render("relayed · through a peer")
	case tailnet.PathDirect:
		s += " " + ui.StyleDim.Render("direct")
	}
	return s
}

// joinEmpty is what the list says when nobody answered: why, from what tailscale said, and
// what to do about it, short.
func (m *Model) joinEmpty(w int) []string {
	self, err, loaded := m.sess.tailnet()
	icon, head, body := "((·))", "nobody is hosting on your tailnet yet",
		[]string{"a friend opens td and picks Host a game, or runs td host;", "their game shows up here by itself"}
	headStyle := ui.StyleBold
	switch {
	case loaded && err != nil:
		icon, headStyle = "  ○  ", ui.StyleYellow
		head = "tailscale is not available here"
		body = []string{"a game on this machine still shows, and an address still joins", "install tailscale to find friends' games · td doctor says more"}
	case loaded && !self.Running:
		icon, headStyle = "  ○  ", ui.StyleYellow
		head = "tailscale is not running"
		body = []string{"a game on this machine still shows, and an address still joins", "tailscale up, and friends' games show up here"}
	}
	out := []string{gutter + "  " + ui.StyleCyan.Render(icon) + "  " + headStyle.Render(head)}
	for _, l := range body {
		out = append(out, gutter+"  "+strings.Repeat(" ", ansi.StringWidth(icon))+"  "+ui.StyleDim.Render(ansi.Truncate(l, max(w-11, 10), "…")))
	}
	return out
}

// addrPlaceholder is the dim example in the empty address field.
const addrPlaceholder = "pal, pal:7787 or 100.64.0.9"

// addrRows is the address row, the last of the list: a prompt to pick, or, being typed in, the
// field with its note under it.
func (m *Model) addrRows() []string {
	const prompt = "› "
	switch {
	case m.typing:
		lead := gutter + ui.StyleAccent.Render(selectMark) + ui.StyleAccentBold.Render("address") + ui.StyleAccent.Render(" "+prompt)
		// A long address shows the part around the cursor, so the cursor stays in the column.
		field := m.addr.viewIn(m.markCursor, m.bodyWidth()-ansi.StringWidth(lead))
		if len(m.addr.r) == 0 {
			field += ui.StyleDim.Render(addrPlaceholder)
		}
		return []string{
			lead + field,
			gutter + itemNote("host, host:port or IP · enter joins · esc"),
		}
	case m.jcursor >= len(m.games):
		return []string{gutter + selected(prompt+"enter address…")}
	}
	return []string{gutter + plainItem(ui.StyleDim.Render(prompt+"enter address…"))}
}
