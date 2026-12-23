package game

import (
	"errors"
	"fmt"
	"math"
	"math/rand/v2"
	"strings"
)

// The legendary blades: a katana and a greatsword, never sold, found only on the altar of the
// shrine out by the map's edge. They are melee weapons with more to them than a swing:
//
//   - a rule of their own: a katana's cuts build up blood loss, and when it fills it bursts for
//     a share of the creep's health; a greatsword staggers what it hits, and every third swing in
//     a row is a follow-through that shakes the ground round where it lands;
//   - a weapon art on F, in place of the dash while one is in hand: the katana's Flash Draw, a
//     drawn cut that carries the survivor through a line of creeps, and the greatsword's Skyfall,
//     a leap that comes down on a crowd;
//   - an ultimate on Q, as every weapon has;
//   - two evolutions each, bought once the tracks add up to EvolveAt, as a turret evolves.
//
// A second katana, found, goes in the other hand: a pair swings dualKatana times as fast. A
// second greatsword is forged into the first, a tempered one (greatsword.go).
//
// Mastery: the further a katana or a greatsword is taken (every track level, its evolution, and
// a second one: for the katana in the other hand, for the greatsword forged into it), the more it does, little at first and a great
// deal at the top: it hits harder, stuns longer and can stun the same creep again sooner, takes
// some of every blow off its wielder, and has its art back far sooner. A stun of breakStun or
// more from it stops a slam that is winding up and makes a creep let go of whoever it holds, so
// a mastered blade stands up to a mauler or a goliath instead of being thrown. The greatsword,
// slow, also sends a shockwave out from where every swing lands, wider and harder with mastery.
//
// The crowbar is no legendary, but it is a blade of the same school: Home Run on F, and two
// evolutions of its own (Bonebreaker, Scrap King), bought the same way.

// Arts: the weapon art running, by the legendary that has it.
const (
	ArtNone    uint8 = iota
	ArtFlash         // the katana's Flash Draw: a drawn stance, then a cut through everything on the way to a point
	ArtSkyfall       // the greatsword's Skyfall: a leap through the air, coming down on a point
	ArtHomeRun       // the crowbar's Home Run: wound back, then one swing that hurls what it hits
	ArtSplit         // the greatsword's Worldsplitter, its ultimate: the blade raised, then brought down to split the ground (greatsword.go)
)

// ArtDef is a legendary's weapon art.
type ArtDef struct {
	Name   string
	Desc   string
	Range  float32
	Cool   float32 // seconds before it can be used again
	Windup float32 // seconds from the key to the cut: the draw, or the leap's flight
}

// Arts is indexed by WeaponKind; the legendaries and the crowbar have one.
var Arts = [NumWeapons]ArtDef{
	WCrowbar: {Name: "Home Run", Desc: "Wind the bar back over your shoulder, then one swing with everything behind it: triple damage across a wide arc, stunning, hurling what it hits tiles away.", Range: homeReach, Cool: 7, Windup: homeWindup},
	WKatana:  {Name: "Flash Draw", Desc: "A breath with the blade sheathed, then one drawn cut that carries you through every creep on the way to a point: triple damage, heavy bleed.", Range: 7, Cool: 6, Windup: flashDraw},
	WGreat:   {Name: "Skyfall", Desc: "Leap to a point, untouchable in the air, and bring the blade down on everything round it: a heavy blow that stuns and throws them back.", Range: 7, Cool: 9, Windup: skyfallFlight},
}

// WeaponEvo is one of a weapon's two evolutions.
type WeaponEvo struct {
	Name string
	Desc string
}

// WeaponEvos is indexed by WeaponKind, then branch 1 and 2 at 0 and 1: the blades' here, the
// guns' in gunevo.go.
var WeaponEvos = [NumWeapons][2]WeaponEvo{
	WPistol:   pistolEvos,
	WShotgun:  shotgunEvos,
	WSMG:      smgEvos,
	WRifle:    rifleEvos,
	WMinigun:  minigunEvos,
	WLauncher: launcherEvos,
	WCrowbar: {
		{"Bonebreaker", "Every hit staggers twice as long and knocks its creep back, and Home Run swings all the way round you."},
		{"Scrap King", "Every kill with the bar pays half its bounty again and patches you up for 4% of your health, and Home Run is ready 3 seconds sooner."},
	},
	WKatana: {
		{"Crimson Fang", "Bleed builds 60% faster. Each burst of blood loss heals you and spatters bleed onto every creep near it, so one burst sets off the next."},
		{"Moonlit Edge", "Every swing looses a crescent of moonlight 5.5 tiles ahead through up to six creeps, and Flash Draw reaches 3 tiles further."},
	},
	WGreat: {
		{"Ashen Colossus", "Every hit sets its creep burning, the follow-through leaves the ground on fire, and Skyfall lands in a ring of flame."},
		{"Stormbreaker", "Every swing throws lightning from what it hits to three more creeps, and Skyfall calls a thunderbolt down with it: wider, and stunning twice as long."},
	},
}

// LegendEvoCost is the gold an evolution of a legendary costs, crowbarEvoCost one of the
// crowbar; a gun's is in EvoCost.
const (
	LegendEvoCost  = 5000
	crowbarEvoCost = 3000
)

