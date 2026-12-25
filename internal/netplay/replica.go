package netplay

import (
	"fmt"
	"math/bits"

	"taildefense/internal/game"
)

// CrateView is a supply crate on the ground; Open is how far opening it is, 0..1.
type CrateView struct {
	X, Y, Open float32
}

// EvacView is the evac Huey: where the extraction is, seconds left of that stage, where it
// is over the ground, how high (0 on the pad, 1 cruising) and which way it faces.
type EvacView struct {
	Stage          game.EvacStage
	Left           float32
	X, Y, Alt, Yaw float32
}

// GunView is a weapon a survivor dropped, lying on the ground with its upgrades.
type GunView struct {
	ID   uint16
	Kind game.WeaponKind
	X, Y float32
	Lv   [game.NumTracks]uint8
	Evo  uint8 // a legendary's evolution
	By   uint8 // who dropped it
}

// PlayerView is a player as a client sees them.
type PlayerView struct {
	ID                                         uint8
	Name                                       string
	Connected, Alive, Firing, Ready, Reloading bool
	Hurt, AtArmory, Moving                     bool
	X, Y, Aim                                  float32
	PX, PY                                     float32 // position one frame earlier
	HP, MaxHP                                  uint16
	Order                                      game.OrderKind
	Channel                                    float32 // how far a search or revive is, 0..1
	Lone                                       bool    // kneeling at an altar that takes two, waiting for the other
	Revived                                    float32 // while down: how far a revive on them is
	Emote                                      uint8
	EmoteLeft, TauntCool                       float32 // seconds
	Taunts                                     uint8   // taunts so far, wrapping
	TauntLine                                  uint8   // the line the last taunt chose, i+1 for line i, 0 the pages' walk
	Stamina                                    float32 // 0..1
	SlowLeft                                   float32 // seconds left walking slowed by a creep's blow
	Medkits, Flares                            uint8
	Heal                                       float32 // seconds of a medkit's healing left
	ReloadMask                                 uint16  // a bit per weapon reloading, in hand or not
	Swings                                     uint8   // a legendary's swings so far
	Art                                        uint8   // the weapon art running (game.ArtNone ...)
	ArtFrac                                    float32 // how far through it, 0..1
	ArtCool                                    float32 // seconds until the art is ready
	Look                                       uint32  // see game.dealLook
	TauntLines                                 uint16  // the lines their taunts shout, a bit a line (game.TauntLines)
	Sprinting, Winded, Goggles, Shielded       bool
	Aboard                                     bool     // got aboard the evac Huey
	Picking                                    bool     // a blades game's survivor yet to pick their blade
	Offer                                      [2]uint8 // a choice of two weapons found: each kind + 1, 0 none
	OfferLv                                    uint8    // the levels on them
	OfferLeft                                  float32  // seconds left to choose
	DeeperSite                                 uint16   // the site that may be searched deeper + 1, 0 none
	DeeperLeft                                 float32  // seconds left to start on it
	Deepening                                  bool     // searching deeper now
	Wounds                                     uint8    // from going down (game/wounds.go)
	Stunned, Held, Airborne                    bool     // stunned; in a creep's hands; thrown
	Cur                                        game.WeaponKind
	Ammo                                       uint16
	ReloadFrac                                 float32 // 1 just started, 0 done
	Respawn                                    uint8
	Gold, Kills, Damage                        uint64
	Stats                                      StatsView
	Owned                                      [game.NumWeapons]bool
	Dual                                       bool                   // a second pistol, in the other hand
	DualKatana                                 bool                   // a second katana
	DualSMG                                    bool                   // a second SMG
	Tempered, Breaker                          bool                   // the greatsword tempered, and with Worldbreaker
	Evo                                        [game.NumWeapons]uint8 // each weapon's evolution, 0 none
	Lv                                         [game.NumWeapons][game.NumTracks]uint8
	Gear                                       [game.NumGear]uint8
	Buff                                       uint8   // 0 none, else the weapon kind + 1
	BuffLeft                                   float32 // seconds
	Ult                                        float32 // the ultimate's meter, 0..1
	Abil                                       [game.NumAbilities]AbilityView
}

// AbilityView is one ability slot.
type AbilityView struct {
	Lv   uint8
	Cool float32 // seconds left
}

