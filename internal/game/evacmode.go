package game

import (
	"fmt"
	"math"
	"strings"
)

// EvacMode is how a game with a last wave is got out of, chosen by the host and kept for the
// game's length, through a restart and a change of difficulty, as Wipe is.
//
// pad, the default, is the extraction as it always was (evac.go): the last wave cleared calls
// the Huey to a helipad laid near the generator.
//
// radio makes the team call it. There is no pad by the generator: the Huey lands on the
// military base's helipad (beside the radio mast on a map without a base). Clearing the last
// wave opens the radio: someone has to get to the radio mast and throw its switch before the
// call deadline runs out, while the waves go on coming for the generator as before and the
// generator can still fall. The switch thrown calls the Huey to the base's pad, and from there
// the evac runs as it does on a pad game. The deadline run out with no call ends the game:
// the army gives up, and nobody gets out. An endless game has no evac, so the mode changes
// nothing there.
type EvacMode uint8

const (
	// EvacModePad is the default: the Huey comes to the pad by the generator on its own.
	EvacModePad EvacMode = iota
	// EvacModeRadio: the Huey comes to the military base once someone radios for it from the mast.
	EvacModeRadio
	NumEvacModes
)

// EvacModeNames are the modes as td config and --evac write them.
var EvacModeNames = [NumEvacModes]string{"pad", "radio"}

func (m EvacMode) String() string {
	if m < NumEvacModes {
		return EvacModeNames[m]
	}
	return fmt.Sprintf("evac %d", int(m))
}

// ParseEvacMode reads an evac mode by name or number; "" is pad.
func ParseEvacMode(s string) (EvacMode, error) {
	s = strings.ToLower(strings.TrimSpace(s))
	if s == "" {
		return EvacModePad, nil
	}
	for m := EvacMode(0); m < NumEvacModes; m++ {
		if s == EvacModeNames[m] || s == fmt.Sprint(int(m)) {
			return m, nil
		}
	}
	return EvacModePad, fmt.Errorf("%q is not an evac mode (pad or radio)", s)
}

// Label is the mode said in a few words where a game is described (the Slack announcement);
// "" for the default.
func (m EvacMode) Label() string {
	if m == EvacModeRadio {
		return "radio evac"
	}
	return ""
}

// The radio evac's clock, worked out once a game from the map it is dealt (timeRadio) and the
// difficulty it is dealt at, as the pad's distance is; a difficulty changed in play leaves it.
const (
	radioPace   = 6      // tiles a second: a survivor's walk with no boots and no biker's legs (Player.Speed)
	radioDetour = 1.4    // times the straight line, the walk where the paths find no way
	callSlack   = 60     // seconds the call deadline gives over the walk to the mast and the difficulty's share
	inboundWalk = 2. / 3 // of the walk from the mast to the pad, the Huey's flight in, at least evacInbound
)

// EvacTimes is the extraction's clock for one game, in seconds: the call deadline (radio only,
// 0 on a pad game), the Huey's flight in from the call to touchdown, and its wait on the pad
// at most; and, on a radio game, the walks it was worked out from: generator to mast, and mast
// to pad, at radioPace.
type EvacTimes struct {
	Call, Inbound, Wait float32
	WalkMast, WalkPad   float32
}

// RadioEvac reports whether this game's evac is called on the radio: the host's EVAC radio,
// on a map with a mast to call from.
func (w *World) RadioEvac() bool { return w.EvacMode == EvacModeRadio && w.radioMast >= 0 }

// RadioMast is the index of the radio mast's site the evac is called from, and false on a pad
// game.
func (w *World) RadioMast() (int, bool) {
	if !w.RadioEvac() || w.radioMast >= len(w.Sites) {
		return -1, false
	}
	return w.radioMast, true
}

// EvacClock is this game's evac timing: the call deadline (0 on a pad game), the Huey's flight
// in, and its wait on the pad.
func (w *World) EvacClock() (call, inbound, wait float32) {
	if w.RadioEvac() {
		return w.Times.Call, w.Times.Inbound, w.Times.Wait
	}
	return 0, evacInbound, evacWait
}

