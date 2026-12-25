# Game design

The design decisions behind taildefense and the reasons for them. The numbers live in code
(`internal/game`); this file says why they are what they are. When a decision changes, update
it here along with the code.

## Glossary

Terms that two things share a word for. Each has one name; use it in full, here and in the
other docs. Add a term as a new entry, in the same form.

- **Weather fog**: the weather (`WFog` in `internal/game/weather.go`) that comes on some waves.
  The sim decides it: survivors see 60% less far, survivors and turrets reach 25% less far,
  and creeps notice you at 60% of the distance. The page also draws it as haze in drifting
  banks and, in thick weather fog (strength above 0.4), hides teammates from the minimap; the
  host still sends everything. Described under "Weather".
- **Fog of war**: the map that stays dark until a survivor has seen it, and what the team cannot
  see now. The `FOG` setting turns it on for a hosted game, and at night on hard and brutal it is
  always on. The sim ignores it; the page draws it (`web/src/vision.ts`, `web/src/scene/fow.ts`)
  and the host sends the setting as `fogOfWar`. Described under "Pacing" (night) and in
  `docs/settings.md`.
- **Haze**: the renderer's distance fade (three.js scene fog, `mat.fog`). Every weather adds some
  of it, weather fog the most; it is a look, not a rule, and neither of the two terms above.

## Pillars

- **Co-op first.** Everything should push the team to talk and split up: some stay and build,
  some go out and loot, and someone has to come back for the downed.
- **Fast.** Short breaks, waves that don't wait, no long downtime. A game is meant to be
  played through in an evening.
- **Readable.** Pixel art of real people in daylight, after one picture
  (`docs/art-direction.md`): a three-quarter view through a long lens, a survivor about 40
  scene pixels tall, one warm low sun with long shadows, every figure outlined in a darker
  shade of itself. Every threat has to be readable at a glance by its silhouette and posture,
  even with thousands of creeps on screen.
- **Survival, not a show.** The team is outnumbered, short of everything and afraid of the dark.
  What is found is never enough, what is lost stays lost for a while, and the game does not
  applaud. Events reach the team as plain lines in the notes; there are no banners, streaks,
  score pops or light shows over them. A feature that makes the player feel rich, safe or
  celebrated has to be turned round until it costs something.
- **Risk for reward.** The good stuff is far out, guarded and noisy to get. Staying home is safe
  and poor.
- **Room to build.** Building is allowed within 40 tiles of the generator, well past the
  starting walls (14 out), so the team can push a second ring of walls and turrets out toward
  the fronts. No ruin, loot crate or wrecked car stands on that ground, and the generator
  keeps all of it in sight.

## Pacing

| | Easy | Normal | Hard | Brutal |
|---|---|---|---|---|
| before wave 1 | everyone ready | everyone ready | everyone ready | everyone ready |
| break between waves | 20 s | 15 s | 30 s, day | 30 s, day |
| long break, after every 5th wave | 75 s | 60 s | 75 s, day | 75 s, day |
| starting weapon | pistol | pistol | pistol | crowbar |
| starting gold | 150 | 150 | 150 | 0 |
| armory prices | x0.95 | x1 | x1.25 | x1.6 |
| starting walls and gates | yes | yes | yes | no |
| sight out past the base, in a wave | 12 | 12 | 7, night | 3 round, 11 ahead, night |
| sight out past the base, in a break | 12 | 12 | 12, day | 12, day |
| Rebuild all, team cooldown | 30 s | 60 s | 120 s | 180 s |

- **Night on hard and brutal, and day in the breaks.** Night falls when a wave starts and
  holds through it, the evac and the end of the game; the sun comes up in every break, the
  opening before wave 1 included. The dark is for the fight, the break is for finding your
  way: by day a survivor sees 12 all round (24 with a rifle's scope) and no flashlight is
  needed, but the map still has to be found. Ground nobody has seen stays black and unknown
  by day too, the sites and the helipad on it with them, and what is seen by day is found
  for the team as at night. On screen found ground shows nearly in daylight colour by day
  (on brutal too) and eases back to the night's look over a second or two as the wave starts.
  The breaks are longer there than on normal (30 s, and 75 s after every fifth wave), so the
  day is worth walking out in. The night used to hold through the breaks as well, and hard
  and brutal were always dark: nothing to see by but the base, and the map found only by
  walking a pool of light about.
- **Night in a wave.** Out past the generator's lights a survivor sees only a small
  pool round them (twice as far with a rifle in hand: the scope), and the dead beyond it aren't shown at all, so they come out of the dark
  on you. The map starts pitch black, on screen and on the minimap, sites and all, not so
  much as an outline of a house in it: only ground someone has lit shows, dimly and with
  what stands on it drawn in faint lines, once they have moved on. A site out there can't be hovered, walked to or used until someone has seen
  it. What one survivor finds the
  whole team keeps, and the host remembers it, so a survivor who joins late or reloads starts
  from the team's map. A survivor can only aim at what the team can see: bullets and
  swings go straight through the dead out in the dark, and guns only pick targets in sight;
  the one exception is a survivor with an evolved rifle in hand, who may shoot what their
  own scope's thermal vision shows (below).
  A blast (a grenade, a rocket, an airstrike, a fuel pump) and the fire it leaves burn
  whatever stands in them, seen or not: they are thrown at a place, not at a creep, and they
  are what a survivor reaches for against the dead in the dark, a sleeping site of them in
  an unlit yard above all. The whole base, everything within building range of the generator, is
  always in sight (on every difficulty), and each turret sees a little past what it shoots,
  so what a turret out on the edge can see, the whole team can see and shoot. Nor
  does anyone keep count of a site's guards: its skulls say how hard it is, never how many
  are left, so whether a site is clear is found out the hard way.
- **Brutal's night shows only what is lit.** In a wave a survivor carries a flashlight: a small pool
  round them (3) and a beam down their aim (11, and the rifle's scope doubles the beam, not the
  pool). What is behind you is in the dark, so where you look matters and the team has to
  cover each other's backs. A shot finds only what the beam or a pool shows. On hard the
  ground the team has found stays dimly on screen; on brutal it goes back to black as soon as
  nobody lights it, and so do the glints over the sites there; what stands on it stays only as
  a silhouette, the faint lines of the houses, wrecks and trees the team has found, so a
  found site stays known (its tag on hover, a walk to it, its outline) but not what moves
  round it. Only the survivors' light, the
  base, turrets' sight and burning flares show, so the dark you have just walked through is as
  unknown as the dark ahead. The minimap keeps the
  team's map, which is the one thing brutal leaves you to find your way back by. By day the
  flashlight is off and found ground shows as on hard's day.
- **A Huey's searchlight is only a look.** It lights the ground on screen, but puts nothing in
  sight: it finds no part of the map, shows no dead and gives no shot, and the minimap stays as
  it was. It did count as the team's sight for a moment; the owner wanted the light, not a free
  scout. Past the map's edge the fog of war reads the edge tile, so at night on hard and brutal
  sight and memory fade out over 4 tiles there, and the pool alone lights the forest.
- **A flare is sight the team pays for.** It burns 45 s where a survivor drops it and lights 14
  tiles round it for the whole team, walls and rooms counting as for any light. Unlike the
  Huey's searchlight it is real sight: it finds the map and shows the dead to shoot. Nothing
  shortens it, neither night nor weather fog. The page lets its light die down over the last
  5 s, but the sight stays full to the end. The price of it is the wanderers: every one within 25
  tiles' walk comes to it, mills about there and wanders on from that spot when it is out. Waves
  keep going for the generator, sleeping guards sleep on, and the bell and the radio mast
  outweigh it. Nothing attacks it and it blocks nothing. A survivor starts with none and carries
  three. The armory sells one for 100 at Normal's prices on every difficulty, and one in four of
  the common finds that would pay gold holds one instead. A downed survivor keeps theirs but
  can't drop one, nor can one stunned or aboard the Huey. Two drops are at least 0.6 s apart,
  so a double press drops one, and at most 16 burn on the map at once. The owner set the carry,
  the burn, the light, the draw on wanderers and the key; the 16, the 0.6 s, the one in four and
  selling it on every difficulty are the implementer's. Bots buy them only where there is a
  night.
- **Brutal starts in melee.** Survivors begin with a crowbar and no gun: a short swing that
  hits up to four creeps in front, never runs dry, and is quiet. Its ultimate, Berserk, doubles
  the swings, heals by the hit and can't be slowed or stunned. Guns are bought or found as usual; the crowbar is
  never sold or found, so it is brutal's alone. Nor do they start with any gold: the first
  turret or gun is paid for with the first wave's bounties, swung for with the crowbar. The
  pistol is one of the guns bought: 80 there. It was free on every difficulty, its price of 0
  being the one of the gun everyone else starts with, which on brutal handed out the gun the
  difficulty takes away. 80 is about wave 1's bonus (41 on brutal) and a dozen or so walkers
  at 2 each, so it is the first wave's work, not the opening's.
- **The armory is dearer the harder the game.** A weapon, its tracks and evolution, gear and
  abilities and flares cost Normal's price times 0.95 on easy, 1.25 on hard and 1.6 on brutal,
  to the nearest 5 gold (`Difficulty.Price`), on top of the gold each pays (1.15 to 0.75): on
  brutal a gun costs nearly twice the kills it does on normal. Normal keeps the prices the game
  was balanced at, and easy comes in under them so every step up is dearer. One function prices
  every buy, so the host, the bots and the page's tables agree; the welcome carries the game's
  prices and the change of difficulty the new ones. Medkits, goggles and the base keep one
  price: the pressure is meant on a survivor's own kit, and brutal's bare base already starts
  from 0 gold.
- **Brutal's base starts bare.** The generator, the armory and the four gun turrets, but no walls
  and no gates: the dead walk straight in, and every wall is one the team chose to pay for.

- **Wave 1 waits for everyone.** The opening break has no clock: it lasts until every
  connected person has pressed Ready, then counts down 3 s, and whoever joins or unreadies in
  those 3 s is in it as it is. Someone joining before then must ready too; someone leaving
  is no longer waited for. Nobody is hurried through the first-run steps, the armory or the
  map by a timer they didn't know was running, and a friend still reading holds the game for
  the rest, as they would at a table. A host's bots are never waited for, and ready once the
  people have. Bots play the opening as the countdown it once was (40, 20, 25 and 30 s by
  difficulty, `First`): they ready near its end like any break, and with 3 s of it left at the
  latest, so a game of bots (the playtests, the golden game) still starts about when it did.
  With nobody ready the opening never ends, so a host nobody has joined sits in it.
- **The opening is a lobby, not free farming time.** Until wave 1 begins (its last 3 s
  included) nobody can walk past a square fence 16 tiles each way from the generator, and
  nothing is searched: a "loot" is refused, a supply crate stays shut. Otherwise whoever is
  quick to the map loots it while a friend is still reading the first steps, and the slower the
  last one is to ready, the richer the rest start: the wait would pay. The base itself stays
  open (the armory, building, roles, blades, upgrades, weapons handed over), so the time goes on
  getting ready together. The square is the default view (`OpeningReach` in
  `internal/game/opening.go` says how it is worked out: about 25 by 30 tiles on a 1080p
  window), which takes in the starting walls and their gates with a little ground outside; it
  is drawn on the ground and on the minimap while it holds, and the top of the screen says why
  and how many are ready ("2 of 4", people only, never bots). Walking is cut at the fence as it
  goes, so a survivor slides along it, and the page's own walk prediction cuts it the same way;
  a dash or a throw that takes someone past it is put back at the end of the tick. Bots don't
  go exploring before wave 1 either.
- **A game nobody is on holds.** While no person is connected the host doesn't step the world
  at all, before wave 1 or in the middle of a wave, with or without its bots: a game is played
  by people, and one everyone has left waits where it was for the first of them back. A pause
  whose pauser leaves still lifts; with nobody left the hold keeps the game where it is.
- **Short breaks** (15 s on Normal) keep the pressure on: enough to shop, repair and drop a
  turret, not enough to wander off. If everyone presses Ready, the countdown jumps to 3 s. A
  host's bots ready as soon as every person has, and do not wait for one another.
- **A long break after every fifth wave** (a minute on Normal) is the time to explore and loot.
  It lines up with the restock (some searched sites refill every fifth wave, but not on brutal), so there is
  something worth going out for. 10 s before it ends, everyone is told to head back.
- **Announcements and a countdown.** The end of a wave says what it paid and how long the
  break is. The long break announces itself. The last 5 s of every break count down big in the
  middle of the screen ("wave N incoming"), so nobody is caught out.
- **A wave holds until it is dead.** The next break only starts once every creep of the wave
  is gone (sleeping guards don't count), so two waves never stack up on the base.
- **Stragglers don't stall the game.** If nothing of a wave has died for 30 s and at most 10 are
  left, they give up. A real fight is never cut short. Nothing of a wave is put down
  where it could never get out, such as a sealed room of a ruin by the edge. A creep that has
  got nowhere for a second stops being pushed by the crowd, so two can't pin each other against
  water for good.
- **Pause.** Any player can pause, and any player can resume; the banner names who paused. If
  the pauser leaves, the game resumes. Friends playing together decide among themselves; no
  votes, no host privilege.
- **A place is kept, not held for ever.** A game has 8 places, bots included. Someone who
  drops out comes back to their own survivor, gold and loadout, so a dropped connection costs
  nothing. But a host left running (`td serve`) sees many logins over a day, and a place held by
  everyone who ever joined would fill it for good. So a newcomer to a game whose 8 places are
  taken gets the place of whoever has been gone longest: a fresh survivor, as any joiner, in
  that player's ID, and what was built from it stays standing under the newcomer. Nobody is put
  out while a place is free, nor anyone playing, bots included; the game is full only when all
  8 are. A restart begins with only those connected, numbered again from 0.

## Waves

- **They grow faster the longer the game goes.** The budget (in walker equivalents) is
  `20 + 1.08·(12f + 1.1f² + 0.015f³)` for wave f, times the difficulty (`budgetGrowth`: every wave's
  growth over the first's 20 walkers is 1.08 times what it was, on every difficulty, which is
  how Normal got a step harder). The early waves are gentle, and by the 30s it is a flood.
- **Walkers come at half price.** From wave 3 a walker takes half a unit of the budget, so the
  waves bring twice the walkers for the same cost; wave 2 is between. Wave 1 is left as it was,
  as many as the starting turrets can hold alone, since they have no more to spare.
- **They scale with players who are actually playing.** Each player beyond the first adds
  `0.6 + 0.015·min(f, 30)` of a wave. A player who hasn't given a command for 90 s doesn't
  count, so an AFK friend doesn't make the game harder for the rest. A host's bots (`--bots`)
  count like anyone else.
- **Spawning is spread out.** A wave comes out over `14 + min(wave, 30)` seconds, so later waves
  arrive as a stream, not a drip.
- **Waves come from a side, not from everywhere.** A box round the base the size of the map
  as it was at 480 by 300 is lined with entry points every few tiles (the map is bigger now; the
  ground outside the box is for the wanderers and the far-out places, see the map's size below). Each wave picks its fronts: one side for waves 1–3, one or two up to wave 9,
  two or three after. Its groups come in at the points within about 25° of each front, and the
  first front is at least 60° from the last wave's, so the pressure moves round the walls. The
  wave's notice names the sides, so the team knows where to stand; on Hard and Brutal it
  doesn't, and the team has to spread out or scout.
- **Every fifth wave is a swarm.** Its budget is multiplied by `1.5 + 0.05·min(f, 40)`, so the
  swarms swell as the game goes on.
- **Hordes from wave 10.** On swarm waves from 10 on, a third of the budget pours out of every
  entry point on the wave's fronts at once, starting 4–8 s in and spread over the next 6 s, mostly swarmers. The HUD labels the wave "HORDE". This is
  the moment the base has to hold, and why the walls matter.
- **Every tenth wave brings a boss** to rally around: wave 10 an abomination, 20 a
  broodmother and a goliath, 30 one of each, and so on, the three taking turns. Outposts'
  warlords are one of them too.
- **The broodmother** is the boss that fights at range. Bloated and slow (she never breaks
  into a run), 2600 health, armour 6. With a survivor 4–16 tiles off, every 4.5 s she rears
  back for 0.7 s and lobs a sac of bile at where they stand, over walls and all; it lands
  1.2 s later. The spot is ringed on the ground from the moment she rears, so a survivor who
  keeps moving is clear of it. Whoever is still inside the 2.5-tile splash takes 45 (half at the
  edge) and is slowed 1.4 s; structures there take 60. It leaves a pool of acid for 6 s that
  burns survivors (14/s) and structures (20/s), though not the dead, and two swarmers crawl
  out of the burst. Closer than 4 tiles she claws (60 a blow). Each quarter of her life lost
  splits her open and spills six swarmers round her.
- **The goliath** is the boss that comes for you. A stitched-together giant, 3600 health,
  armour 9, faster on the march than the other two (1.7 to their 1), and every one of them
  charges: in bursts it runs down even a sprinting survivor, like a sprinter. It slams (9.5
  tiles, 120 at the middle) and its slam stuns longest of anything, 4.2 s. Whoever gets within
  arm's reach is caught, unless they step back while it reaches (0.5 s): held up for 1.1 s,
  then thrown 10 tiles behind it, back the way it came and into whatever follows it, and the fall takes 55 and stuns 1.8 s. A throw that meets a wall
  ends there, hurting the same. The team can break the hold: 6% of its health shot off it while
  it holds someone makes it let go. It grabs again 5 s after a throw. The goliath exists
  because the other bosses can be kited: the abomination is slow and the broodmother keeps her
  distance, so standing off and shooting was always safe. The goliath punishes that, and the
  grab is what makes a teammate's fire matter in the moment rather than eventually.
- **Maulers** are the goliath's brute: from wave 12, alone, growing commoner up to wave 30 (seven
  tenths as common as brutes at their peak). 420 health, armour 5, 2.6 tiles a second where a
  brute walks 1.5, and charging like the goliath. Its slam is a brute's size but stuns 3 s; its
  grab holds 0.9 s, throws 7 tiles and the fall takes 35 and stuns 1.2 s; 12% of its health
  shot off frees whoever it holds. A level 4 site's second guard is a mauler from wave 15.
- **Whoever is held is in arm's reach of what holds them, or free.** A mauler shoved by a
  shotgun or a greatsword takes its survivor along, by small steps that a wall stops, and one a
  wall keeps from its hands is let go. Another creep's slam hurts and does not knock them
  loose. A creep that dies, or that a bait pit takes, drops them where they hang, stunned
  0.4 s as when it is shot loose. A freeze (cryo, the Overload) only stops the hold's clock:
  the throw comes that much later.
- **Hounds** are the dead dogs: from wave 5, in packs of four to eight, 20 health, a quick
  weak bite. They chase at 9 tiles a second (a survivor walks 6 and sprints 9.6), half of them
  sprinters on top of that, and they bite from further than they look, leaping in. You can't
  outrun a pack; you turn and shoot it. From wave 5 one wandering pack in six is hounds, and an
  ambush may bring some. They're there to make the open ground between the sites dangerous in
  a way walkers can't: walkers you walk away from.
- **Bursters** are the dead swollen to bursting, a light blinking over them: from wave 7 in groups of two to five, 8% of
  the wave's budget on top of it (none on the swarm waves), 30 health, every one a sprinter, and they hunt from 12 tiles. One that
  reaches a survivor stops and swells: 0.45 s of its light blinking fast and a hiss,
  then it blows up where it stands, whoever stayed. The blast does 45 at its heart, half at its
  edge 2.4 tiles out, slows, and stuns 0.6 s within 1.2 tiles; it takes 90 off every structure
  in reach but the armory, sets off fuel pumps, and leaves 1.8 tiles of ground burning 4 s at
  22 a second (more in late waves) to the creeps that cross it, paid to the team like a trap.
  Shot down first, a burster only falls, for its bounty; blown up, it pays none. It is the
  sprinter you can't simply outlast: it has to be shot on the way in or dodged once lit, and
  standing the fuse still is the dodge. A stun holds the fuse, as it holds any blow. The fire
  is its other side: a survivor who keeps their head drags the pack after it through the flames.
  They come on top of the wave, drawn after its other groups, so the rest of a wave is what it
  was before them; the turret bench's lane leaves them out, since it moves its creeps itself
  and one there would only be a runner.
- **Affixes make one wave unlike the last.** From wave 4 every wave but the boss waves comes
  with an affix, and from wave 15 with two, never all the last wave's again:
  - *Armoured*: every creep shrugs off 3 more of each hit. The gun turret's small rounds feel it
    most; snipers and cannons don't.
  - *Hasty*: every creep a fifth faster, so a short maze gives the guns less time.
  - *Sappers*: a fifth of the walkers and runners carry a charge. They ignore the maze, walk
    straight for the walls and blow up against the first structure they reach (280 to
    everything within 1.6 tiles but the generator and the armory; a trap takes nothing), for
    no bounty. Turrets out in front of the walls, and a bait pit to hold them there, are the
    answer.
  - *Splitters*: a third of the walkers, runners and brutes burst into two swarmers when they
    die, so what dies at the walls is still a problem. Area damage, and a bait pit knotting
    the swarmers under it, are the answer.

  Each one rewards a different base, so a team that has built for one has something to change
  for the next. That is why the next wave is **forecast**: the break before it says its affixes
  and its sides ("scouts report wave 7: sappers…"), and the HUD's wave label shows them, so the
  break is for deciding what to build. On Hard and Brutal the sides stay unsaid, as before; the
  affixes are always told.
- **The cap.** 16k creeps alive. Around wave 40 with 8 players the game reaches it.

## The end: get to the choppa

A game used to end only one way, overrun, so the best a team could do was lose late. Now it
can be won. The host picks how long the game is: 15, 20, 30 or 40 waves (30 by default), or
endless, which goes on as before until the generator falls. 15 is the short game; 30 is the
default, by the owner's decision (it was 40).

- **The host can lengthen a game, not shorten it.** A small button by the wave counter, only
  the host's (as the difficulty is), puts the last wave one step up the same ladder, 15, 20, 30,
  40, then endless, until the last wave is cleared. A team that is doing well can go on
  without starting over, which a restart would make them do. It never lowers: a shorter game
  would hand a struggling team a win it did not hold out for, and a length that only grows
  can't be traded back and forth mid-fight. It asks once, as it can't be undone. Once the evac
  is called it is too late: the finale has begun, and calling the Huey off would undo it.
  Nothing else was planned from the length (the bosses, affixes and wave sizes follow the
  wave, not the last one), so only the evac's wave and what the game says of it move.
- **The last wave is the same on every difficulty.** Difficulty already scales what each wave
  is; how many there are is the host's choice of evening. 40 is where the waves meet the creep
  cap with a full team, so past it the game stops getting harder anyway.
- **Clearing the last wave calls the evac Huey** (the host's `EVAC pad`, the default; `radio` is
  below). It lands on the helipad 60 s later, and the
  last of the dead, one more wave's worth, come for the pad rather than the generator. The
  defence has to move out of the walls for the finale.
- **The generator can't fall during the evac.** The game is decided at the pad, not by a
  stray creep at the base the team has walked away from.
  How the evac ends the game stands too: a blow on the generator in the tick the Huey leaves,
  or in the tick the army gives up on the radio, takes nothing back.
- **Boarding is a hold.** E by the landed Huey (E anywhere once it is down walks you there),
  then a second unhurt beside it; a hit starts it over, like a revive. Aboard, a survivor
  rides along, out of the fight.
- **The evac ends on a last word.** Aboard, a survivor can still taunt (J). Once the Huey lifts
  off everyone can, the downed left behind too, and still while it flies off after the game is
  over, until the field report comes up. Those taunts are the shout only, heard on every page
  with the cooldown as ever, but they pull nothing and draw no ring (`World.LastWord`); one
  left standing on the ground pulls as always until the game is over. The owner's call: a last
  word at the dead is the point, not a lure. The host takes one after the game is over only
  from an evac flown, and the page stops sending once the report is up; a game lost refuses as
  before. A shout is placed where the taunter is, so with the camera riding the Huey a line
  shouted from far down on the ground is faint or lost, as it would be; the taunter's own is
  heard flat.
- **The Huey waits, but not for ever.** It stays down up to 90 s. Once someone is aboard it
  leaves when everyone still playing is aboard, or 30 s later at most, so one player can't
  hold the rest hostage. A player who has given no command for 90 s is not waited for, as the
  waves don't count them either. Nobody aboard after 90 s, it leaves empty.
- **The door gunner** works a minigun from the air on the way in and from the pad, as on a
  supply drop: 25 rounds a second, 16 tiles' reach, over walls and trees. It covers the
  survivors rather than itself: first whatever has one of them in its hands, then whatever is
  closest to one of them near the Huey, and only with nobody near, whatever is closest to the
  Huey. The pad is easier to hold than open ground, and running for the Huey is helped in.
- **The pad is further out the harder the game.** About 22 tiles from the generator on easy,
  28 on normal (in the build ring, where it can be fortified round but not built on), 48 on
  hard and 64 on brutal, out past the generator's lights. There it has to be found, by day as at night: the pad
  shows on the map and the minimap only once a survivor's light has fallen on it, and the host
  says so. The evac call names the direction anyway, and the Huey's landing lights show it, so
  a team that never went looking still gets a chance, just a worse one.
- **The pad stays clear of crates, as it does of buildings,** since the Huey lands there. A
  supply drop picks its zone at least two tiles off the concrete, and the wrecks and crates
  scattered when the map is dealt keep four tiles off it; the pad is placed first, so the map
  is laid round it. An endless game's drops go anywhere, as it has no pad.
- **Lift-off is a scene.** The camera rides the Huey for everyone, black bars slide in, it
  climbs off the pad, banks round for home once its skids are clear (easing into the turn and
  out of it, as it eases down onto the pad on landing) and flies away off the edge of the map;
  only then does the field report come up. The Huey is the middle of the picture all the way:
  the camera looks at the ground behind it that it is seen against, not the ground under it,
  which left a climbing Huey at the top of the screen and soon off it; it keeps up with it
  exactly rather than trailing it as it speeds up, and follows it past the edge of the map
  until the report comes up (`CameraRig.ride`). Every player's view glides to the same framing,
  wide of the middle of the wheel's range (`RIDE_DIST`), so the Huey reads clearly with the pad
  or the land it flies over round it: a player zoomed in goes out to it, one zoomed out comes
  in, and the wheel leaves it alone until the report gives back the player's own zoom. The
  camera stands back as far as the Huey climbs towards it, so it keeps one size. The weather's
  haze clears round the middle of the picture and out past the Huey, so neither it nor the
  trees under its rotor are fogged. The dusk holds until the Huey is out of sight, and its
  searchlight goes with it over the forest past the edge of the map: at dusk, on every
  difficulty, both Hueys light a pool round the ground under them (`docs/art-direction.md`).
  The HUD is put away for the scene, all of it but the chat,
  which stays to be read and typed in, as do the menu and the help when opened on purpose; the
  cursor and every mark that follows the pointer go with it. It is stamped Extracted, or Left
  behind if the Huey left empty, and every survivor's card says whether they got out.

### The radio evac

The host's `EVAC radio` (`internal/game/evacmode.go`) makes the team call the Huey. The owner's
decisions, and why:

- **The call is possible only after the last wave.** Before it the mast is the supply-drop
  switch as ever. A call mid-game would end the game early on a choice, not on holding out.
- **The pad is the military base's helipad.** There is no helipad by the generator. The
  team must cross the map to the one place that already has a pad. A map without a base puts
  the pad on open ground beside the mast.
- **The last wave's end opens the radio, not the Huey.** The mast shows on the map, the waves go
  on, and the generator can still fall. ExtendWaves is refused from then, as it is once the
  Huey is called.
- **The generator stays at risk until the call, so the team has to split.** Someone walks to
  the mast while the rest hold the base. If it were safe at once, the call would be a walk with
  nothing to lose.
- **The deadline is hard, and missing it loses the game.** The army gives up: Left behind,
  "nobody radioed the evac in time". A deadline that only costs something would be ignored.
- **The timers scale with the walk and are shorter on harder difficulties.** The deadline is
  the walk from generator to mast (at 6 tiles a second) times a factor (2 on Easy, 1.75
  Normal, 1.5 Hard, 1.25 Brutal), plus 60 s. On Normal maps that came to 130 to 161 s. The
  Huey's flight in is two thirds of the walk from the mast to the pad, never under 60 s. It
  waits 120, 90, 75 or 60 s on the pad by difficulty, and 30 s once someone is aboard, as
  before. The same numbers on every map would make a far mast impossible and a near one free.
- **The call is not a supply drop.** Throwing the switch while the radio is open calls the evac:
  no crate, no pack of the dead. A cooling set is made throwable when the radio opens.
- **From the call, the pad rules hold:** the generator is safe, and one more wave's worth of
  the dead come for the pad.
- **The bots:** one bot makes the call, then all make for the pad.

## Difficulty

Difficulty scales creep health, wave size, gold, break lengths, revive time and loot guards.
The host can change it mid-game by clicking the difficulty chip at the top left, which steps
to the next one (round from Brutal to Easy). It counts from then on: creeps already out keep
their health, and a survivor keeps the weapon they started with. Night falls or lifts with it.
Harder modes get longer breaks than Normal, since there is more to build against each wave,
and on hard and brutal the breaks are the day, the time to go out and find the map; but
Normal is the reference for timing.

The tiers were shifted a step up, at the owner's decision, so every one is harder than it was and
Brutal clearly so. The way there was bigger waves, a poorer economy and harsher wastes rather
than much bigger health multipliers: health x.85, x1, x1.4, x1.9, wave size x.85, x1, x1.3, x1.6,
gold x1.15, x1, x.9, x.75, prices x.95, x1, x1.25, x1.6, guards x.8, x1, x1.4, x1.9, and Brutal's
helipad 64 tiles out and loot that comes once. Normal's multipliers did not move; its waves got
harder through the budget's growth terms, which every tier shares. The crowbar starts weaker, 32
a swing at 1.7 swings a second, by the owner's decision, and its tracks
are steeper (+35% damage and +19% rate a level) so fully bought it is the same bar as before.

## Mazes

The midgame was the same wave after wave: the walls were a ring that creeps chewed through, so
building meant more turrets round the same ring. Now the dead walk round walls while there is a
way round (`internal/game/maze.go`), so the base is something to shape: a labyrinth that walks
them under the guns is the team's plan, and keeping it honest is the game.

- **The way round, however long; breaking in only when sealed.** Two flow fields: the maze
  field, where a structure is a wall, and the breach field, where it costs its hit points to
  cross. A creep follows the maze while it reaches the generator and the breach field only
  when it doesn't. A cut-off maze is a mistake you see at once (the base sealed, red dots),
  not a silent loss of every wall.
- **The base starts sealed.** Its gates are shut, so the first waves break in as they always
  did, and a team that never touches a gate plays the game it knew. Opening one is the choice
  to build a maze, and gates are what make the maze move: shut one mid-wave and the whole
  wave turns for the next way in (gate juggling). Working a gate takes 0.8 s standing beside
  it and it can't swing again for 4 s, so juggling is a job for someone, not a free reroute;
  it won't shut on a creep in the gateway.
- **Patience.** Inside the build ring and 4 tiles past it, a creep counts the ground it walks.
  Past Patience times the straight way in from where it entered (3 on normal, 3.5 easy, 2.6
  hard, 2.2 brutal) plus 12 tiles, it frenzies: 1.4 times as fast, 1.5 times as hard on
  structures, and done walking round anything. A maze tripling the walk is the sweet spot; an
  endless one buys a frenzy at its deepest point, where it hurts most.
- **Big creeps need room.** Brutes and the bosses follow a field of tiles with a clear two by
  two square. Where a maze is all one-tile lanes they have no way round and shoulder into the
  weakest wall beside them, so a maze for the late game needs wider lanes, which cost more
  walls.
- **A wall is not bait.** A creep that wants a survivor behind a wall no longer claws at the
  wall; it keeps to the maze, and each second it can't reach them wears a tile of its
  patience. Otherwise standing behind the maze would undo it. A calm creep takes against only
  a turret it can walk to; a frenzied one takes against anything.
- **Traps line the lanes.** The bait pit and the catapult pit (`internal/game/traps.go`) are
  three by three flat buildings in their own grid, so nothing paths round them and nothing
  changes the maze. Each does something no turret does. The bait pit turns a stream into a
  crowd: with 4 creeps within 7 tiles it drags them into a knot at its middle and holds them
  4 s (9 s to recharge), for splash to land on all of them at once; it does no damage itself.
  The catapult pit throws small creeps where its builder aimed it: up to 3 on it at a time,
  every 3 s, along the facing it was placed with (one of eight, `Structure.Facing`, carried by
  the build order) within 15° of it and 6 to 10 tiles out, the fall a fixed 35% of their full
  health, armour or not, and a second's stun. Water is a place to land like open ground, and
  what comes down in it drowns (below). A landing on rock, a tree, a wall, a building or off
  the map is shortened along the throw's line to the last tile that is open ground or water;
  with none past 2 tiles the creep is not thrown. It flies over whatever is in between: only where it comes down is
  checked, so a wall or a gate in the way does not stop it. Both are permanent (no wear, no ghost, no upkeep, and
  no blast, slam, sapper or bile hurts them) and go off by themselves on a cooldown, so they
  stay worth having at wave 30: the knot is worth what the splash beside it is, and the fall
  is a share of health, not a number. What they do counts as turret fire: it never provokes,
  and a kill pays the team, the catapult's fall and water kills counted to its builder.
  They replaced spikes, tar, the flame vent and the mine, four 1x1 traps that were cheap and
  narrow (cut, slow, a burst, one blast) and that bots and players alike left unbuilt.
  Decisions at the edges: a bait pit pulls only what has a clear straight walk to its middle,
  and a creep dragged into a wall or gate stops there, so nothing is ever pulled through one;
  bosses are never moved, brutes and maulers dragged at 3.5 tiles a second, not 8; the first
  pit to take a creep keeps it; a mauler dragged off lets go of the survivor in its hands, and
  drops its arms if it was only reaching (the pit used to take the hold with it: the survivor
  stood pinned for its 4 to 6 s, then was hauled to it through walls and thrown; the pit saves
  a teammate, as shooting the mauler does); a held or thrown creep neither walks nor attacks, and a thrown
  one is out of the targeting grid, so nothing can shoot it in the air. The throw's spread
  and distance come off the sim's own RNG, so the same seed throws the same way.
- **The catapult is aimed, and so it is dear.** It used to throw any way the dice said, kept
  only from landing nearer the generator than the pit, so it could never throw them into the
  base. Thrown at random it was a fall and a few seconds' walk, the same wherever it stood.
  Aimed, where it stands and which way it faces are the choice: back up the road (the most time
  on the bench's road, 15% of a wave 29 lane alone against 8% aimed on down it and 9% aside),
  through a turret's range again, or into a bait pit under the cannons. The generator rule
  went with the random throw: the player points it, and a catapult aimed into the base throws
  them in, which is the builder's mistake to make. Aimed, it was the best gold in the game at
  200 (2 128 hp per 100 gold alone at wave 29, beside a level 3 gun 1 864 against the gun's
  own 820), so it went to 450, above the missile battery's 420 and the dearest building. There
  it is no early buy (175 per 100 gold alone at wave 9, nothing beside a level 3 turret, which
  kills the whole wave), half a turret's worth at 19 (353 alone, 363 beside a level 3 gun
  against its 744), and level with one or somewhat below at 29 (900 alone; beside a level 3
  gun 649 against 679 on one set of the bench's dice and 421 against 674 on another; beside a
  level 0 cannon 666, thrown back into a bait pit under a level 3 gun 810). The
  fall is a share of health, so it keeps climbing past 29 as turrets fall behind. Beside a
  tesla, a missile battery or a cluster of level 3s it adds next to nothing: what gets past
  them is the brutes and bosses it cannot lift. Its levels cost by its price (360 then 720), so
  a level 3 catapult is a late, big spend.
- **Water kills what the catapult throws in.** A small creep that lands in water dies at once,
  whatever its health or armour; brutes, maulers and bosses stay too heavy to throw (the
  owner's call, 2026-12-21). What its death would set off goes under with it: a Hellfire
  flare-up is put out, a splitter's swarmers drown inside it and a burster sinks without
  exploding. It leaves no body and no blood, only a splash. Water never freezes and has no
  bridges, and the boathouse's jetty is only drawn, so a creep thrown onto it drowns. No price
  or number was retuned. The caveat, from a one-off bench with a lone catapult whose whole
  throw was over water: water makes a level 1 catapult 1.7 to 1.9 times as good per gold, and
  at wave 29 it beats every upgraded turret tried per gold (about 1.5 times the Gatling),
  though not a cannon with no upgrades. Upgrading it there pays badly, the kill being certain
  already. Several side by side were not measured.
- **The preview is the client's own.** In build mode, or with a gate picked out, the page works
  out the maze field over the build ring itself (`web/src/route.ts`) and dots the way in from
  eight points round it, with the average walk and how much the ghost adds. It ignores the
  wide field, so a maze that brutes will smash still looks walkable.

## Turrets

- **Turrets upgrade by track, as weapons do.** Damage, fire rate, range and a special, each
  0 to 5, bought separately (TurretUpgradeCost: 30% of the turret's price, times 1.5 a level).
  A single level bar made every upgrade the same choice; tracks let a gun turret by the gate go
  for fire rate while one on a long road goes for range, and they read the same as the armory.
  Each level gives +30% damage, +15% fire rate or +8% range; the special is per turret. Every
  upgrade adds 6% of the turret's base HP, so a fully upgraded one has about twice it, as a
  level 5 turret had before.
- **Each turret has a job.** The gun is cheap and fast but its small rounds barely dent armour;
  the cannon and the missile battery are for crowds (one big burst, or several small ones spread
  over different creeps); frost holds them in place; tesla chains through a line. The sniper
  tower fills the gap at the top: very long range, slow, and it picks the creep with the most
  health left rather than the nearest, so it works on brutes and bosses while the rest of the
  base clears the small ones.
- **Turret fire never provokes.** A creep a turret hits doesn't turn on the turret's builder,
  missiles included, the same as a turret's bullets: aggro comes from what survivors do.
- **Gold is personal, but it can be given.** The Tab scoreboard has 50, 250 and half-of-yours
  buttons on each teammate's card, usable anywhere at any time, so the one saving for a rocket
  launcher can be topped up and the one who left with a fortune doesn't take it with them. The
  log says who gave whom what, briefly, as it does upgrades, and the one given to gets a toast.
- **The Tab window's cards hold their places while it is open.** They are ranked (still here,
  kills, damage) when it opens and stay in that order until it shuts, one who joins meanwhile at
  the end, and the window keeps its top where it opened. Ranked afresh on every redraw, two
  teammates' cards swapped as their kills passed each other mid-wave, a whole card under the
  pointer, and a give meant for one went to the other, or to nothing: the owner met it as
  presses that did not register. A press on a give button shows at once it was taken (the
  button lit, "sent 50g" beside it) and the gold figures redraw with the next frame that changes
  them; one that cannot be given (not enough gold) says so. The field report keeps the live
  ranking: nothing is pressed there.
- **Turrets and traps pay the team.** A creep finished by a turret, or by a fuel pump or a
  plane's engine a survivor set off (the blast or its burning fuel), splits its bounty evenly
  among everyone in the game, the part that does not divide carried to the next. A turret
  guards everyone, and its builder is often off looting while it works; paying only the builder
  made the base a few players' bank. The total is the same as before, only who gets it changed.
  A kill by a survivor's own gun, grenade or ability still pays them alone.
- **Evolutions are the late game's turret choice.** Once the generator is at tier III, a turret
  whose tracks add up to 12 (of 20) can evolve, once, into one of two branches for its price
  again (`internal/game/evolve.go`). The pairs are built to pull against each other and the
  affixes, so the team has something to argue about: the gun's Gatling (2.2× fire rate, 0.75×
  damage) against its Penetrator (ignores armour, 1.3× damage: the armoured wave's answer);
  the cannon's Mortar (1.8× range, lobs over walls) against Shrapnel (1.7× blast); the frost
  tower's Cryo (every third pulse freezes for 0.8 s) against Blizzard (1.6× reach, longer and
  10% deeper slow); the tesla's Storm conductor (1.2× damage, up to twice that in rain, two more
  jumps) against the Arc web
  (four more jumps, two tiles further each); the sniper's Spotter (marks its target: +25% from
  everything for 5 s) against Anti-materiel (pierces 8 more, armour and all); the missile
  battery's Swarm (twice the missiles, 0.6× damage) against Napalm (sets what it bursts on
  alight). An evolution is mostly numbers on top of the tracks, so it stays readable, plus at
  most one rule of its own.
