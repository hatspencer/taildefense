package game

import "testing"

// newRadio is newBare for a radio evac game on difficulty d, its last wave 20.
func newRadio(t *testing.T, seed uint64, d Difficulty) *World {
	t.Helper()
	w := free(NewGameEvac(seed, d, EvacModeRadio))
	for _, c := range w.Creeps {
		w.freeIDs = append(w.freeIDs, c.ID)
	}
	w.Creeps = w.Creeps[:0]
	w.countGuards()
	w.LastWave = 20
	if !w.RadioEvac() {
		t.Fatalf("seed %d: no radio evac (mast %d)", seed, w.radioMast)
	}
	return w
}

// siteOf is the index of the first site of kind k, -1 for none.
func siteOf(w *World, k SiteKind) int {
	for i := range w.Sites {
		if w.Sites[i].Kind == k {
			return i
		}
	}
	return -1
}

// throwMast puts p by the mast and has them throw its switch, stepping until it is thrown.
func throwMast(t *testing.T, w *World, p *Player) {
	t.Helper()
	mi := siteOf(w, SiteMast)
	m := &w.Sites[mi]
	p.X, p.Y = w.besideMast(m)
	p.MaxHP, p.HP = 1e6, 1e6
	if err := w.OrderLoot(p, mi); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < TickRate*int(SiteDefs[SiteMast].Search+3) && !m.Searched; i++ {
		w.Touch(p)
		w.Step()
	}
	if !m.Searched {
		t.Fatal("the mast's switch wasn't thrown")
	}
}

// A pad game is dealt and played as it always was: NewGame is the pad's.
func TestAPadGameIsDealtAsBefore(t *testing.T) {
	a, b := NewGame(5, DiffNormal), NewGameEvac(5, DiffNormal, EvacModePad)
	if a.PadX != b.PadX || a.PadY != b.PadY || a.Hash() != b.Hash() || len(a.Sites) != len(b.Sites) {
		t.Fatalf("pad %v,%v and %v,%v, %d and %d sites", a.PadX, a.PadY, b.PadX, b.PadY, len(a.Sites), len(b.Sites))
	}
	if a.RadioEvac() || a.Times != (EvacTimes{}) {
		t.Errorf("a pad game with a radio evac: %+v", a.Times)
	}
	if c, i, wt := a.EvacClock(); c != 0 || i != evacInbound || wt != evacWait {
		t.Errorf("a pad game's clock %v %v %v", c, i, wt)
	}
}

// A radio game's helipad is the military base's, far from the generator, and its clock is the
// map's walks scaled: a shorter deadline and a shorter wait the harder the game.
func TestARadioGamesPadIsTheBasesAndItsClockTheWalk(t *testing.T) {
	for _, seed := range []uint64{1, 5, 9} {
		w := NewGameEvac(seed, DiffNormal, EvacModeRadio)
		bi := siteOf(w, SiteBase)
		if bi < 0 || !w.RadioEvac() {
			t.Fatalf("seed %d: base %d, radio %v", seed, bi, w.RadioEvac())
		}
		if x, y := basePad(&w.Sites[bi]); x != w.PadX || y != w.PadY {
			t.Errorf("seed %d: pad at %v,%v, the base's at %v,%v", seed, w.PadX, w.PadY, x, y)
		}
		if d := hypot32(w.PadX-w.CoreX, w.PadY-w.CoreY); d < 60 {
			t.Errorf("seed %d: the pad %0.f from the generator", seed, d)
		}
		tm := w.Times
		if tm.WalkMast <= 0 || tm.WalkPad <= 0 || tm.Call < tm.WalkMast*1.75+callSlack-1 || tm.Inbound < evacInbound || tm.Wait != 90 {
			t.Errorf("seed %d: times %+v", seed, tm)
		}
		t.Logf("seed %d: walk to the mast %.0fs, mast to pad %.0fs: deadline %.0fs, inbound %.0fs, wait %.0fs",
			seed, tm.WalkMast, tm.WalkPad, tm.Call, tm.Inbound, tm.Wait)
		if err := w.Check(); err != nil {
			t.Error(err)
		}
		hard := NewGameEvac(seed, DiffBrutal, EvacModeRadio)
		if hard.Times.Call >= tm.Call || hard.Times.Wait >= tm.Wait {
			t.Errorf("seed %d: brutal's times %+v, normal's %+v", seed, hard.Times, tm)
		}
		// The pad is checked to be the base's.
		w.PadX += 3
		if w.Check() == nil {
			t.Errorf("seed %d: a pad off the base passed the check", seed)
		}
	}
}

