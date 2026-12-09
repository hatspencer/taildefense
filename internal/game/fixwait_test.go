package game

import (
	"fmt"
	"testing"
)

// fixWorld is a game on difficulty d held in the break, with two survivors rich enough for
// anything.
func fixWorld(t *testing.T, d Difficulty) (w *World, ana, ben *Player) {
	t.Helper()
	w = NewGame(5, d)
	w.PhaseLeft = 1e6
	ana, ben = mustJoin(t, w, "ana"), mustJoin(t, w, "ben")
	ana.Gold, ben.Gold = 1e6, 1e6
	return w, ana, ben
}

// harm takes a bite out of the generator, for Rebuild all to mend.
func harm(w *World) { w.Structs[w.Core].HP = w.Structs[w.Core].MaxHP / 2 }

// After anyone's Rebuild all the whole team waits the difficulty's seconds, to the tick, and
// a press meanwhile says how long.
func TestRebuildAllWaitsForTheTeam(t *testing.T) {
	for d, want := range map[Difficulty]float32{DiffEasy: 30, DiffNormal: 60, DiffHard: 120, DiffBrutal: 180} {
		if Difficulties[d].Fix != want {
			t.Fatalf("%s waits %vs, not %vs", d, Difficulties[d].Fix, want)
		}
		w, ana, ben := fixWorld(t, d)
		if w.FixWait() != 0 {
			t.Fatalf("%s: the game starts waiting %vs", d, w.FixWait())
		}
		harm(w)
		if _, mended, err := w.FixAll(ana); err != nil || mended == 0 {
			t.Fatalf("%s: the first rebuild: mended %d: %v", d, mended, err)
		}
		if w.FixWait() != want {
			t.Fatalf("%s: waits %vs after a rebuild, not %vs", d, w.FixWait(), want)
		}
		harm(w)
		_, _, err := w.FixAll(ben)
		if err == nil || err.Error() != fmt.Sprintf("rebuild all is ready in %ds", int(want)) {
			t.Fatalf("%s: a teammate's rebuild right after: %v", d, err)
		}
		gold := ben.Gold
		for range int(want)*TickRate - 1 {
			w.Step()
		}
		w.Structs[w.Core].HP = w.Structs[w.Core].MaxHP / 2
		if _, _, err := w.FixAll(ben); err == nil || err.Error() != "rebuild all is ready in 1s" || ben.Gold != gold {
			t.Fatalf("%s: a tick short of the wait: %v, gold %d of %d", d, err, ben.Gold, gold)
		}
		w.Step()
		if w.FixWait() != 0 {
			t.Fatalf("%s: still waiting %vs after %vs", d, w.FixWait(), want)
		}
		if _, mended, err := w.FixAll(ben); err != nil || mended == 0 {
			t.Fatalf("%s: once the wait is over: mended %d: %v", d, mended, err)
		}
		if err := w.Check(); err != nil {
			t.Fatal(err)
		}
	}
}

// A press refused or with nothing to do makes nobody wait; one that mends a part and runs out
// of gold for the rest does.
func TestOnlyARebuildStartsTheWait(t *testing.T) {
	w, ana, ben := fixWorld(t, DiffNormal)
	if _, _, err := w.FixAll(ana); err == nil || w.FixWait() != 0 {
		t.Fatalf("nothing to fix: %v, waits %vs", err, w.FixWait())
	}
	harm(w)
	ana.Gold = 0
	if _, _, err := w.FixAll(ana); err == nil || w.FixWait() != 0 {
		t.Fatalf("no gold: %v, waits %vs", err, w.FixWait())
	}
	ben.Alive, ben.HP = false, 0
	if _, _, err := w.FixAll(ben); err == nil || w.FixWait() != 0 {
		t.Fatalf("down: %v, waits %vs", err, w.FixWait())
	}
	w.Phase = PhaseOver
	ana.Gold = 1e6
	if _, _, err := w.FixAll(ana); err == nil || w.FixWait() != 0 {
		t.Fatalf("over: %v, waits %vs", err, w.FixWait())
	}

	// Two damaged, gold for the first only.
	w, ana, _ = fixWorld(t, DiffNormal)
	other := -1
	for i := range w.Structs {
		if i != w.Core && w.Structs[i].Alive && w.Structs[i].Kind == SWall {
			other = i
			break
		}
	}
	harm(w)
	w.Structs[other].HP = w.Structs[other].MaxHP / 2
	first := min(other, w.Core)
	ana.Gold = repairCost(&w.Structs[first])
	if _, mended, err := w.FixAll(ana); err != nil || mended != 1 {
		t.Fatalf("short of gold: mended %d: %v", mended, err)
	}
	if w.FixWait() != Difficulties[DiffNormal].Fix {
		t.Fatalf("a rebuild short of gold waits %vs", w.FixWait())
	}
}

// The wait runs on through a wave's end into the break, and a difficulty changed meanwhile
// leaves it; the next rebuild waits the new difficulty's.
func TestTheWaitRunsThroughAWavesEnd(t *testing.T) {
	w, ana, _ := fixWorld(t, DiffNormal)
	w.Phase, w.Queue, w.QueueHead = PhaseWave, nil, 0
	harm(w)
	if _, _, err := w.FixAll(ana); err != nil {
		t.Fatal(err)
	}
	steps := 0
	for ; w.Phase == PhaseWave && steps < 10*TickRate; steps++ {
		w.Step()
	}
	if w.Phase != PhaseBuild {
		t.Fatalf("the wave did not end: phase %s", w.Phase)
	}
	if want := float32(60*TickRate-steps) / TickRate; w.FixWait() != want {
		t.Fatalf("waits %vs in the break after %d ticks, want %vs", w.FixWait(), steps, want)
	}
	before := w.FixAt
	if err := w.SetDifficulty(ana, DiffEasy); err != nil {
		t.Fatal(err)
	}
	if w.FixAt != before {
		t.Fatal("a change of difficulty moved the wait")
	}
	w.PhaseLeft = 1e6
	for w.FixWait() > 0 {
		w.Step()
	}
	harm(w)
	if _, _, err := w.FixAll(ana); err != nil {
		t.Fatal(err)
	}
	if w.FixWait() != 30 {
		t.Fatalf("on Easy the next waits %vs", w.FixWait())
	}
}

// A new game starts with Rebuild all ready.
func TestARestartClearsTheWait(t *testing.T) {
	w, ana, _ := fixWorld(t, DiffHard)
	harm(w)
	if _, _, err := w.FixAll(ana); err != nil || w.FixWait() == 0 {
		t.Fatalf("%v, waits %vs", err, w.FixWait())
	}
	nw := w.Restart(w.Seed)
	if nw.FixWait() != 0 {
		t.Fatalf("a new game waits %vs", nw.FixWait())
	}
}

// World.Check holds the wait to the longest difficulty's.
func TestCheckHoldsTheWait(t *testing.T) {
	w, _, _ := fixWorld(t, DiffNormal)
	w.FixAt = w.Tick + 180*TickRate
	if err := w.Check(); err != nil {
		t.Fatal(err)
	}
	w.FixAt++
	if w.Check() == nil {
		t.Fatal("a wait past Brutal's passed")
	}
}
