package config

import (
	"strings"
	"testing"
)

// WAVES is 30 unless set, and takes 15, 20, 30, 40 or endless.
func TestWavesTakeFifteenAndDefaultToThirty(t *testing.T) {
	isolate(t)
	if p := Load(); p.Waves() != 30 || p.Get(KeyWaves).Value != "30" {
		t.Errorf("default waves %d (%q)", p.Waves(), p.Get(KeyWaves).Value)
	}
	key, _ := Lookup(KeyWaves)
	if got := strings.Join(key.Choices(), " "); got != "15 20 30 40 endless" {
		t.Errorf("waves choices %q", got)
	}
	for in, want := range map[string]string{"15": "15", " 20 ": "20", "40": "40", "ENDLESS": "endless", "0": "endless"} {
		if v, err := Set("waves", in); err != nil || v != want {
			t.Errorf("waves %q: %q %v, want %q", in, v, err, want)
		}
	}
	for _, in := range []string{"10", "25", "50", "long"} {
		if _, err := Set("waves", in); err == nil || !strings.Contains(err.Error(), "15, 20, 30, 40 or endless") {
			t.Errorf("waves %q: %v", in, err)
		}
	}
	if n, err := ParseWaves("15"); err != nil || n != 15 {
		t.Errorf("ParseWaves(15): %d %v", n, err)
	}
}
