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
		// A lake or deep woods on its course can leave a gap or two.
		if len(pylons) > 1 && wired*4 < (len(pylons)-1)*3 {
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

// Every map has the military base and the radio station, far out and away from each other and
// from the train: the base's gate open, its armoury searched from a spot a survivor can walk
// to, nothing in its yard sealed off, its armour parked where it shuts no way, its garrison
// asleep at its posts with the goliath before the armoury, and no other site in it; the mast and
// the bunker on open ground a survivor can get beside, the bunker's door towards the mast and
// the camera. Prints where they lie with -v.
func TestTheBaseAndTheRadioStationAreLaidSanely(t *testing.T) {
	const seeds = 24
	farBase, farMast := 0, 0
	for seed := uint64(1); seed <= seeds; seed++ {
		w := New(seed)
		bi, mi, ki := -1, -1, -1
		for i := range w.Sites {
			switch w.Sites[i].Kind {
			case SiteBase:
				if bi >= 0 {
					t.Errorf("seed %d: two bases", seed)
				}
				bi = i
			case SiteMast:
				if mi >= 0 {
					t.Errorf("seed %d: two masts", seed)
				}
				mi = i
			case SiteBunker:
				if ki >= 0 {
					t.Errorf("seed %d: two bunkers", seed)
				}
				ki = i
			}
		}
		if bi < 0 || mi < 0 || ki < 0 {
			t.Errorf("seed %d: base %d, mast %d, bunker %d", seed, bi, mi, ki)
			continue
		}
		b, m, k := &w.Sites[bi], &w.Sites[mi], &w.Sites[ki]
		// The base: far out, searched from a spot inside the armoury a survivor can reach.
		bd := hypot32(b.SX-w.CoreX, b.SY-w.CoreY)
		if bd < expanseNear-1 {
			t.Errorf("seed %d: the base is only %.0f from the generator", seed, bd)
		}
		if bd >= tierFar {
			farBase++
		}
		if !CanStand(w, b.SX, b.SY) || !w.reachable(b.SX, b.SY) {
			t.Errorf("seed %d: the armoury is searched from %.1f,%.1f, out of reach", seed, b.SX, b.SY)
		}
		if b.Guard != 4 || !b.Kind.Walled() {
			t.Errorf("seed %d: the base is guarded %d, walled %v", seed, b.Guard, b.Kind.Walled())
		}
		ax, ay, fx, fy := planOrigin(basePlan[:], b)
		for ly, row := range basePlan {
			for lx := 0; lx < len(row); lx++ {
				x, y := planAt(ax, ay, fx, fy, lx, ly)
				if got, want := w.At(x, y), baseCell(row[lx]); got != want {
					t.Errorf("seed %d: cell %d,%d (%c) of the base is %v, not %v", seed, lx, ly, row[lx], got, want)
				}
				if !w.At(x, y).Solid() && !w.reachable(float32(x)+.5, float32(y)+.5) {
					t.Errorf("seed %d: cell %d,%d (%c) of the base is sealed off", seed, lx, ly, row[lx])
				}
			}
		}
		if x0, y0, x1, y1 := planBox(basePlan[:], ax, ay, fx, fy, func(byte) bool { return true }); x0 != int(b.X) || y0 != int(b.Y) || x1 != int(b.X)+int(b.W)-1 || y1 != int(b.Y)+int(b.H)-1 {
			t.Errorf("seed %d: the base's box is not its plan's", seed)
		}
		// The gate faces the middle: its row is nearer the generator than the armoury's.
		gx, gy := baseAt(b, [2]int{15, 24})
		if hypot32(gx-w.CoreX, gy-w.CoreY) > bd {
			t.Errorf("seed %d: the base's gate faces away from the middle", seed)
		}
		if d := w.railDist(float32(b.X)+float32(b.W)/2, float32(b.Y)+float32(b.H)/2); d < 20 {
			t.Errorf("seed %d: the railway passes %.0f from the base's middle", seed, d)
		}
		// Only its own armour stands in it, and that where it shuts no way.
		armour := 0
		for j := range w.Sites {
			o := &w.Sites[j]
			if j == bi || o.SX < float32(b.X)-1 || o.SY < float32(b.Y)-1 || o.SX > float32(int(b.X)+int(b.W))+1 || o.SY > float32(int(b.Y)+int(b.H))+1 {
				continue
			}
			if o.Kind != SiteAPC && o.Kind != SiteBattleTank {
				t.Errorf("seed %d: a %s at %.0f,%.0f is in the base", seed, SiteDefs[o.Kind].lower(), o.SX, o.SY)
				continue
			}
			armour++
			if w.wreckCutsWay(o) || !besideWreck(w, o) {
				t.Errorf("seed %d: the base's %s at %.0f,%.0f shuts a way or can't be got beside", seed, SiteDefs[o.Kind].lower(), o.SX, o.SY)
			}
		}
		if armour < 2 || armour > 3 {
			t.Errorf("seed %d: %d of the army's wrecks in the base", seed, armour)
		}
		// The garrison: asleep at home, the goliath before the armoury (too big for its room).
		gx0, gy0 := baseAt(b, baseCells['0'][0])
		guards, goliath := 0, false
		for i := range w.Creeps {
			c := &w.Creeps[i]
			if int(c.Home) != bi+1 {
				continue
			}
			guards++
			if !c.Asleep {
				t.Errorf("seed %d: a guard of the base is awake", seed)
			}
			if c.Kind == CGoliath && hypot32(c.X-gx0, c.Y-gy0) < 1 {
				goliath = true
			}
		}
		if guards < guardSize[4]+baseGarrison-3 || !goliath {
			t.Errorf("seed %d: the base has %d guards, the goliath at its post %v", seed, guards, goliath)
		}
		// The radio station: far out, well away from the base, its bunker by the mast.
		md := hypot32(m.SX-w.CoreX, m.SY-w.CoreY)
		if md < expanseNear-3 {
			t.Errorf("seed %d: the mast is only %.0f from the generator", seed, md)
		}
		if md >= tierFar {
			farMast++
		}
		if d := hypot32(m.SX-b.SX, m.SY-b.SY); d < radioApart-20 {
			t.Errorf("seed %d: the mast is %.0f from the base", seed, d)
		}
		if d := hypot32(k.SX-m.SX, k.SY-m.SY); d < bunkerLo-1 || d > bunkerHi+1 {
			t.Errorf("seed %d: the bunker is %.1f from the mast", seed, d)
		}
		// Its door (+x) towards the mast and the camera (+y).
		c, sn := float32(math.Cos(float64(k.Yaw))), float32(math.Sin(float64(k.Yaw)))
		tx, ty := (m.SX-k.SX)/hypot32(m.SX-k.SX, m.SY-k.SY), (m.SY-k.SY)/hypot32(m.SX-k.SX, m.SY-k.SY)
		if c*tx+sn*ty < .95 || sn < .3 {
			t.Errorf("seed %d: the bunker's door faces %.2f rad, not the mast or the camera", seed, k.Yaw)
		}
		if k.Guard < 2 || m.Guard != 0 || !m.Kind.Lootable() {
			t.Errorf("seed %d: the bunker is guarded %d, the mast %d", seed, k.Guard, m.Guard)
		}
		// The train keeps away from both.
		for j := range w.Sites {
			if o := &w.Sites[j]; o.Kind == SiteLoco || o.Kind == SiteWagon {
				if hypot32(o.SX-m.SX, o.SY-m.SY) < 30 || hypot32(o.SX-b.SX, o.SY-b.SY) < 30 {
					t.Errorf("seed %d: the train's %s at %.0f,%.0f is by the base or the mast", seed, SiteDefs[o.Kind].lower(), o.SX, o.SY)
				}
			}
		}
		t.Logf("seed %2d: base at %.0f,%.0f (%.0f out, %d guards, %d armour), mast at %.0f,%.0f (%.0f out), bunker %.1f off",
			seed, b.SX, b.SY, bd, guards, armour, m.SX, m.SY, md, hypot32(k.SX-m.SX, k.SY-m.SY))
	}
	t.Logf("past the far ring on %d maps: the base %d, the mast %d", seeds, farBase, farMast)
}
