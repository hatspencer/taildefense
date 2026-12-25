package game

import (
	"fmt"
	"math"
	"math/rand/v2"
)

// The deck's later big places (deck.go): the scrapyard, the fairground and the sawmill. None
// cuts the map's ground: each is a yard of open grass, laid after the expanse's places and
// before the small ones, from a generator of its own, middle ring or further, its gate towards
// the middle. The yard is a site of its own (SiteScrapyard, SiteFairground, SiteSawmill) whose
// x, y, w, h is the ground the page fences and dresses, and whose yaw is the way its gate
// faces; the rest are one-tile sites inside it, laid from a plan in the yard's frame (x
// towards the gate, y across), each solid to survivors as a box at its yaw. The fence is the
// page's: it stops nothing.
//
// Each has a rule of its own:
//   - the scrapyard's crane holds a car hulk on its magnet over the yard. A shot or a blast
//     that reaches the hulk drops it, once a game: it crushes the dead under it, hurts a
//     survivor there, and the crash wakes the guards and draws the wanderers round it.
//   - the fairground's generator is a switch, thrown as the radio mast's is (search, then
//     switchFair). Lit, its booths pay a step better; lighting it wakes every sleeper at the
//     fair, and while it runs the noise draws the wanderers round it every so often. It can
//     be switched off again, and it never runs out.
//   - the sawmill's log pile is chocked. A shot or a blast that reaches it lets the logs go,
//     once a game: they roll down a lane along its yaw and flatten what stands in it, a
//     survivor too. Its sheds give tools and gear and never a weapon (FavorTools).

const (
	bigApart = 14 // tiles from a landmark's ground the yard keeps, past its own corners
	bigTries = 4000

	hulkOut    = 3    // tiles from the crane's middle, along its yaw, where the hulk hangs
	hulkR      = 1.6  // the hulk crushes what stands within this of where it lands
	hulkBody   = .9   // how close to the hulk a shot or a blast must come to strike it
	hulkDamage = 1500 // to each creep under it: all but the heaviest die
	hulkHurt   = 80   // to a survivor under it
	hulkDin    = 30   // tiles round the crash the dead hear it

	logLane   = 8   // tiles the logs roll, from the pile's front along its yaw
	logHalfW  = .8  // half the lane's width
	logBody   = 1.2 // how close to the pile's middle a shot or a blast must come to free it
	logDamage = 900 // to each creep in the lane
	logHurt   = 60  // to a survivor in it

	fairDin   = 40 // tiles round the generator the wanderers hear the lit midway
	fairPulse = 20 // seconds between the lit midway's draws
)

// BlastHulk is the crane's hulk landing (r how far it crushes), BlastLogs the log pile let go
// (at the pile, r the lane's length; the page rolls the logs along the pile's yaw) and
// BlastFair the fair's generator thrown on or the lit midway's draw (r how far it is heard).
const (
	BlastHulk = 25
	BlastLogs = 26
	BlastFair = 27
)

// bigPart is one site of a big place's plan: its kind, its middle in the yard's frame and its
// yaw from the yard's, in 256ths of a turn.
type bigPart struct {
	kind   SiteKind
	x, y   float32
	turn   int
	choice bool // one of several slots, of which the plan takes some
	still  bool // turn is the map's, not the yard's: the Ferris wheel faces the camera
}

