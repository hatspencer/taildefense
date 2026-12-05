package tui

import (
	"errors"
	"fmt"
	"strings"
	"time"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"

	"taildefense/internal/cli"
	"taildefense/internal/config"
	"taildefense/internal/game"
	"taildefense/internal/netplay"
	"taildefense/internal/plain"
	"taildefense/internal/tailnet"
	"taildefense/internal/ui"
	"taildefense/internal/web"
)

// View draws the launcher from the window size every frame. Every line is cut to the width
// and the frame to the height at the end, so no screen can wrap however narrow the window.
//
// The terminal's modes are declared with every frame, the splash and the smallest window
// included: a frame that left one out would switch it off.
func (m *Model) View() tea.View {
	content, cursor := m.render(true)
	v := tea.NewView(content)
	v.AltScreen = true
	// A field being typed in shows the terminal's own cursor, which keeps the user's colour and
	// blink and shows with colour off, where a reversed cell is one more empty style.
	v.Cursor = cursor
	// No mouse reporting: with it on, a drag no longer selects text, and the join command, an
	// address or an error is what someone selects here. The wheel still moves the lists, as
	// arrow keys, on the terminals that turn it into those on the alternate screen.
	v.MouseMode = tea.MouseModeNone
	v.WindowTitle = m.title()
	// A theme that paints the terminal says so here as well, so the program puts the colours
	// back after an update has run in the foreground or the launcher was suspended, and resets
	// them on its way out.
	v.BackgroundColor, v.ForegroundColor = ui.TerminalColors()
	return v
}

// title is the window's title while the launcher runs: td and the screen it is on. Run saves
// the title the terminal had and puts it back afterwards, where the terminal keeps a stack.
func (m *Model) title() string {
	switch {
	case m.splash:
		return "td"
	case m.help:
		return "td · keys"
	case m.screen == screenJoin:
		return "td · join a game"
	case m.screen == screenSettings:
		return "td · settings"
	case m.screen == screenHost:
		return "td · host a game"
	case m.screen == screenChangelog:
		return "td · changelog"
	case m.screen == screenDoctor:
		return "td · doctor"
	case m.screen == screenKeys:
		return "td · game keys"
	case m.screen == screenUninstall:
		return "td · uninstall"
	case m.screen == screenLinks:
		return "td · help & links"
	}
	return "td"
}

// frame is the launcher as text, what `td frame` prints and the tests read: a field being
// typed in draws its cursor as a reversed cell.
func (m *Model) frame() string {
	s, _ := m.render(false)
	return s
}

