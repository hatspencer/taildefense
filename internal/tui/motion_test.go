package tui

import (
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"

	"taildefense/internal/ui"
)

// dumpDir is where TestDumpMotion writes frames: -motiondump after -args
// (./build.sh go test ./internal/tui -run DumpMotion -args -motiondump DIR).
var dumpDir = flag.String("motiondump", "", "write the launcher's motion frames as ANSI text files to this directory")

// colourful turns colour really on in true colour, as tools/termshot.py runs `td frame`.
func colourful(t testing.TB) {
	t.Helper()
	t.Cleanup(func() { ui.InitColor(false) })
	for k, v := range map[string]string{ui.EnvForceColor: "1", "TAILDEFENSE_COLOR_PROFILE": "truecolor",
		"TAILDEFENSE_DARK_BG": "1", "COLORTERM": "truecolor", "TERM": "xterm-256color", "NO_COLOR": ""} {
		t.Setenv(k, v)
	}
	ui.InitColor(false)
}

// handoffMoments are the boot's frames from the splash's last to the settled launcher.
func handoffMoments() []time.Duration {
	var out []time.Duration
	for at := handoffAt - 50*time.Millisecond; at <= SplashFor+25*time.Millisecond; at += 25 * time.Millisecond {
		out = append(out, at)
	}
	return out
}

// checkWindow fails unless frame is h lines, none wider than w.
func checkWindow(t *testing.T, what string, frame string, w, h int) {
	t.Helper()
	lines := strings.Split(frame, "\n")
	if len(lines) != h {
		t.Errorf("%s %dx%d: %d lines", what, w, h, len(lines))
	}
	for i, l := range lines {
		if lw := ansi.StringWidth(l); lw > w {
			t.Errorf("%s %dx%d line %d is %d wide: %q", what, w, h, i, lw, ansi.Strip(l))
		}
	}
}

// shiftModel is a launcher on the menu at w by h with View drawn once, as a running one.
func shiftModel(t *testing.T, w, h int) *Model {
	t.Helper()
	m := menuModel(t)
	m.width, m.height = w, h
	m.View()
	return m
}

// shiftFrames presses k and returns View's frames until the move has settled, a tick apart.
func shiftFrames(m *Model, k tea.KeyPressMsg) []string {
	send(m, k)
	out := []string{m.View().Content}
	for i := 0; i < 20 && m.moving(); i++ {
		send(m, tickMsg(m.now.Add(motionTick)))
		out = append(out, m.View().Content)
	}
	return out
}

var motionSizes = [][2]int{{60, 16}, {80, 24}, {103, 25}, {104, 26}, {120, 36}, {131, 29}, {160, 45}, {200, 60}}

// Every moment of the handoff and of a screen change is the window: h lines, none wider than w.
func TestEveryMovingFrameIsTheWindow(t *testing.T) {
	isolate(t)
	for _, colour := range []bool{false, true} {
		if colour {
			colourful(t)
		}
		withColour(t, colour, true)
		for _, sz := range motionSizes {
			w, h := sz[0], sz[1]
			for _, at := range handoffMoments() {
				checkWindow(t, fmt.Sprintf("colour %v handoff at %v", colour, at), Frame(Options{SplashAt: at}, w, h, FrameSplash), w, h)
			}
			m := shiftModel(t, w, h)
			for i, f := range shiftFrames(m, keyEnter) {
				checkWindow(t, fmt.Sprintf("colour %v shift in %d", colour, i), f, w, h)
			}
			for i, f := range shiftFrames(m, tea.KeyPressMsg{Code: tea.KeyEscape}) {
				checkWindow(t, fmt.Sprintf("colour %v shift back %d", colour, i), f, w, h)
			}
		}
	}
}

