package game

import (
	"errors"
	"fmt"
	"math"
	"math/rand/v2"
	"strings"
)

// SiteKind is what a loot site is.
type SiteKind uint8

const (
	SiteHouse      SiteKind = iota // a ruined house; searched from inside
	SiteCar                        // a car wreck on a track
	SiteCrate                      // a supply crate in the open
	SiteOutpost                    // an overrun outpost: a big walled compound, searched in its keep
	SitePickup                     // a pickup truck, its bed full of tools
	SitePolice                     // a police cruiser, the shotgun rack still locked
	SiteAmbulance                  // an ambulance; its kit patches up the searcher
	SiteBus                        // a school bus: slow to search, two finds, often a nest inside
	SiteArmy                       // an army truck far out, always guarded
	SiteStation                    // the gas station out by the edge: a weapon behind its counter, held hard
	SitePump                       // one of the gas station's fuel pumps: not loot, it blows up when shot
	SiteFire                       // a fire engine: its lockers hold kit, and always a medkit
	SiteArmored                    // an armoured cash van: slow to crack, full of gold, guarded
	SiteCamper                     // a camper van somebody lived in, and maybe still does
	SiteMoto                       // a motorbike on its side: a quick look in the panniers
	SitePlane                      // the crashed cargo plane out in the wilds, held hard
	SiteTank                       // one of the plane's engines, leaking fuel: not loot, it blows up when shot
	SiteChurch                     // the church on the outskirts: not loot, its bell draws every creep to it
	SiteShrine                     // a shrine far out in the wilds: a legendary blade on its altar (legend.go)
	SiteCheckpoint                 // the army checkpoint across a road: searched in its command tent (landmarks.go)
	SiteCemetery                   // the cemetery: its crypt robbed, the graves give up their dead
	SiteCamp                       // the quarantine camp: the field hospital's supplies, and the sick still in the tents
	SiteAPC                        // an armoured personnel carrier far out by a road: the squad's kit, always guarded
	SiteBattleTank                 // a burnt-out battle tank: scenery, nothing in it, but solid (scenery.go)
	SiteHeli                       // a crashed army helicopter out in the open: its medical kit, guarded
	SiteWindmill                   // an old stone windmill on open ground: scenery, a solid round tower
	// The expanse's places, far out (expanse.go): each covers one tile and is solid to
	// survivors as a box (wreckHalf), the mast and the silo round.
	SiteBase       // the military base far out, searched in its armoury, held hardest of all (base.go)
	SiteWagon      // a wagon of the derailed freight train, searched one by one
	SiteLoco       // the derailed train's locomotive: scenery
	SiteBunker     // the radio station's bunker: something rare or better (radio.go)
	SiteMast       // the radio station's mast: its switch calls a supply drop to the base, and the dead (radio.go)
	SiteBarn       // the farmstead's barn: a quick search, a good find and a medkit
	SiteSilo       // the farmstead's grain silo: scenery, a solid round tower
	SiteTractor    // a tractor in a farmyard or a field: scenery
	SiteCabin      // a hunter's cabin in a clearing deep in the forest: a quick search, a good find, a rifle if it can
	SiteLookout    // a ranger's fire lookout at a forest's edge: scenery
	SiteDigger     // the quarry's excavator on the pit's floor: scenery
	SitePylon      // a pylon of the power line: scenery; searched means snapped
	SiteSubstation // the power line's substation: scenery
	// The deck's small places (smallsites.go), each one tile and solid as a box like the
	// expanse's, laid after every other site.
	SiteBoathouse    // a boathouse on a lake's shore, facing the water: a quick look, gear mostly
	SiteSurvivorCamp // the supply tent of someone else's last stand in open country, rounds in it
	SiteWaterTower   // a steel water tower on legs: scenery
	SitePumpHut      // the pump hut at a water tower's foot: a quick look, a little of anything
	// The deck's later big places (bigsites.go). Each has a yard site, not solid and never
	// searched, whose x, y, w, h is the ground the page fences and dresses.
	SiteScrapyard  // the scrapyard's yard
	SiteCrane      // its crane, a car hulk held on the magnet: scenery; shot, the hulk drops
	SiteCarStack   // a stack of crushed cars: a quick look, gear or gold
	SiteYardOffice // the yard's office: the better find
	SiteFairground // the fairground's midway
	SiteFerrisWheel
	SiteCarousel
	SiteBooth   // a booth on the midway: better while the fair is lit
	SiteFairGen // the fair's generator: a switch that lights the midway
	SiteSawmill // the sawmill's yard
	SiteMillShed
	SiteToolShed
	SiteLogPile // a chocked pile of logs: scenery; shot, they roll out down its lane
	NumSiteKinds
)

// Favor is what kind of find a site leans towards.
type Favor uint8

const (
	FavorNone Favor = iota
	FavorWeapons
	FavorGear
	FavorGold
	FavorHunt  // weapons, a rifle first: the hunter's cabin
	FavorTools // upgrades and gear only, never a weapon: the sawmill
)

// SiteDef is a kind of loot site.
type SiteDef struct {
	Name   string
	Search float32 // seconds a search takes
	Luck   float64 // added to the searcher's luck
	Trap   float32 // chance a search wakes a nest
	Favor  Favor   // the kind of find it leans towards
	Finds  int     // finds a search turns up, 1 when 0
	Heal   bool    // the search patches the searcher up to full health
	Kit    bool    // the search turns up a medkit, if there is room for it
	Guard  uint8   // the least guard level it is ever placed with
	Least  Rarity  // the least a find is, whatever its guard: the far-out places pay for the walk
	Rounds uint8   // a crate of rounds besides: levels on the gun in hand, as the base's armoury gives
}

