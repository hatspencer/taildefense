package game

import (
	"errors"
	"fmt"
	"math"
)

// Pushing your luck: a search done and paid, the searcher may keep at it, a second search of
// the same length on the same site for one more find, rolled luckier (pushLuck) but held to the
// site's guard level as any find is (ceil, its 6% over included). It is loud: every pushEvery
// seconds it is heard pushLoud tiles round as a gunshot is (noiseOf), waking the guards and
// turning the wanderers that hear it, and the chain carries it on. A hit ends it with nothing
// more found; the first find is kept whatever happens. Once a site until it is filled again
// (restock), and only within pushWindow seconds of the search, so it is a choice made there and
// then with the danger in view. It never finds better than pushMost: the jackpots are a first
// search's. The host chooses how often it finds anything at all (SecondLoot). PushOdds are the
// real odds the page shows for it.

const (
	pushWindow = 4  // seconds after a search to push one's luck there
	pushLuck   = 4. // luck added to the push's find: rare or better about half again as likely (push_test.go)
	pushLoud   = 15 // tiles its noise is heard, as a shotgun's shot
	pushEvery  = 1. // seconds between its noises
	pushQuiet  = "the noise woke the guards nearby"
	pushMost   = Rare // the best a push finds, whatever the luck and the guards
)

// PushWindow is pushWindow, for the client.
func PushWindow() float32 { return pushWindow }

// pushable reports whether a site of kind k can be searched again for luck: anything searched
// for a find, not the church's bell, the mast's switch or the fair's generator.
func pushable(k SiteKind) bool {
	return k.Lootable() && k != SiteChurch && k != SiteMast && k != SiteFairGen
}

// openPush gives p the window to push their luck on site si, which they just searched.
func (w *World) openPush(p *Player, si int) {
	s := &w.Sites[si]
	if w.SecondLoot == SecondLootOff || !pushable(s.Kind) || !s.Searched || s.pushed || w.Phase == PhaseOver {
		return
	}
	p.PushSite, p.PushLeft = si+1, pushWindow
}

// CanPush reports whether site si can be pushed by p now, for the bots and the page.
func (w *World) CanPush(p *Player, si int) bool { return w.pushRefusal(p, si) == nil }

// pushRefusal says why p cannot push their luck on site si now, or nil.
func (w *World) pushRefusal(p *Player, si int) error {
	switch {
	case w.Phase == PhaseOver:
		return errOver
	case w.SecondLoot == SecondLootOff:
		return errors.New("a place is searched only once in this game")
	case !p.Alive:
		return errors.New("you are down")
	case si < 0 || si >= len(w.Sites) || p.PushSite != si+1 || p.PushLeft <= 0:
		return errors.New("push your luck right after a search, at the place you searched")
	case w.Sites[si].pushed:
		return errors.New("someone pushed their luck here already")
	case !w.Sites[si].Searched:
		return errors.New("search it first")
	}
	return nil
}

// PushLuck starts p searching site si again, loud and luckier.
func (w *World) PushLuck(p *Player, si int) error {
	if err := w.pushRefusal(p, si); err != nil {
		return err
	}
	s := &w.Sites[si]
	s.pushed = true
	p.PushSite, p.PushLeft = 0, 0
	w.order(p, Order{Kind: OrderLoot, Site: si, X: s.SX, Y: s.SY, Started: true, Push: true})
	p.pushNoise = 0
	return nil
}

// actPush carries out a push for one tick; false when it is over, found or broken off.
func (w *World) actPush(p *Player, o *Order, walk func() bool) bool {
	s := &w.Sites[o.Site]
	if !siteReached(s, p.X, p.Y) {
		if !walk() {
			w.toast(p, 2, "cannot get there to search")
			return false
		}
		return true
	}
	if p.Hurt > 0 {
		if p.Search > 0 {
			w.toast(p, 2, "the hit broke off your push: nothing more found")
			return false
		}
		return true // a hit from before it began: it begins once that is over
	}
	if p.pushNoise -= Dt; p.pushNoise <= 0 {
		p.pushNoise += pushEvery
		w.noiseOf(p, pushLoud*(1-.3*w.wet()), pushQuiet)
	}
	if p.Search += Dt; p.Search < SiteDefs[s.Kind].Search {
		return true
	}
	w.pushFind(p, o.Site)
	return false
}

// pushRoll is what p's push on site s comes to: how good a find, or false for nothing.
func (w *World) pushRoll(p *Player, s *Site) (Rarity, bool) {
	// Always rolls no dice of its own.
	if c := w.SecondLoot.chance(); c < 1 && w.rng.Float64() >= c {
		return Junk, false
	}
	return min(max(w.ceil(s, RollRarity(w.rng.Float64(), w.Luck(p, s)+pushLuck)), SiteDefs[s.Kind].Least), pushMost), true
}

