package game

import (
	"strings"
	"testing"
)

// openLine is a spot in w with n tiles of open ground east of it, out of the base.
func openLine(t *testing.T, w *World, n int) (float32, float32) {
	t.Helper()
	for y := 10; y < w.H-10; y++ {
		for x := 10; x < w.W-n-10; x++ {
			fx, fy := float32(x)+.5, float32(y)+.5
			if dx, dy := fx-w.CoreX, fy-w.CoreY; dx*dx+dy*dy < 30*30 {
				continue
			}
			ok := true
			for k := 0; k <= n && ok; k++ {
				ok = CanStand(w, fx+float32(k), fy) && CanStand(w, fx+float32(k), fy-1) && CanStand(w, fx+float32(k), fy+1)
			}
			if ok {
				return fx, fy
			}
		}
	}
	t.Fatal("no open ground")
	return 0, 0
}

// A legendary is found, never sold, and comes with its own art and two evolutions; of the rest,
// only the crowbar has them.
func TestLegendariesAreFoundNotSold(t *testing.T) {
	for k := WeaponKind(0); k < NumWeapons; k++ {
		if !k.Legendary() && k != WCrowbar {
			if Arts[k].Name != "" {
				t.Errorf("the %s has a weapon art", Weapons[k].Name)
			}
			continue
		}
		if k.Sold() {
			t.Errorf("the armory sells the %s", Weapons[k].Name)
		}
		if Arts[k].Name == "" || WeaponEvos[k][0].Name == "" || WeaponEvos[k][1].Name == "" {
			t.Errorf("the %s has no art or evolutions", Weapons[k].Name)
		}
	}
	w := newBare(3)
	p := mustJoin(t, w, "ana")
	p.Gold = 1e6
	if err := w.BuyWeapon(p, WKatana); err == nil {
		t.Error("bought a katana")
	}
}

// A legendary cuts harder than a maxed crowbar, and the katana's cuts bleed a creep: blood
// loss bursts for a share of its hp.
func TestTheKatanaBleedsAndOutcutsTheCrowbar(t *testing.T) {
	// Level for level, on one brute and on a crowd.
	for _, l := range []uint8{0, 2, MaxLevel} {
		crow := weaponDPS(weaponRig(WCrowbar, l), CBrute, 0, benchClose, false)
		for _, k := range []WeaponKind{WKatana, WGreat} {
			if d := weaponDPS(weaponRig(k, l), CBrute, 0, benchClose, false); d < crow*1.4 {
				t.Errorf("level %d: a %s does %.0f a second on a brute, the crowbar %.0f", l, Weapons[k].Name, d, crow)
			}
		}
	}
	a := newArena(10)
	a.arm(weaponRig(WKatana, 0))
	a.w.SpawnCreep(CBrute, a.ox+1.5, a.oy)
	a.w.Creeps[0].HP = 1e6
	burst := false
	for range 6 * TickRate {
		a.w.Blasts = a.w.Blasts[:0]
		a.tick(still)
		for _, b := range a.w.Blasts {
			burst = burst || b.Kind == BlastBleed
		}
	}
	if !burst {
		t.Fatal("six seconds of katana and no blood loss")
	}
	// A pair cuts faster than one.
	one := weaponDPS(weaponRig(WKatana, 2), CBrute, 0, benchClose, false)
	r := weaponRig(WKatana, 2)
	r.dual = true
	if two := weaponDPS(r, CBrute, 0, benchClose, false); two < one*1.4 {
		t.Errorf("two katanas do %.0f a second, one %.0f", two, one)
	}
}

