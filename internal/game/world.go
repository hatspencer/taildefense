package game

import (
	"math"
	"math/rand/v2"
)

// Creep is one enemy. Creeps live in World.Creeps, a dense slice; ID is stable for the
// creep's life and is what the wire uses.
type Creep struct {
	X, Y       float32
	HP, MaxHP  float32
	Cool       float32 // seconds until the next attack
	Slow       float32 // seconds of slow left
	slowBy     float32 // the share of its pace the slow takes (chill)
	Aff        Affix   // its wave's affixes it carries: armoured, hasty, a sapper's charge, a splitter
	Mark       float32 // seconds left of a spotter's mark: everything hits it harder (evolve.go)
	Burn       float32 // seconds of burning left
	Bleed      float32 // blood loss a katana has built up, bursting at bleedFull (legend.go)
	Sunder     uint8   // a greatsword's sunder on it: armour stripped, every hit harder (greatsword.go)
	sunderLeft float32 // seconds before the sunder falls off
	crack      float32 // seconds left of a Tank Buster's blow: half its armour gone (gunevo.go)
	hell       int8    // burning from a Hellfire minigun's round: its shooter's id + 1, 0 none (gunevo.go)
	BurnDPS    float32
	ID         uint16
	Kind       CreepKind
	LastHit    int8 // player who last damaged it, -1 none, for the bounty
	Shared     bool // that hit was their turret's or a trap's, so the whole team shares the bounty

	// Aggro: a creep hunts a survivor it was pulled, taunted or provoked by, or goes for a
	// structure that caught its eye, instead of following the field to the generator.
	Hunt      int8    // player hunted, -1 none
	HuntLeft  float32 // seconds the hunt lasts
	Siege     int16   // structure gone for, -1 none
	SiegeLeft float32
	Chase     int8    // player chased this tick, for the wire; -1 none
	Swing     Swing   // where its attack is this tick, for the wire
	Face      float32 // the angle to what it attacks, while Swing is set
	swung     Swing   // Swing the tick before
	think     float32 // seconds until it next considers something else to attack

	// Guards of a loot site sleep at home until woken, and go back when led too far.
	Home      int16 // site index + 1, 0 for a creep of the waves
	HX, HY    float32
	Asleep    bool
	Returning bool
	sore      float32 // seconds before a hurt guard, left alone, heals when it settles at home (guardQuiet)
	// A wanderer roams the wastes until a tenth wave calls it in; HX, HY is where it walks.
	Wander bool
	// A sprinter outruns a survivor in bursts while it chases one; sprint is the burst left,
	// below zero the rest before the next.
	Sprinter bool
	second   bool // a shrine's guard put down for a team (reinforce)
	sprint   float32
	slam     float32 // a brute or an abomination: seconds until it can slam the ground again; a broodmother: until her next sac
	brood    uint8   // a broodmother: how many times she has split open (brood.go)
	// The chain (chain.go): whether it has howled since it went for someone, and the seconds
	// until it does.
	shouted bool
	alarm   float32
	// A stun (stun.go): seconds it is stopped for, and until another can land.
	stunLeft, stunCool float32
	// Drawn to the church bell while it rings (church.go), or to the radio mast while it
	// calls (radio.go); the bell outweighs the mast.
	lured, called bool
	// Seconds it has tried to move and got nowhere; past jamAfter the crowd stops pushing it
	// until it has walked jamThrough seconds.
	jam float32
	// A mauler or a goliath (grab.go): the survivor in its hands, their id + 1, 0 none; the
	// seconds it holds them before the throw; its health when it grabbed them; and the
	// seconds until it can grab again; reaching for one, the seconds before its hands close
	// and the survivor reached for, their id + 1 (gripHP its health when it began to reach).
	grip         uint8
	hold, gripHP float32
	grab         float32
	lunge        float32
	lungeAt      uint8
	// Patience with a maze (maze.go): the ground walked inside the build ring, how much it will
	// walk before it frenzies (0 until it first comes in), and whether it has.
	trek, trekMax float32
	Frenzy        bool
	ox, oy        float32 // where it stood a tick ago
	// The traps (traps.go): the bait pit holding it, its index + 1, 0 none, and the seconds the
	// hold has left; thrown by a catapult, the seconds before it comes down at ax, ay, the
	// share of its health the fall takes, and who built the catapult.
	bait     int16
	baitLeft float32
	air      float32
	ax, ay   float32
	fall     float32
	thrower  int8
}

// Structure is a building. Index in World.Structs is its ID; dead slots are reused.
type Structure struct {
	Kind      StructKind
	X, Y      int16 // top-left tile
	W, H      uint8
	HP, MaxHP float32
	Level     uint8            // a wall's or gate's level; for a turret, 1 + the upgrades on all its tracks
	Lv        [NumTracks]uint8 // a turret's track levels
	Owner     int8             // player who built it, -1 for the starting base
	Cool      float32
	Hold      float32 // a trap: seconds a bait pit's hold or a catapult's snap has left (traps.go)
	Facing    uint8   // eighths of a turn from +x towards +y, for a kind whose def has Facing
	Alive     bool
	Ghost     bool  // destroyed, not sold: its outline stays to be rebuilt (see FixAll)
	Open      bool  // a gate swung open: open ground to creeps as well as survivors (maze.go)
	Evo       uint8 // a turret's evolution, 1 or 2 (Evolutions), 0 none
	pulses    uint8 // a cryo tower's pulses, to freeze on every cryoEvery
}

// CX and CY are the structure's centre.
func (s *Structure) CX() float32 { return float32(s.X) + float32(s.W)/2 }

// CY is the structure's vertical centre.
func (s *Structure) CY() float32 { return float32(s.Y) + float32(s.H)/2 }

