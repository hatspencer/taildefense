package game

import (
	"encoding/binary"
	"fmt"
	"hash/fnv"
	"math"
)

// Check reports the first broken invariant of the world between ticks, or nil. The playtests
// run it after every tick of every game they play; it is too slow for the host's own loop.
func (w *World) Check() error {
	if w.Phase > PhaseEvac {
		return fmt.Errorf("phase %d", w.Phase)
	}
	if !finite(w.PhaseLeft) || !finite(w.WaveTime) {
		return fmt.Errorf("phase left %v, wave time %v", w.PhaseLeft, w.WaveTime)
	}
	if c := w.Closest; c.Wave != 0 && (c.Wave > w.Wave || !(c.Low >= 0 && c.Low < 1)) || !(c.Left >= 0) || int(max(c.By, c.Of)) > len(w.Players) || !(w.waveDip >= 0 && w.waveDip <= 1) {
		return fmt.Errorf("closest call %+v in wave %d, the generator down %v this wave", c, w.Wave, w.waveDip)
	}
	if most := maxFix(); w.FixWait() > most {
		return fmt.Errorf("rebuild all waits %vs, longer than any difficulty's %vs", w.FixWait(), most)
	}
	if w.CoreFixWait() > CoreRepairWait {
		return fmt.Errorf("the generator's repair waits %vs, longer than %vs", w.CoreFixWait(), CoreRepairWait)
	}
	if n := len(w.Creeps) + len(w.freeIDs) + len(w.freed); n != MaxCreeps {
		return fmt.Errorf("%d creeps and %d+%d free ids do not make %d", len(w.Creeps), len(w.freeIDs), len(w.freed), MaxCreeps)
	}
	var seen [MaxCreeps / 64]uint64
	for _, ids := range [2][]uint16{w.freeIDs, w.freed} {
		for _, id := range ids {
			if int(id) >= MaxCreeps || seen[id>>6]&(1<<(id&63)) != 0 {
				return fmt.Errorf("free id %d out of range or twice", id)
			}
			seen[id>>6] |= 1 << (id & 63)
		}
	}
	for i := range w.Creeps {
		c := &w.Creeps[i]
		if int(c.ID) >= MaxCreeps || seen[c.ID>>6]&(1<<(c.ID&63)) != 0 {
			return fmt.Errorf("creep id %d out of range, free, or taken twice", c.ID)
		}
		seen[c.ID>>6] |= 1 << (c.ID & 63)
		if w.byID[c.ID] != int32(i) {
			return fmt.Errorf("creep %d is at %d but found by its id at %d", c.ID, i, w.byID[c.ID])
		}
		if c.Kind >= NumCreepKinds {
			return fmt.Errorf("creep %d kind %d", c.ID, c.Kind)
		}
		if !w.inside(c.X, c.Y) {
			return fmt.Errorf("creep %d (%s) at %v,%v, off the map", c.ID, Creeps[c.Kind].Name, c.X, c.Y)
		}
		if w.water(c.X, c.Y) && !c.Airborne() {
			return fmt.Errorf("creep %d (%s) alive in the water at %v,%v", c.ID, Creeps[c.Kind].Name, c.X, c.Y)
		}
		if !finite(c.HP) || !(c.MaxHP > 0) || c.HP > c.MaxHP*1.0001 {
			return fmt.Errorf("creep %d (%s) hp %v of %v", c.ID, Creeps[c.Kind].Name, c.HP, c.MaxHP)
		}
		if int(c.Hunt) >= len(w.Players) || c.Hunt < -1 {
			return fmt.Errorf("creep %d hunts player %d of %d", c.ID, c.Hunt, len(w.Players))
		}
		if int(c.Siege) >= len(w.Structs) || c.Siege < -1 {
			return fmt.Errorf("creep %d sieges structure %d of %d", c.ID, c.Siege, len(w.Structs))
		}
	}

	for i := range w.Structs {
		s := &w.Structs[i]
		if !s.Alive {
			continue
		}
		if s.X < 0 || s.Y < 0 || int(s.X)+int(s.W) > w.W || int(s.Y)+int(s.H) > w.H {
			return fmt.Errorf("structure %d (%s) at %d,%d hangs off the map", i, Structs[s.Kind].Name, s.X, s.Y)
		}
		if !finite(s.HP) || s.HP > s.MaxHP*1.0001 {
			return fmt.Errorf("structure %d (%s) hp %v of %v", i, Structs[s.Kind].Name, s.HP, s.MaxHP)
		}
		grid := w.structAt
		if Structs[s.Kind].Floor {
			grid = w.floorAt
		}
		for ty := int(s.Y); ty < int(s.Y)+int(s.H); ty++ {
			for tx := int(s.X); tx < int(s.X)+int(s.W); tx++ {
				if got := grid[ty*w.W+tx]; int(got) != i {
					return fmt.Errorf("tile %d,%d of structure %d (%s) maps to %d", tx, ty, i, Structs[s.Kind].Name, got)
				}
			}
		}
	}
	// Every tile of both grids, the other way: one that names a structure names a standing one.
	for _, grid := range [2][]int16{w.structAt, w.floorAt} {
		if t := deadTile(grid, w.Structs); t >= 0 {
			return fmt.Errorf("tile %d,%d maps to dead structure %d", t%w.W, t/w.W, grid[t])
		}
	}
	if w.Phase != PhaseOver && !w.Structs[w.Core].Alive {
		return fmt.Errorf("the generator is gone in phase %s", w.Phase)
	}
	if err := w.checkEnd(); err != nil {
		return err
	}
	if err := w.checkRadio(); err != nil {
		return err
	}
	if err := w.checkDeck(); err != nil {
		return err
	}

	for _, p := range w.Players {
		if err := w.checkHeld(p); err != nil {
			return err
		}
		if !w.inside(p.X, p.Y) {
			return fmt.Errorf("%s at %v,%v, off the map", p.Name, p.X, p.Y)
		}
		if !finite(p.HP) || p.HP < 0 || p.HP > p.MaxHP*1.0001 {
			return fmt.Errorf("%s hp %v of %v", p.Name, p.HP, p.MaxHP)
		}
		if p.Aboard && (p.Alive || w.Phase != PhaseEvac && w.Phase != PhaseOver) {
			return fmt.Errorf("%s aboard the Huey, alive %v in phase %s", p.Name, p.Alive, w.Phase)
		}
		if p.Lone() && (p.Search > 0 || w.Sites[p.Order.Site].Kind != SiteShrine) {
			return fmt.Errorf("%s waits at site %d, %.2fs into a search", p.Name, p.Order.Site, p.Search)
		}
		if p.Alive && p.HP <= 0 {
			return fmt.Errorf("%s alive on %v hp", p.Name, p.HP)
		}
		if !finite(p.TauntCool) || p.TauntCool < 0 || p.TauntCool > w.TauntCooldown() {
			return fmt.Errorf("%s taunt cooldown %v of %v", p.Name, p.TauntCool, w.TauntCooldown())
		}
		if p.TauntLine != TauntChoice(p.TauntLines, p.TauntLine) {
			return fmt.Errorf("%s's last taunt chose line %d, not one of theirs %015b", p.Name, p.TauntLine, p.TauntLines)
		}
		if p.Flares > flareMax {
			return fmt.Errorf("%s carries %d flares, more than %d", p.Name, p.Flares, flareMax)
		}
		if p.Gold < 0 {
			return fmt.Errorf("%s has %d gold", p.Name, p.Gold)
		}
		if !finite(p.Stamina) || p.Stamina < 0 || p.Stamina > 1.0001 {
			return fmt.Errorf("%s stamina %v", p.Name, p.Stamina)
		}
		for i, a := range p.Abil {
			if a.Lv > AbilityTop(i, w.Carpet) {
				return fmt.Errorf("%s has the %s at level %d of %d", p.Name, Abilities[i].Name, a.Lv, AbilityTop(i, w.Carpet))
			}
		}
		if p.Cur >= NumWeapons || !p.Weapons[p.Cur].Owned {
			return fmt.Errorf("%s holds weapon %d, not theirs", p.Name, p.Cur)
		}
		for k, ws := range p.Weapons {
			if ws.Owned && !w.allows(WeaponKind(k)) {
				return fmt.Errorf("%s carries the %s in a %s game", p.Name, Weapons[k].Name, w.Mode)
			}
			if ws.Ammo < 0 || !finite(ws.Reload) || !finite(ws.Cool) {
				return fmt.Errorf("%s weapon %d ammo %d reload %v cool %v", p.Name, k, ws.Ammo, ws.Reload, ws.Cool)
			}
		}
		if p.Wounds > maxWounds() {
			return fmt.Errorf("%s carries %d wounds", p.Name, p.Wounds)
		}
		if err := w.checkFinds(p); err != nil {
			return err
		}
		if p.Alive && !CanStand(w, p.X, p.Y) {
			return fmt.Errorf("%s stands inside something at %.2f,%.2f (tile %v, structure %s)", p.Name, p.X, p.Y,
				w.At(int(p.X), int(p.Y)), Structs[w.StructKindAt(int(p.X), int(p.Y))].Name)
		}
	}

	if len(w.Guns) > gunMax {
		return fmt.Errorf("%d weapons on the ground, more than %d", len(w.Guns), gunMax)
	}
	for _, g := range w.Guns {
		if g.Kind >= NumWeapons || !w.inside(g.X, g.Y) || g.Ammo < 0 {
			return fmt.Errorf("weapon %d on the ground: kind %d at %v,%v ammo %d", g.ID, g.Kind, g.X, g.Y, g.Ammo)
		}
		for _, l := range g.Lv {
			if l > MaxLevel {
				return fmt.Errorf("weapon %d on the ground at level %d", g.ID, l)
			}
		}
	}

	for _, r := range w.Rockets {
		if !finite(r.X) || !finite(r.Y) || !finite(r.VX) || !finite(r.VY) {
			return fmt.Errorf("rocket at %v,%v moving %v,%v", r.X, r.Y, r.VX, r.VY)
		}
	}
	for _, e := range w.Effects {
		if !finite(e.X) || !finite(e.Y) || !finite(e.Left) || !finite(e.R) {
			return fmt.Errorf("effect %d at %v,%v r %v left %v", e.Kind, e.X, e.Y, e.R, e.Left)
		}
		if e.Kind == EffFlare && (!w.inside(e.X, e.Y) || e.Left > flareBurn || e.R != flareRadius) {
			return fmt.Errorf("a flare at %v,%v r %v with %vs left", e.X, e.Y, e.R, e.Left)
		}
	}
	if n := w.burningFlares(); n > flareMost {
		return fmt.Errorf("%d flares burning, more than %d", n, flareMost)
	}
	return nil
}

