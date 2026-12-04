package cli

import (
	"bytes"
	"encoding/json"
	"os"
	"strings"
	"testing"
)

// A repository URL is shown without the credentials an https origin can carry: td version and
// td update's output get pasted into issues.
func TestShowRepoDropsCredentials(t *testing.T) {
	for in, want := range map[string]string{
		"https://user:ghp_secret@github.com/o/td.git": "https://github.com/o/td.git",
		"https://ghp_secret@github.com/o/td.git":      "https://github.com/o/td.git",
		"ssh://git:pw@github.com/o/td.git":            "ssh://git@github.com/o/td.git",
		"ssh://git@github.com/o/td.git":               "ssh://git@github.com/o/td.git",
		"git@github.com:o/td.git":                     "git@github.com:o/td.git",
		"https://github.com/o/td.git":                 "https://github.com/o/td.git",
		"/home/me/td":                                 "/home/me/td",
		"":                                            "",
	} {
		if got := showRepo(in); got != want {
			t.Errorf("showRepo(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestVersionDoesNotPrintTheRepoCredentials(t *testing.T) {
	p := isolate(t)
	if err := os.MkdirAll(p.Prefix, 0o755); err != nil {
		t.Fatal(err)
	}
	t.Setenv("TAILDEFENSE_REPO", "https://user:ghp_secret@example.invalid/o/td.git")
	var b bytes.Buffer
	if code := PrintVersion(&b, VersionOptions{Offline: true}); code != 0 {
		t.Fatalf("exit %d", code)
	}
	if strings.Contains(b.String(), "ghp_secret") || !strings.Contains(b.String(), "example.invalid/o/td.git") {
		t.Errorf("td version:\n%s", b.String())
	}
	b.Reset()
	if code := PrintVersion(&b, VersionOptions{Offline: true, JSON: true}); code != 0 {
		t.Fatalf("exit %d", code)
	}
	var res VersionResult
	if err := json.Unmarshal(b.Bytes(), &res); err != nil {
		t.Fatal(err)
	}
	if res.Repo != "https://example.invalid/o/td.git" {
		t.Errorf("--json repo = %q", res.Repo)
	}
}
