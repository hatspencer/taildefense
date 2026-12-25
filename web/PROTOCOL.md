# Browser protocol

The browser never talks to the game host. `td host` and `td join` each run a small web
server on `127.0.0.1` that serves this client and relays to the host over the tailnet:

```
browser ──WebSocket (localhost)──▶ td (this machine) ──TCP, deflate, deltas (tailnet)──▶ host
```

The local `td` decodes the host's delta stream into a replica. It sends the browser a
**full view of the world every tick**, 30 Hz. The welcome's `tickRate` gives the rate, and the
page paces itself by that rather than assuming it. Localhost bandwidth is free, so the page
keeps no delta state: each frame replaces the last. Interpolation between frames is the
page's business (it keeps a short buffer of them).

## Connecting

The page is opened as `http://127.0.0.1:PORT/#TOKEN`. It connects to
`ws://127.0.0.1:PORT/ws?token=TOKEN` (same host and port as the page). Before the handshake, td
refuses a foreign `Origin` with HTTP 403. A wrong or missing token gets the handshake and
then only a close frame. Such a token comes from a tab left open from an earlier td, or from a
link from another game. The close frame has code 1008 and a reason starting `refused by td`.
On that socket td sends nothing else and reads nothing the page sends. That socket never replaces
the tab that is playing. A refused handshake would reach the page as 1006, the same as td
being away for a moment, and the page retries on 1006. On 1008 the page stops and says the link
no longer opens a game. The page counts itself connected only once td has sent its first
message. One browser tab plays at a time. A new connection replaces the old one, and the old
one receives `{"t":"end","reason":"the game was opened in another tab"}`.

When a game ends, the page draws the field report as a PNG. It POSTs the PNG to
`/shot?token=TOKEN&wave=N`, with the same token and `Origin` checks. The POST may hold at most
12 MB. td keeps the PNG in `screenshots/` under its install folder. It answers
`{"path": "~/…/taildefense-….png"}`.

td keeps the page's flags from one game to the next (`web/src/flags.ts`). Every game has a new
port, and the browser's `localStorage` goes by the port too. The flags belong to this machine: td
never sends them to the host. Both requests take the same token and `Origin` checks as `/shot`:

- `GET /flags?token=TOKEN` answers `{"td.pixel": "off"}`, the flags set so far. The page asks
  before it starts the renderer, so the flags are not in the welcome.
- `POST /flags?token=TOKEN` takes `{"key": "td.pixel", "value": "off"}` and answers 204. An empty
  value removes the flag.

| Flag | Value |
| --- | --- |
| `td.firstrun` | `1` once the player closed the First steps window |
| `td.pixel` | the pixel view: `auto` or `off` |
| `td.webgpu-failed` | JSON: `ua`, the browser that lost its WebGPU device, and `at`, when (ms) |
| `td.webgpu-proven` | the user agent of the browser whose WebGPU passed its trial |

td refuses any other key with 400. It also refuses a value over 512 bytes, or one the prefs file
cannot hold, such as a line break. Where td gives no flags, the page keeps them in
`localStorage`. The demo always does.

On every (re)connection td sends, in this order:

1. the `welcome` JSON
2. the terrain binary message
3. `soundbites`
4. then frames.

A reload of the page therefore resumes the same game.

## Server → browser

Text messages are JSON objects with a `t` field. Binary messages start with a type byte.

A page that falls behind does not get everything. td sends in this order:

- Messages that must arrive, in the order they were sent, however far behind the page is.
  These are `welcome`, the terrain, `soundbites` and the MVP's soundbite, `difficulty`,
  `lastWave`, `toast` and `end`.
- Then the rest, which td drops when 64 are already waiting: `ack`, `net`, `netstats`, `path`,
  `status`. A newer one of each soon follows.
- Then the frames. Only the newest 4 wait; an older one is dropped (`pageDrop` in `netstats`).

A restart's `welcome` throws away the frames and droppable messages still waiting from the
game before. No frame of the last game comes after it.

### `welcome` (text)

td sends it on connect. It sends it again when the host restarts the game, on a new map or
the same one. The page resets everything it knows, and a terrain message follows.

