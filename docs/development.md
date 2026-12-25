# Development

Everything builds and runs in containers through `./build.sh`. Neither Go nor Node is installed
on the host. The README lists the targets.

## The build images

`build.sh` names the golang and node images by tag and digest (`name:tag@sha256:…`). So a tag
moved upstream cannot change what `td update` builds with on players' machines. The tag is only
for readers. The digest must be the multi-arch index's, from which arm64 and amd64 each pull their
own image. It must not be one platform's manifest (what `podman image inspect`'s RepoDigests may
show).

To bump an image:

1. Hash the tag's raw manifest.
2. Check that the manifest is an index. These commands do both:

   ```sh
   skopeo inspect --raw docker://docker.io/library/golang:1.27-alpine | sha256sum
   skopeo inspect --raw docker://docker.io/library/golang:1.27-alpine | grep -o '"mediaType":"[^"]*index[^"]*"' | head -1
   # or: docker buildx imagetools inspect docker.io/library/golang:1.27-alpine (its Digest line)
   ```

3. Put `sha256:<hash>` after the tag in `GO_PIN` or `NODE_PIN` in `build.sh`.
4. Run `./build.sh check`. A change of Go version that plays differently shows in the golden game.

`TAILDEFENSE_GO_IMAGE` and `TAILDEFENSE_NODE_IMAGE` still take any reference, to try an image
first.

The image a bump replaced does not stay for good. Each successful run with a pin records the pin
in `~/.cache/taildefense-images`. The record holds one file per engine and image, shared by every
checkout and every `td update` of the user. `TAILDEFENSE_IMAGE_RECORD` moves it. A later
successful run with a different pin removes a recorded image that no build has used for three
days. So a player's old pair goes at the first `td update` three days after the last one that
used it. A bump's branch and main can build side by side without removing each other's image.
Only what td pulled can go, and only while nothing else needs it:

- Only a pin is recorded, never an override. When it reads the records, td keeps only one that
  holds a pin's shape (`docker.io/library/golang` or `node`, a tag, a sha256 digest). It deletes
  any other, so a hand-edited record cannot name an image to remove.
- The image must carry no tag. Pulled by digest, it has none. So a tag such as
  `golang:1.27-alpine` marks another project's image, or an older td's that pulled by tag. No
  digest of another repository may know the image either. And no container may come from it,
  running or stopped, td's or not.
- td removes it with a plain `rmi` of `repository@digest`, never `-f` and never a prune. So the
  engine still refuses an image that a container starts using meanwhile. An image kept stays
  recorded, and td tries it again three days later. No image, kept or removed, fails the build
  or prints more than the one line saying it went.

The one case it cannot tell apart: another project pins the very same digest with no tag and
holds no container. That project pulls the image again on its next run. `td uninstall` removes
the recorded images the same way, the current pins included (`docs/settings.md`).

The containers see the checkout read-write but its `.git` read-only, since the host stamps the
commit. `npm ci` runs no install scripts. Only the Go container mounts the compiler cache and the
host's Go module cache. The module cache is writable because Go fills a cold cache there. The
Node container gets a home of its own, `.gocache/node`, for npm's cache.

## The voice tools

Python tools in `tools/voice/` build the taunt lines, and those tools run in a container too.
`tools/voice/README.md` describes each tool and each line's script. `<scratchpad>` stands for
any folder outside the checkout. Run a tool this way:

```sh
./build.sh voice measure <scratchpad>/clip.wav --json <scratchpad>/clip.json
./build.sh voice lines/turtles
```

Run the command in the bare form `./build.sh voice ...`, with no variable before it.

The image comes from `tools/voice/Containerfile`: Fedora with Python 3.12 and ffmpeg 9.0.3
with LAME 4.0, every version pinned. The shipped MP3s name both versions in their header, so a
different ffmpeg changes their bytes. `build.sh` builds the image on first use and tags it
`localhost/taildefense-voice:<checksum of the Containerfile>`. A changed `Containerfile`
builds a new image. A successful run records its image in `.voicecache/images`, and removes a
voice image that no run has used for three days.

The image holds no Python packages and no models. `.voicecache` in the main checkout holds
them, beside `.gocache`, and a git worktree uses the main checkout's copy by itself:

- `venv-<stamp>`: exactly the packages in `tools/voice/requirements.lock`, each checked by
  hash. Each `requirements.lock` and image gets its own folder. A run removes the others after
  three days unused.
- `voices`: the two Piper voices, fetched once and checked against their SHA-256.
- `hf`: the whisper models, fetched once.
- `pip`: pip's download cache.

`TAILDEFENSE_VOICECACHE` moves the folder. `build.sh` reads each absolute path among the
arguments, also after an option's `=`:

- It rewrites a path in the checkout to its place in the container.
- It mounts the folder of a path outside the checkout at the same path, once.
- It refuses `/`, your home, its parent, the dot-folders in your home and paths with a space.

The container runs with SELinux labelling off, so `build.sh` does not relabel those folders.

The first run builds the image, fills the venv and fetches the models. It took about five
minutes here and uses 3.2 GB: 1.6 GB of image and 1.6 GB of `.voicecache`. Later runs start
in a few seconds.

## How check runs the Go tests

`./build.sh check` runs the Go tests through `tools/gotest.sh`. The tests of `internal/game` run
one after another, so the script deals them into 16 parts. Each part is a `go test` of its own.
At most eight parts run at once, beside the other packages. An `ok` or `FAIL` line of
`internal/game` names its part.

A test in `internal/game` must not depend on a test before it: the two can be in different parts.
`./build.sh test` still runs each package whole, with Go's limit of ten minutes a package.

## Pictures of the launcher

`tools/termshot.py` renders terminal frames as PNG images, so an agent that cannot see a terminal
can look at the launcher. It needs Python 3 with Pillow and a built `./td` (`./build.sh build`).
It runs `td frame` with colour forced on, reads the colour codes and draws each cell itself. The
block characters become exact rectangles, so half-block art has no seams.

```
python3 tools/termshot.py --frame "--view menu --width 120 --height 36" -o screenshots/termshot-menu.png
python3 tools/termshot.py --strip "--view splash --width 100 --height 30" --at 0.2,0.5,1.1 -o screenshots/termshot-splash.png
python3 tools/termshot.py --ansi a.txt b.txt --labels a,b -o screenshots/termshot-ab.png
python3 tools/termshot.py --theme marko --frame "--view menu" -o screenshots/termshot-marko.png
```

- Several `--frame` options, or several `--ansi` files, make one contact sheet with a label under each frame.
- `--cols` sets the sheet's columns. `--scale WxH` sets the cell size in pixels, 10x20 by default.
- `--theme` passes `--theme` to `td frame`. `--bg` and `--fg` set the colours of unstyled cells.
- `--at` works on every view: seconds into the splash, or the watch's seconds on any other view.
- The tool exits with an error when `./td` is missing or a frame is empty.

Three test flags write frames as ANSI text for `--ansi`:

- `./build.sh go test ./internal/tui/scene -scenedump DIR` writes the watch's scenes.
- `./build.sh go test ./internal/tui -motiondump DIR` writes the launcher's motion frames.
- `./build.sh go test ./internal/tui -joinshots DIR` writes the Join screen's states. `-jointhemes a,b` picks the themes.

