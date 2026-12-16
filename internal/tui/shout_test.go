package tui

import (
	"bytes"
	"context"
	"strings"
	"sync"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"

	"taildefense/internal/audio"
	"taildefense/internal/config"
	"taildefense/web/src/sound/samples"
)

// fakePlayer stands in for the player program: each play waits until the test ends it or its
// context is done, and says which recording it was given.
type fakePlayer struct {
	mu       sync.Mutex
	plays    [][]byte
	volumes  []int
	end      chan error
	canceled chan struct{}
}

func useFakePlayer(t *testing.T) *fakePlayer {
	t.Helper()
	f := &fakePlayer{end: make(chan error), canceled: make(chan struct{}, 8)}
	old := playSound
	playSound = func(ctx context.Context, mp3 []byte, volume int) error {
		f.mu.Lock()
		f.plays = append(f.plays, mp3)
		f.volumes = append(f.volumes, volume)
		f.mu.Unlock()
		select {
		case err := <-f.end:
			return err
		case <-ctx.Done():
			f.canceled <- struct{}{}
			return ctx.Err()
		}
	}
	t.Cleanup(func() { playSound = old })
	return f
}

func (f *fakePlayer) count() int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return len(f.plays)
}

// waitPlays waits for the fake to have been started n times in all.
func (f *fakePlayer) waitPlays(t *testing.T, n int) {
	t.Helper()
	for deadline := time.Now().Add(2 * time.Second); f.count() < n; {
		if time.Now().After(deadline) {
			t.Fatalf("%d plays, want %d", f.count(), n)
		}
		time.Sleep(time.Millisecond)
	}
}

// done runs the command a press returned, which waits for the line's end, and hands its
// message to the launcher as the program would.
func done(t *testing.T, m *Model, cmd tea.Cmd) {
	t.Helper()
	got := make(chan tea.Msg, 1)
	go func() { got <- cmd() }()
	select {
	case msg := <-got:
		send(m, msg)
	case <-time.After(2 * time.Second):
		t.Fatal("the line never ended")
	}
}

func tauntsModel(t *testing.T) *Model {
	t.Helper()
	m := settingsModel(t, config.KeyTaunts)
	m.width, m.height = 100, 40
	send(m, keyEnter)
	if m.screen != screenTaunts {
		t.Fatalf("screen %v", m.screen)
	}
	return m
}

// playingRow is the row of the Taunts screen that says it plays, "" for none.
func playingRow(m *Model) string {
	for _, row := range strings.Split(ansi.Strip(m.frame()), "\n") {
		if strings.Contains(row, "playing") {
			return row
		}
	}
	return ""
}

// p plays the line under the cursor once, in the man's voice; while it plays p does nothing
// on any row, and the cursor and the switches still work; once it has ended p plays again.
func TestPPlaysATauntLineOnceAtATime(t *testing.T) {
	f := useFakePlayer(t)
	m := tauntsModel(t)
	send(m, keyDown) // turtles
	cmd := send(m, typed('p'))
	if cmd == nil {
		t.Fatal("p started nothing")
	}
	f.waitPlays(t, 1)
	want, _ := samples.Shout('m', 1)
	if !bytes.Equal(f.plays[0], want) {
		t.Error("p on turtles did not play shout_m_1")
	}
	if f.volumes[0] != config.DefaultVolume {
		t.Errorf("volume %d, want VOLUME's default %d", f.volumes[0], config.DefaultVolume)
	}
	if row := playingRow(m); !strings.Contains(row, "turtles") || !strings.Contains(row, "♪ playing") {
		t.Errorf("the playing row: %q", row)
	}
	if got := ansi.Strip(strings.Join(m.footer(), "")); !strings.Contains(got, "p play") {
		t.Errorf("footer %q", got)
	}

	// No spam, on this row or another; flipping and moving still work.
	if send(m, typed('p')) != nil {
		t.Error("a second p while playing returned a command")
	}
	send(m, keyDown)
	send(m, keyDown)
	send(m, typed('p'))
	send(m, keyEnter) // creep off
	if got := saved(t, config.KeyTaunts); got != "turtles,name,brother,scum,bankruptcy,cookie,britney,christmas,english,lobby,loot,headshot" {
		t.Errorf("flip while playing: %q", got)
	}
	time.Sleep(20 * time.Millisecond)
	if f.count() != 1 {
		t.Fatalf("%d plays after presses while playing", f.count())
	}
	if m.tcursor != 3 {
		t.Errorf("cursor %d while playing", m.tcursor)
	}

	// The line ends: no mark, and p plays the cursor's line.
	f.end <- nil
	done(t, m, cmd)
	if m.shout != nil || playingRow(m) != "" || m.bad {
		t.Errorf("after the end: shout %v, row %q, notice %q", m.shout, playingRow(m), m.notice)
	}
	if send(m, typed('p')) == nil {
		t.Fatal("p after the end started nothing")
	}
	f.waitPlays(t, 2)
	if want, _ := samples.Shout('m', 3); !bytes.Equal(f.plays[1], want) {
		t.Error("p on creep did not play shout_m_3")
	}
	m.stopShout(true)
}

