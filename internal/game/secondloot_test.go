package game

import (
	"math"
	"testing"
)

// On sometimes about three deeper searches in ten find something, and the rest give nothing and
// tell the searcher alone.
func TestSecondLootSometimesFindsAThirdOfTheTime(t *testing.T) {
	w := newBare(9)
	p := mustJoin(t, w, "ana")
	if w.SecondLoot != SecondLootSometimes {
		t.Fatalf("a game starts on %v", w.SecondLoot)
	}
	si := searchedSite(t, w, p)
	const n = 4000
	found := 0
	for i := 0; i < n; i++ {
		w.Notes, w.Blasts, w.Toasts = nil, nil, nil
		gold, kit, gear := p.Gold, p.Weapons, p.Gear
		w.deeperFind(p, si)
		if len(w.Notes) == 0 {
			if len(w.Toasts) != 1 || w.Toasts[0].Player != p.ID || p.Gold != gold || p.Weapons != kit || p.Gear != gear || len(w.Blasts) != 0 {
				t.Fatal("a search that came up empty gave something, or told everyone")
			}
			continue
		}
		found++
	}
	if got := float64(found) / n; math.Abs(got-secondLootChance) > .03 {
		t.Errorf("%.1f%% of the deeper searches found something, want %.0f%%", 100*got, 100*secondLootChance)
	}
}

// Off, a search opens no window to search deeper, and one asked for is refused.
func TestSecondLootOffOffersNoDeeperSearch(t *testing.T) {
	w := newBare(9)
	p := mustJoin(t, w, "ana")
	si := searchedSite(t, w, p)
	w.SecondLoot = SecondLootOff
	if err := w.SearchDeeper(p, si); err == nil || w.CanDeepen(p, si) {
		t.Fatal("deepened with second loot off")
	}
	p.DeeperSite, p.DeeperLeft = 0, 0
	w.openDeeper(p, si)
	if p.DeeperSite != 0 || p.DeeperLeft != 0 {
		t.Fatal("a deeper search offered with second loot off")
	}
	if err := w.Check(); err != nil {
		t.Error(err)
	}
}

// However lucky the searcher and well guarded the site, a deeper search finds no jackpot.
func TestADeeperSearchNeverFindsAJackpot(t *testing.T) {
	w := newBare(9)
	p := mustJoin(t, w, "ana")
	p.Dry, p.Gear[GearScavenger], w.Wave = 6, MaxLevel, 40
	for si := range w.Sites {
		s := &w.Sites[si]
		if !deepable(s.Kind) {
			continue
		}
		s.Guard = 4
		for i := 0; i < 50; i++ {
			if r, _ := w.deeperRoll(p, s); r > deeperMost {
				t.Fatalf("a deeper search at a %s rolled rarity %d", SiteDefs[s.Kind].lower(), r)
			}
		}
	}
}

func TestSecondLootOutlivesARestartAndADifficulty(t *testing.T) {
	w := newBare(3)
	p := mustJoin(t, w, "ana")
	w.SecondLoot = SecondLootAlways
	if err := w.SetDifficulty(p, DiffHard); err != nil {
		t.Fatal(err)
	}
	if nw := w.Restart(4); w.SecondLoot != SecondLootAlways || nw.SecondLoot != SecondLootAlways {
		t.Fatalf("forgot the setting: %s, after a restart %s", w.SecondLoot, nw.SecondLoot)
	}
}
