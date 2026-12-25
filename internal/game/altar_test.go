package game

import (
	"strings"
	"testing"
)

// altarWorld is a bare world at wave with n survivors, its shrine's guards settled, and the
// shrine's index. Its creeps are put down to order: clear leaves the court empty.
func altarWorld(t *testing.T, seed uint64, n int) (*World, int, []*Player) {
	t.Helper()
	w := newBare(seed)
	var ps []*Player
	for i := range n {
		ps = append(ps, mustJoin(t, w, string(rune('a'+i))))
	}
	w.Step()
	return w, w.shrineIdx()[0], ps
}

// guards is how many guards shrine si has, their health together and their champion's.
func guards(w *World, si int) (n int, hp, champ float32) {
	for i := range w.Creeps {
		c := &w.Creeps[i]
		if int(c.Home) != si+1 || c.HP <= 0 {
			continue
		}
		n++
		hp += c.MaxHP
		if c.champion() {
			champ += c.MaxHP
		}
	}
	return
}

// kneel sets p down in the court a few tiles off the altar and sends them to it.
func kneel(t *testing.T, w *World, p *Player, si int) {
	t.Helper()
	s := &w.Sites[si]
	fx, fy := cos32(s.Yaw), sin32(s.Yaw)
	p.X, p.Y = s.SX+fx*3, s.SY+fy*3
	if err := w.OrderLoot(p, si); err != nil {
		t.Fatal(err)
	}
}

// quiet puts everything on the map down and keeps the survivors unhurt, for secs, or until
// done; it returns how many toasts said the altar needs another, by player.
func quiet(t *testing.T, w *World, secs float32, done func() bool) map[uint8]int {
	t.Helper()
	told := map[uint8]int{}
	for i := 0; i < int(secs*TickRate) && !done(); i++ {
		for k := range w.Creeps {
			w.Creeps[k].HP = 0
		}
		for _, p := range w.Players {
			if p.Alive {
				p.HP = p.MaxHP // a blow an ambush gets in before it is put down
			}
		}
		w.Step()
		for _, m := range w.Toasts {
			if strings.Contains(m.Text, "another hand") {
				told[m.Player]++
			}
		}
		if err := w.Check(); err != nil {
			t.Fatal(err)
		}
	}
	return told
}

func never() bool { return false }

// blades is how many legendaries p carries.
func blades(p *Player) int {
	n := 0
	for k := range NumWeapons {
		if k.Legendary() && p.Weapons[k].Owned {
			n++
		}
	}
	return n
}

// Alone with a teammate connected, up or down, the altar never opens: the survivor kneels,
// waits, and is told why once a try.
func TestTheAltarNeverOpensToOneOfATeam(t *testing.T) {
	w, si, ps := altarWorld(t, 1, 2)
	a, b := ps[0], ps[1]
	kneel(t, w, a, si)
	told := quiet(t, w, 20, never)
	if w.Sites[si].Searched || a.Search != 0 || !a.Lone() {
		t.Fatalf("alone: searched %v, %.2fs in, waiting %v", w.Sites[si].Searched, a.Search, a.Lone())
	}
	if told[a.ID] != 1 || told[b.ID] != 0 {
		t.Errorf("told %v", told)
	}
	// Asked again while kneeling, it carries on; got up and back, it is another try.
	if err := w.OrderLoot(a, si); err != nil || !a.Order.Started {
		t.Errorf("asked again: %v, order %+v", err, a.Order)
	}
	w.Stop(a, false)
	if a.Lone() {
		t.Error("still waiting, on their feet")
	}
	b.Alive, b.HP, b.Respawn = false, 0, 1e6
	kneel(t, w, a, si)
	if told := quiet(t, w, 20, never); w.Sites[si].Searched || told[a.ID] != 1 {
		t.Errorf("with the other down: searched %v, told %v", w.Sites[si].Searched, told)
	}
}

