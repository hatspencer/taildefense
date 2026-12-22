package game

import (
	"errors"
	"math"
	"strings"
	"testing"
)

// carpetRig is a world with ana at the armory, rich, her airstrike at lv.
func carpetRig(t *testing.T, d Difficulty, lv uint8) (*World, *Player) {
	t.Helper()
	w := free(NewGame(5, d))
	w.PhaseLeft = 1e6
	p := mustJoin(t, w, "ana")
	a := &w.Structs[w.Armory]
	p.X, p.Y = a.CX(), a.CY()+float32(a.H)/2+1
	p.Gold, p.Abil[AbAirstrike].Lv = 1<<20, lv
	if w.mastSite() < 0 {
		t.Fatal("no mast on this map")
	}
	return w, p
}

// Locked, the fourth level is refused to a survivor at level 3 without naming the tower, the
// bombing or the price, and takes no gold; below level 3 nothing says there is more. Found, it
// is sold at the difficulty's price, to a survivor at level 3 only.
func TestCarpetBombingIsBoughtOnceFound(t *testing.T) {
	for d := range NumDifficulties {
		w, p := carpetRig(t, d, 3)
		err := w.BuyAbility(p, AbAirstrike)
		if !errors.Is(err, errCarpetLocked) || p.Gold != 1<<20 || p.Abil[AbAirstrike].Lv != 3 {
			t.Fatalf("%s: locked: %v, gold %d, level %d", d, err, p.Gold, p.Abil[AbAirstrike].Lv)
		}
		for _, leak := range []string{"carpet", "bomb", "radio", "tower", "mast", "8000", "4"} {
			if strings.Contains(strings.ToLower(err.Error()), leak) {
				t.Errorf("%q names %q", err, leak)
			}
		}
		w.Carpet = true
		p.Abil[AbAirstrike].Lv = 2
		if err := w.BuyAbility(p, AbAirstrike); err != nil || p.Abil[AbAirstrike].Lv != 3 || p.Gold != 1<<20-d.AbilityCost(AbAirstrike, 2) {
			t.Fatalf("%s: from level 2: %v, level %d, gold %d", d, err, p.Abil[AbAirstrike].Lv, p.Gold)
		}
		p.Gold = d.Price(8000) - 1
		if err := w.BuyAbility(p, AbAirstrike); err == nil {
			t.Fatalf("%s: sold for a coin too few", d)
		}
		p.Gold++
		if err := w.BuyAbility(p, AbAirstrike); err != nil || p.Abil[AbAirstrike].Lv != carpetLv || p.Gold != 0 {
			t.Fatalf("%s: %v, level %d, gold %d", d, err, p.Abil[AbAirstrike].Lv, p.Gold)
		}
		if err := w.BuyAbility(p, AbAirstrike); !errors.Is(err, errMaxed) {
			t.Fatalf("%s: past the top: %v", d, err)
		}
	}
	if DiffNormal.Price(8000) != 8000 {
		t.Errorf("Normal's price %d", DiffNormal.Price(8000))
	}
}

// A map without a mast has nothing to find, and says so: the airstrike ends at level 3.
func TestNoMastNoMystery(t *testing.T) {
	w, p := carpetRig(t, DiffNormal, 3)
	w.Sites[w.mastSite()].Kind = SiteCar
	if err := w.BuyAbility(p, AbAirstrike); !errors.Is(err, errMaxed) {
		t.Fatalf("no mast: %v", err)
	}
	w.findCarpet()
	if w.Carpet {
		t.Fatal("found with no mast")
	}
}

// Only the armory gives carpet bombing: a manual stops at level 3, found or not.
func TestNoManualGivesCarpetBombing(t *testing.T) {
	w, p := carpetRig(t, DiffNormal, 3)
	w.Carpet = true
	p.Abil[AbGrenade].Lv, p.Abil[AbDash].Lv = Abilities[AbGrenade].Max, Abilities[AbDash].Max
	if s, ok := w.giveAbility(p); ok {
		t.Fatalf("given %s", s)
	}
}

