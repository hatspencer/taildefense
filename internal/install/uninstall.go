package install

import (
	"errors"
	"os"
	"path/filepath"
	"sort"
)

// ShotsDir is the folder in the prefix where finished games' scoreboards are kept, and
// ShotPattern the name of each td saves there.
const (
	ShotsDir    = "screenshots"
	ShotPattern = "taildefense-*.png"
)

// UninstallOptions say what Uninstall takes beyond the install itself.
type UninstallOptions struct {
	// Extra names further files of td's in the prefix, as filepath.Match patterns: the caches
	// the launcher writes there.
	Extra []string
	// Purge removes the player's files td wrote as well: the screenshots it saved, and in
	// ConfigDir the entries ConfigFiles names (files, or folders removed whole).
	Purge       bool
	ConfigDir   string
	ConfigFiles []string
}

// Removal is what Uninstall did: the paths it removed, what it left, and a PATH entry it left
// alone because it is not td's.
type Removal struct {
	Removed []string
	// Kept is what stayed in the prefix and, purging, in the config folder: the player's
	// screenshots and settings when not purging, and anything td did not write either way.
	Kept    []string
	Foreign string // the PATH entry, when something other than td's link is there
	// PrefixGone and ConfigGone are whether those folders went, which each does only when
	// nothing is left in it.
	PrefixGone, ConfigGone bool
}

// Present reports whether anything of an install is there to remove: the binary, or the
// link to it.
func (p *Paths) Present() bool {
	if _, err := os.Lstat(p.BinaryPath()); err == nil {
		return true
	}
	return p.linkIsOurs()
}

// linkIsOurs reports whether the PATH entry is a symlink to the installed binary, whether or
// not the binary is still there.
func (p *Paths) linkIsOurs() bool {
	target, err := os.Readlink(p.SymlinkPath())
	if err != nil {
		return false
	}
	if !filepath.IsAbs(target) {
		target = filepath.Join(p.BinDir, target)
	}
	if filepath.Clean(target) == filepath.Clean(p.BinaryPath()) {
		return true
	}
	// The same file by another path: a prefix reached through a symlink.
	a, errA := os.Stat(target)
	b, errB := os.Stat(p.BinaryPath())
	return errA == nil && errB == nil && os.SameFile(a, b)
}

// Uninstall undoes td install: the PATH link when it points at the installed binary, the
// binary, and the records an install and an update keep in the prefix. Purging, it takes the
// screenshots td saved and the settings as well. Nothing td did not write is removed, and no
// folder is removed while anything is left in it, so a prefix or config folder pointed at a
// shared place loses only td's own files. A running td can remove its own binary: the process
// keeps the file it was started from until it exits.
func (p *Paths) Uninstall(o UninstallOptions) (Removal, error) {
	var r Removal
	var errs []error
	remove := func(path string, all bool) {
		var err error
		if _, err = os.Lstat(path); err == nil {
			if all {
				err = os.RemoveAll(path)
			} else {
				err = os.Remove(path)
			}
		}
		switch {
		case err == nil:
			r.Removed = append(r.Removed, path)
		case !os.IsNotExist(err):
			errs = append(errs, err)
		}
	}
	// sweep removes the entries of dir that match ours, keeps the rest, and removes dir when
	// that leaves it empty. folders says whether a matching folder goes whole.
	sweep := func(dir string, ours []string, folders bool, keep func(e os.DirEntry) bool) bool {
		entries, err := os.ReadDir(dir)
		if err != nil {
			if !os.IsNotExist(err) {
				errs = append(errs, err)
			}
			return false
		}
		left := false
		for _, e := range entries {
			path := filepath.Join(dir, e.Name())
			if keep != nil && keep(e) {
				left = true
				continue
			}
			if (folders || !e.IsDir()) && matchesAny(e.Name(), ours) {
				remove(path, folders)
				continue
			}
			r.Kept = append(r.Kept, path)
			left = true
		}
		if left {
			return false
		}
		if err := os.Remove(dir); err != nil {
			errs = append(errs, err)
			return false
		}
		return true
	}

	// The link first, while the binary it points at can still be compared with.
	if _, err := os.Lstat(p.SymlinkPath()); err == nil {
		if p.linkIsOurs() {
			remove(p.SymlinkPath(), false)
		} else {
			r.Foreign = p.SymlinkPath()
		}
	}

	ours := append([]string{Binary, Binary + ".new", ".repo", ".branch", ".pin", ".sha256", ".version"}, o.Extra...)
	shots := filepath.Join(p.Prefix, ShotsDir)
	var shotsLeft bool
	if o.Purge {
		// The screenshots td saved, and their folder once nothing else is in it.
		shotsLeft = !sweep(shots, []string{ShotPattern}, false, nil)
	}
	r.PrefixGone = sweep(p.Prefix, ours, false, func(e os.DirEntry) bool {
		// Purging, a screenshots folder still there holds files td did not write, already
		// listed as kept; it stays, and so does the prefix.
		return o.Purge && e.Name() == ShotsDir && shotsLeft
	})
	if o.Purge && o.ConfigDir != "" {
		r.ConfigGone = sweep(o.ConfigDir, o.ConfigFiles, true, nil)
	}
	sort.Strings(r.Kept)
	return r, errors.Join(errs...)
}

func matchesAny(name string, patterns []string) bool {
	for _, pat := range patterns {
		if ok, _ := filepath.Match(pat, name); ok {
			return true
		}
	}
	return false
}
