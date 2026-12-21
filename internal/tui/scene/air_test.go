package scene

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"taildefense/internal/ui"
)

// The sky's events keep their schedule: no Huey before 20 s, one within two minutes, never
// two at once, a pass of 6 to 8 s, and no weather in the first 30 s.
func TestTheSkyKeepsItsSchedule(t *testing.T) {
	for seed := uint64(1); seed <= 40; seed++ {
		s := New(seed)
		s.SetMode(Mode(seed % 4))
		a := s.w.sky()
		first, passes, weathers, stars := -1.0, 0, 0, 0
		wasHuey, wasWx, wasStar := false, false, false
		var start float64
		for i := 0; i < 32*600; i++ {
			s.Step(tick)
			tt := s.w.t
			if a.huey && !wasHuey {
				if first < 0 {
					first = tt
				}
				passes++
				start = tt
			}
			if !a.huey && wasHuey {
				if d := tt - start; d < 6 || d > 8.1 {
					t.Fatalf("seed %d: a pass of %.2f s", seed, d)
				}
			}
			if a.wx != wxNone && !wasWx {
				weathers++
				if tt < 30 {
					t.Fatalf("seed %d: weather at %.1f s", seed, tt)
				}
			}
			if a.star && !wasStar {
				stars++
			}
			wasHuey, wasWx, wasStar = a.huey, a.wx != wxNone, a.star
		}
		if first < 20 || first > 120 {
			t.Fatalf("seed %d: first Huey at %.1f s", seed, first)
		}
		// Ten minutes: one pass every 40 to 90 s, a spell every few minutes, a star a minute or two.
		if passes < 6 || passes > 15 || weathers < 1 || weathers > 4 || stars < 4 || stars > 11 {
			t.Fatalf("seed %d: in ten minutes %d passes, %d spells of weather, %d stars", seed, passes, weathers, stars)
		}
	}
}

// The air draws from a stream of its own: the wall's waves come as they would without it.
func TestTheSkyLeavesTheWavesAlone(t *testing.T) {
	a, b := New(5), New(5)
	var slots []*slot
	for _, s := range b.w.slots {
		if _, ok := s.a.(*air); !ok {
			slots = append(slots, s)
		}
	}
	b.w.slots = slots
	for i := 0; i < 32*120; i++ {
		a.Step(tick)
		b.Step(tick)
	}
	if a.w.kills != b.w.kills || a.w.rng != b.w.rng || len(a.w.creeps) != len(b.w.creeps) {
		t.Fatalf("with the air %d down, without it %d", a.w.kills, b.w.kills)
	}
}

func TestTheSkyAtEverySize(t *testing.T) {
	colour(t, ui.DefaultTheme, true)
	s := New(8)
	advance(s, 3)
	a := s.w.sky()
	a.flyHuey(s.w, -1)
	a.weather(s.w, wxRain, 30)
	for step := 0; step < 30; step++ {
		s.Step(0.29)
		if step == 10 {
			a.shootStar(s.w)
		}
		if step == 20 {
			a.weather(s.w, wxFog, 30)
		}
		for _, sz := range sizes {
			checkSize(t, s.Render(sz[0], sz[1]), sz[0], sz[1], "air")
		}
	}
}

// TestDumpAir writes the sky's events as ANSI frames, as TestDump does: a Huey's pass, rain,
// the bank of weather fog and a shooting star, at three sizes.
func TestDumpAir(t *testing.T) {
	dir := os.Getenv("TD_SCENE_DUMP")
	if *dumpDir != "" {
		dir = *dumpDir
	}
	if dir == "" {
		t.Skip("set TD_SCENE_DUMP or -scenedump to write frames")
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	themes := strings.Split(envOr("TD_SCENE_THEMES", "default,paper"), ",")
	for _, theme := range themes {
		name, dark := theme, true
		if theme == "default" {
			name = ui.DefaultTheme
		}
		if th, ok := ui.LookupTheme(name); ok && th.Full() {
			dark = th.Dark
		}
		colour(t, name, dark)
		for _, sz := range [][2]int{{26, 14}, {40, 30}, {60, 44}} {
			write := func(set string, i int, rows []string) {
				p := filepath.Join(dir, fmt.Sprintf("%s-air-%s-%dx%d-%02d.ans", theme, set, sz[0], sz[1], i))
				if err := os.WriteFile(p, []byte(strings.Join(rows, "\n")+"\n"), 0o644); err != nil {
					t.Fatal(err)
				}
			}
			// A pass over the wall in a wave: 14 frames across the crossing.
			s := New(3)
			advance(s, 12)
			a := s.w.sky()
			a.flyHuey(s.w, 1)
			for i := 0; i < 14; i++ {
				s.Step(a.hueyDur / 14)
				write("huey", i, s.Render(sz[0], sz[1]))
			}
			// Rain over the quiet watch.
			s = New(4)
			s.SetMode(ModeQuiet)
			advance(s, 10)
			a = s.w.sky()
			a.weather(s.w, wxRain, 30)
			advance(s, 6)
			for i := 0; i < 4; i++ {
				s.Step(0.15)
				write("rain", i, s.Render(sz[0], sz[1]))
			}
			// The bank of weather fog over the wall.
			s = New(6)
			advance(s, 10)
			a = s.w.sky()
			a.weather(s.w, wxFog, 30)
			for i := 0; i < 4; i++ {
				advance(s, 2.5)
				write("fog", i, s.Render(sz[0], sz[1]))
			}
			// A shooting star.
			s = New(7)
			s.SetMode(ModeCamp)
			advance(s, 8)
			a = s.w.sky()
			a.shootStar(s.w)
			for i := 0; i < 4; i++ {
				s.Step(0.08)
				write("star", i, s.Render(sz[0], sz[1]))
			}
		}
	}
}

func BenchmarkRenderHueyInRain40x30(b *testing.B) {
	colour(b, ui.DefaultTheme, true)
	s := New(11)
	advance(s, 12)
	a := s.w.sky()
	a.weather(s.w, wxRain, 40)
	advance(s, 5)
	a.flyHuey(s.w, 1)
	s.Step(3.5)
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		s.Render(40, 30)
	}
}
