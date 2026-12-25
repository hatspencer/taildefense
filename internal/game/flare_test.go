package game

import (
	"bytes"
	"encoding/json"
	"errors"
	"io/fs"
	"os"
	"testing"
)

// flareWorld is a game on difficulty d with nobody about but survivor ana, on open ground well
// out from the base, with three flares.
func flareWorld(t *testing.T, d Difficulty) (*World, *Player) {
	t.Helper()
	w := free(NewGame(5, d))
	w.Phase, w.PhaseLeft = PhaseWave, 1e6
	w.Queue, w.QueueHead = nil, 0
	for _, c := range w.Creeps {
		w.freeIDs = append(w.freeIDs, c.ID)
	}
	w.Creeps = w.Creeps[:0]
	p := mustJoin(t, w, "ana")
	p.X, p.Y = w.CoreX+50, w.CoreY
	for y := int(p.Y) - 30; y <= int(p.Y)+30; y++ {
		for x := int(p.X) - 32; x <= int(p.X)+32; x++ {
			if i := y*w.W + x; w.structAt[i] < 0 {
				w.Terrain[i] = TGrass
			}
		}
	}
	// No ruin's room in the way of the light.
	for i := range w.Sites {
		if s := &w.Sites[i]; s.X < int16(p.X)+32 && s.X+int16(s.W) > int16(p.X)-32 && s.Y < int16(p.Y)+32 && s.Y+int16(s.H) > int16(p.Y)-32 {
			s.X, s.Y, s.W, s.H = 1, 1, 1, 1
		}
	}
	w.flowDirt = true
	p.MaxHP, p.HP = 1e6, 1e6
	p.Flares = 3
	return w, p
}

// put sets a walker down at x, y that nothing kills.
func put(t *testing.T, w *World, x, y float32) uint16 {
	t.Helper()
	if !w.SpawnCreep(CWalker, x, y) {
		t.Fatal("no walker")
	}
	c := &w.Creeps[len(w.Creeps)-1]
	c.HP, c.MaxHP = 1e6, 1e6
	return c.ID
}

func TestFlaresAreSoldAtTheArmory(t *testing.T) {
	for d := range NumDifficulties {
		w := NewGame(5, d)
		p := mustJoin(t, w, "ana")
		if p.Flares != 0 {
			t.Fatalf("%s: starts with %d flares", d, p.Flares)
		}
		p.Gold = 10000
		p.X, p.Y = w.CoreX+40, w.CoreY
		if err := w.BuyFlare(p); !errors.Is(err, errNotAtArmory) {
			t.Fatalf("%s: sold one out in the field: %v", d, err)
		}
		a := &w.Structs[w.Armory]
		p.X, p.Y = a.CX(), a.CY()+2
		price := d.FlarePrice()
		if d == DiffNormal && price != 100 || price != d.Price(100) {
			t.Fatalf("%s: a flare is %d gold", d, price)
		}
		for i := 1; i <= flareMax; i++ {
			if err := w.BuyFlare(p); err != nil || p.Flares != uint8(i) || p.Gold != 10000-int32(i)*price {
				t.Fatalf("%s: flare %d: %v, %d carried, %d gold", d, i, err, p.Flares, p.Gold)
			}
		}
		if err := w.BuyFlare(p); err == nil || p.Flares != flareMax || p.Gold != 10000-flareMax*price {
			t.Fatalf("%s: sold a fourth: %v", d, err)
		}
		p.Flares, p.Gold = 0, price-1
		if err := w.BuyFlare(p); !errors.Is(err, errBroke) || p.Flares != 0 {
			t.Fatalf("%s: sold for too little: %v", d, err)
		}
	}
}

func TestAFlareBurnsWhereItWasDroppedForItsTime(t *testing.T) {
	w, p := flareWorld(t, DiffHard)
	x, y := p.X, p.Y
	if err := w.DropFlare(p); err != nil || p.Flares != 2 {
		t.Fatalf("%v, %d left", err, p.Flares)
	}
	// A double press spends one.
	w.Step()
	if err := w.DropFlare(p); err == nil || p.Flares != 2 {
		t.Fatalf("a double press dropped two: %v, %d left", err, p.Flares)
	}
	p.X += 10
	n := 1
	for ; w.burningFlares() > 0; n++ {
		if e := w.Effects[0]; e.X != x || e.Y != y {
			t.Fatalf("the flare is at %v,%v, dropped at %v,%v", e.X, e.Y, x, y)
		}
		if n > TickRate*60 {
			t.Fatal("the flare never goes out")
		}
		w.Step()
		if err := w.Check(); err != nil {
			t.Fatal(err)
		}
	}
	if n < TickRate*flareBurn-2 || n > TickRate*flareBurn+2 {
		t.Fatalf("it burnt %d ticks, want %d", n, TickRate*flareBurn)
	}
}

