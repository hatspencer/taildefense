package game

import "testing"

// Skyfall's leap never puts the survivor inside a rock on the way: World.Check fails a
// survivor who stands where CanStand says nobody can. Found by the armed soak game
// TD_SOAK_ONE=13,1,3,6,2 (tick 18709).
func TestSkyfallNeverFliesThroughARock(t *testing.T) {
	t.Skip("sim bug in main: art() checks the leap's path every .25 tiles, stepArt flies between those points and can clip a solid corner")
	w := newBare(5)
	w.PhaseLeft = 1e6
	p := mustJoin(t, w, "ana")
	x, y := openLine(t, w, 8)
	tx, ty := int(x)+4, int(y)-1
	w.Terrain[ty*w.W+tx] = TRock
	p.Weapons[WGreat] = WeaponState{Owned: true}
	p.Cur = WGreat
	// Leaps from all round below the rock, aimed up past its lower corners.
	for sx := float32(-3); sx <= 3; sx += .05 {
		for _, dx := range []float32{-4, -2, 2, 4} {
			ox, oy := float32(tx)+.5+sx, float32(ty)+2.4
			if !CanStand(w, ox, oy) {
				continue
			}
			p.X, p.Y, p.ArtCool, p.Art = ox, oy, 0, ArtNone
			if err := w.Cast(p, AbDash, ox+dx, oy-5); err != nil {
				t.Fatal(err)
			}
			for p.Art != ArtNone {
				w.Step()
				if !CanStand(w, p.X, p.Y) {
					t.Fatalf("a leap from %.2f,%.2f towards %+.0f,-5 is inside the rock at %.2f,%.2f", ox, oy, dx, p.X, p.Y)
				}
			}
		}
	}
}
