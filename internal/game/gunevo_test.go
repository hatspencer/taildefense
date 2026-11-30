package game

import (
	"math"
	"testing"
)

// The guns evolve as the blades do: once their tracks add up to EvolveAt, at the armory, for
// twice the gun's price and gunEvoBase; a blade's evolution keeps its own price. F stays the dash.
func TestGunsEvolveAtTheArmory(t *testing.T) {
	want := [NumWeapons]int32{WPistol: 1500, WShotgun: 2000, WSMG: 2300, WRifle: 2800, WMinigun: 4300, WLauncher: 5500,
		WCrowbar: 3000, WKatana: 5000, WGreat: 5000}
	for k := range NumWeapons {
		if got := EvoCost(k); got != want[k] {
			t.Errorf("the %s evolves for %d, not %d", Weapons[k].Name, got, want[k])
		}
		if !k.Evolves() || WeaponEvos[k][1].Name == "" {
			t.Errorf("the %s has no two evolutions", Weapons[k].Name)
		}
		if k.Sold() && k.HasArt() {
			t.Errorf("the %s has a weapon art", Weapons[k].Name)
		}
	}
	for k := range NumWeapons {
		if !k.Sold() {
			continue
		}
		w := newBare(7)
		p := mustJoin(t, w, "ana")
		a := &w.Structs[w.Armory]
		p.X, p.Y = a.CX(), a.CY()+2
		p.Gold = 1e5
		if err := w.EvolveWeapon(p, k, 1); err == nil && k != WPistol {
			t.Fatalf("evolved a %s nobody carries", Weapons[k].Name)
		}
		p.Weapons[k] = WeaponState{Owned: true, Lv: [NumTracks]uint8{3, 3, 3, 2}}
		if err := w.EvolveWeapon(p, k, 1); err == nil {
			t.Fatalf("evolved a %s at 11", Weapons[k].Name)
		}
		p.Weapons[k].Lv[3] = 3
		p.X, p.Y = a.CX()+ShopRadius+3, a.CY()
		if err := w.EvolveWeapon(p, k, 2); err == nil {
			t.Fatalf("evolved a %s away from the armory", Weapons[k].Name)
		}
		p.X, p.Y = a.CX(), a.CY()+2
		g := p.Gold
		if err := w.EvolveWeapon(p, k, 2); err != nil {
			t.Fatal(err)
		}
		if p.Gold != g-EvoCost(k) || p.Weapons[k].Evo != 2 {
			t.Fatalf("%s: paid %d, evolution %d", Weapons[k].Name, g-p.Gold, p.Weapons[k].Evo)
		}
		if err := w.EvolveWeapon(p, k, 1); err == nil {
			t.Fatalf("the %s evolved twice", Weapons[k].Name)
		}
		// F with an evolved gun in hand is still the dash.
		p.Cur = k
		p.Abil[AbDash].Lv = 1
		if err := w.Cast(p, AbDash, p.X+3, p.Y); err != nil || p.Art != ArtNone {
			t.Errorf("F with an evolved %s: %v, art %d", Weapons[k].Name, err, p.Art)
		}
	}
}

// dummyHP is what the creeps of a gunArena have to take: plenty, and small enough for a
// float32 to count single hits on it closely.
const dummyHP = 1e5

// gunArena is an arena holding gun k at level lv on every track, evolved into evo, with creeps
// of kind ck standing at each of xs tiles straight out, dummyHP hit points each.
func gunArena(k WeaponKind, lv uint8, evo uint8, ck CreepKind, xs ...float32) *arena {
	a := newArena(10)
	r := weaponRig(k, lv)
	r.evo = evo
	a.arm(r)
	for _, x := range xs {
		a.w.SpawnCreep(ck, a.ox+x, a.oy)
	}
	for i := range a.w.Creeps {
		a.w.Creeps[i].HP = dummyHP
	}
	a.w.grid.build(a.w.Creeps)
	return a
}

// fire is one round of the gun in a's survivor's hands, straight out.
func (a *arena) fire() {
	a.w.Tracers = a.w.Tracers[:0]
	a.w.shoot(a.p, a.w.playerStats(a.p), 0)
}