// StatsView is a survivor's game so far; see game.Tally.
type StatsView struct {
	Downs, Revives, Built, Searched, Bosses uint64
	Taken, Turret                           uint64
}

// Effect is a lasting effect, as of the last frame.
type Effect struct {
	Kind            game.EffectKind
	X0, Y0, X, Y, R float32
	Left, Total     float32 // seconds
}

// StructView is a structure as a client sees it.
type StructView struct {
	Alive     bool
	Ghost     bool // destroyed, waiting to be rebuilt
	Kind      game.StructKind
	X, Y      int
	W, H      int
	HP, MaxHP uint16
	Level     uint8
	Lv        [game.NumTracks]uint8 // a turret's track levels
	Owner     int8
	Open      bool  // a gate swung open, which creeps walk through
	Evo       uint8 // a turret's evolution, 1 or 2, 0 none
	Trap      uint8 // a trap's state: bit 0 going off, bits 1-4 its charge, 15 ready
	Facing    uint8 // which way it faces, 0-7 eighths of a turn from +x towards +y
}

// Tracer, Blast and Death are frame events in tiles.
type Tracer struct {
	X0, Y0, X1, Y1 float32
	Kind           uint8
}

// Blast is an explosion or pulse.
type Blast struct {
	X, Y, R float32
	Kind    uint8
}

// Death is where a creep died.
type Death struct {
	X, Y float32
	Kind game.CreepKind
}

// Replica is the client's copy of the world, rebuilt from frames. It is owned by the game
// loop: the network goroutine only hands it payloads.
type Replica struct {
	W, H    int
	Terrain []game.Tile
	Seed    uint64
	You     uint8

	Tick       uint32
	Phase      game.Phase
	Wave       int
	PhaseLeft  float32
	Left       int // creeps holding this wave open, spawned or not, seen or not
	Kills      uint64
	Best       int
	Weather    game.WeatherKind
	WeatherAmt float32
	PausedBy   int // the player who paused the game, or -1
	// This wave's affixes, and the next wave's and the sides it comes from, a bit per
	// compass point from east round by south (0 unsaid).
	Affix, NextAffix game.Affix
	NextFrom         uint8
	// The generator's tier, the gold paid into the next and what it takes, and whether the
	// Overload is ready.
	Tier               uint8
	TierPaid, TierCost uint16
	OverloadReady      bool
	// Before wave 1, a bit for each player the game waits for to ready (World.WaitingOn); 0
	// once it counts down, and after.
	WaitingOn uint8
	// A bit for each connected player who is a person, not one of the host's bots
	// (World.People): with WaitingOn, how many of them are ready.
	People uint8
	// FixWait is the seconds the team waits before Rebuild all can be used again
	// (World.FixWait), 0 when it can.
	FixWait float32
	// CoreWait is the seconds before the generator can be repaired again after its last hit
	// (World.CoreFixWait), 0 when it can.
	CoreWait float32
	// Carpet: the team has found carpet bombing, so the armory sells it (game.World.Carpet).
	Carpet   bool
	Players  []PlayerView
	Searched []bool  // per loot site, from the welcome's list
	Guards   []uint8 // per loot site, its living guards
	Crates   []CrateView
	Guns     []GunView // weapons on the ground
	Evac     EvacView  // the evac Huey, once called
	Seen     game.Seen // the ground the team has found, at night; nil otherwise

	// Once the game is over, its closest calls (game.Closest): the generator's lowest in
	// percent in a wave held, and that wave, 0, 0 for none; then who got whom up with how many
	// seconds to spare, LateLeft 0 for none.
	ClosePct       uint8
	CloseWave      int
	LateBy, LateOf uint8
	LateLeft       float32

	Alive  bitset
	CX, CY [game.MaxCreeps]float32 // current position
	PX, PY [game.MaxCreeps]float32 // position the frame before, for interpolation
	Kind   [game.MaxCreeps]uint8
	HP     [game.MaxCreeps]uint8
	Flags  [game.MaxCreeps]uint8
	FX     [game.MaxCreeps]uint8 // more flags: 1 frenzied, then its affixes (game.Affix << 1)
	Target [game.MaxCreeps]uint8 // the chased player's id, 128+ an attack's angle, 255 none
	Flash  [game.MaxCreeps]uint8 // frames since the creep was last hurt, saturating
	qx, qy [game.MaxCreeps]uint16
	Count  int

	Structs  []StructView
	structAt []int16

	// Events since the renderer last drained them.
	Tracers []Tracer
	Blasts  []Blast
	Deaths  []Death
	Notes   []game.Note
	Pings   []game.Ping
	// Effects is the whole current list, replaced by every frame.
	Effects []Effect

	Synced bool // a keyframe has been applied, and no frame since failed
	Broken bool // a frame failed, and no keyframe has been applied since
	Bytes  int  // payload bytes of the last frame, for the HUD
}