// The plans. The scrapyard is 13 by 11 tiles, the fairground 14 by 10, the sawmill 13 by 9:
// bigger than first meant, for parts built to half lengths of up to 2.4 with a survivor's way
// between them. A part's offset is whole along an odd side and a half along an even one, so
// it lands on its tile's middle.
var (
	scrapPlan = []bigPart{
		{kind: SiteCrane, x: -4, y: -3},
		{kind: SiteYardOffice, x: 4, y: -3, turn: 128},
		{kind: SiteCarStack, x: -5, y: 3, turn: 64, choice: true},
		{kind: SiteCarStack, x: -2, y: 3, turn: 64, choice: true},
		{kind: SiteCarStack, x: 1, y: 3, turn: 64, choice: true},
		{kind: SiteCarStack, x: 4, y: 3, turn: 64, choice: true},
	}
	fairPlan = []bigPart{
		{kind: SiteFerrisWheel, x: -3.5, y: -3.5, still: true},
		{kind: SiteCarousel, x: -4.5, y: 2.5},
		{kind: SiteFairGen, x: 5.5, y: 3.5},
		{kind: SiteBooth, x: -.5, y: 3.5, turn: 192, choice: true},
		{kind: SiteBooth, x: 2.5, y: 3.5, turn: 192, choice: true},
		{kind: SiteBooth, x: 1.5, y: -3.5, turn: 64, choice: true},
		{kind: SiteBooth, x: 4.5, y: -3.5, turn: 64, choice: true},
	}
	millPlan = []bigPart{
		{kind: SiteMillShed, x: -2, y: -2},
		{kind: SiteToolShed, x: 3, y: -2},
		{kind: SiteLogPile, x: -4, y: 3},
	}
)

// placeBig lays the big places the deck drew that cut no ground: the scrapyard, the fairground
// and the sawmill.
func (w *World) placeBig(sites []Site) []Site {
	d := DrawDeck(w.Seed)
	if d.Big[CardScrapyard] {
		rng := rand.New(rand.NewPCG(w.Seed, 0x5c4a9))
		sites = w.layYard(rng, sites, SiteScrapyard, 13, 11, scrapPlan, 3+rng.IntN(2))
	}
	if d.Big[CardFairground] {
		rng := rand.New(rand.NewPCG(w.Seed, 0xfa125))
		sites = w.layYard(rng, sites, SiteFairground, 14, 10, fairPlan, 3+rng.IntN(2))
	}
	if d.Big[CardSawmill] {
		rng := rand.New(rand.NewPCG(w.Seed, 0x5a3311))
		sites = w.layYard(rng, sites, SiteSawmill, 13, 9, millPlan, 0)
	}
	return sites
}

// layYard lays a big place of kind k, a yard yw by yh tiles, from plan, taking n of its
// choice slots. The sawmill takes, of the first dozen spots that do, the one with the most
// wood behind it.
func (w *World) layYard(rng *rand.Rand, sites []Site, k SiteKind, yw, yh int, plan []bigPart, n int) []Site {
	var best []Site
	bestWood := -1
	found := 0
	for try := 0; try < bigTries && found < 12; try++ {
		tx := sceneryEdge + 8 + rng.IntN(w.W-2*sceneryEdge-16)
		ty := sceneryEdge + 8 + rng.IntN(w.H-2*sceneryEdge-16)
		fx, fy := faceMiddle(w.W, w.H, tx, ty)
		turn := 0
		switch {
		case fx < 0:
			turn = 2
		case fy > 0:
			turn = 1
		case fy < 0:
			turn = 3
		}
		if k == SiteFairground && turn%2 == 1 {
			// The fair's gate faces east or west, whichever is nearer the middle: the Ferris
			// wheel keeps its face to the camera, and a turned yard would not hold it.
			turn = 0
			if tx > w.W/2 {
				turn = 2
			}
		}
		rw, rh := yw, yh
		if turn%2 == 1 {
			rw, rh = yh, yw
		}
		cx, cy := float32(tx)+.5*float32(rw%2), float32(ty)+.5*float32(rh%2)
		yard := Site{Kind: k, X: int16(int(cx) - rw/2), Y: int16(int(cy) - rh/2), W: uint8(rw), H: uint8(rh),
			SX: cx, SY: cy, Yaw: stepYaw(64 * turn)}
		yard.Tier = tierAt(cx-w.CoreX, cy-w.CoreY)
		if !w.yardGround(sites, &yard) {
			continue
		}
		slots := rng.Perm(len(plan))
		take := map[int]bool{}
		for _, i := range slots {
			if plan[i].choice && len(take) < n {
				take[i] = true
			}
		}
		laid := append(sites[:len(sites):len(sites)], yard)
		ok := true
		for i, part := range plan {
			if part.choice && !take[i] {
				continue
			}
			px, py, pturn := part.x, part.y, part.turn
			if k == SiteFairground && turn == 2 {
				// A fair whose gate faces west is the plan mirrored across the gate's axis, so
				// the Ferris wheel still stands at the map's north, behind the rest from the
				// camera; a booth still faces the aisle.
				py, pturn = -py, (256-pturn)%256
			}
			x, y := yardAt(&yard, px, py)
			yaw := 64*turn + pturn
			if part.still {
				yaw = part.turn
			}
			s := w.expanseSite(part.kind, x, y, yaw)
			if !w.fits(laid[:len(laid)-1], &s) {
				ok = false
				break
			}
			laid = append(laid, s)
		}
		if !ok || !w.ruleRoom(laid[len(sites):]) {
			continue
		}
		found++
		wood := 0
		if k == SiteSawmill {
			wood = w.woodBehind(&yard)
		}
		if wood > bestWood {
			best, bestWood = laid[len(sites):], wood
		}
		if k != SiteSawmill {
			break
		}
	}
	if best == nil {
		return sites
	}
	// The yard goes last, so the parts' guards and searches come before it in the list; its
	// footprint then keeps what is laid after it out.
	yard := best[0]
	for _, s := range best[1:] {
		s.Guard = w.partGuard(rng, &s)
		sites = append(sites, s)
	}
	return append(sites, yard)
}

