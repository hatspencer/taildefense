package tui

import (
	"testing"
	"time"

	"taildefense/internal/config"
)

// With motion, a slider stepped eases to its new level in slideFor, the launcher's clock
// running only that long in a narrow window; without, it jumps and no clock starts.
func TestASliderEasesToItsLevel(t *testing.T) {
	withColour(t, true, true)
	m := settingsModel(t, config.KeyVolume)
	m.width, m.height = 80, 24
	key, _ := config.Lookup(config.KeyVolume)
	if cmd := send(m, keyRight); cmd == nil || !m.sliding() || !m.animating() {
		t.Fatalf("→ with motion: command %v, sliding %v", cmd != nil, m.sliding())
	}
	start := m.slide.at
	for _, c := range []struct {
		after time.Duration
		lo    float64
		hi    float64
	}{{0, 0.70, 0.70}, {50 * time.Millisecond, 0.72, 0.75}, {slideFor, 0.75, 0.75}} {
		m.now = start.Add(c.after)
		if got := m.sliderLevel(key, 75); got < c.lo-1e-9 || got > c.hi+1e-9 {
			t.Errorf("after %v: level %.3f, want %.2f to %.2f", c.after, got, c.lo, c.hi)
		}
	}
	if m.sliding() || m.animating() {
		t.Error("the clock runs on after the slide in a narrow window")
	}

	withColour(t, true, false)
	m = settingsModel(t, config.KeyVolume)
	m.width, m.height = 80, 24
	if cmd := send(m, keyRight); cmd != nil || m.sliding() {
		t.Errorf("→ without motion: command %v, sliding %v", cmd != nil, m.sliding())
	}
}
