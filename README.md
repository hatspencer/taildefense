# taildefense

![Wave 7 of the demo: thousands of creeps against the walls of the base, turrets and survivors firing](docs/hero.gif)

Co-op wave defense played in your browser over your tailnet, inspired by Warcraft III tower
defense maps. The game is 3D, seen from a tilted camera you can rotate. You and your friends hold
a walled base around a generator. Between waves you shop at the armory, upgrade weapons and
abilities, build and repair turrets and walls. During a wave, hordes come in from every side of
the map. The goal is to hold out until the last wave, 30 by default, then get to the evac Huey;
in an endless game, to survive as many waves as you can.

```
td            # launcher: host a game, find games on your tailnet, settings, changelog, doctor
td host       # host a game and open it in your browser
td join box   # join the game hosted on the machine "box"
```

## Setup

You need Tailscale running on every player's machine, and git plus podman or docker to build (see
[Dependencies](#dependencies)). On macOS or Linux, one line clones, builds and installs:

```
curl -fsSL https://raw.githubusercontent.com/hatspencer/taildefense/main/install.sh | sh
```

New to the game? The [player's guide](docs/playing.md) says how a game goes and what to do in
it, and the keys are [below](#playing).

From a checkout, the same thing:

```
./build.sh install     # builds and installs td into ~/.taildefense, symlinked from ~/.local/bin/td
td doctor              # checks tailscale, the browser, the container engine
```

`install.sh` takes `TAILDEFENSE_REPO` for a fork and `TAILDEFENSE_INSTALL_BRANCH` for a branch.

Works on Linux and macOS, amd64 and arm64. The client renders with WebGPU, and falls back to
WebGL 2 where WebGPU isn't available. Any current Chrome, Edge, Firefox or Safari will do.

## Commands

| command | what it does |
|---|---|
| `td` | launcher: host (enter opens the host's settings, Start hosting first, so enter twice hosts; the difficulty, length, fog of war, mode and the rest are changed there and only there, and y there copies the join command for your friends), join (lists the games on your tailnet), settings, the game's keys, a changelog of the latest commits with yours marked, the doctor's checks, the scoreboards' folder, Help & links (report a bug, ask a question or share an idea, the player's guide, r/taildefense, the source, support the author; each opens in the browser, its address shown when none opens), update status, and Uninstall as the last item above Quit when td is installed (Cancel, keep my settings, or remove everything, then "Are you sure?"). It opens with a short splash (any key skips it, `--no-splash` or `--no-anim` turns it off) |
| `td host [--port N] [--seed S] [--name NAME] [--difficulty D] [--waves W] [--mode M] [--wipe R] [--bots N]` | host a game and play it in the browser; `--bots N` brings up to 3 bots to play beside you (also for `td` and `td serve`) |
| `td join HOST[:PORT] [--name NAME]` | join a game by tailnet name or address |
| `td serve [--port N] [--seed S] [--difficulty D] [--waves W] [--mode M] [--wipe R] [--bots N]` | headless dedicated host; logs to stdout until interrupted |
| `td ls [--json] [--port N]` | games running on your tailnet, with ping and direct or relayed path |
| `td bench [--wave N] [--players P] [--seconds S] [--seed S]` | time a busy wave offline: simulation, encoding, relay |
| `td frame [--width W] [--height H] [--view menu\|join\|host\|settings\|keys\|changelog\|doctor\|help\|splash\|uninstall\|links] [--at S]` | render one launcher frame from demo data, 160×48 unless told otherwise; `--at` is seconds into the splash |
| `td doctor` | check tailscale, the browser, container engine, install, the Slack token |
| `td keys` | the game's keys and what each does, the table the launcher's Keys shows |
| `td config [KEY [VALUE]]` | show or change settings: NAME, PORT, DIFFICULTY, FOG, WAVES, MODE, WIPE, VOLUME, MUSIC, RETICLE, RETICLE_SIZE, BROWSER, SLACK_TOKEN, SLACK_CHANNEL; `td config KEY --reset` returns one to its default |
| `td update [-f] [-b BRANCH] [-c COMMIT]` | rebuild from the repo's main (or a branch, or one commit of main to stay pinned to) and reinstall; td never updates itself, the launcher only says when a newer one is out |
| `td install [-f]` | install this build |
| `td uninstall [-y] [--purge]` | remove the installed td and its link on PATH, and the build images and stopped build containers td left when nothing else uses them, keeping your settings and screenshots, or with `--purge` everything td wrote; asks first (`-y` does not) |
| `td version [--offline] [--json]` | this build and whether a newer one exists |

Every setting can also come from the environment (`TAILDEFENSE_NAME`, `TAILDEFENSE_PORT`,
`TAILDEFENSE_DIFFICULTY`, `TAILDEFENSE_FOG`, `TAILDEFENSE_WAVES`, `TAILDEFENSE_MODE`, `TAILDEFENSE_WIPE`, `TAILDEFENSE_VOLUME`, `TAILDEFENSE_MUSIC`, `TAILDEFENSE_RETICLE`, `TAILDEFENSE_RETICLE_SIZE`, `TAILDEFENSE_BROWSER`,
`TAILDEFENSE_SLACK_TOKEN`, `TAILDEFENSE_SLACK_CHANNEL`), and `td config` says where
each value in force came from. `--theme NAME` (or `TAILDEFENSE_THEME`) picks the colour theme of the
launcher and td's output, `--no-color` turns colour off, and `--no-browser` prints the game's
URL instead of opening it.

The settings, the network and updates are explained in [docs/settings.md](docs/settings.md).
With a Slack bot token and channel set, the games you host are announced in Slack with the
join command, and each game's scoreboard lands in the thread: [setup](docs/settings.md#slack).

## Dependencies

**To build:** podman or docker (Docker is tried first, `TAILDEFENSE_CONTAINER_ENGINE` picks).
The toolchains come as images, `golang:1.27-alpine` and `node:26-alpine`, pinned by digest
(override with `TAILDEFENSE_GO_IMAGE` and `TAILDEFENSE_NODE_IMAGE`), so nothing else is installed.

| side | dependencies |
|---|---|
| Go (`go.mod`) | Bubble Tea v2, Lip Gloss v2, `charmbracelet/colorprofile` and `charmbracelet/x/ansi` for the launcher, `lucasb-eyer/go-colorful` for the colour picks, `golang.org/x/term`; everything else, the WebSocket included, is the standard library |
| client (`web/package.json`, exact pins) | three 0.187 (`three/webgpu`, TSL), camera-controls; esbuild, TypeScript 7 and `@types/three` to build |

**To run:** `td` is one static binary with the client embedded, its font and sounds included;
it needs no Go, Node or container at run time, and the page fetches nothing from the internet.

- **Tailscale**, running and logged in, with the `tailscale` CLI on the PATH: td asks it for this
  machine, the peers and who is connecting (`whois`). No tsnet, nothing of Tailscale is built in.
- **A browser** with WebGPU or WebGL 2: Chrome, Chromium, Brave, Edge, Vivaldi, Firefox or Safari.
- **Optional:** a clipboard tool for y on the host screen (`wl-copy`, `xclip` or `xsel` on Linux, `pbcopy`
  on macOS; td also asks the terminal, over OSC 52), and git plus the container engine for `td update`.

## Playing

Everyone who joins is dealt a survivor: a paramedic, mechanic, hunter, student, builder, nurse,
biker, farmer, ex-soldier or office worker, each with their own face, skin, body, build and hair.
A team gets as many different outfits as it can, all worn in the player's colour, and you keep
yours if you drop out and come back, unless all 8 places filled while you were gone and a
newcomer took yours. Each outfit carries one small passive that fits it, such as
the paramedic's faster revives or the ex-soldier's faster reloads; `docs/playing.md` lists them.

You walk with WASD and your hero fights by itself: walking, standing or holding, it shoots the
nearest creep it can see in range, and doesn't waste shots on walls. WASD goes the way the view
faces, however the camera is turned, and the camera follows while you walk.

| input | |
|---|---|
| W A S D | walk |
| E | use what is under the cursor, or else the nearest thing: revive a downed teammate, pick up a dropped weapon, search a loot site, repair a damaged building, shop at the armory (walking there first); on a creep, focus fire on it; tap twice to walk to the nearest loot site in sight and search it; once the evac Huey is down, get aboard |
| Q | the equipped weapon's ultimate, once its meter is full (fighting and reviving fill it) |
| right-click | on a creep, focus fire on it |
| Shift / F / V | grenade (aim, then left-click; Esc cancels), dash and airstrike at the cursor at once (bought at the armory); with a legendary blade or the crowbar in hand, F is its weapon art |
| R | reload (or the reload button) |
| 1 | use a medkit |
| 2-7, 0, 8, 9 | equip pistol, shotgun, SMG, rifle, minigun, launcher; 0 the crowbar (on brutal and in blades games); 8 the katana and 9 the greatsword, once found |
| G (hold) | hold a second to drop the weapon in hand for a teammate, upgrades and all (you keep at least one) |
| J | taunt: flip them off and shout; every creep around you comes for you for 5 s, sleeping guards too |
| B | build bar: 1 wall, 2 gate, 3 gun turret, 4 cannon, 5 frost tower, 6 tesla coil, 7 sniper tower, 8 missile battery, 9 bait pit, 0 catapult pit, [ the amplifier pylon; walls and gates keep placing until Esc, Shift keeps a turret placing |
| X | while placing the catapult pit, turn it an eighth of a turn: it throws the way it faces, and the next one faces the same way |
| H twice | between waves or in one: rebuild every destroyed building (its ghost stays where it stood) and repair everything damaged; the first press shows the cost |
| left-click | select a building, creep or player |
| U / Delete (or Backspace) twice | upgrade / sell the selected structure (a wall or gate gets 60% more HP a level); a turret upgrades a track at a time from its card |
| C | armory: weapons, upgrade tracks, gear, abilities (you have to be standing by it) |
| Y | ready for the next wave |
| T | the next turret: selects it (its upgrade and sell card shows) and looks at it; again for the one after |
| N (hold) | look at the generator; tap twice to walk back to it |
| L (hold) | the way the dead walk in right now, as orange dots on the ground (red when the base is sealed) and how many tiles it is; in a wave or between, gone on release |
| P | pause or resume the game, for everyone; anyone can do either |
| M | big map, and back |
| double-click (or right-click) the map | walk there by path, on the minimap or the big map; refused on water or in a wood with no ground within 2 tiles, or where no ground leads |
| Alt+left-click, or Z then left-click | ping: mark the spot for the whole team, in the world or on the map. On a creep it warns of danger, on a loot site it marks loot, on a building it calls to defend it |
| hold Space | sprint, until you run out of stamina |
| middle-drag, Alt+wheel | rotate the camera |
| wheel | zoom |
| arrows | look around, even while walking or locked; the view stays until you move again (a fresh WASD press), tapping Space recenters on your hero, a double tap locks the camera to it |
| Enter | chat with the team; in the chat, Tab adds where you are ("NE of the base, 40 m") |
| Tab, F1 (or ?), F3, F4 | scoreboard (everyone's class and its passive, gold, kills and kit; give a teammate gold), help, performance readout, the pixel view on or off |
| Esc, F10 | cancel the current mode or window, else the menu |

The keys are named as a US keyboard prints them. On another layout the walking keys stay
under the left hand (ZQSD on AZERTY) and the number row is 1 to 0 whatever it types; the other
letters are where your keyboard prints them, but for one the layout puts on a walking key, which
keeps its US key (AZERTY's ultimate is A and ping W). The game prints your layout's keys.

The same keys, shorter, are under Keys in the launcher and printed by `td keys`; both come from
one table in `internal/cli/keys.go`, kept with this one.


The player's guide is [docs/playing.md](docs/playing.md): how a game goes, your survivor,
weapons, building, loot sites, the dead, waves and the evac. The weapons' numbers, evolutions,
ultimates and the blades are in [docs/weapons.md](docs/weapons.md).

## Architecture

```
            the host's machine                                    a friend's machine
┌────────────────────────────────────────────┐        ┌────────────────────────────────────┐
│  td host                                   │        │  td join box                       │
│                                            │        │                                    │
│  ┌──────────────────────────────────────┐  │        │                                    │
│  │  netplay.Server · tailnet IP + lo    │  │        │                                    │
│  │  :7787, nothing else                 │  │        │                                    │
│  │                                      │  │TCP, UDP│                                    │
│  │  game.World ── Step() at 30 Hz       │←─┼────────┼── commands (orders, not keys)      │
│  │  flow field · spatial hash · A*      │  │tailnet │                                    │
│  │  waves · loot · aggro · weather      │──┼────────┼─→ deltas, deflated; a keyframe     │
│  │                                      │  │        │   to catch up                      │
│  │  Encoder: one delta for all, a       │  │        │                                    │
│  │  keyframe for whoever fell behind    │  │        │                                    │
│  └──────────────┬───────────────────────┘  │        │                                    │
│      loopback   │ ▲  same protocol         │        │                                    │
│                 ▼ │                        │        │                                    │
│  ┌──────────────────────────────────────┐  │        │  ┌──────────────────────────────┐  │
│  │  web.Session                         │  │        │  │  web.Session                 │  │
│  │  netplay.Client ─→ Replica           │  │        │  │  netplay.Client ─→ Replica   │  │
│  │  view encoder: the whole world,      │  │        │  │  view encoder                │  │
│  │  every tick                          │  │        │  │                              │  │
│  │  HTTP + WebSocket, 127.0.0.1 only,   │  │        │  │  127.0.0.1:random #token     │  │
│  │  random port, #token                 │  │        │  │                              │  │
│  └──────────────┬───────────────────────┘  │        │  └──────────────┬───────────────┘  │
│                 │ ▲  JSON commands         │        │                 │ ▲                │
│  binary frames  ▼ │                        │        │                 ▼ │                │
│  ┌──────────────────────────────────────┐  │        │  ┌──────────────────────────────┐  │
│  │  Browser (TypeScript, three.js)      │  │        │  │  Browser                     │  │
│  │  state: decode, interpolate          │  │        │  │                              │  │
│  │  scene: WebGPU (WebGL 2 fallback),   │  │        │  │                              │  │
│  │  instanced creeps, TSL materials     │  │        │  │                              │  │
│  │  HUD · minimap · input → controller  │  │        │  │                              │  │
│  └──────────────────────────────────────┘  │        │  └──────────────────────────────┘  │
└────────────────────────────────────────────┘        └────────────────────────────────────┘
                     │                                                  │
                     └────────────── tailscaled (whois, peers) ─────────┘
```

The host plays its own game through a client over loopback; `td serve` is the same host without
it. How one tick travels from a key press to the screen, and why it's built this way, is in
[docs/architecture.md](docs/architecture.md).

| package | what it holds |
|---|---|
| `internal/game` | the simulation: world, creeps, waves, loot, abilities, weather. No I/O |
| `internal/netplay` | host and client: handshake, commands, delta/keyframe codec, the replica |
| `internal/web` | the local web server: page, WebSocket, the browser's frame, browser launching |
| `internal/playtest` | bots, the invariant checker, the fuzzer, the golden game |
| `internal/netsim` | TCP and UDP proxies that delay, jitter, lose and throttle, to measure the netcode |
| `internal/tui`, `internal/ui` | the launcher (Bubble Tea) and td's terminal output |
| `internal/cli` | the commands: host, serve, ls, doctor, config, bench, install, update |
| `internal/config`, `internal/install` | the settings and where each value came from; where td is installed and what an update builds from |
| `internal/platform`, `internal/version` | the OS, the terminal and the container engine; this build's commit |
| `internal/tailnet` | talks to the installed tailscale: this machine, peers, whois |
| `web/src` | the browser client: `net`, `state`, `predict`, `scene/`, `hud/`, `sound/`, `input`, `controller`, the `demo` and the labs |

## Development

```
./build.sh check   # gofmt, vet, Go tests, client typecheck and tests (in containers)
./build.sh build   # build ./td for this machine, client included
./build.sh install # build and install it
./build.sh test …  # go test ./..., with any flags given
./build.sh web     # build only the browser client into internal/web/dist
./build.sh dist    # cross-compile linux/darwin × amd64/arm64 into dist/
./build.sh npm …   # run npm in the node container, inside web/
./build.sh soak 12 # bots play 12 more games to late waves (the short set runs in check)
./build.sh fuzz 2m # fuzz the commands players give
./build.sh netsim  # frame gaps and round trips through delay, jitter and loss
./build.sh golden  # rewrite the golden game and the launcher's golden frames after a deliberate change
./build.sh go …    # any go command in the container; fmt, tidy and shell too
```

Playtests, the golden game, the demo and the animation lab are described in
[docs/development.md](docs/development.md). `web/PROTOCOL.md` is the contract between `td` and
the page, and `docs/game-design.md` records the design decisions and why they were made.

## Contributing and licence

MIT licensed, see [LICENSE](LICENSE); the sounds and music keep the licences in their `CREDITS`
files, and the Fira Code font in `web/fonts` its SIL Open Font License 1.1 (`web/fonts/OFL.txt`). Pull requests that fit the spirit of the game get merged; anything else can live on as a
branch and be played with `td update -b BRANCH`. The details are in
[CONTRIBUTING.md](CONTRIBUTING.md).

taildefense is developed and maintained with [Claude Code](https://claude.com/claude-code).
