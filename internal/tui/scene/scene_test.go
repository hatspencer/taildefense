package scene

import (
	"math"
	"strings"
	"testing"

	"github.com/charmbracelet/x/ansi"

	"taildefense/internal/ui"
)

// colour turns colour on, in truecolor against a dark or light background, with a theme, for
// the length of a test.
func colour(t testing.TB, theme string, dark bool) {
	t.Helper()
	t.Setenv(ui.EnvForceColor, "1")
	t.Setenv(ui.EnvColorProfile, "truecolor")
	bg := "1"
	if !dark {
		bg = "0"
	}
	t.Setenv(ui.EnvDarkBackground, bg)
	t.Setenv("NO_COLOR", "")
	if err := ui.SetTheme(theme); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		t.Setenv(ui.EnvForceColor, "")
		_ = ui.SetTheme(ui.DefaultTheme)
	})
}

// advance steps a scene by secs in one-second calls: one Step catches up at most maxStep.
func advance(s *Scene, secs float64) {
	for ; secs > 0; secs-- {
		s.Step(min(secs, 1))
	}
}

func checkSize(t *testing.T, rows []string, w, h int, what string) {
	t.Helper()
	if len(rows) != max(h, 0) {
		t.Fatalf("%s %dx%d: %d rows", what, w, h, len(rows))
	}
	for i, r := range rows {
		if got := ansi.StringWidth(r); got != max(w, 0) {
			t.Fatalf("%s %dx%d: row %d is %d wide: %q", what, w, h, i, got, ansi.Strip(r))
		}
	}
}

var sizes = [][2]int{
	{0, 0}, {1, 1}, {2, 1}, {1, 3}, {3, 2}, {10, 4}, {11, 5}, {17, 9}, {24, 12}, {25, 13},
	{26, 14}, {33, 21}, {40, 30}, {41, 31}, {60, 44}, {64, 50}, {80, 60}, {120, 70},
}

func TestRenderIsExactlyTheSizeAsked(t *testing.T) {
	for _, on := range []bool{true, false} {
		if on {
			colour(t, ui.DefaultTheme, true)
		} else {
			t.Setenv("NO_COLOR", "1")
			ui.InitColor(false)
		}
		for _, m := range []Mode{ModeWall, ModeRadio, ModeCamp, ModeQuiet} {
			s := New(7)
			s.SetMode(m)
			s.Flare()
			for step := 0; step < 50; step++ {
				s.Step(0.37)
				if step%7 == 0 {
					s.Fire()
				}
				if step == 20 {
					s.Flare()
					s.Ping()
				}
				for _, sz := range sizes {
					checkSize(t, s.Render(sz[0], sz[1]), sz[0], sz[1], "mode")
				}
			}
		}
	}
	t.Setenv("NO_COLOR", "")
	ui.InitColor(false)
}

func TestNegativeSizesGiveNothingWrong(t *testing.T) {
	s := New(1)
	if rows := s.Render(-3, 2); len(rows) != 2 || rows[0] != "" {
		t.Fatalf("got %q", rows)
	}
	if rows := s.Render(5, -1); len(rows) != 0 {
		t.Fatalf("got %q", rows)
	}
}

// play runs a scripted session: steps of the given sizes, with the player's calls at fixed
// points.
func play(s *Scene, dts []float64) {
	for i, dt := range dts {
		switch i % 41 {
		case 5:
			s.Fire()
		case 6:
			s.Fire()
			s.Fire()
		case 17:
			s.Flare()
		case 23:
			s.Ping()
		case 30:
			s.SetMode(Mode(i / 41 % 4))
		}
		s.Step(dt)
	}
}

func frames(s *Scene) string {
	return strings.Join(s.Render(40, 30), "\n") + strings.Join(s.Render(26, 14), "\n") + s.Caption()
}

