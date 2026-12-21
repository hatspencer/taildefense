package tui

import (
	"fmt"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"

	"taildefense/internal/tui/scene"
	"taildefense/internal/ui"
)

// withColour has the launcher decide as if colour were on or off, and motion allowed or not.
func withColour(t testing.TB, colour, motion bool) {
	t.Helper()
	c, mo := colorOn, motionOn
	colorOn = func() bool { return colour }
	motionOn = func() bool { return motion }
	t.Cleanup(func() { colorOn, motionOn = c, mo })
}

var allViews = []string{FrameMenu, FrameJoin, FrameSettings, FrameHost, FrameChangelog, FrameDoctor, FrameKeys, FrameHelp,
	FrameSplash, FrameUninstall, FrameLinks, FrameTaunts}

// The frame is the window, in one column or two: h lines, none wider than w.
func TestTheFrameIsTheWindowAtEverySize(t *testing.T) {
	isolate(t)
	sizes := [][2]int{{60, 16}, {80, 24}, {103, 25}, {104, 26}, {103, 40}, {104, 25}, {120, 36}, {200, 60},
		{105, 27}, {131, 29}, {157, 33}, {21, 7}, {250, 80}}
	for _, colour := range []bool{false, true} {
		withColour(t, colour, false)
		for _, view := range allViews {
			for _, size := range sizes {
				w, h := size[0], size[1]
				lines := strings.Split(Frame(Options{}, w, h, view), "\n")
				if len(lines) != h {
					t.Errorf("colour %v %s %dx%d: %d lines", colour, view, w, h, len(lines))
				}
				for i, l := range lines {
					if lw := ansi.StringWidth(l); lw > w {
						t.Errorf("colour %v %s %dx%d line %d is %d wide: %q", colour, view, w, h, i, lw, ansi.Strip(l))
					}
				}
			}
		}
	}
}

func TestTheWatchNeedsRoomAndColour(t *testing.T) {
	isolate(t)
	for _, c := range []struct {
		w, h   int
		colour bool
		want   bool
	}{
		{120, 36, true, true}, {104, 26, true, true}, {200, 60, true, true},
		{103, 36, true, false}, {120, 25, true, false}, {80, 24, true, false},
		{120, 36, false, false}, {200, 60, false, false},
	} {
		withColour(t, c.colour, false)
		lay := layoutFor(c.w, c.h)
		if lay.watch != c.want {
			t.Errorf("%dx%d colour %v: watch %v, want %v", c.w, c.h, c.colour, lay.watch, c.want)
			continue
		}
		if !lay.watch {
			if lay.left != c.w {
				t.Errorf("%dx%d one column is %d wide", c.w, c.h, lay.left)
			}
			continue
		}
		if lay.left > leftMax || lay.ww < watchNarrW || lay.wx < lay.left+watchGap ||
			lay.wx+lay.ww != c.w-watchEdge || lay.wh != c.h-1 {
			t.Errorf("%dx%d: %+v", c.w, c.h, lay)
		}
		// Beside the watch, the launcher's lines keep to their column; the footer has the window.
		for _, view := range []string{FrameMenu, FrameJoin, FrameSettings, FrameChangelog} {
			lines := strings.Split(framePlain(Frame(Options{}, c.w, c.h, view)), "\n")
			for i, l := range lines[:c.h-1] {
				// What is left of the watch: the launcher's column, then blank to the watch.
				if lw := ansi.StringWidth(strings.TrimRight(ansi.Truncate(l, lay.wx, ""), " ")); lw > lay.left {
					t.Errorf("%s %dx%d line %d is %d wide beside a watch at %d: %q", view, c.w, c.h, i, lw, lay.wx, l)
				}
			}
		}
	}
}

// Frame is a pure function of its arguments, the watch included.
func TestFrameIsDeterministic(t *testing.T) {
	isolate(t)
	withColour(t, true, true)
	for _, view := range allViews {
		for _, at := range []time.Duration{0, 2500 * time.Millisecond} {
			a := Frame(Options{SplashAt: at}, 120, 36, view)
			b := Frame(Options{SplashAt: at}, 120, 36, view)
			if a != b {
				t.Errorf("%s at %v: two frames differ", view, at)
			}
		}
	}
}

