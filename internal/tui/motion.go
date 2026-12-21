package tui

import (
	"image/color"
	"math"
	"strings"
	"time"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/colorprofile"
	uv "github.com/charmbracelet/ultraviolet"
	"github.com/charmbracelet/x/ansi"

	"taildefense/internal/ui"
)

// Motion: how the launcher moves between its states instead of cutting.
//
//   - The handoff: the boot splash's last frame becomes the launcher. The wordmark glides from
//     the middle to its place in the header, the tagline fades, the splash's ground strip slides
//     down to become the watch's ground, the launcher's rows fade in top to bottom and the watch
//     comes up out of the dark from its wall outward.
//   - The shift: a screen change. The old screen's rows slide a few cells away and fade while
//     the new one's come in, in a wave from the top, from the side it is travelling to. The
//     rows the two screens share (the header) and the footer stay put.
//   - The watch dims while the terminal is in the background, frozen, and comes back on focus.
//
// Everything is drawn at the model's clock (m.now, the last tick's time), never the wall clock.
// A shift and the watch's return have no start time until the first tick after they began: a
// key that arrives between ticks has a stale clock to measure from. Until then they draw one
// frame in. Only View draws them (render with live): frame and Frame draw the settled screen,
// so a test or `td frame` reads the screen a key brought up at once. The handoff is the boot's
// own time and shows in both.
//
// A screen's rows pass through as opaque styled strings: stage parses them into cells
// (ultraviolet's, the cells Bubble Tea's renderer and Lip Gloss's canvas use), moves and fades
// the cells, and renders them back. Fading blends a cell's colours toward the background, so it
// reads the same whatever a screen draws. With colour off a fading row shows from halfway.
//
// Without motion (ui.Motion false: animation off, or SSH) nothing here runs: cuts, as before.

// motionTick is the redraw interval while something moves: a quarter of a spinner frame, so a
// spinner on screen still steps on every fourth redraw (ui/tick.go).
const motionTick = ui.SpinnerPeriod / 4

// The shift's timing.
const (
	shiftOut      = 80 * time.Millisecond // the old rows fade and slide away
	shiftLead     = 20 * time.Millisecond // before the first new row starts
	shiftStep     = 12 * time.Millisecond // the most each row starts after the one above
	shiftWave     = 60 * time.Millisecond // the most the last row starts after the first
	shiftRowIn    = 80 * time.Millisecond // one row's way in
	shiftFor      = shiftLead + shiftWave + shiftRowIn
	shiftOutCells = 3 // how far the old rows slide
	shiftInCells  = 6 // how far away the new rows start
)

// The watch in the background, and its way back.
const (
	watchDim = 0.45 // the frozen watch's brightness
	focusFor = 200 * time.Millisecond
)

// The handoff's timeline, from handoffAt, in seconds.
var handoffT = struct {
	glide, letterLag, tagOut, ground0, ground1, groundOut0, groundOut1, rows0, rowStep, rowWave, rowIn,
	watch0, watch1, foot0, foot1, settle float64
}{
	glide: 0.36, letterLag: 0.005, // each letter leaves 5 ms after the one before it
	tagOut:  0.12,
	ground0: 0.10, ground1: 0.42, groundOut0: 0.40, groundOut1: 0.56,
	rows0: 0.30, rowStep: 0.012, rowWave: 0.14, rowIn: 0.14,
	watch0: 0.14, watch1: 0.56,
	foot0: 0.40, foot1: 0.56,
	settle: 0.60,
}

// handoffAt is when the handoff starts: the splash has laid its last brick, swept the word and
// typed the tagline.
const handoffAt = 1450 * time.Millisecond

// motionState is what is moving.
type motionState struct {
	// shown is the launcher's column as View last drew it, at shownW by shownH: where a shift
	// starts from.
	shown          []string
	shownW, shownH int
	shift          *shift
	// The watch coming back on focus: since focusAt, zero until the first tick.
	focusing bool
	focusAt  time.Time
}

// shift is one screen change under way.
type shift struct {
	from []string // the column as it was on screen
	dir  int      // +1 in, from the right; -1 back, from the left
	at   time.Time
}

