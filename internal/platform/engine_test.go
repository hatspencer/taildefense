package platform

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

// fakeEngines puts engines named after scripts on PATH and tries them in that order.
func fakeEngines(t *testing.T, scripts map[string]string, order string) {
	t.Helper()
	dir := t.TempDir()
	for name, body := range scripts {
		if err := os.WriteFile(filepath.Join(dir, name), []byte("#!/bin/sh\n"+body+"\n"), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	t.Setenv("PATH", dir+string(os.PathListSeparator)+os.Getenv("PATH"))
	t.Setenv(EnvContainerEngine, order)
}

// A daemon that never answers `info` (Docker Desktop starting, a wedged one) counts as one that
// does not answer, at the timeout, and the next engine is tried: td update and td doctor used
// to wait on it for ever.
func TestAnEngineThatDoesNotAnswerIsPassedOver(t *testing.T) {
	fakeEngines(t, map[string]string{"stuck": "sleep 30", "works": "exit 0"}, "stuck works")
	old := engineTimeout
	engineTimeout = 300 * time.Millisecond
	t.Cleanup(func() { engineTimeout = old })
	start := time.Now()
	name, ok := ContainerEngine()
	if took := time.Since(start); took > 3*time.Second {
		t.Fatalf("ContainerEngine took %v with a %v timeout", took, engineTimeout)
	}
	if !ok || name != "works" {
		t.Errorf("got %q %v, want works", name, ok)
	}
}
