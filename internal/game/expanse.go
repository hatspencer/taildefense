package game

import (
	"math"
	"math/rand/v2"
)

// The expanse: the places out on the rim of the 640 by 400 map, past the far ring where the map
// allows, that pay for the walk there. A farmstead in open country (a barn searched quickly for a
// good find and a medkit, its silo behind, a tractor, a windmill by its fields); hunters' cabins
// in clearings cut deep in the forest, a path out to each; rangers' lookouts at the forests'
// edges; a quarry pit ringed by boulders with its digger on the floor; a power line of pylons
// marching edge to edge past its substation; and a railway across one side of the map, a
// freight train derailed on it, its wagons each searched like a crate with a better table.
//
// The ground they need is cut where the map's tiles are made (generate: quarry, cabins, farms,
// railway, each after the landmarks, from a generator of their own), and their sites are laid
// after every other site (placeExpanse), from another, on reachable open ground clear of the
// rest, never closing a way. Every one but the base covers one tile, sx, sy its middle, and is
// solid to survivors as its model's box (wreckHalf) at its yaw, a whole step of 1/256 of a turn
// so a client's copy of it, which travels as one byte, is the host's to the bit.

// stepYaw is the heading of k 256ths of a turn, worked out as a client decodes it.
func stepYaw(k int) float32 { return float32(k&255) / 256 * 2 * math.Pi }

// yawStep is the nearest whole step to a heading.
func yawStep(a float64) int { return int(math.Round(a/(2*math.Pi)*256)) & 255 }

// expanseNear is how far from the generator a far-out place may stand when the far ring has no
// room for it, and expanseTries how many places are looked at in the far ring before that.
const expanseNear = tierMid + 30

// ---- the railway -------------------------------------------------------------------------

// RailLine is a stretch of railway, as the page draws it (web/src/scene/railplan.ts RailLine):
// the points it runs through, in tiles, every few tiles; the stretches the train tore up, as
// distances along it from its first point; and the dirt roads it crosses, each the distance
// along it of the crossing's middle and its width along the line.
type RailLine struct {
	Pts       [][2]float32
	Torn      [][2]float32
	Crossings []RailCrossing
}

// RailCrossing is a road over the line: At along it, Width along it.
type RailCrossing struct{ At, Width float32 }

const (
	railClear  = tierMid + 18 // the line keeps this far from the generator all along
	railEdge   = 10           // and this far from the map's sides it runs along
	railBed    = 1.5          // tiles either side of its middle laid as the bed: ballast, TFloor
	railBank   = 3            // water filled in either side, the bank it runs on
	railVerge  = 4            // trees and rock cleared either side, for its poles and signals
	railPtStep = 4            // tiles between the points sent
	railFine   = .25          // the step it is laid with
	railKeep   = 6            // tiles round a landmark it keeps off
)

// railQ is a coordinate as it travels: an eighth of a tile.
func railQ(v float64) float32 { return float32(math.Round(v*8) / 8) }

// lengths is how far along the line each of its points is.
func (l *RailLine) lengths() []float32 {
	out := make([]float32, len(l.Pts))
	for i := 1; i < len(l.Pts); i++ {
		dx, dy := l.Pts[i][0]-l.Pts[i-1][0], l.Pts[i][1]-l.Pts[i-1][1]
		out[i] = out[i-1] + sqrt32(dx*dx+dy*dy)
	}
	return out
}

// at is the point s along the line and the way it runs there.
func (l *RailLine) at(lens []float32, s float32) (x, y, dx, dy float32) {
	i := 1
	for i < len(l.Pts)-1 && lens[i] < s {
		i++
	}
	a, b := l.Pts[i-1], l.Pts[i]
	seg := lens[i] - lens[i-1]
	if seg <= 0 {
		return a[0], a[1], 1, 0
	}
	t := min(max((s-lens[i-1])/seg, 0), 1)
	dx, dy = (b[0]-a[0])/seg, (b[1]-a[1])/seg
	return a[0] + (b[0]-a[0])*t, a[1] + (b[1]-a[1])*t, dx, dy
}

// railDist is how far x, y is from the nearest line's middle.
func (w *World) railDist(x, y float32) float32 {
	best := float32(math.MaxFloat32)
	for li := range w.Rails {
		p := w.Rails[li].Pts
		for i := 1; i < len(p); i++ {
			ax, ay, bx, by := p[i-1][0], p[i-1][1], p[i][0], p[i][1]
			dx, dy := bx-ax, by-ay
			l2 := dx*dx + dy*dy
			t := float32(0)
			if l2 > 0 {
				t = min(max(((x-ax)*dx+(y-ay)*dy)/l2, 0), 1)
			}
			ex, ey := ax+dx*t-x, ay+dy*t-y
			best = min(best, ex*ex+ey*ey)
		}
	}
	return sqrt32(best)
}