// esc while a line plays stops it and goes back to Settings; the stopped line's end changes
// nothing, and coming back, p plays again.
func TestLeavingTheTauntsScreenStopsTheLine(t *testing.T) {
	f := useFakePlayer(t)
	m := tauntsModel(t)
	cmd := send(m, typed('p'))
	f.waitPlays(t, 1)
	send(m, keyEsc)
	if m.screen != screenSettings || m.shout != nil {
		t.Fatalf("esc while playing: screen %v, shout %v", m.screen, m.shout)
	}
	select {
	case <-f.canceled:
	case <-time.After(2 * time.Second):
		t.Fatal("esc did not stop the player")
	}
	send(m, keyEnter) // back on the Taunts screen
	cmd2 := send(m, typed('p'))
	if cmd2 == nil {
		t.Fatal("p after coming back started nothing")
	}
	done(t, m, cmd) // the first line's end, late
	if m.shout == nil || playingRow(m) == "" {
		t.Error("the stopped line's end cleared the one playing")
	}
	// Quitting waits for the player to go.
	m.stopShout(true)
	select {
	case <-f.canceled:
	default:
		t.Error("quitting did not stop the player")
	}
}

// No player on the machine: one line says what td looked for, and p works again.
func TestNoPlayerSaysSo(t *testing.T) {
	old := playSound
	t.Cleanup(func() { playSound = old })
	calls := 0
	playSound = func(context.Context, []byte, int) error {
		calls++
		return &audio.NoPlayerError{Looked: []string{"ffplay", "mpv"}}
	}
	m := tauntsModel(t)
	done(t, m, send(m, typed('p')))
	if !m.bad || !strings.Contains(m.notice, "td looked for ffplay, mpv") {
		t.Errorf("notice %q bad %v", m.notice, m.bad)
	}
	if f := ansi.Strip(m.frame()); !strings.Contains(f, "td looked for ffplay, mpv") {
		t.Errorf("the note is not on the screen:\n%s", f)
	}
	done(t, m, send(m, typed('p')))
	if calls != 2 {
		t.Errorf("%d plays", calls)
	}
}

// The line is as loud as VOLUME at the press, the shell's override included; at 0 nothing
// starts, the screen says the sound is off, and p works again at once.
func TestTheLineFollowsVolume(t *testing.T) {
	f := useFakePlayer(t)
	m := tauntsModel(t)
	// Saved by someone else (a game's page) after the launcher read its settings.
	if _, err := config.Set(config.KeyVolume, "35"); err != nil {
		t.Fatal(err)
	}
	cmd := send(m, typed('p'))
	f.waitPlays(t, 1)
	f.end <- nil
	done(t, m, cmd)
	t.Setenv("TAILDEFENSE_VOLUME", "0")
	if send(m, typed('p')) != nil || m.shout != nil {
		t.Error("p at VOLUME 0 started a line")
	}
	if !strings.Contains(m.notice, "the sound is off (VOLUME is 0)") || m.bad {
		t.Errorf("notice %q bad %v", m.notice, m.bad)
	}
	t.Setenv("TAILDEFENSE_VOLUME", "70")
	cmd = send(m, typed('p'))
	if cmd == nil {
		t.Fatal("p after VOLUME 0 started nothing")
	}
	f.waitPlays(t, 2)
	f.end <- nil
	done(t, m, cmd)
	f.mu.Lock()
	defer f.mu.Unlock()
	if len(f.volumes) != 2 || f.volumes[0] != 35 || f.volumes[1] != 70 {
		t.Errorf("volumes %v, want [35 70]", f.volumes)
	}
}
