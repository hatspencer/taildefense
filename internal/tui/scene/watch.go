package scene

import "math"

// watch is the quiet night: nothing comes, the turret sweeps slowly, and a low bank of
// weather fog drifts along the ground from the dark. ModeQuiet's actor.
type watch struct{}

func (watch) idle(*world) bool { return true }

func (watch) busy(*world, float64) bool { return false }

func (watch) caption(*world) string { return "a quiet night" }

func (watch) step(w *world, on float64) {
	if on > 0.5 {
		w.tur.goal = aim{sweep: true, slow: 1.8}
	}
}

// draw lays the weather fog: two octaves of value noise drifting left, thickest on the
// ground and in the dark, thin in front of the wall.
func (watch) draw(c *canvas, v *view, w *world, on float64) {
	if on <= 0 {
		return
	}
	// A bank of weather fog rolling in takes the place of this one rather than lying on it.
	if sky := w.sky(); sky != nil && sky.wx == wxFog {
		on *= 1 - sky.wxAmount(w.t)
		if on <= 0.01 {
			return
		}
	}
	top := float64(v.ground) - math.Max(4, float64(v.h)*0.11)
	// It drifts on slow steps: a whole bank changing every frame would cost the terminal far
	// more than it shows.
	t := w.calm(2)
	for y := max(int(top), 0); y < v.h; y++ {
		// Densest on the ground line, thinning to nothing at top, and lying in streaks.
		fy := float64(y)
		hgt := 1 - smooth(float64(v.ground)+0.5, top, fy)
		if y > v.ground {
			hgt *= 0.7
		}
		for x := 0; x < v.w; x++ {
			fx := float64(x)
			n := noise(w.seed, fx*0.06+t*0.12, fy*0.9)*0.6 + noise(w.seed+7, fx*0.17+t*0.2, fy*1.3)*0.4
			a := (0.25 + 0.75*smooth(0.3, 0.75, n)) * hgt * hgt * on
			a *= 0.3 + 0.7*smooth(float64(v.wallX)-4, float64(v.w), fx)
			if a > 0.03 {
				c.fog(x, y, a*0.6)
			}
		}
	}
}

// noise is smooth value noise in [0, 1) over a lattice hashed from the seed.
func noise(seed uint64, x, y float64) float64 {
	x0, y0 := math.Floor(x), math.Floor(y)
	fx, fy := x-x0, y-y0
	fx, fy = fx*fx*(3-2*fx), fy*fy*(3-2*fy)
	at := func(i, j float64) float64 {
		return hash01(uint64(int64(i))*0x632be5ab+uint64(int64(j))*0x85297a4d, seed+11)
	}
	a := at(x0, y0) + (at(x0+1, y0)-at(x0, y0))*fx
	b := at(x0, y0+1) + (at(x0+1, y0+1)-at(x0, y0+1))*fx
	return a + (b-a)*fy
}
