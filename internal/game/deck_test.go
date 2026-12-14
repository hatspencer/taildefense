package game

import (
	"strings"
	"testing"
)

func btoi(b bool) int {
	if b {
		return 1
	}
	return 0
}

// seedHolding is the first seed from from on whose map the deck drew every one of kinds.
func seedHolding(from uint64, kinds ...SiteKind) uint64 {
	for s := from; ; s++ {
		d, ok := DrawDeck(s), true
		for _, k := range kinds {
			ok = ok && d.Holds(k)
		}
		if ok {
			return s
		}
	}
}

// The deck draws bigDraw of the big places and smallDraw of the small kinds on every map, and
// over many maps every card turns up and every card is left out.
func TestTheDeckDrawsItsCounts(t *testing.T) {
	var big [NumBigCards]int
	var small [NumSmallCards]int
	const seeds = 400
	for seed := uint64(1); seed <= seeds; seed++ {
		d, nb, ns := DrawDeck(seed), 0, 0
		for c, on := range d.Big {
			nb += btoi(on)
			big[c] += btoi(on)
		}
		for c, on := range d.Small {
			ns += btoi(on)
			small[c] += btoi(on)
		}
		if nb != bigDraw || ns != smallDraw {
			t.Fatalf("seed %d drew %d big cards and %d small", seed, nb, ns)
		}
		if DrawDeck(seed) != d {
			t.Fatalf("seed %d drew two decks", seed)
		}
	}
	for c, n := range big {
		if n == 0 || n == seeds {
			t.Errorf("big card %d drawn on %d maps of %d", c, n, seeds)
		}
	}
	for c, n := range small {
		if n == 0 || n == seeds {
			t.Errorf("small card %d drawn on %d maps of %d", c, n, seeds)
		}
	}
	t.Logf("over %d seeds: big %v, small %v", seeds, big, small)
}

// A map lays what its deck drew and nothing of what it did not: no site of an undrawn card, and
// none of its ground cut (generate's ruins); the small places it drew are laid as they should
// be (smallLaidSanely), and World.Check holds. Prints the counts with -v.
func TestAMapLaysWhatItsDeckDrew(t *testing.T) {
	const seeds = 12 // each card is left out of about three of them
	var total [NumSiteKinds]int
	for seed := uint64(1); seed <= seeds; seed++ {
		w := New(seed)
		d := DrawDeck(seed)
		var n [NumSiteKinds]int
		for i := range w.Sites {
			n[w.Sites[i].Kind]++
		}
		for c, k := range bigSites {
			if want := btoi(d.Big[c]); n[k] != want {
				t.Errorf("seed %d: %d %s sites, drawn %v", seed, n[k], SiteDefs[k].lower(), d.Big[c])
			}
		}
		for c, ks := range smallSites {
			for _, k := range ks {
				if !d.Small[c] && n[k] > 0 {
					t.Errorf("seed %d: %d %s sites, not drawn", seed, n[k], SiteDefs[k].lower())
				}
			}
		}
		if d.Small[CardSurvivorCamp] && n[SiteSurvivorCamp] == 0 || d.Small[CardWaterTower] && n[SiteWaterTower] == 0 {
			t.Errorf("seed %d: drawn but not laid: %d survivors' camps, %d water towers", seed, n[SiteSurvivorCamp], n[SiteWaterTower])
		}
		_, ruins, _ := generate(seed, w.W, w.H)
		for _, r := range ruins {
			if r.station && !d.Big[CardStation] || r.plane && !d.Big[CardPlane] || r.cemetery && !d.Big[CardCemetery] || r.camp && !d.Big[CardCamp] {
				t.Errorf("seed %d: ground cut for a card not drawn: %+v", seed, r)
			}
		}
		if err := w.Check(); err != nil {
			t.Errorf("seed %d: %v", seed, err)
		}
		smallLaidSanely(t, seed, w)
		for k := range n {
			total[k] += n[k]
		}
		t.Logf("seed %2d: big %v small %v: boathouse %d camp %d tower %d hut %d", seed, d.Big, d.Small,
			n[SiteBoathouse], n[SiteSurvivorCamp], n[SiteWaterTower], n[SitePumpHut])
	}
	t.Logf("over %d maps: boathouse %d, survivors' camp %d, water tower %d, pump hut %d", seeds,
		total[SiteBoathouse], total[SiteSurvivorCamp], total[SiteWaterTower], total[SitePumpHut])
}