// yardAt is the point x, y in yard's frame on the map.
func yardAt(yard *Site, x, y float32) (float32, float32) {
	c, s := float32(math.Cos(float64(yard.Yaw))), float32(math.Sin(float64(yard.Yaw)))
	return yard.SX + c*x - s*y, yard.SY + s*x + c*y
}

// yardGround reports whether yard's ground can hold it: on the map, middle ring or further, all
// open grass or sand a tile past its edge, no road within two of it, off the far-out places'
// ground and the helipad, and clear of every site laid, and of a landmark by bigApart.
func (w *World) yardGround(sites []Site, yard *Site) bool {
	if yard.Tier < 1 {
		return false
	}
	x0, y0, x1, y1 := int(yard.X)-1, int(yard.Y)-1, int(yard.X)+int(yard.W), int(yard.Y)+int(yard.H)
	if x0 < sceneryEdge || y0 < sceneryEdge || x1 >= w.W-sceneryEdge || y1 >= w.H-sceneryEdge {
		return false
	}
	for y := y0; y <= y1; y++ {
		for x := x0; x <= x1; x++ {
			if t := w.At(x, y); t != TGrass && t != TSand {
				return false
			}
		}
	}
	half := float32(math.Hypot(float64(yard.W), float64(yard.H))) / 2
	if w.roadWithin(int(yard.SX), int(yard.SY), int(half)+2) || w.kept(yard.SX, yard.SY, half) || w.nearPad(yard.SX, yard.SY, lootClear+half) {
		return false
	}
	return ringClear(sites, yard.SX, yard.SY, half+2, half+bigApart, yard.Kind, 0) && !underWires(sites, yard.SX, yard.SY, half+2)
}

