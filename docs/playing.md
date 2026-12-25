# Playing

The player's guide: what you need to play well, and no more.

- **Keys:** the README, `td keys`, Keys in the launcher, or F1 in the game (shown as your
  keyboard prints them).
- **Numbers:** [weapons.md](weapons.md) has every weapon's stats, evolutions and ultimates, and
  the blades.
- **Reasons:** [game-design.md](game-design.md) says why things work the way they do.

Contents: [How a game goes](#how-a-game-goes) · [Your survivor](#your-survivor) ·
[Weapons](#weapons) · [Building](#building) · [Out past the walls](#out-past-the-walls) ·
[The dead](#the-dead) · [Waves](#waves) · [Get to the choppa](#get-to-the-choppa) ·
[Screen and sound](#screen-and-sound) · [Blades games and bots](#blades-games-and-bots)

## How a game goes

Keep the generator standing through the last wave, then get out on the Huey.

1. **Before wave 1** everyone stays at the base, inside the dashed square. Shop, build, then
   press Y. The wave comes 3 s after everyone is ready.
2. **A wave** walks in from one side of the map (two or three later on) to the generator. It
   is over when every creep of it is dead.
3. **A break** follows: 15 s, or a minute after every fifth wave. That minute is for looting
   outside. You are called home 10 s before it ends, and when everyone is ready it jumps to 3 s.
4. **Every fifth wave** is a swarm. **Every tenth** brings a boss, and a supply crate after it.
5. **The last wave** is 30 unless the host picked 15, 20, 40 or endless. Clearing it calls the
   [evac](#get-to-the-choppa).

You walk with WASD and your survivor shoots by itself. E uses whatever is beside you.

## Your survivor

Each outfit is a class with one small passive. Hold Tab: every card on the scoreboard says
the survivor's class and its passive.

| Survivor | Passive |
|---|---|
| Paramedic | revives in 1.5 s, not 2.5 s |
| Mechanic | repairs 50% faster |
| Hunter | guns reach 10% further |
| Student | sprints 30% longer |
| Builder | builds for 15% less |
| Nurse | medkits heal 50%, and carries four |
| Biker | moves 8% faster |
| Farmer | 120 max health |
| Ex-soldier | reloads 15% faster |
| Office worker | 10% more gold from their own kills |

**Medkits (1)** heal 40% of your health over 3 s and treat one wound; a hit cuts it short. You
start with one and carry three. 60 gold at the armory.

**Flares (K)** light 14 tiles for the whole team for 45 s, at night and in weather fog.

- K, or a click on its HUD slot, drops one at your feet.
- Wandering packs close by walk to it. Waves and sleeping guards don't.
- You start with none and carry three. One is 100 gold at the armory on normal, and some small
  finds are one.

**Going down**

- A teammate revives you with E, standing by you a few seconds. A hit starts it over.
- If nobody comes, you are back at the base when the countdown ends, safe for 5 s.
- Every time you go down you take a **wound**. Each keeps 15% of your health from you until it is
  treated: up to two on normal, three on hard and brutal, none on easy. A medkit treats one, and
  an ambulance or the quarantine camp treats them all.
- On hard and brutal, if everyone is down at once the game is over, unless the host set `WIPE`:
  `over` ends it on every difficulty, `respawn` on none.

**Gold**

- What you kill pays you. What turrets and traps kill is split across the team.
- Hold Tab and click 50, 250 or half on a teammate's card to give them gold.

**Abilities**, bought and levelled at the armory:

| Key | Ability | How |
|---|---|---|
| Shift | Grenade | Shift aims, left-click throws, Esc puts it away. From level 4 it leaves fire |
| F | Dash | goes to the cursor at once |
| V | Airstrike | lands at the cursor at once. Something out in the wilds unlocks a fourth level: V then aims and left-click calls it (V, Esc or right-click puts it away) |

**The ultimate (Q)** belongs to the weapon in your hand. Dealing damage and reviving fill its
meter, about once every three waves. Going down ends it.

## Weapons

| Key | Weapon | Good for | Ultimate (Q) |
|---|---|---|---|
| 2 | Pistol | free, cheap to upgrade | Dead Eye: marks everything in sight, then shoots it all |
| 3 | Shotgun | stopping a crowd up close; weak at range | Dragon's breath: 8 s of fast, burning fire |
| 4 | SMG | steady fire from the first round | Run and gun: 10 s of double rate, no reloads |
| 5 | Rifle | brutes, bosses, armour, a line of creeps | Railgun: 10 s of shots through everything |
| 6 | Minigun | the most damage, once spun up | Overdrive: 10 s faster, piercing, no reloads |
| 7 | Rocket launcher | a whole pack at once | Cluster MIRV: one rocket, ten bomblets |
| 0 | Crowbar (brutal, blades games) | four creeps a swing | Berserk: 8 s of double swings that heal you |
| 8 | Katana (found) | fast cuts that bleed creeps out | Crimson Tempest: 8 s of wide, faster cuts |
| 9 | Greatsword (found) | slow blows that stun and shove a crowd | Worldsplitter: a slam 7 tiles round |

Things to know:

- **Reloads run in the background.** Switch to another weapon and keep shooting.
- **The minigun takes 2 s to spin up.** Bring it up before the crowd arrives.
- **Rockets hurt you too.** Switch guns when creeps reach you.
- **A weapon you find is not put in your hand.** Switch to it with its number.
- **A second pistol or SMG** goes in your other hand: twice the rate, twice the magazine.
- **Hold G** to drop the weapon in hand, upgrades and all, for a teammate to pick up with E.
- **Upgrades** are four tracks at the armory: damage, fire rate, handling and a special.
- **Evolutions:** once a weapon's tracks add up to 12 levels, the armory offers two; you pick
  one for good. An evolved rifle shows the team creeps hidden in the fog of war or the dark.
- **Blades:** with the crowbar, katana or greatsword in hand, F is its weapon art in place of
  the dash. The katana and greatsword are found only at the [shrine](#places).
- **Night vision goggles** (hard and brutal, 3000 gold) let you see at night as by day.

[weapons.md](weapons.md) has the rest: stats, costs, every evolution, mastery and crits.

## Building

B opens the build bar. You build between waves and during them.

| Key | Build | Gold | What it does |
|---|---|---|---|
| 1 | Wall | 20 | blocks the dead; keeps placing until Esc |
| 2 | Gate | 45 | a wall to the dead, a door to you |
| 3 | Gun turret | 120 | fast single shots; weak against armour |
| 4 | Cannon | 240 | slow shells that burst on a crowd |
| 5 | Frost tower | 180 | slows everything in reach by nearly half; barely hurts |
| 6 | Tesla coil | 280 | lightning that jumps between bunched creeps |
| 7 | Sniper tower | 380 | a heavy round at the toughest creep: the boss killer |
| 8 | Missile battery | 420 | a salvo with a wide blast; wasted on a lone or quick creep |
| 9 | Bait pit | 250 | drags 4 or more creeps into a knot and holds them 4 s; no damage |
| 0 | Catapult pit | 450 | flings up to 3 small creeps away for 35% of their health, or into water to drown; X turns it |
| [ | Amplifier pylon | 200 | turrets within 3 tiles fire 15% faster; two don't add up |

**Looking after it**

- **Upgrade:** select a turret (or T for the next one) and buy a track from its card. Four
  tracks, five levels each.
- **Evolve:** a turret with 12 levels can evolve once, for its price again, into one of two
  branches. Needs the generator at tier III.
- **Sell:** Delete twice, or two clicks on Sell. You get half of what went in, less if it is
  damaged. Anyone can sell anything but the generator and the armory.
- **Repair:** E on a damaged building. Always cheaper than selling and building again. The
  generator cannot be repaired until 5 s after its last hit. A hit ends a repair of it.
- **Rebuild:** a destroyed building leaves a ghost. H shows the price of rebuilding and
  repairing everything, between waves or in one; H again pays it. A ghost a creep stands on
  stays a ghost. The generator is left out until 5 s after its last hit. After a rebuild the
  whole team waits to use it again: 30 s on easy, 60 normal, 120 hard, 180 brutal. The top bar
  counts it down.

**Traps** lie flat: everyone walks over them, nothing breaks them, and they go off by
themselves. Put a bait pit under a cannon, a battery or a tesla coil, or aim a catapult at
water: what lands in it dies at once. Neither trap moves a boss, and the catapult doesn't throw
brutes or maulers.

**The generator**

- Click the base chip at the top and Pay in: 100 of your gold towards its next tier.
- **Tier II** (600, more with more players): tougher, and unlocks the pylon.
- **Tier III** (1600): tougher again, and unlocks evolutions and the Overload.
- **Overload:** once a wave, anyone can set it off. It shocks and freezes everything within
  18 tiles of the generator.

**Mazes**

- Creeps walk round every wall as long as there is a way in. Only a sealed base gets broken
  into.
- The base starts sealed, gates shut (on brutal it starts with no walls). Open a gate with E
  and the dead walk through it: build the maze outside it, under your turrets.
- While you place a building, orange dots show the way the dead will walk. Red dots mean the
  base is sealed. Hold L to see them any time, in a wave or between.
- Brutes and bosses need lanes two tiles wide. Through a one-tile lane they smash.
- A creep made to walk about three times the straight way in frenzies: red, faster, and
  through anything. Make the maze long, not endless.

## Out past the walls

**Looting**

- E on a site walks you over and searches it. E twice goes to the nearest one in sight.
- A search takes a few seconds and stops if you get hit.
- A glint marks what nobody has searched. Sites show on the map only once someone finds them.
- Further from the base is better loot. Searching during a wave is luckier.
- Some searched sites are restocked every fifth wave, and shrines refill after a while; on
  brutal nothing comes back.
- **Two weapons, one pair of hands.** Some finds show two. Press 1 or 2, or click one, within 5 s;
  otherwise you take the first. The other is lost.
- **Search deeper:** E again within 4 s of a search. It takes as long again, everything within 15
  tiles hears it, a hit ends it, and most of the time there is nothing left. The host can change
  that (`SECOND_LOOT`).

**Guards**

- Most sites are guarded by sleeping creeps. Better guards mean better loot.
- They wake when you get close or shoot one, and walk home if you lead them far enough.
- A hurt guard stays hurt for a while, so a site can be worn down from afar.
- The hardest sites spring ambushes when you walk in or start searching.

### Places

| Place | Where | What you get | Watch for |
|---|---|---|---|
| Houses and crates | near the base | gold, small upgrades | a nest in a house |
| Wrecks | along the roads | by kind, below | you search from the side |
| Farmstead barn | the rim | gear, a medkit | light guard |
| Hunter's cabin | deep in the woods | the hunter's rifle | light guard |
| Freight train | the railway | a find a wagon | a wagon full of the dead |
| Boathouse | a lake's shore | gear | light guard |
| Survivors' camp | open country, past town | a good find, rounds | the dead that got in |
| Pump hut | under a water tower | a quick small find | nothing |
| Scrapyard | past town | gear from the car stacks, a good find in the office | shoot the hulk off the crane onto the dead |
| Fairground | past town | small finds, better while the lights are on | the switch wakes the whole fair and calls the dead |
| Sawmill | past town, by a wood | tools and gear, never a weapon | shoot the log pile to roll the logs down the lane |
| Hamlets (four) | along the roads | several houses close together | the dead from both ends of the street |
| Checkpoint | across a road, past the middle | guns, a medkit | the dead in uniform |
| Quarantine camp | past the middle | healing, kit, a medkit | the sick in the tents |
| Gas station | the edge, by a road | a weapon you don't have | a garrison, two ambushes, pumps that explode |
| Cemetery | far out | gold, something rare | the graves open when you rob the crypt |
| Crashed cargo plane | the wilds | a field manual, kit, rare or better | a garrison, engines that explode |
| Outposts (up to four) | far out | three finds, the first rare at least | a garrison and its warlord |
| Radio station | far out | something rare, rounds | see below |
| Shrine | the edge | a legendary blade, always | a champion (a mauler, a goliath from wave 20), two ambushes |
| Military base | as far as the map goes | the best find on the map | a goliath, a mauler, brutes: go as a team |

No map has every place. Each map has five of the gas station, plane, cemetery, quarantine
camp, scrapyard, fairground and sawmill. The hulk and the logs fall once a game, and they hurt
survivors too. It has two of the boathouse, survivors' camp and water tower.

**Wrecks by kind**

| Wreck | Gives |
|---|---|
| Pickup | tools and gear |
| Police cruiser, army truck, burnt-out APC | guns (the army's are far out and always guarded) |
| Ambulance, fire engine | a medkit |
| School bus | two finds, slowly; may hold a nest |
| Cash van | gold, slowly |
| Camper van | a find, and maybe somebody still in it |
| Motorbike | a quick find |
| Crashed helicopter | gear and a medkit; always guarded |

Tanks, windmills, the power line, lookout towers and the excavator are landmarks with nothing
to search.

**Things to use**

- **Church bell:** E at the bell rope. For a minute every creep on the map heads for the
  church. Pull a wave off the base, or empty the sites for a raid, and don't be there when they
  arrive. Rings again after a couple of minutes.
- **Radio mast:** E at the mast. A supply crate lands on the base's helipad 30 s later, and a
  pack of the dead walks to the mast. Works again after six minutes. With the radio open (below),
  it calls the evac Huey instead.
- **Shrine altar:** a new blade stands on it ten waves after the last was taken, with the
  guards back. From wave 20 its champion is a goliath, also one still asleep at its post.
- **Two at the altar:** in a team, two survivors must kneel at it together until it opens. If
  one is hit, falls or gets up and fewer than two are left, it starts over. The first to kneel
  gets the blade, and the guards and ambushes are about twice as strong. Alone in the game, you
  open it yourself.
- **Supply crate:** after every tenth wave one comes down outside the walls under green smoke.
  Stand by it a few seconds, unhurt: gold and full medkits for everyone, a rare find for you.
  From 14 to 26 December it comes wrapped as a Christmas present.
- **Fuel pumps and plane engines** blow up when shot. The fireball hurts you too.

## The dead

| Kind | From wave | What to do |
|---|---|---|
| Walker | 1 | |
| Runner | 2 | |
| Swarmer | 3 | small, fast, weak, many |
| Brute | 4 | slams the ground: leave the ring, and keep it off your turrets |
| Hound | 5 | outruns your sprint: turn and shoot |
| Spitter | 6 | spits from a few steps off |
| Burster | 7 | shoot it before it reaches you, or run when its light blinks fast |
| Hurler | 8 | throws bone from twice a spitter's range |
| Mauler | 12 | a brute that charges and grabs |
| Abomination (boss) | 10 | slams like a brute |
| Broodmother (boss) | 10 | lobs bile over walls: keep moving when the ring is under you |
| Goliath (boss) | 10 | charges, grabs, stuns longest |

The bosses take turns: one at wave 10, two at 20, three at 30.

**Staying alive**

- Once the dead are after you they run faster than you walk. Sprint (hold Space).
- Every hit you land stops a creep for a moment.
- **Slams** show a ring a moment before they land. Get out of it.
- **Grabs:** a mauler or goliath puts its arms out before it grabs. Step back then. If a
  teammate is caught, shoot what holds them until it lets go.
- After any stun you have a second and a half before the next one can take you. Get clear.

**Pulling them**

- Gunfire is loud: it wakes guards and draws wave creeps. Rain and storms muffle it.
- A taunt pulls everything around you for 5 s. You choose which lines it may shout in Settings.
  - The host chooses how long it takes to come back: 12 s unless they changed it.
  - Hold J: the taunt wheel opens in the middle of the screen. Move the mouse toward a line,
    no click, and let go to shout it.
  - Tap J twice, or click the taunt slot, for your favourite line. Pick it with f on the
    launcher's Taunts screen. With no favourite, or with it switched off, you get a random line.
  - While the taunt cools down, no wheel opens: J says when it is ready.
  - Let go in the middle, or press Esc or right-click, to shout nothing.
  - With one line on, the whole wheel is that line. With none on, J does nothing but say where
    to turn lines on.
- Small packs wander the wastes and come for you if you get close. Every tenth wave they all
  rush the generator, and the wave isn't over until they are dead.

## Waves

- Waves grow every time, and with every player who is playing. Idle for 90 s and you don't
  count.
- The notice says which side they come from ("incoming from the north and east"), except on
  hard and brutal.
- Stragglers give up: if 10 or fewer are left and none has died for 30 s, the wave ends.

**Affixes** come from wave 4, two at a time from wave 15. The wave label at the top shows them
during the break.

| Affix | What it means | Answer |
|---|---|---|
| Armoured | every creep shrugs off more of each hit | snipers and cannons, not gun turrets |
| Hasty | every creep a fifth faster | |
| Sappers (red marker) | ignore the maze and blow up on the first wall they reach | kill them out in front |
| Splitters (green marker) | burst into two swarmers when they die | |

**Night**, on hard and brutal

- Waves are fought at night. You see a few tiles round you; on brutal, a flashlight's beam.
- What you can't see you can't shoot, and the map starts black.
- The sun comes up in every break, and the breaks are longer: 30 s, and 75 s after every fifth
  wave. Use the day to walk out and find the map.

**Weather** changes between waves, the same for everyone. Heavy weather is rare.

| Weather | Effect |
|---|---|
| Fog | shorter range for everyone; teammates vanish from the map |
| Rain | dampens fire, slows creeps a little |
| Storm | lightning strikes creeps in the open |
| Snow | slows everything |

## Get to the choppa

1. Clearing the last wave calls the Huey to the helipad: a concrete square with an H, out past
   the walls. On hard and brutal you have to have found it first, so look for it in a break.
2. It lands a minute later. The last of the dead come for the pad, not the generator. Hold it.
3. Press E from anywhere to walk there, and stand by it a second, unhurt, to board.
4. It waits up to 90 s. Once someone is aboard it leaves when everyone is, or 30 s later
   without the rest.
5. Aboard, you can still taunt (J). Once the Huey lifts off everyone can, down or not, until
   the field report comes up. Only a survivor standing on the ground pulls; the rest is a shout.

When the host plays with `EVAC radio`, the Huey comes only if someone calls it:

- There is no helipad by the generator. The Huey lands on the military base's helipad. A map
  without a base has it on open ground beside the radio mast.
- Clearing the last wave opens the radio instead of calling the Huey. The top bar counts down
  the call deadline, and the map marks the radio mast. The deadline is 2 to 3 minutes on
  Normal, and shorter on harder difficulties.
- The waves go on, and the generator can still fall. Part of the team has to hold it while
  someone walks to the mast.
- Throw the mast's switch (E at the mast) to call the Huey. No crate comes and no pack of the
  dead. The map marks the helipad, and the top bar counts down the Huey's flight and its wait.
- The same rules hold from the call: the generator is safe, and the last of the dead come
  for the pad. The Huey waits 120 s on easy, 90 on normal, 75 on hard and 60 on brutal.
- If nobody calls before the deadline, the game is over and nobody gets out.
- The `+` button by the wave counter does nothing once the radio is open.

## Screen and sound

**Top bar**

- The generator's health and the wave (`wave 12 of 30`). Click it to look at the base.
- The host has a button by the wave counter (`+5`, `+10`, or `+∞` from 40) that makes the game
  longer. It can't be undone, so it asks for a second click.
- A badge (`DERP fra · 61 ms`, `lag 140 ms`) means a slow link to the host. Hover it for what
  to try, starting with `td doctor`.

**Maps**

- On the minimap and the big map (M): left-drag moves the view, a double-click or right-click
  walks you there, Alt+click pings.
- North is always up on the minimap. Click the compass strip to turn the view north up.
- A ping shows for 5 s, through weather fog, with an arrow at the edge of the screen.

**Windows**

- The menu is F10 or Esc; the controls are F1. All of them work with the arrows, Tab and
  Enter, or a controller.
- The field report at the end says how it ended, who got out and the MVP.
- If the page loses td it says so and keeps trying. Check td is still running in its terminal.

**Sounds that warn you**

| Sound | Means |
|---|---|
| A voice on the town loudspeaker | a wave starts (one of four announcements) |
| A siren winding up and falling | the all-clear |
| Three beeps | the last seconds before a wave |
| A klaxon | the generator is taking hits |
| Three quick radio beeps | a danger ping |
| A shriek and groans | a nest waking; a single growl is a site's guards |

Sound starts with your first click or key press. The menu (F10) has sliders for volume and
music; see [settings.md](settings.md).

## Blades games and bots

- **Blades** (`td host --mode blades`, or MODE on the launcher's host screen): no guns at all. You pick the
  crowbar, the katana or the greatsword when you join. The shrine is still the only place to
  find another.
- **Bots** (`td host --bots 2`, up to three): they shop, build turrets, fight, loot, revive and
  board the Huey. A bot comes to help a teammate kneeling at the shrine's altar when it has the
  time. In a radio game one bot makes the call, and then they all make for the pad. They count as
  players, so the waves grow with them and they take their share of the gold.