// The legendaries' numbers.
const (
	dualKatana = 1.7 // a pair of katanas swings this many times as fast as one

	// Blood loss: what a katana's cut builds, and what each level of its special adds; it
	// bursts at bleedFull, for bleedShare of the creep's full health (bleedBoss for a boss) and
	// bleedFlat more, armour and all; it drains at bleedDrain a second.
	katanaBleed      = 22
	katanaBleedLevel = 6
	bleedFull        = 100
	bleedShare       = .16
	bleedBoss        = .05
	bleedFlat        = 30
	bleedDrain       = 10

	// The greatsword: how many times a hit's stun its blows stop a creep for, and more each
	// level of its special track; how far each pushes it back; its follow-through.
	greatStagger      = 3
	greatStaggerLevel = .4
	greatShove        = .35
	followEvery       = 3   // every third swing in a row is a follow-through
	followMul         = 1.6 // which hits this many times as hard
	followQuake       = 2.6 // and shakes the ground this far round where it lands, for half
	followLapse       = 1.6 // seconds without a swing before the chain starts over

	flashDraw     = .3  // seconds the katana is held sheathed before the cut
	flashWidth    = 1.3 // tiles either side of its line the cut reaches
	flashMul      = 3   // times the katana's damage the cut deals
	flashBleed    = 70
	skyfallFlight = .6  // seconds in the air
	skyfallMul    = 2.4 // times the greatsword's damage the landing deals at its heart
	skyfallRadius = 3
	skyfallStun   = 6  // times a hit's stun
	skyfallThrow  = .9 // tiles more Skyfall throws them back at mastery 1

	// Crimson Fang: the share of their health a burst gives back, the bleed it spatters, how far.
	fangHeal   = .06
	fangSplash = 45
	fangReach  = 2.5
	// Moonlit Edge's crescent.
	moonReach = 5.5
	moonHits  = 6
	moonMul   = .6
	moonDraw  = 3 // tiles further Flash Draw goes
	// Ashen Colossus: the burn of each hit, and more a level of the special; the follow-through's fire.
	ashBurn      = 10
	ashBurnLevel = 3
	ashFire      = 3 // seconds the ground burns
	// Stormbreaker's lightning: jumps from each swing's first creep, how far, for what share.
	stormJumps = 3
	stormHop   = 4
	stormMul   = .45

	// The crowbar's Home Run: the wind-up, the swing's reach and half-angle, its damage, stun
	// and throw.
	homeWindup = .45
	homeReach  = 3.2
	homeHalf   = 1.35
	homeMul    = 3
	homeStun   = 4
	homeHurl   = 2.6
	homeHits   = 10
	// Bonebreaker: the stun a hit multiplies, the shove; Scrap King: the bounty again, the heal.
	boneStun  = 2
	boneShove = .5
	scrapPay  = .5
	scrapHeal = .04
	scrapCool = 3

	// Mastery (Mastery): the levels an evolution and a second katana count as; the levels that
	// make it 1.
	masteryEvo  = 5
	masteryDual = 5
	masteryFull = int(NumTracks)*MaxLevel + masteryEvo
	// What it does at 1: the share more damage (by its square, so mostly near the top); the
	// times a hit's stun it adds; the share of the stun gap it takes away; the share of each
	// blow on its wielder it takes; the share of a stun on its wielder it takes; the share of
	// the art's cooldown it takes, and the least share of it left.
	masteryHit     = .6
	masteryStun    = 6
	masteryGap     = .8
	masteryGuard   = .35
	masteryFoot    = .6
	masteryCool    = .88
	masteryCoolMin = .1
	// breakStun is the seconds of a mastered blade's stun on a creep that stop its slam winding
	// up and make it let go of a survivor it holds.
	breakStun = .5

	// The greatsword's shockwave from where every swing lands: its reach, its share of the
	// swing's damage, its push and stun, each and what mastery at 1 adds; the follow-through's
	// quake grows by followGrow tiles at 1.
	shockReach      = 2.2
	shockReachLevel = 2.8
	shockMul        = .3
	shockMulLevel   = .9
	shockPush       = .5
	shockPull       = 1.5 // mastered, the blow drags the crowd in instead: at 1, a pull of shockPull-shockPush
	shockStun       = 1.2
	shockStunLevel  = 1.5
	followGrow      = 2.4
)

// Tracers of the legendaries: a swing of each, under its ultimate, the follow-through, Flash
// Draw's cut, Moonlit Edge's crescent.
const (
	TracerKatana    = 38
	TracerGreat     = 39
	TracerKatanaUlt = 40
	TracerGreatUlt  = 41
	TracerFlash     = 42
	TracerMoon      = 43
	TracerFollow    = 44
	TracerHomeRun   = 45
	TracerHomeRound = 46 // Bonebreaker's Home Run, all the way round
)

// Blasts of the legendaries: a creep's blood loss bursting, Skyfall coming down.
const (
	BlastBleed   = 17
	BlastSkyfall = 18
	BlastCrit    = 19 // a melee hit landing critical, on the creep (crit.go)
)

// unstoppable reports whether nothing slows, stuns or grabs p: Berserk, Worldsplitter from its
// windup to the end of its eruption, in the air in a Skyfall, or drawing a Flash Draw (the
// katana's way out of a ring or a reach).
func (p *Player) unstoppable() bool {
	return p.ulting(WCrowbar) || p.ulting(WGreat) || p.Art == ArtSkyfall || p.Art == ArtFlash || p.Art == ArtSplit
}

// evo is the evolution of the legendary k p carries, 0 for none.
func (p *Player) evo(k WeaponKind) uint8 { return p.Weapons[k].Evo }

// Mastery is how far legendary blade k has been taken in ws: its track levels, its evolution
// and a second katana, from 0 for one just found to 1 for one fully bought and evolved, and
// masteryDual levels more for a pair of them. Every other weapon has none.
func (ws *WeaponState) Mastery(k WeaponKind) float32 {
	if k != WKatana && k != WGreat {
		return 0
	}
	n := 0
	for _, l := range ws.Lv {
		n += int(l)
	}
	if ws.Evo != 0 {
		n += masteryEvo
	}
	if ws.Dual {
		n += masteryDual // a second katana, or a greatsword tempered with a second one
	}
	return float32(n) / float32(masteryFull)
}