// SiteDefs is indexed by SiteKind.
var SiteDefs = [NumSiteKinds]SiteDef{
	SiteHouse:     {Name: "Ruined house", Search: 3, Luck: .5, Trap: .1},
	SiteCar:       {Name: "Car wreck", Search: 2},
	SiteCrate:     {Name: "Supply crate", Search: 1.5, Luck: .25},
	SiteOutpost:   {Name: "Overrun outpost", Search: 6, Luck: 2},
	SitePickup:    {Name: "Pickup truck", Search: 2.5, Luck: .25, Favor: FavorGear},
	SitePolice:    {Name: "Police cruiser", Search: 2.5, Luck: .5, Favor: FavorWeapons},
	SiteAmbulance: {Name: "Ambulance", Search: 3, Luck: .25, Favor: FavorGear, Heal: true},
	SiteBus:       {Name: "School bus", Search: 4, Luck: .25, Trap: .3, Finds: 2},
	SiteArmy:      {Name: "Army truck", Search: 3.5, Luck: 1.25, Favor: FavorWeapons, Guard: 2},
	SiteStation:   {Name: "Gas station", Search: 5, Luck: 1.5, Favor: FavorWeapons, Guard: 4},
	SitePump:      {Name: "Fuel pump"},
	SiteFire:      {Name: "Fire engine", Search: 3, Luck: .5, Favor: FavorGear, Kit: true},
	SiteArmored:   {Name: "Armoured van", Search: 4.5, Luck: .75, Favor: FavorGold, Guard: 2},
	SiteCamper:    {Name: "Camper van", Search: 3, Luck: .75, Trap: .25},
	SiteMoto:      {Name: "Motorbike", Search: 1},
	SitePlane:     {Name: "Crashed plane", Search: 6, Luck: 1.5, Favor: FavorGear, Guard: 4},
	SiteTank:      {Name: "Engine"},
	SiteChurch:    {Name: "Church", Search: 2.5},
	SiteShrine:    {Name: "Shrine", Search: 6, Luck: 2, Guard: 3},
	// The new places keep to the old ways: the checkpoint is a lair with an army truck's
	// favour, the camp an ambulance with a bus's nest, the cemetery its own (searchCemetery).
	SiteCheckpoint: {Name: "Military checkpoint", Search: 4, Luck: 1.25, Favor: FavorWeapons, Finds: 2, Kit: true, Guard: 3},
	SiteCemetery:   {Name: "Cemetery", Search: 5, Luck: 1.5, Guard: 2},
	SiteCamp:       {Name: "Quarantine camp", Search: 4, Luck: 1, Trap: .5, Favor: FavorGear, Finds: 2, Heal: true, Kit: true, Guard: 1},
	// The army's wrecks out in the wilds (scenery.go): the APC an army truck's harder cousin,
	// the helicopter between the truck and the plane, its medical kit always aboard.
	SiteAPC:        {Name: "Wrecked APC", Search: 4, Luck: 1.25, Favor: FavorWeapons, Guard: 2},
	SiteBattleTank: {Name: "Battle tank"},
	SiteHeli:       {Name: "Crashed helicopter", Search: 4.5, Luck: 1.25, Favor: FavorGear, Kit: true, Guard: 2},
	SiteWindmill:   {Name: "Windmill"},
	// The expanse's (expanse.go): out past the far ring, lightly guarded, each find good at
	// the least for the walk there. The barn is a fire engine's kit in an hour's work, the cabin
	// a police cruiser with the hunter's rifle on its rack, a wagon a crate with a bus's nest
	// now and then. The military base and the radio bunker pay by their own rules (searchBase,
	// searchBunker), the base the best on the map behind the heaviest garrison; the mast is a
	// switch, thrown as the church's bell is rung (radio.go).
	SiteBase:       {Name: "Military base", Search: 7, Luck: 2, Favor: FavorWeapons, Kit: true, Guard: 4},
	SiteWagon:      {Name: "Freight wagon", Search: 2.5, Luck: 1, Trap: .2, Least: Good},
	SiteLoco:       {Name: "Locomotive"},
	SiteBunker:     {Name: "Radio bunker", Search: 5, Luck: 1.5, Favor: FavorGear, Guard: 2},
	SiteMast:       {Name: "Radio mast", Search: 2.5},
	SiteBarn:       {Name: "Barn", Search: 2, Luck: 1, Favor: FavorGear, Kit: true, Least: Good},
	SiteSilo:       {Name: "Grain silo"},
	SiteTractor:    {Name: "Tractor"},
	SiteCabin:      {Name: "Hunter's cabin", Search: 2, Luck: 1, Favor: FavorHunt, Least: Good},
	SiteLookout:    {Name: "Lookout tower"},
	SiteDigger:     {Name: "Excavator"},
	SitePylon:      {Name: "Pylon"},
	SiteSubstation: {Name: "Substation"},
	// The deck's small places (smallsites.go): plain searches inside what the like of them
	// give. The boathouse a pickup's gear a little quicker; the survivors' camp a barn's good
	// find with a radio bunker's crate of rounds, behind a guard of its own ring; the pump hut
	// a crate's quick look.
	SiteBoathouse:    {Name: "Boathouse", Search: 2, Luck: .5, Favor: FavorGear},
	SiteSurvivorCamp: {Name: "Survivors' camp", Search: 3, Luck: .75, Favor: FavorGear, Least: Good, Rounds: 1, Guard: 1},
	SiteWaterTower:   {Name: "Water tower"},
	SitePumpHut:      {Name: "Pump hut", Search: 1.5},
	// The deck's later big places (bigsites.go): a handful of quick searches round one better
	// one, and a rule of their own each. The car stacks a pickup's quick look, the office a
	// barn's good find; the booths a crate's, a step better while the fair is lit; the sheds
	// the sawmill's tools and gear, never a weapon.
	SiteScrapyard:   {Name: "Scrapyard"},
	SiteCrane:       {Name: "Crane"},
	SiteCarStack:    {Name: "Car stack", Search: 1.5, Luck: .25, Favor: FavorGear},
	SiteYardOffice:  {Name: "Yard office", Search: 3, Luck: .75, Least: Good, Guard: 1},
	SiteFairground:  {Name: "Fairground"},
	SiteFerrisWheel: {Name: "Ferris wheel"},
	SiteCarousel:    {Name: "Carousel"},
	SiteBooth:       {Name: "Booth", Search: 1.5, Luck: .25, Guard: 1},
	SiteFairGen:     {Name: "Fair generator", Search: 2},
	SiteSawmill:     {Name: "Sawmill"},
	SiteMillShed:    {Name: "Mill shed", Search: 3, Luck: .75, Favor: FavorTools, Least: Good, Guard: 1},
	SiteToolShed:    {Name: "Tool shed", Search: 1.5, Luck: .25, Favor: FavorTools},
	SiteLogPile:     {Name: "Log pile"},
}