func TestWhoCannotDropAFlare(t *testing.T) {
	for _, c := range []struct {
		what string
		set  func(w *World, p *Player)
	}{
		{"none carried", func(w *World, p *Player) { p.Flares = 0 }},
		{"down", func(w *World, p *Player) { p.Alive = false }},
		{"aboard the Huey", func(w *World, p *Player) { p.Alive, p.Aboard = false, true }},
		{"stunned", func(w *World, p *Player) { p.stunLeft = 1 }},
		{"held", func(w *World, p *Player) { p.held = true }},
		{"thrown", func(w *World, p *Player) { p.fly = 1 }},
		{"the game over", func(w *World, p *Player) { w.Phase = PhaseOver }},
		{"too many burning", func(w *World, p *Player) {
			for range flareMost {
				w.Effects = append(w.Effects, Effect{Kind: EffFlare, X: p.X, Y: p.Y, R: flareRadius, Left: 9, Total: flareBurn})
			}
		}},
	} {
		w, p := flareWorld(t, DiffHard)
		c.set(w, p)
		was, burning := p.Flares, w.burningFlares()
		if err := w.DropFlare(p); err == nil || p.Flares != was || w.burningFlares() != burning {
			t.Errorf("%s: err %v, %d flares of %d, %d burning", c.what, err, p.Flares, was, w.burningFlares())
		}
	}
}

func TestFlaresOutlastBeingDownAndEndWithTheGame(t *testing.T) {
	w, p := flareWorld(t, DiffHard)
	if err := w.DropFlare(p); err != nil {
		t.Fatal(err)
	}
	p.HP = 1
	w.hurtPlayer(p, 1e9, "")
	if p.Alive || p.Flares != 2 {
		t.Fatalf("alive %v with %d flares", p.Alive, p.Flares)
	}
	w.respawn(p)
	if p.Flares != 2 {
		t.Fatalf("back with %d flares", p.Flares)
	}
	nw := w.Restart(6)
	if nw.Players[0].Flares != 0 || nw.burningFlares() != 0 {
		t.Fatalf("a new game starts with %d flares and %d burning", nw.Players[0].Flares, nw.burningFlares())
	}
}

// At night and in thick weather fog a creep out of everybody's sight shows by a flare's light,
// and can be shot, as far as the light reaches; the ground there is found, and dark again when
// the flare is out.
func TestAFlareGivesSight(t *testing.T) {
	w, p := flareWorld(t, DiffBrutal)
	w.Weather, w.WeatherAmt = WFog, 1
	in, out := put(t, w, p.X+flareRadius-1, p.Y), put(t, w, p.X+flareRadius+2, p.Y)
	w.Creeps[0].Asleep, w.Creeps[1].Asleep = true, true
	at := func(id uint16) *Creep { return &w.Creeps[w.byID[id]] }
	fx, fy := int(p.X), int(p.Y)+flareRadius-1
	p.Aim = 3
	w.discover()
	if !w.hidden(at(in)) || w.Seen.Has(fy*w.W+fx) {
		t.Fatal("it is no night out there")
	}
	if err := w.DropFlare(p); err != nil {
		t.Fatal(err)
	}
	// Seen by its light alone: whoever dropped it is long gone.
	p.X -= 30
	w.discover()
	if w.HiddenTo(int(w.byID[in]), p.ID) || !w.hidden(at(out)) {
		t.Fatalf("inside the light hidden %v, outside it %v", w.hidden(at(in)), w.hidden(at(out)))
	}
	if !w.Seen.Has(fy*w.W + fx) {
		t.Fatal("the lit ground is not found")
	}
	w.Effects = w.Effects[:0]
	w.discover()
	if !w.hidden(at(in)) || !w.Seen.Has(fy*w.W+fx) {
		t.Fatal("the light stayed, or the ground was lost, when the flare went out")
	}
}

