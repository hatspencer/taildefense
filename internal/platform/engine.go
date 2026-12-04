package platform

import (
	"context"
	"os"
	"os/exec"
	"strings"
	"time"
)

// EnvContainerEngine overrides which container engines are tried, as a space-separated list.
// The same variable build.sh reads, so one machine cannot have the script and the binary
// disagreeing about which engine it has.
const EnvContainerEngine = "TAILDEFENSE_CONTAINER_ENGINE"

// ContainerEngine names the engine to use: Docker when its daemon answers, otherwise Podman.
// Both are first-class on macOS and Linux, and the search order matches build.sh.
//
// The daemon is probed rather than only the executable, because an installed Docker with a
// stopped daemon is the ordinary case on a laptop, and noticing it here is what makes the fall
// through to a working Podman happen. `info` is the cheapest command that needs the daemon.
//
// Shared rather than duplicated: `td update` builds in a container and the Atlassian MCP
// server runs in one, and two copies of this would drift into disagreeing about the same
// machine. That is the whole reason it moved here.
func ContainerEngine() (string, bool) {
	for _, name := range containerEngineCandidates() {
		if _, ok := LookPath(name); !ok {
			continue
		}
		if answers(name) {
			return name, true
		}
	}
	return "", false
}

// ContainerEngines names every engine whose daemon answers, in the order ContainerEngine tries
// them: td uninstall cleans up after builds in each, since an earlier build may have used the
// one that is not first now.
func ContainerEngines() []string {
	var out []string
	for _, name := range containerEngineCandidates() {
		if _, ok := LookPath(name); ok && answers(name) {
			out = append(out, name)
		}
	}
	return out
}

// engineTimeout is how long an engine's daemon has to answer `info`; a variable so a test
// need not wait it out.
var engineTimeout = 10 * time.Second

// answers reports whether name's daemon answers `info` within engineTimeout. One starting up
// (Docker Desktop, colima) or wedged would otherwise hold td update and td doctor for ever.
func answers(name string) bool {
	ctx, cancel := context.WithTimeout(context.Background(), engineTimeout)
	defer cancel()
	cmd := exec.CommandContext(ctx, name, "info")
	cmd.WaitDelay = time.Second
	return cmd.Run() == nil
}

// containerEngineCandidates is the one place the order and the override live.
func containerEngineCandidates() []string {
	if v := strings.TrimSpace(os.Getenv(EnvContainerEngine)); v != "" {
		return strings.Fields(v)
	}
	return []string{"docker", "podman"}
}