```jsonc
{
  "t": "welcome",
  "proto": 47,
  "version": "a1b2c3d",
  "you": 0,                    // your player id; a restart's welcome may say another (below)
  "w": 480, "h": 300,          // map size in tiles
  "seed": "1234567",           // string: it is a uint64
  "host": "box",               // the host machine
  "hosting": true,             // this td is the host (leaving ends the game for everyone)
  "hint": "td join box",       // how friends join, "" when only this machine can
  "tickRate": 30,              // ticks a second, and so frames; the demo runs at 20
  "difficulty": {"id": 1, "name": "Normal"},   // chosen by the host before hosting
  "difficulties": ["Easy", "Normal", "Hard", "Brutal"],
  "fogOfWar": false,           // the host's FOG setting (fog of war): the client hides what the team cannot see
  "mode": "standard",          // the host's MODE: "standard", or "blades" (no guns; the armory and
                               // loot hand none over, and each survivor picks a blade to start)
  "startBlades": [6, 7, 8],    // in a blades game, the weapon kinds a survivor picks from (pickBlade)
  "dark": 3,                   // hard and brutal: night, a survivor's sight radius; absent otherwise.
                               // Night is every frame whose phase isn't the build phase (0); in a
                               // break it is day: DAY_SIGHT all round (x2 with a rifle), no
                               // flashlight, but ground never seen stays unfound (World.Night)
  "cone": 11,                  // brutal: the flashlight's reach along the aim at night (x2 with a rifle); then only what is lit now shows
  "seen": "base64",            // with dark, the ground the team has found, by day or night: a bit per tile (y*w+x), low bit first
  "weathers": [                // index = weather kind in the frame
    {"name": "Clear", "info": ""},
    {"name": "Fog", "info": "everyone sees and shoots 25% less far; creeps notice you later"}
  ],
  "taunt": {"cool": 12, "radius": 12, "time": 5},  // the taunt command: cooldown s (the host's TAUNT_COOLDOWN), pull radius, s hunted
  "revive": {"reach": 1.6, "time": 2.5, "hp": 0.4}, // stand within reach for time seconds; up with hp*maxHp
  "medkit": {"heal": 0.4, "time": 3, "max": 3, "cost": 60}, // one heals heal*maxHp over time s; carry max; cost gold (a nurse: heal 0.5, max 4)
  "flare": {"time": 45, "radius": 14, "max": 3, "cost": 100}, // one burns time s and lights radius tiles; carry max; cost gold
  "goggles": 3000,             // night vision goggles' price: daytime sight at night, instead of the flashlight
  "lastWave": 40,              // the wave whose end calls the evac Huey; 0 for an endless game.
                               // The host may raise it in play (extendWaves): a page then gets
                               // a lastWave message, and a later welcome has the new value
  "patience": [3.5, 3, 2.6, 2.2], // per difficulty: a creep walks this times the straight way in
                               // from where it entered the build ring (+12 tiles) before it frenzies
  "gate": {"time": 0.8, "cool": 4, "reach": 2.3}, // working a gate: s at it, s before it swings again, how near
  "affixes": ["armoured", "hasty", "sappers", "splitters"], // a wave's affixes, bit by bit (1, 2, 4, 8)
  "roles": [                   // the classes, index = (look & 15) % 10: the archetype's name and
    {"name": "paramedic", "passive": "revives in 40% less time"},  // its passive (internal/game/roles.go),
    {"name": "mechanic", "passive": "repairs 50% faster"}          // the scoreboard's cards write both out
  ],
  "tiers": {"step": 100, "max": 3,  // the generator's tiers: gold a pay-in puts in, the top tier,
    "pylon": 2, "evolve": 3,        // the tier that unlocks the pylon, and evolutions (once a
    "evolveAt": 12,                 // turret's tracks add up to evolveAt), and the Overload
    "overload": 3, "overloadReach": 18},
  "evac": {                    // absent in an endless game. The helipad and the Huey's timing, seconds:
    "mode": "pad",             // the host's EVAC: "pad" or "radio" (below)
    "mast": {"x": 61, "y": 232},  // radio only: the radio mast the evac is called from, its tile's middle
    "call": 139,               // radio only: the call deadline, from the last wave's end
    "pad": {"x": 182, "y": 138},  // the pad's middle, on a tile corner; it is 2*half tiles square.
    "half": 3,                 // With dark it shows once any of its tiles has been seen, or
    "reach": 4,                // once the Huey is down on it. A survivor boards within reach of
    "board": 1,                // the middle, taking board seconds unhurt.
    "inbound": 60, "flight": 16, "settle": 3,  // call to touchdown; the last flight of it in sight, the last settle coming down
    "wait": 90, "last": 30,    // on the pad at most wait, at most last once someone is aboard;
                               // inbound and wait are this game's (radio: from the map and difficulty)
    "depart": 10, "climb": 2.5 // lift-off to off the map; the first climb of it rising over the pad
  },
  "volume": 70,                // this machine's VOLUME setting, 0 (no sound) to 100; not the host's
  "music": 50,                 // this machine's MUSIC setting, 0 (no music) to 100 of the volume
  "reticle": true,             // this machine's RETICLE setting: the ground reticle under the cursor drawn
  "reticleSize": 100,          // this machine's RETICLE_SIZE setting, 50 to 300 percent; 0 or absent is 100
  "tauntFavourite": "scum",    // this machine's TAUNT_FAVOURITE setting: the line a double tap of J shouts,
                               // by name. Absent is a random line, and so is a line off in tauntLines
  "core": {"x": 160, "y": 100},// generator centre, tiles
  "buildRadius": 40,           // building only within this distance of core
  "openingReach": 16,          // before wave 1 (phase build, wave 0) survivors stay within this of
                               // core along either axis, a square fence the page draws and its walk
                               // prediction stops at; nothing is searched ("loot" refused) until then
  "shopRadius": 4.5,           // shop only within this distance of the armory centre
  "maxLevel": 5,               // weapon track and gear max level
  "maxStructLevel": 5,         // a wall's or gate's; a turret's tracks go to maxLevel
  "repairCostPerHP": 0.1,      // gold per hit point repaired, at most
  "sellFraction": 0.5,         // selling returns this share of price + upgrades, times hp/maxHp
  "repairShare": 0.5,          // ...and repair costs at most this share of price + upgrades per maxHp a hit point
  "tracks": ["damage", "fire rate", "handling", "special"],
  "turretTracks": ["damage", "fire rate", "range", "special"],   // a turret's, as in a frame's track levels
  "creeps": [                  // index = creep kind
    {"name": "walker", "hp": 40, "speed": 1.7, "radius": 0.45, "size": 1, "ranged": false, "bounty": 3,
     "rate": 1, "windup": 0.4}   // blows per second; seconds each is wound up (creep flag 64)
  ],
  "weapons": [                 // index = weapon kind
    {
      "name": "Pistol", "short": "PST", "price": 0, "range": 14,
      "fire": "hitscan",       // hitscan | rocket | melee (the crowbar: no ammo)
      "special": "+1 pierce",
      "goodFor": "free, cheap to upgrade",   // shown beside the name in a find's choice of two
      "costs": [[60, 93, 144, 223, 346], ...],      // [track][level] price to go level -> level+1
      "values": [["14 dmg", "17 dmg", ...], ...],   // [track][level 0..5] what the track gives
      "ult": {"name": "Dead Eye", "desc": "...", "time": 1.5, "range": 0, "radius": 0, "target": "self"}
      // the ultimate on Q: time s it runs (0 for the launcher's one-shot MIRV), range and radius
      // for a "point" ultimate cast at the cursor
      // Every weapon has "evolve": [{"name", "desc", "range": 1} × 2], its two evolutions once
      // its tracks add up to tiers.evolveAt, and "evoCost", what one costs: a gun 1500 + twice
      // its price (the pistol 1500 .. the launcher 5500), the crowbar 3000, a legendary 5000.
      // A legendary blade (7 katana, 8 greatsword) adds: "legend": true (found, never sold),
      // "art": {"name": "Flash Draw", "desc": "...", "range": 7, "cool": 6}, its weapon art on F
      // in place of the dash while it is in hand. The crowbar (6) has "art" (Home Run) too,
      // without "legend"; a gun has no "art" (F is the dash). The greatsword has "breaker":
      // {"name": "Worldbreaker", "desc": "...", "cost": 3000}, bought once with evolveWeapon
      // branch 3 when every track is full and it has evolved.
    }
  ],
  "gear": [ {"name": "Armor", "info": "+25 max HP", "costs": [90, 153, 260, 442, 752]} ],
                               // 0 Armor, 1 Boots, 2 Vitamins (regeneration), 3 Scavenger (luck when searching)
  "abilities": [               // index = ability slot 0..3; "key" is what the client binds it to (Q Shift F V)
    {"name": "Ultimate", "key": "Q", "desc": "the equipped weapon's ultimate",
     "target": "point", "range": 0, "cool": [0], "costs": [0], "always": true},
    {"name": "Grenade", "key": "Shift", "desc": "...", "target": "point", "range": 12,
     "radius": [3, 3.5, 4, 4.5, 5], "cool": [8, 7, 6, 5.5, 5], "costs": [200, 400, 700, 1100, 1600],
     "always": false}           // each array is as long as the ability's top level
    // The airstrike (slot 3) ends at level 3 until the team finds carpet bombing, its level 4.
    // From then on its arrays have a fourth entry, and it adds "carpet": {"level": 4,
    // "name": "Carpet bombing", "desc": "...", "blasts": 6, "length": 30, "near": 0.25} (below)
  ],
  "structs": [                 // index = struct kind; 0 is "none"
    {"name": "Wall", "price": 20, "hp": 320, "w": 1, "h": 1, "range": 0, "turret": false,
     "key": "1", "desc": "...", "upgrade": [0, 16, 32, 48, 64],   // [level] price level -> level+1
     "upgradable": true},      // turrets, walls and gates go up levels; a wall only gets tougher
    {"name": "Gun turret", "price": 120, "hp": 220, "w": 1, "h": 1, "range": 9, "turret": true,
     "key": "3", "desc": "...", "upgradable": true,
     "upgrade": [36, 54, 81, 122, 182],              // a turret: price to raise any track from level
     "ranges": [9, 9.7, 10.4, 11.2, 11.9, 12.6],     // reach at each range track level 0..5
     "special": "+1 pierce",                         // what the special track adds a level
     "values": [["11 dmg", "14 dmg", ...], ...],     // [track][level 0..5] what the track gives
     "evolve": [{"name": "Gatling", "desc": "...", "range": 1},   // a turret's two evolutions, 1 and
                {"name": "Penetrator", "desc": "...", "range": 1}]}  // 2; range multiplies its reach
  ],
  // The amplifier pylon (13) has "tier": 2: it can be built once the generator is at tier II.
  // A trap (11 bait pit, 12 catapult pit, both 3 by 3) has "floor": true: laid flat, it stops
  // neither creeps nor survivors, and the maze runs over it. The catapult pit's def has "air":
  // the seconds a creep it throws is in the air, for the page to draw the arc over, and
  // "stun": the seconds it is stunned once down, which the page shows it lying flat. It also
  // has "facing": true: it is placed turned one of eight ways (the build command's "facing")
  // and throws that way, 6 to 10 tiles out, within 15 degrees of it.
  "buildable": [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13],  // 9 sniper tower, 10 missile battery
  "siteKinds": [               // index = site kind
    {"name": "Ruined house", "search": 3},   // search: seconds it takes
    {"name": "Car wreck", "search": 2},
    {"name": "Supply crate", "search": 1.5},
    {"name": "Overrun outpost", "search": 6},
    {"name": "Pickup truck", "search": 2.5},
    {"name": "Police cruiser", "search": 2.5},
    {"name": "Ambulance", "search": 3},
    {"name": "School bus", "search": 4},
    {"name": "Army truck", "search": 3.5},
    {"name": "Gas station", "search": 5},
    {"name": "Fuel pump", "search": 0},      // not loot: see below
    {"name": "Fire engine", "search": 3},
    {"name": "Armoured van", "search": 4.5},
    {"name": "Camper van", "search": 3},
    {"name": "Motorbike", "search": 1},
    {"name": "Crashed plane", "search": 6},
    {"name": "Engine", "search": 0},         // the plane's: not loot, see below
    {"name": "Church", "search": 2.5},       // not loot: its bell, see below
    {"name": "Shrine", "search": 6},         // searched at its altar: always a legendary blade
    {"name": "Military checkpoint", "search": 4},
    {"name": "Cemetery", "search": 5},       // its crypt: rob it and the dead rise
    {"name": "Quarantine camp", "search": 4}, // its hospital tent
    {"name": "Wrecked APC", "search": 4},
    {"name": "Battle tank", "search": 0},    // scenery: not loot, see below
    {"name": "Crashed helicopter", "search": 4.5},
    {"name": "Windmill", "search": 0},       // scenery: not loot
    {"name": "Military base", "search": 7},  // 26..38: the expanse's places, see below
    {"name": "Freight wagon", "search": 2.5},
    {"name": "Locomotive", "search": 0},
    {"name": "Radio bunker", "search": 5},
    {"name": "Radio mast", "search": 2.5},
    {"name": "Barn", "search": 2},
    {"name": "Grain silo", "search": 0},
    {"name": "Tractor", "search": 0},
    {"name": "Hunter's cabin", "search": 2},
    {"name": "Lookout tower", "search": 0},
    {"name": "Excavator", "search": 0},
    {"name": "Pylon", "search": 0},
    {"name": "Substation", "search": 0},
    {"name": "Boathouse", "search": 2},      // 39..42: the small places, see below
    {"name": "Survivors' camp", "search": 3},
    {"name": "Water tower", "search": 0},
    {"name": "Pump hut", "search": 1.5},
    {"name": "Scrapyard", "search": 0},      // 43..55: the later big places, see below
    {"name": "Crane", "search": 0},
    {"name": "Car stack", "search": 1.5},
    {"name": "Yard office", "search": 3},
    {"name": "Fairground", "search": 0},
    {"name": "Ferris wheel", "search": 0},
    {"name": "Carousel", "search": 0},
    {"name": "Booth", "search": 1.5},
    {"name": "Fair generator", "search": 2},
    {"name": "Sawmill", "search": 0},
    {"name": "Mill shed", "search": 3},
    {"name": "Tool shed", "search": 1.5},
    {"name": "Log pile", "search": 0}
  ],
  "sites": [                   // index = site id, used in the loot command
    {"kind": 0, "x": 40, "y": 30, "w": 8, "h": 6,  // tiles covered: the house with its walls
     "sx": 43.5, "sy": 32.5,                        // the spot a survivor searches from
     "tier": 2,                                     // 0 near the base .. 2 far out: better loot
     "guard": 2,                                    // 0 unguarded .. 3 a lair, 4 a garrison: how hard its guards are
     "yaw": 0,                                      // a wreck's heading, radians from +x towards +y; survivors can't walk through it
     "ruin": 0}                                     // a house's shape (below)
  ],
  "rail": {                    // absent on a map with no railway (internal/game/expanse.go)
    "lines": [
      {"pts": [[0, 61.5], [4, 61.25]],             // its middle, edge to edge, every 4 tiles, to an eighth of a tile
       "torn": [[312.5, 341]],                     // torn up under the derailed train: from, to, as distances along it
       "crossings": [{"at": 118.5, "width": 4}]}   // a dirt road over it: its middle along the line, its width along it
    ]
  }
}
```

