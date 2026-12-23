package playtest

import (
	"testing"

	"taildefense/internal/game"
)

// Bots with the airstrike's three levels and gold to spare go out to the radio mast, which
// unlocks carpet bombing for the team, buy it at the armory and call runs of it on the waves.
func TestBotsFindTheMastAndCarpetBomb(t *testing.T) {
	t.Parallel()
	const seed, players, waves = 1, 2, 5 // the bots may shop for two breaks before they buy it
	s := New(seed, game.DiffNormal, players)
	s.Hold, s.NoHash = true, true
	if err := s.Arm(2); err != nil { // an even kit: the mast still to be found
		t.Fatal(err)
	}
	w := s.W
	if _, _, ok := w.CarpetMast(); !ok {
		t.Fatal("no mast to find")
	}
	var bots []*Bot
	for i, p := range w.Players {
		p.Gold = 50000
		bots = append(bots, NewBot(uint8(i), seed))
	}
	if _, err := Play(s, bots, waves, waves*8*60*game.TickRate); err != nil {
		t.Fatal(err)
	}
	bought, runs := 0, 0
	for i, p := range w.Players {
		if p.Abil[game.AbAirstrike].Lv > game.AbilityTop(game.AbAirstrike, false) {
			bought++
		}
		runs += s.Tally[i].Carpets
	}
	t.Logf("mast found %v, carpet bombing bought by %d of %d, %d runs called in %d waves", w.Carpet, bought, players, runs, waves)
	if !w.Carpet || bought == 0 || runs == 0 {
		t.Errorf("mast found %v, bought by %d, %d runs", w.Carpet, bought, runs)
	}
}