// underWires reports whether the power line's wires pass within r of x, y. The page wires each
// pylon to the nearest later one 6 to 30 tiles off (PROTOCOL.md); a yard keeps out from under
// them, so the sawmill's logs never roll along the line's corridor.
func underWires(sites []Site, x, y, r float32) bool {
	for i := range sites {
		if sites[i].Kind != SitePylon {
			continue
		}
		a := &sites[i]
		var b *Site
		best := float32(30 * 30)
		for j := i + 1; j < len(sites); j++ {
			o := &sites[j]
			if o.Kind != SitePylon {
				continue
			}
			if dx, dy := o.SX-a.SX, o.SY-a.SY; dx*dx+dy*dy >= 6*6 && dx*dx+dy*dy <= best {
				d := dx*dx + dy*dy
				b, best = o, d
			}
		}
		if b == nil {
			continue
		}
		dx, dy := b.SX-a.SX, b.SY-a.SY
		t := min(max(((x-a.SX)*dx+(y-a.SY)*dy)/(dx*dx+dy*dy), 0), 1)
		if ex, ey := x-a.SX-t*dx, y-a.SY-t*dy; ex*ex+ey*ey < r*r {
			return true
		}
	}
	return false
}

// ruleRoom reports whether a big place's parts leave its rule room: the ground under the
// crane's hulk, and the log pile's lane, open for the dead to stand in and clear of the
// parts.
func (w *World) ruleRoom(parts []Site) bool {
	for i := range parts {
		s := &parts[i]
		switch s.Kind {
		case SiteCrane:
			x, y := hulkAt(s)
			if !w.openFor(parts, x, y, hulkR) {
				return false
			}
		case SiteLogPile:
			hl, _ := wreckHalf(s.Kind)
			c, sn := float32(math.Cos(float64(s.Yaw))), float32(math.Sin(float64(s.Yaw)))
			for t := hl + .5; t <= hl+logLane; t++ {
				for _, v := range [...]float32{-logHalfW + .3, 0, logHalfW - .3} {
					if !w.openFor(parts[:i], s.SX+c*t-sn*v, s.SY+sn*t+c*v, .3) || !w.openFor(parts[i+1:], s.SX+c*t-sn*v, s.SY+sn*t+c*v, .3) {
						return false
					}
				}
			}
		}
	}
	return true
}

// openFor reports whether a survivor could stand at x, y, and no part's box is within r of it.
func (w *World) openFor(parts []Site, x, y, r float32) bool {
	if !CanStand(groundOnly{w}, x, y) {
		return false
	}
	for i := range parts {
		if solidSite(parts[i].Kind) && parts[i].Kind != SiteCrane && wreckDist(&parts[i], x, y) < r*.5 {
			return false
		}
	}
	return true
}

// woodBehind counts the trees in the four tiles behind the yard, away from its gate.
func (w *World) woodBehind(yard *Site) int {
	fw, fh := float32(yard.W), float32(yard.H)
	if math.Abs(math.Sin(float64(yard.Yaw))) > .5 {
		fw, fh = fh, fw // a yard turned a right angle: its frame's sides are the other way
	}
	n := 0
	for d := float32(.5); d < 4; d++ {
		for a := -fh / 2; a <= fh/2; a++ {
			x, y := yardAt(yard, -fw/2-d, a)
			if w.At(int(x), int(y)) == TTree {
				n++
			}
		}
	}
	return n
}

// partGuard is the guard a big place's part sleeps under: its office and mill shed a guard of
// their ring, a car stack now and then a few, every booth a few (the fair's sleepers), the rest
// none.
func (w *World) partGuard(rng *rand.Rand, s *Site) uint8 {
	switch s.Kind {
	case SiteYardOffice, SiteMillShed:
		return rollGuard(rng, s.Tier, 1)
	case SiteCarStack:
		return uint8(rng.IntN(2))
	case SiteBooth:
		return 1
	}
	return 0
}

// hulkAt is where the crane's hulk hangs, and lands.
func hulkAt(s *Site) (float32, float32) {
	return s.SX + hulkOut*float32(math.Cos(float64(s.Yaw))), s.SY + hulkOut*float32(math.Sin(float64(s.Yaw)))
}

// shotAt is the point a shot or a blast must reach to set off site s: the crane's hulk, or the
// middle of anything else.
func shotAt(s *Site) (float32, float32) {
	if s.Kind == SiteCrane {
		return hulkAt(s)
	}
	return s.SX, s.SY
}

