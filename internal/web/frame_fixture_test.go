package web

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io/fs"
	"math"
	"os"
	"testing"

	"taildefense/internal/game"
	"taildefense/internal/netplay"
)

// The page's frame is encoded here by hand (view.go) and decoded by hand in web/src/protocol.ts.
// This test builds a replica with every field of the frame set, most to a value of its own and
// the packed bytes at their extremes, encodes it with viewEncoder and writes the bytes, with
// what the page should read from them, to web/test/frame-fixture.json; web/test/frame.mts
// decodes the bytes with decodeFrame and compares field by field. A change to the layout on
// one side only fails there.
//
// Here the fixture is checked against what the encoder writes now: a change to the encoder
// fails until the fixture is rewritten (TD_GOLDEN=update, or delete the file and run this
// test), and then the page's decoder must follow.

const frameFixture = "../../web/test/frame-fixture.json"

// fixtureReplica is a frame's worth of replica with every field the frame carries set.
func fixtureReplica() *netplay.Replica {
	r := netplay.NewReplica(4, 4, make([]game.Tile, 16), 0, 1)
	r.Tick, r.Phase, r.Wave, r.PhaseLeft = 0x01020304, game.PhaseWave, 513, 12.25
	r.Left, r.Kills, r.Best = 70000, 0x0A0B0C0D, 301
	r.Weather, r.WeatherAmt, r.PausedBy = game.WeatherKind(6), 0.5, 2
	r.Affix, r.NextAffix, r.NextFrom = game.Affix(5), game.Affix(10), 0xA5
	r.Tier, r.TierPaid, r.TierCost, r.OverloadReady = 3, 1234, 4321, true
	r.WaitingOn, r.People, r.FixWait, r.CoreWait = 0x81, 0x42, 42.5, 3.5
	r.ClosePct, r.CloseWave, r.LateBy, r.LateOf, r.LateLeft = 6, 314, 3, 5, 1.5

	p0 := netplay.PlayerView{
		ID: 3, Name: "Ana ✓", Connected: true, Alive: true, Firing: false, Ready: true,
		Reloading: false, Hurt: true, AtArmory: false, Moving: true,
		X: 12.5, Y: 200.125, Aim: 1.5, HP: 345, MaxHP: 600,
		Order: game.OrderKind(7), Lone: true, Channel: 0.25, Revived: 0.75, Emote: 1, EmoteLeft: 2.5, TauntCool: 30.5,
		Taunts: 201, TauntLine: 12, TauntLines: 0x6A5A, Stamina: 0.5, SlowLeft: 0.25, Medkits: 4, Flares: 2, Heal: 3.5, ReloadMask: 0x0105,
		Swings: 250, Art: game.ArtSplit, ArtFrac: 1, ArtCool: 6.5, Look: 0xDEADBEEF,
		Sprinting: true, Winded: false, Goggles: true, Shielded: false, Aboard: true, Picking: true,
		Stunned: false, Held: true, Airborne: false,
		Cur: game.WRifle, Ammo: 4, ReloadFrac: 0.5, Respawn: 9,
		Gold: 123456, Kills: 7890, Damage: 1 << 33, // past a u32: sent clamped
		Stats: netplay.StatsView{Downs: 1, Revives: 2, Built: 3, Searched: 4, Bosses: 70000, Taken: 5555, Turret: 6666},
		Dual:  true, DualKatana: false, DualSMG: true, Tempered: true, Breaker: true,
		Buff: 4, BuffLeft: 8.5, Ult: 0.75,
		Offer: [2]uint8{uint8(game.WRifle) + 1, uint8(game.WShotgun) + 1}, OfferLv: 2, OfferLeft: 4.5,
		DeeperSite: 0xBEEF, DeeperLeft: 3.5, Deepening: true, Wounds: 2,
	}
	p0.Owned[game.WPistol], p0.Owned[game.WRifle], p0.Owned[game.WGreat] = true, true, true
	for k := range p0.Lv {
		for t := range p0.Lv[k] {
			p0.Lv[k][t] = uint8(k*4 + t + 1)
		}
	}
	p0.Evo[game.WRifle], p0.Evo[game.WGreat] = 2, 1
	p0.Gear = [game.NumGear]uint8{1, 0, 2, 3}
	p0.Abil = [game.NumAbilities]netplay.AbilityView{{Lv: 1, Cool: 0}, {Lv: 2, Cool: 4.5}, {Lv: 0, Cool: 0.5}, {Lv: 3, Cool: 99.5}}

	// The art byte's other end: the first art, just begun; then no art at all.
	p1 := netplay.PlayerView{ID: 0, Name: "", Connected: true, Firing: true, Reloading: true, AtArmory: true,
		X: 0, Y: 8191.875, Aim: 6, HP: 0, MaxHP: 1, Cur: game.WKatana, Respawn: 255,
		Art: game.ArtFlash, ArtFrac: 0, ArtCool: 0, Stamina: 1, Winded: true, Stunned: true, Shielded: true, Airborne: true,
		DualKatana: true, Look: 7, Swings: 1}
	p1.Owned[game.WKatana] = true
	p2 := netplay.PlayerView{ID: 7, Name: "bot", Alive: true, X: 1, Y: 2, Cur: game.WPistol, Art: game.ArtNone,
		Look: 0xFFFFFFFF, Taunts: 255, TauntLine: 255, TauntLines: 0x7FFF}
	p2.Owned[game.WPistol] = true
	r.Players = []netplay.PlayerView{p0, p1, p2}

	r.Searched = []bool{true, false, false}
	r.Guards = []uint8{5, 0, 127}
	r.Crates = []netplay.CrateView{{X: 10.5, Y: 20.25, Open: 0}, {X: 30, Y: 40.125, Open: 1}}
	r.Guns = []netplay.GunView{{ID: 0xBEEF, Kind: game.WShotgun, X: 5.5, Y: 6.75, Lv: [game.NumTracks]uint8{1, 2, 3, 4}, Evo: 2, By: 6}}
	r.Evac = netplay.EvacView{Stage: game.EvacLanded, Left: 12.25, X: 100.5, Y: 99.25, Alt: 0.5, Yaw: 2.5}

	r.Structs = []netplay.StructView{
		{Alive: true, Kind: game.SCore, X: 60, Y: 61, W: 3, H: 2, HP: 5000, MaxHP: 6000, Level: 3,
			Lv: [game.NumTracks]uint8{4, 3, 2, 1}, Owner: -1, Open: false, Evo: 2, Trap: 15, Facing: 7},
		{Ghost: true, Kind: game.SGate, X: 300, Y: 2, W: 1, H: 1, HP: 0, MaxHP: 320, Level: 0,
			Owner: 5, Open: true, Evo: 0, Trap: 0, Facing: 0},
		{Kind: game.SWall, X: 1, Y: 65535, W: 1, H: 1, HP: 1, MaxHP: 320, Owner: 0, Open: false, Evo: 1, Trap: 9, Facing: 3},
	}

	for _, c := range []struct {
		id                          uint16
		x, y                        float32
		kind, hp, flags, target, fx uint8
	}{
		{5, 1.5, 2.5, 3, 200, 0xFF, 255, 0x3F},
		{64, 400.125, 7, 0, 1, 0, 2, 0},
		{game.MaxCreeps - 1, 8191.875, 0, 17, 255, 0x81, 128 + 64, 1},
	} {
		r.Alive[c.id>>6] |= 1 << (c.id & 63)
		r.CX[c.id], r.CY[c.id] = c.x, c.y
		r.Kind[c.id], r.HP[c.id], r.Flags[c.id], r.Target[c.id], r.FX[c.id] = c.kind, c.hp, c.flags, c.target, c.fx
		r.Count++
	}

	r.Tracers = []netplay.Tracer{{X0: 1, Y0: 2, X1: 3.5, Y1: 4.25, Kind: 47}, {X0: 9, Y0: 8, X1: 7, Y1: 6, Kind: 255}}
	r.Blasts = []netplay.Blast{{X: 11, Y: 12, R: 3.5, Kind: 18}, {X: 13, Y: 14, R: 31.875, Kind: 0}}
	r.Deaths = []netplay.Death{{X: 15.5, Y: 16.5, Kind: game.CreepKind(9)}}
	r.Effects = []netplay.Effect{{Kind: game.EffectKind(9), X0: 20, Y0: 21, X: 22.5, Y: 23.5, R: 2.5, Left: 1.5, Total: 4}}
	r.Notes = []game.Note{{Text: "wave 3 — héllo", Level: 2}, {Text: "", Level: game.NoteChat}}
	r.Pings = []game.Ping{{Player: 4, X: 33.5, Y: 44.25, Kind: game.PingDefend}}
	return r
}