// wideModel is a launcher in a window with room for the watch.
func wideModel(t *testing.T) *Model {
	m := menuModel(t)
	m.width, m.height = 120, 36
	return m
}

func TestTheWatchTicksOnlyWhenFocusedAndMoving(t *testing.T) {
	// Without motion the watch is a still picture and asks for no frames.
	withColour(t, true, false)
	m := wideModel(t)
	if !m.watchShown() || m.animating() {
		t.Fatalf("still watch: shown %v, animating %v", m.watchShown(), m.animating())
	}
	if cmd := m.ensureTick(); cmd != nil || m.ticking {
		t.Error("a still watch started a tick")
	}

	withColour(t, true, true)
	m = wideModel(t)
	if cmd := send(m, tea.FocusMsg{}); cmd == nil || !m.ticking {
		t.Fatal("a focused live watch did not tick")
	}
	// Exactly one loop: focus again, a resize or a key start no second one. A key may wake
	// a calm watch for its shot, which is not a tick.
	for _, msg := range []tea.Msg{tea.FocusMsg{}, tea.WindowSizeMsg{Width: 130, Height: 40}, tea.KeyPressMsg{Code: tea.KeyDown}} {
		if cmd := send(m, msg); cmd != nil {
			if _, wake := cmd().(watchWakeMsg); !wake {
				t.Errorf("%T started a second tick", msg)
			}
		}
	}
	// The loop goes on from its own tick.
	if cmd := send(m, tickMsg(time.Now())); cmd == nil || !m.ticking {
		t.Error("a tick did not schedule the next")
	}
	// Blurred, the next tick ends the loop; focus starts it again.
	send(m, tea.BlurMsg{})
	if cmd := send(m, tickMsg(time.Now())); cmd != nil || m.ticking {
		t.Error("an unfocused watch kept ticking")
	}
	if cmd := send(m, tea.FocusMsg{}); cmd == nil || !m.ticking {
		t.Error("focus did not start the watch again")
	}

	// A narrow window has no watch, and nothing else moves: no tick.
	m = menuModel(t)
	if send(m, tea.FocusMsg{}) != nil || m.ticking {
		t.Error("a launcher without a watch ticked")
	}
	// A spinner still turns in a terminal without focus.
	m = wideModel(t)
	send(m, tea.BlurMsg{})
	m.scanning = true
	if m.ensureTick() == nil {
		t.Error("a spinner stopped for lack of focus")
	}
}

// A calm watch ticks at watchCalm, a busy one at watchTick, and a key that fires the turret
// wakes a calm one at once rather than at its next calm tick.
func TestTheWatchTicksCalmUntilSomethingIsFast(t *testing.T) {
	withColour(t, true, true)
	m := wideModel(t)
	now := time.Unix(1000, 0)
	send(m, tea.FocusMsg{})
	// Run the watch to a calm moment.
	for i := 0; i < 2000 && (i == 0 || !m.calm || m.scene.Busy()); i++ {
		now = now.Add(watchTick)
		send(m, tickMsg(now))
	}
	if !m.calm || m.watchEvery() != watchCalm {
		t.Fatalf("no calm tick in 100 s: busy %v", m.scene.Busy())
	}
	cmd := send(m, tea.KeyPressMsg{Code: tea.KeyDown})
	if !m.scene.Busy() || cmd == nil || !m.waking {
		t.Fatalf("a shot on a calm watch: busy %v, wake %v", m.scene.Busy(), m.waking)
	}
	// The wake steps the watch and wakes again until the loop's calm tick comes.
	stepped := m.lastStep
	if send(m, watchWakeMsg(now.Add(watchTick))) == nil || !m.lastStep.After(stepped) {
		t.Fatal("a wake did not step the watch and wake again")
	}
	// That tick is fast again, and ends the wakes.
	send(m, tickMsg(now.Add(watchCalm)))
	if m.calm {
		t.Fatal("a busy watch ticks calm")
	}
	if send(m, watchWakeMsg(now.Add(watchCalm+watchTick))) != nil {
		t.Fatal("a wake went on beside a fast loop")
	}
	// A spinner beside a calm watch keeps whole spinner frames.
	m.scanning = true
	if m.watchEvery() != watchTick && !m.scene.Busy() {
		t.Fatal("a spinner beside a calm watch")
	}
}