func TestAFlareDrawsTheWanderersNearItAndNothingElse(t *testing.T) {
	w, p := flareWorld(t, DiffNormal)
	x, y := p.X, p.Y
	if err := w.DropFlare(p); err != nil {
		t.Fatal(err)
	}
	p.Alive, p.Respawn = false, 1e6 // nobody to go for
	near, second := put(t, w, x+18, y), put(t, w, x-18, y+3)
	far, guard, wave := put(t, w, x+29, y), put(t, w, x, y+12), put(t, w, x+3, y+22)
	// Out of its way: a wall across the straight way, with ground round it.
	for dy := -4; dy <= 4; dy++ {
		w.Terrain[(int(y)+dy)*w.W+int(x)+9] = TRock
	}
	at := func(id uint16) *Creep { return &w.Creeps[w.byID[id]] }
	for _, id := range []uint16{near, second, far} {
		at(id).Wander, at(id).think, at(id).HX, at(id).HY = true, 1e6, at(id).X, at(id).Y
	}
	at(guard).Home, at(guard).Asleep = 1, true
	d := func(id uint16) float32 { c := at(id); return sqrt32((c.X-x)*(c.X-x) + (c.Y-y)*(c.Y-y)) }
	w0 := *at(wave)
	for range TickRate * 25 {
		w.stepFlares()
		w.updateFlow()
		w.grid.build(w.Creeps)
		w.stepCreeps()
	}
	if d(near) > flareNear+2 || d(second) > flareNear+2 {
		t.Errorf("the wanderers are %.1f and %.1f tiles off", d(near), d(second))
	}
	if d(far) < 28 || d(guard) != 12 {
		t.Errorf("drew the wanderer out of reach to %.1f or the guard to %.1f", d(far), d(guard))
	}
	// The wave's creep walks as it would without the flare.
	w2, _ := flareWorld(t, DiffNormal)
	w2.Players[0].Alive, w2.Players[0].Respawn = false, 1e6
	for dy := -4; dy <= 4; dy++ {
		w2.Terrain[(int(y)+dy)*w.W+int(x)+9] = TRock
	}
	w2.Creeps = append(w2.Creeps, w0)
	w2.byID[w0.ID] = 0
	for range TickRate * 25 {
		w2.updateFlow()
		w2.grid.build(w2.Creeps)
		w2.stepCreeps()
	}
	if a, b := at(wave), &w2.Creeps[0]; abs32(a.X-b.X)+abs32(a.Y-b.Y) > 1 {
		t.Errorf("the wave's creep is at %.1f,%.1f, without a flare at %.1f,%.1f", a.X, a.Y, b.X, b.Y)
	}
	// Out, it lets go of them: they wander on from where they stand.
	w.Effects = w.Effects[:0]
	w.flares.dirty = true
	c := at(near)
	hx, hy := c.X, c.Y
	w.stepCreeps()
	if w.flares.on || c.HX != hx || c.HY != hy {
		t.Errorf("after it: on %v, wandering to %.1f,%.1f from %.1f,%.1f", w.flares.on, c.HX, c.HY, hx, hy)
	}
}

// With several burning each wanderer goes for the nearest, and one walled off from it stays.
func TestSeveralFlares(t *testing.T) {
	w, p := flareWorld(t, DiffNormal)
	x, y := p.X, p.Y
	for _, dx := range []float32{-20, 20} {
		p.X, p.flareFree = x+dx, 0
		if err := w.DropFlare(p); err != nil {
			t.Fatal(err)
		}
	}
	p.Alive, p.Respawn = false, 1e6
	a, b := put(t, w, x-6, y), put(t, w, x+6, y)
	at := func(id uint16) *Creep { return &w.Creeps[w.byID[id]] }
	at(a).Wander, at(b).Wander = true, true
	// b shut in on all sides.
	for d := -2; d <= 2; d++ {
		for _, q := range [][2]int{{d, -2}, {d, 2}, {-2, d}, {2, d}} {
			w.Terrain[(int(y)+q[1])*w.W+int(x)+6+q[0]] = TRock
		}
	}
	for range TickRate * 12 {
		w.grid.build(w.Creeps)
		w.stepCreeps()
	}
	if abs32(at(a).X-(x-20)) > flareNear+2 {
		t.Errorf("the one by the west flare is at %.1f, the flare at %.1f", at(a).X, x-20)
	}
	if abs32(at(b).X-(x+6)) > 2 {
		t.Errorf("the one shut in got out to %.1f", at(b).X)
	}
}

