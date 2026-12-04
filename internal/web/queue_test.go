package web

import (
	"bufio"
	"encoding/json"
	"net"
	"testing"

	"taildefense/internal/game"
	"taildefense/internal/netplay"
)

// slowPage is a page whose socket is a pipe nobody reads yet: the writer blocks on its first
// message, as it does on a page whose main thread has stalled for a moment, and everything
// after waits in the browser's queues.
func slowPage(t *testing.T) (*session, *testWS) {
	t.Helper()
	srv, page := net.Pipe()
	t.Cleanup(func() { srv.Close(); page.Close() })
	b := newBrowser(&wsConn{c: srv, br: bufio.NewReader(srv), bw: bufio.NewWriter(srv)})
	go b.writer()
	s := &session{b: b, net: newNetStats(), cmds: newCmdLog()}
	s.reset(netplay.Welcome{W: 4, H: 4, Terrain: make([]game.Tile, 16), Seed: 1})
	s.r.Synced = true
	s.greet()
	return s, &testWS{page, bufio.NewReader(page)}
}

// pageGot reads the page's socket until want's last entry came, and says what came, in order:
// a text message by its t, a binary one by its type byte, as "frame", "terrain", "sound".
func pageGot(t *testing.T, ws *testWS, until string) []string {
	t.Helper()
	var got []string
	for len(got) < 1000 {
		op, p, err := ws.recv()
		if err != nil {
			t.Fatalf("after %v: %v", got, err)
		}
		k := "?"
		switch {
		case op == opClose:
			k = "close"
		case op == opText:
			var m struct {
				T string `json:"t"`
			}
			_ = json.Unmarshal(p, &m)
			k = m.T
		case len(p) > 0 && p[0] == viewFrame:
			k = "frame"
		case len(p) > 0 && p[0] == viewTerrain:
			k = "terrain"
		case len(p) > 0 && p[0] == viewSoundbite:
			k = "sound"
		}
		got = append(got, k)
		if k == until {
			return got
		}
	}
	t.Fatalf("no %s in %v", until, got)
	return nil
}

// The page falls behind while acks pour in, and then the host restarts: the new welcome and
// terrain, and what changes the game (the difficulty, the last wave, the end), must reach the
// page all the same once it reads again. Acks and the link's readouts may be dropped.
func TestMustArriveMessagesWaitForASlowPage(t *testing.T) {
	s, ws := slowPage(t)
	for i := range 200 {
		s.text(s.b, map[string]any{"t": "ack", "wire": i})
	}
	s.reset(netplay.Welcome{W: 4, H: 4, Terrain: make([]game.Tile, 16), Seed: 2})
	s.r.Synced = true
	s.greet()
	s.host(netplay.Msg{Type: netplay.MsgDiff, Payload: []byte{1}})
	s.host(netplay.Msg{Type: netplay.MsgWaves, Payload: []byte{40}})
	s.end("the host ended the game")

	got := pageGot(t, ws, "end")
	var seen []string
	for _, k := range got {
		if k != "ack" && k != "soundbites" {
			seen = append(seen, k)
		}
	}
	want := []string{"welcome", "terrain", "welcome", "terrain", "difficulty", "lastWave", "end"}
	if len(seen) != len(want) {
		t.Fatalf("the page got %v, want %v in that order among the rest", got, want)
	}
	for i := range want {
		if seen[i] != want[i] {
			t.Fatalf("the page got %v, want %v in that order among the rest", got, want)
		}
	}
}

// Frames of the game before a restart, still waiting for a slow page, are not sent after the
// new game's welcome: the page would read them against the new map.
func TestNoOldFrameAfterARestartsWelcome(t *testing.T) {
	s, ws := slowPage(t)
	for range 8 {
		offer(s.b.out, []byte{viewFrame, 0xEE})
	}
	s.reset(netplay.Welcome{W: 4, H: 4, Terrain: make([]game.Tile, 16), Seed: 2})
	s.r.Synced = true
	s.greet()
	close(s.b.out) // the writer sends what is queued, then the close
	got := pageGot(t, ws, "close")
	welcomes := 0
	for _, k := range got {
		switch k {
		case "welcome":
			welcomes++
		case "frame":
			if welcomes == 2 {
				t.Fatalf("an old frame came after the restart's welcome: %v", got)
			}
		}
	}
	if welcomes != 2 {
		t.Fatalf("the page got %v, want two welcomes", got)
	}
}
