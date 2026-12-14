package samples

import (
	"bytes"
	"testing"

	"taildefense/internal/game"
)

// Every taunt line has a recording in both voices, and each is an MP3: an ID3 tag or a frame's
// sync first.
func TestEveryTauntLineIsRecordedInBothVoices(t *testing.T) {
	n := 0
	for _, v := range []byte(Voices) {
		for line := range game.NumTauntLines {
			b, err := Shout(v, line)
			if err != nil {
				t.Errorf("%c %d: %v", v, line, err)
				continue
			}
			if len(b) < 1000 || !bytes.HasPrefix(b, []byte("ID3")) && !(b[0] == 0xff && b[1]&0xe0 == 0xe0) {
				t.Errorf("shout_%c_%d is %d bytes, not an MP3", v, line, len(b))
			}
			n++
		}
	}
	if n != 2*game.NumTauntLines {
		t.Errorf("%d recordings", n)
	}
	if _, err := Shout('m', game.NumTauntLines); err == nil {
		t.Error("a line past the last has a recording")
	}
}
