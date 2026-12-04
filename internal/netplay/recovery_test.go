package netplay

import (
	"testing"

	"taildefense/internal/game"
)

func testFrame(key bool, tick uint32) []byte {
	var b enc
	if key {
		b.u8(frameKey)
	} else {
		b.u8(0)
	}
	b.u32(tick)
	return b.b
}

// A keyframe asked for over UDP may come over TCP, seconds behind the deltas after it on a
// slow link. Those deltas wait for it, and once it is in they follow it, rather than the
// first of them being dropped to make room and the client asking for another keyframe,
// which would come as late again.
func TestDeltasWaitForASlowKeyframe(t *testing.T) {
	var f frameFlow
	f.frame(1, testFrame(true, 1), true)
	// The delta of seq 2 is lost; the next ones come, and the hole makes it want a keyframe.
	// The host makes it at seq 5, but it is a second and a half on its way over TCP.
	key := uint32(5)
	last := key + 3*game.TickRate/2
	for s := uint32(3); s <= last; s++ {
		f.frame(s, testFrame(false, s), true)
	}
	if !f.wantKey {
		t.Fatal("no keyframe wanted for the hole")
	}
	f.frame(key, testFrame(true, key), false)
	if f.wantKey || f.applied() != last {
		t.Fatalf("after the keyframe: applied %d of %d, wants another: %v", f.applied(), last, f.wantKey)
	}
}
