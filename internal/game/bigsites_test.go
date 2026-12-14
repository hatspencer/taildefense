package game

import (
	"math"
	"testing"
)

// The big places are laid inside their yards from their plans: the right number of each part,
// the yard middle ring or further and open, every part a survivor can get beside and closing no
// way, the ground under the hulk and the logs' lane open. Prints where they went with -v.
func TestTheBigPlacesKeepToTheirPlans(t *testing.T) {
	seeds := map[SiteKind][]uint64{}
	const each = 5 // maps of each yard checked
	for seed := uint64(1); len(seeds[SiteScrapyard]) < each || len(seeds[SiteFairground]) < each || len(seeds[SiteSawmill]) < each; seed++ {
		d := DrawDeck(seed)
		for c, k := range map[BigCard]SiteKind{CardScrapyard: SiteScrapyard, CardFairground: SiteFairground, CardSawmill: SiteSawmill} {
			if d.Big[c] && len(seeds[k]) < each {
				seeds[k] = append(seeds[k], seed)
			}
		}
	}
	want := map[SiteKind]map[SiteKind][2]int{
		SiteScrapyard:  {SiteCrane: {1, 1}, SiteYardOffice: {1, 1}, SiteCarStack: {3, 4}},
		SiteFairground: {SiteFerrisWheel: {1, 1}, SiteCarousel: {1, 1}, SiteFairGen: {1, 1}, SiteBooth: {3, 4}},
		SiteSawmill:    {SiteMillShed: {1, 1}, SiteToolShed: {1, 1}, SiteLogPile: {1, 1}},
	}
	for yk, list := range seeds {
		for _, seed := range list {
			w := New(seed)
			yi := siteOf(w, yk)
			if yi < 0 {
				t.Errorf("seed %d drew the %s and has none", seed, SiteDefs[yk].lower())
				continue
			}
			y := &w.Sites[yi]
			if y.Tier < 1 {
				t.Errorf("seed %d: the %s is in the near ring", seed, SiteDefs[yk].lower())
			}
			n := map[SiteKind]int{}
			for i := range w.Sites {
				s := &w.Sites[i]
				if !inYard(y, s) || i == yi {
					continue
				}
				n[s.Kind]++
				if _, ok := want[yk][s.Kind]; !ok {
					t.Errorf("seed %d: a %s in the %s", seed, SiteDefs[s.Kind].lower(), SiteDefs[yk].lower())
					continue
				}
				if !besideWreck(w, s) || w.wreckCutsWay(s) {
					t.Errorf("seed %d: the %s's %s can't be reached or closes a way", seed, SiteDefs[yk].lower(), SiteDefs[s.Kind].lower())
				}
				switch s.Kind {
				case SiteFerrisWheel:
					if s.Yaw != 0 {
						t.Errorf("seed %d: the Ferris wheel is turned %.2f from the camera", seed, s.Yaw)
					}
				case SiteYardOffice:
					// Its door, on its front, opens into the yard, not onto the fence.
					if cos32(s.Yaw)*(y.SX-s.SX)+sin32(s.Yaw)*(y.SY-s.SY) <= 0 {
						t.Errorf("seed %d: the yard office's door faces away from the yard's middle", seed)
					}
				case SiteCrane:
					if x, y := hulkAt(s); !CanStand(w, x, y) {
						t.Errorf("seed %d: nobody can stand under the hulk", seed)
					}
				case SiteLogPile:
					hl, _ := wreckHalf(s.Kind)
					// The lane's four corners stay in the yard and off its sheds.
					for _, d := range [...]float32{hl, hl + logLane} {
						for _, v := range [...]float32{-logHalfW, logHalfW} {
							lx, ly := s.SX+d*cos32(s.Yaw)-v*sin32(s.Yaw), s.SY+d*sin32(s.Yaw)+v*cos32(s.Yaw)
							if lx < float32(y.X) || ly < float32(y.Y) || lx > float32(int(y.X)+int(y.W)) || ly > float32(int(y.Y)+int(y.H)) {
								t.Errorf("seed %d: the log lane's corner %.1f,%.1f is out of the yard", seed, lx, ly)
							}
							for j := range w.Sites {
								if o := &w.Sites[j]; (o.Kind == SiteToolShed || o.Kind == SiteMillShed) && wreckDist(o, lx, ly) < .1 {
									t.Errorf("seed %d: the log lane's corner %.1f,%.1f is in the %s", seed, lx, ly, SiteDefs[o.Kind].lower())
								}
							}
						}
					}
					for d := hl + .5; d < hl+logLane; d++ {
						x, y := s.SX+d*cos32(s.Yaw), s.SY+d*sin32(s.Yaw)
						if !CanStand(w, x, y) {
							t.Errorf("seed %d: the log lane is shut %.1f tiles out", seed, d)
							break
						}
					}
				}
			}
			if yk == SiteFairground {
				// The Ferris wheel stands at the map's north, behind the carousel from the
				// camera and no booth behind it, whichever way the gate faces: two booth slots
				// share its row.
				wy := float32(-1)
				for i := range w.Sites {
					if s := &w.Sites[i]; s.Kind == SiteFerrisWheel && inYard(y, s) {
						wy = s.SY
					}
				}
				for i := range w.Sites {
					if s := &w.Sites[i]; inYard(y, s) && (s.Kind == SiteCarousel && s.SY <= wy || s.Kind == SiteBooth && s.SY < wy) {
						t.Errorf("seed %d: a %s at y %.1f stands behind the Ferris wheel at %.1f (gate yaw %.2f)", seed, SiteDefs[s.Kind].lower(), s.SY, wy, y.Yaw)
					}
				}
			}
			// Nothing of the wilds in the yard or a tile past its fence: no tree or rock (the
			// page stands its stumps and boulders there), and no power line overhead.
		ground:
			for ty := int(y.Y) - 1; ty <= int(y.Y)+int(y.H); ty++ {
				for tx := int(y.X) - 1; tx <= int(y.X)+int(y.W); tx++ {
					if tl := w.At(tx, ty); tl == TTree || tl == TRock {
						t.Errorf("seed %d: a tree or rock at %d,%d in the %s", seed, tx, ty, SiteDefs[yk].lower())
						break ground
					}
					if underWires(w.Sites, float32(tx)+.5, float32(ty)+.5, 1) {
						t.Errorf("seed %d: the power line passes over %d,%d in the %s", seed, tx, ty, SiteDefs[yk].lower())
						break ground
					}
				}
			}
			for k, r := range want[yk] {
				if n[k] < r[0] || n[k] > r[1] {
					t.Errorf("seed %d: %d %ss in the %s, want %d to %d", seed, n[k], SiteDefs[k].lower(), SiteDefs[yk].lower(), r[0], r[1])
				}
			}
			if err := w.Check(); err != nil {
				t.Errorf("seed %d: %v", seed, err)
			}
			t.Logf("seed %d: the %s at %.0f,%.0f, %dx%d, gate yaw %.2f, tier %d: %v", seed, SiteDefs[yk].lower(), y.SX, y.SY, y.W, y.H, y.Yaw, y.Tier, n)
		}
	}
}

