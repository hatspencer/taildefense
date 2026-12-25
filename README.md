# taildefense

![Wave 7 of the demo: thousands of creeps against the walls of the base, turrets and survivors firing](docs/hero.gif)

Co-op wave defense played in your browser over your tailnet, inspired by Warcraft III tower
defense maps. The game is 3D, seen from a tilted camera you can rotate. You and your friends hold
a walled base around a generator. Between waves you shop at the armory, upgrade weapons and
abilities, build and repair turrets and walls. During a wave, hordes come in from every side of
the map. The goal is to hold out until the last wave, 30 by default, then get to the evac Huey.
In an endless game, the goal is to survive as many waves as you can.

```
td            # launcher: host a game, find games on your tailnet, settings, changelog, doctor
td host       # host a game and open it in your browser
td join box   # join the game hosted on the machine "box"
```

## Setup

You need Tailscale running on every player's machine. To build, you need git plus podman or
docker (see [Dependencies](#dependencies)). On macOS or Linux, one line clones, builds and installs:

```
curl -fsSL https://raw.githubusercontent.com/hatspencer/taildefense/main/install.sh | sh
```

New to the game? The [player's guide](docs/playing.md) says how a game goes and what to do in
it, and the keys are [below](#playing).

From a checkout, the same thing:

```
./build.sh install     # builds and installs td into ~/.taildefense,
                       # symlinked from ~/.local/bin/td
td doctor              # checks tailscale and the network, the browser,
                       # what td update needs, the Slack token
```

`install.sh` takes `TAILDEFENSE_REPO` for a fork and `TAILDEFENSE_INSTALL_BRANCH` for a branch.

Works on Linux and macOS, amd64 and arm64. The client renders with WebGPU, and falls back to
WebGL 2 where WebGPU isn't available. Any current Chrome, Edge, Firefox or Safari will do.

## Commands

| command | what it does |
|---|---|
| `td` | the launcher: host, join, settings and more ([below](#the-launcher)) |
| `td host` | host a game and play it in the browser |
| `td join` | join a game by tailnet name or address |
| `td serve` | headless dedicated host; logs to stdout until interrupted |
| `td ls` | games running on your tailnet, with ping and direct or relayed path |
| `td bench` | time a busy wave offline: simulation, encoding, relay |
| `td frame` | render one launcher frame from demo data |
| `td doctor` | check tailscale and the network, the browser, what `td update` needs, the Slack token |
| `td keys` | the game's keys and what each does, the table the launcher's Keys shows |
| `td config` | show or change settings |
| `td update` | rebuild td and reinstall it |
| `td install` | install this build |
| `td uninstall` | remove the installed td |
| `td version` | this build and whether a newer one exists |

The flags:

```
td host      [--port N] [--seed S] [--name NAME] [--difficulty D]
             [--waves W] [--mode M] [--wipe R] [--second-loot L]
             [--evac E] [--bots N]
td join      HOST[:PORT] [--name NAME]
td serve     [--port N] [--seed S] [--difficulty D]
             [--waves W] [--mode M] [--wipe R] [--second-loot L]
             [--evac E] [--bots N]
td ls        [--json] [--port N]
td bench     [--wave N] [--players P] [--seconds S] [--seed S]
td frame     [--width W] [--height H] [--at S]
             [--view menu|join|host|settings|keys|changelog|doctor|help|splash|uninstall|links|taunts]
td config    [KEY [VALUE]]
td update    [-f] [-b BRANCH] [-c COMMIT]
td install   [-f]
td uninstall [-y] [--purge]
td version   [--offline] [--json]
```

- `--bots N` brings up to 3 bots to play beside you, also for `td` and `td serve`.
- `td frame` renders 160×48 unless told otherwise. `--at` is seconds into the splash, or the watch's seconds on any other view.
- `td config` knows NAME, PORT, DIFFICULTY, FOG, WAVES, MODE, WIPE, SECOND_LOOT, EVAC,
  VOLUME, MUSIC, END_SOUND, RETICLE, RETICLE_SIZE, TAUNTS, TAUNT_FAVOURITE, BROWSER, SLACK_TOKEN and SLACK_CHANNEL.
  `td config KEY --reset` returns one to its default.
- `td update` rebuilds from the repo's main and reinstalls. `-b` takes a branch instead, and
  `-c` one commit of main to stay pinned to. The launcher only says when a newer one is out:
  td never updates itself.
- `td uninstall` removes the installed td and its link on PATH. It also removes the build images
  and stopped build containers td left, when nothing else uses them. It keeps your settings and
  screenshots. With `--purge` it removes everything td wrote. It asks first (`-y` does not).

### The launcher

`td` opens the launcher with a short splash. Any key skips the splash, and `--no-splash` or
`--no-anim` turns it off. A window of at least 104 columns and 26 rows, with colour on,
also shows the watch. The watch is a small animated night scene beside the menu. Under SSH, or with
`--no-anim`, the watch is a still picture. The watch stops while the terminal has no focus. The launcher holds:

- **Host**: enter opens the host screen, with Start hosting first, so enter twice hosts.
  In the launcher, the difficulty, length, fog of war, mode and the rest change only there.
  On the host screen, y copies the join command for your friends.
- **Join**: lists the games on your tailnet.
- Settings, the game's keys, and a changelog of the latest commits with yours marked.
- The doctor's checks and the scoreboards' folder.
- **Help & links**: report a bug, ask a question or share an idea, the player's guide,
  r/taildefense, the source, support the author. Each opens in the browser. When none opens,
  the launcher shows the page's address.
- Update status.
- **Uninstall**, the last item above Quit, when td is installed: Cancel, keep my settings, or
  remove everything, then "Are you sure?".

### Environment and output

Every setting can also come from the environment. The variables are `TAILDEFENSE_NAME`,
`TAILDEFENSE_PORT`, `TAILDEFENSE_DIFFICULTY`, `TAILDEFENSE_FOG`, `TAILDEFENSE_WAVES`,
`TAILDEFENSE_MODE`, `TAILDEFENSE_WIPE`, `TAILDEFENSE_SECOND_LOOT`, `TAILDEFENSE_EVAC`, `TAILDEFENSE_TAUNT_COOLDOWN`, `TAILDEFENSE_VOLUME`, `TAILDEFENSE_MUSIC`,
`TAILDEFENSE_END_SOUND`, `TAILDEFENSE_RETICLE`, `TAILDEFENSE_RETICLE_SIZE`, `TAILDEFENSE_TAUNTS`,
`TAILDEFENSE_TAUNT_FAVOURITE`, `TAILDEFENSE_BROWSER`,
`TAILDEFENSE_SLACK_TOKEN` and `TAILDEFENSE_SLACK_CHANNEL`. `td config` says where each value in
force came from.

`--theme NAME` (or `TAILDEFENSE_THEME`) picks the colour theme of the launcher and td's output.
`--no-color` turns colour off. `--no-browser` prints the game's URL instead of opening it.

[docs/settings.md](docs/settings.md) explains the settings, the network and updates. Set a Slack
bot token and channel to announce the games you host in Slack ([setup](docs/settings.md#slack)).
Then td posts each game with the join command, and its scoreboard in the thread.

## Dependencies

**To build:** podman or docker. The build tries Docker first, and `TAILDEFENSE_CONTAINER_ENGINE`
picks one. The toolchains come as images, `golang:1.27-alpine` and `node:26-alpine`, pinned by
digest, so nothing else is installed. `TAILDEFENSE_GO_IMAGE` and `TAILDEFENSE_NODE_IMAGE`
override them.

| side | dependencies |
|---|---|
| Go (`go.mod`) | Bubble Tea v2, Bubbles v2, Lip Gloss v2, Ultraviolet and Harmonica for the launcher, and four small libraries (below) |
| client (`web/package.json`, exact pins) | three 0.188 (`three/webgpu`, TSL), camera-controls; esbuild, TypeScript 7 and `@types/three` to build |

The four small Go libraries are `charmbracelet/colorprofile`, `charmbracelet/x/ansi`,
`golang.org/x/term` and `lucasb-eyer/go-colorful` (the colour picks). The standard library does
the rest, the WebSocket included.

Dependabot checks the Go module and the client once a week and opens pull requests for their
updates. The build images stay pinned by hand.

**To run:** `td` is one static binary with the client embedded, its font and sounds included.
It needs no Go, Node or container at run time, and the page fetches nothing from the internet.

- **Tailscale**, running and logged in, with the `tailscale` CLI on the PATH: td asks it for this
  machine, the peers and who is connecting (`whois`). No tsnet, nothing of Tailscale is built in.
- **A browser** with WebGPU or WebGL 2: Chrome, Chromium, Brave, Edge, Vivaldi, Firefox or Safari.
- **Optional:** a clipboard tool for y on the host screen: `wl-copy`, `xclip` or `xsel` on Linux,
  `pbcopy` on macOS. The terminal can copy too: td asks it over OSC 52.
- **For `td update`:** git and the container engine.

## Playing

Everyone who joins is dealt a survivor of one of ten classes: paramedic, mechanic, hunter,
student, builder, nurse, biker, farmer, ex-soldier or office worker. Each survivor has their own
face, skin, body, build and hair. A team gets as many different classes as it can, and each survivor
wears its own player's colour. You keep yours if you drop out and come back. You lose it only if
all 8 places filled while you were gone and a newcomer took yours. Each class carries one small
passive that fits it, such as the paramedic's faster revives or the ex-soldier's faster reloads.
`docs/playing.md` lists them.

You walk with WASD, and your survivor fights by itself. Walking, standing or holding, it shoots
the nearest creep it can see in range, and doesn't waste shots on walls. WASD goes the way the
view faces, however the camera is turned, and the camera follows while you walk.

| input | |
|---|---|
| W A S D | walk |
| E | use what is under the cursor, or else the nearest thing ([below](#what-e-does)) |
| Q | the equipped weapon's ultimate, once its meter is full (fighting and reviving fill it) |
| right-click | on a creep, focus fire on it |
| Shift | grenade (bought at the armory): aim, then left-click. Esc cancels |
| F | dash at the cursor, at once (bought at the armory). With a legendary blade or the crowbar in hand, F is its weapon art |
| V | airstrike at the cursor, at once (bought at the armory). At level 4, V aims and left-click calls it; V, Esc or right-click cancels |
| R | reload (or the reload button) |
| 1 | use a medkit |
| K | drop a flare at your feet (bought at the armory, or found) |
| 2-7 | equip pistol, shotgun, SMG, rifle, minigun, launcher |
| 0 | equip the crowbar (on brutal and in blades games) |
| 8, 9 | equip the katana (8) or the greatsword (9), once found |
| G (hold) | hold a second to drop the weapon in hand for a teammate, upgrades and all. You keep at least one |
| J (hold) | taunt with a line you pick: the taunt wheel opens in the middle of the screen. Move the mouse toward a line and let go to shout it. Every creep around you comes for you for 5 s, sleeping guards too |
| J twice | taunt with your favourite line, or a random one when you set none |
| B | build bar ([below](#the-build-bar)) |
| X | while placing the catapult pit, turn it an eighth of a turn ([below](#the-build-bar)) |
| H twice | rebuild every destroyed building (its ghost stays where it stood) and repair everything damaged. The first press shows the cost. The team then waits 30 to 180 s, by difficulty |
| left-click | select a building, creep or player |
| U | upgrade the selected building (a wall or gate gets 60% more HP a level). A turret upgrades a track at a time, from its card |
| Delete (or Backspace) twice | sell the selected building. Sell on its card takes two clicks too |
| C | armory: weapons, upgrade tracks, gear, abilities (you have to be standing by it) |
| Y | ready for the next wave |
| T | the next turret: selects it (its upgrade and sell card shows) and looks at it. Again for the one after |
| N (hold) | look at the generator. Tap twice to walk back to it |
| L (hold) | the way the creeps walk in right now, and how many tiles it is ([below](#the-way-in)) |
| P | pause or resume the game, for everyone. Anyone can do either |
| M | big map, and back |
| click the compass | turn the view north up |
| double-click (or right-click) the map | walk there by path, on the minimap or the big map ([below](#walking-on-the-map)) |
| Alt+left-click, or Z then left-click | ping: mark the spot for the whole team, in the world or on the map ([below](#pings)) |
| hold Space | sprint, until you run out of stamina |
| middle-drag, Alt+wheel | rotate the camera |
| wheel | zoom |
| arrows | look around, even while walking or locked ([below](#the-camera)) |
| Enter | chat with the team. In the chat, Tab adds where you are ("NE of the base, 40 m") |
| Tab (hold) | scoreboard: everyone's class and its passive, gold, kills and kit. Give a teammate gold there |
| F1 (or ?) | help |
| F2 | screen shake on or off |
| F3 | performance readout |
| F4 | the pixel view on or off |
| F11 | full screen |
| Esc, F10 | cancel the current mode or window, else the menu |

### What E does

E uses what is under the cursor, or else the nearest thing:

- revive a downed teammate
- pick up a dropped weapon
- search a loot site
- repair a damaged building
- shop at the armory, walking there first
- on a creep, focus fire on it
- once the evac Huey is down, get aboard

Tap E twice to walk to the nearest loot site in sight and search it.
Press E again within 4 s of a search to search the place deeper. It is loud, and often finds nothing.
When a search finds two weapons, press 1 or 2 to take one. The other one is lost.

### The build bar

| key | building |
|---|---|
| 1 | wall |
| 2 | gate |
| 3 | gun turret |
| 4 | cannon |
| 5 | frost tower |
| 6 | tesla coil |
| 7 | sniper tower |
| 8 | missile battery |
| 9 | bait pit |
| 0 | catapult pit |
| [ | the amplifier pylon |

Walls and gates keep placing until Esc. Shift keeps a turret placing. X turns the catapult pit
an eighth of a turn while you place it. It throws the way it faces, and the next one faces the
same way.

### The way in

L draws the way in as orange dots on the ground, red when the base is sealed. It works in a
wave or between, and goes on release.

### Walking on the map

The game refuses a spot on water or in a wood with no ground within 2 tiles. It also refuses a
spot where no ground leads.

### Pings

A ping on a creep warns of danger. On a loot site it marks loot. On a building it calls to
defend it.

### The camera

The view from the arrows stays until you move again (a fresh WASD press). Tapping Space
recenters on your survivor, and a double tap locks the camera to it.

### Other keyboard layouts

The keys are named as a US keyboard prints them. On another layout:

- The walking keys stay under the left hand (ZQSD on AZERTY).
- The number row is 1 to 0, whatever it types.
- The other letters are where your keyboard prints them.
- A letter the layout puts on a walking key keeps its US key (AZERTY's ultimate is A and ping W).

The game prints your layout's keys. The launcher's Keys and `td keys` show the same keys,
shorter. Both come from one table in `internal/cli/keys.go`, and the README's key table is kept in
step with it.

The player's guide is [docs/playing.md](docs/playing.md): how a game goes, your survivor,
weapons, building, loot sites, [the dead](docs/playing.md#the-dead), waves and the evac. The weapons' numbers, evolutions,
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

The host plays its own game through a client over loopback. `td serve` is the same host without
it.

[docs/architecture.md](docs/architecture.md) tells how one tick travels from a key press to
the screen, and why it's built this way.

| package | what it holds |
|---|---|
| `internal/game` | the simulation: world, creeps, waves, loot, abilities, weather. No I/O |
| `internal/netplay` | host and client: handshake, commands, delta/keyframe codec, the replica |
| `internal/web` | the local web server: page, WebSocket, the browser's frame, browser launching |
| `internal/playtest` | bots, the invariant checker, the fuzzer, the golden game |
| `internal/netsim` | TCP and UDP proxies that delay, jitter, lose and throttle, to measure the netcode |
| `internal/tui`, `internal/ui` | the launcher (Bubble Tea) and td's terminal output |
| `internal/tui/scene` | the watch: the launcher's animated picture of the game |
| `internal/cli` | the commands: host, serve, ls, doctor, keys, config, bench, install, update, uninstall, version. `td join` is in `main.go` |
| `internal/config`, `internal/install` | the settings and where each value came from. Where td is installed and what an update builds from |
| `internal/platform`, `internal/version` | the OS, the terminal and the container engine. This build's commit |
| `internal/tailnet` | talks to the installed tailscale: this machine, peers, whois |
| `internal/slack` | announces a hosted game in Slack and posts its scoreboard in the thread |
| `internal/endsound` | the MVP's soundbite: the `END_SOUND` file, its limits, sent to every page |
| `internal/plain` | makes text from a peer, a host or a tool safe to print in the terminal |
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
./build.sh voice … # run one of the voice tools from tools/voice in its container
./build.sh soak 12 # bots play 12 more games to late waves (the short set runs in check)
./build.sh fuzz 2m # fuzz the commands players give
./build.sh netsim  # frame gaps and round trips through delay, jitter and loss
./build.sh golden  # rewrite the golden game and the launcher's golden frames
                   # after a deliberate change
./build.sh web-baseline # rewrite the survivors' measured baseline after a deliberate change
./build.sh go …    # any go command in the container; fmt, tidy and shell too
```

[docs/development.md](docs/development.md) describes the playtests, the golden game, the demo
and the animation lab. `web/PROTOCOL.md` is the contract between `td` and the page.
`docs/game-design.md` records the design decisions and why they were made.

## Contributing and licence

MIT licensed, see [LICENSE](LICENSE). The sounds and music keep the licences in their `CREDITS`
files. The Fira Code font in `web/fonts` keeps its SIL Open Font License 1.1 (`web/fonts/OFL.txt`).
The project merges pull requests that fit the spirit of the game. Anything else can live on as a
branch, and anyone can play it with `td update -b BRANCH`. [CONTRIBUTING.md](CONTRIBUTING.md) has
the details.

taildefense is developed and maintained with [Claude Code](https://claude.com/claude-code).
