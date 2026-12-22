package web

import (
	"encoding/json"
	"fmt"
	"os"
	"regexp"
	"strconv"
	"strings"
	"testing"

	"taildefense/internal/game"
	"taildefense/internal/netplay"
)

// The page's taunt lines (web/src/sound/taunt.ts) are the host's (internal/game/taunts.go):
// as many, the same names and words in the same order, and the same default mask, so a TAUNTS
// name switches the line the page plays, the wheel names it as the setting does, and a record
// without a mask means the same lines on both.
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
		v, err := strconv.ParseUint(m[1], 0, 16)
		if err != nil {
			t.Fatal(err)
		}
		return v
	}
	if n := num("TAUNT_LINES"); n != game.NumTauntLines {
		t.Errorf("the page has %d taunt lines, the host %d", n, game.NumTauntLines)
	}
	if m := num("ALL_TAUNT_LINES"); m != uint64(game.AllTauntLines) {
		t.Errorf("the page's every line is %014b, the host's %014b", m, game.AllTauntLines)
	}
	if m := num("DEFAULT_TAUNT_LINES"); m != uint64(game.DefaultTauntLines) {
		t.Errorf("the page's default lines are %014b, the host's %014b", m, game.DefaultTauntLines)
	}
	at := 0
	for i, l := range game.TauntLines {
		want := fmt.Sprintf("{ name: %q, text: %q },", l.Name, l.Text)
		k := strings.Index(src, want)
		if k < 0 || k < at {
			t.Errorf("taunt.ts does not list line %d as %s, after line %d", i, want, i-1)
			continue
		}
		at = k
	}
}

// The page registers a take of every line in both voices, in line order
// (web/src/sound/samples/impacts.ts): a take it lacks would play another line in its place,
// as samples.take wraps the pick.
func TestThePageRegistersATakeOfEveryTauntLine(t *testing.T) {
	b, err := os.ReadFile("../../web/src/sound/samples/impacts.ts")
	if err != nil {
		t.Fatal(err)
	}
	src := string(b)
	for _, v := range []string{"M", "F"} {
		m := regexp.MustCompile(`registerSamples\('shout_` + strings.ToLower(v) + `', \{ files: \[([^\]]*)\]`).FindStringSubmatch(src)
		if m == nil {
			t.Fatalf("impacts.ts registers no shout_%s", strings.ToLower(v))
		}
		files := strings.Split(m[1], ",")
		if len(files) != game.NumTauntLines {
			t.Errorf("shout_%s has %d takes for %d lines", strings.ToLower(v), len(files), game.NumTauntLines)
		}
		for i, f := range files {
			name := strings.TrimSpace(f)
			want := fmt.Sprintf("import %s from './impacts/shout_%s_%d.mp3';", name, strings.ToLower(v), i)
			if name != fmt.Sprintf("shout%s%d", v, i) || !strings.Contains(src, want) {
				t.Errorf("shout_%s take %d is %s, not shout_%s_%d.mp3", strings.ToLower(v), i, name, strings.ToLower(v), i)
			}
		}
	}
}

// The page's taunt names its line from 0, or none for the walk; the host gets line i as i+1
// and the walk as 0, so line 0 and no line never meet. A line past the last goes as the walk.
func TestThePagesTauntCarriesItsLine(t *testing.T) {
	s := &session{up: &toHost{cmds: make(chan netplay.Cmd, 8)}, cmds: newCmdLog()}
	for _, c := range []struct {
		json string
		want uint8
	}{
		{`{"op":"taunt"}`, 0},
		{`{"op":"taunt","line":0}`, 1},
		{`{"op":"taunt","line":13}`, 14},
		{`{"op":"taunt","line":14}`, 0},
		{`{"op":"taunt","line":-1}`, 0},
	} {
		s.command([]byte(c.json))
		got := <-s.up.cmds
		if got.Op != netplay.OpTaunt || got.A != c.want {
			t.Errorf("%s: op %d line %d, want %d %d", c.json, got.Op, got.A, netplay.OpTaunt, c.want)
		}
	}
}

// The page is told the favourite taunt by name, and a td with none, as an older one, says nothing.
func TestTheWelcomeNamesTheFavouriteTaunt(t *testing.T) {
	for fav, want := range map[string]string{"scum": `"tauntFavourite":"scum"`, "": ""} {
		b, err := json.Marshal(welcomeMsg{TauntFavourite: fav})
		if err != nil {
			t.Fatal(err)
		}
		if has := strings.Contains(string(b), "tauntFavourite"); has != (fav != "") || !strings.Contains(string(b), want) {
			t.Errorf("favourite %q: %s", fav, b)
		}
	}
}
