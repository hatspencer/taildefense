package tui

import (
	"context"
	"errors"
	"runtime"
	"time"

	tea "charm.land/bubbletea/v2"

	"taildefense/internal/audio"
	"taildefense/web/src/sound/samples"
)

// Playing a taunt line on the Taunts screen (p), so the player hears what they switch on. One
// line plays at a time and nothing queues: p does nothing until the player program ends, on
// every row. Leaving the screen or the launcher stops it. It is as loud as the game at the
// VOLUME setting, read at the press; at 0 nothing plays.

// playSound plays an MP3 at VOLUME volume to its end or until ctx is done: audio.Play with this
// machine's players, swapped by tests that must not make a sound.
var playSound = func(ctx context.Context, mp3 []byte, volume int) error {
	return audio.Play(ctx, runtime.GOOS, audio.LookPath, mp3, volume)
}

// previewVoice is the voice a line is played in. The page's voice follows the survivor's body,
// and the host deals the look when the player joins (game.World.dealLook), so the launcher
// cannot know it: it plays the man's take.
const previewVoice = 'm'

// shoutPlay is a line playing.
type shoutPlay struct {
	line   int
	cancel context.CancelFunc
	ended  chan struct{} // closed once the player has exited and its file is gone
	err    error         // why it ended, read after ended
}

// shoutDoneMsg is a line that has ended.
type shoutDoneMsg struct{ p *shoutPlay }

// playShout plays the line under the cursor, unless one is playing.
func (m *Model) playShout() tea.Cmd {
	if m.shout != nil {
		return nil
	}
	// VOLUME as it is now: a game's page may have saved it since the launcher read it.
	m.prefs.Reload()
	volume := m.prefs.Volume()
	if volume <= 0 {
		m.say(false, "the sound is off (VOLUME is 0)")
		return nil
	}
	mp3, err := samples.Shout(previewVoice, m.tcursor)
	if err != nil {
		m.say(true, "no recording of that line: %v", err)
		return nil
	}
	ctx, cancel := context.WithCancel(context.Background())
	p := &shoutPlay{line: m.tcursor, cancel: cancel, ended: make(chan struct{})}
	go func() {
		defer close(p.ended)
		p.err = playSound(ctx, mp3, volume)
	}()
	m.shout, m.notice = p, ""
	return func() tea.Msg {
		<-p.ended
		return shoutDoneMsg{p}
	}
}

// shoutDone is a line's end: p plays again, and a player that failed says so.
func (m *Model) shoutDone(msg shoutDoneMsg) {
	if msg.p != m.shout {
		return // one stopped by leaving the screen
	}
	m.shout = nil
	if err := msg.p.err; err != nil && !errors.Is(err, context.Canceled) {
		m.say(true, "%v", err)
	}
}

// stopShout kills a line playing. With wait, it returns once the player has exited and its
// file is gone, or after a second at most: td is about to exit and leave neither behind.
func (m *Model) stopShout(wait bool) {
	p := m.shout
	if p == nil {
		return
	}
	m.shout = nil
	p.cancel()
	if wait {
		select {
		case <-p.ended:
		case <-time.After(time.Second):
		}
	}
}
