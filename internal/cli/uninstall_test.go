package cli

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"taildefense/internal/config"
	"taildefense/internal/install"
	"taildefense/internal/platform"
)

// installForUninstall puts a real install in temporary places, with a screenshot and settings.
func installForUninstall(t *testing.T) (shot, settings string) {
	t.Helper()
	p := isolate(t)
	settings = filepath.Join(filepath.Dir(p.Prefix), "config")
	t.Setenv(config.EnvConfigDir, settings)
	if err := os.MkdirAll(settings, 0o755); err != nil {
		t.Fatal(err)
	}
	var b bytes.Buffer
	if code := Install(&b, true); code != 0 {
		t.Fatalf("install exit %d: %s", code, b.String())
	}
	shot = filepath.Join(p.Prefix, "screenshots", "taildefense-20261202-101010-wave4.png")
	if err := os.MkdirAll(filepath.Dir(shot), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(shot, []byte("png"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(p.Prefix, selfcheckFile), []byte("{}\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	return shot, settings
}

func TestUninstallRemovesTheInstallAndSaysWhatStays(t *testing.T) {
	shot, settings := installForUninstall(t)
	p := resolveForTest(t)
	var b bytes.Buffer
	if code := Uninstall(&b, strings.NewReader(""), UninstallOptions{Yes: true}); code != 0 {
		t.Fatalf("exit %d: %s", code, b.String())
	}
	for _, gone := range []string{p.BinaryPath(), p.SymlinkPath(), p.VersionFile(), p.SumFile(), filepath.Join(p.Prefix, selfcheckFile)} {
		if _, err := os.Lstat(gone); err == nil {
			t.Errorf("%s is still there", gone)
		}
	}
	if _, err := os.Stat(shot); err != nil {
		t.Errorf("the screenshot went: %v", err)
	}
	if _, err := os.Stat(settings); err != nil {
		t.Errorf("the settings went: %v", err)
	}
	out := b.String()
	for _, want := range []string{"removed " + tilde(p.BinaryPath()), "removed " + tilde(p.SymlinkPath()), "kept " + tilde(filepath.Join(p.Prefix, "screenshots")), "kept your settings in " + tilde(settings), "uninstalled"} {
		if !strings.Contains(out, want) {
			t.Errorf("output lacks %q:\n%s", want, out)
		}
	}

	// Again, there is nothing left to remove, and it says so.
	b.Reset()
	if code := Uninstall(&b, strings.NewReader(""), UninstallOptions{Yes: true}); code != 1 || !strings.Contains(b.String(), "not installed") {
		t.Errorf("second uninstall: exit %d: %s", code, b.String())
	}
}

// resolveForTest is the paths isolate set up, read back without making new ones.
func resolveForTest(t *testing.T) *install.Paths {
	t.Helper()
	p, err := install.Resolve()
	if err != nil {
		t.Fatal(err)
	}
	return p
}

func TestUninstallAsksAndTakesNoForAnAnswer(t *testing.T) {
	installForUninstall(t)
	p := resolveForTest(t)
	defer platform.SetStdinTTYForTest(true)()
	for _, answer := range []string{"\n", "n\n", "no\n", "whatever\n", ""} {
		var b bytes.Buffer
		if code := Uninstall(&b, strings.NewReader(answer), UninstallOptions{}); code != 1 {
			t.Errorf("answer %q: exit %d", answer, code)
		}
		if !strings.Contains(b.String(), "[y/N]") || !strings.Contains(b.String(), "nothing removed") {
			t.Errorf("answer %q: %s", answer, b.String())
		}
		if _, err := os.Stat(p.BinaryPath()); err != nil {
			t.Fatalf("answer %q removed the binary", answer)
		}
	}
	var b bytes.Buffer
	if code := Uninstall(&b, strings.NewReader("y\n"), UninstallOptions{}); code != 0 {
		t.Fatalf("yes: exit %d: %s", code, b.String())
	}
	if _, err := os.Stat(p.BinaryPath()); err == nil {
		t.Error("yes left the binary")
	}
}

func TestUninstallOffATerminalNeedsYes(t *testing.T) {
	installForUninstall(t)
	p := resolveForTest(t)
	defer platform.SetStdinTTYForTest(false)()
	var b bytes.Buffer
	if code := Uninstall(&b, strings.NewReader("y\n"), UninstallOptions{}); code != 2 || !strings.Contains(b.String(), "td uninstall -y") {
		t.Errorf("exit %d: %s", code, b.String())
	}
	if _, err := os.Stat(p.BinaryPath()); err != nil {
		t.Error("removed without a yes")
	}
}

// The question names which of the two uninstalls is about to happen.
func TestUninstallAsksWhichItIs(t *testing.T) {
	installForUninstall(t)
	defer platform.SetStdinTTYForTest(true)()
	var keep, purge bytes.Buffer
	Uninstall(&keep, strings.NewReader("n\n"), UninstallOptions{})
	Uninstall(&purge, strings.NewReader("n\n"), UninstallOptions{Purge: true})
	if !strings.Contains(keep.String(), "keeping your settings? [y/N]") {
		t.Errorf("keeping: %s", keep.String())
	}
	if !strings.Contains(purge.String(), "everything it wrote? [y/N]") || !strings.Contains(purge.String(), "your settings in") {
		t.Errorf("purging: %s", purge.String())
	}
}

func TestUninstallPurgeRemovesEverythingTdWrote(t *testing.T) {
	shot, settings := installForUninstall(t)
	p := resolveForTest(t)
	for _, f := range []string{filepath.Join(settings, config.File), filepath.Join(settings, config.LockFile), filepath.Join(settings, "browser", "chrome", "user.js")} {
		if err := os.MkdirAll(filepath.Dir(f), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(f, []byte("x"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	var b bytes.Buffer
	if code := Uninstall(&b, strings.NewReader(""), UninstallOptions{Yes: true, Purge: true}); code != 0 {
		t.Fatalf("exit %d: %s", code, b.String())
	}
	for _, gone := range []string{p.Prefix, p.SymlinkPath(), shot, settings} {
		if _, err := os.Lstat(gone); err == nil {
			t.Errorf("%s is still there", gone)
		}
	}
	if _, err := os.Stat(filepath.Dir(settings)); err != nil {
		t.Errorf("the folder above the settings went: %v", err)
	}
	out := b.String()
	for _, want := range []string{"removed 1 screenshot from " + tilde(filepath.Dir(shot)), "removed " + tilde(filepath.Join(settings, config.File)),
		"removed " + tilde(filepath.Join(settings, "browser")), "removed " + tilde(settings), "removed " + tilde(p.Prefix), "uninstalled"} {
		if !strings.Contains(out, want) {
			t.Errorf("output lacks %q:\n%s", want, out)
		}
	}
	if strings.Contains(out, "kept") {
		t.Errorf("a purge kept something:\n%s", out)
	}
}

func TestUninstallWithNothingInstalled(t *testing.T) {
	isolate(t)
	var b bytes.Buffer
	if code := Uninstall(&b, strings.NewReader(""), UninstallOptions{Yes: true}); code != 1 || !strings.Contains(b.String(), "nothing to uninstall") {
		t.Errorf("exit %d: %s", code, b.String())
	}
}