// railway lays a railway across one side of the map, edge to edge, outside the middle ring all
// along: straight or gently bending, round the landmarks, through as few lakes, woods and
// hamlets as it can. Its bed is ballast (TFloor) three tiles wide, where nothing is laid and
// everything walks; where it crosses a road the road stays; a lake it crosses is filled in to
// a bank; the woods and ruins by it are cleared back for its poles. Returns the houses left
// standing and the line.
func railway(t []Tile, w, h int, rng *rand.Rand, road []bool, houses []ruin) ([]ruin, []RailLine) {
	cx, cy := float64(w)/2, float64(h)/2
	// Where it may not go: near a landmark; and where it would rather not: through a hamlet.
	keep := make([]bool, w*h)
	hamlet := make([]bool, w*h)
	for _, r := range houses {
		m, mask := 0, hamlet
		if r.landmark() {
			m, mask = railKeep, keep
		} else if !r.hamlet {
			continue
		}
		for y := max(0, r.y-m); y < min(h, r.y+r.h+m); y++ {
			for x := max(0, r.x-m); x < min(w, r.x+r.w+m); x++ {
				mask[y*w+x] = true
			}
		}
	}
	// course is the middle of the line at a along it: x along it for a line along the north or
	// south side, y for one along the west or east.
	type course struct {
		horiz             bool
		sgn, off, amp     float64
		wave, ph, slope   float64
		length, across, m float64
	}
	pos := func(c course, a float64) (float64, float64) {
		o := c.sgn*(c.off+c.amp*math.Sin(2*math.Pi*a/c.wave+c.ph)) + c.slope*(a-c.length/2)
		if c.horiz {
			return a, cy + o
		}
		return cx + o, a
	}
	var best course
	bestCost := math.Inf(1)
	for try := 0; try < 80; try++ {
		c := course{horiz: rng.IntN(2) == 0, sgn: float64(1 - 2*rng.IntN(2))}
		c.length, c.across = float64(w), float64(h)
		if !c.horiz {
			c.length, c.across = float64(h), float64(w)
		}
		c.amp = 2 + rng.Float64()*10
		c.wave = c.length * (.7 + rng.Float64()*.9)
		c.ph = rng.Float64() * 2 * math.Pi
		c.slope = (rng.Float64() - .5) * .1
		lo, hi := railClear+c.amp, c.across/2-railEdge-c.amp
		if hi <= lo {
			continue
		}
		c.off = lo + rng.Float64()*(hi-lo)
		cost := 0.
		for a := 0.; a <= c.length && cost < bestCost; a++ {
			x, y := pos(c, a)
			if math.Hypot(x-cx, y-cy) < railClear || x < railEdge && !c.horiz || y < railEdge && c.horiz || x > float64(w-railEdge) && !c.horiz || y > float64(h-railEdge) && c.horiz {
				cost = math.Inf(1)
				break
			}
			for dy := -2; dy <= 2; dy++ {
				for dx := -2; dx <= 2; dx++ {
					tx, ty := int(x)+dx, int(y)+dy
					if tx < 0 || ty < 0 || tx >= w || ty >= h {
						continue
					}
					i := ty*w + tx
					switch {
					case keep[i]:
						cost = math.Inf(1)
					case hamlet[i]:
						cost += 6
					case t[i] == TWater:
						cost += 3
					case t[i] == TRock:
						cost += 2
					case t[i] == TTree:
						cost += .4
					}
				}
			}
		}
		if cost < bestCost {
			best, bestCost = c, cost
		}
	}
	if math.IsInf(bestCost, 1) {
		return houses, nil
	}
	// How far each tile near it is from its middle, and the line's fine points with how far
	// along each is.
	dist := map[int]float32{}
	type fine struct{ x, y, s float64 }
	var pts []fine
	s := 0.
	for a := 0.; a <= best.length+1e-9; a += railFine {
		x, y := pos(best, a)
		if len(pts) > 0 {
			p := pts[len(pts)-1]
			s += math.Hypot(x-p.x, y-p.y)
		}
		pts = append(pts, fine{x, y, s})
		for dy := -railVerge - 1; dy <= railVerge+1; dy++ {
			for dx := -railVerge - 1; dx <= railVerge+1; dx++ {
				tx, ty := int(math.Floor(x))+dx, int(math.Floor(y))+dy
				if tx < 1 || ty < 1 || tx >= w-1 || ty >= h-1 {
					continue
				}
				d := float32(math.Hypot(float64(tx)+.5-x, float64(ty)+.5-y))
				if d > railVerge {
					continue
				}
				if o, ok := dist[ty*w+tx]; !ok || d < o {
					dist[ty*w+tx] = d
				}
			}
		}
	}
	// The houses it runs through or beside come down.
	kept := houses[:0]
	for _, r := range houses {
		hit := false
		for y := r.y; y < r.y+r.h && !hit && !r.landmark(); y++ {
			for x := r.x; x < r.x+r.w; x++ {
				if _, ok := dist[y*w+x]; ok {
					hit = true
					break
				}
			}
		}
		if hit {
			for y := r.y; y < r.y+r.h; y++ {
				for x := r.x; x < r.x+r.w; x++ {
					t[y*w+x] = TGrass
				}
			}
			continue
		}
		kept = append(kept, r)
	}
	houses = kept
	for i, d := range dist {
		switch {
		case d <= railBed && road[i]:
			// The road goes over it.
		case d <= railBed:
			t[i] = TFloor
		case d <= railBank && (t[i] == TWater || t[i] == TDirt && !road[i]):
			t[i] = TSand
		case t[i] == TTree || t[i] == TRock:
			t[i] = TGrass
		}
	}
	// The points sent, every few tiles along it, edge to edge; the roads it crosses.
	l := RailLine{}
	step := int(railPtStep / railFine)
	for i := 0; i < len(pts); i += step {
		l.Pts = append(l.Pts, [2]float32{railQ(pts[i].x), railQ(pts[i].y)})
	}
	if (len(pts)-1)%step != 0 {
		p := pts[len(pts)-1]
		l.Pts = append(l.Pts, [2]float32{railQ(p.x), railQ(p.y)})
	}
	from := -1.
	for i, p := range pts {
		tx, ty := int(math.Floor(p.x)), int(math.Floor(p.y))
		on := tx >= 0 && ty >= 0 && tx < w && ty < h && road[ty*w+tx]
		switch {
		case on && from < 0:
			from = p.s
		case !on && from >= 0:
			to := pts[i-1].s
			l.Crossings = append(l.Crossings, RailCrossing{At: railQ((from + to) / 2), Width: railQ(max(to-from+1, 2.2))})
			from = -1
		}
	}
	return houses, []RailLine{l}
}

// ---- the ground the far-out places need ---------------------------------------------------

// raze knocks down the houses that reach into the box x0, y0 to x1, y1 (the landmarks stand),
// leaving grass, and returns those left.
func raze(t []Tile, w int, houses []ruin, x0, y0, x1, y1 int) []ruin {
	kept := houses[:0]
	for _, o := range houses {
		if !o.landmark() && o.x <= x1 && x0 < o.x+o.w && o.y <= y1 && y0 < o.y+o.h {
			for y := o.y; y < o.y+o.h; y++ {
				for x := o.x; x < o.x+o.w; x++ {
					t[y*w+x] = TGrass
				}
			}
			continue
		}
		kept = append(kept, o)
	}
	return kept
}

// roadNear reports whether there is road within r tiles of x, y.
func roadNear(road []bool, w, h, x, y, r int) bool {
	for ty := max(0, y-r); ty <= min(h-1, y+r); ty++ {
		for tx := max(0, x-r); tx <= min(w-1, x+r); tx++ {
			if road[ty*w+tx] {
				return true
			}
		}
	}
	return false
}

const (
	farmR      = 13 // the farmstead's yard, orchard and paddock, tiles round the barn kept open
	farmRoad   = 16 // and no road within this
	quarryA    = 7  // the quarry pit's floor: half its length
	quarryB    = 5  // and half its width
	quarryRim  = 1.45
	quarryR    = 12  // tiles round its middle it reaches
	cabinClear = 5.5 // a cabin's clearing, tiles round it
	cabinDeep  = 8   // the forest round it, tiles, mostly trees
	cabinPath  = 60  // the longest way out it may have
	cabinApart = 60
	cabinCount = 2
)

