package game

import (
	"math"
	"math/rand/v2"
)

// The army came this far and no further: its wrecked carriers (SiteAPC) and burnt-out battle
// tanks lie far out on the roads and in the fields, its helicopters (SiteHeli) came down in
// open country, and the farmland's old stone windmills (SiteWindmill) still stand. The APC and
// the helicopter are searched like a wreck; the tank and the windmill are scenery (Scenery):
// never searched, guarded or counted. All four are solid to survivors, a box the size of the
// model (wreckHalf) or the windmill's round tower; creeps climb over, as they do any wreck.
//
// They are laid after every other site, from a generator of their own, so the rest of a
// seed's map comes out as it was: on open ground a survivor can reach, off the helipad, well
// clear of the base, every other site and the landmarks, and never closing a way.

// windmillRadius is a windmill tower's radius at its foot, in tiles.
const windmillRadius = 1.1

const (
	sceneryGap   = 7  // tiles from a new site's footprint to another site's box, at the least
	landmarkGap  = 18 // and to a landmark's: its walls, yards and ground reach past its box
	sceneryApart = 40 // tiles between two of a kind
	millBase     = 24 // tiles a windmill keeps past the build radius
	sceneryEdge  = 8  // tiles from the map's edge
	sceneryTries = 6000
)

// sceneryWant is what is laid, in order: whether it stands on a road (laid along it, as a
// wreck is) or in open country well off one (offRoad tiles at the least), and how many.
type sceneryWant struct {
	kind    SiteKind
	road    bool
	offRoad int
	n       int
}

// sceneryLook is how far past its solid box a model reaches, along and across, so its gun,
// tail boom or sails are not laid into rock or trees.
func sceneryLook(k SiteKind) (float32, float32) {
	switch k {
	case SiteBattleTank:
		return 1, .2 // the gun
	case SiteHeli:
		return 2.6, .4 // the tail boom, the blades
	case SiteWindmill:
		return .4, .4
	}
	return .3, .2
}

// placeScenery adds the army's wrecks and the windmills to sites.
func (w *World) placeScenery(sites []Site) []Site {
	rng := rand.New(rand.NewPCG(w.Seed, 0x5ce7))
	reach := func(x, y float32) bool {
		return CanStand(w, x, y) && w.flow.dist[int(y)*w.W+int(x)] < unreachable
	}
	// Helicopters by the map's size, one more on half of them; windmills one to three. The
	// counts grew a little under the ground past the middle ring when the map went from 480
	// by 300 to 640 by 400, leaving the rim room for the far-out places.
	helis := min(1+w.W*w.H/100000+rng.IntN(2), 4)
	wants := []sceneryWant{
		{SiteAPC, true, 0, 6},
		{SiteBattleTank, true, 0, 5},
		{SiteBattleTank, false, 3, 3},
		{SiteHeli, false, 6, helis},
		{SiteWindmill, false, 3, 1 + rng.IntN(3)},
	}
	// A windmill stands by a hamlet's fields when it can: near a house out of town.
	var homes []int
	for i := range sites {
		if sites[i].Kind == SiteHouse && sites[i].Tier > 0 {
			homes = append(homes, i)
		}
	}
	for _, want := range wants {
		k := want.kind
		hl, hw := wreckHalf(k)
		for try, got := 0, 0; try < sceneryTries && got < want.n; try++ {
			x, y := sceneryEdge+rng.IntN(w.W-2*sceneryEdge), sceneryEdge+rng.IntN(w.H-2*sceneryEdge)
			if k == SiteWindmill && len(homes) > 0 && try%3 != 2 {
				h := &sites[homes[rng.IntN(len(homes))]]
				a, d := rng.Float64()*2*math.Pi, 7+rng.Float64()*12
				x, y = int(h.SX+float32(math.Cos(a)*d)), int(h.SY+float32(math.Sin(a)*d))
				if x < sceneryEdge || y < sceneryEdge || x >= w.W-sceneryEdge || y >= w.H-sceneryEdge {
					continue
				}
			}
			sx, sy := float32(x)+.5, float32(y)+.5
			dx, dy := sx-w.CoreX, sy-w.CoreY
			tier := tierAt(dx, dy)
			if k == SiteWindmill {
				if dx*dx+dy*dy < (BuildRadius+millBase)*(BuildRadius+millBase) {
					continue
				}
			} else if tier == 0 {
				continue // out past the middle ring, where the army fell back to
			}
			if want.road != (w.At(x, y) == TDirt) || want.offRoad > 0 && w.roadWithin(x, y, want.offRoad) {
				continue
			}
			yaw := float32(hash01(uint64(len(sites))*0x2545f4914f6cdd1d^w.Seed^0x5ce7) * 2 * math.Pi)
			if want.road {
				yaw = w.wreckYaw(len(sites), x, y)
			}
			s := Site{Kind: k, X: int16(x), Y: int16(y), W: 1, H: 1, SX: sx, SY: sy, Tier: tier, Yaw: yaw}
			if w.nearPad(sx, sy, lootClear+hl) || w.kept(sx, sy, hl+2) || !sceneryClear(sites, &s, hl) || !w.openUnder(&s, hl, hw) || !reach(sx, sy) || w.wreckCutsWay(&s) {
				continue
			}
			if k.Lootable() {
				s.Guard = rollGuard(rng, tier, SiteDefs[k].Guard)
			}
			sites = append(sites, s)
			got++
		}
	}
	return sites
}