// Wreck reports whether a site is a vehicle on a road.
func (k SiteKind) Wreck() bool {
	return k == SiteCar || k >= SitePickup && k <= SiteArmy || k >= SiteFire && k <= SiteMoto
}

// Lootable reports whether a site can be searched; a fuel pump or a plane's engine is only
// there to blow up, and the scenery only to be looked at.
func (k SiteKind) Lootable() bool { return k != SitePump && k != SiteTank && !k.Scenery() && !k.Yard() }

// Yard reports whether a site is a big place's yard (bigsites.go): only the ground it covers,
// neither solid nor searched.
func (k SiteKind) Yard() bool { return k == SiteScrapyard || k == SiteFairground || k == SiteSawmill }

// YardPart reports whether a site is one of a yard's parts: the crane to the log pile, the
// yards themselves left out.
func (k SiteKind) YardPart() bool { return k >= SiteCrane && k <= SiteLogPile && !k.Yard() }

// Scenery reports whether a site is only part of the map's look: a battle tank, a windmill,
// the locomotive, a silo, a tractor, a lookout, the digger, a pylon, the substation or a water
// tower, solid to
// survivors but never searched, guarded or counted as loot.
func (k SiteKind) Scenery() bool {
	switch k {
	case SiteBattleTank, SiteWindmill, SiteLoco, SiteSilo, SiteTractor, SiteLookout, SiteDigger, SitePylon, SiteSubstation, SiteWaterTower,
		SiteCrane, SiteFerrisWheel, SiteCarousel, SiteLogPile:
		return true
	}
	return false
}

// Explosive reports whether a site goes up when shot.
func (k SiteKind) Explosive() bool { return k == SitePump || k == SiteTank }

// Shootable reports whether a shot or a blast sets a site off: what explodes, the crane's
// hulk and the chocked log pile (bigsites.go).
func (k SiteKind) Shootable() bool { return k.Explosive() || k == SiteCrane || k == SiteLogPile }

// wreckOdds is how often each kind of wreck turns up on the roads, by tier: plain cars and
// pickups everywhere, the bus nearer town, the police and the army further out.
var wreckOdds = [3][]struct {
	Kind SiteKind
	Odds int
}{
	{{SiteCar, 42}, {SitePickup, 20}, {SiteMoto, 16}, {SiteBus, 14}, {SiteAmbulance, 10}, {SiteCamper, 10}, {SiteFire, 4}},
	{{SiteCar, 24}, {SitePickup, 16}, {SitePolice, 18}, {SiteAmbulance, 12}, {SiteBus, 8}, {SiteArmy, 6}, {SiteMoto, 10}, {SiteCamper, 10}, {SiteFire, 8}, {SiteArmored, 6}},
	{{SiteCar, 16}, {SitePickup, 12}, {SitePolice, 18}, {SiteAmbulance, 10}, {SiteBus, 6}, {SiteArmy, 22}, {SiteMoto, 6}, {SiteCamper, 8}, {SiteFire, 8}, {SiteArmored, 12}},
}

// Walled reports whether a site is a building searched from inside, rather than a thing in
// the open.
func (k SiteKind) Walled() bool {
	return k == SiteHouse || k == SiteOutpost || k == SiteStation || k == SiteChurch || k == SiteShrine || k >= SiteCheckpoint && k <= SiteCamp || k == SiteBase
}

// outpostFinds is how many finds searching an outpost turns up; the first is rare or better,
// the rest good or better.
const outpostFinds = 3

func (d SiteDef) lower() string { return strings.ToLower(d.Name) }

// Site is a place outside the walls that can be searched once for loot. Sites are fixed by
// the map's seed; Searched is the only thing that changes.
type Site struct {
	Kind     SiteKind
	X, Y     int16 // top-left tile of what it covers
	W, H     uint8
	SX, SY   float32  // where a survivor stands to search
	Tier     uint8    // 0 near the base .. 2 far out
	Guard    uint8    // 0 unguarded .. 3 a lair, 4 a garrison: how many and how tough its guards are
	Guards   uint8    // guards still alive
	Searched bool     // for a fuel pump: blown up
	Sprung   uint8    // ambushes already sprung here; the hardest places hide more than their guards
	Yaw      float32  // a wreck's heading, radians from +x towards +y (wreck.go)
	Ruin     RuinKind // a house's shape, which the page builds its walls to suit (ruins.go)

	fuse     float32 // a fuel pump hit: seconds until it goes up, 0 while it stands (station.go)
	Hands    uint8   // a looted shrine: how many opened its altar together, 0 for one alone (altar.go)
	team     bool    // a shrine whose guards are a team's (settleShrines)
	dealt    uint8   // guards put down, to tell whether any has fallen
	refill   int     // a looted shrine: the wave at whose start its altar and its dead come back (legend.go)
	by       int8    // who set the pump off, -1 nobody
	pulse    float32 // a lit fair's generator: seconds until the midway's next draw (bigsites.go)
	deepened bool    // searched deeper since it was last filled (deeper.go)
}

// lootReach is how close to a site's spot a survivor must be to search it.
const lootReach = 1.2

// Rarity is how good a find is.
type Rarity uint8

const (
	Junk Rarity = iota
	Common
	Good
	Rare
	Jackpot
	NumRarities
)

var rarityNames = [NumRarities]string{"", "", "", "rare", "jackpot"}

// rarityWeight is how often each rarity comes up with no luck at all.
var rarityWeight = [NumRarities]float64{35, 35, 20, 8, 2}

// RollRarity turns a uniform number in [0, 1) into a rarity. Luck moves weight from junk to
// the rarer finds, the rarest gaining the most.
func RollRarity(u, luck float64) Rarity {
	f := 1 + .5*max(luck, 0)
	var wts [NumRarities]float64
	total := 0.
	for i := range wts {
		wts[i] = rarityWeight[i] * math.Pow(f, .4*float64(i))
		total += wts[i]
	}
	x := u * total
	for i, v := range wts {
		if x < v {
			return Rarity(i)
		}
		x -= v
	}
	return Jackpot
}