// farms clears the ground of a farmstead or two in open country, far out and off the roads: a
// yard, an orchard and a paddock round where the barn will stand, and the field beyond.
func farms(t []Tile, w, h int, rng *rand.Rand, road []bool, houses []ruin) []ruin {
	n := 1
	if rng.IntN(3) == 0 {
		n = 2
	}
	cx, cy := w/2, h/2
	for f := 0; f < n; f++ {
		bx, by, bestScore := 0, 0, math.MaxInt
		for try := 0; try < 400; try++ {
			x, y := farmRoad+4+rng.IntN(w-2*farmRoad-8), farmRoad+4+rng.IntN(h-2*farmRoad-8)
			d := math.Hypot(float64(x-cx), float64(y-cy))
			if d < expanseNear || clashes(houses, x-farmR, y-farmR, x+farmR, y+farmR, 12) || roadNear(road, w, h, x, y, farmRoad) {
				continue
			}
			score := 0
			if d < tierFar {
				score += 600
			}
			for dy := -farmR; dy <= farmR; dy++ {
				for dx := -farmR; dx <= farmR; dx++ {
					if dx*dx+dy*dy > farmR*farmR {
						continue
					}
					switch t[(y+dy)*w+x+dx] {
					case TWater:
						score += 30
					case TTree, TRock:
						score += 2
					case TDirt:
						score++
					}
				}
			}
			if score = score*64 + rng.IntN(64); score < bestScore {
				bx, by, bestScore = x, y, score
			}
		}
		if bestScore == math.MaxInt {
			continue
		}
		houses = raze(t, w, houses, bx-farmR, by-farmR, bx+farmR, by+farmR)
		for dy := -farmR; dy <= farmR; dy++ {
			for dx := -farmR; dx <= farmR; dx++ {
				if i := (by+dy)*w + bx + dx; dx*dx+dy*dy <= farmR*farmR && (t[i].Solid() && t[i] != TWater || t[i] == TDirt) {
					t[i] = TGrass
				}
			}
		}
		houses = append(houses, ruin{farm: true, x: bx - farmR, y: by - farmR, w: 2*farmR + 1, h: 2*farmR + 1, cx: bx, cy: by})
	}
	return houses
}

// quarries cuts the quarry far out: a pit's floor of bare sand, an oval about 14 by 10 tiles,
// ringed by boulders (rock tiles, no two side by side, so the rim reads as boulders and no one
// squeezes between two) with one or two ramps down into it, the woods and ruins cleared from
// its lip.
func quarries(t []Tile, w, h int, rng *rand.Rand, road []bool, houses []ruin) []ruin {
	cx, cy := w/2, h/2
	bx, by, bestScore := 0, 0, math.MaxInt
	for try := 0; try < 500; try++ {
		x, y := quarryR+6+rng.IntN(w-2*quarryR-12), quarryR+6+rng.IntN(h-2*quarryR-12)
		d := math.Hypot(float64(x-cx), float64(y-cy))
		if d < expanseNear || clashes(houses, x-quarryR, y-quarryR, x+quarryR, y+quarryR, 12) || roadNear(road, w, h, x, y, quarryR+2) {
			continue
		}
		score := 0
		if d < tierFar {
			score += 600
		}
		for dy := -quarryR; dy <= quarryR; dy++ {
			for dx := -quarryR; dx <= quarryR; dx++ {
				switch t[(y+dy)*w+x+dx] {
				case TWater:
					score += 20
				case TRock:
					score += 2
				}
			}
		}
		if score = score*64 + rng.IntN(64); score < bestScore {
			bx, by, bestScore = x, y, score
		}
	}
	if bestScore == math.MaxInt {
		return houses
	}
	houses = raze(t, w, houses, bx-quarryR, by-quarryR, bx+quarryR, by+quarryR)
	yaw := rng.Float64() * math.Pi
	c, sn := math.Cos(yaw), math.Sin(yaw)
	ramps := []float64{rng.Float64() * 2 * math.Pi}
	if rng.IntN(2) == 0 {
		ramps = append(ramps, ramps[0]+math.Pi+(rng.Float64()-.5))
	}
	for dy := -quarryR; dy <= quarryR; dy++ {
		for dx := -quarryR; dx <= quarryR; dx++ {
			x, y := bx+dx, by+dy
			fx, fy := float64(dx), float64(dy)
			u, v := (fx*c+fy*sn)/quarryA, (-fx*sn+fy*c)/quarryB
			rho := math.Hypot(u, v)
			i := y*w + x
			switch {
			case rho < 1:
				t[i] = TSand
			case rho < quarryRim:
				a, ramp := math.Atan2(v, u), false
				for _, r := range ramps {
					if math.Abs(math.Remainder(a-r, 2*math.Pi)) < .3 {
						ramp = true
					}
				}
				if !ramp && (x+y)%2 == 0 {
					t[i] = TRock
				} else {
					t[i] = TSand
				}
			case rho < quarryRim+.4:
				if t[i].Solid() || t[i] == TDirt {
					t[i] = TGrass // the lip, cleared
				}
			}
		}
	}
	return append(houses, ruin{quarry: true, x: bx - quarryR, y: by - quarryR, w: 2*quarryR + 1, h: 2*quarryR + 1, cx: bx, cy: by, yaw: float32(yaw)})
}

// cabins cuts the hunters' clearings: each deep in a big wood far out, its edge ragged, a path
// trodden out of it to the open ground the rest of the map is joined to. The cabin will face
// its path.
func cabins(t []Tile, w, h int, rng *rand.Rand, road []bool, houses []ruin) []ruin {
	open := openFromMiddle(t, w, h)
	cx, cy := w/2, h/2
	var at [][2]int
	for k := 0; k < cabinCount; k++ {
		bx, by, bestScore := 0, 0, math.MaxInt
		for try := 0; try < 3000; try++ {
			x, y := cabinDeep+6+rng.IntN(w-2*cabinDeep-12), cabinDeep+6+rng.IntN(h-2*cabinDeep-12)
			if t[y*w+x] != TTree {
				continue
			}
			d := math.Hypot(float64(x-cx), float64(y-cy))
			if d < expanseNear {
				continue
			}
			trees, all := 0, 0
			for dy := -cabinDeep; dy <= cabinDeep; dy++ {
				for dx := -cabinDeep; dx <= cabinDeep; dx++ {
					if dx*dx+dy*dy <= cabinDeep*cabinDeep {
						all++
						if t[(y+dy)*w+x+dx] == TTree {
							trees++
						}
					}
				}
			}
			if trees*10 < all*7 {
				continue
			}
			apart := true
			for _, p := range at {
				if math.Hypot(float64(x-p[0]), float64(y-p[1])) < cabinApart {
					apart = false
				}
			}
			if !apart || clashes(houses, x-cabinDeep, y-cabinDeep, x+cabinDeep, y+cabinDeep, 10) {
				continue
			}
			score := (all - trees) * 4
			if d < tierFar {
				score += 2000
			}
			if score = score*64 + rng.IntN(64); score < bestScore {
				bx, by, bestScore = x, y, score
			}
		}
		if bestScore == math.MaxInt {
			continue
		}
		// The way out: the shortest walk through the trees to open ground joined to the rest.
		prev := map[int]int{by*w + bx: -1}
		q, end := []int{by*w + bx}, -1
		for len(q) > 0 && end < 0 {
			i := q[0]
			q = q[1:]
			x, y := i%w, i/w
			if open[i] && t[i] != TTree && (x-bx)*(x-bx)+(y-by)*(y-by) > 72 {
				end = i
				break
			}
			if abs(x-bx)+abs(y-by) > cabinPath {
				continue
			}
			for _, d := range [4][2]int{{1, 0}, {-1, 0}, {0, 1}, {0, -1}} {
				nx, ny := x+d[0], y+d[1]
				if nx < 2 || ny < 2 || nx >= w-2 || ny >= h-2 {
					continue
				}
				n := ny*w + nx
				if _, seen := prev[n]; seen || t[n] == TWater || t[n] == TRock {
					continue
				}
				prev[n] = i
				q = append(q, n)
			}
		}
		if end < 0 {
			continue
		}
		houses = raze(t, w, houses, bx-cabinDeep, by-cabinDeep, bx+cabinDeep, by+cabinDeep)
		var path [][2]int
		for i := end; i >= 0; i = prev[i] {
			path = append(path, [2]int{i % w, i / w})
		}
		// Two tiles wide, a tile more now and then.
		for j, p := range path {
			for _, d := range [3][2]int{{0, 0}, {1, 0}, {0, 1}} {
				if d != [2]int{0, 0} && d[j%2] == 0 && hash01(uint64(j)^uint64(bx)<<20) < .5 {
					continue
				}
				if i := (p[1]+d[1])*w + p[0] + d[0]; t[i] == TTree {
					t[i] = TGrass
				}
			}
		}
		for dy := -cabinDeep; dy <= cabinDeep; dy++ {
			for dx := -cabinDeep; dx <= cabinDeep; dx++ {
				ragged := cabinClear + (hash01(uint64((by+dy)*w+bx+dx)^0xcab1)-.5)*1.6
				if i := (by+dy)*w + bx + dx; float64(dx*dx+dy*dy) <= ragged*ragged && t[i] == TTree {
					t[i] = TGrass
				}
			}
		}
		// It faces its path where the path leaves the clearing.
		fx, fy := path[0][0], path[0][1]
		for _, p := range path {
			if (p[0]-bx)*(p[0]-bx)+(p[1]-by)*(p[1]-by) <= 56 {
				fx, fy = p[0], p[1]
				break
			}
		}
		yaw := float32(math.Atan2(float64(fy-by), float64(fx-bx)))
		houses = append(houses, ruin{cabin: true, x: bx - cabinDeep, y: by - cabinDeep, w: 2*cabinDeep + 1, h: 2*cabinDeep + 1, cx: bx, cy: by, yaw: yaw})
		at = append(at, [2]int{bx, by})
	}
	return houses
}

