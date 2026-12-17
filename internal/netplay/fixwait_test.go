package netplay

import (
	"testing"

	"taildefense/internal/game"
)

// The team's wait for Rebuild all reaches the client in key frames and deltas alike, and a
// press over the wire meanwhile is refused with how long is left.
func TestRebuildAllsWaitCrossesTheWire(t *testing.T) {
	w := game.NewGame(21, game.DiffHard)
	w.PhaseLeft = 1e6
	ana, _ := w.Join("ana", "ana@example")
	bo, _ := w.Join("bo", "bo@example")
	ana.Gold, bo.Gold = 1e6, 1e6
	var e Encoder
	r := NewReplica(w.W, w.H, w.Terrain, 0, w.Seed)
	if err := r.Apply(e.Key(w, nil)); err != nil {
		t.Fatal(err)
	}
	if r.FixWait != 0 {
		t.Fatalf("the client waits %vs before anyone rebuilt", r.FixWait)
	}
	w.Structs[w.Core].HP = w.Structs[w.Core].MaxHP / 2
	if _, err := Exec(w, ana, Cmd{Op: OpFixAll}); err != nil {
		t.Fatal(err)
	}
	w.Structs[w.Core].HP = w.Structs[w.Core].MaxHP / 2
	if _, err := Exec(w, bo, Cmd{Op: OpFixAll}); err == nil || err.Error() != "rebuild all is ready in 120s" {
		t.Fatalf("a teammate's press right after: %v", err)
	}
	for range 10 * game.TickRate {
		w.Step()
		if err := r.Apply(e.Delta(w, nil)); err != nil {
			t.Fatal(err)
		}
	}
	if want := w.FixWait(); r.FixWait < want || r.FixWait > want+.1 || want != 110 {
		t.Fatalf("the client waits %vs in a delta, the host %vs", r.FixWait, want)
	}
	var fresh Encoder
	r2 := NewReplica(w.W, w.H, w.Terrain, 1, w.Seed)
	if err := r2.Apply(fresh.Key(w, nil)); err != nil {
		t.Fatal(err)
	}
	if r2.FixWait != 110 {
		t.Fatalf("the client waits %vs in a key frame", r2.FixWait)
	}
}

// The generator's repair wait after a hit reaches the client in key frames and deltas alike,
// and a repair of it over the wire meanwhile is refused with how long is left.
func TestTheGeneratorsWaitCrossesTheWire(t *testing.T) {
	w := game.NewGame(21, game.DiffNormal)
	w.PhaseLeft = 1e6
	ana, _ := w.Join("ana", "ana@example")
	ana.Gold = 1e6
	var e Encoder
	r := NewReplica(w.W, w.H, w.Terrain, 0, w.Seed)
	if err := r.Apply(e.Key(w, nil)); err != nil {
		t.Fatal(err)
	}
	if r.CoreWait != 0 {
		t.Fatalf("the client's generator waits %vs before any hit", r.CoreWait)
	}
	w.Structs[w.Core].HP = w.Structs[w.Core].MaxHP / 2
	w.CoreFixAt = w.Tick + game.CoreRepairWait*game.TickRate // as a hit leaves it
	if _, err := Exec(w, ana, Cmd{Op: OpRepair, T: uint16(w.Core)}); err == nil || err.Error() != "the generator is under attack: repair in 5s" {
		t.Fatalf("a repair right after a hit: %v", err)
	}
	for range 2 * game.TickRate {
		w.Step()
		if err := r.Apply(e.Delta(w, nil)); err != nil {
			t.Fatal(err)
		}
	}
	if want := w.CoreFixWait(); r.CoreWait < want || r.CoreWait > want+.1 || want != 3 {
		t.Fatalf("the client's generator waits %vs in a delta, the host's %vs", r.CoreWait, want)
	}
	var fresh Encoder
	r2 := NewReplica(w.W, w.H, w.Terrain, 1, w.Seed)
	if err := r2.Apply(fresh.Key(w, nil)); err != nil {
		t.Fatal(err)
	}
	if r2.CoreWait != 3 {
		t.Fatalf("the client's generator waits %vs in a key frame", r2.CoreWait)
	}
}