// Two open it together: one blade, to who knelt first, whichever of them that is, and a note
// that both opened it. The ambush at the altar comes once.
func TestTwoOpenTheAltarTogether(t *testing.T) {
	for first := range 2 {
		w, si, ps := altarWorld(t, 2, 2)
		a, b := ps[first], ps[1-first]
		s := &w.Sites[si]
		kneel(t, w, a, si)
		quiet(t, w, 3, never)
		if s.Sprung != 2 {
			t.Fatalf("%d ambushes with one kneeling, want the court's and the altar's", s.Sprung)
		}
		kneel(t, w, b, si)
		at := w.Tick
		quiet(t, w, 20, func() bool { return s.Searched })
		if !s.Searched || s.Hands != 2 {
			t.Fatalf("searched %v by %d", s.Searched, s.Hands)
		}
		if took := float32(w.Tick-at) * Dt; took < SiteDefs[SiteShrine].Search {
			t.Errorf("opened %.1fs after the second came", took)
		}
		if blades(a) != 1 || blades(b) != 0 {
			t.Errorf("first knelt %s: they have %d blades, the other %d", a.Name, blades(a), blades(b))
		}
		if s.Sprung != 2 {
			t.Errorf("%d ambushes", s.Sprung)
		}
		if a.Order.Kind != OrderIdle || b.Order.Kind != OrderIdle {
			t.Errorf("still at it: %+v, %+v", a.Order, b.Order)
		}
		said := false
		for _, n := range w.Notes {
			said = said || strings.Contains(n.Text, a.Name+" and "+b.Name+" opened the shrine's altar together") && strings.Contains(n.Text, a.Name+" took what lay on the shrine's altar: ")
		}
		if !said {
			t.Errorf("notes %+v", w.Notes)
		}
		if d := dist(a, b); d < .5 {
			t.Errorf("they knelt %.2f tiles apart", d)
		}
	}
}

func dist(a, b *Player) float32 { return sqrt32((a.X-b.X)*(a.X-b.X) + (a.Y-b.Y)*(a.Y-b.Y)) }

// Going down, getting up, a hit or leaving a team of three mid-search stops it, and it starts
// over when a second kneels again; a team of two that loses one to a disconnect is a lone
// survivor, and the altar opens as it does for one.
func TestAnAltarSearchStopsWithOneAtIt(t *testing.T) {
	stops := map[string]func(w *World, b *Player){
		"down": func(w *World, b *Player) { b.Shield = 0; w.hurtPlayer(b, 1e6, "") },
		"up":   func(w *World, b *Player) { w.Stop(b, false) },
		"hit":  func(w *World, b *Player) { b.Hurt = .25 },
		"left": func(w *World, b *Player) { w.Leave(b) },
	}
	for name, stop := range stops {
		n := 2
		if name == "left" {
			n = 3 // the third keeps it a team
		}
		w, si, ps := altarWorld(t, 3, n)
		a, b := ps[0], ps[1]
		s := &w.Sites[si]
		kneel(t, w, a, si)
		kneel(t, w, b, si)
		quiet(t, w, 10, func() bool { return a.Search > 3 })
		if a.Search <= 3 {
			t.Fatalf("%s: no search under way", name)
		}
		stop(w, b)
		quiet(t, w, .1, never)
		if a.Search != 0 {
			t.Errorf("%s: the search is still %.2fs in", name, a.Search)
		}
		if name == "hit" {
			quiet(t, w, 10, func() bool { return s.Searched })
			if !s.Searched || blades(a) != 1 {
				t.Errorf("hit: searched %v, %d blades", s.Searched, blades(a))
			}
			continue
		}
		quiet(t, w, 10, never)
		if s.Searched {
			t.Errorf("%s: it opened to one", name)
		}
	}

	w, si, ps := altarWorld(t, 3, 2)
	kneel(t, w, ps[0], si)
	kneel(t, w, ps[1], si)
	quiet(t, w, 10, func() bool { return ps[0].Search > 3 })
	w.Leave(ps[1])
	quiet(t, w, 10, func() bool { return w.Sites[si].Searched })
	if s := &w.Sites[si]; !s.Searched || s.Hands != 0 || blades(ps[0]) != 1 {
		t.Errorf("the last one connected: searched %v, hands %d, %d blades", s.Searched, s.Hands, blades(ps[0]))
	}
}