## Playtests

`internal/playtest` plays whole games with nobody at the keys. Its bots are `netplay.Bot`, the
same ones `--bots` puts in a hosted game. They shop, build, loot, fight, rebuild what falls in a
wave (H), revive and taunt, also aboard the evac Huey and left behind as it flies off. They do it all through the host's own command path (`netplay.Exec`).
Each bot and playtest survivor joins with a different taunt setting in turn: the default, every
line, one line and none. The one line is `loot`, the last, so the mask's highest bit crosses the
wire. So the replica check covers each. A bot's taunt picks one of its own lines two times in
three, as the taunt wheel does, and the random line otherwise. The pick takes no draw from the
bot's dice. The fuzzers also send lines that are off and lines past the last.

Flares are played too:

- A bot buys them only on a difficulty with a night, and carries two at most.
- At night it drops one when three of the dead near it are out of the team's sight.
- The soak fails if no bot dropped a flare in any game.
- `TestRandomCommandsBreakNothing` fails if a seed drops no flare, or has none refused.

After every tick the playtest:

- checks the world's invariants (`game.World.Check`);
- rebuilds a client replica from the wire to see it agrees;
- fails a wave that won't end;
- fails a game whose end changes once it is over.

Most games hold the generator (`Session.Hold`): it is mended before every tick. On the tick the
evac Huey leaves it is down to nothing instead, so each evac tries that its end stands.

A game is its seed and its command log, so it replays tick for tick.
`TestBotsFindTheMastAndCarpetBomb` (`carpet_test.go`) has bots unlock, buy and call carpet
bombing.
The fuzzers play radio games too: the radio open, or the Huey already called.

One soak game in four is played in a storm (`Session.Storm`), so lightning strikes all game long.
Half of the seeds of `FuzzCommands` have a storm break over the shrine as the commands begin.
`TestLightningAsATeamLeaves` has a survivor leave on the tick the lightning strikes.

The bots of the other playtests ready on their own near a break's end, the soak's and the golden
game's included. `TestLiveBotsHoldNoBreak` (`livebots_test.go`) plays the bots of `--bots` beside
a person who readies at once. It fails if a break then runs on for more than 2 s.

`internal/playtest/testdata/golden.txt` keeps the golden game's world hash. Any change to how the
game plays fails it until `./build.sh golden` rewrites it, so the diff shows the change was
intended. The same target runs the tests named `Golden` in `internal/playtest`, `internal/tui`,
`internal/game` and `internal/web` with `TD_GOLDEN=update`. So it also rewrites:

- the launcher's golden frames;
- the walk prediction's fixture (`web/test/predict-fixture.json`);
- the page's frame fixture (`web/test/frame-fixture.json`, `TestGoldenFrameFixture`). That is a
  frame td encodes for the page with every field at its extremes, which `web/test/frame.mts`
  reads back.

It then lists what changed.

`web/test/baseline.json` does the same for the survivors' motion. It keeps the numbers that
`hands.mts`, `clip.mts`, `fluid.mts`, `figures.mts` and `twist.mts` measure in `check`. A test fails when a
number gets worse than its baseline by more than its tolerance. This also applies to scenes with
the tag `report`, whose limits do not fail. Every number is better when lower:

| Number | Tolerance |
| --- | --- |
| A depth or a distance in mm | 0.5 mm |
| A distance in cm | 0.5 cm |
| An angle | 1 degree |
| A count of frames, pops or findings | 2 % of the baseline, at least 3 |

A test that does better prints `better than baseline` and the numbers. A deliberate change
rewrites the file:

1. Run `./build.sh web-baseline`. It runs the four tests with `TD_BASELINE=update` and shows
   whether the file changed.
2. Commit `web/test/baseline.json` with the change, so the diff shows what the change did.

The file holds the run that `check` makes. With `--full` or `--scene`, a test compares only
the numbers of each scene, and `web-baseline` does not record them. A key that starts with
`all` is a worst or a count over the whole run.

The golden game holds on amd64 and arm64 alike because `./build.sh` compiles with
`-gcflags=all=-d=fmahash=qn`. Without it, arm64 would fuse `a*b+c` into one rounding and play a
slightly different game. A bare `go test` on arm64 fails `TestProductsAreRoundedOnTheirOwn` to
say so.

A soak failure, a stuck wave included, prints a `TD_SOAK_ONE=seed,diff,players,waves,kit` line
that plays that game again. A game played with a WIPE rule of the host's gets a sixth number, the
rule: 0 by difficulty, 1 over, 2 respawn. A radio game gets a seventh, the evac: 0 pad, 1 radio.
A radio game needs all seven. A game with a `SECOND_LOOT` other than the default gets an eighth
number: 1 is always, 2 is off. It needs all eight. The soak also plays:

- Brutal with `respawn`;
- Easy with `SECOND_LOOT always`, and Hard with it `off`, where no deeper search may happen;
- the armed Normal game with `over`;
- an armed Normal game with `EVAC radio`, and every fourth random game: the bots must open the
  radio, call the Huey from the mast, reach the pad and get out. On the way the caller walks
  past a creep it cannot see. At the mast it walks at one until its light shows it;
- a 15-wave game to the evac (`TestSoakAFifteenWaveGameToTheChoppa`, soak only).

The bots alone never get far enough to hold the late game's weapons, so some games are armed
(`playtest.Kit`, `kit.go`). Kit k walks every survivor to the armory. There it buys through
`netplay.Exec`:

- every gun the armory sells, every track full and evolved (both branches of each gun between
  two survivors);
- every ability and gear. An odd kit's team has found the radio mast, so its airstrikes are
  carpet bombing. An even kit's team has not, and may find it;
- as many flares as fit.

Survivor i also gets blade `(k+i)%7` of `Blades`, granted as a shrine gives it (half the time a
pair, or tempered). The kit then buys it up and evolves it. Each survivor ends in one of seven states: katana or
greatsword in either evolution, the greatsword with Worldbreaker on either, or no blade.

The bots build no catapult pit. Where a way in passes a lake, the kit builds one there that throws
into the water (`CatapultByWater`, `water.go`). `TestACatapultByWaterDrownsAWave` plays two waves
with one.

The bots build no bait pit either. The kit digs one just outside the walls, where most ways in
pass (`BaitByTheGate`, `bait.go`). `TestABaitPitTakesAMaulerWithItsHandsFull` has one take
maulers that hold a survivor. A soak game logs how many survivors a bait pit freed.
`World.Check` fails when a survivor is held by no living creep, by one in a trap, or by one out
of reach.

In an armed game:

- the ultimate meter also fills every 10 s of a wave;
- the weapon in hand changes every 15 s (the blade more often than not);
- the kit sets heavies (brutes, maulers, abominations) down near the survivors early in each
  wave, and on Worldsplitter's cracked ground. There a mastered blade breaks their slams.

The kit sets heavies down only while the wave's queue still has creeps to come. It sets them only
on ground `World.WaveGround` allows: inside the fronts' box, open, with a way in. That is the
rule the wave's own queue places by. So a heavy cracked out of the ground at the map's far edge
late in a wave cannot hold it past the clock.

A wave that does not end in 6 minutes lists what is left and marks the creeps the kit set down.
It also says when they are all that is left: that stall is the playtest's, not the game's.

