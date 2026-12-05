package game

import (
	"strings"
	"testing"
)

// clearWave puts w at the end of wave n, with nothing of it left, and steps once.
func clearWave(w *World, n int) {
	w.Phase, w.Wave, w.WaveTime = PhaseWave, n, 60
	w.Queue, w.QueueHead, w.rushAt = nil, 0, 0
	w.Step()
}

func TestExtendingTheGameClimbsTheLadderToEndless(t *testing.T) {
	w := newBare(11)
	w.LastWave = 15
	a := mustJoin(t, w, "ana")
	for _, want := range []int{20, 30, 40, 0} {
		if err := w.ExtendWaves(a); err != nil {
			t.Fatalf("extending to %d: %v", want, err)
		}
		if w.LastWave != want {
			t.Fatalf("last wave %d, want %d", w.LastWave, want)
		}
	}
	if err := w.ExtendWaves(a); err == nil || w.LastWave != 0 {
		t.Fatalf("an endless game extended: %v, last wave %d", err, w.LastWave)
	}
	if got := NextLastWave(25); got != 30 {
		t.Errorf("past 25 the ladder goes to %d", got)
	}
	if LastWaves[0] != 15 || DefaultLastWave != 30 || New(1).LastWave != 30 {
		t.Errorf("the shortest game %d, the default %d, a new one %d", LastWaves[0], DefaultLastWave, New(1).LastWave)
	}
}

// The shortest game, 15 waves, calls the evac once wave 15 is cleared and not before.
func TestAFifteenWaveGameCallsTheEvacAfterWave15(t *testing.T) {
	w := newBare(13)
	w.LastWave = 15
	mustJoin(t, w, "ana")
	clearWave(w, 14)
	if w.Phase != PhaseBuild || w.Evac.Stage != EvacNone {
		t.Fatalf("phase %s evac %d after wave 14 of 15", w.Phase, w.Evac.Stage)
	}
	clearWave(w, 15)
	if w.Phase != PhaseEvac || w.Evac.Stage != EvacInbound {
		t.Fatalf("phase %s evac %d after wave 15 of 15", w.Phase, w.Evac.Stage)
	}
	if err := w.Check(); err != nil {
		t.Error(err)
	}
}

func TestAnExtendedGameRunsPastItsOldLastWave(t *testing.T) {
	w := newBare(12)
	w.LastWave = 20
	a := mustJoin(t, w, "ana")
	w.Phase, w.Wave = PhaseWave, 20 // the old last wave, still being fought
	if err := w.ExtendWaves(a); err != nil {
		t.Fatal(err)
	}
	said := false
	for _, n := range w.Notes {
		said = said || strings.Contains(n.Text, "ana extended the night") && strings.Contains(n.Text, "after wave 30")
	}
	if !said {
		t.Errorf("nobody was told: %+v", w.Notes)
	}
	clearWave(w, 20)
	if w.Phase != PhaseBuild || w.Evac.Stage != EvacNone {
		t.Fatalf("phase %s evac %d after wave 20 of 30", w.Phase, w.Evac.Stage)
	}
	clearWave(w, 29)
	if w.Phase != PhaseBuild {
		t.Fatalf("phase %s after wave 29 of 30", w.Phase)
	}
	clearWave(w, 30)
	if w.Phase != PhaseEvac || w.Evac.Stage != EvacInbound {
		t.Fatalf("phase %s evac %d after wave 30 of 30", w.Phase, w.Evac.Stage)
	}
}

func TestTheGameCannotBeExtendedOnceTheEvacIsCalled(t *testing.T) {
	w := newBare(13)
	w.LastWave = 20
	a := mustJoin(t, w, "ana")
	clearLastWave(w)
	if err := w.ExtendWaves(a); err == nil || w.LastWave != 20 {
		t.Fatalf("extended with the Huey called: %v, last wave %d", err, w.LastWave)
	}
	w.Phase = PhaseOver
	if err := w.ExtendWaves(a); err == nil || w.LastWave != 20 {
		t.Fatalf("extended a game that is over: %v, last wave %d", err, w.LastWave)
	}
}
