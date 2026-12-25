package game

import (
	"errors"
	"fmt"
	"math"
	"strings"
)

// PlayerRadius is the half-width of a survivor's collision box.
const PlayerRadius = .3

// Blocker answers what is at a tile, for movement. The host answers from the World, a client
// from its replica, so prediction and the host agree on what is in the way.
type Blocker interface {
	At(x, y int) Tile
	StructKindAt(x, y int) StructKind
}

// StructKindAt is the kind of structure on a tile, SNone when there is none.
func (w *World) StructKindAt(x, y int) StructKind {
	if si := w.StructAt(x, y); si >= 0 {
		return w.Structs[si].Kind
	}
	return SNone
}

// CanStand reports whether a survivor fits at x, y: no solid ground and no structure under
// any corner of its box, gates and traps excepted.
func CanStand(b Blocker, x, y float32) bool {
	for _, c := range [4][2]float32{{-PlayerRadius, -PlayerRadius}, {PlayerRadius, -PlayerRadius}, {-PlayerRadius, PlayerRadius}, {PlayerRadius, PlayerRadius}} {
		tx, ty := int(math.Floor(float64(x+c[0]))), int(math.Floor(float64(y+c[1])))
		if b.At(tx, ty).Solid() {
			return false
		}
		if k := b.StructKindAt(tx, ty); k != SNone && k != SGate && !Structs[k].Floor {
			return false
		}
	}
	if wb, ok := b.(wreckBlocker); ok && wb.wreckAt(x, y) {
		return false
	}
	return true
}

// stops reports whether tile tx, ty stops a survivor: solid ground, or a structure that is
// neither a gate nor a floor, as CanStand has it.
func stops(b Blocker, tx, ty int) bool {
	if b.At(tx, ty).Solid() {
		return true
	}
	k := b.StructKindAt(tx, ty)
	return k != SNone && k != SGate && !Structs[k].Floor
}

// sweptClear reports whether a survivor can be carried in a straight line from x0, y0 to
// x1, y1 without its box touching anything on the way. Every tile that stops a survivor is
// grown by the box's half-width and held against the whole segment, so no corner falls
// between two samples; wrecks, which are off the grid, are sampled every .05 tiles, and the
// end must be standable.
func sweptClear(b Blocker, x0, y0, x1, y1 float32) bool {
	const r, eps = PlayerRadius, 1e-3
	dx, dy := x1-x0, y1-y0
	for ty := int(math.Floor(float64(min(y0, y1) - r - eps))); ty <= int(math.Floor(float64(max(y0, y1)+r+eps))); ty++ {
		for tx := int(math.Floor(float64(min(x0, x1) - r - eps))); tx <= int(math.Floor(float64(max(x0, x1)+r+eps))); tx++ {
			if stops(b, tx, ty) && segmentMeetsBox(x0, y0, dx, dy, float32(tx)-r-eps, float32(ty)-r-eps, float32(tx+1)+r+eps, float32(ty+1)+r+eps) {
				return false
			}
		}
	}
	if wb, ok := b.(wreckBlocker); ok {
		d := sqrt32(dx*dx + dy*dy)
		n := int(d/.05) + 1
		for s := 1; s < n; s++ {
			t := float32(s) / float32(n)
			if wb.wreckAt(x0+dx*t, y0+dy*t) {
				return false
			}
		}
	}
	return CanStand(b, x1, y1)
}

// segmentMeetsBox reports whether the segment from x0, y0 along dx, dy meets the box from
// bx0, by0 to bx1, by1 (Liang-Barsky).
func segmentMeetsBox(x0, y0, dx, dy, bx0, by0, bx1, by1 float32) bool {
	lo, hi := float32(0), float32(1)
	for _, e := range [4][2]float32{{-dx, x0 - bx0}, {dx, bx1 - x0}, {-dy, y0 - by0}, {dy, by1 - y0}} {
		p, q := e[0], e[1]
		if p == 0 {
			if q < 0 {
				return false
			}
			continue
		}
		t := q / p
		if p < 0 {
			lo = max(lo, t)
		} else {
			hi = min(hi, t)
		}
		if lo > hi {
			return false
		}
	}
	return true
}

