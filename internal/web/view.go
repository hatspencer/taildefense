package web

import (
	"encoding/binary"
	"math"

	"taildefense/internal/game"
	"taildefense/internal/netplay"
)

// Binary message types to the browser.
const (
	viewFrame   = 1
	viewTerrain = 2
	// The MVP's soundbite: u8 their player ID, then the MP3.
	viewSoundbite = 3
)

// viewEncoder writes the browser's frame: the whole replica every tick, laid out as
// web/PROTOCOL.md says. One buffer, reused.
type viewEncoder struct{ b []byte }

func (e *viewEncoder) u8(v uint8)   { e.b = append(e.b, v) }
func (e *viewEncoder) u16(v uint16) { e.b = binary.LittleEndian.AppendUint16(e.b, v) }
func (e *viewEncoder) u32(v uint32) { e.b = binary.LittleEndian.AppendUint32(e.b, v) }

func (e *viewEncoder) pos(v float32) {
	e.u16(uint16(min(max(math.Round(float64(v)*8), 0), 65535)))
}

func clamp32(v uint64) uint32 { return uint32(min(v, math.MaxUint32)) }

func deci16(s float32) uint16 { return uint16(min(max(math.Ceil(float64(s)*10), 0), 65535)) }

func deci8(s float32) uint8 { return uint8(min(max(math.Ceil(float64(s)*10), 0), 255)) }

func turns(a float32) uint16 {
	t := float64(a) / (2 * math.Pi)
	t -= math.Floor(t)
	return uint16(t * 65536)
}

func terrainMsg(t []game.Tile) []byte {
	b := make([]byte, 1+len(t))
	b[0] = viewTerrain
	for i, v := range t {
		b[1+i] = byte(v)
	}
	return b
}

