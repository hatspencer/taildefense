package game

import (
	"math"
	"strings"
)

// The shrine is a team's work: with two or more survivors connected its altar opens only while
// two living ones kneel at it together, and its guards and ambushes are twice as strong. With
// one connected it is a lone survivor's shrine, half of all that. An altar already half
// opened goes by who is connected this tick; the guards change only while none of them has been
// fought (settleShrines).

// AltarHands is how many survivors it takes to open an altar in a team.
const AltarHands = 2

// altarApart is how far to either side of the altar's middle two survivors kneel, so both have
// room.
const altarApart = .75

// connected is how many survivors are in the game, up or down.
func (w *World) connected() int {
	n := 0
	for _, p := range w.Players {
		if p.Connected {
			n++
		}
	}
	return n
}

// teamShrine reports whether the shrine is held against a team: two or more connected, the
// downed among them too, who are to be revived rather than done without.
func (w *World) teamShrine() bool { return w.connected() >= AltarHands }

// Altar is the site index of a shrine whose altar still has its blade, or -1, and whether
// opening it takes two.
func (w *World) Altar() (si int, team bool) {
	for _, i := range w.shrineIdx() {
		if !w.Sites[i].Searched {
			return i, w.teamShrine()
		}
	}
	return -1, false
}

// kneels reports whether p kneels at site s, searching it or waiting to.
func (w *World) kneels(p *Player, s *Site) bool {
	return p.Alive && p.Connected && !p.Aboard && p.Order.Kind == OrderLoot && p.Order.Started &&
		&w.Sites[p.Order.Site] == s && siteReached(s, p.X, p.Y)
}

// kneelers lists who kneels at site s, the first to have knelt first.
func (w *World) kneelers(s *Site) []*Player {
	var ps []*Player
	for _, p := range w.Players {
		if !w.kneels(p, s) {
			continue
		}
		i := len(ps)
		for i > 0 && ps[i-1].Order.knelt > p.Order.knelt {
			i--
		}
		ps = append(ps[:i], append([]*Player{p}, ps[i:]...)...)
	}
	return ps
}

// altarSpot is where p walks to at shrine si: in a team a place of their own before the altar,
// to one side of its middle, then the other, then the middle.
func (w *World) altarSpot(p *Player, si int) (float32, float32) {
	s := &w.Sites[si]
	if !w.teamShrine() {
		return s.SX, s.SY
	}
	ax, ay := -float32(math.Sin(float64(s.Yaw)))*altarApart, float32(math.Cos(float64(s.Yaw)))*altarApart
	for _, side := range [2]float32{-1, 1} {
		x, y := s.SX+ax*side, s.SY+ay*side
		free := true
		for _, o := range w.Players {
			if o != p && o.Alive && o.Connected && o.Order.Kind == OrderLoot && o.Order.Site == si && o.Order.X == x && o.Order.Y == y {
				free = false
			}
		}
		if free {
			return x, y
		}
	}
	return s.SX, s.SY
}

// Lone reports whether p kneels at an altar that takes two, waiting for another hand.
func (p *Player) Lone() bool { return p.lone && p.Alive && p.Order.Kind == OrderLoot }

// unshaken reports whether nothing keeps p, kneeling, from the altar this tick: a hit, a stun.
func (p *Player) unshaken() bool { return p.Hurt <= 0 && !p.Stunned() }

// actAltar is one tick of p kneeling at a team's altar. The search gets on only while another
// kneels there too, and starts over, as any search a hit breaks off does, when one of them is
// hit, falls, leaves or gets up. Alone, p waits and is told once why.
func (w *World) actAltar(p *Player, o *Order) {
	s := &w.Sites[o.Site]
	mates, able := 0, 0
	for _, q := range w.Players {
		if q != p && w.kneels(q, s) {
			mates++
			if q.unshaken() {
				able++
			}
		}
	}
	if mates == 0 {
		p.lone = true
		if !o.told {
			o.told = true
			w.toast(p, 0, "I'm too weak alone... I need another hand")
		}
	}
	if able == 0 || !p.unshaken() {
		p.Search = 0
		return
	}
	p.Search += Dt
	if p.Search < SiteDefs[s.Kind].Search {
		return
	}
	// The blade is for the one who knelt first; everyone kneeling gets up.
	ps := w.kneelers(s)
	s.Hands = uint8(len(ps))
	w.search(ps[0], o.Site)
	for _, q := range ps {
		q.Order.Kind = OrderIdle
		q.Search = 0
	}
}

