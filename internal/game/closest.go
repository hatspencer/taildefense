package game

import "math"

// The game's closest calls, kept for the field report and never said while it is played: a team
// that is nearly lost knows it without being told. None of it changes the play.

// Closest is what the field report tells of: the generator's lowest share of its hp in a wave
// the team went on to clear, with that wave (0 until it has been hurt in one), and the revive
// done with the least of the downed survivor's time left (Left 0 for none).
type Closest struct {
	Low    float32
	Wave   int
	By, Of uint8 // who got whom up
	Left   float32
}

// lateRevive is the share of the downed survivor's time under which a revive was a close call.
const lateRevive = .25

// CorePct is the generator's lowest for the field report, in whole percent, rounded up so a
// sliver left is never 0; 0 for none.
func (c Closest) CorePct() uint8 {
	if c.Wave == 0 {
		return 0
	}
	// A float's last bit over a whole percent does not round it up.
	return uint8(min(max(math.Ceil(float64(c.Low)*100-1e-3), 1), 100))
}

// watchCore keeps the generator's lowest this wave, after a tick's blows.
func (w *World) watchCore() {
	if w.Phase != PhaseWave || w.Core < 0 || w.Core >= len(w.Structs) {
		return
	}
	if s := &w.Structs[w.Core]; s.Alive && s.MaxHP > 0 {
		w.waveDip = max(w.waveDip, 1-max(s.HP, 0)/s.MaxHP)
	}
}

// heldWave is a wave cleared: its lowest is kept if it is the game's.
func (w *World) heldWave() {
	if low := 1 - w.waveDip; low < .99 && (w.Closest.Wave == 0 || low < w.Closest.Low) {
		w.Closest.Low, w.Closest.Wave = low, w.Wave
	}
}

// gotUp is p getting m up with left seconds of m's time to spare.
func (w *World) gotUp(p, m *Player, left float32) {
	c := &w.Closest
	if left > 0 && left < lateRevive*w.diff().Revive && (c.Left == 0 || left < c.Left) {
		c.By, c.Of, c.Left = p.ID, m.ID, left
	}
}
