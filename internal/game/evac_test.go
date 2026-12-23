package game

import (
	"math"
	"strings"
	"testing"
)

// clearLastWave puts w at the end of its last wave, with nothing of it left, and steps once.
func clearLastWave(w *World) {
	w.Phase, w.Wave, w.WaveTime = PhaseWave, w.LastWave, 60
	w.Queue, w.QueueHead, w.rushAt = nil, 0, 0
	w.Step()
}

// untilEvac steps w until the evac reaches stage s, or gives up after secs seconds.
func untilEvac(t *testing.T, w *World, s EvacStage, secs int) {
	t.Helper()
	for i := 0; i < secs*TickRate && w.Evac.Stage != s && w.Phase != PhaseOver; i++ {
		keepSafe(w)
		w.Step()
	}
	if w.Evac.Stage != s {
		t.Fatalf("evac at stage %d in phase %s, want stage %d", w.Evac.Stage, w.Phase, s)
	}
}

// keepSafe keeps the survivors from harm while the dead are about.
func keepSafe(w *World) {
	for _, p := range w.Players {
		p.Shield = 1
	}
}

func TestTheLastWaveCallsTheEvacAndEveryoneAboardEndsTheGame(t *testing.T) {
	w := newBare(5)
	w.LastWave = 20
	a, b := mustJoin(t, w, "ana"), mustJoin(t, w, "bo")
	clearLastWave(w)
	if w.Phase != PhaseEvac || w.Evac.Stage != EvacInbound {
		t.Fatalf("phase %s evac %d after the last wave", w.Phase, w.Evac.Stage)
	}
	if len(w.Queue) == 0 {
		t.Error("nobody comes for the pad")
	}
	if err := w.OrderBoard(a); err == nil {
		t.Error("boarded a Huey still in the air")
	}
	for i := 0; i < (evacInbound+1)*TickRate && w.Evac.Stage == EvacInbound; i++ {
		keepSafe(w)
		w.Step()
	}
	if w.Evac.Stage != EvacLanded || w.Evac.X != w.PadX || w.Evac.Y != w.PadY || w.Evac.Alt != 0 {
		t.Fatalf("evac %+v, want landed on the pad at %v,%v", w.Evac, w.PadX, w.PadY)
	}
	w.Queue, w.QueueHead = nil, 0
	w.dropStragglers()
	for _, p := range []*Player{a, b} {
		w.Touch(p)
		if err := w.OrderBoard(p); err != nil {
			t.Fatal(err)
		}
	}
	for i := 0; i < 60*TickRate && w.Evac.Stage == EvacLanded; i++ {
		keepSafe(w)
		w.Step()
	}
	if !a.Aboard || !b.Aboard || a.Alive {
		t.Fatalf("aboard %v %v, alive %v", a.Aboard, b.Aboard, a.Alive)
	}
	if w.Evac.Stage != EvacDeparting {
		t.Fatalf("evac stage %d with everyone aboard", w.Evac.Stage)
	}
	untilEvac(t, w, EvacGone, evacDepart+1)
	if w.Phase != PhaseOver || w.Best != 20 {
		t.Errorf("phase %s best %d after the Huey left", w.Phase, w.Best)
	}
	if err := w.Check(); err != nil {
		t.Error(err)
	}
}

func TestTheHueyWaitsOnlySoLongOnceSomeoneIsAboard(t *testing.T) {
	w := newBare(6)
	w.LastWave = 30
	a, b := mustJoin(t, w, "ana"), mustJoin(t, w, "bo")
	clearLastWave(w)
	untilEvac(t, w, EvacLanded, evacInbound+1)
	w.Touch(a)
	if err := w.OrderBoard(a); err != nil {
		t.Fatal(err)
	}
	waited := 0
	for ; waited < (evacWait+5)*TickRate && w.Evac.Stage == EvacLanded; waited++ {
		keepSafe(w)
		w.Touch(b) // still playing, but never comes
		w.Step()
	}
	if w.Evac.Stage != EvacDeparting || !a.Aboard || b.Aboard {
		t.Fatalf("evac stage %d, aboard %v %v", w.Evac.Stage, a.Aboard, b.Aboard)
	}
	if secs := float32(waited) / TickRate; secs > evacLast+boardTime+8 {
		t.Errorf("the Huey waited %.0fs with someone aboard", secs)
	}
}

