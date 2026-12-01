package game

import (
	"math"
	"testing"
)

func expanseKind(k SiteKind) bool { return k >= SiteWagon && k <= SiteSubstation }

// The expanse's places turn up on every map, far out, each on ground a survivor can get to
// beside it, clear of the base, the helipad, the landmarks and every other site, never
// closing a way: the farmstead's barn with its silo, the cabins, the quarry's digger, the
// derailed train on the railway, the power line strung from edge to edge past its substation,
// and the lookouts. Prints the counts with -v.
func TestExpanseIsLaidSanely(t *testing.T) {
	const seeds = 16
	var total [NumSiteKinds]int
	for seed := uint64(1); seed <= seeds; seed++ {
		w := New(seed)
		var n [NumSiteKinds]int
		var pylons []*Site
		for i := range w.Sites {
			s := &w.Sites[i]
			if !expanseKind(s.Kind) {
				continue
			}
			n[s.Kind]++
			name := SiteDefs[s.Kind].Name
			d := hypot32(s.SX-w.CoreX, s.SY-w.CoreY)
			if d < BuildRadius+20 {
				t.Errorf("seed %d: the %s at %.0f,%.0f is by the base", seed, name, s.SX, s.SY)
			}
			if s.Kind != SiteTractor && s.Kind != SitePylon && d < tierMid {
				t.Errorf("seed %d: the %s at %.0f,%.0f is not far out (%.0f)", seed, name, s.SX, s.SY, d)
			}
			hl, _ := wreckHalf(s.Kind)
			if w.nearPad(s.SX, s.SY, hl) {
				t.Errorf("seed %d: the %s at %.0f,%.0f is on the helipad", seed, name, s.SX, s.SY)
			}
			if w.wreckCutsWay(s) {
				t.Errorf("seed %d: the %s at %.0f,%.0f closes a way", seed, name, s.SX, s.SY)
			}
			if !besideWreck(w, s) {
				t.Errorf("seed %d: the %s at %.0f,%.0f has no ground beside it", seed, name, s.SX, s.SY)
			}
			if s.SX != float32(s.X)+.5 || s.SY != float32(s.Y)+.5 || s.W != 1 || s.H != 1 {
				t.Errorf("seed %d: the %s is not on its tile's middle", seed, name)
			}
			if stepYaw(yawStep(float64(s.Yaw))) != s.Yaw {
				t.Errorf("seed %d: the %s's yaw %v is not a whole step", seed, name, s.Yaw)
			}
			if s.Kind.Scenery() {
				if s.Kind.Lootable() || s.Guard != 0 {
					t.Errorf("seed %d: the %s is loot (guard %d)", seed, name, s.Guard)
				}
			} else if !s.Kind.Lootable() {
				t.Errorf("seed %d: the %s is not loot", seed, name)
			}
			if s.Kind == SitePylon {
				pylons = append(pylons, s)
			}
			// Nothing else stands on it, the train's cars on each other or the rest in a landmark.
			for j := range w.Sites {
				o := &w.Sites[j]
				if j == i {
					continue
				}
				if solidSite(o.Kind) && o.Kind != SitePlane {
					if g := boxGap(s, o); g < trainGap-.05 {
						t.Errorf("seed %d: the %s at %.0f,%.0f overlaps the %s (%.2f)", seed, name, s.SX, s.SY, SiteDefs[o.Kind].Name, g)
					}
				} else if wreckDist(s, o.SX, o.SY) < 2.5 {
					t.Errorf("seed %d: the %s at %.0f,%.0f is on site %d (%s)", seed, name, s.SX, s.SY, j, SiteDefs[o.Kind].Name)
				}
				if o.Kind.Walled() && s.SX > float32(o.X)-2 && s.SY > float32(o.Y)-2 && s.SX < float32(int(o.X)+int(o.W))+2 && s.SY < float32(int(o.Y)+int(o.H))+2 {
					t.Errorf("seed %d: the %s at %.0f,%.0f is in the %s", seed, name, s.SX, s.SY, SiteDefs[o.Kind].lower())
				}
			}
		}
		// The page wires each pylon to the nearest later one 6 to 30 tiles off: in list order
		// the line runs on, one to the next.
		wired := 0
		for i := 0; i+1 < len(pylons); i++ {
			if d := hypot32(pylons[i+1].SX-pylons[i].SX, pylons[i+1].SY-pylons[i].SY); d >= 6 && d <= 30 {
				wired++
			}
		}
		if len(pylons) > 1 && wired*10 < (len(pylons)-1)*8 {
			t.Errorf("seed %d: only %d of %d pylons wired to the next", seed, wired, len(pylons)-1)
		}
		// The railway: edge to edge, outside the middle ring all along, the train beside it.
		if len(w.Rails) != 1 {
			t.Errorf("seed %d: %d railways", seed, len(w.Rails))
		}
		for _, l := range w.Rails {
			for _, p := range l.Pts {
				if d := hypot32(p[0]-w.CoreX, p[1]-w.CoreY); d < tierMid {
					t.Errorf("seed %d: the railway comes within %.0f of the generator", seed, d)
					break
				}
			}
			a, b := l.Pts[0], l.Pts[len(l.Pts)-1]
			if min(a[0], a[1], float32(w.W)-a[0], float32(w.H)-a[1]) > 2 || min(b[0], b[1], float32(w.W)-b[0], float32(w.H)-b[1]) > 2 {
				t.Errorf("seed %d: the railway does not run edge to edge", seed)
			}
			if n[SiteLoco] > 0 && len(l.Torn) == 0 {
				t.Errorf("seed %d: the train lies on a whole line", seed)
			}
		}
		for _, k := range [...]SiteKind{SiteBarn, SiteCabin, SiteDigger, SiteLoco, SitePylon, SiteSubstation, SiteLookout} {
			if n[k] == 0 {
				t.Errorf("seed %d: no %s", seed, SiteDefs[k].lower())
			}
		}
		if n[SiteWagon] < 4 && n[SiteLoco] > 0 {
			t.Errorf("seed %d: a train of %d wagons", seed, n[SiteWagon])
		}
		for k := range n {
			total[k] += n[k]
		}
		t.Logf("seed %2d: barn %d silo %d tractor %d cabin %d lookout %d digger %d loco %d wagon %d pylon %d (wired %d) substation %d",
			seed, n[SiteBarn], n[SiteSilo], n[SiteTractor], n[SiteCabin], n[SiteLookout], n[SiteDigger], n[SiteLoco], n[SiteWagon], n[SitePylon], wired, n[SiteSubstation])
	}
	t.Logf("over %d maps: %v", seeds, total[SiteWagon:SiteSubstation+1])
}

