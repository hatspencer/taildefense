package scene

import (
	"math"
	"strconv"
	"sync"

	"taildefense/internal/ui"
)

// rgb is a colour as three channels in [0, 255], kept as floats so light and blending can be
// added up before anything is rounded.
type rgb struct{ r, g, b float64 }

func hexRGB(s string) rgb {
	if len(s) != 7 || s[0] != '#' {
		return rgb{}
	}
	v, err := strconv.ParseUint(s[1:], 16, 32)
	if err != nil {
		return rgb{}
	}
	return rgb{float64(v >> 16 & 0xff), float64(v >> 8 & 0xff), float64(v & 0xff)}
}

// mix blends c toward o, f 0 giving c and 1 giving o, in sRGB like ui.Mix.
func (c rgb) mix(o rgb, f float64) rgb {
	return rgb{c.r + (o.r-c.r)*f, c.g + (o.g-c.g)*f, c.b + (o.b-c.b)*f}
}

func (c rgb) add(o rgb, k float64) rgb { return rgb{c.r + o.r*k, c.g + o.g*k, c.b + o.b*k} }

func (c rgb) scale(k float64) rgb { return rgb{c.r * k, c.g * k, c.b * k} }

// luminance is the relative luminance of WCAG, for telling a dark terminal from a light one.
func (c rgb) luminance() float64 {
	ch := func(v float64) float64 {
		v = math.Max(0, math.Min(255, v)) / 255
		if v <= 0.03928 {
			return v / 12.92
		}
		return math.Pow((v+0.055)/1.055, 2.4)
	}
	return 0.2126*ch(c.r) + 0.7152*ch(c.g) + 0.0722*ch(c.b)
}

// pack rounds c to a step of four per channel and packs it, so a frame's colours fall on a
// grid the style cache can hold.
func (c rgb) pack() uint32 {
	q := func(v float64) uint32 {
		n := int(v/4+0.5) * 4
		return uint32(max(0, min(255, n)))
	}
	return q(c.r)<<16 | q(c.g)<<8 | q(c.b)
}

// bayer is the 4 by 4 ordered dither, in sixteenths.
var bayer = [4][4]float64{{0, 8, 2, 10}, {12, 4, 14, 6}, {3, 11, 1, 9}, {15, 7, 13, 5}}

// packAt is pack with an ordered dither by the pixel's place, so a soft gradient over the
// dark (a glow, a pool of light, a fade to the edge) breaks into a few scattered pixels at
// each step of four rather than a line.
func (c rgb) packAt(x, y int) uint32 {
	d := (bayer[y&3][x&3]/16 - 0.5) * 4
	return rgb{c.r + d, c.g + d, c.b + d}.pack()
}

func hexOf(p uint32) string {
	const digits = "0123456789abcdef"
	b := []byte("#000000")
	for i := 0; i < 6; i++ {
		b[6-i] = digits[p>>(4*i)&0xf]
	}
	return string(b)
}

// mul is c lit by a light of colour l, each channel of l in [0, 1].
func (c rgb) mul(l rgb) rgb { return rgb{c.r * l.r, c.g * l.g, c.b * l.b} }

// ink is the scene's palette. The picture is the game's (docs/art-direction.md): olive ground,
// worn brick and sandbags, gunmetal, the dead grey-green in torn shirts, warm light. Those
// colours are fixed and only tinted a little toward the theme's accent, so the picture sits
// in every theme; the night is not in the palette but in compose (canvas.go), which lights
// every material by the moon, the lamp and the flashes.
//
// Use these names in an actor rather than a colour of your own: a material is painted in its
// day colour (c.paint) and the night darkens it; a light source is a glow in lamp, flash or
// hot.
type ink struct {
	dark bool
	// blend is a light background whose colour is known (the theme sets it): there a fade
	// goes into it by colour, smoothly. Elsewhere a fade thins out by an ordered dither,
	// which on paper reads as a band of dark dots wherever the land steps into it.
	blend bool
	// bg is what everything fades to: the dark on the right, the menu on the left. text and
	// dim are the theme's.
	bg, text, dim rgb
	// accent is the theme's: kept for small touches (the antenna's blink). hot is a flash's
	// core, warm a flare's light and the lamp's, red the blood.
	accent, hot, warm, red rgb

	// The night: moonL is what moonlight multiplies a material by, shade what an unlit
	// material sinks to (the background on a dark terminal, a dusk on a light one).
	moonL, shade rgb
	// void is what the picture fades into at its edges: the background, or where that is
	// only a guess, a dark one.
	void rgb

	// The wall: brick and the top course in the moon.
	brick, brickLit rgb
	// The ground: olive in patches, lit and dark, bare dirt, grass, stones.
	ground, groundLt, groundDk  rgb
	dirt, grass, grassLt, stone rgb
	// Sandbags, gunmetal and its lit edge, the ammo box, brass.
	sand, sandDk     rgb
	metal, metalLit  rgb
	ammo, ammoLt     rgb
	rust             rgb
	brass            rgb
	skin, cloth, leg rgb
	// The dead: hair, shirts by variant (dirty white, teal, denim, brown), dried blood, the
	// brute's hi-vis vest, its pale bands and the hard hat.
	hair             rgb
	shirts           [4]rgb
	bloodDk          rgb
	hivis, band, hat rgb
	// Light: the tracer's head and tail, the muzzle flash, the lamp's bulb and its light.
	tracer, tail, flash rgb
	lamp, lampLight     rgb
	// The sky: the far treeline, the glow on the horizon, stars, the moon, weather fog.
	tree, horizon rgb
	star, moon    rgb
	fog           rgb
}