// mastery is the mastery of the blade in p's hands, 0 for anything else.
func (p *Player) mastery() float32 { return p.Weapons[p.Cur].Mastery(p.Cur) }

// ArtCooldown is the seconds before the art of legendary k, as ws holds it, can be used again.
func ArtCooldown(k WeaponKind, ws *WeaponState) float32 {
	return Arts[k].Cool * max(1-masteryCool*ws.Mastery(k), masteryCoolMin)
}

// bladeStunGap is the seconds after a stun from a blade of mastery m before the creep can be
// stunned again.
func bladeStunGap(m float32) float32 { return stunGap * max(1-masteryGap*m, 0) }

// breakHold stops creep i's slam winding up, its ring gone, and makes it let go of a survivor
// it holds: a mastered blade's stun landing on it.
func (w *World) breakHold(i int32) {
	c := &w.Creeps[i]
	if sd := &slams[c.Kind]; sd.radius > 0 && c.slam > sd.every-sd.windup {
		c.slam = sd.every - sd.windup
		// Its ring, set down where it stands (a stunned creep does not move). Worldsplitter's
		// cracked ground strikes while the effects run, and they rewrite the list in place:
		// taken out under them, the list came up short and the host panicked. Then the ring is
		// only noted, and stepEffects takes it off.
		ring := Effect{Kind: EffSlam, Lv: uint8(c.Kind), X0: c.X, Y0: c.Y}
		if w.effecting {
			w.brokenRings = append(w.brokenRings, ring)
		} else {
			w.Effects, _ = dropRing(w.Effects, ring)
		}
		// No note: only a blade breaks a slam, in the swinger's own sight, and a cleave across
		// a pack would fill the team's log with one line a creep.
	}
	if p := w.holding(c); p != nil {
		w.letGo(c, p)
		w.note(1, "the %s is stunned and lets go", Creeps[c.Kind].Name)
	}
	if c.lunge > 0 {
		c.lunge, c.grab = 0, grabs[c.Kind].miss
	}
}

// sameRing reports whether e is the slam ring r stands for: its kind's, set down where r is.
func sameRing(e, r *Effect) bool {
	return e.Kind == EffSlam && e.Lv == r.Lv && e.X0 == r.X0 && e.Y0 == r.Y0
}

// dropRing takes the first slam ring that is r out of effs.
func dropRing(effs []Effect, r Effect) ([]Effect, bool) {
	for k := range effs {
		if sameRing(&effs[k], &r) {
			return append(effs[:k], effs[k+1:]...), true
		}
	}
	return effs, false
}

// ringBroken reports whether slam ring e was broken while the effects ran, and if so forgets it.
func (w *World) ringBroken(e *Effect) bool {
	for k := range w.brokenRings {
		if sameRing(e, &w.brokenRings[k]) {
			w.brokenRings = append(w.brokenRings[:k], w.brokenRings[k+1:]...)
			return true
		}
	}
	return false
}

// swingLegend is a swing of the legendary in p's hands: the cut itself, then its rules.
func (w *World) swingLegend(p *Player, st Stats, ang float32, ult bool) {
	owner := int8(p.ID)
	k := p.Cur
	p.Swings++
	w.mastery = st.Mastery
	defer func() { w.mastery = 0 }()
	dmg, kind := st.Damage, uint8(TracerKatana)
	follow := false
	if k == WGreat {
		ult = false // Worldsplitter is a cut of its own, not a way of swinging
		w.sunder, w.sunderCap = 1, sunderCap(st.Mastery)
		defer func() { w.sunder = 0 }()
		kind = TracerGreat
		if p.chainLeft <= 0 {
			p.chain = 0
		}
		p.chain++
		p.chainLeft = followLapse
		follow = p.chain%followEvery == 0
		if follow {
			dmg *= followMul
			kind = TracerFollow
			w.sunder = followSunder
		}
	}
	if ult {
		kind = TracerKatanaUlt
		if k == WGreat {
			kind = TracerGreatUlt
		}
	}
	hits := w.melee(owner, p.X, p.Y, ang, st.Range, st.Spread, dmg, kind, st.Hits, st.Stun)
	if follow {
		// The follow-through cleaves: a share of what each creep it caught can take.
		hits = append([]int32(nil), hits...)
		for _, i := range hits {
			w.hit(i, w.cleave(i, st.Mastery), owner, 0)
		}
	}
	dx, dy := float32(math.Cos(float64(ang))), float32(math.Sin(float64(ang)))
	evo := p.evo(k)
	switch k {
	case WKatana:
		bleed := st.Bleed
		if ult {
			bleed *= 2
		}
		if evo == 1 {
			bleed *= 1.6
		}
		for _, i := range hits {
			w.bleed(i, bleed, p)
		}
		if evo == 2 {
			// The crescent: a narrow, long reach ahead, through whatever stands in it.
			for _, i := range w.melee(owner, p.X, p.Y, ang, moonReach, .3, dmg*moonMul, TracerMoon, moonHits, 1) {
				w.bleed(i, bleed*.5, p)
			}
		}
	case WGreat:
		for _, i := range hits {
			c := &w.Creeps[i]
			if shove := st.Shove * max(1-st.Mastery, 0); shove > 0 {
				ox, oy := c.X-p.X, c.Y-p.Y
				if d := sqrt32(ox*ox + oy*oy); d > 1e-3 {
					w.push(i, ox/d, oy/d, shove)
				}
			}
			if evo == 1 {
				w.ignite(i, ashBurn+ashBurnLevel*float32(p.Weapons[k].Lv[TrackSpecial]))
			}
		}
		if evo == 2 && len(hits) > 0 {
			w.arc(owner, hits[0], dmg*stormMul, stormJumps, stormHop, 0)
		}
		// Where the blade comes down, the ground shakes: every swing a shockwave, the
		// follow-through a harder, wider one.
		m := st.Mastery
		qx, qy := p.X+dx*st.Range*.7, p.Y+dy*st.Range*.7
		w.quake(owner, qx, qy, shockReach+shockReachLevel*m, dmg*(shockMul+shockMulLevel*m),
			shockStun+shockStunLevel*m, shockPush-shockPull*m)
		if follow {
			w.quake(owner, qx, qy, followQuake+followGrow*m, dmg*.5, 1.5+shockStunLevel*m, .6-shockPull*m)
			if evo == 1 {
				w.Effects = append(w.Effects, Effect{Kind: EffNapalm, X0: qx, Y0: qy, X: qx, Y: qy, R: 2,
					Left: ashFire, Total: ashFire, Damage: ashBurn * 1.5 * lateScale(w.Wave), Owner: owner})
			}
		}
	}
}

