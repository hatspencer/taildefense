package game

import (
	"errors"
	"fmt"
	"strings"
)

// A choice of two: a find that rolls a weapon, where the finder lacks two or more of the kinds
// the site could give, shows two different ones at the same rarity, and there is time to carry
// one of them out (PickOffer). The other is lost, to the finder and to the team: what is taken
// is taken instead of something. Nobody waits on it: offerTime after the find, the first of the
// two is taken for them.

// offerTime is the seconds a finder has to choose before the first weapon is taken for them.
const offerTime = 5

// OfferTime is offerTime, for the client.
func OfferTime() float32 { return offerTime }

// Offering reports whether p has a choice of two weapons waiting.
func (p *Player) Offering() bool { return p.OfferLeft > 0 }

// OfferLevels is the levels on one track of each of the two weapons p is offered.
func (p *Player) OfferLevels() uint8 { return p.offerLv }

// offered reports whether weapon k is one of the two p is choosing between.
func (p *Player) offered(k WeaponKind) bool {
	return p.Offering() && (p.Offer[0] == k || p.Offer[1] == k)
}

// weaponFind is a weapon find for p out of the kinds in c, levels on one track of it: a choice
// of two when there are two or more to choose from and p has no choice waiting already, else
// one of them handed over as before. It says what was found, and false when c is empty.
func (w *World) weaponFind(p *Player, c []WeaponKind, levels uint8) (string, bool) {
	if len(c) == 0 {
		return "", false
	}
	if len(c) < 2 || p.Offering() {
		return w.giveWeapon(p, c[w.rng.IntN(len(c))], levels)
	}
	i := w.rng.IntN(len(c))
	j := w.rng.IntN(len(c) - 1)
	if j >= i {
		j++
	}
	p.Offer, p.OfferLeft, p.offerLv = [2]WeaponKind{c[i], c[j]}, offerTime, levels
	return fmt.Sprintf("a choice of %s or %s", w.offerName(p, c[i]), w.offerName(p, c[j])), true
}

// offerName is what weapon k would be in p's hands: a second pistol or SMG to one who carries
// a single one.
func (w *World) offerName(p *Player, k WeaponKind) string {
	if k.Paired() && p.Weapons[k].Owned && !p.Weapons[k].Dual {
		return "a second " + strings.ToLower(Weapons[k].Name)
	}
	return article(Weapons[k].Name)
}

// PickOffer takes weapon k of the two p is offered; the other is lost.
func (w *World) PickOffer(p *Player, k WeaponKind) error {
	switch {
	case !p.Offering():
		return errors.New("no weapons to choose between")
	case k >= NumWeapons || !p.offered(k):
		return errors.New("that weapon is not one of the two")
	}
	i := 0
	if p.Offer[1] == k {
		i = 1
	}
	w.takeOffer(p, i)
	return nil
}

// takeOffer gives p weapon i of the two offered; the other is lost. If they have come by the
// one they chose meanwhile, bought or picked up, they get the other.
func (w *World) takeOffer(p *Player, i int) {
	k, other, lv := p.Offer[i], p.Offer[1-i], p.offerLv
	p.Offer, p.OfferLeft, p.offerLv = [2]WeaponKind{}, 0, 0
	got, ok := w.giveWeapon(p, k, lv)
	if !ok {
		got, ok = w.giveWeapon(p, other, lv)
	}
	if ok {
		w.toast(p, 1, "you took %s", got)
	}
}

// stepFinds runs out every survivor's choice of two and window to search deeper, connected
// or not: a choice nobody makes takes the first weapon, so the game never waits on one.
func (w *World) stepFinds() {
	for _, p := range w.Players {
		if p.OfferLeft > 0 {
			if p.OfferLeft -= Dt; p.OfferLeft <= 0 {
				w.takeOffer(p, 0)
			}
		}
		if p.DeeperLeft > 0 {
			if p.DeeperLeft -= Dt; p.DeeperLeft <= 0 {
				p.DeeperSite, p.DeeperLeft = 0, 0
			}
		}
	}
}

// WeaponFor is what each weapon is good for, in a line: what the choice of two shows beside
// each name, as docs/playing.md's table of weapons has it.
var WeaponFor = [NumWeapons]string{
	WPistol:   "free, cheap to upgrade",
	WShotgun:  "stopping a crowd up close; weak at range",
	WSMG:      "steady fire from the first round",
	WRifle:    "brutes, bosses, armour, a line of creeps",
	WMinigun:  "the most damage, once spun up",
	WLauncher: "a whole pack at once",
	WCrowbar:  "four creeps a swing",
	WKatana:   "fast cuts that bleed creeps out",
	WGreat:    "slow blows that stun and shove a crowd",
}

// guns lists the kinds p could be found from those Sold and allowed up to most gold: one they
// do not own, or a second pistol or SMG to one who carries a single one, and not one of a
// choice waiting.
func (w *World) guns(p *Player, most int32) []WeaponKind {
	var c []WeaponKind
	for k := WeaponKind(0); k < NumWeapons; k++ {
		if (!p.Weapons[k].Owned || k.Paired() && !p.Weapons[k].Dual) && k.Sold() && w.allows(k) && Weapons[k].Price <= most && !p.offered(k) {
			c = append(c, k)
		}
	}
	return c
}