// age is how long something that started at at has run: one motionTick before its first tick.
func (m *Model) age(at time.Time) time.Duration {
	if at.IsZero() {
		return motionTick
	}
	return m.now.Sub(at)
}

// moving is whether a shift or the watch's return is under way.
func (m *Model) moving() bool { return m.mo.shift != nil || m.mo.focusing }

// handingOff is whether the boot is in its handoff.
func (m *Model) handingOff() bool {
	e := m.now.Sub(m.started)
	return m.splash && e >= handoffAt && e < SplashFor
}

// stepMotion runs on every tick: what began since the last one starts now, a frame in already
// (the key's frame showed one), and what is done ends.
func (m *Model) stepMotion() {
	start := m.now.Add(-2 * motionTick)
	if s := m.mo.shift; s != nil {
		switch {
		case s.at.IsZero():
			s.at = start
		case m.now.Sub(s.at) >= shiftFor:
			m.mo.shift = nil
		}
	}
	if m.mo.focusing {
		switch {
		case m.mo.focusAt.IsZero():
			m.mo.focusAt = start
		case m.now.Sub(m.mo.focusAt) >= focusFor:
			m.mo.focusing = false
		}
	}
}

// depth is how deep a screen is: the menu, a screen off it, a screen off that.
func depth(s screen) int {
	switch s {
	case screenMenu:
		return 0
	case screenTaunts:
		return 2
	}
	return 1
}

// afterKey starts or ends what a message moved: a shift when the screen changed, nothing while
// a field is typed in (the cursor's cell must be the one drawn) or the help is up, and nothing
// that outlives the window it was drawn for.
func (m *Model) afterKey(before lookout) tea.Cmd {
	switch {
	case m.typing || m.editing || m.help || m.splash:
		m.mo.shift = nil
		return nil
	case m.screen == before.screen || before.splash || before.help || !motionOn():
		return nil
	case m.mo.shown == nil || m.mo.shownW != max(m.width, 20) || m.mo.shownH != max(m.height, 6):
		return nil
	}
	dir := 1
	if depth(m.screen) < depth(before.screen) {
		dir = -1
	}
	m.mo.shift = &shift{from: m.mo.shown, dir: dir}
	return m.ensureTick()
}

// focus is the terminal's focus coming or going: the watch freezes dim and comes back.
func (m *Model) focus(on bool) {
	if on && !m.focused && motionOn() && m.watchShown() {
		m.mo.focusing, m.mo.focusAt = true, time.Time{}
	}
	if !on {
		m.mo.focusing = false
	}
	m.focused = on
}

// watchAlpha is how bright the watch is drawn: dim while the terminal is in the background,
// coming back after focus while live.
func (m *Model) watchAlpha(live bool) float64 {
	if !m.focused {
		return watchDim
	}
	if live && m.mo.focusing {
		return watchDim + (1-watchDim)*easeOutCubic(frac(m.age(m.mo.focusAt), focusFor))
	}
	return 1
}

// moveShell draws what moves over a settled frame, and keeps the column as drawn for the next
// shift to start from.
func (m *Model) moveShell(f *shellFrame) {
	if s := m.mo.shift; s != nil && len(s.from) == len(f.left) && f.cursor == nil {
		f.left = shiftRows(s.from, f.left, f.lay.left, s.dir, m.age(s.at))
	}
	m.mo.shown, m.mo.shownW, m.mo.shownH = append([]string(nil), f.left...), f.w, f.h
}

// shiftRows is a screen change t into it, from the rows from to the rows to, both cw wide:
// the rows they share stay, the old ones slide away by dir and fade, the new ones come in
// from dir's side in a wave from the top. This is the function every screen's body passes
// through; it reads the rows only as styled text.
func shiftRows(from, to []string, cw, dir int, t time.Duration) []string {
	if t >= shiftFor {
		return to
	}
	n := 0
	for i := range to {
		if from[i] != to[i] {
			n++
		}
	}
	st := newStage(cw, len(to))
	pOut := easeOutCubic(frac(t, shiftOut))
	j := 0
	for i := range to {
		if from[i] == to[i] {
			st.put(i, 0, to[i], 1)
			continue
		}
		d := shiftLead + min(time.Duration(j)*shiftStep, shiftWave*time.Duration(j)/time.Duration(max(n-1, 1)))
		j++
		pIn := easeOutCubic(frac(t-d, shiftRowIn))
		aOut, xOut := 1-pOut, -dir*int(math.Round(pOut*shiftOutCells))
		aIn, xIn := pIn, dir*int(math.Round((1-pIn)*shiftInCells))
		// One of the two, the brighter: two rows of text in the same cells read as neither.
		// A row moving left goes no further than its own blank cells, so no word is cut at
		// the window's edge.
		if aIn >= aOut {
			st.put(i, max(xIn, -lead(to[i])), to[i], aIn)
		} else {
			st.put(i, max(xOut, -lead(from[i])), from[i], aOut)
		}
	}
	return st.rows()
}

