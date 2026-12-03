package game

// The armory's guns evolve too, by the blades' rule (legend.go): once a gun's tracks add up to
// EvolveAt, at the armory, into one of two branches for good, for EvoCost. Each pair pulls
// against the other: one fixes the gun's weakness or shifts its job, the other doubles down on
// what it already does. No gun has a weapon art; F stays the dash.
//
// What an evolution changes in the gun's numbers is in gunStats, read through
// WeaponState.Stats; what it does to the creeps it hits rides on the shot (gunShot), or on the
// rocket (rocketEvo).

// The guns' evolutions, branch 1 and 2, in WeaponEvos.
var (
	pistolEvos = [2]WeaponEvo{
		{"Hand Cannon", "Half the rate of fire for 2.4 times the damage, 4 tiles more reach and a stagger three times a hit's. One creep a round; the special track adds damage instead of pierce."},
		{"Sixth Bullet", "Every sixth round is a heavy one: triple damage, through everything in its line. A pair counts the rounds of both."},
	}
	shotgunEvos = [2]WeaponEvo{
		{"Slug Gun", "One slug in place of the load, carrying 55% of all its pellets' damage: 16 tiles of reach, through four creeps, no falloff, still the long stun."},
		{"Street Sweeper", "A drum two and a half times the magazine, 60% more rate of fire, pellets 20% lighter."},
	}
	smgEvos = [2]WeaponEvo{
		{"Armour Piercing", "Rounds that ignore armour, an armoured wave's included, and go through two creeps more."},
		{"Frenzy", "Every kill gives back 8 rounds and 4% more rate of fire for 3 seconds, stacking to 40%."},
	}
	rifleEvos = [2]WeaponEvo{
		{"Anti-Materiel", "60% of the rate for 2.2 times the damage, through everything in its line, each hit tearing out 2% of its creep's health (half a percent of a boss's)."},
		{"Battle Rifle", "2.2 times the rate of fire and three times the magazine, at 60% of the damage."},
	}
	minigunEvos = [2]WeaponEvo{
		{"Hellfire", "Twice the burn, and a burn from the first level; a creep that dies burning from it flares up, lighting those round it and the ground for 2 seconds."},
		{"Suppressor", "Each round slows its creep 4% more, to 40%, for 1.5 seconds; a boss half that."},
	}
	launcherEvos = [2]WeaponEvo{
		{"Napalm", "Rockets that set what they burst on alight and leave the ground burning 4 seconds, for a quarter less damage."},
		{"Tank Buster", "Half the blast, but the creep it strikes takes 1.8 times the damage and loses half its armour for 5 seconds; it never hurts you."},
	}
)

// gunEvoBase is what any gun's evolution costs on top of twice the gun's price (EvoCost).
const gunEvoBase = 1500

// The guns' evolutions' numbers.
const (
	// Hand Cannon: rate, damage, reach, stagger (times a hit's), and the damage share each
	// level of the special track adds in place of pierce.
	cannonRate    = .5
	cannonDamage  = 2.4
	cannonReach   = 4
	cannonStun    = 3
	cannonSpecial = .06
	// Sixth Bullet: every sixthEvery-th round, sixthMul times the damage, through everything.
	sixthEvery = 6
	sixthMul   = 3

	// Slug Gun: the share of the whole load's damage, the reach, pierce, spread, the share of
	// the load's shove.
	slugShare  = .55
	slugReach  = 16
	slugPierce = 4
	slugSpread = .02
	slugShove  = .4
	// Street Sweeper: magazine, rate, pellet damage.
	sweepMag    = 2.5
	sweepRate   = 1.6
	sweepDamage = .8

	// Armour Piercing: the pierce it adds.
	apPierce = 2
	// Frenzy: rounds back a kill, the rate a stack adds, the most stacks, the seconds they last.
	frenzyRounds = 8
	frenzyRate   = .04
	frenzyMost   = 10
	frenzyFor    = 3

	// Anti-Materiel: rate, damage, the share of a creep's full health a hit tears out (a boss's).
	amRate      = .6
	amDamage    = 2.2
	amShare     = .02
	amShareBoss = .005
	// Battle Rifle: rate, magazine, damage.
	battleRate   = 2.2
	battleMag    = 3
	battleDamage = .6

	// Hellfire: the burn times the gun's, and the burn a second added to it; a flare-up's reach,
	// the seconds its ground burns, its ground's burn as a share of the creep's, and the most
	// flare-ups a tick, so a burning crowd spreads its fire but cannot clear the map.
	hellMul    = 2
	hellBase   = 4
	hellReach  = 1.5
	hellFire   = 2
	hellGround = .6
	hellMost   = 3
	// Suppressor: the slow each round adds, the most, the seconds, and a boss's share of it.
	suppressStep = .04
	suppressMost = .4
	suppressFor  = 1.5
	suppressBoss = .5

	// Napalm rockets: the damage kept, the burn a second as a share of the damage (as the
	// battery's napalm), the seconds the ground burns and its burn a second, a share of damage.
	napalmRocket = .75
	napalmFire   = 4
	napalmGround = .1
	// Tank Buster: the blast kept, the damage on the creep it strikes, the share of its armour
	// that creep keeps and for how long.
	busterBlast = .5
	busterMul   = 1.8
	crackArmor  = .5
	crackFor    = 5
)

