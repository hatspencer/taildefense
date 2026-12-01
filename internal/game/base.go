package game

import (
	"math"
	"math/rand/v2"
	"strings"
)

// The military base: one on every map, far out past the far ring where the map has room for
// it, the army's last stand and where it lost. A chain-link compound 31 by 25 tiles, its gate
// towards the middle with a guard hut and the barrier snapped beside it, a stretch of the
// fence torn down on one side; inside, the armoury (a concrete blockhouse searched from
// inside, as the cemetery's crypt is), a hangar, two watchtowers at opposite corners, sandbag
// runs covering the gate and the armoury's door, a helipad, and two or three of the army's
// carriers and tanks still parked in the yard. Laid from its plan as the cemetery and the
// quarantine camp are (yard), and drawn by the page from the same plan
// (web/src/scene/places.ts BASE_PLAN, base.ts its pieces).
//
// It pays the best of any place on the map: the armoury's racks hold a jackpot, something rare
// besides, a crate of rounds for the gun in hand and a medkit. It is held the hardest too: a
// goliath asleep in the yard before the sandbags that cover the armoury's door (too big for the
// armoury's three-tile room), a mauler at the door, brutes at the gate and the hangar, and the
// rest of a garrison half again the size of an outpost's about the yard.

// basePlan, as the cemetery's: x across, y along towards the gate, the last row towards the
// middle. Wall (TRock): 'f' the fence, 'a' the armoury's walls, 'H' the hangar, 'T' a
// watchtower, 'g' the guard hut, 'S' sandbags. Floor: ',' the armoury's, 's' where it is
// searched from, 'd' its doorway, 'p' the helipad. The rest is the yard's dirt: '.', 't' where
// the fence was torn down, 'b' the barrier's post, 'V' where a carrier or a tank may be parked,
// the garrison's posts ('0' before the sandbags covering the armoury's door, '1' outside the
// door itself, '2' inside the gate, '3' before the hangar's doors), and the page's dressing ('k' windsock, 'y' flag, 'c' ammunition, 'u' fuel
// drums, 'G' generator, 'L' a fallen floodlight, 'r' tyres).
var basePlan = [...]string{
	"fffffffffffffffffffffffffffffff",
	"fTT...........................f",
	"fTT.........aaaaaaa...G.......f",
	"f.......c...a,,,,,a...........f",
	"f...........a,,s,,a.......V...f",
	"f...........a,,,,,a...........f",
	"f..........yaaadaaa...........f",
	"f..............1..............f",
	"f............SSSSS............f",
	"t.........................k...f",
	"t.HHHHHHHH.....0....pppppp....f",
	"t.HHHHHHHH..........pppppp....f",
	"f.HHHHHHHH..3.......pppppp....f",
	"f.HHHHHHHH..........pppppp....f",
	"f.HHHHHHHH..........pppppp....f",
	"f.HHHHHHHH..........pppppp....f",
	"f..u.......r..................f",
	"f.............................f",
	"f.....V...........L.......V...f",
	"f.............................f",
	"f.........SSS.....SSS.........f",
	"f.........S.........S......TT.f",
	"f.............2..2.........TT.f",
	"f.............................f",
	"ffffffffffffgb....fffffffffffff",
}

const (
	baseGarrison = 6 // guards over an outpost's, before difficulty
	baseRounds   = 2 // the levels the crate of rounds puts on the gun in hand
)

// baseCell is the tile of a cell of the base's plan.
func baseCell(c byte) Tile {
	switch c {
	case 'f', 'a', 'H', 'T', 'g', 'S':
		return TRock
	case ',', 's', 'd', 'p':
		return TFloor
	}
	return TDirt
}

// militaryBase lays the base past the far ring, or where the far ring has no room for it
// nearer, as near as the far-out places may come.
func militaryBase(t []Tile, w, h int, rng *rand.Rand, road []bool, houses []ruin) []ruin {
	for _, near := range [...]float64{tierFar, expanseNear} {
		houses = yard(t, w, h, rng, road, houses, basePlan[:], near, baseCell, func(r *ruin) { r.base = true })
		if n := len(houses); n > 0 && houses[n-1].base {
			break
		}
	}
	return houses
}

// baseCells is, per character of the plan, the cells marked with it.
var baseCells = func() map[byte][][2]int {
	out := map[byte][][2]int{}
	for ly, row := range basePlan {
		for lx := 0; lx < len(row); lx++ {
			out[row[lx]] = append(out[row[lx]], [2]int{lx, ly})
		}
	}
	return out
}()

// baseAt is the middle of the map tile under cell c of base s's plan.
func baseAt(s *Site, c [2]int) (float32, float32) {
	ax, ay, fx, fy := planOrigin(basePlan[:], s)
	x, y := planAt(ax, ay, fx, fy, c[0], c[1])
	return float32(x) + .5, float32(y) + .5
}