func TestTheHueyLeavesEmptyWhenNobodyComes(t *testing.T) {
	w := newBare(8)
	w.LastWave = 20
	a := mustJoin(t, w, "ana")
	clearLastWave(w)
	untilEvac(t, w, EvacLanded, evacInbound+1)
	for i := 0; i < (evacWait+1)*TickRate && w.Evac.Stage == EvacLanded; i++ {
		keepSafe(w)
		w.Touch(a)
		w.Step()
	}
	untilEvac(t, w, EvacGone, evacDepart+1)
	if a.Aboard || w.Phase != PhaseOver {
		t.Errorf("aboard %v phase %s", a.Aboard, w.Phase)
	}
}

// The Huey's height and heading change smoothly, tick by tick, as the page draws them: it comes
// down onto the pad and lifts off without a jolt, and turns for home only once off its skids,
// easing into the turn and out of it. When it lands and leaves stays as it was.
func TestTheHueyComesDownAndLiftsOffSmoothly(t *testing.T) {
	w := newBare(8)
	w.LastWave = 20
	a := mustJoin(t, w, "ana")
	clearLastWave(w)
	type at struct {
		stage        EvacStage
		alt, heading float64
	}
	var log []at
	call := w.Tick
	landed, left, gone := 0, 0, 0
	for i := 0; i < (evacInbound+evacDepart+10)*TickRate && w.Phase == PhaseEvac; i++ {
		keepSafe(w)
		w.Touch(a)
		w.Step()
		e := &w.Evac
		switch {
		case e.Stage == EvacLanded && landed == 0:
			landed = int(w.Tick - call)
			e.Left = 1 // no need to wait it out
		case e.Stage == EvacDeparting && left == 0:
			left = int(w.Tick - call)
		case e.Stage == EvacGone && gone == 0:
			gone = int(w.Tick - call)
		}
		log = append(log, at{stage: e.Stage, alt: float64(e.Alt), heading: float64(e.Heading)})
	}
	if landed != evacInbound*TickRate || gone-left != evacDepart*TickRate {
		t.Fatalf("landed %d ticks after the call, gone %d after lifting off; want %d and %d", landed, gone-left, evacInbound*TickRate, evacDepart*TickRate)
	}
	// Height: per tick, how fast it changes and how fast that changes, all the way.
	for i := 2; i < len(log); i++ {
		d1, d0 := log[i].alt-log[i-1].alt, log[i-1].alt-log[i-2].alt
		if math.Abs(d1-d0) > 0.002 {
			t.Errorf("tick %d (stage %d): the height's rate jumps from %.4f to %.4f a tick", i, log[i].stage, d0, d1)
		}
	}
	// Heading: still while the skids are within half a metre of the pad, then turning without a
	// jolt.
	for i := 2; i < len(log); i++ {
		turn := func(j int) float64 { return math.Remainder(log[j].heading-log[j-1].heading, 2*math.Pi) }
		if log[i].stage == EvacDeparting && log[i].alt < 0.05 && turn(i) != 0 {
			t.Errorf("tick %d: turns %.3f on its skids at height %.3f", i, turn(i), log[i].alt)
		}
		if d := math.Abs(turn(i) - turn(i-1)); d > 0.01 {
			t.Errorf("tick %d (stage %d): the turn jumps by %.3f rad a tick", i, log[i].stage, d)
		}
	}
}

func TestTheGeneratorHoldsWhileTheHueyIsComing(t *testing.T) {
	w := newBare(9)
	w.LastWave = 20
	mustJoin(t, w, "ana")
	clearLastWave(w)
	w.Structs[w.Core].HP = -50
	w.Step()
	if w.Phase != PhaseEvac || !w.Structs[w.Core].Alive {
		t.Fatalf("phase %s, generator alive %v", w.Phase, w.Structs[w.Core].Alive)
	}
}

func TestAnEndlessGameGoesOnPastEveryLastWave(t *testing.T) {
	w := newBare(10)
	w.LastWave = 0
	mustJoin(t, w, "ana")
	w.LastWave, w.Wave = 0, DefaultLastWave
	w.Phase, w.WaveTime = PhaseWave, 60
	w.Queue, w.QueueHead, w.rushAt = nil, 0, 0
	w.Step()
	if w.Phase != PhaseBuild || w.Evac.Stage != EvacNone {
		t.Fatalf("phase %s evac %d after wave %d of an endless game", w.Phase, w.Evac.Stage, w.Wave)
	}
	if w.onPad(int(w.PadX), int(w.PadY)) {
		t.Error("an endless game keeps a helipad clear")
	}
}