Weather is the host's and the same for everyone. It changes between waves: one eases out and
the next one in over a few seconds. Its effects scale with `weatherAmt`:

| kind | name  | effect |
|------|-------|--------|
| 0    | Clear | none |
| 1    | Fog   | survivors and turrets reach 25% less far; creeps notice survivors at 60% of the distance |
| 2    | Heavy rain | burning does half the damage; creeps 8% slower (rare) |
| 3    | Storm | heavy rain, and lightning strikes creeps out in the open every few seconds (blast kind 8; rare) |
| 4    | Snow  | light snow: creeps 6% slower, survivors 3% slower |
| 5    | Drizzle | light rain: burning does 15% less damage, creeps 2.4% slower |
| 6    | Thunder shower | light rain, and lightning now and then (every 7–15 s) |
| 7    | Heavy snow | creeps 15% slower, survivors 8% slower (rare) |

Difficulty is the host's choice, and a restart keeps it. The host can change it mid-game with
the `difficulty` op. Every page then gets a `difficulty` message. Difficulty scales:

- creep health and wave size
- the gold creeps drop
- the build time between waves
- the strength of loot guards
- how long a downed survivor can be revived
- the armory's prices.

The welcome's weapon prices, track and evolution costs, gear and ability costs are the game's
difficulty's (the host's own, `game.Difficulty.Price`). The `difficulty` message carries the
new ones in `prices`, for the page to put in place of the welcome's.

The taunt's `cool` is the host's `TAUNT_COOLDOWN` setting, 5 to 120 seconds. A restart and a
change of difficulty keep it.

The evac's `mode` is the host's `EVAC` setting. A restart and a change of difficulty keep it.

- `pad`: the last wave's end calls the Huey to a pad somewhere on the map. The team finds the pad.
- `radio`: the pad is the military base's helipad. A map without a base has it on open ground near the mast.
- In a radio game, the last wave's end opens the radio. The waves go on, and the generator can still fall.
- While the radio is open, a survivor throws the mast's switch to call the Huey. The call is not a supply drop.
- The Huey then takes `inbound` seconds, and it waits `wait` seconds on the pad.
- After `call` seconds with no call, the game is over and nobody gets out.
- The mast shows on the map from the radio's opening. The pad shows once the Huey is called.
- A missed deadline ends the game at stage 4 with the Huey at the mast's `x, y`. The page reads that as nobody called.
- The mast's searched bit stays set after the call, and the mast never cools.

The game's length (`lastWave`) is the host's choice too. The host can raise the length with the
`extendWaves` op, but never lower it. Each op raises it one step (15, 20, 30, 40, then
endless), in a build phase or a wave. Once the last wave is cleared, the host refuses the op.
In a radio game it refuses from the moment the radio opens.
After a raise, every page gets a `lastWave` message. The host sends its
players a one-byte message, as for the difficulty. The news line says who extended the game.
A page loaded later, or a player who joins or comes back, gets the new value in its welcome.
At 0 (endless) the welcome has no `evac`, and the page forgets the one it had. A restart keeps
the extended length.

A player ID is a place in the game, 0 to 7. A restart keeps only the players connected. It
numbers them again from 0, in the order of their old IDs. So the restart's welcome may give a
page another `you` than before, and everyone else's IDs may change too. Mid-game an ID can
change hands. A newcomer to a game whose 8 places are taken gets the place of whoever has been
gone longest. The next frame's player record under that ID then has the newcomer's name, look
and fresh survivor in it. The structures of the one before keep that ID as their `owner`.

Loot sites are fixed for a map. A house is a ruin of rock tiles with a doorway. Its searcher
stands inside at `sx, sy`. An outpost is a walled fort searched in its keep. A wreck lies along
its road at `yaw`. The wreck kinds are 1, 4..8 and 11..14: car, pickup, police cruiser,
ambulance, school bus, army truck, fire engine, armoured van, camper van, motorbike. A wreck is
solid to survivors, a box the size of its model. Creeps climb over it. A crate covers one tile
and is not solid. Pickups, ambulances and fire engines lean towards gear. Cruisers and army
trucks lean towards weapons, and the armoured van towards gold. An ambulance's kit heals the
searcher, and a fire engine always holds a medkit. A bus gives two finds and often hides a
nest. A camper van may hide one. Army trucks and armoured vans are always guarded.
Not every map has every place. The host deals each map a hand from a deck.
The deck's big cards are the gas station, the crashed plane, the cemetery, the quarantine camp,
the scrapyard, the fairground and the sawmill. A map draws five of the seven.
The deck's small cards are the boathouse, the survivors' camp and the water tower with its
pump hut. A map draws two of the three.
A card not drawn leaves nothing on the map: no site, no tiles, no guards.
The page draws only the sites the welcome lists.
A map that drew it has one gas station (kind 9), beside a road out near the edge.
Its `x, y, w, h` is its shop, a walled room searched at its counter. Its search always gives a weapon the searcher
does not have yet. Its fuel pumps (kind 10, one tile each) stand on the concrete lot in front.
The page draws a canopy over them. They are sites only to share the list and the searched
bit. For a pump the searched bit means blown up: pumps cannot be searched. A shot, a rocket or
a blast that reaches a standing pump sets it off. It goes off as a fireball (blast kind 0)
that hurts survivors as well as creeps. The fireball sets off the pumps beside it and leaves
burning fuel (effect kind 2). A standing pump blocks survivors like a wreck. The station's
garrison sleeps round the pumps, and more creeps hide in the shop. They burst out at the first
survivor on the lot, and again when someone starts on the counter.
A map that drew it has one crashed plane (kind 15) out in the wilds. Its `sx, sy` is beside the hull,
where its hold is searched, and `yaw` is its heading. The hull and the broken-off tail are
solid. Its two engines (kind 16) are like the pumps. They are sites only to share the list and
the searched bit (blown up). A shot or blast that reaches one sets it off. A garrison sleeps in
the wreckage. More creeps come out at the first survivor in it and again at the hold.
Every map has one church (kind 17) out on the outskirts. Its `x, y, w, h` is its walled nave.
Its bell tower stands beyond the nave's end wall, three tiles deep and centred on it. The tower
stands the way `yaw` points (a multiple of a right angle, towards the map's middle). The church
is not loot. The `loot` op sent on it rings the bell. Ringing takes its `search` seconds at the
rope, at `sx, sy` inside the nave at the tower's foot. A rung bell draws every creep on the map
to the church for a minute: guards, wanderers and the wave. Its searched bit stays set until it
can be rung again.
Three more places are laid from plans (`internal/game/landmarks.go`). The page keeps a copy of
them (`web/src/scene/places.ts`), and a test checks it against the host's. Each is searched from
inside at `sx, sy`, the plan's `'s'` cell. Its rows run the way `yaw` points (a multiple of a
right angle). So the page finds every cell from those two:
- **Checkpoint (kind 19)**, one per map, across a road: `x, y, w, h` is its command tent. Its
  barriers, sandbags and the tent's canvas are rock tiles. Its trucks are separate army truck
  wrecks (kind 8). Weapons mostly, two finds, a medkit; a lair's garrison round the barriers.