// A living survivor within carpetFind of the mast finds it for the whole team, with a note; one
// who is down there, or a living one further off, does not. It lasts, for one who joins later
// too, and a restart starts locked.
func TestTheMastIsFoundByTheLiving(t *testing.T) {
	w, p := carpetRig(t, DiffNormal, 3)
	ben := mustJoin(t, w, "ben")
	m := w.Sites[w.mastSite()]
	at := func(q *Player, d float32) { q.X, q.Y = m.SX+d, m.SY }
	at(ben, 1)
	ben.Alive, ben.HP = false, 0
	w.findCarpet()
	at(p, carpetFind+.1)
	w.findCarpet()
	if w.Carpet {
		t.Fatal("found by the dead or from too far")
	}
	at(p, carpetFind-.1)
	p.MaxHP, p.HP = 1e6, 1e6
	w.Step()
	told := 0
	for _, n := range w.Notes {
		if strings.Contains(n.Text, "carpet bombing can now be bought") {
			told++
		}
	}
	if !w.Carpet || told != 1 {
		t.Fatalf("found %v, told %d times", w.Carpet, told)
	}
	w.Step()
	for _, n := range w.Notes {
		if strings.Contains(n.Text, "carpet") {
			t.Fatal("told twice")
		}
	}
	cy := mustJoin(t, w, "cy")
	a := &w.Structs[w.Armory]
	cy.X, cy.Y = a.CX(), a.CY()+float32(a.H)/2+1
	cy.Gold, cy.Abil[AbAirstrike].Lv = 8000, 3
	if err := w.BuyAbility(cy, AbAirstrike); err != nil {
		t.Fatalf("a late joiner: %v", err)
	}
	if nw := w.Restart(w.Seed); nw.Carpet || nw.Players[0].Abil[AbAirstrike].Lv != 0 {
		t.Fatal("a restart kept it")
	}
}

// The run is six blasts of radius 6 over 30 tiles, centred on the marked point, from the near
// end to the far, the first after 2 seconds and the last 1.5 later, on a 75 second cooldown.
func TestTheCarpetRollsAwayFromTheSurvivor(t *testing.T) {
	w, p := carpetRig(t, DiffNormal, 3)
	w.Carpet, p.Abil[AbAirstrike].Lv = true, carpetLv
	mid := float32(w.W) / 2
	cast := func(px, py, x, y float32) []Effect {
		t.Helper()
		w.Effects, p.Abil[AbAirstrike].Cool = nil, 0
		p.X, p.Y = px, py
		if err := w.Cast(p, AbAirstrike, x, y); err != nil {
			t.Fatal(err)
		}
		return w.Effects
	}
	near := func(a, b float32) bool { return math.Abs(float64(a-b)) < 1e-2 }
	es := cast(mid, mid, mid+12, mid+16)
	if len(es) != carpetBlasts || !near(p.Abil[AbAirstrike].Cool, 75) {
		t.Fatalf("%d blasts, cooldown %v", len(es), p.Abil[AbAirstrike].Cool)
	}
	for i, e := range es {
		d := float32(i)*6 - 15 // tiles past the marked point, 20 from the survivor
		if e.Kind != EffCarpet || e.R != 6 || e.Damage != 850 || e.Owner != int8(p.ID) ||
			!near(e.X, mid+12+.6*d) || !near(e.Y, mid+16+.8*d) || !near(e.Left, 2+.3*float32(i)) || e.X0 != es[0].X || e.Y0 != es[0].Y {
			t.Errorf("blast %d: %+v", i, e)
		}
	}
	// Out of reach: the marked point is pulled in to 40 tiles, as a strike's is.
	if es = cast(mid, mid, mid+90, mid); !near((es[0].X+es[5].X)/2, mid+40) {
		t.Errorf("centred on %v", (es[0].X+es[5].X)/2-mid)
	}
	// Underfoot: along the survivor's aim.
	p.Aim = math.Pi / 2
	if es = cast(mid, mid, mid, mid); !near(es[0].X, mid) || !near(es[0].Y, mid-15) || !near(es[5].Y, mid+15) || p.Aim != math.Pi/2 {
		t.Errorf("underfoot: %v,%v to %v,%v", es[0].X, es[0].Y, es[5].X, es[5].Y)
	}
	// Off the map's edge: lost, the rest where and when they were.
	es = cast(20, mid, 6, mid)
	if len(es) != 4 || !near(es[0].X, 21) || !near(es[3].X, 3) || !near(es[3].Left, 2.9) {
		t.Errorf("at the edge: %+v", es)
	}
	// Late waves scale it as they do a strike.
	w.Wave = 30
	if es = cast(mid, mid, mid+20, mid); !near(es[0].Damage/lateScale(30), 850) {
		t.Errorf("wave 30: %v", es[0].Damage)
	}
}

