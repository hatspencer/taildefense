package web

import (
	"fmt"
	"os"
	"strings"
	"testing"

	"taildefense/internal/game"
)

// The page (and the demo's fake host with it) has it that a team's altar takes as many hands as
// the host does.
func TestThePageKnowsHowManyHandsAnAltarTakes(t *testing.T) {
	src, err := os.ReadFile("../../web/src/protocol.ts")
	if err != nil {
		t.Fatal(err)
	}
	if want := fmt.Sprintf("export const ALTAR_HANDS = %d;", game.AltarHands); !strings.Contains(string(src), want) {
		t.Fatalf("web/src/protocol.ts lacks %q", want)
	}
}