// expanseGround cuts the ground the far-out places need, after the landmarks: the military
// base and the radio station's clearing first, each from a generator of its own; then the
// quarry, the cabins' clearings, the farmsteads' yards and the railway round them all, from
// another.
func expanseGround(t []Tile, w, h int, seed uint64, road []bool, houses []ruin) ([]ruin, []RailLine) {
	houses = militaryBase(t, w, h, rand.New(rand.NewPCG(seed, 0xba5e)), road, houses)
	houses = radioStation(t, w, h, rand.New(rand.NewPCG(seed, 0x4ad10)), road, houses)
	rng := rand.New(rand.NewPCG(seed, 0xe4a5e))
	houses = quarries(t, w, h, rng, road, houses)
	houses = cabins(t, w, h, rng, road, houses)
	houses = farms(t, w, h, rng, road, houses)
	return railway(t, w, h, rng, road, houses)
}

// ---- keeping clear of them ----------------------------------------------------------------

// keepArea is a far-out place's own ground: nothing scattered at random lands in it.
type keepArea struct{ x, y, r float32 }

// keepAreas is the ground of each far-out place the generator cut.
func keepAreas(ruins []ruin) []keepArea {
	var out []keepArea
	for _, r := range ruins {
		x, y := float32(r.cx)+.5, float32(r.cy)+.5
		switch {
		case r.farm:
			out = append(out, keepArea{x, y, farmR + 3})
		case r.quarry:
			out = append(out, keepArea{x, y, quarryR})
		case r.cabin:
			out = append(out, keepArea{x, y, cabinClear + 2})
		case r.base:
			out = append(out, baseKeep(r))
		case r.radio:
			out = append(out, keepArea{x, y, radioR + 2})
		}
	}
	return out
}

// kept reports whether x, y is within m of a far-out place's own ground or of a railway's bed.
func (w *World) kept(x, y, m float32) bool {
	for _, k := range w.keep {
		if dx, dy := x-k.x, y-k.y; dx*dx+dy*dy < (k.r+m)*(k.r+m) {
			return true
		}
	}
	return len(w.Rails) > 0 && w.railDist(x, y) < railVerge+m
}

// ---- their sites --------------------------------------------------------------------------

// expanseLook is how far past its solid box a model reaches, along and across: the barn's
// eaves, the cabin's porch, the digger's boom and bucket, a pylon's arms, the substation's yard.
func expanseLook(k SiteKind) (float32, float32) {
	switch k {
	case SiteBarn:
		return .6, .5
	case SiteCabin:
		return .6, .4
	case SiteDigger:
		return 1.6, .4
	case SitePylon:
		return .2, 1.2
	case SiteSubstation:
		return .8, .8
	case SiteLookout:
		return .6, .6
	case SiteBoathouse:
		return 0, .3 // its front on the shore line: the jetty past it runs over the water
	}
	return .3, .2
}

// boxGap is about how far apart two solid sites' footprints are: from points round each to
// the other.
func boxGap(a, b *Site) float32 {
	best := float32(math.MaxFloat32)
	for _, p := range [2][2]*Site{{a, b}, {b, a}} {
		s, o := p[0], p[1]
		hl, hw := wreckHalf(s.Kind)
		c, sn := float32(math.Cos(float64(s.Yaw))), float32(math.Sin(float64(s.Yaw)))
		for _, f := range [...][2]float32{{1, 1}, {1, -1}, {-1, 1}, {-1, -1}, {1, 0}, {-1, 0}, {0, 1}, {0, -1}, {.5, 1}, {-.5, 1}, {.5, -1}, {-.5, -1}} {
			u, v := f[0]*hl, f[1]*hw
			best = min(best, wreckDist(o, s.SX+c*u-sn*v, s.SY+sn*u+c*v))
		}
	}
	return best
}

// marks reports whether solid site s takes a slot of tile tx, ty in wreckGrid.
func marks(s *Site, tx, ty int) bool {
	nx := min(max(s.SX, float32(tx)), float32(tx+1))
	ny := min(max(s.SY, float32(ty)), float32(ty+1))
	return wreckDist(s, nx, ny) < PlayerRadius+.75
}

