package playtest

import (
	"testing"

	"taildefense/internal/game"
	"taildefense/internal/netplay"
)

// Survivors on Hard hang on by a thread, and whenever one is left standing their connection
// drops and comes back two seconds later: no such drop ends the game (Session.Step says so,
// as it does in every game played). Once enough have, nobody drops any more, and the game
// ends as it should, the last one up going down.
func TestTheLastSurvivorUpDropsOut(t *testing.T) {
	t.Parallel()
	const enough = 3
	s := New(3, game.DiffHard, 3)
	s.Hold, s.NoHash = true, true
	w := s.W
	w.Wave = 7 // enough of them, soon enough
	bots := make([]*Bot, len(w.Players))
	for i := range bots {
		bots[i] = NewBot(uint8(i), 3)
	}
	drops, away, back := 0, -1, uint32(0)
	met := 0 // the falls so far when a connection last dropped: one drop a fall
	for i := 0; i < 10*60*game.TickRate && w.Phase != game.PhaseOver; i++ {
		last, up, falls := -1, 0, 0
		for i, p := range w.Players {
			falls += int(p.Tally.Downs)
			if p.Alive && p.Connected {
				last, up = i, up+1
				if w.Phase == game.PhaseWave {
					p.HP = min(p.HP, 5)
				}
			}
		}
		if w.Phase == game.PhaseBuild {
			w.PhaseLeft = min(w.PhaseLeft, 1) // no break to sit through
		}
		if up == 1 && drops < enough {
			w.Players[last].HP = w.Players[last].MaxHP // no real wipe before then
		}
		switch {
		case away >= 0 && w.Tick >= back:
			if err := s.Do(uint8(away), netplay.Cmd{Op: OpAway}); err != nil {
				t.Fatal(err)
			}
			away = -1
		case away < 0 && up == 1 && falls > met && drops < enough:
			_ = s.Do(uint8(last), netplay.Cmd{Op: OpAway})
			drops, away, back, met = drops+1, last, w.Tick+2*game.TickRate, falls
		}
		for _, b := range bots {
			b.Act(w, func(c netplay.Cmd) { _ = s.Do(b.ID, c) })
		}
		if err := s.Step(); err != nil {
			t.Fatalf("after %d drops: %v", drops, err)
		}
	}
	t.Logf("%d drops, over in wave %d after %ds", drops, w.Wave, w.Tick/game.TickRate)
	if drops < enough {
		t.Errorf("the last survivor up dropped out %d times, not %d", drops, enough)
	}
	if w.Phase != game.PhaseOver || !wiped(w) {
		t.Errorf("phase %s: the game did not end by everyone going down", w.Phase)
	}
}