// WeaponState is one weapon in a player's loadout.
type WeaponState struct {
	Owned   bool
	Dual    bool // the pistol or the katana: a second one, found, in the other hand; the greatsword: tempered with a second one
	Lv      [NumTracks]uint8
	Ammo    int16
	Reload  float32 // seconds of reload left, 0 when ready
	Cool    float32 // seconds until the next shot
	Spin    float32 // the minigun only: how far its barrels are spun up, 0 to 1 (orders.go)
	Evo     uint8   // its evolution, 1 or 2 (WeaponEvos), 0 none
	Breaker bool    // the greatsword only: Worldsplitter ends in Worldbreaker (greatsword.go)
	Rounds  uint8   // the pistol's Sixth Bullet: rounds fired since the last heavy one (gunevo.go)
}

// AbilityState is one of a player's ability slots.
type AbilityState struct {
	Lv   uint8   // 0 locked
	Cool float32 // seconds until it can be cast again
}

// Player is one survivor. The host moves them: clients give orders, the host walks the path.
type Player struct {
	ID        uint8
	Name      string
	Login     string
	X, Y      float32
	Aim       float32
	HP, MaxHP float32
	Alive     bool
	Respawn   float32
	Gold      int32
	Weapons   [NumWeapons]WeaponState
	Cur       WeaponKind
	Gear      [NumGear]uint8
	Abil      [NumAbilities]AbilityState
	Buff      WeaponKind // whose ultimate runs, valid while BuffLeft > 0
	BuffLeft  float32
	Ult       float32 // the ultimate's meter, 0..1; full, Q fires it
	Order     Order
	Kills     uint32
	Damage    float64
	Tally     Tally
	Ready     bool
	Connected bool
	Bot       bool // a survivor the host plays itself beside people: the opening never waits for one
	Firing    bool
	Moving    bool
	Hurt      float32
	Picking   bool    // a blades game's survivor who has not chosen their blade yet (PickBlade)
	Aboard    bool    // got aboard the evac Huey: out of the fight, riding out with it (evac.go)
	Shield    float32 // seconds left of the shield a survivor put back at the base wears; see spawnShield
	// A slow (stun.go): seconds the survivor walks at half speed for, and until another can land.
	slowLeft, slowCool float32
	stunLeft           float32 // seconds a slam keeps the survivor stopped
	steady             float32 // seconds left on their feet again after a stun: no stun or grab lands
	// Caught by a mauler or a goliath (grab.go): held in the hands of the creep holder, or
	// thrown, fly seconds from landing at flyX, flyY tiles a second, to take flyHurt and be
	// stunned flyStun seconds where they come down.
	held             bool
	holder           uint16
	fly, flyX, flyY  float32
	flyHurt, flyStun float32
	Search           float32 // seconds into searching a loot site or reviving a teammate
	lone             bool    // alone at an altar that takes two this tick (Lone)
	Revived          float32 // while down: how far the best revive on them is, 0..1
	Emote            uint8   // 0 none, 1 taunting
	EmoteLeft        float32
	TauntCool        float32
	Taunts           uint8   // taunts so far, wrapping: the page picks the line shouted from it
	TauntLines       uint16  // the lines the pages shout for them, a bit a line: their TAUNTS (taunts.go)
	TauntLine        uint8   // the line their last taunt chose, i+1 for line i, 0 for the walk (taunts.go)
	Sprint           bool    // sprint held
	Winded           bool    // stamina ran out; no sprinting until it is back to windedUntil
	pingFree         uint32  // the tick from which a ping costs nothing; see World.Ping
	Stamina          float32 // 0..1
	Medkits          uint8   // carried, used one at a time with UseMedkit
	Flares           uint8   // carried, dropped one at a time with DropFlare
	flareFree        uint32  // the tick from which the next can be dropped
	Goggles          bool    // night vision: daytime sight at night, and no flashlight
	Heal             float32 // seconds of a medkit's healing left
	steerLeft        float32 // seconds until an OrderSteer lapses without a repeat
	noise            float32 // seconds until firing makes noise again
	Dry              uint8   // searches in a row that found little, which makes the next luckier
	// A choice of two weapons found (offer.go): the two, valid while OfferLeft seconds run, and
	// the levels on each.
	Offer     [2]WeaponKind
	OfferLeft float32
	offerLv   uint8
	Wounds    uint8 // from going down, each taking some of the health they can hold (wounds.go)
	// Searching deeper (deeper.go): 1 + the site just searched that may be searched again, for
	// DeeperLeft more seconds; 0 none. deeperNoise is the seconds until one under way makes its
	// next noise.
	DeeperSite  int
	DeeperLeft  float32
	deeperNoise float32
	lastAct     uint32 // the tick of the player's last command
	leftAt      uint32 // the tick they last left, for a newcomer to a full game (Join)
	Look        uint32 // what the survivor looks like, dealt on joining; see Look

	// A legendary in hand (legend.go): swings so far, for the page to time each; the
	// greatsword's swings in a row and the seconds before that chain lapses; the weapon art
	// running, its seconds left of all of them, where it set off from and where it goes, and the
	// seconds before it can be used again.
	Swings            uint8
	chain             uint8
	chainLeft         float32
	Art               uint8
	ArtLeft, ArtTotal float32
	artX0, artY0      float32
	artX, artY        float32
	ArtCool           float32

	// A Frenzy SMG (gunevo.go): its stacks of rate from kills, and the seconds before they lapse.
	frenzy     uint8
	frenzyLeft float32

	walk walker
	// repairOwed is the part of a gold coin repairs have cost and not yet charged.
	repairOwed float32
	// bountyOwed is the part of a gold coin an office worker's kills have earned and not yet paid.
	bountyOwed float32
}

// Tally is a survivor's game so far, beyond kills and damage, for the scoreboard and the field
// report.
type Tally struct {
	Downs    uint32  // times knocked down
	Revives  uint32  // teammates got back on their feet
	Built    uint32  // structures put up
	Searched uint32  // loot sites searched
	Bosses   uint32  // warlords and wave bosses finished off
	Taken    float64 // damage taken
	Turret   float64 // damage their turrets dealt, part of Damage
}

