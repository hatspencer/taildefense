package game

import (
	"math"
	"testing"
)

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

// atGate stands p on the base's east gate row, inside the walls past the armory, and returns
// the fence's east edge.
func atGate(t *testing.T, w *World, p *Player) float32 {
	t.Helper()
	cx, cy := w.fenceMid()
	p.X, p.Y = cx+11, cy
	p.Order = Order{}
	p.walk.reset()
	if !CanStand(w, p.X, p.Y) {
		t.Fatalf("cannot stand at %v, %v", p.X, p.Y)
	}
	return cx + OpeningReach
}

// steerFor holds WASD at ang for n ticks, as the page repeats its steer.
func steerFor(w *World, p *Player, ang float32, n int) {
	for i := range n {
		if i%4 == 0 {
			w.Steer(p, ang, true)
		}
		w.Step()
	}
}

// Before wave 1 a survivor walking out stops at the fence, slides along it, and is held there
// through the last 3 s too; once wave 1 begins they walk on.
func TestTheOpeningKeepsSurvivorsAtTheBase(t *testing.T) {
	w := NewGame(4, DiffNormal)
	a, _ := w.Join("ann", "ann@x")
	b, _ := w.Join("bo", "bo@x")
	edge := atGate(t, w, a)
	steerFor(w, a, 0, 5*TickRate)
	if a.X > edge+.01 || a.X < edge-.5 {
		t.Fatalf("walking east while waiting: x %v, the fence at %v", a.X, edge)
	}
	// Along the fence, north-east: it slides north, no further east.
	y0 := a.Y
	steerFor(w, a, -math.Pi/4, TickRate/2)
	if a.X > edge+.01 || a.Y > y0-.5 {
		t.Fatalf("sliding along the fence: %v, %v from %v, %v", a.X, a.Y, edge, y0)
	}
	// A walk ordered far out goes to the fence and stops there.
	w.MoveTo(b, a.X+60, a.Y, false)
	steps(w, 15*TickRate)
	if b.X > edge+.01 || b.Order.Kind != OrderIdle {
		t.Fatalf("a walk ordered out: x %v, order %v", b.X, b.Order.Kind)
	}
	w.SetReady(a, true)
	w.SetReady(b, true)
	steps(w, TickRate)
	if w.Waiting() || !w.Opening() {
		t.Fatal("not in the last 3 s")
	}
	steerFor(w, a, 0, TickRate)
	if a.X > edge+.01 {
		t.Fatalf("out in the last 3 s: x %v, the fence at %v", a.X, edge)
	}
	if toWave1(w, 3*TickRate) < 0 {
		t.Fatal("wave 1 did not come")
	}
	steerFor(w, a, 0, TickRate)
	if a.X < edge+2 {
		t.Fatalf("held in wave 1: x %v, the fence was at %v", a.X, edge)
	}
}

// What else moves a survivor out, a dash, is put back at the fence by the end of the tick.
func TestADashOutIsPutBack(t *testing.T) {
	w := NewGame(4, DiffNormal)
	a, _ := w.Join("ann", "ann@x")
	edge := atGate(t, w, a)
	a.X = edge - 1
	w.dash(a, 0, 6)
	if a.X < edge+1 {
		t.Fatalf("the dash went nowhere: x %v", a.X)
	}
	w.Step()
	if a.X > edge+.01 {
		t.Fatalf("a dash out: x %v, the fence at %v", a.X, edge)
	}
}

// Bots are held as people are, and a restart holds everyone again; a later break does not.
func TestBotsRestartsAndLaterBreaksAtTheFence(t *testing.T) {
	w := NewGame(4, DiffNormal)
	a, _ := w.Join("ann", "ann@x")
	bot, _ := w.Join("bot-1", "bot-1@bots")
	bot.Bot = true
	edge := atGate(t, w, bot)
	steerFor(w, bot, 0, 5*TickRate)
	if bot.X > edge+.01 {
		t.Fatalf("a bot walked out: x %v, the fence at %v", bot.X, edge)
	}
	w.SetReady(a, true)
	if toWave1(w, 4*TickRate) < 0 {
		t.Fatal("wave 1 did not come")
	}
	w.endWave()
	if w.Opening() || w.Phase != PhaseBuild {
		t.Fatalf("the break after wave 1: opening %v, phase %v", w.Opening(), w.Phase)
	}
	edge = atGate(t, w, a)
	steerFor(w, a, 0, 2*TickRate)
	if a.X < edge+2 {
		t.Fatalf("held in the break after wave 1: x %v, the fence at %v", a.X, edge)
	}
	nw := w.Restart(w.Seed)
	na := nw.Players[0]
	edge = atGate(t, nw, na)
	steerFor(nw, na, 0, 5*TickRate)
	if na.X > edge+.01 {
		t.Fatalf("out after a restart: x %v, the fence at %v", na.X, edge)
	}
}

// Nothing is searched before wave 1, even what lies inside the fence; once it begins, it is.
func TestNothingIsLootedBeforeWave1(t *testing.T) {
	w := NewGame(4, DiffNormal)
	a, _ := w.Join("ann", "ann@x")
	cx, cy := w.fenceMid()
	w.Sites = append(w.Sites, Site{Kind: SiteCar, X: int16(cx) - 10, Y: int16(cy) + 6, W: 1, H: 1, SX: cx - 9.5, SY: cy + 6.5})
	si := len(w.Sites) - 1
	if err := w.OrderLoot(a, si); err != errOpening {
		t.Fatalf("a search while waiting: %v", err)
	}
	w.SetReady(a, true)
	steps(w, TickRate)
	if err := w.OrderLoot(a, si); err != errOpening {
		t.Fatalf("a search in the last 3 s: %v", err)
	}
	if toWave1(w, 3*TickRate) < 0 {
		t.Fatal("wave 1 did not come")
	}
	a.X, a.Y = w.Sites[si].SX, w.Sites[si].SY
	if err := w.OrderLoot(a, si); err != nil {
		t.Fatalf("a search in wave 1: %v", err)
	}
	steps(w, 10*TickRate)
	if !w.Sites[si].Searched {
		t.Fatal("the site was not searched in wave 1")
	}
}

// The frame counts the people: connected, and not the host's bots.
func TestPeopleAreTheConnectedNonBots(t *testing.T) {
	w := NewGame(4, DiffNormal)
	a, _ := w.Join("ann", "ann@x")
	b, _ := w.Join("bo", "bo@x")
	bot, _ := w.Join("bot-1", "bot-1@bots")
	bot.Bot = true
	w.Leave(b)
	if got := w.People(); got != 1<<a.ID {
		t.Fatalf("people %b, want ann only", got)
	}
}
