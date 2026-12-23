package playtest

import (
	"fmt"
	"math"
	"math/rand/v2"

	"taildefense/internal/game"
	"taildefense/internal/netplay"
)

// Kit arms a playtest's survivors as a late game has them, so the soaks and the fuzzers reach
// what the bots alone never get to: evolved weapons, the legendary blades and their
// evolutions, Worldbreaker, and ultimates and weapon arts used many times a game. 0 is no kit.
//
// Kit k gives every survivor every gun the armory sells, every track full and evolved (gun k's
// branch alternating between survivors, so a game of two has both of every gun's), the
// crowbar the same on a Melee difficulty, every ability and gear at its top, and survivor i
// the blade (k+i)%7 of Blades: the blade granted as a shrine gives it, half the time with a
// second (a pair of katanas, a tempered greatsword), then bought up and evolved at the
// armory, and as many flares as fit. Everything that can be bought is bought, through
// netplay.Exec at the armory. Where a way in passes a lake, a catapult pit goes down on it that
// throws into the water (CatapultByWater), and a bait pit goes down outside the walls
// (BaitByTheGate). An odd kit's team has found the
// radio mast, so its airstrikes are carpet bombing; an even kit's has not, and may yet.
type Kit uint64

// Blades is what a kit puts in a survivor's hands: a blade, its evolution, and Worldbreaker.
// The last is no blade at all, the guns only.
var Blades = [...]struct {
	Kind    game.WeaponKind
	Evo     uint8
	Breaker bool
}{
	{game.WKatana, 1, false}, // Crimson Fang
	{game.WKatana, 2, false}, // Moonlit Edge
	{game.WGreat, 1, false},  // Ashen Colossus
	{game.WGreat, 2, false},  // Stormbreaker
	{game.WGreat, 1, true},   // Ashen Colossus with Worldbreaker
	{game.WGreat, 2, true},   // Stormbreaker with Worldbreaker
	{game.NumWeapons, 0, false},
}

// Blade is the entry of Blades survivor i of kit k gets.
func (k Kit) Blade(i int) int { return int((uint64(k) + uint64(i)) % uint64(len(Blades))) }

// Tally is what an armed game's survivors did with their kit, per player.
type Tally struct {
	Ults    [game.NumWeapons]int // ultimates fired with each weapon in hand
	Arts    [game.NumWeapons]int // weapon arts used with each weapon in hand
	Swaps   int                  // times another weapon was taken in hand while an art was under way
	Breaker int                  // ultimates fired with a greatsword that has Worldbreaker
	Evolved [game.NumWeapons]int // ticks of a wave each weapon was in hand, evolved
	Carpets int                  // carpet bombing runs called
}

// Kit nudges: an armed survivor's ultimate meter fills in ultEvery seconds of a wave on top of
// what fighting charges it, and every rotateEvery seconds of a wave it takes another of its
// weapons in hand (its blade more often than not), so every evolution it carries is fought
// with. In every second weapon art it takes a gun in hand before the art lands, and the blade
// again after it, as a player does who fires while the art comes back (swap).
//
// A short game's waves bring few of the heavies a late game is thick with, the creeps that
// wind up a slam (brutes, maulers, the abomination), and an armed survivor's blows land on
// those differently, a mastered blade's breaking the slam. So in an armed game, every
// heavyEvery seconds of a wave's first heavyWave one is set down heavyFrom to heavyTo tiles
// from a survivor, and every second Worldsplitter's ground is cracked one is set down on the
// cracks, fresh from the dark as a late wave's are, where the next burst finds it winding up.
//
// Only where and when the wave's own creeps come in: while its queue still has creeps to
// come, and on ground game.World.WaveGround allows (inside the fronts' box, with a way in to
// the generator). A heavy set down later, or further out, is not a late wave's: an abomination
// cracked out of the ground by a survivor exploring the map's far edge four minutes into a
// wave walks for minutes and holds the wave past the playtest's clock (Play), a stall of the
// kit's making that looked like the game's.
const (
	ultEvery    = 10
	rotateEvery = 15
	bladeShare  = .6

	heavyEvery     = 8
	heavyWave      = 45
	heavyFrom      = 5
	heavyTo        = 9
	heavyBoss      = 10 // one heavy in this many is an abomination
	heavyMauler    = 3  // and one in this many of the rest a mauler
	heavySpotTries = 8
)