// dropHulk is the crane's hulk let go: it crushes what stands under it and the crash is heard.
func (w *World) dropHulk(i int) {
	s := &w.Sites[i]
	s.Searched, s.fuse = true, 0
	w.hulkDrops++
	by := s.by
	hx, hy := hulkAt(s)
	w.crush(by, func(px, py, r float32) bool {
		dx, dy := px-hx, py-hy
		return dx*dx+dy*dy <= (hulkR+r)*(hulkR+r)
	}, hulkDamage, hulkHurt, "a falling hulk")
	w.din(hx, hy, hulkDin)
	w.Blasts = append(w.Blasts, Blast{hx, hy, hulkR, BlastHulk})
	w.trapNote(by, "dropped the scrapyard crane's hulk", "the scrapyard crane's hulk came down")
}

// releaseLogs is the log pile let go: the logs roll down its lane and flatten what is in it.
func (w *World) releaseLogs(i int) {
	s := &w.Sites[i]
	s.Searched, s.fuse = true, 0
	w.logRuns++
	by := s.by
	hl, _ := wreckHalf(s.Kind)
	c, sn := float32(math.Cos(float64(s.Yaw))), float32(math.Sin(float64(s.Yaw)))
	mx, my := s.SX+c*(hl+logLane/2), s.SY+sn*(hl+logLane/2)
	w.crush(by, func(px, py, r float32) bool {
		return boxDist(mx, my, s.Yaw, logLane/2, logHalfW, px, py) <= r
	}, logDamage, logHurt, "a rolling log")
	w.Blasts = append(w.Blasts, Blast{s.SX, s.SY, logLane, BlastLogs})
	w.trapNote(by, "kicked the sawmill's log pile loose", "the sawmill's log pile came loose")
}

// crush deals dmg to every creep and hurt to every survivor standing where in says, by whoever
// set it off; what is what hit them.
func (w *World) crush(by int8, in func(x, y, r float32) bool, dmg, hurt float32, what string) {
	w.shooter, w.trap = by, true
	was := w.blasting
	w.blasting = true
	for k := range w.Creeps {
		if c := &w.Creeps[k]; c.HP > 0 && in(c.X, c.Y, Creeps[c.Kind].Radius) {
			w.damage(int32(k), dmg, by)
		}
	}
	w.blasting = was
	w.shooter, w.trap = -1, false
	for _, p := range w.Players {
		if p.Alive && in(p.X, p.Y, PlayerRadius) {
			w.hurtPlayer(p, hurt, what)
			p.slow(blastSlow)
		}
	}
}

// trapNote tells everyone who set a trap off, or that it went.
func (w *World) trapNote(by int8, did, went string) {
	if by >= 0 && int(by) < len(w.Players) {
		w.note(2, "%s %s", w.Players[by].Name, did)
		return
	}
	w.note(2, "%s", went)
}

// din is a crash or a racket at x, y: every guard asleep within r wakes, and every wanderer
// within r walks to it.
func (w *World) din(x, y, r float32) {
	w.grid.each(x, y, r, func(i int32) bool {
		c := &w.Creeps[i]
		if dx, dy := c.X-x, c.Y-y; c.HP <= 0 || dx*dx+dy*dy > r*r {
			return true
		}
		switch {
		case c.Home > 0 && c.Asleep:
			w.wakeSite(c)
		case c.Wander:
			c.HX, c.HY = x+(w.rng.Float32()*2-1)*2, y+(w.rng.Float32()*2-1)*2
			c.think = 30
		}
		return true
	})
}

// yardOf is the index of the big place's yard that holds site si, -1 for none.
func (w *World) yardOf(si int) int {
	s := &w.Sites[si]
	for i := range w.Sites {
		y := &w.Sites[i]
		if y.Kind.Yard() && s.SX >= float32(y.X) && s.SY >= float32(y.Y) && s.SX < float32(int(y.X)+int(y.W)) && s.SY < float32(int(y.Y)+int(y.H)) {
			return i
		}
	}
	return -1
}