// handoffView is the boot's handoff at elapsed: the splash's last frame turning into the
// launcher's settled one, which it is from handoffT.settle on.
func (m *Model) handoffView(w, h int, elapsed time.Duration) string {
	f := m.shell(false)
	u := (elapsed - handoffAt).Seconds()
	if u >= handoffT.settle {
		return f.join()
	}
	k := newSplashInk()
	mx, my, ground, tagRow := splashGeom(w, h)
	st := newStage(w, h)

	// The ground strip, under everything: from the splash's ground to the watch's, fading as the
	// watch comes up over it; without a watch it sinks and closes to the middle as it fades.
	{
		e := easeInOutCubic(frac2(u, handoffT.ground0, handoffT.ground1))
		x0, x1, gy := float64(w/2), float64(w/2), 2*(h-3)
		out := frac2(u, handoffT.groundOut0, handoffT.groundOut1)
		if f.watch != nil {
			x0, x1, gy = float64(f.lay.wx), float64(f.lay.wx+f.lay.ww), 2*groundRow(f.watch)
		} else {
			e = easeInOutCubic(frac2(u, handoffT.ground0, handoffT.rows0))
			out = e
		}
		if c, ok := fadeHex(k.ground, k.bg, out); ok {
			g := newPixels(w, 2*h)
			y := lerp(float64(ground), float64(gy), e)
			for x := int(math.Round(lerp(0, x0, e))); x < int(math.Round(lerp(float64(2*(w/2)), x1, e))); x++ {
				g.setf(float64(x), y, c, 0)
			}
			st.pixels(g)
		}
	}

	// The launcher's column, top to bottom, sliding in from a few cells right; the wordmark's
	// rows wait for the wordmark.
	n, rows0 := 0, handoffT.rows0
	if !f.mark {
		// No wordmark to wait for: the rows come up as it fades.
		rows0 = handoffT.rows0 - 0.16
	}
	for i, l := range f.left {
		if f.mark && i >= 1 && i <= 4 {
			continue
		}
		if l == "" {
			continue
		}
		d := rows0 + math.Min(float64(n)*handoffT.rowStep, handoffT.rowWave)
		n++
		e := easeOutCubic(frac2(u, d, d+handoffT.rowIn))
		st.put(i, int(math.Round((1-e)*4)), l, e)
	}

	// The watch, from its wall (bottom left) outward, each cell brightening as it is reached.
	if f.watch != nil {
		p := frac2(u, handoffT.watch0, handoffT.watch1)
		ww, wh := float64(f.lay.ww), float64(len(f.watch))
		for y, row := range f.watch {
			cells := rowCells(row)
			st.putFunc(y, f.lay.wx, cells, func(x int) float64 {
				d := math.Hypot(float64(x)/ww, (wh-1-float64(y))/wh*0.7) / 1.22
				thr := 0.7*d + 0.3*hash01(uint64(y*1000+x), 9)
				return clamp01((1.4*p - thr) / 0.4)
			})
		}
	}

	// The footer.
	if a := frac2(u, handoffT.foot0, handoffT.foot1); a > 0 {
		for i, l := range f.foot {
			st.put(len(f.left)+i, 0, l, a)
		}
	}

	// The tagline fades where it was typed.
	if a := 1 - frac2(u, 0, handoffT.tagOut); a > 0 && tagRow < h {
		st.put(tagRow, 0, taglineRow(k, w, handoffAt.Seconds()+u), a)
	}

	// The wordmark, on top: it glides to the header's, letter after letter, and becomes it. In
	// a window whose header has no room for it, it lifts a little and fades where it is.
	last := handoffT.glide + float64(len(splashWord)-1)*handoffT.letterLag
	switch {
	case f.mark && u < last:
		g := newPixels(w, 2*h)
		for i, b := range bricks {
			lag := float64(b.letter) * handoffT.letterLag
			e := easeInOutCubic(frac2(u, lag, lag+handoffT.glide))
			g.setf(lerp(float64(mx), float64(len(gutter)), e)+float64(b.x), lerp(float64(my), 3, e)+float64(b.y), k.brick(i), 1)
		}
		st.pixels(g)
	case f.mark:
		for i := 1; i <= 4 && i < len(f.left); i++ {
			st.put(i, 0, f.left[i], 1)
		}
	default:
		e := easeOutCubic(frac2(u, 0, handoffT.rows0-0.06))
		g := newPixels(w, 2*h)
		for i, b := range bricks {
			if c, ok := fadeHex(k.brick(i), k.bg, e); ok {
				g.setf(float64(mx+b.x), float64(my+b.y)-4*e, c, 1)
			}
		}
		st.pixels(g)
	}
	return strings.Join(st.rows(), "\n")
}