// Clearing a radio game's last wave opens the radio, it does not call the Huey: the break and
// the waves go on, the deadline counts down, the game can no longer be made longer.
func TestTheLastWaveOpensTheRadio(t *testing.T) {
	w := newRadio(t, 5, DiffNormal)
	a := mustJoin(t, w, "ana")
	clearLastWave(w)
	if w.Phase != PhaseBuild || w.Evac.Stage != EvacRadio || !w.RadioOpen() {
		t.Fatalf("phase %s evac %d after the last wave", w.Phase, w.Evac.Stage)
	}
	if w.Evac.Left > w.Times.Call || w.Evac.Left < w.Times.Call-1 {
		t.Errorf("the deadline has %vs of %vs", w.Evac.Left, w.Times.Call)
	}
	if err := w.ExtendWaves(a); err == nil {
		t.Error("extended a game with the radio open")
	}
	if err := w.Check(); err != nil {
		t.Fatal(err)
	}
	// The next wave comes for the generator as ever, and counts on.
	for i := 0; i < 90*TickRate && w.Phase == PhaseBuild; i++ {
		keepSafe(w)
		w.Touch(a)
		w.Step()
	}
	if w.Phase != PhaseWave || w.Wave != 21 || len(w.Queue) == 0 || !w.RadioOpen() {
		t.Fatalf("phase %s wave %d queue %d evac %d", w.Phase, w.Wave, len(w.Queue), w.Evac.Stage)
	}
	// The generator still falls.
	w.Structs[w.Core].HP = -50
	w.Step()
	if w.Phase != PhaseOver || w.Evac.Stage == EvacGone {
		t.Fatalf("phase %s evac %d with the generator down", w.Phase, w.Evac.Stage)
	}
	if err := w.Check(); err != nil {
		t.Error(err)
	}
}

// The deadline run out with no call ends the game, and nobody got out: the Huey is Gone
// without ever coming, as the field report's Left behind reads it.
func TestTheDeadlineRunOutLeavesEveryoneBehind(t *testing.T) {
	w := newRadio(t, 6, DiffNormal)
	a := mustJoin(t, w, "ana")
	clearLastWave(w)
	w.Evac.Left = 1
	for i := 0; i < 2*TickRate && w.Phase != PhaseOver; i++ {
		keepSafe(w)
		w.Touch(a)
		w.Step()
	}
	if w.Phase != PhaseOver || w.Evac.Stage != EvacGone || !w.Evac.Uncalled || a.Aboard {
		t.Fatalf("phase %s evac %+v aboard %v", w.Phase, w.Evac, a.Aboard)
	}
	if w.Best != 20 {
		t.Errorf("held out %d waves, want 20", w.Best)
	}
	if err := w.Check(); err != nil {
		t.Error(err)
	}
}