// frame encodes the replica and the events since the last frame.
func (e *viewEncoder) frame(r *netplay.Replica) []byte {
	e.b = e.b[:0]
	e.u8(viewFrame)
	e.u32(r.Tick)
	e.u8(uint8(r.Phase))
	e.u16(uint16(r.Wave))
	e.u16(deci16(r.PhaseLeft))
	e.u32(uint32(r.Left))
	e.u32(clamp32(r.Kills))
	e.u16(uint16(r.Best))
	e.u8(uint8(r.Weather))
	e.u8(uint8(min(max(r.WeatherAmt, 0), 1) * 255))
	e.u8(uint8(r.PausedBy + 1))
	e.u8(uint8(r.Affix))
	e.u8(uint8(r.NextAffix))
	e.u8(r.NextFrom)
	e.u8(r.Tier)
	e.u16(r.TierPaid)
	e.u16(r.TierCost)
	var ov uint8
	if r.OverloadReady {
		ov = 1
	}
	e.u8(ov)
	e.u8(r.WaitingOn)
	e.u8(r.People)
	e.u16(deci16(r.FixWait))
	e.u16(deci16(r.CoreWait))
	e.u8(r.ClosePct)
	e.u16(uint16(min(r.CloseWave, 65535)))
	e.u8(r.LateBy)
	e.u8(r.LateOf)
	e.u8(deci8(r.LateLeft))

	e.u8(uint8(len(r.Players)))
	for i := range r.Players {
		p := &r.Players[i]
		var f uint8
		for bit, on := range [...]bool{p.Connected, p.Alive, p.Firing, p.Ready, p.Reloading, p.Hurt, p.AtArmory, p.Moving} {
			if on {
				f |= 1 << bit
			}
		}
		e.u8(p.ID)
		e.u8(f)
		e.pos(p.X)
		e.pos(p.Y)
		e.u16(turns(p.Aim))
		e.u16(p.HP)
		e.u16(p.MaxHP)
		e.u8(uint8(p.Cur))
		e.u16(p.Ammo)
		mag := int16(0)
		if p.Cur < game.NumWeapons {
			ws := game.WeaponState{Lv: p.Lv[p.Cur], Evo: p.Evo[p.Cur],
				Dual: p.Dual && p.Cur == game.WPistol || p.DualKatana && p.Cur == game.WKatana ||
					p.DualSMG && p.Cur == game.WSMG}
			mag = ws.Stats(p.Cur).Mag
		}
		e.u16(uint16(max(mag, 0)))
		e.u8(uint8(min(max(p.ReloadFrac, 0), 1) * 255))
		e.u8(p.Respawn)
		e.u32(clamp32(p.Gold))
		e.u32(clamp32(p.Kills))
		e.u32(clamp32(p.Damage))
		var owned uint16
		for k, o := range p.Owned {
			if o {
				owned |= 1 << k
			}
		}
		if p.Dual {
			owned |= game.DualBit
		}
		if p.DualKatana {
			owned |= game.DualKatanaBit
		}
		if p.DualSMG {
			owned |= game.DualSMGBit
		}
		if p.Tempered {
			owned |= game.TemperedBit
		}
		if p.Breaker {
			owned |= game.BreakerBit
		}
		if p.Picking {
			owned |= game.PickBit
		}
		e.u16(owned)
		for k := range p.Lv {
			for _, l := range p.Lv[k] {
				e.u8(l)
			}
		}
		var evo uint32
		for k, v := range p.Evo {
			evo |= uint32(v&3) << (2 * k)
		}
		e.u32(evo)
		for _, g := range p.Gear {
			e.u8(g)
		}
		order := uint8(p.Order)
		if p.Lone {
			order |= 0x80
		}
		e.u8(order)
		e.u8(uint8(min(max(p.Channel, 0), 1) * 255))
		e.u8(uint8(min(max(p.Revived, 0), 1) * 255))
		e.u8(p.Emote)
		e.u8(deci8(p.EmoteLeft))
		e.u16(deci16(p.TauntCool))
		e.u8(uint8(min(max(p.Stamina, 0), 1) * 255))
		var sp uint8
		if p.Sprinting {
			sp |= 1
		}
		if p.Winded {
			sp |= 2
		}
		if p.Goggles {
			sp |= 8
		}
		if p.Shielded {
			sp |= 16
		}
		if p.Aboard {
			sp |= 32
		}
		if p.Stunned {
			sp |= 4
		}
		if p.Held {
			sp |= 64
		}
		if p.Airborne {
			sp |= 128
		}
		e.u8(sp)
		e.u32(p.Look)
		e.u8(p.Buff)
		e.u8(deci8(p.BuffLeft))
		e.u8(uint8(min(max(p.Ult, 0), 1) * 255))
		for _, a := range p.Abil {
			e.u8(a.Lv)
			e.u16(deci16(a.Cool))
		}
		e.u8(p.Medkits)
		e.u8(deci8(p.Heal))
		e.u16(p.ReloadMask)
		e.u8(p.Swings)
		// The art in bits 5-7 (it runs to 4), how far through it in bits 0-4, as the tailnet's
		// frame has them (netplay/frame.go) and web/PROTOCOL.md says.
		e.u8(p.Art<<5 | uint8(min(max(p.ArtFrac, 0), 1)*31))
		e.u16(deci16(p.ArtCool))
		e.u8(uint8(min(math.Ceil(float64(p.SlowLeft*100)), 255)))
		e.u8(p.Taunts)
		e.u8(p.TauntLine)
		e.u16(p.TauntLines)
		// A choice of two weapons found, the window to search deeper and the wounds (web/PROTOCOL.md).
		e.u8(p.Offer[0])
		e.u8(p.Offer[1])
		e.u8(p.OfferLv)
		e.u8(deci8(p.OfferLeft))
		e.u16(p.DeeperSite)
		e.u8(deci8(p.DeeperLeft))
		var deepening uint8
		if p.Deepening {
			deepening = 1
		}
		e.u8(deepening)
		e.u8(p.Wounds)
		s := &p.Stats
		for _, v := range [...]uint64{s.Downs, s.Revives, s.Built, s.Searched, s.Bosses} {
			e.u16(uint16(min(v, math.MaxUint16)))
		}
		e.u32(clamp32(s.Taken))
		e.u32(clamp32(s.Turret))
		e.u8(p.Flares)
		name := p.Name
		if len(name) > 255 {
			name = name[:255]
		}
		e.u8(uint8(len(name)))
		e.b = append(e.b, name...)
	}

	e.u16(uint16(len(r.Searched)))
	for i, done := range r.Searched {
		m := r.Guards[i] & 127
		if done {
			m |= 128
		}
		e.u8(m)
	}
	e.u8(uint8(min(len(r.Crates), 255)))
	for _, c := range r.Crates[:min(len(r.Crates), 255)] {
		e.pos(c.X)
		e.pos(c.Y)
		e.u8(uint8(min(max(c.Open, 0), 1) * 255))
	}
	e.u8(uint8(min(len(r.Guns), 255)))
	for _, g := range r.Guns[:min(len(r.Guns), 255)] {
		e.u16(g.ID)
		e.u8(uint8(g.Kind))
		e.pos(g.X)
		e.pos(g.Y)
		e.b = append(e.b, g.Lv[:]...)
		e.u8(g.Evo)
		e.u8(g.By)
	}
	ev := &r.Evac
	e.u8(uint8(ev.Stage))
	if ev.Stage != game.EvacNone {
		e.u16(deci16(ev.Left))
		e.pos(ev.X)
		e.pos(ev.Y)
		e.u8(uint8(min(max(ev.Alt, 0), 1) * 255))
		e.u16(turns(ev.Yaw))
	}

	e.u16(uint16(len(r.Structs)))
	for i := range r.Structs {
		s := &r.Structs[i]
		switch {
		case s.Alive:
			e.u8(1)
		case s.Ghost:
			e.u8(2)
		default:
			e.u8(0)
		}
		e.u8(uint8(s.Kind))
		e.u16(uint16(s.X))
		e.u16(uint16(s.Y))
		e.u8(uint8(s.W))
		e.u8(uint8(s.H))
		e.u16(s.HP)
		e.u16(s.MaxHP)
		e.u8(s.Level)
		e.b = append(e.b, s.Lv[:]...)
		e.u8(uint8(s.Owner))
		state := s.Evo<<1 | s.Trap<<3
		if s.Open {
			state |= 1
		}
		e.u8(state)
		e.u8(s.Facing)
	}

	e.u16(uint16(r.Count))
	r.EachCreep(func(id uint16) {
		e.u16(id)
		e.pos(r.CX[id])
		e.pos(r.CY[id])
		e.u8(r.Kind[id])
		e.u8(r.HP[id])
		e.u8(r.Flags[id])
		e.u8(r.Target[id])
		e.u8(r.FX[id])
	})

	tr, bl, de, notes, pings := r.Drain()
	tr = tr[:min(len(tr), 65535)]
	e.u16(uint16(len(tr)))
	for _, t := range tr {
		e.pos(t.X0)
		e.pos(t.Y0)
		e.pos(t.X1)
		e.pos(t.Y1)
		e.u8(t.Kind)
	}
	bl = bl[:min(len(bl), 65535)]
	e.u16(uint16(len(bl)))
	for _, x := range bl {
		e.pos(x.X)
		e.pos(x.Y)
		e.u8(uint8(min(x.R*8, 255)))
		e.u8(x.Kind)
	}
	de = de[:min(len(de), 65535)]
	e.u16(uint16(len(de)))
	for _, d := range de {
		e.pos(d.X)
		e.pos(d.Y)
		e.u8(uint8(d.Kind))
	}
	e.u16(uint16(len(r.Effects)))
	for _, x := range r.Effects {
		e.u8(uint8(x.Kind))
		e.pos(x.X0)
		e.pos(x.Y0)
		e.pos(x.X)
		e.pos(x.Y)
		e.u8(uint8(min(x.R*8, 255)))
		e.u8(deci8(x.Left))
		e.u8(deci8(x.Total))
	}
	notes = notes[:min(len(notes), 255)]
	e.u8(uint8(len(notes)))
	for _, n := range notes {
		e.u8(n.Level)
		t := n.Text
		if len(t) > 65535 {
			t = t[:65535]
		}
		e.u16(uint16(len(t)))
		e.b = append(e.b, t...)
	}
	pings = pings[:min(len(pings), 255)]
	e.u8(uint8(len(pings)))
	for _, g := range pings {
		e.u8(g.Player)
		e.pos(g.X)
		e.pos(g.Y)
		e.u8(uint8(g.Kind))
	}
	return e.b
}
