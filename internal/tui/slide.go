package tui

import (
	"time"

	"taildefense/internal/config"
)

// A slider stepped by ← → eases to its new level over slideFor rather than jumping, drawn at
// slideTick: the launcher's clock runs for that long and stops again (animating), so an idle
// launcher still sends no frames. Without motion it jumps.

const (
	slideFor  = 100 * time.Millisecond
	slideTick = 16 * time.Millisecond
)

// slide is a slider on its way: which, the level it left as 0 to 1, and when.
type slide struct {
	key  string
	from float64
	at   time.Time
}

// startSlide sets key's slider easing from the level from to the one just saved.
func (m *Model) startSlide(key config.Key, from int) {
	if !motionOn() {
		return
	}
	from0 := m.levelOf(key, from)
	if m.sliding() && m.slide.key == key.Name {
		// Stepped again on the way: from where the bar is drawn now, so it never jumps back.
		from0 = m.sliderLevel(key, from)
	}
	// The clock from the press: while idle, m.now is the last tick's, long past.
	m.now = time.Now()
	m.slide = slide{key: key.Name, from: from0, at: m.now}
}

// sliding is whether a slider is still easing.
func (m *Model) sliding() bool {
	return m.slide.key != "" && m.now.Sub(m.slide.at) < slideFor
}

// levelOf is n as 0 to 1 of key's range.
func (m *Model) levelOf(k config.Key, n int) float64 {
	return min(max(float64(n-k.Min)/float64(k.Max-k.Min), 0), 1)
}

// sliderLevel is the level a slider at n is drawn at by m.now: n's, or on the way there, an
// ease out of the cubic from where it left.
func (m *Model) sliderLevel(k config.Key, n int) float64 {
	to := m.levelOf(k, n)
	if !m.sliding() || m.slide.key != k.Name {
		return to
	}
	t := float64(m.now.Sub(m.slide.at)) / float64(slideFor)
	t = min(max(t, 0), 1)
	e := 1 - (1-t)*(1-t)*(1-t)
	return m.slide.from + (to-m.slide.from)*e
}