// RadioOpen reports whether the radio is open: a radio game's last wave is cleared and nobody
// has called the evac yet. Evac.Left is the call deadline's seconds left.
func (w *World) RadioOpen() bool { return w.Evac.Stage == EvacRadio }

// basePad is the middle of base b's helipad, on a tile corner.
func basePad(b *Site) (float32, float32) {
	var x, y float32
	pad := baseCells['p']
	for _, c := range pad {
		px, py := baseAt(b, c)
		x, y = x+px, y+py
	}
	return x / float32(len(pad)), y / float32(len(pad))
}

// padFromRuins puts a radio game's helipad on the military base's while the map is dealt,
// before the loot sites are laid, so what is scattered keeps off it as it keeps off a pad
// game's (lootClear, crateClear). The base's site is laid from the same ruin (baseSite), so
// the pad is the one placeRadioPad finds once it is. With no base, the pad is nowhere yet.
func (w *World) padFromRuins(ruins []ruin) {
	w.PadX, w.PadY = -100, -100
	for _, r := range ruins {
		if r.base {
			b := Site{SX: float32(r.cx) + .5, SY: float32(r.cy) + .5, Yaw: r.yaw}
			w.PadX, w.PadY = basePad(&b)
			return
		}
	}
}

// placeRadioPad settles a radio game's helipad once every site is laid: the military base's
// helipad; on a map without a base, open ground beside the mast with room for the pad, or the
// spot the mast's crate would come down on (radioDrop). On a map with no mast either there is
// nothing to call from, and the game falls back to a pad by the generator.
func (w *World) placeRadioPad(seed uint64, ruins []ruin) {
	w.radioMast = -1
	for i := range w.Sites {
		if w.Sites[i].Kind == SiteMast {
			w.radioMast = i
			break
		}
	}
	for i := range w.Sites {
		if w.Sites[i].Kind == SiteBase {
			w.PadX, w.PadY = basePad(&w.Sites[i])
			return
		}
	}
	if w.radioMast < 0 {
		w.placePad(seed, ruins)
		return
	}
	m := &w.Sites[w.radioMast]
	for r := float32(6); r <= 20; r++ {
		for k := 0; k < 24; k++ {
			a := float64(k) / 24 * 2 * math.Pi
			x := float32(math.Round(float64(m.SX) + math.Cos(a)*float64(r)))
			y := float32(math.Round(float64(m.SY) + math.Sin(a)*float64(r)))
			if w.padClear(x, y) && !padOnSite(w.Sites, x, y) && w.reachable(x, y+1.5) {
				w.PadX, w.PadY = x, y
				return
			}
		}
	}
	w.PadX, w.PadY, _ = w.radioDrop(m)
}

// padOnSite reports whether a pad with its margin at x, y would lie over a site's model.
func padOnSite(sites []Site, x, y float32) bool {
	for i := range sites {
		s := &sites[i]
		hl, _ := wreckHalf(s.Kind)
		if abs32(s.SX-x) < padHalf+1+hl+.5 && abs32(s.SY-y) < padHalf+1+hl+.5 {
			return true
		}
	}
	return false
}

// timeRadio works out a radio game's clock from the walks on its map: generator to mast and
// mast to pad, along the survivors' paths, at radioPace. The call deadline is the walk to the
// mast times the difficulty's share, and callSlack over; the Huey flies in for inboundWalk of
// the walk from the mast to the pad, never under evacInbound; it waits the difficulty's
// EvacWait.
func (w *World) timeRadio() {
	if !w.RadioEvac() {
		return
	}
	d := w.diff()
	core := &w.Structs[w.Core]
	m := &w.Sites[w.radioMast]
	mx, my := w.besideMast(m)
	t := &w.Times
	t.WalkMast = w.walkLen(core.CX(), core.CY()+float32(core.H)/2+1.5, mx, my) / radioPace
	t.WalkPad = w.walkLen(mx, my, w.PadX, w.PadY+1.5) / radioPace
	t.Call = float32(math.Round(float64(t.WalkMast*d.CallK + callSlack)))
	t.Inbound = float32(math.Round(float64(max(t.WalkPad*inboundWalk, evacInbound))))
	t.Wait = d.EvacWait
}