// groundRow is the first row of the watch's ground: the top of the band of full rows at its
// bottom, or its second last row when there is none.
func groundRow(rows []string) int {
	g := len(rows) - 1
	for r := len(rows) - 1; r >= 0; r-- {
		s := ansi.Strip(rows[r])
		w := ansi.StringWidth(s)
		if w == 0 || float64(w-strings.Count(s, " ")) < 0.9*float64(w) {
			break
		}
		g = r
	}
	return min(g, max(len(rows)-2, 0))
}

// isBrickMark is whether a header draws the brick wordmark on its rows 1 to 4.
func isBrickMark(head []string) bool {
	return len(head) > 4 && head[1] == brickMarkRows(len(gutter))[0]
}

// taskbar is the terminal's own progress indicator (OSC 9;4, on its tab or taskbar): spinning
// while the launcher waits for something it said it is doing: the first look for games, the
// changelog, the doctor. A rescan every few seconds is not worth a blinking tab.
func (m *Model) taskbar() *tea.ProgressBar {
	_, _, reading := m.sess.changelog()
	_, _, checking := m.sess.doctor()
	if (m.scanning && !m.scanned) || reading || checking {
		return tea.NewProgressBar(tea.ProgressBarIndeterminate, 0)
	}
	return nil
}

// stage is a frame being put together cell by cell: rows parsed into cells, moved and faded.
type stage struct {
	w     int
	lines []uv.Line
}

func newStage(w, h int) *stage {
	s := &stage{w: w, lines: make([]uv.Line, h)}
	for i := range s.lines {
		s.lines[i] = uv.NewLine(w)
	}
	return s
}

// rowCells parses one styled row into cells.
func rowCells(row string) uv.Line {
	ls := uv.NewStyledString(row).Lines(ansi.GraphemeWidth)
	if len(ls) == 0 {
		return nil
	}
	return ls[0]
}

// lead is how many blank cells a row starts with.
func lead(row string) int {
	s := ansi.Strip(row)
	return ansi.StringWidth(s) - ansi.StringWidth(strings.TrimLeft(s, " "))
}

// put draws row on line y from cell x on, at brightness a: its blank cells leave what is
// under them.
func (s *stage) put(y, x int, row string, a float64) {
	if a <= 0 || y < 0 || y >= len(s.lines) {
		return
	}
	s.putFunc(y, x, rowCells(row), func(int) float64 { return a })
}

// putFunc draws cells on line y from cell x on, cell i at brightness a(i).
func (s *stage) putFunc(y, x int, cells uv.Line, a func(int) float64) {
	if y < 0 || y >= len(s.lines) {
		return
	}
	line := s.lines[y]
	for i := range cells {
		c := &cells[i]
		at := x + i
		if c.IsZero() || blank(c) || at < 0 || at >= s.w || at+c.Width > s.w {
			continue
		}
		al := a(i)
		if !colorOn() {
			if al < 0.5 {
				continue
			}
			al = 1
		}
		if al <= 0 {
			continue
		}
		fc := fadeCell(*c, al)
		if !blank(&fc) {
			line.Set(at, &fc)
		}
	}
}

