package web

import (
	"encoding/json"
	"fmt"
	"os"
	"strings"
	"testing"

	"taildefense/internal/game"
	"taildefense/internal/netplay"
)

// The welcome tells the page every class and what it does, in the order of the look's low bits,
// as the host has them; and the demo's fake host (web/src/demo/defs.ts ROLES) says the same.
func TestTheWelcomeCarriesTheClasses(t *testing.T) {
	m := welcome(netplay.Welcome{}, point{}, "", "", false)
	b, err := json.Marshal(m)
	if err != nil {
		t.Fatal(err)
	}
	var got struct {
		Roles []struct{ Name, Passive string } `json:"roles"`
	}
	if err := json.Unmarshal(b, &got); err != nil {
		t.Fatal(err)
	}
	if len(got.Roles) != game.Archetypes {
		t.Fatalf("the welcome has %d classes, the host %d", len(got.Roles), game.Archetypes)
	}
	src, err := os.ReadFile("../../web/src/demo/defs.ts")
	if err != nil {
		t.Fatal(err)
	}
	demo, at := string(src), 0
	for r, g := range got.Roles {
		if g.Name != game.ArchetypeNames[r] || g.Passive != game.RolePassives[r] || g.Passive == "" {
			t.Errorf("class %d is %q, %q on the page; %q, %q on the host", r, g.Name, g.Passive, game.ArchetypeNames[r], game.RolePassives[r])
		}
		want := fmt.Sprintf("{ name: '%s', passive: '%s' }", g.Name, g.Passive)
		i := strings.Index(demo[at:], want)
		if i < 0 {
			t.Errorf("the demo's ROLES has no %s after the class before it", want)
			continue
		}
		at += i + len(want)
	}
}