// With a legendary in hand, F is its weapon art: Flash Draw crosses the ground in one cut and
// takes every creep along the line; without one, F is still the dash.
func TestFlashDrawCutsTheWholeLine(t *testing.T) {
	w := newBare(5)
	w.PhaseLeft = 1e6
	p := mustJoin(t, w, "ana")
	p.HP, p.MaxHP = 1e6, 1e6
	x, y := openLine(t, w, 8)
	p.X, p.Y = x, y
	p.Weapons[WKatana] = WeaponState{Owned: true}
	p.Cur = WKatana
	var ids []uint16
	for _, d := range []float32{2, 4, 6} {
		if !w.SpawnCreep(CBrute, x+d, y+.3) {
			t.Fatal("no creep")
		}
		c := &w.Creeps[len(w.Creeps)-1]
		c.HP = 1e5
		ids = append(ids, c.ID)
	}
	if err := w.Cast(p, AbDash, x+20, y); err != nil {
		t.Fatal(err)
	}
	if p.Art != ArtFlash {
		t.Fatal("F with a katana in hand is not Flash Draw")
	}
	if err := w.Cast(p, AbDash, x+20, y); err == nil {
		t.Fatal("drew twice at once")
	}
	run(w, TickRate, func() bool { return p.Art == ArtNone })
	if p.X < x+Arts[WKatana].Range-.5 {
		t.Errorf("the draw went %.1f tiles, want %g", p.X-x, Arts[WKatana].Range)
	}
	for _, id := range ids {
		for i := range w.Creeps {
			if c := &w.Creeps[i]; c.ID == id && c.HP >= 1e5 {
				t.Errorf("the creep at %.0f was not cut", c.X-x)
			}
		}
	}
	if err := w.Cast(p, AbDash, x, y); err == nil || p.ArtCool <= 0 {
		t.Error("Flash Draw has no cooldown")
	}
	// With the pistol in hand, F dashes.
	p.ArtCool = 0
	p.Cur = WPistol
	p.Abil[AbDash].Lv = 1
	if err := w.Cast(p, AbDash, p.X-5, p.Y); err != nil || p.Art != ArtNone {
		t.Errorf("F with a pistol: %v, art %d", err, p.Art)
	}
}

// Skyfall leaps, nothing touches the survivor in the air, and the landing stuns all round.
func TestSkyfallLandsAndStuns(t *testing.T) {
	w := newBare(5)
	w.PhaseLeft = 1e6
	p := mustJoin(t, w, "ana")
	x, y := openLine(t, w, 8)
	p.X, p.Y = x, y
	p.Weapons[WGreat] = WeaponState{Owned: true}
	p.Cur = WGreat
	if !w.SpawnCreep(CBrute, x+6, y) {
		t.Fatal("no creep")
	}
	c := &w.Creeps[len(w.Creeps)-1]
	id := c.ID
	c.HP = 1e5
	if err := w.Cast(p, AbDash, x+6, y); err != nil {
		t.Fatal(err)
	}
	hp := p.HP
	w.hurtPlayer(p, 50, "")
	if p.HP != hp {
		t.Error("hurt in the air")
	}
	run(w, TickRate, func() bool { return p.Art == ArtNone })
	for i := range w.Creeps {
		if c := &w.Creeps[i]; c.ID == id && (c.HP >= 1e5 || !c.stunned()) {
			t.Errorf("the landing left the creep at %.0f hp, stunned %v", c.HP, c.stunned())
		}
	}
}

// A legendary evolves once its tracks add up to EvolveAt, at the armory, into one of two.
func TestALegendaryEvolves(t *testing.T) {
	w := newBare(7)
	p := mustJoin(t, w, "ana")
	a := &w.Structs[w.Armory]
	p.X, p.Y = a.CX(), a.CY()+2
	p.Gold = 1e5
	if err := w.EvolveWeapon(p, WPistol, 1); err == nil {
		t.Fatal("evolved a pistol with no upgrades")
	}
	if err := w.EvolveWeapon(p, WKatana, 1); err == nil {
		t.Fatal("evolved a katana nobody carries")
	}
	p.Weapons[WKatana] = WeaponState{Owned: true, Lv: [NumTracks]uint8{3, 3, 3, 2}}
	if err := w.EvolveWeapon(p, WKatana, 1); err == nil {
		t.Fatal("evolved at 11")
	}
	p.Weapons[WKatana].Lv[3] = 3
	g := p.Gold
	if err := w.EvolveWeapon(p, WKatana, 2); err != nil {
		t.Fatal(err)
	}
	if p.Gold != g-LegendEvoCost || p.Weapons[WKatana].Evo != 2 {
		t.Fatalf("paid %d, evo %d", g-p.Gold, p.Weapons[WKatana].Evo)
	}
	p.Cur = WKatana
	if ArtRange(p) <= Arts[WKatana].Range {
		t.Error("Moonlit Edge draws no further")
	}
	if err := w.EvolveWeapon(p, WKatana, 1); err == nil {
		t.Fatal("evolved twice")
	}
}

