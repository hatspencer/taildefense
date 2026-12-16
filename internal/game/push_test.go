package game

import (
	"math"
	"strings"
	"testing"
)

// pushLuck measured: across the luck a search has from the near houses to the far lairs (1.5
// to 6), a push's find is about one rarity step more likely to be rare or better: half again
// as likely at the middle ring's luck, a quarter at the least where luck tells least, and the
// find a quarter to half a step better on average. Without the cap.
func TestAPushIsAboutOneRarityStepLuckier(t *testing.T) {
	for _, l := range []float64{1.5, 3, 4.5, 6} {
		plain, push := rarityOdds(l, Jackpot, Junk), rarityOdds(l+pushLuck, Jackpot, Junk)
		mean := func(o [NumRarities]float64) float64 {
			m := 0.
			for r, v := range o {
				m += float64(r) * v
			}
			return m
		}
		rare := func(o [NumRarities]float64) float64 { return o[Rare] + o[Jackpot] }
		t.Logf("luck %.1f: rare or better %.1f%% → %.1f%%, jackpot %.1f%% → %.1f%%, mean %.2f → %.2f",
			l, 100*rare(plain), 100*rare(push), 100*plain[Jackpot], 100*push[Jackpot], mean(plain), mean(push))
		if up := rare(push) / rare(plain); up < 1.25 || up > 1.8 {
			t.Errorf("luck %.1f: a push makes rare or better %.2f times as likely", l, up)
		}
		if l == 3 && rare(push)/rare(plain) < 1.4 {
			t.Errorf("at the middle ring's luck a push makes rare or better only %.2f times as likely", rare(push)/rare(plain))
		}
		if d := mean(push) - mean(plain); d < .2 || d > .5 {
			t.Errorf("luck %.1f: a push's find is %.2f of a step better", l, d)
		}
	}
}

// The odds the page shows for a push are the odds it is rolled with: the luck, the guard
// level's cap with its chance over, the site's least, no jackpot, and how often the host lets a
// push find anything.
func TestPushOddsAreTheRealOdds(t *testing.T) {
	w := newBare(3)
	p := mustJoin(t, w, "ana")
	for i, guard := range []uint8{0, 1, 3, 3} {
		w.SecondLoot = SecondLootAlways
		if i == 3 {
			w.SecondLoot = SecondLootSometimes
		}
		si := -1
		for i := range w.Sites {
			if w.Sites[i].Kind == SiteCar {
				si = i
				break
			}
		}
		s := &w.Sites[si]
		s.Guard = guard
		want := w.PushOdds(p, si)
		var got [NumRarities]float64
		const n = 200000
		for i := 0; i < n; i++ {
			if r, ok := w.pushRoll(p, s); ok {
				got[r] += 1. / n
			}
		}
		for r := range got {
			if math.Abs(got[r]-want[r]) > .006 {
				t.Errorf("guard %d, %v: rolled %.3f, shown %.3f", guard, Rarity(r), got[r], want[r])
			}
		}
		if c := lootCeil[guard]; c < Jackpot && want[c+1] == 0 || c+2 < NumRarities && want[c+2] != 0 {
			t.Errorf("guard %d: the cap %v is not held with its chance over: %v", guard, c, want)
		}
	}
}

// pushSite is a quiet site in a bare world that p has just searched: a car wreck, its window
// to push open.
func pushSite(t *testing.T, w *World, p *Player) int {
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
		if !s.Searched || p.PushSite != i+1 || p.PushLeft <= 0 {
			t.Fatalf("after the search: searched %v, push site %d for %vs", s.Searched, p.PushSite-1, p.PushLeft)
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

// A push is the same search again for one more find, once a site until it is filled again,
// and only right after the search.
func TestAPushIsOneMoreFindOnceASite(t *testing.T) {
	w := newBare(9)
	p := mustJoin(t, w, "ana")
	p.HP, p.MaxHP = 1e6, 1e6
	si := pushSite(t, w, p)
	s := &w.Sites[si]
	if err := w.PushLuck(p, si+1); err == nil {
		t.Fatal("pushed a site not just searched")
	}
	if err := w.PushLuck(p, si); err != nil {
		t.Fatal(err)
	}
	// A restock while the push runs passes the site by (a soak met it: the push's site
	// filled again under it, marked unpushed).
	for k := 0; k < 100; k++ {
		w.restock()
	}
	if !s.Searched || !s.pushed {
		t.Fatalf("a restock filled the site being pushed: searched %v, pushed %v", s.Searched, s.pushed)
	}
	found := false
	for k := 0; k < 5*TickRate && p.Order.Kind == OrderLoot; k++ {
		w.Step()
		found = found || noted(w, "pushed their luck") > 0
		if err := w.Check(); err != nil {
			t.Fatal(err)
		}
	}
	if !found || !s.pushed {
		t.Fatalf("no find from the push (pushed %v)", s.pushed)
	}
	if err := w.PushLuck(p, si); err == nil {
		t.Fatal("pushed twice")
	}
	w.openPush(p, si)
	if p.PushSite != 0 {
		t.Fatal("a pushed site offered another push")
	}
	// The window closes.
	q := mustJoin(t, w, "bo")
	pushSite(t, w, q)
	for k := 0; k < pushWindow*TickRate+2; k++ {
		w.Step()
	}
	if q.PushSite != 0 || q.PushLeft != 0 {
		t.Fatalf("the window is still open: site %d, %vs", q.PushSite-1, q.PushLeft)
	}
	// Filled again, it can be searched and pushed again.
	for k := 0; k < 100 && s.Searched; k++ {
		w.restock()
	}
	if s.Searched || s.pushed {
		t.Fatalf("after a restock: searched %v, pushed %v", s.Searched, s.pushed)
	}
}

// A push is loud: a sleeping guard further off than it sees, but within the push's earshot,
// wakes and comes for the searcher. And a hit ends it, with nothing more found.
func TestAPushIsLoudAndAHitEndsIt(t *testing.T) {
	w := newBare(9)
	p := mustJoin(t, w, "ana")
	p.HP, p.MaxHP = 1e6, 1e6
	si := pushSite(t, w, p)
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
	if err := w.PushLuck(p, si); err != nil {
		t.Fatal(err)
	}
	w.Step()
	w.Step()
	c = &w.Creeps[w.creepIndex(id)]
	if c.Asleep || c.Hunt != int8(p.ID) {
		t.Fatalf("the guard slept through the push: asleep %v, hunting %d", c.Asleep, c.Hunt)
	}
	c.HP = 0 // out of the way: the hit below is the test's
	for k := 0; k < TickRate/2; k++ {
		w.Step()
	}
	if p.Order.Kind != OrderLoot || !p.Order.Push || p.Search <= 0 {
		t.Fatalf("not pushing: order %d, %vs in", p.Order.Kind, p.Search)
	}
	w.hurtPlayer(p, 1)
	w.Step()
	if p.Order.Kind == OrderLoot || noted(w, "pushed their luck") > 0 || !s.pushed {
		t.Fatalf("the hit did not end the push: order %d", p.Order.Kind)
	}
	for k := 0; k < 5*TickRate; k++ {
		w.Step()
		if noted(w, "pushed their luck") > 0 {
			t.Fatal("a push broken off found something")
		}
	}
	if err := w.PushLuck(p, si); err == nil {
		t.Fatal("a push broken off can be had again")
	}
}
