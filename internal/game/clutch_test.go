package game

import (
	"strings"
	"testing"
)

// said runs w n ticks and returns every note said on the way.
func said(w *World, n int) []string {
	var out []string
	for range n {
		w.Step()
		for _, nt := range w.Notes {
			out = append(out, nt.Text)
		}
	}
	return out
}

func saidAny(notes []string, sub string) bool {
	for _, n := range notes {
		if strings.Contains(n, sub) {
			return true
		}
	}
	return false
}

// killBy sets down a creep of kind k at x, y already dead by p's hand, for the next tick to reap.
func killBy(t *testing.T, w *World, p *Player, k CreepKind, x, y float32) {
	t.Helper()
	if !w.SpawnCreep(k, x, y) {
		t.Fatal("no room for a creep")
	}
	c := &w.Creeps[len(w.Creeps)-1]
	c.HP, c.LastHit = 0, int8(p.ID)
}

func TestARevivedInTheLastQuarterOfTheWindowIsSaidWithTheSecondsToSpare(t *testing.T) {
	window := Difficulties[DiffNormal].Revive
	for _, tc := range []struct {
		left  float32
		close bool
	}{{.2 * window, true}, {.6 * window, false}} {
		w := newBare(8)
		a, _ := w.Join("ana", "ana@example")
		b, _ := w.Join("bo", "bo@example")
		w.Step()
		w.hurtPlayer(b, 1e6)
		if err := w.OrderRevive(a, int(b.ID)); err != nil {
			t.Fatal(err)
		}
		var notes []string
		set := false
		for i := 0; !b.Alive && i < TickRate*6; i++ {
			if !set && a.Search > 0 {
				a.Search, b.Respawn, set = a.ReviveTime()-2*Dt, tc.left, true
			}
			notes = append(notes, said(w, 1)...)
		}
		if !b.Alive {
			t.Fatal("not revived")
		}
		if got := saidAny(notes, "ana got bo up with"); got != tc.close {
			t.Errorf("with %.1fs of %.0fs left, a close call said %v: %q", tc.left, window, got, notes)
		}
		if !tc.close && !saidAny(notes, "ana got bo back on their feet") {
			t.Errorf("the plain revive note is missing: %q", notes)
		}
	}
}

func TestAWaveHeldOnTheGeneratorsLastTenthIsSaidAndKeptAsTheClosestCall(t *testing.T) {
	for _, tc := range []struct {
		share float32
		close bool
	}{{.06, true}, {.10, true}, {.4, false}, {1, false}} {
		w := newBare(11)
		w.Join("ana", "ana@example")
		w.PhaseLeft = Dt
		w.Step()
		if w.Phase != PhaseWave {
			t.Fatalf("phase %v", w.Phase)
		}
		core := &w.Structs[w.Core]
		full := core.HP
		core.HP = core.MaxHP * tc.share
		w.watchClutch()
		core.HP = full // mended before the end: the lowest is what counts
		w.endWave()
		got := false
		for _, n := range w.Notes {
			if strings.Contains(n.Text, "wave 1 cleared  ·  the generator held at") {
				got = true
			}
		}
		if got != tc.close {
			t.Errorf("held at %.0f%%: close call said %v, %+v", tc.share*100, got, w.Notes)
		}
		pct, wave := w.ClosestCall()
		if tc.share < 1 && (wave != 1 || pct != corePct(tc.share)) {
			t.Errorf("held at %.0f%%: closest call %d%% in wave %d", tc.share*100, pct, wave)
		}
		if tc.share == 1 && wave != 0 {
			t.Errorf("an unhurt generator made a closest call: %d%% in wave %d", pct, wave)
		}
		if err := w.Check(); err != nil {
			t.Error(err)
		}
	}
	// The closest call is the lowest of the game, not the last.
	w := newBare(11)
	w.Closest = Closest{.3, 4}
	w.Wave, w.waveDip = 6, .5
	w.coreHeld()
	if w.Closest != (Closest{.3, 4}) {
		t.Errorf("a higher low replaced the closest call: %+v", w.Closest)
	}
	w.waveDip = .9
	w.coreHeld()
	if w.Closest.Wave != 6 {
		t.Errorf("a lower low did not replace it: %+v", w.Closest)
	}
	if pct, _ := w.ClosestCall(); pct != 10 {
		t.Errorf("down 90%%, it reads %d%%", pct)
	}
}