The bots seldom reach the yards' rules, so `TestTheYardsRulesArePlayed` (`yards_test.go`) plays
them over the wire. It runs in `./build.sh check` and adds about 16 s. On a map that drew each
yard, a survivor does these things:

1. It drops the crane's hulk on three of the dead.
2. It lets the logs go down a lane holding three of the dead.
3. It lights the fair, searches a booth and switches the fair off.

`World.Check` holds on every tick. A bot then plays the game on for a wave.

The soak's regular games open no shrine altar. `TestBotsTakeAShrineTogether` (`shrine_test.go`)
does, with armed bots in four games of two or three survivors. It fails if fewer than two of the
altars open to two bots. In every playtest, a team's altar that opens to one survivor is an error.

The soak's short set has three armed games: on Hard and Brutal at night, and on Normal. It
asserts that:

- every blade was swung evolved, its ultimate fired and its art used;
- a survivor with each blade took a gun in hand while its art was under way;
- Worldbreaker fired;
- every gun fought evolved;
- a survivor called a carpet bombing run.

Half of `TD_SOAK=n`'s games are armed with a random kit. Each game logs its replay line as it
starts (stderr without `-v`). A stack overflow kills the test binary but still names its game:
`playtest.play(…, {seed, diff, players, waves, kit})` in hex in the trace.

`FuzzCommands` and `TestRandomCommandsBreakNothing` send every op (`netplay.NumOps` stays one past
the last). Player 0 is the host for a change of difficulty or a longer game. A restart is
refused. The seed picks a kit to arm the fuzzers' survivors. The second survivor has its evolutions
taken off, so evolving lands too. The seed also picks the difficulty, so the fuzzers play the
night as well. They also have a survivor leave and come back (`playtest.OpAway`, logged and
replayed like a command). The host refuses what an away player sends, as the server would.
`FuzzCommands` starts with the third survivor down, and one of its seeds has the other two
drop out. Every playtest fails when a wipe ends the game on a tick nobody went down.
`TestTheLastSurvivorUpDropsOut` drops the last bot standing on Hard, then lets a real wipe end
the game. The random commands aim a wall at a teammate now and then, so they try building on
someone. The seed can also leave a destroyed wall's outline where each weapon art lands, for
Rebuild all to put up under it. `TestRandomCommandsBreakNothing` also begins a weapon art now
and then. Half the time a survivor switches weapon under it, and half the time a wall is rebuilt
in its way. The test also asks for carpet bombing while it is locked. Halfway
through, it unlocks it, so it gets bought and called.

## Bad networks

`./build.sh netsim [s]` plays a real host to a client through `internal/netsim`'s proxy, for s
seconds (10 by default) per case. The cases are 0, 40±10 and 120±30 ms, each with 0, 1 and 3%
loss, applied each way. It tables:

- frame gaps (p50, p99, max);
- stalls of more than 100 ms (three ticks);
- the round trip of an echo sent behind the player's steering.

A last pair plays a phone's hotspot: 65±20 ms each way and losses in bursts (`Profile.Burst`,
two state). It adds a 2 s outage both ways a quarter of the way in (`Profile.Outages`). Its
columns:

- `max out`: the longest gap outside the outage;
- `on udp`: the share of the case frames came over UDP;
- `switch`: how often they moved.

`TestNetcodeSoundbite` runs with it. A player sends a full soundbite up a link of 384 kbit/s
(`Profile.Bandwidth`). That takes 21 s, longer than the host's idle wait of 15 s. The player must
stay in the game, and the host must get the soundbite.

Both are skipped unless `TD_NETSIM=1`, so `check` stays fast. There,
`internal/netplay/slowlink_test.go` covers the slow link with shorter waits, in both directions.

The proxy needs no hooks in the game. Point anything at `netsim.Listen(target, up, down, seed)`
and connect to its `Addr()`. TCP cannot lose a byte. So on TCP a loss holds its direction for a
retransmit timeout (`Profile.RTO`, at least 200 ms), and everything behind it waits. That is what
a player on TCP sees. `netsim.ListenUDP` drops for real and can reorder, for a datagram
transport.

To shape the real thing, a hosted game and a browser, use the OS. On Linux, netem shapes what
leaves an interface. On `lo` both directions leave it, so a round trip pays the delay twice:

```
sudo tc qdisc add dev lo root netem delay 40ms 10ms loss 1%
sudo tc qdisc change dev lo root netem delay 120ms 30ms loss 3%
sudo tc qdisc del dev lo root
```

Over the tailnet use `dev tailscale0` the same way. It shapes only what this machine sends. For
both directions, shape the other machine too. The jitter netem adds reorders packets, which TCP
puts right at a cost. The proxy never reorders a stream.

On macOS, use dummynet through pf on the game port 7787, for TCP and the UDP frames both. It has
no jitter. Loading rules from stdin replaces pf's main ruleset until you load `/etc/pf.conf`
again:

```
sudo dnctl pipe 1 config delay 40 plr 0.01
sudo dnctl pipe 2 config delay 40 plr 0.01
printf 'dummynet out proto { tcp udp } from any to any port 7787 pipe 1\ndummynet out proto { tcp udp } from any port 7787 to any pipe 2\n' | sudo pfctl -f -
sudo pfctl -E    # prints a token
# undo:
sudo pfctl -f /etc/pf.conf && sudo dnctl -q flush && sudo pfctl -X <token>
```

## The client

The client source is in `web/` (TypeScript, three.js 0.188 with `three/webgpu` and TSL,
camera-controls, esbuild). `web/PROTOCOL.md` is the contract between `td` and the page.
`docs/game-design.md` records the game design decisions and why they were made.

`./build.sh check` type checks the client twice:

- `web/tsconfig.json` covers `web/src` only. esbuild reads this file too, so keep `strict` and
  `target` in it.
- `web/tsconfig.test.json` covers `web/src` and `web/test`, with the newer library that Node has.
  Node runs the tests without a type check of its own.

`web/test/node.d.ts` declares the few names of Node that the tests use, in place of
`@types/node`. If a test needs another name, add it there.

Open `internal/web/dist/index.html#demo` straight from disk for a self-running demo with a fake
host. The hash takes more:

- `#demo&webgl` forces the WebGL 2 path.
- `#demo&creeps=8000` stresses it.
- `#demo&evac` plays the end: the evac Huey flying in to the helipad, boarding (E), lift-off and
  the field report.
- `#demo&evac=radio` plays a radio evac. The radio is open and the waves go on. Press E at the
  mast to call the Huey to the military base's helipad.
- `#demo&evac=radio&deadline=25` gives the radio 25 seconds. The top bar turns urgent in the
  last 30. The end is the report of a game nobody radioed out of.
- `#demo&evac=radio&called` starts with the Huey called. It lands 22 seconds later and waits
  120 seconds on the pad.
- `#demo&lag=120` delays commands, frames and acks by half that each way. Use it to watch
  the survivor's WASD prediction at work (F3's `pred` line). The demo walks a steered survivor with
  the same `predict.ts` code and acks numbered commands as the host does.

