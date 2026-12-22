# Weapons

A breakdown of the six weapons the armory sells, from `internal/game/defs.go` (`Weapons`,
`WeaponStats`, `UpgradeCost`) and `internal/game/gunevo.go` (their evolutions), then every
weapon's [ultimate](#ultimates) and the [blades](#blades): the crowbar, the katana and the
greatsword. `docs/playing.md` has the short version a player needs.

"Raw DPS" is damage x pellets x rate, before reloads, spread, misses, pierce and the minigun's
spin-up, so it says what a weapon can do, not what it does to a moving crowd.

## Base stats

| Weapon | Price | Damage | Rate /s | Range | Mag | Reload | Pellets | Spread | Pierce | Raw DPS |
|---|---|---|---|---|---|---|---|---|---|---|
| Pistol | free (Brutal: 80) | 15 | 3 | 14 | 12 | 1.1 s | 1 | .03 | 0 | 45 |
| Shotgun | 250 | 13 | 1.3 | 10 | 6 | 1.8 s | 7 | .30 | 1 | 118 |
| SMG | 400 | 11 | 12 | 12 | 50 | 1.6 s | 1 | .09 | 0 | 132 |
| Rifle | 650 | 80 | 1.5 | 28 | 5 | 2.0 s | 1 | .01 | 3 | 120 |
| Minigun | 1400 | 9 | 22 | 16 | 150 | 3.5 s | 1 | .12 | 0 | 198 |
| Rocket launcher | 2000 | 120 | .8 | 24 | 4 | 2.6 s | 1 | .02 | blast 3 | 96 |

Spread is radians either side of the aim. The launcher's rocket explodes in a blast radius of 3
and hits everything inside it.

## Prices by difficulty

Every price on this page is Normal's. The armory is dearer the harder the game: a weapon, each
track step, an evolution, gear and abilities cost Normal's price times the difficulty's `Prices`
(`internal/game/difficulty.go`), to the nearest 5 gold, all through `Difficulty.Price`. The page
is sent the host's priced tables in the welcome and again when the host changes the difficulty.

| | Easy | Normal | Hard | Brutal |
|---|---|---|---|---|
| Prices | x0.95 | x1 | x1.25 | x1.6 |
| Pistol | free | free | free | 80 |
| Shotgun | 240 | 250 | 315 | 400 |
| SMG | 380 | 400 | 500 | 640 |
| Rifle | 620 | 650 | 815 | 1,040 |
| Minigun | 1,330 | 1,400 | 1,750 | 2,240 |
| Rocket launcher | 1,900 | 2,000 | 2,500 | 3,200 |

On Brutal the survivors start with the crowbar and no gold, so the pistol is sold like any gun:
50 at Normal's prices (`pistolPrice`), 80 there. Wave 1 on Brutal pays a lone survivor 41 at its
end and 2 a walker, so the bonus and a dozen or so kills buy it. On the others it is the gun
everyone starts with, and free.

Medkits, the night vision goggles, Worldbreaker (10,000 on every difficulty) and everything built
in the base keep one price on every difficulty.

A flare is not a weapon, but its price scales like one: 100 at Normal's prices.

## Upgrades

Every weapon has four tracks, each up to level 5:

| Track | Per level |
|---|---|
| Damage | +22% of base (the pistol: +30%, the crowbar: +35%) |
| Fire rate | +13% of base (the crowbar: +19%) |
| Handling | magazine +25% of base, reload -11% of base |
| Special | per weapon, below |

At level 5 handling that is a magazine 2.25x as big and a reload at 45%.

| Weapon | Special track, per level | At level 5 |
|---|---|---|
| Pistol | +1 pierce | 5 pierce |
| Shotgun | +2 pellets, longer stun, more knockback | 17 pellets |
| SMG | +1 pierce | 5 pierce |
| Rifle | +2 pierce | 13 pierce |
| Minigun | +1 pierce, +2 burn damage a second | 5 pierce, 10 burn/s |
| Rocket launcher | +.6 blast radius | 6 blast |

A shotgun load stops a creep 2.5x as long as other weapons' hits, and +.3x more per special level.
Two pistols or two SMGs (a second found or picked up) double the rate and the magazine.

### Cost

