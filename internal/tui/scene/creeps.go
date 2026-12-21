package scene

import (
	"math"
	"strings"
)

// The dead, as pixel sprites facing left, toward the wall. Each row is a line of pixels from
// the top; the letters are roles, coloured by the ink (roleColor in view.go):
//
//	h head, r hair, s skin (arms, hands), c shirt, b blood, d trousers and feet,
//	v hi-vis vest, w its pale band, y hard hat, u sleeves under the vest
//
// A kind reads by its posture, as in the game (docs/artdirection.png): the walker stoops
// with both arms reaching, the runner is bent far forward with its head low, the brute is a
// head taller and wide, in a hi-vis vest and a yellow hard hat.

type kind uint8

const (
	walker kind = iota
	runner
	brute
)

var sprites = [3][][]string{
	walker: {
		{
			".hhr..",
			".hh...",
			"ssccc.",
			"..ccb.",
			"..ccc.",
			"..dd..",
			".d..d.",
			".d..d.",
			"d....d",
		},
		{
			".hhr..",
			".hh...",
			".sccc.",
			"s.cbc.",
			"..ccc.",
			"..dd..",
			"..dd..",
			"..dd..",
			"..dd..",
		},
		{
			".hhr..",
			".hh...",
			"ssccc.",
			"..ccb.",
			"..ccc.",
			"..dd..",
			"...dd.",
			"..d.d.",
			"..d..d",
		},
	},
	runner: {
		{
			"....c..",
			"..cccc.",
			"hhccbdd",
			"h.s.dd.",
			"...d..d",
			"..d...d",
		},
		{
			"....c..",
			"..cccc.",
			"hhccbdd",
			"hs..dd.",
			"....dd.",
			"....d.d",
		},
		{
			"....c..",
			"..cccc.",
			"hhccbdd",
			"h..sdd.",
			"...d.d.",
			"..d...d",
		},
	},
	brute: {
		{
			"..yyy...",
			".yyyyy..",
			".hhhh...",
			"uuvvvvu.",
			"s.wwwwu.",
			"..vvvbs.",
			"..vvvv..",
			"..dddd..",
			"..dd.dd.",
			".dd...dd",
		},
		{
			"..yyy...",
			".yyyyy..",
			".hhhh...",
			".uvvvvu.",
			"suwwwwu.",
			"s.vvvbs.",
			"..vvvv..",
			"..dddd..",
			"...ddd..",
			"...dd.d.",
		},
		{
			"..yyy...",
			".yyyyy..",
			".hhhh...",
			"uuvvvvu.",
			"s.wwwwu.",
			"..vvvbs.",
			"..vvvv..",
			"..dddd..",
			"..dd.dd.",
			"..dd..dd",
		},
	},
}

// The clawing frames: at the wall the arms go up the face and drag down.
var claws = [3][][]string{
	walker: {
		{
			"s.....",
			"shhr..",
			".hh...",
			"..ccc.",
			"..ccb.",
			"..ccc.",
			"..dd..",
			"..dd..",
			".d..d.",
		},
		{
			"......",
			".hhr..",
			"shh...",
			"s.ccc.",
			"..ccb.",
			"..ccc.",
			"..dd..",
			"..dd..",
			".d..d.",
		},
	},
	runner: {
		{
			"s......",
			"shr....",
			".hcc...",
			"..ccb..",
			"...cd..",
			"...dd..",
			"..d..d.",
		},
		{
			".......",
			".hr....",
			"shcc...",
			"s.ccb..",
			"...cd..",
			"...dd..",
			"..d..d.",
		},
	},
	brute: {
		{
			"s.yyy...",
			"syyyyy..",
			".hhhh...",
			".uvvvvu.",
			"..wwwwus",
			"..vvvbu.",
			"..vvvv..",
			"..dddd..",
			"..dd.dd.",
			".dd...dd",
		},
		{
			"..yyy...",
			".yyyyy..",
			"shhhh...",
			"suvvvvu.",
			"..wwwwu.",
			"..vvvbs.",
			"..vvvv..",
			"..dddd..",
			"..dd.dd.",
			".dd...dd",
		},
	},
}

func (k kind) frames() [][]string { return sprites[k] }

func (k kind) width() int  { return len(sprites[k][0][0]) }
func (k kind) height() int { return len(sprites[k][0]) }

// aimX is the creep's middle in pixels from its front; aimE the height a round is aimed at,
// its chest.
func (k kind) aimX() float64 { return float64(k.width()) / 2 }
func (k kind) aimE() float64 { return float64(k.height()) * 0.62 }

// speed is field per second: a crossing takes a walker about twenty seconds.
func (k kind) speed() float64 {
	switch k {
	case runner:
		return 0.11
	case brute:
		return 0.032
	}
	return 0.05
}

func (k kind) hp() int {
	switch k {
	case runner:
		return 2
	case brute:
		return 8
	}
	return 3
}

// fps is how fast the legs go.
func (k kind) fps() float64 {
	switch k {
	case runner:
		return 9
	case brute:
		return 3.2
	}
	return 4.2
}

const (
	roleHead = iota
	roleSkin
	roleCloth
	roleDark
	roleEye
	roleGround
	roleBrick
	roleHair
	roleBlood
	roleVest
	roleBand
	roleHat
	roleShirt2
)

