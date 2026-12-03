package game

import (
	"fmt"
	"strings"
	"testing"
)

// login is the i-th test login, and its name.
func login(i int) (string, string) {
	n := fmt.Sprintf("p%d", i)
	return n, n + "@example"
}

// A long-running host never fills for good: eight logins come and go, and a ninth still gets
// in, into the slot of the one gone longest.
func TestNewcomerTakesTheSlotOfOneGoneLongest(t *testing.T) {
	w := NewGame(3, DiffNormal)
	var ps []*Player
	for i := range MaxPlayers {
		p, err := w.Join(login(i))
		if err != nil {
			t.Fatal(err)
		}
		ps = append(ps, p)
	}
	if _, err := w.Join(login(MaxPlayers)); err == nil || !strings.Contains(err.Error(), "full") {
		t.Fatalf("a ninth with eight here: %v", err)
	}
	// They leave in the order 5, 2, 6: 5 has been gone longest.
	for _, i := range []int{5, 2, 6} {
		w.Leave(ps[i])
		w.Step()
	}
	w.Players[5].Gold = 999
	built := w.Players[5].ID
	si := -1
	for i, s := range w.Structs {
		if s.Alive && s.Kind != SCore {
			w.Structs[i].Owner = int8(built)
			si = i
			break
		}
	}
	name, lg := login(MaxPlayers)
	p, err := w.Join(name, lg)
	if err != nil {
		t.Fatalf("a ninth after three left: %v", err)
	}
	if p.ID != 5 || w.Players[5] != p || len(w.Players) != MaxPlayers {
		t.Fatalf("took slot %d of %d, not 5", p.ID, len(w.Players))
	}
	if p.Name != name || p.Login != lg || !p.Connected || p.Gold != w.diff().Start || p.Kills != 0 || !p.Weapons[p.Cur].Owned {
		t.Fatalf("not a fresh survivor: %+v", p)
	}
	if w.Structs[si].Owner != int8(p.ID) {
		t.Fatal("what the old player built is gone from the slot")
	}
	if !strings.Contains(notes(w), name+" joined as") {
		t.Fatalf("no news of the join: %q", notes(w))
	}
	// The next takes 2's, then 6's; then the game is full again.
	for _, want := range []uint8{2, 6} {
		p, err := w.Join(login(MaxPlayers + 1 + int(want)))
		if err != nil || p.ID != want {
			t.Fatalf("want slot %d, got %v, %v", want, p, err)
		}
	}
	if _, err := w.Join(login(99)); err == nil {
		t.Fatal("a newcomer took a connected player's slot")
	}
	// The player who had slot 5 comes back as a newcomer to a full game.
	if _, err := w.Join(login(5)); err == nil {
		t.Fatal("a returning player took a connected player's slot")
	}
	if err := w.Check(); err != nil {
		t.Fatal(err)
	}
}

// A slot is taken only once the game is full: a free one goes first, and a returning player
// whose slot was kept gets everything back.
func TestReturningPlayerKeepsTheirSlot(t *testing.T) {
	w := NewGame(3, DiffNormal)
	a, _ := w.Join(login(0))
	b, _ := w.Join(login(1))
	w.Leave(a)
	a.Gold = 777
	c, err := w.Join(login(2))
	if err != nil || c.ID != 2 {
		t.Fatalf("a newcomer with free slots: %v, %v", c, err)
	}
	back, err := w.Join(login(0))
	if err != nil || back != a || back.Gold != 777 || !back.Connected {
		t.Fatalf("not their survivor back: %+v, %v", back, err)
	}
	_ = b
}

// A restart keeps only who is here, numbered from 0 in the order they were.
func TestRestartDropsWhoLeft(t *testing.T) {
	w := NewGame(3, DiffNormal)
	var ps []*Player
	for i := range MaxPlayers {
		p, _ := w.Join(login(i))
		ps = append(ps, p)
	}
	w.Leave(ps[1])
	w.Leave(ps[4])
	nw := w.Restart(w.Seed)
	if len(nw.Players) != MaxPlayers-2 {
		t.Fatalf("%d players after the restart", len(nw.Players))
	}
	j := 0
	for i, p := range ps {
		if i == 1 || i == 4 {
			continue
		}
		np := nw.Players[j]
		if np.ID != uint8(j) || np.Login != p.Login || np.Look != p.Look || !np.Connected {
			t.Fatalf("slot %d: %+v, want %s", j, np, p.Login)
		}
		j++
	}
	if _, err := nw.Join(login(1)); err != nil {
		t.Fatalf("one who left before the restart: %v", err)
	}
	if _, err := nw.Join(login(20)); err != nil {
		t.Fatalf("a newcomer after the restart: %v", err)
	}
	if err := nw.Check(); err != nil {
		t.Fatal(err)
	}
}

func notes(w *World) string {
	var b strings.Builder
	for _, n := range w.Notes {
		b.WriteString(n.Text + "\n")
	}
	return b.String()
}