// Every map has its shrine far out by its edge, and an altar gives a legendary; a second
// katana makes a pair.
func TestTheShrinesHoldLegendaries(t *testing.T) {
	for seed := uint64(1); seed <= 100; seed++ {
		w := New(seed)
		idx := w.shrineIdx()
		if len(idx) != shrineCount {
			t.Fatalf("seed %d: %d shrines", seed, len(idx))
		}
		for _, i := range idx {
			s := &w.Sites[i]
			if dx, dy := s.SX-w.CoreX, s.SY-w.CoreY; dx*dx+dy*dy < 40*40 {
				t.Errorf("seed %d: a shrine %.0f tiles from the generator", seed, sqrt32(dx*dx+dy*dy))
			}
			if e := min(s.SX, MapW-s.SX, s.SY, MapH-s.SY); e > shrineEdge+shrineL/2+1 {
				t.Errorf("seed %d: a shrine %.0f tiles from the map's edge", seed, e)
			}
			if s.Guard == 0 {
				t.Errorf("seed %d: an unguarded shrine", seed)
			}
		}
	}
	w := newBare(4)
	p := mustJoin(t, w, "ana")
	si := w.shrineIdx()[0]
	p.Weapons[WGreat] = WeaponState{Owned: true}
	w.search(p, si)
	for !p.Weapons[WKatana].Owned {
		// The altar gives a katana or a second greatsword to temper the first; take the temper
		// back and kneel again until it is the katana.
		if !p.Weapons[WGreat].Dual {
			t.Fatal("the altar gave neither a katana nor a temper to one who carries the greatsword")
		}
		p.Weapons[WGreat].Dual = false
		w.search(p, si)
	}
	if p.Cur == WKatana {
		t.Fatal("the altar put the katana in hand; switching to it is the player's to do")
	}
	if err := w.Select(p, WKatana); err != nil {
		t.Fatal(err)
	}
	if n := w.Notes[len(w.Notes)-1].Text; !strings.Contains(n, "legendary") {
		t.Errorf("the altar's note: %q", n)
	}
	// With the greatsword tempered and every other legendary carried, the altar's one gift
	// left is a second katana.
	for k := WeaponKind(0); k < NumWeapons; k++ {
		if k.Legendary() && k != WKatana {
			p.Weapons[k].Owned, p.Weapons[k].Dual = true, true
		}
	}
	w.Sites[si].Searched = false
	w.search(p, si)
	if !p.Weapons[WKatana].Dual {
		t.Fatal("a second katana did not make a pair")
	}
	// Carrying all there is, the altar sharpens what is in hand.
	w.Sites[si].Searched = false
	lv := p.Weapons[WKatana].Lv
	w.search(p, si)
	if p.Weapons[WKatana].Lv == lv {
		t.Error("no whetstones for one who carries every legendary")
	}
}

