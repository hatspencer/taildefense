package cli

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"

	"taildefense/internal/platform"
	"taildefense/internal/ui"
)

// What build.sh leaves on a machine besides the binary: the golang and node images it pulled,
// and a build container only when a run was killed too hard for its own cleanup. build.sh
// records each pinned image it built with in a folder of its own (IMAGE_RECORD there), and
// td uninstall removes what those records name, under the rule build.sh follows for an image a
// bumped pin replaced. Nothing it did not record and nothing without td's label is a candidate.

// buildLabel is the label build.sh puts on every build container (its BUILD_LABEL).
const buildLabel = "dev.taildefense.build=td"

// envImageRecord moves the records, as it does for build.sh.
const envImageRecord = "TAILDEFENSE_IMAGE_RECORD"

// engineCommandTimeout bounds one engine command; a variable so a test need not wait it out.
var engineCommandTimeout = 30 * time.Second

var (
	// recordFile is the name build.sh gives a record: kind, engine, cksum of the reference.
	recordFile = regexp.MustCompile(`^(go|node)-(docker|podman)-[0-9]+$`)
	// recordRef is the only shape a record may hold, per kind: what the pins look like.
	recordRef = map[string]*regexp.Regexp{
		"go":   regexp.MustCompile(`^docker\.io/library/(golang):[A-Za-z0-9._-]+@(sha256:[0-9a-f]{64})$`),
		"node": regexp.MustCompile(`^docker\.io/library/(node):[A-Za-z0-9._-]+@(sha256:[0-9a-f]{64})$`),
	}
)

// imageRecordDir is where build.sh keeps its records.
func imageRecordDir(home string) string {
	if v := os.Getenv(envImageRecord); v != "" {
		return v
	}
	return filepath.Join(home, ".cache", "taildefense-images")
}

// buildImage is one valid record: the file, the reference it holds, and the reference rmi is
// given, repository@digest.
type buildImage struct {
	file, ref, byDigest, repo string
}

// readImageRecords reads the records, by engine. A file of any other name or holding anything
// but a pin's shape is deleted unread past that check: it cannot name an image to remove.
func readImageRecords(dir string) map[string][]buildImage {
	out := map[string][]buildImage{}
	entries, err := os.ReadDir(dir)
	if err != nil {
		return out
	}
	for _, e := range entries {
		path := filepath.Join(dir, e.Name())
		m := recordFile.FindStringSubmatch(e.Name())
		if m == nil || !e.Type().IsRegular() {
			if strings.HasPrefix(e.Name(), ".new-") || m != nil {
				os.Remove(path) // a write a killed build left, or not a file at all
			}
			continue
		}
		b, err := os.ReadFile(path)
		if err != nil {
			continue
		}
		ref := strings.TrimSpace(string(b))
		r := recordRef[m[1]].FindStringSubmatch(ref)
		if r == nil {
			os.Remove(path)
			continue
		}
		out[m[2]] = append(out[m[2]], buildImage{
			file: path, ref: ref, repo: r[1],
			byDigest: "docker.io/library/" + r[1] + "@" + r[2],
		})
	}
	return out
}

// engineOut runs one engine command and returns its standard output.
func engineOut(engine string, args ...string) (string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), engineCommandTimeout)
	defer cancel()
	cmd := exec.CommandContext(ctx, engine, args...)
	cmd.WaitDelay = time.Second
	out, err := cmd.Output()
	return string(out), err
}

// imageAlone says the image is td's alone, as build.sh's image_alone does: no tag (one pulled
// by digest has none, so a tag is another project's), every digest it is known by of its own
// repository, and no container of any kind made from it. Then a plain rmi deletes it rather
// than untagging a name someone else holds. Any command that fails says no.
func imageAlone(engine string, img buildImage) bool {
	out, err := engineOut(engine, "image", "inspect", "--format",
		"{{.Id}} {{len .RepoTags}}{{range .RepoDigests}} {{.}}{{end}}", img.byDigest)
	if err != nil {
		return false
	}
	f := strings.Fields(out)
	if len(f) < 3 || f[1] != "0" {
		return false
	}
	for _, d := range f[2:] {
		d = strings.TrimPrefix(d, "docker.io/")
		if !strings.HasPrefix(d, "library/"+img.repo+"@sha256:") && !strings.HasPrefix(d, img.repo+"@sha256:") {
			return false
		}
	}
	users, err := engineOut(engine, "ps", "-aq", "--filter", "ancestor="+f[0])
	return err == nil && strings.TrimSpace(users) == ""
}

// imageExists says whether the engine still has the image.
func imageExists(engine, ref string) bool {
	_, err := engineOut(engine, "image", "inspect", "--format", "{{.Id}}", ref)
	return err == nil
}

// cleanBuild removes what builds left in the engines that answer: the stopped containers that
// carry td's build label, and the images td recorded, each only while td's alone and never by
// force. A running build container is a build going on and is left. Nothing here fails the
// uninstall: an engine that does not answer, or an image something else holds, is one line.
func cleanBuild(p *ui.Printer, home string) {
	dir := imageRecordDir(home)
	records := readImageRecords(dir)
	engines := platform.ContainerEngines()
	answered := map[string]bool{}
	for _, engine := range engines {
		answered[engine] = true
		out, err := engineOut(engine, "ps", "-aq", "--filter", "label="+buildLabel,
			"--filter", "status=exited", "--filter", "status=created")
		if err == nil {
			removed := 0
			for _, id := range strings.Fields(out) {
				if _, err := engineOut(engine, "rm", id); err == nil {
					removed++
				}
			}
			if removed > 0 {
				p.OK("removed %s from %s", plural(removed, "stopped build container"), engine)
			}
		}
		for _, img := range records[engine] {
			if !imageExists(engine, img.byDigest) {
				os.Remove(img.file)
				continue
			}
			if imageAlone(engine, img) {
				out, err := engineOut(engine, "rmi", img.byDigest)
				if err == nil && strings.Contains(out, "Deleted") {
					p.OK("removed the build image %s from %s", img.ref, engine)
				}
			}
			if imageExists(engine, img.byDigest) {
				p.Info("kept the build image %s in %s: something else names or uses it", img.ref, engine)
			} else {
				os.Remove(img.file)
			}
		}
	}
	var silent []string
	for engine := range records {
		if !answered[engine] {
			silent = append(silent, engine)
		}
	}
	sort.Strings(silent)
	if len(silent) > 0 {
		p.Info("left td's build images in %s: it does not answer", strings.Join(silent, " and "))
	}
	if os.Remove(dir) == nil && len(records) > 0 {
		p.OK("removed %s", tilde(dir))
	}
}
