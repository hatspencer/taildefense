package scene

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"taildefense/internal/ui"
)

func radioOf(s *Scene) (*radio, *slot) {
	for _, sl := range s.w.slots {
		if r, ok := sl.a.(*radio); ok {
			return r, sl
		}
	}
	return nil, nil
}

// The radio's frames are exactly the size asked at every size, through a Ping, its answers
// and a crossfade each way.
func TestRadioSizes(t *testing.T) {
	colour(t, ui.DefaultTheme, true)
	s := New(13)
	s.SetMode(ModeRadio)
	for step := 0; step < 80; step++ {
		s.Step(0.23)
		switch step {
		case 3, 30, 31:
			s.Ping()
		case 45:
			s.SetMode(ModeWall)
		case 48:
			s.SetMode(ModeRadio)
			s.Ping()
		}
		for _, sz := range sizes {
			checkSize(t, s.Render(sz[0], sz[1]), sz[0], sz[1], "radio")
		}
	}
}

// A Ping in the radio's mode is answered once or twice, the answers arrive and are gone; one
// on the wall is not answered and takes nothing from the world's numbers.
func TestRadioPingIsAnswered(t *testing.T) {
	s := New(3)
	s.SetMode(ModeRadio)
	advance(s, 2)
	a, sl := radioOf(s)
	if a == nil || sl.on != 1 {
		t.Fatal("no radio up in ModeRadio")
	}
	if c := s.Caption(); c == "" || len(c) > 24 {
		t.Fatalf("caption %q", c)
	}
	s.Ping()
	s.Step(tick)
	if n := len(a.answers); n < 1 || n > 2 {
		t.Fatalf("%d answers to a ping", n)
	}
	advance(s, 6)
	if len(a.answers) != 0 || !a.idle(s.w) {
		t.Fatalf("%d answers left six seconds after", len(a.answers))
	}

	w1, w2 := New(4), New(4)
	advance(w1, 3)
	advance(w2, 3)
	w1.Ping()
	advance(w1, 3)
	advance(w2, 3)
	if r, _ := radioOf(w1); len(r.answers) != 0 || w1.w.rng != w2.w.rng {
		t.Fatal("a ping on the wall woke the radio")
	}
}

// Changing to the radio and back crossfades: the weights move both ways and the radio goes
// idle once it is gone.
func TestRadioCrossfades(t *testing.T) {
	colour(t, ui.DefaultTheme, true)
	s := New(8)
	advance(s, 10)
	s.SetMode(ModeRadio)
	s.Step(0.2)
	_, sl := radioOf(s)
	if !(sl.on > 0 && sl.on < 1) {
		t.Fatalf("radio weight %.2f 0.2 s into the change", sl.on)
	}
	s.Ping()
	s.Step(0.3)
	s.Render(40, 30)
	s.SetMode(ModeWall)
	s.Step(0.2)
	s.Render(40, 30)
	s.Render(24, 12)
	advance(s, 8)
	if r, _ := radioOf(s); sl.on != 0 || !r.idle(s.w) {
		t.Fatalf("radio weight %.2f, idle %v after leaving", sl.on, r.idle(s.w))
	}
	if s.Caption() == "the radio mast" {
		t.Fatal("the radio's caption on the wall")
	}
}

func TestRadioIsDeterministic(t *testing.T) {
	colour(t, ui.DefaultTheme, true)
	run := func() string {
		s := New(21)
		s.SetMode(ModeRadio)
		var b strings.Builder
		for i := 0; i < 60; i++ {
			if i%17 == 4 {
				s.Ping()
			}
			s.Step([]float64{0.05, 0.13, 0.031}[i%3])
			b.WriteString(frames(s))
		}
		return b.String()
	}
	if run() != run() {
		t.Fatal("two radios from one seed drew different frames")
	}
}

// TestDumpRadio writes the radio's frames for tools/termshot.py, as TestDump does: the calm
// rhythm, a Ping and its answers, at three sizes. It does nothing unless asked.
func TestDumpRadio(t *testing.T) {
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
		write := func(set string, i int, rows []string) {
			p := filepath.Join(dir, fmt.Sprintf("%s-%s-%02d.ans", theme, set, i))
			if err := os.WriteFile(p, []byte(strings.Join(rows, "\n")+"\n"), 0o644); err != nil {
				t.Fatal(err)
			}
		}
		for _, sz := range [][2]int{{26, 14}, {40, 30}, {60, 44}} {
			tag := fmt.Sprintf("radio%dx%d", sz[0], sz[1])
			s := New(6)
			s.SetMode(ModeRadio)
			advance(s, 6)
			// The calm rhythm, 0.4 s apart.
			for i := 0; i < 6; i++ {
				write(tag+"-idle", i, s.Render(sz[0], sz[1]))
				s.Step(0.4)
			}
			// A Ping and its answers.
			s.Ping()
			for i := 0; i < 10; i++ {
				s.Step(0.35)
				write(tag+"-ping", i, s.Render(sz[0], sz[1]))
			}
		}
	}
}