func TestABossFinishedWithASurvivorInItsReachOnTheirLastLegsIsSaid(t *testing.T) {
	for _, tc := range []struct {
		name  string
		share float32 // ana's health
		far   float32 // tiles from ana the boss dies
		bo    bool    // bo stands beside it, low, while ana is healthy
		close bool
	}{
		{"low beside it", .1, 1.5, false, true},
		{"healthy beside it", .9, 1.5, false, false},
		{"low but far", .1, 12, false, false},
		{"a teammate low beside it", .9, 1.5, true, true},
	} {
		w := newBare(8)
		a, _ := w.Join("ana", "ana@example")
		b, _ := w.Join("bo", "bo@example")
		w.Step()
		a.HP = a.MaxHP * tc.share
		b.X, b.Y = a.X+30, a.Y
		if tc.bo {
			b.X, b.Y, b.HP = a.X+2, a.Y, b.MaxHP*.05
		}
		killBy(t, w, a, CBoss, a.X+tc.far, a.Y)
		notes := said(w, 1)
		if got := saidAny(notes, "ana finished the abomination"); got != tc.close {
			t.Errorf("%s: said %v, %q", tc.name, got, notes)
		}
		if tc.bo && !saidAny(notes, "bo stood in its reach") {
			t.Errorf("%s: the teammate is not named: %q", tc.name, notes)
		}
	}
}

func TestAKillOnTheLastTenthOfHealthIsSaidIfTheSurvivorStillStandsThreeSecondsOn(t *testing.T) {
	setup := func(share float32) (*World, *Player) {
		w := newBare(8)
		a, _ := w.Join("ana", "ana@example")
		w.Step()
		a.HP = a.MaxHP * share
		killBy(t, w, a, CWalker, a.X+4, a.Y)
		return w, a
	}
	w, a := setup(.05)
	early := said(w, TickRate*clutchLive-2)
	if saidAny(early, "fought on") {
		t.Errorf("said before the %ds were up: %q", clutchLive, early)
	}
	if notes := said(w, 4); !saidAny(notes, "ana fought on at ") {
		t.Errorf("not said once %ds were up: %q", clutchLive, notes)
	}
	// Once a wave: another kill as low is not said again.
	w.clutchAt = 0
	a.HP = a.MaxHP * .05
	killBy(t, w, a, CWalker, a.X+4, a.Y)
	if notes := said(w, TickRate*(clutchLive+1)); saidAny(notes, "fought on") {
		t.Errorf("said twice in a wave: %q", notes)
	}

	w, _ = setup(.5)
	if notes := said(w, TickRate*(clutchLive+1)); saidAny(notes, "fought on") {
		t.Errorf("said at half health: %q", notes)
	}

	w, a = setup(.05)
	said(w, TickRate)
	w.hurtPlayer(a, 1e6)
	if notes := said(w, TickRate*clutchLive); saidAny(notes, "fought on") {
		t.Errorf("said of a survivor who went down: %q", notes)
	}
}

func TestCloseCallsAreSaidAtMostOnceInAFewSeconds(t *testing.T) {
	w := newBare(8)
	w.Step()
	if !w.clutch() {
		t.Fatal("the first close call was held back")
	}
	for range TickRate*clutchGap - 1 {
		w.Step()
		if w.clutch() {
			t.Fatalf("a second close call %d ticks after the first", w.Tick)
		}
	}
	w.Step()
	if !w.clutch() {
		t.Errorf("still held back %ds on", clutchGap)
	}
}

func TestARunOfJunkTellsTheSurvivorTheirLuckIsRisingOnce(t *testing.T) {
	w := newBare(8)
	p, _ := w.Join("ana", "ana@example")
	w.Step()
	si := -1
	for i := range w.Sites {
		if s := &w.Sites[i]; s.Kind == SiteHouse && s.Guard == 0 {
			si = i
			break
		}
	}
	if si < 0 {
		t.Fatal("no quiet house")
	}
	streaks, told := 0, 0
	for range 2000 {
		w.Sites[si].Searched = false
		was := p.Dry
		w.Toasts = w.Toasts[:0]
		w.search(p, si)
		if was < dryMost && p.Dry == dryMost {
			streaks++
		}
		for _, ts := range w.Toasts {
			if ts.Text == "your luck is rising" {
				if ts.Player != p.ID {
					t.Fatal("told someone else")
				}
				told++
			}
		}
	}
	if streaks == 0 {
		t.Fatal("2000 searches of a quiet house never ran dry")
	}
	if told != streaks {
		t.Errorf("told %d times over %d dry runs", told, streaks)
	}
}
