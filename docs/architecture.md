# Architecture

The README has the picture of the machines and the packages. This is the rest: how one tick
travels, and why it's built this way.

The host plays its own game the way everyone else does, through a client over loopback. `td
serve` is the same host without that client. The launcher (`td`) finds games by probing every
tailnet peer on the game port; a probe gets the host's `Info` (players, wave, difficulty,
version) and hangs up.

One tick, from a key press to the screen:

```
Browser                   local td (web.Session)               host td (netplay.Server)
  │                                │                                    │
  │  {"op":"move","x":…,"y":…}     │                                    │
  │ ──────────────────────────────→│  Cmd: op, a, b, x/y to 1/8 tile,   │
  │                                │  t, text, seq                      │
  │                                │ ──────────────────────────────────→│  netplay.Exec on the World,
  │                                │                                    │  between ticks
  │                                │                                    │  every 33 ms: World.Step,
  │                                │                                    │  Encoder.Delta, shared by
  │                                │  frame: delta (or keyframe),       │  every player's queue
  │                                │  over UDP when it gets through     │
  │                                │  ack: seq, tick, behind the frame  │
  │                                │ ←──────────────────────────────────│
  │                                │  Replica.Apply                     │
  │  frame: the whole world        │                                    │
  │ ←──────────────────────────────│                                    │
  │  interpolate, draw             │                                    │
```

## Why it's built this way

- **The host is authoritative.** It simulates at 30 Hz, and each player's `td` keeps a replica fed
  by compressed delta frames (over UDP when it gets through). 30 rather than 20 puts a command in a
  frame and the frame on screen about 25 ms sooner, for half again the host's work and about a
  third more bandwidth. The rules are in seconds; the few things the balance was tuned on 20 Hz
  ticks for (a turret's or a creep's cadence, armour against damage over time, a rocket's
  fuse) say so in `internal/game` and play the same at either rate. Players send orders, not keystrokes: a
  spot to walk to (the host finds the A* path), a heading for WASD, a target, a purchase. Every
  rule runs on the host, so there's nothing to cheat with.
- **No tick without a person.** With nobody connected the host's tick does nothing: no bot
  thinks, the world doesn't step and no frame is numbered, so `td serve` waits in the opening
  break and a game everyone left waits where it was (`Server.tick`, logged once each way).
  The time it holds doesn't count as a late tick in the stats; joiners get a keyframe anyway.
- **The opening's fence is predicted too.** Before wave 1 a survivor's step is cut at a square
  about the generator (`World.fence`, `internal/game/opening.go`) inside the walk itself, not
  after it, so the page's walk prediction (`web/src/predict.ts fenceStep`) cuts its replay the
  same way from the welcome's `core` and `openingReach` and the frame's phase and wave, and
  nobody rubber-bands at the edge; the prediction fixture has walks into it.
- **Frames over UDP, everything else over TCP.** A player's TCP connection carries the
  handshake, welcomes, commands, acks, toasts, stats, chat and soundbites, which must all
  arrive in order.
  Frames go as datagrams once a hello with a token from the TCP welcome has come back over UDP
  from the same tailnet IP: over TCP one lost segment holds every frame behind it for a
  retransmit timeout (a 250-430 ms stall at 1% loss in `./build.sh netsim`), though the next
  frame would have made the lost one moot. Over UDP a loss costs one frame. Every frame on
  either path is numbered, and the replica applies a delta only on the one before it; each
  datagram unit, deflated on its own and cut into fragments under the tailnet's MTU, repeats
  the one or two deltas before it while that no more than doubles it, so a single loss heals
  without a round trip, and a longer hole asks for a keyframe. One too big for 8 datagrams
  comes over TCP, seconds late on a slow link: the deltas after it wait for it (up to 5 s of
  them), and the host, though the client asks in every ack datagram until it is in, sends
  no other until an ack says it was applied (or 3 s on). An ack waits in the local `td`
  until its frame is in. With nothing back over UDP for four round trips (at least 1.5 s),
  frames go over TCP, starting with a keyframe, but not for good: the client says hello
  whenever nothing has come over UDP for 300 ms (five a second for 5 s, then one a second for
  as long as it plays), the host answers (at once after a first fallback, then after a hold
  of 1 s doubling with each further one in a row up to 10 s), the client confirms (an ack
  datagram and a TCP message, whichever is first) and frames go back to UDP with a keyframe.
  A hello from the player's IP with its token may move the host's binding to a new port at
  any time, as a NAT that remaps a phone's hotspot mid-game needs. With no UDP at all frames
  stay on TCP. F3's `arrv` line says which, and why.