// inYard reports whether site s stands in yard y.
func inYard(y, s *Site) bool {
	return s.SX >= float32(y.X) && s.SY >= float32(y.Y) && s.SX < float32(int(y.X)+int(y.W)) && s.SY < float32(int(y.Y)+int(y.H))
}

// fairGen is the generator of the fair that holds site si, -1 for none.
func (w *World) fairGen(si int) int {
	yi := w.yardOf(si)
	if yi < 0 || w.Sites[yi].Kind != SiteFairground {
		return -1
	}
	for i := range w.Sites {
		if w.Sites[i].Kind == SiteFairGen && inYard(&w.Sites[yi], &w.Sites[i]) {
			return i
		}
	}
	return -1
}

// fairLit reports whether the fair that holds site si is lit.
func (w *World) fairLit(si int) bool {
	g := w.fairGen(si)
	return g >= 0 && w.Sites[g].Searched
}

// FairSwitch is, for a booth, its fair's generator while the fair is dark, so a survivor
// lights it first; -1 for a lit fair or anything but a booth.
func (w *World) FairSwitch(si int) int {
	if si < 0 || si >= len(w.Sites) || w.Sites[si].Kind != SiteBooth {
		return -1
	}
	if g := w.fairGen(si); g >= 0 && !w.Sites[g].Searched {
		return g
	}
	return -1
}

// switchFair is p's hand on the fair's generator, site si: off, it lights the midway, waking
// every sleeper at the fair and drawing the wanderers about; on, it goes dark again.
func (w *World) switchFair(p *Player, si int) {
	s := &w.Sites[si]
	if s.Searched {
		s.Searched, s.pulse = false, 0
		w.note(1, "%s switched the fair's generator off: the midway goes dark", p.Name)
		return
	}
	s.Searched, s.pulse = true, fairPulse
	w.fairLights++
	if yi := w.yardOf(si); yi >= 0 {
		home := make(map[int16]bool)
		for j := range w.Sites {
			if inYard(&w.Sites[yi], &w.Sites[j]) {
				home[int16(j+1)] = true
			}
		}
		for k := range w.Creeps {
			if c := &w.Creeps[k]; c.HP > 0 && home[c.Home] {
				if c.Asleep {
					w.wakeSite(c)
				}
				c.Hunt, c.HuntLeft, c.Returning = int8(p.ID), 6, false
			}
		}
	}
	w.din(s.SX, s.SY, fairDin)
	w.Blasts = append(w.Blasts, Blast{s.SX, s.SY, fairDin, BlastFair})
	w.note(2, "%s lit the fairground: its booths pay better, and every dead thing about heard it", p.Name)
}

// stepFairs sends the lit midway's noise out every fairPulse seconds while it runs.
func (w *World) stepFairs() {
	if w.Tick%TickRate != 0 {
		return
	}
	for i := range w.Sites {
		s := &w.Sites[i]
		if s.Kind != SiteFairGen || !s.Searched {
			continue
		}
		if s.pulse--; s.pulse <= 0 {
			s.pulse = fairPulse
			w.din(s.SX, s.SY, fairDin)
			w.Blasts = append(w.Blasts, Blast{s.SX, s.SY, fairDin, BlastFair})
		}
	}
}