// render draws the launcher. With live, a field being typed in leaves its cursor to the
// terminal, and render returns where it goes.
func (m *Model) render(live bool) (string, *tea.Cursor) {
	m.markCursor = live
	defer func() { m.markCursor = false }()
	w, h := max(m.width, 20), max(m.height, 6)
	elapsed := m.now.Sub(m.started)
	if m.splash && elapsed < SplashFor && splashFits(w, h) {
		return splashView(w, h, elapsed.Seconds()), nil
	}

	// The help has the whole window to itself, under a one-line title.
	// So do the game's keys: there are more of them than a window holds.
	var head []string
	switch {
	case m.help:
		head = []string{gutter + ui.StyleBrand.Render("TAIL DEFENSE") + ui.StyleDim.Render("  launcher keys"), ""}
	case m.screen == screenKeys:
		head = []string{gutter + ui.StyleBrand.Render("TAIL DEFENSE") + ui.StyleDim.Render("  the game's keys, in the browser · td keys prints them"), ""}
	default:
		head = m.header(w, h)
	}
	foot := m.footer()
	var body []string
	switch {
	case m.help:
		body = m.helpView()
	case m.screen == screenJoin:
		body = m.joinView(elapsed, h-len(head)-3)
	case m.screen == screenSettings || m.screen == screenHost:
		// Every setting in view first: a short header (the wordmark's line) before scrolling.
		if len(head)+len(m.settingsView(h))+len(foot) > h {
			head = m.header(w, 0)
		}
		body = m.settingsView(h - len(head) - len(foot))
	case m.screen == screenChangelog:
		body = m.changelogView(elapsed, h-len(head)-1)
	case m.screen == screenDoctor:
		body = m.doctorView(elapsed, h-len(head)-1)
	case m.screen == screenKeys:
		body = m.keysView(h - len(head) - len(foot))
	case m.screen == screenUninstall:
		body = m.uninstallView()
	case m.screen == screenLinks:
		body = m.linksView()
		// Every link in view: a short header when a notice makes the list too long, as the menu.
		if len(head)+len(body)+len(foot) > h {
			head = m.header(w, 0)
		}
	default:
		body = m.menuView(w)
		// Every item in view, Quit included: a short header when the menu is longer than
		// the window under the wordmark (an install's menu with a notice above it at 24 rows).
		if len(head)+len(body)+len(foot) > h {
			head = m.header(w, 0)
		}
	}

	room := h - len(head) - len(foot)
	if len(body) > room {
		body = body[:max(room, 0)]
	}
	lines := append(head, body...)
	for len(lines) < h-len(foot) {
		lines = append(lines, "")
	}
	lines = append(lines, foot...)
	if len(lines) > h {
		lines = lines[:h]
	}
	var cursor *tea.Cursor
	for i, l := range lines {
		if at := strings.Index(l, cursorMark); at >= 0 {
			l = l[:at] + l[at+len(cursorMark):]
			// Only on a cell that is on screen: a line cut to the width ends in "…", and
			// the cursor then goes nowhere rather than onto it.
			x, room := ansi.StringWidth(l[:at]), w
			if ansi.StringWidth(l) > w {
				room = w - 1
			}
			if x < room {
				cursor = tea.NewCursor(x, i)
				// A bar, the shape of a place to type. Bubble Tea leaves a blinking block,
				// its default, in place when it exits, where it resets any other shape to the
				// terminal's own.
				cursor.Shape = tea.CursorBar
			}
		}
		lines[i] = ansi.Truncate(l, w, "…")
	}
	return strings.Join(lines, "\n"), cursor
}

const gutter = "  "

func (m *Model) header(w, h int) []string {
	var out []string
	if brickMarkFits(w, h) {
		// The splash's own wordmark, as it settles, when the window has room for it.
		out = append(out, "")
		out = append(out, brickMarkRows(len(gutter))...)
		out = append(out, gutter+ui.StyleDim.Render("co-op wave defense over your tailnet"))
	} else if h >= 20 {
		rows := ui.WordmarkLarge()
		if w < ui.WordmarkWidth(rows)+2 {
			rows = ui.WordmarkSmall()
		}
		out = append(out, "")
		for _, r := range rows {
			out = append(out, ui.StyleBrand.Render(r))
		}
		out = append(out, gutter+ui.StyleDim.Render("co-op wave defense over your tailnet"))
	} else {
		out = append(out, gutter+ui.StyleBrand.Render("TAIL DEFENSE")+ui.StyleDim.Render("  co-op wave defense over your tailnet"))
	}
	out = append(out, "", gutter+m.versionLine(), gutter+m.tailnetLine())
	if m.o.Last != nil {
		// An error is the one thing on the screen that must be read whole: wrapped, not cut.
		for i, l := range strings.Split(ansi.Wordwrap(m.lastLine(), max(w-len(gutter)-2, 20), ""), "\n") {
			if i == 3 {
				break
			}
			if i > 0 {
				l = "  " + l
			}
			out = append(out, gutter+l)
		}
		if m.updateOffered() {
			out = append(out, gutter+ui.StyleYellow.Render("the host runs another td: press u to update now"))
		}
	}
	return append(out, "")
}

func (m *Model) versionLine() string {
	s := m.sess.Update()
	line := ui.StyleDim.Render("td " + m.o.Version)
	if m.o.Date != "" {
		line += ui.StyleDim.Render(" · " + m.o.Date)
	}
	text := s.Text()
	switch s.State {
	case cli.UpdateUpdated:
		line += "  " + ui.StyleGreen.Render("✔ "+text) + ui.StyleDim.Render(" · R restart now")
	case cli.UpdateBehind:
		line += "  " + ui.StyleYellow.Render(text) + ui.StyleDim.Render(" · or press u")
	case cli.UpdateCurrent:
		line += "  " + ui.StyleDim.Render("up to date")
	default:
		if text != "" {
			line += "  " + ui.StyleDim.Render(text)
		}
	}
	return line
}