func TestTheWatchStepsByTheTimeThatPassed(t *testing.T) {
	t0 := time.Unix(1000, 0)
	for _, c := range []struct {
		last, now time.Time
		want      float64
	}{
		{time.Time{}, t0, watchTick.Seconds()},
		{t0, t0.Add(70 * time.Millisecond), 0.07},
		{t0, t0.Add(10 * time.Second), watchMaxStep},
		{t0, t0.Add(-time.Second), 0},
	} {
		if got := watchStep(c.last, c.now); fmt.Sprintf("%.4f", got) != fmt.Sprintf("%.4f", c.want) {
			t.Errorf("from %v to %v: %v, want %v", c.last, c.now, got, c.want)
		}
	}
}

func TestTheWatchFollowsTheScreen(t *testing.T) {
	m := menuModel(t)
	for _, c := range []struct {
		s    screen
		want string
	}{
		{screenMenu, "wall"}, {screenJoin, "radio"}, {screenSettings, "camp"}, {screenHost, "camp"},
		{screenTaunts, "camp"}, {screenChangelog, "quiet"}, {screenDoctor, "quiet"}, {screenKeys, "quiet"},
		{screenUninstall, "quiet"}, {screenLinks, "quiet"},
	} {
		m.screen = c.s
		if got := modeNames[m.sceneMode()]; got != c.want {
			t.Errorf("screen %d shows %s, want %s", c.s, got, c.want)
		}
	}
}

var modeNames = map[scene.Mode]string{scene.ModeWall: "wall", scene.ModeRadio: "radio", scene.ModeCamp: "camp", scene.ModeQuiet: "quiet"}

// With colour really on, styled lines measure the same: the frame is still the window.
func TestTheFrameInColourIsTheWindow(t *testing.T) {
	isolate(t)
	t.Cleanup(func() { ui.InitColor(false) }) // after the variable below is put back
	t.Setenv(ui.EnvForceColor, "1")
	ui.InitColor(false)
	if !ui.ColorEnabled() {
		t.Fatal("colour did not turn on")
	}
	for _, view := range allViews {
		for _, size := range [][2]int{{80, 24}, {104, 26}, {120, 36}, {200, 60}} {
			w, h := size[0], size[1]
			out := Frame(Options{}, w, h, view)
			lines := strings.Split(out, "\n")
			if len(lines) != h {
				t.Errorf("%s %dx%d: %d lines", view, w, h, len(lines))
			}
			for i, l := range lines {
				if lw := ansi.StringWidth(l); lw > w {
					t.Errorf("%s %dx%d line %d is %d wide: %q", view, w, h, i, lw, ansi.Strip(l))
				}
			}
		}
	}
	// The screen under the help is faint.
	if f := Frame(Options{}, 120, 36, FrameHelp); !strings.Contains(f, "╭") || !strings.Contains(f, ";2m") && !strings.Contains(f, "[2m") && !strings.Contains(f, "[2;") {
		t.Errorf("no faint screen under the help: %q", f[:min(len(f), 400)])
	}
}

// stillRows is the watch of a still launcher in mode, at w by h: what Frame draws.
func stillRows(mode scene.Mode, w, h int) []string {
	s := scene.New(watchSeed)
	s.SetMode(mode)
	runScene(s, watchStill)
	return s.Render(w, h)
}

