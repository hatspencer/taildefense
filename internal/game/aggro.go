package game

import (
	"errors"
	"fmt"
	"math"
)

// Aggro: what a creep goes for when it is not simply following the field to the generator.
//
// A survivor close enough is chased, as ever. Beyond that a creep can be pulled: shooting
// one may provoke it into hunting the shooter, and a taunt makes everything around hunt the
// taunter for a while. Now and then a creep of the waves also takes against something on
// its own: a turret or wall nearby, or a survivor further off than it would normally notice.
// Loot guards sleep at their site until woken, and give up and go home when led too far.

// DefaultTauntCool is the seconds between a survivor's taunts in a game whose host chose
// nothing (World.TauntCool 0). MinTauntCool and MaxTauntCool bound the host's choice.
const (
	DefaultTauntCool = 12
	MinTauntCool     = 5
	MaxTauntCool     = 120
)

const (
	tauntRadius = 12
	tauntTime   = 5

	reviveReach = 1.6
	reviveTime  = 2.5
	reviveHP    = .4

	huntLose   = 30 // a hunt ends when the hunted gets this far away
	provokeMax = 16 // a shot provokes only a creep this close to the shooter
	siegeLook  = 6  // how far a creep looks for a structure to go for
	guardLeash = 18 // a guard this far from home gives up and goes back
)

// TauntInfo is the taunt's reach and how long it holds the creeps, for the client. Its
// cooldown is the game's own: World.TauntCooldown.
func TauntInfo() (radius, time float32) { return tauntRadius, tauntTime }

// TauntCooldown is the seconds between a survivor's taunts in this game: the host's choice,
// held to MinTauntCool..MaxTauntCool, or DefaultTauntCool with none.
func (w *World) TauntCooldown() float32 {
	if w.TauntCool <= 0 {
		return DefaultTauntCool
	}
	return min(max(w.TauntCool, MinTauntCool), MaxTauntCool)
}

// ReviveInfo is reviving's numbers, for the client.
func ReviveInfo() (reach, time, hp float32) { return reviveReach, reviveTime, reviveHP }

// siegeChance and huntChance are, per kind, how likely a creep of the waves is, each time it
// thinks (every two seconds or so), to go for a structure or a survivor on its own. A hurler
// never sieges: from its reach it would outrange the turrets.
var (
	siegeChance = [NumCreepKinds]float32{CWalker: .08, CRunner: .04, CSwarmer: .03, CBrute: .3, CSpitter: .2, CBoss: .25, CMother: .2, CHound: .02, CMauler: .25, CGoliath: .2, CBurster: .02}
	huntChance  = [NumCreepKinds]float32{CWalker: .05, CRunner: .12, CSwarmer: .06, CBrute: .03, CSpitter: .05, CBoss: .05, CHurler: .1, CMother: .08, CHound: .15, CMauler: .06, CGoliath: .06, CBurster: .2}
)

// Taunt pulls every creep within reach onto the player, sleeping guards too.
//
// The evac's end is a last word at the dead, the owner's call. A survivor aboard the Huey may
// shout from the moment they board; once it lifts off, everyone may, the downed left behind
// too, and still once it is gone, while the pages fly it off before the field report. Those
// taunts are the shout only, heard on every page: no creep is pulled and no ring drawn. Only
// a survivor standing on the ground before the game is over pulls, as ever. A game over any
// other way refuses.
//
// line is the line the player chose on the page's wheel, i+1 for line i, or 0 for the walk
// over their lines (TauntChoice); it is kept for the pages to shout and changes nothing else.
func (w *World) Taunt(p *Player, line uint8) error {
	over, shout := w.Phase == PhaseOver, w.LastWord(p)
	if !p.Alive && !shout {
		return errors.New("you are down")
	}
	if over && !shout {
		return errOver
	}
	if p.TauntCool > 0 {
		return fmt.Errorf("taunt is ready in %.0fs", math.Ceil(float64(p.TauntCool)))
	}
	p.TauntCool = w.TauntCooldown()
	p.Taunts++
	p.TauntLine = TauntChoice(p.TauntLines, line)
	if shout {
		// The shout only. A survivor aboard shows it in the HUD while the Huey is still about;
		// the downed keep lying still, and once the game is over nothing ticks an emote down.
		if p.Aboard && !over {
			p.Emote, p.EmoteLeft = 1, 1.6
		}
		return nil
	}
	p.Emote, p.EmoteLeft = 1, 1.6
	n := 0
	w.grid.each(p.X, p.Y, tauntRadius, func(i int32) bool {
		c := &w.Creeps[i]
		dx, dy := c.X-p.X, c.Y-p.Y
		if c.HP <= 0 || dx*dx+dy*dy > tauntRadius*tauntRadius {
			return true
		}
		c.Asleep, c.Returning = false, false
		c.Hunt, c.HuntLeft = int8(p.ID), tauntTime
		c.Siege = -1
		n++
		return true
	})
	w.Blasts = append(w.Blasts, Blast{p.X, p.Y, tauntRadius, 7})
	if n == 0 {
		w.toast(p, 0, "nothing heard you")
	}
	return nil
}