- **The amplifier pylon makes placement matter.** +15% fire rate to every turret within 3
  tiles, not stacking: one pylon among four turrets is the play, not four pylons by one. It
  needs tier II.
- **Anyone can sell anyone's building.** The base belongs to the team: a wall someone who has
  left put in the wrong place, or a turret worth more moved, shouldn't wait on its builder. The
  gold goes to the seller and the team hears who sold whose, so it is never done unseen.
- **Repair beats selling and rebuilding.** Repair costs 0.1 gold a hit point, capped so a full
  mend from nothing costs at most half of what went into the structure, the same share selling
  returns. A wall's hit points are cheap new (20 gold for 320), and at the flat rate alone a
  wall below about half health was cheaper sold and put back than mended; turrets, whose hit
  points are dear, keep the flat rate.
- **The generator is not repaired while it is hit.** A survivor mends 80 hit points a second,
  more than a wave's creeps take off the generator, so a team that kept pressing Repair on it
  could not lose it: the owner met that in a game. Now every hit on the generator, from any
  creep, burst, slam, bile or acid, stops its repair for 5 s (`CoreRepairWait`, the same on every
  difficulty, waves and evac alike), and the next hit starts the 5 s over. An order to repair
  it is refused meanwhile, with the seconds left; one already running or on its way ends at the
  hit, with one toast, so the survivor is free to fight. Rebuild all leaves the generator out
  while it waits, mends the rest and says so; with only the generator to mend it is refused and
  starts no cooldown. Walls, gates and turrets are repaired under fire as before: they are what
  the fight is about, and losing them is not losing the game. Paying the generator up a tier
  still adds the tier's hit points to both its current and its most, so it is no mend: what it
  lacks stays what it lacked. The bots leave the generator for later while it waits, and the
  playtests check after every command and tick that it gained nothing while it could not be
  repaired.