// standOff puts p out of harm's way, far from x, y.
func standOff(w *World, p *Player, x, y float32) {
	for r := float32(12); r < 40; r++ {
		for k := 0; k < 16; k++ {
			a := float64(k) / 16 * 2 * math.Pi
			px, py := x+r*float32(math.Cos(a)), y+r*float32(math.Sin(a))
			if CanStand(w, px, py) {
				p.X, p.Y = px, py
				return
			}
		}
	}
}

// The crane's hulk, shot, comes down on what stands under it: the dead there die, a survivor
// there is hurt, the dead further off are untouched and the guards round it wake; and it comes
// down once.
func TestTheHulkDropsOnce(t *testing.T) {
	w := newBare(seedHolding(1, SiteScrapyard))
	p := mustJoin(t, w, "ana")
	q := mustJoin(t, w, "bo")
	ci := siteOf(w, SiteCrane)
	s := &w.Sites[ci]
	hx, hy := hulkAt(s)
	standOff(w, p, hx, hy)
	q.X, q.Y = hx+.5, hy
	for _, d := range [][2]float32{{0, 0}, {.6, .4}, {-.5, -.3}} {
		if !w.SpawnCreep(CBrute, hx+d[0], hy+d[1]) {
			t.Fatal("no room for a creep under the hulk")
		}
	}
	far := len(w.Creeps)
	w.SpawnCreep(CWalker, hx+6, hy+6)
	hp := q.HP
	// A shot at the creep under it strikes the hulk on its way.
	c := &w.Creeps[0]
	ang := float32(math.Atan2(float64(c.Y-p.Y), float64(c.X-p.X)))
	w.hitscan(int8(p.ID), p.X, p.Y, ang, 60, 1, 0, 0, 0, shot{})
	w.stepPumps()
	if !s.Searched || w.hulkDrops != 1 {
		t.Fatalf("a shot at a creep under the hulk left it hanging (dropped %v, %d)", s.Searched, w.hulkDrops)
	}
	for i := range far {
		if w.Creeps[i].HP > 0 {
			t.Errorf("a %s under the hulk lived, %.0f hp", Creeps[w.Creeps[i].Kind].Name, w.Creeps[i].HP)
		}
	}
	if len(w.Creeps) > far && w.Creeps[far].HP < w.Creeps[far].MaxHP {
		t.Error("the hulk hurt a creep six tiles off")
	}
	if q.HP >= hp {
		t.Error("the hulk came down on a survivor and did nothing")
	}
	if err := w.Check(); err != nil {
		t.Fatal(err)
	}
	// Once: a second shot, or a blast, finds nothing to drop.
	w.SpawnCreep(CWalker, hx, hy)
	last := len(w.Creeps) - 1
	w.lightPump(ci, int8(p.ID), Dt)
	w.pumpsIn(hx, hy, 3, int8(p.ID), Dt)
	for range 3 {
		w.stepPumps()
	}
	if w.hulkDrops != 1 || w.Creeps[last].HP < w.Creeps[last].MaxHP {
		t.Errorf("the hulk came down again: %d drops", w.hulkDrops)
	}
	if err := w.Check(); err != nil {
		t.Fatal(err)
	}
}

