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