func TestTheSameCallsGiveTheSameFrames(t *testing.T) {
	colour(t, ui.DefaultTheme, true)
	dts := make([]float64, 600)
	for i := range dts {
		dts[i] = []float64{1.0 / 15, 0.05, 0.1, 0.013}[i%4]
	}
	a, b := New(42), New(42)
	play(a, dts)
	play(b, dts)
	if frames(a) != frames(b) {
		t.Fatal("two scenes from one seed and one script drew different frames")
	}
	if c := New(43); func() bool { play(c, dts); return frames(c) == frames(a) }() {
		t.Fatal("another seed drew the same frames")
	}
}

// The launcher slices time as its ticks fall: the picture must not depend on it.
func TestTimeSlicingDoesNotChangeThePicture(t *testing.T) {
	colour(t, ui.DefaultTheme, true)
	a, b, c := New(9), New(9), New(9)
	for i := 0; i < 400; i++ {
		a.Step(0.1)
		b.Step(0.05)
		b.Step(0.05)
		for j := 0; j < 4; j++ {
			c.Step(0.025)
		}
		if i == 100 {
			for _, s := range []*Scene{a, b, c} {
				s.Fire()
				s.Flare()
			}
		}
		if i%50 == 0 {
			fa := frames(a)
			if fa != frames(b) || fa != frames(c) {
				t.Fatalf("at %.1f s the frames differ by how time was sliced", float64(i)/10)
			}
		}
	}
}

func TestRenderChangesNothing(t *testing.T) {
	colour(t, ui.DefaultTheme, true)
	s := New(3)
	advance(s, 25)
	s.Fire()
	s.Flare()
	s.Step(0.9)
	first := strings.Join(s.Render(40, 30), "\n")
	for _, sz := range sizes {
		s.Render(sz[0], sz[1])
	}
	if strings.Join(s.Render(40, 30), "\n") != first {
		t.Fatal("rendering changed the scene")
	}
	twin := New(3)
	advance(twin, 25)
	twin.Fire()
	twin.Flare()
	twin.Step(0.9)
	if strings.Join(twin.Render(40, 30), "\n") != first {
		t.Fatal("a scene that was rendered at many sizes drew another frame than one that was not")
	}
}

// The wall holds waves: over a few minutes the dead come in waves with gaps between and are
// shot. The caption names the picture and counts nothing, so it is never taken for a game's.
func TestTheWallHoldsWaves(t *testing.T) {
	s := New(5)
	sawWave, sawGap, shots := false, false, 0
	wv := s.w.slots[0].a.(*waves)
	for i := 0; i < 32*180; i++ {
		s.Step(tick)
		if c := s.Caption(); c != "the wall at night" {
			t.Fatalf("caption %q", c)
		}
		if wv.inWave {
			sawWave = true
		} else if wv.wave > 0 {
			sawGap = true
		}
		shots += len(s.w.tracers)
	}
	if !sawWave || !sawGap || s.w.kills < 15 || shots == 0 {
		t.Fatalf("after three minutes: wave %v, gap %v, %d down, %d tracer ticks", sawWave, sawGap, s.w.kills, shots)
	}
	for _, c := range s.w.creeps {
		if c.d < 0 {
			t.Fatalf("a creep is through the wall at %.2f", c.d)
		}
	}
	if len(s.w.parts) > 400 {
		t.Fatalf("%d particles", len(s.w.parts))
	}
}

func TestQuietHasNoDead(t *testing.T) {
	s := New(5)
	advance(s, 30)
	s.SetMode(ModeQuiet)
	s.Step(1)
	if len(s.w.creeps) != 0 {
		t.Fatalf("%d creeps a second into the quiet", len(s.w.creeps))
	}
	if s.Caption() == "" {
		t.Fatal("no caption")
	}
	s.SetMode(ModeWall)
	advance(s, 60)
	if s.w.kills == 0 {
		t.Fatal("the waves did not come back")
	}
}

func TestFireQueuesAShortBurst(t *testing.T) {
	s := New(2)
	for i := 0; i < 20; i++ {
		s.Fire()
	}
	if s.w.tur.queued != maxQueued {
		t.Fatalf("%d queued", s.w.tur.queued)
	}
	s.Step(1)
	if s.w.tur.queued != 0 {
		t.Fatalf("%d still queued after a second", s.w.tur.queued)
	}
	for i := 0; i < 10; i++ {
		s.Flare()
	}
	if len(s.w.flares) != maxFlares {
		t.Fatalf("%d flares", len(s.w.flares))
	}
}