// The log pile, shot from behind, lets its logs go down the lane: the dead in it are flattened,
// a survivor in it is hurt, the dead beside it are not; and it goes once.
func TestTheLogsRunOnce(t *testing.T) {
	w := newBare(seedHolding(1, SiteSawmill))
	p := mustJoin(t, w, "ana")
	q := mustJoin(t, w, "bo")
	li := siteOf(w, SiteLogPile)
	s := &w.Sites[li]
	hl, _ := wreckHalf(s.Kind)
	c, sn := cos32(s.Yaw), sin32(s.Yaw)
	at := func(d, v float32) (float32, float32) { return s.SX + c*d - sn*v, s.SY + sn*d + c*v }
	p.X, p.Y = at(-hl-1.7, 0)
	q.X, q.Y = at(hl+6, .3)
	in := []float32{2, 4, 6.5}
	for _, d := range in {
		x, y := at(hl+d, 0)
		w.SpawnCreep(CWalker, x, y)
	}
	x, y := at(hl+3, logHalfW+2.5)
	w.SpawnCreep(CWalker, x, y)
	hp := q.HP
	id, sx, sy, ok := w.TrapShot(p.X, p.Y, trapProbe)
	if !ok || hypot32(sx-p.X, sy-p.Y) > .5 {
		t.Fatalf("no shot at the pile from behind it: %v, stand %.1f,%.1f from %.1f,%.1f", ok, sx, sy, p.X, p.Y)
	}
	ci := w.byID[id]
	tc := &w.Creeps[ci]
	ang := float32(math.Atan2(float64(tc.Y-p.Y), float64(tc.X-p.X)))
	w.hitscan(int8(p.ID), p.X, p.Y, ang, 60, 1, 0, 0, 0, shot{})
	w.stepPumps()
	if !s.Searched || w.logRuns != 1 {
		t.Fatal("a shot down the lane from behind the pile left it chocked")
	}
	for i := range in {
		if w.Creeps[i].HP > 0 {
			t.Errorf("a walker %.1f tiles down the lane lived", in[i])
		}
	}
	if o := &w.Creeps[len(in)]; o.HP < o.MaxHP {
		t.Error("the logs hurt a walker beside the lane")
	}
	if q.HP >= hp {
		t.Error("the logs rolled over a survivor and did nothing")
	}
	x, y = at(hl+3, 0)
	w.SpawnCreep(CWalker, x, y)
	last := len(w.Creeps) - 1
	w.lightPump(li, int8(p.ID), Dt)
	w.stepPumps()
	if w.logRuns != 1 || w.Creeps[last].HP < w.Creeps[last].MaxHP {
		t.Errorf("the logs ran again: %d runs", w.logRuns)
	}
	if err := w.Check(); err != nil {
		t.Fatal(err)
	}
}