func TestEveryMapHasAClearHelipadFurtherOutTheHarderTheGame(t *testing.T) {
	for seed := uint64(1); seed <= 40; seed++ {
		diff := Difficulty(seed % uint64(NumDifficulties))
		w := NewGame(seed, diff)
		d := math.Hypot(float64(w.PadX-w.CoreX), float64(w.PadY-w.CoreY))
		if want := float64(Difficulties[diff].Pad); d < baseRadius+4 || math.Abs(d-want) > padSpread+1 {
			t.Errorf("seed %d, %s: the pad is %.1f tiles from the generator, want %.0f", seed, diff, d, want)
		}
		if !w.padClear(w.PadX, w.PadY) {
			t.Errorf("seed %d: the pad at %v,%v is not on open ground", seed, w.PadX, w.PadY)
		}
		p := mustJoin(t, w, "ana")
		p.Gold = 1000
		if err := w.canBuild(p, SWall, int(w.PadX), int(w.PadY), false); err == nil {
			t.Errorf("seed %d: a wall can go up on the pad", seed)
		}
	}
}

// Brutal's pad lies furthest out, and a clear one that can be walked to is found there on
// every map, not the fallback cleared south of the base.
func TestBrutalsHelipadIsFoundFarOut(t *testing.T) {
	want := float64(Difficulties[DiffBrutal].Pad)
	for seed := uint64(1); seed <= 30; seed++ {
		w := NewGame(seed, DiffBrutal)
		d := math.Hypot(float64(w.PadX-w.CoreX), float64(w.PadY-w.CoreY))
		if math.Abs(d-want) > padSpread+1 {
			t.Errorf("seed %d: the pad is %.1f tiles from the generator, want %.0f", seed, d, want)
		}
		if w.PadX == w.CoreX && w.PadY == w.CoreY+w.diff().Pad {
			t.Errorf("seed %d: no clear ground for the pad, it fell back south of the base", seed)
		}
		if w.PadX < padHalf+1 || w.PadY < padHalf+1 || w.PadX > float32(w.W-padHalf-1) || w.PadY > float32(w.H-padHalf-1) {
			t.Errorf("seed %d: the pad at %v,%v is at the map's edge", seed, w.PadX, w.PadY)
		}
	}
}

func TestAtNightTheHelipadHasToBeFound(t *testing.T) {
	w := NewGame(11, DiffHard)
	p := mustJoin(t, w, "ana")
	w.discover()
	if w.PadKnown() {
		t.Fatal("the helipad is known before anyone has been out to it")
	}
	p.X, p.Y = w.PadX+padHalf+2, w.PadY
	w.discover()
	if !w.PadKnown() {
		t.Error("standing beside the helipad did not find it")
	}
	if day := NewGame(11, DiffNormal); !day.PadKnown() {
		t.Error("by day the helipad has to be found")
	}
}

func TestSupplyDropsNeverLandOnTheHelipad(t *testing.T) {
	for seed := uint64(1); seed <= 30; seed++ {
		for diff := Difficulty(0); diff < NumDifficulties; diff++ {
			w := NewGame(seed, diff)
			for i := 0; i < 20; i++ {
				x, y, ok := w.dropZone()
				if ok && w.nearPad(x, y, crateClear) {
					t.Fatalf("seed %d, %s: a crate drops at %v,%v, by the pad at %v,%v", seed, diff, x, y, w.PadX, w.PadY)
				}
			}
		}
	}
}

func TestNoLootIsLaidOnTheHelipad(t *testing.T) {
	for seed := uint64(1); seed <= 30; seed++ {
		for diff := Difficulty(0); diff < NumDifficulties; diff++ {
			w := NewGame(seed, diff)
			for _, s := range w.Sites {
				for ty := int(s.Y); ty < int(s.Y)+int(s.H); ty++ {
					for tx := int(s.X); tx < int(s.X)+int(s.W); tx++ {
						if w.onPad(tx, ty) {
							t.Fatalf("seed %d, %s: %s at %d,%d is on the pad at %v,%v", seed, diff, SiteDefs[s.Kind].Name, s.X, s.Y, w.PadX, w.PadY)
						}
					}
				}
				if (s.Kind == SiteCrate || s.Kind.Wreck()) && w.nearPad(s.SX, s.SY, lootClear) {
					t.Fatalf("seed %d, %s: %s at %v,%v is by the pad at %v,%v", seed, diff, SiteDefs[s.Kind].Name, s.SX, s.SY, w.PadX, w.PadY)
				}
			}
		}
	}
}