One track's step from level L to L+1 costs `(60 + price/4) x 1.55^L`, rounded, at Normal's
prices (the pistol's price counts as 0 here on every difficulty):

| Weapon | L0 to 1 | 1 to 2 | 2 to 3 | 3 to 4 | 4 to 5 | One track maxed | All four maxed |
|---|---|---|---|---|---|---|---|
| Pistol | 60 | 93 | 144 | 223 | 346 | 866 | 3,464 |
| Shotgun | 123 | 190 | 294 | 456 | 707 | 1,770 | 7,080 |
| SMG | 160 | 248 | 384 | 596 | 924 | 2,312 | 9,248 |
| Rifle | 223 | 345 | 535 | 829 | 1,284 | 3,216 | 12,864 |
| Minigun | 410 | 636 | 985 | 1,527 | 2,367 | 5,925 | 23,700 |
| Rocket launcher | 560 | 868 | 1,345 | 2,085 | 3,232 | 8,090 | 32,360 |

### Raw DPS at damage 5 and rate 5

With only those two tracks maxed (damage x2.1, rate x1.65; the pistol damage x2.5):

| Weapon | Raw DPS |
|---|---|
| Pistol | 186 |
| Shotgun | 410 |
| SMG | 457 |
| Rifle | 416 |
| Minigun | 686 |
| Rocket launcher | 333 |

## What each is for

- **Pistol**: free and the cheapest to upgrade, so it carries the early game. A pair of fully
  bought pistols is meant to keep up late (`weapon_balance_test.go`).
- **Shotgun**: the close-range crowd stopper. Seven pellets and a long stun hold things off, but
  range is 10, the magazine is 6, and it loses up to two thirds of its punch by the end of its
  reach.
- **SMG**: steady and cheap. Full rate from the first shot.
- **Rifle**: 80 a hit at range 28 with 3 pierce, which makes it the pick for brutes, bosses and
  anything armored, and for a line of creeps. Slow to fire, small magazine. Evolved into
  Anti-Materiel it is drawn as the sniper tower's green AWM, in hand and on the ground when
  dropped, with a bigger kick and muzzle flash.
- **Minigun**: the most damage in the game, with the biggest magazine, and the burn on its special
  track. Its barrels spin up (see below), the reload is the longest, and it costs 1400.
- **Rocket launcher**: the area weapon. Lowest single-target DPS of the six, but a blast of 3
  (6 maxed) hits a whole pack at once. A rocket bursting near you hurts you too, up to 15 health
  a rocket.

## SMG against the minigun

The minigun's barrels start at 30% of its rate, reach full rate after 2 s of firing, and spin back
down over 1.5 s of not firing, a reload included (`spinIdle`, `spinUp`, `spinDown` in
`orders.go`). Overdrive spins it up at once. So:

- Sustained, the minigun wins: 198 raw DPS to 132, three times the magazine, and burn once its
  special track is bought.
- From cold, the SMG wins the first two seconds. A minigun brought up on a creep already in your
  face fires at under a third of its rate.

`TestMinigunOutlastsTheSMGButSpinsUp` holds both.

## Evolutions

Every gun evolves as the blades do (`internal/game/gunevo.go`): once its four tracks add up to
12 levels (`EvolveAt`), at the armory, into one of two branches, for good. An evolution stays
with the gun when it is dropped or handed over; a second pistol or SMG picked up to make a pair
keeps the evolution of the one held. No gun has a weapon art, so F stays the dash.

One costs 1500 and twice the gun's price (`EvoCost`); the blades' are 3000 for the crowbar and
5000 for the katana and the greatsword:

| Pistol | Shotgun | SMG | Rifle | Minigun | Rocket launcher |
|---|---|---|---|---|---|
| 1,500 | 2,000 | 2,300 | 2,800 | 4,300 | 5,500 |

| Gun | Branch 1 | Branch 2 |
|---|---|---|
| Pistol | **Hand Cannon**: rate x.5, damage x2.4, reach +4, a stagger 3x a hit's, no pierce; the special track adds 6% damage a level in place of pierce | **Sixth Bullet**: every sixth round triple damage, through everything; a pair counts both guns' rounds |
| Shotgun | **Slug Gun**: one slug with 55% of the whole load's damage, reach 16, pierce 4, no falloff, spread .02, the shotgun's stun, 40% of the load's shove | **Street Sweeper**: magazine x2.5, rate x1.6, pellets x.8 |
| SMG | **Armour Piercing**: ignores armour and the armoured affix, +2 pierce | **Frenzy**: a kill gives back 8 rounds (never past the magazine) and 4% rate for 3 s, stacking to 40% |
| Rifle | **Anti-Materiel**: rate x.6, damage x2.2, through everything, +2% of a creep's full health a hit (.5% of a boss's), armour aside | **Battle Rifle**: rate x2.2, magazine x3, damage x.6 |
| Minigun | **Hellfire**: burn x2 +4 a second (some at special 0); a creep dying in it flares up, lighting those within 1.5 tiles and the ground for 2 s; those it lights don't flare in turn, at most 3 flare-ups a tick; one that drowns doesn't flare | **Suppressor**: each round slows 4% more, to 40%, for 1.5 s; a boss half; a deeper slow is kept |
| Rocket launcher | **Napalm**: damage x.75, sets what it bursts on burning, the ground burns 4 s | **Tank Buster**: blast x.5, damage x1.8 on the creep it strikes, which keeps half its armour for 5 s; never hurts its shooter, no backblast |

