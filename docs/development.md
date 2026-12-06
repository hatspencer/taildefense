# Development

Everything builds and runs in containers through `./build.sh`; neither Go nor Node is installed
on the host. The README lists its targets.

## The build images

`build.sh` names the golang and node images by tag and digest (`name:tag@sha256:…`), so a tag
moved upstream cannot change what `td update` builds with on players' machines; the tag is only
for readers. The digest must be the multi-arch index's, which arm64 and amd64 each pull their
own image from, not one platform's manifest (what `podman image inspect`'s RepoDigests may show).
To bump one, hash the tag's raw manifest and check it is an index:

```sh
skopeo inspect --raw docker://docker.io/library/golang:1.27-alpine | sha256sum
skopeo inspect --raw docker://docker.io/library/golang:1.27-alpine | grep -o '"mediaType":"[^"]*index[^"]*"' | head -1
# or: docker buildx imagetools inspect docker.io/library/golang:1.27-alpine (its Digest line)
```

Put `sha256:<hash>` after the tag in `IMAGE` or `NODE_IMAGE`, run `./build.sh check`, and a
change of Go version that plays differently shows in the golden game. `TAILDEFENSE_GO_IMAGE`
and `TAILDEFENSE_NODE_IMAGE` still take any reference to try one first.

The image a bump replaced does not stay for good. Each run that succeeds with a pin records it
in `~/.cache/taildefense-images` (one file per engine and image, shared by every checkout and
every `td update` of the user; `TAILDEFENSE_IMAGE_RECORD` moves it), and a later successful run
with a different pin removes a recorded one no build has used for three days. So a player's old
pair goes at the first `td update` three days after the last that used it, and a bump's branch
and main can build side by side without removing each other's image. Only what td pulled can
go, and only while nothing else needs it:

- Only a pin is recorded, never an override, and a record is read only if it holds a pin's
  shape (`docker.io/library/golang` or `node`, a tag, a sha256 digest); any other is deleted, so
  a hand-edited record cannot name an image to remove.
- The image must carry no tag (pulled by digest it has none, so a tag such as
  `golang:1.27-alpine` is another project's, or an older td's that pulled by tag), be known by
  no digest of another repository, and have no container made from it, running or stopped,
  td's or not.
- It is removed with a plain `rmi` of `repository@digest`, never `-f` and never a prune, so
  the engine still refuses an image a container starts using meanwhile. One kept stays
  recorded and is tried again three days later; none fails the build or prints more than the
  one line saying it went.

The one case it cannot tell apart is another project pinning the very same digest with no tag
and holding no container: that project pulls it again on its next run. `td uninstall` removes
the recorded images the same way, the current pins included (`docs/settings.md`).

The containers see the checkout read-write but its `.git` read-only (the commit is stamped on
the host), and `npm ci` runs no install scripts. Only the Go container mounts the compiler cache
and the host's Go module cache, the latter writable because a cold cache is filled there; the
Node container gets a home of its own, `.gocache/node`, for npm's cache.

## Playtests

`internal/playtest` plays whole games with nobody at the keys. Bots (`netplay.Bot`, the same ones
`--bots` puts in a hosted game) shop, build, loot, fight, rebuild what falls in a wave (H),
revive and taunt through the host's own command path (`netplay.Exec`). After every tick it
checks the world's invariants (`game.World.Check`), rebuilds a client replica from the wire to
see it agrees, and fails a wave that won't end. A game is its seed and its command log, so it
replays tick for tick. The golden game's world hash is kept in
`internal/playtest/testdata/golden.txt`: any change to how the game plays fails it until it is
rewritten with `./build.sh golden`, so the diff shows the change was intended. The same target
(the tests named `Golden` in `internal/playtest`, `internal/tui`, `internal/game` and
`internal/web`, with `TD_GOLDEN=update`) rewrites the launcher's golden frames, the walk
prediction's fixture (`web/test/predict-fixture.json`) and the page's frame fixture
(`web/test/frame-fixture.json`, `TestGoldenFrameFixture`: a frame td encodes for the page with
every field at its extremes, which `web/test/frame.mts` reads back), and lists what changed.
The golden game holds on
amd64 and arm64 alike because `./build.sh` compiles with `-gcflags=all=-d=fmahash=qn`: arm64
would otherwise fuse `a*b+c` into one rounding and play a slightly different game; a bare
`go test` on arm64 fails `TestProductsAreRoundedOnTheirOwn` to say so. A soak failure,
a stuck wave included, prints a `TD_SOAK_ONE=seed,diff,players,waves,kit` line that plays that
game again; a game played with a WIPE rule of the host's gets a sixth number, the rule (0 by
difficulty, 1 over, 2 respawn). The soak also plays Brutal with `respawn`, the armed Normal game
with `over`, and a 15-wave game to the evac (`TestSoakAFifteenWaveGameToTheChoppa`, soak only).