// Move slides a survivor from x, y by dx, dy, one axis at a time so it glides along walls.
func Move(b Blocker, x, y, dx, dy float32) (float32, float32) {
	if CanStand(b, x+dx, y) {
		x += dx
	}
	if CanStand(b, x, y+dy) {
		y += dy
	}
	return x, y
}

// Join adds a player, or reconnects the one with the same login, who keeps their gold and
// loadout. A newcomer to a game whose MaxPlayers slots are all taken gets the slot of the
// player who has been gone longest, if anyone has left: a fresh survivor under that ID, who
// inherits only what was built from it. The game is full when everyone in it is connected.
func (w *World) Join(name, login string) (*Player, error) {
	for _, p := range w.Players {
		if p.Login == login {
			if p.Connected {
				return nil, fmt.Errorf("%s is already in this game", login)
			}
			p.Connected = true
			p.Name = name
			p.lastAct = w.Tick
			w.note(0, "%s is back", name)
			return p, nil
		}
	}
	id := len(w.Players)
	if id >= MaxPlayers {
		id = w.longestGone()
		if id < 0 {
			return nil, fmt.Errorf("the game is full (%d players)", MaxPlayers)
		}
	}
	p := &Player{ID: uint8(id), Name: name, Login: login, Connected: true, lastAct: w.Tick, Look: w.dealLook(id), TauntLines: DefaultTauntLines}
	w.resetPlayer(p)
	if id < len(w.Players) {
		w.Players[id] = p
	} else {
		w.Players = append(w.Players, p)
	}
	w.note(0, "%s joined as %s", name, p.Archetype())
	return p, nil
}

// longestGone is the slot of the player who left first of those not connected, -1 if
// everyone is.
func (w *World) longestGone() int {
	best := -1
	for i, p := range w.Players {
		if !p.Connected && (best < 0 || p.leftAt < w.Players[best].leftAt) {
			best = i
		}
	}
	return best
}

func (w *World) resetPlayer(p *Player) {
	p.Gold = w.diff().Start
	p.Weapons = [NumWeapons]WeaponState{}
	p.Cur = WPistol
	if w.diff().Melee || w.Mode == ModeBlades {
		p.Cur = WCrowbar
	}
	p.Picking = w.Mode == ModeBlades
	p.Weapons[p.Cur] = WeaponState{Owned: true, Ammo: Weapons[p.Cur].Mag}
	p.Gear = [NumGear]uint8{}
	p.Medkits, p.Heal = 1, 0
	p.Flares, p.flareFree = 0, 0
	p.Offer, p.OfferLeft, p.DeeperSite, p.DeeperLeft, p.Wounds = [2]WeaponKind{}, 0, 0, 0, 0
	p.Goggles = false
	p.MaxHP = p.baseHP()
	p.Kills, p.Damage, p.Tally = 0, 0, Tally{}
	p.Ready = false
	p.Abil = [NumAbilities]AbilityState{}
	for i, a := range Abilities {
		if a.Always {
			p.Abil[i].Lv = 1
		}
	}
	w.respawn(p)
	n := float32(p.ID)
	p.X, p.Y = w.standNear(w.CoreX-3+n, w.CoreY+3.8)
}

// Leave marks a player gone. They stay in the roster so a reconnect picks up where they were,
// until a newcomer to a full game takes their slot (Join).
func (w *World) Leave(p *Player) {
	p.Connected = false
	p.held, p.fly = false, 0 // let go of, or come down where they are: nothing steps them while gone
	p.leftAt = w.Tick
	p.Firing = false
	p.Sprint = false
	if w.Paused == int8(p.ID) {
		w.Paused = -1
		w.note(0, "%s left, so the game goes on", p.Name)
	}
	p.Ready = false
	w.note(0, "%s left", p.Name)
}

