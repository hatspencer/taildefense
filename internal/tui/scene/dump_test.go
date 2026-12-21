package scene

import (
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"taildefense/internal/ui"
)

// dumpDir is where TestDump writes frames: TD_SCENE_DUMP, or -scenedump after -args when the
// environment does not reach the test (./build.sh go test ... -args -scenedump DIR).
var dumpDir = flag.String("scenedump", "", "write scene frames as ANSI text files to this directory")

// TestDump writes frames of the scene as raw ANSI text, a file a frame, for
// tools/termshot.py to turn into pictures. It does nothing unless asked.
//
// Sets: fight (a firefight, 0.1 s apart), fall (a kill and the body after it), long (40 s,
// 3.5 s apart), sizes, flare, quiet and
// the change from the wall to the quiet, each in the default theme and in paper and ember.
func TestDump(t *testing.T) {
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
	themes := strings.Split(envOr("TD_SCENE_THEMES", "default,paper,ember"), ",")
	for _, theme := range themes {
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

		// A firefight: the first moment rounds are in the air after twenty seconds.
		s := New(1)
		advance(s, 20)
		for len(s.w.tracers) == 0 {
			s.Step(tick)
		}
		for i := 0; i < 12; i++ {
			write("fight", i, s.Render(40, 30))
			s.Step(0.1)
		}
		for i, sz := range [][2]int{{24, 12}, {26, 14}, {40, 30}, {60, 44}, {64, 50}} {
			write(fmt.Sprintf("size%dx%d", sz[0], sz[1]), i, s.Render(sz[0], sz[1]))
		}

		// A fall: the dead going down, from the tick of the kill, and the smear after.
		s = New(6)
		advance(s, 20)
		for k := s.w.kills; s.w.kills == k; {
			s.Step(tick)
		}
		for i, at := range []float64{0, 0.07, 0.07, 0.07, 0.07, 0.2, 0.6, 1, 1.5, 2, 2} {
			s.Step(at)
			write("fall", i, s.Render(40, 30))
		}

		// Forty seconds of the wall.
		s = New(2)
		for i := 0; i < 12; i++ {
			advance(s, 3.5)
			write("long", i, s.Render(40, 30))
		}

		// A flare over a wave.
		s = New(3)
		advance(s, 24)
		s.Flare()
		for i, at := range []float64{0.2, 0.3, 0.3, 0.2, 0.3, 0.5, 0.7, 0.8, 1} {
			s.Step(at)
			write("flare", i, s.Render(40, 30))
		}

		// Fire calls: a snap burst.
		s = New(4)
		advance(s, 15)
		s.Fire()
		s.Fire()
		s.Fire()
		for i := 0; i < 8; i++ {
			s.Step(0.07)
			write("snap", i, s.Render(40, 30))
		}

		// The quiet watch, and the change to it from a fight.
		s = New(5)
		advance(s, 22)
		s.SetMode(ModeQuiet)
		for i := 0; i < 8; i++ {
			write("toquiet", i, s.Render(40, 30))
			s.Step(0.1)
		}
		for i := 0; i < 8; i++ {
			advance(s, 2.5)
			write("quiet", i, s.Render(40, 30))
		}
	}
}

func envOr(k, def string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return def
}