// A looted shrine is whole again ten waves on, its guards and ambushes with it, and never sooner;
// the every-fifth-wave restock leaves it alone.
func TestTheShrineRefillsTenWavesOn(t *testing.T) {
	w := newBare(4)
	p := mustJoin(t, w, "ana")
	si := w.shrineIdx()[0]
	s := &w.Sites[si]
	w.Wave = 7
	s.Sprung = 2
	w.search(p, si)
	if !s.Searched {
		t.Fatal("the altar was not searched")
	}
	for i := range 20 {
		w.Wave = 7 + i
		w.restock()
		if !s.Searched {
			t.Fatal("the restock refilled the shrine")
		}
	}
	w.Wave = 15
	w.startWave() // 16
	if !s.Searched {
		t.Fatalf("the shrine refilled at wave %d", w.Wave)
	}
	w.startWave() // 17
	if s.Searched || s.Sprung != 0 {
		t.Fatalf("at wave %d the shrine is searched %v, sprung %d", w.Wave, s.Searched, s.Sprung)
	}
	w.countGuards()
	if s.Guards == 0 {
		t.Error("the shrine refilled without its guards")
	}
}

// On Brutal a looted shrine never comes back; on Hard it does, ten waves on. A shrine looted on
// Brutal comes back on its own time once the difficulty is lowered.
func TestOnBrutalALootedShrineStaysEmpty(t *testing.T) {
	for _, d := range []Difficulty{DiffBrutal, DiffHard} {
		w := newBare(4)
		w.Diff = d
		p := mustJoin(t, w, "ana")
		si := w.shrineIdx()[0]
		s := &w.Sites[si]
		w.Wave = 7
		w.search(p, si)
		if !s.Searched {
			t.Fatal("the altar was not searched")
		}
		w.Wave = 16
		w.startWave() // 17
		if d == DiffBrutal && !s.Searched {
			t.Fatal("on brutal the shrine refilled")
		}
		if d == DiffHard && s.Searched {
			t.Fatal("on hard the shrine did not refill")
		}
		if d != DiffBrutal {
			continue
		}
		w.startWave() // 18
		if !s.Searched {
			t.Fatal("on brutal the shrine refilled later")
		}
		w.Diff = DiffHard
		w.startWave() // 19
		if s.Searched {
			t.Fatal("lowered to hard, the shrine looted on brutal never comes back")
		}
	}
}

// The crowbar has an art too: Home Run winds back, then hits a wide arc for triple damage and
// hurls what it hits; it evolves as the legendaries do.
func TestTheCrowbarHitsAHomeRun(t *testing.T) {
	w := newBare(5)
	w.PhaseLeft = 1e6
	p := mustJoin(t, w, "ana")
	x, y := openLine(t, w, 8)
	p.X, p.Y = x, y
	p.Weapons[WCrowbar] = WeaponState{Owned: true}
	p.Cur = WCrowbar
	if !w.SpawnCreep(CRunner, x+1.5, y) {
		t.Fatal("no creep")
	}
	c := &w.Creeps[len(w.Creeps)-1]
	id := c.ID
	c.HP = 1e5
	if err := w.Cast(p, AbDash, x+5, y); err != nil {
		t.Fatal(err)
	}
	if p.Art != ArtHomeRun {
		t.Fatal("F with the crowbar in hand is not Home Run")
	}
	run(w, TickRate, func() bool { return p.Art == ArtNone })
	if p.X != x || p.Y != y {
		t.Error("Home Run took a step")
	}
	for i := range w.Creeps {
		if c := &w.Creeps[i]; c.ID == id && (c.HP >= 1e5 || c.X < x+2) {
			t.Errorf("the creep took %.0f and stands at %.1f", 1e5-c.HP, c.X-x)
		}
	}

	a := &w.Structs[w.Armory]
	p.X, p.Y = a.CX(), a.CY()+2
	p.Gold = 1e5
	p.Weapons[WCrowbar].Lv = [NumTracks]uint8{3, 3, 3, 3}
	if err := w.EvolveWeapon(p, WCrowbar, 2); err != nil {
		t.Fatal(err)
	}
	// Scrap King: a kill pays again and heals.
	p.X, p.Y = x, y
	p.HP = 50
	w.Creeps = w.Creeps[:0]
	if !w.SpawnCreep(CBrute, x+1, y) {
		t.Fatal("no creep")
	}
	w.Creeps[0].HP = 1
	g := p.Gold
	w.shoot(p, w.playerStats(p), 0)
	if p.HP <= 50 || p.Gold <= g {
		t.Errorf("Scrap King: hp %.0f, paid %d more for a brute", p.HP, p.Gold-g)
	}
}

