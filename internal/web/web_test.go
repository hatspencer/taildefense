package web

import (
	"bufio"
	"context"
	"crypto/rand"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"io"
	"mime"
	"net"
	"net/http"
	"strings"
	"testing"
	"time"

	"taildefense/internal/game"
	"taildefense/internal/netplay"
)

// testWS is the browser's half of a WebSocket, enough to test the server half.
type testWS struct {
	c  net.Conn
	br *bufio.Reader
}

func dialWS(t *testing.T, addr, path, origin string) (*testWS, int) {
	t.Helper()
	c, err := net.Dial("tcp", addr)
	if err != nil {
		t.Fatal(err)
	}
	fmt.Fprintf(c, "GET %s HTTP/1.1\r\nHost: %s\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\nOrigin: %s\r\n\r\n", path, addr, origin)
	br := bufio.NewReader(c)
	res, err := http.ReadResponse(br, nil)
	if err != nil {
		t.Fatal(err)
	}
	if res.StatusCode == http.StatusSwitchingProtocols && res.Header.Get("Sec-WebSocket-Accept") != "s3pPLMBiTxaQ9kYGzzhZRbK+xOo=" {
		t.Fatalf("accept %q", res.Header.Get("Sec-WebSocket-Accept"))
	}
	return &testWS{c, br}, res.StatusCode
}

func (w *testWS) send(op byte, p []byte) error {
	var mask [4]byte
	_, _ = rand.Read(mask[:])
	h := []byte{0x80 | op}
	switch n := len(p); {
	case n < 126:
		h = append(h, 0x80|byte(n))
	default:
		h = append(h, 0x80|126)
		h = binary.BigEndian.AppendUint16(h, uint16(n))
	}
	h = append(h, mask[:]...)
	m := make([]byte, len(p))
	for i := range p {
		m[i] = p[i] ^ mask[i&3]
	}
	_, err := w.c.Write(append(h, m...))
	return err
}

func (w *testWS) recv() (byte, []byte, error) {
	_ = w.c.SetReadDeadline(time.Now().Add(5 * time.Second))
	var h [2]byte
	if _, err := io.ReadFull(w.br, h[:]); err != nil {
		return 0, nil, err
	}
	n := uint64(h[1] & 0x7f)
	switch n {
	case 126:
		var e [2]byte
		io.ReadFull(w.br, e[:])
		n = uint64(binary.BigEndian.Uint16(e[:]))
	case 127:
		var e [8]byte
		io.ReadFull(w.br, e[:])
		n = binary.BigEndian.Uint64(e[:])
	}
	p := make([]byte, n)
	_, err := io.ReadFull(w.br, p)
	return h[0] & 0x0f, p, err
}