// quake is a blow of the ground round x, y: everything within r takes dmg, less at the edge,
// stunned stun times as long as a hit, and is thrown push back from it, or for a push below 0
// dragged that far in towards it, never past it.
func (w *World) quake(owner int8, x, y, r, dmg, stun, push float32) {
	cands := w.near[:0]
	w.grid.each(x, y, r, func(i int32) bool {
		c := &w.Creeps[i]
		if dx, dy := c.X-x, c.Y-y; c.HP > 0 && dx*dx+dy*dy <= r*r && !w.hidden(c) {
			cands = append(cands, i)
		}
		return true
	})
	for _, i := range cands {
		c := &w.Creeps[i]
		dx, dy := c.X-x, c.Y-y
		d := sqrt32(dx*dx + dy*dy)
		w.hit(i, dmg*(1-.5*d/r), owner, stun*(1-.7*d/r))
		if d > 1e-3 {
			w.push(i, dx/d, dy/d, max(push, -d*.8))
		}
	}
	w.near = cands[:0]
}

// arc throws lightning from creep first to the nearest creep round it within hop, and on from
// that one, jumps times, never twice to the same creep: Stormbreaker's, and Worldbreaker's
// charges. Each creep it strikes is set burning at burn a second, if any.
func (w *World) arc(owner int8, first int32, dmg float32, jumps int, hop, burn float32) {
	from := first
	done := w.arcDone[:0]
	done = append(done, first)
	for j := 0; j < jumps; j++ {
		c := &w.Creeps[from]
		best, bi := hop*hop, int32(-1)
		w.grid.each(c.X, c.Y, hop, func(i int32) bool {
			o := &w.Creeps[i]
			if o.HP <= 0 || w.hidden(o) {
				return true
			}
			for _, d := range done {
				if d == i {
					return true
				}
			}
			if dx, dy := o.X-c.X, o.Y-c.Y; dx*dx+dy*dy < best {
				best, bi = dx*dx+dy*dy, i
			}
			return true
		})
		if bi < 0 {
			break
		}
		o := &w.Creeps[bi]
		w.tracer(c.X, c.Y, o.X, o.Y, TracerArc)
		w.damage(bi, dmg, owner)
		if burn > 0 {
			w.ignite(bi, burn)
		}
		done = append(done, bi)
		from = bi
	}
	w.arcDone = done[:0]
}

// bleed builds blood loss on creep i from p's cut; when it fills, it bursts.
func (w *World) bleed(i int32, amt float32, p *Player) {
	c := &w.Creeps[i]
	// Out in the dark a survivor's cut can't reach it (hit), so neither does the bleed.
	if c.HP <= 0 || w.hidden(c) {
		return
	}
	if c.Bleed += amt; c.Bleed < bleedFull {
		return
	}
	c.Bleed = 0
	share := float32(bleedShare)
	if c.Kind.Boss() {
		share = bleedBoss
	}
	dmg := c.MaxHP*share + bleedFlat*lateScale(w.Wave)
	x, y := c.X, c.Y
	hp := c.HP
	w.noArmor = true
	w.hit(i, dmg, int8(p.ID), 1)
	w.noArmor = false
	// A burst that took nothing sets off nothing: each link of a Fang chain costs some
	// creep hp, so the chain ends.
	if c.HP >= hp {
		return
	}
	w.Blasts = append(w.Blasts, Blast{x, y, 1, BlastBleed})
	if p.evo(WKatana) == 1 {
		// Crimson Fang drinks it, and spatters it onto what stands near.
		p.HP = min(p.MaxHP, p.HP+p.MaxHP*fangHeal)
		near := w.near[:0]
		w.grid.each(x, y, fangReach, func(j int32) bool {
			if o := &w.Creeps[j]; j != i && o.HP > 0 && !w.hidden(o) && (o.X-x)*(o.X-x)+(o.Y-y)*(o.Y-y) <= fangReach*fangReach {
				near = append(near, j)
			}
			return true
		})
		w.near = near[:0]
		// Copied out: a burst it sets off spatters in turn, through the same scratch.
		spat := append([]int32(nil), near...)
		for _, j := range spat {
			w.bleed(j, fangSplash, p)
		}
	}
}