- **Cemetery (kind 20)**, one on a map that drew it, far out: `x, y, w, h` is the whole railed
  yard. The railings, the gravestones (lone rock tiles) and the crypt are rock tiles. Searched in the crypt:
  gold and a find that is rare or better. The first search to start raises its dead all over the
  yard (blast kind 6 at the searcher, as any ambush).
- **Quarantine camp (kind 21)**, one on a map that drew it: `x, y, w, h` is the whole fenced
  yard. The wire and the tents' canvas are rock tiles. Searched in the hospital tent: it heals the searcher, two
  finds leaning to gear and a medkit, and half the time a nest.
The army's wrecks and the windmills out in the wilds (`internal/game/scenery.go`) each cover one
tile, with `sx, sy` its middle. They are solid to survivors (creeps climb over) and lie at `yaw`:
- **Wrecked APC (kind 22)**: searched like a wreck, a box of 2.3 by 1.04 tiles. It lies far out
  on the roads, and on half the maps it is one of the checkpoint's trucks. Weapons mostly,
  always guarded.
- **Battle tank (kind 23)**: scenery, a box of 2.6 by 1.24 tiles, on the far roads and in the
  fields. It cannot be searched: the `loot` op on it is refused, and it has no guards.
- **Crashed helicopter (kind 24)**: searched from beside its fuselage, a box of 3 by 1.2 tiles.
  The tail boom and the blades are only drawn. It lies out in open country away from the roads.
  Gear mostly and a medkit, always guarded.
- **Windmill (kind 25)**: scenery like the tank, its tower a solid circle of radius 1.1 tiles;
  `yaw` is the way its sails face.