// taken is what each of a's creeps has lost.
func (a *arena) taken() []float32 {
	var d []float32
	for _, c := range a.w.Creeps {
		d = append(d, dummyHP-c.HP)
	}
	return d
}

// Hand Cannon: half the rate, far more a round, further, one creep, a long stagger.
func TestHandCannon(t *testing.T) {
	plain := WeaponStats(WPistol, lv(5, 5, 5, 5))
	ws := WeaponState{Lv: lv(5, 5, 5, 5), Evo: 1}
	st := ws.Stats(WPistol)
	if st.Rate != plain.Rate*cannonRate || st.Damage < plain.Damage*cannonDamage || st.Range != plain.Range+cannonReach || st.Pierce != 0 || st.Stun != cannonStun {
		t.Errorf("hand cannon %+v from %+v", st, plain)
	}
	a := gunArena(WPistol, 5, 1, CWalker, 3, 4)
	a.fire()
	if d := a.taken(); d[0] < st.Damage-.05 || d[1] != 0 {
		t.Errorf("a hand cannon round did %v", d)
	}
	if c := &a.w.Creeps[0]; c.stunLeft < c.stunFor()*cannonStun-1e-4 {
		t.Errorf("a hand cannon round stunned a walker %.2f s", c.stunLeft)
	}
	if a.w.Tracers[0].Kind != TracerCannon {
		t.Errorf("tracer %d", a.w.Tracers[0].Kind)
	}
}

// Sixth Bullet: five ordinary rounds, then a heavy one through everything.
func TestSixthBullet(t *testing.T) {
	a := gunArena(WPistol, 0, 2, CWalker, 3, 4, 5)
	st := a.w.playerStats(a.p)
	for n := 1; n <= 12; n++ {
		before := a.taken()
		a.fire()
		after := a.taken()
		heavy := n%sixthEvery == 0
		if heavy != (a.w.Tracers[0].Kind == TracerSixth) {
			t.Errorf("round %d: tracer %d", n, a.w.Tracers[0].Kind)
		}
		for i := range after {
			got := after[i] - before[i]
			switch {
			case heavy && math.Abs(float64(got-st.Damage*sixthMul)) > .05:
				t.Errorf("round %d, creep %d: the heavy round did %.1f, not %.1f", n, i, got, st.Damage*sixthMul)
			case !heavy && i == 0 && math.Abs(float64(got-st.Damage)) > .05:
				t.Errorf("round %d: did %.1f", n, got)
			case !heavy && i > 0 && got != 0:
				t.Errorf("round %d went through to creep %d", n, i)
			}
		}
	}
	// A pair counts the rounds of both: twice the rate, the same count.
	a.p.Weapons[WPistol].Dual = true
	if a.w.playerStats(a.p).Rate != 2*st.Rate || a.p.Weapons[WPistol].Rounds != 0 {
		t.Error("a pair does not share the count")
	}
}

// Slug Gun: one slug with most of the load in it, far, through four, no falloff; it outshoots
// the shotgun at mid range and loses to it up close.
func TestSlugGun(t *testing.T) {
	sg, slug := weaponRig(WShotgun, MaxLevel), evolvedRig(WShotgun, 1)
	st := (&WeaponState{Lv: slug.lv, Evo: 1}).Stats(WShotgun)
	plain := WeaponStats(WShotgun, slug.lv)
	if st.Pellets != 1 || st.Pierce != slugPierce || st.Range != slugReach || math.Abs(float64(st.Damage-plain.Damage*float32(plain.Pellets)*slugShare)) > .01 || st.Stun != plain.Stun {
		t.Errorf("slug %+v", st)
	}
	a := gunArena(WShotgun, MaxLevel, 1, CWalker, 4, 7, 10, 13, 15)
	a.fire()
	d := a.taken()
	for i := 0; i < 5; i++ {
		if math.Abs(float64(d[i]-st.Damage)) > .05 {
			t.Errorf("slug on creep %d did %.1f, not %.1f: no falloff, through four", i, d[i], st.Damage)
		}
	}
	if sm, pm := weaponDPS(slug, CWalker, 0, benchMid, false), weaponDPS(sg, CWalker, 0, benchMid, false); sm <= 1.5*pm {
		t.Errorf("at %g tiles the slug does %.0f a second, the shotgun %.0f", benchMid, sm, pm)
	}
	if sc, pc := weaponDPS(slug, CWalker, 0, benchClose, false), weaponDPS(sg, CWalker, 0, benchClose, false); sc >= pc {
		t.Errorf("up close the slug does %.0f a second, the shotgun %.0f", sc, pc)
	}
	// Dragon's breath on a slug: a fast, burning slug.
	a.p.Buff, a.p.BuffLeft = WShotgun, 5
	if u := a.w.playerStats(a.p); u.Pellets != 1 || u.Burn < 18 || u.Rate <= st.Rate {
		t.Errorf("dragon's breath on a slug: %+v", u)
	}
}

