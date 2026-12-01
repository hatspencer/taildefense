package game

import (
	"math"
	"testing"
)

func newKind(k SiteKind) bool {
	return k == SiteAPC || k == SiteBattleTank || k == SiteHeli || k == SiteWindmill
}

// The army's wrecks and the windmills turn up on every map in sane numbers, each on open
// ground clear of the base, the helipad and every other site, never closing a way; the APC and
// the helicopter can be got to and searched from beside them, and the scenery is never loot.
func TestSceneryIsLaidSanely(t *testing.T) {
	var total [NumSiteKinds]int
	const seeds = 24
	for seed := uint64(1); seed <= seeds; seed++ {
		w := New(seed)
		var n [NumSiteKinds]int
		for i := range w.Sites {
			s := &w.Sites[i]
			if !newKind(s.Kind) {
				continue
			}
			n[s.Kind]++
			name := SiteDefs[s.Kind].Name
			if dx, dy := s.SX-w.CoreX, s.SY-w.CoreY; dx*dx+dy*dy < (BuildRadius+20)*(BuildRadius+20) {
				t.Errorf("seed %d: the %s at %.0f,%.0f is by the base", seed, name, s.SX, s.SY)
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
			if s.Kind.Scenery() {
				if s.Kind.Lootable() || s.Guard != 0 {
					t.Errorf("seed %d: the %s is loot (guard %d)", seed, name, s.Guard)
				}
			} else if s.Guard < SiteDefs[s.Kind].Guard {
				t.Errorf("seed %d: the %s is guarded %d", seed, name, s.Guard)
			}
			// Nothing else stands on it or in it.
			for j := range w.Sites {
				o := &w.Sites[j]
				if j == i {
					continue
				}
				if wreckDist(s, o.SX, o.SY) < 2.5 {
					t.Errorf("seed %d: the %s at %.0f,%.0f is on site %d (%s)", seed, name, s.SX, s.SY, j, SiteDefs[o.Kind].Name)
				}
				if o.Kind.Walled() && !(o.Kind == SiteBase && (s.Kind == SiteAPC || s.Kind == SiteBattleTank)) && s.SX > float32(o.X)-2 && s.SY > float32(o.Y)-2 && s.SX < float32(int(o.X)+int(o.W))+2 && s.SY < float32(int(o.Y)+int(o.H))+2 {
					t.Errorf("seed %d: the %s at %.0f,%.0f is in the %s", seed, name, s.SX, s.SY, SiteDefs[o.Kind].lower())
				}
			}
			// Its footprint is on open ground.
			for y := int(s.SY) - 3; y <= int(s.SY)+3; y++ {
				for x := int(s.X) - 3; x <= int(s.X)+3; x++ {
					if wreckDist(s, float32(x)+.5, float32(y)+.5) == 0 && w.At(x, y).Solid() {
						t.Errorf("seed %d: the %s at %.0f,%.0f stands on %v", seed, name, s.SX, s.SY, w.At(x, y))
					}
				}
			}
		}
		// A farmstead brings a windmill of its own (expanse.go).
		farms := 0
		for i := range w.Sites {
			if w.Sites[i].Kind == SiteBarn {
				farms++
			}
		}
		// The military base parks two or three more of its own (base.go).
		if n[SiteBattleTank] < 2 || n[SiteBattleTank] > 8+3 || n[SiteAPC] > 7+2 || n[SiteHeli] < 1 || n[SiteHeli] > 4 || n[SiteWindmill] < 1 || n[SiteWindmill] > 3+farms {
			t.Errorf("seed %d: %d APCs, %d tanks, %d helicopters, %d windmills", seed, n[SiteAPC], n[SiteBattleTank], n[SiteHeli], n[SiteWindmill])
		}
		for k := range total {
			total[k] += n[k]
		}
	}
	if total[SiteAPC] < 2*seeds {
		t.Errorf("%d APCs on %d maps", total[SiteAPC], seeds)
	}
	t.Logf("on %d maps: %d APCs, %d tanks, %d helicopters, %d windmills", seeds, total[SiteAPC], total[SiteBattleTank], total[SiteHeli], total[SiteWindmill])
}

// The tank and the windmill can't be searched; the APC and the helicopter can, from beside
// them, and give what a search gives.
func TestSceneryIsNotLoot(t *testing.T) {
	w := newBare(4)
	p := mustJoin(t, w, "ana")
	searched := 0
	for si := range w.Sites {
		s := &w.Sites[si]
		if !newKind(s.Kind) {
			continue
		}
		if s.Kind.Scenery() {
			if err := w.OrderLoot(p, si); err == nil {
				t.Errorf("the %s was ordered searched", SiteDefs[s.Kind].lower())
			}
			continue
		}
		if searched > 0 {
			continue
		}
		// Off its end, and walk round to its side.
		hl, _ := wreckHalf(s.Kind)
		c, sn := float32(math.Cos(float64(s.Yaw))), float32(math.Sin(float64(s.Yaw)))
		p.X, p.Y = s.SX+c*(hl+1.2), s.SY+sn*(hl+1.2)
		if !CanStand(w, p.X, p.Y) {
			continue
		}
		s.Guard, s.Guards = 0, 0
		if err := w.OrderLoot(p, si); err != nil {
			t.Fatal(err)
		}
		if !run(w, TickRate*15, func() bool { return s.Searched }) {
			t.Fatalf("the %s was never searched; at %.1f,%.1f, %.2f from it", SiteDefs[s.Kind].lower(), p.X, p.Y, wreckDist(s, p.X, p.Y))
		}
		searched++
	}
	if searched == 0 {
		t.Fatal("no APC or helicopter searched")
	}
	snapped := map[int]bool{}
	for i, s := range w.Sites {
		if s.Kind == SitePylon && s.Searched {
			snapped[i] = true // a snapped pylon: searched from the start, and it stays so
		}
	}
	w.restock()
	for i, s := range w.Sites {
		if s.Kind.Scenery() && (s.Searched != snapped[i] || s.Guards > 0) {
			t.Errorf("the %s was restocked", SiteDefs[s.Kind].lower())
		}
	}
}

// Each is solid to a survivor walking straight at it from any side, and no creep is held up
// by one: they climb over, as they do any wreck.
func TestSceneryIsSolidToSurvivorsOnly(t *testing.T) {
	tried := [NumSiteKinds]int{}
	for seed := uint64(1); seed <= 6; seed++ {
		w := newBare(seed)
		p := mustJoin(t, w, "ana")
		for si := range w.Sites {
			s := &w.Sites[si]
			if !newKind(s.Kind) {
				continue
			}
			if ok, _ := w.creepFree(s.SX, s.SY); !ok {
				t.Errorf("seed %d: a creep can't stand in the %s", seed, SiteDefs[s.Kind].lower())
			}
			hl, _ := wreckHalf(s.Kind)
			for a := 0; a < 8; a++ {
				ang := float64(a)*math.Pi/4 + float64(s.Yaw)
				fx, fy := float32(math.Cos(ang)), float32(math.Sin(ang))
				p.X, p.Y = s.SX+fx*(hl+1.5), s.SY+fy*(hl+1.5)
				if !CanStand(w, p.X, p.Y) {
					continue
				}
				tried[s.Kind]++
				w.Steer(p, float32(ang+math.Pi), true)
				for i := 0; i < TickRate*2; i++ {
					w.Step()
					if d := wreckDist(s, p.X, p.Y); d < PlayerRadius-.01 {
						t.Fatalf("seed %d: walked into the %s, %.2f from it", seed, SiteDefs[s.Kind].lower(), d)
					}
				}
				w.Steer(p, 0, false)
			}
		}
	}
	for _, k := range []SiteKind{SiteAPC, SiteBattleTank, SiteHeli, SiteWindmill} {
		if tried[k] == 0 {
			t.Errorf("never walked at a %s", SiteDefs[k].lower())
		}
	}
}