// slotsFree reports whether every tile solid site s would take a slot of in wreckGrid has one
// left among the solid sites already laid.
func slotsFree(sites []Site, s *Site) bool {
	hl, _ := wreckHalf(s.Kind)
	r := int(hl+PlayerRadius) + 1
	var near []*Site
	for i := range sites {
		o := &sites[i]
		reach := float32(r) + 15
		if o.Kind == SitePlane {
			reach += planeReach
		}
		if solidSite(o.Kind) && abs32(o.SX-s.SX) < reach && abs32(o.SY-s.SY) < reach {
			near = append(near, o)
		}
	}
	if len(near) < wreckSlots {
		return true
	}
	for ty := int(s.SY) - r; ty <= int(s.SY)+r; ty++ {
		for tx := int(s.SX) - r; tx <= int(s.SX)+r; tx++ {
			if !marks(s, tx, ty) {
				continue
			}
			n := 0
			for _, o := range near {
				if marks(o, tx, ty) {
					n++
				}
			}
			if n >= wreckSlots {
				return false
			}
		}
	}
	return true
}

// clearOf reports whether s keeps gap tiles from every other site (land from a landmark's),
// its own footprint hl tiles long either way.
func clearOf(sites []Site, s *Site, hl, gap, land float32) bool {
	for i := range sites {
		o := &sites[i]
		g := gap
		if o.Kind == SitePlane || o.Kind.Walled() && o.Kind != SiteHouse {
			g = land
		}
		if solidSite(o.Kind) && o.Kind != SitePlane {
			if boxGap(s, o) < g {
				return false
			}
			continue
		}
		ox := max(float32(o.X)-s.SX, s.SX-float32(int(o.X)+int(o.W)), 0)
		oy := max(float32(o.Y)-s.SY, s.SY-float32(int(o.Y)+int(o.H)), 0)
		if ox*ox+oy*oy < (g+hl)*(g+hl) {
			return false
		}
	}
	return true
}

// besideReach reports whether a survivor can get to the side of solid site s: some spot just
// off its box is ground joined to the rest of the map.
func (w *World) besideReach(s *Site) bool {
	hl, hw := wreckHalf(s.Kind)
	c, sn := float32(math.Cos(float64(s.Yaw))), float32(math.Sin(float64(s.Yaw)))
	for _, f := range [...][2]float32{{1, 0}, {-1, 0}, {0, 1}, {0, -1}, {.5, 1}, {-.5, 1}, {.5, -1}, {-.5, -1}} {
		u, v := f[0]*(hl+.7), f[1]*(hw+.7)
		x, y := s.SX+c*u-sn*v, s.SY+sn*u+c*v
		if x < 1 || y < 1 || x >= float32(w.W-1) || y >= float32(w.H-1) {
			continue
		}
		if CanStand(groundOnly{w}, x, y) && w.flow.dist[int(y)*w.W+int(x)] < unreachable {
			return true
		}
	}
	return false
}

// expanseSite is a site of kind k on the tile under x, y, its middle, at yaw step k256.
func (w *World) expanseSite(k SiteKind, x, y float32, k256 int) Site {
	tx, ty := int(math.Floor(float64(x))), int(math.Floor(float64(y)))
	sx, sy := float32(tx)+.5, float32(ty)+.5
	return Site{Kind: k, X: int16(tx), Y: int16(ty), W: 1, H: 1, SX: sx, SY: sy, Tier: tierAt(sx-w.CoreX, sy-w.CoreY), Yaw: stepYaw(k256)}
}

// fits reports whether s can stand where it is: on the map, its model over open ground (or the
// railway's bed for the train), off the helipad, a survivor able to get beside it, never
// closing a way and with room in wreckGrid.
func (w *World) fits(sites []Site, s *Site) bool {
	hl, hw := wreckHalf(s.Kind)
	if s.SX < sceneryEdge || s.SY < sceneryEdge || s.SX > float32(w.W-sceneryEdge) || s.SY > float32(w.H-sceneryEdge) {
		return false
	}
	if dx, dy := s.SX-w.CoreX, s.SY-w.CoreY; dx*dx+dy*dy < (BuildRadius+20)*(BuildRadius+20) {
		return false
	}
	return !w.nearPad(s.SX, s.SY, lootClear+hl) && w.groundUnder(s, hl, hw) && w.besideReach(s) && slotsFree(sites, s) && !w.wreckCutsWay(s)
}

// groundUnder reports whether all the ground under s's model, its box grown by how far the
// model reaches past it, is open grass, road or sand, or the bed for a wagon or the
// locomotive.
func (w *World) groundUnder(s *Site, hl, hw float32) bool {
	la, lc := expanseLook(s.Kind)
	round := s.Kind == SiteSilo || s.Kind == SiteMast
	r := hl + max(la, lc) + 1
	train := s.Kind == SiteWagon || s.Kind == SiteLoco
	for py := s.SY - r; py <= s.SY+r; py += .25 {
		for px := s.SX - r; px <= s.SX+r; px += .25 {
			var in bool
			if round {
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
			case TFloor:
				if !train {
					return false
				}
			default:
				return false
			}
		}
	}
	return true
}

// roadUnder reports whether there is road within m of s's middle.
func (w *World) roadUnder(s *Site, m int) bool { return w.roadWithin(int(s.SX), int(s.SY), m) }

// placeExpanse lays the far-out places' sites, after every other site, from a generator of its
// own: each farmstead's barn, silo, tractor and windmill; each cabin; the quarry's digger; the
// derailed train on the railway; the power line and its substation; the lookouts; and tractors
// left alone in the fields.
func (w *World) placeExpanse(sites []Site, ruins []ruin) []Site {
	rng := rand.New(rand.NewPCG(w.Seed, 0xe4a5))
	// The military base and the radio station first, from generators of their own, so the
	// rest lie as they did round them.
	for _, r := range ruins {
		switch {
		case r.base:
			sites = w.baseSite(rand.New(rand.NewPCG(w.Seed, 0xba5e5)), sites, r)
		case r.radio:
			sites = w.radioSites(rand.New(rand.NewPCG(w.Seed, 0x4ad105)), sites, r)
		}
	}
	for _, r := range ruins {
		switch {
		case r.farm:
			sites = w.farmstead(rng, sites, r)
		case r.cabin:
			sites = w.cabinSite(rng, sites, r)
		case r.quarry:
			sites = w.diggerSite(rng, sites, r)
		}
	}
	sites = w.train(rng, sites)
	sites = w.powerLine(rng, sites)
	sites = w.lookouts(rng, sites)
	return w.fieldTractors(rng, sites)
}

// farmFrame is where u along a barn's doors and v across them lands.
func farmFrame(b *Site, u, v float32) (float32, float32) {
	c, sn := float32(math.Cos(float64(b.Yaw))), float32(math.Sin(float64(b.Yaw)))
	return b.SX + c*u - sn*v, b.SY + sn*u + c*v
}

