package playtest

import "taildefense/internal/game"

// The bots build no bait pit either, so in none of their games did one go off under a mauler
// with a survivor in its hands: the survivor stayed pinned until the pit let go, seconds later,
// and was then hauled to it through whatever stood between. BaitByTheGate digs one on the way in
// to the base, and the kits place it (Session.Arm). That alone does not meet it: armed survivors
// kill a mauler before it reaches them, and one without a kit is grabbed far out from the base,
// tens of tiles from the pit. TestABaitPitTakesAMaulerWithItsHandsFull has it happen at the pit.

// How far from the generator's middle the pit is dug: past the starting walls, 14 out.
const baitFrom, baitTo = 15, 22

// BaitByTheGate has player 0 dig a bait pit just outside the walls, where the most ways in to
// the generator pass and nearest in of those, and reports whether there is a place for one on
// this map. They are set down beside it to build it and put back after, and pay nothing.
func (s *Session) BaitByTheGate() (bool, error) {
	w, p := s.W, s.W.Players[0]
	gold := p.Gold
	p.Gold = 1 << 24
	defer func() { p.Gold = gold }()
	ways, tiles := waysIn(w)
	most, bx, by := 0, 0, 0
	for _, at := range tiles {
		d := d2(float32(at[0])+.5, float32(at[1])+.5, w.CoreX, w.CoreY)
		if d < baitFrom*baitFrom || d > baitTo*baitTo || ways[at] < most {
			continue
		}
		if w.CanBuildFrom(p, game.STrapBait, at[0]-1, at[1]-1) == nil {
			most, bx, by = ways[at], at[0], at[1]
		}
	}
	if most == 0 {
		return false, nil
	}
	return true, s.buildTrap(game.STrapBait, bx, by, 0)
}

// holders notes who is in whose hands now, and returns a count for after the tick of those a
// bait pit freed by taking the creep that held them.
func (s *Session) holders() func() int {
	w := s.W
	by := make(map[uint16]*game.Player)
	for _, p := range w.Players {
		if id, ok := p.Holder(); ok {
			by[id] = p
		}
	}
	return func() int {
		n := 0
		if len(by) == 0 {
			return 0
		}
		for i := range w.Creeps {
			c := &w.Creeps[i]
			if p := by[c.ID]; p != nil && c.Held() && !p.Held() {
				n++
			}
		}
		return n
	}
}
