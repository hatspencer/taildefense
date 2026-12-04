package netplay

import (
	"bufio"
	"net"
	"testing"
	"time"
)

// A soundbite going up a slow link holds the TCP writer for as long as it takes. What the
// client says to the host of its own accord, that datagrams get through (MsgUDPOK) and that it
// wants a keyframe (MsgResync), waits for it off dispatch, which goes on passing the host's
// messages on; once the writer is free they go.
func TestControlMessagesDoNotWaitOnTheWriter(t *testing.T) {
	near, far := net.Pipe()
	defer far.Close()
	c := &Client{conn: near, bw: bufio.NewWriter(near), msgs: make(chan Msg, 8), ev: make(chan event, 8),
		ctl: make(chan byte, ctlQueue), done: make(chan struct{}), token: 7, seqMode: true}
	c.flow.wantKey = true
	defer c.Close()
	c.wmu.Lock() // the soundbite, going up
	go c.dispatch()
	go c.writeControl()

	c.ev <- event{dg: &datagram{typ: dgHelloAck, token: 7}}
	c.ev <- event{m: Msg{Type: MsgStats}}
	select {
	case m := <-c.Msgs():
		if m.Type != MsgStats {
			t.Fatalf("passed on message %d", m.Type)
		}
	case <-time.After(time.Second):
		c.wmu.Unlock()
		t.Fatal("dispatch waited on the writer the soundbite holds")
	}
	resynced := make(chan bool, 1)
	go func() { resynced <- c.Resync() }()
	select {
	case ok := <-resynced:
		if !ok {
			t.Fatal("Resync did not ask")
		}
	case <-time.After(time.Second):
		c.wmu.Unlock()
		t.Fatal("Resync waited on the writer the soundbite holds")
	}

	c.wmu.Unlock()
	br := bufio.NewReader(far)
	_ = far.SetReadDeadline(time.Now().Add(2 * time.Second))
	got := map[byte]int{}
	for got[MsgUDPOK] == 0 || got[MsgResync] == 0 {
		typ, _, err := readMsg(br)
		if err != nil {
			t.Fatalf("after the writer was free: %v, got %v", err, got)
		}
		got[typ]++
	}
}
