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
func tauntLinesSeen(t *testing.T, s *Server, h Hello, want int) map[string]uint16 {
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
			out := map[string]uint16{}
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
	one := uint16(1<<6 | 1<<13) // a line in each byte, the last line among them
	got := tauntLinesSeen(t, s, Hello{Name: "tester", Version: "test", TauntLines: &one}, 4)
	want := map[string]uint16{"tester": one, "bot-1": BotTauntLines(0), "bot-2": BotTauntLines(1), "bot-3": BotTauntLines(2)}
	for name, w := range want {
		if got[name] != w {
			t.Errorf("%s's taunt lines on the replica: %014b, want %014b", name, got[name], w)
		}
	}
	if BotTauntLines(0) != game.DefaultTauntLines || BotTauntLines(1) != game.AllTauntLines || BotTauntLines(3) != 0 {
		t.Errorf("the bots' masks are not the default, all, one and none: %014b", botTauntLines)
	}
	if l := BotTauntLines(2); l != 1<<(game.NumTauntLines-1) {
		t.Errorf("the one-line bot's mask %014b is not the last line alone", l)
	}
	waitLeft(t, s, "tester")

	// Back without a mask: the default.
	got = tauntLinesSeen(t, s, Hello{Name: "tester", Version: "test"}, 4)
	if got["tester"] != game.DefaultTauntLines {
		t.Errorf("a hello without taunt lines: %014b, want the default %014b", got["tester"], game.DefaultTauntLines)
	}
	waitLeft(t, s, "tester")

	// Back with none on.
	none := uint16(0)
	got = tauntLinesSeen(t, s, Hello{Name: "tester", Version: "test", TauntLines: &none}, 4)
	if got["tester"] != 0 {
		t.Errorf("a hello with no taunt lines: %014b", got["tester"])
	}
	waitLeft(t, s, "tester")

	// Back with bits past the last line, such as a td from before headshot was dropped sends:
	// the host keeps only the lines.
	odd := uint16(0x8000 | 1<<14 | 1<<9)
	got = tauntLinesSeen(t, s, Hello{Name: "tester", Version: "test", TauntLines: &odd}, 4)
	if got["tester"] != 1<<9 {
		t.Errorf("a hello with bits past the lines: %016b", got["tester"])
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
	none := uint16(0)
	b, _ = json.Marshal(Hello{Name: "x", TauntLines: &none})
	var h Hello
	if err := json.Unmarshal(b, &h); err != nil || h.TauntLines == nil || *h.TauntLines != 0 {
		t.Errorf("none on did not travel: %s", b)
	}
}

// The host's TAUNT_COOLDOWN reaches the world and the welcome; none chosen is the default.
func TestTheWelcomeCarriesTheTauntCooldown(t *testing.T) {
	for _, c := range []struct{ set, want int }{{0, game.DefaultTauntCool}, {game.MinTauntCool, game.MinTauntCool}, {45, 45}} {
		s, err := Listen(ServerConfig{Addrs: []string{"127.0.0.1:0"}, Seed: 3, Version: "test", Host: "box", LocalLogin: "me", LocalName: "me", Owner: "me", TauntCool: c.set})
		if err != nil {
			t.Fatal(err)
		}
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		cl, wel, err := Dial(ctx, s.Addrs()[0], Hello{Name: "tester", Version: "test"})
		if err != nil {
			t.Fatal(err)
		}
		if wel.TauntCool != float32(c.want) || s.world.TauntCooldown() != float32(c.want) {
			t.Errorf("TauntCool %d: welcomed with %v, the world's %v, want %d", c.set, wel.TauntCool, s.world.TauntCooldown(), c.want)
		}
		cl.Close()
		cancel()
		s.Close()
	}
}
