package game

import (
	"errors"
	"fmt"
	"strings"
)

// A choice of two: a find that rolls a weapon, where the finder lacks two or more of the kinds
// the site could give, lays two different ones out at the same rarity and lets the finder take
// one (PickOffer). The other goes on the ground at their feet, an ordinary weapon lying about
// that a teammate can pick up, so the find serves the team and the choice is a real one: the
// finder never takes back the one they left (Gun.Left). Nobody waits on it: offerTime after the
// find, the first of the two is taken for them.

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
	w.toast(p, 1, "choose one: %s (1) or %s (2)  ·  the other is left for the team", w.offerName(p, c[i]), w.offerName(p, c[j]))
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

// PickOffer takes weapon k of the two p is offered; the other goes on the ground.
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

// takeOffer gives p weapon i of the two offered and lays the other at their feet, and the
// one taken too if it can no longer be given (they bought or picked one up meanwhile). What
// would pass the cap of weapons on the ground is not laid.
func (w *World) takeOffer(p *Player, i int) {
	k, other, lv := p.Offer[i], p.Offer[1-i], p.offerLv
	p.Offer, p.OfferLeft, p.offerLv = [2]WeaponKind{}, 0, 0
	got, ok := w.giveWeapon(p, k, lv)
	left := []WeaponKind{other}
	if !ok {
		left = append(left, k)
	}
	var laid []string
	for _, o := range left {
		if w.layGun(p, o, lv) {
			laid = append(laid, article(Weapons[o].Name))
		}
	}
	switch {
	case ok && len(laid) > 0:
		w.note(1, "%s took %s and left %s for the team", p.Name, got, strings.Join(laid, " and "))
	case ok:
		w.note(1, "%s took %s", p.Name, got)
	case len(laid) > 0:
		w.note(1, "%s left %s for the team", p.Name, strings.Join(laid, " and "))
	}
}

// layGun puts a fresh weapon of kind k on the ground at p's feet, loaded, with levels on one
// track, as left by p from a choice of two: false when the ground holds gunMax already.
func (w *World) layGun(p *Player, k WeaponKind, levels uint8) bool {
	if len(w.Guns) >= gunMax {
		return false
	}
	var lv [NumTracks]uint8
	if levels > 0 {
		lv[w.rng.IntN(int(NumTracks))] = levels
	}
	w.gunSerial++
	w.Guns = append(w.Guns, Gun{ID: w.gunSerial, Kind: k, Lv: lv, Ammo: WeaponStats(k, lv).Mag, X: p.X, Y: p.Y, By: p.ID, Left: p.ID + 1})
	return true
}

// stepFinds runs out every survivor's choice of two and window to push their luck, connected
// or not: a choice nobody makes takes the first weapon, so the game never waits on one.
func (w *World) stepFinds() {
	for _, p := range w.Players {
		if p.OfferLeft > 0 {
			if p.OfferLeft -= Dt; p.OfferLeft <= 0 {
				w.takeOffer(p, 0)
			}
		}
		if p.PushLeft > 0 {
			if p.PushLeft -= Dt; p.PushLeft <= 0 {
				p.PushSite, p.PushLeft = 0, 0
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
