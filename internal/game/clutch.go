package game

import (
	"fmt"
	"math"
)

// Close calls: the moments a team retells after a game, said out loud as they happen, each
// only when it truly was close. None of it changes the play: it reads the world, never the
// dice.

const (
	clutchRevive = .25 // a revive done with under this share of the downed survivor's window left
	clutchCore   = .10 // a wave cleared with the generator at or under this share of its hp at its lowest
	clutchBoss   = .15 // a boss killed with a survivor in its reach under this share of their health
	clutchFight  = .10 // a kill made under this share of health...
	clutchLive   = 3   // ...by a survivor still standing this many seconds later
	clutchGap    = 4   // seconds at least between two close-call notes, so they never flood the log
)

// Closest is the game's closest call: the generator's lowest share of its hp in a wave the
// team went on to clear, and that wave. Wave 0 until it has been hurt in one.
type Closest struct {
	Low  float32
	Wave int
}

// ClosestCall is Closest for the field report: the generator's lowest in whole percent,
// rounded up so a sliver left is never 0, and the wave. 0, 0 for none.
func (w *World) ClosestCall() (pct uint8, wave int) {
	if w.Closest.Wave == 0 {
		return 0, 0
	}
	return corePct(w.Closest.Low), w.Closest.Wave
}

// corePct is a share of the generator's hp in whole percent, 1 to 100; a float's last bit
// over a whole percent does not round it up.
func corePct(f float32) uint8 {
	return uint8(min(max(math.Ceil(float64(f)*100-1e-3), 1), 100))
}

// clutch reports whether a close-call note may be said now, and if so holds the next off for
// clutchGap seconds.
func (w *World) clutch() bool {
	if w.Tick < w.clutchAt {
		return false
	}
	w.clutchAt = w.Tick + clutchGap*TickRate
	return true
}

// watchClutch is the close calls' share of a tick, after the dead are reaped: the generator's
// lowest this wave, and the survivors who fought on at their last legs and are still standing.
func (w *World) watchClutch() {
	if w.Phase == PhaseWave && w.Core >= 0 && w.Core < len(w.Structs) {
		if s := &w.Structs[w.Core]; s.Alive && s.MaxHP > 0 {
			w.waveDip = max(w.waveDip, 1-max(s.HP, 0)/s.MaxHP)
		}
	}
	for _, p := range w.Players {
		if p.fightAt == 0 {
			continue
		}
		if !p.Alive || !p.Connected || p.Aboard {
			p.fightAt = 0
			continue
		}
		if w.Tick >= p.fightAt {
			p.fightAt = 0
			if w.clutch() {
				w.note(1, "%s fought on at %d hp", p.Name, hpLeft(p.fightHP))
			}
		}
	}
}

// hpLeft is health as the page shows it, whole and never 0 for someone standing.
func hpLeft(hp float32) int { return max(int(math.Ceil(float64(hp))), 1) }

// foughtOn is p making a kill: under clutchFight of their health it may be a close call, once a
// wave, said if they are still standing clutchLive seconds on.
func (w *World) foughtOn(p *Player) {
	if !p.Alive || p.HP <= 0 || p.HP >= clutchFight*p.MaxHP || p.fought == w.Wave+1 || p.fightAt != 0 {
		return
	}
	p.fought = w.Wave + 1
	p.fightAt = w.Tick + clutchLive*TickRate
	p.fightHP = p.HP
}

// bossClutch is a boss c finished by p: said when a survivor stood in its reach on their last
// legs, the one lowest on health named.
func (w *World) bossClutch(c *Creep, p *Player) {
	d := &Creeps[c.Kind]
	reach := d.Radius + d.Reach + 1 // its blow, and a step
	var near *Player
	for _, q := range w.Players {
		if !q.Alive || !q.Connected || q.Aboard || q.MaxHP <= 0 || q.HP >= clutchBoss*q.MaxHP {
			continue
		}
		if dx, dy := q.X-c.X, q.Y-c.Y; dx*dx+dy*dy > reach*reach {
			continue
		}
		if near == nil || q.HP/q.MaxHP < near.HP/near.MaxHP {
			near = q
		}
	}
	if near == nil || !w.clutch() {
		return
	}
	if near == p {
		w.note(1, "%s finished the %s on %d hp", p.Name, d.Name, hpLeft(p.HP))
		return
	}
	w.note(1, "%s finished the %s  ·  %s stood in its reach on %d hp", p.Name, d.Name, near.Name, hpLeft(near.HP))
}

// coreHeld is the wave just cleared's close call, for its note ("" when it was not close),
// and keeps the game's closest call.
func (w *World) coreHeld() string {
	low := 1 - w.waveDip
	if low < 1 && corePct(low) < 100 && (w.Closest.Wave == 0 || low < w.Closest.Low) {
		w.Closest = Closest{low, w.Wave}
	}
	if corePct(low) > uint8(clutchCore*100) {
		return ""
	}
	return fmt.Sprintf("  ·  the generator held at %d%%", corePct(low))
}
