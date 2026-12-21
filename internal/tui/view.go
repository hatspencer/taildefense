package tui

import (
	"errors"
	"fmt"
	"math"
	"strings"
	"time"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"

	"taildefense/internal/cli"
	"taildefense/internal/config"
	"taildefense/internal/netplay"
	"taildefense/internal/plain"
	"taildefense/internal/tailnet"
	"taildefense/internal/tui/scene"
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
	// Focus reports stop the watch while the terminal is in the background; a terminal that
	// never sends one leaves it running.
	v.ReportFocus = true
	v.WindowTitle = m.title()
	v.ProgressBar = m.taskbar()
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
	case m.screen == screenTaunts:
		return "td · taunts"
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
// terminal, and render returns where it goes; and what is moving (motion.go) is drawn at the
// model's clock, where without live every frame is the settled one, except the boot's.
func (m *Model) render(live bool) (string, *tea.Cursor) {
	m.markCursor = live
	defer func() { m.markCursor = false }()
	w, h := max(m.width, 20), max(m.height, 6)
	elapsed := m.now.Sub(m.started)
	if m.splash && splashFits(w, h) {
		switch {
		case elapsed < handoffAt:
			return splashView(w, h, elapsed.Seconds()), nil
		case elapsed < SplashFor:
			return m.handoffView(w, h, elapsed), nil
		}
	}
	for _, tight := range []bool{false, true} {
		if !m.help {
			break
		}
		if panel := m.helpPanel(tight); helpFloats(panel, w, h) {
			// The screen under it as it was, its footer saying what closes the help.
			m.help, m.underHelp = false, true
			base, _ := m.render(live)
			m.help, m.underHelp = true, false
			return floatHelp(base, panel, w, h), nil
		}
	}
	f := m.shell(live)
	if live {
		m.moveShell(&f)
	}
	return f.join(), f.cursor
}

// shellFrame is one frame of the launcher in its parts, for motion.go to move them.
type shellFrame struct {
	w, h int
	lay  layout
	// left is the launcher's column, h less the footer lines, each cut to the column.
	left []string
	// mark is whether left's rows 1 to 4 are the brick wordmark (brickMarkRows).
	mark bool
	// watch is the watch's rows, nil without one.
	watch []string
	// foot is the footer's lines, cut to the window.
	foot   []string
	cursor *tea.Cursor
}

// join is the frame: exactly h lines, none wider than w.
func (f shellFrame) join() string {
	lines := append([]string(nil), f.left...)
	if f.watch != nil {
		lines = besideWatch(lines, f.lay, f.watch)
	}
	lines = append(lines, f.foot...)
	if len(lines) > f.h {
		lines = lines[:f.h]
	}
	return strings.Join(lines, "\n")
}

// shell lays out the launcher's screen, settled, in its parts.
func (m *Model) shell(live bool) shellFrame {
	w, h := max(m.width, 20), max(m.height, 6)
	elapsed := m.now.Sub(m.started)
	// The launcher's own lines are laid out to its column, the window's left part when the
	// watch is beside it and the whole window when not.
	lay := m.layout()
	cw := lay.left

	// The header goes by the window's size alone, so it keeps its height from screen to screen.
	// The help, where it cannot float (render), has the window to itself under a one-line
	// title: it is no screen, and the keys are more than the window holds under a header.
	var head []string
	if m.help {
		head = []string{gutter + ui.StyleBrand.Render("TAIL DEFENSE") + ui.StyleDim.Render("  launcher keys"), ""}
	} else {
		head = m.header(cw, h)
	}
	foot := m.footer()
	room := h - len(head) - len(foot)
	var body []string
	switch {
	case m.help:
		body = m.helpView()
	case m.screen == screenJoin:
		body = m.joinView(elapsed, room-2)
	case m.screen == screenSettings || m.screen == screenHost:
		body = m.settingsView(room, m.settingsLaid())
	case m.screen == screenChangelog:
		body = m.changelogView(elapsed, room)
	case m.screen == screenDoctor:
		body = m.doctorView(elapsed, room)
	case m.screen == screenKeys:
		body = m.keysView(room)
	case m.screen == screenUninstall:
		body = m.uninstallView()
	case m.screen == screenTaunts:
		rows, on := m.tauntRows()
		body = m.tauntsView(room, rows, on)
	case m.screen == screenLinks:
		body = m.linksView(room)
	default:
		body = m.menuView(cw, room)
	}
	f := shellFrame{w: w, h: h, lay: lay, mark: isBrickMark(head)}

	if len(body) > room {
		body = body[:max(room, 0)]
	}
	lines := append(head, body...)
	for len(lines) < h-len(foot) {
		lines = append(lines, "")
	}
	if len(lines) > h-len(foot) {
		lines = lines[:max(h-len(foot), 0)]
	}
	for i, l := range lines {
		if at := strings.Index(l, cursorMark); at >= 0 {
			l = l[:at] + l[at+len(cursorMark):]
			// Only on a cell that is on screen: a line cut to the column ends in "…", and
			// the cursor then goes nowhere rather than onto it.
			x, room := ansi.StringWidth(l[:at]), cw
			if ansi.StringWidth(l) > cw {
				room = cw - 1
			}
			// And only inside the window: one smaller than the least frame has no room for it.
			if x < room && x < m.width && i < m.height-len(foot) {
				f.cursor = tea.NewCursor(x, i)
				// A bar, the shape of a place to type. Bubble Tea leaves a blinking block,
				// its default, in place when it exits, where it resets any other shape to the
				// terminal's own.
				f.cursor.Shape = tea.CursorBar
			}
		}
		lines[i] = ansi.Truncate(l, cw, "…")
	}
	f.left = lines
	if lay.watch {
		f.watch = m.scene.Render(lay.ww, lay.wh)
		if a := m.watchAlpha(live); a < 1 {
			f.watch = fadeRows(f.watch, a)
		}
	}
	for _, l := range foot {
		f.foot = append(f.foot, m.footLine(l, w, lay.watch))
	}
	return f
}

// besideWatch puts the watch's rows to the right of the launcher's lines, each line padded to
// its column so the watch starts on the same cell on every row. The launcher's cursor is
// unmoved: its column starts at the window's left edge.
func besideWatch(lines []string, lay layout, rows []string) []string {
	for i := range lines {
		if i >= len(rows) {
			break
		}
		lines[i] = padTo(lines[i], lay.wx) + rows[i]
	}
	return lines
}

// padTo pads a line with spaces to n cells; it must be no wider already.
func padTo(s string, n int) string {
	if d := n - ansi.StringWidth(s); d > 0 {
		return s + strings.Repeat(" ", d)
	}
	return s
}

// footLine is a footer line cut to the window, with the watch's caption dim at its right end,
// as far in from the window's edge as the column is, when the watch is shown and there is
// room for both.
func (m *Model) footLine(l string, w int, watch bool) string {
	caption := ""
	if watch {
		caption = m.scene.Caption()
	}
	cw := ansi.StringWidth(caption)
	if caption == "" || ansi.StringWidth(l)+2+cw+watchEdge > w {
		return ansi.Truncate(l, w, "…")
	}
	return padTo(l, w-cw-watchEdge) + ui.StyleDim.Render(caption)
}

const gutter = "  "

// The header's sizes, by the window's height alone: the wordmark from headMarkH rows, a
// one-line title from headTitleH, the status block alone from headStatusH, and below that no
// header, so a small window gives every row to the screen.
const (
	headMarkH   = 30
	headTitleH  = 20
	headStatusH = 12
)

// header is the lines above every screen. It depends on the window's size and the session,
// never on the screen, so moving between screens never moves what is under it.
func (m *Model) header(w, h int) []string {
	var out []string
	switch {
	case brickMarkFits(w, h):
		// The splash's own wordmark, as it settles, when the window has room for it.
		out = append(out, "")
		out = append(out, brickMarkRows(len(gutter))...)
	case h >= headMarkH:
		rows := ui.WordmarkLarge()
		if w < ui.WordmarkWidth(rows)+2 {
			rows = ui.WordmarkSmall()
		}
		out = append(out, "")
		for _, r := range rows {
			out = append(out, ui.StyleBrand.Render(r))
		}
	case h >= headTitleH:
		out = append(out, gutter+ui.StyleBrand.Render("TAIL DEFENSE")+ui.StyleDim.Render("  co-op wave defense over your tailnet"))
	case h < headStatusH:
		return nil
	}
	if len(out) > 0 {
		out = append(out, "")
	}
	return append(append(out, m.status(w)...), "")
}

// status is the header's status block: the tailnet's chip and td's on one line, the least
// needed of td's parts dropped whole until the line fits, and under it how the last game
// went.
func (m *Model) status(w int) []string {
	net := gutter + m.tailnetLine()
	line := net
	for _, ver := range m.versionLines() {
		if l := net + "   " + ver; ansi.StringWidth(l) <= w {
			line = l
			break
		}
	}
	out := []string{line}
	if m.o.Last != nil {
		// An error is the one thing on the screen that must be read whole: wrapped, not cut.
		for i, l := range hanging(m.lastLine(), max(w-len(gutter)-2, 20), 2) {
			if i == 3 {
				break
			}
			out = append(out, gutter+l)
		}
		if m.updateOffered() {
			out = append(out, gutter+ui.StyleYellow.Render("the host runs another td: press u to update now"))
		}
	}
	return out
}

// versionLines is td's chip and what is known of its updates, from the whole line to the chip
// alone, each a part shorter: the hint, then the date, then the update's words go first.
func (m *Model) versionLines() []string {
	s := m.sess.Update()
	td := chip("td", m.o.Version)
	date := ""
	if m.o.Date != "" {
		date = ui.StyleDim.Render(" · " + m.o.Date)
	}
	state, hint := "", ""
	text := s.Text()
	switch s.State {
	case cli.UpdateUpdated:
		state, hint = ui.StyleGreen.Render("✔ "+text), ui.StyleDim.Render(" · R restart now")
	case cli.UpdateBehind:
		state, hint = ui.StyleYellow.Render(text), ui.StyleDim.Render(" · or press u")
	case cli.UpdateCurrent:
		state = ui.StyleDim.Render("up to date")
	default:
		if text != "" {
			state = ui.StyleDim.Render(text)
		}
	}
	if state != "" {
		state = "  " + state
	}
	return []string{td + date + state + hint, td + date + state, td + state, td + date, td}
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
	return signalChip("●", m.signalHex(), self.Host, self.IPv4())
}

// signalBreath is how long the tailnet's light takes to breathe out and in.
const signalBreath = 3200 * time.Millisecond

// signalHex is the tailnet's light: green, breathing slowly toward the surface while the
// watch is live. The watch's frames carry it; without them it holds still, so it never
// keeps an idle launcher drawing.
func (m *Model) signalHex() string {
	green := ui.Hex(ui.ColorGreen)
	if !m.watchLive() {
		return green
	}
	t := float64(m.now.Sub(m.started)%signalBreath) / float64(signalBreath)
	return ui.Mix(green, ui.Hex(ui.ColorSurface), 0.55*(0.5-0.5*math.Cos(2*math.Pi*t)))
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
	return ui.StyleAccent.Render("★ ") + ui.StyleDim.Render("last game  ") + ResultText(l.Result)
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

// footer is the keys for what is on screen, one line, cut to what the window leaves beside
// the watch's caption by dropping the keys that do not fit.
func (m *Model) footer() []string {
	room := max(m.width, 20) - len(gutter)
	if m.watchShown() {
		if c := ansi.StringWidth(m.scene.Caption()); c > 0 {
			room -= c + 2 + watchEdge
		}
	}
	bar := helpBar(max(room, 10))
	return []string{gutter + bar.ShortHelpView(m.shortHelp())}
}

func spinner(elapsed time.Duration) string {
	if !ui.AnimEnabled() {
		return "…"
	}
	return ui.Spinner(elapsed)
}

// pad is s cut to w cells and padded to them.
func pad(s string, w int) string { return padTo(ansi.Truncate(s, w, "…"), w) }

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
	FrameTaunts    = "taunts"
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
	m := modelWithoutScene(o)
	m.width, m.height = width, height
	m.scanned = true
	m.games = []cli.LsGame{
		cli.GameOf(netplay.Found{Info: netplay.Info{Proto: netplay.Proto, Version: "abc1234", Host: "pal", Owner: "bob@example.com",
			Players: []string{"bob", "eve"}, Max: 8, Wave: 7, Phase: "fight"}, Addr: "100.64.0.9:7787", Peer: "pal", RTT: 14 * time.Millisecond}),
		cli.GameOf(netplay.Found{Info: netplay.Info{Proto: netplay.Proto + 1, Version: "fff0000", Host: "attic-server-with-a-long-name", Owner: "carol@example.com",
			Max: 8, Phase: "build"}, Addr: "100.64.0.12:7787", Peer: "attic-server-with-a-long-name", RTT: 41 * time.Millisecond}),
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
	case FrameTaunts:
		m.screen = screenTaunts
	case FrameSplash:
		at := o.SplashAt
		if at <= 0 {
			at = 1200 * time.Millisecond
		}
		m.splash, m.now = true, m.started.Add(at)
	}
	// The watch from its start, run SplashAt (watchStill by default) in a live launcher's
	// steps, whether or not motion is allowed here: the same frame on every machine.
	at := o.SplashAt
	if at <= 0 || view == FrameSplash {
		at = watchStill
	}
	m.sceneFor = m.sceneMode()
	m.scene = scene.New(watchSeed)
	m.scene.SetMode(m.sceneFor)
	runScene(m.scene, at)
	return m.frame()
}
