package game

import (
	"errors"
	"testing"
)

// field paints an n by n square of grass clear of structures and wrecks, away from the base,
// and puts p in its middle; it returns the square's top-left tile. The world's stretches of
// land are worked out again.
func field(t *testing.T, w *World, p *Player, n int) (int, int) {
	t.Helper()
	clear := func(x0, y0 int) bool {
		for y := y0; y < y0+n; y++ {
			for x := x0; x < x0+n; x++ {
				if x < 1 || y < 1 || x >= w.W-1 || y >= w.H-1 || w.StructKindAt(x, y) != SNone || w.wreckAt(float32(x)+.5, float32(y)+.5) {
					return false
				}
			}
		}
		return true
	}
	for d := 30; d < 200; d += 7 {
		for _, o := range [][2]int{{d, 0}, {-d - n, 0}, {0, d}, {0, -d - n}} {
			x0, y0 := int(w.CoreX)+o[0], int(w.CoreY)+o[1]
			if !clear(x0, y0) {
				continue
			}
			for y := y0; y < y0+n; y++ {
				for x := x0; x < x0+n; x++ {
					w.Terrain[y*w.W+x] = TGrass
				}
			}
			w.reach = nil
			p.X, p.Y = float32(x0)+float32(n)/2, float32(y0)+float32(n)/2
			return x0, y0
		}
	}
	t.Fatal("no clear ground for the test")
	return 0, 0
}

func paint(w *World, x0, y0, x1, y1 int, k Tile) {
	for y := y0; y <= y1; y++ {
		for x := x0; x <= x1; x++ {
			w.Terrain[y*w.W+x] = k
		}
	}
	w.reach = nil
}

func TestTheMapSpotSnapsOntoGroundNearby(t *testing.T) {
	w := newBare(5)
	p, _ := w.Join("ana", "ana@example")
	x0, y0 := field(t, w, p, 30)
	// A lake 7 by 7 in the field's north-west, a wood beside it.
	paint(w, x0+2, y0+2, x0+8, y0+8, TWater)
	paint(w, x0+12, y0+2, x0+14, y0+4, TTree)

	// Open ground: the spot as it was clicked.
	if x, y, ok := w.MapSpot(float32(x0)+20.3, float32(y0)+20.6); !ok || x != float32(x0)+20.3 || y != float32(y0)+20.6 {
		t.Fatalf("open ground moved to %v, %v (%v)", x, y, ok)
	}
	// The lake's edge: the nearest tile on the shore.
	if x, y, ok := w.MapSpot(float32(x0)+8.5, float32(y0)+5.5); !ok || x != float32(x0)+9.5 || y != float32(y0)+5.5 {
		t.Fatalf("the lake's edge snapped to %v, %v (%v)", x, y, ok)
	}
	// Two tiles into it: still the shore, within MapSnap.
	if x, y, ok := w.MapSpot(float32(x0)+7.5, float32(y0)+5.5); !ok || x != float32(x0)+9.5 || y != float32(y0)+5.5 {
		t.Fatalf("two tiles in snapped to %v, %v (%v)", x, y, ok)
	}
	// The lake's middle is too far from any shore.
	if _, _, ok := w.MapSpot(float32(x0)+5.5, float32(y0)+5.5); ok {
		t.Fatal("the middle of a lake is somewhere to walk")
	}
	// The wood's middle: next to it.
	if x, y, ok := w.MapSpot(float32(x0)+13.5, float32(y0)+3.5); !ok || w.At(int(x), int(y)).Solid() {
		t.Fatalf("the wood snapped to %v, %v (%v)", x, y, ok)
	}
	// Off the map.
	for _, q := range [][2]float32{{-1, 5}, {5, -.1}, {float32(w.W), 5}, {5, float32(w.H) + 3}} {
		if _, _, ok := w.MapSpot(q[0], q[1]); ok {
			t.Fatalf("off the map at %v is somewhere to walk", q)
		}
	}
}