// farmstead lays a farm's barn in the middle of its cleared yard, its doors any way; its silo a
// few tiles behind; its tractor in the yard or out in a field; and a windmill by its fields.
// The page dresses the yard round the barn (wasteland.ts farmSite): the well and trough before
// the doors, the woodpile behind, the coop and kennel down one side and the paddock off the
// other, the orchard beyond, the crop field further out.
func (w *World) farmstead(rng *rand.Rand, sites []Site, r ruin) []Site {
	bx, by := float32(r.cx)+.5, float32(r.cy)+.5
	var barn Site
	ok := false
	for try := 0; try < 16 && !ok; try++ {
		barn = w.expanseSite(SiteBarn, bx, by, rng.IntN(256))
		ok = w.fits(sites, &barn) && clearOf(sites, &barn, 2.2, 6, 14)
	}
	if !ok {
		return sites
	}
	barn.Guard = uint8(rng.IntN(2)) // quiet: none, or a few
	sites = append(sites, barn)
	b := sites[len(sites)-1]
	// The silo behind it, on the paddock's side.
	for _, uv := range [...][2]float32{{-6, -5.5}, {-7, -4.5}, {-6.5, -6.5}, {-5.5, -6}} {
		x, y := farmFrame(&b, uv[0], uv[1])
		s := w.expanseSite(SiteSilo, x, y, rng.IntN(256))
		if w.fits(sites, &s) && clearOf(sites, &s, siloRadius, 1.5, 14) {
			sites = append(sites, s)
			break
		}
	}
	// The tractor in the yard by the doors, or out in a field.
	yard := rng.IntN(5) < 3
	for try := 0; try < 30; try++ {
		var x, y float32
		if yard && try < 6 {
			uv := [...][2]float32{{8, -5}, {8.5, -4}, {7, -6}, {9, -5.5}, {8, -6.5}, {9.5, -3.5}}[try]
			x, y = farmFrame(&b, uv[0], uv[1])
		} else {
			a, d := rng.Float64()*2*math.Pi, 16+rng.Float64()*6
			x, y = b.SX+float32(math.Cos(a)*d), b.SY+float32(math.Sin(a)*d)
		}
		s := w.expanseSite(SiteTractor, x, y, rng.IntN(256))
		if w.fits(sites, &s) && clearOf(sites, &s, .85, 1.5, 14) && !w.roadUnder(&s, 3) && w.railDist(s.SX, s.SY) > railVerge+2 {
			sites = append(sites, s)
			break
		}
	}
	// A windmill by the fields, within twenty tiles.
	for try := 0; try < 60; try++ {
		a, d := rng.Float64()*2*math.Pi, 14+rng.Float64()*6
		s := w.expanseSite(SiteWindmill, b.SX+float32(math.Cos(a)*d), b.SY+float32(math.Sin(a)*d), rng.IntN(256))
		if !w.fits(sites, &s) || w.roadUnder(&s, 3) || w.railDist(s.SX, s.SY) < railVerge+3 || !w.openUnder(&s, windmillRadius, windmillRadius) {
			continue
		}
		far := clearOf(sites, &s, windmillRadius, 4, 18)
		for i := range sites {
			if o := &sites[i]; o.Kind == SiteWindmill && boxGap(o, &s) < 24 {
				far = false
			}
		}
		if far {
			sites = append(sites, s)
			break
		}
	}
	return sites
}

// cabinSite lays a hunter's cabin in its clearing, its porch towards the way out.
func (w *World) cabinSite(rng *rand.Rand, sites []Site, r ruin) []Site {
	k := yawStep(float64(r.yaw))
	for try := 0; try < 9; try++ {
		x, y := float32(r.cx)+.5+float32(try%3-1), float32(r.cy)+.5+float32(try/3-1)
		s := w.expanseSite(SiteCabin, x, y, k)
		if w.fits(sites, &s) && clearOf(sites, &s, 1.4, 4, 12) {
			s.Guard = 1 // a few of the dead about the place
			return append(sites, s)
		}
	}
	return sites
}

// diggerSite lays the quarry's digger on the pit's floor.
func (w *World) diggerSite(rng *rand.Rand, sites []Site, r ruin) []Site {
	for try := 0; try < 20; try++ {
		x, y := float32(r.cx)+.5+float32(rng.IntN(3)-1), float32(r.cy)+.5+float32(rng.IntN(3)-1)
		s := w.expanseSite(SiteDigger, x, y, rng.IntN(256))
		if w.fits(sites, &s) && clearOf(sites, &s, 1.3, 3, 10) {
			return append(sites, s)
		}
	}
	return sites
}

// The derailed train: a locomotive and four to six wagons strung back along the line behind
// it where a stretch was torn up, the nearer ones knocked further off, one now and then thrown
// right off askew.
const (
	trainGap   = .25 // tiles between two of its cars' footprints, at the least
	trainClear = 5   // open ground either side of its stretch
	trainApart = 60  // tiles from the military base and the radio mast, while it can
	lineApart  = 26  // the power line keeps this far from the base's armoury and the mast, while it can
)

// nearKind reports whether a site of one of kinds stands within r of x, y.
func nearKind(sites []Site, x, y, r float32, kinds ...SiteKind) bool {
	for i := range sites {
		s := &sites[i]
		for _, k := range kinds {
			if dx, dy := s.SX-x, s.SY-y; s.Kind == k && dx*dx+dy*dy < r*r {
				return true
			}
		}
	}
	return false
}

// train lays the derailed train on the railway, far out, away from its road crossings, on a
// stretch with open ground either side, and marks that stretch torn up.
func (w *World) train(rng *rand.Rand, sites []Site) []Site {
	for li := range w.Rails {
		l := &w.Rails[li]
		lens := l.lengths()
		total := lens[len(lens)-1]
		for try := 0; try < 120; try++ {
			s0 := 30 + rng.Float32()*(total-60)
			x0, y0, _, _ := l.at(lens, s0)
			if tierAt(x0-w.CoreX, y0-w.CoreY) < 2 && try < 80 || try < 100 && nearKind(sites, x0, y0, trainApart, SiteBase, SiteMast) {
				continue
			}
			dir := float32(1 - 2*rng.IntN(2))
			n := 4 + rng.IntN(3)
			lo, hi := min(s0, s0-dir*float32(n)*4.4)-3, max(s0, s0-dir*float32(n)*4.4)+3
			if !w.openAlong(l, lens, lo, hi) {
				continue
			}
			cars, a0, a1 := w.layTrain(rng, sites, l, lens, s0, dir, n)
			// The locomotive and four wagons at the least, while it can.
			if len(cars) < 4 || len(cars) < 5 && try < 110 {
				continue
			}
			l.Torn = append(l.Torn, [2]float32{railQ(float64(max(a0-2, 0))), railQ(float64(min(a1+3, total)))})
			return append(sites, cars...)
		}
	}
	return sites
}

// openAlong reports whether the line from lo to hi along it is away from its crossings and
// its ends, with open ground for trainClear tiles either side.
func (w *World) openAlong(l *RailLine, lens []float32, lo, hi float32) bool {
	if lo < 20 || hi > lens[len(lens)-1]-20 {
		return false
	}
	for _, c := range l.Crossings {
		if c.At > lo-20 && c.At < hi+20 {
			return false
		}
	}
	for s := lo; s <= hi; s += 1 {
		x, y, dx, dy := l.at(lens, s)
		for o := float32(-trainClear); o <= trainClear; o++ {
			px, py := x-dy*o, y+dx*o
			if w.kept(px, py, -railVerge-1) && w.railDist(px, py) > railVerge {
				return false
			}
			switch w.At(int(math.Floor(float64(px))), int(math.Floor(float64(py)))) {
			case TGrass, TSand, TFloor:
			default:
				return false
			}
		}
	}
	return true
}