// smallLaidSanely checks w's small places: each on its tile's middle at a whole step of yaw,
// clear of the base and the helipad, reachable beside it, closing no way and keeping its
// distance from every other site; a boathouse on a lake's shore facing it, a survivors' camp's
// ring open and clear, a water tower's pump hut one or two tiles from its legs.
func smallLaidSanely(t *testing.T, seed uint64, w *World) {
	t.Helper()
	for i := range w.Sites {
		s := &w.Sites[i]
		if s.Kind < SiteBoathouse || s.Kind > SitePumpHut {
			continue
		}
		name := SiteDefs[s.Kind].lower()
		if d := hypot32(s.SX-w.CoreX, s.SY-w.CoreY); d < BuildRadius+20 {
			t.Errorf("seed %d: the %s at %.0f,%.0f is by the base", seed, name, s.SX, s.SY)
		}
		if s.SX != float32(s.X)+.5 || s.SY != float32(s.Y)+.5 || s.W != 1 || s.H != 1 || stepYaw(yawStep(float64(s.Yaw))) != s.Yaw {
			t.Errorf("seed %d: the %s is not on its tile's middle at a whole step", seed, name)
		}
		hl, _ := wreckHalf(s.Kind)
		if w.nearPad(s.SX, s.SY, hl) || w.wreckCutsWay(s) || !besideWreck(w, s) {
			t.Errorf("seed %d: the %s at %.0f,%.0f is on the pad, closes a way or can't be reached", seed, name, s.SX, s.SY)
		}
		if s.Kind.Scenery() != (s.Kind == SiteWaterTower) || s.Kind.Scenery() && s.Guard != 0 {
			t.Errorf("seed %d: the %s is scenery %v, guard %d", seed, name, s.Kind.Scenery(), s.Guard)
		}
		for j := range w.Sites {
			o := &w.Sites[j]
			if j == i || s.Kind == SiteWaterTower && o.Kind == SitePumpHut || s.Kind == SitePumpHut && o.Kind == SiteWaterTower {
				continue
			}
			var g float32
			if solidSite(o.Kind) && o.Kind != SitePlane {
				g = boxGap(s, o)
			} else {
				ox := max(float32(o.X)-s.SX, s.SX-float32(int(o.X)+int(o.W)), 0)
				oy := max(float32(o.Y)-s.SY, s.SY-float32(int(o.Y)+int(o.H)), 0)
				g = sqrt32(ox*ox+oy*oy) - hl
			}
			if g < 2 {
				t.Errorf("seed %d: the %s at %.0f,%.0f is %.1f from the %s", seed, name, s.SX, s.SY, g, SiteDefs[o.Kind].lower())
			}
		}
		switch s.Kind {
		case SiteBoathouse:
			fx, fy := int(mathRound(cos32(s.Yaw))), int(mathRound(sin32(s.Yaw)))
			if s.Tier == 0 || w.At(int(s.X)+fx, int(s.Y)+fy).Solid() || w.At(int(s.X)+2*fx, int(s.Y)+2*fy) != TWater || w.At(int(s.X)+5*fx, int(s.Y)+5*fy) != TWater {
				t.Errorf("seed %d: the boathouse at %.0f,%.0f does not face a lake (tier %d)", seed, s.SX, s.SY, s.Tier)
			}
			if s.Guard > 1 {
				t.Errorf("seed %d: the boathouse is guarded %d", seed, s.Guard)
			}
		case SiteSurvivorCamp:
			if s.Tier == 0 || s.Guard == 0 {
				t.Errorf("seed %d: a survivors' camp in tier %d guarded %d", seed, s.Tier, s.Guard)
			}
			for dy := -campRing; dy <= campRing; dy++ {
				for dx := -campRing; dx <= campRing; dx++ {
					if tl := w.At(int(s.X)+dx, int(s.Y)+dy); dx*dx+dy*dy <= campRing*campRing && tl != TGrass && tl != TSand {
						t.Errorf("seed %d: the survivors' camp at %.0f,%.0f has %v in its ring", seed, s.SX, s.SY, tl)
						dy = campRing
						break
					}
				}
			}
			if !ringClear(sitesBut(w.Sites, i), s.SX, s.SY, campRing+2, campRing+14, SiteSurvivorCamp, campApart) {
				t.Errorf("seed %d: something stands in the survivors' camp at %.0f,%.0f", seed, s.SX, s.SY)
			}
		case SiteWaterTower:
			huts := 0
			for j := range w.Sites {
				if o := &w.Sites[j]; o.Kind == SitePumpHut {
					if g := boxGap(s, o); g >= .9 && g <= 2.2 {
						huts++
					}
				}
			}
			if huts != 1 {
				t.Errorf("seed %d: the water tower at %.0f,%.0f has %d pump huts at its foot", seed, s.SX, s.SY, huts)
			}
		case SitePumpHut:
			if s.Guard != 0 {
				t.Errorf("seed %d: a pump hut is guarded %d", seed, s.Guard)
			}
		}
	}
}

func sitesBut(sites []Site, i int) []Site {
	return append(append([]Site{}, sites[:i]...), sites[i+1:]...)
}

func mathRound(v float32) float32 {
	if v < 0 {
		return -mathRound(-v)
	}
	return float32(int(v + .5))
}

// Each small place searched gives what its table row says: the boathouse and the pump hut a
// find, the survivors' camp a good find or better and a crate of rounds for the gun in hand;
// the water tower is never searched.
func TestSearchingTheSmallPlaces(t *testing.T) {
	w := newBare(seedHolding(1, SiteBoathouse, SiteSurvivorCamp))
	w2 := newBare(seedHolding(1, SiteWaterTower))
	for _, w := range []*World{w, w2} {
		p := mustJoin(t, w, "ana")
		for i := range w.Sites {
			s := &w.Sites[i]
			if s.Kind < SiteBoathouse || s.Kind > SitePumpHut {
				continue
			}
			d := SiteDefs[s.Kind]
			if s.Kind == SiteWaterTower {
				if err := w.OrderLoot(p, i); err == nil {
					t.Error("searched a water tower")
				}
				continue
			}
			for range 40 {
				s.Searched = false
				lv := p.Weapons[p.Cur].Lv
				w.Notes = w.Notes[:0]
				w.search(p, i)
				note := w.Notes[len(w.Notes)-1].Text
				if !strings.Contains(note, d.lower()) {
					t.Fatalf("the %s's search said %q", d.lower(), note)
				}
				if s.Kind == SiteSurvivorCamp {
					up := 0
					for k, l := range p.Weapons[p.Cur].Lv {
						up += int(l) - int(lv[k])
					}
					maxed := true
					for _, l := range lv {
						maxed = maxed && l >= MaxLevel
					}
					if up < 1 && !maxed {
						t.Fatalf("no rounds in the survivors' camp: %q", note)
					}
					if strings.HasSuffix(note, "found ") || p.Dry != 0 {
						t.Fatalf("the survivors' camp gave less than a good find: %q, dry %d", note, p.Dry)
					}
				}
			}
		}
	}
}
