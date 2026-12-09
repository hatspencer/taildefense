package audio

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// lookIn finds only the names given, under /fake/bin.
func lookIn(names ...string) func(string) (string, bool) {
	return func(n string) (string, bool) {
		for _, m := range names {
			if m == n {
				return "/fake/bin/" + n, true
			}
		}
		return "", false
	}
}

func TestFindTakesTheFirstPlayerOnThePath(t *testing.T) {
	for _, c := range []struct {
		goos  string
		path  []string
		want  string
		found bool
	}{
		{"linux", []string{"aplay", "pw-play", "ffplay"}, "ffplay", true},
		{"linux", []string{"aplay", "paplay", "mpv"}, "mpv", true},
		{"linux", []string{"paplay", "pw-play"}, "pw-play", true},
		{"linux", []string{"aplay"}, "", false}, // aplay plays no MP3
		{"freebsd", []string{"mpg123"}, "mpg123", true},
		{"darwin", []string{"afplay", "ffplay"}, "afplay", true},
		{"darwin", []string{"ffplay"}, "", false},
		{"windows", []string{"ffplay"}, "", false},
	} {
		path, p, ok := Find(c.goos, lookIn(c.path...))
		if ok != c.found || p.Name != c.want || ok && path != "/fake/bin/"+c.want {
			t.Errorf("%s with %v: %q %q %v, want %q", c.goos, c.path, path, p.Name, ok, c.want)
		}
	}
	// ffplay and mpv stay off the screen and the terminal, and quit when the file ends.
	_, p, _ := Find("linux", lookIn("ffplay"))
	if got := strings.Join(p.Args, " "); got != "-nodisp -autoexit -loglevel quiet" {
		t.Errorf("ffplay %s", got)
	}
	_, p, _ = Find("linux", lookIn("mpv"))
	if got := strings.Join(p.Args, " "); !strings.Contains(got, "--no-terminal") || !strings.Contains(got, "--no-video") {
		t.Errorf("mpv %s", got)
	}
}

func TestPlayWithNoPlayerSaysWhatItLookedFor(t *testing.T) {
	err := Play(context.Background(), "linux", lookIn(), []byte("mp3"), 70)
	if !errors.Is(err, ErrNoPlayer) || err.Error() != "no program to play it: td looked for ffplay, mpv, mpg123, gst-play-1.0, pw-play, paplay" {
		t.Errorf("%v", err)
	}
	if err := Play(context.Background(), "windows", lookIn(), nil, 70); !errors.Is(err, ErrNoPlayer) || !strings.Contains(err.Error(), "knows no program") {
		t.Errorf("windows: %v", err)
	}
}

// script is a stand-in for ffplay: a shell script that runs body with the file it was given
// as $f.
func script(t *testing.T, body string) func(string) (string, bool) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "ffplay")
	if err := os.WriteFile(path, []byte("#!/bin/sh\nfor a; do f=$a; done\n"+body+"\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	return func(n string) (string, bool) { return path, n == "ffplay" }
}

// tempFiles are the recordings Play left in the temporary directory.
func tempFiles(t *testing.T) []string {
	t.Helper()
	got, _ := filepath.Glob(filepath.Join(os.TempDir(), "td-sound-*.mp3"))
	return got
}

// The player gets the recording as a file with its options before it, and the file is gone
// once Play returns; a player that fails is named.
func TestPlayHandsTheRecordingToThePlayer(t *testing.T) {
	t.Setenv("TMPDIR", t.TempDir())
	out := filepath.Join(t.TempDir(), "got")
	look := script(t, `echo "$@" >"`+out+`.args"; cp "$f" "`+out+`"`)
	if err := Play(context.Background(), "linux", look, []byte("the line"), 100); err != nil {
		t.Fatal(err)
	}
	if b, _ := os.ReadFile(out); string(b) != "the line" {
		t.Errorf("the player read %q", b)
	}
	if b, _ := os.ReadFile(out + ".args"); !strings.HasPrefix(string(b), "-nodisp -autoexit -loglevel quiet -volume 100 "+os.Getenv("TMPDIR")) {
		t.Errorf("args %q", b)
	}
	if left := tempFiles(t); len(left) > 0 {
		t.Errorf("left %v", left)
	}
	err := Play(context.Background(), "linux", script(t, "exit 3"), []byte("x"), 70)
	if err == nil || !strings.HasPrefix(err.Error(), "ffplay: ") || errors.Is(err, ErrNoPlayer) {
		t.Errorf("a failing player: %v", err)
	}
	if left := tempFiles(t); len(left) > 0 {
		t.Errorf("left %v", left)
	}
}

// A done context kills the player at once and leaves no file.
func TestPlayStopsWithItsContext(t *testing.T) {
	t.Setenv("TMPDIR", t.TempDir())
	ctx, cancel := context.WithCancel(context.Background())
	ended := make(chan error, 1)
	go func() { ended <- Play(ctx, "linux", script(t, "exec sleep 30"), []byte("x"), 70) }()
	for deadline := time.Now().Add(2 * time.Second); len(tempFiles(t)) == 0; {
		if time.Now().After(deadline) {
			t.Fatal("the player never started")
		}
		time.Sleep(time.Millisecond)
	}
	time.Sleep(50 * time.Millisecond)
	cancel()
	select {
	case err := <-ended:
		if !errors.Is(err, context.Canceled) {
			t.Errorf("%v", err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("the player was not stopped")
	}
	if left := tempFiles(t); len(left) > 0 {
		t.Errorf("left %v", left)
	}
}

// Each player is given VOLUME on its own scale, as loud as the page plays it: the page's gain
// is (v/100)², which the linear scales take as it is and the cubic ones (mpv, PulseAudio) as
// its cube root.
func TestEachPlayerTakesVolumeOnItsOwnScale(t *testing.T) {
	want := map[string][3]string{ // at VOLUME 1, 70 and 100
		"ffplay":       {"-volume 1", "-volume 49", "-volume 100"},
		"mpv":          {"--volume=4.6", "--volume=78.8", "--volume=100.0"},
		"mpg123":       {"-f 3", "-f 16056", "-f 32768"},
		"gst-play-1.0": {"--volume=0.0001", "--volume=0.4900", "--volume=1.0000"},
		"pw-play":      {"--volume=0.0001", "--volume=0.4900", "--volume=1.0000"},
		"paplay":       {"--volume=3042", "--volume=51667", "--volume=65536"},
		"afplay":       {"-v 0.0001", "-v 0.4900", "-v 1.0000"},
	}
	for _, goos := range []string{"linux", "darwin"} {
		for _, p := range Players(goos) {
			w, ok := want[p.Name]
			if !ok {
				t.Errorf("no volumes for %s", p.Name)
				continue
			}
			for i, v := range []int{1, 70, 100} {
				got := strings.Join(p.Command(v, "f.mp3"), " ")
				if exp := strings.TrimSpace(strings.Join(p.Args, " ")+" "+w[i]) + " f.mp3"; got != exp {
					t.Errorf("%s at %d: %q, want %q", p.Name, v, got, exp)
				}
			}
		}
	}
}

// At VOLUME 0 Play starts nothing, not even a player that is there.
func TestPlayAtVolumeZeroStartsNothing(t *testing.T) {
	out := filepath.Join(t.TempDir(), "ran")
	if err := Play(context.Background(), "linux", script(t, `touch "`+out+`"`), []byte("x"), 0); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(out); err == nil {
		t.Error("a player ran at VOLUME 0")
	}
	if err := Play(context.Background(), "linux", lookIn(), []byte("x"), 0); err != nil {
		t.Errorf("no player at VOLUME 0: %v", err)
	}
}