// layTrain lays the locomotive at s0 along the line facing dir, and up to n wagons behind it,
// and returns them with how far along the line the first and the last reach.
func (w *World) layTrain(rng *rand.Rand, sites []Site, l *RailLine, lens []float32, s0, dir float32, n int) ([]Site, float32, float32) {
	var cars []Site
	lo, hi := s0, s0
	place := func(k SiteKind, s, b, turn float32) bool {
		x, y, dx, dy := l.at(lens, s)
		heading := math.Atan2(float64(dy*dir), float64(dx*dir)) + float64(turn)
		c := w.expanseSite(k, x-dy*b, y+dx*b, yawStep(heading))
		if !w.fits(append(sites[:len(sites):len(sites)], cars...), &c) || !clearOf(sites, &c, 1.75, 4, 12) {
			return false
		}
		for i := range cars {
			if boxGap(&cars[i], &c) < trainGap {
				return false
			}
		}
		cars = append(cars, c)
		lo, hi = min(lo, s), max(hi, s)
		return true
	}
	if !place(SiteLoco, s0, (rng.Float32()-.5)*.8, (rng.Float32()-.5)*.4) {
		return nil, 0, 0
	}
	askew := -1
	if rng.IntN(5) < 3 {
		askew = 1 + rng.IntN(2)
	}
	back := float32(1.75 + 1.6)
	heavy := 1 + rng.IntN(n)
	for k := 1; k <= n; k++ {
		back += .3 + rng.Float32()*.8
		b, turn := (rng.Float32()-.5)*.6, (rng.Float32()-.5)*.24
		if k <= 2 {
			b, turn = (rng.Float32()-.5)*1.4, (rng.Float32()-.5)*.6
		}
		if k == askew {
			side := float32(1 - 2*rng.IntN(2))
			b, turn = side*(1.6+rng.Float32()*.6), side*(.5+rng.Float32()*.4)
		}
		if rng.IntN(2) == 0 {
			turn += math.Pi // a wagon either way round
		}
		laid := false
		for nudge := 0; nudge < 6 && !laid; nudge++ {
			laid = place(SiteWagon, s0-dir*back, b, turn)
			if !laid {
				back += .5
			}
		}
		if !laid {
			break
		}
		c := &cars[len(cars)-1]
		c.Guard = uint8(rng.IntN(2))
		if k == heavy {
			c.Guard = 2 // where the most of them sleep
		}
		back += 3.2
	}
	return cars, lo, hi
}

// The power line: pylons marching across the map from one edge to another, a bend in its
// course now and then, well clear of the base, past its substation far out. The page strings
// the wires: each pylon to the nearest later in the site list 6 to 30 tiles off, and the
// substation three from the nearest pylon within 30; so the pylons are laid in order along
// the line, about sixteen tiles apart, one skipped where the ground will not take it.
const (
	pylonStep   = 14 // tiles between two pylons, at the least
	pylonSpread = 4  // and up to this many more
	pylonWire   = 28 // the furthest apart two may stand and still be wired (the page: 30)
	lineClear   = BuildRadius + 40
	pylonSnap   = 6 // one in this many is snapped
	pylonGap    = 4 // tiles at the least from a house's box
)

// edgePoint is where the ray from the generator at angle a meets the map, a few tiles in.
func (w *World) edgePoint(a float64) (float64, float64) {
	dx, dy := math.Cos(a), math.Sin(a)
	t := math.Inf(1)
	cx, cy := float64(w.CoreX), float64(w.CoreY)
	if dx > 1e-9 {
		t = min(t, (float64(w.W)-3-cx)/dx)
	} else if dx < -1e-9 {
		t = min(t, (3-cx)/dx)
	}
	if dy > 1e-9 {
		t = min(t, (float64(w.H)-3-cy)/dy)
	} else if dy < -1e-9 {
		t = min(t, (3-cy)/dy)
	}
	return cx + dx*t, cy + dy*t
}

// powerLine lays the substation and the pylons.
func (w *World) powerLine(rng *rand.Rand, sites []Site) []Site {
	var sub Site
	found := false
	for try := 0; try < 4000 && !found; try++ {
		x, y := float32(20+rng.IntN(w.W-40)), float32(20+rng.IntN(w.H-40))
		if tierAt(x-w.CoreX, y-w.CoreY) < 2 && try < 3000 || tierAt(x-w.CoreX, y-w.CoreY) < 1 {
			continue
		}
		sub = w.expanseSite(SiteSubstation, x, y, 64*rng.IntN(4)+rng.IntN(9)-4)
		found = !w.kept(sub.SX, sub.SY, 6) && !w.roadUnder(&sub, 4) && w.fits(sites, &sub) && clearOf(sites, &sub, 1.6, 8, 18)
	}
	if !found {
		return sites
	}
	sites = append(sites, sub)
	// The course: from the edge one way round, past the substation's outer side, to the edge
	// the other way round, bending a little between.
	cx, cy := float64(w.CoreX), float64(w.CoreY)
	as := math.Atan2(float64(sub.SY)-cy, float64(sub.SX)-cx)
	var course [][2]float64
	for try := 0; try < 200; try++ {
		turn := (65 + rng.Float64()*45) * math.Pi / 180
		e1x, e1y := w.edgePoint(as + turn)
		e2x, e2y := w.edgePoint(as - turn*(.8+rng.Float64()*.4))
		px, py := float64(sub.SX)+math.Cos(as)*7, float64(sub.SY)+math.Sin(as)*7
		pts := [][2]float64{{e1x, e1y}}
		for _, seg := range [2][4]float64{{e1x, e1y, px, py}, {px, py, e2x, e2y}} {
			for _, f := range [...]float64{.33, .66} {
				x, y := seg[0]+(seg[2]-seg[0])*f, seg[1]+(seg[3]-seg[1])*f
				l := math.Hypot(seg[2]-seg[0], seg[3]-seg[1])
				o := (rng.Float64() - .5) * l * .12
				pts = append(pts, [2]float64{x - (seg[3]-seg[1])/l*o, y + (seg[2]-seg[0])/l*o})
			}
			pts = append(pts, [2]float64{seg[2], seg[3]})
		}
		ok := true
		for i := 1; i < len(pts) && ok; i++ {
			a, b := pts[i-1], pts[i]
			for f := 0.; f <= 1; f += .02 {
				x, y := a[0]+(b[0]-a[0])*f, a[1]+(b[1]-a[1])*f
				// Round the military base and the radio mast too, while it can: it can't be
				// wired across the one, and its wires would run through the other's guys.
				if math.Hypot(x-cx, y-cy) < lineClear || try < 150 && nearKind(sites, float32(x), float32(y), lineApart, SiteBase, SiteMast) {
					ok = false
					break
				}
			}
		}
		if ok {
			course = pts
			break
		}
	}
	if course == nil {
		return sites
	}
	// Along it, a pylon about every sixteen tiles where the ground takes one.
	type pt struct{ x, y, s, dx, dy float64 }
	var line []pt
	s := 0.
	for i := 1; i < len(course); i++ {
		a, b := course[i-1], course[i]
		l := math.Hypot(b[0]-a[0], b[1]-a[1])
		for f := 0.; f < l; f++ {
			line = append(line, pt{a[0] + (b[0]-a[0])*f/l, a[1] + (b[1]-a[1])*f/l, s + f, (b[0] - a[0]) / l, (b[1] - a[1]) / l})
		}
		s += l
	}
	var laid []Site
	all := append([]Site(nil), sites...) // sites and laid, for pylonFits
	last := -1.
	for at := 3.; at < float64(len(line)); {
		p := line[int(at)]
		var got *Site
		for _, o := range pylonNudge {
			x, y := p.x+p.dx*o[0]-p.dy*o[1], p.y+p.dy*o[0]+p.dx*o[1]
			c := w.expanseSite(SitePylon, float32(x), float32(y), yawStep(math.Atan2(p.dy, p.dx)))
			if !w.pylonFits(all, laid, &c) {
				continue
			}
			got = &c
			break
		}
		if got != nil {
			got.Searched = hash01(uint64(len(laid))*0x9e3779b97f4a7c15^w.Seed^0x9170) < 1./pylonSnap
			laid = append(laid, *got)
			all = append(all, *got)
			last = at
			at += pylonStep + rng.Float64()*pylonSpread
			continue
		}
		// None here: a little further on, while the next can still be wired to the last.
		at++
		if last >= 0 && at-last > pylonWire {
			last = -1 // the line has a gap in it
		}
	}
	return append(sites, laid...)
}