// Every blast lands, in order, and what it kills is the caster's.
func TestTheCarpetsKillsAreTheCasters(t *testing.T) {
	w, p := carpetRig(t, DiffNormal, 3)
	other := mustJoin(t, w, "ben")
	w.Creeps = w.Creeps[:0]
	w.Carpet, p.Abil[AbAirstrike].Lv = true, carpetLv
	p.MaxHP, p.HP = 1e6, 1e6
	px, py := p.X, p.Y
	if err := w.Cast(p, AbAirstrike, px+20, py); err != nil {
		t.Fatal(err)
	}
	var landed []float32
	kills := p.Kills
	for i := 0; i < 4*TickRate; i++ {
		// A walker under each blast still to come, put down just before it lands.
		for _, e := range w.Effects {
			if e.Kind == EffCarpet && e.Left <= 2*Dt && e.Left > Dt {
				w.SpawnCreep(CWalker, e.X, e.Y)
			}
		}
		w.Step()
		for _, b := range w.Blasts {
			if b.Kind == 4 {
				landed = append(landed, b.X)
			}
		}
	}
	if len(landed) != carpetBlasts {
		t.Fatalf("%d blasts landed", len(landed))
	}
	for i := 1; i < len(landed); i++ {
		if landed[i] <= landed[i-1] {
			t.Fatalf("landed at %v", landed)
		}
	}
	if p.Kills-kills < carpetBlasts || other.Kills != 0 {
		t.Fatalf("%d kills for the caster, %d for the other", p.Kills-kills, other.Kills)
	}
}

// One run does not kill a boss outright, late or not: on the hardest spot of the line, blast
// for blast, a goliath of the wave keeps most of its health.
func TestTheCarpetDoesNotKillABossOutright(t *testing.T) {
	for _, d := range []Difficulty{DiffEasy, DiffNormal, DiffBrutal} {
		w, p := carpetRig(t, d, 3)
		w.Carpet, p.Abil[AbAirstrike].Lv = true, carpetLv
		for _, wave := range []int{20, 30, 50} {
			var worst float32
			most := 0
			for off := float32(0); off <= 6; off += .5 {
				w.Creeps, w.Effects, w.Wave, p.Abil[AbAirstrike].Cool = w.Creeps[:0], nil, wave, 0
				if err := w.Cast(p, AbAirstrike, p.X, p.Y+20); err != nil {
					t.Fatal(err)
				}
				e := w.Effects[2]
				if !w.SpawnCreep(CGoliath, e.X, e.Y+off) {
					t.Fatal("no goliath")
				}
				c := &w.Creeps[0]
				hp, hits := c.HP, 0
				for _, e := range w.Effects {
					before := c.HP
					w.grid.build(w.Creeps)
					w.explode(e.X, e.Y, e.R, e.Damage, e.Owner, 4)
					if c.HP < before {
						hits++
					}
				}
				if share := (hp - max(c.HP, 0)) / hp; share > worst {
					worst, most = share, hits
				}
			}
			t.Logf("%s, wave %d: %d blasts on the worst spot take %.0f%% of a goliath", d, wave, most, worst*100)
			if worst > .75 {
				t.Errorf("%s, wave %d: %.0f%%", d, wave, worst*100)
			}
		}
	}
}
