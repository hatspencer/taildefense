package game

import (
	"math"
	"testing"
)

// On sometimes about three pushes in ten find something, and the rest say so and give nothing.
func TestSecondLootSometimesFindsAThirdOfTheTime(t *testing.T) {
	w := newBare(9)
	p := mustJoin(t, w, "ana")
	w.SecondLoot = SecondLootSometimes
	si := pushSite(t, w, p)
	const n = 4000
	found := 0
	for i := 0; i < n; i++ {
		w.Notes, w.Blasts = nil, nil
		gold, kit, gear := p.Gold, p.Weapons, p.Gear
		w.pushFind(p, si)
		if noted(w, "came up empty") > 0 {
			if p.Gold != gold || p.Weapons != kit || p.Gear != gear || len(w.Blasts) != 0 {
				t.Fatal("a push that came up empty gave something")
			}
			continue
		}
		found++
	}
	if got := float64(found) / n; math.Abs(got-secondLootChance) > .03 {
		t.Errorf("%.1f%% of the pushes found something, want %.0f%%", 100*got, 100*secondLootChance)
	}
}

// Off, a search opens no window to push and a push asked for is refused.
func TestSecondLootOffOffersNoPush(t *testing.T) {
	w := newBare(9)
	p := mustJoin(t, w, "ana")
	si := pushSite(t, w, p)
	w.SecondLoot = SecondLootOff
	if err := w.PushLuck(p, si); err == nil || w.CanPush(p, si) {
		t.Fatal("pushed with second loot off")
	}
	p.PushSite, p.PushLeft = 0, 0
	w.openPush(p, si)
	if p.PushSite != 0 || p.PushLeft != 0 {
		t.Fatal("a push offered with second loot off")
	}
	if err := w.Check(); err != nil {
		t.Error(err)
	}
}

// However lucky the searcher and well guarded the site, a push finds no jackpot.
func TestAPushNeverFindsAJackpot(t *testing.T) {
	w := newBare(9)
	p := mustJoin(t, w, "ana")
	p.Dry, p.Gear[GearScavenger], w.Wave = dryMost, MaxLevel, 40
	for si := range w.Sites {
		s := &w.Sites[si]
		if !pushable(s.Kind) {
			continue
		}
		s.Guard = 4
		for i := 0; i < 50; i++ {
			if r, _ := w.pushRoll(p, s); r > pushMost {
				t.Fatalf("a push at a %s rolled rarity %d", SiteDefs[s.Kind].lower(), r)
			}
		}
		if o := w.PushOdds(p, si); o[Jackpot] != 0 || o[Rare] == 0 {
			t.Fatalf("the odds at a %s: %v", SiteDefs[s.Kind].lower(), o)
		}
	}
}

func TestSecondLootOutlivesARestartAndADifficulty(t *testing.T) {
	w := newBare(3)
	p := mustJoin(t, w, "ana")
	w.SecondLoot = SecondLootSometimes
	if err := w.SetDifficulty(p, DiffHard); err != nil {
		t.Fatal(err)
	}
	if nw := w.Restart(4); w.SecondLoot != SecondLootSometimes || nw.SecondLoot != SecondLootSometimes {
		t.Fatalf("forgot the setting: %s, after a restart %s", w.SecondLoot, nw.SecondLoot)
	}
}
