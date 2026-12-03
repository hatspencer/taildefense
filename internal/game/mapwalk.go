package game

import "errors"

// MapSnap is how far, in tiles, from the spot picked on the map a walk ordered there looks for
// ground to stand on: a click on a map a few pixels a tile is never quite where it was meant.
const MapSnap = 2

// Walks ordered on the map (WalkTo) are refused for these.
var (
	ErrNoGround = errors.New("cannot walk there")
	ErrNoWay    = errors.New("no way there from here")
)

// WalkTo walks the player to the spot x, y picked on the map (the page's minimap and expanded
// map): to it if a survivor can stand there, else to the middle of the nearest tile within
// MapSnap that the paths go over. It is refused, and the order in hand kept, when there is
// none, or when no way over the ground leads there from where the player stands. Before wave 1
// the walk stops at the opening's fence, as any walk ordered does.
func (w *World) WalkTo(p *Player, x, y float32) error {
	gx, gy, ok := w.MapSpot(x, y)
	if !ok {
		return ErrNoGround
	}
	if !w.reaches(p.X, p.Y, gx, gy) {
		return ErrNoWay
	}
	w.order(p, Order{Kind: OrderMove, X: gx, Y: gy, Map: true})
	dx, dy := p.Order.X-p.X, p.Order.Y-p.Y
	p.Order.Left = sqrt32(dx*dx + dy*dy)
	return nil
}

// MapSpot is where a walk ordered at x, y on the map goes (WalkTo); false when it goes nowhere.
func (w *World) MapSpot(x, y float32) (float32, float32, bool) {
	if !(x >= 0 && y >= 0 && x < float32(w.W) && y < float32(w.H)) {
		return 0, 0, false
	}
	tx, ty := int(x), int(y)
	if walkable(w, tx, ty) && CanStand(w, x, y) {
		return x, y, true
	}
	const reach = MapSnap + .5
	best, bx, by := float32(reach*reach), float32(0), float32(0)
	ok := false
	for j := ty - MapSnap; j <= ty+MapSnap; j++ {
		for i := tx - MapSnap; i <= tx+MapSnap; i++ {
			if i < 0 || j < 0 || i >= w.W || j >= w.H {
				continue
			}
			cx, cy := float32(i)+.5, float32(j)+.5
			dx, dy := cx-x, cy-y
			if d := dx*dx + dy*dy; d < best && walkable(w, i, j) && CanStand(w, cx, cy) {
				best, bx, by, ok = d, cx, cy, true
			}
		}
	}
	return bx, by, ok
}

// reaches reports whether the ground joins x0, y0 to x1, y1: whether they lie in one stretch of
// open terrain, water, trees and rock aside. What stands on it (walls, wrecks) the walk goes
// round or as near as it can, as any walk does.
func (w *World) reaches(x0, y0, x1, y1 float32) bool {
	if w.reach == nil {
		w.reach = landLabels(w.Terrain, w.W, w.H)
	}
	a, b := w.reach[int(y0)*w.W+int(x0)], w.reach[int(y1)*w.W+int(x1)]
	// Standing somewhere the terrain calls solid (a cleared pad's edge, a shove): let it try.
	return a == 0 || a == b
}

// landLabels numbers the 4-connected stretches of open terrain from 1; solid tiles are 0. A
// diagonal step needs both tiles beside it open (pathfinder.find), so 4-connected is how far
// the paths go.
func landLabels(t []Tile, W, H int) []int32 {
	lab := make([]int32, W*H)
	var stack []int32
	n := int32(0)
	for s := range t {
		if lab[s] != 0 || t[s].Solid() {
			continue
		}
		n++
		lab[s] = n
		stack = append(stack[:0], int32(s))
		for len(stack) > 0 {
			i := int(stack[len(stack)-1])
			stack = stack[:len(stack)-1]
			x, y := i%W, i/W
			for _, d := range [4][2]int{{1, 0}, {-1, 0}, {0, 1}, {0, -1}} {
				nx, ny := x+d[0], y+d[1]
				if nx < 0 || ny < 0 || nx >= W || ny >= H {
					continue
				}
				j := ny*W + nx
				if lab[j] == 0 && !t[j].Solid() {
					lab[j] = n
					stack = append(stack, int32(j))
				}
			}
		}
	}
	return lab
}

// walkOn plans the rest of a walk ordered on the map whose path ran out short of the spot: a
// long way round can be more than one search reaches (maxExpand). Only while each leg brings
// the player a tile nearer; false when the walk is over.
func (w *World) walkOn(p *Player) bool {
	o := &p.Order
	if !o.Map {
		return false
	}
	dx, dy := o.X-p.X, o.Y-p.Y
	d := sqrt32(dx*dx + dy*dy)
	if d <= 1 || d > o.Left-1 {
		return false
	}
	o.Left = d
	w.route(p, o.X, o.Y)
	return !p.walk.done()
}
