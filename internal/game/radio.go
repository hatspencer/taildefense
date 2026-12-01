package game

import (
	"errors"
	"math"
	"math/rand/v2"
	"strings"
)

// The radio station: one on every map, far out and well away from the military base and the
// derailed train, a red-and-white lattice mast on its guys in a clearing, its bunker a few
// tiles off. The bunker is searched like a lair: something rare or better, with good odds of
// more, and a crate of rounds. The mast is a switch, thrown as the church's bell is rung
// (church.go): the radio still reaches the army, and a Huey brings a crate down on the base's
// helipad; but the dead hear it too, a pack the size of a share of the wave comes in out of
// sight to the mast and the wanderers about it are drawn to it. Thrown once, it cools a long
// while before it can be thrown again.

const (
	radioR     = 9   // tiles round the mast cleared of trees and rock
	radioApart = 90  // from the military base's middle, at the least
	radioRoad  = 6   // no road within this of the mast
	bunkerLo   = 4.5 // the bunker stands this far from the mast's foot
	bunkerHi   = 7   // and no further

	mastCall               = 45  // seconds the dead keep coming to the mast
	mastRest               = 360 // seconds from throwing the switch until it can be thrown again
	mastDrop               = 30  // seconds from the switch to the crate on the base's helipad
	mastDraw               = 60  // tiles round the mast the wanderers hear it from
	mastNear               = 30  // the pack comes in at least this far from the mast
	mastFar                = 42  // and at most
	radioGold              = .6  // of a supply drop's gold the radioed crate holds
	mastPacks              = 3   // the pack comes in as this many groups
	mastWaveK              = 1.5 // creeps a wave in the pack, over mastPackLo
	mastPackLo, mastPackHi = 8, 48
)

// radioStation clears the radio station's ground far out, away from the roads, the landmarks
// and the military base: a round clearing for the mast, its guys and its bunker.
func radioStation(t []Tile, w, h int, rng *rand.Rand, road []bool, houses []ruin) []ruin {
	bx, by := -1, -1
	for _, r := range houses {
		if r.base {
			bx, by = r.x+r.w/2, r.y+r.h/2
		}
	}
	open := openFromMiddle(t, w, h)
	cx, cy := w/2, h/2
	mx, my, bestScore := 0, 0, math.MaxInt
	for try := 0; try < 500; try++ {
		x, y := radioR+8+rng.IntN(w-2*radioR-16), radioR+8+rng.IntN(h-2*radioR-16)
		d := math.Hypot(float64(x-cx), float64(y-cy))
		if d < expanseNear || clashes(houses, x-radioR, y-radioR, x+radioR, y+radioR, 12) || roadNear(road, w, h, x, y, radioRoad) {
			continue
		}
		if bx >= 0 && math.Hypot(float64(x-bx), float64(y-by)) < radioApart {
			continue
		}
		score, ok := siteScore(t, w, open, road, rng, x, y, radioR)
		if !ok {
			continue
		}
		if d < tierFar {
			score += 600 * 64
		}
		if score < bestScore {
			mx, my, bestScore = x, y, score
		}
	}
	if bestScore == math.MaxInt {
		return houses
	}
	houses = raze(t, w, houses, mx-radioR, my-radioR, mx+radioR, my+radioR)
	for dy := -radioR; dy <= radioR; dy++ {
		for dx := -radioR; dx <= radioR; dx++ {
			if i := (my+dy)*w + mx + dx; dx*dx+dy*dy <= radioR*radioR && (t[i].Solid() || t[i] == TDirt) {
				t[i] = TGrass
			}
		}
	}
	return append(houses, ruin{radio: true, x: mx - radioR, y: my - radioR, w: 2*radioR + 1, h: 2*radioR + 1, cx: mx, cy: my})
}

