package web

import (
	"net"
	"net/http"
	"runtime"
	"strconv"
	"strings"
	"testing"
	"time"
)

// writers counts the goroutines writing to a page.
func writers() int {
	buf := make([]byte, 1<<20)
	return strings.Count(string(buf[:runtime.Stack(buf, true)]), "web.(*browser).writer")
}

// A tab that connects as the session ends is hung up on, and nothing is left waiting to write to
// it: the launcher runs many sessions in one td.
func TestATabTooLateLeavesNoWriter(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	port := ln.Addr().(*net.TCPAddr).Port
	done := make(chan struct{})
	close(done) // the session is over: nobody takes the tab
	var browsers launcher
	srv := &http.Server{Handler: handler("tok", port, make(chan *browser), make(chan inbound), done, &browsers, "", nil)}
	go func() { _ = srv.Serve(ln) }()
	defer srv.Close()

	before := writers()
	addr := "127.0.0.1:" + strconv.Itoa(port)
	ws, code := dialWS(t, addr, "/ws?token=tok", "http://"+addr)
	if code != http.StatusSwitchingProtocols {
		t.Fatalf("upgrade: %d", code)
	}
	for {
		if _, _, err := ws.recv(); err != nil {
			break // hung up on
		}
	}
	deadline := time.Now().Add(2 * time.Second)
	for writers() > before {
		if time.Now().After(deadline) {
			t.Fatalf("%d writers left for a tab nobody took, %d before", writers(), before)
		}
		time.Sleep(10 * time.Millisecond)
	}
}