// Crimson Fang's spatter must end. A clump out in the dark takes no blood loss, since a
// survivor's cut can't reach it; were it to, every burst would do nothing and spatter more
// than it spent, and the chain would recurse until the host's stack ran out. A lit clump
// still chains.
func TestFangSpatterEndsInTheDark(t *testing.T) {
	a := newArena(10)
	a.arm(weaponRig(WKatana, 0))
	a.p.Weapons[WKatana].Evo = 1
	w := a.w
	for k := range 8 {
		if !w.SpawnCreep(CBrute, a.ox+2+float32(k%4)*.3, a.oy+float32(k/4)*.3) {
			t.Fatal("no creep")
		}
	}
	w.grid.build(w.Creeps)
	reset := func() {
		for i := range w.Creeps {
			c := &w.Creeps[i]
			c.HP, c.MaxHP, c.Bleed = 1e6, 1e6, bleedFull-1
		}
		w.Blasts = w.Blasts[:0]
	}
	w.lit = make(Seen, (w.W*w.H+63)/64)
	reset()
	w.bleed(0, 10, a.p)
	for i, c := range w.Creeps {
		if c.HP != 1e6 || c.Bleed != bleedFull-1 {
			t.Errorf("creep %d in the dark: hp %.0f, blood loss %.0f", i, c.HP, c.Bleed)
		}
	}
	for i := range w.lit {
		w.lit[i] = ^uint64(0)
	}
	reset()
	w.bleed(0, 10, a.p)
	bursts := 0
	for _, b := range w.Blasts {
		if b.Kind == BlastBleed {
			bursts++
		}
	}
	if w.Creeps[0].HP >= 1e6 || w.Creeps[1].HP >= 1e6 || bursts < 2 {
		t.Errorf("a lit clump didn't chain: %d bursts, hp %.0f and %.0f", bursts, w.Creeps[0].HP, w.Creeps[1].HP)
	}
}

// shrineChampions lists the creeps guarding shrine si by kind: its maulers and its goliaths.
func shrineChampions(w *World, si int) (maulers, goliaths []int) {
	for i := range w.Creeps {
		c := &w.Creeps[i]
		if int(c.Home) != si+1 || c.HP <= 0 {
			continue
		}
		switch c.Kind {
		case CMauler:
			maulers = append(maulers, i)
		case CGoliath:
			goliaths = append(goliaths, i)
		}
	}
	return
}

// A shrine's champion is a mauler from the first wave, and one at its post when wave 20 starts
// becomes a goliath at full health; one in a fight, or dead, is left alone, and a refill from
// wave 20 brings a goliath.
func TestTheShrinesChampionIsAMaulerThenAGoliath(t *testing.T) {
	for seed := uint64(1); seed <= 8; seed++ {
		w := free(New(seed))
		si := w.shrineIdx()[0]
		m, g := shrineChampions(w, si)
		if len(m) != 1 || len(g) != 0 {
			t.Fatalf("seed %d: at wave 0 the shrine has %d maulers and %d goliaths", seed, len(m), len(g))
		}
		brutes := 0
		for i := range w.Creeps {
			if c := &w.Creeps[i]; int(c.Home) == si+1 && c.Kind == CBrute {
				brutes++
			}
		}
		if brutes != 1 {
			t.Errorf("seed %d: %d brutes at the shrine beside its champion", seed, brutes)
		}
		champ := w.Creeps[m[0]].ID
		mustJoin(t, w, "ana")

		// Before wave 20 the champion stays a mauler.
		w.Wave = 18
		w.startWave() // 19
		if m, _ := shrineChampions(w, si); len(m) != 1 {
			t.Fatalf("seed %d: at wave 19 the shrine has %d maulers", seed, len(m))
		}
		// A twin world whose champion is awake and hunting keeps its mauler at wave 20.
		fight := free(New(seed))
		mustJoin(t, fight, "ana")
		fight.Wave = 19
		fm, _ := shrineChampions(fight, si)
		c := &fight.Creeps[fm[0]]
		c.Asleep, c.Hunt, c.HuntLeft = false, 0, 10

		w.startWave() // 20
		m, g = shrineChampions(w, si)
		if len(m) != 0 || len(g) != 1 {
			t.Fatalf("seed %d: at wave 20 the shrine has %d maulers and %d goliaths", seed, len(m), len(g))
		}
		gc := &w.Creeps[g[0]]
		// A new id, as the wire sends a creep's kind only with its id's first record.
		if gc.ID == champ || !gc.Asleep || gc.HP != gc.MaxHP || gc.MaxHP != w.guardHP(CGoliath, int(w.Sites[si].Guard)) {
			t.Errorf("seed %d: the crowned champion: id %d (was %d), asleep %v, hp %v of %v", seed, gc.ID, champ, gc.Asleep, gc.HP, gc.MaxHP)
		}
		if err := w.Check(); err != nil {
			t.Fatalf("seed %d: %v", seed, err)
		}

		fight.startWave() // 20
		if m, g := shrineChampions(fight, si); len(m) != 1 || len(g) != 0 {
			t.Errorf("seed %d: a champion in a fight at wave 20: %d maulers, %d goliaths", seed, len(m), len(g))
		}
	}
}

