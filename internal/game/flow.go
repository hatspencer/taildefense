package game

import (
	"math"
	"math/bits"
	"slices"
)

// flowField is the shortest way to the generator from every tile, computed once whenever a
// structure appears or disappears and then read by every creep. There are three (maze.go):
// the maze field, where a structure is a wall a creep walks round however far that takes; the
// same for the big creeps, which need ground two tiles wide; and the breach field, where a
// structure tile is passable at a price that grows with its hit points, for a creep with no
// way round, which breaks through where it is cheapest, as a besieged base should feel.
type flowField struct {
	w, h   int
	dist   []int32
	next   []int32      // tile index to step to, -1 at the goal or when unreachable
	radix  [65][]uint64 // the queue of the fill under way (push, pop)
	last   uint64
	queued int
}

const unreachable = math.MaxInt32

func (f *flowField) init(w, h int) {
	f.w, f.h = w, h
	f.dist = make([]int32, w*h)
	f.next = make([]int32, w*h)
}

var dirs8 = [8][3]int{{1, 0, 10}, {-1, 0, 10}, {0, 1, 10}, {0, -1, 10}, {1, 1, 14}, {1, -1, 14}, {-1, 1, 14}, {-1, -1, 14}}

// structCost is what crossing a structure tile adds, in tenths of a tile.
func structCost(s *Structure) int32 {
	if s.Kind == SCore {
		return 0
	}
	return 40 + int32(s.HP/5)
}

// updateFlow recomputes the fields if a structure changed since the last time. The wide
// field waits until a big creep asks for it (wideField).
func (w *World) updateFlow() {
	if !w.flowDirt {
		return
	}
	w.flowDirt = false
	w.flares.dirty = w.flares.on
	w.goals = w.goals[:0]
	core := &w.Structs[w.Core]
	for y := int(core.Y); y < int(core.Y)+int(core.H); y++ {
		for x := int(core.X); x < int(core.X)+int(core.W); x++ {
			w.goals = append(w.goals, int32(y*w.W+x))
		}
	}
	// While the evac Huey comes and waits, the dead go for the pad as much as the generator.
	if w.Phase == PhaseEvac && w.Evac.Stage <= EvacLanded {
		for y := int(w.PadY) - padHalf; y < int(w.PadY)+padHalf; y++ {
			for x := int(w.PadX) - padHalf; x < int(w.PadX)+padHalf; x++ {
				w.goals = append(w.goals, int32(y*w.W+x))
			}
		}
	}
	w.fillField(&w.flow, w.goals, fieldBreach)
	w.fillField(&w.maze, w.goals, fieldMaze)
	w.wideGoals = append(w.wideGoals[:0], w.goals...)
	w.wideDirt = true
}

// StepIn is the tile a creep of the waves on tile x, y walks to next on its way to the
// generator, breaking through what stands in the way where that is quicker than going round;
// ok is false at the generator or where there is no way in. A bot follows it to find where
// the creeps come in.
func (w *World) StepIn(x, y int) (nx, ny int, ok bool) {
	if x < 0 || y < 0 || x >= w.W || y >= w.H {
		return 0, 0, false
	}
	n := w.flow.next[y*w.W+x]
	if n < 0 {
		return 0, 0, false
	}
	return int(n) % w.W, int(n) / w.W, true
}

// fieldKind is how a field treats structures.
type fieldKind uint8

const (
	fieldBreach fieldKind = iota // a structure costs its hit points to cross
	fieldMaze                    // a structure is a wall; the way round is the only way
	fieldWide                    // as fieldMaze, on ground two tiles wide for the big creeps
)

// What stops a creep on a tile, for the fill (World.blocks).
const (
	blockSolid  = 1 << iota // solid ground
	blockWall               // a structure that stops creeps (creepWall)
	blockArmory             // the armory, which no field crosses
)

// fillFlow makes f the breach field to the nearest of goals.
func (w *World) fillFlow(f *flowField, goals []int32) { w.fillField(f, goals, fieldBreach) }

// fillField makes f the shortest way from every tile to the nearest of goals.
func (w *World) fillField(f *flowField, goals []int32, kind fieldKind) {
	if kind == fieldWide {
		w.markWide()
	}
	for i := range f.dist {
		f.dist[i] = unreachable
		f.next[i] = -1
	}
	f.reset()
	for _, i := range goals {
		f.dist[i] = 0
		f.push(0, i)
	}
	// What stops a creep, a byte a tile, read once rather than eight times a tile: the fill
	// runs over the whole map whenever a structure changes, so it is kept tight.
	if len(w.blocks) != len(w.Terrain) {
		w.blocks = make([]uint8, len(w.Terrain))
	}
	blk := w.blocks
	for i, t := range w.Terrain {
		b := uint8(0)
		if t.Solid() {
			b = blockSolid
		}
		if si := w.creepWall(i); si >= 0 {
			b |= blockWall
			if w.Structs[si].Kind == SArmory {
				b |= blockArmory // the armory is not a target; creeps go round it
			}
		}
		blk[i] = b
	}
	stop := uint8(blockSolid | blockArmory)
	if kind != fieldBreach {
		stop |= blockWall
	}
	for f.queued > 0 {
		d, i := f.pop()
		if d > f.dist[i] {
			continue
		}
		x, y := int(i)%w.W, int(i)/w.W
		// The cost is paid for entering tile ni, but flows backwards: a creep standing on ni
		// steps to i. Breaking into a structure therefore costs the creep that stands outside
		// it.
		si := w.creepWall(int(i))
		var enter int32
		if si >= 0 {
			enter = structCost(&w.Structs[si])
		}
		for _, dv := range dirs8 {
			nx, ny := x+dv[0], y+dv[1]
			if nx < 0 || ny < 0 || nx >= w.W || ny >= w.H {
				continue
			}
			ni := ny*w.W + nx
			b := blk[ni]
			if b&stop != 0 {
				continue
			}
			if kind == fieldWide && !w.wide[ni] {
				continue
			}
			// No cutting corners past solid ground or between two buildings.
			if dv[0] != 0 && dv[1] != 0 && (blk[y*w.W+nx]|blk[ny*w.W+x])&(blockSolid|blockWall) != 0 {
				continue
			}
			c := int32(dv[2])
			if si >= 0 && (b&blockWall == 0 || w.creepWall(ni) != si) {
				c += enter
			}
			nd := d + c
			if nd < f.dist[ni] {
				f.dist[ni] = nd
				f.next[ni] = i
				f.push(nd, int32(ni))
			}
		}
	}
}