// besideMast is open ground at the mast's foot a survivor throws its switch from.
func (w *World) besideMast(m *Site) (float32, float32) {
	for r := float32(1.5); r <= 4; r += .5 {
		for k := 0; k < 8; k++ {
			a := math.Pi/2 + float64(k)/8*2*math.Pi
			x, y := m.SX+r*float32(math.Cos(a)), m.SY+r*float32(math.Sin(a))
			if CanStand(w, x, y) {
				return x, y
			}
		}
	}
	return m.SX, m.SY
}

// walkLen is how far a survivor walks from x0, y0 to x1, y1 along the paths, or the straight
// line times radioDetour where the paths do not get there.
func (w *World) walkLen(x0, y0, x1, y1 float32) float32 {
	pts := w.paths.find(w, x0, y0, x1, y1, nil)
	if n := len(pts); n > 0 && hypot32(pts[n-1][0]-x1, pts[n-1][1]-y1) <= 2 {
		var l float32
		px, py := x0, y0
		for _, p := range pts {
			l += hypot32(p[0]-px, p[1]-py)
			px, py = p[0], p[1]
		}
		return l
	}
	return hypot32(x1-x0, y1-y0) * radioDetour
}

// openRadio is a radio game's last wave cleared: the radio opens, the call deadline starts and
// the mast is made known, its set cooled at once if it was still cooling from a supply drop.
// The break goes on as any break does.
func (w *World) openRadio() {
	m := &w.mast
	if m.rest > 0 {
		m.rest = 0
		if m.site < len(w.Sites) {
			w.Sites[m.site].Searched = false
		}
	}
	s := &w.Sites[w.radioMast]
	w.Evac = Evac{Stage: EvacRadio, Left: w.Times.Call, X: s.SX, Y: s.SY}
	w.note(1, "the radio is open  ·  throw the radio mast's switch to call the evac Huey  ·  the mast: %s  ·  %ds before the army gives up on you",
		w.where(s.SX, s.SY), int(w.Times.Call))
	w.note(2, "the dead keep coming for the generator: hold it while someone makes the call")
}

// stepRadio counts the call deadline down while the radio is open: run out, the army gives up,
// and the game is over with nobody out.
func (w *World) stepRadio() {
	e := &w.Evac
	if e.Stage != EvacRadio || w.Phase == PhaseOver {
		return
	}
	if e.Left -= Dt; e.Left > 0 {
		return
	}
	e.Stage, e.Left, e.Uncalled = EvacGone, 0, true
	w.Phase = PhaseOver
	w.Best = w.cleared()
	w.note(2, "nobody radioed in time and the army gave up on you  ·  you held out %d waves, and nobody got out", w.Best)
}

// cleared is how many waves the team has cleared: the one under way does not count.
func (w *World) cleared() int {
	if w.Phase == PhaseWave {
		return w.Wave - 1
	}
	return w.Wave
}

// callEvac is p throwing the mast's switch, site si, while the radio is open: the evac Huey is
// called to the pad, and the evac runs from here as on a pad game. A wave under way stops being
// one: what of it is out stays out, and the rest of it gives way to the last of the dead, a
// wave's worth that come for the pad as much as the generator.
func (w *World) callEvac(p *Player, si int) {
	s := &w.Sites[si]
	s.Searched = true // and never cools: the radio's work is done
	w.evacHeld = w.cleared()
	w.rushAt = 0
	w.launchEvac(w.Times.Inbound)
	w.PadFound = true // the radio says where
	w.Blasts = append(w.Blasts, Blast{s.SX, s.SY, 24, BlastMast})
	w.note(1, "%s radioed for the evac  ·  the Huey is on its way to the helipad at %s, %s  ·  it lands in %ds",
		p.Name, w.padPlace(), w.where(w.PadX, w.PadY), int(w.Times.Inbound))
	w.note(2, "the last of the dead are coming for the pad  ·  get there, and get aboard when the Huey is down")
}