// LastWord reports whether p's taunt now is the shout only (Taunt): aboard the Huey, downed
// once it lifts off, and anyone once it is gone.
func (w *World) LastWord(p *Player) bool {
	switch {
	case w.Phase == PhaseOver:
		return w.Evac.Stage == EvacGone && !w.Evac.Uncalled
	case p.Aboard:
		return true
	case !p.Alive:
		return w.Phase == PhaseEvac && w.Evac.Stage == EvacDeparting
	}
	return false
}

// OrderRevive sends the player to revive a downed teammate where they fell.
func (w *World) OrderRevive(p *Player, mate int) error {
	if !p.Alive {
		return errors.New("you are down")
	}
	if mate < 0 || mate >= len(w.Players) || w.Players[mate] == p {
		return errors.New("nobody to revive there")
	}
	m := w.Players[mate]
	if m.Alive || !m.Connected || m.Aboard {
		return fmt.Errorf("%s is not down", m.Name)
	}
	// Asked again for the revive already under way (E pressed again, a button clicked twice):
	// it carries on. A new order would start the count over, and pressed often enough it would
	// never get anyone up.
	if p.Order.Kind == OrderRevive && p.Order.Mate == mate {
		return nil
	}
	w.order(p, Order{Kind: OrderRevive, Mate: mate, X: m.X, Y: m.Y})
	return nil
}

// actRevive is one tick of a revive order; it reports whether the order is still going.
func (w *World) actRevive(p *Player, o *Order) bool {
	m := w.Players[o.Mate]
	if m.Alive || !m.Connected || m.Aboard {
		p.Search = 0
		return false
	}
	dx, dy := m.X-p.X, m.Y-p.Y
	if dx*dx+dy*dy > reviveReach*reviveReach {
		if !w.step(p) {
			w.toast(p, 2, "cannot get to %s", m.Name)
			return false
		}
		p.Moving = true
		return true
	}
	// Like searching: all a survivor does, and a hit starts it over.
	if p.Hurt > 0 {
		p.Search = 0
		return true
	}
	p.Search += Dt
	m.Revived = max(m.Revived, min(p.Search/p.ReviveTime(), 1))
	if p.Search < p.ReviveTime() {
		return true
	}
	p.Search = 0
	spare := m.Respawn
	m.Alive = true
	m.HP = min(m.MaxHP*reviveHP, m.HPCap())
	m.Respawn, m.Revived = 0, 0
	m.Order = Order{}
	m.walk.reset()
	w.Blasts = append(w.Blasts, Blast{m.X, m.Y, 1, 9})
	p.Tally.Revives++
	p.charge(ultPerRevive)
	w.gotUp(p, m, spare)
	w.note(1, "%s got %s back on their feet", p.Name, m.Name)
	return false
}