// creepBeside puts a creep of the waves two tiles from p, steps once so the creep grid has it
// (a game over does not step), and gives back its index, hunting nobody.
func creepBeside(t *testing.T, w *World, p *Player) int {
	t.Helper()
	if !w.SpawnCreep(CWalker, p.X+2, p.Y) {
		t.Fatalf("no creep beside %s", p.Name)
	}
	id := w.Creeps[len(w.Creeps)-1].ID
	if w.Phase != PhaseOver {
		keepSafe(w)
		w.Step()
	}
	for i := range w.Creeps {
		if c := &w.Creeps[i]; c.ID == id {
			c.Hunt = -1
			return i
		}
	}
	t.Fatalf("the creep beside %s is gone", p.Name)
	return -1
}

// shoutOnly has p taunt with a creep beside them, and fails unless it is the shout only: the
// cooldown and the count for the pages, no creep pulled, no ring, no toast.
func shoutOnly(t *testing.T, w *World, p *Player, when string) {
	t.Helper()
	ci := creepBeside(t, w, p)
	p.TauntCool, p.Emote, p.EmoteLeft = 0, 0, 0
	taunts, blasts, toasts := p.Taunts, len(w.Blasts), len(w.Toasts)
	if err := w.Taunt(p, 0); err != nil {
		t.Fatalf("%s: %s: %v", when, p.Name, err)
	}
	if p.Taunts != taunts+1 || p.TauntCool != DefaultTauntCool {
		t.Errorf("%s: %s taunts %d→%d, cooldown %v", when, p.Name, taunts, p.Taunts, p.TauntCool)
	}
	if emote := p.Aboard && w.Phase != PhaseOver; (p.Emote == 1) != emote {
		t.Errorf("%s: %s emote %d", when, p.Name, p.Emote)
	}
	if c := &w.Creeps[ci]; c.Hunt == int8(p.ID) {
		t.Errorf("%s: %s pulled a creep with the shout only", when, p.Name)
	}
	if len(w.Blasts) != blasts || len(w.Toasts) != toasts {
		t.Errorf("%s: blasts %d→%d, toasts %d→%d", when, blasts, len(w.Blasts), toasts, len(w.Toasts))
	}
	if err := w.Taunt(p, 0); err == nil {
		t.Errorf("%s: %s taunted again on the cooldown", when, p.Name)
	}
	if err := w.Check(); err != nil {
		t.Errorf("%s: %v", when, err)
	}
}

// The evac's end is a last word at the dead. Aboard the Huey a survivor shouts from boarding;
// once it lifts off the downed left behind shout too, and everyone once it is gone, while the
// pages fly it off. All of it the shout only, but for one standing on the ground, who still
// pulls until the game is over. Before lift-off one down on the ground cannot.
func TestTheEvacsEndIsALastWord(t *testing.T) {
	w := newBare(9)
	w.LastWave = 20
	a, b := mustJoin(t, w, "ana"), mustJoin(t, w, "bo")
	clearLastWave(w)
	untilEvac(t, w, EvacLanded, evacInbound+1)
	w.Queue, w.QueueHead = nil, 0
	w.Touch(a)
	w.Touch(b)
	w.board(a)
	if !a.Aboard || a.Alive {
		t.Fatalf("aboard %v alive %v", a.Aboard, a.Alive)
	}
	b.Alive, b.HP, b.Respawn = false, 0, 20
	if err := w.Taunt(b, 0); err == nil || err.Error() != "you are down" {
		t.Errorf("a survivor down on the ground taunted before lift-off: %v", err)
	}
	shoutOnly(t, w, a, "landed")

	untilEvac(t, w, EvacDeparting, evacLast+2)
	shoutOnly(t, w, a, "departing")
	b.Alive, b.HP, b.Respawn = false, 0, 20
	shoutOnly(t, w, b, "departing, left behind down")
	b.Alive, b.HP, b.Respawn = true, b.MaxHP, 0
	ci := creepBeside(t, w, b)
	b.TauntCool = 0
	blasts := len(w.Blasts)
	if err := w.Taunt(b, 0); err != nil {
		t.Fatalf("departing, left behind standing: %v", err)
	}
	if w.Creeps[ci].Hunt != int8(b.ID) || len(w.Blasts) != blasts+1 || b.Emote != 1 {
		t.Errorf("a survivor left standing did not pull: hunt %d, blasts %d→%d, emote %d", w.Creeps[ci].Hunt, blasts, len(w.Blasts), b.Emote)
	}

	untilEvac(t, w, EvacGone, evacDepart+1)
	if w.Phase != PhaseOver {
		t.Fatalf("phase %s with the Huey gone", w.Phase)
	}
	shoutOnly(t, w, a, "gone, aboard")
	shoutOnly(t, w, b, "gone, left behind standing")
	b.Alive, b.HP = false, 0
	shoutOnly(t, w, b, "gone, left behind down")
}