// padPlace names where a radio game's pad is.
func (w *World) padPlace() string {
	for i := range w.Sites {
		if w.Sites[i].Kind == SiteBase {
			return "the military base"
		}
	}
	return "the radio mast"
}

// revealRadio marks, at night, the ground of what the radio told the team of as found: the
// mast while the radio is open, the pad once the evac is called. It is found, not lit: a creep
// on it is no easier to see.
func (w *World) revealRadio() {
	if !w.RadioEvac() {
		return
	}
	switch {
	case w.Evac.Stage == EvacRadio:
		s := &w.Sites[w.radioMast]
		w.reveal(s.SX, s.SY, radioR)
	case w.Phase == PhaseEvac:
		w.reveal(w.PadX, w.PadY, padHalf+1)
	}
}

// reveal marks the ground within r of x, y as found.
func (w *World) reveal(x, y, r float32) {
	y0, y1 := max(0, int(floor32(y-r))), min(w.H-1, int(floor32(y+r)))
	x0, x1 := max(0, int(floor32(x-r))), min(w.W-1, int(floor32(x+r)))
	for ty := y0; ty <= y1; ty++ {
		for tx := x0; tx <= x1; tx++ {
			dx, dy := float32(tx)+.5-x, float32(ty)+.5-y
			if i := ty*w.W + tx; dx*dx+dy*dy <= r*r && !w.Seen.Has(i) {
				w.Seen[i>>6] |= 1 << (i & 63)
				w.Found = append(w.Found, int32(i))
			}
		}
	}
}

// checkRadio is World.Check's part for the radio evac.
func (w *World) checkRadio() error {
	if w.Evac.Stage == EvacRadio && w.Phase != PhaseOver {
		switch {
		case !w.RadioEvac():
			return fmt.Errorf("the radio is open on a %s evac game", w.EvacMode)
		case w.Endless():
			return fmt.Errorf("the radio is open in an endless game")
		case w.Wave < w.LastWave:
			return fmt.Errorf("the radio is open in wave %d of %d", w.Wave, w.LastWave)
		case w.Phase == PhaseEvac:
			return fmt.Errorf("the radio is open with the evac called")
		case !finite(w.Evac.Left) || w.Evac.Left <= 0 || w.Evac.Left > w.Times.Call:
			return fmt.Errorf("the call deadline has %vs of %vs left", w.Evac.Left, w.Times.Call)
		}
	}
	if !w.RadioEvac() {
		return nil
	}
	if !w.Endless() && w.Wave >= w.LastWave && w.Phase != PhaseOver && w.Evac.Stage == EvacNone && (w.Phase == PhaseBuild || w.Wave > w.LastWave) {
		return fmt.Errorf("wave %d of %d cleared and the radio not open", w.Wave, w.LastWave)
	}
	if w.Phase == PhaseEvac && !w.Sites[w.radioMast].Searched {
		return fmt.Errorf("the evac is called and the mast's switch is not thrown")
	}
	if !(w.Times.Call > 0) || !(w.Times.Inbound >= evacInbound) || !(w.Times.Wait > 0) {
		return fmt.Errorf("radio evac times %+v", w.Times)
	}
	for i := range w.Sites {
		if b := &w.Sites[i]; b.Kind == SiteBase {
			if x, y := basePad(b); x != w.PadX || y != w.PadY {
				return fmt.Errorf("the helipad at %v,%v, not on the military base's at %v,%v", w.PadX, w.PadY, x, y)
			}
			break
		}
	}
	return nil
}
