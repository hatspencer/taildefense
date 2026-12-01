package config

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// END_SOUND keeps a path to an MP3 it has read and measured, made absolute, with ~ for home;
// it refuses a file that is missing or will not do and says why; empty clears it. A file gone
// since it was set still loads as the setting: the game that starts says it is gone.
func TestEndSound(t *testing.T) {
	cfg := isolate(t)
	home := filepath.Dir(cfg)
	cue, err := os.ReadFile("../../web/src/sound/cues/victory.mp3")
	if err != nil {
		t.Fatal(err)
	}
	mine := filepath.Join(home, "mine.mp3")
	if err := os.WriteFile(mine, cue, 0o644); err != nil {
		t.Fatal(err)
	}
	if v, err := Set("end_sound", "~/mine.mp3"); err != nil || v != mine {
		t.Fatalf("set: %q %v", v, err)
	}
	if got := Load().EndSound(); got != mine {
		t.Errorf("loaded %q", got)
	}
	if _, err := Set("end_sound", filepath.Join(home, "gone.mp3")); err == nil || !strings.Contains(err.Error(), "does not exist") {
		t.Errorf("a missing file: %v", err)
	}
	notes := filepath.Join(home, "notes.mp3")
	if err := os.WriteFile(notes, []byte(strings.Repeat("la la la\n", 100)), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := Set("end_sound", notes); err == nil || !strings.Contains(err.Error(), "not an MP3") || !strings.Contains(err.Error(), "60 s and 1 MiB") {
		t.Errorf("not an MP3: %v", err)
	}
	p := Load()
	if got := p.EndSound(); got != mine {
		t.Errorf("a refused value replaced the setting: %q", got)
	}
	if err := p.Override(KeyEndSound, notes); err == nil {
		t.Error("a flag took a file that is not an MP3")
	}
	os.Remove(mine)
	if got := Load().EndSound(); got != mine {
		t.Errorf("a file gone since is %q", got)
	}
	if v, err := Set("end_sound", ""); err != nil || v != "" || Load().EndSound() != "" {
		t.Errorf("clear: %q %v", v, err)
	}
}
