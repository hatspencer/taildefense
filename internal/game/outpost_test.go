package game

import "testing"

// A map has at most outpostMax overrun outposts, on every seed and difficulty, and the same
// seed gives the same ones.
func TestOutpostsAtMostFour(t *testing.T) {
	if outpostMax != 4 {
		t.Fatalf("outpostMax is %d, want 4", outpostMax)
	}
	hist := map[int]int{}
	for seed := uint64(1); seed <= 60; seed++ {
		_, ruins, _ := generate(seed, MapW, MapH)
		n := 0
		for _, r := range ruins {
			if r.outpost {
				n++
			}
		}
		hist[n]++
		if n > outpostMax {
			t.Fatalf("seed %d generated %d outposts", seed, n)
		}
	}
	t.Logf("outposts generated over 60 seeds: %v", hist)
	for d := Difficulty(0); d < NumDifficulties; d++ {
		for seed := uint64(1); seed <= 4; seed++ {
			a, b := NewGame(seed, d), NewGame(seed, d)
			var as, bs [][2]int
			for _, s := range a.Sites {
				if s.Kind == SiteOutpost {
					as = append(as, [2]int{int(s.X), int(s.Y)})
				}
			}
			for _, s := range b.Sites {
				if s.Kind == SiteOutpost {
					bs = append(bs, [2]int{int(s.X), int(s.Y)})
				}
			}
			if len(as) > outpostMax || len(as) == 0 {
				t.Fatalf("%s seed %d: %d outposts", d, seed, len(as))
			}
			if len(as) != len(bs) {
				t.Fatalf("%s seed %d: %d then %d outposts", d, seed, len(as), len(bs))
			}
			for i := range as {
				if as[i] != bs[i] {
					t.Fatalf("%s seed %d: outpost %d at %v then %v", d, seed, i, as[i], bs[i])
				}
			}
		}
	}
}