// NewReplica is an empty replica sized from a welcome.
func NewReplica(w, h int, terrain []game.Tile, you uint8, seed uint64) *Replica {
	r := &Replica{W: w, H: h, Terrain: terrain, You: you, Seed: seed}
	r.structAt = make([]int16, w*h)
	for i := range r.structAt {
		r.structAt[i] = -1
	}
	return r
}

// At implements game.Blocker.
func (r *Replica) At(x, y int) game.Tile {
	if x < 0 || y < 0 || x >= r.W || y >= r.H {
		return game.TRock
	}
	return r.Terrain[y*r.W+x]
}

// StructKindAt implements game.Blocker.
func (r *Replica) StructKindAt(x, y int) game.StructKind {
	if si := r.StructIndexAt(x, y); si >= 0 {
		return r.Structs[si].Kind
	}
	return game.SNone
}

// StructIndexAt is the structure on a tile, or -1.
func (r *Replica) StructIndexAt(x, y int) int {
	if x < 0 || y < 0 || x >= r.W || y >= r.H {
		return -1
	}
	return int(r.structAt[y*r.W+x])
}

// Me is this client's player, nil before the first frame.
func (r *Replica) Me() *PlayerView {
	for i := range r.Players {
		if r.Players[i].ID == r.You {
			return &r.Players[i]
		}
	}
	return nil
}

// The most structures a frame may index, and the most notes kept between drains: the page
// takes at most 255 notes a frame, so more would only pile up.
const (
	maxStructs = 4097
	maxNotes   = 255
)

// Apply decodes one frame payload into the replica. A frame it cannot read adds no events:
// they would only pile up, because the events are drained after a frame that reads. It may
// have changed the rest partway, so the replica is no longer Synced and is Broken: the deltas
// after it are not applied on that base until a keyframe, which the caller asks for
// (Client.Resync) while it is Broken.
func (r *Replica) Apply(p []byte) error {
	nt, nb, nd, nn, ng := len(r.Tracers), len(r.Blasts), len(r.Deaths), len(r.Notes), len(r.Pings)
	err := r.apply(p)
	if err != nil {
		r.Tracers, r.Blasts, r.Deaths, r.Notes, r.Pings = r.Tracers[:nt], r.Blasts[:nb], r.Deaths[:nd], r.Notes[:nn], r.Pings[:ng]
		r.Synced, r.Broken = false, true
	}
	return err
}

