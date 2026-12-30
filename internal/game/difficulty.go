package game

import (
	"errors"
	"fmt"
	"math"
	"strings"
)

// Difficulty is how hard a game is, chosen by the host before it starts; the host can
// change it as it goes (SetDifficulty).
type Difficulty uint8

const (
	DiffEasy Difficulty = iota
	DiffNormal
	DiffHard
	DiffBrutal
	NumDifficulties
)

// DefaultDifficulty is what a game is hosted at when nobody says otherwise.
const DefaultDifficulty = DiffNormal

// DifficultyDef is what a difficulty changes.
type DifficultyDef struct {
	Name   string
	HP     float32 // creep health
	Count  float32 // wave size
	Gold   float32 // bounties, wave bonuses and gold finds
	Start  int32   // gold a survivor starts with
	First  float32 // the opening break as the bots play it (FirstBreak); it waits for people
	Build  float32 // seconds between waves
	Rest   float32 // the long break after every fifth wave, to go out exploring and looting
	Revive float32 // seconds a downed survivor can be revived before respawning at the base
	Fix    float32 // seconds Rebuild all waits, team-wide, after it rebuilt or mended anything (FixAll)
	Guard  float32 // loot guards: how many, and how tough
	Melee  bool    // survivors start with a crowbar instead of the pistol
	Bare   bool    // the base starts without its walls and gates
	Dark   float32 // how far a survivor sees out in the wastes at night, 0 for no night; night is the waves, the breaks are day (Night)
	Cone   float32 // brutal: how far the flashlight reaches along the aim at night; the night shows only what is lit now
	Unsaid bool    // the wave's notice doesn't say which sides it comes from
	Wipe   bool    // the game is lost when every survivor is down at once, as if the generator fell, unless the host chose a rule of its own (World.Wipes)
	Once   bool    // a searched loot site, shrines too, never has anything in it again (restock, refillShrines)
	Pad    float32 // tiles from the generator to the helipad, give or take padSpread; past BuildRadius, out in the night, it has to be found
	// CallK and EvacWait are the radio evac's (evacmode.go): the call deadline is the walk from
	// the generator to the radio mast times CallK, and callSlack over; the Huey waits EvacWait
	// seconds on the pad at most. A pad game keeps its own (evacWait).
	CallK, EvacWait float32
	// Patience is how far a creep walks inside the build ring, as a share of the straight way
	// in, before it loses patience with a maze and frenzies (maze.go).
	Patience float32
	// Prices is the armory's prices for weapons and what raises them and the survivor, times
	// Normal's: a weapon, its tracks and evolution, gear, abilities and flares (Price). Float64, so the
	// page is sent the very number.
	Prices float64
	// Wounds is the most wounds a survivor carries from going down (wounds.go), 0 for none.
	Wounds uint8
}

// Difficulties is indexed by Difficulty.
var Difficulties = [NumDifficulties]DifficultyDef{
	DiffEasy:   {Name: "Easy", HP: .85, Count: .85, Gold: 1.15, Prices: .95, Start: 150, First: 40, Build: 20, Rest: 75, Revive: 28, Fix: 30, Guard: .8, Pad: 22, Patience: 3.5, CallK: 2, EvacWait: 120},
	DiffNormal: {Name: "Normal", HP: 1, Count: 1, Gold: 1, Prices: 1, Start: 150, First: 20, Build: 15, Rest: 60, Revive: 20, Fix: 60, Guard: 1, Pad: 28, Patience: 3, CallK: 1.75, EvacWait: 90, Wounds: 2},
	DiffHard:   {Name: "Hard", HP: 1.4, Count: 1.3, Gold: .9, Prices: 1.25, Start: 150, First: 25, Build: 30, Rest: 75, Revive: 16, Fix: 120, Guard: 1.4, Dark: 7, Unsaid: true, Wipe: true, Pad: 48, Patience: 2.6, CallK: 1.5, EvacWait: 75, Wounds: 3},
	DiffBrutal: {Name: "Brutal", HP: 1.9, Count: 1.6, Gold: .75, Prices: 1.6, Start: 0, First: 30, Build: 30, Rest: 75, Revive: 12, Fix: 180, Guard: 1.9, Melee: true, Bare: true, Dark: 3, Cone: 11, Unsaid: true, Wipe: true, Once: true, Pad: 64, Patience: 2.2, CallK: 1.25, EvacWait: 60, Wounds: 3},
}

