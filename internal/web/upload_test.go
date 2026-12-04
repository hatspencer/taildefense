package web

import (
	"context"
	"io"
	"net"
	"net/http"
	"strings"
	"testing"
	"time"

	"taildefense/internal/netplay"
)

// stallingProxy stands between td and the host: it passes the host's bytes through, and td's
// for the first few KiB (the hello), then stops reading them, as a slow link stalls a big upload.
func stallingProxy(t *testing.T, host string) string {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { ln.Close() })
	go func() {
		for {
			c, err := ln.Accept()
			if err != nil {
				return
			}
			_ = c.(*net.TCPConn).SetReadBuffer(4096)
			h, err := net.Dial("tcp", host)
			if err != nil {
				c.Close()
				return
			}
			t.Cleanup(func() { c.Close(); h.Close() })
			go func() { _, _ = io.Copy(c, h) }()
			go func() { _, _ = io.CopyN(h, c, 4096) }() // then nothing more is read
		}
	}()
	return ln.Addr().String()
}

// A soundbite going up a slow link holds the host connection for as long as it takes. The
// session's own writes to the host (its echo each second, the player's commands) wait for it
// off the session's loop, which goes on serving the page: the status line still comes every
// 2 s, and a setting the player changes is saved at once. (The soundbite is 32 MiB here, more
// than loopback's socket buffers hold, to stall as a megabyte does on a slow link.)
func TestASlowSoundbiteDoesNotHoldUpThePage(t *testing.T) {
	srv, err := netplay.Listen(netplay.ServerConfig{Addrs: []string{"127.0.0.1:0"}, Seed: 3, Version: "test", Host: "box", LocalLogin: "me", LocalName: "me"})
	if err != nil {
		t.Fatal(err)
	}
	defer srv.Close()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	urls, done, saved := make(chan string, 1), make(chan error, 1), make(chan int, 1)
	go func() {
		_, err := Run(ctx, Options{Addr: stallingProxy(t, srv.Addrs()[0]), Name: "ana", Version: "test", Host: "box",
			Soundbite: make([]byte, 32<<20), Ready: func(p Page) { urls <- p.URL },
			Status: func() string { return "up" }, SaveVolume: func(v int) error { saved <- v; return nil }})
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
	start, statuses := time.Now(), 0
	go func() {
		// Past the first echo, a command for the host and then a setting.
		time.Sleep(1200 * time.Millisecond)
		_ = ws.send(opText, []byte(`{"op":"move","x":10,"y":10}`))
		_ = ws.send(opText, []byte(`{"op":"volume","v":40}`))
	}()
	for time.Since(start) < 2500*time.Millisecond {
		op, p, err := ws.recv()
		if err != nil {
			continue
		}
		if op == opText && strings.Contains(string(p), `"t":"status"`) {
			statuses++
		}
	}
	if statuses == 0 {
		t.Error("no status line in 2.5 s while the soundbite went up")
	}
	select {
	case <-saved:
	case <-time.After(time.Second):
		t.Error("the volume was not saved while the soundbite went up")
	}
}
