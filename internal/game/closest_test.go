package game

import "testing"

// The generator's lowest in a wave the team held is kept, mended since or not, and the game's
// lowest wins. Nothing of it is said in the notes.
func TestTheClosestWaveIsKept(t *testing.T) {
	w := newBare(11)
	mustJoin(t, w, "ana")
	for i, tc := range []struct {
		share float32
		pct   uint8
		wave  int
	}{{1, 0, 0}, {.4, 40, 2}, {.06, 6, 3}, {.5, 6, 3}} {
		w.startWave()
		core := &w.Structs[w.Core]
		core.HP = core.MaxHP * tc.share
		w.watchCore()
		core.HP = core.MaxHP // mended before the end: the lowest is what counts
		w.watchCore()
		w.Notes = nil
		w.endWave()
		if got := w.Closest.CorePct(); got != tc.pct || w.Closest.Wave != tc.wave {
			t.Errorf("wave %d: closest %d%% in wave %d, want %d%% in %d", i+1, got, w.Closest.Wave, tc.pct, tc.wave)
		}
		if noted(w, "held") > 0 {
			t.Errorf("said while it is played: %v", w.Notes)
		}
	}
}

// A revive in the last quarter of the time left is kept for the field report, the nearest one,
// and the note everyone reads is the plain one.
func TestTheLatestReviveIsKept(t *testing.T) {
	w := newBare(8)
	a, b := mustJoin(t, w, "ana"), mustJoin(t, w, "bo")
	window := w.diff().Revive
	for _, tc := range []struct{ left, want float32 }{{.6 * window, 0}, {.2 * window, .2 * window}, {.1 * window, .1 * window}, {.15 * window, .1 * window}} {
		w.hurtPlayer(b, 1e6, "")
		b.X, b.Y = a.X, a.Y
		b.Respawn = tc.left
		a.Search = a.ReviveTime()
		w.Notes = nil
		if w.actRevive(a, &Order{Kind: OrderRevive, Mate: int(b.ID)}) || !b.Alive {
			t.Fatal("not revived")
		}
		if c := w.Closest; c.Left != tc.want || tc.want > 0 && (c.By != a.ID || c.Of != b.ID) {
			t.Errorf("with %v left: closest %+v, want %v", tc.left, c, tc.want)
		}
		if noted(w, "ana got bo back on their feet") != 1 || len(w.Notes) != 1 {
			t.Errorf("the notes: %v", w.Notes)
		}
	}
}