// stepBleed drains creep c's blood loss a tick.
func (c *Creep) stepBleed() {
	if c.Bleed > 0 {
		c.Bleed = max(c.Bleed-bleedDrain*Dt, 0)
	}
}

// ArtRange is how far p's weapon art reaches.
func ArtRange(p *Player) float32 {
	r := Arts[p.Cur].Range
	if p.Cur == WKatana && p.evo(WKatana) == 2 {
		r += moonDraw
	}
	return r
}

// art starts the weapon art of the legendary in p's hands towards x, y.
func (w *World) art(p *Player, x, y float32) error {
	k := p.Cur
	d := &Arts[k]
	if p.Art != ArtNone {
		return fmt.Errorf("%s is under way", artName(p.Art))
	}
	if p.ArtCool > 0 {
		return fmt.Errorf("%s is ready in %.0fs", d.Name, math.Ceil(float64(p.ArtCool)))
	}
	dx, dy := x-p.X, y-p.Y
	dist := sqrt32(dx*dx + dy*dy)
	if r := ArtRange(p); dist > r {
		dx, dy, dist = dx/dist*r, dy/dist*r, r
	}
	ang := float32(math.Atan2(float64(dy), float64(dx)))
	if dist < 1e-3 {
		ang, dist = p.Aim, 0
	}
	// As far along the way as the survivor can go, stopping short of anything solid: each
	// quarter tile is swept whole (sweptClear), so neither the leap nor the cut passes through
	// a corner between two points. Home Run takes no step: the point only aims it.
	ex, ey := p.X, p.Y
	cx, cy := float32(math.Cos(float64(ang))), float32(math.Sin(float64(ang)))
	if k == WCrowbar {
		dist = 0
	}
	for t := float32(.25); t <= dist; t += .25 {
		nx, ny := p.X+cx*t, p.Y+cy*t
		if !sweptClear(w, ex, ey, nx, ny) {
			break
		}
		ex, ey = nx, ny
	}
	switch k {
	case WKatana:
		p.Art = ArtFlash
	case WGreat:
		p.Art = ArtSkyfall
	default:
		p.Art = ArtHomeRun
	}
	p.ArtLeft, p.ArtTotal = d.Windup, d.Windup
	p.artX0, p.artY0, p.artX, p.artY = p.X, p.Y, ex, ey
	p.ArtCool = ArtCooldown(k, &p.Weapons[k])
	if k == WCrowbar && p.evo(WCrowbar) == 2 {
		p.ArtCool -= scrapCool
	}
	p.Aim = ang
	p.Order = Order{Kind: OrderIdle}
	p.walk.reset()
	return nil
}

// stepArt carries a weapon art on a tick: Flash Draw holds its stance, then cuts; Skyfall flies,
// then lands; Worldsplitter is raised, then comes down.
func (w *World) stepArt(p *Player) {
	p.Moving, p.Firing = false, false
	p.ArtLeft -= Dt
	if p.Art == ArtSkyfall {
		u := clampf(1-p.ArtLeft/p.ArtTotal, 0, 1)
		nx, ny := p.artX0+(p.artX-p.artX0)*u, p.artY0+(p.artY-p.artY0)*u
		if CanStand(w, nx, ny) {
			p.X, p.Y = nx, ny
		} else {
			// Something stands in the way that was not there at the jump (a wall built under
			// the leap): come down where the survivor is.
			p.artX0, p.artY0, p.artX, p.artY = p.X, p.Y, p.X, p.Y
		}
	}
	if p.ArtLeft > 0 {
		return
	}
	art := p.Art
	p.Art, p.ArtLeft = ArtNone, 0
	// The art is its own weapon's, whatever was taken in hand while it was under way (Select).
	k := artWeapon(art)
	st := p.Weapons[k].Stats(k)
	w.shooter, w.mastery, w.crit, w.critMul = int8(p.ID), st.Mastery, st.Crit, st.CritMul
	defer func() { w.shooter, w.mastery, w.crit, w.critMul = -1, 0, 0, 0 }()
	switch art {
	case ArtFlash:
		w.flashDraw(p, st)
	case ArtSkyfall:
		w.skyfall(p, st)
	case ArtHomeRun:
		w.homeRun(p, st)
	case ArtSplit:
		w.worldsplit(p)
	}
}

// artWeapon is the weapon art a is struck with.
func artWeapon(a uint8) WeaponKind {
	switch a {
	case ArtFlash:
		return WKatana
	case ArtHomeRun:
		return WCrowbar
	}
	return WGreat // Skyfall and Worldsplitter
}

// homeRun is the crowbar's swing with everything behind it: a wide arc in front (all the way
// round, Bonebreaker's), every creep in it hit hard, stunned and hurled away.
func (w *World) homeRun(p *Player, st Stats) {
	half, stun, kind := float32(homeHalf), float32(homeStun), uint8(TracerHomeRun)
	if p.evo(WCrowbar) == 1 {
		half, stun, kind = math.Pi, stun*boneStun, TracerHomeRound
	}
	hits := w.melee(int8(p.ID), p.X, p.Y, p.Aim, homeReach, half, st.Damage*homeMul, kind, homeHits, stun)
	hits = append([]int32(nil), hits...)
	for _, i := range hits {
		c := &w.Creeps[i]
		ox, oy := c.X-p.X, c.Y-p.Y
		if d := sqrt32(ox*ox + oy*oy); d > 1e-3 {
			w.push(i, ox/d, oy/d, homeHurl)
		}
	}
	w.scrap(p, hits)
	p.Swings++
}