// A shrine looted and refilled from wave 20 on stands a goliath over its altar, a guard like any
// other: asleep at its post, and the world whole while it wakes, fights and goes home.
func TestARefilledShrineFromWave20HasAGoliath(t *testing.T) {
	for seed := uint64(1); seed <= 6; seed++ {
		w := newBare(seed)
		p := mustJoin(t, w, "ana")
		si := w.shrineIdx()[0]
		s := &w.Sites[si]
		w.Wave = 12
		s.Sprung = 2
		w.search(p, si)
		// Below wave 20 a refill still brings a mauler.
		under := newBare(seed)
		up := mustJoin(t, under, "ana")
		under.Wave = 5
		under.Sites[si].Sprung = 2
		under.search(up, si)
		under.Wave = 14
		under.startWave() // 15
		if m, g := shrineChampions(under, si); under.Sites[si].Searched || len(m) != 1 || len(g) != 0 {
			t.Errorf("seed %d: refilled at wave 15: %d maulers, %d goliaths", seed, len(m), len(g))
		}

		w.Wave = 21
		w.startWave() // 22
		if s.Searched {
			t.Fatalf("seed %d: the shrine did not refill", seed)
		}
		m, g := shrineChampions(w, si)
		if len(m) != 0 || len(g) != 1 {
			t.Fatalf("seed %d: refilled at wave 22: %d maulers, %d goliaths", seed, len(m), len(g))
		}
		gid := w.Creeps[g[0]].ID
		if c := &w.Creeps[g[0]]; !c.Asleep || c.Home != int16(si+1) {
			t.Fatalf("seed %d: the goliath is no sleeping guard", seed)
		}
		// Walk up to it: it wakes, and whatever follows the world holds together.
		c := &w.Creeps[g[0]]
		p.HP, p.MaxHP = 1e6, 1e6
	place:
		for r := float32(3); r < 8; r++ {
			for _, o := range [][2]float32{{1, 0}, {-1, 0}, {0, 1}, {0, -1}} {
				if x, y := float32(int(c.X+o[0]*r))+.5, float32(int(c.Y+o[1]*r))+.5; CanStand(w, x, y) {
					p.X, p.Y = x, y
					break place
				}
			}
		}
		woke := false
		for range 600 {
			w.Step()
			if err := w.Check(); err != nil {
				t.Fatalf("seed %d: %v", seed, err)
			}
			for i := range w.Creeps {
				if w.Creeps[i].ID == gid && !w.Creeps[i].Asleep {
					woke = true
				}
			}
		}
		if !woke {
			t.Errorf("seed %d: the shrine's goliath slept through a survivor beside it", seed)
		}
	}
}
