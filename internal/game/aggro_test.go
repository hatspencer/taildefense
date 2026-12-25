package game

import (
	"fmt"
	"math"
	"strings"
	"testing"
)

func guardedSite(t *testing.T, w *World) int {
	t.Helper()
	for i, s := range w.Sites {
		if s.Guards > 0 && s.Kind != SiteHouse {
			return i
		}
	}
	t.Fatal("no guarded site")
	return -1
}

func TestGuardsSleepWakeAndGoHome(t *testing.T) {
	w := free(New(5))
	n := 0
	var lv [5]int
	for _, s := range w.Sites {
		n += int(s.Guards)
		lv[s.Guard]++
	}
	if n < 100 || lv[0] == 0 || lv[3] == 0 || lv[4] == 0 {
		t.Fatalf("%d guards, levels %v", n, lv)
	}
	si := guardedSite(t, w)
	s := &w.Sites[si]
	p, _ := w.Join("gil", "gil@example")
	p.HP, p.MaxHP = 1e6, 1e6
	w.Step()
	for i := range w.Creeps {
		if c := &w.Creeps[i]; c.Home > 0 && !c.Asleep {
			t.Fatal("a guard is awake with nobody near")
		}
	}
	// Guards don't forbid a search; they only make it dangerous.
	if err := w.OrderLoot(p, si); err != nil {
		t.Fatalf("a guarded site refused a search: %v", err)
	}
	// Walk up: they wake and come for the survivor, who holds fire.
	p.X, p.Y = s.SX+3, s.SY
	p.Order.Kind = OrderHold
	p.Weapons[p.Cur].Ammo, p.Weapons[p.Cur].Reload = 0, 1e9
	w.Step()
	awake := 0
	for i := range w.Creeps {
		if c := &w.Creeps[i]; c.Home == int16(si+1) && !c.Asleep {
			awake++
		}
	}
	if awake == 0 {
		t.Fatal("no guard woke")
	}
	// Lead them far off: they give up and sleep at home again.
	p.X, p.Y = w.CoreX, w.CoreY+4
	run(w, TickRate*30, func() bool { return false })
	for i := range w.Creeps {
		if c := &w.Creeps[i]; c.Home == int16(si+1) && !c.Asleep {
			t.Fatalf("guard at %.1f,%.1f still awake, home %.1f,%.1f", c.X, c.Y, c.HX, c.HY)
		}
	}
	// Kill them all and none are left.
	for i := range w.Creeps {
		if w.Creeps[i].Home == int16(si+1) {
			w.Creeps[i].HP = 0
		}
	}
	w.Step()
	if s.Guards != 0 {
		t.Fatalf("guards %d", s.Guards)
	}
	p.X, p.Y = s.SX, s.SY
	if err := w.OrderLoot(p, si); err != nil {
		t.Fatal(err)
	}
}

// A guard led off twice walks home twice: the distance its walk home keeps to see it is
// still getting closer starts over with each walk, so the second, longer one is not taken
// for a stall against what was left of the first and the guard does not settle where it
// stands, its post moved there.
func TestAGuardLedOffAgainStillGoesHome(t *testing.T) {
	w := free(New(5))
	// A guard with a straight, open way out from its post, 15 tiles long.
	var c *Creep
	var ux, uy float32
	for i := range w.Creeps {
		if w.Creeps[i].Home <= 0 {
			continue
		}
		hx, hy := w.Creeps[i].HX, w.Creeps[i].HY
		for a := 0; a < 64 && c == nil; a++ {
			sin, cos := math.Sincos(float64(a) * math.Pi / 32)
			ok := true
			for d := float32(0); d <= 15 && ok; d += .25 {
				ok = CanStand(w, hx+float32(cos)*d, hy+float32(sin)*d)
			}
			if ok {
				c, ux, uy = &w.Creeps[i], float32(cos), float32(sin)
			}
		}
		if c != nil {
			break
		}
	}
	if c == nil {
		t.Fatal("no guard with an open way out from its post")
	}
	hx, hy := c.HX, c.HY
	for _, far := range []float32{3, 14, 14} {
		c.X, c.Y = hx+ux*far, hy+uy*far
		c.Asleep, c.Returning, c.Hunt = false, true, -1
		if !run(w, TickRate*20, func() bool { return c.Asleep }) {
			t.Fatalf("led %.0f tiles off, the guard never settled", far)
		}
		if c.HX != hx || c.HY != hy {
			t.Fatalf("led %.0f tiles off, the guard settled at %.1f,%.1f and made it its post (was %.1f,%.1f)", far, c.X, c.Y, hx, hy)
		}
		if dx, dy := c.X-hx, c.Y-hy; dx*dx+dy*dy > 1 {
			t.Fatalf("led %.0f tiles off, the guard sleeps %.1f,%.1f from its post", far, dx, dy)
		}
	}
}

