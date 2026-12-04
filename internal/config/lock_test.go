package config

import (
	"sync"
	"testing"
)

// Two writers at once (a game page saving VOLUME from one td while the launcher in another
// terminal saves a setting) each keep their change: a write read the file, changed one key
// and renamed the whole file back, so the later rename dropped the other's key.
func TestWritersAtOnceLoseNothing(t *testing.T) {
	isolate(t)
	want := map[string]string{
		KeyName: "ada", KeyPort: "7790", KeySlackChannel: "#games", KeyDifficulty: "hard",
		KeyFog: "on", KeyVolume: "30", KeyMusic: "40", KeyReticle: "off",
	}
	for round := range 20 {
		if err := writeFile(map[string]string{}); err != nil {
			t.Fatal(err)
		}
		var wg sync.WaitGroup
		errs := make(chan error, len(want))
		for k, v := range want {
			wg.Go(func() {
				if _, err := Set(k, v); err != nil {
					errs <- err
				}
			})
		}
		wg.Wait()
		close(errs)
		for err := range errs {
			t.Fatal(err)
		}
		got, err := readFile()
		if err != nil {
			t.Fatal(err)
		}
		for k, v := range want {
			if got[k] != v {
				t.Fatalf("round %d: %s = %q, want %q: a write at the same time lost it", round, k, got[k], v)
			}
		}
	}
}
