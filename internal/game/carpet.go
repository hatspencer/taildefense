package game

import (
	"errors"
	"math"
)

// Carpet bombing: the airstrike's fourth level. The armory sells it to nobody until the team
// has found the radio mast (radio.go): from then on, for the whole game, to every survivor who
// holds level 3, also one who joins later. Before that the armory owns up to nothing but a
// mystery, and only to a survivor at level 3 on a map with a mast to find; on a map without one
// the airstrike simply ends at level 3. Only the armory gives it: a manual found out in the
// wilds stops at level 3 (giveAbility).
//
// Cast, it is a run of carpetBlasts blasts on a line through the marked point, away from the
// survivor, each as hard as a level 3 strike's middle: the first after the airstrike's delay,
// the rest rolling out along the line over carpetRoll seconds.

const (
	carpetLv     = 4  // the airstrike's level that is carpet bombing
	carpetFind   = 12 // tiles from the mast a living survivor finds it at
	carpetBlasts = 6
	carpetLength = 30  // tiles from the first blast's middle to the last's
	carpetRoll   = 1.5 // seconds from the first blast to the last
	carpetNear   = .25 // a point nearer the survivor than this gives no direction: their aim does

	strikeDelay = 2 // seconds from marking a point to the first blast
)

// CarpetName and CarpetDesc are what the armory calls it once it is found.
const (
	CarpetName = "Carpet bombing"
	CarpetDesc = "Six blasts in a line through the marked point, rolling away from you."
)

// CarpetInfo is the run's shape, for the page to draw the line before it is cast.
func CarpetInfo() (level uint8, blasts int, length, near float32) {
	return carpetLv, carpetBlasts, carpetLength, carpetNear
}

// errCarpetLocked is the fourth level asked for before the mast is found: it says there is
// something, and not what, where or for how much.
var errCarpetLocked = errors.New("???: something out in the wilds unlocks it")

// AbilityTop is the highest level of ability slot the armory sells, by whether the team has
// found carpet bombing.
func AbilityTop(slot int, carpet bool) uint8 {
	if slot == AbAirstrike && !carpet {
		return carpetLv - 1
	}
	return Abilities[slot].Max
}

// mastSite is the radio mast's site, or -1 on a map without one.
func (w *World) mastSite() int {
	for i := range w.Sites {
		if w.Sites[i].Kind == SiteMast {
			return i
		}
	}
	return -1
}

// findCarpet unlocks carpet bombing for the team once a living survivor comes near the mast.
func (w *World) findCarpet() {
	if w.Carpet {
		return
	}
	mi := w.mastSite()
	if mi < 0 {
		return
	}
	m := &w.Sites[mi]
	for _, p := range w.Players {
		if dx, dy := p.X-m.SX, p.Y-m.SY; p.Alive && p.Connected && dx*dx+dy*dy <= carpetFind*carpetFind {
			w.Carpet = true
			w.note(1, "%s found the radio tower: carpet bombing can now be bought at the armory, after airstrike level 3", p.Name)
			return
		}
	}
}

// carpet lays p's run along ang through x, y. A blast whose middle is off the map is lost; the
// others keep their place and their time. X0, Y0 of each is the middle of the run's first.
func (w *World) carpet(p *Player, x, y, ang float32) {
	dx, dy := float32(math.Cos(float64(ang))), float32(math.Sin(float64(ang)))
	dmg := strikeDamage(carpetLv-1) * lateScale(w.Wave)
	first := true
	var x0, y0 float32
	for i := range carpetBlasts {
		k := float32(i) / (carpetBlasts - 1)
		bx, by := x+dx*(k-.5)*carpetLength, y+dy*(k-.5)*carpetLength
		if !w.inside(bx, by) {
			continue
		}
		if first {
			first, x0, y0 = false, bx, by
		}
		left := strikeDelay + k*carpetRoll
		w.Effects = append(w.Effects, Effect{Kind: EffCarpet, X0: x0, Y0: y0, X: bx, Y: by, R: Abilities[AbAirstrike].Radius[carpetLv-1],
			Left: left, Total: left, Damage: dmg, Owner: int8(p.ID)})
	}
}

// strikeDamage is the blast of an airstrike of level lv, before the late waves' scale.
func strikeDamage(lv uint8) float32 { return 100 + 250*float32(lv) }

// AbilityName is what ability slot is called at level lv.
func AbilityName(slot int, lv uint8) string {
	if slot == AbAirstrike && lv >= carpetLv {
		return CarpetName
	}
	return Abilities[slot].Name
}

// CarpetMast is where the mast that unlocks carpet bombing stands while it is still to be
// found; ok is false once it is, and on a map without one. The bots go by it.
func (w *World) CarpetMast() (x, y float32, ok bool) {
	if w.Carpet {
		return 0, 0, false
	}
	mi := w.mastSite()
	if mi < 0 {
		return 0, 0, false
	}
	return w.Sites[mi].SX, w.Sites[mi].SY, true
}
