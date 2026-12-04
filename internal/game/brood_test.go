package game

import "testing"

// openRow finds open ground far from the base with a clear run of n tiles east of it.
func openRow(w *World, n int) (float32, float32) {
	for ty := 4; ty < w.H-4; ty += 3 {
		for tx := 4; tx < w.W-n-4; tx++ {
			if abs(tx-int(w.CoreX)) > 40 && w.clearShot(float32(tx)+.5, float32(ty)+.5, float32(tx+n)+.5, float32(ty)+.5) &&
				!w.At(tx, ty).Solid() && !w.At(tx+n, ty).Solid() {
				return float32(tx) + .5, float32(ty) + .5
			}
		}
	}
	return 0, 0
}

// stoodOut sets up a bare world mid-wave with no creep due, and a survivor "ana" who neither
// shoots nor dies; it finds open ground with a clear run of n tiles east of x, y for the test
// to stage on.
func stoodOut(t *testing.T, n int) (w *World, p *Player, x, y float32) {
	t.Helper()
	w = newBare(4)
	w.Phase = PhaseWave
	w.Queue = []Spawn{{At: 1e9}}
	p = mustJoin(t, w, "ana")
	p.MaxHP, p.HP = 1e4, 1e4
	p.Weapons[p.Cur].Ammo, p.Weapons[p.Cur].Reload = 0, 1e9
	if x, y = openRow(w, n); x == 0 {
		t.Fatal("no open ground")
	}
	return w, p, x, y
}

func TestTheBroodmotherLobsBileThatBurnsAndHatches(t *testing.T) {
	w, p, x, y := stoodOut(t, 10)
	if !w.SpawnCreep(CMother, x, y) {
		t.Fatal("no broodmother")
	}
	sx, sy := x+10, y
	lobbed, acid := false, false
	swarm := 0
	for i := 0; i < TickRate*5; i++ {
		p.X, p.Y = sx, sy
		w.Step()
		for _, e := range w.Effects {
			lobbed = lobbed || e.Kind == EffBile && e.X == sx && e.Y == sy
			acid = acid || e.Kind == EffAcid
		}
		n := 0
		for j := range w.Creeps {
			if w.Creeps[j].Kind == CSwarmer {
				n++
			}
		}
		swarm = max(swarm, n)
	}
	if !lobbed || !acid || swarm < bileHatch || p.HP > p.MaxHP-bileHurt*.5 {
		t.Fatalf("lobbed %v, acid %v, %d swarmers, hp lost %.0f", lobbed, acid, swarm, p.MaxHP-p.HP)
	}
	// A survivor who keeps moving is clear of it.
	w.Effects = w.Effects[:0]
	w.Effects = append(w.Effects, Effect{Kind: EffBile, X: sx, Y: sy, R: bileR, Left: Dt, Total: 1, Damage: bileHurt, Owner: -1})
	p.X, p.HP = sx+bileR+1, p.MaxHP
	w.stepEffects()
	if p.HP != p.MaxHP {
		t.Fatal("hurt outside the splash")
	}
}

// A broodmother guarding a site (an outpost's warlord) lobs sacs whose swarmers keep to her
// site as her brood does: they are not creeps of the wave, walking to the generator.
func TestAGuardMothersSacsHatchGuards(t *testing.T) {
	w, p, x, y := stoodOut(t, 10)
	if !w.SpawnCreep(CMother, x, y) {
		t.Fatal("no broodmother")
	}
	m := &w.Creeps[0]
	m.Home, m.HX, m.HY = 3, x, y
	p.X, p.Y = x+8, y
	for i := 0; i < TickRate*3 && len(w.Effects) == 0; i++ {
		w.motherLob(m, p)
	}
	if len(w.Effects) != 1 || w.Effects[0].Kind != EffBile {
		t.Fatalf("no sac: %+v", w.Effects)
	}
	w.bileLands(&w.Effects[0])
	n := 0
	for i := range w.Creeps {
		if c := &w.Creeps[i]; c.Kind == CSwarmer {
			n++
			if c.Home != 3 || c.HX != x || c.HY != y {
				t.Fatalf("a swarmer out of her sac keeps home %d at %.1f,%.1f, not hers", c.Home, c.HX, c.HY)
			}
		}
	}
	if n != bileHatch {
		t.Fatalf("%d swarmers out of the sac", n)
	}
}

func TestTheBroodmotherSplitsOpenEachQuarter(t *testing.T) {
	w := newBare(4)
	x, y := openRow(w, 4)
	w.SpawnCreep(CMother, x, y)
	m := len(w.Creeps) - 1
	count := func() int {
		n := 0
		for j := range w.Creeps {
			if w.Creeps[j].Kind == CSwarmer {
				n++
			}
		}
		return n
	}
	w.Creeps[m].HP = w.Creeps[m].MaxHP * .8
	w.stepBrood()
	if count() != 0 {
		t.Fatal("split before a quarter was lost")
	}
	w.Creeps[m].HP = w.Creeps[m].MaxHP * .45
	w.stepBrood()
	w.stepBrood()
	if count() != 2*broodBurst {
		t.Fatalf("%d swarmers at under half her life", count())
	}
}

func TestBossWavesTakeTurns(t *testing.T) {
	w := newBare(4)
	bosses := func(wave int) (n [NumCreepKinds]int) {
		for _, s := range w.plan(wave, 1) {
			if s.Kind.Boss() {
				n[s.Kind]++
			}
		}
		return
	}
	if n := bosses(10); n[CBoss] != 1 || n[CMother]+n[CGoliath] != 0 {
		t.Fatalf("wave 10: %v", n)
	}
	if n := bosses(20); n[CBoss] != 0 || n[CMother] != 1 || n[CGoliath] != 1 {
		t.Fatalf("wave 20: %v", n)
	}
	if n := bosses(30); n[CBoss] != 1 || n[CMother] != 1 || n[CGoliath] != 1 {
		t.Fatalf("wave 30: %v", n)
	}
	if n := bosses(9); n[CBoss]+n[CMother]+n[CGoliath] != 0 {
		t.Fatal("a boss on wave 9")
	}
}
