package install

import (
	"os"
	"path/filepath"
	"slices"
	"testing"
)

// purgeOptions are what td uninstall --purge passes, with a config folder of the test's own
// holding settings, a half-written settings file and a browser profile.
func purgeOptions(t *testing.T) (UninstallOptions, string) {
	t.Helper()
	cfg := filepath.Join(t.TempDir(), "config")
	if err := os.MkdirAll(filepath.Join(cfg, "browser", "chrome", "Default"), 0o700); err != nil {
		t.Fatal(err)
	}
	for _, f := range []string{filepath.Join(cfg, "prefs"), filepath.Join(cfg, ".prefs-123"), filepath.Join(cfg, "browser", "chrome", "Default", "Preferences")} {
		if err := os.WriteFile(f, []byte("x"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	return UninstallOptions{Extra: []string{"selfcheck", ".news"}, Purge: true, ConfigDir: cfg,
		ConfigFiles: []string{"prefs", ".prefs-*", "browser"}}, cfg
}

func TestPurgeRemovesEverythingTdWrote(t *testing.T) {
	p := fakeInstall(t)
	shot := filepath.Join(p.Prefix, ShotsDir, "taildefense-20261202-101010-wave12.png")
	if err := os.MkdirAll(filepath.Dir(shot), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(shot, []byte("png"), 0o644); err != nil {
		t.Fatal(err)
	}
	o, cfg := purgeOptions(t)
	r, err := p.Uninstall(o)
	if err != nil {
		t.Fatal(err)
	}
	if exists(p.Prefix) || exists(cfg) || exists(p.SymlinkPath()) {
		t.Errorf("left behind: prefix %v, config %v, link %v", exists(p.Prefix), exists(cfg), exists(p.SymlinkPath()))
	}
	if !r.PrefixGone || !r.ConfigGone || len(r.Kept) != 0 {
		t.Errorf("removal = %+v", r)
	}
	for _, want := range []string{shot, p.BinaryPath(), filepath.Join(cfg, "prefs"), filepath.Join(cfg, ".prefs-123"), filepath.Join(cfg, "browser")} {
		if !slices.Contains(r.Removed, want) {
			t.Errorf("removed lacks %s: %v", want, r.Removed)
		}
	}
	if !exists(p.BinDir) || !exists(filepath.Dir(cfg)) {
		t.Error("a folder td did not make went")
	}
}

// A prefix or config folder that holds other things loses only td's files, and stays.
func TestPurgeLeavesWhatTdDidNotWrite(t *testing.T) {
	p := fakeInstall(t)
	shots := filepath.Join(p.Prefix, ShotsDir)
	if err := os.MkdirAll(shots, 0o755); err != nil {
		t.Fatal(err)
	}
	ours := filepath.Join(shots, "taildefense-20261202-101010-wave3.png")
	theirs := filepath.Join(shots, "holiday.png")
	mine := filepath.Join(p.Prefix, "notes.txt")
	o, cfg := purgeOptions(t)
	other := filepath.Join(cfg, "other-tool.conf")
	for _, f := range []string{ours, theirs, mine, other} {
		if err := os.WriteFile(f, []byte("x"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	r, err := p.Uninstall(o)
	if err != nil {
		t.Fatal(err)
	}
	if exists(ours) || exists(filepath.Join(cfg, "prefs")) || exists(filepath.Join(cfg, "browser")) || exists(p.BinaryPath()) {
		t.Error("td's own files stayed")
	}
	if !exists(theirs) || !exists(mine) || !exists(other) {
		t.Error("a file td did not write went")
	}
	if r.PrefixGone || r.ConfigGone || !slices.Equal(r.Kept, []string{mine, theirs, other}) {
		t.Errorf("removal = %+v", r)
	}
}

// Keeping the settings, the config folder is not touched at all.
func TestUninstallWithoutPurgeLeavesTheConfigFolder(t *testing.T) {
	p := fakeInstall(t)
	o, cfg := purgeOptions(t)
	o.Purge = false
	r, err := p.Uninstall(o)
	if err != nil {
		t.Fatal(err)
	}
	if !exists(filepath.Join(cfg, "prefs")) || !exists(filepath.Join(cfg, "browser")) || r.ConfigGone {
		t.Errorf("the settings went without a purge: %+v", r)
	}
}
