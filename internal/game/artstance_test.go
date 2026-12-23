package game

import (
	"math/rand/v2"
	"testing"
)

// artOf is each weapon art, the weapon it is struck with and the slot that starts it:
// Worldsplitter is the greatsword's ultimate, the rest are F.
var artOf = []struct {
	name string
	k    WeaponKind
	slot int
	art  uint8
}{
	{"Flash Draw", WKatana, AbDash, ArtFlash},
	{"Skyfall", WGreat, AbDash, ArtSkyfall},
	{"Home Run", WCrowbar, AbDash, ArtHomeRun},
	{"Worldsplitter", WGreat, AbUltimate, ArtSplit},
}

// struck is what an art did to the creep in its way.
type struck struct {
	x, y, hp, bleed float32
	sunder          uint8
	stunned         bool
}

// lowest is a die that always lands low.
type lowest struct{}

func (lowest) Uint64() uint64 { return 1 << 32 }

// clean leaves w with no creep, effect or wait of the last art played on it: a map takes long
// to make, so the arts here share one.
func clean(w *World, p *Player) {
	for i := range w.Creeps {
		w.freeIDs = append(w.freeIDs, w.Creeps[i].ID)
	}
	w.Creeps, w.Effects, w.FixAt = w.Creeps[:0], w.Effects[:0], 0
	w.rng = rand.New(lowest{}) // every hit that may crit does
	p.HP, p.ArtCool, p.BuffLeft, p.Ult, p.Aim = p.MaxHP, 0, 0, 1, 0
	p.Abil[AbUltimate].Lv = 1
}

// strike plays art a of a weapon evolved into evo, its tracks full unless evo is 0, from x, y and
// returns what it did to a brute in its way. The survivor takes weapon in hand in the stance.
func strike(t *testing.T, w *World, p *Player, x, y float32, a int, evo uint8, in WeaponKind) struck {
	t.Helper()
	clean(w, p)
	p.X, p.Y = x, y
	for k := range NumWeapons {
		p.Weapons[k] = WeaponState{Owned: true, Ammo: Weapons[k].Mag}
	}
	k := artOf[a].k
	if evo > 0 {
		p.Weapons[k].Evo, p.Weapons[k].Lv = evo, [NumTracks]uint8{MaxLevel, MaxLevel, MaxLevel, MaxLevel}
	}
	p.Cur = k
	if !w.SpawnCreep(CBrute, x+2, y) {
		t.Fatal("no creep")
	}
	c := &w.Creeps[len(w.Creeps)-1]
	c.HP, c.MaxHP = 1e5, 1e5
	if err := w.Cast(p, artOf[a].slot, x+3, y); err != nil || p.Art != artOf[a].art {
		t.Fatalf("%s: %v, art %d", artOf[a].name, err, p.Art)
	}
	w.Step()
	if err := w.Select(p, in); err != nil {
		t.Fatal(err)
	}
	if !run(w, TickRate, func() bool { return p.Art == ArtNone }) {
		t.Fatalf("%s never landed", artOf[a].name)
	}
	c = &w.Creeps[0]
	return struck{c.X, c.Y, c.HP, c.Bleed, uint8(c.Sunder), c.stunned()}
}

// An art is its own weapon's, whatever is taken in hand while it is under way: a launcher in
// hand as Flash Draw's cut came was a cut of 120 damage tripled, not 34.
func TestAnArtStrikesWithItsOwnWeapon(t *testing.T) {
	w := newBare(5)
	w.PhaseLeft = 1e6
	p := mustJoin(t, w, "ana")
	x, y := openLine(t, w, 8)
	for a := range artOf {
		for evo := range uint8(3) {
			want := strike(t, w, p, x, y, a, evo, artOf[a].k)
			if want.hp >= 1e5 {
				t.Fatalf("%s, evolution %d, missed", artOf[a].name, evo)
			}
			for in := range NumWeapons {
				if got := strike(t, w, p, x, y, a, evo, in); got != want {
					t.Errorf("%s, evolution %d, with the %s taken in hand: %+v, want %+v", artOf[a].name, evo, Weapons[in].Name, got, want)
				}
			}
		}
	}
}

// A teammate's Rebuild all can put a wall up in an art's way after it began. The survivor stops
// short of it, on ground they can stand on, and cuts nothing past it.
func TestAWallBuiltInAnArtsWayStopsIt(t *testing.T) {
	w := newBare(5)
	w.PhaseLeft = 1e6
	p, mate := mustJoin(t, w, "ana"), mustJoin(t, w, "bo")
	// Inside the starting walls, south of the generator, where a wall may be built.
	x, y := w.CoreX-4+.5, w.CoreY+6+.5
	for d := range 9 {
		if !CanStand(w, x+float32(d), y) {
			t.Fatalf("no open line in the base: %d", d)
		}
	}
	for a := range artOf {
		for _, wall := range []int{3, 5, 6} {
			clean(w, p)
			p.X, p.Y = x, y
			mate.X, mate.Y, mate.Gold = x, y+4, 1e5
			k := artOf[a].k
			p.Weapons[k] = WeaponState{Owned: true}
			p.Cur = k
			tx := int(x) + wall
			si := w.place(SWall, tx, int(y), int8(mate.ID))
			w.remove(si)
			w.Structs[si].Ghost = true

			if err := w.Cast(p, artOf[a].slot, x+6, y); err != nil {
				t.Fatal(err)
			}
			w.Step()
			if n, _, err := w.FixAll(mate); err != nil || n != 1 {
				t.Fatalf("rebuild all put up %d: %v", n, err)
			}
			var ids [2]uint16
			for i, cx := range []float32{x + 1.5, float32(tx) + 2.5} {
				if !w.SpawnCreep(CBrute, cx, y) {
					t.Fatal("no creep")
				}
				c := &w.Creeps[len(w.Creeps)-1]
				c.HP, c.MaxHP, ids[i] = 1e5, 1e5, c.ID
			}
			for p.Art != ArtNone {
				w.Step()
				if err := w.Check(); err != nil {
					t.Fatalf("%s, wall %d tiles on: %v", artOf[a].name, wall, err)
				}
			}
			w.remove(w.StructAt(tx, int(y)))
			if artOf[a].art != ArtFlash {
				continue
			}
			if gap := float32(tx) - PlayerRadius - p.X; gap < 0 || gap > .3 {
				t.Errorf("Flash Draw stopped %.2f tiles short of a wall %d tiles on", gap, wall)
			}
			for i := range w.Creeps {
				// The base's turrets scratch them both.
				if c := &w.Creeps[i]; c.HP < 1e5-50 != (c.ID == ids[0]) {
					t.Errorf("wall %d tiles on: the creep at %.1f has %.0f hp", wall, c.X-x, c.HP)
				}
			}
		}
	}
}
