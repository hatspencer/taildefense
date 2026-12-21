package scene

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"taildefense/internal/ui"
)

func campScene(seed uint64, secs float64) *Scene {
	s := New(seed)
	s.SetMode(ModeCamp)
	advance(s, secs)
	return s
}

func TestCampIsExactlyTheSizeAsked(t *testing.T) {
	colour(t, ui.DefaultTheme, true)
	s := campScene(21, 30)
	for _, sz := range sizes {
		checkSize(t, s.Render(sz[0], sz[1]), sz[0], sz[1], "camp")
	}
	// Through a feeding, a head turn and the sparks, at the small sizes too.
	for i := 0; i < 80; i++ {
		s.Step(0.37)
		for _, sz := range [][2]int{{3, 2}, {10, 4}, {24, 12}, {26, 14}, {33, 21}, {40, 30}, {64, 50}} {
			checkSize(t, s.Render(sz[0], sz[1]), sz[0], sz[1], "camp")
		}
	}
}

func TestCampIsTheSameForTheSameCalls(t *testing.T) {
	colour(t, ui.DefaultTheme, true)
	a, b := campScene(9, 0), campScene(9, 0)
	for i := 0; i < 40; i++ {
		a.Step(0.9)
		for j := 0; j < 9; j++ {
			b.Step(0.1)
		}
		if fa, fb := strings.Join(a.Render(40, 30), "\n"), strings.Join(b.Render(40, 30), "\n"); fa != fb {
			t.Fatalf("frame %d differs between two slicings of the same time", i)
		}
	}
	if a.Caption() != "camp by the wall" {
		t.Fatalf("caption %q", a.Caption())
	}
}

func TestCampCrossfadesWithTheWall(t *testing.T) {
	colour(t, ui.DefaultTheme, true)
	s := New(3)
	advance(s, 20)
	for round := 0; round < 3; round++ {
		s.SetMode(ModeCamp)
		for i := 0; i < 12; i++ {
			s.Step(0.07)
			checkSize(t, s.Render(40, 30), 40, 30, "to camp")
		}
		advance(s, 6)
		s.SetMode(ModeWall)
		for i := 0; i < 12; i++ {
			s.Step(0.07)
			checkSize(t, s.Render(26, 14), 26, 14, "to wall")
		}
		advance(s, 4)
	}
	if got := s.Caption(); strings.HasPrefix(got, "camp") {
		t.Fatalf("caption still %q on the wall", got)
	}
	var c *slot
	for _, sl := range s.w.slots {
		if _, ok := sl.a.(*camp); ok {
			c = sl
		}
	}
	if c == nil || c.on != 0 {
		t.Fatalf("camp slot %+v after leaving", c)
	}
}

// TestDumpCamp writes the camp's frames for tools/termshot.py, like TestDump: flicker
// (12 frames 0.15 s apart), long (30 s, 2.5 s apart) and the change from the wall, at
// 26x14, 40x30 and 60x44.
func TestDumpCamp(t *testing.T) {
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
	for _, theme := range strings.Split(envOr("TD_SCENE_THEMES", "default,paper"), ",") {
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
				p := filepath.Join(dir, fmt.Sprintf("camp-%s-%dx%d-%s-%02d.ans", theme, sz[0], sz[1], set, i))
				if err := os.WriteFile(p, []byte(strings.Join(rows, "\n")+"\n"), 0o644); err != nil {
					t.Fatal(err)
				}
			}
			s := campScene(7, 12)
			for i := 0; i < 12; i++ {
				write("flicker", i, s.Render(sz[0], sz[1]))
				s.Step(0.15)
			}
			s = campScene(7, 2)
			for i := 0; i < 12; i++ {
				write("long", i, s.Render(sz[0], sz[1]))
				advance(s, 2.5)
			}
			s = campScene(7, 6)
			for _, sl := range s.w.slots {
				if c, ok := sl.a.(*camp); ok {
					c.feedT = s.w.t
					c.lookT = s.w.t + 1.6
				}
			}
			for i := 0; i < 12; i++ {
				write("feed", i, s.Render(sz[0], sz[1]))
				s.Step(0.25)
			}
			s = New(5)
			advance(s, 22)
			s.SetMode(ModeCamp)
			for i := 0; i < 8; i++ {
				write("tocamp", i, s.Render(sz[0], sz[1]))
				s.Step(0.1)
			}
		}
	}
}

func BenchmarkRenderCamp40x30(b *testing.B) {
	colour(b, ui.DefaultTheme, true)
	s := campScene(11, 30)
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		s.Render(40, 30)
	}
}