// radioSites lays the mast in the middle of its clearing and the bunker a few tiles off it,
// its blast door towards the mast and the camera's side (+y), between two of the mast's guys
// (the page's legs stand at 30, 150 and 270 degrees from its cabinet), the cabinet turned
// towards the camera as far as that allows.
func (w *World) radioSites(rng *rand.Rand, sites []Site, r ruin) []Site {
	for try := 0; try < 24; try++ {
		// The bunker's bearing from the mast: away from the camera, give or take 40 degrees.
		b := -math.Pi/2 + (rng.Float64()*2-1)*.7
		// A gap between the guys lies at 90 and at 210 degrees round from the cabinet; of the
		// two cabinet headings that put one on the bunker, the one nearer the camera.
		ya, yb := b-math.Pi/2, b+math.Pi*5/6
		yaw := ya
		if math.Sin(yb) > math.Sin(ya) {
			yaw = yb
		}
		mx, my := float32(r.cx)+.5, float32(r.cy)+.5
		if try >= 12 {
			mx, my = mx+float32(rng.IntN(5)-2), my+float32(rng.IntN(5)-2)
		}
		mast := w.expanseSite(SiteMast, mx, my, yawStep(yaw))
		if !w.fits(sites, &mast) || !clearOf(sites, &mast, mastRadius, 6, 14) {
			continue
		}
		d := bunkerLo + rng.Float64()*(bunkerHi-bunkerLo)
		bk := w.expanseSite(SiteBunker, mast.SX+float32(math.Cos(b)*d), mast.SY+float32(math.Sin(b)*d), 0)
		// The door (its +x) at the mast.
		bk.Yaw = stepYaw(yawStep(math.Atan2(float64(mast.SY-bk.SY), float64(mast.SX-bk.SX))))
		if !w.fits(sites, &bk) || !clearOf(sites, &bk, 1.2, 4, 12) || boxGap(&mast, &bk) < 2.5 {
			continue
		}
		bk.Guard = SiteDefs[SiteBunker].Guard
		return append(sites, mast, bk)
	}
	return sites
}

// searchBunker turns the radio bunker out: something rare or better off its shelves, the
// signallers' kit first, and a crate of rounds for the gun in hand.
func (w *World) searchBunker(p *Player, s *Site) {
	r := max(RollRarity(w.rng.Float64(), w.Luck(p, s)), Rare)
	got := []string{w.grant(p, r, FavorGear)}
	if g, ok := w.giveUpgrade(p, p.Cur, 1); ok {
		got = append(got, g)
	} else {
		got = append(got, w.grant(p, Good, FavorNone))
	}
	p.Dry = 0
	w.Blasts = append(w.Blasts, Blast{s.SX, s.SY, 1.5, 5})
	w.note(1, "%s turned out the radio bunker: %s  ·  %s", p.Name, strings.Join(got, " and "), rarityNames[r])
}

// mast is the radio mast's switch: the dead it calls and its cooling.
type mast struct {
	flow       flowField
	site       int
	call, rest float32
}

// errMastResting is throwing the switch while the set still cools.
var errMastResting = errors.New("the radio is still cooling: the mast's switch can't be thrown again yet")

// BlastMast is the mast's switch thrown, at its foot.
const BlastMast = 24

// throwSwitch is p's hand on the mast's switch, site si: a crate is called down on the
// military base's helipad (beside the mast, on a map without a base), and the dead come.
func (w *World) throwSwitch(p *Player, si int) {
	s := &w.Sites[si]
	s.Searched = true
	m := &w.mast
	m.site, m.call, m.rest = si, mastCall, mastRest
	if m.flow.dist == nil {
		m.flow.init(w.W, w.H)
	}
	// They gather round the mast's foot.
	w.goals = w.goals[:0]
	for dy := -2; dy <= 2; dy++ {
		for dx := -2; dx <= 2; dx++ {
			x, y := int(s.SX)+dx, int(s.SY)+dy
			if dx*dx+dy*dy <= 5 && x > 0 && y > 0 && x < w.W-1 && y < w.H-1 && !w.At(x, y).Solid() {
				w.goals = append(w.goals, int32(y*w.W+x))
			}
		}
	}
	w.fillFlow(&m.flow, w.goals)
	w.flowDirt = true // goals was the generator's field's too
	dx, dy, where := w.radioDrop(s)
	w.dropTo(dx, dy, mastDrop, true)
	w.callPack(s)
	for i := range w.Creeps {
		c := &w.Creeps[i]
		if ox, oy := c.X-s.SX, c.Y-s.SY; c.HP > 0 && c.Wander && ox*ox+oy*oy < mastDraw*mastDraw {
			c.called = true
		}
	}
	w.Blasts = append(w.Blasts, Blast{s.SX, s.SY, 24, BlastMast})
	w.note(2, "%s threw the mast's switch: a supply drop is on its way to %s, and the dead heard it too", p.Name, where)
}