func (m *Model) tailnetLine() string {
	self, err, loaded := m.sess.tailnet()
	switch {
	case !loaded:
		return ui.StyleDim.Render("○ asking tailscale…")
	case err != nil:
		return ui.StyleYellow.Render("○ tailscale not available") + ui.StyleDim.Render(" · games stay on this machine · td doctor")
	case !self.Running:
		return ui.StyleYellow.Render("○ tailscale not running") + ui.StyleDim.Render(" · tailscale up lets friends join")
	}
	return ui.StyleGreen.Render("● ") + ui.StyleBold.Render(self.Host) + "  " + self.IPv4()
}

func (m *Model) lastLine() string {
	l := m.o.Last
	where := "the game"
	if l.Kind == ActionJoin && l.Addr != "" {
		where = l.Addr
	}
	if l.Err != nil {
		verb := "could not join " + where
		switch l.Kind {
		case ActionHost:
			verb = "could not host"
		case ActionRestart:
			verb = "could not restart"
		}
		return ui.StyleRed.Render("✘ "+verb+": ") + oneLine(l.Err.Error())
	}
	return ui.StyleAccent.Render("▸ ") + ResultText(l.Result)
}

// ResultText is how a finished game reads: "held out 12 waves · 3456 kills · left".
func ResultText(r web.Result) string {
	waves := r.Wave
	if r.Best > 0 {
		waves = r.Best
	}
	s := fmt.Sprintf("held out %s · %s", plural(waves, "wave"), plural(int(r.Kills), "kill"))
	if r.Reason != "" {
		s += ui.StyleDim.Render(" · " + oneLine(r.Reason))
	}
	return s
}

func (m *Model) menuView(w int) []string {
	var out []string
	items := m.menu()
	if m.cursor >= len(items) {
		m.cursor = len(items) - 1
	}
	for i, it := range items {
		label := itemLabels[it]
		if it == itemUpdate && m.updateWaiting() {
			label = "Update td now"
		}
		if it == itemHost {
			label += "  ‹ " + m.prefs.Difficulty().String() + " ›"
			if n := m.prefs.Waves(); n > 0 {
				label += fmt.Sprintf("  %d waves", n)
			} else {
				label += "  endless"
			}
			if m.prefs.Fog() {
				label += "  fog of war"
			}
			if md := m.prefs.Mode(); md != game.ModeStandard {
				label += "  " + md.String()
			}
			if l := m.prefs.Wipe().Label(); l != "" {
				label += "  " + l
			}
		}
		desc := m.itemHint(it)
		if i == m.cursor {
			// The hint on its own line under the choice, so a narrow window keeps the end of
			// it (the join command, on Host a game) rather than cutting it off.
			out = append(out, gutter+ui.StyleAccent.Render("▶ ")+ui.StyleBold.Render(label))
			if desc != "" {
				out = append(out, gutter+"    "+ui.StyleDim.Render(desc))
			}
		} else {
			out = append(out, gutter+"  "+label)
		}
	}
	if m.notice != "" {
		out = append(out, "", gutter+m.noticeText())
	}
	if n := m.whatsNew(); n != nil {
		out = append(out, "", gutter+ui.StyleBold.Render(n.Head))
		for _, c := range n.Changes {
			out = append(out, gutter+"  "+ui.StyleCyan.Render(c[0])+"  "+c[1])
		}
		if n.More > 0 {
			out = append(out, gutter+"  "+ui.StyleDim.Render(fmt.Sprintf("+ %d more", n.More)))
		}
	}
	return out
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
			return "←/→ difficulty · w waves · f fog · m mode · y copies: " + cmd
		}
		return fmt.Sprintf("←/→ difficulty · w waves · f fog · m mode · on port %d, this machine only until tailscale is up", m.prefs.Port())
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

func (m *Model) noticeText() string {
	if m.bad {
		return ui.StyleRed.Render(m.notice)
	}
	return ui.StyleGreen.Render(m.notice)
}

