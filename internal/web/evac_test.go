package web

import (
	"encoding/json"
	"strings"
	"testing"

	"taildefense/internal/game"
	"taildefense/internal/netplay"
)

// The page's welcome says how the evac is had: a pad game its mode and the fixed clock, a
// radio game the mast, the call deadline and the game's own flight in and wait.
func TestThePageIsToldTheEvac(t *testing.T) {
	pad := welcome(netplay.Welcome{LastWave: 20, PadX: 10, PadY: 12, Inbound: 60, Wait: 90}, point{}, "", "", false)
	if e := pad.Evac; e == nil || e.Mode != "pad" || e.Mast != nil || e.Call != 0 || e.Inbound != 60 || e.Wait != 90 {
		t.Fatalf("pad: %+v", e)
	}
	b, _ := json.Marshal(pad.Evac)
	if strings.Contains(string(b), "mast") || strings.Contains(string(b), "call") {
		t.Errorf("a pad game's evac says %s", b)
	}
	radio := welcome(netplay.Welcome{LastWave: 20, Evac: game.EvacModeRadio, PadX: 500, PadY: 80, MastX: 100.5, MastY: 60.5, Call: 161, Inbound: 72, Wait: 75},
		point{}, "", "", false)
	if e := radio.Evac; e == nil || e.Mode != "radio" || e.Mast == nil || *e.Mast != (point{100.5, 60.5}) || e.Call != 161 || e.Inbound != 72 || e.Wait != 75 || e.Pad != (point{500, 80}) {
		t.Fatalf("radio: %+v", e)
	}
	if endless := welcome(netplay.Welcome{Evac: game.EvacModeRadio}, point{}, "", "", false); endless.Evac != nil {
		t.Errorf("an endless game's evac %+v", endless.Evac)
	}
}