// Errors a command can return; the client shows them as a toast.
var (
	errNotAtArmory = errors.New("go to the armory to buy (the gold building next to the generator)")
	errBroke       = errors.New("not enough gold")
	errMaxed       = errors.New("already at the maximum level")
	errOver        = errors.New("the game is over")
)

func (w *World) atArmory(p *Player) bool {
	a := &w.Structs[w.Armory]
	dx, dy := a.CX()-p.X, a.CY()-p.Y
	return p.Alive && dx*dx+dy*dy <= ShopRadius*ShopRadius
}

// AtArmory reports whether the player can shop right now.
func (w *World) AtArmory(p *Player) bool { return w.atArmory(p) }

func (w *World) pay(p *Player, cost int32) error {
	if p.Gold < cost {
		return fmt.Errorf("%w: need %d, have %d", errBroke, cost, p.Gold)
	}
	p.Gold -= cost
	return nil
}

// BuyWeapon buys a weapon and switches to it.
func (w *World) BuyWeapon(p *Player, k WeaponKind) error {
	if !k.Sold() || !w.allows(k) {
		return errors.New("the armory does not sell that")
	}
	if !w.atArmory(p) {
		return errNotAtArmory
	}
	ws := &p.Weapons[k]
	if ws.Owned {
		return fmt.Errorf("you already own the %s", Weapons[k].Name)
	}
	if err := w.pay(p, w.Diff.WeaponPrice(k)); err != nil {
		return err
	}
	*ws = WeaponState{Owned: true, Ammo: Weapons[k].Mag}
	p.Cur = k
	return nil
}

// Upgrade raises one track of an owned weapon.
func (w *World) Upgrade(p *Player, k WeaponKind, t Track) error {
	if k >= NumWeapons || t >= NumTracks {
		return errors.New("no such upgrade")
	}
	if !w.atArmory(p) {
		return errNotAtArmory
	}
	ws := &p.Weapons[k]
	if !ws.Owned {
		return fmt.Errorf("buy the %s first", Weapons[k].Name)
	}
	if ws.Lv[t] >= MaxLevel {
		return errMaxed
	}
	if err := w.pay(p, w.Diff.UpgradeCost(k, ws.Lv[t])); err != nil {
		return err
	}
	ws.Lv[t]++
	if t == TrackHandling && ws.Reload <= 0 {
		ws.Ammo = ws.Stats(k).Mag
	}
	w.note(NoteBrief, "%s upgraded their %s's %s to %d", p.Name, Weapons[k].Name, TrackNames[t], ws.Lv[t])
	return nil
}

// BuyGear raises a gear level.
func (w *World) BuyGear(p *Player, g Gear) error {
	if g >= NumGear {
		return errors.New("no such gear")
	}
	if !w.atArmory(p) {
		return errNotAtArmory
	}
	if p.Gear[g] >= MaxLevel {
		return errMaxed
	}
	if err := w.pay(p, w.Diff.GearCost(g, p.Gear[g])); err != nil {
		return err
	}
	p.Gear[g]++
	if g == GearArmor {
		p.MaxHP += 25
		p.heal(25)
	}
	w.note(NoteBrief, "%s upgraded their %s to %d", p.Name, strings.ToLower(GearNames[g]), p.Gear[g])
	return nil
}

// Medkits: bought at the armory, found in places with a first-aid kit, and used one at a
// time; a medkit heals medkitHeal of max HP over medkitTime seconds unless a hit cuts it short.
const (
	medkitHeal = .4
	medkitTime = 3
	medkitMax  = 3
	medkitCost = 60
)

// MedkitInfo is the medkit's numbers, for the client.
func MedkitInfo() (heal, time float32, max uint8, cost int32) {
	return medkitHeal, medkitTime, medkitMax, medkitCost
}