func TestAWaveEndsWithGuardsAlive(t *testing.T) {
	w := New(6)
	w.Join("ana", "ana@example")
	w.PhaseLeft = 0
	w.Step()
	w.Queue = w.Queue[:0]
	for i := range w.Creeps {
		if w.Creeps[i].Home == 0 {
			w.Creeps[i].HP = 0
		}
	}
	w.Step()
	w.Step()
	if w.Phase != PhaseBuild {
		t.Fatalf("phase %v with %d guards left", w.Phase, len(w.Creeps))
	}
}

func TestTauntPullsCreepsOntoTheTaunter(t *testing.T) {
	w := newBare(7)
	p, _ := w.Join("ana", "ana@example")
	w.Phase = PhaseWave
	w.Queue = []Spawn{{At: 1e9}}
	x, y := p.X+40, p.Y
	for x < float32(w.W-2) && !CanStand(w, x, y) {
		x++
	}
	p.X, p.Y = x, y
	for i := 0; i < 5; i++ {
		w.SpawnCreep(CWalker, x+8, y+float32(i)*.5)
	}
	w.Step()
	if err := w.Taunt(p, 0); err != nil {
		t.Fatal(err)
	}
	if err := w.Taunt(p, 0); err == nil {
		t.Fatal("taunted twice in a row")
	}
	// Past the stun the survivor's first shots gave them.
	for k := 0; k < 8; k++ {
		w.Step()
	}
	for i := range w.Creeps {
		if c := &w.Creeps[i]; c.Hunt != int8(p.ID) || c.Chase != int8(p.ID) {
			t.Fatalf("creep %d hunts %d, chases %d", i, c.Hunt, c.Chase)
		}
	}
	if p.Emote != 1 {
		t.Error("no taunt emote")
	}
}

func TestADownedSurvivorCanBeRevivedWhereTheyFell(t *testing.T) {
	w := newBare(8)
	a, _ := w.Join("ana", "ana@example")
	b, _ := w.Join("bo", "bo@example")
	w.Step()
	w.hurtPlayer(b, 1e6, "")
	if b.Alive || b.Respawn != Difficulties[DiffNormal].Revive {
		t.Fatalf("alive %v, respawn %.1f", b.Alive, b.Respawn)
	}
	bx, by := b.X, b.Y
	if err := w.OrderRevive(a, int(b.ID)); err != nil {
		t.Fatal(err)
	}
	if !run(w, TickRate*6, func() bool { return b.Alive }) {
		t.Fatalf("not revived; order %v channel %.2f", a.Order.Kind, a.Search)
	}
	if b.X != bx || b.Y != by || b.HP > b.MaxHP*(reviveHP+.05) {
		t.Errorf("revived at %.1f,%.1f with %.0f hp", b.X, b.Y, b.HP)
	}
	if err := w.OrderRevive(a, int(b.ID)); err == nil {
		t.Error("revived someone standing")
	}
	// Asked again and again, as a player pressing E keeps doing, a revive carries on.
	w.hurtPlayer(b, 1e6, "")
	for i := 0; !b.Alive && i < TickRate*6; i++ {
		if i%5 == 0 {
			if err := w.OrderRevive(a, int(b.ID)); err != nil {
				t.Fatal(err)
			}
		}
		w.Step()
	}
	if !b.Alive {
		t.Fatalf("a revive asked for every 5 ticks never finished; channel %.2f", a.Search)
	}
	// Left alone, a downed survivor is back at the base when the window closes.
	w.hurtPlayer(b, 1e6, "")
	run(w, int(TickRate*(Difficulties[DiffNormal].Revive+.5)), func() bool { return false })
	if !b.Alive || b.HP != b.HPCap() {
		t.Error("did not respawn at the base")
	}
}