// checkHeld reports survivor p pinned by nothing: held, but not by a living creep that has them
// in its hands, within its reach and free to throw them.
func (w *World) checkHeld(p *Player) error {
	if !p.held {
		return nil
	}
	i := w.creepIndex(p.holder)
	if i < 0 {
		return fmt.Errorf("%s is held by creep %d, which is gone", p.Name, p.holder)
	}
	c := &w.Creeps[i]
	name := Creeps[c.Kind].Name
	switch {
	case c.grip != p.ID+1:
		return fmt.Errorf("%s is held by creep %d (%s), which holds %d", p.Name, c.ID, name, int(c.grip)-1)
	case c.trapped():
		return fmt.Errorf("%s is held by creep %d (%s), which a trap has", p.Name, c.ID, name)
	case !c.reaches(p, .01):
		return fmt.Errorf("%s at %.2f,%.2f is held by creep %d (%s) at %.2f,%.2f, out of its reach", p.Name, p.X, p.Y, c.ID, name, c.X, c.Y)
	}
	return nil
}

// deadTile is the first tile of grid naming a structure that is not standing in structs, or -1.
// Most tiles name none, -1: eight at a time are passed over when the sign bit survives the
// AND of all eight, which only eight negatives leave set.
func deadTile(grid []int16, structs []Structure) int {
	t := 0
	for ; t+8 <= len(grid); t += 8 {
		g := grid[t : t+8 : t+8]
		if g[0]&g[1]&g[2]&g[3]&g[4]&g[5]&g[6]&g[7] < 0 {
			continue
		}
		for k, si := range g {
			if si >= 0 && (int(si) >= len(structs) || !structs[si].Alive) {
				return t + k
			}
		}
	}
	for ; t < len(grid); t++ {
		if si := grid[t]; si >= 0 && (int(si) >= len(structs) || !structs[si].Alive) {
			return t
		}
	}
	return -1
}

