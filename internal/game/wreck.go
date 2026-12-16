package game

import "math"

// Wrecks are solid: a survivor walks round a car, not through it. Each lies along its road
// (Site.Yaw, sent to clients so the model lies the same way) as a box the size of the model,
// and a grid of the tiles each covers keeps the checks cheap. Creeps still pass, as they
// always have: they climb over.

// wreckHalf is half a wreck's length and width in tiles, by kind, from the client's models.
func wreckHalf(k SiteKind) (float32, float32) {
	switch k {
	case SitePickup:
		return .9, .46
	case SitePolice:
		return .84, .45
	case SiteAmbulance:
		return 1, .47
	case SiteBus:
		return 1.55, .54
	case SiteArmy:
		return 1.2, .5
	case SiteFire:
		return 1.45, .52
	case SiteArmored:
		return 1.05, .5
	case SiteCamper:
		return 1.25, .52
	case SiteMoto:
		return .5, .3
	case SiteAPC:
		return 1.15, .52
	case SiteBattleTank:
		return 1.3, .62
	case SiteHeli:
		return 1.5, .6 // the fuselage; the tail boom and the rotor blades are only looks
	case SiteWindmill:
		return windmillRadius, windmillRadius
	// The expanse's (expanse.go), from the client's models; the mast and the silo round.
	case SiteBase:
		return 0, 0 // not solid: its walls are
	case SiteWagon:
		return 1.6, .5
	case SiteLoco:
		return 1.75, .55
	case SiteBunker:
		return 1.2, .9
	case SiteMast:
		return mastRadius, mastRadius
	case SiteBarn:
		return 2.2, 1.5
	case SiteSilo:
		return siloRadius, siloRadius
	case SiteTractor:
		return .85, .5
	case SiteCabin:
		return 1.4, 1.1
	case SiteLookout:
		return .7, .7
	case SiteDigger:
		return 1.3, .6
	case SitePylon:
		return .8, .8
	case SiteSubstation:
		return 1.6, 1.2
	// The deck's small places (smallsites.go), for the page's placeholders and the models
	// that will take their place.
	case SiteBoathouse:
		return boathouseHalfL, boathouseHalfW
	case SiteSurvivorCamp:
		return 1.3, 1
	case SiteWaterTower:
		return 1, 1
	case SitePumpHut:
		return .7, .6
	// The deck's later big places (bigsites.go): half lengths and half widths, +x the front,
	// as the models are built.
	case SiteCrane:
		return 1.2, 1.2
	case SiteCarStack:
		return 1.6, .9
	case SiteYardOffice:
		return 1.4, 1
	case SiteFerrisWheel:
		return 2.4, .8
	case SiteCarousel:
		return 1.6, 1.6
	case SiteBooth:
		return .7, 1
	case SiteFairGen:
		return .6, .5
	case SiteMillShed:
		return 2, 1.2
	case SiteToolShed:
		return .8, .7
	case SiteLogPile:
		return 1.6, .8
	}
	return .82, .44
}

// wreckYaw lays a wreck along the road under it, give or take, either way round: the road
// runs the way more of the tiles beside it are dirt. A hash rather than the map's generator,
// so the rest of the map comes out the same.
func (w *World) wreckYaw(i, x, y int) float32 {
	along, across := 0, 0
	for d := 1; d <= 2; d++ {
		for _, s := range [2]int{-d, d} {
			if w.At(x+s, y) == TDirt {
				along++
			}
			if w.At(x, y+s) == TDirt {
				across++
			}
		}
	}
	h := hash01(uint64(i)*0x9e3779b97f4a7c15 ^ w.Seed)
	yaw := (h - .5) * .7 // a little askew
	if across > along {
		yaw += math.Pi / 2
	}
	if hash01(uint64(i)*0xbf58476d1ce4e5b9^w.Seed^0x5a5a) < .5 {
		yaw += math.Pi
	}
	return float32(yaw)
}

func hash01(x uint64) float64 {
	x ^= x >> 31
	x *= 0x94d049bb133111eb
	x ^= x >> 29
	x *= 0xbf58476d1ce4e5b9
	x ^= x >> 32
	return float64(x>>11) / float64(1<<53)
}