// Tracers of the guns' evolutions, where the shot is a different thing from the gun's own:
// under an ultimate the ultimate's tracer wins. Street Sweeper, Frenzy and Battle Rifle fire
// their gun's; a napalm rocket flies as a napalm missile (TracerNapalm).
const (
	TracerCannon = 48 // a Hand Cannon's round
	TracerSixth  = 49 // the Sixth Bullet's heavy round
	TracerSlug   = 50 // a Slug Gun's slug
	TracerAP     = 51 // an Armour Piercing round
	TracerAM     = 52 // an Anti-Materiel round
	TracerHell   = 53 // a Hellfire round
	TracerSuppr  = 54 // a Suppressor round
	TracerBuster = 55 // a Tank Buster rocket in flight
)

// Blasts of the guns' evolutions: a Tank Buster's burst, a Hellfire death flaring up.
const (
	BlastBuster = 22
	BlastHell   = 23
)

// TracerBase is the weapon kind a gun evolution's tracer kind belongs to, for anything that
// draws or sounds it as its gun's; ok is false for any other kind.
func TracerBase(kind uint8) (WeaponKind, bool) {
	switch kind {
	case TracerCannon, TracerSixth:
		return WPistol, true
	case TracerSlug:
		return WShotgun, true
	case TracerAP:
		return WSMG, true
	case TracerAM:
		return WRifle, true
	case TracerHell, TracerSuppr:
		return WMinigun, true
	case TracerBuster:
		return WLauncher, true
	}
	return 0, false
}

// EvoCost is the gold weapon k's evolution costs: a gun twice its price and gunEvoBase, the
// crowbar crowbarEvoCost, a legendary LegendEvoCost, at Normal's prices; Difficulty.EvoCost is
// what the armory charges.
func EvoCost(k WeaponKind) int32 {
	switch {
	case k == WCrowbar:
		return crowbarEvoCost
	case k.Legendary():
		return LegendEvoCost
	}
	return gunEvoBase + 2*Weapons[k].Price
}

// gunStats is s, gun k's numbers, as evolution evo changes them.
func gunStats(k WeaponKind, evo uint8, s Stats, lv [NumTracks]uint8) Stats {
	switch {
	case k == WPistol && evo == 1:
		s.Rate *= cannonRate
		s.Damage *= cannonDamage * (1 + cannonSpecial*float32(lv[TrackSpecial]))
		s.Range += cannonReach
		s.Stun = cannonStun
		s.Pierce = 0
	case k == WShotgun && evo == 1:
		s.Damage *= slugShare * float32(s.Pellets)
		s.Shove *= slugShove * float32(s.Pellets)
		s.Pellets, s.Pierce, s.Range, s.Spread = 1, slugPierce, slugReach, slugSpread
	case k == WShotgun && evo == 2:
		s.Mag = int16(float32(s.Mag) * sweepMag)
		s.Rate *= sweepRate
		s.Damage *= sweepDamage
	case k == WSMG && evo == 1:
		s.Pierce += apPierce
	case k == WRifle && evo == 1:
		s.Rate *= amRate
		s.Damage *= amDamage
		s.Pierce = allPierce
	case k == WRifle && evo == 2:
		s.Rate *= battleRate
		s.Mag *= battleMag
		s.Damage *= battleDamage
	case k == WMinigun && evo == 1:
		s.Burn = s.Burn*hellMul + hellBase
	}
	return s
}

// allPierce is a pierce through everything in a shot's line.
const allPierce = 1000

// gunShot is what a round of the gun in p's hands does besides its damage, as its evolution
// has it, and its tracer kind; it counts the Sixth Bullet's rounds, so it is called once a
// round. Under the gun's ultimate the ultimate's tracer stands.
func (w *World) gunShot(p *Player, st *Stats, sh *shot, kind *uint8, ult bool) {
	k := p.Cur
	ws := &p.Weapons[k]
	var tr uint8
	switch {
	case k == WPistol && ws.Evo == 1:
		tr = TracerCannon
	case k == WPistol && ws.Evo == 2:
		if ws.Rounds++; ws.Rounds >= sixthEvery {
			ws.Rounds = 0
			st.Damage *= sixthMul
			st.Pierce = allPierce
			tr = TracerSixth
		}
	case k == WShotgun && ws.Evo == 1:
		sh.fall = 0
		tr = TracerSlug
	case k == WSMG && ws.Evo == 1:
		sh.noArmor = true
		tr = TracerAP
	case k == WSMG && ws.Evo == 2:
		sh.frenzy = true
	case k == WRifle && ws.Evo == 1:
		sh.share = true
		tr = TracerAM
	case k == WMinigun && ws.Evo == 1:
		sh.hell = true
		tr = TracerHell
	case k == WMinigun && ws.Evo == 2:
		sh.suppress = true
		tr = TracerSuppr
	}
	if tr != 0 && !ult {
		*kind = tr
	}
}

