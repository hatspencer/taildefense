package netplay

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"taildefense/internal/game"
)

// tauntLinesSeen joins with h and returns every survivor's taunt lines as a replica built
// from the frames reads them, once it holds want players.
func tauntLinesSeen(t *testing.T, s *Server, h Hello, want int) map[string]uint8 {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	c, wel, err := Dial(ctx, s.Addrs()[0], h)
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	r := NewReplica(wel.W, wel.H, wel.Terrain, wel.You, wel.Seed)
	deadline := time.After(8 * time.Second)
	for {
		select {
		case m := <-c.Msgs():
			if m.Err != nil {
				t.Fatal(m.Err)
			}
			if m.Type != MsgFrame {
				continue
			}
			if err := r.Apply(m.Payload); err != nil {
				t.Fatal(err)
			}
			if !r.Synced || len(r.Players) < want {
				continue
			}
			out := map[string]uint8{}
			for _, p := range r.Players {
				if p.Connected {
					out[p.Name] = p.TauntLines
				}
			}
			if len(out) == want {
				return out
			}
		case <-deadline:
			t.Fatalf("no frame with %d players: %+v", want, r.Players)
		}
	}
}

// A player's TAUNTS goes from their hello to the host's survivor and from there to every
// replica (and so every page); a hello without one, as from a td before the setting, is the
// default lines; a player back with another TAUNTS brings it; the bots join with theirs.
func TestTauntLinesTravelFromTheJoin(t *testing.T) {
	s, err := Listen(ServerConfig{Addrs: []string{"127.0.0.1:0"}, Seed: 5, Version: "test", Host: "box", LocalLogin: "me", LocalName: "me", Bots: 3})
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	one := uint8(1 << 6)
	got := tauntLinesSeen(t, s, Hello{Name: "tester", Version: "test", TauntLines: &one}, 4)
	want := map[string]uint8{"tester": one, "bot-1": BotTauntLines(0), "bot-2": BotTauntLines(1), "bot-3": BotTauntLines(2)}
	for name, w := range want {
		if got[name] != w {
			t.Errorf("%s's taunt lines on the replica: %08b, want %08b", name, got[name], w)
		}
	}
	if BotTauntLines(0) != game.DefaultTauntLines || BotTauntLines(1) != game.AllTauntLines || BotTauntLines(3) != 0 {
		t.Errorf("the bots' masks are not the default, all, one and none: %08b", botTauntLines)
	}
	waitLeft(t, s, "tester")

	// Back without a mask: the default.
	got = tauntLinesSeen(t, s, Hello{Name: "tester", Version: "test"}, 4)
	if got["tester"] != game.DefaultTauntLines {
		t.Errorf("a hello without taunt lines: %08b, want the default %08b", got["tester"], game.DefaultTauntLines)
	}
	waitLeft(t, s, "tester")

	// Back with none on.
	none := uint8(0)
	got = tauntLinesSeen(t, s, Hello{Name: "tester", Version: "test", TauntLines: &none}, 4)
	if got["tester"] != 0 {
		t.Errorf("a hello with no taunt lines: %08b", got["tester"])
	}
}

// waitLeft waits until the host has seen name's connection go.
func waitLeft(t *testing.T, s *Server, name string) {
	t.Helper()
	for range 400 {
		in := s.Info()
		gone := true
		for _, p := range in.Players {
			if p == name {
				gone = false
			}
		}
		if gone {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("%s never left", name)
}

// The hello's taunt lines are absent unless set, so an older host reads the hello as before,
// and a set one, none on included, travels.
func TestTheHelloCarriesTauntLinesOnlyWhenSet(t *testing.T) {
	b, _ := json.Marshal(Hello{Name: "x"})
	var m map[string]any
	_ = json.Unmarshal(b, &m)
	if _, ok := m["tauntLines"]; ok {
		t.Errorf("an unset mask is sent: %s", b)
	}
	none := uint8(0)
	b, _ = json.Marshal(Hello{Name: "x", TauntLines: &none})
	var h Hello
	if err := json.Unmarshal(b, &h); err != nil || h.TauntLines == nil || *h.TauntLines != 0 {
		t.Errorf("none on did not travel: %s", b)
	}
}
