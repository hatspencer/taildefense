package tui

import (
	"testing"
	"time"
)

// BenchmarkFrame is what a live launcher costs a frame: one tick and one View at 120x36, the
// watch live and colour on.
//
//	./build.sh go test ./internal/tui -run '^$' -bench Frame -benchmem
func BenchmarkFrame(b *testing.B) {
	for _, c := range []struct {
		name string
		set  func(m *Model)
	}{
		{"menu", func(m *Model) {}},
		{"settings", func(m *Model) { m.screen = screenSettings }},
		{"join", func(m *Model) {
			m.screen, m.scanned = screenJoin, true
			fourGames(m)
		}},
		{"menu+help", func(m *Model) { m.help = true }},
	} {
		b.Run(c.name, func(b *testing.B) {
			colourful(b)
			withColour(b, true, true)
			m := menuModel(b)
			m.width, m.height = 120, 36
			c.set(m)
			m.followScreen()
			now := time.Now()
			m.scannedAt = now
			m.View()
			b.ReportAllocs()
			b.ResetTimer()
			for range b.N {
				now = now.Add(watchTick)
				send(m, tickMsg(now))
				m.View()
			}
		})
	}
}