// wreckDist is how far x, y is from wreck s's box, 0 inside it; for the plane, from its
// hull or its tail; for a windmill, from its round tower.
func wreckDist(s *Site, x, y float32) float32 {
	switch s.Kind {
	case SitePlane:
		return planeDist(s, x, y)
	case SiteWindmill, SiteMast, SiteSilo, SiteCarousel:
		r, _ := wreckHalf(s.Kind)
		dx, dy := x-s.SX, y-s.SY
		return max(sqrt32(dx*dx+dy*dy)-r, 0)
	}
	hl, hw := wreckHalf(s.Kind)
	return boxDist(s.SX, s.SY, s.Yaw, hl, hw, x, y)
}

// wreckDistFrom is wreckDist for s, for asking of many points: a box's turn is taken once.
func wreckDistFrom(s *Site) func(x, y float32) float32 {
	switch s.Kind {
	case SitePlane, SiteWindmill, SiteMast, SiteSilo, SiteCarousel:
		return func(x, y float32) float32 { return wreckDist(s, x, y) }
	}
	hl, hw := wreckHalf(s.Kind)
	c, sn := float32(math.Cos(float64(s.Yaw))), float32(math.Sin(float64(s.Yaw)))
	return func(x, y float32) float32 {
		dx, dy := x-s.SX, y-s.SY
		u, v := abs32(dx*c+dy*sn)-hl, abs32(-dx*sn+dy*c)-hw
		u, v = max(u, 0), max(v, 0)
		return sqrt32(u*u + v*v)
	}
}

// solidSite reports whether a survivor walks round a site: a wreck, the plane, one of the
// army's wrecks and the windmills out in the wilds (scenery.go), or one of the expanse's
// places but the base, whose walls are what stands (expanse.go), or one of the deck's small
// places (smallsites.go).
func solidSite(k SiteKind) bool {
	return k.Wreck() || k == SitePlane || k >= SiteAPC && k <= SiteWindmill || k >= SiteWagon && k <= SiteLogPile && !k.Yard()
}

// The round ones' radii at the foot: the radio mast's and the grain silo's.
const (
	mastRadius = .7
	siloRadius = .8
)

// wreckSlots is how many solid sites one tile of wreckGrid holds: two, so a derailed train's
// wagons can stand close along their line, each tile between two of them knowing both.
const wreckSlots = 2

func abs32(v float32) float32 {
	if v < 0 {
		return -v
	}
	return v
}

// wreckGrid is, per tile, wreckSlots of 1 + the index of a wreck whose box (grown by a
// survivor's radius) reaches into it, or 0, the first in the site list first. Wrecks are
// placed four tiles clear of every other site, and the plane's scar keeps them off it; a
// train's wagons, closer, never more than two to a tile (expanse.go). Built on first use,
// since a client's replica of the world has its sites only after the welcome.
func (w *World) wreckGrid() []int16 {
	if w.wrecks != nil && w.wrecksFor == len(w.Sites) {
		return w.wrecks
	}
	g := make([]int16, wreckSlots*w.W*w.H)
	for i := range w.Sites {
		s := &w.Sites[i]
		if !solidSite(s.Kind) {
			continue
		}
		hl, _ := wreckHalf(s.Kind)
		if s.Kind == SitePlane {
			hl = planeReach
		}
		r := int(hl+PlayerRadius) + 1
		for ty := int(s.SY) - r; ty <= int(s.SY)+r; ty++ {
			for tx := int(s.SX) - r; tx <= int(s.SX)+r; tx++ {
				if tx < 0 || ty < 0 || tx >= w.W || ty >= w.H {
					continue
				}
				// The nearest point of the tile to the box decides.
				nx := min(max(s.SX, float32(tx)), float32(tx+1))
				ny := min(max(s.SY, float32(ty)), float32(ty+1))
				if wreckDist(s, nx, ny) < PlayerRadius+.75 {
					c := wreckSlots * (ty*w.W + tx)
					if g[c] != 0 {
						c++ // the second slot; a third would take it over
					}
					g[c] = int16(i + 1)
				}
			}
		}
	}
	w.wrecks, w.wrecksFor = g, len(w.Sites)
	return g
}

// pumpBody is a fuel pump's half width; a survivor walks round a standing one like a wreck.
const pumpBody = .3

// tankBody is the same for one of the plane's engines.
const tankBody = .55

