package install

import (
	"os"
	"path/filepath"
	"slices"
	"testing"
)

// fakeInstall lays out what td install and a launcher leave: the binary, its records, the
// link on PATH, a cache, and a finished game's screenshot.
func fakeInstall(t *testing.T) *Paths {
	t.Helper()
	p := &Paths{Prefix: filepath.Join(t.TempDir(), "prefix"), BinDir: filepath.Join(t.TempDir(), "bin")}
	if err := os.MkdirAll(p.Prefix, 0o755); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{Binary, ".repo", ".branch", ".pin", ".sha256", ".version", "selfcheck", ".news"} {
		if err := os.WriteFile(filepath.Join(p.Prefix, name), []byte("x\n"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	if err := p.Link(); err != nil {
		t.Fatal(err)
	}
	return p
}

func exists(path string) bool {
	_, err := os.Lstat(path)
	return err == nil
}

func TestUninstallRemovesTheInstallAndAnEmptyPrefix(t *testing.T) {
	p := fakeInstall(t)
	if !p.Present() {
		t.Fatal("a fresh install is not present")
	}
	r, err := p.Uninstall(UninstallOptions{Extra: []string{"selfcheck", ".news"}})
	if err != nil {
		t.Fatal(err)
	}
	if exists(p.SymlinkPath()) || exists(p.BinaryPath()) || exists(p.Prefix) {
		t.Errorf("left behind: link %v, binary %v, prefix %v", exists(p.SymlinkPath()), exists(p.BinaryPath()), exists(p.Prefix))
	}
	if !r.PrefixGone || len(r.Kept) != 0 || r.Foreign != "" {
		t.Errorf("removal = %+v", r)
	}
	if !slices.Contains(r.Removed, p.SymlinkPath()) || !slices.Contains(r.Removed, p.BinaryPath()) {
		t.Errorf("removed = %v", r.Removed)
	}
	if !exists(p.BinDir) {
		t.Error("the bin directory is not td's to remove")
	}
	if p.Present() {
		t.Error("still present after uninstalling")
	}
}

func TestUninstallKeepsThePlayersFiles(t *testing.T) {
	p := fakeInstall(t)
	shots := filepath.Join(p.Prefix, "screenshots")
	if err := os.MkdirAll(shots, 0o755); err != nil {
		t.Fatal(err)
	}
	shot := filepath.Join(shots, "game.png")
	if err := os.WriteFile(shot, []byte("png"), 0o644); err != nil {
		t.Fatal(err)
	}
	mine := filepath.Join(p.Prefix, "notes.txt")
	if err := os.WriteFile(mine, []byte("mine"), 0o644); err != nil {
		t.Fatal(err)
	}
	r, err := p.Uninstall(UninstallOptions{Extra: []string{"selfcheck", ".news"}})
	if err != nil {
		t.Fatal(err)
	}
	if !exists(shot) || !exists(mine) {
		t.Error("the player's files went")
	}
	if exists(p.BinaryPath()) || exists(filepath.Join(p.Prefix, "selfcheck")) || exists(p.VersionFile()) {
		t.Error("td's own files stayed")
	}
	if r.PrefixGone || !slices.Equal(r.Kept, []string{mine, shots}) {
		t.Errorf("removal = %+v", r)
	}
}

func TestUninstallLeavesAForeignLinkAlone(t *testing.T) {
	p := fakeInstall(t)
	other := filepath.Join(t.TempDir(), "td")
	if err := os.WriteFile(other, []byte("another td"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(p.SymlinkPath()); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(other, p.SymlinkPath()); err != nil {
		t.Fatal(err)
	}
	r, err := p.Uninstall(UninstallOptions{})
	if err != nil {
		t.Fatal(err)
	}
	if r.Foreign != p.SymlinkPath() || !exists(p.SymlinkPath()) || !exists(other) {
		t.Errorf("a link to another td was touched: %+v", r)
	}
	if exists(p.BinaryPath()) {
		t.Error("the installed binary stayed")
	}

	// A plain file on PATH is not td's link either.
	q := fakeInstall(t)
	if err := os.Remove(q.SymlinkPath()); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(q.SymlinkPath(), []byte("a copy"), 0o755); err != nil {
		t.Fatal(err)
	}
	if r, _ := q.Uninstall(UninstallOptions{}); r.Foreign != q.SymlinkPath() || !exists(q.SymlinkPath()) {
		t.Errorf("a plain file on PATH was removed: %+v", r)
	}
}

func TestUninstallFindsARelativeLinkAndADanglingOne(t *testing.T) {
	p := fakeInstall(t)
	rel, err := filepath.Rel(p.BinDir, p.BinaryPath())
	if err != nil {
		t.Fatal(err)
	}
	os.Remove(p.SymlinkPath())
	if err := os.Symlink(rel, p.SymlinkPath()); err != nil {
		t.Fatal(err)
	}
	// The binary gone already: the link to where it was is still td's.
	os.Remove(p.BinaryPath())
	if !p.Present() {
		t.Fatal("a link to the install is something to remove")
	}
	if _, err := p.Uninstall(UninstallOptions{}); err != nil {
		t.Fatal(err)
	}
	if exists(p.SymlinkPath()) {
		t.Error("td's relative link stayed")
	}
}

func TestNothingToUninstall(t *testing.T) {
	p := &Paths{Prefix: filepath.Join(t.TempDir(), "none"), BinDir: filepath.Join(t.TempDir(), "bin")}
	if p.Present() {
		t.Fatal("nothing is installed")
	}
	r, err := p.Uninstall(UninstallOptions{})
	if err != nil || len(r.Removed) != 0 || r.PrefixGone {
		t.Errorf("uninstalling nothing: %+v, %v", r, err)
	}
}