// checkDeck reports a site of a kind no site is, or the map's places breaking its deck
// (deck.go): a place of a card the map did not draw, more big places than it draws, a big
// place twice, more small places of a kind than are laid, a pump without its station, an
// engine without its plane, or a water tower without its pump hut.
func (w *World) checkDeck() error {
	var n [NumSiteKinds]int
	for i := range w.Sites {
		k := w.Sites[i].Kind
		if k >= NumSiteKinds {
			return fmt.Errorf("site %d of kind %d", i, k)
		}
		n[k]++
	}
	d := DrawDeck(w.Seed)
	for k := SiteKind(0); k < NumSiteKinds; k++ {
		if n[k] > 0 && !d.Holds(k) {
			return fmt.Errorf("%d %s sites on a map that did not draw them", n[k], SiteDefs[k].lower())
		}
	}
	big := 0
	for _, k := range bigSites {
		if n[k] > 1 {
			return fmt.Errorf("%d %s sites, one at the most", n[k], SiteDefs[k].lower())
		}
		big += n[k]
	}
	if big > bigDraw {
		return fmt.Errorf("%d of the big places, %d at the most", big, bigDraw)
	}
	if n[SitePump] > 0 && n[SiteStation] == 0 || n[SiteTank] > 0 && n[SitePlane] == 0 {
		return fmt.Errorf("%d pumps for %d stations, %d engines for %d planes", n[SitePump], n[SiteStation], n[SiteTank], n[SitePlane])
	}
	if n[SiteBoathouse] > boathouseMost || n[SiteSurvivorCamp] > campMost || n[SiteWaterTower] > towerMost || n[SitePumpHut] != n[SiteWaterTower] {
		return fmt.Errorf("%d boathouses, %d survivors' camps, %d water towers with %d pump huts", n[SiteBoathouse], n[SiteSurvivorCamp], n[SiteWaterTower], n[SitePumpHut])
	}
	return w.checkBig()
}

