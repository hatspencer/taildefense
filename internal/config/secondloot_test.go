package config

import (
	"strings"
	"testing"

	"taildefense/internal/game"
)

// SECOND_LOOT is sometimes unless set; it takes its three names, any case, from the file, the
// environment and a flag, and nothing else.
func TestSecondLootParsesItsSettings(t *testing.T) {
	isolate(t)
	p := Load()
	if p.SecondLoot() != game.SecondLootSometimes || p.Get(KeySecondLoot).Value != "sometimes" {
		t.Errorf("default second loot %v (%q)", p.SecondLoot(), p.Get(KeySecondLoot).Value)
	}
	key, _ := Lookup(KeySecondLoot)
	if got := strings.Join(key.Choices(), " "); got != "sometimes always off" {
		t.Errorf("second loot choices %q", got)
	}
	for in, want := range map[string]string{"off": "off", "SOMETIMES": "sometimes", " always ": "always", "1": "always"} {
		if v, err := Set("second_loot", in); err != nil || v != want {
			t.Errorf("second loot %q: %q %v, want %q", in, v, err, want)
		}
	}
	if _, err := Set("second_loot", "twice"); err == nil {
		t.Error("a nonsense second loot setting accepted")
	}
	t.Setenv("TAILDEFENSE_SECOND_LOOT", "off")
	if p = Load(); p.SecondLoot() != game.SecondLootOff {
		t.Errorf("env second loot %v", p.SecondLoot())
	}
	if err := p.Override("second_loot", "sometimes"); err != nil || p.SecondLoot() != game.SecondLootSometimes {
		t.Errorf("flag second loot %v %v", p.SecondLoot(), err)
	}
}