// gunHit is the rest of a round of shot sh on creep i, from owner, once its damage is dealt.
func (w *World) gunHit(i int32, owner int8, sh shot, alive bool) {
	c := &w.Creeps[i]
	if sh.share && c.HP > 0 {
		share := float32(amShare)
		if c.Kind.Boss() {
			share = amShareBoss
		}
		w.noArmor = true
		w.damage(i, share*c.MaxHP, owner)
		w.noArmor = false
	}
	if sh.suppress {
		c.suppress()
	}
	if sh.hell {
		c.hell = owner + 1
	}
	if sh.frenzy && alive && c.HP <= 0 {
		w.frenzyKill(owner)
	}
}

// suppress is a Suppressor round's slow on c: suppressStep deeper than the slow on it, to
// suppressMost (a boss half of each), never shallower than a deeper slow already there.
func (c *Creep) suppress() {
	step, most := float32(suppressStep), float32(suppressMost)
	if c.Kind.Boss() {
		step, most = step*suppressBoss, most*suppressBoss
	}
	by := step
	if c.Slow > 0 {
		by = min(c.slowBy+step, max(most, c.slowBy))
	}
	c.chill(suppressFor, by)
}

// frenzyKill is a kill by owner's Frenzy SMG: rounds back, and a stack of rate for a while.
func (w *World) frenzyKill(owner int8) {
	if owner < 0 || int(owner) >= len(w.Players) {
		return
	}
	p := w.Players[owner]
	ws := &p.Weapons[WSMG]
	ws.Ammo = min(ws.Ammo+frenzyRounds, ws.Stats(WSMG).Mag)
	p.frenzy = min(p.frenzy+1, frenzyMost)
	p.frenzyLeft = frenzyFor
}

// frenzyMul is what Frenzy's stacks multiply p's SMG's rate by.
func (p *Player) frenzyMul() float32 {
	if p.frenzyLeft <= 0 {
		return 1
	}
	return 1 + frenzyRate*float32(p.frenzy)
}

// stepFrenzy lets Frenzy's stacks fall off a while after the last kill.
func (p *Player) stepFrenzy() {
	if p.frenzyLeft > 0 {
		if p.frenzyLeft -= Dt; p.frenzyLeft <= 0 {
			p.frenzy, p.frenzyLeft = 0, 0
		}
	}
}

// rocketEvo is rocket r as p's launcher's evolution fires it. The cluster rocket is the
// ultimate's and is never changed.
func rocketEvo(p *Player, r *Projectile) {
	switch p.Weapons[WLauncher].Evo {
	case 1:
		r.Damage *= napalmRocket
		r.Burn = napalmBurn * r.Damage
		r.Fire = napalmFire
	case 2:
		r.Blast *= busterBlast
		r.Buster = true
	}
}

// burst is the rest of a survivor's evolved rocket r going off, struck the creep that set off
// its fuse, -1 for none: a Tank Buster's blow on it, a napalm rocket's burning ground.
func (w *World) burstEvo(r *Projectile, struck int32) {
	if r.Buster && struck >= 0 && w.Creeps[struck].HP > 0 {
		w.Creeps[struck].crack = crackFor
		w.damage(struck, r.Damage*(busterMul-1), r.Owner)
	}
	if r.Fire > 0 {
		w.Effects = append(w.Effects, Effect{Kind: EffNapalm, X0: r.X, Y0: r.Y, X: r.X, Y: r.Y, R: r.Blast,
			Left: r.Fire, Total: r.Fire, Damage: napalmGround * r.Damage, Owner: r.Owner})
	}
}

// crackArmorMul is the share of its armour c keeps: half while a Tank Buster's crack is on it.
func (c *Creep) crackArmorMul() float32 {
	if c.crack > 0 {
		return crackArmor
	}
	return 1
}

// flare is creep c, dying while a Hellfire round's burn is on it, flaring up: those round it
// are lit as it was, and the ground burns a moment. They are not marked, so the fire spreads a
// step, not on and on; flares counts this tick's, up to hellMost.
func (w *World) flare(c *Creep, flares *int) {
	if c.hell == 0 || c.Burn <= 0 || *flares >= hellMost {
		return
	}
	*flares++
	owner, x, y, dps := c.hell-1, c.X, c.Y, c.BurnDPS
	w.grid.each(x, y, hellReach, func(i int32) bool {
		o := &w.Creeps[i]
		if o.HP > 0 && (o.X-x)*(o.X-x)+(o.Y-y)*(o.Y-y) <= hellReach*hellReach {
			w.ignite(i, dps)
		}
		return true
	})
	w.Effects = append(w.Effects, Effect{Kind: EffNapalm, X0: x, Y0: y, X: x, Y: y, R: hellReach,
		Left: hellFire, Total: hellFire, Damage: dps * hellGround, Owner: owner})
	w.Blasts = append(w.Blasts, Blast{x, y, hellReach, BlastHell})
}
