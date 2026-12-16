# Game feel

The browser client's feedback ("juice") system, in `web/src/feel/`. It is modelled on More
Mountains' Feel for Unity: one named **moment** plays one **recipe**, a list of small
independent **feedbacks**. A moment is something the player should feel: a hit taken, a boss
falling, a wave starting. A feedback is one thing that happens because of it: the camera
shakes, the picture holds, the HUD pulses, a sound plays.

It is view only. Nothing in `internal/game` reads it, the golden game does not see it, and no
protocol event was added for it: every moment is read off what the page already gets.

## The pieces

| File | What it holds |
| --- | --- |
| `feel/core.ts` | `FeelPlayer`: plays a moment's recipe through the handlers registered for each kind; the flash limiter; the settings. Pure: no three.js, no DOM. |
| `feel/recipes.ts` | The `Moment` names and `RECIPES`, one recipe per moment. |
| `feel/moments.ts` | `MomentReader`: finds the moments in each frame against the last. Pure. |
| `feel/shake.ts` | `CameraFeel`: the trauma shake, the directional kick and the hold, registered as the `shake`, `kick` and `hold` handlers. Pure. |
| `feel/apply.ts` | `CameraOffset`: moves the three.js camera for the draw and puts it back. |
| `feel/feel.ts` | `Feel`: the above wired together; `main.ts` makes one, `window.td.feel`. |
| `feel/scene.ts` | The `scene` channel's handler: what each moment draws in the three.js scene (below). |
| `feel/hud.ts` | `attachHud`: the `hud` channel's names and the `flash` kind, handed to the HUD. |
| `hud/juice.ts` | `Juice`: the HUD's bumps, dips, shudders, pops, landings, refusals and the edge flash, as Web Animations. |
| `hud/tally.ts` | `Tally` (a number counting to its value), `LagBar` (a bar's lost segment), `Meters`, and the spring curves the animations ease by. Pure. |

Each frame (`main.ts`, `onFrame`), `feel.onFrame(frame, you, viewX, viewY)` reads the moments
and plays them. Each drawn frame (`loop`), the player plays what its delays made due, the
listener moves to the view's target (under the Huey while riding it), the camera's offset is
applied around `world.render()` and the hold may skip the draw.

## Playing a moment

`feel.player.play(moment, { intensity = 1, x, y })`. The semantics are Feel's:

- **Intensity** is a float multiplier. A feedback's own amount (trauma, pixels, alpha) is
  multiplied by it.
- **Cooldown** is per moment, in ms (`Recipe.cooldown`). A play inside it is dropped whole,
  and `play` returns false.
- Per feedback, all optional:
  - `min`, `max`: the intensity band, inclusive. The feedback plays only for an intensity in
    it, so a light and a heavy hit share one recipe.
  - `chance`, 0..1. A chance under 1 takes one roll of the injected random source.
  - `delay`, ms on the player's clock; `update()` plays it once due.
  - `range`, tiles from the listener at which it fades to nothing; full within `near`
    (default a quarter of `range`), linear between. It needs the moment's place (`x`, `y`);
    a moment played without one is full at any distance.
- The feedbacks of a recipe run in parallel: none waits for another.

The clock and the random source are injected (`new FeelPlayer(now, random)`), so the tests run
the same every time.

## Feedbacks

Each kind is a handler registered with `player.on(kind, handler)`. Several handlers may share
a kind; `on` returns a function that removes the one it added. A handler gets the feedback, the
amount (intensity after the falloff) and where it was played (`ctx.x`, `ctx.y`, `ctx.placed`,
`ctx.moment`).

- **shake** `{ trauma }`: adds `trauma * amount` to the camera's trauma, after Squirrel
  Eiserloh's "Juicing Your Cameras With Math" (GDC 2016). Trauma is 0..1 and capped at 1. It
  decays linearly, 0.8 a second, so a full shake is over in 1.25 s. The shake is trauma
  squared: a little trauma barely moves, a lot moves hard. Each axis reads smooth value noise
  of its own seed at 14 Hz. At trauma 1 it moves the view at most 5 scene pixels on either axis.
- **kick** `{ px }`: a push of `px * amount` scene pixels on a damped spring
  (`scene/spring.ts`, 7 Hz, damping 0.45), away from the moment's place. Without a place it
  drops straight down the screen. It springs back with a small overshoot and peaks near `px`.
- **hold** `{ ms }`: the held picture, hit-stop, for `ms` times the amount, the amount at most 1. For its length `world.render()` and
  `labels.draw` are skipped: the canvas keeps its last frame and the labels stay with it.
  Interpolation, prediction, input, the HUD and the sound run on in real time; nothing touches
  the sim's or prediction's clock. At most 70 ms, and 600 ms from the end of one hold to the
  start of the next, whatever moments ask.
- **flash** `{ color, alpha, ms }`: a large or full-screen flash. The player passes it through
  the flash limiter and the colour check first, so the handler is given the alpha to draw as
  its amount and only draws.
- **scene**, **hud**, **sound** `{ name }`: the open channels. The scene, the HUD and the sound
  subscribe and play the named effect their own way. A name with no handler costs nothing.

The camera's offset is translation only, in the view plane: a rotation would make the retro
pass's outlines shimmer. Shake and kick together are snapped to whole scene pixels and clamped
to 6. `CameraOffset` moves `world.camera` just before `world.render()` and restores its
position exactly after. The labels are drawn while it is moved, so names and health bars stay
on their figures. Picking, hover, the build ghost, casts, the minimap and the rig all see the
unshaken camera. There is no offset while riding the evac Huey, and none and no
hold in the lab.

## Moments and recipes

`MomentReader` reads each frame against the last, as the sounds do. The first frame after a
welcome (a join, a restart or a reconnect) is only remembered, so a page never plays a burst
of stale moments.

The frame says what happened but rarely who did it. A shot, a crit and a blast carry no
shooter, so `crit` and `explosion` are anyone's. Their place lets a recipe's range
keep the far ones quiet. Nothing guesses ownership by who stands nearest. What is this player's
own is read off their own counters.

| Moment | When | Intensity | Place | Recipe |
| --- | --- | --- | --- | --- |
| `hurt` | this player's hp fell, alive | 4 × hp lost / max, ≤ 1.5 | them | shake 0.22; scene, hud, sound |
| `down` | this player went down | 1 | them | shake 0.6, hold 70 ms; scene, sound |
| `revived` | this player alive again (a revive or a respawn) | 1 | them | sound |
| `ownKill` | this player's `kills` rose (turret kills too) | 1 + 0.25 per extra, ≤ 2 | them | hud, sound |
| `bossKill` | a boss (kinds 5, 7, 10) died in the frame's deaths, one a frame | 1, 1.5 if this player's `bosses` rose | the death | shake 0.7, kick 4 (range 40), hold 70 ms (range 30), flash 0.3; scene, hud, sound |
| `crit` | the nearest crit blast of the frame | 1 | the blast | sound |
| `explosion` | the big blast that counts most at the view (weight / (1 + d/10)), never a shot's | by kind: airstrike 1.2, skyfall 0.9, overload 1, breaker 1.4, hulk 1.2, lightning 0.6 | the blast | shake 0.3 from 0.3 (range 22), kick 3 from 0.9 (range 14) |
| `ultimate` | this player's full ultimate meter spent, alive | 1 | them | shake 0.35, hold 60 ms; scene, hud, sound |
| `structBuilt` | a structure stands where none did, one a frame | 1 own, 0.5 a teammate's | it | scene, sound |
| `structHurt` | the structure that lost the most health this frame | 5 × share lost, ≤ 1 | it | scene, sound |
| `structLost` | a structure knocked down by the creeps (left as a ruin), not sold | 1 | it | shake 0.25 (range 18), kick 2 (range 12); scene |
| `coreHurt` | the generator lost health | 20 × share lost, 0.3 to 1.5 | it | shake 0.2 (range 30); hud, sound |
| `upgrade` | this player raised a weapon track, evolution, gear or ability, or one of their structures | 1 | them or it | scene, hud, sound |
| `goldGained` | this player's gold rose | gold / 50, 0.1 to 2 | them | hud, sound from 1 |
| `waveStart` | the phase turned to a wave | 1, 1.5 a boss wave | none | hud, sound |
| `waveClear` | a wave ended, the game not over | 1 | none | scene, hud, sound |
| `victory` | game over with this player out on the Huey | 1 | none | hud, sound |
| `defeat` | game over otherwise | 1 | none | hud, sound |

The numbers in the recipe column are the shake's trauma, the kick's pixels and the hold's ms.

## The scene

`feel/scene.ts` subscribes to the `scene` channel and plays each moment in the world itself,
through what the scene already has: the effect pools of `scene/effects.ts`, the structures'
groups in `scene/structs.ts` and the survivors' springs in `scene/heroes.ts`. No new light,
pool or material; every effect is a burst of a few dozen instances at most, so the pools'
caps bound a horde of them.

| Moment | In the scene |
| --- | --- |
| `bossKill` | A low ring rolling out three radii, dust thrown out from the body, and 0.28 s later a second burst as it comes down: debris, a dark low cloud. A scorch and a dark stain stay 30 s. Heavier rings when it was this player's kill. |
| `structBuilt` | The structure drops 0.7 tiles in 0.11 s, lands, squashes to about 0.78 of its height and springs back past 1 (`Spring`, 5 Hz, damping 0.28), keeping its volume: x and z go by 1 / sqrt(y). Dust puffs out from its foot as it lands. A teammate's falls a little less. |
| `structHurt` | A 0.22 s shudder of a few centimetres, chips of pale break and rust off its sides and a spark. Once per 350 ms per structure, whatever hits it. |
| `structLost` | Its pieces thrown out, dust rolling off the fall and a short column of dark smoke. |
| `upgrade` | On a structure (the moment's place is its centre): a pop up on the same spring and pale pixels rising off it. On the survivor: a smaller stretch (`Heroes.bump`) and fewer pixels. |
| `hurt`, `down` | Grit and a red speck or two thrown out from the body, low, so the figure stays clear; `down` adds a ring of dust at the feet. No tint. |
| `ultimate` | A warm ring and dust going out along the ground from the survivor. |
| `waveClear` | One slow, quiet ring from the generator. |
| `crit` | Nothing more: the blast's own flash and cross of sparks already mark it. |
| `explosion` | Nothing at the moment: every blast already draws itself (`Effects.blast`). What it leaves behind is there instead: a hellfire flare-up, a concussion, the generator's overload and the hulk's landing now leave a scorch or a scuff on the ground, as the explosions, skyfall, the breaker and lightning did. |

The jolts (the landing, the pop, the shudder and the survivor's stretch) move what the player
reads, so they scale with `motion()`: `SCREEN_SHAKE`, or nothing under reduced motion. At 0
they do not play and only the particles stay. A jolt moves only the drawn group: the picking
(by tile), the build ghost and the sim's footprint stay where they are. At most 24 jolts run
at once; a new one takes the oldest's place. Walls and gates, drawn by region, do not jolt.

Unlit dust reads pale against shaded ground. So the scene's dust is a step darker than the
ground it comes off, and broken up, never a neat ring of discs.

## The HUD

`feel/hud.ts` hands the `hud` channel's names to the HUD (`hud/hud.ts`, its `fx…` methods),
and draws the recipes' flashes. Everything that moves is a Web Animation of transform or
opacity, eased by a curve sampled off the puppets' spring (`scene/spring.ts`) and written as a
CSS `linear()` easing (`hud/tally.ts`). A move of a few pixels uses the same curve rounded to
whole pixels and held between samples, so the kit's pixel edges never sit on half a pixel.
Nothing runs, and nothing is read from the layout, while the HUD is idle. A redraw that patches
an element (`dom.ts` `patch`) does not stop an animation under way on it.

| Moment | What the HUD does |
| --- | --- |
| `goldGained` | The gold number swells and springs back, 1.07 to 1.2 by intensity. |
| (gold spent) | Not a moment: the HUD sees its gold fall and dips the number 2 px. |
| `ownKill` | The kill count in the top bar swells, 1.2 for one kill, up to 1.32 for several at once. |
| `hurt` | The health bar shudders sideways, 1 to 3 px by intensity, swinging smaller. The red edge is as it was. |
| `coreHurt` | The generator's bar in the top bar shudders 1 or 2 px, beside the chip's own flash. |
| `upgrade` | A ring springs out from the button pressed for it in the last 1.5 s and fades. A raised ability slot gets the ring and its icon swells; an evolved weapon slot gets the ring. |
| `ultimate` | The Q slot gets a red ring and its icon swells; so does a full meter turning ready. |
| `waveStart`, `waveClear`, `victory`, `defeat` | The announcement that says so lands bigger (an announcement just before the moment lands again). The field report comes down 28 px onto its place. |
| `bossKill` | "the abomination is down", named off the frame's deaths, "· your kill" when this player's `bosses` rose. Its edge flash: two hard amber bands round the screen, never over the fight. |

Two things are drawn from values rather than moments, so they are right whoever moved them:

- **The gold counts.** A `Tally` follows the gold on a critically damped spring: it never
  passes the value, carries its speed into a new change, and shows the value itself 400 ms
  after the last one. The element's text is always the true value; the count is drawn over it
  by `::after` with an empty alt text, so a screen reader or a test reading the text never meets
  an intermediate number. Every button's price check reads the player's gold, never the count.
- **The lost segment.** Behind the health bar and the generator's bar, a `LagBar` keeps what a
  hit took for 320 ms (the generator's 600 ms, past its chip's 450 ms hit flash), then drains
  it to the bar over 360 ms. A second hit grows it from where it is; a heal covers it.
  The health bar's segment is pale, the generator's red, since its fill turns pale when hit.

`Meters.reset` forgets both on every welcome, so a new game or a rejoin shows its first values
as they are.

Every announcement lands on a spring: in fast from above and bigger, a small overshoot,
settled in about 400 ms.

**Presses**: every HUD and armory button, ability slot and weapon slot goes down 2 px on
pointerdown and springs back on whole pixels (`--ease-press`). Pressed within 3 px of its top
edge it stays put: moving, it would slip from under the pointer and lose the click. A press the HUD will not take
(a disabled button, one marked off, a locked or cooling slot) shakes 2 px sideways instead.
A disabled button gets no click, but Chrome still sends its pointerdown, which the HUD's
capturing listener catches. Nothing moves more than 2 px under the cursor: a pop is a ring
drawn over the thing, which stays where it is.

**Motion**: with `SCREEN_SHAKE` at 0 or `prefers-reduced-motion`, `player.motion()` is 0 and
nothing in the HUD moves. The gold is its value at once, the lost segment holds and then goes
in one step, the press is down and up with no spring, and a refusal blinks instead of shaking.
A ring only fades, and an announcement fades in and out where it stands.

## Sound

The sound subscribes to its channel in `main.ts` (`Sound.feedback` in `sound/sound.ts`) and
plays only what the frames' own sounds leave unanswered. `sound/feedback.ts` lists both halves,
and `web/test/feelsound.mts` holds that list against the recipes and the bank.

A sound feedback has no `range`: `Sound.place` gives every sound the same distance rule, and a
range would apply a second one. A moment with a place is panned and fades with distance; one
without plays in the middle. A survivor's own moment (the ultimate, gold) plays in the middle,
as their gun and reload do. Every play varies in pitch and level, and the synth's voice caps,
priorities and crowd thinning apply as to any other sound.

| Moment | Sound | Length | Level | At most |
| --- | --- | --- | --- | --- |
| `bossKill` | `bossFall`: a low hit, 73 to 37 Hz (the boss music is in D), and a rumble | 1 s | 1.1, placed, reach 2.5 | one every 0.8 s |
| `crit` | `crit`: a steel snap and a short bar ring near 2 kHz, dry | 0.1 s | 0.6, placed | one every 0.09 s |
| `structHurt` | `knockWood` (walls, gates, traps) or `knockMetal` (the rest) | 0.15 to 0.25 s | 0.2 to 0.35, placed | one every 0.35 s, 0.75 s in a crowd |
| `structBuilt` | `settle`: the weight going into the dirt, teammates' builds only | 0.3 s | 0.35, placed | one every 0.15 s |
| `goldGained` | `goldTick`: one coin, 50 gold or more at once | 0.1 s | 0.25 | one every 1.5 s, none within 0.6 s of coins or a find |
| `ultimate` | `ultCast`: a sub push, 70 to 32 Hz, with its octave | 0.7 s | 0.9, Own | one every 0.4 s |

Silent on purpose, because the frames already sound them: `hurt`, `down` and `revived` (the
survivor's voice), `ownKill` (the kill knock, `KILL_GAP`), `coreHurt` (the klaxon), `upgrade`
(the impact gun at the armory or on a structure; a weapon's evolution now plays it too),
`waveStart` and `waveClear` (the sirens) and `victory` and `defeat` (`sound/cues.ts`).
`explosion` has no sound feedback: its blast sounds already. A survivor's own
build has its hammer on the key, so `structBuilt` adds nothing to it.

The buttons are not moments. One `pointerdown` listener on the document (and a keyboard's
click) plays `uiClick` for any button the HUD, the menu or the armory has. It plays `uiRefused`,
a dead thock, for a button that is disabled, `aria-disabled` or marked `off`. A press the game
refuses after it is sent plays `radio_error` with its toast, over the click. Both go to the
cue bus, so the pause's muffling does not touch them.

## Adding a feedback or a moment

- A handler for an existing kind: `feel.player.on('hud', (fb, amount, ctx) => …)`, switching
  on `fb.name`. Nothing in `feel/` changes.
- A channel feedback on a moment: add `{ kind: 'scene', name: '…' }` to its recipe in
  `recipes.ts`.
- A new kind: extend `Feedbacks` in a module of your own (TypeScript declaration merging, or
  an edit to the interface in `core.ts`) and register its handler.
- A new moment: add its name to `Moment` and `MOMENTS`, its recipe to `RECIPES`, and find it in
  `MomentReader.diff` from what the frame carries. Add a case to `web/test/feelmoments.mts`.
- Something to look at: `#demo&feel=<moment>` plays that moment every 2 seconds at the view's
  target. F3's `feel` line shows the trauma, `hold` while one runs, and the last four moments
  played, newest first.

## Limits and their reasons

- **Shake is rare.** Only big explosions near the view, `hurt`, `down`, `bossKill`, `coreHurt`,
  `structLost` and `ultimate` shake. Shots, their shells and rockets,
  and crits never do: with thousands of creeps a
  view that shook for each would never be still, and threats have to stay readable.
- **The hold is rarer.** It delays the player's own movement on screen, so only `bossKill`,
  `down` and an `ultimate` cast by this player hold. 70 ms at most, 600 ms between holds.
- **No tint over the scene** for low health (`docs/art-direction.md`): a hurt HUD effect
  stays at the screen's edge.
- **A hit creep brightens**, never painted white (`docs/art-direction.md`).
- **Flashes**: at most three large flashes in any one second in total, at full strength
  (WCAG 2.3.1), enforced in the core (`FlashLimiter`). A flash fainter than alpha 0.1 does
  not count. A flash colour is never saturated red: one whose red is 80% or more of its
  channels' sum is mixed toward grey (`safeColor`).
- **Cost**: idle, the camera feel returns at once, the camera is not touched and nothing is
  allocated. The moment reader walks the frame's players, structures, blasts and deaths once.

## Settings

Both are this machine's own, stored by td like `RETICLE` (`docs/settings.md`) and set in the
menu (F10).

- `SCREEN_SHAKE`, 0 to 100 percent, default 100: scales the shake and the kick. 0 also turns
  the hold off and stills the HUD.
- `FLASHES`, on or off, default on: off stops every large flash.

An older td sends neither, and the page takes 100 and on. The browser's
`prefers-reduced-motion` turns the shake, the kick, the hold and the HUD's movement off
whatever `SCREEN_SHAKE` says. The demo takes `#shake=N` and `#flashes=off`.

## Where this comes from

The system follows a few published principles. The agent `feel-designer` applies them.

- **One player, many small feedbacks.** More Mountains' Feel (https://feel-docs.moremountains.com/)
  plays one player of independent feedbacks. Its intensity multiplier, intensity bands,
  cooldown, chance and range falloff are the semantics above. Its springs have a frequency and
  damping and no duration, like `scene/spring.ts`. Feel 6.0 (July 2026) added sequential play;
  6.2 (October 2026) added markdown "AI Skills" for coding agents; 6.4 (November 2026) needs
  Unity 6000.5 (https://feel.moremountains.com/feel-releases). This code takes the ideas, not
  the package.
- **Trauma.** Squirrel Eiserloh, GDC 2016: trauma runs 0..1 and decays linearly, the shake is
  trauma squared or cubed, and each axis reads smooth noise.
- **Kick, permanence and weight.** Vlambeer's "The art of screenshake" and Jonasson and Purho's
  "Juice it or lose it" (both known here through secondary sources): layer effects one at a
  time, and never let juice carry the information.
- **Hit-stop.** Practitioners put it at 33 to 100 ms; above about 120 to 150 ms it reads as
  lag (secondary sources). Here the sim is on the host, so a hold only keeps the picture.
- **Distance.** Cinemachine 3.1's impulse listener attenuates by distance, with channel masks
  and a gain (https://docs.unity3d.com/Packages/com.unity.cinemachine@3.1/manual/CinemachineImpulseListener.html).
  `range`, `near` and `SCREEN_SHAKE` play those parts.
- **Accessibility.** WCAG 2.2 SC 2.3.1 allows at most three flashes in any second
  (https://www.w3.org/WAI/WCAG22/Understanding/three-flashes-or-below-threshold.html).
  Xbox guideline 117 asks that players can turn off shake and similar motion
  (https://learn.microsoft.com/en-us/xbox/accessibility/xbox-accessibility-guidelines/117).

Anti-patterns: shake on every hit saturates; a flash tied to the fire rate passes three a
second; anything the player must know has to read with every effect off.

Left out on purpose: gamepad rumble (the pad only drives menus) and damage numbers (the host
sends no damage per hit, and numbers over a horde hurt readability).