- **What a peer may cost the host is bounded**, every limit far above honest play, so no player,
  probe, bot or test meets one (`internal/netplay/server.go`, `udphost.go`):
  - Before the hello: at most 128 connections in their handshake, 8 from one address
    (loopback counts only to the total), a connection over either closed at once; the hello
    within 5 s and at most 4 KB (a real one is about 100 bytes), the rest of the handshake
    10 s more. The 64 KB write buffer and the deflater are made only once the hello parsed.
    At most 4 `tailscale whois` run at once; a join waits for a slot within its time.
  - After the join a message is refused, and the connection ended, past its type's cap: 512
    bytes for a command (at most 268), 1 MiB for a soundbite, 64 for anything else (an echo
    is 12).
  - Not a byte over TCP for 15 s, either way, and the other side is taken for gone: the host
    sends each player its stats every 2 s, and a player's `td` an empty echo every 3 s, which
    it drops when it comes back. Without that, a machine that slept or left the network held
    its connection until the kernel gave up retransmitting, minutes: a player frozen on a
    host gone, and a host refusing that player's rejoin as already in the game. A player who
    takes none of what the host writes for 10 s is let go too. Both waits start again as
    bytes move, not with each message (`internal/netplay/idleconn.go`): a soundbite takes
    longer than either on a slow link, and the echoes wait behind it.
  - A soundbite (a player's own MP3, `internal/netplay/soundbite.go`) comes at most once a
    connection: a second ends it. It is checked in the player's reader, off the tick (an MP3
    of at most 60 s, by walking its frames), and one that is not is dropped with a toast to its
    sender. The host keeps one per player ID, so at most 8 × 1 MiB, kept after its player
    leaves (the field report still names them) and dropped when they come back on a new
    connection or a newcomer takes their place. A restart keeps only the connected players'
    and moves them to their new IDs: the new game holds only who is connected, numbered again
    (`game.World.Restart`), and the host finds each peer's and each bot's player in it by
    login. A player whose queue is full at the restart is owed the welcome: it goes once there
    is room, and no frame of the new game before it (`Server.welcomed`). At a game's end only
    the MVP's is sent, to everyone, once: up to 1 MiB a
    player each game, ahead of the frame that ends it on TCP. Going up, a soundbite holds the
    player's TCP writer for as long as a megabyte takes on their link, so nothing that must
    not wait writes there itself: the session's commands and echoes go from a goroutine of
    their own (`toHost` in `internal/web/session.go`), and the client's own `MsgUDPOK` and
    `MsgResync` from a small queue that `Client.writeControl` drains, so neither the page nor
    the frames stall behind it.
  - Each player's messages draw on a bucket of 1000 a second with 2000 saved, and a command
    that plans a path at once (a move, a build, a loot: up to 12 ms of A* across the map; a
    move picked on the map first asks which stretch of open terrain each end is on, labelled
    once a map, rather than search for a way that may not be there) on
    one of 30 a second with 90 saved. The honest peaks are a steer every rendered frame while
    the camera turns (240 a second on a 240 Hz screen) and clicks (15 a second); the savings
    hold 5 s of steers and 6 s of clicks queued behind a stalled link. Past that the
    player's reader waits for a token: nothing is dropped, the acks stay in order, and only
    the flooding connection slows.
  - Chat: 5 lines at once, then one a second; a line past that is not sent, and the sender
    gets a toast saying so.
  - UDP: a hello within 100 ms of the last with its token is dropped before the tick loop
    (the client's are 200 ms apart), and a port move is logged at most once a second.
- **Every command is acked.** The local `td` numbers the commands it relays; after a tick the host
  tells each player the last one it applied, so the page can tell which of its orders a frame
  already shows, the base a prediction needs. F3 shows the link: the round trip, command to ack,
  the gaps between frames, and the host's drops, resyncs and tick spacing.
- **The browser only draws.** Your local `td` turns its replica into one compact binary frame per
  tick and sends it to the page over a localhost WebSocket, so the page keeps no delta state. The page
  draws motion a little in the past (the mean frame interval plus twice the arrival jitter,
  a tick to 150 ms) from a buffer of the last six frames, so late or bunched frames don't stutter;
  past the newest it extrapolates up to 100 ms, then waits. The evac Huey is drawn from the same
  buffer, through a critically damped spring (`web/src/scene/hueyflight.ts`): its position comes
  in eighths of a tile, so a slow Huey would move in jerks, and the camera that rides it would
  shake the whole picture. Its pitch and bank come off the spring's speed and turn, its hover's
  bob and sway ease out with its height, so it sits still on the pad; when the host
  has it gone it flies on from that speed. `web/test/huey.mts` flies one through uneven frames.
  A supply drop's Huey runs on its own clock, eased only when it falls outside what the frames'
  tenths allow. The player's own acts (a cast, a
  build, a reload) get their ring, sound and pending ghost at once; the host still decides.
  The WebSocket is a small stdlib implementation, so the Go side adds no modules for it.
