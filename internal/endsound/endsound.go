// Package endsound is a player's soundbite: one MP3 each player may pick (the END_SOUND
// setting), sent to the host once when they join. When a game ends, won or lost, the host
// sends the MVP's, and only theirs, to everyone, and each page plays it in place of the
// built-in victory and defeat cues (internal/netplay/soundbite.go).
//
// The caps are here, in one place, for the setting that checks a file before keeping it, the
// player's td that reads it again when a game starts, the host that takes it from a player,
// and every player's td that takes the MVP's from the host, none of which takes what it would
// not take from its own settings. The page holds the same numbers
// (web/src/sound/cues.ts, END_MAX_SECONDS, END_PLAY_SECONDS and END_FADE_SECONDS).
package endsound

import (
	"bytes"
	"errors"
	"fmt"
	"os"
	"time"
)

// The caps on the file: the longest it may be and the most bytes it may take, which is what
// every joining player is sent once over the tailnet. A song's worth fits, so a host can pick
// a track as it is rather than cut one.
const (
	MaxDuration = 60 * time.Second
	MaxBytes    = 1 << 20
)

// What the page plays of it: the first PlayFor, fading out over the last Fade of that so it
// does not stop dead. A shorter sound plays to its end, without a fade.
const (
	PlayFor = 15 * time.Second
	Fade    = time.Second
)

// Limits says the caps the way the help and the errors do.
const Limits = "an MP3 of at most 60 s and 1 MiB; the first 15 s are played"

// Load reads and checks the file at path: a regular file, within MaxBytes, an MP3 within
// MaxDuration. Its size is looked at before anything is read.
func Load(path string) ([]byte, error) {
	st, err := os.Stat(path)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil, fmt.Errorf("%s does not exist", path)
		}
		return nil, err
	}
	if !st.Mode().IsRegular() {
		return nil, fmt.Errorf("%s is not a file", path)
	}
	if st.Size() > MaxBytes {
		return nil, fmt.Errorf("%s is %s; an end sound is at most %s", path, kib(st.Size()), kib(MaxBytes))
	}
	b, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	if _, err := Check(b); err != nil {
		return nil, fmt.Errorf("%s %v", path, err)
	}
	return b, nil
}

// Check says whether b is an end sound: at most MaxBytes, an MP3 (MPEG audio layer III) of at
// most MaxDuration. It returns how long it plays. Its errors read after the file's name: "is
// not an MP3 ...".
func Check(b []byte) (time.Duration, error) {
	if len(b) > MaxBytes {
		return 0, fmt.Errorf("is %s; an end sound is at most %s", kib(int64(len(b))), kib(MaxBytes))
	}
	d, err := Duration(b)
	if err != nil {
		return 0, fmt.Errorf("is not an MP3 (%v); an end sound is %s", err, Limits)
	}
	if d > MaxDuration {
		return d, fmt.Errorf("plays for %.1f s; an end sound is at most %d s", d.Seconds(), int(MaxDuration/time.Second))
	}
	return d, nil
}

func kib(n int64) string {
	switch {
	case n%(1<<20) == 0:
		return fmt.Sprintf("%d MiB", n>>20)
	case n%1024 == 0:
		return fmt.Sprintf("%d KiB", n/1024)
	}
	return fmt.Sprintf("%.1f KiB", float64(n)/1024)
}

// Duration is how long an MP3 plays, found by walking its frames: an ID3v2 tag at the start is
// skipped, every MPEG audio layer III frame is counted at its own sample rate, and bytes that
// are not a frame (an ID3v1 or APE tag at the end, padding, a broken frame) are stepped over to
// the next. Something that does not start with a frame, or more than a tenth of which is not
// frames, is not an MP3.
//
// Every frame is counted, the VBR header frame too, so this is never shorter than what a
// browser decodes from the same bytes; reading only the Xing header's count would trust a
// number anyone can write.
func Duration(b []byte) (time.Duration, error) {
	i := 0
	if len(b) >= 10 && bytes.Equal(b[:3], []byte("ID3")) {
		var size int
		for _, c := range b[6:10] {
			if c&0x80 != 0 {
				return 0, errors.New("a broken ID3 tag")
			}
			size = size<<7 | int(c)
		}
		i = 10 + size
		if b[5]&0x10 != 0 {
			i += 10 // a footer
		}
		if i > len(b) {
			return 0, errors.New("an ID3 tag longer than the file")
		}
	}
	body := len(b) - i
	// The first frame is where the file starts, past its tag: a browser picks the decoder by
	// the first bytes, and anything else there (a FLAC or Ogg stream of hours of silence, then
	// enough MP3 frames to pass the count) would be decoded as that, on every page.
	if !valid(b[i:]) {
		return 0, errors.New("it does not start with an MPEG audio layer III frame")
	}
	var secs float64
	audio, frames, end := 0, 0, -1
	for i+4 <= len(b) {
		h, ok := header(b[i:])
		if ok && i+h.size <= len(b) {
			next := i + h.size
			// A frame right after the last one is taken as it is; anywhere else, where a sync
			// may be chance in stray bytes, only with another frame (or the end) right after it.
			if i == end || next == len(b) || next+4 <= len(b) && valid(b[next:]) {
				secs += float64(h.samples) / float64(h.rate)
				audio += h.size
				frames++
				i, end = next, next
				continue
			}
		}
		i++
	}
	if frames == 0 {
		return 0, errors.New("no MPEG audio layer III frames")
	}
	if audio*10 < body*9 {
		return 0, errors.New("more than a tenth of it is not MPEG audio frames")
	}
	return time.Duration(secs * float64(time.Second)), nil
}

// frame is what a layer III frame header says.
type frame struct {
	size    int // bytes, the header included
	samples int // per channel
	rate    int // Hz
}

var (
	// Layer III bitrates in kbps by index 1..14, for MPEG-1 and for MPEG-2 and 2.5.
	bitrates1 = [15]int{0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320}
	bitrates2 = [15]int{0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160}
	// Sample rates by version (0 MPEG-2.5, 2 MPEG-2, 3 MPEG-1) and index.
	rates = [4][3]int{{11025, 12000, 8000}, {}, {22050, 24000, 16000}, {44100, 48000, 32000}}
)

// header reads a layer III frame header at the start of p. Free-format bitrates are refused:
// their frames cannot be measured from the header.
func header(p []byte) (frame, bool) {
	if len(p) < 4 || p[0] != 0xFF || p[1]&0xE0 != 0xE0 {
		return frame{}, false
	}
	ver := int(p[1]>>3) & 3
	layer := int(p[1]>>1) & 3
	bri := int(p[2] >> 4)
	sri := int(p[2]>>2) & 3
	pad := int(p[2]>>1) & 1
	if ver == 1 || layer != 1 || bri == 0 || bri == 15 || sri == 3 {
		return frame{}, false
	}
	rate := rates[ver][sri]
	if ver == 3 {
		return frame{size: 144*bitrates1[bri]*1000/rate + pad, samples: 1152, rate: rate}, true
	}
	return frame{size: 72*bitrates2[bri]*1000/rate + pad, samples: 576, rate: rate}, true
}

func valid(p []byte) bool {
	_, ok := header(p)
	return ok
}