- **The destroyed leave ghosts, and one key puts the base back.** After a bad wave the break
  went on clicking every wall back in place. A destroyed building leaves a ghost, and H (or the
  top bar's button) rebuilds every ghost at its first level and repairs everything damaged,
  after showing the total. It was once only between waves, to keep it a decision of the break
  and not a way to refill walls under attack; the owner chose to allow it in a wave too, so
  that reason no longer holds. Then the owner limited it with a team-wide cooldown, to stop it
  being a free refill: after any survivor's Rebuild all that rebuilt or repaired anything
  (also one that ran short of gold for the rest), nobody can use it again for 30 s on easy, 60
  on normal, 120 on hard, 180 on brutal. It counts in waves, breaks and the evac alike. A press
  that is refused or finds nothing to rebuild starts no cooldown. The length is the
  difficulty's at the press; a difficulty change leaves a running clock and a restart clears it.
  The bots wait for it too. Besides the cooldown, what limits it is what limits building: the
  gold, charged as between waves (the price, and repair at the same rate; nothing extra for
  doing it under fire), and the ground: a ghost a creep or a survivor stands on stays a ghost, so a
  wall the creeps are standing in is not put back under them. A survivor who is down cannot,
  and once the game is over nobody can. Building over a ghost clears it.

### Turret balance, by measurement

The turrets, their evolutions, the traps and the Overload are set on the balance bench
(`internal/game/balance_test.go`; `./build.sh go test ./internal/game -run TestBalanceTable -v
-args -balance`, `-balance-only lane,support,...` for parts), and
`internal/game/balance_bands_test.go` holds what came of it. The weapons have their own section.

- **A blob is the wrong yardstick.** Time to clear a frozen blob of 30 creeps flatters splash
  without limit (a level 5 cannon's 4-tile blast takes all 30 at once) and says nothing about
  range or slows. The main measure is the lane: 60 creeps sampled from a real wave's plan walk
  single file down a 50-tile road 3 tiles from the turret, and what counts is the share of their
  health taken off and the hit points per 100 gold. Range is time with them, a slow is more of
  it, splash is how bunched they come. Waves 4, 9, 19 and 29 (the normal mix), 20 (a swarm). A
  turret that takes the whole lane says nothing about its gold, so comparisons are made where
  nothing does.
- **Frost is a pure slow, valued by what it adds.** Its 3 a pulse never kills anything big; its
  worth is the hit points a partner (gun, cannon, tesla, sniper, missile at 3s) takes with it
  beside them, against what the same gold in more of the partner would take. The traps and the
  spotter's mark are measured the same way, the pylon among four turrets. The bench's road
  carries a breach field down to its far end, and a catapult there faces back up it.
- **Bosses by gold-seconds.** One creep of every kind, bosses and armoured ones too, killed by
  one turret 6 tiles off at wave 20; a boss killer's figure is seconds times gold.
- **The gold curve.** A solo game earns about 10 000 by wave 10, 59 000 by 20 and 209 000 by 30
  while a wave's health grows from 69 000 to 2.8 million: gold outruns health, so late on
  nothing is short of gold, only of value per gold and of room.
- **Tuned at 20 Hz, played at 30.** The bench numbers were taken at 20 ticks a second, and some
  of them lean on its whole ticks: a cooldown set afresh when it runs out (a turret's shot, a
  creep's blow, a reload) lasted as many 20 Hz ticks as counting it down took (a gun
  turret's quarter second took six), armour came off every tick of napalm, a hit by
  them had its 12% chance to turn a creep each tick, and a rocket's fuse looked once a tick.
  At 30 Hz each is worked out as it was at 20 (`tunedRate` in `defs.go`), so the game plays the
  same in seconds: 32 bot games last about 108 s a wave at either rate, within a second.

What the bench found, and what changed:

- **The sniper was not the boss killer.** A missile battery killed a wave 20 abomination for
  about half the sniper's gold-seconds (198 against 408 at 3s) and a level 0 sniper never
  killed one. Now each round also tears 1.6% of its mark's full health out of it (armour and
  all, growing with the damage track), which means nothing to a walker and everything to a
  boss: a level 0 sniper kills it in 128 s, at 3s in 46 s, and every sniper does it for less
  than any other turret (117 against 150 for the next, the penetrator; 289 for missiles). It
  is also the only turret that kills a wave 30 boss inside a minute.
- **Missiles were accurate.** Each missile now goes for where its mark stands, up to 1.6 tiles
  off, leading nothing, and bursts where it comes down rather than on the first creep it
  passes; the blast is 2 tiles where it was 1.5. A crowd still eats the whole salvo; a lone or
  a quick creep sees much of it land wide. The level 0 battery clears the wave 30 pack in 35 s
  (never, before); its boss figure went from 198 to 289.
- **Frost's upgrades bought nothing.** Inside its reach a creep was slowed for good whatever
  the special said, since the next pulse came before the slow ran out, so a level 3 tower
  added a quarter of what more gun would. The special now deepens the slow, 45% of a creep's
  pace at level 0 to 75% at 5 (Blizzard another 10%); the deepest slow on a creep holds, so
  two frost towers don't stack. Beside a level 3 gun at wave 29, frost 3 adds 718 per 100 gold
  against the gun's own 679, Blizzard 923 and Cryo 796: each more than more gun. On the
  steeper waves frost 3 and Blizzard stand where the retune left them (741 and 919) and Cryo
  below it (1076), its freeze holding less of a bigger wave. A level 0
  tower adds 600 to 2 200: the first slow on a lane is the best buy there is, and because a
  second adds nothing it stays one per lane.
- **The tesla trailed.** At level 3 it took the least per gold of the fighting turrets late
  (629 against 794 to 1006 at wave 29). It now starts with two jumps rather than one, keeps 90%
  of its damage at each jump (85%), costs 280 (320) and strikes for 36 (32): 805 now, and ahead
  of the gun turret per gold on a bunched crowd. Its storm conductor, the arc web without its
  jumps when dry, hits a fifth harder rain or not.
- **The cannon at level 0 was the best buy of all**, 1 600 to 1 900 per 100 gold where the
  other turrets get 700 to 1 400, so it fires every 1.7 s rather than 1.4 and its special adds
  0.3 blast a level (0.35): 1 434 at wave 29, still the cheap crowd answer, and slow and heavy
  as it should be. Cannon 5, missile 5 and swarm are the fastest on a blob, but in the lane per
  gold they sit at or below the median (381, 317, 564), so they were left.
- **Napalm burned a flat 14 a second**, nothing at wave 29; it now burns by its damage, 35% of
  a missile's.
- **The old traps went unbuilt.** Spikes, tar, the vent and the mine were each cheap and
  narrow, and none was worth a maze's room late. The bait pit and the catapult replaced them,
  tuned on the bench's road (reach 6 → 7, hold 3.5 → 4 s, recharge 14 → 9 s, catapult 4 → 3 s
  to rearm, from the first cut). At wave 29 a level 3 cannon takes 39% of the lane alone and
  43% with a bait pit, the pit adding 461 per 100 gold against the cannon's own 670; a
  level 0 cannon goes from 13% to 21%. The pit was tuned to add most beside splash; on the
  steeper waves it adds most beside a gun (977 per 100 gold, where a bunched wave puts more
  of a bigger crowd under its fire), less beside a cannon (461) and a tesla (296, its jumps
  already find the next creep in a file), and nothing beside a missile battery (-39), whose
  salvo is spent on the knot the pit holds. A catapult alone takes 16% of a
  wave 9 lane and 15% of a wave 29 one (900 per 100 gold there), and beside a level 3 gun
  at 29 lifts it from 20% to 27%, 421 per 100 gold against the gun's 674.
- **The Overload grows with the creeps' health** (above): 450 at wave 30 no longer killed a
  walker.

Wave 29 lane, hit points per 100 gold (before the retune → now, on the steeper waves):

| | level 0 | level 3 | evolutions |
|---|---|---|---|
| Gun | 1058 → 1067 | 794 → 674 | Gatling 1049 → 850, Penetrator 929 → 770 |
| Cannon | 1920 → 1434 | 975 → 670 | Mortar 945 → 658, Shrapnel 1074 → 737 |
| Tesla | 687 → 1321 | 629 → 805 | Storm 579 → 759, Arc web 680 → 756 |
| Sniper | 1131 → 1430 | 1006 → 703 | Spotter 932 → 651, Anti-materiel 1158 → 692 |
| Missile | 1203 → 1252 | 823 → 628 | Swarm 789 → 564, Napalm 758 → 612 |

The evolutions went from a spread of 579 to 1185 (2×) to 564 to 850 (1.5×). On the steeper
waves the sniper's and the missile battery's level 3s and evolutions fell furthest
(Anti-materiel 1158 to 692): Gatling is now the best evolution per gold and Swarm the worst,
about a median of 715. The tests hold
the shape rather than the numbers: every fighting evolution within 0.65 to 1.45 of their median
at wave 29, frost's two worth 0.8 of more gun beside one; every level 3 and evolution above half
the median late; every fighting turret at level 0 taking a fifth of a wave 9 lane, and frost 0
beside a gun adding more than more gun; the sniper killing a boss for less than 1/1.2 of anyone
else's gold-seconds and by 1.5 at level 0; missiles landing spread and short of their true
damage on a lone creep; the tesla ahead of the gun on a pack and per gold on a bunched crowd;
the cannon the slowest crowd turret with the heaviest shell; frost hurting under a tenth of a
gun, deepening with its special, and adding at least 0.65 of more partner beside each (at wave
29; beside the missile battery at wave 39, where the battery no longer nearly clears the lane
alone); a bait pit beside a level 3 cannon at wave 29 taking 15% more of the lane and more per
gold than more cannon, both averaged over eight sets of the bench's dice; a catapult alone aimed back up the road taking 8% of a lane at waves 9 and 29, and
more than one aimed on down it; and
the Overload killing every small creep at waves 10 to 30 but no brute.

## A base that grows

- **The generator's tiers are the team's shared project.** Gold is personal, so before this the
  team never had to decide anything together. Anyone pays into the next tier from the
  generator's card, 100 at a time (clicking the base chip opens it); the notes say who paid
  what. Tier II takes 600 and tier III 1600, each half again for every player beyond the first
  who is playing, so it lands around wave 8–10 and 18–20 if the team saves for it, and the
  saving is the decision: a tier is gold not spent on turrets now. The price follows who is
  playing while what was paid stays, so when players leave or go idle a tier can be paid past
  its price: the next press raises it and takes nothing (and gives nothing back).
- **What a tier gives.** Each adds 30% of the generator's base health (healing it by as much),
  and shows on its model: a radio mast on scaffolding at II, floodlights at III. Tier II unlocks
  the amplifier pylon, tier III turret evolutions and the Overload.
- **The Overload is the team's last word.** Once a wave, anyone sets it off from the
  generator's card: everything within 18 tiles of the generator (the walls and a little past)
  takes 120 times the wave's health scale (360 at wave 10, 1500 at 30: every small creep dies,
  a brute loses about 40%) and is frozen for 1.5 s. A flat 150 + 10 a wave fell behind the
  creeps' health, which grows twelvefold by wave 30, and by then failed to kill a walker. It is turret fire, so it turns nobody on
  anyone. Once a wave makes it a decision when to use it, not a cooldown to press.
- **Not done: forward relays.** A relay at a cleared outpost, adding a build ring there, would
  tie the raids out on the map to the base; it is left for when the middle game needs it.

## Loot

- **Distance is the main gradient.** Sites further from the base give better loot. Searching
  during a wave is luckier than in a break. Scavenger gear raises luck too.
- **Guard level caps the rarity.** Rarity is capped by how well guarded a site is:

  | guards | best it gives |
  |---|---|
  | none | common |
  | light | good |
  | guarded | rare |
  | lair, garrison | jackpot |

  A find goes one step over the cap 6% of the time. The quiet houses near the base give gold
  and small upgrades, and only now and then something useful. That's so nobody gets a
  top weapon without taking a risk.
- **Guards like a little dungeon.** Creeps sleep around a site. They wake when you get close
  or shoot one, and give up and walk home if you lead them too far. You may search with the
  guards still about, if you dare. A hit stops the search.
  A guard settling at its post heals only if nothing has hurt it for 8 s (`guardQuiet`), so
  leading one off and leaving it resets it, but what a turret, a blast or a sniper takes off
  stays off: a guard hit by something with nobody in reach (a turret, an airstrike called
  from afar) settles back at once, and healing it there undid every hit short of a kill, so
  a turret could shoot a sleeping guard for ever. A grenade, rocket or fire thrown from
  further than a shot provokes (16 tiles) still brings a guard or a wanderer after the
  thrower while they are within a hunt's reach (30); from further than that it stays put,
  hurt. Turret fire still provokes nothing.
- **Outposts.** At most four overrun forts far out (`outpostMax`, `world.go`), held by a
  garrison and its warlord. They give three finds, the first one rare at least. They're hard
  early on, and a goal for later. Every brute and abomination slams the ground every few
  seconds once a survivor comes within its ring (6 tiles for a brute, 9 for an abomination):
  the ring shows on the ground for about a second first, and whoever is still inside is hurt
  hard (75 at the middle for a brute, 130 for an abomination, half that at the edge), thrown
  clear and stunned where they land: no walking, firing or abilities for 1.5 s (brute) or
  2.5 s (abomination), with stars round their head.
  Maulers and goliaths slam too, and stun longer still (3 s and 4.2 s; above).
  Turrets, walls and other buildings caught by the ring are hurt the same (the armory excepted).
  Step out, or eat it. A broodmother warlord lobs bile instead (above).
- **The gas station.** One on a map that drew it (the place deck, below), beside a road out near the edge. Its shop
  always gives a gun you don't have yet, so it is heavily held: a garrison round the pumps, and more hiding in
  the shop that burst out when you step onto the lot. The pumps blow up when shot, hurting
  everyone close, creeps and survivors alike, and setting off the pumps beside them. Blow them
  from range to thin the guards, or get caught in it.
- **The plane crash.** One on a map that drew it, out past the middle ring on open ground, off the roads and
  well clear of the station and the outposts. Its scar is burnt clear of trees and water. The
  hull and the broken-off tail are solid; its hold is searched from beside the hull and always
  gives a field manual (an ability level), a piece of kit and a find that is rare or better.
  A garrison of brutes, runners and spitters sleeps in the wreckage, an ambush comes out at
  the first survivor inside it and another at the hold, and its two leaking engines blow up
  like the pumps when shot.
- **The church.** One per map, out on the outskirts far from the base and clear of the other
  landmarks: a roofless stone nave with pews and an altar, its bell tower at the end facing the
  generator. Nothing guards it and there is nothing to find. Press E inside at the foot of the
  tower and you pull the rope for 2.5 s (a hit starts you over), and the bell rings out over
  the whole map: every creep there is, the wave on its way in, the wanderers and the guards
  asleep at their sites, drops what it was doing and makes for the church at half again its
  pace, for a minute, unless it sees a survivor on the way. It pulls a wave off the base or
  empties the sites for a raid, and whoever rang it had better be gone before they arrive.
  When the bell stops, the wave turns back to the generator and the guards try to get home; one
  that can't settles where it stands. The bell can be rung again two and a half minutes after.
- **The army checkpoint.** One per map, across a road out past the middle ring and clear of the
  hamlets: two staggered lines of concrete barriers make a chicane across the road, with
  sandbagged posts at either end, the command tent beside the road, and the unit's trucks
  left where they stood (each an army truck wreck, if it closes no way). The dead in uniform
  still man it: a lair's garrison asleep round the barriers, which may spring an ambush when the
  search starts. The tent gives weapons mostly (two finds, better luck) and a medkit. It is the
  weapons run of the middle ring, nearer than an outpost but just as dug in. The chicane
  slows the creeps coming down that road without closing it.
- **The cemetery.** One on a map that drew it, far out: a railed yard of graves, its gate towards the
  generator, a gap where the railings came down, the family crypt at the back. A few of the
  dead sleep among the stones. Breaking into the crypt raises the rest all over the yard, half
  again as many as an ambush anywhere else and mostly walkers, and they come for the robber.
  The crypt pays gold and a find that is rare or better, so it is the place to go for a
  sure rare: you pay for it in a fight in the open, among headstones that block shots.
- **The quarantine camp.** One on a map that drew it, out past the middle ring: a wire fence round a yard of
  mud, rows of small tents open to the yard, the field hospital's big tent in the middle. The
  search there patches the searcher up and gives kit and a medkit (two finds, leaning to
  gear), but half the time the camp's sick are still in the tents and come out. Lightly
  guarded, it is where a hurt team goes to heal and kit out between waves.
- **Wanderers.** The dead roam the wastes between the sites, away from the base, in packs of
  three to six that keep together: walkers mostly, now and then a runner, spitter or brute
  among them, and from wave 5 now and then a pack of hounds. About six dozen at the start, six more each wave (up to 450), more on harder
  settings. They come for a survivor who gets close or shoots them, and new packs turn up, out
  of sight, as they are killed. The way out is never quite empty.
- **The chain.** A creep that goes for a survivor howls a moment later, and everything within
  seven tiles that isn't after that survivor yet wakes and comes too, and howls in its turn.
  One shot, or one guard woken, can bring a whole stretch of the wastes down on you.
- **Chasing.** Every creep after a survivor runs faster than a walking survivor (6.6 to 6), but
  slower than a sprinting one, so sprinting still gets you away. Hounds chase at 9, just short
  of a sprint. Out of a straight line they
  path round walls: hide in a ruin and they find its door and pour in.
  Only one that can see the survivor (within its aggro) runs; one pulled from further off, by
  a shot, the noise, a howl or a taunt, comes on at half again its own pace until it can.
- **Hits stun.** A survivor's hit stops a creep for a moment (a quarter second; a brute or a
  mauler 0.15 s, a boss 0.08 s), its windup held where it was, so its blow comes late but
  still comes. A creep just stunned can't be stunned again for half a second, so a fast gun
  doesn't pin one down. A shotgun's load stuns two and a half times as long, and 0.3 times
  longer for each level of its special track. Turrets and burning ground never stun.
- **Blows slow survivors.** A creep's blow makes a survivor walk at half speed for a moment;
  they keep firing. It lasts 0.4 s for most, a second for a brute's, 1.5 s for the
  abomination's, 2.2 s for a hurler's bone. A fuel pump going up slows them 0.8 s; a slam stuns instead (above). A survivor just slowed can't be slowed again for 0.6 s, so a swarm can't hold one.
- **Hurlers.** From wave 8, in ones to threes, a gaunt dead thing tears shards of bone out of
  its own back and throws them: 13 tiles, over twice a spitter's reach, with a long wind-up.
  Each hit is light but slows the survivor longest of any blow, pinning them for the rest of
  the crowd. They hunt survivors and never siege the base, which their reach would let them
  shell from beyond the turrets.
- **Sprinters.** Some runners, swarmers, walkers and hounds, and every burster, mauler and goliath, sprint once they have a survivor to chase:
  faster than even a sprinting survivor for about three and a half seconds, then four seconds
  at the usual chase. You can't simply run from a pull; you have to outlast it.
- **The call.** Every tenth wave, partway in, every wanderer left rushes the generator as part of
  the wave, and the wave holds until they are dead. Thinning them beforehand pays off.
- **Ambushes and nests.** The hardest sites spring creeps as you walk in or search, and a house
  can hide a nest. Danger is never fully known in advance.
- **Restock.** Every fifth wave, some searched sites refill, so the map stays worth exploring
  in a long game. Not on brutal (`Once`): each site, shrines too, is found once a game, so the
  wastes are harsher and scouting has to be spent well. It is read at the time, so a difficulty
  lowered mid-game brings the restock, and a looted shrine's clock, back.
- **Supply drops.** After every tenth wave a Huey gunship flies a crate 48–62 tiles out from the
  base, onto open ground a survivor can walk to. It's the long break's lure: worth the walk, out
  where the creeps are. The door gunner's minigun thins them on the way in. Opening it takes 2.5 s of
  standing by it unhurt, and it pays the whole team (gold, full medkits) plus a rare find for the
  opener. Up to three wait unopened. The surfboards lashed outside the Huey's skids, tipped toward the camera, are for Kilgore, and
  the door gunner, sitting in the open doorway with his legs out over the skid in a red
  headband, aviators and crossed belts of brass, a cigar going, is for Tropic Thunder. He is
  drawn where the camera above can see him, in the doorway's dark with the cabin's red troop seat
  behind him, and his minigun sits
  on an arm out from the doorframe and turns to what it fires at, his arms on its grips and his
  tracers leaving from its muzzle, so the shots read as his.
- **Weapons change hands.** A survivor can drop a weapon they carry and a teammate pick it up,
  every upgrade track as it was, its magazine too. Gold is personal, so this is one way a team
  pools it: one player buys and upgrades a rifle, another uses it. Picking up takes 0.2 s, a token
  channel like a search's (a hit restarts it), so it is a deliberate act and not something you
  walk over by accident. Dropping is the reverse: G held for a second, so a stray tap mid-fight
  doesn't throw a gun away. A survivor keeps at least one weapon, a kind they already carry can't
  be picked up (one of each, as in the armory), and at most 32 lie about at once.
- **A weapon found is not put in hand.** Picking one up, or finding one in loot or on an altar,
  adds it to what you carry and leaves the weapon you hold where it is; you switch to it
  yourself. A gun swapped in mid-fight, maybe empty or the wrong one for the range, was a
  surprise the player hadn't chosen. Bots switch to a weapon they get, as a person would.
- **Two weapons, one pair of hands** (`offer.go`). Where a find rolls a weapon and the finder
  lacks two or more of the kinds it could give, two different ones are shown at the same levels
  and the finder takes one with 1, 2 or a click. The other is lost. At first it was left on the
  ground for the team, which made every weapon find two weapons: the choice cost nothing and the
  map got richer. Now taking the rifle is giving up the shotgun. Nobody waits on it: after 5 s
  (`offerTime`) the first is taken, and a hit does not call it off. The team reads one line, that
  a choice was found; what was taken is said to the finder alone. One kind to be had is handed
  over, as is a second find while a choice waits. Bots take the later kind and now and then let
  the clock run out, so the playtests meet both.