// A game over any other way than by the Huey flying off refuses a taunt, as it always has.
func TestAGameLostRefusesATaunt(t *testing.T) {
	w := newBare(9)
	a, b := mustJoin(t, w, "ana"), mustJoin(t, w, "bo")
	b.Alive, b.HP = false, 0
	w.Phase = PhaseOver
	for _, uncalled := range []bool{false, true} {
		if uncalled {
			// A radio game nobody called the Huey in: it is gone without ever coming.
			w.Evac.Stage, w.Evac.Uncalled = EvacGone, true
		}
		if err := w.Taunt(a, 0); err != errOver {
			t.Errorf("uncalled %v: taunted in a game lost: %v", uncalled, err)
		}
		if err := w.Taunt(b, 0); err == nil {
			t.Errorf("uncalled %v: taunted down in a game lost", uncalled)
		}
		if a.Taunts != 0 || b.Taunts != 0 {
			t.Errorf("uncalled %v: taunts %d %d", uncalled, a.Taunts, b.Taunts)
		}
	}
}

// How the evac ends the game stands: the generator, on its last legs with the dead at it, is
// hit on the very tick the Huey leaves, or the army gives up on a radio nobody used. Nothing
// is lost after it, and nothing later changes it.
func TestTheEvacsEndStandsWhenTheGeneratorIsHitOnThatTick(t *testing.T) {
	for _, c := range []struct {
		name  string
		radio bool
		out   bool // the Huey takes them; otherwise nobody radios for it in time
	}{{"pad", false, true}, {"radio", true, true}, {"radio, nobody called", true, false}} {
		t.Run(c.name, func(t *testing.T) {
			w := newBare(5)
			w.LastWave = 20
			if c.radio {
				w = newRadio(t, 5, DiffNormal)
			}
			a := mustJoin(t, w, "ana")
			clearLastWave(w)
			if c.out {
				if c.radio {
					w.callEvac(a, w.radioMast)
				}
				w.Queue, w.QueueHead = nil, 0
				w.Evac.Left = Dt
				untilEvac(t, w, EvacLanded, 1)
				w.board(a)
				untilEvac(t, w, EvacDeparting, 1)
			} else {
				a.Alive, a.HP, a.Respawn = false, 0, 60 // down, so the brute stays at the generator
			}
			w.Evac.Left = 3 // long enough for the brute to be at it
			core := &w.Structs[w.Core]
			w.SpawnCreep(CBrute, float32(core.X)-1, core.CY())
			for i := 0; i < 4*TickRate && w.Phase != PhaseOver; i++ {
				b := &w.Creeps[len(w.Creeps)-1]
				b.Siege, b.SiegeLeft = int16(w.Core), 10
				core.HP = core.MaxHP
				if w.Evac.Left <= Dt {
					core.HP, b.Cool = 1, 0 // the brute's blow lands now
				}
				keepSafe(w)
				w.Step()
			}
			if w.Phase != PhaseOver || w.Evac.Stage != EvacGone || a.Aboard != c.out || w.Evac.Uncalled == c.out {
				t.Fatalf("phase %s evac %+v aboard %v", w.Phase, w.Evac, a.Aboard)
			}
			if w.CoreFixWait() != CoreRepairWait {
				t.Fatalf("no blow landed on the generator on the last tick: its repair waits %vs", w.CoreFixWait())
			}
			said := 0
			for _, n := range w.Notes {
				if strings.Contains(n.Text, "you held out") {
					said++
				}
				if strings.Contains(n.Text, "the generator is gone") {
					t.Errorf("lost after its end: %q", n.Text)
				}
			}
			if said != 1 {
				t.Errorf("the end was told %d times: %+v", said, w.Notes)
			}
			for i := 0; i < TickRate; i++ {
				if w.Best != 20 || w.Phase != PhaseOver || w.Evac.Stage != EvacGone {
					t.Fatalf("%d ticks after the end: held out %d waves, want 20, phase %s, evac stage %d", i, w.Best, w.Phase, w.Evac.Stage)
				}
				if err := w.Check(); err != nil {
					t.Fatal(err)
				}
				w.Step()
			}
		})
	}
}
