package game

import (
	"fmt"
	"strings"
)

// SecondLoot is how often a second search of a site (pushing your luck, push.go) turns anything
// up, chosen by the host: always, now and then, or never, with no second search to be had. Kept
// for the game's length, through a restart and a change of difficulty, as Wipe is.
type SecondLoot uint8

const (
	// SecondLootAlways is the default: every push seen through finds something.
	SecondLootAlways SecondLoot = iota
	// SecondLootSometimes: a push finds something secondLootChance of the time, else nothing.
	SecondLootSometimes
	// SecondLootOff: a site is searched once.
	SecondLootOff
	NumSecondLoots
)

// secondLootChance is how often a push finds anything on SecondLootSometimes.
const secondLootChance = .3

// SecondLootNames are the settings as td config and --second-loot write them.
var SecondLootNames = [NumSecondLoots]string{"always", "sometimes", "off"}

func (l SecondLoot) String() string {
	if l < NumSecondLoots {
		return SecondLootNames[l]
	}
	return fmt.Sprintf("second loot %d", int(l))
}

// ParseSecondLoot reads a setting by name or number; "" is always.
func ParseSecondLoot(s string) (SecondLoot, error) {
	s = strings.ToLower(strings.TrimSpace(s))
	if s == "" {
		return SecondLootAlways, nil
	}
	for l := SecondLoot(0); l < NumSecondLoots; l++ {
		if s == SecondLootNames[l] || s == fmt.Sprint(int(l)) {
			return l, nil
		}
	}
	return SecondLootAlways, fmt.Errorf("%q is not a second loot setting (always, sometimes or off)", s)
}

// Label is the setting said in a few words where a game is described (the Slack announcement);
// "" for the default.
func (l SecondLoot) Label() string {
	switch l {
	case SecondLootSometimes:
		return "second loot 30%"
	case SecondLootOff:
		return "no second loot"
	}
	return ""
}

// chance is how often a push finds anything.
func (l SecondLoot) chance() float64 {
	switch l {
	case SecondLootSometimes:
		return secondLootChance
	case SecondLootOff:
		return 0
	}
	return 1
}