// Three may kneel: all get up when it opens, one blade between them, and one of three getting
// up does not stop the other two.
func TestThreeAtTheAltar(t *testing.T) {
	w, si, ps := altarWorld(t, 4, 3)
	s := &w.Sites[si]
	for _, p := range ps {
		kneel(t, w, p, si)
	}
	quiet(t, w, 10, func() bool { return ps[0].Search > 3 && ps[2].Search > 3 })
	w.Stop(ps[1], false)
	was := ps[0].Search
	quiet(t, w, 1, never)
	if ps[0].Search <= was {
		t.Fatalf("one of three got up and the search went from %.2fs to %.2fs", was, ps[0].Search)
	}
	kneel(t, w, ps[1], si)
	quiet(t, w, 10, func() bool { return s.Searched })
	if !s.Searched || s.Hands != 3 || blades(ps[0])+blades(ps[1])+blades(ps[2]) != 1 {
		t.Errorf("searched %v by %d, blades %d %d %d", s.Searched, s.Hands, blades(ps[0]), blades(ps[1]), blades(ps[2]))
	}
}

// A lone survivor's shrine is what it was before teams: the guards the map was dealt with, and
// an altar that opens to one. A second survivor doubles it, a third adds nothing, and when only
// one is left the first garrison is back.
func TestTheShrinesGuardsAreATeamsWithTwo(t *testing.T) {
	for _, diff := range []Difficulty{DiffNormal, DiffBrutal} {
		w := free(NewGame(5, diff))
		si := w.shrineIdx()[0]
		n0, hp0, champ0 := guards(w, si)
		a := mustJoin(t, w, "a")
		w.Step()
		if n, hp, _ := guards(w, si); n != n0 || hp != hp0 {
			t.Fatalf("%v: with one, %d guards of %.0f, dealt %d of %.0f", diff, n, hp, n0, hp0)
		}
		b, c := mustJoin(t, w, "b"), mustJoin(t, w, "c")
		w.Step()
		n, hp, champ := guards(w, si)
		if n != 2*n0-1 || !near(hp, 2*hp0) || !near(champ, 2*champ0) {
			t.Errorf("%v: with three, %d guards of %.0f, champion %.0f; alone %d of %.0f, champion %.0f", diff, n, hp, champ, n0, hp0, champ0)
		}
		w.Leave(c)
		w.Step()
		if n2, hp2, _ := guards(w, si); n2 != n || hp2 != hp {
			t.Errorf("%v: a third left and the guards changed", diff)
		}
		w.Leave(b)
		w.Step()
		if n, hp, _ := guards(w, si); n != n0 || !near(hp, hp0) {
			t.Errorf("%v: the last one faces %d guards of %.0f, not %d of %.0f", diff, n, hp, n0, hp0)
		}
		kneel(t, w, a, si)
		if told := quiet(t, w, 15, func() bool { return w.Sites[si].Searched }); !w.Sites[si].Searched || len(told) > 0 || blades(a) != 1 {
			t.Errorf("%v: alone, searched %v, told %v, %d blades", diff, w.Sites[si].Searched, told, blades(a))
		}
	}
}

func near(a, b float32) bool { return a > b*.999 && a < b*1.001 }