// The handoff starts on the splash's frame and ends on the launcher's.
func TestTheHandoffJoinsTheSplashToTheLauncher(t *testing.T) {
	isolate(t)
	colourful(t)
	withColour(t, true, true)
	for _, sz := range [][2]int{{80, 24}, {120, 36}, {160, 45}} {
		w, h := sz[0], sz[1]
		first := framePlain(Frame(Options{SplashAt: handoffAt}, w, h, FrameSplash))
		if want := framePlain(splashView(w, h, handoffAt.Seconds())); first != want {
			t.Errorf("%dx%d: the handoff's first frame is not the splash's last:\n%s\nwant\n%s", w, h, first, want)
		}
		settled := Frame(Options{SplashAt: handoffAt + time.Duration(handoffT.settle*float64(time.Second))}, w, h, FrameSplash)
		if menu := Frame(Options{}, w, h, FrameMenu); settled != menu {
			t.Errorf("%dx%d: the handoff does not settle on the menu:\n%s\nwant\n%s", w, h, framePlain(settled), framePlain(menu))
		}
		// In between, the wordmark is on its way: neither.
		mid := framePlain(Frame(Options{SplashAt: handoffAt + 200*time.Millisecond}, w, h, FrameSplash))
		if mid == first || mid == framePlain(settled) {
			t.Errorf("%dx%d: nothing moves in the handoff", w, h)
		}
	}
	if SplashFor > 2100*time.Millisecond || time.Duration(handoffT.settle*float64(time.Second))+handoffAt > SplashFor {
		t.Errorf("the boot takes %v and settles at %v", SplashFor, handoffAt+time.Duration(handoffT.settle*float64(time.Second)))
	}
}

// A screen change shows the new screen to frame at once, moves only in View, and stops: a
// narrow launcher with nothing else moving sends no frames once it has settled.
func TestAScreenChangeMovesAndSettles(t *testing.T) {
	withColour(t, true, true)
	m := shiftModel(t, 80, 24)
	if m.animating() {
		t.Fatal("an idle narrow launcher animates")
	}
	cmd := send(m, keyEnter)
	if m.screen != screenHost || m.mo.shift == nil || cmd == nil || !m.ticking {
		t.Fatalf("enter on Host: screen %v, shift %v, tick %v", m.screen, m.mo.shift, cmd != nil)
	}
	if f := framePlain(m.frame()); !strings.Contains(f, "Start hosting") {
		t.Errorf("frame does not show the new screen at once:\n%s", f)
	}
	if live, settled := m.View().Content, m.frame(); live == settled {
		t.Error("View draws no move")
	}
	if m.mo.shift.dir != 1 {
		t.Errorf("into a screen moves %d", m.mo.shift.dir)
	}
	ticks := 0
	for m.ticking && ticks < 20 {
		ticks++
		m.ticking = false
		if cmd := send(m, tickMsg(m.now.Add(motionTick))); cmd != nil {
			m.ticking = true
		}
	}
	if m.moving() || m.animating() || ticks*int(motionTick/time.Millisecond) > 250 {
		t.Errorf("after %d ticks still moving %v, animating %v", ticks, m.moving(), m.animating())
	}
	if m.View().Content != m.frame() {
		t.Error("a settled View is not the frame")
	}
	// Back to the menu moves the other way.
	send(m, tea.KeyPressMsg{Code: tea.KeyEscape})
	if m.screen != screenMenu || m.mo.shift == nil || m.mo.shift.dir != -1 {
		t.Errorf("back: screen %v, shift %+v", m.screen, m.mo.shift)
	}
}

// A key in the middle of a move applies at once: the screen it brings is the one drawn next.
func TestAKeyDuringAMoveAppliesAtOnce(t *testing.T) {
	withColour(t, true, true)
	m := shiftModel(t, 120, 36)
	send(m, keyEnter)
	m.View()
	send(m, tea.KeyPressMsg{Code: tea.KeyEscape})
	if m.screen != screenMenu || m.mo.shift == nil || m.mo.shift.dir != -1 {
		t.Fatalf("esc mid-move: screen %v shift %+v", m.screen, m.mo.shift)
	}
	if f := framePlain(m.frame()); !strings.Contains(f, "Join a game") {
		t.Errorf("the menu is not there at once:\n%s", f)
	}
}

