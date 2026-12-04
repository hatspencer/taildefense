package cli

import (
	"net/url"
	"os"
	"path/filepath"
	"strings"

	"taildefense/internal/plain"
)

// oneLine makes transcript text safe for one table cell: escapes and control characters are
// stripped, because a title or a tool summary is text an agent wrote and must not be able to
// drive the terminal, and runs of whitespace collapse so nothing wraps.
func oneLine(s string) string { return plain.Line(s) }

// showRepo is a repository URL as td shows it: an https origin recorded with a token in it
// (https://user:ghp_…@github.com/…) loses its credentials, and any other URL its password,
// because td version and td update's output get pasted into issues. An scp-style address
// (git@host:path) and a path have none to lose.
func showRepo(repo string) string {
	u, err := url.Parse(repo)
	if err != nil || u.Scheme == "" || u.User == nil {
		return repo
	}
	if u.Scheme == "http" || u.Scheme == "https" {
		u.User = nil
	} else {
		u.User = url.User(u.User.Username())
	}
	return u.String()
}

// hideRepo replaces repo in s, a message git or td wrote, with what showRepo shows of it.
func hideRepo(s, repo string) string {
	if repo == "" {
		return s
	}
	return strings.ReplaceAll(s, repo, showRepo(repo))
}

// tilde shortens a path under the home directory to ~/...
func tilde(p string) string {
	home, err := os.UserHomeDir()
	if err != nil || home == "" || home == "/" {
		return p
	}
	if p == home {
		return "~"
	}
	if rest, ok := strings.CutPrefix(p, home+string(filepath.Separator)); ok {
		return "~/" + rest
	}
	return p
}