// Street Sweeper, Battle Rifle: the numbers.
func TestSweeperAndBattleRifle(t *testing.T) {
	l := lv(5, 5, 5, 5)
	p, e := WeaponStats(WShotgun, l), (&WeaponState{Lv: l, Evo: 2}).Stats(WShotgun)
	if e.Mag != int16(float32(p.Mag)*sweepMag) || e.Rate != p.Rate*sweepRate || e.Damage != p.Damage*sweepDamage || e.Pellets != p.Pellets {
		t.Errorf("street sweeper %+v from %+v", e, p)
	}
	p, e = WeaponStats(WRifle, l), (&WeaponState{Lv: l, Evo: 2}).Stats(WRifle)
	if e.Mag != p.Mag*battleMag || e.Rate != p.Rate*battleRate || e.Damage != p.Damage*battleDamage {
		t.Errorf("battle rifle %+v from %+v", e, p)
	}
}

// Armour Piercing: an armoured brute takes the whole round.
func TestArmourPiercing(t *testing.T) {
	a := gunArena(WSMG, 0, 1, CBrute, 4)
	a.w.Creeps[0].Aff = AffixArmoured
	st := a.w.playerStats(a.p)
	a.fire()
	if d := a.taken()[0]; math.Abs(float64(d-st.Damage)) > .05 || a.w.Tracers[0].Kind != TracerAP {
		t.Errorf("an AP round did %.1f of %.1f to an armoured brute", d, st.Damage)
	}
	if a.w.noArmor {
		t.Error("the round left armour off for what follows")
	}
	if st.Pierce != apPierce {
		t.Errorf("pierce %d", st.Pierce)
	}
	if ap, pl := weaponDPS(evolvedRig(WSMG, 1), CBrute, AffixArmoured, benchMid, false), weaponDPS(weaponRig(WSMG, MaxLevel), CBrute, AffixArmoured, benchMid, false); ap < 1.3*pl {
		t.Errorf("AP on an armoured brute: %.0f a second, the SMG %.0f", ap, pl)
	}
}

// Frenzy: a kill gives rounds back, never past the magazine, and a stack of rate that lapses.
func TestFrenzy(t *testing.T) {
	a := gunArena(WSMG, 0, 2, CWalker, 4)
	ws := &a.p.Weapons[WSMG]
	base := a.w.playerStats(a.p).Rate
	a.w.Creeps[0].HP = 1
	ws.Ammo = 10
	a.fire()
	if ws.Ammo != 10+frenzyRounds || a.p.frenzy != 1 {
		t.Fatalf("a kill left %d rounds, %d stacks", ws.Ammo, a.p.frenzy)
	}
	if r := a.w.playerStats(a.p).Rate; math.Abs(float64(r-base*(1+frenzyRate))) > 1e-4 {
		t.Errorf("one stack: rate %.2f from %.2f", r, base)
	}
	for range 20 {
		a.w.frenzyKill(int8(a.p.ID))
	}
	if ws.Ammo != ws.Stats(WSMG).Mag || a.p.frenzy != frenzyMost {
		t.Errorf("after many kills: %d rounds of %d, %d stacks", ws.Ammo, ws.Stats(WSMG).Mag, a.p.frenzy)
	}
	if r := a.w.playerStats(a.p).Rate; math.Abs(float64(r-base*1.4)) > 1e-3 {
		t.Errorf("full stacks: rate %.2f from %.2f", r, base)
	}
	for range (frenzyFor + 1) * TickRate {
		a.p.stepFrenzy()
	}
	if a.p.frenzy != 0 || a.w.playerStats(a.p).Rate != base {
		t.Error("the stacks did not lapse")
	}
	// A hit that does not kill gives nothing.
	b := gunArena(WSMG, 0, 2, CWalker, 4)
	b.p.Weapons[WSMG].Ammo = 10
	b.fire()
	if b.p.Weapons[WSMG].Ammo != 10 || b.p.frenzy != 0 {
		t.Error("a hit that did not kill paid")
	}
}