// Without motion a screen change is a cut, and so is typing: the cursor's cell is drawn.
func TestNoMoveWithoutMotionOrWhileTyping(t *testing.T) {
	withColour(t, true, false)
	m := shiftModel(t, 120, 36)
	if send(m, keyEnter); m.mo.shift != nil || m.animating() {
		t.Error("a screen change moved without motion")
	}
	withColour(t, true, true)
	m = shiftModel(t, 120, 36)
	m.screen = screenJoin
	m.View()
	send(m, tea.KeyPressMsg{Code: 'a', Text: "a"})
	if !m.typing || m.mo.shift != nil {
		t.Errorf("typing %v with a move %+v", m.typing, m.mo.shift)
	}
}

// The watch is dim while the terminal is in the background and comes back on focus.
func TestTheWatchDimsWithoutFocus(t *testing.T) {
	isolate(t)
	colourful(t)
	withColour(t, true, true)
	m := shiftModel(t, 120, 36)
	bright := m.frame()
	send(m, tea.BlurMsg{})
	dim := m.frame()
	if dim == bright || framePlain(dim) != framePlain(bright) {
		t.Error("the frozen watch is not the same picture, dimmed")
	}
	if cmd := send(m, tea.FocusMsg{}); cmd == nil || !m.mo.focusing {
		t.Fatal("focus did not bring the watch back")
	}
	if v := m.View().Content; v == bright || v == dim {
		t.Error("the watch's way back draws no step between")
	}
	for i := 0; i < 12 && m.mo.focusing; i++ {
		send(m, tickMsg(m.now.Add(motionTick)))
	}
	if m.mo.focusing || m.watchAlpha(true) != 1 {
		t.Error("the watch did not come all the way back")
	}
}

// A transition's tick is a whole fraction of a spinner frame, so spinners step evenly.
func TestMotionTicksKeepSpinnersEven(t *testing.T) {
	if ui.SpinnerPeriod%motionTick != 0 || ui.SpinnerPeriod%watchTick != 0 {
		t.Errorf("ticks %v and %v do not divide the spinner's %v", motionTick, watchTick, ui.SpinnerPeriod)
	}
}

// TestDumpMotion writes the handoff and screen changes as ANSI files for tools/termshot.py.
func TestDumpMotion(t *testing.T) {
	if *dumpDir == "" {
		t.Skip("-motiondump DIR writes the frames")
	}
	isolate(t)
	colourful(t)
	withColour(t, true, true)
	dir := *dumpDir
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	write := func(name string, s string) {
		if err := os.WriteFile(filepath.Join(dir, name+".ans"), []byte(s+"\n"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	for _, sz := range [][2]int{{120, 36}, {160, 45}, {80, 24}} {
		w, h := sz[0], sz[1]
		for i, at := range handoffMoments() {
			write(fmt.Sprintf("handoff-%dx%d-%02d-%04dms", w, h, i, at.Milliseconds()), Frame(Options{SplashAt: at}, w, h, FrameSplash))
		}
	}
	for _, sz := range [][2]int{{120, 36}, {80, 24}} {
		w, h := sz[0], sz[1]
		m := shiftModel(t, w, h)
		runScene(m.scene, watchStill)
		m.View()
		for i, f := range shiftFrames(m, keyEnter) {
			write(fmt.Sprintf("shiftin-%dx%d-%02d", w, h, i), f)
		}
		for i, f := range shiftFrames(m, tea.KeyPressMsg{Code: tea.KeyEscape}) {
			write(fmt.Sprintf("shiftback-%dx%d-%02d", w, h, i), f)
		}
		send(m, tea.KeyPressMsg{Code: tea.KeyDown})
		for i, f := range shiftFrames(m, keyEnter) {
			write(fmt.Sprintf("shiftjoin-%dx%d-%02d", w, h, i), f)
		}
		send(m, tea.BlurMsg{})
		write(fmt.Sprintf("focus-%dx%d-00", w, h), m.View().Content)
		send(m, tea.FocusMsg{})
		for i := 1; i < 10; i++ {
			write(fmt.Sprintf("focus-%dx%d-%02d", w, h, i), m.View().Content)
			send(m, tickMsg(m.now.Add(motionTick)))
		}
	}
}
