package playtest

import (
	"testing"

	"taildefense/internal/game"
	"taildefense/internal/netplay"
)

// The kit sets its heavies down only where and when the wave's own creeps come in: a survivor
// beyond the fronts' box gets none, nor does Worldsplitter's ground cracked there, and once the
// wave's queue has run out none comes at all. TD_SOAK_ONE=237568086694280,0,6,22,2748984
// stalled on two abominations cracked out of the ground at the map's far edge four minutes
// into wave 22, which walked for minutes and held the wave past Play's clock.
func TestTheKitSetsHeaviesDownOnlyAsAWaveWould(t *testing.T) {
	s := New(34, game.DiffNormal, 1)
	s.Hold = true
	if err := s.Arm(7); err != nil {
		t.Fatal(err)
	}
	w := s.W
	p := w.Players[0]
	step := func() {
		t.Helper()
		if w.Phase == game.PhaseBuild {
			_ = s.Do(0, netplay.Cmd{Op: netplay.OpReady, A: 1})
		}
		if err := s.Step(); err != nil {
			t.Fatal(err)
		}
	}
	// open reports whether x, y and the ground round it, out to as far from a survivor as a
	// heavy is set down, can be stood on and pass ok.
	open := func(x, y float32, ok func(x, y float32) bool) bool {
		for _, d := range [][2]float32{{0, 0}, {-1, 0}, {1, 0}, {0, -1}, {0, 1}, {-heavyTo, 0}, {heavyTo, 0}, {0, -heavyTo}, {0, heavyTo}} {
			if X, Y := x+d[0], y+d[1]; !game.CanStand(w, X, Y) || !ok(X, Y) {
				return false
			}
		}
		return true
	}
	// Far out: open ground outside the fronts' box.
	fx, fy := float32(-1), float32(-1)
	for y := 2; y < w.H-2 && fx < 0; y++ {
		for x := 2; x < w.W-2; x++ {
			if X, Y := float32(x)+.5, float32(y)+.5; open(X, Y, func(x, y float32) bool { return !w.WaveGround(x, y) }) {
				fx, fy = X, Y
				break
			}
		}
	}
	// Near: open ground a wave's creep could come in on, a way out from the generator.
	cx, cy := float32(-1), float32(-1)
	for r := float32(12); r < 80 && cx < 0; r++ {
		if X, Y := w.CoreX+r, w.CoreY+.5; open(X, Y, w.WaveGround) {
			cx, cy = X, Y
		}
	}
	if fx < 0 || cx < 0 {
		t.Fatalf("no open ground outside the fronts' box (%v, %v) or east of the generator (%v, %v)", fx, fy, cx, cy)
	}
	// Each tick the survivor stands at x, y on Worldsplitter's cracked ground.
	at := func(x, y float32) {
		p.X, p.Y = x, y
		w.Effects = append(w.Effects, game.Effect{Kind: game.EffFissure, X0: x, Y0: y, X: x, Y: y, R: 3, Left: 1, Total: 1})
		step()
	}

	for w.Phase != game.PhaseWave {
		step()
	}
	// Wave 1, all the while its queue comes in: far out, nothing.
	for w.Phase == game.PhaseWave && w.QueueHead < len(w.Queue) {
		at(fx, fy)
		if len(s.planted) > 0 {
			t.Fatalf("wave time %.1f: a heavy set down by a survivor at %.0f,%.0f, outside the fronts' box", w.WaveTime, fx, fy)
		}
	}

	// Wave 2: by the generator, heavies while the queue comes in, and none after it. The
	// survivor ends wave 1 from the generator first: on some maps more than ten of it wait
	// there, and with nobody to fight them the wave never ends.
	for i := 0; w.Phase == game.PhaseWave; i++ {
		if i > 6*60*game.TickRate {
			t.Fatalf("wave 1 never ended: %d of it left", w.CreepsLeft)
		}
		p.X, p.Y = cx, cy
		step()
	}
	for w.Phase != game.PhaseWave {
		step()
	}
	planted := 0
	for w.Phase == game.PhaseWave && w.QueueHead < len(w.Queue) {
		at(cx, cy)
		planted = max(planted, len(s.planted))
	}
	if planted == 0 {
		t.Fatalf("no heavy set down by a survivor at %.0f,%.0f while the wave came in", cx, cy)
	}
	seen := map[uint16]bool{}
	for id := range s.planted {
		seen[id] = true
	}
	for i := 0; i < 20*game.TickRate && w.Phase == game.PhaseWave; i++ {
		at(cx, cy)
		for id := range s.planted {
			if !seen[id] {
				t.Fatalf("wave time %.1f: a heavy set down after the wave's queue ran out", w.WaveTime)
			}
		}
	}
}
