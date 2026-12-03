package game

import "testing"

// Throwing the mast's switch calls a crate down on the military base's helipad and the dead to
// the mast: a pack comes in out of sight and walks to it, the wanderers about it with them. The
// switch won't throw again while the set cools, and can once it has.
func TestTheMastCallsADropAndTheDead(t *testing.T) {
	w := free(New(5))
	w.PhaseLeft = 1e6
	mi, bi := -1, -1
	for i := range w.Sites {
		switch w.Sites[i].Kind {
		case SiteMast:
			mi = i
		case SiteBase:
			bi = i
		}
	}
	if mi < 0 || bi < 0 {
		t.Fatalf("mast %d, base %d", mi, bi)
	}
	m := &w.Sites[mi]
	p, _ := w.Join("ana", "ana@example")
	p.MaxHP, p.HP = 1e6, 1e6
	far := func(c *Creep) float32 { return hypot32(c.X-m.SX, c.Y-m.SY) }
	// Nothing about the mast to set the thrower back.
	for i := range w.Creeps {
		if far(&w.Creeps[i]) < 25 {
			w.Creeps[i].HP = 0
		}
	}
	w.reap()
	before := len(w.Creeps)
	p.X, p.Y = m.SX+1, m.SY+1
	if err := w.OrderLoot(p, mi); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < TickRate*int(SiteDefs[SiteMast].Search+2) && w.mast.call <= 0; i++ {
		w.Step()
	}
	if w.mast.call <= 0 || !m.Searched {
		t.Fatal("the switch wasn't thrown")
	}
	drops := 0
	for _, e := range w.Effects {
		if e.Kind == EffDrop && e.Lv == 1 {
			drops++
		}
	}
	if drops != 1 {
		t.Fatalf("%d drops called", drops)
	}
	called := map[uint16]float32{}
	for i := range w.Creeps {
		if c := &w.Creeps[i]; c.called {
			called[c.ID] = far(c)
		}
	}
	if len(w.Creeps)-before < mastPackLo || len(called) < mastPackLo {
		t.Fatalf("%d creeps came in, %d called", len(w.Creeps)-before, len(called))
	}
	for i := range w.Creeps {
		if c := &w.Creeps[i]; c.called && far(c) < mastNear-packSpread-1 && i >= before {
			t.Errorf("a creep of the pack came in %.0f from the mast", far(c))
		}
	}
	if err := w.OrderLoot(p, mi); err != errMastResting {
		t.Fatalf("thrown again while it cools: %v", err)
	}
	// The thrower goes back to the generator, out of the way; the pack walks to the mast.
	p.X, p.Y = w.CoreX, w.CoreY+6
	p.Order = Order{}
	for i := 0; i < TickRate*(mastCall-5); i++ {
		w.Step()
	}
	closer := 0
	for i := range w.Creeps {
		c := &w.Creeps[i]
		if d0, ok := called[c.ID]; ok && far(c) < d0-15 {
			closer++
		}
	}
	if closer*2 < len(called) {
		t.Errorf("only %d of %d called creeps closed in on the mast", closer, len(called))
	}
	// The crate is down on the helipad.
	px, py, where := w.radioDrop(m)
	if where != "the base" {
		t.Fatalf("the drop went to %s", where)
	}
	found := false
	for _, c := range w.Crates {
		if c.radioed && hypot32(c.X-px, c.Y-py) < 1 {
			found = true
		}
	}
	if !found {
		t.Fatal("no crate on the base's helipad")
	}
	for i := 0; i < TickRate*(mastRest-mastCall+5); i++ {
		w.Step()
	}
	for i := range w.Creeps {
		if w.Creeps[i].called {
			t.Fatal("still called after the mast went quiet")
		}
	}
	if m.Searched {
		t.Fatal("the switch never came back")
	}
}

// The radioed crate pays less gold than a wave's, the rest the same.
func TestTheRadioedCratePaysLess(t *testing.T) {
	gold := func(radioed bool) int32 {
		w := newBare(4)
		p := mustJoin(t, w, "ana")
		g := p.Gold
		w.openCrate(p, &Crate{radioed: radioed})
		return p.Gold - g
	}
	if a, b := gold(false), gold(true); b >= a || b <= 0 {
		t.Fatalf("a wave's crate pays %d, the radioed %d", a, b)
	}
}

// The base's armoury pays a jackpot and more; the bunker something rare or better.
func TestTheArmouryAndTheBunkerPay(t *testing.T) {
	w := New(7)
	for i := range w.Sites {
		s := &w.Sites[i]
		if s.Kind != SiteBase && s.Kind != SiteBunker {
			continue
		}
		w.Notes = nil
		p := mustJoin(t, w, map[SiteKind]string{SiteBase: "ana", SiteBunker: "bo"}[s.Kind])
		w.search(p, i)
		if len(w.Notes) == 0 {
			t.Fatalf("searching the %s said nothing", SiteDefs[s.Kind].lower())
		}
		t.Log(w.Notes[len(w.Notes)-1].Text)
	}
}
