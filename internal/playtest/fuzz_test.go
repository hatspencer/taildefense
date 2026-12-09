package playtest

import (
	"encoding/binary"
	"fmt"
	"math/rand/v2"
	"testing"

	"taildefense/internal/game"
	"taildefense/internal/netplay"
)

// numOps is how many ops a client can send, 1 to numOps: every one there is (netplay.NumOps).
// A restart is refused, and a change of difficulty or a longer game is the host's, player
// 0's, as Session.Do has it.
const numOps = netplay.NumOps - 1

// commandSize is how many fuzz bytes make one command: player, op, A, B, X, Y, T, and how many
// ticks to play after it.
const commandSize = 11

// command reads one command from fuzz bytes. Positions run over the whole wire range, far
// off the map included; A, B and T take any value, as a broken or hostile client could send.
// One in sixteen, by the ticks byte, the player leaves or comes back before it (OpAway).
func command(b []byte) (pl uint8, c netplay.Cmd, ticks int, away bool) {
	pl = b[0]
	c = netplay.Cmd{Op: 1 + b[1]%numOps, A: b[2], B: b[3],
		X: float32(binary.LittleEndian.Uint16(b[4:])) / 8, Y: float32(binary.LittleEndian.Uint16(b[6:])) / 8,
		T: binary.LittleEndian.Uint16(b[8:])}
	if c.Op == netplay.OpChat {
		c.Text = "hi"
	}
	return pl, c, int(b[10] % 8), b[10] >= 0xf0
}

// maxCommands bounds one fuzz input.
const maxCommands = 64

// armForFuzz arms the survivors with a kit the seed picks, each seed a different blade first,
// then takes the second survivor's evolutions off again (and Worldbreaker), every track still
// full, so a command to evolve a weapon can land too.
func armForFuzz(t *testing.T, s *Session, seed uint64) {
	t.Helper()
	if err := s.Arm(Kit(len(Blades)) + Kit(seed%uint64(len(Blades)))); err != nil {
		t.Fatal(err)
	}
	p := s.W.Players[1]
	for k := range p.Weapons {
		p.Weapons[k].Evo, p.Weapons[k].Breaker = 0, false
	}
}

// mess plays a wave on a world while players give the commands in data between its ticks,
// and fails on the first panic or broken invariant. The seed picks the map, the difficulty
// (Hard and Brutal are played at night) and the kit the survivors are armed with.
func mess(t *testing.T, seed uint64, data []byte) {
	nd := uint64(game.NumDifficulties)
	s := New(seed/nd%64, game.Difficulty(seed%nd), 3)
	w := s.W
	armForFuzz(t, s, seed)
	// The third survivor is down, to be revived; the wave is under way, with creeps about.
	w.Players[2].Alive, w.Players[2].HP = false, 0
	w.PhaseLeft = game.Dt
	for i := 0; i < 3*game.TickRate; i++ {
		if err := s.Step(); err != nil {
			t.Fatal(err)
		}
	}
	for _, p := range w.Players {
		p.Gold = 50000
		p.Ult = 1
	}
	for len(data) >= commandSize {
		pl, c, ticks, away := command(data)
		data = data[commandSize:]
		if away {
			_ = s.Do(pl%uint8(len(w.Players)), netplay.Cmd{Op: OpAway})
		}
		_ = s.Do(pl%uint8(len(w.Players)), c)
		if err := s.W.Check(); err != nil {
			t.Fatalf("after %+v between ticks: %v", c, err)
		}
		for i := 0; i < ticks; i++ {
			if err := s.Step(); err != nil {
				t.Fatalf("after %+v: %v", c, err)
			}
		}
	}
	for i := 0; i < game.TickRate; i++ {
		if err := s.Step(); err != nil {
			t.Fatal(err)
		}
	}
}

// Any commands, in any order, any number between two ticks, leave the world sound. Run the
// fuzzer with ./build.sh fuzz [time].
func FuzzCommands(f *testing.F) {
	r := rand.New(rand.NewPCG(1, 2))
	for n := 0; n < 8; n++ {
		b := make([]byte, commandSize*40)
		for i := range b {
			b[i] = byte(r.Uint32())
		}
		f.Add(uint64(n), b)
	}
	f.Fuzz(func(t *testing.T, seed uint64, data []byte) {
		// A long input is many short ones played end to end; the fuzzer learns faster from these.
		if len(data) > maxCommands*commandSize {
			data = data[:maxCommands*commandSize]
		}
		mess(t, seed, data)
	})
}

