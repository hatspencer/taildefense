package playtest

import (
	"fmt"
	"math"
	"sort"
	"strings"

	"taildefense/internal/game"
	"taildefense/internal/netplay"
)

// Bot is the host's bot (netplay.Bot), which the playtests play whole games with.
type Bot = netplay.Bot

// NewBot is a bot for player id.
func NewBot(id uint8, seed uint64) *Bot { return netplay.NewBot(id, seed) }

func d2(ax, ay, bx, by float32) float32 { return (ax-bx)*(ax-bx) + (ay-by)*(ay-by) }

// Result is what a played game came to.
type Result struct {
	Waves  int // waves fully survived
	Ticks  int
	Kills  uint32
	Over   bool     // the game ended: the generator fell, or the evac Huey left
	Out    int      // survivors who got out on the evac Huey
	Hashes []uint64 // the world's hash after every tick, or after the last only (Session.NoHash)
}

// Play runs a game of bots for up to maxWave waves or limit ticks, checking every tick. It
// stops at the first broken check, and fails a wave that will not end within stuck seconds.
func Play(s *Session, bots []*Bot, maxWave, limit int) (Result, error) {
	const stuck = 6 * 60
	var res Result
	waveStart := 0
	for i := 0; i < limit; i++ {
		s.rotate()
		s.swap()
		for _, b := range bots {
			b.Act(s.W, func(c netplay.Cmd) { _ = s.Do(b.ID, c) })
		}
		wasWave := s.W.Phase == game.PhaseWave
		if err := s.Step(); err != nil {
			return res, err
		}
		res.Ticks++
		if !s.NoHash {
			res.Hashes = append(res.Hashes, s.W.Hash())
		}
		w := s.W
		if w.Phase == game.PhaseWave && !wasWave {
			waveStart = i
		}
		if w.Phase == game.PhaseWave && i-waveStart > stuck*game.TickRate {
			return res, s.stuckAt()
		}
		if wasWave && (w.Phase == game.PhaseBuild || w.Phase == game.PhaseEvac) {
			res.Waves = w.Wave
		}
		if w.Phase == game.PhaseOver {
			res.Over = true
			for _, p := range w.Players {
				if p.Aboard {
					res.Out++
				}
			}
			break
		}
		if res.Waves >= maxWave {
			break
		}
	}
	res.Kills = s.W.TotalKills
	if s.NoHash {
		res.Hashes = []uint64{s.W.Hash()}
	}
	return res, nil
}

// StuckError is a wave that would not end, with what is left of it.
type StuckError struct {
	Wave, Queued int
	Left         []string // the wave's creeps still alive, a line per kind and what it is doing
	// Planted is how many of them the kit set down (Kit, heavies) rather than the wave
	// brought: when it is all of them, the stall is the playtest's own making.
	Planted, Alive int
}

func (s *Session) stuckAt() *StuckError {
	w := s.W
	e := &StuckError{Wave: w.Wave, Queued: len(w.Queue) - w.QueueHead}
	type key struct {
		kind              game.CreepKind
		hunt, siege, slow bool
		far               int
		planted           bool
	}
	n := map[key]int{}
	for i := range w.Creeps {
		c := &w.Creeps[i]
		if c.Home != 0 || c.Wander {
			continue
		}
		d := math.Sqrt(float64(d2(c.X, c.Y, w.CoreX, w.CoreY)))
		_, planted := s.planted[c.ID]
		n[key{c.Kind, c.Hunt >= 0, c.Siege >= 0, c.Slow > 0, int(d/10) * 10, planted}]++
		e.Alive++
		if planted {
			e.Planted++
		}
	}
	for k, v := range n {
		by := ""
		if k.planted {
			by = ", set down by the kit"
		}
		e.Left = append(e.Left, fmt.Sprintf("%4d %s %d+ tiles from the generator, hunting %v, sieging %v%s", v, game.Creeps[k.kind].Name, k.far, k.hunt, k.siege, by))
	}
	sort.Strings(e.Left)
	return e
}

func (e *StuckError) Error() string {
	whose := ""
	if e.Alive > 0 && e.Planted == e.Alive && e.Queued == 0 {
		whose = " (every creep left was set down by the kit, not brought by the wave: the playtest's stall, not the game's)"
	}
	return fmt.Sprintf("wave %d did not end in 6 minutes%s, %d still to come, left:\n%s", e.Wave, whose, e.Queued, strings.Join(e.Left, "\n"))
}