// String is the difficulty's name.
func (d Difficulty) String() string {
	if d >= NumDifficulties {
		return "?"
	}
	return Difficulties[d].Name
}

// ParseDifficulty reads a difficulty by name, any case, or by number 0..3; "" is the default.
func ParseDifficulty(s string) (Difficulty, error) {
	s = strings.ToLower(strings.TrimSpace(s))
	if s == "" {
		return DefaultDifficulty, nil
	}
	for d := Difficulty(0); d < NumDifficulties; d++ {
		if s == strings.ToLower(Difficulties[d].Name) || s == fmt.Sprint(int(d)) {
			return d, nil
		}
	}
	return DefaultDifficulty, fmt.Errorf("%q is not a difficulty (easy, normal, hard or brutal)", s)
}

func (w *World) diff() *DifficultyDef { return &Difficulties[w.Diff] }

// Price is the armory's price on difficulty d of something Normal sells for cost: times d's
// Prices, to the nearest 5 gold and never free, and cost itself where Prices is 1. Every price
// the armory charges for a weapon, its tracks and evolution, gear, abilities and flares comes through
// here, the host's and the bots' and the one the page is sent alike; medkits, the goggles,
// Worldbreaker and everything built in the base keep one price on every difficulty.
func (d Difficulty) Price(cost int32) int32 {
	if d >= NumDifficulties || cost <= 0 || Difficulties[d].Prices == 1 {
		return cost
	}
	return max(5, int32(math.Round(float64(cost)*Difficulties[d].Prices/5))*5)
}

// pistolPrice is the pistol's price at Normal's prices where survivors start without it (Melee):
// Brutal's 80, about what the first wave's bonus and a dozen kills pay there. Elsewhere it is
// the gun everyone starts with, free.
const pistolPrice = 50

// WeaponPrice is what the armory asks for weapon k on difficulty d.
func (d Difficulty) WeaponPrice(k WeaponKind) int32 {
	c := Weapons[k].Price
	if k == WPistol && d < NumDifficulties && Difficulties[d].Melee {
		c = pistolPrice
	}
	return d.Price(c)
}

// UpgradeCost is raising weapon k's track from level to level+1 on difficulty d.
func (d Difficulty) UpgradeCost(k WeaponKind, level uint8) int32 {
	return d.Price(UpgradeCost(k, level))
}

// EvoCost is weapon k's evolution on difficulty d.
func (d Difficulty) EvoCost(k WeaponKind) int32 { return d.Price(EvoCost(k)) }

// GearCost is raising gear g from level to level+1 on difficulty d.
func (d Difficulty) GearCost(g Gear, level uint8) int32 { return d.Price(GearCost(g, level)) }

// AbilityCost is raising ability slot from level to level+1 on difficulty d.
func (d Difficulty) AbilityCost(slot int, level uint8) int32 {
	return d.Price(Abilities[slot].Costs[level])
}

// FirstBreak is what a break has left as a bot reckons it. The opening (Waiting) has no
// clock, so there it is what the game's first First seconds have left, as long as the opening
// once ran: a bot takes that long to shop, build and look about before it readies.
func (w *World) FirstBreak() float32 {
	if !w.Waiting() {
		return w.PhaseLeft
	}
	return w.diff().First - float32(w.Tick)*Dt
}

// SetDifficulty changes the difficulty mid-game. What it scales is read as it is needed, so
// the change shows from here on: the next creeps' health, the next wave's size, gold, the
// breaks, guards spawned from now. Creeps already about keep their health, and a survivor's
// starting weapon was dealt when they joined. Night comes and goes with it: a survivor sees
// the dark in from what is in sight now.
func (w *World) SetDifficulty(by *Player, d Difficulty) error {
	if d >= NumDifficulties {
		return errors.New("no such difficulty")
	}
	if d == w.Diff {
		return nil
	}
	w.Diff = d
	if w.diff().Dark <= 0 {
		w.Seen, w.lit = nil, nil
	}
	w.Notes = append(w.Notes, Note{Text: fmt.Sprintf("%s set the difficulty to %s", by.Name, w.diff().Name)})
	return nil
}