// Once a guard is awake, hurt or dead, or the court's ambush has sprung, joining and leaving
// change nothing.
func TestAFoughtShrineKeepsItsGuards(t *testing.T) {
	for name, fight := range map[string]func(w *World, si int, c *Creep){
		"awake": func(w *World, si int, c *Creep) { // led off after a survivor
			c.Asleep, c.Hunt, c.HuntLeft = false, 0, 60
			c.X, c.Y = w.Players[0].X+3, w.Players[0].Y
		},
		"hurt":   func(w *World, si int, c *Creep) { c.HP -= 1 },
		"dead":   func(w *World, si int, c *Creep) { c.HP = 0 },
		"sprung": func(w *World, si int, c *Creep) { w.Sites[si].Sprung = 1 },
	} {
		for _, team := range []bool{true, false} {
			w := free(New(6))
			mustJoin(t, w, "a")
			b := mustJoin(t, w, "b")
			if !team {
				w.Leave(b)
			}
			w.Step()
			si := w.shrineIdx()[0]
			for i := range w.Creeps {
				if int(w.Creeps[i].Home) == si+1 {
					fight(w, si, &w.Creeps[i])
					break
				}
			}
			w.Step() // a dead one is gone
			n, hp, _ := guards(w, si)
			if team {
				w.Leave(b)
			} else {
				mustJoin(t, w, "b")
			}
			w.Step()
			if n2, hp2, _ := guards(w, si); n2 != n || hp2 != hp || w.Sites[si].team != team {
				t.Errorf("%s, dealt a team %v: %d guards of %.0f became %d of %.0f", name, team, n, hp, n2, hp2)
			}
			if err := w.Check(); err != nil {
				t.Error(err)
			}
		}
	}
}

// A refilled shrine is a team's again, its champion crowned from wave 20 at a team's health, and
// its altar takes two again.
func TestARefilledShrineIsATeams(t *testing.T) {
	w, si, ps := altarWorld(t, 7, 2)
	s := &w.Sites[si]
	w.Wave, w.LastWave = 9, 0 // endless
	kneel(t, w, ps[0], si)
	kneel(t, w, ps[1], si)
	quiet(t, w, 20, func() bool { return s.Searched })
	quiet(t, w, .2, never)
	if !s.Searched || s.Hands != 2 {
		t.Fatalf("searched %v by %d", s.Searched, s.Hands)
	}
	for _, p := range ps {
		p.X, p.Y = w.standNear(w.CoreX, w.CoreY+4)
	}
	w.Wave = 18
	w.startWave() // 19
	w.Queue, w.QueueHead = nil, 0
	w.WaveTime = -1e6
	w.Step()
	n, hp, champ := guards(w, si)
	if s.Searched || s.Hands != 0 || !s.team || n != 2*(7+3)-1 || !near(champ, 2*w.guardHP(CMauler, 3)) {
		t.Fatalf("refilled: searched %v, hands %d, a team's %v, %d guards of %.0f, champion %.0f", s.Searched, s.Hands, s.team, n, hp, champ)
	}
	w.startWave() // 20
	if _, _, champ := guards(w, si); !near(champ, 2*w.guardHP(CGoliath, 3)) {
		t.Errorf("crowned at %.0f, a team's goliath has %.0f", champ, 2*w.guardHP(CGoliath, 3))
	}
	kneel(t, w, ps[0], si)
	quiet(t, w, 2, never) // a goliath of the ambush may throw them off the altar
	kneel(t, w, ps[0], si)
	quiet(t, w, 10, never)
	if s.Searched || !ps[0].Lone() {
		t.Errorf("the refilled altar: open %v to one, who waits %v", s.Searched, ps[0].Lone())
	}
	kneel(t, w, ps[1], si)
	quiet(t, w, 20, func() bool { return s.Searched })
	if !s.Searched {
		t.Error("the refilled altar did not open to two")
	}
}

// A team's ambush brings twice the creeps a lone survivor's does.
func TestTheShrinesAmbushIsATeams(t *testing.T) {
	var got [2]int
	for i := range got {
		w, si, ps := altarWorld(t, 8, i+1)
		w.Creeps = w.Creeps[:0]
		w.freeIDs, w.freed = w.freeIDs[:0], w.freed[:0]
		for id := range MaxCreeps {
			w.freeIDs = append(w.freeIDs, uint16(id))
		}
		s := &w.Sites[si]
		ps[0].X, ps[0].Y = s.SX+cos32(s.Yaw)*5, s.SY+sin32(s.Yaw)*5
		w.springAmbush(si, ps[0])
		got[i] = len(w.Creeps)
	}
	if got[0] == 0 || got[1] != 2*got[0] {
		t.Errorf("an ambush of %d alone, %d on a team", got[0], got[1])
	}
}