// BuyMedkit sells the player one medkit.
func (w *World) BuyMedkit(p *Player) error {
	if !w.atArmory(p) {
		return errNotAtArmory
	}
	if p.Medkits >= p.MedkitMax() {
		return fmt.Errorf("you carry %d medkits already, as many as fit", p.MedkitMax())
	}
	if err := w.pay(p, medkitCost); err != nil {
		return err
	}
	p.Medkits++
	return nil
}

// Night vision goggles: bought once at the armory, kept through being downed, and worn in
// place of the flashlight; at night the wearer sees as far as by day (see sight).
const gogglesCost = 3000

// GogglesCost is what the goggles cost, for the client.
func GogglesCost() int32 { return gogglesCost }

// BuyGoggles sells the player night vision goggles.
func (w *World) BuyGoggles(p *Player) error {
	switch {
	case !w.atArmory(p):
		return errNotAtArmory
	case p.Goggles:
		return errors.New("you wear night vision goggles already")
	case w.diff().Dark <= 0:
		return errors.New("there is no night to see through on this difficulty")
	}
	if err := w.pay(p, gogglesCost); err != nil {
		return err
	}
	p.Goggles = true
	return nil
}

// UseMedkit starts healing with one of the player's medkits.
func (w *World) UseMedkit(p *Player) error {
	switch {
	case !p.Alive:
		return errors.New("you are down")
	case p.Medkits == 0:
		return errors.New("no medkits; buy them at the armory")
	case p.Heal > 0:
		return errors.New("already patching up")
	case p.HP >= p.MaxHP && p.Wounds == 0:
		return errors.New("you are not hurt")
	}
	p.Medkits--
	p.Heal = medkitTime
	return nil
}

// Select switches weapon.
func (w *World) Select(p *Player, k WeaponKind) error {
	if k >= NumWeapons || !p.Weapons[k].Owned {
		return errors.New("you do not own that weapon; buy it at the armory")
	}
	p.Cur = k
	return nil
}

// Reload starts a reload of the current weapon.
func (w *World) Reload(p *Player) {
	ws := &p.Weapons[p.Cur]
	if st := ws.Stats(p.Cur); ws.Reload <= 0 && ws.Ammo < st.Mag {
		ws.Reload = tunedTimer(st.Reload * p.ReloadMul())
	}
}

// SetReady marks a player ready to start the next wave early.
func (w *World) SetReady(p *Player, ready bool) {
	p.Ready = ready
}

// CanBuild reports why the player cannot build at tile x, y right now, or nil.
func (w *World) CanBuild(p *Player, k StructKind, x, y int) error {
	return w.canBuild(p, k, x, y, true)
}

// CanBuildFrom is CanBuild from wherever p stands: whether p could build k at x, y on walking
// there, for a bot choosing its ground before it goes.
func (w *World) CanBuildFrom(p *Player, k StructKind, x, y int) error {
	return w.canBuild(p, k, x, y, false)
}