// Before the last wave the mast is the supply drop's switch it always was.
func TestTheMastBeforeTheLastWaveCallsADrop(t *testing.T) {
	w := newRadio(t, 5, DiffNormal)
	w.PhaseLeft = 1e6
	a := mustJoin(t, w, "ana")
	throwMast(t, w, a)
	if w.Phase != PhaseBuild || w.Evac.Stage != EvacNone || w.mast.call <= 0 || w.mast.rest <= 0 {
		t.Fatalf("phase %s evac %d mast call %v rest %v", w.Phase, w.Evac.Stage, w.mast.call, w.mast.rest)
	}
	drop := false
	for _, e := range w.Effects {
		drop = drop || e.Kind == EffDrop && e.Lv == 1
	}
	if !drop {
		t.Error("no supply drop called")
	}
	// Still cooling when the last wave is cleared: the radio opening cools it at once.
	clearLastWave(w)
	if !w.RadioOpen() || w.Sites[siteOf(w, SiteMast)].Searched || w.mast.rest > 0 {
		t.Fatalf("radio open %v, mast searched %v rest %v", w.RadioOpen(), w.Sites[siteOf(w, SiteMast)].Searched, w.mast.rest)
	}
	if err := w.OrderLoot(a, siteOf(w, SiteMast)); err != nil {
		t.Errorf("the mast can't be thrown with the radio open: %v", err)
	}
}

// With the radio open the switch calls the evac Huey to the base's pad, with the game's
// timings, and no pack; from then the evac runs as on a pad game, and those aboard get out.
func TestTheSwitchCallsTheEvacToTheBase(t *testing.T) {
	w := newRadio(t, 5, DiffNormal)
	a, b := mustJoin(t, w, "ana"), mustJoin(t, w, "bo")
	clearLastWave(w)
	// Called mid-wave: the wave under way stops being one.
	for i := 0; i < 90*TickRate && w.Phase == PhaseBuild; i++ {
		keepSafe(w)
		w.Touch(a)
		w.Touch(b)
		w.Step()
	}
	if w.Phase != PhaseWave {
		t.Fatalf("phase %s", w.Phase)
	}
	throwMast(t, w, a)
	if w.Phase != PhaseEvac || w.Evac.Stage != EvacInbound {
		t.Fatalf("phase %s evac %d after the call", w.Phase, w.Evac.Stage)
	}
	if w.Evac.Left > w.Times.Inbound || w.Evac.Left < w.Times.Inbound-1 {
		t.Errorf("lands in %vs, want %vs", w.Evac.Left, w.Times.Inbound)
	}
	called := 0
	for i := range w.Creeps {
		if w.Creeps[i].called {
			called++
		}
	}
	if w.mast.call > 0 || called > 0 {
		t.Errorf("the call brought the mast's pack: call %v, %d creeps called", w.mast.call, called)
	}
	if !w.PadFound || len(w.Queue) == 0 {
		t.Errorf("pad found %v, %d to come for it", w.PadFound, len(w.Queue))
	}
	if err := w.OrderLoot(b, siteOf(w, SiteMast)); err == nil {
		t.Error("the mast thrown again with the evac called")
	}
	if err := w.ExtendWaves(a); err == nil {
		t.Error("extended a game with the evac called")
	}
	w.Structs[w.Core].HP = -50
	w.Step()
	if w.Phase != PhaseEvac || !w.Structs[w.Core].Alive {
		t.Fatalf("phase %s, generator alive %v", w.Phase, w.Structs[w.Core].Alive)
	}
	untilEvac(t, w, EvacLanded, int(w.Times.Inbound)+1)
	if w.Evac.X != w.PadX || w.Evac.Y != w.PadY || w.Evac.Left > w.Times.Wait || w.Evac.Left < w.Times.Wait-1 {
		t.Fatalf("evac %+v, want down on %v,%v for %vs", w.Evac, w.PadX, w.PadY, w.Times.Wait)
	}
	w.Queue, w.QueueHead = nil, 0
	for i := range w.Creeps {
		w.Creeps[i].HP = 0
	}
	w.reap()
	for _, p := range []*Player{a, b} {
		p.X, p.Y = w.PadX+2, w.PadY+2
		w.Touch(p)
		if err := w.OrderBoard(p); err != nil {
			t.Fatal(err)
		}
	}
	for i := 0; i < 30*TickRate && w.Evac.Stage == EvacLanded; i++ {
		keepSafe(w)
		w.Step()
	}
	untilEvac(t, w, EvacGone, evacDepart+1)
	if !a.Aboard || !b.Aboard || w.Phase != PhaseOver || w.Evac.Uncalled {
		t.Fatalf("aboard %v %v, phase %s, evac %+v", a.Aboard, b.Aboard, w.Phase, w.Evac)
	}
	// Called in wave 21, the twenty first not cleared.
	if w.Best != 20 {
		t.Errorf("held out %d waves, want 20", w.Best)
	}
}

