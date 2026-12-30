package game

import (
	"math"
	"strings"
	"testing"
)

// Every time a survivor goes down they carry one more wound, up to the difficulty's most, and
// neither a revive, a respawn nor a break gives back the health it keeps from them.
func TestGoingDownWounds(t *testing.T) {
	for _, d := range []Difficulty{DiffEasy, DiffNormal, DiffHard, DiffBrutal} {
		w := newBare(9)
		w.Diff = d
		p := mustJoin(t, w, "ana")
		for n := uint8(1); n <= 4; n++ {
			w.Toasts = nil
			w.hurtPlayer(p, 1e6, "a brute")
			want := min(n, Difficulties[d].Wounds)
			if p.Alive || p.Wounds != want {
				t.Fatalf("%v, down %d times: alive %v, %d wounds, want %d", d, n, p.Alive, p.Wounds, want)
			}
			if tt := w.Toasts[len(w.Toasts)-1]; tt.Player != p.ID || !strings.HasPrefix(tt.Text, "a brute put you down") || strings.Contains(tt.Text, "wound") != (want > 0) {
				t.Fatalf("%v: told %q", d, tt.Text)
			}
			w.respawn(p)
			p.Shield = 0
			p.heal(1e6)
			if full := p.MaxHP * (1 - woundShare*float32(want)); math.Abs(float64(p.HP-full)) > .01 {
				t.Fatalf("%v, %d wounds: %v health of %v, want %v", d, want, p.HP, p.MaxHP, full)
			}
			if err := w.Check(); err != nil {
				t.Fatal(err)
			}
		}
	}
}

// A medkit seen through treats one wound, also at all the health the wounds allow; one a hit
// cuts short treats none.
func TestAMedkitTreatsAWound(t *testing.T) {
	w := newBare(9)
	p := mustJoin(t, w, "ana")
	p.Wounds, p.Medkits = 2, 3
	p.HP = p.HPCap()
	if err := w.UseMedkit(p); err != nil {
		t.Fatal(err)
	}
	w.Step()
	w.hurtPlayer(p, 1, "")
	for i := 0; i < 4*TickRate; i++ {
		w.Step()
	}
	if p.Wounds != 2 {
		t.Fatalf("a medkit cut short left %d wounds", p.Wounds)
	}
	for want := uint8(1); ; want-- {
		if err := w.UseMedkit(p); err != nil {
			t.Fatal(err)
		}
		for i := 0; i < 4*TickRate; i++ {
			w.Step()
		}
		if p.Wounds != want {
			t.Fatalf("%d wounds, want %d", p.Wounds, want)
		}
		if want == 0 {
			break
		}
	}
	p.HP, p.Medkits = p.MaxHP, 1
	if err := w.UseMedkit(p); err == nil {
		t.Fatal("a medkit used on a whole survivor")
	}
}
