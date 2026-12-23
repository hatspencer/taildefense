package playtest

import (
	"fmt"
	"testing"

	"taildefense/internal/game"
	"taildefense/internal/netplay"
)

// A host's bots beside a person who readies at once hold no break, the long one after wave 5
// included. The other playtests' bots are not Live and no player there is marked a bot, so each
// readies near the break's end of its own accord and none follows a team. Here survivor 0 is
// the person, played by a bot that also presses Ready, and the rest are as the server makes them.
func TestLiveBotsHoldNoBreak(t *testing.T) {
	for n := 2; n <= netplay.MaxBots; n++ {
		t.Run(fmt.Sprintf("%d bots", n), func(t *testing.T) {
			t.Parallel()
			const seed, from, to = 2, 3, 6
			s := New(seed, game.DiffNormal, 1+n)
			s.Hold, s.NoHash = true, true
			w := s.W
			w.Wave, w.PhaseLeft = from, 15
			var bots []*Bot
			for i, p := range w.Players {
				b := NewBot(uint8(i), seed)
				b.Live, p.Bot = i > 0, i > 0
				bots = append(bots, b)
			}
			held := 0
			for i := 0; w.Wave < to; i++ {
				if i > (to-from)*8*60*game.TickRate {
					t.Fatalf("still at wave %d", w.Wave)
				}
				if w.Phase == game.PhaseBuild && !w.Players[0].Ready {
					_ = s.Do(0, netplay.Cmd{Op: netplay.OpReady, A: 1})
				}
				for _, b := range bots {
					b.Act(w, func(c netplay.Cmd) { _ = s.Do(b.ID, c) })
				}
				if err := s.Step(); err != nil {
					t.Fatal(err)
				}
				if w.Phase != game.PhaseBuild || w.PhaseLeft <= 3 {
					held = 0
				} else if held++; held > 2*game.TickRate {
					t.Fatalf("the break after wave %d still has %.0f s left, 2 s after the person was ready", w.Wave, w.PhaseLeft)
				}
			}
		})
	}
}