// Luck is how lucky p would be searching s right now: further out, later waves, searching
// during a wave, the Scavenger gear and a run of poor finds all help.
func (w *World) Luck(p *Player, s *Site) float64 {
	l := .75*float64(s.Tier) + .6*float64(s.Guard) + SiteDefs[s.Kind].Luck + .5*float64(p.Gear[GearScavenger]) + float64(w.Wave)/10 + .5*float64(p.Dry)
	if w.Phase == PhaseWave {
		l++
	}
	return l
}

// OrderLoot sends the player to search a site.
func (w *World) OrderLoot(p *Player, si int) error {
	if si < 0 || si >= len(w.Sites) {
		return errors.New("nothing to search there")
	}
	if w.Phase == PhaseOver {
		return errOver
	}
	if w.held() {
		return errOpening
	}
	s := &w.Sites[si]
	if !s.Kind.Lootable() {
		return errors.New("nothing to search there")
	}
	if s.Searched && s.Kind == SiteChurch {
		return errBellRinging
	}
	if s.Kind == SiteMast && w.RadioEvac() && w.Phase == PhaseEvac {
		return errors.New("the evac Huey is already called")
	}
	if s.Searched && s.Kind == SiteMast {
		return errMastResting
	}
	if s.Searched && s.Kind != SiteFairGen {
		return fmt.Errorf("the %s has been searched already", SiteDefs[s.Kind].lower())
	}
	x, y := s.SX, s.SY
	if s.Kind == SiteShrine {
		// Asked again while kneeling at a team's altar: it carries on, as a revive does. A new
		// order would start both survivors over.
		if w.teamShrine() && w.kneels(p, s) {
			return nil
		}
		x, y = w.altarSpot(p, si)
	}
	w.order(p, Order{Kind: OrderLoot, Site: si, X: x, Y: y})
	return nil
}

// search finishes p's search of a site: maybe a nest wakes, then the find is rolled and
// handed over.
func (w *World) search(p *Player, si int) {
	s := &w.Sites[si]
	if s.Kind == SiteChurch {
		w.ringBell(p, si)
		return
	}
	if s.Kind == SiteMast {
		w.throwSwitch(p, si)
		return
	}
	if s.Kind == SiteFairGen {
		w.switchFair(p, si)
		return
	}
	s.Searched = true
	p.Tally.Searched++
	d := SiteDefs[s.Kind]
	if w.rng.Float32() < d.Trap {
		w.ambush(si, p)
		w.Blasts = append(w.Blasts, Blast{s.SX, s.SY, 2.5, 6})
		w.note(2, "%s woke a nest in a %s", p.Name, d.lower())
	}
	switch s.Kind {
	case SiteOutpost:
		w.searchOutpost(p, s)
		return
	case SiteStation:
		w.searchStation(p, s)
		return
	case SitePlane:
		w.searchPlane(p, s)
		return
	case SiteShrine:
		w.searchShrine(p, s)
		return
	case SiteCemetery:
		w.searchCemetery(p, s)
		return
	case SiteBase:
		w.searchBase(p, s)
		return
	case SiteBunker:
		w.searchBunker(p, s)
		return
	}
	r := Junk
	var got []string
	for i := 0; i < max(d.Finds, 1); i++ {
		ri := max(w.ceil(s, RollRarity(w.rng.Float64(), w.Luck(p, s))), d.Least)
		if s.Kind == SiteBooth && w.fairLit(si) {
			ri = min(ri+1, max(ri, Rare)) // the midway lit: a step better, up to rare
		}
		r = max(r, ri)
		got = append(got, w.grant(p, ri, d.Favor))
	}
	if d.Rounds > 0 {
		if g, ok := w.giveUpgrade(p, p.Cur, d.Rounds); ok {
			got = append(got, g)
		}
	}
	what := strings.Join(got, " and ")
	if d.Heal && (p.HP < p.MaxHP || p.Wounds > 0) {
		p.HP, p.Wounds = p.MaxHP, 0
		what += ", and patched up with its kit"
	}
	if (d.Heal || d.Kit) && p.Medkits < p.MedkitMax() {
		p.Medkits++
		what += ", and a medkit"
	}
	switch {
	case r == Junk:
		p.Dry = min(p.Dry+1, 6)
	case r >= Good:
		p.Dry = 0
	}
	br := float32(.5)
	if r >= Rare {
		br = 1
	}
	w.Blasts = append(w.Blasts, Blast{s.SX, s.SY, br, 5})
	level := uint8(0)
	if r >= Good {
		level = 1
	}
	tag := ""
	if rarityNames[r] != "" {
		tag = "  ·  " + rarityNames[r]
	}
	w.note(level, "%s found %s in a %s%s", p.Name, what, d.lower(), tag)
}

// lootCeil is the best a site can give by its guard level: the quiet houses near the base
// hold gold and small upgrades, the strong guns wait behind the lairs and the outposts.
var lootCeil = [5]Rarity{Common, Good, Rare, Jackpot, Jackpot}

// ceilChance is how often a site gives one step better than its ceiling anyway.
const ceilChance = .06

// ceil holds r to what site s can give, now and then letting it through one step higher.
func (w *World) ceil(s *Site, r Rarity) Rarity {
	c := lootCeil[min(int(s.Guard), len(lootCeil)-1)]
	if r > c && w.rng.Float32() < ceilChance {
		c++
	}
	return min(r, c)
}

// searchOutpost hands over an outpost's stash: several finds, all good, the first rare at least.
func (w *World) searchOutpost(p *Player, s *Site) {
	var got []string
	best := Junk
	for i := 0; i < outpostFinds; i++ {
		floor := Good
		if i == 0 {
			floor = Rare
		}
		r := max(RollRarity(w.rng.Float64(), w.Luck(p, s)), floor)
		best = max(best, r)
		got = append(got, w.grant(p, r, FavorNone))
	}
	p.Dry = 0
	w.Blasts = append(w.Blasts, Blast{s.SX, s.SY, 1.5, 5})
	tag := ""
	if rarityNames[best] != "" {
		tag = "  ·  " + rarityNames[best]
	}
	w.note(1, "%s raided an overrun outpost: %s%s", p.Name, strings.Join(got, ", "), tag)
}