// Speed is the player's move speed in tiles per second.
func (p *Player) Speed() float32 { return 6 * (1 + .08*float32(p.Gear[GearBoots]) + p.speedBonus()) }

// Tracer is a visible shot for one frame.
type Tracer struct {
	X0, Y0, X1, Y1 float32
	Kind           uint8 // 0..NumWeapons-1 player weapons, 8+ the same under an ultimate (TracerUlt), 16+ turret kinds, 32+ the rest below
}

// TracerSpit marks a spitter's shot, TracerShard a hurler's, TracerNapalm a napalm missile
// in flight and TracerArc an arc web's jump from creep to creep.
const (
	TracerSpit   = 32
	TracerShard  = 35
	TracerNapalm = 36
	TracerArc    = 37
)

// TracerTurret is added to a turret StructKind.
const TracerTurret = 16

// Blast is an explosion or pulse for one frame.
type Blast struct {
	X, Y, R float32
	Kind    uint8 // 0 rocket/cannon, 1 frost, 2 tesla, … 11 the church bell, 12 a sac of bile bursting, 13 the evac Huey setting down (14 is unused)
}

// BlastLanded is the dust the evac Huey raises setting down on the pad.
const BlastLanded = 13

// EffectKind is a lasting effect on the ground.
type EffectKind uint8

const (
	EffGrenade   EffectKind = iota + 1 // in flight from X0, Y0 to X, Y
	EffNapalm                          // a burning pool
	EffAirstrike                       // a target marked, the strike lands when Left runs out
	EffDrop                            // a Huey flying in from X0, Y0; its crate lands on X, Y when Left runs out
	EffSlam                            // a brute's or an abomination's slam coming: it lands on everything within R when Left runs out
	EffBile                            // a broodmother's sac, from X0, Y0: rearing for lobWindup, then in the air; it bursts on X, Y within R when Left runs out
	EffAcid                            // a pool of acid where a sac burst, eating at survivors and structures
	EffSpit                            // a spitter's glob in flight from X0, Y0 to where its mark stood, X, Y; it splashes within R when Left runs out
	EffFissure                         // Worldsplitter's cracked ground, R round X, Y (X0, Y0 the same), erupting until Left runs out (greatsword.go)
	EffFlare                           // a flare burning at X, Y (X0, Y0 the same), lighting R round it until Left runs out (flare.go)
	EffCarpet                          // one blast of a carpet bombing run whose first is at X0, Y0: it lands on X, Y when Left runs out (carpet.go)
)

// Effect is something that lasts more than a tick: a grenade in the air, a pool of napalm.
type Effect struct {
	Kind         EffectKind
	X0, Y0, X, Y float32
	R            float32
	Left, Total  float32
	Damage       float32 // on landing, or per second for a pool
	Owner        int8
	Lv           uint8 // a grenade's level; a slam's creep kind
	Trap         bool  // burning fuel from a pump or an engine: what it kills pays the team
	brood        brood // a sac of bile: the broodmother's site and calls, for what hatches of it
}

// Toast is a message for one player only, such as why a build was refused.
type Toast struct {
	Player uint8
	Level  uint8
	Text   string
}

// Death marks where a creep died, for the corpse decal.
type Death struct {
	X, Y float32
	Kind CreepKind
}

// Note is an announcement shown to everyone.
type Note struct {
	Text  string
	Level uint8 // 0 info, 1 good, 2 bad, NoteChat a player talking, NoteBrief an upgrade
}

// NoteChat is the level of a player's chat line, "name: text".
const NoteChat uint8 = 3

// NoteBrief is the level of a line the chat log shows only for a moment, such as who upgraded
// what: worth seeing as it happens, not worth keeping on screen.
const NoteBrief uint8 = 4

// Ping is a spot a player marked on the map for the team: everyone sees it in the world and
// on the minimap for a few seconds.
type Ping struct {
	Player uint8
	X, Y   float32
	Kind   PingKind
}

// PingKind says what a ping means; the page picks it from what is under the cursor.
type PingKind uint8

const (
	PingHere   PingKind = iota // look here, go here
	PingDanger                 // on a creep: watch out
	PingLoot                   // on a loot site
	PingDefend                 // on a structure: defend it
	NumPingKinds
)

// Projectile is a rocket in flight.
type Projectile struct {
	X, Y, VX, VY float32
	TTL          float32
	Damage       float32
	Blast        float32
	Owner        int8
	Turret       bool    // a missile battery's: its damage counts as the turret's
	Burn         float32 // a napalm missile's: what it bursts on burns this much a second
	Cluster      uint8   // a cluster rocket: flies over creeps to its point and splits into this many bomblets
	Fire         float32 // a Napalm launcher's: seconds the ground burns where it bursts (gunevo.go)
	Buster       bool    // a Tank Buster's: the creep it strikes takes more and loses armour, and it spares its shooter
	ticks        int32   // ticks flown, for where its fuse looks (looks)
}

// Spawn is one creep waiting to enter.
type Spawn struct {
	At   float32
	Kind CreepKind
	X, Y float32
}

