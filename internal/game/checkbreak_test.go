package game

import (
	"strings"
	"testing"
)

// World.Check still catches each invariant broken on purpose after its tile scan and its id
// set were made faster: a stale tile in either grid, anywhere in a block of eight or in the
// tail, a free id twice, a live creep's id also free, an unindexed creep, a survivor in a wall.
func TestCheckCatchesWhatItIsMadeFor(t *testing.T) {
	cases := []struct {
		name, want string
		breakIt    func(w *World)
	}{
		{"a wall's tile left behind", "maps to dead structure", func(w *World) {
			x, y := spot(w)
			si := w.place(SWall, x, y, 0)
			w.Structs[si].Alive = false
			s := &w.Structs[si]
			for ty := int(s.Y); ty < int(s.Y)+int(s.H); ty++ {
				for tx := int(s.X); tx < int(s.X)+int(s.W); tx++ {
					if tx != int(s.X) || ty != int(s.Y) {
						w.structAt[ty*w.W+tx] = -1
					}
				}
			}
		}},
		{"the first tile", "maps to dead structure", func(w *World) { w.structAt[0] = int16(len(w.Structs)) }},
		{"the last tile", "maps to dead structure", func(w *World) { w.structAt[len(w.structAt)-1] = int16(len(w.Structs) + 3) }},
		{"a floor tile mid-block", "maps to dead structure", func(w *World) {
			x, y := spot(w)
			si := w.place(SWall, x, y, 0)
			w.remove(si)
			w.floorAt[8*1000+5] = int16(si)
		}},
		{"a free id twice", "free id", func(w *World) {
			w.freed = append(w.freed, w.freeIDs[0])
			w.freeIDs = w.freeIDs[1:]
			w.freed = append(w.freed, w.freed[0])
		}},
		{"a creep's id free", "free, or taken twice", func(w *World) {
			w.SpawnCreep(CWalker, w.CoreX+30, w.CoreY)
			w.freeIDs[0] = w.Creeps[0].ID
		}},
		{"an unindexed creep", "found by its id", func(w *World) {
			w.SpawnCreep(CWalker, w.CoreX+30, w.CoreY)
			w.byID[w.Creeps[0].ID] = -1
		}},
		{"a survivor in a wall", "stands inside", func(w *World) {
			p, _ := w.Join("ana", "ana@example")
			x, y := spot(w)
			w.place(SWall, x, y, 0)
			p.X, p.Y = float32(x)+.5, float32(y)+.5
		}},
	}
	for _, c := range cases {
		w := newBare(4)
		if err := w.Check(); err != nil {
			t.Fatalf("%s: before: %v", c.name, err)
		}
		c.breakIt(w)
		err := w.Check()
		if err == nil || !strings.Contains(err.Error(), c.want) {
			t.Errorf("%s: %v, want %q", c.name, err, c.want)
		}
	}
}

// spot is an open tile with nothing built on it or round it, away from the generator.
func spot(w *World) (int, int) {
	for y := int(w.CoreY) + 20; y < w.H-2; y++ {
		for x := int(w.CoreX) + 20; x < w.W-2; x++ {
			open := true
			for dy := -1; dy <= 1; dy++ {
				for dx := -1; dx <= 1; dx++ {
					open = open && w.StructAt(x+dx, y+dy) < 0 && w.floorAt[(y+dy)*w.W+x+dx] < 0 && !w.At(x+dx, y+dy).Solid()
				}
			}
			if open {
				return x, y
			}
		}
	}
	panic("no open ground")
}