func (m *Model) joinView(elapsed time.Duration, room int) []string {
	title := ui.StyleBold.Render("Join a game")
	switch {
	case m.scanning:
		title += "  " + ui.StyleCyan.Render(spinner(elapsed)+" looking on port "+fmt.Sprint(m.prefs.Port()))
	case m.scanned:
		title += "  " + ui.StyleDim.Render(fmt.Sprintf("%s found · again in a few seconds · r now", plural(len(m.games), "game")))
	}
	out := []string{gutter + title, ""}

	rows := make([]string, 0, len(m.games)+1)
	incompatible, relayed := false, false
	// Narrower names on an 80-column terminal, so the path still fits beside the ping.
	cols := struct{ peer, owner, wave, path int }{18, 10, 15, 9}
	if m.width < 90 {
		cols.peer, cols.owner, cols.wave, cols.path = 14, 8, 14, 8
	}
	for i, g := range m.games {
		mark := "  "
		if i == m.jcursor && !m.typing {
			mark = ui.StyleAccent.Render("▶ ")
		}
		ver := ui.StyleDim.Render(g.Version)
		if !g.Compatible {
			ver = ui.StyleYellow.Render(g.Version + " ✗")
			incompatible = true
		}
		owner, _, _ := strings.Cut(g.Owner, "@")
		// The path goes next to the ping, the DERP one in yellow: a relay is the usual
		// reason a game lags. "local" alone for a game on this machine.
		ping := pad(fmt.Sprintf("%dms", g.PingMs), 6)
		if label := tailnet.PathLabel(g.Path, g.Via); g.Path == tailnet.PathLocal {
			ping = pad("local", 6+1+cols.path)
		} else {
			ping += " " + pad(label, cols.path)
		}
		if g.Path == tailnet.PathDERP {
			ping = ui.StyleYellow.Render(ping)
			relayed = true
		}
		rows = append(rows, fmt.Sprintf("%s%s%s  %s  %s  %s  %s  %s", gutter, mark,
			ui.StyleBold.Render(pad(g.Peer, cols.peer)), pad(owner, cols.owner),
			pad(fmt.Sprintf("%d/%d", len(g.Players), g.Max), 5), pad(cli.WaveText(g.Wave, g.Phase), cols.wave),
			ping, ver))
	}
	if m.scanned && len(m.games) == 0 && !m.scanning {
		rows = append(rows, gutter+"  "+ui.StyleDim.Render("no games on the tailnet yet; host one, or ask a friend to"))
	}
	addrRow := gutter + "  " + ui.StyleDim.Render("enter address…")
	if m.typing {
		addrRow = gutter + ui.StyleAccent.Render("▶ ") + "address: " + m.addr.view(m.markCursor) + ui.StyleDim.Render("  host, host:port or IP · enter joins · esc")
	} else if m.jcursor >= len(m.games) {
		addrRow = gutter + ui.StyleAccent.Render("▶ ") + ui.StyleBold.Render("enter address…")
	}
	rows = append(rows, addrRow)

	// Keep the selected row in view when the list is longer than the window.
	if room = room - len(out) - 2; room < 1 {
		room = 1
	}
	if len(rows) > room {
		start := min(max(m.jcursor-room/2, 0), len(rows)-room)
		rows = rows[start : start+room]
	}
	out = append(out, rows...)
	if incompatible {
		out = append(out, "", gutter+ui.StyleYellow.Render("✗ another td: host and players must run the same one"),
			gutter+ui.StyleYellow.Render("  td update on both (u here)"))
	}
	if relayed {
		out = append(out, "", gutter+ui.StyleYellow.Render("DERP: relayed, expect extra lag · Doctor says why"))
	}
	if m.notice != "" {
		out = append(out, "", gutter+m.noticeText())
	}
	return out
}