// radioDrop is where the mast's crate comes down: the middle of the military base's helipad,
// or on a map without one, open ground a few tiles from the mast.
func (w *World) radioDrop(m *Site) (float32, float32, string) {
	for i := range w.Sites {
		b := &w.Sites[i]
		if b.Kind != SiteBase {
			continue
		}
		var x, y float32
		pad := baseCells['p']
		for _, c := range pad {
			px, py := baseAt(b, c)
			x, y = x+px, y+py
		}
		return x / float32(len(pad)), y / float32(len(pad)), "the base"
	}
	for r := float32(4); r < 12; r++ {
		for k := 0; k < 16; k++ {
			a := float64(k) / 16 * 2 * math.Pi
			x, y := m.SX+r*float32(math.Cos(a)), m.SY+r*float32(math.Sin(a))
			if CanStand(w, x, y) && w.reachable(x, y) {
				return float32(int(x)) + .5, float32(int(y)) + .5, "the mast"
			}
		}
	}
	return m.SX, m.SY + 2, "the mast"
}

// callPack brings in the pack the mast calls: a share of the wave, in a few groups out of
// sight of every survivor, mastNear to mastFar tiles from the mast with a way to it, wanderers
// that walk to it and stay about it after.
func (w *World) callPack(s *Site) {
	n := int(math.Round(float64(mastPackLo+mastWaveK*float32(w.Wave)) * float64(w.diff().Count)))
	n = min(max(n, mastPackLo), mastPackHi)
	for g := 0; g < mastPacks && n > 0; g++ {
		want := (n + mastPacks - 1 - g) / (mastPacks - g)
		for try := 0; try < 40; try++ {
			a := w.rng.Float64() * 2 * math.Pi
			d := mastNear + w.rng.Float64()*(mastFar-mastNear)
			x, y := s.SX+float32(math.Cos(a)*d), s.SY+float32(math.Sin(a)*d)
			if x < 2 || y < 2 || x > float32(w.W-2) || y > float32(w.H-2) {
				continue
			}
			if ok, _ := w.creepFree(x, y); !ok || w.mast.flow.dist[int(y)*w.W+int(x)] >= unreachable || w.nearestPlayer(x, y, wanderAway) != nil {
				continue
			}
			got := 0
			for j := 0; j < want*3 && got < want; j++ {
				px, py := x+(w.rng.Float32()*2-1)*packSpread, y+(w.rng.Float32()*2-1)*packSpread
				if ok, _ := w.creepFree(px, py); !ok {
					continue
				}
				if !w.SpawnCreep(w.packKind(), px, py) {
					return
				}
				c := &w.Creeps[len(w.Creeps)-1]
				c.Wander, c.HX, c.HY, c.called = true, px, py, true
				got++
			}
			n -= got
			break
		}
	}
}

// packKind is one of the mast's pack: walkers mostly, runners from the third wave, spitters
// from the sixth, now and then a brute from the eighth.
func (w *World) packKind() CreepKind {
	switch r := w.rng.IntN(20); {
	case w.Wave >= 8 && r == 0:
		return CBrute
	case w.Wave >= 6 && r < 3:
		return CSpitter
	case w.Wave >= 3 && r < 8:
		return CRunner
	}
	return CWalker
}

// stepMast counts the mast down: when the call ends the dead it brought lose interest and
// wander where they stand, and when the set has cooled the switch can be thrown again.
func (w *World) stepMast() {
	m := &w.mast
	if m.call > 0 {
		if m.call -= Dt; m.call <= 0 {
			for i := range w.Creeps {
				if c := &w.Creeps[i]; c.called {
					c.called = false
					c.HX, c.HY = c.X, c.Y
				}
			}
			w.note(0, "the radio mast has gone quiet")
		}
	}
	if m.rest > 0 {
		if m.rest -= Dt; m.rest <= 0 && m.site < len(w.Sites) {
			w.Sites[m.site].Searched = false
			w.note(0, "the radio mast's set has cooled: its switch can be thrown again")
		}
	}
}