// trapProbe is how far TrapShot looks in the tests.
const trapProbe = 20

// The fair's generator lights the midway: every sleeper at the fair wakes, the wanderers
// about walk to it, a lit booth never pays junk where a dark one does, and the switch turns it
// off again. It never runs out.
func TestTheLitFairPaysBetterAndWakesItsSleepers(t *testing.T) {
	seed := seedHolding(1, SiteFairground)
	w := free(New(seed))
	p := mustJoin(t, w, "ana")
	gi := siteOf(w, SiteFairGen)
	g := &w.Sites[gi]
	yi := w.yardOf(gi)
	asleep := 0
	for i := range w.Creeps {
		if c := &w.Creeps[i]; c.Home > 0 && inYard(&w.Sites[yi], &w.Sites[c.Home-1]) && c.Asleep {
			asleep++
		}
	}
	if asleep == 0 {
		t.Fatal("nobody sleeps at the fair")
	}
	w.SpawnCreep(CWalker, g.SX+25, g.SY)
	wl := &w.Creeps[len(w.Creeps)-1]
	wl.Wander, wl.HX, wl.HY = true, wl.X, wl.Y
	w.grid.build(w.Creeps)
	booth := -1
	for i := range w.Sites {
		if w.Sites[i].Kind == SiteBooth {
			booth = i
		}
	}
	if w.FairSwitch(booth) != gi {
		t.Fatal("a booth at a dark fair does not send the searcher to its generator")
	}
	w.search(p, gi)
	if !g.Searched || !w.fairLit(booth) || w.FairSwitch(booth) != -1 {
		t.Fatal("the generator did not light the fair")
	}
	for i := range w.Creeps {
		if c := &w.Creeps[i]; c.Home > 0 && inYard(&w.Sites[yi], &w.Sites[c.Home-1]) && c.Asleep {
			t.Fatal("a sleeper at the fair slept through the generator")
		}
	}
	if hypot32(wl.HX-g.SX, wl.HY-g.SY) > 4 {
		t.Error("a wanderer 25 tiles off did not hear the midway")
	}
	junk := func() int {
		n := 0
		for range 300 {
			w.Sites[booth].Searched = false
			p.Dry = 0
			w.search(p, booth)
			n += int(p.Dry)
		}
		return n
	}
	lit := junk()
	if err := w.OrderLoot(p, gi); err != nil {
		t.Fatalf("the lit generator can't be switched off: %v", err)
	}
	w.search(p, gi)
	if g.Searched || w.fairLit(booth) {
		t.Fatal("the generator did not go off")
	}
	dark := junk()
	if lit != 0 || dark == 0 {
		t.Errorf("junk from 300 searches: %d lit, %d dark", lit, dark)
	}
	t.Logf("junk from 300 booth searches: %d lit, %d dark", lit, dark)
	if err := w.Check(); err != nil {
		t.Fatal(err)
	}
}