func (r *Replica) apply(p []byte) error {
	d := &dec{b: p}
	flags := d.u8()
	key := flags&frameKey != 0
	if !key && !r.Synced {
		return nil // deltas before the first keyframe have nothing to apply to
	}
	r.header(d)
	r.Bytes = len(p)

	for id := range r.Flash {
		if r.Flash[id] < 255 {
			r.Flash[id]++
		}
	}
	if key {
		r.Alive = bitset{}
		n := int(d.uv())
		id := 0
		for i := 0; i < n && d.err == nil; i++ {
			id += int(d.uv())
			r.creepRec(d, id)
		}
	} else {
		n := int(d.uv())
		id := 0
		for i := 0; i < n && d.err == nil; i++ {
			id += int(d.uv())
			if uint(id) < game.MaxCreeps {
				r.Alive.clear(uint16(id))
			}
		}
		// Moves: a nibble per creep alive in both, then the escaped ones' i8 pairs.
		m := 0
		for _, w := range r.Alive {
			m += bits.OnesCount64(w)
		}
		nb := (m + 1) / 2
		if !d.need(nb) {
			return fmt.Errorf("frame: %w", d.err)
		}
		nibs := d.b[d.i : d.i+nb]
		d.i += nb
		k := 0
		r.Alive.each(func(id uint16) {
			v := nibs[k>>1] >> (k & 1 * 4) & 0xf
			k++
			var dx, dy int
			if v == moveEscape {
				dx, dy = int(d.i8()), int(d.i8())
			} else {
				dx, dy = axisMove[min(v&3, 2)], axisMove[min(v>>2, 2)]
			}
			r.PX[id], r.PY[id] = r.CX[id], r.CY[id]
			r.qx[id] = uint16(int(r.qx[id]) + dx)
			r.qy[id] = uint16(int(r.qy[id]) + dy)
			r.CX[id], r.CY[id] = unq(r.qx[id]), unq(r.qy[id])
		})
		n = int(d.uv())
		id = 0
		for i := 0; i < n && d.err == nil; i++ {
			id += int(d.uv())
			r.creepRec(d, id)
		}
		n = int(d.uv())
		id = 0
		for i := 0; i < n && d.err == nil; i++ {
			v := d.uv()
			id += int(v >> 4)
			var h, f, fx, tg uint8
			if v&chHP != 0 {
				h = d.u8()
			}
			if v&chFlags != 0 {
				f = d.u8()
			}
			if v&chFx != 0 {
				fx = d.u8()
			}
			if v&chTarget != 0 {
				tg = d.u8()
			}
			if uint(id) < game.MaxCreeps {
				if v&chHP != 0 {
					if h < r.HP[id] {
						r.Flash[id] = 0
					}
					r.HP[id] = h
				}
				if v&chFlags != 0 {
					r.Flags[id] = f
				}
				if v&chFx != 0 {
					r.FX[id] = fx
				}
				if v&chTarget != 0 {
					r.Target[id] = tg
				}
			}
		}
	}
	n := 0
	r.Alive.each(func(uint16) { n++ })
	r.Count = n

	// Structures.
	if key {
		for i := range r.Structs {
			r.Structs[i].Alive, r.Structs[i].Ghost = false, false
		}
	}
	ns := int(d.uv())
	for i := 0; i < ns && d.err == nil; i++ {
		// Compared as read, before it is an int: a varint past 2^63 would be a negative one.
		v := d.uv()
		if v > maxStructs-1 {
			return fmt.Errorf("structure index %d out of range", v)
		}
		idx := int(v)
		for len(r.Structs) <= idx {
			r.Structs = append(r.Structs, StructView{})
		}
		var s StructView
		st := d.u8()
		s.Alive, s.Ghost = st == 1, st == 2
		s.Kind = game.StructKind(d.u8())
		s.X, s.Y = int(d.u16()), int(d.u16())
		s.W, s.H = int(d.u8()), int(d.u8())
		s.HP, s.MaxHP = d.u16(), d.u16()
		s.Level = d.u8()
		for t := range s.Lv {
			s.Lv[t] = d.u8()
		}
		s.Owner = d.i8()
		st = d.u8()
		s.Open, s.Evo, s.Trap = st&1 != 0, st>>1&3, st>>3
		s.Facing = d.u8() & 7
		if d.err != nil {
			break // a record cut short is not a structure
		}
		r.Structs[idx] = s
	}
	if !key {
		nh := int(d.uv())
		for i := 0; i < nh && d.err == nil; i++ {
			idx := d.uv()
			hp := d.u16()
			if d.err == nil && idx < uint64(len(r.Structs)) {
				r.Structs[idx].HP = hp
			}
		}
	}
	if ns > 0 || key {
		r.rebuildStructAt()
	}

	// Events.
	nt := int(d.uv())
	for i := 0; i < nt && d.err == nil; i++ {
		t := Tracer{unq(d.u16()), unq(d.u16()), unq(d.u16()), unq(d.u16()), d.u8()}
		if len(r.Tracers) < 4096 {
			r.Tracers = append(r.Tracers, t)
		}
	}
	nb := int(d.uv())
	for i := 0; i < nb && d.err == nil; i++ {
		b := Blast{unq(d.u16()), unq(d.u16()), float32(d.u8()) / 8, d.u8()}
		if len(r.Blasts) < 1024 {
			r.Blasts = append(r.Blasts, b)
		}
	}
	nd := int(d.uv())
	for i := 0; i < nd && d.err == nil; i++ {
		dt := Death{unq(d.u16()), unq(d.u16()), game.CreepKind(d.u8())}
		if len(r.Deaths) < 4096 {
			r.Deaths = append(r.Deaths, dt)
		}
	}
	ne := int(d.uv())
	r.Effects = r.Effects[:0]
	for i := 0; i < ne && d.err == nil; i++ {
		e := Effect{Kind: game.EffectKind(d.u8()), X0: unq(d.u16()), Y0: unq(d.u16()), X: unq(d.u16()), Y: unq(d.u16()),
			R: float32(d.u8()) / 8, Left: float32(d.u8()) / 10, Total: float32(d.u8()) / 10}
		if len(r.Effects) < 1024 {
			r.Effects = append(r.Effects, e)
		}
	}
	nn := int(d.uv())
	for i := 0; i < nn && d.err == nil; i++ {
		lvl := d.u8()
		n := game.Note{Level: lvl, Text: d.str()}
		if len(r.Notes) < maxNotes {
			r.Notes = append(r.Notes, n)
		}
	}
	ng := int(d.uv())
	for i := 0; i < ng && d.err == nil; i++ {
		g := game.Ping{Player: d.u8(), X: unq(d.u16()), Y: unq(d.u16()), Kind: game.PingKind(d.u8())}
		if len(r.Pings) < 64 {
			r.Pings = append(r.Pings, g)
		}
	}
	if key {
		nw := int(d.uv())
		if nw > (r.W*r.H+63)/64 {
			return fmt.Errorf("frame: %d words of found ground", nw)
		}
		r.Seen = r.Seen[:0]
		for i := 0; i < nw && d.err == nil; i++ {
			r.Seen = append(r.Seen, uint64(d.u32())|uint64(d.u32())<<32)
		}
	} else if nf := int(d.uv()); nf > 0 {
		// Empty, not just nil: a keyframe by day leaves it empty, and the host can turn night
		// on mid-game by changing the difficulty.
		if len(r.Seen) == 0 {
			r.Seen = make(game.Seen, (r.W*r.H+63)/64)
		}
		var i uint64 // unsigned, so no run of gaps makes it a negative index
		for k := 0; k < nf && d.err == nil; k++ {
			i += d.uv()
			if i>>6 < uint64(len(r.Seen)) {
				r.Seen[i>>6] |= 1 << (i & 63)
			}
		}
	}
	if d.err != nil {
		return fmt.Errorf("frame: %w", d.err)
	}
	if key {
		r.Synced, r.Broken = true, false
	}
	return nil
}