// tintRGB moves a colour a little toward the theme's accent at the same brightness.
func (k *ink) tintRGB(c rgb, f float64) rgb {
	a := k.accent
	sa := (a.r + a.g + a.b) / 3
	sc := (c.r + c.g + c.b) / 3
	if sa > 1 {
		a = a.scale(sc / sa)
	}
	return c.mix(a, f)
}

// tint moves a palette colour a little toward the theme's accent at the same brightness.
func (k *ink) tint(hex string, f float64) rgb { return k.tintRGB(hexRGB(hex), f) }

// guessedDark and guessedLight are what ui.Background gives for a dark or a light terminal
// whose colour it does not know.
const (
	guessedDark  = "#1e1e1e"
	guessedLight = "#f5f5f5"
)

func newInk() *ink {
	k := &ink{
		bg:     hexRGB(ui.Background()),
		text:   hexRGB(ui.Hex(ui.ColorText)),
		dim:    hexRGB(ui.Hex(ui.ColorGray)),
		accent: hexRGB(ui.Hex(ui.ColorAccent)),
	}
	k.dark = k.bg.luminance() < 0.25
	t := func(hex string) rgb { return k.tint(hex, 0.1) }

	k.brick, k.brickLit = t("#6e5440"), t("#8c7058")
	k.ground, k.groundLt, k.groundDk = t("#5e512a"), t("#6e6232"), t("#3f3721")
	k.dirt, k.stone = t("#6b5638"), t("#7c7258")
	k.grass, k.grassLt = t("#5b6a32"), t("#7d8f3e")
	k.sand, k.sandDk = t("#b8a274"), t("#7a6844")
	k.metal, k.metalLit = t("#58606a"), t("#a4aeb6")
	k.ammo, k.ammoLt = t("#4f5a2c"), t("#6f7d3c")
	k.rust = t("#6a3a24")
	k.brass = hexRGB("#d8a84a")
	k.skin = t("#bcc4a0")
	k.hair = t("#2b261c")
	k.shirts = [4]rgb{t("#857c62"), t("#2f6656"), t("#3a4862"), t("#7a4a2c")}
	k.cloth = k.shirts[0]
	k.leg = t("#25271f")
	k.red, k.bloodDk = hexRGB("#8c2a1a"), hexRGB("#4a1c12")
	k.hivis, k.band, k.hat = hexRGB("#d0642a"), t("#c8c2a0"), hexRGB("#d8a82a")
	k.hot, k.flash = hexRGB("#fff4cc"), hexRGB("#ffae42")
	k.tracer, k.tail = hexRGB("#ffe08a"), hexRGB("#e8782a")
	k.lamp, k.lampLight = hexRGB("#ffe6b0"), hexRGB("#ffd49a")
	k.warm = hexRGB("#ffcf86")
	k.moon = hexRGB("#e8e4d0")
	k.star = hexRGB("#cfd6e0")

	if k.dark {
		k.moonL = rgb{0.6, 0.63, 0.7}
		k.shade = k.bg
		if ui.Background() == guessedDark {
			// A theme that follows the terminal does not know its background, only that it
			// is dark: the night sinks toward the dark end of what terminals use, so a land
			// fading out is never lighter than the terminal around it.
			k.shade = hexRGB("#121418")
		}
		k.void = k.shade
		k.tree = k.tint("#1a2428", 0.08)
		k.horizon = k.tint("#2c3c4c", 0.15)
		k.fog = k.dim.mix(hexRGB("#8a9488"), 0.5)
	} else {
		// On a light terminal the night is a dusk: the land is still in colour, a warm sky
		// over it, and what is far off goes into the paper rather than into a black hole.
		k.void = k.bg
		k.blend = ui.Background() != guessedLight
		k.moonL = rgb{0.78, 0.72, 0.78}
		k.shade = k.tint("#5e5466", 0.1)
		k.tree = k.tint("#8c8296", 0.08)
		k.horizon = hexRGB("#f0b88a")
		k.fog = k.bg.mix(hexRGB("#cfc4dc"), 0.7)
		k.moon = hexRGB("#f2d6b8")
		k.star = k.bg
		// Light on paper must not be paper: the hot colours go a stop deeper.
		k.hot, k.tracer, k.lamp = hexRGB("#ffd36a"), hexRGB("#f0a020"), hexRGB("#ffcf6a")
	}
	return k
}

// inkCache holds the palette and the escapes built for it. It is rebuilt when the theme,
// the background or the colour profile changes, which a running launcher can do. Render holds
// its lock for the whole frame.
var inkCache struct {
	sync.Mutex
	key string
	ink *ink
	sgr map[uint64][2]string
}

// inkLocked is the palette for the theme in force and its escapes; inkCache must be held.
func inkLocked() (*ink, map[uint64][2]string) {
	key := ui.Background() + ui.Hex(ui.ColorAccent) + ui.Hex(ui.ColorText) + ui.Hex(ui.ColorGray) +
		ui.Profile().String() + strconv.FormatBool(ui.ColorEnabled())
	if inkCache.key != key || inkCache.ink == nil {
		inkCache.key = key
		inkCache.ink = newInk()
		inkCache.sgr = map[uint64][2]string{}
	}
	return inkCache.ink, inkCache.sgr
}
