package game

import (
	"math"
	"math/rand/v2"
)

// The deck's small places (deck.go): a map draws two of the three kinds. Boathouses on the
// shores of the bigger lakes, a jetty out over the water; survivors' camps, someone else's last
// stand in open country off the roads, its barricades round a supply tent; and water towers by
// the hamlets and the farms, a pump hut at each one's foot. Plain searches with no rule of their
// own, inside what the like of them give elsewhere.
//
// They are laid after every other site, each kind from a generator of its own, as the
// expanse's one-tile places are: on the map, a survivor able to get beside each, never closing
// a way, off the helipad, and clear of the other sites and the landmarks. Each covers one tile,
// sx, sy its middle, and is solid to survivors as a box (wreckHalf) at its yaw, a whole step
// of 1/256 of a turn. The page dresses each round its box (web/PROTOCOL.md).

const (
	boathouseHalfL = 1.5 // along its yaw, the way it faces the water: its front on the shore line
	boathouseHalfW = 1.1
	boathouseLake  = 80 // tiles of water a lake needs, at the least, to have a boathouse
	boathouseJetty = 4  // tiles of the lake straight out from its front, where the jetty runs
	boathouseMost  = 2  // a map's most, each on a lake of its own

	campRing  = 6  // tiles round the supply tent the page dresses: barricades, tents, a fire, a pickup
	campApart = 60 // tiles between two camps
	campMost  = 2

	towerApart = 40 // tiles between two water towers
	towerMost  = 2
)

// placeSmall lays the small places the deck drew.
func (w *World) placeSmall(sites []Site) []Site {
	d := DrawDeck(w.Seed)
	if d.Small[CardBoathouse] {
		sites = w.boathouses(rand.New(rand.NewPCG(w.Seed, 0xb0a7)), sites)
	}
	if d.Small[CardSurvivorCamp] {
		sites = w.survivorCamps(rand.New(rand.NewPCG(w.Seed, 0x5c4a)), sites)
	}
	if d.Small[CardWaterTower] {
		sites = w.waterTowers(rand.New(rand.NewPCG(w.Seed, 0x7a7e)), sites)
	}
	return sites
}

// lakes labels each water tile with its lake, 4-connected, and returns the labels (0 dry
// ground) and each lake's size by its label.
func (w *World) lakes() ([]int32, []int) {
	lab := make([]int32, w.W*w.H)
	sizes := []int{0}
	var q []int
	for i, t := range w.Terrain {
		if t != TWater || lab[i] != 0 {
			continue
		}
		n := int32(len(sizes))
		sizes = append(sizes, 0)
		lab[i] = n
		q = append(q[:0], i)
		for len(q) > 0 {
			j := q[len(q)-1]
			q = q[:len(q)-1]
			sizes[n]++
			x, y := j%w.W, j/w.W
			for _, d := range [4][2]int{{1, 0}, {-1, 0}, {0, 1}, {0, -1}} {
				nx, ny := x+d[0], y+d[1]
				if nx < 0 || ny < 0 || nx >= w.W || ny >= w.H {
					continue
				}
				if k := ny*w.W + nx; w.Terrain[k] == TWater && lab[k] == 0 {
					lab[k] = n
					q = append(q, k)
				}
			}
		}
	}
	return lab, sizes
}

