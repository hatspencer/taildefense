package game

import (
	"math"
	"strings"
	"testing"
)

// searchedSite is a quiet site in a bare world that p has just searched: a car wreck, its window
// to search deeper open.
func searchedSite(t *testing.T, w *World, p *Player) int {
	t.Helper()
	for i := range w.Sites {
		s := &w.Sites[i]
		if s.Kind != SiteCar || s.Guards > 0 || s.Searched {
			continue
		}
		// Beside the wreck, where it is searched from.
		x, y, ok := float32(0), float32(0), false
		for a := 0; a < 32 && !ok; a++ {
			sin, cos := math.Sincos(float64(a) * math.Pi / 16)
			x, y = s.SX+1.1*float32(cos), s.SY+1.1*float32(sin)
			ok = CanStand(w, x, y) && siteReached(s, x, y)
		}
		if !ok {
			continue
		}
		p.X, p.Y = x, y
		if err := w.OrderLoot(p, i); err != nil {
			t.Fatal(err)
		}
		for k := 0; k < 5*TickRate && p.Order.Kind == OrderLoot; k++ {
			w.Step()
		}
		if !s.Searched || p.DeeperSite != i+1 || p.DeeperLeft <= 0 {
			t.Fatalf("after the search: searched %v, deeper site %d for %vs", s.Searched, p.DeeperSite-1, p.DeeperLeft)
		}
		return i
	}
	t.Fatal("no quiet car wreck")
	return -1
}

func noted(w *World, s string) int {
	n := 0
	for _, x := range w.Notes {
		if strings.Contains(x.Text, s) {
			n++
		}
	}
	return n
}

// A deeper search is the same search again for one more find, once a site until it is filled again,
// and only right after the search.
func TestADeeperSearchIsOneMoreFindOnceASite(t *testing.T) {
	w := newBare(9)
	w.SecondLoot = SecondLootAlways
	p := mustJoin(t, w, "ana")
	p.HP, p.MaxHP = 1e6, 1e6
	si := searchedSite(t, w, p)
	s := &w.Sites[si]
	if err := w.SearchDeeper(p, si+1); err == nil {
		t.Fatal("deepened a site not just searched")
	}
	if err := w.SearchDeeper(p, si); err != nil {
		t.Fatal(err)
	}
	// A restock while it runs passes the site by (a soak met it: the site
	// filled again under it, marked untouched).
	for k := 0; k < 100; k++ {
		w.restock()
	}
	if !s.Searched || !s.deepened {
		t.Fatalf("a restock filled the site being searched: searched %v, deepened %v", s.Searched, s.deepened)
	}
	found := false
	for k := 0; k < 5*TickRate && p.Order.Kind == OrderLoot; k++ {
		w.Step()
		found = found || noted(w, "searched deeper") > 0
		if err := w.Check(); err != nil {
			t.Fatal(err)
		}
	}
	if !found || !s.deepened {
		t.Fatalf("no find from it (deepened %v)", s.deepened)
	}
	if err := w.SearchDeeper(p, si); err == nil {
		t.Fatal("deepened twice")
	}
	w.openDeeper(p, si)
	if p.DeeperSite != 0 {
		t.Fatal("a deepened site offered another search")
	}
	// The window closes.
	q := mustJoin(t, w, "bo")
	searchedSite(t, w, q)
	for k := 0; k < deeperWindow*TickRate+2; k++ {
		w.Step()
	}
	if q.DeeperSite != 0 || q.DeeperLeft != 0 {
		t.Fatalf("the window is still open: site %d, %vs", q.DeeperSite-1, q.DeeperLeft)
	}
	// Filled again, it can be searched and deepened again.
	for k := 0; k < 100 && s.Searched; k++ {
		w.restock()
	}
	if s.Searched || s.deepened {
		t.Fatalf("after a restock: searched %v, deepened %v", s.Searched, s.deepened)
	}
}

// A deeper search is loud: a sleeping guard further off than it sees, but within its earshot,
// wakes and comes for the searcher. And a hit ends it, with nothing more found.
func TestADeeperSearchIsLoudAndAHitEndsIt(t *testing.T) {
	w := newBare(9)
	w.SecondLoot = SecondLootAlways
	p := mustJoin(t, w, "ana")
	p.HP, p.MaxHP = 1e6, 1e6
	si := searchedSite(t, w, p)
	s := &w.Sites[si]
	// A walker (aggro 7) asleep 12 tiles off, guarding another site.
	var c *Creep
	for a := 0; a < 32 && c == nil; a++ {
		sin, cos := math.Sincos(float64(a) * math.Pi / 16)
		x, y := s.SX+12*float32(cos), s.SY+12*float32(sin)
		if ok, _ := w.creepFree(x, y); ok && w.SpawnCreep(CWalker, x, y) {
			c = &w.Creeps[len(w.Creeps)-1]
			c.Home, c.HX, c.HY, c.Asleep = int16(si+2), x, y, true
		}
	}
	if c == nil {
		t.Fatal("nowhere for the guard")
	}
	id := c.ID
	if err := w.SearchDeeper(p, si); err != nil {
		t.Fatal(err)
	}
	w.Step()
	w.Step()
	c = &w.Creeps[w.creepIndex(id)]
	if c.Asleep || c.Hunt != int8(p.ID) {
		t.Fatalf("the guard slept through it: asleep %v, hunting %d", c.Asleep, c.Hunt)
	}
	c.HP = 0 // out of the way: the hit below is the test's
	for k := 0; k < TickRate/2; k++ {
		w.Step()
	}
	if p.Order.Kind != OrderLoot || !p.Order.Deeper || p.Search <= 0 {
		t.Fatalf("not deepening: order %d, %vs in", p.Order.Kind, p.Search)
	}
	w.hurtPlayer(p, 1, "")
	w.Step()
	if p.Order.Kind == OrderLoot || noted(w, "searched deeper") > 0 || !s.deepened {
		t.Fatalf("the hit did not end it: order %d", p.Order.Kind)
	}
	for k := 0; k < 5*TickRate; k++ {
		w.Step()
		if noted(w, "searched deeper") > 0 {
			t.Fatal("a deeper search broken off found something")
		}
	}
	if err := w.SearchDeeper(p, si); err == nil {
		t.Fatal("a deeper search broken off can be had again")
	}
}