// World is the whole simulation state.
type World struct {
	W, H    int
	Terrain []Tile
	Seed    uint64
	Diff    Difficulty
	// FogOfWar hides what no survivor or structure can see. The sim ignores it; clients draw it.
	FogOfWar bool
	// Mode is the kind of game (mode.go): standard, or blades with no guns.
	Mode Mode
	// Wipe is what every survivor down at once does to the game (wipe.go): the difficulty's
	// rule, the end, or a wait for the respawn. Chosen by the host and kept, like Mode.
	Wipe Wipe
	// SecondLoot is how often searching a site deeper finds anything
	// (secondloot.go). Chosen by the host and kept, like Wipe.
	SecondLoot SecondLoot
	// LastWave is the wave whose end calls the evac Huey and so ends the game (evac.go); 0 for
	// an endless game, which goes on until the generator falls.
	LastWave int
	// TauntCool is the seconds between a survivor's taunts (TauntCooldown), chosen by the host
	// and kept, like Mode; 0 is DefaultTauntCool.
	TauntCool float32
	// PadX, PadY is the middle of the helipad the evac Huey lands on (evac.go), on a tile corner.
	PadX, PadY float32
	// PadFound: at night, someone has seen the helipad, or the Huey has come down on it.
	PadFound bool
	Evac     Evac
	// EvacMode is how the evac is had (evacmode.go): the Huey to the pad by the generator, or
	// radioed for from the mast to the military base's helipad. Chosen by the host and kept,
	// like Wipe; the map is dealt for it (NewGameEvac).
	EvacMode EvacMode
	// Times is the evac's clock, worked out for a radio game's map when it is dealt.
	Times     EvacTimes
	radioMast int // a radio game's mast's site, -1 for none
	evacHeld  int // the waves cleared when a radio game's evac was called
	// Seen is the ground the team has found, at night only (discover.go); Found the tiles
	// first seen this tick.
	Seen  Seen
	Found []int32
	// Carpet: the team has found the radio mast, so the armory sells carpet bombing (carpet.go).
	Carpet bool

	Creeps     []Creep
	Structs    []Structure
	Players    []*Player
	Rockets    []Projectile
	Effects    []Effect
	Crates     []Crate // supply crates down and not yet opened
	Guns       []Gun   // weapons survivors dropped, for anyone to pick up (handoff.go)
	gunSerial  uint16  // the last weapon dropped's id
	Sites      []Site
	Rails      []RailLine // the railway across the map (expanse.go)
	keep       []keepArea // the far-out places' own ground, kept clear of what is scattered
	wrecks     []int16    // wreckGrid's tiles
	wrecksFor  int        // len(Sites) when wrecks was built
	pumpIdx    []int      // the fuel pumps' site indices
	pumpsFor   int        // len(Sites) when pumpIdx was built
	turretFire bool       // while turrets fire, so their damage is counted as theirs
	burning    bool       // while burning ground does its damage, which stuns nothing
	blasting   bool       // while a blast does its damage, which, like burning ground, finds creeps in the dark
	dotting    bool       // while a hit is one tick of damage over time (dot)
	trap       bool       // while a fuel pump or an engine blows up or burns, so its kills pay the team
	pot        int32      // shared bounties that did not divide evenly, carried to the next
	ult        struct {
		full float32 // ultFull for wave on difficulty diff
		wave int
		diff Difficulty
	}

	// Per tick outputs, cleared at the start of Step.
	Tracers []Tracer
	Blasts  []Blast
	Deaths  []Death
	Notes   []Note
	Toasts  []Toast
	Pings   []Ping

	Tick       uint32
	Phase      Phase
	free       bool    // tests only: the opening holds nobody at the base (held)
	PhaseLeft  float32 // seconds left of a build phase
	Wave       int
	WaveTime   float32
	Queue      []Spawn // pending spawns of this wave, sorted by At
	QueueHead  int
	CreepsLeft int  // what holds the wave open, worked out each tick by Step (creepsLeft)
	Paused     int8 // the player who paused the game, or -1 while it runs
	sentNotes  int  // how many of Notes and Toasts the last tick already carried
	sentToasts int
	sentPings  int
	stall      float32 // seconds since a creep of the wave last died, once all are out
	aliveLast  int     // creeps of the wave alive at the last count, to tell when one last died
	SpawnPts   [][2]float32
	edgePts    [][2]float32 // the places along the edge a wave's fronts come in by (fronts.go)
	lastFront  float64
	fronted    bool
	frontNames []string
	nextFronts [][][2]float32 // the next wave's, rolled for the break before it (forecast)
	// This wave's affixes, and the next wave's and the sides it comes from (compassBit, 0
	// unsaid), as forecast in the break before it.
	Affix, NextAffix Affix
	NextFrom         uint8
	// The generator's tier, 1 to MaxTier, the gold paid into the next, and whether the
	// Overload has gone off this wave (evolve.go).
	Tier       uint8
	TierPaid   int32
	Overloaded bool
	fell       bool // a survivor went down since the last reap, which looks for a wipe (teamDown)
	// FixAt is the tick Rebuild all may be used again, by anyone: a FixAll that rebuilt or
	// mended anything puts it the difficulty's Fix seconds ahead. At or before Tick, it is ready.
	FixAt uint32
	// CoreFixAt is the tick the generator may be repaired again: each hit on it puts it
	// CoreRepairWait seconds ahead (hurtStruct). At or before Tick, it may.
	CoreFixAt  uint32
	pylons     []int32 // standing amplifier pylons, found afresh each tick
	noArmor    bool    // the shot being dealt ignores armour
	mastery    float32 // while a legendary blade's swing or art is dealt: its mastery (legend.go)
	crit       float32 // while a melee swing or art is dealt: the chance a hit is critical (crit.go)
	critMul    float32 // and what a critical hit's damage is multiplied by
	sunder     uint8   // while a greatsword's blow is dealt: the sunder each hit adds, and its most (greatsword.go)
	sunderCap  uint8
	Core       int // structure index of the generator
	Armory     int
	CoreX      float32
	CoreY      float32
	Best       int // waves survived when the game ended
	TotalKills uint32
	Weather    WeatherKind
	WeatherAmt float32 // 0..1, how strongly it holds

	// The game's closest calls (closest.go), and the most of its hp the generator was down this
	// wave (0..1).
	Closest Closest
	waveDip float32

	weatherNext WeatherKind
	lightning   float32
	shooter     int8 // the player whose shot is being resolved, -1 for turrets and the sky

	structAt []int16 // per tile, structure index or -1; traps are not in it
	floorAt  []int16 // per tile, the trap's structure index or -1 (traps.go)
	// The fields to the generator (flow.go, maze.go): the breach field, the maze field, and
	// the maze field for the big creeps with the tiles they fit on, worked out only when one
	// asks for it.
	flow      flowField
	maze      flowField
	mazeWide  flowField
	wide      []bool
	wideGoals []int32
	wideDirt  bool
	blocks    []uint8 // the fill's scratch: what stops a creep on each tile (flow.go)
	flowDirt  bool
	walls     uint32 // counts the changes to where creeps are stopped (creepWall): a chase field is good only for its count
	frenzied  bool   // a creep of this wave has frenzied, and the team has been told
	goals     []int32
	bell      bell   // the church bell (church.go)
	mast      mast   // the radio mast's switch (radio.go)
	flares    flares // the way to the burning flares (flare.go)
	// The big places' rules this game (bigsites.go): the crane's hulk dropped, the log pile let
	// go, the fair lit; each of the first two once a game at the most.
	hulkDrops, logRuns, fairLights int
	chase                          [MaxPlayers]chaseField
	grid                           spatial
	freeIDs                        []uint16
	// Ids of creeps gone this tick, free from the next. A client diffs one tick against the
	// last, so an id dying and spawning again within a tick would look like the old creep
	// moving: it would keep its kind and slide across the map to the new one.
	freed []uint16
	// Wanderers: seconds until the next one may appear, and when into this wave they rush, 0 none.
	wanderCool float32
	rushAt     float32
	rng        *rand.Rand
	scratch    []int32
	hitBuf     []hitCand
	swingHits  []int32 // the creeps the last melee swing hit (melee)
	near       []int32 // the legendaries' gathering of creeps round a point (legend.go)
	arcDone    []int32 // the creeps a chain of lightning has struck (legend.go)
	shrineList []int   // the shrines' site indices, for as many sites as shrinesFor
	shrinesFor int
	byID       []int32 // creep id -> index in Creeps: set on a spawn, made again at the tick's start and at its end, after the reap
	paths      pathfinder
	reach      []int32 // per tile, its stretch of open terrain (mapwalk.go landLabels)
	rooms      []int16 // per tile, the walled site it is inside (discover.go)
	roomsFor   int     // len(Sites) when rooms was built
	lit        Seen    // at night, the ground in sight this tick (discover.go)
	scopes     []scope // at night, per player, their thermal vision this tick (discover.go)
	scopeR2    float32 // the square of how far thermal vision reaches this tick

	// While the effects run (stepEffects rewrites Effects in place) a slam broken by the cracked
	// ground's blow only notes its ring here, and stepEffects takes it off (breakHold).
	effecting   bool
	brokenRings []Effect
}

