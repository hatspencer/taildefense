package playtest

import (
	"fmt"
	"math"

	"taildefense/internal/game"
	"taildefense/internal/netplay"
)

// The bots build no catapult pit, so nothing they do throws a creep into water. CatapultByWater
// does it for them: on a map where a way in passes a lake it puts one catapult on that way,
// facing the water. The kits place it (Session.Arm), so the soaks and the fuzzers have it too.

// How far out a catapult throws and how far off its facing, as the sim has them
// (internal/game/traps.go), and the least share of its throws that must come down in water.
const (
	throwNear, throwFar = 6, 10
	throwSpread         = 15 * math.Pi / 180
	wetEnough           = .6
)

// wetShare is the share of the throws of a catapult with its middle at x, y, facing f, that
// would come down in water.
func wetShare(w *game.World, x, y float32, f uint8) float32 {
	n, wet := 0, 0
	for d := float64(throwNear); d <= throwFar; d++ {
		for k := -2; k <= 2; k++ {
			a := float64(f)*math.Pi/4 + float64(k)/2*throwSpread
			n++
			if w.At(int(float64(x)+math.Cos(a)*d), int(float64(y)+math.Sin(a)*d)) == game.TWater {
				wet++
			}
		}
	}
	return float32(wet) / float32(n)
}

// CatapultByWater has player 0 build a catapult pit on a way in to the generator that throws
// into water, and reports whether there is a place for one on this map. It is put where the
// most ways in pass and the most of its throws are wet. The player is set down beside it to
// build it and put back after, and pays nothing.
func (s *Session) CatapultByWater() (bool, error) {
	w, p := s.W, s.W.Players[0]
	gold := p.Gold
	p.Gold = 1 << 24
	defer func() { p.Gold = gold }()
	ways, tiles := waysIn(w)
	best, bx, by, bf := float32(0), 0, 0, uint8(0)
	for _, at := range tiles {
		if w.CanBuildFrom(p, game.STrapCatapult, at[0]-1, at[1]-1) != nil {
			continue
		}
		for f := range uint8(8) {
			wet := wetShare(w, float32(at[0])+.5, float32(at[1])+.5, f)
			if score := wet * float32(ways[at]); wet >= wetEnough && score > best {
				best, bx, by, bf = score, at[0], at[1], f
			}
		}
	}
	if best == 0 {
		return false, nil
	}
	return true, s.buildTrap(game.STrapCatapult, bx, by, bf)
}

// waysIn is how many of the ways in to the generator pass each tile, from every place a wave
// comes in, and those tiles in the order they are met, so a choice among them is the same every
// time.
func waysIn(w *game.World) (ways map[[2]int]int, tiles [][2]int) {
	ways = map[[2]int]int{}
	for _, sp := range w.SpawnPts {
		x, y := int(sp[0]), int(sp[1])
		for range 2 * (w.W + w.H) {
			at := [2]int{x, y}
			if ways[at] == 0 {
				tiles = append(tiles, at)
			}
			ways[at]++
			nx, ny, ok := w.StepIn(x, y)
			if !ok {
				break
			}
			x, y = nx, ny
		}
	}
	return ways, tiles
}

// buildTrap has player 0 build a trap of kind k with its middle on tile x, y, facing f, through
// the command path. They are set down beside it to build it and put back after.
func (s *Session) buildTrap(k game.StructKind, x, y int, f uint8) error {
	w, p := s.W, s.W.Players[0]
	px, py := p.X, p.Y
	defer func() { p.X, p.Y = px, py }()
	p.X, p.Y = float32(x)+.5, float32(y)+.5
	c := netplay.Cmd{Op: netplay.OpBuild, A: uint8(k), B: f, X: float32(x - 1), Y: float32(y - 1)}
	if err := s.Do(0, c); err != nil {
		return fmt.Errorf("a %s, %+v: %w", game.Structs[k].Name, c, err)
	}
	for t := 0; !trapAt(w, k, x, y); t++ {
		if t > 5*game.TickRate {
			return fmt.Errorf("the %s at %d,%d was not built", game.Structs[k].Name, x, y)
		}
		if err := s.Step(); err != nil {
			return err
		}
	}
	return nil
}

// trapAt reports whether a trap of kind k lies on tile x, y.
func trapAt(w *game.World, k game.StructKind, x, y int) bool {
	si := w.FloorAt(x, y)
	return si >= 0 && w.Structs[si].Kind == k
}
