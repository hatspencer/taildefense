package netplay

import (
	"net"
	"time"
)

// idleConn is a joined connection whose deadlines mean "no byte moved for so long", not "the
// whole message took so long": each read, and each writeChunk written, has its own. A soundbite
// is a megabyte, and on a slow link that takes longer than anyone waits for a peer gone silent.
// With a wait of 0 that side keeps the deadlines set on the connection, as the handshake's,
// which bound all of it. The waits are set before the goroutines that read and write start.
type idleConn struct {
	net.Conn
	readWait, writeWait time.Duration
}

// writeChunk is how much a write must move within its wait: small enough that a link which
// moves less is no link to play on (16 KiB in 10 s), larger than most ticks' frames.
const writeChunk = 16 << 10

func (c *idleConn) Read(p []byte) (int, error) {
	if c.readWait > 0 {
		_ = c.Conn.SetReadDeadline(time.Now().Add(c.readWait))
	}
	return c.Conn.Read(p)
}

func (c *idleConn) Write(p []byte) (int, error) {
	if c.writeWait <= 0 {
		return c.Conn.Write(p)
	}
	done := 0
	for {
		_ = c.Conn.SetWriteDeadline(time.Now().Add(c.writeWait))
		n, err := c.Conn.Write(p[done:min(len(p), done+writeChunk)])
		done += n
		if err != nil || done == len(p) {
			return done, err
		}
	}
}
