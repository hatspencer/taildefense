package game

import "testing"

// steps runs n ticks.
func steps(w *World, n int) {
	for range n {
		w.Step()
	}
}

// toWave1 steps until wave 1 starts, at most limit ticks, and says how many it took, -1 if it
// did not start.
func toWave1(w *World, limit int) int {
	for i := range limit {
		w.Step()
		if w.Wave == 1 {
			return i + 1
		}
	}
	return -1
}

// The opening break has no clock: however long nobody readies, wave 1 does not come. Once
// everyone has, it is 3 s away.
func TestTheOpeningWaitsForEveryoneToReady(t *testing.T) {
	w := NewGame(4, DiffNormal)
	a, _ := w.Join("ann", "ann@x")
	b, _ := w.Join("bo", "bo@x")
	steps(w, 5*60*TickRate)
	if w.Wave != 0 || w.Phase != PhaseBuild || !w.Waiting() {
		t.Fatalf("with nobody ready: wave %d, phase %v, waiting %v", w.Wave, w.Phase, w.Waiting())
	}
	if w.PhaseLeft != w.diff().First {
		t.Errorf("the opening's clock ran: %v left", w.PhaseLeft)
	}
	if got := w.WaitingOn(); got != 1<<a.ID|1<<b.ID {
		t.Errorf("waiting on %b, want both", got)
	}
	w.SetReady(a, true)
	steps(w, 60*TickRate)
	if w.Wave != 0 || w.WaitingOn() != 1<<b.ID {
		t.Fatalf("with one of two ready: wave %d, waiting on %b", w.Wave, w.WaitingOn())
	}
	w.SetReady(b, true)
	if n := toWave1(w, 10*TickRate); n < 3*TickRate || n > 3*TickRate+3 {
		t.Fatalf("all ready: wave 1 after %d ticks, want 3 s (%d)", n, 3*TickRate)
	}
}

// Someone joining while the opening waits must ready too; someone joining in its last 3 s is
// in when they run out.
func TestALateJoinerReadiesToo(t *testing.T) {
	w := NewGame(4, DiffNormal)
	a, _ := w.Join("ann", "ann@x")
	w.SetReady(a, true)
	c, _ := w.Join("cy", "cy@x")
	if n := toWave1(w, 60*TickRate); n >= 0 {
		t.Fatalf("wave 1 came %d ticks after cy joined unready", n)
	}
	w.SetReady(c, true)
	steps(w, TickRate) // a second into the last 3
	if w.Waiting() {
		t.Fatal("still waiting with everyone ready")
	}
	d, _ := w.Join("di", "di@x")
	w.SetReady(a, false)
	if n := toWave1(w, 3*TickRate); n < 0 {
		t.Fatalf("a join and an unready in the last 3 s held wave 1 back: phase %v, %v left", w.Phase, w.PhaseLeft)
	}
	if d.Ready {
		t.Error("the late joiner was readied for them")
	}
}

// The only one not ready leaving lets the rest start; nobody connected starts nothing.
func TestALeaverNoLongerHoldsTheOpening(t *testing.T) {
	w := NewGame(4, DiffNormal)
	a, _ := w.Join("ann", "ann@x")
	b, _ := w.Join("bo", "bo@x")
	w.SetReady(a, true)
	steps(w, 30*TickRate)
	w.Leave(b)
	if n := toWave1(w, 4*TickRate); n < 0 {
		t.Fatal("wave 1 did not come once the one not ready had left")
	}

	w = NewGame(4, DiffNormal)
	a, _ = w.Join("ann", "ann@x")
	w.SetReady(a, true)
	w.Leave(a)
	if n := toWave1(w, 60*TickRate); n >= 0 {
		t.Fatalf("with nobody connected wave 1 came after %d ticks", n)
	}
}

// Bots beside people are never waited for, and a game of bots alone never starts.
func TestBotsNeitherHoldNorStartTheOpening(t *testing.T) {
	w := NewGame(4, DiffNormal)
	a, _ := w.Join("ann", "ann@x")
	bot, _ := w.Join("bot-1", "bot-1@bots")
	bot.Bot = true
	if w.WaitingOn() != 1<<a.ID {
		t.Fatalf("waiting on %b, want ann only", w.WaitingOn())
	}
	w.SetReady(a, true)
	if n := toWave1(w, 4*TickRate); n < 0 {
		t.Fatal("an unready bot held wave 1 back")
	}

	w = NewGame(4, DiffNormal)
	bot, _ = w.Join("bot-1", "bot-1@bots")
	bot.Bot = true
	w.SetReady(bot, true)
	if n := toWave1(w, 60*TickRate); n >= 0 {
		t.Fatalf("a ready bot alone started wave 1 after %d ticks", n)
	}
}

// A restarted game waits again, and later breaks keep their clock.
func TestARestartWaitsAgainAndLaterBreaksDoNot(t *testing.T) {
	w := NewGame(4, DiffNormal)
	a, _ := w.Join("ann", "ann@x")
	w.SetReady(a, true)
	if toWave1(w, 4*TickRate) < 0 {
		t.Fatal("wave 1 did not come")
	}
	w.endWave()
	if w.Phase != PhaseBuild || w.Waiting() || w.WaitingOn() != 0 {
		t.Fatalf("the break after wave 1 waits: phase %v", w.Phase)
	}
	left := w.PhaseLeft
	steps(w, TickRate)
	if w.PhaseLeft >= left {
		t.Errorf("the break after wave 1 has no clock: %v then %v", left, w.PhaseLeft)
	}
	for _, same := range []bool{true, false} {
		seed := w.Seed
		if !same {
			seed++
		}
		nw := w.Restart(seed)
		if !nw.Waiting() || nw.WaitingOn() != 1<<a.ID {
			t.Fatalf("a restart (same map %v) does not wait: waiting on %b", same, nw.WaitingOn())
		}
		if n := toWave1(nw, 60*TickRate); n >= 0 {
			t.Fatalf("a restart (same map %v) started wave 1 after %d ticks with nobody ready", same, n)
		}
	}
}