The cluster MIRV is the ultimate's own rocket whatever the launcher evolved into, and Dead Eye
fires the pistol's plain numbers. Under any other ultimate an evolved gun keeps its evolution.

**Thermal vision.** A living survivor not aboard the Huey with an evolved rifle in hand, either
branch, shows the whole team every creep hidden from it (out in the fog of war, or in the dark
at night) within the rifle's reach as it is that tick (28, less in weather fog), as a flat red
silhouette. The carrier, and only the carrier, may shoot what their own scope shows: their
gun's auto-aim takes it, they can click or hover it and order an attack on it, as on a creep
in sight, provided the line of fire is clear by the usual rule (trees, rocks and buildings
stop a shot; an attack order walks round them). Everyone else has to light it up first, and a
second carrier gets only what their own scope reaches. The silhouettes stay off the minimap
and unheard. The host's rule is `internal/game/discover.go` (`thermal`, `scoped`, `hiddenTo`),
the page's `web/src/state.ts` (`hideUnseen`, `scoped`): one rule, kept in step, from what
every frame already carries.

How they look and sound (`web/src/scene/effects.ts`, `heroes.ts` `evoDress`,
`web/src/sound/sound.ts`), from the bank's own sounds retuned and layered:

| Evolution | Gun | Round | Sound |
|---|---|---|---|
| Hand Cannon | long slide, compensator with orange ports, a harder kick | a short white-hot slug, a big soft flash | the pistol lower and louder, a low rifle under it |
| Sixth Bullet | gold inlay on the slide and grip | the sixth round a long gold line with a pale core | the sixth: the pistol lower, a sniper's crack over it |
| Slug Gun | barrel sleeve, copper band, red sight | one heavy orange slug, a big flash | the shotgun lower and louder, a low rifle under it |
| Street Sweeper | drum magazine with a teal face, a quicker kick | the pellets pale green | the shotgun a little higher and quicker |
| Armour Piercing | white-blue stripe and muzzle | a thin ice-white line | the SMG sharper |
| Frenzy | red magazine and stripes | its rounds orange-red | the SMG a touch higher |
| Anti-Materiel | the AWM | a long green line with a pale core, the AWM's flash | the sniper tower's Anti-Materiel round, a little lower |
| Battle Rifle | box magazine, brass band, sand-coloured furniture, a quicker kick | its rounds pale gold | the rifle lighter and quieter |
| Hellfire | orange-red clamp and band | short orange-red rounds throwing embers; a flare-up is a burst of flame tongues | the minigun lower; a flare-up the napalm's catch, quicker |
| Suppressor | a shroud, blue clamp and band | thin pale-blue rounds | the minigun lower and quieter |
| Napalm | orange band at the mouth | the turret's napalm missile and its burst | the napalm missile's |
| Tank Buster | yellow bands at both ends | a pale rocket with a thin smoke trail; a tight bright burst | the launch tighter; the burst the small explosion higher, a crack over it |

On the bench, fully bought (the pistol a pair), damage a second on a walker close, mid, far, an
armoured brute and an abomination at mid, a goliath at 15, into a file of six walkers; then wave
25 at the gun's own range, seconds to clear the army and the heavy mix and to beat back the
charge from 16, and how many reached you:

