package web

import (
	"encoding/json"
	"slices"
	"strings"
	"testing"

	"taildefense/internal/game"
	"taildefense/internal/netplay"
)

// Until the team has found carpet bombing, nothing the page is sent says the airstrike has a
// fourth level; once it has, the page is told once, with the level and its price, and a page
// that opens later is welcomed with it.
func TestThePageLearnsOfCarpetBombingOnceFound(t *testing.T) {
	w := game.NewGame(21, game.DiffHard)
	w.Join("ana", "ana@example")
	var e netplay.Encoder
	s, ws := slowPage(t)
	open := func(p []byte) {
		s.reset(netplay.Welcome{W: w.W, H: w.H, Terrain: w.Terrain, Seed: w.Seed, Diff: w.Diff})
		s.b.ready = false
		s.host(netplay.Msg{Type: netplay.MsgFrame, Payload: p})
	}
	// said reads the page's socket up to the next message of type t.
	said := func(typ string) []byte {
		for {
			op, p, err := ws.recv()
			if err != nil {
				t.Fatal(err)
			}
			if op != opText {
				continue
			}
			if !w.Carpet && strings.Contains(strings.ToLower(string(p)), "carpet") {
				t.Errorf("locked, the page was sent %s", p)
			}
			var m struct{ T string }
			_ = json.Unmarshal(p, &m)
			if m.T == typ {
				return p
			}
			if m.T == "abilities" {
				t.Errorf("an abilities message while waiting for %s", typ)
			}
		}
	}
	strike := func(p []byte) abilityDef {
		var m struct{ Abilities []abilityDef }
		if err := json.Unmarshal(p, &m); err != nil {
			t.Fatal(err)
		}
		return m.Abilities[game.AbAirstrike]
	}
	found := func(where string, a abilityDef) {
		t.Helper()
		if len(a.Costs) != 4 || a.Costs[3] != w.Diff.Price(8000) || len(a.Cool) != 4 || len(a.Radius) != 4 || a.Carpet == nil || a.Carpet.Level != 4 {
			t.Errorf("%s: %+v", where, a)
		}
	}

	said("welcome") // slowPage's own
	open(e.Key(w, nil))
	if a := strike(said("welcome")); len(a.Costs) != 3 || len(a.Cool) != 3 || len(a.Radius) != 3 || a.Carpet != nil {
		t.Errorf("locked: %+v", a)
	}
	s.host(netplay.Msg{Type: netplay.MsgDiff, Payload: []byte{byte(w.Diff)}})
	var d struct{ Prices pricesDef }
	if _ = json.Unmarshal(said("difficulty"), &d); len(d.Prices.Abilities[game.AbAirstrike]) != 3 {
		t.Errorf("locked, a change of difficulty prices the airstrike at %v", d.Prices.Abilities[game.AbAirstrike])
	}

	w.Carpet = true
	w.Step()
	s.host(netplay.Msg{Type: netplay.MsgFrame, Payload: e.Delta(w, nil)})
	found("found", strike(said("abilities")))
	w.Step()
	s.host(netplay.Msg{Type: netplay.MsgFrame, Payload: e.Delta(w, nil)})
	s.host(netplay.Msg{Type: netplay.MsgDiff, Payload: []byte{byte(w.Diff)}})
	_ = json.Unmarshal(said("difficulty"), &d) // no second abilities message on the way
	if !slices.Equal(d.Prices.Abilities[game.AbAirstrike], prices(w.Diff, true).Abilities[game.AbAirstrike]) || len(d.Prices.Abilities[game.AbAirstrike]) != 4 {
		t.Errorf("a change of difficulty after: %v", d.Prices.Abilities[game.AbAirstrike])
	}
	open(e.Key(w, nil))
	found("a later page", strike(said("welcome")))
}