func TestWeatherComesAndGoesAndFogShortensRange(t *testing.T) {
	w := newBare(9)
	p, _ := w.Join("ana", "ana@example")
	clear := w.playerStats(p).Range
	w.weatherNext = WFog
	run(w, TickRate*(weatherFade+1), func() bool { return false })
	if w.Weather != WFog || w.WeatherAmt < .99 {
		t.Fatalf("weather %v %.2f", w.Weather, w.WeatherAmt)
	}
	if got := w.playerStats(p).Range; got >= clear*.8 {
		t.Errorf("range %.1f in fog, %.1f clear", got, clear)
	}
	w.weatherNext = WClear
	run(w, TickRate*(weatherFade+1), func() bool { return false })
	if w.Weather != WClear || w.WeatherAmt != 0 {
		t.Fatalf("weather %v %.2f", w.Weather, w.WeatherAmt)
	}
}

func TestDifficultyScalesCreepsAndParses(t *testing.T) {
	easy, brutal := NewGame(1, DiffEasy), NewGame(1, DiffBrutal)
	easy.SpawnCreep(CWalker, 10, 10)
	brutal.SpawnCreep(CWalker, 10, 10)
	if e, b := easy.Creeps[len(easy.Creeps)-1].HP, brutal.Creeps[len(brutal.Creeps)-1].HP; e >= b {
		t.Errorf("easy %.0f hp, brutal %.0f", e, b)
	}
	if len(easy.plan(5, 1)) >= len(brutal.plan(5, 1)) {
		t.Error("brutal waves are no bigger")
	}
	for _, s := range []string{"", "normal", "HARD", "3"} {
		if _, err := ParseDifficulty(s); err != nil {
			t.Error(err)
		}
	}
	if _, err := ParseDifficulty("nightmare"); err == nil {
		t.Error("parsed nonsense")
	}
}

func TestAStuckStragglerDoesNotHoldTheWave(t *testing.T) {
	w := New(7)
	w.Join("ana", "ana@example")
	w.startWave()
	w.Queue, w.QueueHead = nil, 0
	for i := 0; i < len(w.Creeps); {
		if w.Creeps[i].Home == 0 {
			w.Creeps = append(w.Creeps[:i], w.Creeps[i+1:]...)
			continue
		}
		i++
	}
	// A creep in water at the far corner of the map: nothing reaches it, and it reaches nothing.
	if !w.SpawnCreep(CWalker, 2, 2) {
		t.Fatal("no spawn")
	}
	c := &w.Creeps[len(w.Creeps)-1]
	c.HP, c.MaxHP = 1e9, 1e9
	for i := 0; i < int(TickRate*(stallLimit-5)) && w.Phase == PhaseWave; i++ {
		w.Step()
	}
	if w.Phase != PhaseWave {
		t.Fatal("the wave ended before the stall limit")
	}
	for i := 0; i < int(TickRate*10) && w.Phase == PhaseWave; i++ {
		w.Step()
	}
	if w.Phase != PhaseBuild || w.waveCreeps() != 0 {
		t.Fatalf("phase %v with %d creeps of the wave", w.Phase, w.waveCreeps())
	}
}

func TestShotsWakeGuardsInEarshot(t *testing.T) {
	w := free(New(5))
	si := guardedSite(t, w)
	s := &w.Sites[si]
	p, _ := w.Join("gil", "gil@example")
	p.HP, p.MaxHP = 1e6, 1e6
	// Out of sight of the guards but well within a rifle's earshot.
	p.X, p.Y = s.SX+12, s.SY
	p.Cur = WRifle
	w.Step()
	w.noise(p)
	awake := 0
	for i := range w.Creeps {
		if c := &w.Creeps[i]; c.Home == int16(si+1) && !c.Asleep && c.Hunt == int8(p.ID) {
			awake++
		}
	}
	if awake == 0 {
		t.Fatal("no guard heard the shot")
	}
}

func TestSprintRunsOutAndComesBack(t *testing.T) {
	p := &Player{Alive: true, Stamina: 1, Sprint: true, Moving: true}
	n := 0
	for ; p.Sprinting() && n < 1000; n++ {
		p.stepStamina()
	}
	if secs := float32(n) * Dt; secs < 5 || secs > 7 || !p.Winded {
		t.Fatalf("sprinted %.1fs, winded %v", secs, p.Winded)
	}
	p.Moving = false
	for i := 0; i < int(TickRate*3); i++ {
		p.stepStamina()
	}
	if !p.Sprinting() {
		t.Fatalf("still winded with %.2f stamina", p.Stamina)
	}
}

