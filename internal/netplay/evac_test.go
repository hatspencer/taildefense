package netplay

import (
	"context"
	"testing"
	"time"

	"taildefense/internal/game"
)

// The host's EVAC reaches the world it deals and the welcome: a radio game's mast and its own
// clock, a pad game's the fixed one with no mast.
func TestTheWelcomeCarriesTheEvac(t *testing.T) {
	for _, mode := range []game.EvacMode{game.EvacModePad, game.EvacModeRadio} {
		s, err := Listen(ServerConfig{Addrs: []string{"127.0.0.1:0"}, Seed: 3, Version: "test", Host: "box", LocalLogin: "me", LocalName: "me", Owner: "me", LastWave: 20, Evac: mode})
		if err != nil {
			t.Fatal(err)
		}
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		c, wel, err := Dial(ctx, s.Addrs()[0], Hello{Name: "tester", Version: "test"})
		if err != nil {
			t.Fatal(err)
		}
		w := s.world
		call, inbound, wait := w.EvacClock()
		if wel.Evac != mode || w.EvacMode != mode || wel.Call != call || wel.Inbound != inbound || wel.Wait != wait || wel.PadX != w.PadX || wel.PadY != w.PadY {
			t.Errorf("%s: welcomed with %s, call %v inbound %v wait %v pad %v,%v; the world's %v %v %v %v,%v",
				mode, wel.Evac, wel.Call, wel.Inbound, wel.Wait, wel.PadX, wel.PadY, call, inbound, wait, w.PadX, w.PadY)
		}
		mi, radio := w.RadioMast()
		switch {
		case radio != (mode == game.EvacModeRadio):
			t.Errorf("%s: radio evac %v", mode, radio)
		case radio && (wel.MastX != w.Sites[mi].SX || wel.MastY != w.Sites[mi].SY):
			t.Errorf("radio: the mast at %v,%v, welcomed with %v,%v", w.Sites[mi].SX, w.Sites[mi].SY, wel.MastX, wel.MastY)
		case !radio && (wel.MastX != 0 || wel.MastY != 0 || wel.Call != 0):
			t.Errorf("pad: a mast at %v,%v, call %v", wel.MastX, wel.MastY, wel.Call)
		}
		c.Close()
		cancel()
		s.Close()
	}
}