// TrapShot is, for a survivor at x, y, a held hulk or a chocked log pile within r with at least
// two of the dead where it would crush them: the creep to shoot at, and where to stand for the
// shot to strike the hulk or the pile on its way (for the hulk, out of where it lands; for the
// pile, behind it, out of its lane). ok is false when there is none.
func (w *World) TrapShot(x, y, r float32) (id uint16, sx, sy float32, ok bool) {
	for i := range w.Sites {
		s := &w.Sites[i]
		if s.Searched || s.Kind != SiteCrane && s.Kind != SiteLogPile {
			continue
		}
		if dx, dy := s.SX-x, s.SY-y; dx*dx+dy*dy > r*r {
			continue
		}
		hl, _ := wreckHalf(s.Kind)
		c, sn := float32(math.Cos(float64(s.Yaw))), float32(math.Sin(float64(s.Yaw)))
		var in func(cx, cy float32) (bool, float32)
		if s.Kind == SiteCrane {
			hx, hy := hulkAt(s)
			in = func(cx, cy float32) (bool, float32) {
				d := hypot32(cx-hx, cy-hy)
				return d <= hulkR, d
			}
			sx, sy = x, y
			if d := hypot32(x-hx, y-hy); d < hulkR+2 {
				d += 1e-3
				sx, sy = hx+(x-hx)/d*(hulkR+3), hy+(y-hy)/d*(hulkR+3)
			}
		} else {
			mx, my := s.SX+c*(hl+logLane/2), s.SY+sn*(hl+logLane/2)
			in = func(cx, cy float32) (bool, float32) {
				// Nearest the lane's middle line: from behind the pile that shot crosses it.
				return boxDist(mx, my, s.Yaw, logLane/2, logHalfW, cx, cy) == 0, abs32((cx-s.SX)*-sn + (cy-s.SY)*c)
			}
			sx, sy = s.SX-c*(hl+1.7), s.SY-sn*(hl+1.7)
		}
		if !CanStand(w, sx, sy) {
			continue
		}
		n, best, bd := 0, -1, float32(math.MaxFloat32)
		for k := range w.Creeps {
			cr := &w.Creeps[k]
			if cr.HP <= 0 {
				continue
			}
			if ok, d := in(cr.X, cr.Y); ok {
				n++
				if d < bd {
					best, bd = k, d
				}
			}
		}
		// The hulk is struck by a shot at a creep close under it; the pile by any shot from behind
		// it down the lane.
		if n >= 2 && (s.Kind == SiteLogPile || bd <= hulkBody) {
			return w.Creeps[best].ID, sx, sy, true
		}
	}
	return 0, 0, 0, false
}

// checkBig reports a broken rule of the big places: a crane, a car stack or an office without
// the scrapyard, and so on (checkDeck has those), a part outside its yard, or a hulk dropped or
// logs let go more than once.
func (w *World) checkBig() error {
	var dropped, released, lit int
	for i := range w.Sites {
		s := &w.Sites[i]
		switch s.Kind {
		case SiteCrane:
			dropped += btoi8(s.Searched)
		case SiteLogPile:
			released += btoi8(s.Searched)
		case SiteFairGen:
			lit += btoi8(s.Searched)
		}
		if s.Kind > SitePumpHut && !s.Kind.Yard() {
			yi := w.yardOf(i)
			want := map[SiteKind]SiteKind{SiteCrane: SiteScrapyard, SiteCarStack: SiteScrapyard, SiteYardOffice: SiteScrapyard,
				SiteFerrisWheel: SiteFairground, SiteCarousel: SiteFairground, SiteBooth: SiteFairground, SiteFairGen: SiteFairground,
				SiteMillShed: SiteSawmill, SiteToolShed: SiteSawmill, SiteLogPile: SiteSawmill}[s.Kind]
			if yi < 0 || w.Sites[yi].Kind != want {
				return fmt.Errorf("a %s at %.0f,%.0f outside its %s", SiteDefs[s.Kind].lower(), s.SX, s.SY, SiteDefs[want].lower())
			}
		}
	}
	if w.hulkDrops != dropped || w.hulkDrops > 1 || w.logRuns != released || w.logRuns > 1 {
		return fmt.Errorf("the hulk dropped %d times (%d cranes down), the logs let go %d times (%d piles down)", w.hulkDrops, dropped, w.logRuns, released)
	}
	if lit > 1 {
		return fmt.Errorf("%d fairs lit", lit)
	}
	return nil
}

func btoi8(b bool) int {
	if b {
		return 1
	}
	return 0
}