type fixtureMap = map[string]any

// ints is a byte slice as numbers: encoding/json writes a []byte as base64.
func ints(b []uint8) []int {
	n := make([]int, len(b))
	for i, v := range b {
		n[i] = int(v)
	}
	return n
}

// frameWant is what the page should read from fixtureReplica's frame, in the page's own names
// and units (web/src/protocol.ts): a list of structures is one entry per index, each with the
// Frame's array names.
func frameWant(r *netplay.Replica) fixtureMap {
	f64 := func(v float32) float64 { return float64(v) }
	header := fixtureMap{
		"tick": r.Tick, "phase": int(r.Phase), "wave": r.Wave, "phaseLeft": f64(r.PhaseLeft) * 10, // deciseconds
		"left": r.Left, "totalKills": r.Kills, "best": r.Best,
		"weather": int(r.Weather), "weatherAmt": f64(r.WeatherAmt), "pausedBy": r.PausedBy,
		"affix": int(r.Affix), "nextAffix": int(r.NextAffix), "nextFrom": r.NextFrom,
		"tier": r.Tier, "tierPaid": r.TierPaid, "tierCost": r.TierCost, "overloadReady": r.OverloadReady,
		"waitingOn": r.WaitingOn, "people": r.People, "fixWait": r.FixWait, "coreWait": r.CoreWait,
		"closePct": r.ClosePct, "closeWave": r.CloseWave, "lateBy": r.LateBy, "lateOf": r.LateOf, "lateLeft": f64(r.LateLeft),
		"nPlayers": len(r.Players), "nSites": len(r.Searched), "nStructs": len(r.Structs), "nCreeps": r.Count,
		"nTracers": len(r.Tracers), "nBlasts": len(r.Blasts), "nDeaths": len(r.Deaths), "nEffects": len(r.Effects),
		"evac": int(r.Evac.Stage), "evacLeft": f64(r.Evac.Left), "evacX": f64(r.Evac.X), "evacY": f64(r.Evac.Y),
		"evacAlt": f64(r.Evac.Alt), "evacYaw": f64(r.Evac.Yaw),
	}
	var players []fixtureMap
	for _, p := range r.Players {
		var flags int
		for bit, on := range [...]bool{p.Connected, p.Alive, p.Firing, p.Ready, p.Reloading, p.Hurt, p.AtArmory, p.Moving} {
			if on {
				flags |= 1 << bit
			}
		}
		owned := 0
		for k, o := range p.Owned {
			if o {
				owned |= 1 << k
			}
		}
		for _, b := range []struct {
			on  bool
			bit int
		}{{p.Dual, game.DualBit}, {p.DualKatana, game.DualKatanaBit}, {p.DualSMG, game.DualSMGBit},
			{p.Tempered, game.TemperedBit}, {p.Breaker, game.BreakerBit}, {p.Picking, game.PickBit}} {
			if b.on {
				owned |= b.bit
			}
		}
		var levels, evo, gear, abLevel []int
		var abCool []float64
		for k := range p.Lv {
			for _, l := range p.Lv[k] {
				levels = append(levels, int(l))
			}
			evo = append(evo, int(p.Evo[k]))
		}
		for _, g := range p.Gear {
			gear = append(gear, int(g))
		}
		for _, a := range p.Abil {
			abLevel = append(abLevel, int(a.Lv))
			abCool = append(abCool, f64(a.Cool))
		}
		mag := 0
		if p.Cur < game.NumWeapons {
			ws := game.WeaponState{Lv: p.Lv[p.Cur], Evo: p.Evo[p.Cur], Dual: p.Dual && p.Cur == game.WPistol ||
				p.DualKatana && p.Cur == game.WKatana || p.DualSMG && p.Cur == game.WSMG}
			mag = int(ws.Stats(p.Cur).Mag)
		}
		players = append(players, fixtureMap{
			"id": p.ID, "flags": flags, "x": f64(p.X), "y": f64(p.Y), "aim": f64(p.Aim), "hp": p.HP, "maxHp": p.MaxHP,
			"cur": int(p.Cur), "ammo": p.Ammo, "mag": mag, "reload": f64(p.ReloadFrac), "respawn": p.Respawn,
			"gold": min(p.Gold, math.MaxUint32), "kills": min(p.Kills, math.MaxUint32), "damage": min(p.Damage, math.MaxUint32),
			"owned": owned, "levels": levels, "evo": evo, "gear": gear,
			"order": int(p.Order), "lone": p.Lone, "channel": f64(p.Channel), "revived": f64(p.Revived), "emote": p.Emote,
			"emoteLeft": f64(p.EmoteLeft), "tauntCool": f64(p.TauntCool), "stamina": f64(p.Stamina),
			"sprinting": p.Sprinting, "winded": p.Winded, "stunned": p.Stunned, "goggles": p.Goggles,
			"shielded": p.Shielded, "aboard": p.Aboard, "held": p.Held, "airborne": p.Airborne,
			"look": p.Look, "buff": p.Buff, "buffLeft": f64(p.BuffLeft), "ult": f64(p.Ult),
			"abLevel": abLevel, "abCool": abCool, "medkits": p.Medkits, "flares": p.Flares, "heal": f64(p.Heal), "reloading": p.ReloadMask,
			"swings": p.Swings, "art": p.Art, "artFrac": f64(p.ArtFrac), "artCool": f64(p.ArtCool), "slow": f64(p.SlowLeft),
			"taunts": p.Taunts, "tauntLine": p.TauntLine, "tauntLines": p.TauntLines,
			"offer": ints(p.Offer[:]), "offerLv": p.OfferLv, "offerLeft": f64(p.OfferLeft), "deeperSite": p.DeeperSite,
			"deeperLeft": f64(p.DeeperLeft), "deepening": p.Deepening, "wounds": p.Wounds,
			"downs": p.Stats.Downs, "revives": p.Stats.Revives, "built": p.Stats.Built,
			"searched": p.Stats.Searched, "bosses": min(p.Stats.Bosses, math.MaxUint16), "taken": p.Stats.Taken,
			"turret": p.Stats.Turret, "name": p.Name,
		})
	}
	var sites []int
	for i, done := range r.Searched {
		m := int(r.Guards[i] & 127)
		if done {
			m |= 128
		}
		sites = append(sites, m)
	}
	var crates, guns, structs, creeps, tracers, blasts, deaths, effects, notes, pings []fixtureMap
	for _, c := range r.Crates {
		crates = append(crates, fixtureMap{"x": f64(c.X), "y": f64(c.Y), "open": f64(c.Open)})
	}
	for _, g := range r.Guns {
		guns = append(guns, fixtureMap{"id": g.ID, "kind": int(g.Kind), "x": f64(g.X), "y": f64(g.Y), "lv": ints(g.Lv[:]), "evo": g.Evo, "by": g.By})
	}
	b01 := func(on bool) int {
		if on {
			return 1
		}
		return 0
	}
	for _, s := range r.Structs {
		structs = append(structs, fixtureMap{"sAlive": b01(s.Alive), "sGhost": b01(s.Ghost), "sKind": int(s.Kind),
			"sX": s.X, "sY": s.Y, "sW": s.W, "sH": s.H, "sHp": s.HP, "sMaxHp": s.MaxHP, "sLevel": s.Level,
			"sLv": ints(s.Lv[:]), "sOwner": s.Owner, "sOpen": b01(s.Open), "sEvo": s.Evo, "sTrap": s.Trap, "sFacing": s.Facing})
	}
	r.EachCreep(func(id uint16) {
		creeps = append(creeps, fixtureMap{"cId": id, "cX": f64(r.CX[id]), "cY": f64(r.CY[id]), "cKind": r.Kind[id],
			"cHp": r.HP[id], "cFlags": r.Flags[id], "cTarget": r.Target[id], "cFx": r.FX[id]})
	})
	for _, t := range r.Tracers {
		tracers = append(tracers, fixtureMap{"tX0": f64(t.X0), "tY0": f64(t.Y0), "tX1": f64(t.X1), "tY1": f64(t.Y1), "tKind": t.Kind})
	}
	for _, x := range r.Blasts {
		blasts = append(blasts, fixtureMap{"bX": f64(x.X), "bY": f64(x.Y), "bR": f64(x.R), "bKind": x.Kind})
	}
	for _, d := range r.Deaths {
		deaths = append(deaths, fixtureMap{"dX": f64(d.X), "dY": f64(d.Y), "dKind": int(d.Kind)})
	}
	for _, x := range r.Effects {
		effects = append(effects, fixtureMap{"eKind": int(x.Kind), "eX0": f64(x.X0), "eY0": f64(x.Y0), "eX": f64(x.X), "eY": f64(x.Y),
			"eR": f64(x.R), "eLeft": int(math.Ceil(f64(x.Left) * 10)), "eTotal": int(math.Ceil(f64(x.Total) * 10))})
	}
	for _, n := range r.Notes {
		notes = append(notes, fixtureMap{"level": n.Level, "text": n.Text})
	}
	for _, g := range r.Pings {
		pings = append(pings, fixtureMap{"player": g.Player, "x": f64(g.X), "y": f64(g.Y), "kind": int(g.Kind)})
	}
	return fixtureMap{"header": header, "players": players, "sites": sites, "crates": crates, "guns": guns,
		"structs": structs, "creeps": creeps, "tracers": tracers, "blasts": blasts, "deaths": deaths,
		"effects": effects, "notes": notes, "pings": pings}
}

func TestGoldenFrameFixture(t *testing.T) {
	r := fixtureReplica()
	want := frameWant(r) // before the frame drains the events
	var e viewEncoder
	frame := e.frame(r)
	got, err := json.MarshalIndent(fixtureMap{"frame": base64.StdEncoding.EncodeToString(frame), "want": want}, "", " ")
	if err != nil {
		t.Fatal(err)
	}
	got = append(got, '\n')
	old, err := os.ReadFile(frameFixture)
	if os.Getenv("TD_GOLDEN") == "update" || errors.Is(err, fs.ErrNotExist) {
		if err := os.WriteFile(frameFixture, got, 0o644); err != nil {
			t.Fatal(err)
		}
		return
	}
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(old, got) {
		t.Fatalf("the page's frame is not what %s holds: if the change is meant, rewrite it (TD_GOLDEN=update, or delete it and run this test) and make web/src/protocol.ts read it", frameFixture)
	}
}
