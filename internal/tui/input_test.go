package tui

import (
	"strings"
	"testing"

	"github.com/charmbracelet/x/ansi"
)

// A value longer than the room it has, such as END_SOUND's path, shows the part around the
// cursor, so what is being typed stays on screen.
func TestALongFieldShowsTheCursor(t *testing.T) {
	var l lineInput
	l.max = 1024
	path := "/home/someone/music/a folder with a long name/another one/the soundbite.mp3"
	l.set(path)
	got := ansi.Strip(l.viewIn(false, 30))
	if w := ansi.StringWidth(got); w > 30 {
		t.Errorf("%q is %d wide", got, w)
	}
	if !strings.HasPrefix(got, "…") || !strings.Contains(got, "soundbite.mp3") {
		t.Errorf("at the end: %q", got)
	}
	l.pos = 0
	got = ansi.Strip(l.viewIn(false, 30))
	if w := ansi.StringWidth(got); w > 30 || !strings.HasPrefix(got, "/home") || !strings.HasSuffix(got, "…") {
		t.Errorf("at the start: %q (%d wide)", got, w)
	}
	if got := ansi.Strip(l.viewIn(false, 200)); got != path {
		t.Errorf("with room: %q", got)
	}
}