func BenchmarkRender40x30(b *testing.B) {
	colour(b, ui.DefaultTheme, true)
	s := New(11)
	advance(s, 40)
	for len(s.w.tracers) == 0 {
		s.Step(tick)
	}
	s.Flare()
	s.Step(1)
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		s.Render(40, 30)
	}
}

func BenchmarkStep(b *testing.B) {
	s := New(11)
	for i := 0; i < b.N; i++ {
		s.Step(1.0 / 15)
	}
}

// The base is the same size in pixels on every pane tall enough for it, anchored to the
// bottom: a bigger pane shows more world around it, not a bigger wall.
func TestTheBaseIsAFixedSizeAtTheBottom(t *testing.T) {
	ref := layout(40, 60)
	for _, sz := range sizes {
		if sz[0] < 24 || sz[1] < 12 {
			continue
		}
		v := layout(sz[0], 2*sz[1])
		if wall := v.ground - v.wallTop; wall < 5 || wall > 14 {
			t.Fatalf("%dx%d: the wall is %d pixels high", sz[0], sz[1], wall)
		}
		// A tall pane gets a deeper foreground, an eighth of what it has over 80 pixels.
		if band := v.h - v.ground; band < 4 || band > 10+max(0, v.h-80)/8 {
			t.Fatalf("%dx%d: %d rows of ground under the field", sz[0], sz[1], band)
		}
		if v.horizon >= v.ground || v.lampX >= v.w || v.poolX+v.poolR <= v.x0 {
			t.Fatalf("%dx%d: horizon %d ground %d lamp %d pool %.1f", sz[0], sz[1], v.horizon, v.ground, v.lampX, v.poolX)
		}
		// What grows with the width is the broken end of the wall on the left, not the base.
		if v.big && sz[1] >= 30 && (v.wallX-v.tx != ref.wallX-ref.tx || v.half != ref.half ||
			v.ground-v.wallTop != ref.ground-ref.wallTop || v.barrel < ref.barrel) {
			t.Fatalf("%dx%d: wall face %d from the turret, %d high, barrel %.0f; at 40x30 %d, %d, %.0f", sz[0], sz[1],
				v.wallX-v.tx, v.ground-v.wallTop, v.barrel, ref.wallX-ref.tx, ref.ground-ref.wallTop, ref.barrel)
		}
	}
	if ref.barrel < 8 || 2*ref.half+1 < 14 {
		t.Fatalf("at 40x30 the turret is %d wide with a barrel of %.0f", 2*ref.half+1, ref.barrel)
	}
}

// frame composes one frame of a scene at w by h pixels, for a test that looks at pixels.
func frame(s *Scene, w, h int) (*canvas, view) {
	inkCache.Lock()
	k, _ := inkLocked()
	inkCache.Unlock()
	v := layout(w, h)
	c := newCanvas(w, h, k)
	draw(c, &v, s.w)
	c.compose()
	return c, v
}

// The ground runs down to the bottom rows under the base and the pool, sinking into the
// background there rather than ending in an edge above them.
func TestTheGroundReachesTheBottom(t *testing.T) {
	colour(t, ui.DefaultTheme, true)
	s := New(4)
	advance(s, 6)
	for _, sz := range [][2]int{{40, 60}, {60, 92}, {30, 48}} {
		c, v := frame(s, sz[0], sz[1])
		for _, y := range []int{v.h - 3, v.h - 2} {
			n := 0
			for x := 0; x < int(v.poolX+v.poolR); x++ {
				if c.set[y*c.w+x] {
					n++
				}
			}
			if n < int(v.poolX+v.poolR)/6 {
				t.Fatalf("%dx%d: %d pixels of ground on row %d of %d", sz[0], sz[1], n, y, v.h)
			}
		}
	}
}