// boathouses lays one or two boathouses, each on the shore of a lake of its own big enough,
// in the middle ring or further, its front on the shore line and facing straight out over the
// water, where the page runs its jetty.
func (w *World) boathouses(rng *rand.Rand, sites []Site) []Site {
	lab, sizes := w.lakes()
	type shore struct{ x, y, dx, dy int }
	var cands []shore
	for y := sceneryEdge; y < w.H-sceneryEdge; y++ {
		for x := sceneryEdge; x < w.W-sceneryEdge; x++ {
			if t := w.At(x, y); t != TGrass && t != TSand {
				continue
			}
			if tierAt(float32(x)+.5-w.CoreX, float32(y)+.5-w.CoreY) < 1 {
				continue
			}
			for _, d := range [4][2]int{{1, 0}, {-1, 0}, {0, 1}, {0, -1}} {
				if l := lab[(y+d[1])*w.W+x+d[0]]; l != 0 && sizes[l] >= boathouseLake {
					cands = append(cands, shore{x, y, d[0], d[1]})
				}
			}
		}
	}
	rng.Shuffle(len(cands), func(i, j int) { cands[i], cands[j] = cands[j], cands[i] })
	want := 1 + rng.IntN(boathouseMost)
	used := map[int32]bool{}
	for i := 0; i < len(cands) && i < 4000 && want > 0; i++ {
		c := cands[i]
		l := lab[(c.y+c.dy)*w.W+c.x+c.dx]
		if used[l] {
			continue
		}
		// Open water of the same lake straight out, where the jetty runs.
		deep := true
		for k := 1; k <= boathouseJetty && deep; k++ {
			x, y := c.x+c.dx*k, c.y+c.dy*k
			deep = x > 0 && y > 0 && x < w.W-1 && y < w.H-1 && lab[y*w.W+x] == l
		}
		if !deep {
			continue
		}
		// Its middle a tile back from the shore tile, so its front is the shore line.
		s := w.expanseSite(SiteBoathouse, float32(c.x-c.dx)+.5, float32(c.y-c.dy)+.5, yawStep(math.Atan2(float64(c.dy), float64(c.dx))))
		if w.kept(s.SX, s.SY, 1) || !w.fits(sites, &s) || !clearOf(sites, &s, boathouseHalfL, 5, 14) {
			continue
		}
		s.Guard = uint8(rng.IntN(2)) // unguarded, or a few
		sites = append(sites, s)
		used[l] = true
		want--
	}
	return sites
}

// ringClear reports whether the ground within r of x, y is clear of every site's footprint,
// and within land of a landmark's; and, apart from it, of every site of kind k.
func ringClear(sites []Site, x, y, r, land float32, k SiteKind, apart float32) bool {
	for i := range sites {
		o := &sites[i]
		var d float32
		if solidSite(o.Kind) && o.Kind != SitePlane {
			d = wreckDist(o, x, y)
		} else {
			ox := max(float32(o.X)-x, x-float32(int(o.X)+int(o.W)), 0)
			oy := max(float32(o.Y)-y, y-float32(int(o.Y)+int(o.H)), 0)
			d = sqrt32(ox*ox + oy*oy)
		}
		g := r
		if o.Kind == SitePlane || o.Kind.Walled() && o.Kind != SiteHouse {
			g = land
		}
		if o.Kind == k {
			g = max(g, apart)
		}
		if d < g {
			return false
		}
	}
	return true
}

// survivorCamps lays one or two survivors' camps in open country off the roads, in the middle
// ring or further: the supply tent searched, the ground campRing round it open grass or sand
// for the page's barricades, tents, fire and pickup, and clear of every other site.
func (w *World) survivorCamps(rng *rand.Rand, sites []Site) []Site {
	want := 1 + rng.IntN(campMost)
	const m = sceneryEdge + campRing
	for try := 0; try < 4000 && want > 0; try++ {
		x, y := m+rng.IntN(w.W-2*m), m+rng.IntN(w.H-2*m)
		sx, sy := float32(x)+.5, float32(y)+.5
		tier := tierAt(sx-w.CoreX, sy-w.CoreY)
		if tier < 1 || w.roadWithin(x, y, campRing+3) || w.kept(sx, sy, campRing) || w.nearPad(sx, sy, lootClear+campRing) {
			continue
		}
		open := true
		for dy := -campRing; dy <= campRing && open; dy++ {
			for dx := -campRing; dx <= campRing; dx++ {
				if dx*dx+dy*dy > campRing*campRing {
					continue
				}
				if t := w.At(x+dx, y+dy); t != TGrass && t != TSand {
					open = false
					break
				}
			}
		}
		if !open || !ringClear(sites, sx, sy, campRing+2, campRing+14, SiteSurvivorCamp, campApart) {
			continue
		}
		s := w.expanseSite(SiteSurvivorCamp, sx, sy, rng.IntN(256))
		if !w.fits(sites, &s) {
			continue
		}
		// Its former owners, asleep round it: a guard of its ring, now and then one over.
		g := rollGuard(rng, tier, SiteDefs[SiteSurvivorCamp].Guard)
		if g < 3 && rng.IntN(3) == 0 {
			g++
		}
		s.Guard = g
		sites = append(sites, s)
		want--
	}
	return sites
}