// canBuild is CanBuild; near also asks that the player be standing close enough.
func (w *World) canBuild(p *Player, k StructKind, x, y int, near bool) error {
	d := Structs[k]
	if d.Price == 0 {
		return errors.New("that cannot be built")
	}
	if w.Phase == PhaseOver {
		return errOver
	}
	// x, y is the top-left tile of its footprint: one tile, or a trap's three by three.
	fw, fh := int(d.W), int(d.H)
	if x < 1 || y < 1 || x+fw > w.W-1 || y+fh > w.H-1 {
		return errors.New("cannot build there")
	}
	for ty := y; ty < y+fh; ty++ {
		for tx := x; tx < x+fw; tx++ {
			if w.Terrain[ty*w.W+tx].Solid() {
				return errors.New("cannot build there")
			}
			if w.structAt[ty*w.W+tx] >= 0 || w.floorAt[ty*w.W+tx] >= 0 {
				return errors.New("something is already built there")
			}
		}
	}
	mx, my := float32(x)+float32(fw)/2, float32(y)+float32(fh)/2 // the footprint's middle
	cx, cy := mx-w.CoreX-.5, my-w.CoreY-.5
	if cx*cx+cy*cy > BuildRadius*BuildRadius {
		return fmt.Errorf("too far from the generator to build (stay within %d tiles)", BuildRadius)
	}
	// The pad lies out past the build ring at night, so this never gives an unfound pad away.
	for ty := y; ty < y+fh; ty++ {
		for tx := x; tx < x+fw; tx++ {
			if w.onPad(tx, ty) {
				return errors.New("keep the helipad clear: the evac Huey lands there")
			}
		}
	}
	// Reach is to the nearest tile of a footprint, as it is to a one-tile one's middle.
	if px, py := clampf(p.X, float32(x)+.5, float32(x+fw)-.5)-p.X, clampf(p.Y, float32(y)+.5, float32(y+fh)-.5)-p.Y; near && px*px+py*py > (buildReach+1)*(buildReach+1) {
		return errors.New("too far away; walk closer")
	}
	if !d.Floor {
		// A trap goes down under whoever stands there: it stops nobody. Anything else does not
		// go up on a survivor, there or not, up or down: one who left comes back where they
		// stood, one who is down is revived where they lie. Only those aboard the Huey are off
		// the map.
		for _, o := range w.Players {
			if !o.Aboard && math.Abs(float64(o.X-mx)) < float64(fw)/2+PlayerRadius && math.Abs(float64(o.Y-my)) < float64(fh)/2+PlayerRadius {
				return errors.New("someone is standing there")
			}
		}
		if w.nearestCreep(mx, my, 1) >= 0 {
			return errors.New("a creep is in the way")
		}
	}
	if d.Tier > w.Tier {
		return fmt.Errorf("the %s needs the generator at tier %s", d.Name, TierNames[d.Tier])
	}
	if price := p.Price(k); p.Gold < price {
		return fmt.Errorf("%w: need %d, have %d", errBroke, price, p.Gold)
	}
	return nil
}

// Build places a structure owned by the player.
func (w *World) Build(p *Player, k StructKind, x, y int) error { return w.BuildFacing(p, k, x, y, 0) }

// BuildFacing places a structure owned by the player, turned to facing (0 to 7) if its kind is
// placed facing a way.
func (w *World) BuildFacing(p *Player, k StructKind, x, y int, facing uint8) error {
	if k >= NumStructKinds {
		return errors.New("no such building")
	}
	if err := w.CanBuild(p, k, x, y); err != nil {
		return err
	}
	p.Gold -= p.Price(k)
	si := w.place(k, x, y, int8(p.ID))
	if Structs[k].Facing {
		w.Structs[si].Facing = facing & 7
	}
	p.Tally.Built++
	return nil
}

// repairCost is the gold mending s to full costs, rounded up.
func repairCost(s *Structure) int32 {
	return int32(math.Ceil(float64((s.MaxHP - s.HP) * RepairRate(s))))
}