- **Searching deeper** (`deeper.go`). A search done and paid, the searcher has 4 s
  (`deeperWindow`) to press E there again: the same search once more, heard 15 tiles round every
  second (`deeperLoud`, a shotgun's shot), waking guards and turning wanderers. A hit ends it. It
  began as "push your luck", with better luck and its odds on the prompt; the owner found the
  double loot too easy, and odds in percent read as a slot machine. Now it is what a desperate
  person does: no luck added, nothing better than a rare, and seven times in ten there is nothing
  left (`SECOND_LOOT` `sometimes`, the default; the host may choose `always` or `off`). The
  prompt says only that it will be heard. Coming up empty is told to the searcher alone. A
  shrine's altar can't be searched deeper. Once a site, until it is filled again. Bots do it one
  time in three when nothing awake is within 18 tiles.

### Ruined houses

Houses come in kinds, each its own shape and build, so the countryside reads as more than
one box repeated (`internal/game/ruins.go`, walls in `web/src/scene/terrain.ts`):

- **Cottage:** one room, one doorway; clapboard, brick, fieldstone or timber.
- **Two rooms:** split by an inner wall with a gap, a concrete floor; mostly brick.
- **L-shaped:** a corner missing, a concrete floor, sometimes a back door.
- **Barn:** big, timber, a wide door at each end so the dead can pour straight through, and
  the loft's rubble on the floor.
- **Shed:** small, timber or cinder block.
- **Collapsed:** walls fallen in at several places and rubble inside; old stone or brick.
- **Terrace:** three houses in a row under one roof long gone, party walls between, a front
  door each on one long side; brick mostly, a concrete floor.
- **Burnt shell:** a house the fire took. Only stubs of wall stand by the corners, blackened, and
  the rubble is inside. It gives no cover, which is what you see from the road.

Each is searched from its middle, which is always open floor. Outposts have their own concrete
walls topped with sandbags, and the gas station's shop is painted block.

There are about 178 houses on a map (125 at 480 by 300, 85 at 400 by 250, 47 at 352 by 220).
About 240 are tried at random across it, a fifth of those in the far ring let go, and four
**hamlets** stand along the roads. A hamlet is four to eight
houses (cottages, terraces, burnt shells) facing the road from both sides, each with its
door to the street. The first is built round a crossroads, a short street crossing the road.
They are 56 to 156 tiles from the generator and 66 apart, one to a road but the fourth, which
shares the east or the west road (the long ones) with another, so a road is always left for the
checkpoint, which keeps 45 tiles from a hamlet's middle (`internal/game/landmarks.go`). A
hamlet is a run of easy searches along one road, close together, so a team can strip it
in one break. It is also a place where the dead come down the street at you from both ends.

The map is 640 by 400 tiles. It was 352 by 220, then 400 by 250 to hold the hamlets and the
new places without crowding them, then 480 by 300 so there was more wasteland to cross and
search, and then grew by a third each way to make ground for far-out locations: places that
stand on their own out past the far ring, which are what reward the long walk there. The
ordinary sites stay as they were and are not what the walk is for.

So the last growth kept what is measured from the generator where it was: the tier rings
(middle from 94 tiles, far from 161), the hamlets' band, the outposts' nearest and the
landmarks placed by the rings, so the near and middle rings play as before and the new ground
is far ring. What is scattered at random grew with the area, but a fifth of what lands in the
far ring is let go (`thinFar`, `world.go`), so the ground within the far ring is about as full
as at 480 by 300 and the far ring about four fifths as full, room left for the far-out places:
the scattered houses (240 tried, from 144), 88 cars and 64 crates (from 55 and 40) and the
wanderers (72 at the start and six more each wave, up to 450, from 48, 4 and 300). What is
counted grew a little under the ground past the middle ring: about six APCs (from four), five
battle tanks on the roads and three in the fields (from three and two), three or four
helicopters (from two or three) and one to three windmills (from one or two). The one-off places stay one each: one gas station, plane, church, checkpoint,
cemetery, quarantine camp and shrine where the map has them (the place deck, below), since each
is a known objective and a second would only make it less of one. The outposts grew to six with the map, then were capped at four a map:
the first four that fit, in the order the generator tries them and with the spacing it keeps
between them, and no more are tried, so the ground a fifth or sixth would have cleared keeps
its houses and its wilds.

The waves still come in on a box the size of the old map, 480 by 300 round the generator
(`frontW`, `frontH` in `fronts.go`), not at the map's edge, so a wave walks as far as it did
(about 242 tiles from where it comes in, on average) and presses as hard; from the edge it
would be about 340, a third longer. The rim outside the box is the wanderers' and the far-out
places'. A group due to come in where a survivor could watch it appear (within 26 tiles, a
wanderer's distance) comes in further out along its bearing instead, so nobody out at the rim
sees the dead pop out of the ground.

### Wrecks

Wrecks on the roads come in kinds, so you know what to expect at a glance:

| wreck | where | what it gives |
|---|---|---|
| car | everywhere | anything, a little |
| pickup truck | everywhere | leans to tools and gear |
| school bus | nearer town | slow to search, two finds, often a nest inside |
| ambulance | anywhere | gear, and patches up the searcher |
| police cruiser | mid and far | leans to weapons |
| army truck | far out | weapons, better luck, always guarded |
| motorbike | nearer town | a one-second look in the panniers |
| camper van | anywhere | better luck, but a quarter of them have something living inside |
| fire engine | anywhere, more further out | leans to gear, always a medkit |
| armoured van | mid and far | slow to crack, pays in gold, always guarded |

"Leans to" means 60% of the finds come from the favoured kind. The kinds get tougher and
richer further out: the near roads are mostly cars and pickups, and the far roads hold most of
the army trucks.

Each kind is drawn as the vehicle it is (`web/src/scene/loot.ts`), so the table can be read off
the road: the cruiser's light bar, the ambulance's red band and crosses, the bus's yellow, the
army truck's tilt, the fire engine's ladder and lockers. A searched wreck stands with its doors,
bonnet and boot open and its contents on the ground, darker, and with no glint over it.

A survivor walks round a wreck, not through it, so none is placed where it would close a way:
a car across a one-tile track or a gap between rocks would leave the other side reachable only
the long way round, or not at all. Map generation tries the spot again elsewhere.

The army came this far and no further (`internal/game/scenery.go`). Out past the middle ring
lie its wrecks, and on the farmland its old stone windmills still stand, so the far country
has landmarks of its own to read:

| site | where | what it gives |
|---|---|---|
| wrecked APC | on the far roads, about six a map; on half the maps one of the checkpoint's trucks | weapons, better luck, always guarded |
| battle tank | on the far roads and out in the fields, about eight a map | nothing: scenery |
| crashed helicopter | open country well off the roads, three or four a map | gear and a medkit, better luck, always guarded; slower than an army truck, quicker than the plane |
| windmill | open ground near a hamlet's houses where it can, one to three a map, well clear of the base | nothing: scenery |

They are laid after every other site, from a generator of their own, so the rest of a map
comes out as it was. Each is on open ground a survivor can reach, off the helipad, at least
seven tiles from any other site, eighteen from a landmark and forty from another of its kind,
and never closes a way. All four are solid to survivors like a wreck; creeps climb over them as
they climb over any wreck, the windmill's tower too, so none can hold a creep up. The tank and
the windmill are never searched, guarded, restocked or picked, and bots leave them alone.

### The expanse

The map's rim past the far ring has places of its own that pay for the walk there
(`internal/game/expanse.go`). Their ground is cut where the tiles are made, after the
landmarks and from a generator of its own, so it changes the rest of the map round it; their
sites are laid after every other site, from another. Each searched one finds good or better
whatever its guard (`SiteDef.Least`), since they are lightly guarded and the walk is the price:

| site | where | what it gives |
|---|---|---|
| barn | a farmstead in open country off the roads, one a map and two on a third of them; its silo behind it, a tractor in its yard or field, a windmill by its fields | 2 s: gear first and a medkit; unguarded or lightly |
| hunter's cabin | two a map, each in a clearing cut deep in a big wood, a path trodden out of it | 2 s: a rifle if the searcher has none, else weapons; lightly guarded |
| freight wagon | four to six behind the derailed locomotive on the railway, far out, away from its crossings | 2.5 s each, now and then a nest inside; mostly light guards, one wagon heavier |
| locomotive, silo, tractor, lookout tower, excavator, pylon, substation | the train's head; the farm's; two or three more tractors alone in the fields; two lookouts at the woods' edges; the excavator on the quarry's floor; the power line and its substation | nothing: scenery |

The **railway** runs edge to edge along one side of the map, outside the middle ring all along,
round the landmarks and as few lakes, woods and hamlets as it can. It is not a tile kind of its
own: its bed is floor tiles three wide, walked by survivors and creeps alike and built on by
nothing, a lake it crosses filled in to a bank, the woods cleared back four tiles for its poles,
and the roads over it left as roads (the welcome names its crossings). The host sends the line,
its torn stretch and its crossings; the page dresses it. The **quarry** is an oval pit of sand
about 14 by 10 tiles, ringed by lone rocks that stop a survivor and read as boulders, with one
or two ramps in. The **power line** strings pylons about every sixteen tiles across the map
from edge to edge, bending past its substation far out and keeping eighty tiles from the
generator; a pylon goes where the ground takes one, so a lake or a wood leaves a gap in the
wires, and one in six stands snapped. Nothing scattered at random lands in a farm's yard, the
quarry, a clearing or within six tiles of the line.

The train's wagons stand closer than wrecks ever do, so a tile of the wreck grid holds two
solid sites (`wreckSlots`, and the page's `Wrecks` likewise) and no third is laid where it
would need one.

#### The military base

One a map, past the far ring wherever the map has room for a 31 by 25 compound there, nearer
(but never inside the expanse's edge) where it has not (`internal/game/base.go`). It is laid
from a tile plan as the cemetery and the camp are, its gate towards the middle: a chain-link
fence (wall tiles) with a stretch on one side torn down to walk through, a guard hut and a
snapped barrier at the gate, the armoury (a concrete blockhouse 7 by 5, walls a tile thick, its
doorway in the middle of a long side) searched from inside, a hangar 8 by 6 and two
watchtowers, all solid; sandbag runs covering the gate and the armoury's door, a 6 by 6
helipad of concrete walked over (a radio evac's pad), and two or three of the army's carriers and tanks parked in
the yard as ordinary sites (the first a tank; each where it shuts no way).

It pays the best of any place on the map, because it is the furthest and the hardest: 7 s in
the armoury gives a **jackpot** (the launcher, or a pile of gold with a share for everyone),
something **rare or better** besides, a crate of rounds (two levels on the gun in hand, or a
good find if it can take no more) and a medkit, the army's weapons first. An outpost's lair
gives three finds, the first rare. It is held the hardest too: a garrison six over an outpost's
(18 at the start on normal, scaled by difficulty and a fifth of the wave like any guard), the
**goliath** asleep in the yard before the sandbags that cover the armoury's door (its three-tile
room is too small for him), a **mauler** at the door itself, brutes inside the gate
and before the hangar (a mauler there too from wave 12), the rest about the yard. A prepared
team (turrets have no reach out there; guns levelled, medkits, someone to revive) clears it;
one survivor alone at wave 3 does not.

#### The radio station

One a map, far out and at least 90 tiles from the base, in a round clearing off the roads: a
red-and-white lattice mast on its guys and, 4.5 to 7 tiles off, its bunker, the blast door
towards the mast and the camera (`internal/game/radio.go`). The railway's train and the power
line keep clear of it and of the base while they can.

The **bunker** (5 s, two guards) is searched like a lair: something rare or better, gear first,
with good odds of better, and a crate of rounds (a level on the gun in hand).

The **mast** is a switch, thrown in 2.5 s as the church's bell is rung, and it trades a crate
for a fight. Thrown, the radio still reaches the army: a Huey brings a crate down on the
base's helipad 30 s later (beside the mast, on a map without a base), its door gunner holding
fire on the garrison and working only over survivors; the crate is a supply drop's (full
medkits for everyone, a rare find for the opener) with 60% of its gold. But the dead hear it too: a pack of 8 plus 1.5 a wave
(times difficulty's count, at most 48) comes in out of sight in three groups 30 to 42 tiles off
and walks to the mast, and every wanderer within 60 tiles comes with it. They come for 45 s and
then stay where they stand as wanderers; the set cools 6 minutes before the switch can be
thrown again (refused with a toast till then; the mast's beacons burn while it cools). Outside
a radio evac the bots never throw it. With the radio open the switch calls the evac instead (see
"The radio evac"). So the switch is worth throwing by a team that holds the mast or has already
cleared the base: the drop lands where the garrison was, and the pack comes to where they are
not.

Coming near the mast also unlocks carpet bombing (see "Ultimates and abilities").

### The place deck

No map has every place. Each map is dealt a hand from a deck when it is made (`deck.go`, from
the map's seed and a generator of its own), and a card not drawn leaves nothing behind: no
ground cut, no site, no guards, no pumps or engines. The big cards are the gas station, the
crashed plane, the cemetery, the quarantine camp, the scrapyard, the fairground and the sawmill,
and a map draws five of the seven; the
small cards are the boathouse, the survivors' camp and the water tower with its pump hut, and a
map draws two of the three. The church, the shrine, the checkpoint, the military base, the
outposts and the expanse are on every map, as before.

The reason is that a team that has played a few maps knows the route: station for the gun,
plane for the manual, cemetery for the rare, camp to heal. With one big place missing the
opening has to be read off the map each game, and a missing station or plane is felt and talked
about without any one map being much poorer: five big places is still a full map. Each big
card is laid from a generator of its own, so drawing or not drawing one does not move the
others; the church, the shrines and the checkpoint come out of the map's own generator as they
did. A card is cheap to add: a kind, a generator, its parts in `bigParts`, one line in the deck.

The gas station's sure weapon stays the station's and does not move to the deck. A Hard game
lost at wave 5 on a map without the station (seed 31765645347342) was checked with the station
put back in, with and without its sure weapon: both lasted to wave 7 alike, because the bots
never search a station that early (its guard is 4). The loss is the map's, not the gun's.

### Yards: the scrapyard, the fairground and the sawmill

Three big cards are yards (`internal/game/bigsites.go`): a rectangle in the middle ring or
further out, on open grass off the roads, with its parts laid from a fixed plan and its gate
turned to face the map's middle. The page fences the rest of it; the fence is a look and stops
nothing. Each yard has one small rule, and each rule is a thing the team does on purpose:

| yard | parts | its rule |
|---|---|---|
| scrapyard, 13 x 11 | a crane holding a car hulk 3 tiles out, three or four car stacks (quick, gear first), the yard office (good or better, guarded), its door towards the crane and the yard's middle | a shot or a blast that reaches the hulk drops it, once a game: it crushes the dead within 1.6 tiles (1500, all but the heaviest), hurts a survivor there (80), and the crash wakes the guards and draws the wanderers within 30 tiles |
| fairground, 14 x 10, its gate east or west so the Ferris wheel shows its face; a west gate mirrors the plan, so the wheel stands at the north side behind the rest | a Ferris wheel and a carousel (scenery), three or four booths (quick, lightly guarded), the generator | the generator is a switch, thrown as the radio mast's is; lit, the booths find a step better (up to rare), switching it on wakes every sleeper at the fair, and while it runs the midway draws the wanderers within 40 tiles every 20 s; it can be switched off and never runs out |
| sawmill, 13 x 9 | the mill shed (good or better, guarded), the tool shed (quick), the log pile, with wood behind the yard where the map has it | a shot or a blast that reaches the chocked pile lets the logs go, once a game: they roll 8 tiles from its front along its yaw, 1.6 wide, and deal 900 to the dead in the lane and 60 to a survivor in it; the sheds give tools and gear and never a weapon |

The reasons: the scrapyard and the sawmill are traps the team springs, a reason to fight at a
place rather than just loot it, and the crash or the noise is the price. The hulk's drop and the
logs' run are instant in the sim, so the netcode has nothing new to carry: the page learns of
them from the searched bit and a blast. The lane points through the gate, the way the dead come
at whoever searches the sheds. The fair is a bargain: better finds for a louder yard. Lighting
it wakes the whole fair at once, so a team that switches it on before it has cleared the booths
fights them all together. The crane and the spent pile stay solid; the dropped hulk is not,
and nothing stops a shot. A yard keeps out from under the power line's wires, and the page
stands none of its stumps, stones or bushes in a yard. A bot springs a trap when two or more of the dead stand in it,
and throws the generator before it searches a dark fair's booth. Every second bot counts a
yard's parts two and a half times nearer when it picks where to search: without that the bots
never got past the houses to the yards.

### Small places

Three small places come from the deck's small cards (`internal/game/smallsites.go`). They are
laid after every other site, from a generator of their own: each on its tile's middle, solid to
survivors as a box, off the helipad, at least two tiles clear of every other site, never closing
a way. They are cheap stops between the big places, so each gives a little and few are guarded:

| site | where | what it gives |
|---|---|---|
| boathouse | on the shore of a big lake in the middle ring or further out, its front and jetty facing the water; one or two a map, each on a different lake | 2 s: gear first, a little better luck; unguarded or lightly |
| survivors' camp | open country off the roads in the middle ring or further out, a clear ring of grass about six tiles round it; one or two a map, sixty tiles apart | 3 s: good or better, gear first, and a crate of rounds (a level on the gun in hand); guarded as its ring's sites are, a third of them one step more |
| water tower | by a farmstead's barn or a house out of town, off the roads and the railway; one or two a map | nothing: scenery |
| pump hut | one or two tiles from its water tower's legs | 1.5 s: anything, a little; unguarded |

The survivors' camp is the last stand of the living: their tent, their crate of rounds, the
dead that got in. It is the middle ring's own small crate of rounds, so a team that drew no
station still has a reason to go out early. The boathouse rewards the lakes, which were only in
the way before. The water tower marks a farm or a house from afar, and its pump hut is the
quickest search on the map off the roads.

### Shrines

One shrine on every map, out by its edge (its middle within 34 tiles of the edge and 10 tiles
or more past the middle ring, which leaves any side of the map): a walled
court of broken stone with pillars down its length, gate posts at its mouth facing the base, and
an altar at the far end with a blade standing in it. It is a lair with a champion, a brute and
smaller guards, and the dead rise from the court when someone walks in and again at the altar,
as at the gas station. The champion is a mauler from the first wave and a goliath from wave 20:
the owner asked for it, as the map's only legendary should be guarded by more than a brute
early and by a boss late. A shrine nobody has taken does not keep its mauler: when a wave from
the 20th starts, a champion mauler still asleep at its post becomes a goliath at full health,
on every difficulty; one in a fight or dead is left, and the next refill brings a goliath. The
goliath is a guard like the base's: it sleeps, wakes and leashes as guards do, and pays a
goliath's bounty and counts as a boss killed. The
altar always gives a legendary, which is the point: a shrine is a known, hard objective for a
team that wants melee, and the only place a blade is found. There were two, nearer in; one at
the edge makes the map's only legendary a longer walk and a single prize the team decides who
takes. Ten waves after its altar is taken the shrine is whole again, blade, guards and both
risings, at the start of that wave and without a line in the news; it is kept out of the
every-fifth-wave restock, whose third of a chance made the second blade luck rather than a
plan. On brutal, where loot comes once, it does not come back at all. A long wait, so a blade for everyone is a long game's reward, not a habit. Pillars are walls
to creeps and shots, so the court is a place to fight in, not just to cross.

**In a team the altar takes two** (the owner, 2026-12-21). With two or more survivors connected it
opens only while two living ones kneel at it together for the whole search. The search starts
over when a hit, a fall, leaving or getting up leaves fewer than two; a third may kneel too. One
alone waits, and is told once per try: "I'm too weak alone... I need another hand". The guards and
ambushes are at about two players' strength: the champion has twice the health, every other guard
has a second like it, and an ambush brings twice the creeps. With one survivor connected the
shrine is as a lone survivor always had it. A downed teammate counts as connected (revive them);
a disconnected one does not.

Defaults, not confirmed by the owner:

- One blade per altar, to the one who knelt first.
- No scaling past two, for three or four survivors.
- The guards change between lone and team strength only while all of them are asleep and unhurt
  and nobody has entered the court. A fight begun is finished against the guards it began with,
  so leaving or joining in it neither heals nor shrinks them; they stay so until the refill, and
  any still alive then stay as they are. An ambush goes by who is connected when it springs.

A known gap, left on purpose: a survivor can disconnect before the fight and rejoin once the
guards are awake at lone strength.

## Noise and aggro

- Gunfire wakes guards nearby and pulls wave creeps in earshot. Rain and storms muffle it.
  Going out loud has a cost.
- Shooting a creep may turn it on you, and a taunt (J) pulls everything nearby for 5 s. Teammates
  can save each other this way. The taunt comes back after 12 s by default; the host may set
  5 to 120 (`TAUNT_COOLDOWN`), the owner's ask: a table that taunts for the fun of it wants
  it often, one that plays it straight wants it rare. Under 5 the pull would be always on.
- Creeps sometimes take against a turret, wall or far-off survivor by themselves, so the waves
  aren't perfectly predictable.

## Controls

- **WASD walks, like Project Zomboid or a twin-stick game.** The camera-free click-to-move of
  an RTS felt remote for a survival game: kiting a crowd by right-clicking behind you is
  clumsy. WASD goes the way the view faces, whatever the camera's yaw, so W is always up the
  screen. The client sends the direction several times a second while a key is held, and the
  host walks it straight with no pathfinding; a steer the host stops hearing about lapses
  after 0.4 s, so a lost key-up can't send a survivor off the map.
- **Aiming stays automatic.** The hero shoots the nearest creep in range while walking. This is
  co-op tower defense with thousands of creeps, not an aim game; your hands are for walking,
  abilities and building. A walk by path (N twice back to the generator, E twice to a loot
  site, the minimap) shoots on the way just as WASD does and never stops for a creep: it used
  to walk with the gun down, so a hero heading home through a crowd took the hits and gave none.
- **Fighting first, building second, as in Overwatch.** The keys under the left hand are for
  the fight: Q the ultimate, Shift, F and V the grenade, dash and airstrike. Dash and airstrike
  cast at the cursor the moment the key goes down: an aim-then-click step was a beat too slow in
  a crowd. The grenade keeps one: Shift shows its range and blast, a left-click throws, Esc
  cancels; playing without it, a throw went wherever the cursor happened to be, and the grenade
  is the ability you place with care. Carpet bombing, the airstrike's level 4, aims the same
  way (see "Ultimates and abilities"). A reticle on the ground marks where a cast at the cursor
  lands, and only while there is one to make: the dash or the airstrike (below level 4) bought,
  a weapon art in hand, or an ultimate aimed at a point (one cast on the survivor does not
  count). With nothing to cast it marks nothing, so it would only be clutter on the field;
  the menu turns it off or resizes it besides. Right-click only focuses fire on a
  creep; it used to cast the signature off a creep, which went off whenever a click missed.
  E is "use": a downed teammate, loot site or supply crate right beside you comes first, so a
  hero out looting searches the wreck at hand whatever is selected. Otherwise it uses what is
  under the cursor, or else the nearest usable thing (a damaged structure, the armory); on a
  creep it focuses fire. R reloads. The taunt is J: a reach, but seldom needed in a split second.
  J held opens the taunt wheel in the middle of the screen, the lines the player has on as
  equal slices, the first at the top; the way the pointer moves from then on lights one, with
  no click, like a slice of pizza, and letting go shouts it. The owner chose the middle: the
  wheel is always in the same place, so a line's direction is learnt once and a flick finds it
  without looking. So the pick is the pointer's move, not where it is: the vector from an
  origin that starts where the pointer was and trails 90 px behind it, so changing one's mind
  to the other side is a short flick, not the whole way back. A pointer against an edge cannot
  move further out, so the origin starts at least 60 px inside the window and a nudge picks
  outward; there is no pointer lock, whose banner and Esc would fight the wheel's. The real
  pointer is hidden while the wheel is open, and a needle in the hub shows the move. The camera
  keeps the survivor in the middle, so the hub is open and they show in it; the full words
  go on a caption plate under the ring. A double tap is the player's favourite line, or a
  random one, at once, on the second press: the taunt is still a pull first, and a pull must not
  wait on a choice. A single tap
  only says so, once a second tap can no longer come, since a tap that taunted would leave a
  held J nothing to add. Only the direction counts, so a flick is enough and the wheel
  can stay small and see-through; a move inside the dead zone and a pointer not yet moved pick
  nothing, and letting go there, Esc or a right click shout nothing. While the wheel
  is open the aim, the hover and a cast stay where the pointer was when it opened, so picking a line does not swing
  the gun; walking, sprinting and the rest go on. The open wheel takes the left and right
  presses made on it, with their releases and clicks, also after it closes; a press begun
  before it stays the page's, so a drag on the minimap ends, but its click does nothing. A new
  press after it closes is a click again at once. While the taunt cools no wheel opens (the owner's word): J
  says in how many seconds it is ready. The HUD's taunt slot
  stays a click for what a double tap shouts.
  The favourite is the owner's decision: one tap keeps the hint, a hold keeps the wheel and two
  taps shout the favourite, which is picked from the lines switched on and is random by
  default. It is this machine's `TAUNT_FAVOURITE` setting. The page gets it in the welcome and
  sends it as a chosen line, so the host never sees the setting and neither the protocol's
  commands nor the rules changed. A favourite that is switched off plays a random line, so
  `TAUNTS` stays the limit.
  Attack-move went away with click-to-move; Stop is a button on the orders card, and hold
  position came off the keys, since the hero standing still already holds.
- **Building is a bar of numbers behind B.** 1–8 pick wall, gate, gun, cannon, frost, tesla,
  sniper, missile, in the order of price, then 9 and 0 the traps (bait pit, catapult pit)
  and [ the amplifier pylon, so the build keys never clash with the fight keys,
  and the letters they used to take (I, L, X) are free. Walls and gates stay picked after each
  one, because they go down in lines; a turret is one decision, so it places once and Shift
  keeps it.
- **The camera follows while you walk.** The arrows and a drag on the minimap look away, even
  while a walking key is held or the camera is locked, and the view stays there until the hero
  is moved again: a fresh WASD press (not one already held) or a Space tap brings it back. A
  held key that pulled the view back every frame made the map impossible to scan on the move.
  Panning at the screen edge is gone: the owner would rather look around with the arrow keys,
  which leave the pointer free for aiming and the HUD. The minimap's
  right-click still walks you there by path.
- **A double-click on the map walks there.** On the minimap and on the big map alike (one
  canvas, drawn whole and north up, so a pixel is a tile by the canvas's box alone), and a
  double tap on a touch screen. The single click keeps looking: a double-click's first press
  pans the view there as a click always did, and the second sends the walk and puts the view
  back on the hero, since the pan was the gesture's side effect and not a wish to watch the
  destination. Nothing waits to tell a click from a double-click, so the single click is as quick
  as it was; a ping (Alt or ping mode) breaks a double under way, so two pings never walk. The
  right-click walks by the same rule. The host decides (World.WalkTo, the move command with A 1):
  the spot itself if a survivor can stand there, else the middle of the nearest tile the paths
  go over within 2 tiles (MapSnap), since a click on a map a few pixels a tile is never exact
  and a click on a shore means the shore; nothing within 2 tiles (the middle of a lake or a
  wood) or no stretch of open ground joining it to the hero (an island) and it is refused with
  a toast, the order in hand kept. Reachability is the terrain's alone, its 4-connected stretches
  labelled once a map: exact for water, trees and rock, cheap enough to ask at the path
  command's rate, where an A* search to a spot nothing reaches floods half the map; walls and
  wrecks the walk goes round, or as near as it can, as any walk does. A long way round can
  outrun one search (maxExpand), so a map walk is planned on from where its path ran out for
  as long as each leg brings the hero a tile nearer. The page runs the same rule
  (web/src/mapwalk.ts) to mark the spot or say no at once, and the host has the last word.
  Never-seen ground is no different: the terrain is the page's from the welcome, and the
  refusal says no more than the map already shows. Before wave 1 the walk stops at the fence,
  as any walk ordered does.
- **Keys go by position where position is the point, by label where the letter is.** WASD
  and the number row are read by where the key is (the key's code), on any layout: walking is
  a shape under the left hand, AZERTY's ZQSD, and the HUD prints digits on the slots and the
  build bar, which AZERTY types only shifted (unshifted it is &é"'(-è_çà). The other hotkeys
  are read by the letter the key types, so a mnemonic (R reload, B build, Y ready) survives
  QWERTZ and Dvorak. A letter the layout puts on a walking key (AZERTY's Q and Z, Dvorak's E)
  or on no key at all ([ on AZERTY and QWERTZ, everything on a Cyrillic layout) keeps its US
  position instead, where nothing else of the game's lives: reading those by label, AZERTY's
  ultimate walked left and its ping walked up. Every key the HUD prints (slots, F1, first steps,
  cards, tooltips) is what the player presses on their layout, from the browser's layout map
  where it has one (Chromium) and else learnt from the presses, so the key shown is the key
  that works. `web/src/keys.ts` holds the rule; chat and every typed field type what the layout
  types.
- **Numbers are the inventory.** 1 is the medkit, the thing reached for in a hurry (the flare,
  the other consumable, is on K, beside it on the HUD); 2–7 the
  weapons in the order they are bought, 8 the katana, 9 the greatsword, 0 the crowbar. A weapon run dry reloads in
  the background, so switching to a loaded one is the fast way out of an empty magazine and
  carrying two guns pays.
- **Medkits are a decision, not a regen stat.** One heals 40% over 3 s (a nurse's 50%), and a hit cuts it
  short, so you heal after you get clear, not in the crowd. You carry up to three (a nurse four), start with
  one, buy them for 60 gold or find them in ambulances and fire engines. The old regen gear row is Vitamins.
- **Night vision goggles are the way out of the dark, at a price.** 3000 gold, more than the
  rocket launcher, for daytime sight (12, the rifle's scope doubles it) at night, worn instead
  of brutal's flashlight, so all round, not just ahead. Sold only on hard and brutal, where
  there is a night. Bought once and kept through being downed, like the gear. At night they show on
  the survivor, green lenses over the eyes, so the team knows whose eyes to trust in the dark,
  and their sight is everyone's, as any survivor's is.
- **The generator heals, slowly.** Standing right by it (within a step and a half of its
  sides) gives back 2 HP a second, mid-wave too: a place to catch your breath, not to stand
  in a fight.
- **The taunt is rude.** The survivor turns to the camera, flips the horde off and shouts at
  it ("Fuck you!", "I like turtles!", "What is your name?", a sung "'Cause I'm a creep, I'm a
  weirdo...", "Star Warz is overrated!", "Brother, eww!", "Stop right there, criminal
  scum!", "I declare bankruptcy!", "Put that cookie down!", "It's Britney, bitch!", "Merry
  Christmas, you filthy animal!", "English, motherfucker, do you speak it?", "Back to the
  lobby, Bobby!" or "Loot or shoot, that is the question."). It's the
  funniest thing in the
  game to do to a brute, and it reads at a glance. The gesture is short, its biggest beat first
  (the weapon hoisted by 0.4 s), and nothing holds the survivor for it: moving off or doing
  anything else fades it out in a quarter second. The shout goes on.
- **The browser stays out of the game.** A Ctrl+S meant for a slip of the hand, a print dialog,
  find bar, page zoom, reload, DevTools or a mouse's back button tears you out of a wave. On a
  real game the page cancels the browser's own shortcuts (Ctrl or Cmd with anything but
  clipboard and undo, Alt+arrows, the function keys but F11), its right-click menu and Ctrl+wheel
  zoom, and asks before leaving a game that is still on. Ctrl+W, Ctrl+T and Ctrl+Tab never reach
  a page, so that question is what catches them. td's Firefox profile has DevTools turned off,
  since Firefox opens them before the page hears the key. The demo, the lab and `#dev` leave the
  browser alone.

## Weapons

Weapons are balanced by measurement, on the bench in `internal/game/weapon_balance_test.go`
(the turrets' half is `balance_test.go`): each weapon fired as the game fires it at creeps on
open ground, at every upgrade level, close (1.5 tiles), mid (8) and far (15), against every
creep kind and the armoured affix, with its uptime, the share of its fire that lands, the gold in
it and the wave a solo game has earned that by; then fully bought against late waves at the
range it is for. `./build.sh go test ./internal/game -run TestWeaponTable -v -args -balance`
prints it. Tests beside it hold each weapon to its role, so a number tuned later can't quietly
take one's place.

- **Each weapon a way of fighting.** Shotgun: brutal up close and weak far out. Rifle: precise,
  long, the one-target killer at range. SMG: instant, cheap crowd fire with frequent reloads.
  Minigun: the heaviest stream, slow to start. Rocket launcher: the biggest splash, slow and
  dangerous to its shooter. Pistol: the sidearm, carried by its upgrades and a second one.
  Crowbar: a melee panic option that holds up.
- **Shotgun falloff.** A pellet keeps its damage out to 3 tiles, then loses it evenly to 35% at
  the end of its range (shotFall). Its spread already thinned it with distance, but a pellet
  that landed at 9 tiles still hit as hard as at 1, so a maxed shotgun at mid range did as much
  as a maxed SMG. It now does about a third of the rifle's there, and over twice the rifle's up
  close. Dragon's breath burns as hot at the end of its reach, and its shove at range is a third
  of what it was: the old shove pushed creeps out past the gun's range faster than they came
  back, so the ultimate slowed the kill it was meant to speed.
- **The minigun spins up.** From 30% of its rate to full over 2 s of firing, back down over
  1.5 s of not firing, a reload included (spinIdle, spinUp, spinDown); Overdrive spins it at
  once. Without it the minigun was a better SMG at every moment; now an SMG outshoots it for
  the first two seconds (416 a second against 284, both maxed), and it leads by half again once
  spun.
- **Rockets burn their shooter.** A rocket bursting within its blast of the survivor who fired
  it hits them for 15 at its heart, half at its edge, whatever its upgrades (rocketSelf): about
  seven in a row at a creep in your face put down a survivor with no armour. Fire is automatic,
  so the risk is in what you hold, not where you click: the launcher for what is still coming,
  another gun for what has arrived. The cluster rocket goes to a point and spares its shooter.
- **The crowbar hits four.** Four creeps a swing where it was three, 88 a hit at 3.3 swings a
  second fully bought: in reach, it does a pistol and a half, and beats back a wave 25 charge in
  about the time the guns do.
- **A blade's handling is reach.** Handling buys magazine and reload, which a blade has none of,
  so on the crowbar, katana and greatsword it was gold for nothing but evolution's sum. Each
  level now adds 8% of the blade's base reach (meleeReachLevel): 40% fully bought, the crowbar
  1.9 to 2.7, the greatsword 2.8 to 3.9. Not more, so a swing stays a swing and not a spear.
- **Guns evolve too.** Once a gun was fully bought there was nothing left to spend on it, and the
  blades had a late choice the guns lacked. Each gun now has two evolutions by the blades' rule
  (tracks adding up to 12, at the armory, one branch for good, kept on a dropped or handed gun;
  `gunevo.go`), so it reads at once. Each pair pulls two ways: one branch fixes the gun's
  weakness or shifts its job (Hand Cannon, Slug Gun, Armour Piercing, Anti-Materiel, Hellfire,
  Tank Buster), the other doubles down on what it already does (Sixth Bullet, Street Sweeper,
  Frenzy, Battle Rifle, Suppressor, Napalm). The price is 1500 and twice the gun's price, so a
  dear gun's evolution is dear, and the legendaries' rose to 5000 (the crowbar's to 3000) so a
  found blade's evolution isn't the cheapest thing in the late game. The numbers were set on the
  bench (`docs/weapons.md`, Evolutions), where the brief's moved:
  - the Slug Gun carries 55% of the load, not 70%: at 70% it did 666 a second at every range,
    nearly twice the maxed rifle at the rifle's own range;
  - the Street Sweeper fires 60% faster with pellets 20% lighter, not 80% and 15%: it cleared
    the heavy mix in 7.3 s, twice as fast as the Slug, the fastest of any weapon;
  - the Tank Buster's blow is 1.8 times, not 2.2: at 2.2 it out-hit the rifle on a goliath at
    range from a launcher;
  - the Hand Cannon's special track adds 6% damage a level in place of pierce, since its round is
    one creep; it is still the slowest of the twelve at a crowd (about twice the Sixth Bullet's
    time on the army), which is the branch's price for 570 a second on one target;
  - Napalm's burning ground is a tenth of the rocket's damage a second, and a Hellfire flare-up
    lights only its neighbours, who don't flare in turn, at most three a tick, so a burning
    crowd spreads its fire without clearing the map.
- **An evolved rifle sees heat, and its carrier shoots what it sees.** The rifle is the long
  gun, and its reach was wasted on what the team can't see. Either evolution in the hands of a
  living survivor not aboard the Huey shows every creep hidden from the team within the rifle's
  reach that tick as a flat red silhouette, to everyone. In hand and not owned, so carrying it
  is a choice that costs the other guns; out to its reach, so it is the rifle's sight and not a
  map hack. It began as a sight only, the page's alone, but a scope you can't shoot through
  was the owner's complaint, so now (the owner's decision) the carrier shoots what the scope
  shows and the rest have to light it up themselves: on the host a creep out of the team's
  sight is a target for a survivor whose own evolved rifle reaches it (`discover.go`
  `thermal`, `scoped`, `hiddenTo`), for their auto-aim, their attack orders and their bullets,
  and for no one else's; a second carrier gets only what their own scope reaches. Carrier only,
  so the scope is the sniper's and the team still needs its lights at night. The line of fire
  is the usual one (`clearShot`, a bullet stopped where `blocksShot` says): a silhouette behind
  a tree is not a shot, and an attack order walks round it as for a creep in sight. The page
  keeps the same rule (`state.ts` `hideUnseen`, `scoped`): its own survivor, carrying, may
  click, hover and order an attack on the silhouettes within their scope, which the page then
  indexes like seen creeps, and a target dropped from the scope is dropped as one walking into
  the dark. The silhouettes stay off the minimap and unheard, and are drawn without the fog of war,
  as one flat red, so they can't be taken for a creep in sight. Turrets keep their own eyes.
  Nothing is added to the protocol: every frame already carries every creep and every
  survivor's gun in hand and evolutions.
- **Each evolution looks and sounds like what it became**, without new models or sounds: a
  tint or a small part on the gun (`evoDress`), a round of its own (the protocol's evolution
  tracer kinds), and the bank's sounds retuned and layered: the heavy ones lower and louder,
  Armour Piercing sharper, the Suppressor duller, the Tank Buster's burst tighter, the Hellfire
  flare-up napalm's catch, quicker. The Anti-Materiel rifle is the sniper tower's AWM, which
  had stood for a fully bought rifle; a fully bought rifle that isn't Anti-Materiel is a rifle.

The numbers that moved, and why:

| | before | after | why |
|---|---|---|---|
| pistol | 14 damage, +22% a level | 15, +30% a level | the free gun is upgraded first and longest; a maxed pair now matches a maxed SMG |
| SMG | 8 at 11/s, magazine 40 | 11 at 12/s, magazine 50 | armour took most of an 8-damage round; maxed, it trailed a maxed pair of pistols |
| rifle | 60 at 1.4/s | 80 at 1.5/s | it was out-killed on one big creep by the minigun and the rocket at its own range |
| rocket | 140 | 120 | it was the best at crowds and at single targets; it keeps the crowds |
| crowbar | 34 at 1.8/s, 3 a swing | 42 at 2/s, 4 a swing (since 32 at 1.7/s, see the difficulty shift) | maxed, it was half a pistol pair's damage in reach and let a whole charge in |

Sustained damage a second on one walker (close, mid, far), and on an armoured brute and an
abomination at mid (the crowbar in reach), at level 0 and fully bought; gold is what is in it:

| | gold | before 0 | after 0 | before 5 | after 5 | before 5 brute+A / boss | after 5 brute+A / boss |
|---|---|---|---|---|---|---|---|
| pistol | 0 / 3464 | 36 36 0 | 38 38 0 | 140 140 0 | 178 178 0 | 106 / 97 | 145 / 135 |
| shotgun | 250 / 7330 | 100 27 0 | 100 15 0 | 952 259 0 | 952 139 0 | 317 / 414 | 120 / 130 |
| SMG | 400 / 9648 | 64 56 0 | 102 91 0 | 274 245 0 | 410 367 0 | 160 / 127 | 286 / 251 |
| rifle | 650 / 13514 | 63 63 63 | 88 88 88 | 277 277 277 | 378 378 378 | 262 / 257 | 362 / 358 |
| minigun | 1400 / 25100 | 135 86 45 | 135 86 45 | 642 425 235 | 593 393 216 | 408 / 341 | 377 / 315 |
| rocket | 2000 / 34360 | 85 86 80 | 73 74 69 | 369 358 345 | 317 307 296 | 349 / 347 | 298 / 296 |
| crowbar | 0 / 3464 | 63 | 86 | 214 | 291 | 193 / 187 | 268 / 261 |

Wave 25, every weapon fully bought (the pistol a pair) at its own range: seconds to clear the
army (10 walkers, 4 runners, 10 swarmers, 4 hounds, 2 brutes, a mauler) and the heavy mix (3
brutes, 6 walkers), to kill one goliath, and to beat back the army charging in from 16 tiles:

| | range | army before | after | heavy before | after | goliath before | after | charge before | after |
|---|---|---|---|---|---|---|---|---|---|
| pistols | 6 | 31.2 | 23.5 | 24.2 | 18.4 | 180 | 129 | 20.0 | 15.2 |
| shotgun | 3 | 13.8 | 16.1 | 8.3 | 9.2 | 54 | 54 | 14.3 | 15.2 |
| SMG | 6 | 36.5 | 21.8 | 27.0 | 16.4 | 270 | 137 | 24.1 | 15.1 |
| rifle | 16 | 26.9 | 18.4 | 22.1 | 15.9 | 134 | 96 | 16.5 | 11.9 |
| minigun | 8 | 14.6 | 16.0 | 11.3 | 12.5 | 101 | 109 | 10.7 | 9.7 |
| rocket | 11 | 12.2 | 15.0 | 9.2 | 10.8 | 97 | 114 | 11.1 | 13.4 |
| crowbar | 1.5 | - | - | - | - | 184 | 132 | 36.3 | 23.2 |

The worst of them took 3 times as long as the best to clear the army and the heavy mix; now it
is 1.6 and 2 times, and the tests hold it under 2.5. On wave 30 it is 1.6 and 1.8. Each is still
best at something: the rocket at a loose pack (2 s), the shotgun at heavies and bosses up close,
the rifle at one big creep at range, the minigun at a long fight, the SMG and the pistols at
their price, and the crowbar is free. The rocket's charge costs its shooter about 140 health.

Cost: the upgrade prices are unchanged (UpgradeCost, a quarter of the weapon's price plus 60,
times 1.55 a level). A solo game has earned a maxed pistol or crowbar by wave 7, a shotgun by 10,
an SMG by 11, a rifle by 13, a minigun by 16 and a launcher by 18, of about 115000 by wave 25, so
late every weapon is affordable and the band above is what decides; damage per gold falls from
the cheap guns to the dear ones (13 a second per 100 gold for a maxed shotgun up close, under 1
for the launcher on one target), which is the price of range, splash and sustain.

### Legendary blades

Melee was a panic option: the crowbar holds up, but nobody chooses it. The legendaries make
melee a way to play, and give the far sites something only they hold (`internal/game/legend.go`).

- **Found, never sold.** The katana and the greatsword are not in the armory's list until
  carried. Only the shrine (below) has them, and always does: one known place to go for a
  blade, not a roll at the station or the plane. Gold can buy everything else; these are the reason to walk to the
  edge of the map. A survivor who carries both, a pair of katanas and a tempered greatsword gets
  whetstones (levels on the blade in hand) from an altar instead, so a shrine is never wasted.
- **Better than the crowbar level for level, and each its own rule.** The bench holds both at 1.4
  times a crowbar's damage a second on a brute at levels 0, 2 and max. The katana is fast and
  narrow and builds blood loss, which bursts for 16% of a creep's health (5% of a boss's) plus 30:
  the answer to big creeps, which melee otherwise can't get through before they hit back. The
  greatsword is slow and wide, staggers (three times a hit's stun) and shoves, and every third
  swing in a row is a follow-through that hits 1.6 times as hard and shakes the ground round it:
  the answer to a crowd. A pair of katanas cuts 1.7 times as fast, as dual pistols fire twice.
- **F is the weapon art, only with one in hand.** A melee fighter's problem is closing the gap and
  getting out; the dash did that, and a weapon art does it with a cut. Flash Draw (0.3 s drawn
  stance, then a run of 7 tiles that cuts everything within 1.3 tiles of its line for triple
  damage and heavy bleed, 6 s) is a line through a crowd; Skyfall (0.6 s in the air, untouchable,
  landing for 2.4 times the damage within 3 tiles with six times the stun, 9 s) is a way into
  one. Both go straight at the point and stop short of the first thing in the way: the
  survivor's whole box is swept along the line, so neither clips a rock's corner, and a wall
  built under a leap brings the survivor down where they are. Flash Draw's line is swept again
  as the cut comes, so a wall a teammate rebuilt in the stance stops it short. An art is dealt
  with its own blade's numbers, whatever was taken in hand meanwhile: switching is never
  refused, here as under an ultimate or a stun, and it changes nothing. Tying the art to the
  blade in hand rather than a slot keeps the dash for everyone else, costs no armory gold, and
  makes switching to the blade a decision. Q stays each weapon's ultimate: Crimson Tempest and
  Worldsplitter (below).
- **Two evolutions, as a turret's.** Once the four tracks add up to 12 levels, 5000 gold (the
  crowbar's 3000) picks one of two for good: Crimson Fang (bleed that chains and heals) or Moonlit Edge (reach); Ashen
  Colossus (fire) or Stormbreaker (lightning). The same rule as the turrets', so it reads at once.
  A creep out in the dark doesn't bleed, as a survivor's cut can't reach it, so Crimson Fang's
  spatter stops at the edge of the light.
- **The animations sell the weight.** A swing snaps into its pose in three frames, holds, then
  eases back to a chambered windup: the 8-bit way to show speed and weight, after the stances of
  a souls-like. The katana cuts a three-step combo and flicks the blood off (chiburi) when the
  fight stops; Flash Draw is a sheathed crouch, a streak with afterimages and the cuts landing a
  beat later; the greatsword's third swing is an overhead into the ground; Skyfall is a lift, a
  somersault and a slam. The scene keys them off the frame's swing counter, so every client sees
  the same swing.
- **Mastery makes a full blade the strongest thing a survivor can hold.** Maulers and goliaths
  charge, slam and grab, and a melee fighter has to stand in reach of them, so they used to kill
  one: a blade's stun on them (0.15 s on a mauler, 0.08 s on a goliath, then 0.5 s before
  another) did nothing about either. Mastery counts every track level, 5 for the evolution and 5
  for a second katana, over 25 (up to 1.2 for a full pair), and at 1 it adds 60% damage (by its
  square, so the early levels change little), six times a hit's stun, takes 80% off the gap
  before the next stun, 35% off every blow on its wielder, and 88% off the art's cooldown (a
  tenth of it the least: Flash Draw 0.7 s, Skyfall 1.1 s). A stun of 0.5 s or more from a
  mastered blade stops a slam winding up and makes a grab let go: a mauler from 0.4 mastery
  with a katana (a level or two with the greatsword, whose stagger is long already), a goliath
  only from a full katana or greatsword. It also takes 60% off a stun on its wielder at 1.
  Flash Draw and Skyfall stun by the same six times more,
  and Skyfall lands 1.4 tiles wider at 1. The reward is for
  the survivor who walked to the shrine and put the gold in, and late, when those two come.
  Turrets and guns get none of it, so the base still needs its towers.
- **A grab can be dodged, and stuns don't chain.** A melee fighter stands in arm's reach by
  trade, and the grab used to close the instant one was in it, with nothing to see, and with a
  few maulers about one slam or throw ran into the next until they were dead. Now a mauler or a
  goliath stops and reaches first (0.4 s and 0.5 s, the creep's windup pose), and its hands
  close only on whoever is still in reach; a miss leaves it 1.5 s (1.2 s) before it reaches
  again, and a mastered blade's breaking stun cancels the reach, as does 5% of a mauler's health
  (2% of a goliath's) dealt while it reaches. Every non-turret blow from a survivor puts its
  next reach off 0.35 s, so a fighter trading blows with it gets the first word (turrets don't,
  or a mauler at the walls would never grab). A survivor back up from any
  stun has 1.5 s before another stun or a grab lands (still hurt by what hits them), the time
  to get out of the crowd. Flash Draw is unstoppable while drawn, as Skyfall is in the air,
  so with its short cooldown at mastery it is the katana's way out of a ring.
- **Melee crits.** The blades needed a reason to keep buying levels past the ones that shaped
  them, and a rhythm to read. Every hit of a melee weapon or its art may crit: 5% just found,
  1.2% per track level, 6% for the evolution and 5% for a second katana (40% for a full pair),
  for 1.8 times the damage plus 0.035 per level (2.5 at full) and twice the stun, which feeds
  breaking slams and grabs. Rolled per creep on the world's seeded generator, and only while a
  melee swing or art is dealt, so guns and turrets never draw on it.
- **The greatsword's shockwave.** Slow swings left a crowd time to close in, so every swing shakes
  the ground where it lands, 2.2 tiles round for 30% of the swing with a stun and a push, growing
  with mastery to 5 tiles and 120%; the follow-through's quake grows the same way. It is what
  makes the slow blade the crowd answer it was meant to be. (See below for why a mastered one
  pulls rather than pushes.)
- **The crowbar joins the school.** Once a blades game made the crowbar a choice rather than a
  fallback, it needed the same shape: Home Run on F (0.45 s wound back, then 3.2 tiles round in
  front at triple damage, four times the stun, every creep hurled 2.6 tiles; 7 s), and two
  evolutions: Bonebreaker (control: double stun and a shove on every hit, Home Run all the way
  round) and Scrap King (economy: half the bounty again and 4% health a kill, Home Run 3 s
  sooner). The legendaries hit harder; the crowbar's answer is to keep a crowd off you and to pay
  for the base. Holding a crowbar on brutal now means F is Home Run, not the dash.

### The greatsword, reworked

Once the katana's mastery, pair and crits made it the strongest thing a survivor could hold, the
greatsword lost at everything, its own job included. On the wave 25 bench, both fully bought and
evolved, a pair of katanas killed a goliath in 3.1 s and the greatsword in 22; even against the
army the katana was ahead. Its damage was flat while the katana's bursts take a share of a
creep's health, its mastery stopped at 1 where a pair's goes to 1.2, and Titan's Wrath was about
twice the damage for 8 s. The aim: the crowd blade by a distance, and near the katana on a boss.

- **Sunder** (`internal/game/greatsword.go`). Every blow the greatsword deals cracks what it lands
  on: a stack strips a fifth of the armour and makes every hit on it 8% harder, anyone's, turrets'
  too, up to 5 stacks and 9 at mastery 1 (+72%), held 5 s after the last blow; a follow-through
  adds two, Skyfall three, Worldsplitter fills it. The katana eats a big creep from inside; the
  greatsword cracks it open for the whole base, which suits the blade that stands at the front.
- **The follow-through cleaves**: 3% of each creep's health, 10% at mastery 1 (a boss 1% to 8%).
  It is the greatsword's share-of-health answer to the katana's bursts, on its slow rhythm.
- **Tempered.** A second greatsword can't be held in the other hand, so it is forged into the
  first and counts as the katana's second does: mastery to 1.2, crits to 40%. The altar offers it
  as it offers a second katana.
- **A mastered blow pulls.** The bench showed the old hard push throwing the crowd out of reach
  and stunning it there, so a fully bought greatsword swung 4 times in the 8 s an army took to
  arrive. The shockwave's push now turns into a pull with mastery (half a tile out at 0, a tile
  in at 1, never past the point), and its stun fades to the edge, so the crowd lands in the next
  swing's arc. The plain swing's shove fades out the same way. Skyfall still throws: it is the
  way into a crowd, and out.
- **Its blows renew a stun.** Each greatsword blow already stunned longer than a katana cut
  (11 times a hit's stun fully bought, against 7), yet the katana held things better: a stun can't
  land on a creep already stopped, and at 4.3 swings a second the katana re-stuns the moment one
  ends, where the greatsword's 1.4 left gaps. Held still over 20 s on the wave 25 bench, a full
  pair of katanas kept a lone goliath stunned 89% of the time, the greatsword 63%. Now a greatsword
  blow on a stunned creep renews the stun to the blow's length (`Creep.stagger`); any other hit
  still does nothing to it. Its 0.88 s on a goliath outlasts the 0.71 s between swings, so a full
  greatsword holds one alone all the time, a walker or a brute too, and 65 to 84% of a block of
  16 against the pair's 53 to 70%. A boss held down by one survivor is the price of the
  heavy blade, and the reason to bring it; the gap after a stun still keeps the fast guns from
  doing the same.
- **Worldsplitter replaces Titan's Wrath.** An ultimate should be a moment, and the greatsword's
  is the ground breaking: 0.8 s raised, untouchable, then the blade slammed into the ground at
  the survivor's feet. The shockwave goes out every way, 7 tiles: five swings' worth and a
  quarter of each creep's health (a boss 8%), 70% of it at the edge, sundered to the full,
  stunned long (`stagger`, so it renews a stun already on), and whatever lives is thrown up to 4
  tiles straight out (`push`, so less for a big creep; a boss stands firm). The ground round the
  blade stays cracked 4 tiles out and erupts every half second for 4 s, holding whatever walks
  back onto it. The ultimate runs till the cracks close, so nothing stops the wielder and nothing
  it deals fills the meter again. It is cast on the survivor, not at a point: a melee blade's
  big moment is in the middle of the crowd, and a line ahead left the creeps behind it free. It
  first was a 12 by 3 cut along the aim; the slam covers four times the ground, which is the
  point of an ultimate, and the throw buys the wielder room after it.
- **Worldbreaker**, bought once at the armory for 10000 (flat, on every difficulty: the owner
  named the number) once every track is full and it has
  evolved: the closing ground goes off 10 tiles round the blade, and every creep it catches carries a
  Tesla charge that leaps on 5 times (a creep the blow killed still passes its charge on).
  Stormbreaker's leap 7 times and harder, 9 times beside a Tesla coil within 5 tiles of the
  survivor, which ties the blade to the base it defends; Ashen Colossus's set every creep they
  strike burning. Gated at the top, it is the payoff for walking to the shrine and putting the
  gold in. It goes through `evolveWeapon` as branch 3, a third thing the armory evolves.
- **The cracked ground breaks slams as the blade does.** Its bursts and Worldbreaker's blow are
  the mastered blade's, so a long enough stun on a creep winding up its slam stops it, ring and
  all. They strike while the effects run, and those rewrite their list in place, so the ring is
  not taken out there: `breakHold` notes it, and `stepEffects` drops it before it can land and
  takes it off the list once the pass is done. Taken out under the loop, the list came up one
  short and the host panicked (slice bounds out of range) whenever Worldbreaker's blow, or a
  burst, broke a slam.

Wave 25, the bench (survivors don't move; creeps walk in): seconds to kill a goliath, and to clear
the army and the heavy mix starting 3 tiles off; Worldsplitter on two armies scattered round
the survivor, out to 7.8 tiles (just past the slam's reach) and to 10.8:

| | goliath | army | heavy |
|---|---|---|---|
| katana pair, Crimson Fang | 3.1 | 0.2 | 1.4 |
| greatsword before, evolved | 22.0 | not run | not run |
| greatsword now, evolved | 5.6 | 1.4 | 1.4 |
| greatsword now, tempered | 4.6 | 1.4 | 0.7 |

| Worldsplitter, tempered, Stormbreaker | killed by the slam | at the close |
|---|---|---|
| without Worldbreaker, to 7.8 | 55 of 62 | 55 of 62 |
| without Worldbreaker, to 10.8 | 25 of 62 | 25 of 62 |
| with Worldbreaker, to 7.8 | 55 of 62 | 62 of 62 |
| with Worldbreaker, to 10.8 | 25 of 62 | 62 of 62 |

What lives through the slam is the brutes and maulers and a few at the edge, stunned and thrown
clear of the cracks (the bench's creeps stand still, so none walk back onto them).

On its own, with Worldbreaker and Stormbreaker, it takes three quarters of a goliath's health.
The charge from 16 tiles is bound by the creeps' walk in (the greatsword kills each group as it
arrives), so it is left out. Crimson Fang's 0.2 s on the army is its bursts setting each other off.

### Blades games

`MODE=blades` (`--mode blades`, the launcher's `m`) is a game with no guns, chosen by the host
before it starts and kept through a restart (`internal/game/mode.go`). Each survivor picks a
crowbar, katana or greatsword when they join; the pick is one-off, and until it is made they
hold the crowbar, so nobody stands unarmed. Rather than a separate rule set, a blades game gates
the existing sources: the armory, the loot table, the gas station and a weapon on the ground all
ask the world whether a kind is allowed, and a gun never is; the check that runs every tick
fails a game where anyone carries one. The gas station's counter, otherwise a gun, gives
levels on the weapon in hand there, so the map still has a reason to walk to it. Turrets stay: it is a melee
game, not a game without the base.

## Ultimates and abilities

- **An ultimate per weapon, on a meter.** The old signatures were on a cooldown, so they were
  cast whenever ready and mattered little. An ultimate is rare, about one every three waves, so
  it is saved for the moment it turns: the meter fills by damage dealt, measured against what a
  wave holds (ultFull: 37% of three waves' walker-health at the current wave, and the
  difficulty's wave size and creep health), so the pace stays the same as waves grow and on
  every difficulty. Measured against the whole wave it still slowed late: bot games to wave 40
  earned about 0.49 of a meter a wave on waves 1-4, 0.32 on 11-19 and 0.18 on 31-34, because
  waves grow with the cube of the wave while a survivor's own damage only keeps up with creep
  health (their upgrades run out, and the turrets take the growing rest), and a swarm wave,
  swollen to 2.5 times the creeps at wave 20 and 3.5 at 40 but lasting only about 1.3 times as
  long, gave as little as 0.09. So past wave 16 the meter counts the wave as wave 16's plus 30
  walkers a wave, still at the wave's creep health, and a swarm counts as a wave and a half,
  not as many as it holds; up to wave 16 nothing changed. Only the hit points a hit takes count, never overkill: when it counted, a
  rocket or a rifle round on a walker filled the meter for damage nobody needed, and the
  launcher and rifle charged far faster than the pistol or SMG for the same kills. A revive gives 15%, so helping fills it too. Turret fire
  and burning don't count: the meter rewards the survivor's own fighting, not the base's.
  It doesn't fill while one runs, and going down ends it.
- **Each ultimate leans into its weapon.** Dead Eye makes the pistol, the weakest gun, the one
  that clears the screen: a 1.5 s mark at half speed, then a shot at everything in sight, lethal
  to all but brutes, maulers and bosses (200 for them, so it can't erase a boss, growing with creep
  health past wave 10 as the grenade does). Dragon's breath gives
  the shotgun its crowd control as fire and a shove. The SMG's Run and gun is about moving,
  the rifle's Railgun about lines, the minigun's Overdrive about holding a lane, the launcher's
  Cluster MIRV about one big crowd far off, and the crowbar's Berserk about standing in the
  middle of it. None spends ammo while it runs, so it isn't cut short by a reload.
- **The shotgun hits harder from further.** 13 a pellet and range 10, with a tighter spread:
  it was the gun nobody kept past the first armory visit. It has since been given falloff (see
  Weapons): the range is there for finishing a creep, not for fighting at it.
- **The shotgun knocks creeps back, up close.** Each pellet pushes its creep a little, so a
  point-blank load shoves a walker about a quarter of a tile, and a tile and a half with the
  special track maxed (more pellets, each pushing harder). The push is full within 2 tiles and
  fades to nothing at 5, half the gun's range: the shotgun is meant to be high risk and high
  reward, and a shove from a safe distance would make it neither. Bosses aren't pushed.
- **Dual pistols are found, not bought.** A weapon find offers a second pistol to whoever
  carries one, among the guns they don't own, and a pistol on the ground can be picked up
  into the other hand. The pair is twice the pistol: each as the survivor upgraded theirs, so
  twice the rounds a second and twice the magazine, and the upgrades bought for one pistol
  pay double. The pistol is the gun everyone starts with and Dead Eye makes it worth keeping;
  a lucky find makes it worth upgrading, and keeps looting worth it for whoever would rather
  spend on turrets. The second pistol carries nothing of its own: a pistol found with levels,
  or dropped by a teammate, is just the other hand. The other way too: one of a pair dropped
  goes on the ground plain, its levels and evolution staying with the one still in hand, so
  a pair is never a way to hand a teammate a copy of an upgraded gun (pistols, SMGs and
  katanas alike).
- **Dual SMGs pair as the pistols do.** A weapon find offers a second SMG to whoever carries
  one, and an SMG on the ground can be picked up into the other hand: twice the rounds a
  second and twice the magazine, as upgraded as the first. It is found, never bought, so the
  SMG's price stays the price of one.
- **The grenade grows with the game.** Five levels where it had three, from 120 damage to 400,
  wider and quicker each level, and from level 4 it leaves fire burning; a three-level grenade
  stopped mattering by the mid game, when it was the one ability always at hand. Past wave 10
  its blast, its fire, the airstrike and Dead Eye's heavy shot grow as creep health has since
  (lateScale): bought by level, they had stopped growing while the creeps had not, and a full
  grenade was three walkers' health on wave 10 and less than one on wave 30.
- **Carpet bombing is a fourth airstrike level, found at the radio mast** (the owner's call). It
  costs 8,000 on Normal and needs level 3. A living, connected survivor within 12 tiles of the
  mast unlocks it for the whole team for the whole game. Until then a survivor at level 3 sees a
  locked row, "???", "something out in the wilds unlocks it": it says there is more and not
  where, and the host refuses the sale with the same words. It is six blasts over 30 tiles on a
  75 s cooldown (the owner's numbers; `docs/weapons.md`). It covers a long approach and is not a
  boss killer: at most three blasts overlap on one spot, usually two, and at waves 20, 30 and 50
  one run takes at most about 16 to 19% of a goliath's health on Easy and Normal, 8% on Brutal.
  At level 4, V aims first and shows the line, since a 30 tile run cannot be judged from the
  cursor (default). Ability manuals never give it, so it is always paid for (default).
  A bot with level 3, the gold and a mate standing walks to the mast to unlock it.

## Downed and revive

When you go down you stay where you fell, and a teammate can revive you by standing next to
you for a few seconds; a hit starts the revive over. Otherwise you respawn at the base when the
countdown ends. This makes going out alone risky, and going in pairs worth it.

A survivor put back at the base is shielded for 5 seconds, drawn blinking: no harm, slow or stun
lands, but they can shoot. Without it a swarm on the nexus killed them again as they stood up,
over and over. A revive gives no shield: the reviver chose the moment.

On hard and brutal a team wipe ends the game: every survivor still in the game down at once,
and the generator falls (`teamDown` in `internal/game/sim.go`, the difficulty's `Wipe`). There
a downed survivor's countdown was only a pause, so a team could all go down to a wave and
stand up again at the base for nothing; the respawn should cost, and the harder modes are where
it should cost most. Easy and normal keep the respawn as the safety net. The host can override it (`WIPE`, `internal/game/wipe.go`): `over` ends the game on every difficulty, `respawn` on none, and the downed come back at the base once their revive runs out; the default follows the difficulty. The rule is kept through a restart and a change of difficulty (`World.Wipes`). The evac is spared:
whoever got aboard gets away, and those left behind are left behind already. A survivor who has
left doesn't count, so one player dropping out doesn't hold the game up or end it. A wipe is
somebody going down with nobody left standing, never somebody leaving: when the last one up drops
out, the downed wait out their countdowns and stand up at the base, and the game is lost only
if a later fall leaves nobody standing. Someone could pull the plug on purpose to dodge a wipe;
that is the price of a bad connection costing the team nothing.
The bots play to it: the last one standing, with creeps on it or round the downed, breaks
off any revive and holds at the generator until the countdowns put the others back
(`holdOut` in `internal/netplay/bot.go`). Without that they walked one after another into the
crowd that had downed the first, and lost every hard and brutal game by the fourth wave.

**Going down leaves a wound** (`wounds.go`). Health comes back by itself in every break, so on
normal a fall used to cost nothing but the countdown. Now each fall leaves a wound that keeps 15%
of full health from the survivor (`woundShare`), revived or back at the base alike, until a
medkit is seen through without a hit (one wound) or a place patches them up (all of them). Most
carried: none on easy, two on normal, three on hard and brutal, so the worst off still stands at
55%. That gives a medkit a use at full health and makes the third one worth carrying, and it puts
fear in the next walk out. It is capped and a medkit is always for sale, so a team that is losing
is pressed, not finished. The dark end of the health bar shows it, on the teammates' frames too.
The wound goes when the medkit ends. Bots treat a wound when nothing awake is near, and buy a
medkit for each wound before anything else. Over 12 Hard games of 12 waves with four bots, wounds
cost them about one wave: 7.2 held on average against 8.4 without. A cap of two on hard did not
change that (6.8), so it stays at three.

**What got you is told to you alone**: "a hound put you down". The team reads the one line it
always did. A death should teach something, and that is nobody else's business.

**Close calls are told afterwards.** The game keeps the generator's lowest in a wave the team
held and the revive with the least time left (`closest.go`), and the field report ends its story
with them. They were said live at first, four kinds of them, in notes that already tell the team
everything that happens; a team one hit from losing does not need to be told that it was exciting.

## Weather

The weather changes between waves and is the same for everyone. Weather fog shortens everyone's range,
and creeps notice you later. Rain dampens fire and slows creeps a little, storms throw
lightning at creeps in the open, and snow slows everything.

**Weather fog and rain close in.** A survivor sees 60% less far in full weather fog and 30% less in heavy rain
or a storm (a drizzle and a thunder shower count as a fraction of it). On screen the world
fades into the weather's haze past that distance round your survivor, in every difficulty,
thicker in banks that drift with the wind, so the weather fog lies over the land in patches rather than
greying the whole view evenly.
With fog of war or at night it is also the survivor's sight: what they can light, and so, at
night, what their shots can find.

**Heavy weather is rare.** Fog, heavy rain, storms and heavy snow are dramatic but tiring to
look at and play through wave after wave. Weather fog is the heaviest of them for play, cutting sight
by 60% and reach by 25%, and at one wave in six it came too often, so it now comes about one
wave in twenty, as rarely as heavy rain. The everyday everyday forms are a **drizzle** (a little rain, fire
burns slightly cooler), a **thunder shower** (light rain, a bolt every 7–15 s instead of every
few seconds) and **snow** (a thin fall of flakes and a dusting on the ground; heavy snow is a
thick, wind-driven fall that turns the ground white). Odds per wave, roughly:

| clear | fog | drizzle | snow | thunder shower | heavy rain | heavy snow | storm |
|---|---|---|---|---|---|---|---|
| 51% | 5% | 16% | 9% | 8% | 5% | 4% | 3% |

Light weather counts as a fraction of its heavy form for every effect (drizzle 0.3, thunder
shower 0.5, snow 0.4), on screen and in the sim alike.

**Weather fog hides teammates.** In thick weather fog (strength above 0.4), other players
vanish from the minimap, and with fog of war so does what they see: the minimap lights only
what your own survivor, the structures and burning flares light, and shows only the creeps in
it, so neither a moving pool of sight nor a crowd of creeps gives a teammate away. Their
figures and names stay visible in the world, but their health bars, search and revive rings and
respawn countdown are hidden. A downed teammate's call says "somewhere in the fog" instead of
where. The team has to talk ("I'm at the bus north of the base") and stick together. This is
client-side only. The host still sends everything, so it is a game feel choice, not a cheat
guard.

**Gunfire and explosions light the weather fog.** Fire glows in the haze round it, so you see where
a fight is and how big, also when the weather fog hides who is in it. It is a look only (the owner's
call, 2026-12-21): it gives no sight, wakes no creep and changes no range, and what stands in the
glow is as hidden as it was in the dark.

## Survivors

- **Archetypes.** Ten of them: paramedic, mechanic, hunter, student, builder, nurse, biker,
  farmer, ex-soldier and office worker. Each has its own outfit and kit (a paramedic's medic
  belt and daypack, a builder's hi-vis vest and hard hat, a soldier's plate carrier and
  helmet), so the ten read apart by silhouette, and the archetype shows on the scoreboard.
  Survivors are real people, 1.8 m tall, and hold their weapons at true size.
- **Looks are random.** Skin, body, hair, beard, build, height and glasses vary independently,
  so a team of eight looks like eight different people of any race and gender. All of that is
  cosmetic.
- **Each archetype has one passive** that fits what it does (`internal/game/roles.go`): the
  paramedic revives faster, the nurse's medkits heal more, the mechanic repairs faster, the
  builder builds cheaper, the hunter's guns reach further, the student sprints longer, the biker
  moves faster, the farmer has more health, the ex-soldier reloads faster and the office worker
  earns more from kills. This reverses the earlier rule that no archetype plays differently. The
  outfit is still dealt, not picked, so each passive is small, about one level of gear, and
  every one is useful on any team: nobody is stuck with a bad pick, and a varied team is a
  little better at everything rather than one of them being needed. A builder's discount is not
  refunded on a sale, which pays back half of the listed price, so it cannot be sold for gold.
  The office worker's tenth is carried from kill to kill until it makes a coin, as a repair's
  cost is: most kills pay under ten gold, and rounding each one down would pay nothing extra.
  The Tab scoreboard and the field report write each survivor's class and its passive on their
  card (Student · sprints 30% longer), so a team knows what it has without asking (the owner
  asked for it). It is written out, one line cut short rather than wrapped, not a tip on hover:
  the owner played a hover tip and found it blinking and jumping in a busy game, the board
  redrawn under it many times a second while Tab is held and the mouse aims.
  The welcome carries the names and passives (`roles`) from `roles.go`, so the host stays the
  one source of the texts.
- **Assignment.** A new player is dealt one of the least-used archetypes, so a team is varied
  by default. A player who reconnects keeps their look, and so does everyone on a restart.

## Puppets: how bodies move

- **Every body is a puppet** on one 12-joint skeleton (chest, head, two arms and two legs of two
  parts each, and two spare joints for a spitter's belly or an abomination's extra arms). The
  motion is procedural, not keyframed, so it reacts to what the body is doing.
- **Feet don't slide.** The gait advances with distance actually travelled, so a slowed creep
  shuffles and a runner bounds. Survivors split upper and lower body: legs follow the movement,
  the torso follows the aim, so strafing and backpedalling read. Hands hold each gun by IK.
  The turn between the two is shared, or the figure reads as two halves: the waist takes six
  tenths of it, about 45 degrees at a full strafe, and the hip joints the rest. The feet
  turn at most about 70 degrees off the chest, past that they step across, and beyond 110 the
  legs run backwards. It counts from the chest, not the aim, as a shouldered gun turns the
  chest 50 degrees off it. The pelvis rolls about the waist, so it stays under the chest.
  Each foot keeps to its own side of the pelvis whichever way they go, or the legs read as one
  narrow bundle beside the chest. A side-step is step-together: the trailing foot closes up and
  does not pass the other. Sideways and backwards the steps are short and low, with the shin
  hanging, no heel kicked up and the hips as high as in a straight run.
  A survivor's planted leg sweeps back through exactly the step's length, and the hips sit as
  low as that straight, slanted leg puts them, so the foot stays put and the body bobs with it.
- **Guns come up to fire.** At rest a survivor stands relaxed, feet apart, and carries the gun
  low: a long gun across the body at the hips, a pistol or the crowbar hanging at the side with
  the other hand free. Firing brings it up fast to aim (a long gun's off shoulder turned
  towards the target so both hands reach it); it stays up 1.2 s after the last shot, then sinks
  slowly back. So a glance tells who is fighting. Each gun has its own grip and fore-end
  points; the arms are solved to them every frame, a gun whose grip the arm can't reach is
  brought in to the hand, and a fore-end out of reach has the support hand slide back along
  the gun, so recoil, sway and every facing keep both hands on it. The gun is put away the
  moment the hands leave it (kneeling, taunting, down).
- **Nobody stands like a post.** Knees never lock; at rest the weight is on one leg, the other
  knee bent and the pelvis dropped on that side, the chest breathing; firing, the off foot
  steps forward into a crouched stance. Downed, a survivor lies with one knee drawn up.
- **Springs carry the weight.** Lean, recoil, flinch, a pack bouncing and hair swinging all run
  through damped springs, so motion settles instead of snapping. The torso turns to the aim on
  an angle spring whose goal is unwrapped against the goal before it, not against where the
  torso is: unwrapped against the torso, a quick pair of aim jumps that swung it past the far
  side stepped the goal a whole turn, the spring read that as a huge speed and the torso spun
  on until the aim jumped again (`web/test/spring.mts` keeps the cases that did).
- **Creeps are crowds of people.** Shirt, trousers, skin and hair are picked per creep, and each
  one has its own gait offset and head tilt. A badly hurt walker or runner may lose an arm.
- **Creeps are skinned on the GPU** so thousands can animate at once. The CPU only writes a few
  numbers per creep each frame.
- **The dead move like the dead.** Nothing is held square: elbows and knees are always bent,
  a body lists and its head hangs off to one side and lolls (each joint can be held off true
  and swayed slowly, out of step with the next), the left and right limbs are posed apart, and
  the arms swing late after the hips. The walker drags its stiff right leg; the runner sprints
  bent double, heels kicked up, clawing; the crawler goes hand and opposite knee together; the
  burster waddles, its belly rolling after it; the bosses heave, stalk on splayed limbs or tread
  with their weight sinking into each step.
- **The dead crumple and stay a while.** A killed creep's knees give and its body folds, then it
  goes over the way it was facing (or is thrown by a blast), letting go of the fold as it comes
  to lie on the ground, lies there, then sinks into the ground. One already on all fours, the
  crawler or the broodmother, just collapses flat where it is. Winding up, the bigger kinds
  sink into a crouch, and the blow carries the body forward.
- **Blows are telegraphed.** Every creep winds up before it hits: walkers claw and bite, runners
  coil and pounce, swarmers rear and lunge, brutes slam both fists down (with a dust ring),
  spitters swell and whip the head forward, and the abomination rears and sweeps several arms.
  The host decides the timing (creep flag 64 in every frame), so the windup you see is the real warning, and a
  survivor who steps out of reach in time takes nothing.
- `#lab` in the browser shows every animation side by side.

## Map and orientation

- North is the top of the map. The compass strip shows where the camera faces, and the minimap
  is always north up. Calls like "brute from the NW" mean the same to everyone.
- Chat with Tab inserts where you are ("NE of the base, 40 m").
- The chat is open only while its text box has the keyboard. A click in the world or on a window
  shuts it, so WASD, Esc and Enter are the game's again at once; before, the box stayed open and
  every key did nothing. The line begun is kept for the next Enter; Esc drops it.
- Every upgrade bought on a weapon, gear, turret, wall or gate is logged in the chat
  ("ana upgraded a Cannon's fire rate to 3"), so the team sees where the gold goes. The line is
  shown for only a second, because upgrades come in bursts and would push the talk off screen.
  Opening the chat shows them again.
- **Pings, like DOTA.** Alt+click (or Z, then click) marks a spot for everyone, in the world
  or on the minimap. Talking is better, but a ping is faster in a fight. The ping's meaning comes
  from what is under the cursor, so there is one gesture to learn: a creep is "danger" (always
  red), an unsearched site "loot", a structure "defend", anything else "here". Everyone sees
  ground rings, a beacon with the pinger's name, a pulse on the minimap, and an edge arrow
  when it is off screen. It lasts 5 s. Pings show through weather fog. Weather fog hides where teammates are,
  not what they say. The host meters them (3 back to back, then one a second), so one player
  can't flood everyone's screen.
- **M expands the minimap** into a big map in the middle of the screen, sized to fit between the
  compass and the console. It works like the small map: click to look, right-click to walk
  there. M or Esc closes it. This is for planning a run during the long break without
  squinting.
- **Loot sites are not on the map**, on any difficulty. Finding them is the point of going out:
  marked on the map, every site is a known errand and the wastes stop being unknown. The glint
  over a site in the world still shows which ones nobody has searched.

## What shakes the view

Only what threatens you (`web/src/camera.ts`, `web/src/scene/effects.ts`): a blast near by, whole
when it catches you, a slam that hits you, an airstrike or a falling hulk, and the generator losing
2.5% of its health in a frame. Your own blows and kills never do, nor does a boss dying: shake is a
fright, not a reward. It moves the picture by whole scene pixels, at most 5, drains in under half
a second, and never touches aim or clicks. F2 turns it off.

Tried and taken out with it, because each made the game cheer or gave away what should be feared: a
banner and a column of light for a jackpot, a flare in the find's colour before it, a kill streak
counter, hit-stop on critical blows, a pulse on a nearly full ultimate, "your luck is rising", and
a boss's health bar at the top of the screen. How much is left in a goliath is found out by
fighting it.

## HUD

- **The base's health is always in the top bar**, right after the wave readout. It's the one
  number the game is lost on, so nobody should have to go looking for it. It is a segmented bar
  and a percentage: moss, then amber below 60%, rust and pulsing below 30%. It flashes when the
  generator takes a hit. Clicking it looks at the base.
- **Your name in your colour** heads the console, over your gold, health and stamina; the
  survivor in the world is the only picture of you, so the HUD draws no face of its own and
  spends none of the renderer on one.
- **Teammates down the left**, one frame each: name in their colour beside a stripe of it,
  health and what they are doing. One who is down turns red with where they fell and their
  respawn countdown at the frame's right, and the bar fills as someone revives them. Clicking a frame looks at that teammate, or revives them if
  they are down.

## Sound

**The direction.** The sound is a survival story heard from just above: close, dry and
physical where you are, wider and darker with distance, and quiet enough between waves that a
groan out in the dark means something. Three rules order everything else:

1. **What you do answers you first.** Your own gun, reload, kill and hurt are never the sound
   that gets dropped, and each is clear of the rest of the mix.
2. **Warnings over texture.** The siren, the klaxon, the radio and a big one winding up cut
   through. A horde is heard as a horde from a few voices, not as every one of them.
3. **One place, one air.** Every sound shares one outdoor reverb and the same distance rule,
   and the weather's sound changes the whole world's, so the guns, the dead and the rain sound
   like the same field.

The mix's bands, measured as loudness close by (K-weighted, 400 ms): explosions and heavy guns
-8 to -13 LUFS, the player's guns -11 to -20, the big ones' groans and deaths -11 to -15, cues
-12 to -22, the small dead -18 to -24, your own reload and handling -22 to -28, the kill knock
about -29, ambience -32 to -42, footsteps under -45.

- **Synthesized, with recordings over it.** Every sound has a recipe rendered by code in the
  page (`web/src/sound/bank.ts`), and most also have CC0 recordings (`web/src/sound/samples/`,
  short mono MP3s, every file credited in `CREDITS.md` and `CREDITS-sfx.md`) that the build
  inlines into the page, so it still fetches nothing beside itself. A recording plays alone or
  over its recipe (`samples.ts` explains the two modes); until it has decoded, or if none does,
  the recipe plays, so a recording can never cost a sound. The recipes carry what the
  recordings lack: a gun's tail and mechanism, the whole tesla tower, the lab's fallbacks.
  The bank is made once sound starts, in a worker so no frame waits
  on it (about 1.3 s of work, guns first; a sound not made yet is skipped), and the long, low
  sounds (explosions, voices, sirens) at 24 kHz, which they lose nothing by and which halves
  their memory. What is left of a sound after it has died 60 dB away is cut: about 35 MB in
  all. Each sound has a few variants from different seeds, and every play is pitched and set up
  to 15% apart (mostly much less), so fire never sounds like a loop and the ear doesn't tire of
  a sound repeated exactly. A voice varies by 5%, or it stops being the same person, and a cue
  not at all, since its pitch is what it says.
- **Levels from measurement.** Every sound is rendered peak-normalized, then trimmed where its
  measured loudness stood out of line with its kind. Measured, the player's shout was the
  loudest thing in the game, the big ones' groans as loud as a shotgun, the tesla tower a hiss
  with most of its energy above 8 kHz, and the reloads lost under the gun they reload. The
  shout and the groans were brought down, the tesla remade in the mids, the reloads and the
  radio brought up.
- **The hardware is built from what it is made of** (`web/src/sound/hw.ts`). Struck things
  are modal: a material's inharmonic ratios (a bar, a pipe, a plate, a gun's small parts, a
  brass case, wood, stone, iron), each mode dying faster the higher it is, the blow's contact
  time deciding how high it reaches, so a crowbar, a magazine, a nail and a gate's post ring as
  what they are and for as long as a real one, never as a chime. Blasts are a Friedlander
  pressure pulse, a supersonic round's crack an N-wave, a report a band of noise rolling down
  and darkening, the treeline's echoes smeared copies. Cloth, grit, a swing's air, flesh,
  earth thrown up and steel drawn over steel are each one block with a named job. No sine
  tones and no beeps: what whines (a coil, a turbine, a ricochet) is a narrow band of noise.
- **Guns are built like real shots,** because they are most of what is heard; in a game the
  recordings play over them, so the synthesis is what carries each gun's tail and mechanism,
  and the whole shot before the recordings decode. A shot is a crack (for a supersonic round),
  the pressure pulse overdriven, the gas jet's band falling, the gun's body in the low mids,
  a thump in the chest, its small parts ringing for a few milliseconds, then the report
  rolling off and the echoes, with two gentle poles taking the top off past the first metres
  of air. Measured against the Free Firearm Library's recordings the old shots had 37 to 64%
  of their energy below 100 Hz, a sine boom that every echo repeated; now under 17% (only the
  cannon and the anti-materiel rifle more), and most of it between 300 Hz and 4 kHz where the
  recordings have it. Each gun has its own numbers (pulse length, crack, gas and body bands,
  report length), so a pistol, an SMG and a rifle differ in action, calibre and tail. The
  shotgun's pump, the rifle's bolt and the pistol's brass are parts and strokes; a case lands
  on packed earth and now and then on a stone. The towers are told from the hand guns by their
  machinery: the sentry's geared servo slewing and its feed, the cannon's barrel ringing, its
  recoil and its case. The door gun is a .300 Blackout and the gatling a .22 semi-automatic,
  recorded, no longer the minigun's own takes; the penetrator a .30-30 lever action; the
  sniper tower an Arisaka and a Mosin played at 0.85 and the anti-materiel tower a Tikka and a
  Mosin at 0.7, so each is a bigger gun than the player's rifle and none shares its takes.
  The tesla tower plays its synthesis alone: the recorded zaps were hiss above 8 kHz or a
  rumble below 20 Hz. The minigun fires full rifle rounds, so each is a hard slam with a tail
  long enough that 22 a second run together into one roar, over a motor, six barrels chopping
  the air and the feed rattling. The rifle's Railgun has no powder: a snap of discharge, a tone
  diving five octaves, the air fizzing behind the slug, the two rails knocked as bars and the
  capacitors' coil whine climbing back to the relay.
- **Melee is cloth, air and what it hits.** A sleeve or a coat moving, the air pushed aside
  rising to the pass, and the blow landing in a body: flesh's dull weight and wet smack, the
  weapon's own steel damped by what it is buried in. The crowbar's bar still rings near
  Half-Life's (its second mode near 820 Hz) but for a third of a second; a katana cuts with a
  tearing hiss and a slap, no thump; the greatsword lands with a slab of iron's dull clang and
  the follow-through breaks the ground. Close blows are squashed the way a foley microphone
  overloads, so the weight behind the peak carries. Flash Draw draws from a wooden scabbard
  and ends with the guard's click on its mouth.
- A creep's spit is a hack, a wet pop and bubbling slime; a hurler's bone is torn out with a
  crunch and tumbles through the air, then cracks, splinters and clatters. A dash is a shoe
  pushing off and skidding, recorded; a grenade is the pin's ring scraped out, the
  spoon flying off and the throw in a sleeve. The tesla is a zap, an arc's crackle of ragged
  sparks with a snap and a falling tone, kept under 7 kHz; the frost tower, which pulses every
  second, is a short cold gust with ice crackling and a sliver of ice snapping, with nothing
  sustained up high.
- **Reloads are steel on steel and the hand on the gun.** Latches and catches (a small part
  struck), strokes (steel drawn over steel), and the heavy parts going home with the gun's body
  knocked under them, which is what makes a reload sound solid. Each gun reloads its own way:
  the pistol's magazine onto the dirt and its slide let go, the shotgun's shell thumbed in, the
  SMG's magazine slapped home with the palm, the rifle's clip stripped in round by round, the
  minigun's box dropped and its belt fed link by link, the launcher's rocket latched and its
  arming switch thrown. Dry fire is the trigger's travel and the hammer on nothing.
- **The siren is a real air-raid siren across town,** recorded (CC0, credited in
  `web/src/sound/samples/CREDITS-sfx.md`), with the recipe's two-rotor siren kept beneath for
  the lab and as the fallback. A wave starts with a town's loudspeaker, one of four takes
  picked at random (never the same twice running), so the turn into a wave is not one clip worn
  thin by wave thirty: take 0 is Prague's recorded siren-test announcement (Czech, "Zkouška
  sirén" three times); no other CC0 recording found says anything fit for it, so three are made,
  a flat civil-defence line spoken by Piper (a woman and a slower man in English, a man in
  German) through a PA chain, banded, driven and echoed off the town, over a held siren from the
  bank's `siren()`, a different one each. All sit at take 0's level and length, and every line
  is written back word for word by a speech recognizer from its final MP3. The recipe's
  fallback has four variants likewise, four sirens that each wind up and hold. A boss wave's, every
  tenth, a deeper siren's slow rise, slowed to 0.8, a little louder and the world held down
  under it longer, so it is known before the boss is seen; the all clear a long falling tone;
  the end a siren winding all the way down. The countdown before a wave is the camp's alarm
  iron, a length of rail hung on a chain and struck with a hammer once a second for the last
  three seconds (synthesized, `alarmIron` in `bank.ts`; it replaced a referee's pea whistle,
  which belonged on a football pitch, not in a camp at the end of the world). Each blow is the
  hammer's steel-on-steel tick, the rail's bending modes from 470 Hz, low and long, and above
  them the knot of its web's twisting modes, 1.2 to 2.5 kHz, close together and beating: the
  clang, which sits over the build phase's hammering and wood and under nothing else then. The
  rail sways on its chain after the blow, so its ring swells and fades a little and the links
  tick, and the yard sends it back. The first two counts are firm blows, about 1.2 s to 40 dB
  down, at the whistle's chirp's loudness (-14.5 LUFS loudest 400 ms); the last is a full swing,
  harder (brighter), driven, 4.5 dB louder (-10 LUFS) and ringing twice as long (2.6 s to 40 dB
  down), so it runs on into the siren's wail, which comes in under it a second later.
- **The dead are people gone wrong, recorded.** Every kind's groan and death is a CC0 human
  performance (zombie voice sessions, a sick man, a man's laboured breath, a dog), one
  performer and one character per kind, so a kind is known by ear before it is seen: the
  walker a low slow moan through the nose (about 250-650 Hz), the runner short hard snarls
  (1.7-2.6 kHz), the crawler wet slobber and gurgle, the brute a growl slowed to a big chest
  (0.72), the spitter a sick man hacking, the abomination and the goliath growls slowed to 0.6
  and 0.55, the hurler short strained grunts, the broodmother a woman's voice slowed, the
  hound a dead dog's growl that dies in a yelp and a whine, the mauler hungry straining teeth,
  the burster thin wheezes. Small kinds' groans sit at -16 to -18 LUFS and their deaths at
  -15, under a second so a fight's deaths don't pile up; the big ones' at -11 to -14 and up to
  2.4 s. Nothing is a monster or an alien: the old set had insect, troll and alien takes, and
  synthesized formant voices for the last four kinds. A big one winding up breathes in with a
  dead man's rattle, slowed. Its steps are a boot on gravel slowed into a heavy tread over the
  recipe's thump; a small one's a foot dragged on dry dirt, slowed and dulled to under 5 kHz.
  The dead noticing a survivor (guards waking, or a howl spreading a chase) growl, one of three
  takes cut from the same CC0 zombie sessions: a low chest growl slowed to 0.82, a ragged
  open-throated snarl, a short wet rattle-bark, each 0.5 to 0.95 s. They used to be a
  synthesized voice whose clean rising vowel read as a man calling "hey" (a speech recognizer
  heard "Hey!" in two of its three variants). They stay a signal apart from the groans by a
  fast attack (50 to 70 ms to half their peak, where the groans take 140 to 310),
  a rough body rather than a held note, and their level (-11 to -12.5 LUFS, 4 to 7 dB over
  any small kind's groan). An ambush is the crash of the wreckage with all three growls over
  it, one after another from a random one; its recipe used to carry four of the same "hey"
  voices.
- **Explosions throw things.** A shock front, a pressure pulse longer for a bigger charge; the
  fireball a band of driven noise rolling down and darkening, a whump of gas under it,
  crackling as it burns off; the ground torn up, then what was thrown up raining back down for
  a second, clods thumping and stones ticking, a piece of sheet metal landing among them from
  the bigger ones, all of it sent back off the treeline over a rumble. A concussion charge
  throws nothing: a long pulse, the air shoved past and sucked back, dust lifted. A rocket
  leaves its tube with a backblast out of the open back and the tube knocked on the shoulder,
  its motor tearing and crackling as it flies off; a missile's motor lights with a pop and
  fizzes away; the missile battery's tubes are air columns rung by the gas, not a tone.
- **The base and the pickups are tools and things handled.** Building is a nail hammered into
  a plank, the nail a thin bar ringing higher and shorter as it goes in, the plank's wooden
  knock under it and the last blow a dead thump; a gate's post and a generator's housing are
  iron and plate, a falling structure timber cracking and masonry sliding; the generator's
  failing alarm is a small motor siren, a rotor chopping air, and its coils whine as a narrow
  band of noise, never a sweep of a sine; an upgrade an impact gun rattling a
  bolt tight and the part seated with a clank; paying coins handled, dropped and counted onto a
  desk, recorded. A supply crate lands hard, its planks knocking in their straps, and its
  parachute's cloth settles over it. A find sounds like what it held, since searching goes on
  all game and one sound for every find tired the ear: the page reads it off the note the host
  announces the find with in the same frame (`web/src/sound/finds.ts`), so no wire change, and
  every page hears the same. Each kind is recorded, CC0 foley in the character of the bag the
  owner liked (close, dry, real hands on real things, 0.7 to 1.45 s, its loudest 400 ms at -17 to
  -18 LUFS beside the bag's -16): the first set was synthesized, and the owner preferred the
  recorded bag to all five, so the recipes now play only until the recordings are decoded.
  Where a take is two sources, the first is a short cut of the same bag or a hand lifting the
  thing, so every find is the same hands. Gold is a leather coin pouch handled and shaken, a
  purse of change, or the bag and a few coins bounced in cloth (six takes, low-passed at 7 kHz
  like the paying coins, its energy at 1 to 5 kHz); a gun a rifle's bolt worked, a pistol picked
  up off a table and racked, or the bag and a slide racked (five); parts and kit (weapon parts,
  armour, boots, a manual) a toolbox rummaged, nuts and bolts dropped into a can, a tool bag
  shaken, or a spanner set down ringing (six); a medical kit a pouch unzipped or velcro torn open
  and a pill bottle rattled (five); a supply crate a crowbar prying squeaking boards or drawing
  nails screeching, then a plank or the lid dropped on the ground (four, 1.15 to 1.45 s, the
  loudest at -16 since it is rarest). The bag itself has four takes now: unzipped, dug through
  twice, and zipped shut. A find with several things in
  it is heard by the most telling: a crate, a jackpot, a gun, parts, a medkit, then gold. A big
  place's whole stash (an outpost, the plane, the station, the crypt, the bunker) is the bag
  unzipped and dug through, recorded, with what came out of it 0.4 s on; a jackpot or a
  legendary blade is a bag unzipped and a heap of coins poured onto a table, recorded, and now
  only for those (a slip had played it for every common and rare find). The crate landing has
  its own thump and no find sound over it. None of them chimes. A medkit is velcro ripped, a
  packet torn, antiseptic hissed and a bandage pulled tight; changing guns is webbing, a grip
  slapped into the palm and a safety thumbed off. Footsteps: a survivor's boots on gritty
  gravel, a dead foot dragged on dry dirt, a big one's weight crushing gravel, all recorded.
  What plays often is kept from tiring: the coins, heard on every buy and sell and often
  several in a row, ring briefly and below the harshest band, their spin a short rattle; a
  dead foot's drag is short, since a horde's steps are the commonest sound and long ones ran
  together into a hiss under everything.
- **Thunder rips, then booms, then rolls.** A close bolt crackles along its length faster and
  faster into the clap; the roll is that clap arriving again from each stretch of the bolt
  further off, later and darker, for five seconds. One in four is further off, all roll.
- **Heard round the camera, outdoors.** Distance makes a sound quieter, darker (low-passed)
  and wetter, and the screen position pans it. One shared reverb is open ground with buildings
  round it, not a hall.
- **Priorities, not first come.** At most 40 sounds play at once and six of one (more for the
  guns that fire in streams). A sound past those limits doesn't simply go unheard: every sound
  has a priority (footsteps, texture such as blows and groans, ordinary, heavy, your own, cues),
  and a new one takes the place of the least of those playing, a lower priority or the same one
  and quieter by now, with a fade of a few milliseconds. Past six of one sound, the oldest of
  them gives way once its first third (the part heard) is over, so a stream of fire stays
  current instead of the newest shots going missing. In a 3000-creep demo wave this took the
  sounds lost from 35% to under 7%, and none of them is yours or a cue.
- **Cues over noise.** A tick's events are thinned to the nearest few of each sound and spread
  across the tick. The more creeps are awake within earshot, the fewer of their groans, throws
  and deaths are played: from 6 to 30 awake they thin to about half, since a horde reads as a
  horde from a few voices. Blows landing were the commonest sound of a wave, eleven a second, a
  drum roll that hid the rest: now the nearest blow of a tick plays at most every 0.12 s alone
  and 0.28 s in a crowd. A world standing still, paused or over, is still sent every tick with
  the flags it stopped with, so a blow plays only as its flag comes up, and the groans, the
  bosses' roars and your heart, which go by the clock, wait until the world goes on. What needs
  attention gets its own sound that cuts through, and the world steps back a few dB under it:
  the siren, the generator's klaxon, the radio for pings and chat, a nest waking.
- **The ear warns before the eye.** A brute, an abomination or a broodmother drawing up to
  strike breathes in and growls, the nearest one that has just started, so at night a blow
  coming out of the dark is heard first.
- **Your own feedback.** A short, dry knock for each kill of your own shooting (at most 14 a
  second, rising a little with each in quick succession), a Zippo flicked open and struck when
  your ultimate is full, your heart once your health is under a quarter, and the countdown's
  last blow on the alarm iron a full swing that rings on after two firm ones. A survivor's
  taunt is one of fourteen lines shouted at the dead, "Fuck you!", "I like turtles!", "What is
  your name?", "'Cause I'm a creep, I'm a weirdo...", "Star Warz is overrated!", "Brother,
  eww!", "Stop right there, criminal scum!", "I declare bankruptcy!", "Put that cookie
  down!", "It's Britney, bitch!", "Merry Christmas, you filthy animal!", "English,
  motherfucker, do you speak it?", "Back to the lobby, Bobby!" or "Loot or shoot, that is the
  question.", heard by everyone in earshot of the taunter, placed and fading with distance like
  their gunfire, and the same line in the same voice on every page as on the taunter's own:
  the host counts each survivor's taunts (a byte of the frame) and keeps the line their last
  taunt chose, on the wheel or as the favourite (a byte beside it, 0 for none, so the two always
  come together);
  a chosen line is shouted as chosen, and otherwise every page picks the
  line from the survivor's id, that count and the lines the survivor has on (a 16-bit mask beside
  the count), by a walk over the lines that are on that moves one or two on at each taunt, so
  with three or more on it is never the same twice running, two take turns, one is that line,
  and none is silent, the taunter's own key too, while the emote, the cooldown and the creeps'
  pull stay. The page itself sends no taunt with none on (J, its double tap and the HUD's slot
  say where to turn lines on instead, and no wheel opens): a pull nobody hears would spend the
  cooldown on a key that seemed to do nothing. The host's rule is unchanged, so a bot or an old
  page with none on still pulls in silence. The wheel shows only the lines on, never a greyed
  one; with one on it is a whole ring, so any way past the dead zone picks it. No page has to be told what was said on the walk; a chosen line is one byte. The
  host takes a line off in the taunter's mask, or past the last, as the walk rather than
  refusing the taunt, so `TAUNTS` stays the limit and an old page's taunt still pulls. Each player chooses their own survivor's
  lines (the `TAUNTS` setting, sent in the join), and everyone hears that choice: a local mute
  would leave the taunter's line heard by some and not others, and a host setting would take
  the choice from the player whose voice it is. "Fuck you!" and "Star Warz is overrated!" are
  off by default, the owner's choice; `td config taunts all` turns them on. A change applies
  from the next join. The mask and the chosen line are cosmetic: the sim never reads them and
  `World.Hash` leaves them out; `World.Check` holds the line to the mask. The
  taunter's page shouts on the key with the line the next count will bring and stands down
  for the frame that shows it; a taunt is shouted only when the count moves while the shout is
  fresh, never on first seeing a survivor (a join, a rejoin) or after a stall. Each page used
  to pick at random, so everyone heard a different line. The lines are spoken
  by a local speech synthesizer (Piper, voices trained only on public-domain and CC0 speech)
  and treated to sound shouted across open ground (pitched up, the presence band lifted,
  compressed and driven, a short slap off a wall), since no CC0 recording says those words.
  "What is your name?" is said slowly and flatly, word by word, as a deadpan demand rather
  than a question: "what" and "name" equally loud on one level pitch, "is" and "your" softer
  with "your" a couple of semitones under, and "name" held out on its m as the pitch falls
  away, with no rise at the end. That delivery was measured from a spoken clip the owner chose
  (its timing, pitch line and stress only; nothing of the recording is used) and Piper's words
  are stretched and re-pitched onto it. The creep line is sung, not said:
  the chorus phrase of Radiohead's "Creep" (the dead are creeps, so the joke is double), on the
  record's own timing and pitch line, measured as numbers from the vocal of its second chorus
  (nothing of the record is used): "creep" scooped up and held almost a second, sung
  "cree-eep", then a real break before "I'm a weirdo", the "weir" held a second, and the long
  "do-o-o" stepping down onto its low note and held a second and a half with the song's
  vibrato (4.7 Hz, about a semitone peak to peak, setting in a beat after the note lands) as it
  fades. The owner asked for that: the take written down from memory had a breath where the
  song rests two bars and a short last note. The song's rest of nearly 4 s would be dead air in
  a game, so the line rests 1 s and runs 6.7 s; the held notes are never shortened. Words come
  before the tune: Piper reads each half of the phrase whole and only its vowels are stretched
  onto the notes, so every consonant keeps its own length; the long o is read as a repeated pure
  vowel with a word after it, cut away, since a phrase's last vowel falls and creaks and will
  not hold; the song all but swallows the p of "creep", but here it is put back, or "creep" is
  heard as "Cree". The man sings in G an octave under the song, the woman in its own octave.
  The first take built it syllable by syllable, and its "'cause", trimmed, faded in and set
  under the rest, was not heard at all; every take is now checked with a speech recognizer,
  which must hear every word, before it is kept. The script that builds it, and the numbers, are
  in `tools/voice/`. "Star Warz is overrated!" is
  a hot take declared at full shout, Piper's own line widened. "Brother, eww!" is a disgusted
  remark more than a shout, lighter on the drive: a flat "brother" that scoops up, a beat, then
  a long "eww" that climbs and slides down in disgust, its timing and pitch measured from the
  meme clip the owner chose. "Stop right there, criminal scum!" is the guard's bark, the full
  chain, its timing, pitch line and stress laid on the clip the owner chose (which says "You
  there! Stop!": "stop" climbs as "you" does, "right there" falls as "there" does, "scum" holds
  "Stop!"'s peak and falls off it, "criminal" bridges between), and dry: a slap echo of the
  held "scum" over its fading m sounded like the voice pitching up at the end. "I declare
  bankruptcy!" is announced to the room, on the clip the owner chose: a flat
  "I", "declare" rising, then "bankruptcy" climbing to a high "-cy" held over a second and
  dropped; the clip's long pauses are cut short, the rest is on its clock. All five sit at the
  others' level (their loudest 400 ms at -12 LUFS); the sung line and "bankruptcy" are the
  longest, 6.7 s and 3.9 s, where the others run 0.9 to 2.1 s.
  Four more follow clips the owner chose, each on its clip's own clock, pitch line and stress,
  with the clip's pauses as they are: "Put that cookie down!" low and level, growled from the
  chest with a quiet "put", then "down" barked bright and held, pushed again and let fall; "It's
  Britney, bitch!" drawled low and lazy rather than shouted, a long "It's", "bitch" turning up
  at the end, on a lighter chain; "Merry Christmas, you filthy animal!" with all its weight on
  "Chris" and "you" thrown away as "ya", only that phrase of a clip that goes on; and "English,
  motherfucker, do you speak it?" screamed, high and fast with barely a breath at the commas.
  "English" sits a few semitones over the others' level; the clips' numbers were measured,
  the levels and the chain were guessed. Piper says some words respelt ("Merree", "Britt-nee",
  "yoo"), where its own reading left a vowel too short to stretch or was heard as another
  word. They run 1.3 to 2.5 s at the others' level.
  Two newer ones are made the same way: "Back to the lobby, Bobby!" opens on a hum with the
  lips closed and lands on "Bobby"; "Loot or shoot, that is the question." is said, not shouted,
  with the clip's pause before "that", its loudest word. They run at the others' level. "Boom,
  headshot!" was a fifteenth line, dropped at the owner's word; a saved `TAUNTS` naming
  `headshot` still parses, without it.
  "I like turtles!" was Piper's own reading shouted; it now follows the child's clip the owner
  chose, said rather than shouted, on the lighter chain: not flat but a sing-song in two
  halves, "I" climbing half an octave into "like" and falling off it, "tur" rising a little and
  "-tles" falling away, the words run together in under a second with only the k-t stop
  between them and a faint s. It runs 1.05 s.
  One revived gasps for air, recorded. Both are a man's or a woman's voice.
- **The launcher plays a line before you switch it on.** The Taunts screen plays the line under
  the cursor on p, so nobody turns on words they have never heard. td has no audio library: sound
  from Go means cgo or a library per OS, for a few seconds of speech on one screen, and it would
  cost the static binary every machine builds from one container. A program that plays an MP3 is
  on nearly every desktop already (ffplay, mpv, mpg123, gst-play, pw-play or paplay on Linux,
  afplay on macOS), so td writes the recording to a temporary file and runs the first one found,
  and says which it looked for when there is none. The recordings are the page's own, embedded
  from `web/src/sound/samples` by a Go file beside them, so there is one copy. One line plays at
  a time and nothing queues: p does nothing until the player exits, so it cannot be mashed into
  a din, and leaving the screen kills it. It is as loud as the game at `VOLUME`, on the page's
  curve (the square of the setting) given in each player's own scale, and at 0 nothing starts.
  The voice in the game follows the survivor's body, which the host deals on joining, so the
  launcher cannot know it and plays the man's take.
- **Music only at the turns.** A few seconds of recorded music (`web/src/sound/cues/`, CC0,
  credited in its `CREDITS.md`, apart from the sound effects' recordings) mark when the night turns: a
  wave starting, a boss wave, a wave cleared, a last stand (the generator under a quarter, or
  one survivor standing of several), the evac called, the Huey away with survivors, the game
  lost, the generator raised a tier. Each comes in after the siren it shares a moment with and
  under it, since the siren is the warning and the music only the mood; one plays at a time,
  the more telling cutting off the less. Dark orchestral cuts, most by one composer, brought to
  one loudness, so they sound of a piece.
  A wave's start is one of four stings, picked at random and never the same twice running:
  it comes forty times a game, and one phrase each time wore into a jingle. All four are low,
  start on a hit and sit at the same loudness, so any of them fits the same place under the
  siren: the boss encounter's drums, a dark string entry, a drummed march coming in, a low
  piano strike.
- **Footsteps, barely there.** Survivors and creeps step once per step's length of ground
  covered (a survivor's lengthening with speed, a creep's with its size), some 30 dB under a
  pistol shot: enough to hear something coming in a quiet build phase, nothing in a fight.
  Only the nearest two of the dead are heard stepping each tick (one in a crowd), the big
  ones first, and steps are the first sounds dropped once 32 of the 40 voices are playing.
- **The weather and the night are heard.** Rain, wind (stronger in snow and a storm), the
  night's crickets, which fall quiet when the dead are about, and the generator's hum round the
  base. Rain, wind and crickets play their recordings in the game, not only in the lab: a loop
  takes a recording when its sound has one (Chrome trims the MP3's encoder delay, so the seam
  holds). Rain and wind are two loops each, apart in time and either side, so they are wide
  rather than a point in the middle. The ambience is far under everything else and steps back
  as a fight fills the mix. Rain also muffles the whole world a little, as it muffles gunfire
  for the creeps, and a pause muffles it a lot.
- **The fair's generator hums, it does not toll.** Lit, the midway draws the dead every 20 s for
  as long as it runs. The page used to ring the church's bell for each draw, over most of the map
  and all game, so the bell no longer meant the church. Now the generator itself is heard while
  its searched bit is up, and only about the fair: about -31 LUFS beside it, 3 dB over the base's
  hum, 9 dB down at 10 tiles and 16 at 15, silent from 22 (with the camera 30 tiles off). It is a
  small worn one-cylinder set in a sheet-metal housing. Its windings' hum comes first, near 87,
  173 and 260 Hz and wavering with the crank, with nearly three quarters of the energy from 60 to
  400 Hz. Under it the exhaust putters 21.7 times a second, no two firings alike and one now and
  then missed, with the muffler's rush, a fan, faint tappets and a housing that buzzes in fits. A
  first version had the exhaust on top and read as a motor puttering, not a generator. The base's
  hum is steady lines from 25 to 300 Hz, two thirds of it under 120; the fair's lines waver and a
  quarter of it is under 120, so the two are told apart, and nothing in it rings. Its loop is 12
  s, so no miss is known when it comes round. Thrown on, the switch clacks, a starter labours and
  the engine catches, races and settles into the loop (2.7 s); off, the switch alone, and a start
  still going is cut with the loop. Both are read off the bit turning, not off the blast, so a
  draw plays nothing (the rings on the ground show it) and a player who joins late hears it
  already running. It stops in a pause and at the end.
- **Music that follows the fight, never in its way.** Four CC0 loops (credits in
  `web/src/sound/music/CREDITS.md`): an ambient piece for the build, a light and a pressing
  fight for a wave, and a boss's on every tenth. A wave's intensity (the dead awake, those
  near the generator, how hard it was just hit, how much of it is left) opens the track's
  low-pass and lifts it first, so the music thickens with the wave before it changes; between
  the light and the pressing fight there is a gap between thresholds and twelve seconds' hold,
  so it never flaps. Crossfades take three seconds. The music sits after the limiter, so the
  explosions do not pump it (a last soft clipper after both holds the sum of the game and the
  music under full scale), and under the game at its own setting, so a player who wants the
  warnings alone turns it off. It streams from files beside the page once wanted (the next
  fight's loaded during the build), so nothing ever waits on it.
- **The same mix at every volume.** Three buses (the world, the cues, the ambience) meet in a
  gentle compressor and a clipper that is clean until the last 2 dB; the volume setting comes
  after them. Each player's volume is a setting like any other, saved from the menu.
- **Everything the game added is heard too** (`web/src/sound/coverage.ts`, `ambience.ts`). The
  host sends no sound events, so these sounds come from changes between frames: a gate's
  open bit, a turret's evolution, the tier and the gold paid in, a creep's flags and health,
  a trap's going-off bit, a thrown creep's air flag clearing, the blast kinds. That way the
  protocol carries no sound of its own. The recipes use the same physical parts as the rest
  of the bank. The bait pit is chains snatched taut and a wet heave of meat with a low drag
  under it. The catapult is a catch let go, a spring's twang and the arm slamming its stop.
  A thrown creep lands with a heavy thud and a scatter of grit; one that goes into water is a
  wet slap, the bile's, lower.
  Each evolution sounds like what it became: the gatling lighter and faster, the penetrator
  harder, the mortar a hollow thoomp, the anti-materiel rifle deeper than the .50. Napalm
  burns as it flies and lands with a soft liquid whump, not a shock front. Rounds glance off
  armoured creeps with a ring, a sapper's fuse sputters as a loop on the nearest one, and a
  splitter tears open with two squeals. Hasty waves need nothing new, since footsteps already
  follow ground covered. A rocket now sounds once as it leaves, not on every tick of its
  flight. Mix rules hold for all of it. Everything common (landings, ricochets) is rate
  limited, only the nearest one each tick plays, and ricochets wait longer in a crowd.
  The pylon only buzzes close by. The hound, the mauler and the goliath, which had no voice,
  now groan and die like the other creeps.
- **The horde before the blows.** A distant horde bed (a recorded crowd of people moaning,
  slowed to 0.8 and dulled by distance into a 12 s seamless loop) rises with the awake creeps of a wave, weighted by distance. Creeps still to
  come and those hidden in the dark count as far ones. It comes from where they are, or from
  the side the scouts reported, and it backs off when the nearby crowd and the mix fill up,
  because then each creep is heard on its own. The siren is the base's alarm, and a war horn
  from the wave's side answers it two seconds later, a ram's horn slowed to 0.7; a boss wave's
  is slowed to 0.55. This
  complements the siren rather than duplicating it. Bosses roar on sight and every fourteen
  seconds or so after, never two within seven. Their tread thumps the ground and carries
  further than other creeps' sounds. A failing generator sparks more often the worse it gets
  and crackles below 30%. Its alarm is three rising whoops, unlike the klaxon of a hit, so a
  failing generator can be told from a struck one. The alarm sounds when health passes 50%,
  25% and 10%, then every 20 s while under 25%.

## Boot splash

The page opens on a short splash (about 1.5 s, any key or click skips it, reduced motion shows
the finished frame). It's in the same spirit as crowbar's boot, where a torch welds the wordmark,
but it tells this game's story instead:

- The **wordmark is a wall**. TAILDEFENSE is set in a chunky 6×7 block font, and every pixel
  of it is a bevelled brick. The bricks drop in from both ends towards the middle, glow hot as
  they land and kick up dust. "tail" is bone and "defense" amber, the HUD's two main inks.
- **A searchlight** crosses the finished word once.
- The tagline types in under it in the CRT face: "hold the base · loot the dark · bring
  everyone home". A strip of masking tape ("co-op tower defense · over the tailnet") slaps
  onto the word, and a segmented bar fills like a wave counter.
- It is drawn on a low-res canvas scaled up with hard pixels, over ordered-dither ground and
  scanlines, so it looks like the game's pixel view. Its clock advances at most 1/30 s per
  frame, so while the page is busy loading it slows down instead of skipping ahead.
- The connection screen uses the same wordmark, finished.