// waterTowers lays one or two water towers, each by a hamlet's houses or a farm's barn where
// it can, its pump hut one or two tiles from its legs, the hut's door away from the tower. A
// tower is laid only with its hut.
func (w *World) waterTowers(rng *rand.Rand, sites []Site) []Site {
	var homes []int
	for i := range sites {
		if k := sites[i].Kind; k == SiteBarn || k == SiteHouse && sites[i].Tier > 0 {
			homes = append(homes, i)
		}
	}
	want := 1 + rng.IntN(towerMost)
	for try := 0; try < 3000 && want > 0; try++ {
		x, y := float32(sceneryEdge+rng.IntN(w.W-2*sceneryEdge))+.5, float32(sceneryEdge+rng.IntN(w.H-2*sceneryEdge))+.5
		if len(homes) > 0 && try%3 != 2 {
			h := &sites[homes[rng.IntN(len(homes))]]
			a, d := rng.Float64()*2*math.Pi, 6+rng.Float64()*8
			if h.Kind == SiteBarn {
				d += farmR // past the yard the page dresses
			}
			x, y = h.SX+float32(math.Cos(a)*d), h.SY+float32(math.Sin(a)*d)
		}
		t := w.expanseSite(SiteWaterTower, x, y, rng.IntN(256))
		if dx, dy := t.SX-w.CoreX, t.SY-w.CoreY; dx*dx+dy*dy < (BuildRadius+millBase)*(BuildRadius+millBase) {
			continue
		}
		if w.roadUnder(&t, 2) || w.railDist(t.SX, t.SY) < railVerge+2 || !w.fits(sites, &t) || !clearOf(sites, &t, 1, 4, 14) {
			continue
		}
		apart := true
		for i := range sites {
			if o := &sites[i]; o.Kind == SiteWaterTower && hypot32(o.SX-t.SX, o.SY-t.SY) < towerApart {
				apart = false
			}
		}
		if !apart {
			continue
		}
		hut, ok := w.pumpHut(rng, sites, &t)
		if !ok {
			continue
		}
		sites = append(sites, t, hut)
		want--
	}
	return sites
}

// pumpHut finds a spot for water tower t's pump hut, one or two tiles from its legs.
func (w *World) pumpHut(rng *rand.Rand, sites []Site, t *Site) (Site, bool) {
	a0 := rng.Float64() * 2 * math.Pi
	with := append(sites[:len(sites):len(sites)], *t)
	for k := 0; k < 8; k++ {
		a := a0 + float64(k)*math.Pi/4
		for _, d := range [...]float64{3, 3.5, 4} {
			h := w.expanseSite(SitePumpHut, t.SX+float32(math.Cos(a)*d), t.SY+float32(math.Sin(a)*d), 0)
			h.Yaw = stepYaw(yawStep(math.Atan2(float64(h.SY-t.SY), float64(h.SX-t.SX))))
			if g := boxGap(t, &h); g < .9 || g > 2.2 {
				continue
			}
			if w.roadUnder(&h, 1) || !w.fits(with, &h) || !clearOf(sites, &h, .7, 3, 12) {
				continue
			}
			return h, true
		}
	}
	return Site{}, false
}

// campPost is somewhere inside a survivors' camp's barricades for one of its former owners.
func (w *World) campPost(s *Site) (float32, float32) {
	a := w.rng.Float64() * 2 * math.Pi
	d := 2 + w.rng.Float64()*(campRing-3)
	return s.SX + float32(math.Cos(a)*d), s.SY + float32(math.Sin(a)*d)
}