// swingCrowbar is the rule of an evolved crowbar's swing, after the hits: Bonebreaker's shove
// (its longer stun is the swing's own), Scrap King's pay.
func (w *World) swingCrowbar(p *Player, hits []int32) {
	switch p.evo(WCrowbar) {
	case 1:
		for _, i := range hits {
			c := &w.Creeps[i]
			ox, oy := c.X-p.X, c.Y-p.Y
			if d := sqrt32(ox*ox + oy*oy); d > 1e-3 && c.HP > 0 {
				w.push(i, ox/d, oy/d, boneShove)
			}
		}
	case 2:
		w.scrap(p, hits)
	}
}

// scrap is Scrap King's pay for the creeps of hits the bar has just killed: half the bounty
// again, and a patch of health.
func (w *World) scrap(p *Player, hits []int32) {
	if p.evo(WCrowbar) != 2 {
		return
	}
	mult := (1 + .04*float32(w.Wave)) * w.diff().Gold
	for _, i := range hits {
		if c := &w.Creeps[i]; c.HP <= 0 && c.LastHit == int8(p.ID) {
			p.Gold += int32(float32(Creeps[c.Kind].Bounty) * mult * scrapPay)
			p.HP = min(p.MaxHP, p.HP+p.MaxHP*scrapHeal)
		}
	}
}

// flashDraw is the katana's drawn cut: the survivor goes the whole way at once, and every creep
// within flashWidth of the line takes it. What went up in the way during the stance (a wall
// rebuilt) stops them short of it.
func (w *World) flashDraw(p *Player, st Stats) {
	x0, y0 := p.X, p.Y
	x1, y1 := w.sweepTo(x0, y0, p.artX, p.artY)
	cands := w.inLine(w.near[:0], x0, y0, x1, y1, flashWidth)
	w.near = cands[:0]
	hits := append([]int32(nil), cands...)
	for _, i := range hits {
		w.hit(i, st.Damage*flashMul, int8(p.ID), 2+masteryStun*st.Mastery)
		w.bleed(i, flashBleed, p)
	}
	w.tracer(x0, y0, x1, y1, TracerFlash)
	p.X, p.Y = x1, y1
	p.Swings++
}

// sweepTo is how far a survivor at x0, y0 gets in a straight line to x1, y1: all the way, or to the
// last quarter tile short of anything solid.
func (w *World) sweepTo(x0, y0, x1, y1 float32) (float32, float32) {
	dx, dy := x1-x0, y1-y0
	x, y := x0, y0
	for n, i := int(sqrt32(dx*dx+dy*dy)/.25+.5), 1; i <= n; i++ {
		nx, ny := x1, y1
		if i < n {
			u := float32(i) / float32(n)
			nx, ny = x0+dx*u, y0+dy*u
		}
		if !sweptClear(w, x, y, nx, ny) {
			break
		}
		x, y = nx, ny
	}
	return x, y
}

// skyfall is the greatsword coming down where the leap has brought the survivor (stepArt).
func (w *World) skyfall(p *Player, st Stats) {
	r, stun := skyfallRadius+shockReachLevel*st.Mastery*.5, skyfallStun+masteryStun*st.Mastery
	evo := p.evo(WGreat)
	if evo == 2 {
		r++
		stun *= 2
	}
	w.sunder, w.sunderCap = skyfallSunder, sunderCap(st.Mastery)
	defer func() { w.sunder = 0 }()
	w.quake(int8(p.ID), p.X, p.Y, r, st.Damage*skyfallMul, stun, .6+skyfallThrow*st.Mastery)
	w.pumpsIn(p.X, p.Y, r, int8(p.ID), pumpChain)
	w.Blasts = append(w.Blasts, Blast{p.X, p.Y, r, BlastSkyfall})
	if evo == 2 {
		w.Blasts = append(w.Blasts, Blast{p.X, p.Y, r, 8}) // the thunderbolt, drawn as the storm's
	}
	if evo == 1 {
		w.Effects = append(w.Effects, Effect{Kind: EffNapalm, X0: p.X, Y0: p.Y, X: p.X, Y: p.Y, R: r,
			Left: ashFire + 1, Total: ashFire + 1, Damage: ashBurn * 2 * lateScale(w.Wave), Owner: int8(p.ID)})
	}
	p.Swings++
}

// EvolveWeapon evolves p's weapon k into branch 1 or 2, for EvoCost, once its tracks add up
// to EvolveAt.
func (w *World) EvolveWeapon(p *Player, k WeaponKind, branch uint8) error {
	switch {
	case !k.Evolves():
		return errors.New("no such weapon")
	case branch == breakerBranch && k == WGreat:
		return w.buyBreaker(p)
	case branch < 1 || branch > 2:
		return errors.New("no such evolution")
	case !p.Weapons[k].Owned:
		return fmt.Errorf("you do not carry the %s", Weapons[k].Name)
	case p.Weapons[k].Evo != 0:
		return fmt.Errorf("your %s has evolved already", Weapons[k].Name)
	case !w.atArmory(p):
		return errNotAtArmory
	}
	sum := 0
	for _, l := range p.Weapons[k].Lv {
		sum += int(l)
	}
	if sum < EvolveAt {
		return fmt.Errorf("a weapon evolves once its tracks add up to %d", EvolveAt)
	}
	if err := w.pay(p, w.Diff.EvoCost(k)); err != nil {
		return err
	}
	p.Weapons[k].Evo = branch
	w.note(1, "%s's %s evolved into %s", p.Name, Weapons[k].Name, WeaponEvos[k][branch-1].Name)
	return nil
}

