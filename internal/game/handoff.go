package game

import (
	"errors"
	"fmt"
	"math"
	"strings"
)

// Handing weapons over: a survivor drops a weapon they carry, upgrades and all, and it lies
// where they stood until someone walks up to it and picks it up. It is how a team shares out
// what the armory and the loot gave them: the rifle with five levels of damage goes to the one
// who hangs back, the shotgun to the one at the gate.

const (
	gunMax      = 32  // weapons on the ground at once; past it nobody can drop another
	gunReach    = 1.2 // tiles from a weapon on the ground to pick it up
	gunPickup   = .2  // seconds picking one up takes
	gunDropAway = .9  // tiles ahead of a survivor a weapon lands when they drop it
)

// GunPickupTime is how long picking up a weapon takes, for the client.
func GunPickupTime() float32 { return gunPickup }

// Gun is a weapon on the ground, with whatever upgrades it had in the hands that dropped it.
type Gun struct {
	ID   uint16 // names it in a pickup order; never reused within a game
	Kind WeaponKind
	Lv   [NumTracks]uint8
	Evo  uint8 // its evolution
	// A greatsword's temper and its Worldbreaker go with it.
	Tempered, Breaker bool
	Ammo              int16 // rounds left in the magazine
	X, Y              float32
	By                uint8 // who dropped it
	// Left is 1 + the id of a finder who left it from a choice of two (offer.go): the one they
	// did not take is the team's, never theirs again. 0 for a weapon dropped.
	Left uint8
}

// gunIndex finds a weapon on the ground by id, or -1.
func (w *World) gunIndex(id uint16) int {
	for i := range w.Guns {
		if w.Guns[i].ID == id {
			return i
		}
	}
	return -1
}

// DropWeapon puts weapon k of p's on the ground in front of them, upgrades and all, for
// anyone to pick up. A survivor keeps at least one weapon.
func (w *World) DropWeapon(p *Player, k WeaponKind) error {
	switch {
	case w.Phase == PhaseOver:
		return errOver
	case !p.Alive:
		return errors.New("you are down")
	case k >= NumWeapons || !p.Weapons[k].Owned:
		return errors.New("you do not carry that weapon")
	case len(w.Guns) >= gunMax:
		return errors.New("too many weapons lying about already; pick some up first")
	}
	ws := p.Weapons[k]
	dual := (k.Paired() || k == WKatana) && ws.Dual
	other := NumWeapons
	if dual {
		other = k
	}
	for o := WeaponKind(0); o < NumWeapons && !dual; o++ {
		if o != k && p.Weapons[o].Owned && (other == NumWeapons || Weapons[o].Price > Weapons[other].Price) {
			other = o
		}
	}
	if other == NumWeapons {
		return fmt.Errorf("the %s is the only weapon you have", Weapons[k].Name)
	}
	x, y := p.X, p.Y
	sin, cos := math.Sincos(float64(p.Aim))
	if ax, ay := p.X+float32(cos)*gunDropAway, p.Y+float32(sin)*gunDropAway; CanStand(w, ax, ay) {
		x, y = ax, ay
	}
	w.gunSerial++
	if dual {
		// One of the pair: the half of the rounds in it go with it, the other stays in hand.
		// The second carries nothing of its own: the levels and the evolution are the pair's
		// and stay with the one in hand, so the one on the ground is plain.
		half := max(ws.Ammo, 0) / 2
		if k == WKatana {
			half = ws.Ammo
		}
		w.Guns = append(w.Guns, Gun{ID: w.gunSerial, Kind: k, Ammo: half, X: x, Y: y, By: p.ID})
		p.Weapons[k].Dual = false
		if k.Paired() {
			p.Weapons[k].Ammo = max(ws.Ammo, 0) - half
		}
		w.note(0, "%s dropped one of their %ss", p.Name, strings.ToLower(Weapons[k].Name))
		return nil
	}
	w.Guns = append(w.Guns, Gun{ID: w.gunSerial, Kind: k, Lv: ws.Lv, Evo: ws.Evo, Ammo: max(ws.Ammo, 0), X: x, Y: y, By: p.ID,
		Tempered: k == WGreat && ws.Dual, Breaker: ws.Breaker})
	p.Weapons[k] = WeaponState{}
	if p.Cur == k {
		p.Cur = other
	}
	w.note(0, "%s dropped %s%s", p.Name, article(Weapons[k].Name), levelsNote(ws.Lv))
	return nil
}

// levelsNote says what upgrades a weapon carries, " (damage 3, rate 1)", or nothing.
func levelsNote(lv [NumTracks]uint8) string {
	s := ""
	for t, l := range lv {
		if l == 0 {
			continue
		}
		if s != "" {
			s += ", "
		}
		s += fmt.Sprintf("%s %d", TrackNames[t], l)
	}
	if s == "" {
		return ""
	}
	return " (" + s + ")"
}