// wreckAt reports whether a survivor's middle at x, y would be inside a wreck or a standing
// fuel pump.
func (w *World) wreckAt(x, y float32) bool {
	for _, i := range w.pumps() {
		s := &w.Sites[i]
		if !s.Kind.Explosive() {
			continue // the crane and the log pile stand in wreckGrid as any solid site
		}
		b := float32(pumpBody)
		if s.Kind == SiteTank {
			b = tankBody
		}
		if dx, dy := abs32(x-s.SX), abs32(y-s.SY); !s.Searched && dx < b+PlayerRadius && dy < b+PlayerRadius {
			return true
		}
	}
	tx, ty := int(math.Floor(float64(x))), int(math.Floor(float64(y)))
	if tx < 0 || ty < 0 || tx >= w.W || ty >= w.H {
		return false
	}
	g := w.wreckGrid()
	for c := wreckSlots * (ty*w.W + tx); c < wreckSlots*(ty*w.W+tx+1); c++ {
		if i := g[c]; i > 0 && wreckDist(&w.Sites[i-1], x, y) < PlayerRadius {
			return true
		}
	}
	return false
}

// wreckBlocker is a Blocker with wrecks; the world is one.
type wreckBlocker interface {
	wreckAt(x, y float32) bool
}

// siteReached reports whether a survivor at x, y is close enough to search site s: by a
// wreck's side, or within reach of anything else's spot.
func siteReached(s *Site, x, y float32) bool {
	if solidSite(s.Kind) {
		return wreckDist(s, x, y) <= PlayerRadius+.5
	}
	dx, dy := s.SX-x, s.SY-y
	return dx*dx+dy*dy <= lootReach*lootReach
}

// wreckCutsWay reports whether wreck s, were it placed, would split the ground round it a
// survivor can walk into parts that each run out of the neighbourhood: a car across a
// narrow track or a gap between rocks, with the way on only over it. It walks a fine grid
// of survivor positions a few tiles round the wreck; a pocket the wreck closes off that
// doesn't lead anywhere doesn't count.
func (w *World) wreckCutsWay(s *Site) bool {
	const (
		reach = 4   // tiles round the wreck looked at
		step  = .25 // grid spacing, in tiles
		n     = 2*reach/step + 1
	)
	var ground Blocker = groundOnly{w}
	// Where a survivor can stand on the ground alone, asked once a point, and where still
	// with the wreck there.
	var stand, free [n * n]bool
	ox, oy := s.SX-reach, s.SY-reach
	dist := wreckDistFrom(s)
	for j := 0; j < n; j++ {
		for i := 0; i < n; i++ {
			x, y := ox+float32(i)*step, oy+float32(j)*step
			stand[j*n+i] = CanStand(ground, x, y)
			// A little margin round the wreck, so a squeeze the grid can't see is closed.
			free[j*n+i] = stand[j*n+i] && dist(x, y) >= PlayerRadius+.1
		}
	}
	// Each part of the ground before the wreck may hold one part that reaches the edge after.
	var before, after [n * n]int16
	stack := make([]int, 0, 64)
	flood := func(lab *[n * n]int16, ok func(int) bool, from int, id int16) (edge bool) {
		stack = append(stack[:0], from)
		lab[from] = id
		for len(stack) > 0 {
			c := stack[len(stack)-1]
			stack = stack[:len(stack)-1]
			ci, cj := c%n, c/n
			if ci == 0 || cj == 0 || ci == n-1 || cj == n-1 {
				edge = true
			}
			for _, d := range [4][2]int{{1, 0}, {-1, 0}, {0, 1}, {0, -1}} {
				ni, nj := ci+d[0], cj+d[1]
				if ni < 0 || nj < 0 || ni >= n || nj >= n {
					continue
				}
				if m := nj*n + ni; lab[m] == 0 && ok(m) {
					lab[m] = id
					stack = append(stack, m)
				}
			}
		}
		return edge
	}
	var id int16
	for c := range before {
		if before[c] == 0 && stand[c] {
			id++
			flood(&before, func(m int) bool { return stand[m] }, c, id)
		}
	}
	var ways [n*n + 1]int8
	id = 0
	for c := range after {
		if after[c] == 0 && free[c] {
			id++
			if flood(&after, func(m int) bool { return free[m] }, c, id) {
				if ways[before[c]]++; ways[before[c]] > 1 {
					return true
				}
			}
		}
	}
	return false
}

// groundOnly is a Blocker without the world's wrecks.
type groundOnly struct{ Blocker }