func roleOf(ch rune) uint8 {
	switch ch {
	case 'h':
		return roleHead
	case 's':
		return roleSkin
	case 'c':
		return roleCloth
	case 'e':
		return roleEye
	case 'r':
		return roleHair
	case 'b':
		return roleBlood
	case 'v':
		return roleVest
	case 'w':
		return roleBand
	case 'y':
		return roleHat
	case 'u':
		return roleShirt2
	}
	return roleDark
}

// creep is one of the dead on the field.
type creep struct {
	id      int
	kind    kind
	variant uint8
	hp      int
	// d is where its front is; slot how far back from the wall it stops, so a crowd at the
	// wall does not stand in one pixel.
	d, slot float64
	phase   float64
	hitT    float64
	knock   float64
	dieT    float64
	clawing bool
}

// frame is the walk frame at time t: a four-beat cycle over three drawings.
func (c *creep) frame(t float64) int {
	n := int(t*c.kind.fps() + c.phase*4)
	return [4]int{0, 1, 2, 1}[n%4]
}

func (c *creep) sprite(t float64) []string {
	if c.clawing {
		n := int(t*2.6+c.phase*2) % 2
		return claws[c.kind][n]
	}
	return sprites[c.kind][c.frame(t)]
}

// drawSprite lays a sprite standing on the ground at d.
func drawSprite(c *canvas, v *view, spr []string, d float64, variant uint8, a float64, hit bool) {
	k := c.k
	x0, _ := v.at(d, 0, 0)
	left := int(math.Floor(x0 + 0.5))
	bottom := v.ground - 1
	for y, row := range spr {
		py := bottom - (len(spr) - 1 - y)
		for x, ch := range row {
			if ch == '.' {
				continue
			}
			col := roleColor(k, roleOf(ch), variant)
			if hit {
				col = col.mix(k.flash, 0.45)
			}
			c.paint(left+x, py, col, a)
		}
	}
	// Out past the pool the moon catches the dead from above and to the right: one lighter
	// pixel on the crown of the head and one on the shoulder, so they read as shapes in the
	// dark.
	if k.dark && !hit {
		w := float64(len(spr[0]))
		rim := smooth(v.poolR, v.poolR+5, math.Abs(x0+w/2-v.poolX))
		if rim > 0 {
			top := v.ground - 1 - (len(spr) - 1)
			for _, row := range []int{0, min(3, len(spr)-1)} {
				if x := strings.LastIndexFunc(spr[row], func(r rune) bool { return r != '.' }); x >= 0 {
					c.glow(left+x, top+row, k.moon, 0.32*rim*a)
				}
			}
		}
	}
}

// drawBodies lays the dead that went down. For bodyDrop the last frame buckles at the knees
// and tips over; then the body lies along the ground, head away from the wall, a dark pool
// spreading under it; after bodyLie it fades and leaves the smear, which fades by bodyGone.
func drawBodies(c *canvas, v *view, w *world) {
	k := c.k
	for _, b := range w.bodies {
		age := w.t - b.t0
		x0, _ := v.at(b.d, 0, 0)
		left := int(math.Floor(x0 + 0.5))
		h := len(b.spr)
		length := max(4, h*3/4)
		// The smear: dried blood on the ground row under where it lies, spreading out.
		smear := clamp01((age-bodyDrop)/0.8) * (1 - smooth(bodyLie, bodyGone, age))
		if smear > 0 {
			for i := -1; i <= length; i++ {
				hh := hash01(uint64(i+17)*31+uint64(b.t0*32), w.seed+61)
				if hh < 0.25 {
					continue
				}
				a := smear * (0.55 + 0.45*hh)
				c.paint(left+i, v.ground, k.bloodDk, a)
				if hh > 0.8 {
					c.paint(left+i, v.ground+1, k.bloodDk, a*0.6)
				}
			}
		}
		if age < bodyDrop {
			// Buckling: the frame sinks and leans back as it goes down.
			u := age / bodyDrop
			u = u * u
			bottom := v.ground - 1
			for y, row := range b.spr {
				up := float64(h-1-y) * (1 - 0.65*u)
				py := bottom - int(math.Round(up))
				lean := int(math.Round(u * 2.5 * float64(h-1-y) / float64(h)))
				for x, ch := range row {
					if ch == '.' {
						continue
					}
					c.paint(left+x+lean, py, roleColor(k, roleOf(ch), b.variant), 1)
				}
			}
			continue
		}
		fade := 1 - smooth(bodyLie, bodyLie+1.4, age)
		if fade <= 0 {
			continue
		}
		// Lying: legs toward the wall, then the shirt, then the head; a second row for the
		// shoulders. A brute keeps its hat beside it.
		legs := length * 2 / 5
		head := 2
		top := uint8(roleCloth)
		if b.kind == brute {
			top = roleVest
		}
		for i := 0; i < length; i++ {
			j := i
			if b.flip {
				j = length - 1 - i
			}
			role := uint8(roleDark)
			switch {
			case j >= length-head:
				role = roleHead
			case j >= legs:
				role = top
				if j == legs+1 {
					role = roleBlood
				}
			}
			c.paint(left+1+i, v.ground-1, roleColor(k, role, b.variant).mix(k.groundDk, 0.2), fade)
			if j >= legs && j < length-1 && j%2 == 0 {
				c.paint(left+1+i, v.ground-2, roleColor(k, top, b.variant).mix(k.groundDk, 0.35), fade)
			}
		}
		if b.kind == brute {
			hx := left + length + 2
			if b.flip {
				hx = left - 1
			}
			c.paint(hx, v.ground-1, k.hat, fade)
		}
	}
}