`#demo&evo=3.1` gives every survivor that evolution, as "weapon.branch" (comma separated for
more). 3.1 is the Anti-Materiel rifle, and 6 to 8 are the crowbar, katana and greatsword. The
demo puts the last one in your hands, its tracks bought to 12 levels. It fires each evolution's
own rounds with the plain gun's numbers. Branch 0 carries the weapon unevolved. A third number
sets each track's level instead of 3. So with `&armory` the weapons tab shows every state of an
evolution, with the real descriptions:

| Hash | The weapons tab shows |
|---|---|
| `evo=5.0.2` | locked (8 of 12) |
| `evo=5.0&gold=9000` | ready to choose (`gold=3000`: short of it) |
| `evo=5.1` | taken |
| `evo=8.1&gold=9000` | a greatsword whose Worldbreaker waits for full tracks |
| `evo=8.1.5&gold=9000` | one that can buy it (`gold=1000`: short of it) |
| `evo=8.1.5&breaker` | one that owns it |

`&blades&evo=6.0.2,7.1,8.1.5` does the same in a blades game, the blade chosen. The demo itself
does not evolve a weapon when asked.

The night:

- `#demo&dark=6` plays at night with that sight, as hard does.
- `&cone=11` adds a flashlight with that beam: brutal's night, where only what is lit shows
  (`#demo&dark=3&cone=11`).
- `&found=x,y,r` starts such a night with a disc of ground the team has already found. The disc
  centres on tile x, y, r tiles across the radius, as the host's welcome brings a late joiner's
  map. `#demo&dark=3&cone=11&found=190,150,14&cam=183,145,0,40` shows found ground as
  silhouettes beside ground nobody has seen.
- `#demo&fog&dark=6&evo=3.1` (`&fog` turns the fog of war on) shows the rifle's thermal vision once you walk out of the lit base.

The demo starts in a wave, so this is night. With `&phase=build` it is a break: the day hard and
brutal have between waves (found ground daylit, never seen black). `&night` keeps it night from
the first frame, even with `&phase=build`.

The demo plays sound at 70 after the first click. `#demo&vol=0` silences it and `#demo&vol=40`
sets it. `#demo&music=30` sets the music (50 by default). From disk the music plays outside Web
Audio, since a browser gives Web Audio only silence from file://. So it fades but gets no filter.
Served by td, it gets both. F3's `music` line shows the track wanted, the wave's intensity and
each fade.

More of the demo's hash:

- `#demo&reticle=off` hides the ground reticle, and `#demo&reticlesize=200` sizes it (100 by
  default).
- `#demo&searched` starts with every place out there searched. The props stand open and the
  radio mast's beacons are on. The crane's hulk lies dropped and the log pile is let go.
- `#demo&route` holds L until a real L comes up: the creeps' way in drawn on the ground, and its
  line over the action bar.
- `#demo&wheel` holds J until a real J comes up: the taunt wheel open in the middle, with the
  pointer at `&mouse`. `#demo&wheel=168` also moves the pointer 120 px, 168 degrees clockwise
  from the top, so a slice is lit.
- `#demo&taunts=all` gives your survivor every taunt line. It takes `all`, `none` or a mask in
  hex, such as `3fff`. The default is the default lines, 12 of 14.
- `#demo&favourite=scum` makes that line your favourite, which a double tap of J shouts. It takes
  a line's name.
- `#demo&gateopen` opens the base's east gates in the frames, so the route has a way in: orange
  dots and the tiles walked. The demo's creeps walk as before.
- `#demo&waiting` starts before wave 1 as a real host does, with no clock until you ready. The
  top bar says who it waits for, and the banner under it how many are ready. The demo draws the
  opening's fence, and you walk into it as on a host.
- `#demo&altar&site=shrine` shows a shrine north of the base, where Mira kneels alone and waits
  for another hand. Press E on its altar to open it with her. With `#demo&altar=you` you wait,
  and a teammate comes after eight seconds.
- `#demo&firstrun` opens the first steps (a real game shows them once per machine).
- `#demo&phase=over` opens the field report.
- `#demo&drop` calls a supply Huey at the start. Its crate lands east of you about 14 seconds
  later.
- `#demo&flare` lights a flare beside you. `&flare=5` holds one at 5 seconds left.
- `&xmas` makes every supply crate a Christmas present, on `#demo` and in `#lab=huey`. `&xmas=0`
  keeps the olive crate. Without the flag, the player's date decides: 14 to 26 December.
- `#demo&fixwait=42` starts with the team waiting 42 s for Rebuild all, as after a rebuild.
- `#demo&corewait=3&corehp=0.5&sel=struct:0` starts with the generator just hit. Its Repair
  button waits 3 s. The demo's creeps start the wait again with each hit.
- `#demo&help`, `#demo&menu` and `#demo&score` open the windows.
- `#demo&armory` opens the armory. `#demo&armory=abilities` opens it on a tab: `weapons`, `gear`
  or `abilities`.
- `#demo&offer` starts with a find of two weapons up, the shotgun or the rifle. Its clock waits
  for a pick.
- `#demo&wounds=2` gives you two wounds.
- `#demo&carpet=locked&armory=abilities` shows the locked "???" row under the level 3 airstrike.
- `#demo&carpet=open&armory=abilities&gold=9000` shows carpet bombing unlocked and ready to buy.
- `#demo&carpet=run` calls a carpet bombing run every six seconds, the first at once.
- `#demo&carpet=held` gives you carpet bombing to call yourself, with V and a click.
- `&aim=3` starts with the airstrike being aimed, and `&aim=1` the grenade. Add `&mouse=x,y` to
  place the aim. The airstrike's line needs `&carpet=held`.
- `#demo&score&churn` keeps the standing changing. Every second the teammate with the fewest
  kills goes past the one with the most. A give pressed meanwhile shows whether the Tab window's
  cards hold their places, and whether the press shows as taken. The cards should hold: a press
  on mira's card gives to mira. `tools/shot.py` with `--eval` can press one
  (`dispatchEvent(new PointerEvent('pointerdown', …))`) and read the cards back.
- `#demo&blades` is a blades game whose survivor has yet to choose, so it opens the blade picker.
  Pick with 1, 2, 3, a click, or the arrows and Enter.

The demo and the lab are a bundle of their own, `demo.js`. The page fetches it only for `#demo`
and `#lab`.

F3's lines:

- The first line is the renderer. On WebGL2 it also says why:
  - `forced: #webgl`;
  - `GPU device lost at start`: the WebGPU device died at its trial frame (below);
  - `forced: GPU device lost earlier`: this browser lost its WebGPU device in the last 30 days;
  - `no navigator.gpu`: the browser has no WebGPU;
  - `no adapter`: it has, but gives none (turned off or a blocklisted GPU);
  - `WebGPU failed: …`.
- `draws` and `tris` count every pass of the frame, the sun's shadow included.
- `detail` is the detail governor: its level of 5, `auto` or `pinned`, and what its last step
  did. It also gives the creeps drawn in the near and the far model, and where the far one
  starts. `#demo&detail=N` pins a level (0 is full detail). `#demo&creeps=8000&cam=a,a,a,60` is a
  big horde from far up to measure with.
- `sound` shows the voices playing and the most at once, and the sounds dropped and taken over
  since the last frame. It also shows the output's peak in dBFS and the compressor's pull in dB.

Some browser and driver pairs lose their WebGPU device at the first frame. Chrome 159 on Linux
with an NVIDIA card is one. The page finds that out behind the splash (`web/src/gpu.ts`):

