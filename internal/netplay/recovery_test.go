package netplay

import (
	"math/rand/v2"
	"net"
	"net/netip"
	"testing"
	"time"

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

// A delta too large for datagrams puts the player back on TCP, and the frame that goes there
// in its place is the keyframe the fallback promised, not that delta: the datagrams just
// before it may still be lost.
func TestAFallbackForABigDeltaSendsAKeyframe(t *testing.T) {
	pc, err := net.ListenUDP("udp", &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1)})
	if err != nil {
		t.Fatal(err)
	}
	defer pc.Close()
	w := newWorldWithCreeps(50)
	s := &Server{world: w, cfg: ServerConfig{Log: func(string, ...any) {}}, udps: []*net.UDPConn{pc}}
	p := &peer{name: "p", seqFrames: true, udpOn: true, udpAddr: netip.MustParseAddrPort("127.0.0.1:9"),
		out: make(chan outMsg, 8), udpAck: time.Now()}
	// Random bytes do not compress: more than maxFrags datagrams' worth.
	rng := rand.New(rand.NewPCG(1, 2))
	big := make([]byte, (maxFrags+8)*fragData)
	for i := range big {
		big[i] = byte(rng.Uint32())
	}
	s.seq = 7
	tf := tickFrames{udp: udpFrames{s: s, seq: 7, delta: func() []byte { return big },
		key: func() []byte { return s.enc.Key(w, nil) }}}
	s.sendFrame(p, &tf, time.Now())
	if p.udpOn {
		t.Fatal("still on UDP after a delta too large for it")
	}
	select {
	case m := <-p.out:
		sf, err := decodeSeqFrame(m.payload)
		if m.typ != MsgSeqFrame || err != nil {
			t.Fatalf("sent message %d: %v", m.typ, err)
		}
		if sf.p[0]&frameKey == 0 {
			t.Fatal("the frame sent over TCP after the fallback is a delta")
		}
	default:
		t.Fatal("nothing sent over TCP")
	}
	if p.needKey {
		t.Fatal("a keyframe is still wanted after one was sent")
	}
}