// Small finds are now and then a flare, never past what one carries, and nothing better than a
// small find ever is.
func TestLootGivesFlares(t *testing.T) {
	w := New(9)
	p := mustJoin(t, w, "lu")
	n := 0
	for i := range 2000 {
		r := Rarity(i % int(NumRarities))
		was, gold := p.Flares, p.Gold
		what := w.grant(p, r, Favor(i%2)*FavorTools)
		if p.Flares > flareMax || p.Flares < was {
			t.Fatalf("%d flares after %d", p.Flares, was)
		}
		if p.Flares > was {
			if r != Common || what != "a flare" || p.Gold != gold {
				t.Fatalf("a %v find gave a flare: %q", r, what)
			}
			n++
			if p.Flares == flareMax {
				p.Flares = 0
			}
		}
	}
	if n < 20 || n > 150 {
		t.Fatalf("%d flares in 400 small finds", n)
	}
}

const flareFixture = "../../web/test/flare-fixture.json"

// What flares light, on a small map with a house and a ruin, is what the page lights
// (web/src/vision.ts, tried on the same fixture by web/test/flare.mts), so both show the same
// creeps. The fixture is rewritten with the golden game.
func TestFlareLightMatchesThePage(t *testing.T) {
	w := &World{W: 72, H: 48, Sites: []Site{
		{Kind: SiteHouse, X: 20, Y: 14, W: 9, H: 7},
		{Kind: SiteHouse, X: 44, Y: 20, W: 8, H: 8},
		{Kind: SiteCar, X: 10, Y: 30, W: 2, H: 3},
	}}
	// One in the open by the first house, one inside the second, one at the edge of the map.
	for _, f := range [][2]float32{{17.375, 22.25}, {47.5, 23.125}, {70.875, 1.5}} {
		w.Effects = append(w.Effects, Effect{Kind: EffFlare, X0: f[0], Y0: f[1], X: f[0], Y: f[1], R: flareRadius, Left: 9, Total: flareBurn})
	}
	w.rooms = w.roomGrid()
	w.Seen, w.lit = make(Seen, (w.W*w.H+63)/64), make(Seen, (w.W*w.H+63)/64)
	w.lightFlares()
	type site struct {
		Kind int   `json:"kind"`
		X    int16 `json:"x"`
		Y    int16 `json:"y"`
		W    int16 `json:"w"`
		H    int16 `json:"h"`
	}
	fix := struct {
		W      int          `json:"w"`
		H      int          `json:"h"`
		R      float32      `json:"r"`
		Sites  []site       `json:"sites"`
		Flares [][2]float32 `json:"flares"`
		Lit    []string     `json:"lit"`
	}{W: w.W, H: w.H, R: flareRadius}
	for _, s := range w.Sites {
		fix.Sites = append(fix.Sites, site{int(s.Kind), int16(s.X), int16(s.Y), int16(s.W), int16(s.H)})
	}
	for _, e := range w.Effects {
		fix.Flares = append(fix.Flares, [2]float32{e.X, e.Y})
	}
	for y := range w.H {
		row := make([]byte, w.W)
		for x := range row {
			row[x] = '.'
			if w.lit.Has(y*w.W + x) {
				row[x] = '#'
			}
		}
		fix.Lit = append(fix.Lit, string(row))
	}
	got, err := json.MarshalIndent(fix, "", " ")
	if err != nil {
		t.Fatal(err)
	}
	got = append(got, '\n')
	old, err := os.ReadFile(flareFixture)
	if os.Getenv("TD_GOLDEN") == "update" || errors.Is(err, fs.ErrNotExist) {
		if err := os.WriteFile(flareFixture, got, 0o644); err != nil {
			t.Fatal(err)
		}
		return
	}
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(old, got) {
		t.Fatalf("the ground flares light is not what %s holds: if the change is meant, delete it and run this test, and make web/src/vision.ts follow", flareFixture)
	}
}
