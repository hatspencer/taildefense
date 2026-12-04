package endsound

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// frames makes n MPEG-1 layer III frames of one header, silence in their bodies.
func frames(n int, hdr [4]byte, size int) []byte {
	var b bytes.Buffer
	for range n {
		b.Write(hdr[:])
		b.Write(make([]byte, size-4))
	}
	return b.Bytes()
}

// 128 kbps at 48 kHz: 384-byte frames of 24 ms. 32 kbps at 44.1 kHz: 104-byte frames of 26.1 ms.
var (
	h128 = [4]byte{0xFF, 0xFB, 0x94, 0x00}
	h32  = [4]byte{0xFF, 0xFB, 0x10, 0x00}
)

// id3 is an ID3v2 tag holding n bytes, as a cover picture would be.
func id3(n int) []byte {
	return append([]byte{'I', 'D', '3', 4, 0, 0, byte(n >> 21 & 0x7f), byte(n >> 14 & 0x7f), byte(n >> 7 & 0x7f), byte(n & 0x7f)}, make([]byte, n)...)
}

func TestABundledCueIsAnEndSound(t *testing.T) {
	b, err := os.ReadFile("../../web/src/sound/cues/victory.mp3")
	if err != nil {
		t.Fatal(err)
	}
	d, err := Check(b)
	if err != nil {
		t.Fatal(err)
	}
	if d < time.Second || d > 20*time.Second {
		t.Errorf("victory.mp3 plays for %v", d)
	}
}

// The owner's own file: 45.05 s at 128 kbps, 48 kHz, 720768 bytes, behind a tag.
func TestASongLengthFileIsTaken(t *testing.T) {
	b := frames(1877, h128, 384)
	if len(b) != 720768 {
		t.Fatalf("made %d bytes", len(b))
	}
	b = append(id3(4096), append(b, append([]byte("TAG"), make([]byte, 125)...)...)...)
	d, err := Check(b[:min(len(b), MaxBytes)])
	if len(b) > MaxBytes {
		t.Fatalf("%d bytes", len(b))
	}
	if err != nil {
		t.Fatal(err)
	}
	if d < 45040*time.Millisecond || d > 45060*time.Millisecond {
		t.Errorf("plays for %v, want 45.05 s", d)
	}
}

func TestTooLong(t *testing.T) {
	_, err := Check(frames(2340, h32, 104)) // 61.1 s in 243 KB
	if err == nil || !strings.Contains(err.Error(), "61.1 s") || !strings.Contains(err.Error(), "at most 60 s") {
		t.Errorf("got %v", err)
	}
}

func TestTooBig(t *testing.T) {
	b := frames(MaxBytes/384+1, h128, 384)
	_, err := Check(b)
	if err == nil || !strings.Contains(err.Error(), "at most 1 MiB") {
		t.Errorf("got %v", err)
	}
	dir := t.TempDir()
	path := filepath.Join(dir, "big.mp3")
	if err := os.WriteFile(path, b, 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := Load(path); err == nil || !strings.Contains(err.Error(), "at most 1 MiB") {
		t.Errorf("load: %v", err)
	}
}

func TestNotAnMP3(t *testing.T) {
	wav := append([]byte("RIFF\x24\x00\x00\x00WAVEfmt "), make([]byte, 4000)...)
	for name, b := range map[string][]byte{
		"empty": nil,
		"text":  []byte(strings.Repeat("not a sound at all\n", 200)),
		"wav":   wav,
		"tag":   id3(100),
		// A few frames lost in a file of something else.
		"mostly junk": append(frames(3, h32, 104), bytes.Repeat([]byte{1, 2, 3}, 5000)...),
		// Layer II is an MPEG audio file but not an MP3.
		"mp2": frames(50, [4]byte{0xFF, 0xFD, 0x94, 0x00}, 384),
	} {
		if _, err := Check(b); err == nil || !strings.Contains(err.Error(), "not an MP3") {
			t.Errorf("%s: got %v", name, err)
		}
	}
}

// A browser picks the decoder by the first bytes, so a file whose frames come after something
// else is refused, however many frames it has: a FLAC or Ogg stream of hours of silence in a
// few hundred KiB, then enough real MP3 frames to pass the count, decoded as the stream on
// every page if its sender was the MVP. And frames are nearly all of the file, not half.
func TestAPolyglotIsNotAnMP3(t *testing.T) {
	flac := append([]byte("fLaC"), bytes.Repeat([]byte{0x55, 0xAA, 0x01}, 100000)...)
	mp3 := frames(1500, h128, 384) // 36 s, 576000 bytes: more than the 300 KB before it
	for name, b := range map[string][]byte{
		"flac then frames":        append(append([]byte{}, flac...), mp3...),
		"tag, flac, then frames":  append(append(id3(64), flac...), mp3...),
		"junk before the frames":  append(bytes.Repeat([]byte{7}, 40000), mp3...),
		"a fifth junk after them": append(append([]byte{}, mp3...), bytes.Repeat([]byte{7}, 150000)...),
	} {
		if _, err := Check(b); err == nil || !strings.Contains(err.Error(), "not an MP3") {
			t.Errorf("%s: got %v", name, err)
		}
	}
	// What a real file carries is still taken: an ID3v1 tag and an APE tag after the frames.
	ok := append(append(append(id3(1000), mp3...), make([]byte, 4096)...), append([]byte("TAG"), make([]byte, 125)...)...)
	if _, err := Check(ok); err != nil {
		t.Errorf("frames with tags: %v", err)
	}
}

func TestLoad(t *testing.T) {
	dir := t.TempDir()
	if _, err := Load(filepath.Join(dir, "gone.mp3")); err == nil || !strings.Contains(err.Error(), "does not exist") {
		t.Errorf("missing: %v", err)
	}
	if _, err := Load(dir); err == nil || !strings.Contains(err.Error(), "not a file") {
		t.Errorf("directory: %v", err)
	}
	path := filepath.Join(dir, "end.mp3")
	want := frames(100, h128, 384)
	if err := os.WriteFile(path, want, 0o644); err != nil {
		t.Fatal(err)
	}
	if got, err := Load(path); err != nil || !bytes.Equal(got, want) {
		t.Errorf("load: %v", err)
	}
}