// ambush wakes a nest inside a house: walkers, and runners later on, around the searcher.
func (w *World) ambush(si int, p *Player) {
	s := &w.Sites[si]
	n := 3 + w.rng.IntN(3) + w.Wave/3
	for i := 0; i < n; i++ {
		k := CWalker
		if w.Wave >= 4 && w.rng.IntN(3) == 0 {
			k = CRunner
		}
		for try := 0; try < 8; try++ {
			x := float32(s.X) + 1 + w.rng.Float32()*float32(max(int(s.W)-2, 1))
			y := float32(s.Y) + 1 + w.rng.Float32()*float32(max(int(s.H)-2, 1))
			if !w.At(int(x), int(y)).Solid() {
				if w.SpawnCreep(k, x, y) {
					// The nest belongs to the house like guards do, so it never holds a
					// wave open: it hunts the searcher, then settles back in.
					c := &w.Creeps[len(w.Creeps)-1]
					c.Hunt, c.HuntLeft = int8(p.ID), 8
					c.Home, c.HX, c.HY = int16(si+1), x, y
				}
				break
			}
		}
	}
}

// restock fills about a third of the searched sites again and returns how many. The shrine
// keeps a clock of its own (refillShrines), as the church's bell and the radio mast do. On a
// difficulty where loot comes once (Once) it fills nothing.
func (w *World) restock() int {
	if w.diff().Once {
		return 0
	}
	n := 0
	for i := range w.Sites {
		if k := w.Sites[i].Kind; w.Sites[i].Searched && k.Lootable() && k != SiteChurch && k != SiteShrine && k != SiteMast && k != SiteFairGen && w.rng.IntN(3) == 0 && !w.beingDeepened(i) {
			w.Sites[i].Searched, w.Sites[i].Sprung, w.Sites[i].deepened = false, 0, false
			if w.Sites[i].Guards == 0 {
				w.spawnGuards(i)
			}
			n++
		}
	}
	return n
}

// lootGold is a gold find between lo and hi, more on later waves.
func (w *World) lootGold(lo, hi int) int32 {
	return int32(float32(lo+w.rng.IntN(hi-lo+1)) * (1 + .08*float32(w.Wave)) * w.diff().Gold)
}

// pick is one of n kinds of find, the favoured one (if any) more often than the others.
func (w *World) pick(n, favored int) int {
	if favored >= 0 && w.rng.IntN(10) < 6 {
		return favored
	}
	return w.rng.IntN(n)
}

// grant gives p a find of rarity r, leaning towards what f favours, and says what it was. Whatever cannot be given (a weapon
// already owned, an upgrade already maxed) becomes gold instead.
func (w *World) grant(p *Player, r Rarity, f Favor) string {
	good, rare := -1, -1
	switch f {
	case FavorWeapons, FavorHunt:
		good, rare = 0, 1
	case FavorGear:
		good, rare = 1, 2
	case FavorTools:
		return w.grantTools(p, r)
	}
	gold := func(g int32) string {
		p.Gold += g
		return fmt.Sprintf("%d gold", g)
	}
	if f == FavorGold && r < Jackpot {
		// A cash van pays out in gold, more of it the better the find.
		lo := [Jackpot]int{60, 140, 280, 520}
		return gold(w.lootGold(lo[r], lo[r]*2))
	}
	switch r {
	case Junk:
		return gold(w.lootGold(5, 25))
	case Common:
		if w.rng.IntN(2) == 0 {
			if s, ok := w.giveUpgrade(p, p.Cur, 1); ok {
				return s
			}
		}
		if s, ok := w.giveFlare(p); ok {
			return s
		}
		return gold(w.lootGold(30, 120))
	case Good:
		switch w.pick(3, good) {
		case 0:
			if f == FavorHunt && !p.Weapons[WRifle].Owned {
				if s, ok := w.giveWeapon(p, WRifle, 0); ok {
					return s // the hunter's rifle, still on its pegs
				}
			}
			if s, ok := w.giveWeapon(p, w.unowned(p, Weapons[WRifle].Price), 0); ok {
				return s
			}
		case 1:
			if s, ok := w.giveGear(p); ok {
				return s
			}
		}
		return gold(w.lootGold(150, 300))
	case Rare:
		switch w.pick(3, rare) {
		case 0:
			if s, ok := w.giveAbility(p); ok {
				return s
			}
		case 1:
			if s, ok := w.giveWeapon(p, w.unowned(p, Weapons[WMinigun].Price), 2); ok {
				return s
			}
		case 2:
			if s, ok := w.giveUpgrade(p, p.Cur, 2); ok {
				return s
			}
		}
		return gold(w.lootGold(300, 500))
	}
	// Jackpot.
	if w.rng.IntN(2) == 0 && !p.Weapons[WLauncher].Owned && w.allows(WLauncher) {
		s, _ := w.giveWeapon(p, WLauncher, 0)
		return s
	}
	share := w.lootGold(80, 120)
	for _, o := range w.Players {
		if o != p && o.Connected {
			o.Gold += share
		}
	}
	return gold(w.lootGold(500, 900)) + fmt.Sprintf(" (and %d for everyone else)", share)
}

// unowned picks a weapon p does not own, priced up to most, or NumWeapons when there is none.
// A second pistol or SMG, for one who carries a single one, is among them.
func (w *World) unowned(p *Player, most int32) WeaponKind {
	var c []WeaponKind
	for k := WeaponKind(0); k < NumWeapons; k++ {
		if (!p.Weapons[k].Owned || k.Paired() && !p.Weapons[k].Dual) && k.Sold() && w.allows(k) && Weapons[k].Price <= most {
			c = append(c, k)
		}
	}
	if len(c) == 0 {
		return NumWeapons
	}
	return c[w.rng.IntN(len(c))]
}

