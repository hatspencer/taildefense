package config

import (
	"strings"
	"testing"

	"taildefense/internal/game"
)

// EVAC is the pad unless set; it takes its two names, any case, from the file, the
// environment and a flag, and nothing else.
func TestEvacParsesItsModes(t *testing.T) {
	isolate(t)
	p := Load()
	if p.Evac() != game.EvacModePad || p.Get(KeyEvac).Value != "pad" {
		t.Errorf("default evac %v (%q)", p.Evac(), p.Get(KeyEvac).Value)
	}
	key, _ := Lookup(KeyEvac)
	if !key.Host {
		t.Error("EVAC is not a host's setting")
	}
	if got := strings.Join(key.Choices(), " "); got != "pad radio" {
		t.Errorf("evac choices %q", got)
	}
	for in, want := range map[string]string{"pad": "pad", "RADIO": "radio", " radio ": "radio", "1": "radio"} {
		if v, err := Set("evac", in); err != nil || v != want {
			t.Errorf("evac %q: %q %v, want %q", in, v, err, want)
		}
	}
	if _, err := Set("evac", "smoke signals"); err == nil {
		t.Error("a nonsense evac mode accepted")
	}
	t.Setenv("TAILDEFENSE_EVAC", "radio")
	if p = Load(); p.Evac() != game.EvacModeRadio {
		t.Errorf("env evac %v", p.Evac())
	}
	if err := p.Override("evac", "pad"); err != nil || p.Evac() != game.EvacModePad {
		t.Errorf("flag evac %v %v", p.Evac(), err)
	}
}