- After WebGPU starts, the page draws one trial frame and watches the device for 200 ms.
- When the device dies in that time, the page goes on with WebGL2, without a reload.
- When the device dies later, the page reloads on WebGL2.
- When the page is on WebGL2 and loses its context (a driver reset, a suspend), it reloads too.
  It holds nothing against WebGPU.
- When the same tab loses the context again within two minutes, the page does not reload by
  itself. A cover with a reload button stops the loop. `td.webgl-lost` in `sessionStorage` holds
  the time of the last loss.
- The flag `td.webgpu-proven` names a browser version that passed. It skips the trial.
- The flag `td.webgpu-failed` names a browser version that lost its device, and when. For 30 days
  that browser starts on WebGL2, in later games too.
- td keeps both flags in its prefs file, as `PAGE_WEBGPU_PROVEN` and `PAGE_WEBGPU_FAILED`. The demo
  keeps them in `localStorage`, under the flag's own name.
- Each flag holds one browser, the last one to pass or fail on this machine.
- To try WebGPU again, delete the `PAGE_WEBGPU_FAILED` line, or the demo's key.
- `#demo&losefirst` destroys the WebGPU device at the trial frame, and records nothing.
- To lose the context on `#demo&webgl`, run this in the page's console:
  `document.querySelector('canvas.view').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()`.

The demo leaves the sound engine at `window.tdSound`, for a browser test to read. Its
`synth.plays`, `drops` and `steals` count every sound by name. A musical cue counts as
`cue:<name>`.

F3's link lines, all in ms:

- `ping`: the last round trip to the host, its average and its p99 over a minute. It also gives
  echoes lost and how packets reach the host (`direct`, `DERP fra`, `relay`, `local`).
- `ack`: the last command's time to its ack, and the p50 and p99 over 10 s.
- `arrv`: how frames come from the host, and the gaps between them reaching td over 10 s (33 when
  all is well). The way is `udp`, or `tcp` with why. td's terminal notes each change.
  - `(udp off)`: either side has `TAILDEFENSE_NO_UDP`, or the host has no UDP socket.
  - `(udp: trying)`, and after 5 s `(udp: no answer)`: the host has never answered a hello.
  - `(udp: starting)`: between the answer and the first datagram.
  - `(udp: lost, retrying)`: frames came over UDP and fell back.
- `host`: the host's tick spacing p99, the frames it dropped for this player and the keyframes it
  resent after them. It also gives the deepest the player's queue got, of its depth.
- `page drop`: the frames td dropped for a slow page. With four waiting it drops the oldest, so
  the page goes on from the newest.

The demo has no link: those lines show `-`.

`#lab` is the animation bench: every creep kind walking, idle, attacking, hit, burning, asleep and
dying, beside the survivors' poses. Its views:

- `#lab=0`…`#lab=11` looks at one creep row.
- `#lab=h` looks at the survivors, and `#lab=h0`…`#lab=h20` at one of them.
  `#lab=h19` is the AWM and `#lab=h20` the grenade thrower.
- `#lab=legend` looks at the legendary blades. It shows the katana's combo, a pair of katanas and
  Flash Draw. It then shows the greatsword's combo with its follow-through, Skyfall,
  Worldsplitter and Worldbreaker, and the evolved blades.
- `#lab=crowbar` looks at the crowbar's Home Run, plain and Bonebreaker's, out in the open past
  the others.
- `#lab=fx` looks at the turret evolutions' shots (a napalm missile bursting, an arc web).
- `#lab=sniper` looks at the base's sniper tower, fully upgraded. It fires into a big creep
  pacing outside the wall every 1.45 s, its fastest reload. It shows the rifle's recoil and
  settle, the muzzle blast and dust, and the laser cutting out at the shot and coming back.
- `#lab=awm` looks at a survivor with a Rifle evolved into Anti-Materiel, drawn as the sniper
  tower's AWM. It fires at its rate and holds each heading for three rounds.
- `#lab=evo` looks at the guns' twelve evolutions in two columns: branch 1 left, 2 right, a row a
  gun from the pistol down. Each fires east at its rate with its own round. The Tank Buster's
  burst and a Hellfire flare-up come at the end. `&fig=0`…`11` (weapon × 2 + branch − 1) looks
  at one.
- `#lab=huey` looks at a supply Huey hovering over open ground, its door gunner sweeping round
  it. The gunner pauses each lap, to see the gun go back to rest.
- `#lab=huey&crate=chute` holds the supply crate halfway down under its chute.
  `#lab=huey&crate=down` shows the crate on the ground, with no Huey and no smoke.
- `#lab=traps` looks at a bait pit and a catapult pit going off on a loop over a stream of
  creeps. It shows the knot and its hold, and the catapult turned to face south-west. Its plank
  snaps up that way, and the throw's arc runs along its facing. It throws three creeps, and each
  lies stunned for 1 s where it lands, then gets up and walks on. Both charge rings fill.
- `#lab=fogglow` looks at gunfire and explosions lighting the weather fog. A teammate fires in the
  middle of the picture, in a bank that hides them from you. Its options are below.
- `#lab=traps&water` puts the catapult on a lake shore, facing the water. What it throws goes
  under with a splash.
- `#lab=hb&scene=NAME` plays one bench scene on a loop (below). Survivor 0 plays it alone.
  Each blow takes 6 of its 100 health, or what the scene takes (`react-hit-heavy` takes 30).
  The health comes back 1.2 s after the last blow, so a light hit and a heavy hit differ.
- `#lab=heli` looks at the evac Huey down on a helipad, laid on the open ground nearest the
  bench. The pad is clear of trees, rocks, water and sites. The Huey's door faces the camera.
  A survivor stands by it for scale. `&dist=11` brings the camera in.

`#lab=fogglow` takes these:

| | |
|---|---|
| `&fire=NAME` | what fires: `pistol`, `shotgun`, `smg` (the default), `minigun`, `rocket`, `grenade`, `airstrike` or `turret` |
| `&at=S` | holds the moment S seconds after the first shot. Without it the fire loops every 3 s |
| `&amt=N` | how thick the weather fog is, 0 to 1 (the default) |
| `&weather=N` | another weather by its number, 0 for clear |
| `&noglow` | the same picture without the glows |

With `&still` and `&at`, two shots of the same moment differ only in what the hash changes, and in
where an idle turret points. The weather fog takes 24 drawn frames to gather, so use a longer
`--wait` on a busy machine.
`window.tdAt` is the moment held, in seconds. Raise it from `--eval` to make a strip:

    tools/shot.py '#lab=fogglow&fire=grenade&at=0&still&nohud&vol=0&webgl' screenshots/glow.png --wait 45 --frames 8 --every 2 --each --eval 'tdAt += 0.1' --sheet

`#lab=structs&plain&nohud&still` lines up one of each building on plain ground:

- the seven turrets, with some tracks bought;
- a run of wall with a corner;
- a shut gate and an open one;
- the generator and the armory.

`&fig=0`…`6` looks at a turret, `7` the walls, `8` the generator and `9` the armory. Add
`&dist=4&px=2` for a close-up at full fineness. `&hp=0.2` shows their damage and `&tier=3` the
generator's top tier. The view needs `&plain`: without it the line-up stands inside the demo's
base.

