package game

import (
	"errors"
	"fmt"
)

// Searching deeper: a search done and paid, the searcher may tear the same place apart, a second
// search of the same length for what the first one missed. Most of the time there is nothing
// (SecondLoot), and it is never better than deeperMost. It is loud: every deeperEvery seconds it
// is heard deeperLoud tiles round as a gunshot is (noiseOf), waking the guards and turning the
// wanderers that hear it, and the chain carries it on. A hit ends it with nothing more found; the
// first find is kept whatever happens. Once a site until it is filled again (restock), and only
// within deeperWindow seconds of the search, so it is decided there with the danger in view.

const (
	deeperWindow = 4  // seconds after a search to search deeper there
	deeperLoud   = 15 // tiles it is heard, as a shotgun's shot
	deeperEvery  = 1. // seconds between its noises
	deeperWoke   = "the noise woke the guards nearby"
	deeperMost   = Rare // the best it finds, whatever the luck and the guards
)

// DeeperWindow is deeperWindow, for the client.
func DeeperWindow() float32 { return deeperWindow }

// deepable reports whether a site of kind k can be searched deeper: anything searched for a
// find, not the church's bell, the mast's switch, the fair's generator or a shrine's altar.
func deepable(k SiteKind) bool {
	return k.Lootable() && k != SiteChurch && k != SiteMast && k != SiteFairGen && k != SiteShrine
}

// openDeeper gives p the window to search site si deeper, which they just searched.
func (w *World) openDeeper(p *Player, si int) {
	s := &w.Sites[si]
	if w.SecondLoot == SecondLootOff || !deepable(s.Kind) || !s.Searched || s.deepened || w.Phase == PhaseOver {
		return
	}
	p.DeeperSite, p.DeeperLeft = si+1, deeperWindow
}

// CanDeepen reports whether p can search site si deeper now, for the bots.
func (w *World) CanDeepen(p *Player, si int) bool { return w.deeperRefusal(p, si) == nil }

// deeperRefusal says why p cannot search site si deeper now, or nil.
func (w *World) deeperRefusal(p *Player, si int) error {
	switch {
	case w.Phase == PhaseOver:
		return errOver
	case w.SecondLoot == SecondLootOff:
		return errors.New("a place is searched only once in this game")
	case !p.Alive:
		return errors.New("you are down")
	case si < 0 || si >= len(w.Sites) || p.DeeperSite != si+1 || p.DeeperLeft <= 0:
		return errors.New("search deeper right after a search, at the place you searched")
	case w.Sites[si].deepened:
		return errors.New("this place has been torn apart already")
	case !w.Sites[si].Searched:
		return errors.New("search it first")
	}
	return nil
}

// SearchDeeper starts p searching site si again, loudly.
func (w *World) SearchDeeper(p *Player, si int) error {
	if err := w.deeperRefusal(p, si); err != nil {
		return err
	}
	s := &w.Sites[si]
	s.deepened = true
	p.DeeperSite, p.DeeperLeft = 0, 0
	w.order(p, Order{Kind: OrderLoot, Site: si, X: s.SX, Y: s.SY, Started: true, Deeper: true})
	p.deeperNoise = 0
	return nil
}

// actDeeper carries out a deeper search for one tick; false when it is over, found or broken off.
func (w *World) actDeeper(p *Player, o *Order, walk func() bool) bool {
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
			w.toast(p, 2, "the hit broke off your search")
			return false
		}
		return true // a hit from before it began: it begins once that is over
	}
	if p.deeperNoise -= Dt; p.deeperNoise <= 0 {
		p.deeperNoise += deeperEvery
		w.noiseOf(p, deeperLoud*(1-.3*w.wet()), deeperWoke)
	}
	if p.Search += Dt; p.Search < SiteDefs[s.Kind].Search {
		return true
	}
	w.deeperFind(p, o.Site)
	return false
}

// deeperRoll is what p's deeper search of site s comes to: how good a find, or false for nothing.
func (w *World) deeperRoll(p *Player, s *Site) (Rarity, bool) {
	// Always rolls no dice of its own.
	if c := w.SecondLoot.chance(); c < 1 && w.rng.Float64() >= c {
		return Junk, false
	}
	return min(max(w.ceil(s, RollRarity(w.rng.Float64(), w.Luck(p, s))), SiteDefs[s.Kind].Least), deeperMost), true
}

// deeperFind is the deeper search's find on site si, if it has one. Nothing found is the
// searcher's own business, and said to them alone.
func (w *World) deeperFind(p *Player, si int) {
	s := &w.Sites[si]
	d := SiteDefs[s.Kind]
	r, ok := w.deeperRoll(p, s)
	if !ok {
		w.toast(p, 0, "nothing left in the %s", d.lower())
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
	w.note(level, "%s searched deeper and found %s in a %s%s", p.Name, got, d.lower(), tag)
}

// beingDeepened reports whether someone is searching site si deeper: a restock passes it by
// until they are done, so it stays the site's one.
func (w *World) beingDeepened(si int) bool {
	for _, p := range w.Players {
		if p.Order.Kind == OrderLoot && p.Order.Deeper && p.Order.Site == si {
			return true
		}
	}
	return false
}

// checkFinds reports a broken invariant of p's choice of two or deeper search, or nil: a choice
// of two different weapons that can be found, its clock within offerTime; a window on a site
// that can be searched deeper, within deeperWindow; a deeper search under way on a site marked
// so; neither in a game with second loot off.
func (w *World) checkFinds(p *Player) error {
	if !finite(p.OfferLeft) || p.OfferLeft < 0 || p.OfferLeft > offerTime {
		return fmt.Errorf("%s has %vs to choose a weapon", p.Name, p.OfferLeft)
	}
	if o := p.Offer; p.Offering() && (o[0] == o[1] || o[0] >= NumWeapons || o[1] >= NumWeapons || !o[0].Sold() || !o[1].Sold()) {
		return fmt.Errorf("%s is offered weapons %d and %d", p.Name, o[0], o[1])
	}
	if !finite(p.DeeperLeft) || p.DeeperLeft < 0 || p.DeeperLeft > deeperWindow || (p.DeeperLeft > 0) != (p.DeeperSite > 0) || p.DeeperSite > len(w.Sites) {
		return fmt.Errorf("%s may search site %d deeper for %vs", p.Name, p.DeeperSite-1, p.DeeperLeft)
	}
	if w.SecondLoot == SecondLootOff && (p.DeeperSite > 0 || p.Order.Kind == OrderLoot && p.Order.Deeper) {
		return fmt.Errorf("%s may search deeper with second loot off", p.Name)
	}
	if p.DeeperSite > 0 && !deepable(w.Sites[p.DeeperSite-1].Kind) {
		return fmt.Errorf("%s may search a %s deeper", p.Name, SiteDefs[w.Sites[p.DeeperSite-1].Kind].lower())
	}
	if o := &p.Order; o.Kind == OrderLoot && o.Deeper && (o.Site >= len(w.Sites) || !w.Sites[o.Site].deepened) {
		return fmt.Errorf("%s searches site %d deeper, not marked so", p.Name, o.Site)
	}
	return nil
}