func TestOutpostsAreBigGarrisonedAndSpringAmbushes(t *testing.T) {
	w := free(New(5))
	si := -1
	for i, s := range w.Sites {
		if s.Kind == SiteOutpost {
			si = i
			if s.W < 20 || s.H < 16 || s.Guard != 4 {
				t.Fatalf("outpost %+v", s)
			}
		}
	}
	if si < 0 {
		t.Fatal("no outpost on the map")
	}
	s := &w.Sites[si]
	boss := false
	for i := range w.Creeps {
		if c := &w.Creeps[i]; c.Home == int16(si+1) && c.Kind.Boss() {
			boss = true
		}
	}
	if !boss {
		t.Fatal("no warlord in the outpost")
	}
	p, _ := w.Join("gil", "gil@example")
	p.HP, p.MaxHP = 1e9, 1e9
	before := len(w.Creeps)
	p.X, p.Y = float32(s.X)+3, float32(s.Y)+float32(s.H)/2
	p.Order.Kind = OrderHold
	w.Step()
	if s.Sprung != 1 || len(w.Creeps) <= before {
		t.Fatalf("walking in sprang %d ambushes, creeps %d -> %d", s.Sprung, before, len(w.Creeps))
	}
	// Searching it, guards and all, springs the second and pays out several finds.
	p.X, p.Y = s.SX, s.SY
	gold := p.Gold
	if err := w.OrderLoot(p, si); err != nil {
		t.Fatal(err)
	}
	w.Step()
	if s.Sprung != 2 {
		t.Fatalf("searching sprang %d", s.Sprung)
	}
	p.Search = SiteDefs[SiteOutpost].Search
	p.Hurt = 0
	w.search(p, si)
	if !s.Searched || (p.Gold == gold && w.Notes[len(w.Notes)-1].Level != 1) {
		t.Fatalf("searched %v, gold %d -> %d", s.Searched, gold, p.Gold)
	}
}

func TestQuietSitesGiveSmallFinds(t *testing.T) {
	w := New(8)
	var got [5][NumRarities]int
	for g := uint8(0); g < 5; g++ {
		s := &Site{Guard: g}
		for i := 0; i < 4000; i++ {
			got[g][w.ceil(s, RollRarity(w.rng.Float64(), 12))]++
		}
	}
	if got[0][Rare]+got[0][Jackpot] > 0 || got[1][Jackpot] > 0 {
		t.Fatalf("quiet sites gave strong finds: %v", got)
	}
	if got[0][Good] == 0 || got[0][Good] > 4000/8 {
		t.Fatalf("an unguarded house should only now and then give a good find: %v", got[0])
	}
	if got[4][Jackpot] == 0 {
		t.Fatalf("an outpost should still hold the best: %v", got[4])
	}
}

func TestAnyPlayerCanPauseAndResume(t *testing.T) {
	w := New(9)
	p, _ := w.Join("ana", "ana@example")
	w.Step()
	w.TogglePause(p)
	tick, left := w.Tick, w.PhaseLeft
	w.Step()
	if len(w.Notes) != 1 || w.Notes[0].Text != "ana paused the game" {
		t.Fatalf("the pause note should go out with the next tick: %v", w.Notes)
	}
	for i := 0; i < 40; i++ {
		w.Step()
	}
	if w.Tick != tick || w.PhaseLeft != left || len(w.Notes) != 0 {
		t.Fatalf("time moved while paused: tick %d→%d, %v", tick, w.Tick, w.Notes)
	}
	w.TogglePause(p)
	w.Step()
	if w.Tick != tick+1 || w.Paused != -1 {
		t.Fatalf("resume did not start the game again")
	}
}

func TestWavesGrowWithTheGameAndThePlayers(t *testing.T) {
	for wave := 2; wave < 40; wave++ {
		if wave%5 != 0 && (wave-1)%5 != 0 && Budget(wave, 1) <= Budget(wave-1, 1) {
			t.Fatalf("wave %d is no bigger than wave %d", wave, wave-1)
		}
		if Budget(wave, 3) <= Budget(wave, 2) || Budget(wave, 2) <= Budget(wave, 1) {
			t.Fatalf("wave %d does not grow with the players", wave)
		}
	}
	if Budget(20, 1) < 2*Budget(19, 1) {
		t.Fatalf("a late swarm should be at least twice its neighbour")
	}
}