// pixels draws a pixel grid's lit cells over the stage.
func (s *stage) pixels(p *pixels) {
	for r := 0; r < p.h/2 && r < len(s.lines); r++ {
		for x := 0; x < p.w && x < s.w; x++ {
			g, k := p.cell(x, r)
			if k == [2]string{} {
				continue
			}
			c := uv.Cell{Content: g, Width: 1}
			c.Style.Fg = hexColor(k[0])
			if k[1] != "" {
				c.Style.Bg = hexColor(k[1])
			}
			s.lines[r].Set(x, &c)
		}
	}
}

// rows renders the stage, a line a row, no line wider than it.
func (s *stage) rows() []string {
	out := make([]string, len(s.lines))
	for i, l := range s.lines {
		out[i] = l.Render()
	}
	return out
}

// blank is a cell that draws nothing: a space with no background or attribute that shows.
func blank(c *uv.Cell) bool {
	return c.Content == " " && c.Style.Bg == nil && c.Style.Attrs&uv.AttrReverse == 0 && c.Style.Underline == uv.UnderlineNone
}

// fadeRows draws rows at brightness a.
func fadeRows(rows []string, a float64) []string {
	if !colorOn() {
		return rows
	}
	out := make([]string, len(rows))
	for i, r := range rows {
		cells := rowCells(r)
		for j := range cells {
			if !cells[j].IsZero() {
				cells[j] = fadeCell(cells[j], a)
			}
		}
		out[i] = cells.Render()
	}
	return out
}

// fadeCell is c at brightness a, its colours blended toward the background in sixteenths;
// text in the terminal's own colour takes the theme's text colour to fade from. With sixteen
// colours a blend lands on whichever of them is nearest, darker or not, so there a fade is
// three steps: nothing, faint, the cell.
func fadeCell(c uv.Cell, a float64) uv.Cell {
	if a >= 1 || !colorOn() {
		return c
	}
	if ui.Profile() < colorprofile.ANSI256 {
		switch {
		case a < 0.34:
			return uv.EmptyCell
		case a < 0.75:
			c.Style.Attrs |= uv.AttrFaint
		}
		return c
	}
	f := 1 - math.Round(clamp01(a)*16)/16
	if f <= 0 {
		return c
	}
	fg := c.Style.Fg
	if fg == nil {
		fg = hexColor(ui.Hex(ui.ColorText))
	}
	c.Style.Fg = fadeColor(fg, f)
	if c.Style.Bg != nil {
		c.Style.Bg = fadeColor(c.Style.Bg, f)
	}
	if c.Style.UnderlineColor != nil {
		c.Style.UnderlineColor = fadeColor(c.Style.UnderlineColor, f)
	}
	return c
}

// fadeHex is the hex c faded by f toward bg, and whether there is anything left to draw. With
// sixteen colours it is c itself until halfway, and then nothing.
func fadeHex(c, bg string, f float64) (string, bool) {
	if ui.Profile() < colorprofile.ANSI256 {
		return c, f < 0.5
	}
	return ui.Mix(c, bg, quant(f)), quant(f) < 1
}

// fadeColor is c blended toward the background by f.
func fadeColor(c color.Color, f float64) color.Color {
	if f <= 0 {
		return c
	}
	return hexColor(ui.Mix(colorHex(c), ui.Background(), f))
}

// frac is how far t is through d, 0 to 1.
func frac(t, d time.Duration) float64 { return clamp01(float64(t) / float64(d)) }

// frac2 is how far u is from a to b, 0 to 1.
func frac2(u, a, b float64) float64 { return clamp01((u - a) / (b - a)) }

func lerp(a, b, e float64) float64 { return a + (b-a)*e }

func easeOutCubic(x float64) float64 { return 1 - math.Pow(1-clamp01(x), 3) }

func easeInOutCubic(x float64) float64 {
	x = clamp01(x)
	if x < 0.5 {
		return 4 * x * x * x
	}
	return 1 - math.Pow(-2*x+2, 3)/2
}