func (r *Replica) creepRec(d *dec, id int) {
	k, x, y, h, f, fx, tg := d.u8(), d.u16(), d.u16(), d.u8(), d.u8(), d.u8(), d.u8()
	if uint(id) >= game.MaxCreeps || d.err != nil {
		return
	}
	r.Alive.set(uint16(id))
	r.Kind[id], r.HP[id], r.Flags[id], r.FX[id], r.Target[id] = k, h, f, fx, tg
	r.qx[id], r.qy[id] = x, y
	r.CX[id], r.CY[id] = unq(x), unq(y)
	r.PX[id], r.PY[id] = r.CX[id], r.CY[id]
	r.Flash[id] = 255
}

func (r *Replica) header(d *dec) {
	r.Tick = d.u32()
	r.Phase = game.Phase(d.u8())
	r.Wave = int(d.u16())
	r.PhaseLeft = float32(d.u16()) / 10
	r.Left = int(d.uv())
	r.Kills = d.uv()
	r.Best = int(d.u16())
	r.Weather = game.WeatherKind(d.u8())
	r.WeatherAmt = float32(d.u8()) / 255
	r.PausedBy = int(d.u8()) - 1
	r.Affix, r.NextAffix, r.NextFrom = game.Affix(d.u8()), game.Affix(d.u8()), d.u8()
	r.Tier, r.TierPaid, r.TierCost = d.u8(), d.u16(), d.u16()
	r.OverloadReady = d.u8()&1 != 0
	r.WaitingOn = d.u8()
	r.People = d.u8()
	r.FixWait = float32(d.u16()) / 10
	r.CoreWait = float32(d.u16()) / 10
	r.Carpet = d.u8() != 0
	r.ClosePct, r.CloseWave, r.LateBy, r.LateOf, r.LateLeft = 0, 0, 0, 0, 0
	if r.Phase == game.PhaseOver {
		r.ClosePct, r.CloseWave = d.u8(), int(d.u16())
		r.LateBy, r.LateOf, r.LateLeft = d.u8(), d.u8(), float32(d.u8())/10
	}
	nsv := d.uv()
	if nsv > 4096 {
		d.err = fmt.Errorf("%d loot sites", nsv)
		return
	}
	ns := int(nsv)
	if len(r.Searched) != ns {
		r.Searched = make([]bool, ns)
		r.Guards = make([]uint8, ns)
	}
	for i := 0; i < ns; i++ {
		m := d.u8()
		r.Searched[i], r.Guards[i] = m&128 != 0, m&127
	}
	nc := int(d.uv())
	if nc > 64 {
		d.err = fmt.Errorf("%d supply crates", nc)
		return
	}
	r.Crates = r.Crates[:0]
	for i := 0; i < nc; i++ {
		r.Crates = append(r.Crates, CrateView{X: unq(d.u16()), Y: unq(d.u16()), Open: float32(d.u8()) / 255})
	}
	ng := int(d.uv())
	if ng > 255 {
		d.err = fmt.Errorf("%d weapons on the ground", ng)
		return
	}
	r.Guns = r.Guns[:0]
	for i := 0; i < ng; i++ {
		g := GunView{ID: d.u16(), Kind: game.WeaponKind(d.u8()), X: unq(d.u16()), Y: unq(d.u16())}
		for t := range g.Lv {
			g.Lv[t] = d.u8()
		}
		g.Evo = d.u8()
		g.By = d.u8()
		r.Guns = append(r.Guns, g)
	}
	r.Evac = EvacView{Stage: game.EvacStage(d.u8())}
	if r.Evac.Stage != game.EvacNone {
		r.Evac.Left = float32(d.u16()) / 10
		r.Evac.X, r.Evac.Y = unq(d.u16()), unq(d.u16())
		r.Evac.Alt = float32(d.u8()) / 255
		r.Evac.Yaw = unqAngle(d.u16())
	}
	n := int(d.u8())
	old := r.Players
	r.Players = make([]PlayerView, 0, n)
	for i := 0; i < n && d.err == nil; i++ {
		// What a frame leaves out of a player is as the last one said: start from that.
		var p PlayerView
		id := d.u8()
		known := false
		for _, o := range old {
			if o.ID == id {
				p, known = o, true
				break
			}
		}
		p.ID = id
		f := d.u8()
		p.Connected, p.Alive, p.Firing = f&pConnected != 0, f&pAlive != 0, f&pFiring != 0
		p.Ready, p.Reloading, p.Hurt, p.AtArmory = f&pReady != 0, f&pReloading != 0, f&pHurt != 0, f&pAtArmory != 0
		p.Moving = f&pMoving != 0
		p.PX, p.PY = p.X, p.Y
		p.X, p.Y = unq(d.u16()), unq(d.u16())
		if !known {
			p.PX, p.PY = p.X, p.Y
		}
		p.Aim = unqAngle(d.u16())
		p.HP = d.u16()
		mask := d.uv()
		for g := range numGroups {
			if mask&(1<<g) != 0 {
				p.group(d, g)
			}
		}
		r.Players = append(r.Players, p)
	}
}