The expanse's places (`internal/game/expanse.go`) stand out past the far ring where the map has
room. All but the military base are laid the same way: one tile each, `sx, sy` its middle.
Each of those is solid to survivors as a box of half length by half width at `yaw` (whole
256ths of a turn). The mast and the silo are solid as circles. A searched one finds good or
better whatever its guard:
- **Military base (26)**, one per map, as far out as there is room. It is laid from a plan like
  the checkpoint's (`internal/game/base.go`, `BASE_PLAN` in `places.ts`). So unlike the other
  expanse kinds, `x, y, w, h` is the whole fenced compound. Its `yaw` is the way its rows run
  (towards the gate and the middle). It is searched at `sx, sy` (the plan's `'s'`), inside its
  armoury, a walled blockhouse and not the armory shop. The fence, the armoury's walls and the
  sandbags are rock tiles. So are the hangar, the towers and the guard hut. The armoury's floor
  and the helipad are floor. The base itself is not solid. A jackpot, something rare, rounds
  for the gun in hand and a medkit; the heaviest garrison. Its parked armour are ordinary APC (22) and tank (23) sites inside the box.
- **Radio bunker (29)**, 1.2 x 0.9, its blast door at its +x: rare or better and a crate of
  rounds; two guards. **Radio mast (30)**, radius 0.7, 4.5 to 7 tiles from its bunker. The mast is
  not loot but a switch, as the church's bell is. The `loot` op on it throws the switch in its
  `search` seconds. That calls a supply drop to the base's helipad and a pack of creeps to the
  mast (blast kind 24). Its searched bit stays set until it can be thrown again, six minutes on.
  The page lights its beacons while the bit is set.
- **Freight wagon (27)**, 1.6 x 0.5: four to six of them stand behind the **Locomotive (28)**,
  1.75 x 0.55, scenery. They are derailed on the railway's torn stretch, thrown off the line or
  askew. Each wagon is searched on its own, now and then a nest inside; a light guard, one wagon
  heavier.
- **Barn (31)**, 2.2 x 1.5, its doors towards `yaw`: a farmstead's, one per map, two on a third
  of them. Gear first and a medkit; unguarded or lightly. Its **Grain silo (32)**, radius 0.8,
  stands behind it. A **Tractor (33)**, 0.85 x 0.5, stands in its yard or a field. Two or three
  more stand alone in the fields. A windmill stands by its fields. The yard round the barn,
  about 13 tiles, is open grass off the roads: the page dresses it.
- **Hunter's cabin (34)**, 1.4 x 1.1, its porch towards `yaw` and the path out. Two per map,
  each in a clearing cut deep in a wood. A rifle first if the searcher has none; lightly guarded.
- **Lookout tower (35)**, 0.7 x 0.7, at a wood's edge. **Excavator (36)**, 1.3 x 0.6, on the
  quarry's floor. The quarry is an oval of sand about 14 by 10 tiles, ringed by lone rock tiles
  (boulders), with one or two ramps in. The tower and the excavator are scenery.
- **Pylon (37)**, 0.8 x 0.8, `yaw` along the power line. Pylons are laid edge to edge in list
  order, each next one 9 to 28 tiles on. So the page wires each to the nearest later pylon 6 to
  30 tiles off. Searched means snapped (about one in six, from the start). **Substation (38)**,
  1.6 x 1.2, by the line: the page runs three wires to it from the nearest pylon within 30
  tiles. Scenery.

The small places (`internal/game/smallsites.go`) are laid after all the others, each from a
card the map drew. Each covers one tile, with `sx, sy` its middle and `yaw` a whole 256th of a
turn. Each is solid to survivors as a box of half length by half width at `yaw`:
- **Boathouse (39)**, 1.5 x 1.1, on the shore of a big lake, the middle ring or further out.
  One or two, each on a different lake. Its front, at its +x, faces the water along a right angle.
  The page draws a jetty from there four tiles out over the water. Gear first; unguarded or
  lightly.
- **Survivors' camp (40)**, 1.3 x 1, in open country off the roads, the middle ring or further
  out. One or two, 60 tiles apart. The ground within 6 tiles of its middle (`CAMP_RING` in
  `protocol.ts`) is grass or sand, with no other site in it. The page dresses that ring.
  Good or better, and a crate of rounds for the gun in hand; guarded.
- **Water tower (41)**, 1 x 1, scenery by a farmstead's barn or a house. One or two. Its
  **Pump hut (42)**, 0.7 x 0.6, stands one or two tiles from its legs, its door at its +x away
  from the tower. A hut is searched in 1.5 s for anything, a little; unguarded.

The later big places (`internal/game/bigsites.go`) are laid after the expanse and before the
small places, each from a card the map drew. Each is a yard with its parts:
- The yard keeps out from under the power line's wires, and its tiles are grass or sand.
- The yard is a site of its own, listed after its parts. Its `x, y, w, h` is the yard's rectangle.
  Its `sx, sy` is the middle, and `yaw` a quarter turn.
- The gate is at the yard's +x along `yaw`, towards the map's middle. The page fences the rest.
  The fence stops nothing; the yard site is not searched and not solid.
- A part covers one tile, with `sx, sy` its middle and `yaw` a quarter turn. It is solid to
  survivors as a box of the half sizes below, at `yaw`.

The parts:
- **Scrapyard (43)**, 13 x 11, the middle ring or further out.
  - **Crane (44)**, 1.2 x 1.2, scenery. It holds a car hulk 3 tiles out along its +x.
    Searched means dropped. The dropped hulk is not solid: survivors and creeps walk over it.
  - **Car stack (45)**, 1.6 x 0.9: three or four, searched in 1.5 s, gear first.
  - **Yard office (46)**, 1.4 x 1, searched in 3 s: good or better; guarded.
- **Fairground (47)**, 14 x 10. Its gate faces east or west only.
  With the gate west, the plan is mirrored north to south. The Ferris wheel then stands at the
  north side.
  - **Ferris wheel (48)**, 2.4 x 0.8, scenery. Its `yaw` is always 0, its face to the camera.
  - **Carousel (49)**, round, 1.6 from its middle: scenery.
  - **Booth (50)**, 0.7 x 1, its counter at +x: three or four, searched in 1.5 s, lightly guarded.
  - **Fair generator (51)**, 0.6 x 0.5: a switch, thrown with the loot command as the mast's
    is. Searched means lit. A lit generator can be switched off again.
- **Sawmill (52)**, 13 x 9, with wood behind it at its -x where the map allows.
  - **Mill shed (53)**, 2 x 1.2, and **Tool shed (54)**, 0.8 x 0.7: tools and gear, never
    a weapon.
  - **Log pile (55)**, 1.6 x 0.8, scenery. Searched means let go. The logs roll from its
    front along its +x, `LOG_LANE` (8) tiles in `protocol.ts`.

A shot or a blast that reaches the hulk or the pile sets it off, once a game. The hulk lands
as blast kind 25 and the logs go as blast kind 26.

`rail` is the railway: one line across one side of the map, edge to edge, outside the middle
ring all along. Its bed is three tiles wide, of floor tiles (2). Everything walks over it and
nothing builds on it. Where a dirt road crosses it, the road's tiles stay dirt. The page lays
the track and dresses it (`web/src/scene/railplan.ts` dressLine, the same for every player):
poles, signals, the freight spilled round each torn stretch.
A house's `ruin` is its shape: 0 cottage, 1 two rooms, 2 L-shaped, 3 barn, 4 shed, 5 collapsed,
6 terrace, 7 burnt shell. A terrace is three houses under one roof, party walls between. A
burnt shell has stubs of wall at the corners only.
Each site can be searched once, and every frame says whether it has been. Every fifth wave the
game restocks some searched sites, and their guards come back. Not on brutal: there loot comes
once, and a searched site (a shrine too) stays searched unless the difficulty is lowered.

A shrine is a team's work. With two or more survivors connected, `loot` on it walks a survivor
to the altar. The first two get a place each, to either side of its middle. The search gets on only while two or more of them kneel there,
and starts over when only one is left. That one has bit 7 of `order` set in the frame. The host
gives the blade to the one who knelt first. `ALTAR_HANDS` in `web/src/protocol.ts` is the number
the page's label goes by, and it is the host's `game.AltarHands`. A shrine's guards and ambushes
are also twice as strong for a team. With one survivor connected, a shrine is searched as any
other site.

Most sites are guarded, like small dungeons: creeps (flag 4) sleep around them from the
start of the game, stronger the higher the site's `guard`. Guards do not take part in waves
and a wave ends without them. They wake when a survivor comes close or shoots one, chase,
and go back home when led too far away. A site can be searched with its guards still alive,
if you dare. The frame carries how many are left per site. Better guarded sites find better
loot, and the guard level caps it. Unguarded sites never give more than a common find, bar
now and then.

The ultimate (slot 0, Q) depends on the equipped weapon. Its name, duration and range are in
`weapons[cur].ult`. It has no cooldown but a meter, the player's `ult` byte. Damage and revives
fill the meter. The ultimate casts only when the meter is full, and not while one is running.
Slots 1–3 start at level 0 (locked). A player buys them at the armory up to the length of their
`costs` (the grenade 5, the others 3). `costs[l]` is the price of l -> l+1. `cool[l-1]` is the
cooldown at level l, and `radius[l-1]` the area at level l. A turret's `ranges[l-1]` is its
reach at level l (absent for walls and gates).

### Terrain (binary, type 2)

```
u8   2
u8   tile[w*h]      row-major, index y*w+x
```

Tiles: 0 grass, 1 dirt (roads), 2 floor (base concrete), 3 sand, 4 water, 5 tree, 6 rock.
4 and up are solid (nothing walks or builds there). Trees and rocks stop bullets.

Tile (x, y) covers world coordinates [x, x+1) × [y, y+1). Positions below are in tiles,
quantised to 1/8: a `q8` value v is the coordinate v / 8.

### Soundbite (binary, type 3)

```
u8   3
u8   player ID       the game's MVP, as the host reckons it
u8   mp3[...]        the rest of the message: their soundbite
```

The host sends it once at a game's end to every player, when its MVP has a soundbite. By then
td has checked that it is an MP3 of at most 60 s and 1 MiB, and drops anything else.
It may come before the frame that ends the game (frames over TCP queue behind it) or after it
(frames over UDP). The page plays only its first 15 s, fading out over the last second of
those. A shorter soundbite plays to its end, without a fade. The soundbite plays through the
music cues' bus, so the `volume` and `music` settings apply to it as to them. A welcome
forgets it.

### Frame (binary, type 1)

All little-endian. Counts precede their lists. td encodes it in `internal/web/view.go`, and
the page decodes it in `web/src/protocol.ts`, each by hand. `internal/web/frame_fixture_test.go`
writes a frame with every field set to `web/test/frame-fixture.json`, with what the page should
read from it. `web/test/frame.mts` (`npm run check`) decodes it and compares field by field.

To change the layout:

1. Rewrite the fixture (`TD_GOLDEN=update`, or delete it and run the Go test).
2. Change both sides.
3. Change this section.

```
u8   1
u32  tick
u8   phase            0 build (between waves), 1 wave, 2 over (generator destroyed, or the evac
                      Huey gone), 3 evac (the last wave is over: the Huey is coming, waiting or leaving)
u16  wave             current wave number (0 before the first)
u16  phaseLeft        deciseconds until the next wave, build phase only; still while waitingOn
u32  left             creeps holding the wave open: still to spawn, alive anywhere (in the fog of war or not),
                      and on a tenth wave the wanderers until they rush, at least 1 while the rush
                      is to come; guards do not count
u32  totalKills
u16  best             waves survived, when over
u8   weather          index into the welcome's weathers: 0 clear, 1 fog, 2 heavy rain, 3 storm, 4 snow,
                      5 drizzle, 6 thunder shower, 7 heavy snow
u8   weatherAmt       how strong it is right now, 0..255; it eases in and out between waves
u8   pausedBy         0 running, else 1 + the id of the player who paused the game
u8   affix            the wave's affixes, bits as the welcome's affixes; 0 for none
u8   nextAffix        during the break, the next wave's affixes as the scouts report them
u8   nextFrom         during the break, the sides the next wave comes from: 1 east, 2 southeast,
                      4 south, 8 southwest, 16 west, 32 northwest, 64 north, 128 northeast;
                      0 when unsaid (on the hardest settings)
u8   tier             the generator's tier, 1 to tiers.max
u16  tierPaid         gold paid into the next tier so far
u16  tierCost         gold the next tier takes in all (more with more players); 0 at the top
u8   overload         1: the generator's Overload can go off now (tier, a wave, not yet used)
u8   waitingOn        before wave 1, bit id set for each player the game waits for to ready: every
                      connected person not ready yet (never a bot). The opening break has no clock:
                      phaseLeft stands still until everyone is ready, then drops to 3 s and runs
                      out whoever joins or unreadies. 0 once it counts down, and after wave 1
u8   people           bit id set for each connected player who is a person, not one of the host's
                      bots, always: the opening's "2 of 4 ready" is those of people not in
                      waitingOn, out of people
u16  fixWait          deciseconds until the team can use fixAll again, rounded up; 0 when it can.
                      Anyone's fixAll that rebuilds or repairs something starts it for everyone
u16  coreWait         deciseconds until the generator can be repaired again, rounded up; 0 when it
                      can. Every hit on the generator starts it at 5 s again
u8   closePct         the closest calls, for the field report. They are set only once the game is
                      over. This is the generator's lowest in percent, 1..99, in a wave the team
                      cleared; 0 for none
u16  closeWave        the wave of closePct; 0 for none
u8   lateBy, lateOf   the revive with the least time left: the ids of who revived whom
u8   lateLeft         deciseconds that revive had left; 0 for none, and then the ids mean nothing

u8   nPlayers
  u8   id
  u8   flags          1 connected, 2 alive, 4 firing, 8 ready, 16 reloading,
                      32 hurt (just took damage), 64 at armory (can shop), 128 moving
  u16  x q8, u16 y q8
  u16  aim            angle in turns * 65536 (0 = +x, increasing towards +y)
  u16  hp, u16 maxHp
  u8   cur            equipped weapon kind
  u16  ammo, u16 mag
  u8   reload         fraction of the reload left, 0..255
  u8   respawn        seconds until respawn when down; until then a teammate can revive
                      them where they fell
  u32  gold, u32 kills, u32 damage
  u16  owned          bit k set: weapon k owned; bit 15 a second pistol, dual pistols: twice
                      the pistol's fire rate and magazine; bit 14 a second katana, a pair;
                      bit 13 a blades game's survivor yet to pick their blade (pickBlade);
                      bit 12 a tempered greatsword (a second one forged into it); bit 11 the
                      greatsword has Worldbreaker; bit 10 a second SMG, dual SMGs: twice
                      the SMG's fire rate and magazine
  u8   levels[36]     weapon-major: levels[w*4 + track]
  u32  evo            every weapon's evolution, 0 none or 1..2, two bits a weapon: weapon k's
                      in bits 2k..2k+1 (the pistol's 0-1 .. the greatsword's 16-17); sent
                      for every survivor, so a teammate's evolved gun can be drawn and heard
  u8   gear[4]        Armor, Boots, Vitamins, Scavenger
  u8   order          0 idle, 1 move, 2 attack-move, 3 attack, 4 hold, 5 build, 6 repair,
                      7 loot, 8 revive, 9 steer (walking with WASD), 10 pick up a weapon,
                      11 board the evac Huey, 12 open or shut a gate; the low seven bits.
                      Bit 7 (0x80): the survivor kneels alone at a shrine's altar that takes
                      two, and waits for another hand
  u8   channel        how far the current search (order 7), revive (order 8), pickup
                      (order 10, 0.2 s) or boarding (order 11) is, 0..255;
                      0 while walking there, 1 while bit 7 of order is set
  u8   revived        for a downed survivor: how far the best revive on them is, 0..255
  u8   emote          0 none, 1 taunting
  u8   emoteLeft      deciseconds left of the emote
  u16  tauntCool      deciseconds until the taunt can be used again
  u8   stamina        0..255, spent by sprinting
  u8   sprint         bit 0 sprinting now, bit 1 winded (no sprint until the bar is back to about a third),
                      bit 2 stunned by a slam (not moving, firing or casting), bit 3 wears night vision
                      goggles (sees DAY_SIGHT all round at night, no flashlight), bit 4 shielded: just
                      put back at the base, takes no harm for 5s (drawn blinking), bit 5 aboard the
                      evac Huey (not alive, not down: drawn nowhere, rides at the Huey's x, y), bit 6
                      held up in the hands of a mauler or a goliath, bit 7 thrown by one, in the air
                      for THROW_FLIGHT (0.7 s) or until something stops them; both also set bit 2
  u32  look           what the survivor looks like, dealt by the host on joining, bits:
                        0-3 archetype (0 paramedic, 1 mechanic, 2 hunter, 3 student, 4 builder,
                            5 nurse, 6 biker, 7 farmer, 8 ex-soldier, 9 office worker; also the
                            survivor's role, whose passive the page follows: a biker's and a
                            student's walk in predict.ts, a nurse's medkits in the armory),
                        4-6 skin tone (0 deepest .. 7 palest), 7-8 body (0 masc, 1 fem, else androgynous),
                        9-12 hair style, 13-15 hair colour, 16-17 facial hair, 18-19 build,
                        20-21 height, 22-23 glasses when both are 0
  u8   buff           0 none, else the weapon kind + 1 whose ultimate is running
  u8   buffLeft       deciseconds
  u8   ult            the ultimate's meter, 0..255 (255 full: Q casts it)
  4 × (u8 level, u16 cooldown deciseconds left)     ability slots 0..3
  u8   medkits        carried
  u8   heal           deciseconds of a medkit's healing left
  u16  reloading      bit k set: weapon k is reloading, in hand or not
  u8   swings         a legendary's swings, counting up and wrapping: each change is a swing
  u8   art            bits 5-7 the weapon art under way (0 none, 1 Flash Draw, 2 Skyfall,
                      3 Home Run, 4 Worldsplitter raised: the greatsword's ultimate, 0.8 s
                      before the blade comes down),
                      bits 0-4 how far along it is, 0..31
  u16  artCool        deciseconds until the weapon art can be used again
  u8   slow           centiseconds left walking at half speed after a creep's blow (the
                      page's own walk prediction needs it)
  u8   taunts         the survivor's taunts so far, counting up and wrapping: each change is a
                      taunt. With no line chosen, every page picks the line shouted from the
                      id and this count. The voice comes from the look. All pages hear the
                      same line
  u8   tauntLine      the line the last taunt chose (the wheel, or the favourite): i+1 for line i, 0 for
                      none (a random taunt). It comes in the same record as taunts. The host
                      sets it on each taunt. A line off in tauntLines arrives as 0
  u16  tauntLines     the lines the survivor's taunts may shout, one bit a line: bit i is line i,
                      from 0 "Fuck you!" to 13 "Loot or shoot, that is the question.". It is
                      the player's TAUNTS setting, given when they joined. With no bit set, the taunt is silent.
                      The page sends no taunt then, but the host still takes one.
                      Every page walks only the lines that are set. 0x3FEE is the default.
                      Bits 14 and 15 are always clear
  u8   offer[2]       a find's choice of two weapons (pickWeapon): each a weapon kind + 1, both 0
                      for none. When offerLeft runs out, the host takes the first
  u8   offerLv        the levels on one track of each weapon offered, 0 to 2
  u8   offerLeft      deciseconds left to pick, out of OFFER_TIME (5 s)
  u16  deeperSite     1 + the site just searched that the survivor may search deeper (deeper); 0
                      for none. Always 0 in a game with SECOND_LOOT off
  u8   deeperLeft     deciseconds left to start it, out of DEEPER_WINDOW (4 s)
  u8   deepening      1 while the survivor searches deeper: a search (order 7) that is loud
  u8   wounds         wounds from going down, 0 to 3. Each keeps WOUND_SHARE (15%) of maxHp from
                      the survivor until it is treated
  u16  downs, revives, built, searched, bosses    this game's tallies, capped at 65535
  u32  taken          damage taken
  u32  turret         damage their turrets dealt, part of damage
  u8   flares         flares carried
  u8   nameLen, name (utf-8)

u16  nSites           same as the welcome's site list
  u8   site[nSites]   bit 7 set: searched; bits 0..6: guards of the site still alive

u8   nCrates          supply crates down and not yet opened (at most 3)
  u16  x, y q8
  u8   open           how far opening it is, 0..255

u8   nGuns            weapons survivors dropped, lying on the ground (at most 32)
  u16  id             names it in a pickup; never reused within a game
  u8   kind           weapon kind
  u16  x, y q8
  u8   lv[4]          its track levels, kept from the hands that dropped it
  u8   evo            its evolution, 0 none or 1..2, kept as well
  u8   by             the player id who dropped it

u8   evac             the evac Huey: 0 not called, 1 inbound, 2 down on the pad, 3 lifting off,
                      4 gone (the game is over), 5 the radio open (a radio game: not called yet);
                      when not 0:
  u16  left           deciseconds until this stage ends (inbound: touchdown; down: lift-off;
                      the radio open: the call deadline)
  u16  x, y q8        where it is over the ground; out of sight while inbound with left > flight;
                      the radio open: the mast; gone with the deadline run out: still the mast
  u8   alt            0 on the pad .. 255 at cruising height
  u16  heading        angle in turns * 65536, as aim

u16  nStructs         the whole list; the index is the struct id used in commands
  u8   alive          0 gone (dead slots are kept so ids stay stable), 1 standing, 2 a ghost:
                      destroyed, drawn pale until fixAll rebuilds it or something is built over it
  u8   kind
  u16  x, u16 y       top-left tile
  u8   w, u8 h        tiles
  u16  hp, u16 maxHp
  u8   level          a wall's or gate's; a turret's is 1 + its upgrades on every track
  u8   lv[4]          a turret's track levels: damage, fire rate, range, special (0 otherwise)
  i8   owner          player id, -1 for the starting base
  u8   state          bit 0: a gate swung open (creeps walk through it; shut, it is a wall to them);
                      bits 1-2: a turret's evolution, 1 or 2 (its def's evolve), 0 none;
                      bit 3: a trap going off (a bait pit holding its knot, a catapult pit's
                      arm sprung up); bits 4-7: a trap's charge, 0..15, 15 ready (a bait pit
                      holding is 0)
  u8   facing         which way it was placed facing, 0..7 eighths of a turn from +x towards
                      +y (0 east, 2 south, 4 west, 6 north), for a kind whose def has "facing";
                      0 otherwise

u16  nCreeps
  u16  id             stable for the creep's life; reused after death
  u16  x q8, u16 y q8
  u8   kind
  u8   hp             fraction of max, 1..255
  u8   flags          1 burning, 2 slowed, 4 guard (of a loot site, not of the wave),
                      8 hunting a survivor (aggro: pulled, taunted or provoked),
                      16 going for a structure (a turret or wall caught its eye),
                      32 asleep (a guard resting at its site),
                      64 winding up a blow (it lands in the creep kind's windup seconds or less),
                      on a burster its fuse lit (it blows up, blast kind 0, when it lands),
                      128 striking (the blow lands this tick)
  u8   target         for flag 8: the hunted survivor's player id; else, while attacking a
                      structure, 128 + the angle to it in 127ths of a turn (0 = +x, towards +y);
                      else 255
  u8   fx             more flags: 1 frenzied (it lost patience with the maze: faster, and it
                      breaks through whatever is in its way), 2 armoured, 4 hasty, 8 a sapper
                      (walks straight for the walls and blows up against one), 16 a splitter
                      (bursts into swarmers when it dies), 32 sundered (a greatsword's blows
                      have cracked it: less armour, every hit harder), 64 held in a bait pit's
                      knot (it neither walks nor attacks), 128 in the air, thrown by a catapult
                      pit (x, y go from the pit to where it lands over the def's "air" seconds;
                      the page draws the height; nothing can hit it)

u16  nTracers         shots fired this tick
  u16  x0, y0, x1, y1 q8
  u8   kind           0..6 player weapon kind (6 the crowbar: a swing, the survivor to its
                      reach), 8 + weapon kind the same under its ultimate (drawn red and wider), 16+structKind turret shot (a missile battery's is a one-tile stub at launch; its missiles fly as 5, rocket, tracers), 32 spitter spit, 35 a hurler's bone, 33 dash (the hero's leap, start to end), 34 the Huey's door gunner, 36 a napalm missile in flight (as 5, burning), 37 an arc web's jump from creep to creep (and from each struck creep to the one two back), 38 a katana's cut and 39 a greatsword's (the survivor to its reach), 40 and 41 the same under their ultimates, 42 Flash Draw's cut (start to end of the survivor's run), 43 Moonlit Edge's crescent, 44 a greatsword's follow-through, 45 the crowbar's Home Run (the survivor to its reach) and 46 Bonebreaker's, all the way round, 47 Worldsplitter's slam (the survivor out to the shockwave's reach the way they face; the blade bites just ahead of them); the guns' evolutions, where the round is a different thing from the gun's own (else the gun's kind; under an ultimate the ultimate's kind): 48 a Hand Cannon's round and 49 the Sixth Bullet's heavy round (pistol), 50 a Slug Gun's slug (shotgun), 51 an Armour Piercing round (SMG), 52 an Anti-Materiel round (rifle), 53 a Hellfire round and 54 a Suppressor round (minigun), 55 a Tank Buster rocket in flight (as 5); a napalm rocket flies as 36
                      (x0,y0 is the Huey over the ground; it fires from the air)
u16  nBlasts          explosions and pulses this tick
  u16  x, y q8
  u8   r              radius * 8
  u8   kind           0 explosion, 1 frost pulse, 2 tesla spark, 3 concussion, 4 airstrike,
                      5 loot found (r: 8 = jackpot or rare, else common), 6 ambush (a nest wakes),
                      7 taunt (a ring the size of the pull), 8 lightning strike (storm),
                      9 revived (a survivor stands up), 10 guards wake (at the guard),
                      11 the church bell rung (at its rope), 12 bile bursting (a broodmother's
                      sac landing, or the broodmother splitting open), 13 the evac Huey touching
                      down on the helipad, 14 unused, 15 the generator's Overload
                      (at the generator, r its reach), 16 a napalm missile bursting (the
                      ground burns a moment where it lands), 17 a creep's blood loss bursting,
                      18 Skyfall landing (r its reach), 19 a melee hit landing critical (on the
                      creep, r its radius), 20 a burst of Worldsplitter's cracked ground erupting
                      (four a burst on it, r the burst's size), 21 Worldbreaker going off (at the
                      blade, r its reach; its charges leap as tracers 37), 22 a Tank Buster
                      rocket bursting (as 0, smaller), 23 a creep dying in Hellfire's burn
                      flaring up (as 16, r its reach: the ground burns a moment round it),
                      24 the radio mast's switch thrown (at the mast, r how far it calls),
                      25 the crane's hulk landing (r how far it crushes), 26 the sawmill's
                      logs let go (at the pile, r the lane's length along the pile's yaw),
                      27 the fair's generator thrown on or its lit midway calling (r how far
                      it is heard), 28 a creep going into water, thrown there by a
                      catapult (r its radius)
u16  nDeaths          creeps that died this tick, but not those that went into water. Blast
                      kind 28 comes in place of such a death: no body and no blood are left
  u16  x, y q8
  u8   kind
u16  nEffects         lasting effects, the full current list every frame
  u8   kind           1 grenade in flight (x0,y0 -> x,y), 2 napalm pool, 3 airstrike target,
                      4 supply drop: a Huey flying in from x0,y0 to hover over x,y (eased in over
                      all but the last 3 s); the crate lands at x,y when it ends, 5 a brute's or an
                      abomination's slam coming down on everything within r of x,y when it ends,
                      6 a broodmother's sac of bile: she rears back at x0,y0 for its first 0.7 s,
                      then it arcs to x,y and bursts within r when it ends, 7 a pool of acid,
                      8 a spitter's glob flying from x0,y0 to where its mark stood, x,y; it
                      splashes within r there when it ends, 9 Worldsplitter's cracked ground r round
                      x,y (x0,y0 the same), erupting every 0.5 s until it ends,
                      10 a flare burning at x,y (x0,y0 the same): the ground within r is in
                      sight and found, by night and in any weather,
                      11 one blast of a carpet bombing run: it lands within r of x,y when it
                      ends, and x0,y0 is the middle of its run's first blast
  u16  x0, y0, x, y q8
  u8   r              radius * 8
  u8   left           deciseconds left, 255 for 25.5 s or more
  u8   total          deciseconds it lasts in all, 255 for 25.5 s or more
u8   nNotes           announcements to everyone this tick
  u8   level          0 info, 1 good, 2 bad, 3 a player's chat line "name: text", 4 an upgrade, "name upgraded ..."
  u16  len, text (utf-8)
u8   nPings           spots players marked for the team this tick
  u8   player         who pinged
  u16  x, y q8
  u8   kind           0 here, 1 danger (on a creep), 2 loot (on a site), 3 defend (on a structure)
```

### Other text messages

```jsonc
{"t": "toast", "level": 2, "text": "not enough gold: need 250, have 120"}  // to you only
{"t": "status", "text": "hosting · 2/8 · friends: td join box"}          // about every 2 s
{"t": "end", "reason": "the host ended the game or went away"}          // then the socket closes
{"t": "difficulty", "difficulty": {"id": 2, "name": "Hard"}, "dark": 7, "cone": 0,  // the host changed it; dark, cone as in the welcome
 "prices": {"weapons": [{"price": 0, "costs": [[70, ...], ...], "evoCost": 1800}, ...],  // the armory's prices on it, indexed as the
             "gear": [[110, ...], ...], "abilities": [[0], [240, ...], ...], "flare": 125}} // welcome's weapons, gear and abilities; flare is one flare
{"t": "abilities", "abilities": [...]}                                  // the team found carpet bombing: the ability slots anew, in place of the welcome's
{"t": "lastWave", "lastWave": 30}                                       // the host extended the game; 0 is endless, and the welcome's evac no longer holds
{"t": "net", "rtt": 23.4}                                               // about every 1 s: the round trip to the host in ms, for F3
{"t": "ack", "seq": 41, "wire": 1207, "tick": 5120, "ms": 55.2}         // the host applied your commands up to this one
{"t": "netstats", ...}                                                  // about every 2 s: how the link is doing, for F3
{"t": "path", "path": "derp", "via": "fra"}                             // ~2 s after joining, then about every 10 s: how packets reach the host
{"t": "soundbites", "players": 5}                                       // after each welcome and whenever it changes: who has a soundbite
```

`abilities` comes once a game, when a living survivor first comes near the radio mast. Until
then nothing `td` sends the page says that the airstrike has a fourth level. A page that knows of a
radio mast shows a survivor at level 3 a locked level called "???". The host refuses to sell that
level with the same mystery. A page opened after the find has the fourth level in its welcome.

`carpet` is the shape of a carpet bombing run. The run has `blasts` blasts, and `length` is the
distance in tiles from the first blast's middle to the last's. The middle of the run is the marked
point, pulled in to `range`. The run goes away from the survivor. A point nearer the survivor than
`near` tiles gives no direction, so the run follows their aim. A blast whose middle is off the map
is lost. The page draws the line before the cast from its own port (`src/carpetline.ts`), and
`test/carpet.mts` holds the port to the host's runs.

`soundbites` says which players brought a soundbite (their `END_SOUND`, see
docs/settings.md). Bit `i` of `players` is player ID `i`. A welcome forgets it, and the next
`soundbites` after it says again. At the frame whose `phase` turns Over, the page finds the MVP
as the field report does (`src/hud/mvp.ts`). If that player's bit is set, the page waits up to
3 s for the soundbite message (binary, type 3) naming that player. The page plays the soundbite in
place of the `victory` or `defeat` cue. If it does not come, will not decode, decodes longer
than 60 s, or names someone else, the cue plays instead. Never both. Without the bit the cue
plays at once.

`path` is how tailscale sends this machine's packets to the host, for F3 and the link badge.
Its values:

- `direct`
- `derp`: through a Tailscale DERP server, and `via` is its region code
- `peer-relay`: through another node of the tailnet, and `via` is its address
- `idle`: no path chosen yet
- `local`: the host is this machine, or on loopback.

`via` is absent when there is nothing to name. The local `td` sends `path` only when tailscale
answered, so a page may never get one, such as for a host reached over a LAN. A tab opened later gets the
last one with its welcome.

An `ack` says the host has applied every command up to the one the page numbered `seq` (see
`seq` below). `seq` is absent when none of the commands the ack covers had one. The ack also
says that their effect is in the frame of `tick`. Acks are cumulative and come at most once a
tick, so one ack may cover several commands. `wire` is td's own count for the command. `ms` is
the time from td relaying it to the ack coming back. `ms` is absent when td no longer remembers
the command. An ack can reach the page before the frame it names, because text goes ahead of
frames. A command is in the page's view once the page has drawn a frame whose tick is at least
the ack's.

`netstats` is what td and the host measure of the link. Every part is absent until there is
something to say, and the demo sends none:

```jsonc
{
  "t": "netstats",
  "rttP99": 72,              // the echoes' round trip over the last minute, ms
  "lost": 0,                 // echoes that never came back, this game
  "pageDrop": 0,             // frames td dropped because the page was behind, this game
  "via": "udp",              // how frames come from the host: "udp", or "tcp" with why, shown as is:
                             // "tcp (udp off)", "tcp (udp: trying)", "tcp (udp: no answer)",
                             // "tcp (udp: starting)", "tcp (udp: lost, retrying)"
  "arrv": {"p50": 33, "p99": 70, "max": 140,   // ms between frames from the host, last 10 s,
    "hist": [0, 0, 0, 220, 70, 6, 3, 1, 0, 0]}, // and their histogram: from 0, 5, 10, 20, 35,
                                                // 50, 75, 100, 150 and 250 ms up
  "ack": {"p50": 40, "p99": 95},              // command to ack, ms, last 10 s
  "host": {                  // the host's own view, sent to td every 2 s:
    "drop": 3,               // frames it dropped for you since you joined (your queue was full)
    "resync": 2,             // keyframes it sent you to catch up after a drop
    "q": 7, "qCap": 36,      // the deepest your queue got in the last 2 s, and its depth (1.2 s)
    "tickP50": 33, "tickP99": 35, "tickMax": 44   // ms between its ticks, last 10 s; a tick (33) keeps up
  }
}
```

## Browser → server

Text messages, JSON, one command each. Coordinates are tiles (floats). `tx`, `ty` are tile
integers. The host checks everything. A refusal comes back as a `toast` with level 2.

Any command relayed to the host may carry `"seq": n`, the page's own count for it (a number,
increasing). The `ack` that covers it echoes it back. `volume`, `music`, `reticle` and
`reticleSize` stay here and are never acked. The page numbers every other command. It predicts
its own WASD walk from them (`web/src/predict.ts`):

