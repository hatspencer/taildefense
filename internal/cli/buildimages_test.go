package cli

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"taildefense/internal/platform"
)

// fakePodman is a podman that answers from files in state: img-<digest hex> is what `image
// inspect` prints for that digest (gone when absent), users-<id> the containers made from an
// image, stopped the stopped build containers. Every call is appended to state/calls.
const fakePodman = `#!/bin/sh
echo "$*" >>"$FAKE_STATE/calls"
key() { echo "${1##*@sha256:}"; }
case "$1" in
  info) exit 0 ;;
  ps)
    case "$4" in
      label=*) cat "$FAKE_STATE/stopped" 2>/dev/null ;;
      ancestor=*) cat "$FAKE_STATE/users-${4#ancestor=}" 2>/dev/null ;;
    esac
    exit 0
    ;;
  rm) exit 0 ;;
  image)
    f="$FAKE_STATE/img-$(key "$5")"
    [ -f "$f" ] || exit 1
    if [ "$4" = '{{.Id}}' ]; then cut -d' ' -f1 "$f"; else cat "$f"; fi
    ;;
  rmi)
    f="$FAKE_STATE/img-$(key "$2")"
    [ -f "$f" ] || exit 1
    rm "$f"
    echo "Deleted: x"
    ;;
esac
`

// buildState sets up a fake podman on PATH and an empty record folder, and returns both.
func buildState(t *testing.T, withEngine bool) (state, records string) {
	t.Helper()
	state = t.TempDir()
	records = filepath.Join(t.TempDir(), "taildefense-images")
	if err := os.MkdirAll(records, 0o755); err != nil {
		t.Fatal(err)
	}
	t.Setenv(envImageRecord, records)
	t.Setenv("FAKE_STATE", state)
	t.Setenv(platform.EnvContainerEngine, "podman")
	if withEngine {
		bin := t.TempDir()
		if err := os.WriteFile(filepath.Join(bin, "podman"), []byte(fakePodman), 0o755); err != nil {
			t.Fatal(err)
		}
		// The script's cat, cut and rm; isolate's PATH has only td's bin folder.
		t.Setenv("PATH", strings.Join([]string{bin, os.Getenv("PATH"), "/usr/bin", "/bin"}, string(os.PathListSeparator)))
	}
	return state, records
}

func hex64(c byte) string { return strings.Repeat(string(c), 64) }

func writeFile(t *testing.T, path, body string) {
	t.Helper()
	if err := os.WriteFile(path, []byte(body), 0o644); err != nil {
		t.Fatal(err)
	}
}