// On a dark terminal the picture has no edge: nothing is drawn on the pane's outer rows and
// columns, and the sky over the field is the terminal's own (no glow behind the stars).
func TestADarkPictureHasNoRim(t *testing.T) {
	for _, theme := range []string{ui.DefaultTheme, "ember"} {
		colour(t, theme, true)
		s := New(9)
		advance(s, 10)
		for _, sz := range [][2]int{{30, 48}, {40, 60}, {60, 92}, {80, 116}} {
			c, v := frame(s, sz[0], sz[1])
			for y := 0; y < c.h; y++ {
				for x := 0; x < c.w; x++ {
					rim := x == 0 || x == c.w-1 || y == 0 || y == c.h-1
					if rim && c.set[y*c.w+x] {
						t.Fatalf("%s %dx%d: a pixel on the rim at %d,%d", theme, sz[0], sz[1], x, y)
					}
				}
			}
			// The sky over the field, above the turret's antenna: of each row nearly all is
			// left to the terminal, between the stars and the moon.
			mx, my, r := v.moon()
			for y := 1; y < v.wallTop-14; y++ {
				n := 0
				for x := v.wallX; x < c.w; x++ {
					if c.set[y*c.w+x] && math.Hypot(float64(x)-mx, float64(y)-my) > r+1 {
						n++
					}
				}
				if n > (c.w-v.wallX)/4 {
					t.Fatalf("%s %dx%d: %d of %d pixels drawn on sky row %d", theme, sz[0], sz[1], n, c.w, y)
				}
			}
		}
	}
}

// The dead go down and stay down a while: a kill leaves a body that lies, fades and is gone
// after bodyGone, and a long fight keeps only the last few.
func TestTheDeadLeaveBodiesThatFade(t *testing.T) {
	s := New(5)
	for s.w.kills == 0 {
		s.Step(tick)
	}
	if len(s.w.bodies) != 1 || s.w.bodies[0].t0 != s.w.t {
		t.Fatalf("%d bodies at the first kill", len(s.w.bodies))
	}
	first := s.w.bodies[0].t0
	advance(s, bodyGone+0.5)
	for _, b := range s.w.bodies {
		if b.t0 == first {
			t.Fatal("the first body is still there after bodyGone")
		}
	}
	advance(s, 120)
	if len(s.w.bodies) > maxBodies {
		t.Fatalf("%d bodies", len(s.w.bodies))
	}
}

// Spent brass comes down on the wall's top and lies there; it does not fall through it.
func TestCasingsLieOnTheWall(t *testing.T) {
	s := New(2)
	s.Fire()
	s.Step(0.9)
	seen, still := 0, 0
	for _, p := range s.w.parts {
		if p.kind != pCasing {
			continue
		}
		seen++
		if p.still {
			still++
		}
		if p.y < casingFloor-1e-9 {
			t.Fatalf("a casing at %.2f, under the wall's top %.1f", p.y, casingFloor)
		}
	}
	if seen == 0 || still == 0 {
		t.Fatalf("%d casings, %d at rest, after a shot", seen, still)
	}
}

// A light terminal gets a dusk: the land out on the field is drawn in colour, not left as a
// hole the colour of the paper, and nothing in the picture is near black.
func TestALightTerminalGetsADusk(t *testing.T) {
	colour(t, "paper", false)
	s := New(4)
	advance(s, 8)
	inkCache.Lock()
	k, _ := inkLocked()
	inkCache.Unlock()
	if k.dark {
		t.Fatal("paper is not light")
	}
	c, v := frame(s, 40, 60)
	for y := v.ground; y < v.ground+2; y++ {
		for x := v.wallX; x < v.wallX+(v.w-v.wallX)/2; x++ {
			i := y*c.w + x
			if !c.set[i] {
				t.Fatalf("the ground at %d,%d is empty on paper", x, y)
			}
			if unpack(c.out[i]).luminance() < 0.01 {
				t.Fatalf("the ground at %d,%d is black on paper", x, y)
			}
		}
	}
}