// MapW and MapH are the map's size in tiles.
const MapW, MapH = 640, 400

// scatterHouses is how many ruined houses generate tries to scatter across the map, before
// the hamlets add theirs along the roads; some land where a house can't stand, and a fifth of
// those tried in the far ring are let go (thinFar).
const scatterHouses = 240

// farKeep is the share of what is scattered across the map at random that is kept in the far
// ring, past tierFar: the map's rim is left a little emptier than the ground nearer in, room
// for the far-out places, which are what reward the long walk there.
const farKeep = .8

// thinFar reports whether a thing scattered at random dx, dy from the middle of the map is to
// be let go: a fifth of those in the far ring are.
func thinFar(rng *rand.Rand, dx, dy float64) bool {
	return dx*dx+dy*dy >= tierFar*tierFar && rng.Float64() >= farKeep
}

// New builds a world from a seed at the default difficulty.
func New(seed uint64) *World { return NewGame(seed, DefaultDifficulty) }

// NewGame builds a world from a seed: terrain, the base with its starting turrets and (but on brutal)
// its walls and gates, the spawn points on the map edge, and the loot sites with their guards.
// Its evac is the pad's.
func NewGame(seed uint64, diff Difficulty) *World { return NewGameEvac(seed, diff, EvacModePad) }

// NewGameEvac is NewGame for the evac mode evac. A pad game is dealt round the helipad by the
// generator; a radio game has none there, its pad the military base's, and its evac's clock
// worked out from the map's walks (evacmode.go). The rest of the map is the seed's either way.
func NewGameEvac(seed uint64, diff Difficulty, evac EvacMode) *World {
	const w, h = MapW, MapH
	if diff >= NumDifficulties {
		diff = DefaultDifficulty
	}
	if evac >= NumEvacModes {
		evac = EvacModePad
	}
	wd := &World{W: w, H: h, Seed: seed, Diff: diff, LastWave: DefaultLastWave, EvacMode: evac, radioMast: -1, shooter: -1, Paused: -1, rng: rand.New(rand.NewPCG(seed, seed^0x9e3779b97f4a7c15))}
	var ruins []ruin
	wd.Terrain, ruins, wd.Rails = generate(seed, w, h)
	wd.keep = keepAreas(ruins)
	wd.structAt = make([]int16, w*h)
	wd.floorAt = make([]int16, w*h)
	for i := range wd.structAt {
		wd.structAt[i] = -1
		wd.floorAt[i] = -1
	}
	wd.freeIDs = make([]uint16, 0, MaxCreeps)
	for i := MaxCreeps - 1; i >= 0; i-- {
		wd.freeIDs = append(wd.freeIDs, uint16(i))
	}
	wd.Creeps = make([]Creep, 0, 4096)
	wd.byID = make([]int32, MaxCreeps)
	wd.paths.init(w, h)
	wd.grid.init(w, h)
	wd.flow.init(w, h)
	wd.maze.init(w, h)
	wd.mazeWide.init(w, h)
	wd.buildBase()
	wd.SpawnPts = spawnPoints(wd.Terrain, w, h)
	wd.Phase = PhaseBuild
	wd.PhaseLeft = wd.diff().First
	wd.flowDirt = true
	wd.updateFlow()
	// Keep only spawn points with a way in; the road ends always have one.
	pts := wd.SpawnPts[:0]
	for _, p := range wd.SpawnPts {
		if wd.flow.dist[int(p[1])*w+int(p[0])] < unreachable {
			pts = append(pts, p)
		}
	}
	wd.SpawnPts = pts
	wd.edgePts = wd.edgePoints()
	if evac == EvacModeRadio {
		wd.padFromRuins(ruins)
	} else {
		wd.placePad(seed, ruins)
	}
	wd.Sites = wd.placeSites(ruins)
	for i := range wd.Sites {
		if s := &wd.Sites[i]; s.Kind.Wreck() {
			s.Yaw = wd.wreckYaw(i, int(s.X), int(s.Y))
		}
	}
	wd.Sites = wd.placeExpanse(wd.Sites, ruins)
	// A radio game's pad is laid before the deck's places, so they keep off it, and its
	// timers after them, as they change the walk.
	if evac == EvacModeRadio {
		wd.placeRadioPad(seed, ruins)
	}
	wd.Sites = wd.placeBig(wd.Sites)
	wd.Sites = wd.placeSmall(wd.Sites)
	if evac == EvacModeRadio {
		wd.timeRadio()
	}
	for i := range wd.Sites {
		wd.spawnGuards(i)
	}
	wd.countGuards()
	wd.fillWanderers()
	wd.forecast()
	return wd
}