// provoke is a creep being hit: guards always wake and turn on the shooter, a creep of the
// waves only sometimes.
func (w *World) provoke(c *Creep) {
	c.Asleep = false
	if w.shooter < 0 || int(w.shooter) >= len(w.Players) {
		return
	}
	p := w.Players[w.shooter]
	reach := float32(provokeMax)
	if (c.Home > 0 || c.Wander) && (w.blasting || w.burning) {
		// A grenade, rocket or fire thrown from further off still brings a guard or a
		// wanderer after the thrower while they are near enough for a hunt to last; an
		// airstrike called from across the map has nobody in reach, and it stays put, hurt.
		reach = huntLose
	}
	if dx, dy := c.X-p.X, c.Y-p.Y; dx*dx+dy*dy > reach*reach {
		return
	}
	if c.Home > 0 || c.Wander {
		c.Hunt, c.HuntLeft, c.Returning = w.shooter, 6, false
		return
	}
	chance := float32(provokeChance)
	if w.dotting {
		chance = provokeTick
	}
	if c.Hunt < 0 && w.rng.Float32() < chance {
		c.Hunt, c.HuntLeft, c.Siege = w.shooter, 4, -1
	}
}

// provokeChance is how likely a hit is to turn a creep of the waves on the shooter, and
// provokeTick the same for a tick of damage over time: as likely a second as 20 ticks of it
// were at the tuned rate, so standing in napalm turns them no faster at a faster tick.
const provokeChance = .12

var provokeTick = float32(1 - math.Pow(1-provokeChance, float64(tunedRate)/TickRate))

// think is a creep of the waves considering, every couple of seconds, whether to go for
// something other than the generator.
func (w *World) think(c *Creep, d *CreepDef) {
	if c.SiegeLeft > 0 {
		c.SiegeLeft -= Dt
		if c.SiegeLeft <= 0 {
			c.Siege = -1
		}
	}
	c.think -= Dt
	if c.think > 0 {
		return
	}
	c.think = 1.5 + w.rng.Float32()*2
	if c.Hunt >= 0 || c.Siege >= 0 {
		return
	}
	r := w.rng.Float32()
	switch {
	case r < siegeChance[c.Kind]:
		if si := w.nearbyStruct(c); si >= 0 {
			c.Siege, c.SiegeLeft = int16(si), 10
		}
	case r < siegeChance[c.Kind]+huntChance[c.Kind]:
		far := 2 * d.Aggro * w.aggroMul()
		if p := w.nearestPlayer(c.X, c.Y, far); p != nil {
			c.Hunt, c.HuntLeft = int8(p.ID), 5
		}
	}
}

// nearbyStruct is the closest turret within siegeLook of creep c that it can walk straight up
// to, or -1; a frenzied creep goes for walls and gates as well, and through what is in the way.
// The calm ones leave walls be, so a maze is not torn open by creeps walking its lanes.
func (w *World) nearbyStruct(c *Creep) int {
	x, y := c.X, c.Y
	best, bi := float32(siegeLook*siegeLook), -1
	x0, y0 := int(x)-siegeLook, int(y)-siegeLook
	for ty := y0; ty <= y0+2*siegeLook; ty++ {
		for tx := x0; tx <= x0+2*siegeLook; tx++ {
			si := w.StructAt(tx, ty)
			if si < 0 {
				continue
			}
			s := &w.Structs[si]
			if !s.Alive || s.Kind == SArmory || s.Kind == SCore || !c.breaks() && !Structs[s.Kind].Turret {
				continue
			}
			dx, dy := float32(tx)+.5-x, float32(ty)+.5-y
			if dd := dx*dx + dy*dy; dd < best && (c.breaks() || w.openWalk(x, y, s.CX(), s.CY(), int16(si))) {
				best, bi = dd, si
			}
		}
	}
	return bi
}

func (w *World) nearestPlayer(x, y, r float32) *Player {
	var tp *Player
	best := r * r
	for _, p := range w.Players {
		if !p.Alive || !p.Connected {
			continue
		}
		dx, dy := p.X-x, p.Y-y
		if dd := dx*dx + dy*dy; dd < best {
			best, tp = dd, p
		}
	}
	return tp
}