// FixAll is the base put back in one go, between waves or in one: every ghost of a structure
// the creeps destroyed is rebuilt where it stood, at its price and its first level, and then
// everything damaged is mended, wherever the survivor stands, at what repairing it would cost.
// What the gold does not stretch to is left; a ghost whose ground is taken, by a creep or a
// survivor, stays a ghost. It is refused only when the game is over, where building is, and to
// a survivor who is down, and while the team waits for it: one that rebuilt or mended anything,
// short of gold for the rest or not, makes everyone wait the difficulty's Fix seconds, in a wave,
// a break or the evac alike (FixWait). The generator is left unmended while it waits for its
// last hit to be CoreRepairWait seconds old; a press with only that to do is refused, and
// starts no wait. It returns how many were rebuilt and mended.
func (w *World) FixAll(p *Player) (rebuilt, mended int, err error) {
	if w.Phase == PhaseOver {
		return 0, 0, errOver
	}
	if !p.Alive {
		return 0, 0, errors.New("you are down")
	}
	if wait := w.FixWait(); wait > 0 {
		return 0, 0, fmt.Errorf("rebuild all is ready in %ds", int(math.Ceil(float64(wait))))
	}
	short := false
	for i := range w.Structs {
		s := &w.Structs[i]
		if !s.Ghost {
			continue
		}
		k, x, y, owner, open := s.Kind, int(s.X), int(s.Y), s.Owner, s.Open
		if e := w.canBuild(p, k, x, y, false); e != nil {
			short = short || errors.Is(e, errBroke)
			continue
		}
		s.Ghost = false
		p.Gold -= p.Price(k)
		w.Structs[w.place(k, x, y, owner)].Open = open // a gate comes back as it stood
		p.Tally.Built++
		rebuilt++
	}
	held := false // the generator was left unmended, hit too lately to repair
	for i := range w.Structs {
		s := &w.Structs[i]
		if !s.Alive || s.mended() {
			continue
		}
		if i == w.Core && w.CoreFixWait() > 0 {
			held = true
			continue
		}
		c := repairCost(s)
		if p.Gold < c {
			short = true
			continue
		}
		p.Gold -= c
		s.HP = s.MaxHP
		mended++
	}
	if rebuilt == 0 && mended == 0 {
		if short {
			return 0, 0, fmt.Errorf("%w to rebuild or repair anything", errBroke)
		}
		if held {
			return 0, 0, w.errCoreHit()
		}
		return 0, 0, errors.New("nothing to rebuild or repair")
	}
	if short {
		w.toast(p, 2, "not enough gold for the rest")
	}
	if held {
		w.toast(p, 2, "the generator is under attack: not repaired")
	}
	w.FixAt = w.Tick + uint32(math.Round(float64(w.diff().Fix*TickRate)))
	return rebuilt, mended, nil
}

// FixWait is how many seconds the team waits before Rebuild all can be used again; 0 when it
// can.
func (w *World) FixWait() float32 {
	if w.FixAt <= w.Tick {
		return 0
	}
	return float32(w.FixAt-w.Tick) / TickRate
}

// FixCost is what FixAll would cost p now, the gold allowing: every ghost rebuilt and every
// damaged structure mended, at the price building and repairing them one by one would take.
// A ghost whose ground is taken is counted, though FixAll would leave it; the generator is not
// while FixAll would leave it (CoreFixWait).
func (w *World) FixCost(p *Player) int32 {
	var cost int32
	for i := range w.Structs {
		s := &w.Structs[i]
		if s.Ghost {
			cost += p.Price(s.Kind)
		} else if s.Alive && !s.mended() && (i != w.Core || w.CoreFixWait() == 0) {
			cost += repairCost(s)
		}
	}
	return cost
}

// UpgradeStruct raises one of a turret's tracks, or a wall's or gate's level (t unused).
func (w *World) UpgradeStruct(p *Player, si int, t Track) error {
	if si < 0 || si >= len(w.Structs) || !w.Structs[si].Alive {
		return errors.New("nothing to upgrade there")
	}
	s := &w.Structs[si]
	if !Upgradable(s.Kind) {
		return fmt.Errorf("a %s cannot be upgraded; right-click it to repair", Structs[s.Kind].Name)
	}
	if Structs[s.Kind].Turret {
		if t >= NumTracks {
			return errors.New("no such track")
		}
		if s.Lv[t] >= MaxLevel {
			return errMaxed
		}
		if err := w.pay(p, TurretUpgradeCost(s.Kind, s.Lv[t])); err != nil {
			return err
		}
		s.Lv[t]++
		w.note(NoteBrief, "%s upgraded a %s's %s to %d", p.Name, Structs[s.Kind].Name, TurretTrackNames[t], s.Lv[t])
	} else {
		if s.Level >= MaxStructLevel {
			return errMaxed
		}
		if err := w.pay(p, StructUpgradeCost(s.Kind, s.Level)); err != nil {
			return err
		}
		w.note(NoteBrief, "%s upgraded a %s to level %d", p.Name, Structs[s.Kind].Name, s.Level+1)
	}
	s.Level++
	grow := Structs[s.Kind].HP * StructGrowth(s.Kind)
	s.MaxHP += grow
	s.HP += grow
	return nil
}