func TestIdlePlayersDoNotSwellTheWaves(t *testing.T) {
	w := New(10)
	a, _ := w.Join("ana", "ana@example")
	w.Join("bo", "bo@example")
	if w.active() != 2 {
		t.Fatalf("both just joined: %d", w.active())
	}
	for i := 0; i < idleAfter; i++ {
		w.Tick++
	}
	w.Touch(a)
	if w.active() != 1 {
		t.Fatalf("bo has been idle: %d", w.active())
	}
}

func TestAHordeWaveHitsAsOne(t *testing.T) {
	w := New(11)
	w.Join("ana", "ana@example")
	q := w.plan(20, 1)
	early := 0
	for _, s := range q {
		if s.At < 16 {
			early++
		}
	}
	if len(q) < 1500 || early < len(q)/3 {
		t.Fatalf("wave 20 should be a horde: %d creeps, %d in the first seconds", len(q), early)
	}
}

func TestEveryoneGetsTheirOwnLook(t *testing.T) {
	w := New(12)
	seen := map[uint32]bool{}
	for i := 0; i < MaxPlayers; i++ {
		p, err := w.Join(fmt.Sprint("p", i), fmt.Sprint("p", i, "@example"))
		if err != nil {
			t.Fatal(err)
		}
		a := p.Look & 15
		if seen[a] && len(seen) < Archetypes {
			t.Fatalf("player %d got a repeat outfit while others were free", i)
		}
		seen[a] = true
	}
	p := w.Players[0]
	look := p.Look
	w.Leave(p)
	if q, _ := w.Join("p0", "p0@example"); q.Look != look {
		t.Fatal("a returning player should keep their look")
	}
}

func TestEveryFifthWaveBringsALongBreak(t *testing.T) {
	w := New(8)
	w.Join("ana", "ana@example")
	d := w.diff()
	for wave := 1; wave <= 10; wave++ {
		w.Phase, w.Wave = PhaseWave, wave
		w.endWave()
		want := d.Build
		if wave%5 == 0 {
			want = d.Rest
		}
		if w.PhaseLeft != want {
			t.Fatalf("after wave %d: a %.0fs break, want %.0fs", wave, w.PhaseLeft, want)
		}
	}
	if d := Difficulties[DiffNormal]; d.Build != 15 || d.Rest != 60 {
		t.Fatalf("normal breaks %v and %v", d.Build, d.Rest)
	}
	// Ten seconds before the long break ends, the team is called home.
	w.Notes = w.Notes[:0]
	w.PhaseLeft = callBack + Dt/2
	w.Step()
	called := false
	for _, n := range w.Notes {
		called = called || strings.Contains(n.Text, "head back")
	}
	if !called {
		t.Fatalf("no call home: %+v", w.Notes)
	}
}

func TestTauntRightAfterCreepsDieStaysInBounds(t *testing.T) {
	w := newBare(7)
	p, _ := w.Join("ana", "ana@example")
	w.Phase = PhaseWave
	w.Queue = []Spawn{{At: 1e9}}
	for i := 0; i < 40; i++ {
		w.SpawnCreep(CWalker, p.X+3, p.Y+float32(i%5)*.3)
	}
	w.Step()
	// Kill the lot mid-tick: the reap at the end of the step shrinks the slice, and a taunt
	// coming in before the next step must not reach past its end.
	for i := range w.Creeps {
		w.Creeps[i].HP = 0
	}
	w.Step()
	if err := w.Taunt(p, 0); err != nil {
		t.Fatal(err)
	}
}

func TestTheNextWaveWaitsForTheLastOne(t *testing.T) {
	w := New(7)
	w.Join("ana", "ana@example")
	w.startWave()
	w.Queue, w.QueueHead = nil, 0
	// A tough crowd, more than give up as stragglers, and a generator they cannot bring down.
	for i := 0; i < stallFew+5; i++ {
		if !w.SpawnCreep(CWalker, 2, 2) {
			t.Fatal("no spawn")
		}
		c := &w.Creeps[len(w.Creeps)-1]
		c.HP, c.MaxHP = 1e9, 1e9
	}
	core := &w.Structs[w.Core]
	for i := 0; i < int(TickRate*240); i++ {
		core.HP = core.MaxHP
		w.Step()
		if w.Phase != PhaseWave {
			t.Fatalf("phase %v at %.0fs with %d of the wave alive", w.Phase, w.WaveTime, w.waveCreeps())
		}
	}
}