func TestTheBrowserPlaysThroughTheBridge(t *testing.T) {
	srv, err := netplay.Listen(netplay.ServerConfig{Addrs: []string{"127.0.0.1:0"}, Seed: 3, Version: "test", Host: "box", LocalLogin: "me", LocalName: "me"})
	if err != nil {
		t.Fatal(err)
	}
	defer srv.Close()

	urls := make(chan string, 1)
	type ended struct {
		res Result
		err error
	}
	done := make(chan ended, 1)
	saved, savedMusic := make(chan int, 1), make(chan int, 1)
	savedReticle, savedReticleSize := make(chan bool, 1), make(chan int, 1)
	savedShake, savedFlashes := make(chan int, 1), make(chan bool, 1)
	go func() {
		res, err := Run(context.Background(), Options{Addr: srv.Addrs()[0], Name: "ana", Version: "test", Host: "box",
			Hosting: true, Ready: func(p Page) { urls <- p.URL },
			Volume: 55, SaveVolume: func(v int) error { saved <- v; return nil },
			Music: 35, SaveMusic: func(v int) error { savedMusic <- v; return nil },
			Reticle: true, SaveReticle: func(on bool) error { savedReticle <- on; return nil },
			ReticleSize: 150, SaveReticleSize: func(v int) error { savedReticleSize <- v; return nil },
			ScreenShake: 0, SaveScreenShake: func(v int) error { savedShake <- v; return nil },
			Flashes: true, SaveFlashes: func(on bool) error { savedFlashes <- on; return nil }})
		done <- ended{res, err}
	}()
	var url string
	select {
	case url = <-urls:
	case e := <-done:
		t.Fatalf("Run ended early: %v", e.err)
	}
	addr := strings.TrimPrefix(url, "http://")
	addr, token, _ := strings.Cut(addr, "/#")
	origin := "http://" + addr

	if stale, code := dialWS(t, addr, "/ws?token=nope", origin); code != http.StatusSwitchingProtocols {
		t.Errorf("a wrong token got %d", code)
	} else if op, p, _ := stale.recv(); op != opClose || len(p) < 2 || binary.BigEndian.Uint16(p) != 1008 {
		t.Errorf("a wrong token got op %d %q, want a 1008 close", op, p)
	}
	if _, code := dialWS(t, addr, "/ws?token="+token, "https://evil.example"); code != http.StatusForbidden {
		t.Errorf("a foreign origin got %d", code)
	}
	ws, code := dialWS(t, addr, "/ws?token="+token, origin)
	if code != http.StatusSwitchingProtocols {
		t.Fatalf("upgrade: %d", code)
	}

	// The welcome, the terrain, then frames.
	op, p, err := ws.recv()
	if err != nil || op != opText {
		t.Fatalf("first message: op %d err %v", op, err)
	}
	var wel welcomeMsg
	if err := json.Unmarshal(p, &wel); err != nil || wel.T != "welcome" || wel.W != game.MapW || !wel.Hosting {
		t.Fatalf("welcome: %v %+v", err, wel)
	}
	if wel.Volume != 55 {
		t.Errorf("welcome volume %d, want this machine's 55", wel.Volume)
	}
	if wel.Music != 35 {
		t.Errorf("welcome music %d, want this machine's 35", wel.Music)
	}
	if !wel.Reticle || wel.ReticleSize != 150 {
		t.Errorf("welcome reticle %v size %d, want this machine's on at 150", wel.Reticle, wel.ReticleSize)
	}
	// A SCREEN_SHAKE of 0 is sent as 0, not left out: the page reads a missing one as 100.
	if !strings.Contains(string(p), `"screenShake":0`) || !wel.Flashes {
		t.Errorf("welcome screen shake %d flashes %v, want this machine's 0 and on", wel.ScreenShake, wel.Flashes)
	}
	if len(wel.Weapons) != int(game.NumWeapons) || len(wel.Abilities) != game.NumAbilities || wel.Core.X == 0 {
		t.Fatalf("welcome defs: %d weapons, %d abilities, core %+v", len(wel.Weapons), len(wel.Abilities), wel.Core)
	}
	op, p, err = ws.recv()
	if err != nil || op != opBinary || p[0] != viewTerrain || len(p) != 1+wel.W*wel.H {
		t.Fatalf("terrain: op %d len %d err %v", op, len(p), err)
	}
	var x0 float32
	moved, acked, sentMove := false, false, false
	for i := 0; i < 80 && !(moved && acked); i++ {
		op, p, err = ws.recv()
		if err != nil {
			t.Fatal(err)
		}
		if op != opBinary {
			// The move's ack names the page's own seq for it.
			var a struct {
				T    string   `json:"t"`
				Seq  *float64 `json:"seq"`
				Tick uint32   `json:"tick"`
			}
			if json.Unmarshal(p, &a) == nil && a.T == "ack" && a.Seq != nil && *a.Seq == 5 && a.Tick > 0 {
				acked = true
			}
			continue
		}
		f := parseFrame(t, p)
		if f.sites != len(wel.Sites) || len(wel.Sites) == 0 || len(wel.SiteKinds) != int(game.NumSiteKinds) {
			t.Fatalf("frame has %d sites, welcome %d", f.sites, len(wel.Sites))
		}
		if !sentMove {
			x0, sentMove = f.x, true
			_ = ws.send(opText, []byte(fmt.Sprintf(`{"op":"move","x":%f,"y":%f,"seq":5}`, f.x+3, f.y)))
		} else if f.x > x0+1 {
			moved = true
		}
	}
	if !moved {
		t.Fatal("the hero never walked")
	}
	if !acked {
		t.Fatal("the move was never acked")
	}
	// The menu's volume is this machine's setting, saved here, clamped to 0..100.
	_ = ws.send(opText, []byte(`{"op":"volume","v":130}`))
	select {
	case v := <-saved:
		if v != 100 {
			t.Errorf("saved volume %d, want 100", v)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("the volume was not saved")
	}
	// So is the music, the same way.
	_ = ws.send(opText, []byte(`{"op":"music","v":-5}`))
	select {
	case v := <-savedMusic:
		if v != 0 {
			t.Errorf("saved music %d, want 0", v)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("the music was not saved")
	}
	// The reticle too: turned off, and its size clamped to 50..300.
	_ = ws.send(opText, []byte(`{"op":"reticle","on":false}`))
	select {
	case on := <-savedReticle:
		if on {
			t.Error("saved the reticle on, want off")
		}
	case <-time.After(5 * time.Second):
		t.Fatal("the reticle was not saved")
	}
	_ = ws.send(opText, []byte(`{"op":"reticleSize","v":900}`))
	select {
	case v := <-savedReticleSize:
		if v != 300 {
			t.Errorf("saved reticle size %d, want 300", v)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("the reticle size was not saved")
	}
	// SCREEN_SHAKE clamped to 0..100, and FLASHES turned off.
	_ = ws.send(opText, []byte(`{"op":"screenShake","v":140}`))
	select {
	case v := <-savedShake:
		if v != 100 {
			t.Errorf("saved screen shake %d, want 100", v)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("the screen shake was not saved")
	}
	_ = ws.send(opText, []byte(`{"op":"flashes","on":false}`))
	select {
	case on := <-savedFlashes:
		if on {
			t.Error("saved flashes on, want off")
		}
	case <-time.After(5 * time.Second):
		t.Fatal("the flashes were not saved")
	}
	_ = ws.send(opText, []byte(`{"op":"leave"}`))
	select {
	case e := <-done:
		if e.err != nil || e.res.Reason != "left" {
			t.Fatalf("ended with %+v %v", e.res, e.err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("leave did not end the session")
	}
}

type frameSummary struct {
	tick    uint32
	x, y    float32
	structs int
	sites   int
}

// parseFrame walks a whole frame as PROTOCOL.md lays it out, so a layout change on one side
// only is caught.
func parseFrame(t *testing.T, p []byte) frameSummary {
	t.Helper()
	i := 0
	need := func(n int) {
		if i+n > len(p) {
			t.Fatalf("frame truncated at %d+%d of %d", i, n, len(p))
		}
	}
	u8 := func() int { need(1); i++; return int(p[i-1]) }
	u16 := func() int { need(2); i += 2; return int(binary.LittleEndian.Uint16(p[i-2:])) }
	u32 := func() uint32 { need(4); i += 4; return binary.LittleEndian.Uint32(p[i-4:]) }
	skip := func(n int) { need(n); i += n }
	var f frameSummary
	if u8() != viewFrame {
		t.Fatal("not a frame")
	}
	f.tick = u32()
	skip(1 + 2 + 2 + 4 + 4 + 2 + 2 + 1 + 3 + 6 + 2 + 2)
	np := u8()
	for k := 0; k < np; k++ {
		skip(2)
		x, y := u16(), u16()
		if k == 0 {
			f.x, f.y = float32(x)/8, float32(y)/8
		}
		skip(2 + 4 + 1 + 4 + 1 + 1 + 12 + 2 + int(game.NumWeapons)*int(game.NumTracks) + 4 + 4 + 1 + 1 + 1 + 1 + 1 + 2 + 2 + 1 + 1 + 4 + 1 + 4*3 + 1 + 1 + 2 + 1 + 1 + 2 + 1 + 1 + 2 + 5*2 + 4 + 4) // ... slow, taunts, tauntLines, the tallies
		skip(u8())
	}
	f.sites = u16()
	skip(f.sites)
	skip(u8() * 5)
	skip(u8() * (2 + 1 + 4 + int(game.NumTracks) + 1 + 1))
	if u8() != 0 {
		skip(2 + 4 + 1 + 2)
	}
	f.structs = u16()
	skip(f.structs * (16 + int(game.NumTracks)))
	skip(u16() * 11)
	skip(u16() * 9)
	skip(u16() * 6)
	skip(u16() * 5)
	skip(u16() * 12)
	nn := u8()
	for k := 0; k < nn; k++ {
		skip(1)
		skip(u16())
	}
	skip(u8() * 6)
	if i != len(p) {
		t.Fatalf("frame has %d bytes left over", len(p)-i)
	}
	return f
}

// The music is served as audio, and the font as a font, whatever the machine's own table of
// types says.
func TestMusicIsServedAsAudio(t *testing.T) {
	if got := mime.TypeByExtension(".ogg"); got != "audio/ogg" {
		t.Errorf(".ogg is %q, want audio/ogg", got)
	}
	if got := mime.TypeByExtension(".woff2"); got != "font/woff2" {
		t.Errorf(".woff2 is %q, want font/woff2", got)
	}
}

// A page with a wrong or missing token (an old tab after td restarted, a link from another
// game) gets the handshake and then only a 1008 close, which the page takes as "this link no
// longer opens a game" instead of retrying; the socket is never handed to the session as its
// browser. A foreign Origin is still refused before the handshake.
func TestAStaleLinkIsToldToStop(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	addr := ln.Addr().String()
	port := ln.Addr().(*net.TCPAddr).Port
	conns, in, done := make(chan *browser, 4), make(chan inbound, 4), make(chan struct{})
	defer close(done)
	var l launcher
	srv := &http.Server{Handler: handler("secret", port, conns, in, done, &l, "http://"+addr+"/#secret", nil)}
	go func() { _ = srv.Serve(ln) }()
	defer srv.Close()
	origin := "http://" + addr

	for _, path := range []string{"/ws?token=nope", "/ws", "/ws?token=secre", "/ws?token=secrets"} {
		ws, code := dialWS(t, addr, path, origin)
		if code != http.StatusSwitchingProtocols {
			t.Errorf("%s: %d, want the handshake", path, code)
			continue
		}
		op, p, err := ws.recv()
		if err != nil || op != opClose || len(p) < 2 || binary.BigEndian.Uint16(p) != 1008 || !strings.Contains(string(p[2:]), "refused") {
			t.Errorf("%s: op %d %q err %v, want a 1008 close", path, op, p, err)
		}
		// Whatever the page sends is not taken; its close ends the socket with nothing more.
		_ = ws.send(opText, []byte(`{"op":"move"}`))
		_ = ws.send(opClose, binary.BigEndian.AppendUint16(nil, 1000))
		if op, p, err := ws.recv(); err == nil {
			t.Errorf("%s: after the close got op %d %q", path, op, p)
		}
		ws.c.Close()
	}
	if _, code := dialWS(t, addr, "/ws?token=nope", "https://evil.example"); code != http.StatusForbidden {
		t.Errorf("a foreign origin with a wrong token got %d", code)
	}
	select {
	case <-conns:
		t.Error("a refused socket was handed to the session as its browser")
	case m := <-in:
		t.Errorf("a refused socket's message was taken: %q", m.msg)
	default:
	}
}

// The host's page extends the game: the page is told the new last wave, and a page loaded
// after (a reload) is welcomed with it.
func TestThePageExtendsTheGame(t *testing.T) {
	srv, err := netplay.Listen(netplay.ServerConfig{Addrs: []string{"127.0.0.1:0"}, Seed: 3, Version: "test", Host: "box",
		LocalLogin: "me", LocalName: "me", Owner: "me", LastWave: 20})
	if err != nil {
		t.Fatal(err)
	}
	defer srv.Close()
	urls, done := make(chan string, 1), make(chan error, 1)
	go func() {
		_, err := Run(context.Background(), Options{Addr: srv.Addrs()[0], Name: "ana", Version: "test", Host: "box",
			Hosting: true, Ready: func(p Page) { urls <- p.URL }})
		done <- err
	}()
	var url string
	select {
	case url = <-urls:
	case err := <-done:
		t.Fatalf("Run ended early: %v", err)
	}
	addr, token, _ := strings.Cut(strings.TrimPrefix(url, "http://"), "/#")
	page := func() (*testWS, welcomeMsg) {
		ws, code := dialWS(t, addr, "/ws?token="+token, "http://"+addr)
		if code != http.StatusSwitchingProtocols {
			t.Fatalf("upgrade: %d", code)
		}
		op, p, err := ws.recv()
		var wel welcomeMsg
		if err != nil || op != opText || json.Unmarshal(p, &wel) != nil || wel.T != "welcome" {
			t.Fatalf("welcome: op %d err %v", op, err)
		}
		return ws, wel
	}
	ws, wel := page()
	if wel.LastWave != 20 || wel.Evac == nil {
		t.Fatalf("welcomed with last wave %d, evac %v", wel.LastWave, wel.Evac)
	}
	_ = ws.send(opText, []byte(`{"op":"extendWaves"}`))
	for got := false; !got; {
		op, p, err := ws.recv()
		if err != nil {
			t.Fatal(err)
		}
		var m struct {
			T        string `json:"t"`
			LastWave int    `json:"lastWave"`
		}
		if op == opText && json.Unmarshal(p, &m) == nil && m.T == "lastWave" {
			if m.LastWave != 30 {
				t.Fatalf("told %s", p)
			}
			got = true
		}
	}
	ws2, wel := page()
	if wel.LastWave != 30 {
		t.Errorf("a reloaded page is welcomed with last wave %d, want 30", wel.LastWave)
	}
	_ = ws2.send(opText, []byte(`{"op":"leave"}`))
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Fatal("leave did not end the session")
	}
}

// The page is told how packets reach the host, asked of tailscale (here a stand-in) for the
// host's address soon after joining.
func TestThePageLearnsThePathToTheHost(t *testing.T) {
	srv, err := netplay.Listen(netplay.ServerConfig{Addrs: []string{"127.0.0.1:0"}, Seed: 3, Version: "test", Host: "box", LocalLogin: "me", LocalName: "me"})
	if err != nil {
		t.Fatal(err)
	}
	defer srv.Close()
	urls, asked := make(chan string, 1), make(chan string, 8)
	done := make(chan error, 1)
	go func() {
		_, err := Run(context.Background(), Options{Addr: srv.Addrs()[0], Name: "ana", Version: "test", Host: "box",
			Ready: func(p Page) { urls <- p.URL },
			PathTo: func(_ context.Context, ip string) (string, string, error) {
				select {
				case asked <- ip:
				default:
				}
				return "derp", "fra", nil
			}})
		done <- err
	}()
	var url string
	select {
	case url = <-urls:
	case err := <-done:
		t.Fatalf("Run ended early: %v", err)
	}
	addr, token, _ := strings.Cut(strings.TrimPrefix(url, "http://"), "/#")
	ws, code := dialWS(t, addr, "/ws?token="+token, "http://"+addr)
	if code != http.StatusSwitchingProtocols {
		t.Fatalf("upgrade: %d", code)
	}
	deadline := time.Now().Add(pathFirst + 5*time.Second)
	for {
		if time.Now().After(deadline) {
			t.Fatal("no path message reached the page")
		}
		op, p, err := ws.recv()
		if err != nil {
			t.Fatal(err)
		}
		var m pathMsg
		if op == opText && json.Unmarshal(p, &m) == nil && m.T == "path" {
			if m.Path != "derp" || m.Via != "fra" {
				t.Fatalf("path message %s", p)
			}
			break
		}
	}
	if ip := <-asked; ip != "127.0.0.1" {
		t.Errorf("asked the path to %q, want the host's 127.0.0.1", ip)
	}
	_ = ws.send(opText, []byte(`{"op":"leave"}`))
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Fatal("leave did not end the session")
	}
}
