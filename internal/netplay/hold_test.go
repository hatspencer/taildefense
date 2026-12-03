package netplay

import (
	"fmt"
	"slices"
	"testing"
	"time"

	"taildefense/internal/game"
)

// A host nobody is on plays nothing, from the start and once everyone has gone, bots and
// all; it says so once each way, and the gap is not taken for ticks running late.
func TestAHostWithNobodyOnItHolds(t *testing.T) {
	var lines []string
	s, _ := biteServer(t, 0)
	s.cfg.Log = func(f string, a ...any) { lines = append(lines, fmt.Sprintf(f, a...)) }
	s.cfg.Bots = 1
	for range 60 * game.TickRate {
		s.tick()
	}
	if w := s.world; w.Tick != 0 || w.Wave != 0 || w.Phase != game.PhaseBuild {
		t.Fatalf("an empty host played on: tick %d, wave %d, phase %v", w.Tick, w.Wave, w.Phase)
	}

	p := &peer{name: "a", out: make(chan outMsg, 4096), result: make(chan error, 1)}
	p.id.Login = "a"
	s.join(p)
	if err := <-p.result; err != nil {
		t.Fatal(err)
	}
	if len(s.bots) != 1 || !s.world.Players[s.bots[0].ID].Bot {
		t.Fatalf("the bot did not come in as one: %d bots", len(s.bots))
	}
	s.world.SetReady(s.world.Players[p.player.ID], true)
	for i := 0; i < 10*game.TickRate && s.world.Phase != game.PhaseWave; i++ {
		s.tick()
	}
	if s.world.Wave != 1 {
		t.Fatalf("the one person ready did not start wave 1 with a bot beside them: phase %v", s.world.Phase)
	}
	if slices.Contains(lines, "the game carries on") {
		t.Errorf("the first join was told as carrying on: %q", lines)
	}

	s.leave(p)
	w := s.world
	tick, creeps, bot := w.Tick, len(w.Creeps), *w.Players[s.bots[0].ID]
	for range 30 * game.TickRate {
		s.tick()
	}
	if w.Tick != tick || len(w.Creeps) != creeps || w.Players[s.bots[0].ID].X != bot.X || w.Players[s.bots[0].ID].Y != bot.Y {
		t.Fatalf("with everyone gone the game went on: tick %d to %d, %d creeps to %d", tick, w.Tick, creeps, len(w.Creeps))
	}
	if !s.lastTick.IsZero() {
		t.Error("the held time would count as a tick gap")
	}

	back := &peer{name: "a", out: make(chan outMsg, 4096), result: make(chan error, 1)}
	back.id.Login = "a"
	s.join(back)
	if err := <-back.result; err != nil {
		t.Fatal(err)
	}
	s.tick()
	if w.Tick != tick+1 {
		t.Fatalf("the game did not carry on when someone came back: tick %d, was %d", w.Tick, tick)
	}
	s.tick()
	if q, _ := s.tickGap.Quantiles(time.Now(), 1); q[0] > 1000 {
		t.Errorf("the hold was taken for a tick %v ms late", q[0])
	}
	want := []string{"nobody is connected: the game holds", "the game carries on"}
	var got []string
	for _, l := range lines {
		if slices.Contains(want, l) {
			got = append(got, l)
		}
	}
	if !slices.Equal(got, want) {
		t.Errorf("logged %q, want %q once each", got, want)
	}
}