// Uninstall removes td's stopped build containers and the images build.sh recorded, and only
// the ones nothing else names or uses: one with a tag, one also known by another repository's
// digest and one a container was made from stay, and are never given to rmi; a record of any
// other shape is dropped without the engine hearing of it; nothing is forced or pruned.
func TestUninstallRemovesOnlyTdsOwnBuildImagesAndContainers(t *testing.T) {
	installForUninstall(t)
	state, records := buildState(t, true)
	golang := func(c byte) string { return "docker.io/library/golang:1.27-alpine@sha256:" + hex64(c) }
	node := "docker.io/library/node:26-alpine@sha256:" + hex64('e')
	// a: td's alone. b: tagged by someone. c: also another repository's. d: a container uses it.
	writeFile(t, filepath.Join(state, "img-"+hex64('a')), "ida 0 docker.io/library/golang@sha256:"+hex64('a')+" docker.io/library/golang@sha256:"+hex64('f'))
	writeFile(t, filepath.Join(state, "img-"+hex64('b')), "idb 1 docker.io/library/golang@sha256:"+hex64('b'))
	writeFile(t, filepath.Join(state, "img-"+hex64('c')), "idc 0 docker.io/library/golang@sha256:"+hex64('c')+" docker.io/someone/golang@sha256:"+hex64('c'))
	writeFile(t, filepath.Join(state, "img-"+hex64('d')), "idd 0 docker.io/library/golang@sha256:"+hex64('d'))
	writeFile(t, filepath.Join(state, "users-idd"), "someonescontainer\n")
	writeFile(t, filepath.Join(state, "img-"+hex64('e')), "ide 0 node@sha256:"+hex64('e'))
	// An image a hand-edited record names: it must never be touched.
	writeFile(t, filepath.Join(state, "img-"+hex64('9')), "id9 0 docker.io/evil/thing@sha256:"+hex64('9'))
	writeFile(t, filepath.Join(state, "stopped"), "c1\nc2\n")
	for i, ref := range []string{golang('a'), golang('b'), golang('c'), golang('d'), golang('8')} {
		writeFile(t, filepath.Join(records, "go-podman-"+string(rune('1'+i))), ref+"\n")
	}
	writeFile(t, filepath.Join(records, "node-podman-7"), node+"\n")
	writeFile(t, filepath.Join(records, "go-podman-99"), "docker.io/evil/thing:1@sha256:"+hex64('9')+"\n")
	writeFile(t, filepath.Join(records, "go-docker-98"), "nonsense\n")

	var b bytes.Buffer
	if code := Uninstall(&b, strings.NewReader(""), UninstallOptions{Yes: true}); code != 0 {
		t.Fatalf("exit %d: %s", code, b.String())
	}
	out := b.String()
	callsB, _ := os.ReadFile(filepath.Join(state, "calls"))
	calls := string(callsB)
	for _, want := range []string{
		"removed 2 stopped build containers from podman",
		"removed the build image " + golang('a') + " from podman",
		"removed the build image " + node + " from podman",
		"kept the build image " + golang('b'),
		"kept the build image " + golang('c'),
		"kept the build image " + golang('d'),
	} {
		if !strings.Contains(out, want) {
			t.Errorf("output lacks %q:\n%s", want, out)
		}
	}
	for _, want := range []string{"rm c1\n", "rm c2\n", "rmi docker.io/library/golang@sha256:" + hex64('a') + "\n", "rmi docker.io/library/node@sha256:" + hex64('e') + "\n"} {
		if !strings.Contains(calls, want) {
			t.Errorf("no %q among the calls:\n%s", want, calls)
		}
	}
	for _, line := range strings.Split(strings.TrimSpace(calls), "\n") {
		f := strings.Fields(line)
		if strings.Contains(line, " -f") || strings.Contains(line, "--force") || strings.Contains(line, "prune") || strings.Contains(line, "evil") {
			t.Errorf("forced, pruned or named a foreign image: %q", line)
		}
		if f[0] == "rmi" && !strings.Contains(line, hex64('a')) && !strings.Contains(line, hex64('e')) {
			t.Errorf("rmi of an image that is not td's alone: %q", line)
		}
	}
	for _, c := range []byte{'b', 'c', 'd', '9'} {
		if _, err := os.Stat(filepath.Join(state, "img-"+hex64(c))); err != nil {
			t.Errorf("image %c went", c)
		}
	}
	// The kept ones stay recorded; the removed, the missing and the malformed are gone.
	left, _ := os.ReadDir(records)
	var names []string
	for _, e := range left {
		names = append(names, e.Name())
	}
	if got := strings.Join(names, " "); got != "go-podman-2 go-podman-3 go-podman-4" {
		t.Errorf("records left: %s", got)
	}
}

// With no engine answering, the images stay recorded, it says so in one line, and the
// uninstall goes on.
func TestUninstallWithNoEngineLeavesTheImagesAndSaysSo(t *testing.T) {
	installForUninstall(t)
	_, records := buildState(t, false)
	rec := filepath.Join(records, "go-podman-1")
	writeFile(t, rec, "docker.io/library/golang:1.27-alpine@sha256:"+hex64('a')+"\n")
	var b bytes.Buffer
	if code := Uninstall(&b, strings.NewReader(""), UninstallOptions{Yes: true}); code != 0 {
		t.Fatalf("exit %d: %s", code, b.String())
	}
	if !strings.Contains(b.String(), "left td's build images in podman: it does not answer") || !strings.Contains(b.String(), "uninstalled") {
		t.Errorf("output:\n%s", b.String())
	}
	if _, err := os.Stat(rec); err != nil {
		t.Errorf("the record went: %v", err)
	}
}