// legendFor is a legendary p could be given: one they do not carry, a second katana for one
// who carries one, or a second greatsword to temper theirs with; NumWeapons when there is none.
func (w *World) legendFor(p *Player) WeaponKind {
	var c []WeaponKind
	for k := WeaponKind(0); k < NumWeapons; k++ {
		if k.Legendary() && w.canTake(p, k) {
			c = append(c, k)
		}
	}
	if len(c) == 0 {
		return NumWeapons
	}
	return c[w.rng.IntN(len(c))]
}

// giveLegend hands p a legendary they can take, without putting it in their hands; a second
// katana goes in the other hand.
func (w *World) giveLegend(p *Player) (string, bool) {
	k := w.legendFor(p)
	if k == NumWeapons {
		return "", false
	}
	if p.Weapons[k].Owned {
		p.Weapons[k].Dual = true
		if k == WGreat {
			return temperedNote, true
		}
		return "a second katana: a pair, one in each hand", true
	}
	p.Weapons[k] = WeaponState{Owned: true, Ammo: Weapons[k].Mag}
	return "the legendary " + Weapons[k].Name, true
}

// ---- the shrines -------------------------------------------------------------------------

// The shrine: one on every map, far out by its edge, a ruin of some older faith than the
// church's. A walled court of broken stone, pillars down its length and a pair of gate posts
// at its mouth, which faces the generator; an altar at the far end, and on it a legendary
// blade. The dead keep it: a lair's guards round a champion, and more rise from the court when
// someone first walks in and again when they kneel at the altar. In a team it takes two to open
// the altar, and the dead are twice as strong (altar.go).

// The shrine in its own frame, as the church's: x across, y along towards its gate. '#' is
// wall, 'o' a pillar, 'A' the altar, '.' flagstones, 's' where it is searched from, ' ' ground
// left as it was.
var shrinePlan = [...]string{
	"  #########  ",
	" ##.......## ",
	"##...AAA...##",
	"#.....s.....#",
	"#..o.....o..#",
	"#...........#",
	"...o.....o...",
	"#...........#",
	"#..o.....o..#",
	"#...........#",
	"##.........##",
	" #.........# ",
	"   o.....o   ",
}

const (
	shrineW, shrineL = 13, 13
	shrineYard       = 3  // ground cleared round it
	shrineCount      = 1  // on every map
	shrineGap        = 14 // from the other landmarks
	shrineApart      = 60 // from each other
	shrineEdge       = 34 // its middle is at most this far from the map's edge
)

// shrines raises the shrine far out by the map's edge, clear of the other landmarks (and of
// each other, were there more than one), open to the rest of the map and facing the middle.
// Houses where it stands are flattened.
func shrines(t []Tile, w, h int, rng *rand.Rand, road []bool, houses []ruin) []ruin {
	open := openFromMiddle(t, w, h)
	const r = shrineL/2 + shrineYard
	for n := 0; n < shrineCount; n++ {
		type pick struct{ x, y, fx, fy int }
		var best pick
		bestScore := math.MaxInt
		for try := 0; try < 500; try++ {
			x, y := r+4+rng.IntN(w-2*r-8), r+4+rng.IntN(h-2*r-8)
			if math.Hypot(float64(x-w/2), float64(y-h/2)) < tierMid+10 || min(x, w-1-x, y, h-1-y) > shrineEdge {
				continue
			}
			clash := false
			for _, o := range houses {
				gap := 0
				switch {
				case o.shrine:
					gap = shrineApart
				case o.outpost || o.station || o.plane || o.church:
					gap = shrineGap
				}
				if gap > 0 && o.x < x+r+gap && x-r-gap < o.x+o.w && o.y < y+r+gap && y-r-gap < o.y+o.h {
					clash = true
				}
			}
			if clash {
				continue
			}
			if score, ok := siteScore(t, w, open, road, rng, x, y, r); ok && score < bestScore {
				fx, fy := faceMiddle(w, h, x, y)
				best, bestScore = pick{x, y, fx, fy}, score
			}
		}
		if bestScore == math.MaxInt {
			return houses
		}
		houses = shrine(t, w, best.x, best.y, best.fx, best.fy, houses)
	}
	return houses
}

// shrineAt is where tile lx, ly of a shrine whose plan's middle is at cx, cy and whose gate
// faces fx, fy lands.
func shrineAt(cx, cy, fx, fy, lx, ly int) (int, int) {
	sx, sy := fy, -fx
	ox, oy := lx-shrineW/2, ly-shrineL/2
	return cx + ox*sx + oy*fx, cy + ox*sy + oy*fy
}

// shrine builds one shrine round cx, cy, its gate towards fx, fy.
func shrine(t []Tile, w, cx, cy, fx, fy int, houses []ruin) []ruin {
	const r = shrineL/2 + shrineYard
	kept := houses[:0]
	for _, o := range houses {
		if !o.outpost && !o.station && !o.plane && !o.church && !o.shrine && o.x <= cx+r && cx-r < o.x+o.w && o.y <= cy+r && cy-r < o.y+o.h {
			for y := o.y; y < o.y+o.h; y++ {
				for x := o.x; x < o.x+o.w; x++ {
					t[y*w+x] = TDirt
				}
			}
			continue
		}
		kept = append(kept, o)
	}
	for dy := -r; dy <= r; dy++ {
		for dx := -r; dx <= r; dx++ {
			if i := (cy+dy)*w + cx + dx; t[i].Solid() {
				t[i] = TGrass
			}
		}
	}
	x0, y0, x1, y1 := 1<<30, 1<<30, 0, 0
	sx, sy := cx, cy
	for ly, row := range shrinePlan {
		for lx, c := range row {
			x, y := shrineAt(cx, cy, fx, fy, lx, ly)
			switch c {
			case '#', 'o', 'A':
				t[y*w+x] = TRock
			case '.', 's':
				t[y*w+x] = TFloor
			}
			if c == 's' {
				sx, sy = x, y
			}
			x0, y0, x1, y1 = min(x0, x), min(y0, y), max(x1, x), max(y1, y)
		}
	}
	yaw := float32(math.Atan2(float64(fy), float64(fx)))
	return append(kept, ruin{x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, cx: sx, cy: sy, shrine: true, yaw: yaw})
}