// Anti-Materiel: through everything, a share of each creep's health, half a percent of a boss's.
func TestAntiMateriel(t *testing.T) {
	a := gunArena(WRifle, 0, 1, CWalker, 3, 4, 5, 6, 7, 8, 9)
	st := a.w.playerStats(a.p)
	a.fire()
	for i, d := range a.taken() {
		want := st.Damage + amShare*a.w.Creeps[i].MaxHP
		if math.Abs(float64(d-want)) > .05 {
			t.Errorf("creep %d took %.1f, not %.1f", i, d, want)
		}
	}
	b := gunArena(WRifle, 0, 1, CGoliath, 6)
	b.fire()
	c := &b.w.Creeps[0]
	if d, want := b.taken()[0], max(st.Damage-c.armor(), st.Damage*.25)+max(amShareBoss*c.MaxHP, 0); math.Abs(float64(d-want)) > .05 {
		t.Errorf("a goliath took %.1f, not %.1f", d, want)
	}
}

// Hellfire: a creep dying in its burn flares up, lighting those round it and the ground, but
// those it lights do not flare in turn, and only so many flare a tick.
func TestHellfireSpreadsButIsBounded(t *testing.T) {
	a := gunArena(WMinigun, 0, 1, CWalker)
	if st := a.w.playerStats(a.p); st.Burn != hellBase {
		t.Errorf("hellfire at level 0 burns %.0f", st.Burn)
	}
	// A file of forty walkers close together; every fourth dies under Hellfire's burn.
	for i := range 40 {
		a.w.SpawnCreep(CWalker, a.ox+3+float32(i)*.8, a.oy)
	}
	a.w.grid.build(a.w.Creeps)
	for i := 0; i < 40; i += 4 {
		c := &a.w.Creeps[i]
		c.hell, c.Burn, c.BurnDPS, c.HP = int8(a.p.ID)+1, 2, 20, 0
	}
	a.w.reap()
	flares, pools := 0, 0
	for _, b := range a.w.Blasts {
		if b.Kind == BlastHell {
			flares++
		}
	}
	for _, e := range a.w.Effects {
		if e.Kind == EffNapalm {
			pools++
		}
	}
	if flares != hellMost || pools != hellMost {
		t.Errorf("ten died burning: %d flares, %d pools", flares, pools)
	}
	lit := 0
	for i := range a.w.Creeps {
		c := &a.w.Creeps[i]
		if c.hell != 0 {
			t.Fatal("a creep a flare lit is marked to flare in turn")
		}
		if c.Burn > 0 {
			lit++
		}
	}
	if lit == 0 {
		t.Error("the flares lit nothing")
	}
	// Burning creeps that die with no mark do not flare.
	b := gunArena(WMinigun, 0, 0, CWalker, 4, 5)
	b.w.Creeps[0].Burn, b.w.Creeps[0].HP = 2, 0
	b.w.reap()
	if len(b.w.Effects) != 0 {
		t.Error("a plain minigun's burn flared")
	}
}

// Suppressor: each round slows deeper, to suppressMost, a boss half; never undoes a deeper slow.
func TestSuppressor(t *testing.T) {
	a := gunArena(WMinigun, 0, 2, CWalker, 4)
	for n := 1; n <= 20; n++ {
		a.fire()
		c := &a.w.Creeps[0]
		want := min(suppressStep*float32(n), suppressMost)
		if math.Abs(float64(c.slowBy-want)) > 1e-4 || c.Slow != suppressFor {
			t.Fatalf("round %d: slowed by %.2f for %.1f s", n, c.slowBy, c.Slow)
		}
	}
	if a.w.Tracers[0].Kind != TracerSuppr {
		t.Errorf("tracer %d", a.w.Tracers[0].Kind)
	}
	var boss Creep
	boss.Kind = CGoliath
	for range 30 {
		boss.suppress()
	}
	if math.Abs(float64(boss.slowBy-suppressMost*suppressBoss)) > 1e-4 {
		t.Errorf("a boss slowed by %.2f", boss.slowBy)
	}
	var frosted Creep
	frosted.chill(2, .6)
	frosted.suppress()
	if frosted.slowBy != .6 {
		t.Errorf("a suppressor round made a frost tower's slow %.2f", frosted.slowBy)
	}
}