// At returns the tile at x, y; outside the map is rock.
func (w *World) At(x, y int) Tile {
	if x < 0 || y < 0 || x >= w.W || y >= w.H {
		return TRock
	}
	return w.Terrain[y*w.W+x]
}

// StructAt returns the structure index covering tile x, y, or -1.
func (w *World) StructAt(x, y int) int {
	if x < 0 || y < 0 || x >= w.W || y >= w.H {
		return -1
	}
	return int(w.structAt[y*w.W+x])
}

// baseRadius is the half-width of the starting walls' square.
const baseRadius = 14

// buildBase lays out the generator, the armory, a square of walls with a gate on each side,
// floor inside, and four gun turrets by the gates. A bare difficulty (brutal) has no walls or
// gates.
func (w *World) buildBase() {
	cx, cy := w.W/2, w.H/2
	w.CoreX, w.CoreY = float32(cx), float32(cy)
	const r = baseRadius
	for y := cy - r - 2; y <= cy+r+2; y++ {
		for x := cx - r - 2; x <= cx+r+2; x++ {
			if y >= cy-r && y <= cy+r && x >= cx-r && x <= cx+r {
				w.Terrain[y*w.W+x] = TFloor
			} else if w.Terrain[y*w.W+x].Solid() {
				w.Terrain[y*w.W+x] = TGrass
			}
		}
	}
	w.Core = w.place(SCore, cx-2, cy-2, -1)
	w.Tier = 1
	w.Armory = w.place(SArmory, cx+6, cy-1, -1)
	for i := -r; i <= r && !w.diff().Bare; i++ {
		for _, p := range [][2]int{{cx + i, cy - r}, {cx + i, cy + r}, {cx - r, cy + i}, {cx + r, cy + i}} {
			if w.StructAt(p[0], p[1]) >= 0 {
				continue
			}
			kind := SWall
			if i >= -1 && i <= 1 {
				kind = SGate
			}
			w.place(kind, p[0], p[1], -1)
		}
	}
	for _, p := range [][2]int{{cx - 3, cy - r + 2}, {cx + 3, cy + r - 2}, {cx - r + 2, cy + 3}, {cx + r - 2, cy - 3}} {
		w.place(STurretGun, p[0], p[1], -1)
	}
}

// place puts a structure down without checks and returns its index.
func (w *World) place(k StructKind, x, y int, owner int8) int {
	d := Structs[k]
	s := Structure{Kind: k, X: int16(x), Y: int16(y), W: d.W, H: d.H, HP: d.HP, MaxHP: d.HP, Level: 1, Owner: owner, Alive: true}
	idx := -1
	for i := range w.Structs {
		o := &w.Structs[i]
		if o.Ghost && int(o.X) < x+int(d.W) && x < int(o.X)+int(o.W) && int(o.Y) < y+int(d.H) && y < int(o.Y)+int(o.H) {
			o.Ghost = false // built over
		}
		if idx < 0 && !o.Alive && !o.Ghost {
			idx = i
		}
	}
	if idx < 0 {
		w.Structs = append(w.Structs, s)
		idx = len(w.Structs) - 1
	} else {
		w.Structs[idx] = s
	}
	grid := w.structAt
	if d.Floor {
		grid = w.floorAt
	}
	for ty := y; ty < y+int(d.H); ty++ {
		for tx := x; tx < x+int(d.W); tx++ {
			grid[ty*w.W+tx] = int16(idx)
		}
	}
	if !d.Floor {
		w.flowDirt = true
		w.walls++
	}
	return idx
}

// remove destroys a structure.
func (w *World) remove(idx int) {
	s := &w.Structs[idx]
	grid := w.structAt
	if Structs[s.Kind].Floor {
		grid = w.floorAt
	}
	for ty := int(s.Y); ty < int(s.Y)+int(s.H); ty++ {
		for tx := int(s.X); tx < int(s.X)+int(s.W); tx++ {
			grid[ty*w.W+tx] = -1
		}
	}
	s.Alive = false
	// Its slot goes to the next thing built (place): what was aimed at it goes now, or it
	// would turn on whatever comes to stand in the slot.
	for i := range w.Creeps {
		if w.Creeps[i].Siege == int16(idx) {
			w.Creeps[i].Siege = -1
		}
	}
	for _, p := range w.Players {
		if o := &p.Order; (o.Kind == OrderRepair || o.Kind == OrderGate) && o.Struct == idx {
			if o.Kind == OrderGate {
				p.Search = 0 // the gate's swing under way
			}
			o.Kind = OrderIdle
		}
	}
	if !Structs[s.Kind].Floor {
		w.flowDirt = true
		w.walls++
	}
}

