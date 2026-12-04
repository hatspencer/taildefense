package web

import (
	"strings"
	"testing"

	"taildefense/internal/game"
	"taildefense/internal/netplay"
)

// A message that panics in td ends the session with a reason, not td with a stack trace.
func TestAFrameThatPanicsEndsTheSession(t *testing.T) {
	s := &session{net: &netStats{}} // no replica: applying a frame panics
	var logged string
	reason := s.hostSafely(netplay.Msg{Type: netplay.MsgFrame, Payload: []byte{1}}, func(f string, a ...any) { logged = f })
	if reason != "the host sent a frame td could not read" {
		t.Fatalf("reason %q", reason)
	}
	if !strings.Contains(logged, "broke td") {
		t.Fatalf("logged %q", logged)
	}
}

// A frame the replica could not read leaves it Broken until a keyframe. The session asks the
// host for one with that frame and every frame after while it is Broken, and stops once the
// keyframe is in.
func TestABrokenFrameAsksForAKeyframe(t *testing.T) {
	w := game.New(21)
	w.Join("ana", "ana@example")
	var e netplay.Encoder
	asks := 0
	s := &session{net: newNetStats(), cmds: newCmdLog(), askKey: func() bool { asks++; return true }}
	s.r = netplay.NewReplica(w.W, w.H, w.Terrain, 0, w.Seed)
	frame := func(p []byte) { s.host(netplay.Msg{Type: netplay.MsgFrame, Payload: p}) }
	frame(e.Key(w, nil))
	w.Step()
	frame(e.Delta(w, nil))
	if asks != 0 {
		t.Fatalf("asked %d times while synced", asks)
	}
	w.Step()
	d := e.Delta(w, nil)
	frame(d[:2]) // cut short
	if !s.r.Broken || asks != 1 {
		t.Fatalf("after a frame cut short: broken %v, asked %d times", s.r.Broken, asks)
	}
	w.Step()
	frame(e.Delta(w, nil))
	if asks != 2 {
		t.Fatalf("a delta while broken: asked %d times", asks)
	}
	w.Step()
	frame(e.Key(w, nil))
	if s.r.Broken || !s.r.Synced || asks != 2 {
		t.Fatalf("after the keyframe: broken %v, synced %v, asked %d times", s.r.Broken, s.r.Synced, asks)
	}
}