// giveWeapon hands over weapon k with levels on one random track, without putting it in p's
// hands: they switch to it themselves. A pistol or an SMG
// to one who carries one is a second for the other hand, as upgraded as the first.
func (w *World) giveWeapon(p *Player, k WeaponKind, levels uint8) (string, bool) {
	if k.Paired() && w.allows(k) && p.Weapons[k].Owned && !p.Weapons[k].Dual {
		w.dualGuns(p, k)
		return secondNote(k), true
	}
	if !w.allows(k) || p.Weapons[k].Owned {
		return "", false
	}
	ws := WeaponState{Owned: true}
	note := ""
	if levels > 0 {
		t := Track(w.rng.IntN(int(NumTracks)))
		ws.Lv[t] = levels
		note = fmt.Sprintf(" with %s %d", TrackNames[t], levels)
	}
	ws.Ammo = WeaponStats(k, ws.Lv).Mag
	p.Weapons[k] = ws
	return article(Weapons[k].Name) + note, true
}

// dualGuns puts a second pistol or SMG (k) in p's other hand, loaded.
func (w *World) dualGuns(p *Player, k WeaponKind) {
	ws := &p.Weapons[k]
	ws.Dual = true
	if ws.Reload <= 0 {
		ws.Ammo = ws.Stats(k).Mag
	}
}

// secondNote is what a second gun of kind k, in the other hand, is called.
func secondNote(k WeaponKind) string {
	if k == WSMG {
		return "a second SMG: dual SMGs"
	}
	return "a second pistol: dual pistols"
}

// giveUpgrade raises a random unmaxed track of weapon k by up to n levels.
func (w *World) giveUpgrade(p *Player, k WeaponKind, n uint8) (string, bool) {
	ws := &p.Weapons[k]
	var c []Track
	for t := Track(0); t < NumTracks; t++ {
		if ws.Lv[t] < MaxLevel {
			c = append(c, t)
		}
	}
	if !ws.Owned || len(c) == 0 {
		return "", false
	}
	t := c[w.rng.IntN(len(c))]
	ws.Lv[t] = min(ws.Lv[t]+n, MaxLevel)
	if t == TrackHandling && ws.Reload <= 0 {
		ws.Ammo = ws.Stats(k).Mag
	}
	return fmt.Sprintf("%s parts (%s → %d)", Weapons[k].Name, TrackNames[t], ws.Lv[t]), true
}

// giveGear raises a random unmaxed piece of gear, Scavenger aside, by one level.
func (w *World) giveGear(p *Player) (string, bool) {
	var c []Gear
	for g := Gear(0); g < GearScavenger; g++ {
		if p.Gear[g] < MaxLevel {
			c = append(c, g)
		}
	}
	if len(c) == 0 {
		return "", false
	}
	g := c[w.rng.IntN(len(c))]
	p.Gear[g]++
	if g == GearArmor {
		p.MaxHP += 25
		p.heal(25)
	}
	return fmt.Sprintf("%s (→ %d)", strings.ToLower(GearNames[g]), p.Gear[g]), true
}

// giveAbility raises a random unmaxed bought ability by one level. Carpet bombing is only bought.
func (w *World) giveAbility(p *Player) (string, bool) {
	var c []int
	for a := AbUltimate + 1; a < NumAbilities; a++ {
		if p.Abil[a].Lv < AbilityTop(a, false) {
			c = append(c, a)
		}
	}
	if len(c) == 0 {
		return "", false
	}
	a := c[w.rng.IntN(len(c))]
	p.Abil[a].Lv++
	return fmt.Sprintf("a %s manual (→ %d)", strings.ToLower(Abilities[a].Name), p.Abil[a].Lv), true
}

// article puts "a" or "an" before a name.
func article(s string) string {
	if strings.ContainsRune("AEIOUaeiou", rune(s[0])) || strings.HasPrefix(s, "SMG") {
		return "an " + s
	}
	return "a " + s
}

// guardOdds weighs guard levels 0..3 per tier.
var guardOdds = [3][4]int{{45, 40, 15, 0}, {15, 40, 33, 12}, {5, 25, 40, 30}}

// Site tiers by distance from the generator. They stayed where they were when the map grew
// from 480 by 300 to 640 by 400, so the near and middle rings play as before and the new
// ground is far ring.
const (
	tierMid = 94
	tierFar = 161
)

// tierAt is the tier of a place dx, dy from the generator.
func tierAt(dx, dy float32) uint8 {
	switch d := sqrt32(dx*dx + dy*dy); {
	case d >= tierFar:
		return 2
	case d >= tierMid:
		return 1
	}
	return 0
}

// wreckKind picks what a wreck on the road is, by its tier.
func wreckKind(rng *rand.Rand, tier uint8) SiteKind {
	odds := wreckOdds[tier]
	total := 0
	for _, o := range odds {
		total += o.Odds
	}
	r := rng.IntN(total)
	for _, o := range odds {
		if r < o.Odds {
			return o.Kind
		}
		r -= o.Odds
	}
	return SiteCar
}

