package config

import (
	"strings"
	"testing"

	"taildefense/internal/game"
)

// TAUNTS is stored readably and normalised: all, none, or the lines on by name in line
// order; read forgivingly; a name it does not know is refused with the names it does, and a
// retired line's name is skipped.
func TestTauntsParseAndNormalise(t *testing.T) {
	isolate(t)
	for in, want := range map[string]string{
		"all":                           "all",
		" ALL ":                         "all",
		"none":                          "none",
		"default":                       "turtles,name,creep,brother,scum,bankruptcy,cookie,britney,christmas,english,lobby,loot",
		"Scum, turtles":                 "turtles,scum",
		"scum turtles scum":             "turtles,scum",
		"bankruptcy,,name":              "name,bankruptcy",
		"fuck-you":                      "fuck-you",
		"english Cookie":                "cookie,english",
		"LOOT lobby":                    "lobby,loot",
		"headshot,Lobby":                "lobby",
		"headshot":                      "none",
		strings.Join(TauntNames(), ","): "all",
	} {
		if v, err := Set(KeyTaunts, in); err != nil || v != want {
			t.Errorf("taunts %q: %q %v, want %q", in, v, err, want)
		}
	}
	for _, in := range []string{"", " , ", "turtle", "scum,star-wars"} {
		_, err := Set(KeyTaunts, in)
		if err == nil {
			t.Errorf("taunts %q accepted", in)
			continue
		}
		if !strings.Contains(err.Error(), "fuck-you, turtles, name, creep, starwarz, brother, scum, bankruptcy, cookie, britney, christmas, english, lobby, loot") {
			t.Errorf("taunts %q: the refusal does not name the lines: %v", in, err)
		}
	}
	if n := len(TauntNames()); n != game.NumTauntLines {
		t.Errorf("%d names for %d lines", n, game.NumTauntLines)
	}
}

// The mask: bit i for line i; the default has every line but "Fuck you!" and "Star Warz is
// overrated!"; the environment overrides the file.
func TestTauntsMask(t *testing.T) {
	isolate(t)
	p := Load()
	if v := p.Get(KeyTaunts); v.Source != SourceDefault || v.Value != "turtles,name,creep,brother,scum,bankruptcy,cookie,britney,christmas,english,lobby,loot" {
		t.Errorf("default %+v", v)
	}
	if m := p.Taunts(); m != game.DefaultTauntLines || game.DefaultTauntLines != 0b11_1111_1110_1110 {
		t.Errorf("default mask %014b", m)
	}
	for in, want := range map[string]uint16{"all": 0x3FFF, "none": 0, "fuck-you": 1, "bankruptcy": 0x80, "english": 0x800, "loot": 0x2000, "headshot,loot": 0x2000, "lobby,cookie": 0x1100, "starwarz,fuck-you,cookie": 0x111} {
		if _, err := Set(KeyTaunts, in); err != nil {
			t.Fatal(err)
		}
		p.Reload()
		if m := p.Taunts(); m != want {
			t.Errorf("%q: mask %014b, want %014b", in, m, want)
		}
	}
	for m := range uint16(game.AllTauntLines + 1) {
		if got, err := ParseTaunts(FormatTaunts(m)); err != nil || got != m {
			t.Errorf("mask %014b came back %014b %v", m, got, err)
		}
	}
	t.Setenv("TAILDEFENSE_TAUNTS", "Scum")
	p.Reload()
	if v := p.Get(KeyTaunts); v.Source != SourceEnv || p.Taunts() != 1<<6 {
		t.Errorf("env: %+v mask %014b", v, p.Taunts())
	}
}

// TAUNT_COOLDOWN is whole seconds, MinTauntCool to MaxTauntCool, a trailing s allowed.
func TestTauntCooldown(t *testing.T) {
	isolate(t)
	p := Load()
	if p.TauntCool() != game.DefaultTauntCool {
		t.Errorf("default: %d", p.TauntCool())
	}
	for in, want := range map[string]string{"5": "5", " 30s ": "30", "120": "120"} {
		if v, err := Set(KeyTauntCool, in); err != nil || v != want {
			t.Errorf("taunt cooldown %q: %q %v, want %q", in, v, err, want)
		}
	}
	for _, in := range []string{"", "4", "0", "121", "-5", "ten"} {
		if _, err := Set(KeyTauntCool, in); err == nil {
			t.Errorf("taunt cooldown %q accepted", in)
		}
	}
	if k, _ := Lookup(KeyTauntCool); !k.Host || !k.Ranged() || k.Min != game.MinTauntCool {
		t.Errorf("TAUNT_COOLDOWN is not a host setting slid from %d: %+v", game.MinTauntCool, k)
	}
}
