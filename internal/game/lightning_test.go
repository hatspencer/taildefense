package game

import "testing"

// Lightning due on the tick creeps leave the map strikes the ones still about, where they are.
// The stragglers giving up and a team's shrine thinned to a lone survivor's both move creeps
// about in the slice before the strike, which read the last tick's grid: an index past the end
// brought the host down.
func TestLightningOnTheTickCreepsLeave(t *testing.T) {
	for name, leave := range map[string]func(t *testing.T) *World{
		"stragglers": func(t *testing.T) *World {
			w := newBare(4)
			w.wanderCool = 1000
			for range 3 {
				w.SpawnCreep(CWalker, w.CoreX+30, w.CoreY)
			}
			for i := range 3 { // as many, so every one of them moves in the slice
				w.SpawnCreep(CWalker, w.CoreX-40, w.CoreY+8*float32(i))
				w.Creeps[len(w.Creeps)-1].Wander = true
			}
			w.Step()
			w.Phase, w.Wave, w.stall, w.aliveLast = PhaseWave, 1, stallLimit, 3
			return w
		},
		"a team's shrine": func(t *testing.T) *World {
			w := free(New(6))
			mustJoin(t, w, "a")
			b := mustJoin(t, w, "b")
			w.Step()
			for i := range w.Creeps {
				if int(w.Creeps[i].Home) != w.shrineIdx()[0]+1 {
					w.Creeps[i].HP = 0
				}
			}
			w.wanderCool = 1000
			w.Step()
			w.Leave(b)
			return w
		},
	} {
		t.Run(name, func(t *testing.T) {
			w := leave(t)
			for i := range w.Creeps {
				w.Creeps[i].HP, w.Creeps[i].MaxHP = 1e6, 1e6 // hurt, never killed
			}
			was := len(w.Creeps)
			w.Weather, w.weatherNext, w.WeatherAmt, w.lightning = WStorm, WStorm, 1, 0
			w.Step()
			if len(w.Creeps) >= was {
				t.Fatalf("%d creeps, %d before: none left", len(w.Creeps), was)
			}
			var bolt *Blast
			for i := range w.Blasts {
				if w.Blasts[i].Kind == 8 {
					bolt = &w.Blasts[i]
				}
			}
			if bolt == nil {
				t.Fatal("no lightning")
			}
			hurt := 0
			for i := range w.Creeps {
				c := &w.Creeps[i]
				d := sqrt32((c.X-bolt.X)*(c.X-bolt.X) + (c.Y-bolt.Y)*(c.Y-bolt.Y))
				struck := c.HP < c.MaxHP
				if struck {
					hurt++
				}
				// They have walked a tick since, so not to the hair.
				if struck && d > bolt.R+.3 || !struck && d < bolt.R-.3 {
					t.Errorf("creep %d, %.1f tiles from the lightning, struck %v", c.ID, d, struck)
				}
			}
			if hurt == 0 {
				t.Error("the lightning struck nobody")
			}
			if err := w.Check(); err != nil {
				t.Error(err)
			}
		})
	}
}