func TestASurvivorBackAtTheBaseIsShieldedForAWhile(t *testing.T) {
	w := newBare(9)
	p, _ := w.Join("ana", "ana@example")
	w.Step()
	w.hurtPlayer(p, 1e6, "")
	if !run(w, TickRate*int(Difficulties[DiffNormal].Revive+2), func() bool { return p.Alive }) {
		t.Fatal("never back at the base")
	}
	w.hurtPlayer(p, 1e6, "")
	p.slow(5)
	p.stun(5)
	if !p.Alive || p.HP != p.HPCap() || p.slowLeft > 0 || p.Stunned() {
		t.Fatalf("shield let through: alive %v, hp %.0f, slowed %.1f, stunned %v", p.Alive, p.HP, p.slowLeft, p.Stunned())
	}
	run(w, TickRate*spawnShield+1, func() bool { return false })
	if w.hurtPlayer(p, 10, ""); p.HP == p.MaxHP {
		t.Fatal("still shielded after the shield ran out")
	}
}

// The creeps-left count is the wave's, wherever its creeps are: to spawn and alive, not
// guards, and on a tenth wave the wanderers until they rush, the rush itself while none are
// about.
func TestCreepsLeftCountsWhatHoldsTheWave(t *testing.T) {
	w := newBare(3)
	w.Phase = PhaseWave
	w.Queue, w.QueueHead = make([]Spawn, 3), 1
	w.SpawnCreep(CWalker, 10, 10)
	w.SpawnCreep(CWalker, 200, 200)
	w.SpawnCreep(CWalker, 30, 30)
	w.Creeps[len(w.Creeps)-1].Home = 1
	w.SpawnCreep(CWalker, 40, 40)
	w.Creeps[len(w.Creeps)-1].Wander = true
	if n := w.creepsLeft(w.waveCreeps()); n != 4 {
		t.Fatalf("left %d, want 2 to spawn + 2 alive", n)
	}
	w.rushAt = 5
	if n := w.creepsLeft(w.waveCreeps()); n != 5 {
		t.Fatalf("left %d before the rush, want the wanderer too", n)
	}
	// Everything dead before the rush: the wave holds, and so does the count.
	w.Creeps = w.Creeps[:0]
	w.Queue, w.QueueHead = []Spawn{{At: 1e9}}, 1
	w.WaveTime = 0
	w.Step()
	if w.Phase != PhaseWave || w.CreepsLeft != 1 {
		t.Fatalf("phase %d with %d left while the rush is to come", w.Phase, w.CreepsLeft)
	}
	w.rushAt = 0
	w.Step()
	if w.Phase != PhaseBuild || w.CreepsLeft != 0 {
		t.Fatalf("phase %d with %d left once the wave is done", w.Phase, w.CreepsLeft)
	}
}

// The host's TAUNT_COOLDOWN is the wait after a taunt, held to its range, and a new game on
// the same host keeps it.
func TestTauntCooldownIsTheGames(t *testing.T) {
	w := newBare(7)
	p, _ := w.Join("ana", "ana@example")
	if got := w.TauntCooldown(); got != DefaultTauntCool {
		t.Fatalf("no choice: %v, want %v", got, DefaultTauntCool)
	}
	for _, c := range []struct{ set, want float32 }{{MinTauntCool, MinTauntCool}, {30, 30}, {1, MinTauntCool}, {500, MaxTauntCool}} {
		w.TauntCool, p.TauntCool = c.set, 0
		if err := w.Taunt(p, 0); err != nil {
			t.Fatal(err)
		}
		if p.TauntCool != c.want {
			t.Errorf("TauntCool %v: waits %v, want %v", c.set, p.TauntCool, c.want)
		}
	}
	w.TauntCool, p.TauntCool = MinTauntCool, 0
	if err := w.Taunt(p, 0); err != nil {
		t.Fatal(err)
	}
	for range MinTauntCool*TickRate + 1 {
		w.Step()
	}
	if err := w.Taunt(p, 0); err != nil {
		t.Errorf("after %ds: %v", MinTauntCool, err)
	}
	if nw := w.Restart(8); nw.TauntCool != MinTauntCool {
		t.Errorf("a restart's taunt cooldown: %v", nw.TauntCool)
	}
}