// SellFraction is the share of what went into a structure that selling it returns, at full
// health; a damaged one returns that much less.
const SellFraction = .5

// Spent is the gold that went into s: its price and every upgrade bought on it.
func Spent(s *Structure) int32 {
	spent := Structs[s.Kind].Price
	if s.Evo != 0 {
		spent += Structs[s.Kind].Price
	}
	if Structs[s.Kind].Turret {
		for _, lv := range s.Lv {
			for l := range lv {
				spent += TurretUpgradeCost(s.Kind, l)
			}
		}
	} else {
		for l := uint8(1); l < s.Level; l++ {
			spent += StructUpgradeCost(s.Kind, l)
		}
	}
	return spent
}

// SellValue is what selling s would return.
func SellValue(s *Structure) int32 {
	return int32(float32(Spent(s)) * SellFraction * s.HP / s.MaxHP)
}

// Sell removes a structure for half of what went into it, the gold going to whoever sells it.
// Anyone may sell anything but the core and the armory, a teammate's building too, so one who
// has left or is busy elsewhere doesn't pin the base's shape; the team hears of it.
func (w *World) Sell(p *Player, si int) (int32, error) {
	if si < 0 || si >= len(w.Structs) || !w.Structs[si].Alive {
		return 0, errors.New("nothing to sell there")
	}
	s := &w.Structs[si]
	if s.Kind == SCore || s.Kind == SArmory {
		return 0, errors.New("that cannot be sold")
	}
	refund := SellValue(s)
	p.Gold += refund
	if s.Owner >= 0 && s.Owner != int8(p.ID) {
		for _, o := range w.Players {
			if int8(o.ID) == s.Owner {
				w.note(1, "%s sold %s's %s", p.Name, o.Name, Structs[s.Kind].Name)
			}
		}
	}
	w.remove(si)
	return refund, nil
}

// Give sends g of p's gold to the survivor with id to, anywhere and at any time: gold is
// personal, and this is how a team puts it where it is needed. The team sees it in the log,
// the one given to as a toast.
func (w *World) Give(p *Player, to int, g int32) error {
	if to < 0 || to >= len(w.Players) || to == int(p.ID) {
		return errors.New("no one to give gold to")
	}
	o := w.Players[to]
	if !o.Connected {
		return fmt.Errorf("%s is away", o.Name)
	}
	if g <= 0 {
		return errors.New("give how much?")
	}
	if p.Gold < g {
		return fmt.Errorf("%w: have %d", errBroke, p.Gold)
	}
	p.Gold -= g
	o.Gold += g
	w.note(NoteBrief, "%s gave %s %d gold", p.Name, o.Name, g)
	w.toast(o, 1, "%s gave you %d gold", p.Name, g)
	return nil
}

// Restart begins a new game with the players connected now, everything reset, on the map of
// seed: the world's own seed deals the same map again. Those who left are not carried over, so
// their slots are free; the rest are numbered again from 0 in the order they were, and the
// host finds each of its players in the new game by login.
func (w *World) Restart(seed uint64) *World {
	nw := NewGameEvac(seed, w.Diff, w.EvacMode)
	nw.FogOfWar = w.FogOfWar
	nw.Mode = w.Mode
	nw.Wipe = w.Wipe
	nw.SecondLoot = w.SecondLoot
	nw.LastWave = w.LastWave
	nw.TauntCool = w.TauntCool
	for _, p := range w.Players {
		if !p.Connected {
			continue
		}
		np := &Player{ID: uint8(len(nw.Players)), Name: p.Name, Login: p.Login, Connected: true, Bot: p.Bot, Look: p.Look, TauntLines: p.TauntLines}
		nw.resetPlayer(np)
		nw.Players = append(nw.Players, np)
	}
	nw.note(1, "a new game begins  ·  wave 1 once everyone is ready")
	return nw
}

