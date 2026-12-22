package game

import (
	"bytes"
	"encoding/json"
	"errors"
	"io/fs"
	"math"
	"os"
	"testing"
)

// The page draws a carpet bombing run's line before it is cast, from its own port of where the
// host puts the blasts (web/src/carpetline.ts). This test casts runs with the host's own code
// and holds web/test/carpet-fixture.json to them, which `npm run check` replays through the
// port (web/test/carpet.mts). ./build.sh golden rewrites the fixture
// (or delete it and run this test), and the port must follow.

const carpetFixture = "../../web/test/carpet-fixture.json"

type carpetCase struct {
	X   float32      `json:"x"`
	Y   float32      `json:"y"`
	Aim float32      `json:"aim"`
	TX  float32      `json:"tx"`
	TY  float32      `json:"ty"`
	Out [][2]float32 `json:"out"`
}

func TestThePageDrawsTheGoldenCarpetLines(t *testing.T) {
	w := New(5)
	w.PhaseLeft = 1e6
	p := mustJoin(t, w, "ana")
	W, H := float32(w.W), float32(w.H)
	var cases []carpetCase
	for _, c := range []carpetCase{
		{X: 100.5, Y: 100.25, TX: 112.5, TY: 116.25},
		{X: 100.5, Y: 100.25, TX: 80, TY: 95},
		{X: 100.5, Y: 100.25, TX: 220, TY: 30},               // past its range
		{X: 100.5, Y: 100.25, TX: 100.5, TY: 100.25, Aim: 2}, // underfoot: along the aim
		{X: 100.5, Y: 100.25, TX: 100.6, TY: 100.35, Aim: 4},
		{X: 100.5, Y: 100.25, TX: 100.5, TY: 100.75, Aim: 4}, // just far enough for a way
		{X: 20, Y: 60, TX: 6, TY: 61},                        // off the map's west
		{X: 12, Y: 9, TX: 4, TY: 3},                          // off its corner
		{X: W - 20, Y: H - 18, TX: W - 2, TY: H - 1},
	} {
		w.Effects, p.X, p.Y, p.Aim = nil, c.X, c.Y, c.Aim
		p.Abil[AbAirstrike] = AbilityState{Lv: carpetLv}
		if err := w.Cast(p, AbAirstrike, c.TX, c.TY); err != nil {
			t.Fatal(err)
		}
		for _, e := range w.Effects {
			c.Out = append(c.Out, [2]float32{e.X, e.Y})
		}
		cases = append(cases, c)
	}
	lv, n, length, near := CarpetInfo()
	got, err := json.Marshal(map[string]any{"level": lv, "blasts": n, "length": length, "near": near,
		"range": Abilities[AbAirstrike].Range, "w": w.W, "h": w.H, "cases": cases})
	if err != nil {
		t.Fatal(err)
	}
	got = append(got, '\n')
	want, err := os.ReadFile(carpetFixture)
	if os.Getenv("TD_GOLDEN") == "update" || errors.Is(err, fs.ErrNotExist) {
		if err := os.WriteFile(carpetFixture, got, 0o644); err != nil {
			t.Fatal(err)
		}
		return
	}
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Equal(got, want) {
		return
	}
	// Another machine may round a last bit apart (predict.mts): the lines are what must match.
	var f struct{ Cases []carpetCase }
	if err := json.Unmarshal(want, &f); err != nil || len(f.Cases) != len(cases) {
		t.Fatalf("%s: %v, %d cases for %d: rewrite it with ./build.sh golden", carpetFixture, err, len(f.Cases), len(cases))
	}
	for i, c := range cases {
		if len(c.Out) != len(f.Cases[i].Out) {
			t.Fatalf("case %d: %v, the fixture has %v", i, c.Out, f.Cases[i].Out)
		}
		for k := range c.Out {
			for a := range 2 {
				if math.Abs(float64(c.Out[k][a]-f.Cases[i].Out[k][a])) > 1e-3 {
					t.Fatalf("case %d: %v, the fixture has %v: ./build.sh golden rewrites it, and web/src/carpetline.ts must follow", i, c.Out, f.Cases[i].Out)
				}
			}
		}
	}
}
