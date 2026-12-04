package game

import (
	"math"
	"strings"
	"testing"
)

// A side is named once, and a side whose name is part of another's (east after southeast)
// is still named: the notice and the forecast say every side a wave comes from.
func TestEverySideOfAWaveIsNamed(t *testing.T) {
	var names []string
	for _, n := range []string{"southeast", "east", "southeast", "northwest", "west", "north"} {
		names = nameFront(names, n)
	}
	if got := strings.Join(names, ","); got != "southeast,east,northwest,west,north" {
		t.Fatalf("named %s", got)
	}
}

// Spawns due at the same moment come out of the sort in the order they were queued.
func TestSpawnsDueAtOnceKeepTheirOrder(t *testing.T) {
	q := make([]Spawn, 0, 200)
	for i := 0; i < 200; i++ {
		q = append(q, Spawn{At: float32(i % 3), X: float32(i)})
	}
	sortSpawns(q)
	for i := 1; i < len(q); i++ {
		if q[i].At == q[i-1].At && q[i].X < q[i-1].X {
			t.Fatalf("spawn %v came out after %v, due at the same moment", q[i-1].X, q[i].X)
		}
	}
}

// The map grew to 640 by 400, but the waves still come in on a box the size it was, so a wave
// walks about as far as it did at 480 by 300 (about 241 tiles on average from where it came in).
func TestWavesWalkAsFarAsTheyDid(t *testing.T) {
	sum, n := float32(0), 0
	for seed := uint64(1); seed <= 10; seed++ {
		w := New(seed)
		for _, p := range w.edgePts {
			if dx, dy := absf(p[0]-w.CoreX), absf(p[1]-w.CoreY); dx > frontW/2 || dy > frontH/2 {
				t.Fatalf("seed %d: a wave comes in at %.0f,%.0f, outside its box", seed, p[0], p[1])
			}
			sum += float32(w.flow.dist[int(p[1])*w.W+int(p[0])]) / 10
			n++
		}
	}
	if avg := sum / float32(n); avg < 215 || avg > 270 {
		t.Errorf("a wave walks %.0f tiles on average to the generator", avg)
	}
}

// A creep of the waves due where a survivor stands comes in further out, out of their sight.
func TestAWaveComesInOutOfSight(t *testing.T) {
	w := New(3)
	p, _ := w.Join("ana", "ana@example")
	sp := w.edgePts[0]
	if x, y := w.unseenIn(sp[0], sp[1]); x != sp[0] || y != sp[1] {
		t.Fatalf("with nobody near, the creep came in at %.0f,%.0f, not %.0f,%.0f", x, y, sp[0], sp[1])
	}
	p.X, p.Y = sp[0]+3, sp[1]
	x, y := w.unseenIn(sp[0], sp[1])
	if dx, dy := x-p.X, y-p.Y; dx*dx+dy*dy < wanderAway*wanderAway {
		t.Fatalf("the creep came in at %.0f,%.0f, %.0f tiles from the survivor", x, y, math.Hypot(float64(dx), float64(dy)))
	}
	if !w.reachable(x, y) {
		t.Fatalf("the creep came in at %.0f,%.0f, with no way in", x, y)
	}
	if d0, d1 := math.Hypot(float64(sp[0]-w.CoreX), float64(sp[1]-w.CoreY)), math.Hypot(float64(x-w.CoreX), float64(y-w.CoreY)); d1 <= d0 {
		t.Fatalf("the creep came in nearer the generator, %.0f tiles where it was due at %.0f", d1, d0)
	}
}

func TestWavesComeFromDifferentSides(t *testing.T) {
	w := New(3)
	w.Join("ana", "ana@example")
	if len(w.edgePts) < 20 {
		t.Fatalf("only %d places along the edge", len(w.edgePts))
	}
	sides := map[string]bool{}
	last := ""
	for wave := 1; wave <= 12; wave++ {
		q := w.plan(wave, 1)
		said := w.frontsSaid()
		if said == "" || said == last && wave < 4 {
			t.Fatalf("wave %d from %q after %q", wave, said, last)
		}
		last = said
		for _, n := range w.frontNames {
			sides[n] = true
		}
		if wave < 4 {
			// One side: every creep comes in within a quarter turn of the others.
			b := w.bearing(q[0].X, q[0].Y)
			for _, s := range q {
				if angleOff(w.bearing(s.X, s.Y), b) > math.Pi/2 {
					t.Fatalf("wave %d is spread all round: %q", wave, said)
				}
			}
		}
	}
	if len(sides) < 4 {
		t.Fatalf("twelve waves came from only %v", sides)
	}
	w.startWave()
	if n := w.Notes[len(w.Notes)-1].Text; !strings.Contains(n, "incoming from the ") {
		t.Fatalf("the wave's notice doesn't say where: %q", n)
	}
	for _, d := range []Difficulty{DiffHard, DiffBrutal} {
		w := NewGame(3, d)
		w.Join("ana", "ana@example")
		w.startWave()
		if n := w.Notes[len(w.Notes)-1].Text; strings.Contains(n, " from ") {
			t.Fatalf("on %s the wave's notice says where: %q", d, n)
		}
	}
}