func TestAWalkOrderedOnTheMapGoesThereOrIsRefused(t *testing.T) {
	w := newBare(5)
	p, _ := w.Join("ana", "ana@example")
	x0, y0 := field(t, w, p, 30)
	// An island: a ring of water round a patch of grass in the field's south-east.
	paint(w, x0+18, y0+18, x0+28, y0+28, TWater)
	paint(w, x0+22, y0+22, x0+24, y0+24, TGrass)
	paint(w, x0+2, y0+2, x0+8, y0+8, TWater)

	w.MoveTo(p, p.X+3, p.Y, false)
	before := p.Order
	if err := w.WalkTo(p, float32(x0)+23.5, float32(y0)+23.5); !errors.Is(err, ErrNoWay) {
		t.Fatalf("to the island: %v", err)
	}
	if err := w.WalkTo(p, float32(x0)+5.5, float32(y0)+5.5); !errors.Is(err, ErrNoGround) {
		t.Fatalf("into the lake: %v", err)
	}
	if p.Order != before {
		t.Fatalf("a refused walk changed the order: %+v", p.Order)
	}

	// The lake's shore, clicked a tile out on the water: walks to the shore and stops there.
	if err := w.WalkTo(p, float32(x0)+8.5, float32(y0)+5.5); err != nil {
		t.Fatal(err)
	}
	if !run(w, TickRate*20, func() bool { return p.Order.Kind == OrderIdle }) {
		t.Fatalf("still walking at %.1f,%.1f", p.X, p.Y)
	}
	if dx, dy := p.X-(float32(x0)+9.5), p.Y-(float32(y0)+5.5); dx*dx+dy*dy > .3*.3 {
		t.Fatalf("stopped at %.1f,%.1f", p.X-float32(x0), p.Y-float32(y0))
	}
}

// A long way round, more than one search's worth: the walk is planned on as it goes.
func TestAWalkOrderedOnTheMapIsPlannedOnPastOneSearch(t *testing.T) {
	w := newBare(5)
	p, _ := w.Join("ana", "ana@example")
	x0, y0 := field(t, w, p, 30)
	p.X, p.Y = float32(x0)+2.5, float32(y0)+15.5
	gx, gy := float32(x0)+27.5, float32(y0)+15.5
	if err := w.WalkTo(p, gx, gy); err != nil {
		t.Fatal(err)
	}
	// As if the first search had run out a third of the way.
	p.walk.pts = append(p.walk.pts[:0], [2]float32{float32(x0) + 10.5, float32(y0) + 15.5})
	p.walk.i = 0
	if !run(w, TickRate*20, func() bool { return p.Order.Kind == OrderIdle }) {
		t.Fatalf("still walking at %.1f,%.1f", p.X, p.Y)
	}
	if dx, dy := p.X-gx, p.Y-gy; dx*dx+dy*dy > .3*.3 {
		t.Fatalf("stopped at %.1f,%.1f, wanted %.1f,%.1f", p.X, p.Y, gx, gy)
	}
	// An ordinary walk cut short the same way stops where its path ends.
	w.MoveTo(p, float32(x0)+2.5, gy, false)
	p.walk.pts = append(p.walk.pts[:0], [2]float32{float32(x0) + 20.5, gy})
	p.walk.i = 0
	run(w, TickRate*20, func() bool { return p.Order.Kind == OrderIdle })
	if dx := p.X - (float32(x0) + 20.5); dx*dx > .3*.3 {
		t.Fatalf("an ordinary walk went on to %.1f", p.X-float32(x0))
	}
}

// Before wave 1 a walk ordered on the map past the fence stops at it, as any walk does.
func TestAWalkOrderedOnTheMapStopsAtTheOpeningsFence(t *testing.T) {
	w := NewGame(4, DiffNormal)
	a, _ := w.Join("ann", "ann@x")
	edge := w.CoreX + .5 + OpeningReach
	var gx, gy float32
	for dy := float32(0); ; dy++ {
		x, y, ok := w.MapSpot(w.CoreX+60, a.Y+dy)
		if ok && w.reaches(a.X, a.Y, x, y) {
			gx, gy = x, y
			break
		}
		if dy > 60 {
			t.Fatal("no ground out east to walk to")
		}
	}
	if err := w.WalkTo(a, gx, gy); err != nil {
		t.Fatal(err)
	}
	steps(w, 15*TickRate)
	if a.X > edge+.01 || a.Order.Kind != OrderIdle {
		t.Fatalf("a walk ordered out on the map: x %v, the fence at %v, order %v", a.X, edge, a.Order.Kind)
	}
}