// baseSite lays the base's site, searched in the armoury, and the armour parked in its yard:
// two or three of its 'V' cells, the first a tank, each along the yard's rows or across them,
// a little askew, where it shuts no way.
func (w *World) baseSite(rng *rand.Rand, sites []Site, r ruin) []Site {
	sx, sy := float32(r.cx)+.5, float32(r.cy)+.5
	if !CanStand(w, sx, sy) || w.flow.dist[r.cy*w.W+r.cx] >= unreachable {
		return sites
	}
	sites = append(sites, Site{Kind: SiteBase, X: int16(r.x), Y: int16(r.y), W: uint8(r.w), H: uint8(r.h), SX: sx, SY: sy,
		Tier: tierAt(sx-w.CoreX, sy-w.CoreY), Yaw: r.yaw, Guard: SiteDefs[SiteBase].Guard})
	b := sites[len(sites)-1]
	spots := append([][2]int(nil), baseCells['V']...)
	rng.Shuffle(len(spots), func(i, j int) { spots[i], spots[j] = spots[j], spots[i] })
	want, along := 2+rng.IntN(2), yawStep(float64(r.yaw))
	var laid []Site
	for _, c := range spots {
		if len(laid) == want {
			break
		}
		k := SiteAPC
		if len(laid) == 0 || rng.IntN(3) == 0 {
			k = SiteBattleTank
		}
		x, y := baseAt(&b, c)
		for try := 0; try < 6; try++ {
			v := w.expanseSite(k, x, y, along+64*rng.IntN(4)+rng.IntN(9)-4)
			hl, hw := wreckHalf(k)
			ok := w.openUnder(&v, hl, hw) && w.besideReach(&v) && !w.wreckCutsWay(&v) && slotsFree(sites, &v)
			for i := range laid {
				ok = ok && boxGap(&laid[i], &v) > 1.5
			}
			if ok {
				if k.Lootable() {
					v.Guard = SiteDefs[k].Guard
				}
				laid = append(laid, v)
				sites = append(sites, v)
				break
			}
		}
	}
	return sites
}

// basePost is where guard j of base s sleeps: the first before the sandbags covering the
// armoury's door, the next at the door, two inside the gate, one before the hangar, the rest
// anywhere about the yard.
func (w *World) basePost(s *Site, j int) (float32, float32) {
	var c [2]int
	switch {
	case j == 0:
		c = baseCells['0'][0]
	case j == 1:
		c = baseCells['1'][0]
	case j <= 3:
		c = baseCells['2'][j-2]
	case j == 4:
		c = baseCells['3'][0]
	default:
		yard := baseCells['.']
		c = yard[w.rng.IntN(len(yard))]
	}
	x, y := baseAt(s, c)
	return x + (w.rng.Float32()-.5)*.6, y + (w.rng.Float32()-.5)*.6
}

// baseGuard is the kind of guard j of a base: a goliath before the armoury, a mauler at its door,
// brutes at the gate and before the hangar (a mauler there too once the waves are hard), and
// the yard's left to the usual roll (ok false).
func (w *World) baseGuard(j int) (CreepKind, bool) {
	switch {
	case j == 0:
		return CGoliath, true
	case j == 1:
		return CMauler, true
	case j == 4 && w.Wave >= 12:
		return CMauler, true
	case j <= 4:
		return CBrute, true
	}
	return 0, false
}

// searchBase empties the armoury: a jackpot off its racks, something rare or better besides, a
// crate of rounds for the gun in hand (two levels on it, or gold if it can take no more) and a
// medkit, the army's weapons first.
func (w *World) searchBase(p *Player, s *Site) {
	got := []string{w.grant(p, Jackpot, FavorWeapons)}
	got = append(got, w.grant(p, max(RollRarity(w.rng.Float64(), w.Luck(p, s)), Rare), FavorWeapons))
	if g, ok := w.giveUpgrade(p, p.Cur, baseRounds); ok {
		got = append(got, g)
	} else {
		got = append(got, w.grant(p, Good, FavorNone))
	}
	if p.Medkits < p.MedkitMax() {
		p.Medkits++
		got = append(got, "a medkit")
	}
	p.Dry = 0
	w.Blasts = append(w.Blasts, Blast{s.SX, s.SY, 1.5, 5})
	w.note(1, "%s emptied the military base's armoury: %s  ·  jackpot", p.Name, strings.Join(got, ", "))
}

// baseKeep is the far-out ground the base keeps for itself: its compound.
func baseKeep(r ruin) keepArea {
	return keepArea{float32(r.x) + float32(r.w)/2, float32(r.y) + float32(r.h)/2, float32(math.Hypot(float64(r.w), float64(r.h)) / 2)}
}
