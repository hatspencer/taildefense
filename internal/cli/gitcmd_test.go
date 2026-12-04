package cli

import (
	"context"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
	"time"
)

// envValue is the value a command's environment ends up with for key: exec keeps the last.
func envValue(env []string, key string) (string, bool) {
	v, ok := "", false
	for _, kv := range env {
		if k, val, found := strings.Cut(kv, "="); found && k == key {
			v, ok = val, true
		}
	}
	return v, ok
}

// Every git td runs has nobody to answer it, and keeps the ssh the user chose: their own
// GIT_SSH_COMMAND (or core.sshCommand, which a GIT_SSH_COMMAND of td's would override) picks
// their key. It cannot prompt because it has no terminal at all: a session of its own.
func TestGitCmdCannotPromptAndKeepsTheUsersSSH(t *testing.T) {
	t.Setenv("GIT_SSH_COMMAND", "ssh -i /keys/other")
	cmd := gitCmd(context.Background(), "ls-remote", "x")
	if v, _ := envValue(cmd.Env, "GIT_SSH_COMMAND"); v != "ssh -i /keys/other" {
		t.Errorf("GIT_SSH_COMMAND = %q: the user's own ssh was replaced", v)
	}
	if v, _ := envValue(cmd.Env, "GIT_TERMINAL_PROMPT"); v != "0" {
		t.Errorf("GIT_TERMINAL_PROMPT = %q", v)
	}
	if v, _ := envValue(cmd.Env, "SSH_ASKPASS_REQUIRE"); v != "never" {
		t.Errorf("SSH_ASKPASS_REQUIRE = %q: ssh could still pop up an askpass", v)
	}
	if cmd.SysProcAttr == nil || !cmd.SysProcAttr.Setsid {
		t.Error("git keeps the terminal: ssh can open /dev/tty and ask for a passphrase or a host key")
	}
	if cmd.WaitDelay <= 0 {
		t.Error("no WaitDelay: an ssh left holding git's pipes keeps Wait from returning")
	}
	t.Setenv("GIT_SSH_COMMAND", "")
	os.Unsetenv("GIT_SSH_COMMAND")
	if v, ok := envValue(gitCmd(context.Background(), "x").Env, "GIT_SSH_COMMAND"); ok {
		t.Errorf("GIT_SSH_COMMAND = %q set by td: it would override the user's core.sshCommand", v)
	}
}

// An update's steps run in a process group a ctrl+c is passed to; git's session is one.
func TestGroupKeepsGitsSession(t *testing.T) {
	cmd := group(gitCmd(context.Background(), "clone"))
	if !cmd.SysProcAttr.Setsid || cmd.SysProcAttr.Setpgid {
		t.Errorf("group() on a git step: %+v", cmd.SysProcAttr)
	}
	if !killsGroup(cmd) {
		t.Error("an interrupt would reach git alone, not the ssh it started")
	}
}

// No git in this package is started any other way than through gitCmd: the clone, the
// ls-remote and the news fetch each built their own environment, and two of them let ssh ask.
func TestEveryGitGoesThroughGitCmd(t *testing.T) {
	files, err := filepath.Glob("*.go")
	if err != nil {
		t.Fatal(err)
	}
	direct := regexp.MustCompile(`exec\.Command(Context)?\((ctx, )?"git"`)
	for _, f := range files {
		if strings.HasSuffix(f, "_test.go") || f == "gitcmd.go" {
			continue
		}
		b, err := os.ReadFile(f)
		if err != nil {
			t.Fatal(err)
		}
		for i, line := range strings.Split(string(b), "\n") {
			if direct.MatchString(line) {
				t.Errorf("%s:%d runs git directly: %s", f, i+1, strings.TrimSpace(line))
			}
		}
	}
}

// fakeGitOnPath puts a git that runs script first on PATH.
func fakeGitOnPath(t *testing.T, script string) {
	t.Helper()
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "git"), []byte("#!/bin/sh\n"+script+"\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", dir+string(os.PathListSeparator)+os.Getenv("PATH"))
}

// A git that hangs (an ssh waiting on a network that drops packets) is killed at the timeout
// with everything it started, and the answer comes back then, not when the child lets go.
func TestRemoteHeadGivesUpAtItsTimeout(t *testing.T) {
	fakeGitOnPath(t, "sleep 30 &\nsleep 30")
	old := remoteHeadTimeout
	remoteHeadTimeout = 300 * time.Millisecond
	t.Cleanup(func() { remoteHeadTimeout = old })
	start := time.Now()
	_, err := remoteHead("git@example.invalid:x.git", "main")
	if took := time.Since(start); took > 3*time.Second {
		t.Fatalf("remoteHead took %v with a %v timeout", took, remoteHeadTimeout)
	}
	if err == nil || !strings.Contains(err.Error(), "did not answer") {
		t.Errorf("err = %v", err)
	}
}

// A git that exits but leaves a child holding its stderr (the ssh it started, stopped on a
// prompt) does not keep the step from returning.
func TestGitStepReturnsWhenAChildHoldsItsPipes(t *testing.T) {
	fakeGitOnPath(t, "sleep 8 &\nexit 0")
	cmd := gitCmd(context.Background(), "clone")
	var stderr strings.Builder
	cmd.Stderr = &stderr
	start := time.Now()
	_ = cmd.Run()
	if took := time.Since(start); took > gitWaitDelay+2*time.Second {
		t.Fatalf("Run took %v", took)
	}
}