// The sawmill's sheds give tools and gear and never a weapon: the shrine stays the only place a
// blade is found.
func TestTheSawmillGivesNoBlade(t *testing.T) {
	w := newBare(seedHolding(1, SiteSawmill))
	p := mustJoin(t, w, "ana")
	for _, k := range []SiteKind{SiteMillShed, SiteToolShed} {
		si := siteOf(w, k)
		for range 400 {
			for wk := range p.Weapons {
				if WeaponKind(wk) != p.Cur {
					p.Weapons[wk] = WeaponState{}
				}
			}
			w.Sites[si].Searched = false
			w.search(p, si)
			for wk := range p.Weapons {
				if WeaponKind(wk) != p.Cur && p.Weapons[wk].Owned {
					t.Fatalf("the %s gave a %s", SiteDefs[k].lower(), Weapons[wk].Name)
				}
			}
		}
	}
}

// A lit generator is switched off as it was switched on, by a survivor sent to it: the order
// does not give up on it as on a place someone else searched first.
func TestTheFairSwitchesOffByHand(t *testing.T) {
	w := free(New(seedHolding(1, SiteFairground)))
	p := mustJoin(t, w, "ana")
	gi := siteOf(w, SiteFairGen)
	g := &w.Sites[gi]
	w.search(p, gi)
	if !g.Searched {
		t.Fatal("the generator did not light")
	}
	// The fair's dead are awake now; a hit would start the search over.
	for i := range w.Creeps {
		w.Creeps[i].HP = 0
	}
	p.X, p.Y = g.SX+1.2, g.SY
	if err := w.OrderLoot(p, gi); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 10*TickRate && g.Searched; i++ {
		p.HP = p.MaxHP
		w.Step()
		if p.Order.Kind != OrderLoot && g.Searched {
			t.Fatalf("the order to switch it off ended after %d ticks with the fair still lit", i)
		}
	}
	if g.Searched {
		t.Fatal("the fair is still lit")
	}
}

// A radio game keeps its mast and its pad whatever the deck drew: the deck's places are laid
// after the pad, off it, and never take the mast's place.
func TestTheDeckLeavesARadioGameItsMastAndPad(t *testing.T) {
	seen := map[SiteKind]int{}
	for seed := uint64(1); seed <= 12; seed++ {
		w := NewGameEvac(seed, DiffNormal, EvacModeRadio)
		if !w.RadioEvac() || siteOf(w, SiteMast) < 0 {
			t.Errorf("seed %d: a radio game with no mast (radio %v)", seed, w.RadioEvac())
			continue
		}
		for i := range w.Sites {
			s := &w.Sites[i]
			if s.Kind < SiteBoathouse {
				continue
			}
			seen[s.Kind]++
			hx, hy := float32(s.W)/2, float32(s.H)/2
			if !s.Kind.Yard() {
				hl, _ := wreckHalf(s.Kind)
				hx, hy = hl, hl
			}
			if abs32(s.SX-w.PadX) < padHalf+hx+.5 && abs32(s.SY-w.PadY) < padHalf+hy+.5 {
				t.Errorf("seed %d: the %s at %.1f,%.1f lies on the pad at %.1f,%.1f", seed, SiteDefs[s.Kind].lower(), s.SX, s.SY, w.PadX, w.PadY)
			}
		}
		if err := w.Check(); err != nil {
			t.Errorf("seed %d: %v", seed, err)
		}
	}
	for _, k := range []SiteKind{SiteScrapyard, SiteFairground, SiteSawmill, SiteBoathouse, SiteSurvivorCamp, SiteWaterTower} {
		if seen[k] == 0 {
			t.Errorf("no radio game of 12 laid a %s", SiteDefs[k].lower())
		}
	}
}