// The queue is a radix heap of distance<<32 | tile. A fill only ever pushes keys past the
// last it took (every step costs something), which is all a radix heap asks; it hands out
// the smallest key every time, so the tiles come out nearest first and the lower tile first
// among equals, as from any heap, at a fraction of a binary heap's cost on a whole map.

// radixOf is the bucket of key k: the highest bit where it differs from the last key taken.
func (f *flowField) radixOf(k uint64) int { return bits.Len64(k ^ f.last) }

func (f *flowField) reset() {
	for b := range f.radix {
		f.radix[b] = f.radix[b][:0]
	}
	f.last, f.queued = 0, 0
}

func (f *flowField) push(d int32, i int32) {
	k := uint64(d)<<32 | uint64(uint32(i))
	b := f.radixOf(k)
	f.radix[b] = append(f.radix[b], k)
	f.queued++
}

func (f *flowField) pop() (int32, int32) {
	if len(f.radix[0]) == 0 {
		// The lowest bucket with anything in it holds the next key; take it as the last and
		// spread the bucket out below it.
		b := 1
		for len(f.radix[b]) == 0 {
			b++
		}
		f.last = slices.Min(f.radix[b])
		for _, k := range f.radix[b] {
			r := f.radixOf(k)
			f.radix[r] = append(f.radix[r], k)
		}
		f.radix[b] = f.radix[b][:0]
	}
	z := f.radix[0]
	k := z[len(z)-1]
	f.radix[0] = z[:len(z)-1]
	f.queued--
	return int32(k >> 32), int32(uint32(k))
}

// spatial is a uniform grid over the map rebuilt every tick by counting sort over the cells
// that hold a creep: each such cell's creep indices sit together in items, in ascending creep
// order. Building it is two passes over the creeps and touches no empty cell, so its cost
// follows the creeps and not the map; a query touches only the cells under its circle or ray.
type spatial struct {
	cw, ch int
	start  []int32 // per cell, where its creeps begin in items; meaningful while count > 0
	count  []int32 // per cell, how many creeps; 0 everywhere but the cells in used
	used   []int32 // the cells with a creep, as first met
	items  []int32
	cellOf []int32
}

const cellSize = 2

func (g *spatial) init(w, h int) {
	g.cw, g.ch = (w+cellSize-1)/cellSize, (h+cellSize-1)/cellSize
	g.start = make([]int32, g.cw*g.ch)
	g.count = make([]int32, g.cw*g.ch)
}

func (g *spatial) cell(x, y float32) int32 {
	cx, cy := int(x)/cellSize, int(y)/cellSize
	cx = min(max(cx, 0), g.cw-1)
	cy = min(max(cy, 0), g.ch-1)
	return int32(cy*g.cw + cx)
}

func (g *spatial) build(cs []Creep) {
	for _, c := range g.used {
		g.count[c] = 0
	}
	g.used = g.used[:0]
	if cap(g.cellOf) < len(cs) {
		g.cellOf = make([]int32, len(cs), cap(cs)+cap(cs)/2+64)
		g.items = make([]int32, len(cs), cap(g.cellOf))
	}
	g.cellOf = g.cellOf[:len(cs)]
	n := int32(0)
	for i := range cs {
		// A creep in the air off a catapult (traps.go) is out of everything's reach.
		if cs[i].air > 0 {
			g.cellOf[i] = -1
			continue
		}
		c := g.cell(cs[i].X, cs[i].Y)
		g.cellOf[i] = c
		if g.count[c] == 0 {
			g.used = append(g.used, c)
		}
		g.count[c]++
		n++
	}
	g.items = g.items[:n]
	off := int32(0)
	for _, c := range g.used {
		g.start[c] = off
		off += g.count[c]
	}
	// Fill forwards with start as a moving cursor, so each cell ends up in ascending creep
	// order, then wind the cursors back.
	for i, c := range g.cellOf {
		if c < 0 {
			continue
		}
		g.items[g.start[c]] = int32(i)
		g.start[c]++
	}
	for _, c := range g.used {
		g.start[c] -= g.count[c]
	}
}

// in is the creep indices in cell c.
func (g *spatial) in(c int) []int32 {
	k := g.count[c]
	if k == 0 {
		return nil
	}
	return g.items[g.start[c] : g.start[c]+k]
}

// each calls fn with every creep index whose cell overlaps the circle; fn returns false to stop.
func (g *spatial) each(x, y, r float32, fn func(i int32) bool) {
	x0, y0 := int(x-r)/cellSize, int(y-r)/cellSize
	x1, y1 := int(x+r)/cellSize, int(y+r)/cellSize
	x0, y0 = max(x0, 0), max(y0, 0)
	x1, y1 = min(x1, g.cw-1), min(y1, g.ch-1)
	for cy := y0; cy <= y1; cy++ {
		for cx := x0; cx <= x1; cx++ {
			for _, i := range g.in(cy*g.cw + cx) {
				if !fn(i) {
					return
				}
			}
		}
	}
}