| | gold | close | mid | far | brute+A | boss | goliath 15 | line | army | heavy | charge | n |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| pistols | 3464 | 351 | 351 | 0 | 285 | 266 | 0 | 2160 | 22.7 | 17.6 | 15.6 | 2 |
| Hand Cannon | 4964 | 573 | 573 | 573 | 539 | 529 | 529 | 585 | 30.7 | 19.5 | 30.7 | 13 |
| Sixth Bullet | 4964 | 467 | 467 | 0 | 401 | 383 | 0 | 2880 | 16.1 | 13.2 | 11.3 | 1 |
| shotgun | 7330 | 889 | 131 | 0 | 120 | 132 | 0 | 837 | 17.0 | 11.5 | 15.0 | 0 |
| Slug Gun | 9330 | 523 | 523 | 523 | 509 | 505 | 505 | 2680 | 15.6 | 11.1 | 10.6 | 0 |
| Street Sweeper | 9330 | 1139 | 172 | 0 | 119 | 107 | 0 | 1001 | 14.2 | 9.0 | 14.6 | 0 |
| SMG | 9648 | 412 | 371 | 0 | 287 | 251 | 0 | 2428 | 21.2 | 13.5 | 15.0 | 2 |
| Armour Piercing | 11948 | 412 | 371 | 0 | 412 | 412 | 0 | 2428 | 16.3 | 10.8 | 11.8 | 1 |
| Frenzy | 11948 | 412 | 371 | 0 | 287 | 251 | 0 | 2428 | 17.5 | 11.8 | 11.4 | 1 |
| rifle | 13514 | 378 | 378 | 378 | 362 | 358 | 358 | 2318 | 17.6 | 12.7 | 11.9 | 1 |
| Anti-Materiel | 16314 | 556 | 556 | 556 | 552 | 565 | 568 | 3334 | 11.0 | 8.3 | 8.3 | 1 |
| Battle Rifle | 16314 | 499 | 499 | 499 | 464 | 454 | 454 | 3085 | 13.9 | 9.5 | 10.3 | 1 |
| minigun | 25100 | 592 | 388 | 206 | 376 | 314 | 296 | 3205 | 16.0 | 11.7 | 12.4 | 2 |
| Hellfire | 29400 | 607 | 403 | 221 | 391 | 329 | 311 | 3295 | 15.1 | 9.6 | 9.7 | 1 |
| Suppressor | 29400 | 592 | 388 | 206 | 376 | 314 | 296 | 3205 | 16.0 | 11.7 | 13.8 | 1 |
| rocket | 34360 | 317 | 307 | 296 | 298 | 295 | 285 | 1441 | 15.8 | 11.6 | 13.3 | 1 |
| Napalm | 39860 | 390 | 380 | 370 | 312 | 309 | 300 | 1944 | 14.9 | 10.8 | 13.3 | 1 |
| Tank Buster | 39860 | 568 | 550 | 529 | 542 | 539 | 518 | 966 | 15.0 | 15.0 | 13.3 | 3 |

`TestGunEvolutionsHoldTheirPlace` holds them: every evolution within the plain guns' band on
the army, the heavy mix and the charge, and no faster than .55 of the best plain gun's time; a
gun's two branches within 1.5x of each other on the heavy mix and the army (2x on the army for
the pistol, whose Hand Cannon is one creep a round by design); the Hand Cannon 1.3x the pair on
an armoured brute, the Sixth Bullet 1.2x it into a file, Anti-Materiel and the Tank Buster 1.3x
their guns on a goliath, and nothing out-hitting the rifle's better evolution on a goliath at
15 tiles. Only the rocket's plain and Napalm branch hurt their shooter. `TestSlugGun` holds the
slug over the shotgun at mid range and under it up close.

## Airstrike

The ability on V, bought at the armory. Prices are Normal's. The damage is `100 + 250 x level`
up to level 3, grown after wave 10 as creep health has (`lateScale`).

| Level | Price | Blast radius | Damage | Cooldown |
|---|---|---|---|---|
| 1 | 600 | 5 | 350 | 75 s |
| 2 | 1,200 | 6 | 600 | 65 s |
| 3 | 2,000 | 7 | 850 | 55 s |
| 4, carpet bombing | 8,000 | 6 | 850 a blast | 75 s |