The bots alone never get far enough to hold the late game's weapons, so some games are armed
(`playtest.Kit`, `kit.go`). Kit k walks every survivor to the armory and buys through
`netplay.Exec` every gun the armory sells, every track full and evolved (both branches of each
gun between two survivors), every ability and gear; survivor i also gets blade `(k+i)%7` of
`Blades`, granted as a shrine gives it (half the time a pair, or tempered), then bought up and
evolved: both evolutions of the katana and the greatsword, the greatsword with Worldbreaker on
either, or no blade. In an armed game the ultimate meter also fills every 10 s of a wave, the
weapon in hand changes every 15 s (the blade more often than not), and heavies (brutes,
maulers, abominations) are set down near the survivors early in each wave and on
Worldsplitter's cracked ground, where a mastered blade breaks their slams; only while the
wave's queue still has creeps to come, and only on ground `World.WaveGround` allows (inside the
fronts' box, open, with a way in, the rule the wave's own queue places by), so a heavy cracked
out of the ground at the map's far edge late in a wave cannot hold it past the clock. A wave
that does not end in 6 minutes lists what is left, marks the creeps the kit set down, and says
when they are all that is left: that stall is the playtest's, not the game's. The soak's short
set has three armed games, on Hard and Brutal at night and on Normal, and asserts that every
blade was swung evolved, its ultimate fired and its art used, Worldbreaker fired and every gun
fought with evolved; half of `TD_SOAK=n`'s games are armed with a random kit. Each game logs its
replay line as it starts (stderr without `-v`), and a stack overflow, which kills the test
binary, still names its game: `playtest.play(…, {seed, diff, players, waves, kit})` in hex in
the trace.

`FuzzCommands` and `TestRandomCommandsBreakNothing` send every op (`netplay.NumOps` is kept one
past the last); player 0 is the host for a change of difficulty or a longer game, and a restart
is refused. Their survivors are armed with a kit the seed picks, the second with its
evolutions taken off so evolving lands too, and the seed picks the difficulty, so night is
fuzzed as well. They also have a survivor leave and come back (`playtest.OpAway`, logged and
replayed like a command; what a player who is away sends is refused, as the server would), and
the random commands aim a wall at a teammate now and then, so building on someone is tried.

## Bad networks

`./build.sh netsim [s]` plays a real host to a client through `internal/netsim`'s proxy for
s seconds (10 by default) at each of 0, 40±10 and 120±30 ms with 0, 1 and 3% loss, applied each
way, and tables frame gaps (p50, p99, max), stalls of more than 100 ms (three ticks) and the
round trip of an echo sent behind the player's steering. A last pair plays a phone's hotspot:
65±20 ms each way, losses in bursts (`Profile.Burst`, two state) and a 2 s outage both ways a
quarter of the way in (`Profile.Outages`); `max out` is the longest gap outside the outage,
`on udp` the share of the case frames came over UDP and `switch` how often they moved. It is
`TestNetcode`, skipped unless `TD_NETSIM=1`, so `check` stays fast. The proxy needs no hooks in the game: point anything at
`netsim.Listen(target, up, down, seed)` and connect to its `Addr()`. TCP cannot lose a byte, so
there a loss holds its direction for a retransmit timeout (`Profile.RTO`, at least 200 ms) and
everything behind it waits, which is what a player on TCP sees. `netsim.ListenUDP` drops for
real and can reorder, for a datagram transport.