// The railway's bed is ballast a survivor walks on, the roads over it stay roads, and no
// scattered site lies on it.
func TestRailwayIsWalkedOver(t *testing.T) {
	for seed := uint64(1); seed <= 6; seed++ {
		w := New(seed)
		for _, l := range w.Rails {
			for _, p := range l.Pts[1 : len(l.Pts)-1] {
				if tl := w.At(int(p[0]), int(p[1])); tl.Solid() {
					t.Errorf("seed %d: the line at %.0f,%.0f is %v", seed, p[0], p[1], tl)
				}
			}
		}
		for i := range w.Sites {
			s := &w.Sites[i]
			if s.Kind == SiteWagon || s.Kind == SiteLoco {
				continue
			}
			if d := w.railDist(s.SX, s.SY); d < 2 {
				t.Errorf("seed %d: the %s at %.0f,%.0f is on the railway (%.1f)", seed, SiteDefs[s.Kind].lower(), s.SX, s.SY, d)
			}
		}
	}
}

// A yaw sent as a byte comes back the same.
func TestStepYawIsExact(t *testing.T) {
	for k := 0; k < 256; k++ {
		y := stepYaw(k)
		if yawStep(float64(y)) != k {
			t.Fatalf("step %d comes back %d", k, yawStep(float64(y)))
		}
		if q := uint8(math.Round(float64(y) / (2 * math.Pi) * 256)); int(q) != k&255 && k != 0 {
			t.Fatalf("step %d sent as %d", k, q)
		}
	}
}
