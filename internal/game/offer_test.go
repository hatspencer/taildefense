package game

import (
	"slices"
	"strings"
	"testing"
)

// offerWorld is a bare world with two survivors by the generator, the first with only its
// pistol, and a choice of two put in front of it from every gun up to the minigun.
func offerWorld(t *testing.T) (*World, *Player, *Player) {
	t.Helper()
	w := newBare(9)
	a, b := mustJoin(t, w, "ana"), mustJoin(t, w, "bo")
	got, ok := w.weaponFind(a, w.guns(a, Weapons[WMinigun].Price), 2)
	if !ok || !a.Offering() || !strings.Contains(got, "a choice of") {
		t.Fatalf("no choice of two: %q, offering %v", got, a.Offering())
	}
	return w, a, b
}

// A weapon find with two or more kinds to be had lays out two different ones at the same
// levels; the one taken is the finder's, the other lies at their feet for a teammate and never
// for the finder.
func TestAWeaponFindIsAChoiceOfTwo(t *testing.T) {
	w, a, b := offerWorld(t)
	o := a.Offer
	if o[0] == o[1] || a.OfferLevels() != 2 || a.OfferLeft != offerTime {
		t.Fatalf("offered %v at %d levels, %vs to choose", o, a.OfferLevels(), a.OfferLeft)
	}
	for _, k := range o {
		if !slices.Contains([]WeaponKind{WPistol, WShotgun, WSMG, WRifle, WMinigun}, k) || a.Weapons[k].Owned && k != WPistol {
			t.Fatalf("offered %s, not a find", Weapons[k].Name)
		}
	}
	if err := w.PickOffer(a, WLauncher); err == nil {
		t.Fatal("took a weapon that was not offered")
	}
	if err := w.PickOffer(a, o[1]); err != nil {
		t.Fatal(err)
	}
	if a.Offering() || len(w.Guns) != 1 {
		t.Fatalf("after the pick: offering %v, %d on the ground", a.Offering(), len(w.Guns))
	}
	g := w.Guns[0]
	if g.Kind != o[0] || g.Left != a.ID+1 || g.X != a.X || g.Y != a.Y || slices.Max(g.Lv[:]) != 2 {
		t.Fatalf("on the ground: %+v, want the %s at %v,%v", g, Weapons[o[0]].Name, a.X, a.Y)
	}
	if ws := a.Weapons[o[1]]; !ws.Owned || o[1] != WPistol && slices.Max(ws.Lv[:]) != 2 {
		t.Fatalf("the %s taken: %+v", Weapons[o[1]].Name, ws)
	}
	if err := w.PickOffer(a, o[0]); err == nil {
		t.Fatal("picked twice")
	}
	// Not the finder's: the one left is the team's.
	if err := w.OrderPickup(a, g.ID); err == nil || w.CanTakeGun(a, 0) {
		t.Fatalf("the finder could take back the one they left: %v", err)
	}
	if !w.CanTakeGun(b, 0) {
		t.Fatal("the teammate cannot take it")
	}
	if err := w.OrderPickup(b, g.ID); err != nil {
		t.Fatal(err)
	}
	b.X, b.Y = g.X, g.Y
	for i := 0; i < TickRate && len(w.Guns) > 0; i++ {
		w.Step()
	}
	if len(w.Guns) != 0 || !b.Weapons[o[0]].Owned {
		t.Fatalf("the teammate did not get the %s", Weapons[o[0]].Name)
	}
	if err := w.Check(); err != nil {
		t.Fatal(err)
	}
}

// Nobody waits on a choice: offerTime after it, unmade, the first weapon is taken and the
// second left. A hit in the meantime does not call it off.
func TestAChoiceNotMadeTakesTheFirst(t *testing.T) {
	w, a, _ := offerWorld(t)
	o := a.Offer
	for i := 0; i < TickRate*offerTime-2; i++ {
		if i == TickRate {
			w.hurtPlayer(a, 1)
		}
		w.Step()
		if err := w.Check(); err != nil {
			t.Fatal(err)
		}
	}
	if !a.Offering() {
		t.Fatal("the choice ran out early, or a hit called it off")
	}
	for i := 0; i < 4 && a.Offering(); i++ {
		w.Step()
	}
	if a.Offering() || !a.Weapons[o[0]].Owned || len(w.Guns) != 1 || w.Guns[0].Kind != o[1] {
		t.Fatalf("after the time-out: offering %v, %s owned %v, on the ground %+v", a.Offering(), Weapons[o[0]].Name, a.Weapons[o[0]].Owned, w.Guns)
	}
}