The demo (`#demo`) has both traps on 9 and 0 to place. Its host plays them as `traps.go` does,
less the wall test, so you can hear their sounds there. X turns a catapult being placed there
too.

`#lab=art` is the reference line-up, to hold beside `docs/artdirection.png`. It shows the
picture's four survivors (paramedic, mechanic, hunter, student) above five creeps. The creeps are
a walker, a swarmer for the crawler, a spitter for the grabber, a brute and a runner. All stand
at rest where the picture has them, on plain ground, at the picture's framing. There is no HUD
and no splash. `&fig=0`…`8` looks at one of them: 0 to 3 the survivors, 4 to 8 the creeps.

`#lab=loot` lines up every find in the world:

- the wrecks, the supply crate, the pump and the shop counter;
- the plane's engine, the house's fridge and the shrine;
- then the army's wrecks and the windmill: `&fig=16` the APC, 17 the battle tank, 18 the crashed
  helicopter, 19 the windmill.

The unsearched ones stand along the top and the searched ones below. A survivor stands beside
every other one for scale, with a dropped weapon of each kind at their feet. `&fig=N` stands at
survivor N. The expanse's sites follow:

- 20 to 29: the military base's pieces;
- 30 to 39: the railway (a train on its track, laid apart north of the row);
- 40 to 44: the radio station and the power line (bunker, mast, pylon, substation, three pylons
  wired);