// fly carries a's rockets until they have all burst.
func (a *arena) fly() {
	for range 3 * TickRate {
		if len(a.w.Rockets) == 0 {
			return
		}
		a.w.stepRockets()
	}
}

// Tank Buster: half the blast, a heavy blow on the creep it strikes, half its armour gone a
// while, and never its shooter hurt.
func TestTankBuster(t *testing.T) {
	plain := gunArena(WLauncher, 0, 0, CBrute, 5)
	plain.fire()
	plain.fly()
	tb := gunArena(WLauncher, 0, 2, CBrute, 5)
	tb.fire()
	if r := tb.w.Rockets[0]; !r.Buster || r.Blast != Weapons[WLauncher].Blast*busterBlast {
		t.Fatalf("rocket %+v", r)
	}
	tb.fly()
	c := &tb.w.Creeps[0]
	if c.crack != crackFor {
		t.Errorf("the brute's crack: %.1f", c.crack)
	}
	if d, p := tb.taken()[0], plain.taken()[0]; d < 1.6*p {
		t.Errorf("the brute took %.0f from a tank buster, %.0f from a rocket", d, p)
	}
	kind := false
	for _, b := range tb.w.Blasts {
		kind = kind || b.Kind == BlastBuster
	}
	if !kind {
		t.Error("no tank buster burst")
	}
	// Cracked, it keeps half its armour.
	hp := c.HP
	tb.w.damage(0, 10, -1)
	if got, want := hp-c.HP, 10-c.armor()*crackArmor; math.Abs(float64(got-want)) > 1e-3 {
		t.Errorf("a cracked brute took %.2f of 10, not %.2f", got, want)
	}
	// A rocket into a creep at arm's length hurts its shooter; a tank buster never does.
	for _, evo := range []uint8{0, 2} {
		a := gunArena(WLauncher, 0, evo, CWalker, 1.2)
		a.fire()
		a.fly()
		if hurt := a.p.HP < a.p.MaxHP; hurt != (evo == 0) {
			t.Errorf("evolution %d: shooter hurt %v", evo, hurt)
		}
	}
}

// Napalm: a burst that sets what it hits alight and leaves the ground burning, for less damage.
func TestNapalmRockets(t *testing.T) {
	a := gunArena(WLauncher, 0, 1, CWalker, 6)
	a.fire()
	if r := a.w.Rockets[0]; r.Damage != Weapons[WLauncher].Damage*napalmRocket || r.Burn <= 0 || r.Fire != napalmFire {
		t.Fatalf("rocket %+v", r)
	}
	if a.w.Tracers = a.w.Tracers[:0]; true {
		a.w.stepRockets()
	}
	if len(a.w.Tracers) > 0 && a.w.Tracers[0].Kind != TracerNapalm {
		t.Errorf("a napalm rocket flies as tracer %d", a.w.Tracers[0].Kind)
	}
	a.fly()
	if a.w.Creeps[0].Burn <= 0 {
		t.Error("the walker it burst on is not burning")
	}
	pool := false
	for _, e := range a.w.Effects {
		pool = pool || e.Kind == EffNapalm && e.Left == napalmFire
	}
	if !pool {
		t.Error("no burning ground")
	}
}

// The cluster MIRV is the ultimate's, whatever the launcher evolved into.
func TestMIRVIgnoresTheLaunchersEvolution(t *testing.T) {
	var want Projectile
	for _, evo := range []uint8{0, 1, 2} {
		a := gunArena(WLauncher, 3, evo, CWalker)
		a.w.ultimate(a.p, a.ox+10, a.oy)
		r := a.w.Rockets[0]
		if evo == 0 {
			want = r
		}
		if r.Damage != want.Damage || r.Blast != want.Blast || r.Buster || r.Burn != 0 || r.Fire != 0 {
			t.Errorf("evolution %d: the MIRV %+v, not %+v", evo, r, want)
		}
	}
}
