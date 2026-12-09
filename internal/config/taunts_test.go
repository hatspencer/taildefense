package config

import (
	"strings"
	"testing"

	"taildefense/internal/game"
)

// TAUNTS is stored readably and normalised: all, none, or the lines on by name in line
// order; read forgivingly; a name it does not know is refused with the names it does.
func TestTauntsParseAndNormalise(t *testing.T) {
	isolate(t)
	for in, want := range map[string]string{
		"all":                           "all",
		" ALL ":                         "all",
		"none":                          "none",
		"default":                       "turtles,name,creep,brother,scum,bankruptcy",
		"Scum, turtles":                 "turtles,scum",
		"scum turtles scum":             "turtles,scum",
		"bankruptcy,,name":              "name,bankruptcy",
		"fuck-you":                      "fuck-you",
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
		if !strings.Contains(err.Error(), "fuck-you, turtles, name, creep, starwarz, brother, scum, bankruptcy") {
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
	if v := p.Get(KeyTaunts); v.Source != SourceDefault || v.Value != "turtles,name,creep,brother,scum,bankruptcy" {
		t.Errorf("default %+v", v)
	}
	if m := p.Taunts(); m != game.DefaultTauntLines || game.DefaultTauntLines != 0b11101110 {
		t.Errorf("default mask %08b", m)
	}
	for in, want := range map[string]uint8{"all": 0xFF, "none": 0, "fuck-you": 1, "bankruptcy": 0x80, "starwarz,fuck-you": 0x11} {
		if _, err := Set(KeyTaunts, in); err != nil {
			t.Fatal(err)
		}
		p.Reload()
		if m := p.Taunts(); m != want {
			t.Errorf("%q: mask %08b, want %08b", in, m, want)
		}
	}
	for m := 0; m < 256; m++ {
		if got, err := ParseTaunts(FormatTaunts(uint8(m))); err != nil || got != uint8(m) {
			t.Errorf("mask %08b came back %08b %v", m, got, err)
		}
	}
	t.Setenv("TAILDEFENSE_TAUNTS", "Scum")
	p.Reload()
	if v := p.Get(KeyTaunts); v.Source != SourceEnv || p.Taunts() != 1<<6 {
		t.Errorf("env: %+v mask %08b", v, p.Taunts())
	}
}