// placeSites turns the ruined houses into loot sites and scatters car wrecks and crates,
// keeping only those a survivor can reach and the scattered ones off the helipad. It draws on its own generator, so the terrain
// of a seed is the same with or without them.
func (w *World) placeSites(ruins []ruin) []Site {
	rng := rand.New(rand.NewPCG(w.Seed, 0x100f))
	var sites []Site
	reach := func(x, y float32) bool {
		tx, ty := int(x), int(y)
		return CanStand(w, x, y) && w.flow.dist[ty*w.W+tx] < unreachable
	}
	inside := func(x, y, pad int) bool {
		for _, s := range sites {
			if x >= int(s.X)-pad && y >= int(s.Y)-pad && x < int(s.X)+int(s.W)+pad && y < int(s.Y)+int(s.H)+pad {
				return true
			}
		}
		return false
	}
	add := func(k SiteKind, x, y, sw, sh int, sx, sy float32) {
		tier := tierAt(sx-w.CoreX, sy-w.CoreY)
		// Further out is guarded harder; a crate in the open less often than a house.
		wt := guardOdds[tier]
		if k == SiteCrate {
			wt[0] += 25
		}
		g, r := uint8(0), rng.IntN(wt[0]+wt[1]+wt[2]+wt[3])
		for g < 3 && r >= wt[g] {
			r -= wt[g]
			g++
		}
		switch k {
		case SiteOutpost:
			g = 4
		case SitePump, SiteTank, SiteChurch, SiteBattleTank, SiteWindmill:
			g = 0 // the church is quiet; what its bell brings is danger enough
		}
		g = max(g, SiteDefs[k].Guard)
		sites = append(sites, Site{Kind: k, X: int16(x), Y: int16(y), W: uint8(sw), H: uint8(sh), SX: sx, SY: sy, Tier: tier, Guard: g})
	}
	for _, h := range ruins {
		if h.farm || h.quarry || h.cabin || h.base || h.radio {
			continue // their sites are laid last (expanse.go placeExpanse)
		}
		x, y, hw, hh := h.x, h.y, h.w, h.h
		sx, sy := float32(x)+float32(hw)/2, float32(y)+float32(hh)/2
		if h.station {
			// The shop is searched at its counter; its pumps stand out front.
			if reach(sx, sy) {
				add(SiteStation, x, y, hw, hh, sx, sy)
				for _, p := range h.pumps {
					add(SitePump, p[0], p[1], 1, 1, float32(p[0])+.5, float32(p[1])+.5)
				}
			}
			continue
		}
		if h.church {
			// The church is rung from the foot of its tower, inside.
			sx, sy = float32(h.cx)+.5, float32(h.cy)+.5
			if reach(sx, sy) {
				add(SiteChurch, x, y, hw, hh, sx, sy)
				sites[len(sites)-1].Yaw = h.yaw
			}
			continue
		}
		if h.plane {
			// The plane is searched at its hull; its engines lie where the crash threw them.
			if reach(sx, sy) || reach(sx, sy+2) || reach(sx, sy-2) {
				add(SitePlane, x, y, hw, hh, sx, sy)
				sites[len(sites)-1].Yaw = h.yaw
				for _, e := range planeEngines(sx, sy, h.yaw) {
					add(SiteTank, int(e[0]), int(e[1]), 1, 1, e[0], e[1])
				}
			}
			continue
		}
		if h.shrine {
			// A shrine is searched kneeling before its altar.
			sx, sy = float32(h.cx)+.5, float32(h.cy)+.5
			if reach(sx, sy) {
				add(SiteShrine, x, y, hw, hh, sx, sy)
				sites[len(sites)-1].Yaw = h.yaw
			}
			continue
		}
		if h.outpost {
			sx, sy = float32(h.cx)+.5, float32(h.cy)+.5
			if !inside(int(sx), int(sy), 0) && reach(sx, sy) {
				add(SiteOutpost, x, y, hw, hh, sx, sy)
			}
			continue
		}
		if h.checkpoint || h.cemetery || h.camp {
			// Each is searched from the spot its plan marks, and lies the way its plan was laid.
			k := SiteCheckpoint
			switch {
			case h.cemetery:
				k = SiteCemetery
			case h.camp:
				k = SiteCamp
			}
			sx, sy = float32(h.cx)+.5, float32(h.cy)+.5
			if !reach(sx, sy) {
				continue
			}
			add(k, x, y, hw, hh, sx, sy)
			sites[len(sites)-1].Yaw = h.yaw
			// The checkpoint's trucks, where they were left, if they shut no way; on half the
			// maps the first is one of the unit's carriers instead.
			for j, p := range h.trucks {
				tx, ty := float32(p[0])+.5, float32(p[1])+.5
				k := SiteArmy
				if j == 0 && k == SiteArmy && h.checkpoint && hash01(w.Seed^0xa9c0a9c0) < .5 {
					k = SiteAPC
				}
				yaw := w.wreckYaw(len(sites), p[0], p[1])
				if !reach(tx, ty) || w.wreckCutsWay(&Site{Kind: k, SX: tx, SY: ty, Yaw: yaw}) {
					continue
				}
				add(k, p[0], p[1], 1, 1, tx, ty)
				sites[len(sites)-1].Yaw = yaw // what world.go gives the trucks, laid here for the carrier
			}
			continue
		}
		// A later house or a road can cut through an earlier one; keep it only while its
		// middle is still floor a survivor can get to.
		if inside(int(sx), int(sy), 0) || !reach(sx, sy) {
			continue
		}
		add(SiteHouse, x, y, hw, hh, sx, sy)
		sites[len(sites)-1].Ruin = h.kind
	}
	// As many as keep the ground within the far ring as full as it was at 480 by 300, with a
	// fifth fewer in the far ring (thinFar).
	want := [NumSiteKinds]int{SiteCar: 88, SiteCrate: 64}
	for try := 0; try < 6000 && (want[SiteCar] > 0 || want[SiteCrate] > 0); try++ {
		x, y := 3+rng.IntN(w.W-6), 3+rng.IntN(w.H-6)
		sx, sy := float32(x)+.5, float32(y)+.5
		if dx, dy := sx-w.CoreX, sy-w.CoreY; dx*dx+dy*dy < (BuildRadius+2)*(BuildRadius+2) || thinFar(rng, float64(dx), float64(dy)) {
			continue
		}
		k := SiteCrate
		switch w.At(x, y) {
		case TDirt:
			k = SiteCar
		case TGrass, TSand:
		default:
			continue
		}
		// Not on the helipad or by it, placed before the sites: the Huey lands there.
		if want[k] == 0 || inside(x, y, 4) || w.nearPad(sx, sy, lootClear) || w.kept(sx, sy, 2) || !reach(sx, sy) {
			continue
		}
		wanted := k
		if k == SiteCar {
			// A wreck is solid; one that would close a narrow way goes elsewhere.
			k = wreckKind(rng, tierAt(sx-w.CoreX, sy-w.CoreY))
			if w.wreckCutsWay(&Site{Kind: k, SX: sx, SY: sy, Yaw: w.wreckYaw(len(sites), x, y)}) {
				continue
			}
		}
		want[wanted]--
		add(k, x, y, 1, 1, sx, sy)
	}
	return w.placeScenery(sites)
}