// group reads one group of a player's record, as playerGroup wrote it.
func (p *PlayerView) group(d *dec, g int) {
	switch g {
	case pgMotion:
		p.Stamina = float32(d.u8()) / 255
		sp := d.u8()
		p.Sprinting, p.Winded, p.Goggles, p.Shielded, p.Aboard = sp&1 != 0, sp&2 != 0, sp&8 != 0, sp&16 != 0, sp&32 != 0
		p.Stunned, p.Held, p.Airborne = sp&4 != 0, sp&64 != 0, sp&128 != 0
		p.SlowLeft = float32(d.u8()) / 100
	case pgCombat:
		p.Cur = game.WeaponKind(d.u8())
		p.Ammo = d.u16()
		p.ReloadFrac = float32(d.u8()) / 255
		p.ReloadMask = d.u16()
		p.Ult = float32(d.u8()) / 255
		p.Swings = d.u8()
		art := d.u8()
		p.Art, p.ArtFrac = art>>5, float32(art&31)/31
		p.ArtCool = float32(d.u16()) / 10
	case pgTimers:
		p.Emote = d.u8()
		p.EmoteLeft = float32(d.u8()) / 10
		p.TauntCool = float32(d.u16()) / 10
		p.Taunts = d.u8()
		p.TauntLine = d.u8()
		p.Buff = d.u8()
		p.BuffLeft = float32(d.u8()) / 10
		p.Heal = float32(d.u8()) / 10
		for a := range p.Abil {
			p.Abil[a].Cool = float32(d.u16()) / 10
		}
		p.Respawn = d.u8()
	case pgOrder:
		k := d.u8()
		p.Order, p.Lone = game.OrderKind(k&^orderLone), k&orderLone != 0
		p.Channel = float32(d.u8()) / 255
		p.Revived = float32(d.u8()) / 255
	case pgScore:
		p.Gold, p.Kills, p.Damage = d.uv(), d.uv(), d.uv()
	case pgKit:
		p.MaxHP = d.u16()
		p.Medkits = d.u8()
		for a := range p.Abil {
			p.Abil[a].Lv = d.u8()
		}
		p.Flares = d.u8()
	case pgTally:
		s := &p.Stats
		s.Downs, s.Revives, s.Built, s.Searched, s.Bosses = d.uv(), d.uv(), d.uv(), d.uv(), d.uv()
		s.Taken, s.Turret = d.uv(), d.uv()
	case pgName:
		p.Name = d.str()
	case pgLook:
		p.Look = d.u32()
		p.TauntLines = d.u16()
	case pgArsenal:
		owned := d.u16()
		p.Dual = owned&game.DualBit != 0
		p.DualKatana = owned&game.DualKatanaBit != 0
		p.DualSMG = owned&game.DualSMGBit != 0
		p.Tempered = owned&game.TemperedBit != 0
		p.Breaker = owned&game.BreakerBit != 0
		p.Picking = owned&game.PickBit != 0
		p.Owned = [game.NumWeapons]bool{}
		p.Lv = [game.NumWeapons][game.NumTracks]uint8{}
		for k := 0; k < int(game.NumWeapons); k++ {
			if owned&(1<<k) != 0 {
				p.Owned[k] = true
				for t := range p.Lv[k] {
					p.Lv[k][t] = d.u8()
				}
			}
		}
		evo := d.u32()
		for k := range p.Evo {
			p.Evo[k] = uint8(evo >> (2 * k) & 3)
		}
	case pgGear:
		for g := range p.Gear {
			p.Gear[g] = d.u8()
		}
		p.Wounds = d.u8()
	case pgFinds:
		p.Offer[0], p.Offer[1], p.OfferLv = d.u8(), d.u8(), d.u8()
		p.OfferLeft = float32(d.u8()) / 10
		p.DeeperSite = d.u16()
		p.DeeperLeft = float32(d.u8()) / 10
		p.Deepening = d.u8() != 0
	}
}

