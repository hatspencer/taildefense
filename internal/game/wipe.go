package game

import (
	"fmt"
	"strings"
)

// Wipe is what every survivor down at once does to a game, chosen by the host: what the
// difficulty says (Wipe on Hard and Brutal ends it), always the end, or never, the downed
// waiting out the revive and coming back at the base. Kept for the game's length, through a
// restart and a change of difficulty.
type Wipe uint8

const (
	// WipeDifficulty is the default: the difficulty decides (DifficultyDef.Wipe).
	WipeDifficulty Wipe = iota
	// WipeOver ends the game on every difficulty, as if the generator fell.
	WipeOver
	// WipeRespawn never ends it: the downed come back at the base once their revive runs out.
	WipeRespawn
	NumWipes
)

// WipeNames are the rules as td config and --wipe write them.
var WipeNames = [NumWipes]string{"difficulty", "over", "respawn"}

func (r Wipe) String() string {
	if r < NumWipes {
		return WipeNames[r]
	}
	return fmt.Sprintf("wipe %d", int(r))
}

// ParseWipe reads a rule by name or number; "" is by difficulty.
func ParseWipe(s string) (Wipe, error) {
	s = strings.ToLower(strings.TrimSpace(s))
	if s == "" {
		return WipeDifficulty, nil
	}
	for r := Wipe(0); r < NumWipes; r++ {
		if s == WipeNames[r] || s == fmt.Sprint(int(r)) {
			return r, nil
		}
	}
	return WipeDifficulty, fmt.Errorf("%q is not a wipe rule (difficulty, over or respawn)", s)
}

// Label is the rule said in a few words where a game is described (the launcher's host line,
// the Slack announcement); "" for the default, which the difficulty already says.
func (r Wipe) Label() string {
	switch r {
	case WipeOver:
		return "all down ends it"
	case WipeRespawn:
		return "all down respawn"
	}
	return ""
}

// Wipes reports whether every survivor down at once ends this game: the host's rule, or the
// difficulty's where the rule is to follow it.
func (w *World) Wipes() bool {
	switch w.Wipe {
	case WipeOver:
		return true
	case WipeRespawn:
		return false
	}
	return w.diff().Wipe
}
