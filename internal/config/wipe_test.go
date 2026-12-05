package config

import (
	"strings"
	"testing"

	"taildefense/internal/game"
)

// WIPE follows the difficulty unless set; it takes its three names, any case, from the file,
// the environment and a flag, and nothing else.
func TestWipeParsesItsRules(t *testing.T) {
	isolate(t)
	p := Load()
	if p.Wipe() != game.WipeDifficulty || p.Get(KeyWipe).Value != "difficulty" {
		t.Errorf("default wipe %v (%q)", p.Wipe(), p.Get(KeyWipe).Value)
	}
	key, _ := Lookup(KeyWipe)
	if got := strings.Join(key.Choices(), " "); got != "difficulty over respawn" {
		t.Errorf("wipe choices %q", got)
	}
	for in, want := range map[string]string{"over": "over", "RESPAWN": "respawn", " difficulty ": "difficulty", "1": "over"} {
		if v, err := Set("wipe", in); err != nil || v != want {
			t.Errorf("wipe %q: %q %v, want %q", in, v, err, want)
		}
	}
	if _, err := Set("wipe", "sometimes"); err == nil {
		t.Error("a nonsense wipe rule accepted")
	}
	t.Setenv("TAILDEFENSE_WIPE", "respawn")
	if p = Load(); p.Wipe() != game.WipeRespawn {
		t.Errorf("env wipe %v", p.Wipe())
	}
	if err := p.Override("wipe", "over"); err != nil || p.Wipe() != game.WipeOver {
		t.Errorf("flag wipe %v %v", p.Wipe(), err)
	}
}