// maxFix is the longest wait for Rebuild all on any difficulty.
func maxFix() float32 {
	var most float32
	for _, d := range Difficulties {
		most = max(most, d.Fix)
	}
	return most
}

func finite(v float32) bool { return !math.IsNaN(float64(v)) && !math.IsInf(float64(v), 0) }

func (w *World) inside(x, y float32) bool {
	return finite(x) && finite(y) && x >= 0 && y >= 0 && x < float32(w.W) && y < float32(w.H)
}

// Hash sums up the state a game is played on: the phase, every creep, structure and player,
// the effects and the loot sites. Two worlds with the same seed and commands hash the same tick for
// tick; the playtests use it to catch the sim drifting from one build to the next.
func (w *World) Hash() uint64 {
	h := fnv.New64a()
	// Sized up front for all it takes, so a late wave's thousands of creeps are not copied
	// over and over as it grows.
	b := make([]byte, 0, 80+28*len(w.Creeps)+20*len(w.Structs)+56*len(w.Players)+20*len(w.Effects)+16*len(w.Guns)+8*len(w.Sites))
	u := func(v uint64) { b = binary.LittleEndian.AppendUint64(b, v) }
	f := func(v float32) { b = binary.LittleEndian.AppendUint32(b, math.Float32bits(v)) }
	u(uint64(w.Tick))
	u(uint64(w.Phase))
	u(uint64(w.Wave))
	f(w.PhaseLeft)
	u(uint64(w.TotalKills))
	u(uint64(w.Weather))
	if w.Evac.Stage != EvacNone {
		u(uint64(w.Evac.Stage))
		f(w.Evac.Left)
	}
	if w.FixAt > w.Tick {
		u(uint64(w.FixAt))
	}
	if w.CoreFixAt > w.Tick {
		u(uint64(w.CoreFixAt))
	}
	for i := range w.Creeps {
		c := &w.Creeps[i]
		u(uint64(c.ID)<<8 | uint64(c.Kind))
		f(c.X)
		f(c.Y)
		f(c.HP)
		u(uint64(uint8(c.Hunt))<<16 | uint64(uint16(c.Siege)))
	}
	for i := range w.Structs {
		s := &w.Structs[i]
		if !s.Alive {
			continue
		}
		u(uint64(i)<<32 | uint64(s.Kind)<<8 | uint64(s.Level))
		u(uint64(s.Lv[0]) | uint64(s.Lv[1])<<8 | uint64(s.Lv[2])<<16 | uint64(s.Lv[3])<<24)
		f(s.HP)
	}
	for _, p := range w.Players {
		f(p.X)
		f(p.Y)
		f(p.HP)
		u(uint64(p.Gold))
		u(uint64(p.Kills))
		u(uint64(p.Order.Kind))
		if p.Aboard {
			u(1)
		}
		if p.Offering() || p.DeeperSite > 0 {
			u(uint64(p.Offer[0])<<40 | uint64(p.Offer[1])<<32 | uint64(p.DeeperSite))
		}
		if p.Wounds > 0 {
			u(uint64(p.Wounds))
		}
	}
	for _, e := range w.Effects {
		u(uint64(e.Kind))
		f(e.X)
		f(e.Y)
		f(e.Left)
	}
	for _, g := range w.Guns {
		u(uint64(g.ID)<<8 | uint64(g.Kind))
		f(g.X)
		f(g.Y)
	}
	for _, s := range w.Sites {
		u(uint64(s.Guards)<<1 | uint64(btou(s.Searched)))
	}
	_, _ = h.Write(b)
	return h.Sum64()
}

func btou(b bool) uint8 {
	if b {
		return 1
	}
	return 0
}
