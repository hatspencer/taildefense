package game

import (
	"errors"
	"fmt"
	"math"
)

// Flares: bought at the armory, a few at a time, or found now and then in a loot site. One
// dropped burns red at the survivor's feet for flareBurn seconds. It lights flareRadius tiles
// round whatever the hour and the weather, and what it lights the whole team sees (discover;
// the page's copy is in web/src/vision.ts): its smoke and glare stand over weather fog, so
// nothing shortens it. The dead see it too: every wanderer that can walk to it within
// flareDraw comes for it, and wanders on from where it stands when it is out. The waves have
// the generator to go for and the guards sleep on. It blocks nothing and nothing attacks it.
const (
	flareBurn   = 45
	flareRadius = 14
	flareMax    = 3   // carried at once
	flareCost   = 100 // at Normal's prices (Difficulty.FlarePrice)
	flareLoot   = 4   // one in this many small finds of gold is a flare, for one with room for it

	flareDraw = 25 // tiles a wanderer walks to one from, at most
	flareNear = 2  // tiles from it at which a wanderer has arrived and mills about
	flareMost = 16 // burning at once over the whole map
	flareGap  = 18 // ticks before the same survivor's next: a double press drops one
)

// flares is the way to the nearest burning flare from every tile within flareDraw of one, and
// whether it is out of date: one lit or out, or a wall gone up or down.
type flares struct {
	flow  flowField
	on    bool // any burning
	dirty bool
}

// FlareInfo is the flare's numbers, for the client.
func FlareInfo() (burn, radius float32, most uint8) { return flareBurn, flareRadius, flareMax }

// FlarePrice is what the armory asks for a flare on difficulty d.
func (d Difficulty) FlarePrice() int32 { return d.Price(flareCost) }

// BuyFlare sells the player one flare.
func (w *World) BuyFlare(p *Player) error {
	if !w.atArmory(p) {
		return errNotAtArmory
	}
	if p.Flares >= flareMax {
		return fmt.Errorf("you carry %d flares already, as many as fit", flareMax)
	}
	if err := w.pay(p, w.Diff.FlarePrice()); err != nil {
		return err
	}
	p.Flares++
	return nil
}

// DropFlare lights one of the player's flares at their feet.
func (w *World) DropFlare(p *Player) error {
	switch {
	case w.Phase == PhaseOver:
		return errOver
	case p.Aboard:
		return errors.New("you are aboard the Huey")
	case !p.Alive:
		return errors.New("you are down")
	case p.Stunned():
		return errors.New("you can't get at a flare now")
	case w.Tick < p.flareFree:
		return errors.New("you dropped one just now")
	case p.Flares == 0:
		return errors.New("no flares; buy them at the armory")
	case w.burningFlares() >= flareMost:
		return errors.New("enough flares are burning; wait for one to go out")
	}
	p.Flares--
	p.flareFree = w.Tick + flareGap
	// On the eighth of a tile the frames carry, so the page lights the very same ground.
	x, y := float32(math.Round(float64(p.X)*8))/8, float32(math.Round(float64(p.Y)*8))/8
	w.Effects = append(w.Effects, Effect{Kind: EffFlare, X0: x, Y0: y, X: x, Y: y, R: flareRadius,
		Left: flareBurn, Total: flareBurn, Owner: int8(p.ID)})
	w.flares.on, w.flares.dirty = true, true
	return nil
}

// giveFlare is a small find turning out to be a flare, now and then, for one with room for it.
func (w *World) giveFlare(p *Player) (string, bool) {
	if p.Flares >= flareMax || w.rng.IntN(flareLoot) != 0 {
		return "", false
	}
	p.Flares++
	return "a flare", true
}

func (w *World) burningFlares() int {
	n := 0
	for i := range w.Effects {
		if w.Effects[i].Kind == EffFlare {
			n++
		}
	}
	return n
}

// lightFlares marks what the burning flares light: a full disc of open ground whatever the
// weather, and of the room one lies in.
func (w *World) lightFlares() {
	for i := range w.Effects {
		if e := &w.Effects[i]; e.Kind == EffFlare {
			w.lightDisc(e.X, e.Y, e.R, w.roomAt(e.X, e.Y))
		}
	}
}

// stepFlares brings the way to the flares up to date before the creeps walk.
func (w *World) stepFlares() {
	if !w.flares.dirty {
		return
	}
	w.flares.dirty = false
	w.flares.on = w.burningFlares() > 0
	if w.flares.on {
		w.fillFlares()
	}
}

// fillFlares fills the field to the burning flares, no further than flareDraw. A structure is
// a wall in it as solid ground is: a wanderer breaks nothing on its way.
func (w *World) fillFlares() {
	f := &w.flares.flow
	if f.dist == nil {
		f.init(w.W, w.H)
	}
	for i := range f.dist {
		f.dist[i], f.next[i] = unreachable, -1
	}
	f.reset()
	for i := range w.Effects {
		if e := &w.Effects[i]; e.Kind == EffFlare {
			ti := int32(int(e.Y)*w.W + int(e.X))
			if f.dist[ti] != 0 {
				f.dist[ti] = 0
				f.push(0, ti)
			}
		}
	}
	shut := func(i int) bool { return w.Terrain[i].Solid() || w.creepWall(i) >= 0 }
	for f.queued > 0 {
		d, i := f.pop()
		if d > f.dist[i] {
			continue
		}
		x, y := int(i)%w.W, int(i)/w.W
		for _, dv := range dirs8 {
			nx, ny := x+dv[0], y+dv[1]
			if nx < 0 || ny < 0 || nx >= w.W || ny >= w.H {
				continue
			}
			ni := ny*w.W + nx
			nd := d + int32(dv[2])
			if nd > flareDraw*10 || nd >= f.dist[ni] || shut(ni) {
				continue
			}
			// No cutting corners, as in the other fields.
			if dv[0] != 0 && dv[1] != 0 && (shut(y*w.W+nx) || shut(ny*w.W+x)) {
				continue
			}
			f.dist[ni], f.next[ni] = nd, i
			f.push(nd, int32(ni))
		}
	}
}

// flareWay is whether a burning flare draws the creep standing on x, y.
func (w *World) flareWay(x, y float32) bool {
	tx, ty := int(x), int(y)
	return w.flares.on && tx >= 0 && ty >= 0 && tx < w.W && ty < w.H && w.flares.flow.dist[ty*w.W+tx] < unreachable
}