// Ambushes: the hardest places hide more than the guards you can see. An outpost springs one
// when someone first gets into its yard and another when they start on its keep; the gas
// station when someone first steps onto its forecourt, out of the shop and from all round,
// and again at its counter; the crashed plane when someone first walks into the wreckage, and
// again at its hold; a lair may spring one when its search starts; breaking into the cemetery's
// crypt raises the dead all over its yard. The ambushers come out of hiding round the survivor and
// go straight for them, and belong to the site afterwards, like its guards.

// ambushOnEntry springs an outpost's first ambush on a survivor inside its walls.
func (w *World) ambushOnEntry(p *Player) {
	for si := range w.Sites {
		s := &w.Sites[si]
		if s.Kind != SiteOutpost || s.Sprung > 0 || s.Searched {
			continue
		}
		if p.X > float32(s.X)+1 && p.Y > float32(s.Y)+1 && p.X < float32(s.X)+float32(s.W)-1 && p.Y < float32(s.Y)+float32(s.H)-1 {
			w.springAmbush(si, p)
		}
	}
	if si := w.station(); si >= 0 && w.Sites[si].Sprung == 0 && !w.Sites[si].Searched && w.onForecourt(si, p) {
		w.springAmbush(si, p)
	}
	if si := w.plane(); si >= 0 && w.Sites[si].Sprung == 0 && !w.Sites[si].Searched && w.atCrash(si, p) {
		w.springAmbush(si, p)
	}
	for _, si := range w.shrineIdx() {
		if s := &w.Sites[si]; s.Sprung == 0 && !s.Searched && w.inShrine(si, p) {
			w.springAmbush(si, p)
		}
	}
}

// ambushOnSearch is a search of site si starting.
func (w *World) ambushOnSearch(si int, p *Player) {
	s := &w.Sites[si]
	switch {
	case (s.Kind == SiteOutpost || s.Kind == SiteStation || s.Kind == SitePlane || s.Kind == SiteShrine) && s.Sprung < 2:
		w.springAmbush(si, p)
	case s.Kind == SiteCemetery && s.Sprung == 0:
		w.springAmbush(si, p) // breaking into the crypt wakes the graves
	case s.Guard == 3 && s.Sprung == 0 && w.rng.Float32() < .6:
		w.springAmbush(si, p)
	}
}

// springAmbush brings ambushers out of hiding round p.
func (w *World) springAmbush(si int, p *Player) {
	s := &w.Sites[si]
	s.Sprung++
	df := w.diff()
	n := int(float32(4+w.Wave/3+int(s.Guard)) * df.Guard)
	grave := s.Kind == SiteCemetery
	if grave {
		n += n / 2 // a whole yard of graves
	}
	if s.Kind == SiteShrine && w.teamShrine() {
		n *= AltarHands
	}
	hp := df.Guard * (1 + .15*float32(s.Guard))
	got := 0
	for i := 0; i < n; i++ {
		k := CRunner
		switch r := w.rng.IntN(10); {
		case r < 3 || grave && r < 7:
			k = CWalker
		case r < 5 && w.Wave >= 4:
			k = CSpitter
		case r == 5 && (s.Kind == SiteOutpost || s.Kind == SiteStation || s.Kind == SitePlane || s.Kind == SiteShrine) && w.Wave >= 6:
			k = CBrute
		case r == 6 && w.Wave >= 5:
			k = CHound
		}
		for try := 0; try < 12; try++ {
			a := w.rng.Float64() * 2 * math.Pi
			d := 5 + w.rng.Float64()*3
			x, y := p.X+float32(math.Cos(a)*d), p.Y+float32(math.Sin(a)*d)
			if s.Kind == SiteStation && i%2 == 0 {
				// Half of them were hiding in the shop, and come out of it.
				x = float32(s.X) + 1 + w.rng.Float32()*float32(max(int(s.W)-2, 1))
				y = float32(s.Y) + 1 + w.rng.Float32()*float32(max(int(s.H)-2, 1))
			}
			if grave {
				x, y = w.risenFrom(s) // out of the ground, all over the yard
			}
			if ok, _ := w.creepFree(x, y); !ok {
				continue
			}
			if w.SpawnCreep(k, x, y) {
				c := &w.Creeps[len(w.Creeps)-1]
				c.HP *= hp
				c.MaxHP = c.HP
				c.Home, c.HX, c.HY = int16(si+1), x, y
				c.Hunt, c.HuntLeft = int8(p.ID), 10
				got++
			}
			break
		}
	}
	if s.Kind == SiteStation || s.Kind == SitePlane || s.Kind == SiteShrine || grave {
		w.rouse(si, p)
	}
	if got == 0 {
		return
	}
	w.Blasts = append(w.Blasts, Blast{p.X, p.Y, 6, 6})
	if grave {
		w.note(2, "the graves open: %d of the dead climb out round %s", got, p.Name)
		return
	}
	w.note(2, "ambush! %d creeps burst out on %s at the %s", got, p.Name, SiteDefs[s.Kind].lower())
}

// grantTools is a find of rarity r from the sawmill's sheds: parts for the gun in hand or a
// piece of kit, a field manual among the rare ones, never a weapon, so the shrine stays the
// only place a blade is found.
func (w *World) grantTools(p *Player, r Rarity) string {
	gold := func(g int32) string {
		p.Gold += g
		return fmt.Sprintf("%d gold", g)
	}
	switch r {
	case Junk:
		return gold(w.lootGold(5, 25))
	case Common:
		if s, ok := w.giveUpgrade(p, p.Cur, 1); ok {
			return s
		}
		if s, ok := w.giveFlare(p); ok {
			return s
		}
		return gold(w.lootGold(30, 120))
	case Good:
		if w.rng.IntN(2) == 0 {
			if s, ok := w.giveGear(p); ok {
				return s
			}
		}
		if s, ok := w.giveUpgrade(p, p.Cur, 1); ok {
			return s
		}
		return gold(w.lootGold(150, 300))
	}
	// Rare and better.
	if w.rng.IntN(2) == 0 {
		if s, ok := w.giveAbility(p); ok {
			return s
		}
	}
	if s, ok := w.giveUpgrade(p, p.Cur, 2); ok {
		return s
	}
	return gold(w.lootGold(300, 500))
}
