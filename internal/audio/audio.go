// Package audio plays a recording from td itself, outside the game, where the page plays
// everything: the launcher's Taunts screen plays a line so the player hears what they switch on.
//
// td has no audio library of its own. Sound from Go means cgo or a library per OS for a few
// seconds of speech on one screen, and it would cost the static binary built for every machine
// from one container. A program that plays an MP3 is on nearly every desktop already, so td
// hands it the recording as a file and waits for it to end.
package audio

import (
	"context"
	"errors"
	"fmt"
	"math"
	"os"
	"os/exec"
	"strconv"
	"strings"
)

// Player is a program that plays an MP3 file named last on its command line, with no window
// and no terminal of its own, and exits when it has played it. Args are its options; Volume
// gives the option that sets its loudness to an amplitude, 0 to 1.
type Player struct {
	Name   string
	Args   []string
	Volume func(amp float64) []string
}

// Amplitude is the gain the page puts on its sound at VOLUME v, 0 to 100: squared, so the
// bottom of the slider is not all near silence (web/src/sound/synth.ts, applyGain).
func Amplitude(v int) float64 {
	v = min(max(v, 0), 100)
	return float64(v) * float64(v) / 10000
}

// Command is p's command line, without the program, to play file at VOLUME v.
func (p Player) Command(v int, file string) []string {
	args := append([]string(nil), p.Args...)
	if p.Volume != nil {
		args = append(args, p.Volume(Amplitude(v))...)
	}
	return append(args, file)
}

func num(f float64, prec int) string { return strconv.FormatFloat(f, 'f', prec, 64) }

// linear100 is a 0 to 100 scale linear in amplitude, in whole steps: at least 1 for any
// sound, so a low VOLUME is quiet rather than silent.
func linear100(amp float64) string { return strconv.Itoa(max(1, int(math.Round(100*amp)))) }

// players are the candidates on each OS, the first found played. Every one of them plays MP3:
// aplay, which is on most Linux machines, plays only WAV and raw audio and is not one.
// pw-play and paplay read the file through libsndfile, which plays MP3 from 1.1.0 (2022);
// they come after the players that always do. mpv is kept off the terminal, which the
// launcher holds. Each takes a volume; one that did not would go last.
//
// The volumes, each on its player's own scale:
//   - ffplay -volume 0 to 100 and afplay -v 0 to 1 are linear in amplitude; ffplay's has
//     only whole steps (and SDL's mixer 128), so the bottom of VOLUME is coarse there.
//   - mpg123 -f is the scale factor, 32768 the file as it is: linear.
//   - gst-play-1.0 --volume and pw-play --volume are linear, 1 the file as it is.
//   - mpv --volume and paplay --volume are cubic (mpv 0 to 100, PulseAudio 0 to 65536):
//     the amplitude's cube root is given, so the loudness is the page's all the same.
var players = map[string][]Player{
	"linux": {
		{"ffplay", []string{"-nodisp", "-autoexit", "-loglevel", "quiet"},
			func(a float64) []string { return []string{"-volume", linear100(a)} }},
		{"mpv", []string{"--no-video", "--no-terminal", "--really-quiet"},
			func(a float64) []string { return []string{"--volume=" + num(100*math.Cbrt(a), 1)} }},
		{"mpg123", []string{"-q"},
			func(a float64) []string { return []string{"-f", strconv.Itoa(int(math.Round(32768 * a)))} }},
		{"gst-play-1.0", []string{"-q", "--no-interactive"},
			func(a float64) []string { return []string{"--volume=" + num(a, 4)} }},
		{"pw-play", nil,
			func(a float64) []string { return []string{"--volume=" + num(a, 4)} }},
		{"paplay", nil,
			func(a float64) []string {
				return []string{"--volume=" + strconv.Itoa(int(math.Round(65536*math.Cbrt(a))))}
			}},
	},
	"darwin": {
		{"afplay", nil,
			func(a float64) []string { return []string{"-v", num(a, 4)} }},
	},
}

// Players are the candidates on goos, in the order they are tried; none on an OS td does not
// know a player for (td is built for Linux and macOS).
func Players(goos string) []Player {
	switch goos {
	case "linux", "freebsd", "openbsd", "netbsd":
		return players["linux"]
	}
	return players[goos]
}

// Find is the first of goos's players that look finds, with its path.
func Find(goos string, look func(string) (string, bool)) (string, Player, bool) {
	for _, p := range Players(goos) {
		if path, ok := look(p.Name); ok {
			return path, p, true
		}
	}
	return "", Player{}, false
}

// NoPlayerError is the error when none of the players is on the PATH.
type NoPlayerError struct{ Looked []string }

func (e *NoPlayerError) Error() string {
	if len(e.Looked) == 0 {
		return "td knows no program that plays sound here"
	}
	return "no program to play it: td looked for " + strings.Join(e.Looked, ", ")
}

// ErrNoPlayer matches a NoPlayerError in errors.Is.
var ErrNoPlayer = errors.New("no player")

func (e *NoPlayerError) Is(target error) bool { return target == ErrNoPlayer }

// Play plays mp3 at VOLUME volume, 0 to 100, with the first player found on goos and returns
// when it has ended; at 0 it starts nothing. A done ctx kills the player and returns ctx's
// error. The recording goes to the player as a file of its own in the temporary directory,
// removed before Play returns.
func Play(ctx context.Context, goos string, look func(string) (string, bool), mp3 []byte, volume int) error {
	if volume <= 0 {
		return nil
	}
	path, p, ok := Find(goos, look)
	if !ok {
		var names []string
		for _, p := range Players(goos) {
			names = append(names, p.Name)
		}
		return &NoPlayerError{Looked: names}
	}
	f, err := os.CreateTemp("", "td-sound-*.mp3")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	_, err = f.Write(mp3)
	if cerr := f.Close(); err == nil {
		err = cerr
	}
	if err != nil {
		return err
	}
	// Stdin, stdout and stderr are the null device: the launcher owns the terminal.
	cmd := exec.CommandContext(ctx, path, p.Command(volume, f.Name())...)
	err = cmd.Run()
	if ctx.Err() != nil {
		return ctx.Err()
	}
	if err != nil {
		return fmt.Errorf("%s: %w", p.Name, err)
	}
	return nil
}

// LookPath is exec.LookPath as Find takes it.
func LookPath(name string) (string, bool) {
	p, err := exec.LookPath(name)
	return p, err == nil
}
