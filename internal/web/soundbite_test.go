package web

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"os"
	"strings"
	"testing"
	"time"

	"taildefense/internal/netplay"
)

func victory(t *testing.T) []byte {
	t.Helper()
	b, err := os.ReadFile("../../web/src/sound/cues/victory.mp3")
	if err != nil {
		t.Fatal(err)
	}
	return b
}

// A player's soundbite goes to the host on joining, and the page hears back who has one: here
// the one player, ID 0. A page loaded later is told too.
func TestTheSoundbiteGoesToTheHost(t *testing.T) {
	srv, err := netplay.Listen(netplay.ServerConfig{Addrs: []string{"127.0.0.1:0"}, Seed: 3, Version: "test", Host: "box", LocalLogin: "me", LocalName: "me"})
	if err != nil {
		t.Fatal(err)
	}
	defer srv.Close()
	urls, done := make(chan string, 1), make(chan error, 1)
	go func() {
		_, err := Run(context.Background(), Options{Addr: srv.Addrs()[0], Name: "ana", Version: "test", Host: "box",
			Soundbite: victory(t), Ready: func(p Page) { urls <- p.URL }})
		done <- err
	}()
	var url string
	select {
	case url = <-urls:
	case err := <-done:
		t.Fatalf("Run ended early: %v", err)
	}
	addr, token, _ := strings.Cut(strings.TrimPrefix(url, "http://"), "/#")
	told := func() {
		ws, code := dialWS(t, addr, "/ws?token="+token, "http://"+addr)
		if code != http.StatusSwitchingProtocols {
			t.Fatalf("upgrade: %d", code)
		}
		for i := 0; i < 400; i++ {
			op, p, err := ws.recv()
			if err != nil {
				t.Fatal(err)
			}
			var m bitesMsg
			if op == opText && json.Unmarshal(p, &m) == nil && m.T == "soundbites" && m.Players == 1 {
				ws.c.Close()
				return
			}
		}
		t.Fatal("the page was never told of the soundbite")
	}
	told()
	told()
}

// The MVP's soundbite from the host goes to the page as binary type 3 with the MVP's ID; one
// that is not an MP3 does not, and the page plays its own cue.
func TestTheMVPsSoundbiteGoesToThePage(t *testing.T) {
	b := &browser{out: make(chan []byte, 4), text: make(chan []byte, 64), ready: true}
	var logged []string
	s := &session{b: b, o: Options{Log: func(f string, a ...any) { logged = append(logged, f) }}}
	mp3 := victory(t)
	s.host(netplay.Msg{Type: netplay.MsgMVPSound, Payload: append([]byte{2}, mp3...)})
	select {
	case p := <-b.text:
		if len(p) < 3 || p[0] != 0 || p[1] != viewSoundbite || p[2] != 2 || !bytes.Equal(p[3:], mp3) {
			t.Fatalf("sent %d bytes starting % x", len(p), p[:min(len(p), 3)])
		}
	case <-time.After(time.Second):
		t.Fatal("nothing for the page")
	}
	s.host(netplay.Msg{Type: netplay.MsgMVPSound, Payload: append([]byte{2}, "a host's own text"...)})
	if len(b.text) != 0 || len(logged) != 1 {
		t.Fatalf("a soundbite that is not an MP3: %d for the page, %d logged", len(b.text), len(logged))
	}
	s.host(netplay.Msg{Type: netplay.MsgSoundbites, Payload: []byte{5}})
	if p := <-b.text; s.bites != 5 || !strings.Contains(string(p), `"players":5`) {
		t.Fatalf("soundbites: %q, kept %d", p, s.bites)
	}
}