// creepTarget is the survivor a creep goes for this tick, or nil.
func (w *World) creepTarget(c *Creep, d *CreepDef) *Player {
	if c.Home > 0 && !c.lured && !c.called {
		if dx, dy := c.X-c.HX, c.Y-c.HY; dx*dx+dy*dy > guardLeash*guardLeash {
			c.Returning, c.Hunt = true, -1
		}
		if c.Returning {
			return nil
		}
	}
	if c.Hunt >= 0 {
		c.HuntLeft -= Dt
		p := w.Players[c.Hunt]
		dx, dy := p.X-c.X, p.Y-c.Y
		if c.HuntLeft > 0 && p.Alive && p.Connected && dx*dx+dy*dy < huntLose*huntLose {
			return p
		}
		c.Hunt = -1
	}
	p := w.nearestPlayer(c.X, c.Y, d.Aggro*w.aggroMul())
	if p != nil && c.Home > 0 {
		// A guard that has seen someone keeps after them for a while.
		c.Hunt, c.HuntLeft = int8(p.ID), 4
	}
	return p
}

// wakes reports whether a sleeping guard notices a survivor.
func (w *World) wakes(c *Creep, d *CreepDef) bool {
	return w.nearestPlayer(c.X, c.Y, d.Aggro*w.aggroMul()) != nil
}

// wakeSite wakes every sleeping guard of c's site around it.
func (w *World) wakeSite(c *Creep) {
	home := c.Home
	x, y := c.X, c.Y
	w.grid.each(x, y, 12, func(i int32) bool {
		o := &w.Creeps[i]
		if o.Home == home && o.Asleep {
			o.Asleep = false
		}
		return true
	})
	c.Asleep = false
	w.Blasts = append(w.Blasts, Blast{x, y, 1.5, 10})
}

// guardQuiet is how long a guard has to go unhurt before settling at its post heals it. A
// guard shot by a turret or a blast thrown from out of its reach has nobody to go for and
// settles at once; healed then, anything that did not kill it in one hit was undone the same
// tick. Led off and left alone, it still comes home healed.
const guardQuiet = 8

// goHome walks a guard back to its post and puts it to sleep there, healed if nothing has
// hurt it for guardQuiet seconds. A guard that cannot find its way back settles where it is.
func (w *World) goHome(c *Creep, d *CreepDef, speed float32) {
	dx, dy := c.HX-c.X, c.HY-c.Y
	dd := dx*dx + dy*dy
	// Asleep, the walk is over: the distance it kept goes with it, or the next walk home,
	// from further off, would be taken for a stall against it.
	if dd < 1 {
		c.Asleep, c.Returning, c.SiegeLeft = true, false, 0
		if c.sore <= 0 {
			c.HP = c.MaxHP
		}
		return
	}
	c.think -= Dt
	if c.think <= 0 {
		dist := sqrt32(dd)
		if c.SiegeLeft > 0 && dist > c.SiegeLeft-.5 {
			c.HX, c.HY = c.X, c.Y
			c.Asleep, c.Returning, c.SiegeLeft = true, false, 0
			return
		}
		c.think, c.SiegeLeft = 2, dist // a guard never sieges, so the field keeps the last distance
	}
	dl := sqrt32(dd)
	w.moveCreep(c, d, c.X+dx/dl*speed*Dt, c.Y+dy/dl*speed*Dt, true)
}

// guardSize is how many guards each guard level puts on a site, before difficulty.
var guardSize = [5]int{0, 3, 5, 7, 12}