Levels 1 to 3 are one strike 2 s after the call: the blast above, and four of half its radius at
40% of its damage round it.

**Carpet bombing** (`carpet.go`) is six blasts in a line 30 tiles long, its middle on the marked
point, running from the survivor towards it. A point marked underfoot takes their aim instead.
The first blast lands 2 s after the call and the last 1.5 s after the first. A blast whose middle
is off the map is lost. It costs 7,600 on Easy, 10,000 on Hard and 12,800 on Brutal. The armory
sells it only after level 3, and only once a living survivor has come within 12 tiles of the radio
mast: that unlocks it for the whole team for the rest of the game, late joiners too. A restart
locks it again. A map without a mast stops at level 3, and so does an ability manual.

## Ultimates

Each weapon has an ultimate on Q. Its meter, on the Q slot, fills as you deal damage and revive
teammates (turrets don't fill it), about once every three waves; it doesn't fill while one is
running, and going down ends it. No ultimate spends ammo while it runs.

| Weapon | Ultimate | What it does |
|---|---|---|
| Pistol | Dead Eye | slow down and mark everything in sight for 1.5 s, then shoot them all; lethal to all but brutes and bosses, which take a heavy hit |
| Shotgun | Dragon's breath | 8 s of fast fire that sets creeps alight and shoves them back |
| SMG | Run and gun | 10 s of double fire rate, quicker feet, no stamina drain and no reloads |
| Rifle | Railgun | for 10 s every shot goes through everything in its line |
| Minigun | Overdrive | 10 s faster, tighter and piercing, in red tracers, with no reloads |
| Rocket launcher | Cluster MIRV | a rocket to the cursor that splits into ten bomblets |
| Crowbar | Berserk | 8 s of double swings that heal you and can't be slowed or stunned |
| Katana | Crimson Tempest | 8 s of cutting half again as fast, every swing a sweep of blood 4.5 tiles out through up to eight creeps, bleed building twice as fast |
| Greatsword | Worldsplitter | below |

**Worldsplitter.** Raise the blade 0.8 s, untouchable, then slam it into the ground where you
stand:

- a shockwave 7 tiles every way: everything in it takes five swings' worth and a quarter of its
  health (a boss 8%), a little less at the edge;
- what it hits is sundered to the full, stunned, and thrown back if it lives (a boss stands firm);
- the ground 4 tiles round the blade stays cracked and erupts every half second for 4 s, holding
  what walks back onto it;
- nothing slows, stuns or grabs you till it closes.

## Blades

The crowbar (0) is held on brutal and in blades games. The katana (8) and the greatsword (9) are
never sold: they are found, and only on the altar of a shrine. With two or more survivors
connected, two must kneel at the altar together, and the blade goes to the one who knelt first
([game-design.md](game-design.md#shrines)). All three level at the armory
like any weapon; handling is longer reach on a blade.

| Blade | A swing |
|---|---|
| Crowbar | hits up to four creeps; 32 a swing at 1.7 swings a second at the start, 88 at 3.3 fully bought (its damage track adds 35% of base a level and its rate track 19%, in blades games too) |
| Katana | quick cuts through up to five creeps that build up blood loss; when a creep's fills, it bursts for a sixth of its health (less on a boss). The special track builds bleed faster |
| Greatsword | slow, wide, heavy blows through up to eight that stagger and shove what they hit |

A second katana goes in your other hand, and the pair cuts 1.7 times as fast. A second
greatsword is forged into the first, a **tempered** greatsword: still one blade, counted as a
second katana is for mastery and crits. Once you carry everything there is, an altar sharpens
the blade in your hand instead.

### The greatsword's blows

- **Stun.** It stuns longer than any blade, and a blow landing on a creep already stunned renews
  the stun, so whatever you keep swinging at stays held, a goliath included once the blade is
  fully bought.
- **Shockwave.** Every swing sends one out from where the blade lands, about 2 tiles round, that
  hurts, stuns and pushes back.
- **Follow-through.** Every third swing in a row hits harder still, shakes the ground further
  and cleaves a share of each creep's health (3%, up to 10% with mastery; a boss 1% to 8%).
- **Sunder.** Every blow sunders what it lands on: each stack strips a fifth of its armour and
  makes every hit on it 8% harder, yours, your team's and the turrets', up to 5 stacks (9 with
  mastery, +72%), for 5 s after the last blow. Creeps shown cracked are sundered.

### Critical hits

Every hit of the crowbar, the katana or the greatsword (and their weapon arts) may land
critical, with a white-gold flash on the creep: 1.8 times the damage and twice the stun. Guns
and turrets never crit.

| | Crit chance |
|---|---|
| Just found | 5% |
| Each level bought | +1.2%, and the damage rises towards 2.5 times |
| Its evolution | +6% |
| A second katana | +5% |

A full pair of katanas crits two hits in five.

### Mastery

The further you take a katana or a greatsword, the more it does: every track level counts, its
evolution counts as five more, and a second katana (or a tempered greatsword) as five more
again. A little at first and a great deal at the top, it:

- hits harder (up to 60% at full, 86% for a full pair of katanas or a tempered greatsword);
- stuns longer, and can stun the same creep again sooner, so a full pair of katanas keeps a
  mauler or even a goliath nearly still;
- breaks a slam: a long enough stun on a creep winding one up stops it, ring and all, and a
  creep holding someone lets go. A katana just found can't do this to a mauler; four tenths of
  the way it can, and a full katana or greatsword can to a goliath. The greatsword's stagger
  breaks a mauler's after a level or two;
- takes up to a third of every blow off you while it is in hand, and gets you up from a slam or
  a fall far sooner (up to 60% less stun);
- brings its art back sooner: a full katana's Flash Draw in under a second, a full greatsword's
  Skyfall in about one;
- for the greatsword, widens its shockwave to 5 tiles and makes it hit and stun far harder,
  turns its push into a pull (a mastered blow drags the crowd into the crater for the next one)
  and lands Skyfall over 4.4 tiles.

### Weapon arts

With a blade in hand, F is its weapon art in place of the dash, and needs no buying.

| Blade | Art | What it does | Comes back |
|---|---|---|---|
| Katana | Flash Draw | a breath with the blade sheathed, then one drawn cut that carries you up to 7 tiles to the cursor, through every creep on the way: triple damage and heavy bleed. Nothing stuns or grabs you while you draw it, so it is the way out of a slam's ring or a mauler's reach | 6 s, less with mastery |
| Greatsword | Skyfall | leap to the cursor, untouchable in the air, and come down on everything within 3 tiles, stunning and throwing it back | 9 s, less with mastery |
| Crowbar | Home Run | wind the bar back, then one swing 3.2 tiles round in front of you: triple damage, a long stun, and what it hits is hurled tiles away. You don't move | 7 s |

### Blade evolutions

Once a blade's four tracks add up to 12 levels, the armory offers it two evolutions; you pick
one, for 5000 gold (the crowbar's 3000).

| Blade | Evolution | What it does |
|---|---|---|
| Katana | Crimson Fang | bleed builds 60% faster; each burst heals you and spatters bleed onto the creeps round it |
| Katana | Moonlit Edge | every swing looses a crescent 5.5 tiles out through six creeps; Flash Draw reaches 3 tiles further |
| Greatsword | Ashen Colossus | every hit sets its creep burning, follow-throughs leave the ground on fire, Skyfall lands in a ring of flame |
| Greatsword | Stormbreaker | every swing throws lightning on to three more creeps; Skyfall calls a thunderbolt down, wider and stunning longer |
| Crowbar | Bonebreaker | every hit stuns twice as long and knocks its creep back; Home Run swings all the way round you |
| Crowbar | Scrap King | every kill with the bar pays half its bounty again and heals you 4%; Home Run comes back 3 s sooner |

### Worldbreaker

A greatsword with every track full and an evolution can take one more thing at the armory:
Worldbreaker, 10000 gold, once, on every difficulty.

- Worldsplitter's cracked ground no longer just closes: it goes off in a shockwave 10 tiles
  round the blade.
- Every creep the shockwave catches carries a Tesla charge that leaps on from creep to creep,
  5 times.
- With Stormbreaker the charges leap 7 times and hit harder, 9 times while you stand within
  5 tiles of a Tesla coil (anyone's).
- With Ashen Colossus every creep a charge strikes is set burning.