// heavies sets down a late game's heavies in an armed game (see heavyEvery).
func (s *Session) heavies() {
	w := s.W
	if s.Kit == 0 || w.Phase != game.PhaseWave || w.Tick%game.TickRate != 0 || w.QueueHead >= len(w.Queue) {
		return
	}
	for i := range w.Effects {
		e := &w.Effects[i]
		if e.Kind != game.EffFissure {
			continue
		}
		// One that lives through a burst or two, as a late wave's brute does: an abomination
		// or a mauler.
		k := game.CMauler
		if s.rng.IntN(2) == 0 {
			k = game.CBoss
		}
		u := s.rng.Float32()
		s.heavy(k, e.X0+(e.X-e.X0)*u, e.Y0+(e.Y-e.Y0)*u, 1, e.R)
		return
	}
	if w.WaveTime > heavyWave || w.Tick%(heavyEvery*game.TickRate) != 0 {
		return
	}
	k := game.CBrute
	switch {
	case s.rng.IntN(heavyBoss) == 0:
		k = game.CBoss
	case s.rng.IntN(heavyMauler) == 0:
		k = game.CMauler
	}
	if p := w.Players[s.rng.IntN(len(w.Players))]; p.Alive {
		s.heavy(k, p.X, p.Y, heavyFrom, heavyTo)
	}
}

// heavy sets down a creep of kind k on open ground a wave's creep could come in on, from to
// to tiles from x, y, and keeps its id in s.planted.
func (s *Session) heavy(k game.CreepKind, x, y, from, to float32) {
	w := s.W
	for range heavySpotTries {
		ang := s.rng.Float64() * 2 * math.Pi
		r := float64(from) + s.rng.Float64()*float64(to-from)
		hx, hy := x+float32(r*math.Cos(ang)), y+float32(r*math.Sin(ang))
		if hx < 1 || hy < 1 || int(hx) >= w.W-1 || int(hy) >= w.H-1 || !game.CanStand(w, hx, hy) || !w.WaveGround(hx, hy) {
			continue
		}
		if w.SpawnCreep(k, hx, hy) {
			if s.planted == nil {
				s.planted = map[uint16]bool{}
			}
			s.planted[w.Creeps[len(w.Creeps)-1].ID] = true
		}
		return
	}
}

// forget drops from s.planted the heavies that have died, so an id the world gives again to
// a creep of the wave is not taken for the kit's.
func (s *Session) forget() {
	if len(s.planted) == 0 {
		return
	}
	var alive [game.MaxCreeps]bool
	for i := range s.W.Creeps {
		alive[s.W.Creeps[i].ID] = true
	}
	for id := range s.planted {
		if !alive[id] {
			delete(s.planted, id)
		}
	}
}

// Arm walks every survivor to the armory and arms them with kit k, playing the ticks the walk
// takes. It fails on a purchase refused, which is a broken rule or a broken kit.
func (s *Session) Arm(k Kit) error {
	if k == 0 {
		return nil
	}
	w := s.W
	s.Kit = k
	s.Tally = make([]Tally, len(w.Players))
	s.stances = make([]stance, len(w.Players))
	s.rng = rand.New(rand.NewPCG(uint64(k), w.Seed))
	w.Carpet = w.Carpet || k%2 == 1
	gold := make([]int32, len(w.Players))
	for i, p := range w.Players {
		gold[i] = p.Gold
		p.Gold = 1 << 24
		// What only a shrine gives: the blade, and a second of it.
		if b := Blades[k.Blade(i)]; b.Kind < game.NumWeapons {
			p.Weapons[b.Kind] = game.WeaponState{Owned: true, Ammo: game.Weapons[b.Kind].Mag, Dual: s.rng.IntN(2) == 0}
		}
	}
	a := &w.Structs[w.Armory]
	for i := range w.Players {
		_ = s.Do(uint8(i), netplay.Cmd{Op: netplay.OpMove, X: a.CX() + float32(i%3-1), Y: a.CY() + float32(a.H)/2 + 1})
	}
	for t := 0; ; t++ {
		at := true
		for _, p := range w.Players {
			at = at && w.AtArmory(p)
		}
		if at {
			break
		}
		if t > 60*game.TickRate {
			return fmt.Errorf("kit %d: the survivors did not reach the armory in a minute", k)
		}
		if err := s.Step(); err != nil {
			return err
		}
	}
	for i, p := range w.Players {
		if err := s.arm(uint8(i), p); err != nil {
			return fmt.Errorf("kit %d, survivor %d: %w", k, i, err)
		}
		p.Gold = gold[i]
	}
	if _, err := s.CatapultByWater(); err != nil {
		return err
	}
	_, err := s.BaitByTheGate()
	return err
}