// TogglePause stops the game for everyone, or starts it again; any player may do either.
// Nothing moves while it is paused, but chat still works.
func (w *World) TogglePause(p *Player) {
	if w.Paused >= 0 {
		w.Paused = -1
		w.note(0, "%s resumed the game", p.Name)
		return
	}
	w.Paused = int8(p.ID)
	w.note(0, "%s paused the game", p.Name)
}

// Touch marks p as playing: any command does.
func (w *World) Touch(p *Player) { p.lastAct = w.Tick }

// idleAfter is how long a player may go without a command before the waves stop counting them.
const idleAfter = 90 * TickRate

// active is how many players are connected and playing, at least one.
func (w *World) active() int {
	n := 0
	for _, p := range w.Players {
		if p.Connected && w.Tick-p.lastAct < idleAfter {
			n++
		}
	}
	return max(n, 1)
}

// ArchetypeNames are the survivor outfits, in the order of the look's low bits. The client
// draws them; the host only deals them out.
var ArchetypeNames = [...]string{"paramedic", "mechanic", "hunter", "student", "builder", "nurse", "biker", "farmer", "ex-soldier", "office worker"}

// Archetypes is how many there are.
const Archetypes = len(ArchetypeNames)

// Archetype is p's outfit, "a paramedic".
func (p *Player) Archetype() string {
	n := ArchetypeNames[int(p.Look&15)%Archetypes]
	if strings.ContainsRune("aeiou", rune(n[0])) {
		return "an " + n
	}
	return "a " + n
}

// dealLook picks what a new survivor looks like. The bits are read by the client:
//
//	0-3 archetype, 4-6 skin tone, 7-8 body, 9-12 hair style, 13-15 hair colour,
//	16-17 facial hair, 18-19 build, 20-21 height, 22-23 glasses when both are 0
//
// Everything is random but the archetype, which comes from a shuffled bag so a team gets
// as many different outfits as it can before any repeats. The survivor in slot, if any, is
// being replaced and does not count.
func (w *World) dealLook(slot int) uint32 {
	var used [Archetypes]int
	for i, p := range w.Players {
		if i != slot {
			used[int(p.Look&15)%Archetypes]++
		}
	}
	least := len(w.Players)
	for _, n := range used {
		least = min(least, n)
	}
	var free []uint32
	for a, n := range used {
		if n == least {
			free = append(free, uint32(a))
		}
	}
	return w.rng.Uint32()&^15 | free[w.rng.IntN(len(free))]
}

// pingCost is how many ticks of budget one ping spends, and pingBurst how many a player may
// send back to back before they have to wait for it to refill.
const (
	pingCost  = TickRate
	pingBurst = 3
)

// Ping marks a spot for the whole team. Pings are cheap but metered, so one player holding
// Alt cannot fill everyone's map; past the burst they are dropped quietly.
func (w *World) Ping(p *Player, x, y float32, k PingKind) error {
	if k >= NumPingKinds {
		k = PingHere
	}
	if x < 0 || y < 0 || x > float32(w.W) || y > float32(w.H) {
		return errors.New("that is off the map")
	}
	free := max(p.pingFree, w.Tick)
	if free > w.Tick+(pingBurst-1)*pingCost {
		return nil
	}
	p.pingFree = free + pingCost
	w.Pings = append(w.Pings, Ping{Player: p.ID, X: x, Y: y, Kind: k})
	return nil
}