// ruin is a walled place the generator built: a ruined house, an overrun outpost or the gas
// station's shop. For an outpost, cx, cy is the middle of its keep; for the station, pumps
// are the tiles of its fuel pumps.
type ruin struct {
	x, y, w, h int
	kind       RuinKind // a house's shape (ruins.go)
	hamlet     bool     // one of a hamlet's, its door to the street (landmarks.go)
	outpost    bool
	cx, cy     int
	station    bool
	pumps      [][2]int
	plane      bool // the crashed plane, lying at yaw round cx, cy (plane.go)
	yaw        float32
	church     bool // the church, its tower towards yaw and its bell rope at cx, cy (church.go)
	shrine     bool // a shrine, its gate towards yaw and its altar searched from cx, cy (legend.go)
	// The places of landmarks.go, each searched from cx, cy, its plan's rows towards yaw: the
	// army checkpoint (x, y, w, h its tent) with its trucks, the cemetery and the quarantine camp.
	checkpoint, cemetery, camp bool
	trucks                     [][2]int
	// The expanse's ground (expanse.go), each round cx, cy: a farmstead's yard, the quarry's
	// pit (its long axis towards yaw), a hunter's clearing (its way out towards yaw).
	farm, quarry, cabin bool
	// The military base (base.go), laid from its plan as the cemetery is, searched from cx, cy;
	// and the radio station's cleared ground (radio.go), its mast at cx, cy.
	base, radio bool
}

// generate makes the terrain: grass with dirt and sand patches, lakes, forests, ruined
// buildings, four roads into the middle with hamlets along them, the landmarks, and the
// expanse's ground and railway (expanse.go). Deterministic for a seed. It also returns the
// ruins it built and the railway.
func generate(seed uint64, w, h int) ([]Tile, []ruin, []RailLine) {
	var houses []ruin
	rng := rand.New(rand.NewPCG(seed, 0x5eed))
	t := make([]Tile, w*h)
	n1 := newNoise(rng)
	n2 := newNoise(rng)
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			fx, fy := float64(x), float64(y)
			wet := n1.at(fx/38, fy/38)*0.7 + n1.at(fx/11, fy/11)*0.3
			wood := n2.at(fx/24, fy/24)*0.75 + n2.at(fx/6, fy/6)*0.25
			tile := TGrass
			switch {
			case wet > .72:
				tile = TWater
			case wet > .67:
				tile = TSand
			case wood > .70:
				tile = TTree
			case wood < .22:
				tile = TDirt
			}
			t[y*w+x] = tile
		}
	}
	// Ruined houses of all kinds (ruins.go), so creeps funnel round them.
	for i := 0; i < scatterHouses; i++ {
		k := pickRuin(rng)
		bw, bh := ruinBox(rng, k)
		bx, by := 2+rng.IntN(w-bw-4), 2+rng.IntN(h-bh-4)
		// None stand on ground the team can build on.
		nx, ny := max(bx, min(w/2, bx+bw)), max(by, min(h/2, by+bh))
		if dx, dy := nx-w/2, ny-h/2; dx*dx+dy*dy < (BuildRadius+3)*(BuildRadius+3) {
			continue
		}
		if thinFar(rng, float64(bx+bw/2-w/2), float64(by+bh/2-h/2)) {
			continue
		}
		houses = append(houses, ruin{x: bx, y: by, w: bw, h: bh, kind: k})
		house(t, w, rng, bx, by, bw, bh, k, faceAny)
	}
	houses = outposts(t, w, h, rng, houses)
	// Roads from each edge to the base, wobbling a little, two tiles wide.
	cx, cy := w/2, h/2
	roads := make([][][2]int, 4)
	road := make([]bool, w*h)
	for ri, e := range [][2]int{{0, cy}, {w - 1, cy}, {cx, 0}, {cx, h - 1}} {
		x, y := float64(e[0]), float64(e[1])
		for step := 0; step < w+h; step++ {
			dx, dy := float64(cx)-x, float64(cy)-y
			d := math.Hypot(dx, dy)
			if d < 2 {
				break
			}
			wob := (n1.at(x/20, y/20) - .5) * 1.6
			ang := math.Atan2(dy, dx) + wob
			x += math.Cos(ang)
			y += math.Sin(ang)
			roads[ri] = append(roads[ri], [2]int{int(x), int(y)})
			for oy := 0; oy <= 1; oy++ {
				for ox := 0; ox <= 1; ox++ {
					xi, yi := int(x)+ox, int(y)+oy
					if xi >= 0 && yi >= 0 && xi < w && yi < h {
						t[yi*w+xi] = TDirt
						road[yi*w+xi] = true
					}
				}
			}
		}
	}
	houses, hamletAt := hamlets(t, w, h, rng, roads, road, houses)
	// The deck's big places each from a generator of its own (deck.go), so what one rolls, or
	// not drawn does not roll, moves nothing else.
	deck := DrawDeck(seed)
	own := func(k uint64) *rand.Rand { return rand.New(rand.NewPCG(seed, k)) }
	if deck.Big[CardStation] {
		houses = gasStation(t, w, h, own(0x57a710), roads, road, houses)
	}
	if deck.Big[CardPlane] {
		houses = planeCrash(t, w, h, own(0x91a4e), road, houses)
	}
	houses = church(t, w, h, rng, road, houses)
	houses = shrines(t, w, h, rng, road, houses)
	houses = checkpoint(t, w, h, rng, roads, road, houses, hamletAt)
	if deck.Big[CardCemetery] {
		houses = cemetery(t, w, h, own(0xce3e7), road, houses)
	}
	if deck.Big[CardCamp] {
		houses = camp(t, w, h, own(0xca3b), road, houses)
	}
	houses, rails := expanseGround(t, w, h, seed, road, houses)
	// A solid border, so nothing walks off the edge.
	for x := 0; x < w; x++ {
		t[x], t[(h-1)*w+x] = TRock, TRock
	}
	for y := 0; y < h; y++ {
		t[y*w], t[y*w+w-1] = TRock, TRock
	}
	return t, houses, rails
}