// rollGuard is a guard level for a site in tier t, no less than least, by guardOdds.
func rollGuard(rng *rand.Rand, t uint8, least uint8) uint8 {
	wt := guardOdds[t]
	g, r := uint8(0), rng.IntN(wt[0]+wt[1]+wt[2]+wt[3])
	for g < 3 && r >= wt[g] {
		r -= wt[g]
		g++
	}
	return max(g, least)
}

// roadWithin reports whether there is road within r tiles of tile x, y.
func (w *World) roadWithin(x, y, r int) bool {
	for ty := y - r; ty <= y+r; ty++ {
		for tx := x - r; tx <= x+r; tx++ {
			if w.At(tx, ty) == TDirt {
				return true
			}
		}
	}
	return false
}

// sceneryClear reports whether s, hl tiles long either way, keeps its distance from every
// site: sceneryGap from one's box, landmarkGap from a landmark's, sceneryApart from another of
// its kind.
func sceneryClear(sites []Site, s *Site, hl float32) bool {
	for i := range sites {
		o := &sites[i]
		gap := float32(sceneryGap)
		if o.Kind == SitePlane || o.Kind.Walled() && o.Kind != SiteHouse {
			gap = landmarkGap
		}
		if o.Kind == s.Kind {
			gap = max(gap, sceneryApart)
		}
		ox := max(float32(o.X)-s.SX, s.SX-float32(int(o.X)+int(o.W)), 0)
		oy := max(float32(o.Y)-s.SY, s.SY-float32(int(o.Y)+int(o.H)), 0)
		if ox*ox+oy*oy < (gap+hl)*(gap+hl) {
			return false
		}
	}
	return true
}

// openUnder reports whether all the ground under s's model, its solid box grown by how far
// the model reaches past it, is open grass, road or sand.
func (w *World) openUnder(s *Site, hl, hw float32) bool {
	la, lc := sceneryLook(s.Kind)
	r := hl + la + 1
	for py := s.SY - r; py <= s.SY+r; py += .25 {
		for px := s.SX - r; px <= s.SX+r; px += .25 {
			var in bool
			if s.Kind == SiteWindmill {
				dx, dy := px-s.SX, py-s.SY
				in = dx*dx+dy*dy <= (hl+la)*(hl+la)
			} else {
				in = boxDist(s.SX, s.SY, s.Yaw, hl+la, hw+lc, px, py) == 0
			}
			if !in {
				continue
			}
			switch w.At(int(math.Floor(float64(px))), int(math.Floor(float64(py)))) {
			case TGrass, TDirt, TSand:
			default:
				return false
			}
		}
	}
	return true
}