To shape the real thing, a hosted game and a browser, use the OS. On Linux, netem shapes what
leaves an interface; on `lo` both directions leave it, so a round trip pays the delay twice:

```
sudo tc qdisc add dev lo root netem delay 40ms 10ms loss 1%
sudo tc qdisc change dev lo root netem delay 120ms 30ms loss 3%
sudo tc qdisc del dev lo root
```

Over the tailnet use `dev tailscale0` the same way; it shapes only what this machine sends, so
shape the other machine too for both directions. netem's jitter reorders packets, which TCP
puts right at a cost; the proxy never reorders a stream.

On macOS, dummynet through pf, on the game port 7787, TCP and the UDP frames both (it has no jitter). Loading rules from
stdin replaces pf's main ruleset until `/etc/pf.conf` is loaded again:

```
sudo dnctl pipe 1 config delay 40 plr 0.01
sudo dnctl pipe 2 config delay 40 plr 0.01
printf 'dummynet out proto { tcp udp } from any to any port 7787 pipe 1\ndummynet out proto { tcp udp } from any port 7787 to any pipe 2\n' | sudo pfctl -f -
sudo pfctl -E    # prints a token
# undo:
sudo pfctl -f /etc/pf.conf && sudo dnctl -q flush && sudo pfctl -X <token>
```

## The client