// spawnPoints picks open tiles just inside the border: the four road ends and four corners.
func spawnPoints(t []Tile, w, h int) [][2]float32 {
	want := [][2]int{{2, h / 2}, {w - 3, h / 2}, {w / 2, 2}, {w / 2, h - 3}, {4, 4}, {w - 5, 4}, {4, h - 5}, {w - 5, h - 5}}
	var pts [][2]float32
	for _, p := range want {
		// Walk towards the middle until an open tile.
		x, y := p[0], p[1]
		for i := 0; i < 60 && t[y*w+x].Solid(); i++ {
			x += sign(w/2 - x)
			y += sign(h/2 - y)
		}
		for oy := -1; oy <= 1; oy++ {
			for ox := -1; ox <= 1; ox++ {
				if xi, yi := x+ox, y+oy; xi > 0 && yi > 0 && xi < w-1 && yi < h-1 && t[yi*w+xi].Solid() {
					t[yi*w+xi] = TDirt
				}
			}
		}
		pts = append(pts, [2]float32{float32(x) + .5, float32(y) + .5})
	}
	return pts
}

// noise is a small value-noise generator, enough for terrain.
type noise struct{ perm [512]uint8 }

func newNoise(rng *rand.Rand) *noise {
	n := &noise{}
	p := rng.Perm(256)
	for i := 0; i < 512; i++ {
		n.perm[i] = uint8(p[i&255])
	}
	return n
}

func (n *noise) at(x, y float64) float64 {
	xi, yi := int(math.Floor(x)), int(math.Floor(y))
	xf, yf := x-math.Floor(x), y-math.Floor(y)
	u, v := xf*xf*(3-2*xf), yf*yf*(3-2*yf)
	h := func(i, j int) float64 { return float64(n.perm[(int(n.perm[i&255])+j)&511]) / 255 }
	a, b := h(xi, yi), h(xi+1, yi)
	c, d := h(xi, yi+1), h(xi+1, yi+1)
	return a + (b-a)*u + (c-a)*v + (a-b-c+d)*u*v
}

func abs(v int) int {
	if v < 0 {
		return -v
	}
	return v
}

func sign(v int) int {
	switch {
	case v > 0:
		return 1
	case v < 0:
		return -1
	}
	return 0
}

// outpostMax is the most overrun outposts a map has: the first that fit, in the order they are
// tried, with their spacing, and no more are tried after. outpostNear is how far from the
// middle the nearest may stand; it stays where the middle ring is.
const (
	outpostMax  = 4
	outpostNear = 108
)

// outposts builds the overrun outposts, big walled compounds well out from the base: an outer
// wall with a gate on each side, a few walls breaking up the yard, and a keep in the middle
// with a door. Houses they land on are torn down.
func outposts(t []Tile, w, h int, rng *rand.Rand, houses []ruin) []ruin {
	var forts []ruin
	set := func(x, y int, k Tile) {
		if x > 0 && y > 0 && x < w-1 && y < h-1 {
			t[y*w+x] = k
		}
	}
	for try := 0; try < 600 && len(forts) < outpostMax; try++ {
		fw, fh := 20+rng.IntN(7), 16+rng.IntN(5)
		fx, fy := 3+rng.IntN(w-fw-6), 3+rng.IntN(h-fh-6)
		cx, cy := fx+fw/2, fy+fh/2
		if math.Hypot(float64(cx-w/2), float64(cy-h/2)) < outpostNear {
			continue
		}
		clash := false
		for _, f := range forts {
			if fx < f.x+f.w+16 && f.x < fx+fw+16 && fy < f.y+f.h+16 && f.y < fy+fh+16 {
				clash = true
			}
		}
		if clash {
			continue
		}
		// Clear the ground, a margin round it too, and the houses on it.
		for y := fy - 2; y < fy+fh+2; y++ {
			for x := fx - 2; x < fx+fw+2; x++ {
				set(x, y, TDirt)
			}
		}
		kept := houses[:0]
		for _, r := range houses {
			if r.x < fx+fw+2 && fx-2 < r.x+r.w && r.y < fy+fh+2 && fy-2 < r.y+r.h {
				continue
			}
			kept = append(kept, r)
		}
		houses = kept
		// The outer wall, with a three-wide gate in the middle of each side.
		for x := fx; x < fx+fw; x++ {
			if abs(x-cx) > 1 {
				set(x, fy, TRock)
				set(x, fy+fh-1, TRock)
			}
		}
		for y := fy; y < fy+fh; y++ {
			if abs(y-cy) > 1 {
				set(fx, y, TRock)
				set(fx+fw-1, y, TRock)
			}
		}
		// The keep: 8 by 6 round the middle, its door facing a random side.
		kx, ky, kw, kh := cx-4, cy-3, 8, 6
		door := rng.IntN(4)
		for x := kx; x < kx+kw; x++ {
			for _, y := range []int{ky, ky + kh - 1} {
				if !((door == 0 && y == ky || door == 1 && y == ky+kh-1) && abs(x-cx) <= 1) {
					set(x, y, TRock)
				}
			}
		}
		for y := ky; y < ky+kh; y++ {
			for _, x := range []int{kx, kx + kw - 1} {
				if !((door == 2 && x == kx || door == 3 && x == kx+kw-1) && abs(y-cy) <= 1) {
					set(x, y, TRock)
				}
			}
		}
		// Broken walls across the yard, cover for the guards and for whoever comes in.
		for i := 0; i < 4; i++ {
			x, y := fx+2+rng.IntN(fw-4), fy+2+rng.IntN(fh-4)
			if x >= kx-2 && x < kx+kw+2 && y >= ky-2 && y < ky+kh+2 {
				continue
			}
			n := 3 + rng.IntN(3)
			for k := 0; k < n; k++ {
				if i%2 == 0 {
					set(x+k, y, TRock)
				} else {
					set(x, y+k, TRock)
				}
			}
		}
		forts = append(forts, ruin{x: fx, y: fy, w: fw, h: fh, outpost: true, cx: cx, cy: cy})
	}
	return append(forts, houses...)
}