- From each frame it replays the steers and sprints the ack does not yet cover.
- The ack's tick for a command sent at a known time tells it where the host's ticks fall on its
  clock.
- While `pausedBy` is set or the phase is over, it replays no walking. The host still acks
  commands then, but it walks nobody, and a paused host's tick stands.

The demo host acks numbered commands too. The page cannot send a command while its socket to
`td` is not open. Such a command takes no number and is not predicted (`sendNumbered` in
`web/src/net.ts`). So the count has no holes, and the page waits for no ack that cannot come.

```jsonc
{"op": "move",    "x": 160.5, "y": 103.2}   // walk there by path, shooting on the way, never stopping
{"op": "move",    "x": 160.5, "y": 103.2, "map": true}  // picked on the map (a double-click or a
                                            // right-click): to the spot, or the middle of the nearest tile
                                            // the paths go over within 2 tiles; refused (toast) with none,
                                            // or with no open ground joining it to the hero (proto 37)
{"op": "amove",   "x": 140.0, "y": 100.0}   // attack-move: walk, stop to fight anything in range
{"op": "steer",   "x": 1.57, "on": true}    // WASD: walk along the angle x (radians, map coordinates:
                                            // 0 east, pi/2 south); repeat while held, it lapses
                                            // after 0.4 s; on false stops
{"op": "sprint",  "on": true}               // Space held: sprint while stamina lasts (frame sprinting, winded);
                                            // on false lets go
{"op": "medkit"}                            // use a medkit
{"op": "buyMedkit"}                         // buy one, at the armory
{"op": "flare"}                             // drop a flare at your feet and light it
{"op": "buyFlare"}                          // buy one, at the armory
{"op": "buyGoggles"}                        // night vision goggles, at the armory, on hard and brutal
{"op": "attack",  "id": 1234}               // chase and shoot one creep
{"op": "stop"}                               // drop the order, fight what comes in range
{"op": "hold"}                               // stand still, fight what comes in range
{"op": "fixAll"}                             // rebuild every ghost, repair all damaged; in a wave too
                                             // refused (toast) while the frame's fixWait runs
                                             // leaves the generator out while coreWait runs
{"op": "ability", "slot": 1, "x": 150, "y": 98}  // cast Q Shift F V (slot 0..3) at a point
{"op": "build",   "kind": 5, "tx": 150, "ty": 96}  // walk to the tile and build there
                                                // a kind whose def has "facing" takes "facing": 0..7, as the frame
{"op": "repair",  "s": 12}                   // walk to struct 12 and repair it (costs gold)
                                             // the generator: refused (toast) while coreWait runs,
                                             // and a hit ends a repair of it (one toast)
{"op": "loot",    "site": 3}                 // walk to site 3 and search it (refused before wave 1)
{"op": "upgradeStruct", "s": 12, "track": 1} // anywhere; track: a turret's (turretTracks), 0 for a wall
{"op": "sell",    "s": 12}                   // anywhere, anyone's, not the core or armory
{"op": "buyWeapon", "w": 2}                  // at the armory
{"op": "upgrade", "w": 2, "track": 0}        // at the armory
{"op": "gear",    "g": 1}                    // at the armory
{"op": "buyAbility", "slot": 2}              // at the armory
{"op": "select",  "w": 2}                    // equip an owned weapon
{"op": "reload"}                             // reload the equipped weapon now
{"op": "taunt"}                              // pull every creep within taunt.radius onto you;
                                             // at the evac's end the shout only (see below)
{"op": "taunt",   "line": 11}                // the same, shouting line 11 (from 0), picked on the
                                             // wheel or the favourite; a line off or past the last is a random one
{"op": "revive",  "p": 2}                    // walk to downed player 2 and revive them
{"op": "drop",    "w": 3}                    // put owned weapon 3 on the ground, upgrades and all
                                             // (refused for the last weapon carried)
{"op": "pickup",  "id": 17}                  // walk to weapon 17 on the ground and pick it up
{"op": "board"}                              // once the evac Huey is down: walk to it and get aboard
{"op": "give",    "p": 2, "gold": 250}       // anywhere: send 250 of your gold to player 2 (up to 65535)
{"op": "gate",    "s": 12}                   // walk to gate 12 and open it, or shut it if no creep
                                             // stands in the gateway; it swings once per gate.cool s
{"op": "payIn"}                              // put tiers.step gold into the generator's next tier
{"op": "evolve",  "s": 7, "track": 1}        // evolve turret 7 into its branch 1 or 2 (structs[k].evolve)
{"op": "evolveWeapon", "w": 7, "branch": 2}  // at the armory: evolve weapon 7 (any weapon carried) into its branch 1 or 2 (weapons[w].evolve), for weapons[w].evoCost; branch 3 on the greatsword (8) buys its Worldbreaker (weapons[8].breaker)
{"op": "pickWeapon", "w": 3}                  // take weapon kind 3 of the two a find offers (frame offer); the other is lost
{"op": "deeper", "site": 3}                   // right after its search, within deeperLeft: search site 3 again, loudly
{"op": "pickBlade", "w": 7}                   // a blades game: the blade to start with, one of startBlades, once
{"op": "overload"}                           // the generator's Overload, once a wave from tier tiers.overload
{"op": "ready",   "on": true}                // ready for the next wave (all ready: starts in 3 s; wave 1 waits for it)
{"op": "restart", "on": true}                // a new game, only once the game is over: on the same map, or (false) a new one
{"op": "difficulty", "kind": 2}              // the host only: change the difficulty from here on
{"op": "extendWaves"}                        // the host only: the last wave one step up, 15, 20, 30, 40, then endless
{"op": "chat",    "text": "gg"}
{"op": "ping",    "x": 150, "y": 98, "kind": 1}  // mark a spot for everyone; 3 back to back, then one a second
{"op": "pause"}                              // anyone: pause the game, or resume it if paused (frame pausedBy)
{"op": "leave"}                              // back to the terminal; ends the game if hosting
{"op": "volume",  "v": 40}                   // this td only, never relayed: save VOLUME (0..100)
{"op": "music",   "v": 30}                   // this td only, never relayed: save MUSIC (0..100)
{"op": "reticle", "on": false}               // this td only, never relayed: save RETICLE
{"op": "reticleSize", "v": 150}              // this td only, never relayed: save RETICLE_SIZE (50..300)
```

The taunt at the evac's end is the shout only: the host sets the cooldown and counts it in
`taunts`, but pulls no creep and adds no blast. The host takes it in these cases:

- from a survivor aboard the Huey, from boarding until the game is over;
- from a downed survivor while `evac` is 3, lifting off;
- from anyone while `evac` is 4 after the Huey flew off, not after a missed radio deadline.

A survivor standing on the ground before the game is over gets the full taunt. The host
refuses every other taunt in a game that is over. The page stops sending once it shows the
field report.