// With the ground full, the one not taken is not laid; the one taken is still the finder's.
func TestAChoiceWithTheGroundFullLaysNothing(t *testing.T) {
	w, a, _ := offerWorld(t)
	for len(w.Guns) < gunMax {
		w.gunSerial++
		w.Guns = append(w.Guns, Gun{ID: w.gunSerial, Kind: WShotgun, X: a.X, Y: a.Y})
	}
	k := a.Offer[0]
	if err := w.PickOffer(a, k); err != nil {
		t.Fatal(err)
	}
	if len(w.Guns) != gunMax || !a.Weapons[k].Owned {
		t.Fatalf("%d on the ground, the %s owned %v", len(w.Guns), Weapons[k].Name, a.Weapons[k].Owned)
	}
}

// One kind to be had is no choice: it is handed over as before. A second find while a choice
// waits is handed over too, and never one of the two.
func TestOnlyOneKindIsNoChoice(t *testing.T) {
	w := newBare(9)
	a := mustJoin(t, w, "ana")
	for _, k := range []WeaponKind{WShotgun, WSMG, WRifle} {
		a.Weapons[k] = WeaponState{Owned: true}
	}
	a.Weapons[WPistol].Dual, a.Weapons[WSMG].Dual = true, true
	if c := w.guns(a, Weapons[WMinigun].Price); len(c) != 1 || c[0] != WMinigun {
		t.Fatalf("to be found: %v", c)
	}
	if _, ok := w.weaponFind(a, w.guns(a, Weapons[WMinigun].Price), 2); !ok || a.Offering() || !a.Weapons[WMinigun].Owned {
		t.Fatalf("one kind: offering %v, minigun %v", a.Offering(), a.Weapons[WMinigun].Owned)
	}

	b := mustJoin(t, w, "bo")
	if _, ok := w.weaponFind(b, w.guns(b, Weapons[WMinigun].Price), 0); !ok || !b.Offering() {
		t.Fatal("no choice for bo")
	}
	o := b.Offer
	if c := w.guns(b, Weapons[WMinigun].Price); slices.Contains(c, o[0]) || slices.Contains(c, o[1]) {
		t.Fatalf("the two on offer %v are still to be found: %v", o, c)
	}
	if _, ok := w.weaponFind(b, w.guns(b, Weapons[WMinigun].Price), 0); !ok || b.Offer != o {
		t.Fatalf("a second find changed the choice: %v, was %v", b.Offer, o)
	}
}

// The gas station's counter offers two of the dearer guns, the police cruiser's find and the
// supply crate's rare find two of what they give: every site that finds a weapon goes through
// the choice.
func TestTheSitesThatFindWeaponsOfferAChoice(t *testing.T) {
	var w *World
	st := -1
	for seed := uint64(1); seed < 20 && st < 0; seed++ {
		w = newBare(seed)
		for i := range w.Sites {
			if w.Sites[i].Kind == SiteStation {
				st = i
			}
		}
	}
	if st < 0 {
		t.Fatal("no map with a gas station")
	}
	{
		p := mustJoin(t, w, "ana")
		w.searchStation(p, &w.Sites[st])
		dear := []WeaponKind{WLauncher, WMinigun, WRifle}
		if !p.Offering() || !slices.Contains(dear, p.Offer[0]) || !slices.Contains(dear, p.Offer[1]) {
			t.Fatalf("the station offered %v (offering %v), not two of the dearer half", p.Offer, p.Offering())
		}
	}
	offered := 0
	for i := 0; i < 200; i++ {
		p := mustJoin(t, w, "cy")
		w.grant(p, Good+Rarity(i%2), FavorWeapons)
		if p.Offering() {
			offered++
		}
		w.Leave(p)
		p.Login = "" // a new survivor for the next find
	}
	if offered < 40 {
		t.Fatalf("%d of 200 weapon-leaning finds offered a choice", offered)
	}
}