// changelogView lists the latest commits on the branch td follows: those newer than this td
// bright, this td's own marked, the ones it already has dimmed. room is the lines it has.
func (m *Model) changelogView(elapsed time.Duration, room int) []string {
	c, err, reading := m.sess.changelog()
	title := ui.StyleBold.Render("Changelog")
	if reading {
		title += "  " + ui.StyleCyan.Render(spinner(elapsed)+" reading the latest commits")
	} else if c != nil {
		title += "  " + ui.StyleDim.Render(fmt.Sprintf("latest %s on %s", plural(len(c.Commits), "commit"), c.Source))
	}
	out := []string{gutter + title, ""}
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
		out = append(out, gutter+ui.StyleYellow.Render(fmt.Sprintf("td %s is %s behind", ver, plural(c.Local, "commit")))+
			ui.StyleDim.Render(" · u update"))
	default:
		out = append(out, gutter+ui.StyleYellow.Render("td "+m.o.Version+" is not among these")+
			ui.StyleDim.Render(" · older than all of them, or built from elsewhere"))
	}
	out = append(out, "")

	rows := make([]string, len(c.Commits))
	for i, e := range c.Commits {
		date := ui.StyleDim.Render(e.Date)
		switch {
		case i == c.Local:
			rows[i] = gutter + ui.StyleGreen.Render("▶ ") + ui.StyleGreen.Render(e.Hash) + "  " + date + "  " +
				ui.StyleBold.Render(e.Subject) + "  " + ui.StyleGreen.Render("◀ this td")
		case c.Local >= 0 && i > c.Local:
			rows[i] = gutter + "  " + ui.StyleDim.Render(e.Hash+"  "+e.Date+"  "+e.Subject)
		default:
			rows[i] = gutter + "  " + ui.StyleYellow.Render(e.Hash) + "  " + date + "  " + e.Subject
		}
	}
	// Open with this td's own commit in view, then scroll from there.
	shown := max(room-len(out)-1, 1)
	if m.lscroll < 0 {
		m.lscroll = 0
		if c.Local >= shown {
			m.lscroll = c.Local - shown/2
		}
	}
	m.lscroll = min(m.lscroll, max(len(rows)-shown, 0))
	end := min(m.lscroll+shown, len(rows))
	out = append(out, rows[m.lscroll:end]...)
	if m.lscroll > 0 || end < len(rows) {
		out = append(out, gutter+"  "+ui.StyleDim.Render(fmt.Sprintf("%d–%d of %d", m.lscroll+1, end, len(rows))))
	}
	return out
}

// doctorView shows td doctor's report, scrolled to dscroll. room is the lines it has.
func (m *Model) doctorView(elapsed time.Duration, room int) []string {
	lines, ok, running := m.sess.doctor()
	title := ui.StyleBold.Render("Doctor")
	switch {
	case running:
		title += "  " + ui.StyleCyan.Render(spinner(elapsed)+" checking this machine")
	case lines != nil && ok:
		title += "  " + ui.StyleGreen.Render("✔ ready to host and join")
	case lines != nil:
		title += "  " + ui.StyleYellow.Render("friends cannot join until the failures are fixed")
	}
	out := []string{gutter + title, ""}
	if lines == nil {
		return out
	}
	shown := max(room-len(out)-1, 1)
	m.dscroll = min(m.dscroll, max(len(lines)-shown, 0))
	end := min(m.dscroll+shown, len(lines))
	out = append(out, lines[m.dscroll:end]...)
	if m.dscroll > 0 || end < len(lines) {
		out = append(out, gutter+"  "+ui.StyleDim.Render(fmt.Sprintf("%d–%d of %d", m.dscroll+1, end, len(lines))))
	}
	return out
}

