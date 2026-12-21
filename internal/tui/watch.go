package tui

import (
	"time"

	tea "charm.land/bubbletea/v2"

	"taildefense/internal/tui/scene"
	"taildefense/internal/ui"
)

// The watch: the live picture of the game (package scene) beside the launcher when the window
// has room for both. The launcher owns its clock: while the watch is on screen, motion is
// allowed and the terminal has focus, it redraws every watchTick and steps the scene by the
// time that really passed. Without motion (animation off, or SSH) the watch is a still
// picture of the screen's mode at watchStill, built anew when the screen changes, and sends
// no frames of its own.

// The window the watch needs: below either, or with colour off, the launcher is one column.
const (
	watchMinW = 104
	watchMinH = 26
)

// The columns: the launcher's capped at leftMax, a gap, then the watch, at least watchNarrW
// wide, taking the rest of the window but watchEdge cells at its right edge, the gutter's
// width: the scene draws at one cell a pixel and shows more of the world in a wider pane.
const (
	leftMax    = 80
	watchGap   = 2
	watchNarrW = 26
	watchEdge  = len(gutter)
)

// watchTick is the watch's frame interval, about 20 a second: half a spinner frame, so a
// spinner on screen with it still steps on every second redraw (ui/tick.go).
const watchTick = ui.SpinnerPeriod / 2

// watchCalm is the watch's frame interval while nothing fast is on it (scene.Busy): eight a
// second, which shows all of a calm scene, for a fraction of the terminal output.
const watchCalm = scene.CalmFrame

// watchStill is the moment a still watch shows, and the moment Frame shows by default.
const watchStill = 6 * time.Second

// watchMaxStep is the most the scene moves on one tick, so a suspended or starved launcher
// does not fast-forward the picture when it wakes.
const watchMaxStep = 0.25

// watchSeed seeds every launcher's scene. A launcher opens again after every game; the same
// night each time is fine.
const watchSeed = 0x7d1ce5

// colorOn and motionOn are ui.ColorEnabled and ui.Motion, swapped by tests.
var (
	colorOn  = ui.ColorEnabled
	motionOn = ui.Motion
)

// newScene is a scene for the launcher, run to its still moment when nothing may move.
func newScene(mode scene.Mode) *scene.Scene {
	s := scene.New(watchSeed)
	s.SetMode(mode)
	if !motionOn() {
		runScene(s, watchStill)
	}
	return s
}

// followScreen gives the watch the mode of the screen that is up. A live scene eases over to
// it as it steps; a still one never steps again, so it is built anew at its still moment.
func (m *Model) followScreen() {
	mode := m.sceneMode()
	if mode == m.sceneFor {
		return
	}
	m.sceneFor = mode
	if motionOn() {
		m.scene.SetMode(mode)
		return
	}
	m.scene = newScene(mode)
}

// runScene steps s through d in slices of watchTick, as a live launcher would.
func runScene(s *scene.Scene, d time.Duration) {
	for ; d >= watchTick; d -= watchTick {
		s.Step(watchTick.Seconds())
	}
	if d > 0 {
		s.Step(d.Seconds())
	}
}

// sceneMode is what the watch shows for the screen that is up.
func (m *Model) sceneMode() scene.Mode {
	switch m.screen {
	case screenMenu:
		return scene.ModeWall
	case screenJoin:
		return scene.ModeRadio
	case screenSettings, screenHost, screenTaunts:
		return scene.ModeCamp
	}
	return scene.ModeQuiet
}

// layout is how the window is split: the launcher's column and, when shown, the watch.
type layout struct {
	left   int // the launcher's column, from the window's left edge
	watch  bool
	wx, ww int // the watch's first column and its width
	wh     int // the watch's rows, from the top to just above the footer
}

// layoutFor splits a w by h window.
func layoutFor(w, h int) layout {
	if !colorOn() || w < watchMinW || h < watchMinH {
		return layout{left: w}
	}
	ww := max(w-leftMax-watchGap-watchEdge, watchNarrW)
	left := min(w-watchGap-ww-watchEdge, leftMax)
	return layout{left: left, watch: true, wx: left + watchGap, ww: ww, wh: h - 1}
}

// layout is the model's window split; the splash has the window to itself.
func (m *Model) layout() layout {
	return layoutFor(max(m.width, 20), max(m.height, 6))
}

// watchShown is whether the watch is on screen now: from the boot's handoff on.
func (m *Model) watchShown() bool {
	if m.splash && !m.handingOff() {
		return false
	}
	return m.layout().watch
}

// watchLive is whether the watch moves: on screen, motion allowed, the terminal focused and
// the help closed. Under the help the watch stands still, so the dimmed frame is drawn once.
func (m *Model) watchLive() bool {
	return m.watchShown() && motionOn() && m.focused && !m.help
}

// watchEvery is the tick interval the live watch asks for: watchTick while the scene is busy
// or a spinner turns beside it, which needs whole spinner frames, and watchCalm otherwise.
func (m *Model) watchEvery() time.Duration {
	_, _, reading := m.sess.changelog()
	_, _, checking := m.sess.doctor()
	if m.scene.Busy() || m.scanning || reading || checking {
		return watchTick
	}
	return watchCalm
}

// watchWakeMsg steps the watch between calm ticks.
type watchWakeMsg time.Time

// wakeWatch answers a key that made a calm scene busy (a shot, a flare): the loop's next tick
// may be most of a calm frame away, so wakes step the watch at watchTick until it comes, and
// the shot shows at once. A wake schedules no tick: the loop stays one loop.
func (m *Model) wakeWatch() tea.Cmd {
	if !m.ticking || !m.calm || m.waking || !m.watchLive() || !m.scene.Busy() {
		return nil
	}
	m.waking = true
	return tea.Tick(watchTick, func(t time.Time) tea.Msg { return watchWakeMsg(t) })
}

// wake is a wake at t: it steps the watch and wakes again while the loop's tick is still a
// calm one.
func (m *Model) wake(t time.Time) tea.Cmd {
	m.waking = false
	if !m.calm || t.Before(m.lastStep) {
		return nil
	}
	m.now = t
	m.stepWatch(t)
	return m.wakeWatch()
}

// stepWatch moves the scene to t, by the time since the last tick and no more than
// watchMaxStep; the first tick of a loop moves it one watchTick.
func (m *Model) stepWatch(t time.Time) {
	dt := watchStep(m.lastStep, t)
	m.lastStep = t
	if m.watchLive() {
		m.scene.Step(dt)
	}
}

// watchStep is the seconds a tick at t moves the watch after one at last: the time between,
// at most watchMaxStep, and one watchTick when there was none.
func watchStep(last, t time.Time) float64 {
	if last.IsZero() {
		return watchTick.Seconds()
	}
	return min(max(t.Sub(last).Seconds(), 0), watchMaxStep)
}