func (r *Replica) rebuildStructAt() {
	for i := range r.structAt {
		r.structAt[i] = -1
	}
	for i, s := range r.Structs {
		if !s.Alive {
			continue
		}
		// Only the part on the map, worked out before the loop: a frame cannot make each of
		// 4097 structures cost 255×255 steps by putting them off it.
		x0, x1 := max(s.X, 0), min(s.X+s.W, r.W)
		y0, y1 := max(s.Y, 0), min(s.Y+s.H, r.H)
		for y := y0; y < y1; y++ {
			row := r.structAt[y*r.W : (y+1)*r.W]
			for x := x0; x < x1; x++ {
				row[x] = int16(i)
			}
		}
	}
}

// Drain hands the accumulated events to the renderer and forgets them. The slices are only
// valid until the next Apply; the game loop consumes them before it applies another frame.
func (r *Replica) Drain() (t []Tracer, b []Blast, d []Death, n []game.Note, g []game.Ping) {
	t, b, d, n, g = r.Tracers, r.Blasts, r.Deaths, r.Notes, r.Pings
	r.Tracers, r.Blasts, r.Deaths, r.Notes, r.Pings = r.Tracers[:0], r.Blasts[:0], r.Deaths[:0], nil, nil
	return
}

// EachCreep calls fn for every live creep, in ascending id order.
func (r *Replica) EachCreep(fn func(id uint16)) { r.Alive.each(fn) }