// settingsView is the settings screen or the host screen, as many rows as room holds: past
// that the list scrolls to keep the one picked out, and its help, in view, so a short window
// or a long error over it never hides a setting for good.
func (m *Model) settingsView(room int) []string {
	name := "Settings"
	if m.screen == screenHost {
		name = "Host a game"
	}
	// No save step and nothing to confirm: every change is written as it is made, and says so
	// up front. Shorter where a long path would push the point off the line.
	saves := "changes save as you make them, to " + prefsPath()
	if len(gutter)+len(name)+2+ansi.StringWidth(saves) > m.width {
		saves = "changes save at once, to " + prefsPath()
	}
	if m.screen == screenHost {
		// The file is named in Settings; here a line that fits whatever the path's length.
		saves = "changes save as you make them, as in Settings"
	}
	out := []string{gutter + ui.StyleBold.Render(name) + "  " + ui.StyleDim.Render(saves), ""}
	var rows []string
	at := 0 // the picked-out row
	cur := *m.cursorAt()
	if m.screen == screenHost {
		// Start hosting first, and picked out on the way in, so enter, enter hosts.
		label, hint := "  Start hosting", ui.StyleDim.Render(m.startHint())
		if cur == 0 {
			label = ui.StyleAccent.Render("▶ ") + ui.StyleBold.Render("Start hosting")
		}
		rows = append(rows, gutter+label)
		if cur == 0 {
			rows = append(rows, gutter+"    "+hint)
		}
		rows = append(rows, "")
	}
	width := keyColumn()
	for i, k := range m.settingList() {
		picked := i+m.startRow() == cur
		v := m.prefs.Get(k.Name)
		mark := "  "
		if picked {
			mark = ui.StyleAccent.Render("▶ ")
			at = len(rows)
		}
		value := m.settingValue(k, v, picked)
		src := string(v.Source)
		if v.Source == config.SourceEnv {
			src = k.Env + " overrides"
		}
		rows = append(rows, fmt.Sprintf("%s%s%s %s  %s", gutter, mark, ui.StyleBold.Render(pad(strings.ToLower(k.Name), width)),
			value, ui.StyleDim.Render("("+src+")")))
		if picked {
			rows = append(rows, gutter+"    "+ui.StyleDim.Render(k.Help))
		}
	}
	var tail []string
	if m.notice != "" {
		tail = []string{"", gutter + m.noticeText()}
	}
	if fit, total := room-len(out)-len(tail), len(rows); fit >= 4 && total > fit {
		// A row each way says there is more; the picked-out setting and its help stay between.
		start := min(max(at-(fit-2)/2, 0), len(rows)-fit)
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

// keysView is the game's keys (cli.GameKeys), scrolled to kscroll. room is the lines it has.
func (m *Model) keysView(room int) []string {
	lines := strings.Split(strings.TrimRight(ui.Table(cli.GameKeyRows(), gutter), "\n"), "\n")
	if len(lines) <= room {
		m.kscroll = 0
		return lines
	}
	shown := max(room-1, 1) // the last line says where in the list this is
	m.kscroll = min(m.kscroll, max(len(lines)-shown, 0))
	end := min(m.kscroll+shown, len(lines))
	out := append([]string{}, lines[m.kscroll:end]...)
	return append(out, gutter+ui.StyleDim.Render(fmt.Sprintf("%d–%d of %d", m.kscroll+1, end, len(lines))))
}

// uninstallView asks how to uninstall: Cancel, picked out to begin with, or one of the two
// ways, each with what it removes under it; and, a way chosen, whether that is really meant,
// No picked out to begin with.
func (m *Model) uninstallView() []string {
	out := []string{gutter + ui.StyleBold.Render("Uninstall td") + "  " + ui.StyleDim.Render("the launcher closes after, and says what went"), ""}
	choices := [uninstallChoices][2]string{
		uninstallCancel: {"Cancel", "keep td as it is"},
		uninstallKeep:   {"Uninstall, keep my settings", "td, its link on PATH and its records go; settings and screenshots stay"},
		uninstallPurge:  {"Uninstall and remove everything", "td and all it wrote go: settings, screenshots, browser profiles"},
	}
	if m.usure {
		c := choices[m.ucursor]
		out = append(out, gutter+ui.StyleBold.Render("Are you sure?")+"  "+c[0], gutter+ui.StyleDim.Render(c[1]), "")
		yes := "Yes, uninstall"
		if m.ucursor == uninstallPurge {
			yes = ui.StyleRed.Render("Yes, remove everything")
		}
		for i, label := range []string{"No, keep td", yes} {
			if (i == 1) == m.uyes {
				out = append(out, gutter+ui.StyleAccent.Render("▶ ")+ui.StyleBold.Render(label))
			} else {
				out = append(out, gutter+"  "+label)
			}
		}
		return out
	}
	for i, c := range choices {
		label, desc := c[0], ui.StyleDim.Render(c[1])
		if i == uninstallPurge {
			label = ui.StyleRed.Render(label)
		}
		if i == m.ucursor {
			out = append(out, gutter+ui.StyleAccent.Render("▶ ")+ui.StyleBold.Render(label))
		} else {
			out = append(out, gutter+"  "+label)
		}
		out = append(out, gutter+"    "+desc)
	}
	return out
}

// linksView is Help & links: the pages it opens, the hint under the one picked out as on the
// menu, and what the last one opened said.
func (m *Model) linksView() []string {
	out := []string{gutter + ui.StyleBold.Render("Help & links") + "  " + ui.StyleDim.Render("each opens in your browser"), ""}
	for i, l := range links {
		if i == m.hcursor {
			out = append(out, gutter+ui.StyleAccent.Render("▶ ")+ui.StyleBold.Render(l.label), gutter+"    "+ui.StyleDim.Render(l.hint))
		} else {
			out = append(out, gutter+"  "+l.label)
		}
	}
	if m.notice != "" {
		out = append(out, "", gutter+m.noticeText())
	}
	return out
}

func (m *Model) helpView() []string {
	out := []string{gutter + ui.StyleBold.Render("Keys") + "  " + ui.StyleDim.Render("any key closes"), ""}
	// The group named once, on its first row, so every binding fits on a line of its own.
	rows := [][]string{}
	last := ""
	for _, k := range Keys {
		g := ""
		if k.Group != last {
			g, last = k.Group, k.Group
		}
		rows = append(rows, []string{ui.StyleDim.Render(g), ui.StyleCyan.Render(k.Keys), k.Help})
	}
	for _, l := range strings.Split(strings.TrimRight(ui.Table(rows, gutter), "\n"), "\n") {
		out = append(out, l)
	}
	return out
}

func (m *Model) footer() []string {
	var keys string
	switch {
	case m.typing || m.editing:
		keys = "enter save · esc cancel"
	case m.screen == screenUninstall && m.usure:
		keys = "↑↓ move · enter choose · y yes · n/esc cancel"
	case m.screen == screenUninstall:
		keys = "↑↓ move · enter choose · esc cancel"
	case m.help:
		keys = "any key closes"
	case m.screen == screenJoin:
		keys = "↑↓ move · enter join · a address · r rescan · esc back · ? help"
	case m.screen == screenSettings || m.screen == screenHost:
		keys = m.settingsHint()
	case m.screen == screenChangelog:
		keys = "↑↓ scroll · r read again · esc back · ? help"
	case m.screen == screenDoctor:
		keys = "↑↓ scroll · r check again · esc back · ? help"
	case m.screen == screenKeys:
		keys = "↑↓ pgup pgdn scroll · esc back · ? help"
	case m.screen == screenLinks:
		keys = "↑↓ move · enter open · esc back · ? help"
	default:
		keys = "↑↓ move · enter choose · q quit · ? help"
	}
	return []string{gutter + ui.StyleDim.Render(keys)}
}

func spinner(elapsed time.Duration) string {
	if !ui.AnimEnabled() {
		return "…"
	}
	return ui.Spinner(elapsed)
}

func pad(s string, w int) string {
	s = ansi.Truncate(s, w, "…")
	if n := w - ansi.StringWidth(s); n > 0 {
		return s + strings.Repeat(" ", n)
	}
	return s
}

func plural(n int, noun string) string {
	if n == 1 {
		return "1 " + noun
	}
	return fmt.Sprintf("%d %ss", n, noun)
}

func oneLine(s string) string { return plain.Line(s) }

func prefsPath() string {
	p, err := config.Path()
	if err != nil {
		return "the prefs file"
	}
	return p
}

// Screen names Frame takes.
const (
	FrameMenu      = "menu"
	FrameJoin      = "join"
	FrameSettings  = "settings"
	FrameHost      = "host"
	FrameHelp      = "help"
	FrameChangelog = "changelog"
	FrameDoctor    = "doctor"
	FrameKeys      = "keys"
	FrameSplash    = "splash"
	FrameUninstall = "uninstall"
	FrameLinks     = "links"
)

// Frame renders one launcher frame without a terminal, from synthetic data: a tailnet, two
// games (one on another protocol) and a finished game. It runs nothing and asks nothing, so
// it is what tests and `td frame` measure and screenshot.
func Frame(o Options, width, height int, view string) string {
	if o.Session == nil {
		o.Session = NewSession(nil)
		o.Session.setTailnet(tailnet.Self{Running: true, Host: "box", DNSName: "box.tail1234.ts.net",
			IPs: []string{"100.64.0.7"}, Login: "ada@example.com", Name: "Ada Lovelace"}, nil)
		o.Session.setUpdate(cli.SelfUpdate{State: cli.UpdateUpdated, Version: "abc1234", After: "def5678"})
		o.Session.Installed = true
	}
	if o.Version == "" {
		o.Version = "abc1234"
	}
	if o.Last == nil {
		o.Last = &Outcome{Kind: ActionJoin, Addr: "pal", Err: errors.New("this host runs game protocol 2 and you run 1; whoever is older: td update")}
	}
	m := newModel(o)
	m.width, m.height = width, height
	m.scanned = true
	m.games = []cli.LsGame{
		cli.GameOf(netplay.Found{Info: netplay.Info{Proto: netplay.Proto, Version: "abc1234", Host: "pal", Owner: "bob@example.com",
			Players: []string{"bob", "eve"}, Max: 4, Wave: 7, Phase: "fight"}, Addr: "100.64.0.9:7787", Peer: "pal", RTT: 14 * time.Millisecond}),
		cli.GameOf(netplay.Found{Info: netplay.Info{Proto: netplay.Proto + 1, Version: "fff0000", Host: "attic-server-with-a-long-name", Owner: "carol@example.com",
			Max: 4, Phase: "build"}, Addr: "100.64.0.12:7787", Peer: "attic-server-with-a-long-name", RTT: 41 * time.Millisecond}),
	}
	m.games[0].Path, m.games[0].Via = tailnet.PathDirect, "203.0.113.5:41641"
	m.games[1].Path, m.games[1].Via = tailnet.PathDERP, "fra"
	switch view {
	case FrameJoin:
		m.screen = screenJoin
	case FrameSettings:
		m.screen = screenSettings
	case FrameHost:
		m.screen = screenHost
	case FrameHelp:
		m.help = true
	case FrameChangelog:
		m.screen, m.lscroll = screenChangelog, -1
		if l, _, _ := m.sess.changelog(); l == nil {
			log := &cli.Changelog{Source: "main", Local: 3}
			for i := range 24 {
				log.Commits = append(log.Commits, cli.Commit{Hash: fmt.Sprintf("%07x", 0xabc1234+(i+1)*4099),
					Date: "2026-10-" + fmt.Sprintf("%02d", 28-i), Subject: fmt.Sprintf("The %d-th change, said in one line", 24-i)})
			}
			log.Commits[3].Hash = o.Version
			m.sess.setChangelog(log, nil)
		}
	case FrameDoctor:
		m.screen = screenDoctor
		if l, _, _ := m.sess.doctor(); l == nil {
			var b strings.Builder
			p := ui.New(&b)
			p.Pass("tailscale 100.64.0.7  box  ada@example.com")
			p.Detail("2 peers online on example.com; friends join you with: td join box")
			p.Warn("browser: none td knows is installed; the game opens in the system's browser")
			p.Pass("container engine podman, for td update")
			p.Pass("git, for td update")
			p.Info("updates: td says when a newer one is out; td update installs it")
			p.Plain("")
			p.OK("ready: td opens the launcher, td host starts a game")
			m.sess.setDoctor(strings.Split(strings.TrimRight(b.String(), "\n"), "\n"), true)
		}
	case FrameKeys:
		m.screen = screenKeys
	case FrameUninstall:
		m.screen = screenUninstall
	case FrameLinks:
		m.screen = screenLinks
	case FrameSplash:
		at := o.SplashAt
		if at <= 0 {
			at = 1200 * time.Millisecond
		}
		m.splash, m.now = true, m.started.Add(at)
	}
	return m.frame()
}