// The evac mode is kept through a restart and a change of difficulty; the restart deals its
// map for it.
func TestTheEvacModeIsKept(t *testing.T) {
	w := newRadio(t, 5, DiffNormal)
	a := mustJoin(t, w, "ana")
	if err := w.SetDifficulty(a, DiffHard); err != nil {
		t.Fatal(err)
	}
	if !w.RadioEvac() {
		t.Fatal("a change of difficulty lost the radio evac")
	}
	nw := w.Restart(w.Seed)
	if nw.EvacMode != EvacModeRadio || !nw.RadioEvac() || nw.PadX != w.PadX || nw.PadY != w.PadY {
		t.Fatalf("restarted %s, pad %v,%v, was %v,%v", nw.EvacMode, nw.PadX, nw.PadY, w.PadX, w.PadY)
	}
	if err := nw.Check(); err != nil {
		t.Error(err)
	}
}

// An endless radio game has no evac: the waves only go on.
func TestAnEndlessRadioGameNeverOpensTheRadio(t *testing.T) {
	w := newRadio(t, 5, DiffNormal)
	w.LastWave = 0
	mustJoin(t, w, "ana")
	w.Phase, w.Wave, w.WaveTime = PhaseWave, 20, 60
	w.Queue, w.QueueHead, w.rushAt = nil, 0, 0
	w.Step()
	if w.Phase != PhaseBuild || w.Evac.Stage != EvacNone {
		t.Fatalf("phase %s evac %d", w.Phase, w.Evac.Stage)
	}
}

// On a map without a military base the pad lies beside the mast, on open ground with room
// for it.
func TestARadioPadWithoutABaseIsBesideTheMast(t *testing.T) {
	w := NewGameEvac(5, DiffNormal, EvacModeRadio)
	sites := w.Sites[:0]
	for _, s := range w.Sites {
		if s.Kind != SiteBase {
			sites = append(sites, s)
		}
	}
	w.Sites = sites
	w.placeRadioPad(w.Seed, nil)
	w.timeRadio()
	m := &w.Sites[siteOf(w, SiteMast)]
	if !w.RadioEvac() || hypot32(w.PadX-m.SX, w.PadY-m.SY) > 21 || !w.padClear(w.PadX, w.PadY) || padOnSite(w.Sites, w.PadX, w.PadY) {
		t.Fatalf("pad at %v,%v, the mast at %v,%v", w.PadX, w.PadY, m.SX, m.SY)
	}
	if w.Times.Inbound != evacInbound || w.Times.Call <= callSlack {
		t.Errorf("times %+v", w.Times)
	}
	if err := w.Check(); err != nil {
		t.Error(err)
	}
}

// The mode is read by name or number, and only pad says nothing of itself.
func TestEvacModesParse(t *testing.T) {
	for in, want := range map[string]EvacMode{"": EvacModePad, "pad": EvacModePad, " Radio ": EvacModeRadio, "1": EvacModeRadio} {
		if m, err := ParseEvacMode(in); err != nil || m != want {
			t.Errorf("%q: %v %v", in, m, err)
		}
	}
	if _, err := ParseEvacMode("boat"); err == nil {
		t.Error("boat parsed")
	}
	if EvacModePad.Label() != "" || EvacModeRadio.Label() == "" {
		t.Error("labels")
	}
}
