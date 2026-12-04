package cli

import (
	"context"
	"os"
	"os/exec"
	"syscall"
	"time"
)

// gitWaitDelay is how long a git step waits, once git has exited or been killed, for whatever
// it started to let go of its output.
const gitWaitDelay = 2 * time.Second

// gitCmd is every git td runs: with nobody to answer it, and bounded by ctx.
//
// It runs in a session of its own, so it has no controlling terminal: ssh cannot open /dev/tty
// to ask for a passphrase or to confirm a host key it does not know, and fails instead, which
// is batch mode without overriding the user's own GIT_SSH_COMMAND or core.sshCommand (the key
// they chose for the host). Without that, an ssh asking over the launcher took its keystrokes,
// and one asking from an update's background group was stopped on SIGTTIN and hung it.
// SSH_ASKPASS_REQUIRE=never keeps ssh from popping a graphical askpass instead, and
// GIT_TERMINAL_PROMPT=0 keeps git itself from asking for an https login.
//
// When ctx is done the whole session is killed, ssh included, and WaitDelay bounds the wait
// for any child still holding git's pipes after git itself is gone.
func gitCmd(ctx context.Context, args ...string) *exec.Cmd {
	cmd := exec.CommandContext(ctx, "git", args...)
	cmd.Env = gitEnv()
	cmd.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
	cmd.Cancel = func() error { return syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL) }
	cmd.WaitDelay = gitWaitDelay
	return cmd
}

// gitEnv is git's environment: the user's, with prompting turned off.
func gitEnv() []string {
	return append(os.Environ(),
		"GIT_TERMINAL_PROMPT=0",
		"SSH_ASKPASS_REQUIRE=never",
	)
}

// killsGroup reports whether a signal passed on to cmd goes to its whole process group, which
// a session of its own is too.
func killsGroup(cmd *exec.Cmd) bool {
	a := cmd.SysProcAttr
	return a != nil && (a.Setpgid || a.Setsid)
}
