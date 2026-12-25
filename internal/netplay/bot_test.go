package netplay

import (
	"context"
	"fmt"
	"math"
	"slices"
	"testing"
	"time"

	"taildefense/internal/game"
)

func TestTooManyBotsAreRefused(t *testing.T) {
	for _, n := range []int{-1, MaxBots + 1} {
		if s, err := Listen(ServerConfig{Addrs: []string{"127.0.0.1:0"}, Bots: n}); err == nil {
			s.Close()
			t.Fatalf("%d bots accepted", n)
		}
	}
}

// A host with bots: they come in once someone joins, after them, and play.
func TestBotsJoinAfterTheFirstPersonAndPlay(t *testing.T) {
	s, err := Listen(ServerConfig{Addrs: []string{"127.0.0.1:0"}, Seed: 5, Version: "test", Host: "box", LocalLogin: "me", LocalName: "me", Bots: 2})
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	if n := len(s.Info().Players); n != 0 {
		t.Fatalf("players before anyone joined: %v", s.Info().Players)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	c, wel, err := Dial(ctx, s.Addrs()[0], Hello{Name: "tester", Version: "test"})
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	if wel.You != 0 {
		t.Errorf("the first person is player %d, want 0", wel.You)
	}
	r := NewReplica(wel.W, wel.H, wel.Terrain, wel.You, wel.Seed)
	type start struct {
		x, y float32
		gold uint64
	}
	var at map[uint8]start
	deadline := time.After(8 * time.Second)
	for {
		select {
		case m := <-c.Msgs():
			if m.Err != nil {
				t.Fatal(m.Err)
			}
			if m.Type != MsgFrame {
				continue
			}
			if err := r.Apply(m.Payload); err != nil {
				t.Fatal(err)
			}
			if !r.Synced || len(r.Players) < 3 {
				continue
			}
			if at == nil {
				at = map[uint8]start{}
				for _, p := range r.Players {
					if p.ID != r.You {
						at[p.ID] = start{p.X, p.Y, p.Gold}
					}
				}
			}
			acted := 0
			for _, p := range r.Players {
				if s0, ok := at[p.ID]; ok && (p.X != s0.x || p.Y != s0.y || p.Gold != s0.gold) {
					acted++
				}
			}
			if acted == 2 {
				in := s.Info()
				if !slices.Contains(in.Players, "bot-1") || !slices.Contains(in.Players, "bot-2") || !slices.Contains(in.Players, "tester") {
					t.Errorf("info players %v", in.Players)
				}
				return
			}
		case <-deadline:
			t.Fatalf("the bots did nothing: players %+v", r.Players)
		}
	}
}

// A bot in a game with people readies as soon as everyone else is, and never pings.
func TestALiveBotFollowsTheTeam(t *testing.T) {
	w := game.NewGame(9, game.DiffNormal)
	me, _ := w.Join("me", "me@x")
	pl, _ := w.Join("bot-1", "bot-1@bots")
	pl.Bot = true
	b := NewBot(pl.ID, 9)
	b.Live = true
	w.SetReady(me, true)
	act := func() {
		b.Act(w, func(c Cmd) {
			if c.Op == OpPing {
				t.Fatalf("tick %d: a live bot pinged", w.Tick)
			}
			_, _ = Exec(w, pl, c)
		})
		w.Step()
	}
	for i := 0; i < 2*game.TickRate/think; i++ { // two looks
		act()
	}
	if !pl.Ready {
		t.Fatal("the bot was not ready once the team was")
	}
	for i := 0; i < 5*60*game.TickRate && w.Phase != game.PhaseOver; i++ {
		act()
	}
}

// A break ends once the people are ready, however many bots play beside them: the bots do not
// wait for one another. Two bots that did ran the long break after wave 5 nearly to its end,
// unless one of them was in a hurry, so it is played on several seeds.
func TestLiveBotsDoNotWaitForEachOther(t *testing.T) {
	for n := 1; n <= MaxBots; n++ {
		for seed := uint64(1); seed <= 4; seed++ {
			w := game.NewGame(seed, game.DiffNormal)
			me, _ := w.Join("me", "me@x")
			var bots []*Bot
			for i := range n {
				pl, _ := w.Join(fmt.Sprintf("bot-%d", i+1), fmt.Sprintf("bot-%d@bots", i+1))
				pl.Bot = true
				b := NewBot(pl.ID, seed)
				b.Live = true
				bots = append(bots, b)
			}
			const long = 60
			w.Wave, w.PhaseLeft = 5, long
			play := func() {
				for _, b := range bots {
					pl := w.Players[b.ID]
					b.Act(w, func(c Cmd) { _, _ = Exec(w, pl, c) })
				}
				w.Step()
			}
			// The person looks about first: no bot takes the team's word for theirs.
			for range 2 * game.TickRate {
				play()
			}
			if w.PhaseLeft < long-3 {
				t.Fatalf("%d bots, seed %d: the break was cut to %.1f s with the person not ready", n, seed, w.PhaseLeft)
			}
			w.SetReady(me, true)
			ticks := 0
			for w.PhaseLeft > 3 && w.Phase == game.PhaseBuild {
				play()
				ticks++
			}
			if s := float64(ticks) / game.TickRate; s > 1 {
				t.Errorf("%d bots, seed %d: the last 3 s came %.1f s after the person was ready", n, seed, s)
			}
		}
	}
}

// A wall knocked down in a wave is put back by a bot with the gold for it, before the break.
func TestABotRebuildsInAWave(t *testing.T) {
	w := game.NewGame(9, game.DiffNormal)
	me, _ := w.Join("me", "me@x")
	pl, _ := w.Join("bot-1", "bot-1@bots")
	b := NewBot(pl.ID, 9)
	w.SetReady(me, true)
	w.SetReady(pl, true)
	for i := 0; i < 120*game.TickRate && w.Phase != game.PhaseWave; i++ {
		w.Step()
	}
	if w.Phase != game.PhaseWave {
		t.Fatal("no wave")
	}
	wall := -1
	for i := range w.Structs {
		if w.Structs[i].Kind == game.SWall && w.Structs[i].Alive {
			wall = i
			break
		}
	}
	w.Structs[wall].HP = 0
	w.Step()
	if !w.Structs[wall].Ghost {
		t.Fatal("no ghost")
	}
	pl.Gold = 1000
	fixed := false
	for i := 0; i < 20*game.TickRate && w.Phase == game.PhaseWave && !fixed; i++ {
		b.Act(w, func(c Cmd) {
			if _, err := Exec(w, pl, c); c.Op == OpFixAll && err == nil {
				fixed = true
			}
		})
		w.Step()
	}
	if !fixed || w.Structs[wall].Ghost {
		t.Fatalf("not rebuilt in the wave: fixed %v, phase %v", fixed, w.Phase)
	}
}

// While the team waits for Rebuild all a bot does not press it, and it does once the wait is
// over.
func TestABotWaitsForRebuildAll(t *testing.T) {
	w := game.NewGame(9, game.DiffNormal)
	me, _ := w.Join("me", "me@x")
	pl, _ := w.Join("bot-1", "bot-1@bots")
	b := NewBot(pl.ID, 9)
	w.SetReady(me, true)
	w.SetReady(pl, true)
	for i := 0; i < 120*game.TickRate && w.Phase != game.PhaseWave; i++ {
		w.Step()
	}
	wall := -1
	for i := range w.Structs {
		if w.Structs[i].Kind == game.SWall && w.Structs[i].Alive {
			wall = i
			break
		}
	}
	w.Structs[wall].HP = 0
	w.Step()
	me.Gold, pl.Gold = 1000, 1000
	w.Structs[w.Core].HP = w.Structs[w.Core].MaxHP / 2
	if _, err := Exec(w, me, Cmd{Op: OpFixAll}); err != nil {
		t.Fatal(err)
	}
	// Knocked down again at once: the bot sees a ghost it may not put back yet.
	if si := w.StructAt(int(w.Structs[wall].X), int(w.Structs[wall].Y)); si >= 0 {
		w.Structs[si].HP = 0
	}
	w.Step()
	w.FixAt = w.Tick + 8*game.TickRate // the wait cut short, to end within the wave
	pressed, fixed := 0, false
	for i := 0; i < 30*game.TickRate && w.Phase == game.PhaseWave && !fixed; i++ {
		wait := w.FixWait()
		b.Act(w, func(c Cmd) {
			if c.Op != OpFixAll {
				_, _ = Exec(w, pl, c)
				return
			}
			if wait > 0 {
				pressed++
			}
			_, err := Exec(w, pl, c)
			fixed = err == nil
		})
		w.Step()
	}
	if pressed > 0 || !fixed {
		t.Fatalf("pressed %d times while the team waited; fixed after %v, phase %v", pressed, fixed, w.Phase)
	}
}

// A weapon a teammate drops is picked up by a bot with a hand free for it.
func TestABotPicksUpADroppedWeapon(t *testing.T) {
	w := game.NewGame(9, game.DiffNormal)
	me, _ := w.Join("me", "me@x")
	pl, _ := w.Join("bot-1", "bot-1@bots")
	b := NewBot(pl.ID, 9)
	b.Live = true
	me.Weapons[game.WRifle] = game.WeaponState{Owned: true, Ammo: 4}
	if err := w.DropWeapon(me, game.WRifle); err != nil {
		t.Fatal(err)
	}
	if !w.CanTake(pl, game.WRifle) {
		t.Fatal("the bot already has a rifle")
	}
	for i := 0; i < 20*game.TickRate && len(w.Guns) > 0; i++ {
		b.Act(w, func(c Cmd) { _, _ = Exec(w, pl, c) })
		w.Step()
	}
	if len(w.Guns) > 0 || !pl.Weapons[game.WRifle].Owned {
		t.Fatalf("the rifle is still on the ground: %d there, bot order %d at %.1f,%.1f", len(w.Guns), pl.Order.Kind, pl.X, pl.Y)
	}
}

// A bot offered a choice of two takes the later kind, as it ranks guns, and the other is lost;
// right after a search, with nothing awake near, it searches deeper there; and wounded, it
// treats it with a medkit.
func TestABotChoosesAWeaponSearchesDeeperAndTreatsAWound(t *testing.T) {
	w := game.NewGame(9, game.DiffNormal)
	w.Join("me", "me@x")
	pl, _ := w.Join("bot-1", "bot-1@bots")
	b := NewBot(pl.ID, 9)
	b.Live = true
	// One choice in six a bot lets run out: laid out again until it picks, short of the time-out.
	for try, picked := 0, false; try < 10 && !picked; try++ {
		pl.Offer, pl.OfferLeft = [2]game.WeaponKind{game.WRifle, game.WShotgun}, game.OfferTime()
		for i := 0; i < int(game.OfferTime()*game.TickRate)-2 && pl.Offering(); i++ {
			b.Act(w, func(c Cmd) { _, _ = Exec(w, pl, c) })
			w.Step()
		}
		picked = !pl.Offering()
	}
	if pl.Offering() || !pl.Weapons[game.WRifle].Owned || pl.Weapons[game.WShotgun].Owned || len(w.Guns) != 0 {
		t.Fatalf("offering %v, rifle %v, shotgun %v, %d on the ground", pl.Offering(), pl.Weapons[game.WRifle].Owned, pl.Weapons[game.WShotgun].Owned, len(w.Guns))
	}
	// A searched site the bot stands at, its window to search deeper open, the creeps all gone.
	for i := range w.Creeps {
		w.Creeps[i].HP = 0
	}
	w.Step()
	si := -1
	for i := range w.Sites {
		if s := &w.Sites[i]; s.Kind == game.SiteHouse {
			si = i
			s.Searched = true
			pl.X, pl.Y = s.SX, s.SY
			break
		}
	}
	w.SecondLoot = game.SecondLootAlways
	deeper := false
	for try := 0; try < 20 && !deeper; try++ {
		pl.DeeperSite, pl.DeeperLeft = si+1, game.DeeperWindow()
		for i := 0; i < int(game.DeeperWindow()*game.TickRate)-2 && !deeper; i++ {
			b.Act(w, func(c Cmd) { _, _ = Exec(w, pl, c) })
			deeper = pl.Order.Kind == game.OrderLoot && pl.Order.Deeper
			w.Step()
		}
	}
	if !deeper {
		t.Fatal("the bot never searched deeper")
	}
	pl.Wounds, pl.Medkits, pl.Hurt, pl.HP = 1, 1, 0, pl.MaxHP*.8
	for i := 0; i < 10*game.TickRate && pl.Wounds > 0; i++ {
		b.Act(w, func(c Cmd) { _, _ = Exec(w, pl, c) })
		w.Step()
	}
	if pl.Wounds > 0 || pl.Medkits > 0 {
		t.Fatalf("the bot left its wound: %d wounds, %d medkits", pl.Wounds, pl.Medkits)
	}
}

// Three bots and a teammate down: one revives, the others guard, and the teammate gets up.
func TestOneBotRevivesAndTheOthersGuard(t *testing.T) {
	w := game.NewGame(9, game.DiffNormal)
	me, _ := w.Join("me", "me@x")
	var bots []*Bot
	for i := range 3 {
		pl, _ := w.Join(fmt.Sprintf("bot-%d", i+1), fmt.Sprintf("bot-%d@bots", i+1))
		bots = append(bots, NewBot(pl.ID, 9))
	}
	w.Step()
	me.Alive, me.HP, me.Respawn = false, 0, 60
	revived := false
	for i := 0; i < 15*game.TickRate && !me.Alive; i++ {
		for _, b := range bots {
			pl := w.Players[b.ID]
			b.Act(w, func(c Cmd) { _, _ = Exec(w, pl, c) })
		}
		n := 0
		for _, b := range bots {
			if o := w.Players[b.ID].Order; o.Kind == game.OrderRevive && o.Mate == int(me.ID) {
				n++
			}
		}
		if n > 1 {
			t.Fatalf("tick %d: %d bots reviving at once", w.Tick, n)
		}
		revived = revived || n == 1
		w.Step()
	}
	if !revived || !me.Alive {
		t.Fatalf("revive ordered %v, up %v", revived, me.Alive)
	}
}

// A radio game's caller walks past what it cannot see: a guard awake in a house it is
// outside of, at night, is hidden to its shots, so an attack order on it would be dropped
// every tick and the caller would never get to the mast.
func TestTheCallerWalksPastAGuardHiddenInAHouse(t *testing.T) {
	w := game.NewGameEvac(5, game.DiffHard, game.EvacModeRadio)
	mi, ok := w.RadioMast()
	if !ok {
		t.Fatal("no mast")
	}
	w.Wave, w.LastWave = 16, 16
	w.Phase, w.PhaseLeft = game.PhaseWave, 1e6 // night: every break is day
	w.Weather, w.WeatherAmt = game.WClear, 0
	w.Creeps = w.Creeps[:0]
	w.Evac = game.Evac{Stage: game.EvacRadio, Left: 1e6}
	_, _ = w.Join("me", "me@x") // not the last one standing, who holds out at the generator
	p, _ := w.Join("bot-1", "bot-1@bots")
	p.Bot = true // the caller
	w.Step()     // in at the base, then put where the test wants it
	hi := -1
	for i, s := range w.Sites {
		if s.Kind != game.SiteHouse || s.W < 4 || s.H < 4 {
			continue
		}
		cx, cy := float32(s.X)+float32(s.W)/2, float32(s.Y)+float32(s.H)/2
		bx, by := cx, float32(s.Y)+float32(s.H)+1.5
		if game.CanStand(w, bx, by) && game.CanStand(w, cx, cy) && by-cy < 6 {
			hi, p.X, p.Y = i, bx, by
			w.SpawnCreep(game.CWalker, cx, cy)
			break
		}
	}
	if hi < 0 {
		t.Fatal("no house with open ground below it")
	}
	c := &w.Creeps[0]
	c.HP, c.MaxHP, c.Asleep = 1e6, 1e6, false
	w.Step()
	if !w.HiddenTo(0, p.ID) {
		t.Fatal("the guard in the house should be hidden to the survivor outside it")
	}
	b := NewBot(p.ID, 5)
	var first *Cmd
	for i := 0; i < game.TickRate && first == nil; i++ {
		b.Act(w, func(c Cmd) {
			if first == nil {
				first = &c
			}
			_, _ = Exec(w, p, c)
		})
		w.Step()
	}
	if first == nil || first.Op != OpLoot || int(first.T) != mi {
		t.Errorf("the caller's first command is %+v: want the mast's switch, site %d", first, mi)
	}
}

// At the mast's foot the caller goes after a guard it cannot see near the mast: a spitter out
// of a Brutal night's little light hits it from there and starts its throw over, so the
// caller walks at it until its light shows it.
func TestTheCallerSeeksAGuardHiddenNearTheMast(t *testing.T) {
	w := game.NewGameEvac(5, game.DiffBrutal, game.EvacModeRadio)
	mi, _ := w.RadioMast()
	m := &w.Sites[mi]
	w.Wave, w.LastWave = 16, 16
	w.Phase, w.PhaseLeft = game.PhaseWave, 1e6 // night: every break is day
	w.Weather, w.WeatherAmt = game.WClear, 0
	w.Creeps = w.Creeps[:0]
	w.Evac = game.Evac{Stage: game.EvacRadio, Left: 1e6}
	_, _ = w.Join("me", "me@x") // not the last one standing, who holds out at the generator
	p, _ := w.Join("bot-1", "bot-1@bots")
	p.Bot = true // the caller
	w.Step()     // in at the base, then put where the test wants it
	p.X, p.Y = m.SX, m.SY
	w.Phase, w.PhaseLeft = game.PhaseWave, 1e6 // the join's step ended the empty wave
	var c *game.Creep
	for k := 0; k < 16 && c == nil; k++ {
		a := float64(k) / 16 * 2 * math.Pi
		x, y := m.SX+5*float32(math.Cos(a)), m.SY+5*float32(math.Sin(a))
		p.Aim = float32(a + math.Pi) // the flashlight away from it
		if !game.CanStand(w, x, y) || !w.SpawnCreep(game.CSpitter, x, y) {
			continue
		}
		c = &w.Creeps[0]
		c.HP, c.MaxHP, c.Asleep = 1e6, 1e6, false
		w.Step()
		if !w.HiddenTo(0, p.ID) {
			w.Creeps, c = w.Creeps[:0], nil
		}
	}
	if c == nil {
		t.Fatal("no dark ground near the mast for the spitter")
	}
	b := NewBot(p.ID, 5)
	var first *Cmd
	for i := 0; i < game.TickRate && first == nil; i++ {
		b.Act(w, func(c Cmd) {
			if first == nil {
				first = &c
			}
			_, _ = Exec(w, p, c)
		})
		w.Step()
	}
	if first == nil || first.Op != OpMove || d2(first.X, first.Y, c.X, c.Y) > 1 {
		t.Errorf("the caller's first command is %+v: want a walk to the hidden spitter at %v,%v", first, c.X, c.Y)
	}
}