// shrineIdx lists the site indices of the shrines.
func (w *World) shrineIdx() []int {
	if w.shrineList == nil || w.shrinesFor != len(w.Sites) {
		w.shrineList = []int{}
		for i := range w.Sites {
			if w.Sites[i].Kind == SiteShrine {
				w.shrineList = append(w.shrineList, i)
			}
		}
		w.shrinesFor = len(w.Sites)
	}
	return w.shrineList
}

// inShrine reports whether p is inside shrine si's court.
func (w *World) inShrine(si int, p *Player) bool {
	s := &w.Sites[si]
	return p.X > float32(s.X)+1 && p.Y > float32(s.Y)+1 && p.X < float32(s.X)+float32(s.W)-1 && p.Y < float32(s.Y)+float32(s.H)-1
}

// shrineRefill is how many waves after its altar is looted a shrine is whole again: a blade on
// the altar, a lair's guards round its champion and its dead ready to rise. Not the restock's
// third of a chance every fifth wave, so the team can count on the next blade and plan for it.
const shrineRefill = 10

// refillShrines, at a wave's start, puts back every shrine whose time has come, silently: the
// map shows its altar unsearched again. On a difficulty where loot comes once (Once) none comes
// back; the clock is read only here, so a shrine looted then comes back once the difficulty is
// lowered, on its own time.
func (w *World) refillShrines() {
	if w.diff().Once {
		return
	}
	for _, si := range w.shrineIdx() {
		s := &w.Sites[si]
		if !s.Searched || s.refill == 0 || w.Wave < s.refill {
			continue
		}
		s.Searched, s.Sprung, s.refill, s.Hands = false, 0, 0, 0
		s.dealt = 0 // guards left over from the last fight stay as they are (settleShrines)
		if s.Guards == 0 {
			w.spawnGuards(si)
		}
	}
}

// goliathShrineFrom is the wave from which a shrine's champion is a goliath; before it, a
// mauler. The owner's call: the map's only legendary is guarded by more than a brute from the
// first wave, and by a boss late.
const goliathShrineFrom = 20

// shrineChampion is the kind of a shrine's champion, its first guard, at wave n.
func shrineChampion(n int) CreepKind {
	if n >= goliathShrineFrom {
		return CGoliath
	}
	return CMauler
}

// crownShrines, at a wave's start from goliathShrineFrom on, makes a goliath of every shrine's
// champion mauler still asleep at its post, at a guard goliath's full health, so a shrine left
// alone does not keep its early champion for ever. One awake (in a fight, or walking home) is
// left as it is, and a dead one stays dead: the shrine's next refill brings a goliath. On every
// difficulty, since it is the guard and not the loot; no draw on the rng. A shrine's only
// mauler is its champion: its other guards are brutes and smaller. The goliath takes a fresh id
// and the mauler's goes back as a dead creep's does, since the wire sends a creep's kind only
// with its id's first record: the page sees the mauler go and a goliath come.
func (w *World) crownShrines() {
	if w.Wave < goliathShrineFrom {
		return
	}
	for i := range w.Creeps {
		if len(w.freeIDs) == 0 {
			return
		}
		c := &w.Creeps[i]
		if c.Kind != CMauler || c.Home == 0 || c.HP <= 0 || !c.Asleep || c.Returning {
			continue
		}
		si := int(c.Home - 1)
		s := &w.Sites[si]
		if s.Kind != SiteShrine {
			continue
		}
		id := w.freeIDs[len(w.freeIDs)-1]
		w.freeIDs = w.freeIDs[:len(w.freeIDs)-1]
		w.freed = append(w.freed, c.ID)
		c.ID, w.byID[id] = id, int32(i)
		c.Kind = CGoliath
		c.HP = w.guardHP(CGoliath, int(s.Guard))
		if s.team {
			c.HP *= AltarHands
		}
		c.MaxHP = c.HP
		c.slam, c.sore = 0, 0
	}
}

// searchShrine hands over what lies on the altar: a legendary blade, and something rare or
// better besides. Someone who carries every legendary there is gets its whetstones instead:
// levels on the one in their hands, or on the first they carry.
func (w *World) searchShrine(p *Player, s *Site) {
	var got []string
	if g, ok := w.giveLegend(p); ok {
		got = append(got, g)
	} else {
		k := p.Cur
		if !k.Legendary() {
			for o := WeaponKind(0); o < NumWeapons; o++ {
				if o.Legendary() && p.Weapons[o].Owned {
					k = o
					break
				}
			}
		}
		if g, ok := w.giveUpgrade(p, k, 2); ok {
			got = append(got, strings.Replace(g, "parts", "whetstones", 1))
		}
	}
	s.refill = w.Wave + shrineRefill
	r := max(RollRarity(w.rng.Float64(), w.Luck(p, s)), Rare)
	got = append(got, w.grant(p, r, FavorNone))
	p.Dry = 0
	w.Blasts = append(w.Blasts, Blast{s.SX, s.SY, 2, 5})
	w.note(1, "%s%s took what lay on the shrine's altar: %s  ·  legendary", openedBy(w.kneelers(s)), p.Name, strings.Join(got, " and "))
}