// pushFind is the push's find on site si, if it has one.
func (w *World) pushFind(p *Player, si int) {
	s := &w.Sites[si]
	d := SiteDefs[s.Kind]
	r, ok := w.pushRoll(p, s)
	if !ok {
		// Not "found nothing": the page takes a note with "found" in it for a find's.
		w.note(0, "%s pushed their luck at the %s and came up empty", p.Name, d.lower())
		return
	}
	got := w.grant(p, r, d.Favor)
	br := float32(.5)
	if r >= Rare {
		br = 1
	}
	w.Blasts = append(w.Blasts, Blast{s.SX, s.SY, br, 5})
	level := uint8(0)
	if r >= Good {
		level = 1
	}
	tag := ""
	if rarityNames[r] != "" {
		tag = "  ·  " + rarityNames[r]
	}
	w.note(level, "%s pushed their luck at the %s and found %s%s", p.Name, d.lower(), got, tag)
}

// beingPushed reports whether someone is pushing their luck at site si: a restock or a
// shrine's refill passes it by until they are done, so the push stays the site's one.
func (w *World) beingPushed(si int) bool {
	for _, p := range w.Players {
		if p.Order.Kind == OrderLoot && p.Order.Push && p.Order.Site == si {
			return true
		}
	}
	return false
}

// PushOdds is the chance of each rarity for p's push on site si now: its luck, the site's cap
// with the chance of one step over it, the site's least and pushMost. They add up to how often
// a push finds anything (SecondLoot).
func (w *World) PushOdds(p *Player, si int) [NumRarities]float64 {
	s := &w.Sites[si]
	o := rarityOdds(w.Luck(p, s)+pushLuck, lootCeil[min(int(s.Guard), len(lootCeil)-1)], SiteDefs[s.Kind].Least)
	for r := pushMost + 1; r < NumRarities; r++ {
		o[pushMost] += o[r]
		o[r] = 0
	}
	for r := range o {
		o[r] *= w.SecondLoot.chance()
	}
	return o
}

// rarityOdds is the chance of each rarity a find rolled with luck comes to, held to the cap c
// as ceil does (ceilChance of one step over it) and raised to least.
func rarityOdds(luck float64, c, least Rarity) [NumRarities]float64 {
	f := 1 + .5*max(luck, 0)
	var q [NumRarities]float64
	total := 0.
	for i := range q {
		q[i] = rarityWeight[i] * math.Pow(f, .4*float64(i))
		total += q[i]
	}
	var out [NumRarities]float64
	for i := range q {
		r := Rarity(i)
		p := q[i] / total
		if r > c {
			out[c] += p * (1 - ceilChance)
			out[c+1] += p * ceilChance
			continue
		}
		out[r] += p
	}
	for r := Junk; r < least; r++ {
		out[least] += out[r]
		out[r] = 0
	}
	return out
}

// checkFinds reports a broken invariant of p's choice of two or push, or nil: a choice of two
// different weapons that can be found, its clock within offerTime; a push window on a site
// that can be pushed, within pushWindow; a push under way on a site marked pushed; neither in a
// game with second loot off.
func (w *World) checkFinds(p *Player) error {
	if !finite(p.OfferLeft) || p.OfferLeft < 0 || p.OfferLeft > offerTime {
		return fmt.Errorf("%s has %vs to choose a weapon", p.Name, p.OfferLeft)
	}
	if o := p.Offer; p.Offering() && (o[0] == o[1] || o[0] >= NumWeapons || o[1] >= NumWeapons || !o[0].Sold() || !o[1].Sold()) {
		return fmt.Errorf("%s is offered weapons %d and %d", p.Name, o[0], o[1])
	}
	if !finite(p.PushLeft) || p.PushLeft < 0 || p.PushLeft > pushWindow || (p.PushLeft > 0) != (p.PushSite > 0) || p.PushSite > len(w.Sites) {
		return fmt.Errorf("%s may push site %d for %vs", p.Name, p.PushSite-1, p.PushLeft)
	}
	if w.SecondLoot == SecondLootOff && (p.PushSite > 0 || p.Order.Kind == OrderLoot && p.Order.Push) {
		return fmt.Errorf("%s may push or pushes their luck with second loot off", p.Name)
	}
	if p.PushSite > 0 && !pushable(w.Sites[p.PushSite-1].Kind) {
		return fmt.Errorf("%s may push a %s", p.Name, SiteDefs[w.Sites[p.PushSite-1].Kind].lower())
	}
	if o := &p.Order; o.Kind == OrderLoot && o.Push && (o.Site >= len(w.Sites) || !w.Sites[o.Site].pushed) {
		return fmt.Errorf("%s pushes site %d, not marked pushed", p.Name, o.Site)
	}
	return nil
}