// OrderPickup sends the player to pick up a weapon on the ground.
func (w *World) OrderPickup(p *Player, id uint16) error {
	gi := w.gunIndex(id)
	switch {
	case w.Phase == PhaseOver:
		return errOver
	case gi < 0:
		return errors.New("that weapon is gone")
	case w.Guns[gi].Left == p.ID+1:
		return errLeftGun
	case !w.canTake(p, w.Guns[gi].Kind):
		return fmt.Errorf("you already carry a %s", Weapons[w.Guns[gi].Kind].Name)
	}
	g := &w.Guns[gi]
	w.order(p, Order{Kind: OrderPickup, Gun: id, X: g.X, Y: g.Y})
	return nil
}

// actPickup carries out a pickup order for one tick; false when the order is over.
func (w *World) actPickup(p *Player, o *Order, walk func() bool) bool {
	gi := w.gunIndex(o.Gun)
	if gi < 0 {
		w.toast(p, 2, "someone picked that weapon up first")
		return false
	}
	g := &w.Guns[gi]
	if g.Left == p.ID+1 {
		w.toast(p, 2, "%v", errLeftGun)
		return false
	}
	if !w.canTake(p, g.Kind) {
		w.toast(p, 2, "you already carry a %s", Weapons[g.Kind].Name)
		return false
	}
	if dx, dy := g.X-p.X, g.Y-p.Y; dx*dx+dy*dy <= gunReach*gunReach {
		// Like a search, only quicker: a hit starts it over.
		if p.Hurt > 0 {
			p.Search = 0
			return true
		}
		if p.Search += Dt; p.Search >= gunPickup {
			p.Search = 0
			w.pickUp(p, gi)
			return false
		}
		return true
	}
	if !walk() {
		w.toast(p, 2, "cannot get there to pick it up")
		return false
	}
	return true
}

// CanTake reports whether p could pick up a weapon of kind k, for the bots.
func (w *World) CanTake(p *Player, k WeaponKind) bool { return w.canTake(p, k) }

// CanTakeGun reports whether p could pick up weapon gi on the ground: a hand free for its kind,
// and not one they left for the team from a choice of two.
func (w *World) CanTakeGun(p *Player, gi int) bool {
	return w.Guns[gi].Left != p.ID+1 && w.canTake(p, w.Guns[gi].Kind)
}

// errLeftGun refuses a finder the weapon they left from a choice of two.
var errLeftGun = errors.New("you left that one for the team")

// canTake reports whether p has a hand free for a weapon of kind k: one they do not carry,
// a pistol, an SMG or a katana to pair with theirs, or a greatsword to temper theirs with.
func (w *World) canTake(p *Player, k WeaponKind) bool {
	ws := &p.Weapons[k]
	if !w.allows(k) {
		return false
	}
	return !ws.Owned || (k.Paired() || k == WKatana || k == WGreat) && !ws.Dual
}

// pickUp hands weapon gi on the ground to p, upgrades and all. What they hold stays in their
// hands: they switch to it themselves. A pistol or an SMG to one who carries one goes in the
// other hand, the pair as upgraded as theirs.
func (w *World) pickUp(p *Player, gi int) {
	g := w.Guns[gi]
	w.Guns = append(w.Guns[:gi], w.Guns[gi+1:]...)
	if p.Weapons[g.Kind].Owned && g.Kind == WGreat {
		// Two greatswords are not wielded: the second is forged into the first.
		ws := &p.Weapons[WGreat]
		ws.Dual, ws.Breaker = true, ws.Breaker || g.Breaker
		w.note(0, "%s picked up a second greatsword: %s", p.Name, temperedNote)
		return
	}
	if p.Weapons[g.Kind].Owned && g.Kind == WKatana {
		p.Weapons[WKatana].Dual = true
		w.note(0, "%s picked up a second katana: a pair, one in each hand", p.Name)
		return
	}
	if p.Weapons[g.Kind].Owned {
		w.dualGuns(p, g.Kind)
		w.note(0, "%s picked up %s", p.Name, secondNote(g.Kind))
		return
	}
	ws := WeaponState{Owned: true, Lv: g.Lv, Evo: g.Evo, Ammo: g.Ammo, Dual: g.Tempered, Breaker: g.Breaker}
	if ws.Ammo <= 0 {
		ws.Reload = tunedTimer(WeaponStats(g.Kind, g.Lv).Reload * p.ReloadMul())
	}
	p.Weapons[g.Kind] = ws
	whose := "their"
	if g.By != p.ID && int(g.By) < len(w.Players) {
		whose = w.Players[g.By].Name + "'s"
	}
	w.note(0, "%s picked up %s %s%s", p.Name, whose, Weapons[g.Kind].Name, levelsNote(g.Lv))
}
