package cli

import (
	"bufio"
	"io"
	"os"
	"path/filepath"
	"strings"

	"taildefense/internal/config"
	"taildefense/internal/install"
	"taildefense/internal/platform"
	"taildefense/internal/ui"
)

// UninstallOptions are the flags of `td uninstall`.
type UninstallOptions struct {
	Yes   bool // go ahead without asking: -y, or the launcher, which has asked already
	Purge bool // remove the settings and screenshots too: --purge
}

// Uninstall is `td uninstall`: undo td install. It removes the link on PATH when it is td's,
// the installed binary, the records an install and an update keep beside it and the launcher's
// caches there, any update clone a killed update left under ~/.cache, and what builds left in
// the container engines: td's stopped build containers and the golang and node images build.sh
// recorded pulling, each only while nothing else names or uses it (cleanBuild). td installs no
// timer or service of any kind (it never updates itself), so there is nothing else to undo.
//
// By default the settings and the finished games' screenshots stay, and it says where. With
// Purge it removes everything td wrote for the player as well: the screenshots it saved, the
// settings file and the browser profiles td keeps for the game, and the folders they were in
// once nothing else is left there.
//
// On a terminal it asks first, naming which of the two it is about to do, and anything but yes
// is no. Off a terminal and without Yes it refuses, since nobody is there to answer.
func Uninstall(w io.Writer, in io.Reader, o UninstallOptions) int {
	p := ui.New(w)
	paths, err := install.Resolve()
	if err != nil {
		p.Fail("%v", err)
		return 1
	}
	if !ui.BannerSuppressed() {
		p.Step("uninstall")
	}
	if !paths.Present() {
		p.Fail("td is not installed in %s; nothing to uninstall", tilde(paths.Prefix))
		return 1
	}
	cfg, cfgErr := config.Dir()
	if !o.Yes {
		if !platform.StdinInteractive() {
			p.Fail("td uninstall asks before removing anything, and nobody is here to answer")
			p.Detail("to go ahead without asking: td uninstall -y (add --purge to remove your settings too)")
			return 2
		}
		if o.Purge {
			p.Warn("this removes td and everything it wrote: %s, %s, its build images, and your settings in %s",
				tilde(paths.SymlinkPath()), tilde(paths.Prefix), tilde(cfg))
			p.Raw("  remove td and everything it wrote? [y/N] ")
		} else {
			p.Info("this removes td from %s and %s with its build images, and keeps your settings and screenshots",
				tilde(paths.Prefix), tilde(paths.SymlinkPath()))
			p.Raw("  uninstall td, keeping your settings? [y/N] ")
		}
		answer, _ := bufio.NewReader(in).ReadString('\n')
		if a := strings.ToLower(strings.TrimSpace(answer)); a != "y" && a != "yes" {
			p.Note("nothing removed")
			return 1
		}
	}

	opts := install.UninstallOptions{Extra: []string{selfcheckFile, ".selfcheck-*", newsFile}, Purge: o.Purge}
	if o.Purge && cfgErr == nil {
		opts.ConfigDir = cfg
		// The settings, one being written when td was stopped, and the profiles td's browsers
		// keep for the game (web/browsers.go).
		opts.ConfigFiles = []string{config.File, config.LockFile, ".prefs-*", "browser"}
	}
	home, herr := os.UserHomeDir()
	if herr == nil {
		cleanBuild(p, home)
	}
	r, err := paths.Uninstall(opts)
	if herr == nil {
		sweepScratch(filepath.Join(home, ".cache"))
	}
	ReportUninstall(p, paths, r, o.Purge)
	if err != nil {
		p.Fail("could not remove all of it: %v", err)
		return 1
	}
	return 0
}

// ReportUninstall says what an uninstall removed and what it left, and where.
func ReportUninstall(p *ui.Printer, paths *install.Paths, r install.Removal, purged bool) {
	shotsDir := filepath.Join(paths.Prefix, install.ShotsDir)
	shots := 0
	for _, path := range r.Removed {
		if filepath.Dir(path) == shotsDir {
			shots++ // one line for them all: there may be hundreds
			continue
		}
		p.OK("removed %s", tilde(path))
	}
	if shots > 0 {
		p.OK("removed %s from %s", plural(shots, "screenshot"), tilde(shotsDir))
	}
	if r.PrefixGone {
		p.OK("removed %s", tilde(paths.Prefix))
	}
	cfg, cfgErr := config.Dir()
	if r.ConfigGone && cfgErr == nil {
		p.OK("removed %s", tilde(cfg))
	}
	if r.Foreign != "" {
		p.Warn("%s is not td's link to %s; left as it is", tilde(r.Foreign), tilde(paths.BinaryPath()))
	}
	for _, path := range r.Kept {
		switch {
		case !purged && path == shotsDir:
			p.Info("kept %s: the finished games' scoreboards", tilde(path))
		case purged:
			p.Info("left %s: td did not write it", tilde(path))
		default:
			p.Info("kept %s", tilde(path))
		}
	}
	if len(r.Kept) > 0 {
		p.Detail("remove what is yours by hand if you do not want it")
	}
	if !purged && cfgErr == nil {
		if _, err := os.Stat(cfg); err == nil {
			p.Info("kept your settings in %s", tilde(cfg))
			p.Detail("remove that folder too to forget them")
		}
	}
	p.OK("td is uninstalled; a checkout's ./build.sh install puts it back")
}