// spawnGuards puts a site's guards down around it, scaled to the current wave.
func (w *World) spawnGuards(si int) {
	s := &w.Sites[si]
	lv := int(s.Guard)
	if lv == 0 {
		return
	}
	df := w.diff()
	size := guardSize[lv]
	if s.Kind == SiteBase {
		size += baseGarrison
	}
	n := int(math.Round(float64(float32(size+w.Wave/5) * df.Guard)))
	s.team, s.dealt = false, 0 // a lone survivor's, until settleShrines finds a team
	for j := 0; j < max(n, 1); j++ {
		k := CWalker
		r := w.rng.IntN(10)
		bk, isBase := w.baseGuard(j)
		switch {
		case s.Kind == SiteBase && isBase:
			k = bk
		case lv == 4 && j == 0 && s.Kind == SiteOutpost:
			k = bossKind(si) // the outpost's warlord, out of reach early on
		case lv == 4 && j == 1 && w.Wave >= 15 && s.Kind != SiteBase:
			k = CMauler
		case lv == 4 && j <= 2 && s.Kind != SiteBase:
			k = CBrute
		case s.Kind == SiteShrine && j == 0:
			k = shrineChampion(w.Wave)
		case s.Kind == SiteShrine && j <= 1:
			k = CBrute
		case lv == 3 && j == 0:
			k = CBrute
		case lv == 3 && j == 1 && w.Wave >= 12:
			k = CBrute
		case lv >= 2 && r < 2:
			k = CSpitter
		case (lv >= 2 || w.Wave >= 3) && r < 5:
			k = CRunner
		}
		for try := 0; try < 10; try++ {
			var x, y float32
			if s.Kind == SiteBase {
				x, y = w.basePost(s, j)
			} else if s.Kind == SiteStation {
				x, y = w.stationPost(s, j)
			} else if s.Kind == SitePlane {
				x, y = w.planePost(s)
			} else if s.Kind == SiteCheckpoint {
				x, y = w.checkpointPost(s)
			} else if s.Kind == SiteSurvivorCamp {
				x, y = w.campPost(s)
			} else if lv == 4 && j == 0 {
				x, y = s.SX, s.SY
			} else if s.Kind.Walled() {
				x, y = w.courtPost(s)
			} else {
				a := w.rng.Float64() * 2 * math.Pi
				d := 1 + w.rng.Float64()*2
				x, y = s.SX+float32(math.Cos(a)*d), s.SY+float32(math.Sin(a)*d)
			}
			if ok, _ := w.creepFree(x, y); !ok {
				continue
			}
			if w.SpawnCreep(k, x, y) {
				c := &w.Creeps[len(w.Creeps)-1]
				c.HP = w.guardHP(k, lv)
				c.MaxHP = c.HP
				c.Home, c.HX, c.HY, c.Asleep = int16(si+1), x, y, true
				s.dealt++
			}
			break
		}
	}
}

// guardHP is the full health of a guard of kind k on a site of guard level lv, at the current
// wave: a creep of the waves' health, made stronger by the difficulty's guard and the level.
func (w *World) guardHP(k CreepKind, lv int) float32 {
	df := w.diff()
	return Creeps[k].HP * HPScale(max(w.Wave, 1)) * df.HP * (df.Guard * (1 + .15*float32(lv)))
}

// countGuards refreshes each site's count of living guards.
func (w *World) countGuards() {
	for i := range w.Sites {
		w.Sites[i].Guards = 0
	}
	for i := range w.Creeps {
		c := &w.Creeps[i]
		if c.Home > 0 && c.HP > 0 {
			if s := &w.Sites[c.Home-1]; s.Guards < 127 {
				s.Guards++
			}
		}
	}
}

// creepsLeft is what stands between the team and the end of the wave, given alive of its
// creeps alive anywhere on the map: those and the creeps still to spawn, and on a tenth wave,
// until they rush, the wanderers that will join it. The rush holds the wave open even with no
// wanderers about, as more may come before it, so it counts as one until it goes. Guards do
// not count, as they do not hold a wave open.
func (w *World) creepsLeft(alive int) int {
	n := len(w.Queue) - w.QueueHead + alive
	if w.rushAt > 0 {
		n += max(w.wanderers(), 1)
	}
	return n
}

// waveCreeps is how many creeps of the waves are alive; guards and wanderers do not hold a
// wave open.
func (w *World) waveCreeps() int {
	n := 0
	for i := range w.Creeps {
		if c := &w.Creeps[i]; c.Home == 0 && !c.Wander {
			n++
		}
	}
	return n
}
