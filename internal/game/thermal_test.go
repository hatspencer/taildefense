package game

import "testing"

// An evolved rifle in hand shows creeps' heat out to the rifle's reach, and its carrier may
// shoot what their own scope shows along a clear line; the rest of the team has to light it
// up first. A hidden creep in the carrier's reach is theirs, one behind a tree is not, one
// past the reach is not, a teammate without the evolved rifle in hand gets nothing, a second
// carrier only what their own scope reaches, and nobody anything once the carrier is down,
// aboard or holding another gun.
func TestThermalVisionTargetsForTheCarrier(t *testing.T) {
	w := NewGame(5, DiffHard)
	w.Phase, w.PhaseLeft = PhaseWave, 1e6 // night: every break is day
	for _, c := range w.Creeps {
		w.freeIDs = append(w.freeIDs, c.ID)
	}
	w.Creeps = w.Creeps[:0]
	w.Weather, w.WeatherAmt = WClear, 0
	p, _ := w.Join("ana", "ana@example")
	q, _ := w.Join("bo", "bo@example")
	p.X, p.Y = w.CoreX+60.5, w.CoreY+.5
	q.X, q.Y = p.X, p.Y+2
	for y := int(p.Y) - 1; y <= int(q.Y)+1; y++ {
		for x := int(p.X) - 20; x < int(p.X)+40; x++ {
			w.Terrain[y*w.W+x] = TGrass
		}
	}
	p.Cur, q.Cur = WRifle, WPistol
	p.Weapons[WRifle].Evo = 1
	w.SpawnCreep(CWalker, p.X+20, p.Y)
	c := &w.Creeps[0]
	c.HP, c.MaxHP, c.Asleep = 1e6, 1e6, true
	look := func() {
		w.discover()
		w.grid.build(w.Creeps)
		w.indexCreeps()
	}
	pi, qi := int8(p.ID), int8(q.ID)
	look()
	if !w.hidden(c) {
		t.Fatal("the creep should be out of the team's sight, for thermal vision to matter")
	}
	if w.hiddenTo(c, pi) {
		t.Fatal("the carrier's scope does not show a creep in the rifle's reach")
	}
	if got := w.nearestSeen(p, 28); got != 0 {
		t.Fatalf("the carrier's gun did not take the warm creep: %d", got)
	}
	w.hitscan(pi, p.X, p.Y, 0, 28, 10, 0, 0, 0, plainShot)
	if c.HP >= 1e6 {
		t.Fatal("the carrier's shot went through the warm creep")
	}
	c.HP = 1e6
	p.Order = Order{Kind: OrderAttack, Target: c.ID}
	if got := w.act(p, Stats{Range: 28}); got != 0 {
		t.Fatalf("the carrier's attack order on the warm creep returned %d", got)
	}

	// A teammate without the evolved rifle in hand can't shoot what the carrier's scope shows.
	if !w.hiddenTo(c, qi) || w.nearestSeen(q, 28) >= 0 {
		t.Fatal("a teammate without the scope took the warm creep")
	}
	w.hit(0, 10, qi, 1)
	if c.HP < 1e6 {
		t.Fatal("a teammate's hit landed on the warm creep")
	}
	q.Order = Order{Kind: OrderAttack, Target: c.ID}
	if got := w.act(q, Stats{Range: 28}); got >= 0 || q.Order.Kind != OrderIdle {
		t.Fatalf("a teammate's attack order on the warm creep: shot %d, order %v", got, q.Order.Kind)
	}

	// With a tree in the way the carrier's gun holds and the attack order walks round it, as
	// for a creep in sight.
	tree := int(p.Y)*w.W + int(p.X) + 10
	w.Terrain[tree] = TTree
	look()
	if got := w.nearestSeen(p, 28); got >= 0 {
		t.Fatalf("the carrier's gun took the warm creep through a tree: %d", got)
	}
	p.Order = Order{Kind: OrderAttack, Target: c.ID}
	if got := w.act(p, Stats{Range: 28}); got >= 0 || p.Order.Kind != OrderAttack {
		t.Fatalf("an attack order behind a tree: shot %d, order %v", got, p.Order.Kind)
	}
	w.Terrain[tree] = TGrass
	p.X, p.Y, p.Order = w.CoreX+60.5, w.CoreY+.5, Order{}

	// A second carrier out of reach of the creep doesn't get it from the first one's scope.
	q.Cur, q.Weapons[WRifle].Evo = WRifle, 2
	q.X, q.Y = p.X-15, p.Y
	look()
	if !w.hiddenTo(c, qi) || w.nearestSeen(q, 40) >= 0 {
		t.Fatal("a second carrier took a creep only the first one's scope reaches")
	}
	q.X = p.X + 1
	look()
	if w.hiddenTo(c, qi) || w.nearestSeen(q, 28) != 0 {
		t.Fatal("a second carrier did not take a creep in their own scope")
	}
	q.Cur, q.Weapons[WRifle].Evo, q.X, q.Y = WPistol, 0, p.X, p.Y+2

	for _, k := range []struct {
		what string
		set  func()
	}{
		{"past the rifle's reach", func() { c.X = p.X + Weapons[WRifle].Range + 1 }},
		{"past the rifle's reach in fog", func() { w.Weather, w.WeatherAmt, c.X = WFog, 1, p.X+22 }},
		{"without the evolution", func() { p.Weapons[WRifle].Evo = 0 }},
		{"with another gun in hand", func() { p.Cur = WPistol }},
		{"with the carrier down", func() { p.Alive = false }},
		{"with the carrier aboard", func() { p.Aboard = true }},
	} {
		k.set()
		look()
		if !w.hiddenTo(c, pi) || !w.hiddenTo(c, qi) || w.nearestSeen(p, 40) >= 0 {
			t.Errorf("%s: the creep was taken", k.what)
		}
		c.X, w.Weather, w.WeatherAmt = p.X+20, WClear, 0
		p.Weapons[WRifle].Evo, p.Cur, p.Alive, p.Aboard = 1, WRifle, true, false
		look()
		if w.hiddenTo(c, pi) {
			t.Fatalf("%s: thermal vision did not come back", k.what)
		}
	}
	// Fog shortens thermal vision with the guns: 20 tiles is within it, at 75%.
	w.Weather, w.WeatherAmt = WFog, 1
	look()
	if w.hiddenTo(c, pi) {
		t.Fatal("thermal vision lost a creep inside the fog-shortened reach")
	}

	// By day nothing is hidden, thermal vision or not.
	day := NewGame(5, DiffNormal)
	day.discover()
	if day.hiddenTo(&Creep{X: day.CoreX + 200, Y: day.CoreY}, -1) {
		t.Fatal("a creep hidden by day")
	}
}
