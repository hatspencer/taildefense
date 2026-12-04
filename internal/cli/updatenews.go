package cli

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"taildefense/internal/install"
	"taildefense/internal/ui"
)

// News is what an update says after installing: the commit subjects between the build that
// was installed and the one that replaced it, read from the update's own clone. An update to
// an older commit (td update -c) lists the commits it took out instead.
//
// The clone is shallow, so it is deepened first, blobs left out: commit messages are all this
// needs, and a few hundred of them cost about a second. Everything here is best-effort. A
// fetch that fails, or an installed commit that is not in the deepened history (a local dirty
// build, a branch switch, an install older than newsDepth), still shows the most recent
// commits rather than nothing, and says that is what they are.
const (
	newsDepth        = 200
	newsShown        = 15
	newsSubjectWidth = 96
	newsTimeout      = 30 * time.Second
)

type change struct {
	Hash    string
	Subject string
}

type updateNews struct {
	From  string
	To    string
	Found bool
	// Back is an update that went back, td update -c to an older commit: Changes are then the
	// commits it took out, From's own history that To does not have.
	Back    bool
	Changes []change
}

func printNews(p *ui.Printer, n updateNews, source string) {
	head := n.headline("→", source)
	if head == "" {
		return
	}
	p.Step("%s", head)
	list, more := n.shown()
	for _, c := range list {
		p.Plain("    %s  %s", ui.StyleInfo.Render(c.Hash), c.Subject)
	}
	if more > 0 {
		p.Note("+ %s", plural(more, "more commit"))
	}
}

func readNews(dir, installed, to string) updateNews {
	n := updateNews{From: baseCommit(installed), To: to}
	// Bounded: the deepening fetch goes to the network, and news never holds up an update.
	ctx, cancel := context.WithTimeout(context.Background(), newsTimeout)
	defer cancel()
	git := func(args ...string) (string, error) {
		out, err := gitCmd(ctx, append([]string{"-C", dir}, args...)...).Output()
		return string(out), err
	}
	_, _ = git("fetch", "--quiet", "--deepen", strconv.Itoa(newsDepth), "--filter=blob:none")
	args := []string{"log", "--no-merges", "--format=%h%x1f%s"}
	if n.From != "" {
		if _, err := git("rev-parse", "--verify", "--quiet", n.From+"^{commit}"); err == nil {
			n.Found = true
		}
	}
	if n.Found {
		args = append(args, n.From+"..HEAD")
	} else {
		args = append(args, "-n", strconv.Itoa(newsShown))
	}
	out, err := git(args...)
	if err != nil {
		return n
	}
	n.Changes = parseLog(out)
	if n.Found && len(n.Changes) == 0 {
		// Nothing new: a reinstall of the same commit, or a step back to an older one.
		if out, err := git("log", "--no-merges", "--format=%h%x1f%s", "HEAD.."+n.From); err == nil {
			n.Changes = parseLog(out)
			n.Back = len(n.Changes) > 0
		}
	}
	return n
}

// baseCommit is the commit an installed version was built from: the hash without a -dirty
// suffix, or "" for anything that is not a hash at all.
func baseCommit(v string) string {
	v = strings.ToLower(strings.TrimSuffix(strings.TrimSpace(v), "-dirty"))
	if len(v) < 7 {
		return ""
	}
	for _, r := range v {
		if !strings.ContainsRune("0123456789abcdef", r) {
			return ""
		}
	}
	return v
}

// parseLog reads git log's hash and subject lines, cleaned where they come in (see
// changelogOf): td update prints them, and the launcher shows them from the news file.
func parseLog(out string) []change {
	var cs []change
	for _, line := range strings.Split(out, "\n") {
		hash, subject, ok := strings.Cut(strings.TrimSpace(line), "\x1f")
		hash = oneLine(hash)
		if !ok || hash == "" {
			continue
		}
		cs = append(cs, change{Hash: hash, Subject: clip(oneLine(subject), newsSubjectWidth)})
	}
	return cs
}

func clip(s string, n int) string {
	if utf8.RuneCountInString(s) <= n {
		return s
	}
	r := []rune(s)
	return strings.TrimSpace(string(r[:n-3])) + "..."
}

// headline is the line above the list, or "" when there is nothing to say: a forced
// reinstall of the same commit has no news.
func (n updateNews) headline(arrow, source string) string {
	count := len(n.Changes)
	switch {
	case n.Found && count == 0:
		return ""
	case n.Found && n.Back:
		return "went back " + plural(count, "commit") + "  " + n.From + " " + arrow + " " + n.To + ", taking out"
	case n.Found:
		return "what's new  " + n.From + " " + arrow + " " + n.To + "  (" + plural(count, "commit") + ")"
	case count == 0:
		return ""
	case n.From != "":
		return "latest on " + source + "  (" + n.From + " is not in the last " + strconv.Itoa(newsDepth) + " commits)"
	default:
		return "latest on " + source
	}
}

// shown is the part of the list that is printed, and how many were left out.
func (n updateNews) shown() ([]change, int) {
	if len(n.Changes) <= newsShown {
		return n.Changes, 0
	}
	return n.Changes[:newsShown], len(n.Changes) - newsShown
}

// News is the last update's news as the launcher shows it. The update also keeps it beside
// the install (newsFile): the launcher lists it once an update it ran is in, and again the
// first time the new td starts, since a td update run from a shell said it where nobody
// may still be looking.
type News struct {
	To      string      `json:"to"`
	Head    string      `json:"head"`
	Changes [][2]string `json:"changes"` // hash, subject
	More    int         `json:"more"`
	Seen    bool        `json:"seen"` // shown at a launch of the new td already
}

const newsFile = ".news"

// saveNews keeps n beside the install, for the launcher. Best effort, like the rest of it.
func saveNews(n updateNews, source string) {
	paths, err := install.Resolve()
	if err != nil {
		return
	}
	out := News{To: n.To, Head: n.headline("→", source)}
	list, more := n.shown()
	for _, c := range list {
		out.Changes = append(out.Changes, [2]string{c.Hash, c.Subject})
	}
	out.More = more
	writeNews(filepath.Join(paths.Prefix, newsFile), out)
}

func writeNews(path string, n News) {
	if b, err := json.Marshal(n); err == nil {
		_ = os.WriteFile(path, b, 0o644)
	}
}

// LastNews is what the last update installed, when it said anything.
func LastNews() (News, bool) {
	paths, err := install.Resolve()
	if err != nil {
		return News{}, false
	}
	return readNewsFile(filepath.Join(paths.Prefix, newsFile))
}

func readNewsFile(path string) (News, bool) {
	var n News
	b, err := os.ReadFile(path)
	if err != nil || json.Unmarshal(b, &n) != nil || n.Head == "" {
		return News{}, false
	}
	// An older td wrote the file without cleaning the commits git listed.
	for i := range n.Changes {
		n.Changes[i] = [2]string{oneLine(n.Changes[i][0]), oneLine(n.Changes[i][1])}
	}
	return n, true
}

// NewsSeen notes that the new td has shown the news at a launch, so the next one does not.
func NewsSeen() {
	paths, err := install.Resolve()
	if err != nil {
		return
	}
	path := filepath.Join(paths.Prefix, newsFile)
	if n, ok := readNewsFile(path); ok && !n.Seen {
		n.Seen = true
		writeNews(path, n)
	}
}

// SameCommit reports whether two versions name the same build's commit, however short each
// hash is.
func SameCommit(a, b string) bool {
	a, b = baseCommit(a), baseCommit(b)
	if a == "" || b == "" {
		return false
	}
	n := min(len(a), len(b))
	return a[:n] == b[:n]
}
