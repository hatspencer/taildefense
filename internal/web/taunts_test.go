package web

import (
	"fmt"
	"os"
	"regexp"
	"strconv"
	"strings"
	"testing"

	"taildefense/internal/game"
)

// The page's taunt lines (web/src/sound/taunt.ts) are the host's (internal/game/taunts.go):
// as many, the same words in the same order, and the same default mask, so a TAUNTS name
// switches the line the page plays and a record without a mask means the same lines on both.
func TestThePageHasTheHostsTauntLines(t *testing.T) {
	b, err := os.ReadFile("../../web/src/sound/taunt.ts")
	if err != nil {
		t.Fatal(err)
	}
	src := string(b)
	num := func(name string) uint64 {
		m := regexp.MustCompile(`export const ` + name + ` = (0x[0-9a-f]+|\d+);`).FindStringSubmatch(src)
		if m == nil {
			t.Fatalf("taunt.ts has no %s", name)
		}
		v, err := strconv.ParseUint(m[1], 0, 8)
		if err != nil {
			t.Fatal(err)
		}
		return v
	}
	if n := num("TAUNT_LINES"); n != game.NumTauntLines {
		t.Errorf("the page has %d taunt lines, the host %d", n, game.NumTauntLines)
	}
	if m := num("ALL_TAUNT_LINES"); m != uint64(game.AllTauntLines) {
		t.Errorf("the page's every line is %08b, the host's %08b", m, game.AllTauntLines)
	}
	if m := num("DEFAULT_TAUNT_LINES"); m != uint64(game.DefaultTauntLines) {
		t.Errorf("the page's default lines are %08b, the host's %08b", m, game.DefaultTauntLines)
	}
	for i, l := range game.TauntLines {
		if want := fmt.Sprintf("//   %d %q", i, l.Text); !strings.Contains(src, want) {
			t.Errorf("taunt.ts does not list line %d as %s", i, want)
		}
	}
}