// arm buys survivor pl everything kit s.Kit gives it.
func (s *Session) arm(pl uint8, p *game.Player) error {
	k := s.Kit
	do := func(c netplay.Cmd) error {
		if err := s.Do(pl, c); err != nil {
			return fmt.Errorf("%+v: %w", c, err)
		}
		return nil
	}
	full := func(kind game.WeaponKind, branch uint8) error {
		for t := range game.NumTracks {
			for p.Weapons[kind].Lv[t] < game.MaxLevel {
				if err := do(netplay.Cmd{Op: netplay.OpUpgrade, A: uint8(kind), B: uint8(t)}); err != nil {
					return err
				}
			}
		}
		return do(netplay.Cmd{Op: netplay.OpEvolveWeapon, A: uint8(kind), B: branch})
	}
	for kind := range game.NumWeapons {
		if !kind.Sold() && kind != game.WCrowbar {
			continue
		}
		if kind == game.WCrowbar && !p.Weapons[kind].Owned {
			continue // only a Melee difficulty starts with it, and nobody sells it
		}
		if !p.Weapons[kind].Owned {
			if err := do(netplay.Cmd{Op: netplay.OpBuyWeapon, A: uint8(kind)}); err != nil {
				return err
			}
		}
		if err := full(kind, 1+uint8((uint64(kind)+uint64(pl)+uint64(k))%2)); err != nil {
			return err
		}
		if kind.Paired() && s.rng.IntN(2) == 0 {
			p.Weapons[kind].Dual = true // a second one is only ever found
		}
	}
	if b := Blades[k.Blade(int(pl))]; b.Kind < game.NumWeapons {
		if err := full(b.Kind, b.Evo); err != nil {
			return err
		}
		if b.Breaker {
			if err := do(netplay.Cmd{Op: netplay.OpEvolveWeapon, A: uint8(game.WGreat), B: 3}); err != nil {
				return err
			}
		}
		if err := do(netplay.Cmd{Op: netplay.OpSelect, A: uint8(b.Kind)}); err != nil {
			return err
		}
	}
	_, _, flares := game.FlareInfo()
	for p.Flares < flares {
		if err := do(netplay.Cmd{Op: netplay.OpBuyFlare}); err != nil {
			return err
		}
	}
	for a := 1; a < game.NumAbilities; a++ {
		for p.Abil[a].Lv < game.AbilityTop(a, s.W.Carpet) {
			if err := do(netplay.Cmd{Op: netplay.OpBuyAbility, A: uint8(a)}); err != nil {
				return err
			}
		}
	}
	for g := range game.NumGear {
		for p.Gear[g] < game.MaxLevel {
			if err := do(netplay.Cmd{Op: netplay.OpGear, A: uint8(g)}); err != nil {
				return err
			}
		}
	}
	return nil
}

// charge fills armed survivors' ultimate meters a tick's worth, as fighting does, while a
// wave is on.
func (s *Session) charge() {
	if s.Kit == 0 || s.W.Phase != game.PhaseWave {
		return
	}
	for _, p := range s.W.Players {
		if p.Alive && p.BuffLeft <= 0 {
			p.Ult = min(p.Ult+game.Dt/ultEvery, 1)
		}
		// A gun in hand only while an art is under way (swap) is not fought with.
		if ws := &p.Weapons[p.Cur]; p.Alive && ws.Evo != 0 && p.Art == game.ArtNone {
			s.Tally[p.ID].Evolved[p.Cur]++
		}
	}
}

// stance is what swap knows of a survivor's weapon arts.
type stance struct {
	arts     int             // begun so far
	on       bool            // one is under way
	from, to game.WeaponKind // the weapon it was begun with and the gun taken in hand, the same for none
}

// swap has armed survivors take a gun in hand in every second art they begin, each time the next
// they own, and what they began it with once it has landed.
func (s *Session) swap() {
	if s.Kit == 0 {
		return
	}
	for i, p := range s.W.Players {
		st := &s.stances[i]
		switch on := p.Art != game.ArtNone; {
		case on && !st.on:
			st.on, st.from, st.to = true, p.Cur, p.Cur
			if st.arts++; st.arts%2 == 0 {
				continue
			}
			for n := range game.NumWeapons {
				k := (game.WeaponKind(st.arts/2) + n) % game.NumWeapons
				if !k.Sold() || !p.Weapons[k].Owned {
					continue
				}
				if s.Do(uint8(i), netplay.Cmd{Op: netplay.OpSelect, A: uint8(k)}) == nil {
					st.to = k
					s.Tally[i].Swaps++
				}
				break
			}
		case !on && st.on:
			st.on = false
			if st.to != st.from && p.Alive && p.Cur == st.to {
				_ = s.Do(uint8(i), netplay.Cmd{Op: netplay.OpSelect, A: uint8(st.from)})
			}
		}
	}
}

// rotate puts another weapon in armed survivors' hands every rotateEvery seconds of a wave,
// each on its own beat, through the command path.
func (s *Session) rotate() {
	w := s.W
	if s.Kit == 0 || w.Phase != game.PhaseWave {
		return
	}
	for i, p := range w.Players {
		if !p.Alive || (w.Tick+uint32(i)*game.TickRate*rotateEvery/uint32(len(w.Players)))%(rotateEvery*game.TickRate) != 0 {
			continue
		}
		var owned []game.WeaponKind
		blade := game.NumWeapons
		for k := range game.NumWeapons {
			if p.Weapons[k].Owned {
				owned = append(owned, k)
				if k.Legendary() {
					blade = k
				}
			}
		}
		next := owned[s.rng.IntN(len(owned))]
		if blade < game.NumWeapons && s.rng.Float32() < bladeShare {
			next = blade
		}
		_ = s.Do(uint8(i), netplay.Cmd{Op: netplay.OpSelect, A: uint8(next)})
	}
}