- **Your own WASD walk is predicted.** `web/src/predict.ts` is a float32 port of the host's
  steer, stride, collision and stamina, with the role passives that change them (a biker's
  speed, a student's sprint), read from the frame's look. The page numbers its commands, and each frame it
  replays the ones the host's ack does not yet cover from that frame's position, so your hero
  moves the instant you press a key and is drawn now, not a delay ago; everyone else stays
  interpolated. Each ack also says which host tick a command sent at a known time landed in,
  which pins where the host's ticks fall on the page's clock. When the port is right a replay
  lands where the last one did; a correction is eased out over 100 ms, and one over 1.5 tiles
  (or a stun, a throw, death) snaps. Paused or over, the host still acks steers but walks
  nobody, so the replay stands where the host has you, W held or not, and its clock waits with
  the host's ticks (`web/test/pausewalk.mts`). A click's walk stays the host's: it is pathfinding. F3's
  `pred` line has the mean correction over 10 s and the snaps. `internal/game/predict_test.go`
  walks paramedics, students and bikers with the host's code into `web/test/predict-fixture.json`, and `npm run check`
  replays them through the port, to within float rounding.
- **Lots of creeps, cheaply.**
  - **Simulation.** Creeps live in a dense array with stable ids. They path with a single
    Dijkstra flow field from the generator and find neighbours through a spatial hash rebuilt
    each tick by counting sort. A tick allocates nothing. The field covers the whole map and
    is worked out again only when a structure appears or goes: at 640 by 400 that is about
    twice what it was at 480 by 300 (`BenchmarkFlow`, the breach and maze fields together: 10 ms
    then on a quiet machine, measured side by side with the old size at 1.9 to 2.2 times that).
  - **Network.** A frame carries only what changed: creeps that left, then a nibble for every
    other creep in id order (two bits an axis, still or an eighth of a tile either way, an
    escape for more), so a horde standing at a wall costs next to nothing; then new arrivals,
    the changed fields of creeps that were hit or turned, and of each player only the groups of
    their record that changed. All of it is deflated.
  - **Rendering.** Creeps of each kind are one instanced mesh, animated (bob, sway, burn, slow,
    hit flash) in TSL node materials on the GPU, and a second one for those past 45 from the
    camera, the same figure without the parts too small to see there (eyes, teeth, claws),
    picked per creep each frame with a little hysteresis. Their per-creep buffers start at 256
    and double as the horde grows, so a quiet field does not hold room for the whole cap. Their
    geometry is indexed, so a face's shared corners run the posing shader once. The effect pools
    draw only the slots still showing something, the ground is in 64-tile pieces that are
    culled, walls and gates are instanced per 32-tile region so the camera and the shadow pass
    cull the regions out of view, and a turret's shadowless trim is one mesh. Only the walls that
    changed go up to the GPU, and three uploads a mesh's changes only when it draws it, so those
    of a region out of view wait until it is seen again (`sendRange`). On an empty field
    that took a frame from about 950k triangles to 360k, most of the rest trees and walls with
    their shadows.
  - **Fog of war.** Its texture has a pixel for each of the 256,000 tiles, eased towards the
    team's sight every frame. `web/src/vision.ts` works the sight out once a host frame and marks
    the rows of tiles it changed, and `web/src/scene/sightfade.ts` passes over only those rows
    and the ones still easing. So the fog of war costs nothing while nobody moves, and the
    minimap copies the sight only when it changed. A change still uploads the whole texture
    (1 MB), for about a second until it has eased: three's `WebGPURenderer` ignores a texture's
    `updateRanges` on both back ends (0.188).
  - **Detail.** `web/src/scene/detail.ts` watches the frame time. When frames stay slower
    than 22 ms it steps detail down, a step at a time: the far creeps from 22 and without
    shadows, the drawing buffer at 1.5 then 1 pixel a CSS pixel, no creep shadows, a
    1024 shadow map. A step that buys too little is taken back and not tried for a while,
    and with headroom again (18 ms) it steps back up, waiting longer each time one is soon
    undone. A machine that keeps up never leaves full detail; F3 shows the level.
  - **Numbers.** At wave 40 with 8 players the game hits its 16k creep cap. The host then spends
    about 1-2 ms per tick simulating and 0.1-0.3 ms encoding, and each player gets about
    130 KiB/s over TCP, an 8 KB frame deflated to 4.5 KB (`td bench --wave 40 --players 8`).
    Over UDP it is up to about 140 KiB/s: four datagrams a tick, the repeats of earlier deltas
    only filling out the last one.
- **Generated art.** Everything drawn is built in code with three.js: models from many small
  parts on a shared skeleton, the ground and its light from shaders and the palette in
  `web/src/scene/palette.ts` (`docs/art-direction.md`). There are no model or texture files.
  The wasteland's dressing (`web/src/scene/wasteland.ts`) is placed by the page alone from a
  hash of the map, so every player sees the same, and the sim never knows it is there.
  A uniform that a scene-wide node reads (the scene's fog node in `web/src/scene/fow.ts`, which every
  lit material runs) lives in three's render group, not the default object group: three
  re-uploads an object's own uniforms only when it refreshes that object, and it skips the
  refresh for one whose material has no nodes of its own and whose instances never change. A
  loot site's truck so kept the haze range of the zoom it was first drawn at and, zoomed out,
  was drawn wholly in the haze colour.
- **Generated sound, with recordings over it.** The page makes every sound in code from what
  each frame already says (the shots, blasts and deaths of that tick, and what changed since
  the last one): the protocol carries no audio. Most sounds also have short CC0 recordings,
  which `web/build.mjs` inlines into `app.js` as base64 so the page still fetches nothing
  beside itself, played over the code's version or alone, which plays until they decode. A
  worker renders the bank, so making it never costs a frame; the build inlines the worker into
  `app.js` too, because a separate script would not load as a worker when the demo is opened
  from disk.
- **A player's `td` does not trust what comes back.** Any tailnet device can answer on the
  game port, and a host may be broken or hostile, so every string a probe reply, a refusal or
  a welcome carries, and every name a peer reports about itself to tailscale, becomes one
  line of plain text (`internal/plain`) where `td` first reads it, before `td ls`, the
  launcher or `td join` prints it. `Replica.Apply` checks every wire index before it is an
  int (a varint past 2^63 would be a negative one), caps every event list it keeps between
  drains, drops a failed frame's events, and lays structures on the map only where they are
  on it. A frame that fails may have changed the replica partway, so it is no longer synced:
  no delta goes on that base until a keyframe, which the session (`internal/web/session.go`)
  asks for with `Client.Resync` on every frame while the replica is `Broken`, at most every
  500 ms. A frame that still panics ends that game with "the host sent a frame td could not
  read" rather than ending `td`. `FuzzClientDecoders` is seeded with such frames.
- **The launcher is Bubble Tea.** It hosts, finds games and holds settings, then opens the browser
  and shows the game's status until it ends.
- **Slack is off to the side.** `cli.Slack` (`internal/cli/slack.go`) announces a hosted game
  from `cli.StartHost` and replies in its thread at each game's end: with the PNG the host's page
  POSTs to `/shot` (`web.Options.KeepShot`), or for `td serve` with text built from the
  `netplay.ServerConfig.GameOver` hook, which the tick calls once on the turn into the game's
  end and which only reads the world. Every Slack call is queued for one goroutine of its own,
  in order, each with a timeout, so neither the tick nor the page ever waits on Slack.
- **No tsnet.** The game uses the Tailscale already installed on the machine, so your identity
  and ACLs are the ones you already have.