// pylonFits reports whether pylon c can stand: on open ground off the roads, away from the
// far-out places and every other site, wired from the last pylon laid and not nearer the one
// before that than the last is.
func (w *World) pylonFits(all, laid []Site, c *Site) bool {
	if w.kept(c.SX, c.SY, 1) || w.roadUnder(c, 1) {
		return false
	}
	if n := len(laid); n > 0 {
		p := &laid[n-1]
		d := hypot32(c.SX-p.SX, c.SY-p.SY)
		if d > pylonWire || d < 9 {
			// Further than a wire reaches starts a new run; that is for the caller to have
			// decided by forgetting the last, so only a close one is refused here.
			if d < 9 {
				return false
			}
		}
		if n > 1 {
			q := &laid[n-2]
			if hypot32(c.SX-q.SX, c.SY-q.SY) <= hypot32(p.SX-q.SX, p.SY-q.SY)+2 {
				return false
			}
		}
	}
	// A tile further from a ruin's walls than most scenery is: the pylon stands 7 tiles tall,
	// and the camera leans it over whatever is behind it.
	return w.fits(all, c) && clearOf(all, c, .8, 3, 10) && clearOfHouses(all, c, .8+pylonGap)
}

// clearOfHouses reports whether s's spot is at least r from every house's box.
func clearOfHouses(sites []Site, s *Site, r float32) bool {
	for i := range sites {
		o := &sites[i]
		if o.Kind != SiteHouse {
			continue
		}
		ox := max(float32(o.X)-s.SX, s.SX-float32(int(o.X)+int(o.W)), 0)
		oy := max(float32(o.Y)-s.SY, s.SY-float32(int(o.Y)+int(o.H)), 0)
		if ox*ox+oy*oy < r*r {
			return false
		}
	}
	return true
}

// pylonNudge is where round a point of its course a pylon is tried, along and across it.
var pylonNudge = func() [][2]float64 {
	out := [][2]float64{{0, 0}}
	for r := 1.5; r <= 6; r += 1.5 {
		for _, o := range [...][2]float64{{0, 1}, {0, -1}, {1, 0}, {-1, 0}, {.7, .7}, {-.7, -.7}, {.7, -.7}, {-.7, .7}} {
			out = append(out, [2]float64{o[0] * r, o[1] * r})
		}
	}
	return out
}()

func hypot32(x, y float32) float32 { return sqrt32(x*x + y*y) }

// lookouts lays the rangers' fire lookouts, each on open ground at a wood's edge far out.
func (w *World) lookouts(rng *rand.Rand, sites []Site) []Site {
	got := 0
	for try := 0; try < 6000 && got < 2; try++ {
		x, y := 12+rng.IntN(w.W-24), 12+rng.IntN(w.H-24)
		tier := tierAt(float32(x)+.5-w.CoreX, float32(y)+.5-w.CoreY)
		if tier < 2 && try < 4000 || tier < 1 || w.At(x, y) != TGrass {
			continue
		}
		trees := 0
		for dy := -4; dy <= 4; dy++ {
			for dx := -4; dx <= 4; dx++ {
				if w.At(x+dx, y+dy) == TTree {
					trees++
				}
			}
		}
		if trees < 16 || trees > 50 {
			continue
		}
		s := w.expanseSite(SiteLookout, float32(x)+.5, float32(y)+.5, rng.IntN(256))
		if w.kept(s.SX, s.SY, 2) || w.roadUnder(&s, 3) || !w.fits(sites, &s) || !clearOf(sites, &s, .7, 6, 14) {
			continue
		}
		apart := true
		for i := range sites {
			if o := &sites[i]; o.Kind == SiteLookout && hypot32(o.SX-s.SX, o.SY-s.SY) < 60 {
				apart = false
			}
		}
		if apart {
			sites = append(sites, s)
			got++
		}
	}
	return sites
}

// fieldTractors leaves two or three tractors alone in the fields, out past the near ring.
func (w *World) fieldTractors(rng *rand.Rand, sites []Site) []Site {
	want := 2 + rng.IntN(2)
	for try := 0; try < 3000 && want > 0; try++ {
		x, y := 12+rng.IntN(w.W-24), 12+rng.IntN(w.H-24)
		if tierAt(float32(x)+.5-w.CoreX, float32(y)+.5-w.CoreY) < 1 || w.At(x, y) != TGrass {
			continue
		}
		s := w.expanseSite(SiteTractor, float32(x)+.5, float32(y)+.5, rng.IntN(256))
		if w.kept(s.SX, s.SY, 2) || w.roadUnder(&s, 4) || !w.fits(sites, &s) || !clearOf(sites, &s, .85, 7, 18) {
			continue
		}
		apart := true
		for i := range sites {
			if o := &sites[i]; o.Kind == SiteTractor && hypot32(o.SX-s.SX, o.SY-s.SY) < 30 {
				apart = false
			}
		}
		if apart {
			sites = append(sites, s)
			want--
		}
	}
	return sites
}