The client source is in `web/` (TypeScript, three.js 0.186 with `three/webgpu` and TSL,
camera-controls, esbuild). `web/PROTOCOL.md` is the contract between `td` and the page, and
`docs/game-design.md` records the game design decisions and why they were made. Open
`internal/web/dist/index.html#demo` straight from disk for a self-running demo with a fake host;
`#demo&webgl` forces the WebGL 2 path, `#demo&creeps=8000` stresses it, and `#demo&evac` plays
the end: the evac Huey flying in to the helipad, boarding (E), lift-off and the field report.
`#demo&lag=120` delays commands, frames and acks by half that each way, to watch the hero's
WASD prediction at work (F3's `pred` line); the demo walks a steered survivor with the same
`predict.ts` code and acks numbered commands as the host does.
`#demo&evo=3.1` gives every survivor that evolution ("weapon.branch", comma separated for
more; 3.1 the Anti-Materiel rifle, 6 to 8 the crowbar, katana and greatsword) and puts the last
one in your hands, its tracks bought to 12 levels; the demo fires each evolution's own rounds
with the plain gun's numbers. Branch 0 carries the weapon unevolved, and a third number sets
each track's level instead of 3, so with `&armory` the weapons tab shows every state of an
evolution, with the real descriptions: `evo=5.0.2` locked (8 of 12), `evo=5.0&gold=9000` ready
to choose (`gold=3000`: short of it), `evo=5.1` taken, `evo=8.1&gold=9000` a greatsword whose
Worldbreaker waits for full tracks, `evo=8.1.5&gold=9000` one that can buy it (`gold=1000`:
short of it), and `evo=8.1.5&breaker` one that owns it; `&blades&evo=6.0.2,7.1,8.1.5` does the
same in a blades game, the blade chosen. The demo itself does not evolve a weapon when asked. `#demo&dark=6` plays at
night with that sight, as hard does, and `&cone=11` adds a flashlight with that beam, brutal's
night where only what is lit shows (`#demo&dark=3&cone=11`). `&found=x,y,r` starts such a night
with a disc of ground the team has already found, centred on tile x, y, r tiles across the
radius, as the host's welcome brings a late joiner's map: `#demo&dark=3&cone=11&found=190,150,14&cam=183,145,0,40`
shows found ground as silhouettes beside ground nobody has seen; so `#demo&fog&dark=6&evo=3.1` shows the rifle's
thermal vision once you walk out of the lit base. The demo starts in a wave, so this is night;
with `&phase=build` it is a break, and the day hard and brutal have between waves (found ground
daylit, never seen black), unless `&night` keeps it night from the first frame.
The demo plays sound at 70 after the first click; `#demo&vol=0` silences it, `#demo&vol=40` sets it,
and `#demo&music=30` the music (50 by default). From disk the music plays outside Web Audio
(a browser gives Web Audio only silence from file://), so it fades but is not filtered; served
by td it is both. F3's `music` line shows the track wanted, the wave's intensity and each fade.
`#demo&reticle=off` hides the ground reticle and `#demo&reticlesize=200` sizes it (100 by default).
`#demo&searched` starts with every place out there searched (the props open, the radio mast's
beacons on). `#demo&route` holds L: the creeps' way in drawn on the ground and its line over
the action bar, until a real L comes up; `#demo&gateopen` opens the base's east gates in the
frames (the demo's creeps walk as before), so the route has a way in: orange dots and the
tiles walked. `#demo&waiting` starts before wave 1 as a real host does, with no clock until you
ready (the top bar says who it waits for, the banner under it how many are ready, and the
opening's fence is drawn and walked into as on a host). `#demo&firstrun` opens the first steps (a real game shows them once per machine), `#demo&phase=over`
the field report, and `#demo&help`, `#demo&menu` and `#demo&score` the windows.
`#demo&score&churn` keeps the standing changing: every second the teammate with the fewest
kills goes past the one with the most, so a give pressed during it shows whether the Tab
window's cards hold their places (they should: a press on mira's card gives to mira) and
whether the press is shown taken; `tools/shot.py` with `--eval` can press one
(`dispatchEvent(new PointerEvent('pointerdown', …))`) and read the cards back.
`#demo&blades` is a blades game whose survivor has yet to choose, so it opens the blade picker
(1, 2, 3, a click, or the arrows and Enter pick one).
The demo and the lab are a bundle of their own, `demo.js`, which the page fetches only for `#demo` and `#lab`.
F3's first line is the renderer, and on WebGL2 why: `forced: #webgl`, `forced: GPU device lost
earlier`, `no navigator.gpu` (the browser has no WebGPU), `no adapter` (it has, but gives none:
turned off or a blocklisted GPU) or `WebGPU failed: …`. `draws` and `tris` count every pass
of the frame, the sun's shadow included. The `detail` line is the detail
governor: its level of 5, `auto` or `pinned`, what its last step did, and the creeps drawn in
the near and the far model and where the far one starts. `#demo&detail=N` pins a level (0 is
full detail); `#demo&creeps=8000&cam=a,a,a,60` is a big horde from far up to measure with.
F3's `sound` line shows the voices playing and the most at once, the sounds dropped and taken
over since the last frame, the output's peak in dBFS and the compressor's pull in dB. The demo
leaves the sound engine at `window.tdSound`, whose `synth.plays`, `drops` and `steals` count
every sound by name, for a browser test to read; a musical cue counts as `cue:<name>`.
F3's link lines, all in ms: `ping` the last round trip to the host, its average, its p99 over a
minute, echoes lost and how packets reach the host (`direct`, `DERP fra`, `relay`, `local`);
`ack` the last command's time to its ack and the p50 and p99 over 10 s;
`arrv` how frames come from the host and the gaps between them reaching td over 10 s (33 when
all is well): `udp`, or `tcp` with why: `(udp off)` when either side has `TAILDEFENSE_NO_UDP` or
the host has no UDP socket, `(udp: trying)` and after 5 s `(udp: no answer)` while the host has
never answered a hello, `(udp: starting)` between the answer and the first datagram, and
`(udp: lost, retrying)` after frames came over UDP and fell back (td's terminal notes each
change); `host` the host's tick spacing p99, the frames it dropped for this player, the keyframes it resent after them and
the deepest the player's queue got of its depth; `page drop` the frames td dropped for a slow
page (with four waiting it drops the oldest, so the page goes on from the newest). The demo has no link: those lines show `-`.
`#lab` is the animation bench: every creep kind walking, idle, attacking, hit, burning, asleep
and dying, beside the survivors' poses; `#lab=0`…`#lab=11` looks at one creep row, `#lab=h` at the
survivors (`#lab=h0`…`#lab=h17` at one of them), `#lab=legend` at the legendary blades (the
katana's combo, a pair of katanas, Flash Draw, the greatsword's combo with its follow-through,
Skyfall, Worldsplitter and Worldbreaker, and the evolved blades), `#lab=crowbar` at the crowbar's Home Run (plain and
Bonebreaker's, out in the open past the others), `#lab=fx` at the turret evolutions' shots (a napalm missile
bursting, an arc web), `#lab=sniper` at the base's sniper tower, made fully upgraded, firing into a
big creep pacing outside the wall every 1.45 s, its fastest reload (the rifle's recoil and
settle, the muzzle blast and dust, the laser cutting out at the shot and coming back),
`#lab=awm` at a survivor with a Rifle evolved into Anti-Materiel, drawn as the sniper tower's
AWM, firing at its rate and holding each heading for three rounds, `#lab=evo` at the guns'
twelve evolutions in two columns (branch 1 left, 2 right, a row a gun from the pistol down),
each firing east at its rate with its own round, the Tank Buster's burst and a Hellfire
flare-up at the end (`&fig=0`…`11`, weapon × 2 + branch − 1, looks at one), `#lab=huey` at a supply Huey hovering over open ground with its door gunner sweeping round it
(with a pause each lap, to see the gun go back to rest), `#lab=traps` at a bait pit and a catapult
pit going off on a loop over a stream of creeps (the knot and its hold, the catapult turned to face
south-west and its plank snapping up that way, the throw's arc along its facing, a second lying
stunned where it lands and getting up to walk on, both charge rings filling), `#lab=heli` at the evac Huey
down on a helipad laid on the open ground nearest the bench (clear of trees, rocks, water and sites), its door towards the camera, with a survivor standing by it for scale, and `&dist=11` brings the camera in.
`#lab=structs&plain&nohud&still` lines up one of each building on plain ground: the seven turrets
with some tracks bought, a run of wall with a corner, a shut gate and an open one, the generator
and the armory. `&fig=0`…`6` looks at a turret, `7` the walls, `8` the generator, `9` the armory
(`&dist=4&px=2` for a close-up at full fineness); `&hp=0.2` shows their damage and `&tier=3` the
generator's top tier. It needs `&plain`: without it the line-up stands inside the demo's base.
The demo (`#demo`) has both traps on 9 and 0 to place, and its host plays them as `traps.go` does,
less the wall test, so their sounds can be heard there; X turns a catapult being placed there too.
`#lab=art` is the reference line-up, to hold beside `docs/artdirection.png`: the picture's four
survivors (paramedic, mechanic, hunter, student) above five of the dead (walker, swarmer for the
crawler, spitter for the grabber, brute, runner), standing at rest where the picture has them, on
plain ground, at the picture's framing, with no HUD and no splash. `&fig=0`…`8` looks at one of
them (0 to 3 the survivors, 4 to 8 the dead). `#lab=loot` lines up every find in the world:
the wrecks, the supply crate, the pump and the shop counter, the plane's engine, the house's
fridge and the shrine, then the army's wrecks and the windmill (`&fig=16` the APC, 17 the
battle tank, 18 the crashed helicopter, 19 the windmill), unsearched along the top and searched below, with a survivor beside
every other one for scale and a dropped weapon of each kind at their feet; `&fig=N` stands at
survivor N. The expanse's sites follow: 20 to 29 the military base's pieces, 30 to 39 the
railway (a train on its track, laid apart north of the row), 40 to 44 the radio station and the
power line (bunker, mast, pylon, substation, three pylons wired), 50 to 52 the farmstead (barn,
silo, tractor) and 60 to 62 the wilds (cabin, lookout, digger). `#lab=places` is the map's
places themselves, as the demo lays them, each cut out with the ground round it (its trees, rocks
and water too where they are the place: the base, the quarry, the cabin, the farm, the church,
the lookout) and laid in rows on plain grass, with a survivor standing in front of each for
scale: the military base, the crashed plane, the substation and its pylons, the train on its
stretch of track, the quarry, the cabin, the farm, the radio mast, the church, the lookout, and
the APC, the crashed helicopter and the bus (the battle tank and the windmill come inside the
base and the farm; the demo lays no other wreck far enough out to cut). With no `&site` it
looks at all of them. `&site=NAME` (in a lab view or on `#demo`) points the camera at the first
site of that kind, from `&yaw` and `&dist` (by default about the place's size): a kind's number
or its name in `SITE_NAMES` (`web/src/demo/places.ts`: `base`, `plane`, `substation`, `loco`,
`digger`, `cabin`, `barn`, `mast`, `church`, `lookout`, `apc`, `heli`, `bus`, ...) or one of
`train`, `quarry`, `farm`, `radio`, `tank`, `armoury`; on `#demo` the haze then centres on the
view, not on the survivor back at the base. `&night` lights any lab view (places too) and the
demo at dusk from the first frame, as in a wave (the mast's beacons, the bunker's stairwell),
the camera where the day shot has it. Every lab view takes these:

| | |
|---|---|
| `&dist=N` | the view's size (the default zoom is about 18 on an 800 px high window, 25 on 1080p; a figure fills the height at 3) |
| `&yaw=N` | the camera turned N degrees round the figure: 90 and 270 the sides, 180 the back. The sun turns with the camera, so the light is the same from every side |
| `&still` | survivors stand at rest instead of posing, and after two seconds every pose, sway and flicker holds, so two screenshots are the same picture |
| `&plain` | the bench out on a flat stage in the picture's ground colours, with no terrain, props or loot |
| `&nohud` | the scene alone (also on `#demo`), and no splash |
| `&arch=N` | every survivor in archetype N's outfit (0 paramedic, 1 mechanic, 2 hunter, 3 student, 4 builder, 5 nurse, 6 biker, 7 farmer, 8 ex-soldier, 9 office worker) |
| `&gun=N` | weapon N in every survivor's hands (`#lab=h8&gun=2`: dual SMGs in place of dual pistols) |
| `&px=N` | the scene pixel's size on screen |

`#lab=kN` looks at creep kind N's idle column and draws that kind's row alone (no bigger kind's
row in front of it; `&with=M` stands kind M's row in the next one, so `#lab=k9&with=3` is a
mauler beside a brute), so `#lab=k3&still&plain&nohud&dist=5` is a brute at
rest and `#lab=h0&still&plain&nohud&arch=4&dist=4&yaw=180` a builder from behind. Nearer than the
default zoom a lab's scene pixel grows by as much as the view shrinks, so a close-up is the
game's 40-pixel figure enlarged, not a finer one; `&px=2` shows the model at full fineness.

`tools/shot.py '<hash>' screenshots/<name>.png` takes the screenshot: it loads the built client
(`./build.sh web` first) from `file://` in a headless Chrome of its own, waits (`--wait`, 22 s
by default; a lab view on `&plain` wants 40, more than its first frame, since its shaders build
late) and writes the PNG. `--size 1920x1080` sets the window,
`--frames N --every S` takes a run of them, `--keys` and `--click` press and click first,
`--eval` prints a JavaScript value, `--page` loads another build's `index.html` to compare
with. Each run is its own Chrome, so several can run at once. Headless Chrome loses its WebGPU
device, so always add `&webgl` (and `&vol=0`):

    tools/shot.py '#lab=art&vol=0&webgl' screenshots/art-lineup.png --wait 14 --size 1672x941
    tools/shot.py '#demo&nosplash&vol=0&webgl&phase=build' screenshots/art-demo.png

A shot that drew nothing (the fog's flat colour: the shaders still building) warns on stderr.
The places want `--wait 40`: they build every model the map has.

    tools/shot.py '#lab=places&site=mast&nohud&still&vol=0&webgl' screenshots/mast.png --wait 40
    tools/shot.py '#lab=places&site=mast&nohud&still&night&vol=0&webgl' screenshots/mast-night.png --wait 40
    tools/shot.py '#demo&site=substation&nohud&nosplash&vol=0&webgl&phase=build&weather=0' screenshots/sub.png --wait 30

`--list FILE` takes a run of shots, a line each: a name, then the hash (a `#` line, or ` #`
after the hash, is a comment). Each is written to `--out PREFIX` + name + `.png` (a directory
if the prefix ends in `/`), `--jobs N` at once, with this run's `--wait` and `--size`. The
default, 2, is what was measured safe on an 18-thread machine: twelve `#lab=kN&still&plain`
shots at `--wait 40` all drew with 2 at once (5 min) and lost one with 3 or 4; eight demo shots
at `--wait 30` all drew with 3 and lost 8 with 4; the thirteen places at `--wait 40` all drew
with 3. Each Chrome draws in software, so more at once only starves them all. A shot that
fails or draws nothing is named (`FAIL file:line name: why`) and the run exits 1.

The tool holds that limit across processes by itself: every run of it, single shots and
`--list` alike, from any worktree and any agent, takes one of two machine-wide slots (an
`flock` on a file in `/tmp/td-shot-slots-<uid>/`) before it starts its Chrome, and the rest
wait their turn, saying `shot: waiting for a Chrome slot` once on stderr. So `--jobs` is only
this run's threads; raising it no longer puts more Chromes on the machine, and a slow shot may
be waiting behind another agent's. A shot's `--wait` and timeouts count from its slot. A run
that dies or is killed frees its slot (the kernel drops the lock) and takes its Chrome down
with it. `TD_SHOT_SLOTS=N` sets the limit (and `--jobs`'s default) on a machine that holds
more; every run sharing the machine should be given the same value.

    tools/shot.py --list shots.txt --out screenshots/places- --wait 40

`window.tdDebug` (`web/src/debug.ts`, in the demo's bundle, so on `#demo` and `#lab` only) is
for measuring models. `tdDebug.tris(filter)` gives every model's triangles by name: `site:NAME`
and `site:NAME:open` (a place's or wreck's prop, as drawn), `base:yard` (the base's merged
buildings) and `base:NAME` (each of them alone: `armoury`, `hangar`, `watchtower`, ...),
`creep:NAME:near|far`, `hero:N`, `struct:NAME`, and `frame`, the last frame's. `--tris
[FILTER]` prints them. `tdDebug.feet(fig, secs)` measures where a figure's feet are against the
ground (y 0): a survivor's (`h0`) as drawn, every frame for `secs` (`--feet-secs`, 2 by default;
headless Chrome draws three or four frames a second), a creep's (`k3`) posed on the CPU from
its joint tables, as the shader poses it, over one walk cycle and at rest. Below -0.01 m a foot
sinks, above 0.03 it never touches. With `&still` a survivor stands at rest; without it the lab
plays its poses, crouches and falls included. `--feet [FIG]` prints it (the hash's figure by
default) and the samples; neither needs the picture drawn, so a short `--wait` will do:

    tools/shot.py '#lab=art&plain&nohud&vol=0&webgl' /tmp/a.png --wait 14 --tris base:
    tools/shot.py '#lab=k3&plain&nohud&vol=0&webgl' /tmp/k.png --wait 14 --feet
    k3: left foot min -0.008 m (on the ground), max 0.132; right foot min 0.008 m (on the ground), max 0.133; at rest left 0.000 right -0.014

`--each` with `--frames` runs `--eval` at every frame, printed after its PNG.

A map td made, rather than the demo's, is a real host looked at the same way: start one on a
seed with no browser and a home of its own (`HOME=/tmp/tdhome TAILDEFENSE_BROWSER=none ./td host
--seed 5 --port 7911`), take the "any browser" link it prints, and hand its address to `--url`
with the token first in the hash and `&cam=x,y,yawDeg,dist` after it to look anywhere on the
map (the site coordinates are in a test's log: `TestTheBaseAndTheRadioStationAreLaidSanely
-v`). A game has one tab: take its shots one after another, not side by side.

    tools/shot.py '#TOKEN&webgl&nosplash&nohud&cam=487,311,0,75' screenshots/base.png --url http://127.0.0.1:PORT/ --wait 60

Read the PNG enlarged with `magick in.png -crop 640x400+160+20 +repage -filter point -resize 200% out.png`.

`#lab=sound` puts the sound bench over it: every recipe in the bank and every set of recordings,
clicked (or Enter) to play as the game does, or the recipe, the recording or both alone (s, r, b),
at the level the game plays it and the volume on its slider. Recordings come in through
`web/src/sound/samples.ts`, whose head is the contract for adding a category; their sources and
licences are in `web/src/sound/samples/CREDITS.md`.
A real game cancels the browser's shortcuts, DevTools' among them, and asks before the page is
left; add `&dev` after the token in its URL to keep them (td's own Firefox profile has DevTools
off whatever the URL says).