- 50 to 52: the farmstead (barn, silo, tractor);
- 60 to 62: the wilds (cabin, lookout, digger);
- 70 to 73: the small places (boathouse, survivors' camp, water tower, pump hut);
- 80 to 83: the scrapyard (fence, crane, car stack, yard office);
- 84 to 88: the fairground (fence, Ferris wheel, carousel, booth, generator);
- 89 to 92: the sawmill (fence, mill shed, tool shed, log pile).

The deck's places, from 70 on, stand on a second line north of the railway, so the yards stay on
the map. A yard's searched copy stands 13 tiles behind its fresh one, because a yard is up to 11
tiles deep.

`#lab=places` shows the map's places themselves, as the demo lays them. It cuts each out with the
ground round it and lays them in rows on plain grass. A survivor stands in front of each for
scale. The cut keeps the trees, rocks and water where they are the place: the base, the quarry,
the cabin, the farm, the church, the lookout. The places are:

- the military base, the crashed plane, the substation and its pylons;
- the train on its stretch of track, the quarry, the cabin, the farm;
- the radio mast, the church, the lookout;
- the APC, the crashed helicopter and the bus;
- the boathouse on its lake, the survivors' camp and the water tower with its pump hut;
- the scrapyard, the fairground and the sawmill, each yard with its parts.

The battle tank and the windmill come inside the base and the farm. The demo lays no other wreck
far enough out to cut. With no `&site` the view looks at all of them.

`&site=NAME` (in a lab view or on `#demo`) points the camera at the first site of that kind. It
looks from `&yaw` and `&dist` (by default about the place's size). NAME is a kind's number or its
name in `SITE_NAMES` (`web/src/demo/places.ts`: `base`, `plane`, `substation`, `loco`, `digger`,
`cabin`, `barn`, `mast`, `church`, `lookout`, `apc`, `heli`, `bus`, `boathouse`,
`survivorcamp`, `watertower`, `pumphut`, `scrapyard`, `crane`, `carstack`, `yardoffice`,
`fairground`, `ferriswheel`, `carousel`, `booth`, `fairgen`, `sawmill`, `millshed`, `toolshed`,
`logpile`, ...). It can also be one of `train`, `quarry`, `farm`, `radio`, `tank`, `armoury`. On `#demo` the haze then centres on the
view, not on the survivor back at the base.

`&night` lights any lab view (places too) and the demo at dusk from the first frame, as in a wave.
It shows the mast's beacons and the bunker's stairwell. The camera stays where the day shot has it. Every
lab view takes these:

| | |
|---|---|
| `&dist=N` | the view's size: the game's default zoom is about 18 on an 800 px high window, 25 on 1080p. A figure fills the height at 3 |
| `&yaw=N` | the camera turned N degrees round the figure: 90 and 270 the sides, 180 the back. The sun turns with the camera, so the light is the same from every side |
| `&still` | survivors stand at rest instead of posing. After two seconds every pose, sway and flicker holds, so two screenshots are the same picture |
| `&plain` | the bench out on a flat stage in the picture's ground colours, with no terrain, props or loot |
| `&nohud` | the scene alone (also on `#demo`), and no splash |
| `&arch=N` | every survivor in archetype N's outfit (the archetypes are below) |
| `&gun=N` | weapon N in every survivor's hands (`#lab=h8&gun=2`: dual SMGs in place of dual pistols) |
| `&px=N` | the scene pixel's size on screen |
| `&alone` | on `#lab=hN`: survivor N alone as the player, out in the open, with the camera following |
| `&mate` | a second survivor lies down 1.5 tiles ahead, where a revive order stops, for the revive. On `#lab=hb` it lies ahead of the scene's start; on `#lab=h…`, ahead of survivor 3 or the `&alone` one |
| `&from=D` | on `#lab=hb`: a walker stands D degrees round from the survivor's facing, 90 on its right. It strikes at each blow, and the survivor reacts away from it |
| `&taunt` | on `#lab=h…`: every survivor taunts on its pose, 1.6 s in every 3 s, and blades stop cutting till 2.4 s. Without it, only `#lab=h5` taunts |
| `&slow=F` | on any lab view: the page's clock at F of its speed. `&slow=0.1` slows a swing tenfold |
| `&fps=N` | the page's clock goes 1/N s each frame drawn, however long the frame took |
| `&freeze=T` | the clock holds at T s into the lab, at 60 frames a second without `&fps`. `tdDebug.step` moves it on |
| `&bones` | dots on the survivors' joints, axes on the hands and the grip. A foot's dot is green while planted |
| `&prof` | the console logs `Heroes.update`'s cost every 2 s, and `window.tdProf` keeps it |
| `&skinspike` | a skinned hand, five times life size, beside the view's middle |

`&bones` also draws the parts of the arm solve (`hero/hold.ts`):

- A magenta bar on each elbow shows the swivel pole: the way the solve turned the elbow.
- A cyan bar through each palm's target shows the grip axis that the hand closes round. The bar is white while the hand holds the grip fully.
- An orange tube shows each proxy capsule that the forearms keep out of. The weapons list no proxies yet, so none shows today.

The archetypes for `&arch`: 0 paramedic, 1 mechanic, 2 hunter, 3 student, 4 builder, 5 nurse, 6
biker, 7 farmer, 8 ex-soldier, 9 office worker.

`#lab=kN` looks at creep kind N's idle column and draws that kind's row alone. No bigger kind's
row stands in front of it. `&with=M` stands kind M's row in the next one, so `#lab=k9&with=3` is
a mauler beside a brute. So `#lab=k3&still&plain&nohud&dist=5` is a brute at rest, and
`#lab=h0&still&plain&nohud&arch=4&dist=4&yaw=180` a builder from behind. Nearer than the default
zoom, a lab's scene pixel grows by as much as the view shrinks. So a close-up is the game's
40-pixel figure enlarged, not a finer one. `&px=2` shows the model at full fineness.

`tools/shot.py '<hash>' screenshots/<name>.png` takes the screenshot. It loads the built client
from `file://` in a headless Chrome of its own. Run `./build.sh web` first. It waits, then
writes the PNG. `--wait` sets the wait, 22 s by default. A lab view on `&plain` wants 40, more
than its first frame, since its shaders build late. Other options:

- `--size 1920x1080` sets the window.
- `--frames N --every S` takes a run of them, S seconds of real time apart.
- `--frames N --step K` takes a run K frames of the clock apart. It needs `&fps` or `&freeze`.
- `--keys` and `--click` press and click first.
- `--eval` prints a JavaScript value.
- `--page` loads another build's `index.html` to compare with.

Each run starts its own Chrome, on its own port and with its own profile. At most two Chromes
shoot at once on the machine, and the rest wait for a slot (below). Headless Chrome loses its WebGPU device,
so always add `&webgl` (and `&vol=0`):

    tools/shot.py '#lab=art&vol=0&webgl' screenshots/art-lineup.png --wait 14 --size 1672x941
    tools/shot.py '#demo&nosplash&vol=0&webgl&phase=build' screenshots/art-demo.png

A shot that drew nothing (the distance haze's flat colour: the shaders still building) warns on stderr.
The places want `--wait 40`: they build every model the map has.

    tools/shot.py '#lab=places&site=mast&nohud&still&vol=0&webgl' screenshots/mast.png --wait 40
    tools/shot.py '#lab=places&site=mast&nohud&still&night&vol=0&webgl' screenshots/mast-night.png --wait 40
    tools/shot.py '#demo&site=substation&nohud&nosplash&vol=0&webgl&phase=build&weather=0' screenshots/sub.png --wait 30

`--list FILE` takes a run of shots, a line each: a name, then the hash. A `#` line, or ` #` after
the hash, is a comment. Each shot goes to `--out PREFIX` + name + `.png` (a directory if the
prefix ends in `/`). Every shot takes this run's `--wait` and `--size`. `--jobs N` sets how many of this run's shots
go at once, by default the number of slots. The run names a shot that fails or draws nothing
(`FAIL file:line name: why`) and exits 1.

Each Chrome draws in software, so more at once only starves them all. Two at once was measured
safe on an 18-thread machine, against three and four:

- twelve `#lab=kN&still&plain` shots at `--wait 40` all drew with 2 at once (5 min), and lost one
  with 3 or 4;
- eight demo shots at `--wait 30` all drew with 3, and lost 8 with 4;
- the thirteen places at `--wait 40` all drew with 3.

The tool holds that limit across processes by itself. Every run of it takes one of two
machine-wide slots before it starts each Chrome. That holds for single shots and `--list` alike,
from any worktree and any agent. A slot is an `flock` on a file in `/tmp/td-shot-slots-<uid>/`.
The other runs wait their turn, saying `shot: waiting for a Chrome slot` once on stderr. So
`--jobs` is only this run's threads. Raising it no longer puts more Chromes on the machine, and a
slow shot may be waiting behind another agent's. A shot's `--wait` and timeouts count from its
slot. A run that dies or is killed frees its slot (the kernel drops the lock). It takes its
Chrome down with it. `TD_SHOT_SLOTS=N` sets the limit (and `--jobs`'s default) on a machine that
holds more. Give every run sharing the machine the same value.

    tools/shot.py --list shots.txt --out screenshots/places- --wait 40

The tool also makes sheets and crops, so a reviewer reads a strip without a script of its own.
These options need Pillow under the system `python3`. A plain shot does not.

- `--sheet` with `--frames` also writes `<name>-sheet.png`. It holds the frames in reading
  order, each labelled with its number.
- `--sheet-cols N` sets the frames a row, 4 by default. A sheet is at most about 2400 px wide.
- `--crop X,Y,W,H` cuts a box of the shot, in pixels.
- `--crop-center WxH` cuts a box of that size at the centre, where the lab stands the figure.
- `--zoom N` enlarges the crop N times, each pixel a block of pixels.
- A crop goes to `<name>-crop.png`, or `<name>-<i>-crop.png` for each frame. The tool still
  writes the whole shot.
- On a sheet, the crop cuts each cell. The zoom drops to the largest whole number that fits.
- `--sheet-of PREFIX` makes a sheet of `PREFIX-0.png`, `PREFIX-1.png` and on, from the disk.
  It starts no Chrome.
- `--pair PREFIX`, with `--sheet` or `--sheet-of`, also writes `<name>-pair.png`. Each cell
  holds the frame of PREFIX (left, "old") beside this strip's frame (right, "new").

A pair sheet holds half as many pairs a row as `--sheet-cols`. The tool never overwrites a
sheet, a pair sheet or a crop: it stops before the shot and names the file. The shots
themselves it overwrites, as before.

    tools/shot.py '#lab=h0&plain&nohud&vol=0&webgl' screenshots/r2-walk.png --wait 40 --frames 8 --every 0.1 --sheet --crop-center 400x400 --zoom 2
    tools/shot.py --sheet-of screenshots/r2-walk screenshots/r2-cmp.png --pair screenshots/r1-walk

With `--sheet-of`, the second argument names the output: here `r2-cmp-sheet.png` and
`r2-cmp-pair.png`. Without it, the output goes beside the frames.

A line of a `--list` file can carry `--frames`, `--every`, `--sheet`, `--sheet-cols`, `--crop`,
`--crop-center`, `--zoom` and `--pair` after its hash. The same options on the run apply to every
line, and a line's own options win. On the run, `--pair` is a prefix, like `--out`: each line pairs
with the strip of its own name.

    walk  #lab=h0&plain&nohud&vol=0&webgl --frames 8 --every 0.1 --sheet --crop-center 400x400 --zoom 2
    tools/shot.py --list walks.txt --out screenshots/r2- --pair screenshots/r1- --wait 40

`window.tdDebug` (`web/src/debug.ts`) is for measuring models. It is in the demo's bundle, so on
`#demo` and `#lab` only. `tdDebug.tris(filter)` gives every model's triangles by name:

- `site:NAME` and `site:NAME:open`: a place's or wreck's prop, as drawn;
- `base:yard`: the base's merged buildings;
- `base:NAME`: each of them alone (`armoury`, `hangar`, `watchtower`, ...);
- `creep:NAME:near|far`, `hero:N`, `struct:NAME`;
- `frame`: the last frame's.

`--tris [FILTER]` prints them. `tdDebug.feet(fig, secs)` measures where a figure's feet are
against the ground (y 0):

- a survivor's (`h0`) as drawn, every frame for `secs` (`--feet-secs`, 2 by default). Headless
  Chrome draws three or four frames a second.
- a creep's (`k3`) posed on the CPU from its joint tables, as the shader poses it, over one walk
  cycle and at rest.

Below -0.01 m a foot sinks. Above 0.03 it never touches. With `&still` a survivor stands at rest.
Without it the lab plays its poses, crouches and falls included. `--feet [FIG]` prints it and the
samples, FIG being the hash's figure by default. Neither needs the picture drawn, so a short
`--wait` will do:

    tools/shot.py '#lab=art&plain&nohud&vol=0&webgl' screenshots/a.png --wait 14 --tris base:
    tools/shot.py '#lab=k3&plain&nohud&vol=0&webgl' screenshots/k.png --wait 14 --feet
    k3: left foot min -0.008 m (on the ground), max 0.132; right foot min 0.008 m (on the ground), max 0.133; at rest left 0.000 right -0.014

`--each` with `--frames` runs `--eval` at every frame and prints it after its PNG.

`tdDebug.meshes(filter)` gives each survivor's meshes drawn now, as `hero:N`. It gives
`drawn` and `shadows`: each mesh is a draw call, and one more in the shadow pass if it casts.
`tdDebug.step(k)` moves a fixed clock on k frames, each drawn. It resolves when the last frame
is on the screen.

### The survivors' bench

A bench scene is a script of a player's fields over time, in
`web/src/scene/hero/bench/`. The lab, `clip.mts`, `fluid.mts` and `hands.mts` in `web/test/`
play the same scenes. Each package of the motion work keeps its scenes in a file of its own
there. `index.ts` lists the files and who owns each. The scenes come in five families:

| Scenes | What they play |
| --- | --- |
| `today-*` | The motion before the rework, as the old hands test played it. |
| `port-*` | One clip per move: walk, fire, reload, combos, arts, taunt, down. |
| `hands-presets` | Each hand shape in turn. |
| `grips-*` | Each weapon held still, for the grips' fit. |
| `twist-*` | Each weapon on the run at eight angles to its aim, held, firing, and with the aim swept round. |

On a scene with the tag `report`, the tests measure the limits and do not fail them. All scenes
have the tag now. The baseline (see "Playtests") still holds them: a scene must not get worse.

A survivor's motion is in `web/src/scene/hero/`. `compose.ts` runs the moves in
`moves/` each frame, in four phases: prepare, body, weapon and hands. `types.ts` holds the
contract between the moves, and its head says which package owns each file.

A headless Chrome draws a frame in about 1.5 s, so `--every` does not give the scene's time.
For a strip of true time:

1. Add `&fps=N&freeze=T` to the hash. The scene holds at T s.
2. Give `--frames` and `--step K`. Each frame is then K/N s of scene time after the one
   before.

This strip has 12 frames 0.05 s apart, from 1 s into the scene:

    tools/shot.py '#lab=hb&scene=today-walk-rifle&fps=60&freeze=1&alone&dist=3&px=1&plain&nohud&vol=0&webgl' screenshots/walk.png --wait 22 --frames 12 --step 3

`--each --eval 'tdClock.lab'` prints each frame's scene time.

`npm run check` runs seven tests on the survivors' motion:

- `math.mts` tests the springs, tracks and limb solvers in `web/src/scene/hero/`.
- `clip.mts` measures how deep each part of a survivor goes into another, at 60 Hz. The pairs
  are a hand in a weapon, a forearm in a weapon, a weapon in the body and a foot in the ground.
- `fluid.mts` finds pops: a joint's velocity or turn rate that changes faster than a body
  can. It also measures planted feet's drift, straight knees and elbows, and the cost of
  `Heroes.update`. The cost is the median of 7 runs after a warm-up, with the fastest and
  slowest beside it. It fails past 0.35 ms per survivor-frame.
- `hands.mts` checks that a holding hand stays on its grip and that no hand flips in a frame.
  It also checks the taunt's finger and the throw's grenade. It measures the palm on the grip,
  the wrist's bend and the forearm's roll. It counts the hand-frames past each limit.
  `report` prints the worst of each per scene.
- `figures.mts` stands each of the ten archetypes with the rifle, idle and aiming. It measures
  the chest over the pelvis and the pelvis over the ankles, in cm, and the chest's yaw on the
  pelvis.
- `twist.mts` plays the `twist-*` scenes. It measures how far apart the pelvis and the chest
  carry the waist, and how far the chest stands to the side of the pelvis, in cm. It also
  measures the most yaw that the waist, a hip and the neck each take. For the legs, it measures
  the least gap between the ankles across the pelvis, and how much deeper a knee bends than in
  the straight run.
- `still.mts` stands every weapon, pair and evolution idle at 30, 60 and 144 Hz and with uneven
  frame times. It counts how often an elbow, a hand or a weapon turns back by more than 3 mm. More
  than one turn a second fails: that arm twitches. One run is on low health. `report` also prints
  the counts for firing, walking and running.

Each test first measures cases with a known answer, and fails if its measure is wrong:

- `clip.mts`: cubes 1, 4 and 7 mm into each other, and a body of cubes with a known depth.
- `fluid.mts`: an injected hand jump and chest snap, and a body at a constant speed. The body
  must be at the same place at 30 and 144 Hz.
- `hands.mts`: a palm on its grip measures 0 mm, and one 5 mm off measures 5 mm.
- `twist.mts`: a pelvis pushed 5 cm aside, a chest turned 30 degrees, a leg moved 5 cm out, and
  a shin turned 20 degrees.
- `still.mts`: a 10 mm swing at 4 Hz is counted, and a slow sway is not.

Each runs a quick list of scenes in `check`. `clip.mts` and `fluid.mts` take `--full` for every
scene and `--scene PREFIX` for some. `hands.mts` plays every scene. Run one with
`./build.sh npm exec -- node test/clip.mts --full`. These flags print tables that you can diff:

- `clip.mts --table` prints the worst depth of each pair, per scene and frame rate, in mm.
  `--full` prints it too.
- `fluid.mts --verbose` lists each finding.
- `figures.mts --table` prints each archetype's chest, pelvis and yaw, idle and aiming.
- `twist.mts --table` prints each `twist-*` scene, and the pistol, the rifle and the katana angle
  by angle.
- `figures.mts --tris` prints the triangles of each archetype without a weapon. It also prints
  the triangles of each weapon model, for each evolution.

A map td made, rather than the demo's, is a real host looked at the same way:

1. Start one on a seed with no browser and a home of its own (`HOME=/tmp/tdhome
   TAILDEFENSE_BROWSER=none ./td host --seed 5 --port 7911`).
2. Take the "any browser" link it prints.
3. Hand its address to `--url`, with the token first in the hash.
4. Add `&cam=x,y,yawDeg,dist` after the token to look anywhere on the map. The site coordinates
   are in a test's log: `TestTheBaseAndTheRadioStationAreLaidSanely -v`.

A game has one tab: take its shots one after another, not side by side.

    tools/shot.py '#TOKEN&webgl&nosplash&nohud&cam=487,311,0,75' screenshots/base.png --url http://127.0.0.1:PORT/ --wait 60

Read the PNG enlarged with `--crop 160,20,640,400 --zoom 2`, or with `magick` on a PNG already
taken (`magick in.png -crop 640x400+160+20 +repage -filter point -resize 200% out.png`).

`#lab=sound` puts the sound bench over it. The bench holds every recipe in the bank and every set
of recordings. Click one (or press Enter) to play it as the game does. Press s, r or b to play
the recipe, the recording or both alone. Each plays at the level the game plays it and the volume
on its slider. Recordings come in through `web/src/sound/samples.ts`, whose head is the contract
for adding a category. Their sources and licences are in `web/src/sound/samples/CREDITS.md`.

A real game cancels the browser's shortcuts, DevTools' among them, and asks before you leave the
page. To keep them, add `&dev` after the token in its URL. The Firefox profile td keeps for
itself has DevTools off whatever the URL says.