// Without motion the watch never steps, so a screen change must bring a still picture of the
// new screen's mode, not leave the old one up.
func TestAStillWatchFollowsTheScreen(t *testing.T) {
	withColour(t, true, false)
	m := wideModel(t)
	lay := m.layout()
	if !lay.watch {
		t.Fatal("no watch at 120x36")
	}
	menu := strings.Join(m.scene.Render(lay.ww, lay.wh), "\n")
	if want := strings.Join(stillRows(scene.ModeWall, lay.ww, lay.wh), "\n"); menu != want {
		t.Fatal("the menu's still watch is not the wall's still moment")
	}
	send(m, tea.KeyPressMsg{Code: tea.KeyDown})
	send(m, keyEnter)
	if m.screen != screenJoin {
		t.Fatalf("enter on Join a game: screen %v", m.screen)
	}
	join := strings.Join(m.scene.Render(lay.ww, lay.wh), "\n")
	if join == menu {
		t.Error("the join screen's still watch is the menu's")
	}
	if want := strings.Join(stillRows(scene.ModeRadio, lay.ww, lay.wh), "\n"); join != want {
		t.Error("the join screen's still watch is not the radio's still moment")
	}
	// The rows View draws carry it too.
	if f := m.View().Content; !strings.Contains(f, stillRows(scene.ModeRadio, lay.ww, lay.wh)[lay.wh/2]) {
		t.Error("View does not draw the radio's still watch")
	}
}

// With colour off no frame writes an escape sequence: no colour, and no bold either.
func TestNoEscapeWithColourOff(t *testing.T) {
	isolate(t)
	if ui.ColorEnabled() {
		t.Skip("colour is on in this test run")
	}
	withColour(t, false, false)
	for _, view := range allViews {
		for _, size := range [][2]int{{80, 24}, {120, 36}} {
			if f := Frame(Options{}, size[0], size[1], view); strings.Contains(f, "\x1b") {
				i := strings.Index(f, "\x1b")
				t.Errorf("%s %dx%d writes an escape: %q", view, size[0], size[1], f[max(i-40, 0):min(i+40, len(f))])
			}
		}
	}
}

// loop runs m as Bubble Tea would, its commands in goroutines on the real clock, feeding it
// msgs at their moments from start, in order at one moment; it returns the moments ticks
// arrived.
func loop(m *Model, run time.Duration, at map[time.Duration][]tea.Msg) (ticks []time.Duration) {
	msgs := make(chan tea.Msg, 64)
	var exec func(tea.Cmd)
	exec = func(c tea.Cmd) {
		if c == nil {
			return
		}
		go func() {
			switch msg := c().(type) {
			case tea.BatchMsg:
				for _, c := range msg {
					exec(c)
				}
			case nil:
			default:
				msgs <- msg
			}
		}()
	}
	start := time.Now()
	deliver := func(msg tea.Msg) {
		if _, ok := msg.(tickMsg); ok {
			ticks = append(ticks, time.Since(start))
		}
		exec(send(m, msg))
	}
	var times []time.Duration
	for d := range at {
		times = append(times, d)
	}
	for _, d := range times {
		seq := at[d]
		time.AfterFunc(d, func() {
			for _, msg := range seq {
				msgs <- msg
			}
		})
	}
	end := time.After(run)
	for {
		select {
		case msg := <-msgs:
			deliver(msg)
		case <-end:
			return ticks
		}
	}
}

// Focus going and coming back starts no second tick loop and leaves nothing moving faster
// than before: once the watch has come back, it ticks as often as before the blur. A second
// loop would double the ticks after focus.
func TestFocusComingBackTicksAsBefore(t *testing.T) {
	withColour(t, true, true)
	// Focus back while the last tick still waits, and after it has ended the loop.
	for _, gap := range []time.Duration{0, 300 * time.Millisecond} {
		m := wideModel(t)
		const window = 600 * time.Millisecond
		blur, focus := window, window+gap
		at := map[time.Duration][]tea.Msg{0: {tea.FocusMsg{}}, blur: {tea.BlurMsg{}}}
		at[focus] = append(at[focus], tea.FocusMsg{})
		ticks := loop(m, focus+focusFor+window+window/4, at)
		count := func(from, to time.Duration) int {
			n := 0
			for _, d := range ticks {
				if d >= from && d < to {
					n++
				}
			}
			return n
		}
		before := count(window/4, window)
		after := count(focus+focusFor+window/4, focus+focusFor+window)
		if before == 0 || after > before+2 {
			t.Errorf("gap %v: %d ticks in the window before the blur, %d in the same after focus", gap, before, after)
		}
		t.Logf("gap %v: ticks %d before, %d after", gap, before, after)
	}
}