// Thousands of random commands, aimed at the things in the world rather than anywhere, so
// they mostly land: attacks on creeps that exist, sales of structures that stand, builds and
// casts next to the survivor, the ultimate with its meter full.
func TestRandomCommandsBreakNothing(t *testing.T) {
	n := 4
	if testing.Short() {
		n = 1
	}
	for seed := uint64(1); seed <= uint64(n); seed++ {
		// A subtest a seed, so a panic says which.
		t.Run(fmt.Sprintf("seed %d", seed), func(t *testing.T) { randomCommands(t, seed) })
	}
}

func randomCommands(t *testing.T, seed uint64) {
	r := rand.New(rand.NewPCG(seed, 3))
	s := New(seed, game.Difficulty(seed%uint64(game.NumDifficulties)), 3)
	w := s.W
	armForFuzz(t, s, seed)
	w.PhaseLeft = game.Dt
	for _, p := range w.Players {
		p.Gold = 1 << 20
	}
	// Rebuild all is met done and refused while the team waits for it.
	fixes, waits := 0, 0
	defer func() {
		if !t.Failed() && (fixes == 0 || waits == 0) {
			t.Errorf("seed %d: rebuild all done %d times, refused for the wait %d", seed, fixes, waits)
		}
	}()
	for i := 0; i < 2000; i++ {
		pl := uint8(r.IntN(len(w.Players)))
		p := w.Players[pl]
		if r.IntN(40) == 0 {
			// Gone a while, or back: what was built and fought round them meanwhile is met.
			_ = s.Do(pl, netplay.Cmd{Op: OpAway})
		}
		c := netplay.Cmd{Op: 1 + uint8(r.IntN(int(numOps))), A: uint8(r.IntN(10)), B: uint8(r.IntN(5)),
			X: p.X + (r.Float32()*2-1)*12, Y: p.Y + (r.Float32()*2-1)*12}
		if o := w.Players[r.IntN(len(w.Players))]; o != p && r.IntN(8) == 0 {
			// A wall right on a teammate, there or gone, up or down: to be refused.
			c.Op, c.A, c.X, c.Y = netplay.OpBuild, uint8(game.SWall), o.X, o.Y
		}
		switch r.IntN(3) {
		case 0:
			if len(w.Creeps) > 0 {
				c.T = w.Creeps[r.IntN(len(w.Creeps))].ID
			}
		case 1:
			c.T = uint16(r.IntN(len(w.Structs)))
		case 2:
			c.T = uint16(r.IntN(len(w.Sites)))
		}
		switch c.Op {
		case netplay.OpPause:
			if r.IntN(4) > 0 {
				continue // a game paused most of the time plays nothing
			}
		case netplay.OpRestart:
			continue // refused in a playtest (Session.Do): a draw wasted
		case netplay.OpDifficulty:
			c.A %= uint8(game.NumDifficulties)
		case netplay.OpAbility:
			c.A %= game.NumAbilities
			p.Ult = 1
		case netplay.OpFixAll:
			// Something knocked down first, most of the time, so there is a ghost to put back
			// in the wave, a creep perhaps on its ground.
			if si := r.IntN(len(w.Structs)); r.IntN(4) > 0 && si != w.Core && w.Structs[si].Alive {
				w.Structs[si].HP = 0
				if err := s.Step(); err != nil {
					t.Fatalf("seed %d: knocking down %d: %v", seed, si, err)
				}
			}
		}
		waited := w.FixWait() > 0
		err := s.Do(pl, c)
		if c.Op == netplay.OpFixAll {
			switch {
			case err == nil:
				fixes++
			case waited:
				waits++
			}
		}
		if err := s.W.Check(); err != nil {
			t.Fatalf("seed %d: after %+v between ticks: %v", seed, c, err)
		}
		for k := r.IntN(4); k > 0; k-- {
			if err := s.Step(); err != nil {
				t.Fatalf("seed %d: after %+v: %v", seed, c, err)
			}
		}
	}
}