// openedBy says who opened the altar together, before the note of what lay on it, or "" for one
// who opened it alone.
func openedBy(ps []*Player) string {
	if len(ps) < AltarHands {
		return ""
	}
	var names []string
	for _, p := range ps {
		names = append(names, p.Name)
	}
	last := len(names) - 1
	return strings.Join(names[:last], ", ") + " and " + names[last] + " opened the shrine's altar together  ·  "
}

// settleShrines makes a shrine's guards a team's when a second survivor connects, and a lone
// survivor's again when only one is left. It does so only while every guard put down is still
// asleep and unhurt and nobody has set foot in the court: a fight begun is finished against the
// guards it began with, so leaving or joining in it neither heals nor shrinks them, and what is
// left of them stays so until the shrine's refill.
func (w *World) settleShrines() {
	team := w.teamShrine()
	for _, si := range w.shrineIdx() {
		s := &w.Sites[si]
		if s.team == team || s.Searched || s.Sprung > 0 || s.dealt == 0 || !w.untouched(si) {
			continue
		}
		s.team = team
		if team {
			w.reinforce(si)
		} else {
			w.thin(si)
		}
	}
}

// untouched reports whether every guard put down at site si is there, asleep and unhurt.
func (w *World) untouched(si int) bool {
	n := 0
	for i := range w.Creeps {
		c := &w.Creeps[i]
		if int(c.Home) != si+1 {
			continue
		}
		if !c.Asleep || c.Returning || c.HP < c.MaxHP {
			return false
		}
		n++
	}
	return n == int(w.Sites[si].dealt)
}

// champion reports whether c, a shrine's guard, is its champion: its only heavy.
func (c *Creep) champion() bool { return c.Kind == CMauler || c.Kind == CGoliath }

// reinforce doubles the guards of shrine si: its champion's health, and a second of every other
// one, its like in kind and health, asleep in the court with them.
func (w *World) reinforce(si int) {
	s := &w.Sites[si]
	for i, n := 0, len(w.Creeps); i < n; i++ {
		if int(w.Creeps[i].Home) != si+1 {
			continue
		}
		if c := &w.Creeps[i]; c.champion() {
			c.MaxHP *= AltarHands
			c.HP = c.MaxHP
			continue
		}
		k, hp := w.Creeps[i].Kind, w.Creeps[i].MaxHP
		for try := 0; try < 10; try++ {
			x, y := w.courtPost(s)
			if ok, _ := w.creepFree(x, y); !ok {
				continue
			}
			if w.SpawnCreep(k, x, y) {
				c := &w.Creeps[len(w.Creeps)-1]
				c.HP, c.MaxHP = hp, hp
				c.Home, c.HX, c.HY, c.Asleep = int16(si+1), x, y, true
				c.second = true
				s.dealt++
			}
			break
		}
	}
}

// thin undoes reinforce.
func (w *World) thin(si int) {
	s := &w.Sites[si]
	for i := 0; i < len(w.Creeps); {
		c := &w.Creeps[i]
		if int(c.Home) != si+1 || !c.second {
			if int(c.Home) == si+1 && c.champion() {
				c.MaxHP /= AltarHands
				c.HP = c.MaxHP
			}
			i++
			continue
		}
		w.freed = append(w.freed, c.ID)
		last := len(w.Creeps) - 1
		w.Creeps[i] = w.Creeps[last]
		w.Creeps = w.Creeps[:last]
		s.dealt--
	}
}

// courtPost is a random spot inside the walls of site s.
func (w *World) courtPost(s *Site) (float32, float32) {
	x := float32(s.X) + 1 + w.rng.Float32()*float32(max(int(s.W)-2, 1))
	y := float32(s.Y) + 1 + w.rng.Float32()*float32(max(int(s.H)-2, 1))
	return x, y
}
