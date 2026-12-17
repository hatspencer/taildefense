# Art direction

The look of the game follows one picture, `docs/artdirection.png`: four survivors (paramedic,
mechanic, hunter, hiker) above five of the dead (walker, crawler, grabber, a brute in hi-vis and
a hard hat, a runner) on dry grass. Read the picture before changing anything drawn; this file
says what to take from it and the numbers agreed so far. A choice not made by the owner is
marked "default".

## What the picture is

- **Pixel art of real people.** Realistic proportions, about 7 heads tall, shoulders about two
  heads wide, hands and boots a little large. No chibi, no blocky toy figures. A figure reads by
  its silhouette and its kit first: cap, backpack, belt pouches, knee pads, a tool or gun in the
  hands.
- **A three-quarter view from above**, the camera about 40° above the horizon, nearly
  orthographic. A figure shows its front and one side, the top of its head, shoulders and pack.
- **One warm low sun** from the upper right of the screen. Every figure throws a long, soft-edged,
  dark olive shadow to the lower left, about as long as the figure is tall. Lit sides are warm,
  shaded sides fall to a dark olive brown, never to grey or black.
- **Outlines** are a darker shade of what they outline, near black only in the deepest folds.
  Inside a figure, creases and overlaps (strap over shirt, pouch over belt) get the same line.
- **Dry, mottled ground**: olive and ochre in patches of a few pixels, like dabs of paint, with
  darker damp patches, a few green tufts of grass, small stones and bare dirt. No tile grid shows.
- **Muted, earthy colour with a few true accents.** Clothes are worn and stained; the accents are
  small and saturated: a red medkit and cross, an orange cap, a yellow hard hat and pack, hi-vis
  orange with pale bands, a teal shirt, a purple one.
- **The dead** are the same people gone wrong: grey-green and ashen skin blotched dark red, torn
  and bloodied clothes (a white shirt with red hands on it), bare feet on some, hunched spines,
  arms hanging or reaching, heads forward. Each kind has its own posture: the walker stoops and
  drags, the crawler is on all fours, the grabber leans in with both arms out, the brute is a
  head taller and wide, the runner is thin and bent forward mid-stride.
- **Detail at the pixel**: a cross on a cap and a sleeve, pocket flaps, a belt buckle, boot
  soles, rolled sleeves, a rifle's wood and steel, a plaid lining. One or two pixels each; many
  of them.

## Palette (sampled from the picture)

| | hex |
|---|---|
| ground, lit | `#62552c` `#5e512a` `#574d29` |
| ground, dark patch | `#4d4325` `#453824` |
| grass tuft | `#5b5f3e` `#6c7a3a` |
| cast shadow on ground | `#342d1a` `#272315` |
| outline, deepest dark | `#18150f` `#1c1812` |
| skin, lit and shaded | `#b48f67` `#8a6a48` `#5e4630` |
| dead skin | `#a1845c` `#898c66` `#6c5d40`, blotches `#62381e` |
| denim | `#3a4450` `#26291e` |
| leather, boots | `#4e3621` `#62381e` |
| webbing, canvas | `#5b5f3e` `#766038` |
| accents | medkit red `#a8321e`, cap orange `#c8642a`, hard hat yellow `#d8a82a`, pack yellow `#ab8344`, teal `#2f7a66`, purple `#5a3e62`, hi-vis `#d0642a` with bands `#c8c2a0` |

The player's colour stays on the main garment (teams read by colour), but muted to sit in this
palette: about 55% saturation and worn, not a flat primary (default).

## How the client gets there

The world stays 3D and the camera still turns; the picture is reached by how it is drawn. What
is settled, with the file that holds it; "default" marks a choice the owner has not made.

- **Size on screen** (`world.ts` `autoPixel`, `camera.ts` `restDist`): a standing survivor is
  about 40 scene pixels tall at the default zoom (the picture's figures are about 45). A scene
  pixel is 2 screen pixels up to a 1250 px high window, then `round(height / 500)`: 2 at 800,
  1080 and 1200, 3 at 1440, 4 at 2160, so the scene is 400 to 650 pixels high. The default zoom
  goes by that count, so the figure is 40 pixels on any window and a bigger window shows more
  of the world: the ground in view is about 23 tiles wide and 21 deep on a 1280×800 window,
  34 by 29 at 1080p (it was 46 by 32 at any size) (default).
- **Camera** (`camera.ts`): 42° above the horizon (`TILT`) through a 12° lens (`FOV`), close to
  orthographic: the top of the screen is drawn at 0.8 of the scale of the bottom (it was 55°
  through 42°, and 0.58). A wall hides 1.1 times its height of ground behind it. Distances everywhere else
  (`rig.dist`, `#cam=`, `&dist=`, the zoom limits 12 to 75) still mean what a 42° lens would
  need for the same view; the real camera stands 3.65 times further (`LENS`), which only the
  fog, the far plane and the creeps' far model have to know (default).
- **Sun** (`world.ts`): one directional light 52° high, standing 28° round from the screen's
  right towards its top, so shadows fall to the lower left, about as long on screen as the
  figure is tall. It **turns with the camera**: the light and the shadows are the picture's
  from every side, and a model looked at from behind in the lab is lit as it is from the front.
  The cost is that shadows swing while the view is being turned (default). A weak second light
  from the camera's left, with no shadow, separates the side facing the camera from the side
  turned from the sun. In linear light on level ground the sun gives 0.75 and sky and fill
  0.27: a palette colour in the sun shows as painted, a touch warm, and its cast shadow at
  0.55 of it, a little bluer (`#5e512a` to `#342d1a`). A wall's side gets about 0.95 facing
  the sun, 0.4 facing the camera, 0.3 turned away. The shadow map is 2048 over 2.3 times the
  view's distance, 32 to 43 texels a tile at the default zoom against 28 scene pixels.
- **Painted light** (`scene/paint.ts`): `painted(material)` steps a lit material's diffuse
  light in three (none, 0.55, full; full within about 60° of the light), so a round limb has a
  lit side and a shaded side, not a gradient. The shared `litMaterial` (structures, survivors),
  the creeps and the ground use it; every new lit material should (default).
- **Lines** (`scene/retro.ts`): drawn after the scene, from depth and normals, one scene pixel
  wide. A silhouette's line lies outside the figure, on what is behind it, in the figure's own
  colour at 0.24 towards the ink `#18150f`; so it does not eat a 40-pixel figure's limbs.
  Where one part overlaps another (an arm over the chest, a strap that stands 4 cm or more
  proud of a shirt) the same line at 0.46; where a surface turns (a box's edge) its own colour
  at 0.74. So a model gets its creases by giving parts real depth, not by painting lines
  (default). A line goes into the haze with what it outlines: the fog node (`scene/fow.ts`)
  writes how far a surface is into the distance and weather haze to the normal target's alpha,
  and a line is mixed towards its fill by that much, so in fog a building fades whole instead
  of leaving its outline drawn on the fog colour. At night the ground the team has never seen
  counts as wholly in the haze, so it has no lines: the ink is lighter than its black, and a
  line there would draw every house and wreck out in the dark, searched or not. Ground the team
  has found (the host's shared map, the fog texture's green) keeps its lines, so what stands
  there shows as a silhouette in ink, over the dim fill on hard and over black on brutal. The
  line fades out over the same half tile as the fill's dithered edge, so none is drawn past it.
  The breaks on hard and brutal are day: found ground out of sight keeps 0.85 of its light and
  0.8 of its colour, with little of the olive cast (`DAY_MEM`, `DAY_SAT` in `scene/fow.ts`), so
  it reads as daylit with the edge of sight still showing; never seen stays black. It eases to
  the night's look (0.16 on hard, black on brutal) and back over a second or two.
- **Grade** (`scene/retro.ts`): nearly none, since colours are painted from the palette and lit
  to show as painted: saturation at 0.9, the darks lifted 6% towards a pale dun (`#4f4738`) for
  the dust in the air, blue taken out of the darks (to 0.88 at black), a
  vignette of 16% in the very corners, a very fine grain at the owner's request
  (each pixel up to 6.5% lighter or darker), 40 levels a channel behind unpatterned noise.
  Dusk and
  rain multiply by a cold `(0.5, 0.6, 0.86)`: a wave's night by 0.24 to 0.3 (deeper the
  harder the difficulty), rain by up to 0.25 more, half way at most. Held back from the old
  dusk's 0.35 so it does not cool the flashlights with the rest. At night (`uMoon`) the dun
  lift and the warm tint of the darks fade out and the darkest go cold instead, by
  `(0.8, 0.95, 1.5)`, fully below 4% of white and not at all above 20%: unlit ground reads moonlit blue on every
  difficulty, and the beams stay warm. The low-health warning is the
  HUD's red edge only (`.hurt` in `web/app.css`), never a tint over the scene (default).
- **Night** (`scene/world.ts`, numbers in `nightlight.ts`): a wave is fought by the warm light
  of flashlights and the generator's lamp under a weak cold moon, on every difficulty. By day
  (every break) none of this shows: the sun, sky and fill are the day's to the number.
  - *The moon* is the sun turned a cold `#7090dc`, with the sky light `#5c74b4` and its
    ground colour `#3c4c8c`. The fill from the camera turns from the day's `#fff9f0` to a
    cold `#6c8ef0`. Sun, sky and fill fall to 0.8, 0.42 and 0.36 on easy and normal, 0.25,
    0.12 and 0.18 on hard, and 0.05, 0.035 and 0.16 on brutal: moderately darker than the old
    dusk, much darker, near black. The fill is the floor: a creep in sight keeps a lit side
    to read against the ground, brutal's too. The sky and the haze go from `#161a20` to
    `#07080b` on brutal. Night and a change of difficulty in play ease over, as dusk does, and
    snap to the goal once close, so the day is the day to the number and its lights go off.
  - *Flashlights*: your own and the nearest two teammates' whose light can reach the view,
    each a warm `#ffe2b0` spot the width of the sight cone (0.45 rad each side), held at the
    chest 1.3 m up and 0.35 m ahead, aimed at the ground 7 m out. Held that low, what stands in
    it throws a long shadow away from the holder, across the ground and up walls. The shadow
    starts 0.55 m from the lamp, past the holder's own arms and gun. A teammate keeps a beam
    until another is 4 tiles nearer, and a beam fades out over a quarter second before it
    moves. Off for anyone down, aboard or in goggles. On easy and normal a beam reaches 20 m;
    on hard and brutal no further than its holder sees (the pool, brutal's beam, the scope),
    so it shows nothing the team's sight does not.
  - *The spill*: each drawn beam's holder also has a soft warm light straight down from
    2.5 m, 1 m ahead (full penumbra, no shadow), 14, 12 and 10 strong by difficulty. Its cone
    and its distance both end at the pool of sight, so it fades out there: as far as the
    holder sees round them at night on hard and brutal (7 and 3), 4 on easy and normal. It
    joins the holder to the beam, which first meets the ground some 3 tiles out. It is off
    with the beam (goggles, down, aboard) and casts nothing, so the beam's shadows stay whole.
  - *Figures at night*: they take a spot's light at 0.6 (`paint.ts` `FIGURE_SPOT`), so a
    creep close in a beam keeps its shading instead of a flat cream block. They also take a
    cold blue floor of their own (`uRim`, linear `(0.42, 0.56, 1)`): a moonlit edge where
    they turn from the camera and a little cold fill, 0.02, 0.06 and 0.08 by difficulty. A
    creep in sight but outside every light shows as a cold silhouette against the black
    ground. The ground takes none of it, and a creep the team does not see is not drawn.
  - *Smoke and dust* puffs darken with the night as the motes do (`uMoteLight`), a step
    darker and warmer still, and thin out to a fifth, so they neither lie pale over the dark
    nor hide the creeps in them. Blood and scorch marks, unlit too, sink to a third of their
    day colour. Fire, flashes and tracers keep their glow.
  - *The generator's lamp* is a wide warm spot `#ffd29a` from the work light on its tripod
    (2.3 m up at the generator's back left), aimed down over the generator, 15 m. The
    generator itself throws no shadow in it, or its canopy would swallow the yard: what stands
    round it looms out across the yard instead.
  - *Shadows*: every night light casts, crisp for the chunky pixels: one compared sample, not
    the sun's five with noise, which would shimmer as a beam sways. Your beam's map
    is 1024, the teammates' 512, the lamp's 1024, drawn every second frame (and on the first
    frame it is back, never a stale one). The shader warm-up behind the splash draws every
    caster into your beam's map and the lamp's, so the first nightfall builds nothing. Creeps and
    survivors take the night lights' shadows but never the sun's
    (`paint.ts` `nightShadowsOnly`): one behind a wall stays dark in a beam, and by day
    figures are shaded as they always were. A light that is off has no shadow pass.
- **Palette** (`scene/palette.ts`): the table above as `PAL`, with `darker`, `lighter`, `blend`,
  `stained`, and `mute`/`garment` for a player's colour. Models take their colours from it.
- **Ground**: the terrain's grass is the picture's lit ground, `#5e512a`, and the ground's
  colours are no longer multiplied in twice (which was most of the old gloom). Its patches,
  tufts and props are still the old ones.
- **Models** are built in code from parts on the shared 12-joint skeleton (`web/src/scene/rig.ts`),
  realistic in proportion, with the kit that makes each one readable. A horde still draws in one
  call per kind, so a creep's detail is paid in vertices: see the budgets in
  `.claude/agents/model-builder.md`.
- **Everything else** (walls, turrets, the generator, wrecks, ruins, trees, loot) is drawn to
  stand beside those figures: real proportions against a 1.8 m person, worn materials, the same
  palette, small true accents.

## Checking a look

`tools/shot.py '<hash>' screenshots/<name>.png` takes screenshots of the built client from a
headless Chrome (see `docs/development.md`, which also lists the lab's parameters). `#lab=art`
lays the survivors and the dead out as the picture does, at its camera and on plain ground, to
hold beside it; `&fig=N` looks at one of them, `#lab=hN&still&plain&nohud&arch=A` at any
survivor archetype at rest and `#lab=kN&still&plain&nohud` at any creep kind, `&yaw=` from
the side and the back.

## The HUD and menus

The HUD is field kit, not a terminal (`web/app.css`, `web/menus.css`, the splash's palette in
`web/src/hud/splash.ts`). Panels are worn olive-brown canvas (`--soot` `#2a2615`, the ground's
`#62552c` for edges), labels are kraft-paper tape (`#b4905a`), all text is the pale band colour
`#c8c2a0`, outlines are the ink `#18150f`. Accents keep one job each: hard-hat yellow for
readouts and what can be spent, medkit red for danger, teal for state (stamina, reload), grass
green for health. No gradients, glows or blurred shadows; bars are chunky segmented pixels.
The bottom console is only as tall as its content and no longer has a backdrop, the top bar is
32 px, and the map, console and orders card are separate pieces so the world shows between
them (default).

## The base's structures

Built from what a camp would have dragged in, at true size against a 1.8 m person
(`scene/structs.ts`, `#lab=structs` to look at them; default throughout):

- **Walls** are a palisade of sharpened logs on a low dirt berm, wired to split rails behind,
  a thick post on each tile and half a run of logs towards each neighbour, so runs and corners
  join by themselves. One half-run in five carries a sheet of rusted corrugated iron and one run
  in nine a faded blue car door wired across it: three instanced arm meshes, chosen by a hash of
  the tile, about 150 to 400 triangles a tile. **Gates** are welded scrap, a steel post with an
  amber lamp on a concrete foot and leaves of square tube, plate, bars and a hazard-striped top
  rail on a caster; lower than the logs, so a gate reads as a gap in the palisade.
- **Turrets** are real guns on real mounts: a heavy machine gun on a tripod in a sandbag ring
  (gun), a small wheeled field gun with its shield on a plank turntable (cannon), nitrogen
  dewars and a reefer unit feeding a turning sprinkler head (frost), a home-made coil on an
  insulator stack fed by car batteries (tesla), a timber watchtower with the AWM (sniper), two
  helicopter rocket pods on a pedestal welded to a truck wheel (missile), a guyed scaffold mast
  with a turning yagi (pylon). Each about 450 to 1050 triangles (the sniper 1700 with its
  rifle). Their muzzles stand where `main.ts`'s `turretHeight` and the effects put the flash.
- **The generator** is a diesel generator set in a faded yellow canopy on a skid and a cracked
  slab, its fan turning under a roof grille, with fuel drums, red cans, a cable reel and a work
  light; the old reactor's glow is gone, and its one light is a small running lamp on the
  control panel, green while it holds and flickering red as it fails. Tier II adds a radio mast
  on a scaffold tower, tier III floodlights at the corners. About 2100 triangles.
- **The armory** is a rust-red ten-foot container with a hatch cut in its front, a rack of
  rifles inside, a workbench, ammo crates and a solar panel and tarp on the roof. About 1500.
- **Turrets are drawn bigger than their tile**: the kit grows by 1.25 to 1.35 (`GROW` in
  `structs.ts`) while the pallet, platform or sandbags it stands on keep their size, so a turret
  stands chest to head high among the survivors and still sits inside its tile. The sniper's
  tower is tall enough already. The sim's footprint is unchanged; the effects' muzzle heights
  grow with them (`turretDrawnY`).
- **The generator's slab** is worn concrete the colour of the dust round it (`#665839`),
  mottled with darker and paler patches, oil stains and drifted dirt, its edge sunk in dirt.
- The owner's colour stays as a line of paint on the ground round each footprint, flush and
  worn: half the ground's colour and darkened, so a pale player colour is no white selection
  box. The track pips stay.

## The Huey and the traps

- **The Huey** (`scene/heli.ts`) is a UH-1 at its true size: 12.8 m from nose to fin, the rotor
  14.6 m across with its hub 4 m up, skids 2.6 m apart, so it stands over a survivor as a real
  one would and overhangs the 6-tile helipad (it was drawn at 0.75 of a smaller size). The hull
  is lofted through cross-sections, so the nose is round and the cabin has a real open doorway
  with a floor, jambs and the dark behind it, not boxes. Worn olive drab, faded on top and grimy
  underneath, soot behind the exhaust, a faded U.S. ARMY and tail number as flat stencil cards; the
  accents are the tail rotor's red and white tips, the yellow rotor tips, the red troop seat in
  the doorway, the gunner's headband and the surfboards. Two longboards, 3.4 by 0.72 m, are
  lashed outside the skids, nose forward, deck down, fin up and tipped toward the camera (it
  never saw them standing on edge): yellow with a deep red stripe on the door side, cream with
  a deep teal one on the left, each held by two dark olive webbing straps to tie-down rings on
  the hull. The supply and evac Huey carry them; the crashed one (its own hull) does not.
  About 2 830 triangles with the gunner and his gun (budget 3 000) (default).
- **The searchlight**: at dusk every Huey in the air, the evac's and a drop's (at night the
  radio mast's: the supply drop every tenth wave flies in the break, by day), lights the
  ground under it on every difficulty, all the way in, over the zone or the pad, and out of
  sight past the map's edge. The pool is 8 tiles round the point under the Huey (as far as
  it gives sight on hard and brutal), a warm `#ffe4b5` like a halogen lamp, brightest in the
  middle and soft at its edge: a spotlight with no falloff with distance (7), shone straight
  down from the lamp but from no lower than 7 m, so it is as wide and as bright under a Huey
  on the pad as under one at its cruising height, and a hull or crate near it is lit no harder
  than the ground. Warm, so the dusk's cold grade leaves lit pines green and crowns brown
  rather than grey. The fog of war counts the pool as lit, with the dithered edge of sight,
  worked out from where the Huey is rather than read from the map's tiles, so the forest past
  the edge is lit under it too. What flies with a lit Huey (hull, rotor, gunner, the crate on
  its sling) is out of the fog of war, hazed by distance and weather only: the fog node reads
  the tile under a surface, and with the pool shrunk by fog the nose and tail hung out over
  the dark, cut black. By day and unlit it is fogged as before. On the Huey a small lamp
  under the chin, its lens and a glow round it lit with the dusk (the glow's rim shows round
  the hull from above), and a faint added beam of the pool's colour from the lens down,
  strongest at the lens, gone at the cone's silhouette and gone before the treetops (4 to
  7 m), so it reads as light in the air and does not wash out the crowns. Two lights at most
  (the two Hueys nearest the view), always in the scene at 0 by day, so the dusk never builds
  a shader. The owner asked for the light and that it go out over the trees; its size,
  colour, brightness, lamp and beam are defaults. The lamp, its glow and the beam add 52
  triangles at dusk: 2 818 to 2 870 in `#lab=huey` (2 828 to 2 880 in some frames, both
  counted alike).
- **The main rotor is drawn as a blur, not blades** (default): at its speed a blade moves
  several metres between frames, so solid blades would stutter round as two black bars across
  whatever is under them. A faint disc, the yellow tips' thin ring, and each blade as a smear
  in three stepped layers, darkest at its leading edge, turn over the solid hub, blade roots and
  stabilizer bar, which throw the shadow. The tail rotor, small, keeps solid blades over a disc.
- **The crate** comes in on a 3 m sling under the belly, then down under an olive and white
  chute; the helipad is square concrete slabs a shade each, oil stains, a worn ring and H.
  From 14 to 26 December, by the player's own clock, it is a Christmas present on the same
  pallet and of the same size: medical red paper with a few cream dots scattered unevenly, a
  lid, a hard-hat gold ribbon round both ways, and a gold bow. The bow is a knot, two wide flat
  loops a little askew of the ribbon with dark insides, and two tails in a V across the lid; the
  sling and the chute's lines tie to its knot. It is the one festive accent, read from the grass
  by day and at dusk. 186 triangles, the olive crate 204 (default).
- **The traps** (`scene/traps.ts`): the bait pit is dug earth, spoil heaped round its rim with
  two sandbags, the floor wet and dark, four rough posts hanging haunches on chains; the
  catapult pit is a plank-lined pit edged in steel angle with yellow corner pegs, a banded timber
  arm, truck coil springs and a cut-down rusted drum for a bucket, the arrow sprayed on. The
  charge lamps are small bulbs. About 600 and 480 triangles (default).

## Effects, overlays, labels and weather

Effects are drawn in the scene's own pixels, in the palette, as things rather than light.

- **Coverage is dithered, never blended.** Effects, overlays and the fog-of-war edge cut
  their coverage against a 4x4 ordered dither (`scene/dither.ts`, alpha test at 0.5), so a
  thin puff is a sparse pattern of whole pixels, not a see-through smear. There is no additive
  blending; effects write no normal, so the outline pass leaves them alone. Colours go through
  `tame()`: saturation pulled to 0.78 and 6% of the canvas tone over them.
- **Gunfire**: a muzzle flash of two or three frames (a pale diamond, an orange one, a short
  tongue) and a wisp of smoke; short pale tracers; brass casings kicked out to the right; dust
  and a chip where a shot lands.
- **Gore**: dark blood (`#5a1810` and its neighbours; bile is olive) as specks that fall and a
  spatter on the ground that stays and dries away in patches.
- **Explosions**: a short ball of flash, rising tongues of fire stepped pale, orange and ember,
  black smoke, debris, a ring of dust and a scorch mark. Smoke is solid inside with a dithered
  rim, lit a step brighter on its sun side.
- **Domes and auras** (taunt, frost, overload...) are sparse dithered shells, not glowing
  bubbles.
- **Overlays** (`scene/overlays.ts`): one-pixel lines with a dark underline, dashed for range
  rings, area previews and footprints (crawling where something is about to happen), solid for
  the selection; bone `#d8cca0` for fine, `#c8402a` for not. Ghosts are dithered.
- **Labels and bars** (`hud/labels.ts`): a 3x5 pixel font and bars two scene pixels high in a
  one-pixel ink edge, snapped to the scene pixel grid, just over the head; a creep's bar sits
  over the top of its kind's drawn model at rest (`CreepRig` height, not the sim radius, so it
  stays on its creep in a crowd), small (6 to 16 px by size) and a quiet dried red; names in the
  player's colour, tamed. A name the font cannot set falls back to the HUD face.
- **Dust in the air**: on any day but rain or snow, which lay it, about 1400 motes of pale dust
  and grey ash, one scene pixel each, drift on the wind round the view, sinking and lifting
  (`weather.ts`, all in the vertex shader); dimmed and thinned at dusk. The sky and haze colour
  is a paler, greyer dun (`#655c44`), and past the survivor's sight a fifth of the way to the
  haze gathers in the fog's drifting banks on a clear day too (`fow.ts`, `DUST_HAZE`), so far
  ground lies a shade flatter than near (default).
- **Weather**: rain is short streaks of a dim wet grey (a few scene pixels long, under a
  third covered), never the brightest marks on screen, and a storm is more of them, not a
  curtain; snow small bone flakes. Snow settles at most about half way over the ground's own
  colour, unevenly, so its mottle and palette still show, and only lightly brightens the sky's
  bounce. Rotor wash is the ground stirred up, a step off its colour (foliage dark over a
  forest), never pale stipple punched in the canopy. The haze gathers past
  the survivor's sight and in noise banks that drift with the wind (`scene/fow.ts`), instead of
  a wash by distance from the camera, which the long lens made even over the whole view.
- **Fog of war**: its edge is cut against a dither laid on the ground in cells of about two
  scene pixels (it stays put as the view moves); out of sight goes to a dark olive, not grey.

## Survivors

A survivor is a real person, 1.8 m tall and seven heads high, sturdy as the picture's people:
broad shoulders, thick forearms, hands and boots a good deal large so they read at game zoom. The head is drawn 1.08 times true
size about the neck, for the face's sake. The body is built in metres in `figure()`
(`web/src/scene/heroFigure.ts`) from many small tapered boxes hung on the same joints the poses
use, so every animation and hold still fits it; `K` (`heroKit.ts`) turns metres into the group's
units. The poses are in `heroes.ts` and `heroMoves.ts`, the guns in `heroGuns.ts`, the blades in
`heroBlades.ts`.

- **Archetypes** (`web/src/scene/look.ts`) are the picture's people: the paramedic (collar shirt,
  cap with a cross, medic belt, daypack, knee pads), the mechanic (white tee under overalls,
  tool belt), the hunter (jacket over plaid, beanie, rucksack, scarf), the student (hoodie,
  beanie, a big yellow pack), then the builder (hi-vis vest, hard hat), the nurse (scrubs,
  scrub cap, stethoscope), the biker (leather vest, bandana, chain), the farmer (denim
  overalls, straw hat, wellies), the ex-soldier (plate carrier, helmet, assault pack, cargo
  trousers) and the office worker (shirt, tie, satchel).
- **Detail** is in many parts rather than texture: collars, rolled sleeves, belts with
  buckles, pockets, straps, boot soles, a brow shadow and a nose, eyes no bigger than a pixel.
  Every colour is muted from `PAL`. The player's colour stays on the main garment through
  `garment()` in `heroFigure.ts`: muted to 0.6 saturation and then darkened to 0.66, as deep as the
  picture's teal shirt and denim, so a figure has a clear lit and shaded side and the skin and
  accents stand out against it (default). Kit stands at least 4 cm proud so the outline pass
  draws it: pack straps, belt pouches, knee pads, the medkit, the armband.
- **Hats are read by their shape**: a cap is a round crown with a long stiff brim and its dark
  underside (the paramedic's slate with a white cross, the mechanic's orange with a pale badge),
  a beanie a folded cuff under a stepped, rounded crown. The hiker's pack is the picture's: big,
  yellow, rising over the head, with a mat rolled under it.
- **Stance**: at rest a survivor stands feet apart, one a little ahead, knees soft, the head
  turned a little aside, and carries the gun low (across the hips, or hanging in one hand); it
  comes up to the chest only to fire (`docs/game-design.md`, "Puppets").
- **Held weapons** are at true size, in wood and steel with a sling or magazine where the real
  thing has one (`gunParts`), and with flat details laid on them: ports, vents, screws, wear,
  checkering. The held AWM is 1.2 m long.
- **The katana** is a long one, in the manner of a nagakiba, at the owner's request: a blade of
  about 1.15 m on one even curve, with a long scabbard (`sayaParts`) to match.
- **Hands** close round what they hold, on a wrist (`heroHands.ts`), in every hold and
  animation. `web/test/hands.mts` poses every weapon and checks that each holding hand stays on
  it.
- **Budget** (triangles, agreed): a survivor without a gun 6000 (hard limit 6500); a gun 1200
  (the minigun, the launcher and the AWM 1600); a melee weapon 1000. The finished bodies run
  from 3974 to 5408.

## The ground and what grows on it

`web/src/scene/terrain.ts`; the lab's `&plain` stage (`stage.ts`) is the same open ground.

The world is the picture's dry country after the end: a dead, abandoned wasteland in the same
olive and ochre, the figures still the brightest, most saturated things on screen (default).
Grass has died to straw, the woods are dying or burnt, the roads are what is left of asphalt,
the lakes have sunk, and the air is dusty.

- **One painted surface, no grid.** The ground mesh carries heights only; its colour is made in
  the shader from world position, so it stays put as the camera moves and turns. Four layers
  of one tiling noise texture (one fetch each): zones of about 14 m (greener, rustier, damper),
  patches of about 2 m, dabs of about 12 cm and flecks of 5 cm. Each dab is cut to one flat
  colour from the palette's ground values (`#4c4224` `#5a4e29` `#63552c` `#6d5c30`), with
  dead-straw, rust and damp dabs over them and only a little olive green left; bare earth scars
  and pans of dried mud cracked into plates; a pixel of straw blade, a rarer green one or a
  pebble here and there (default).
- **Burnt ground**: where fire went through, patches of tens of metres (about a sixteenth of
  the land, two octaves of noise so they are ragged, not the diamonds one octave cuts) are ash
  and char, near-black browns with pale ash flecks and a singed fringe. The same field is read
  on the CPU (`scorchAt`), so the trees on it are burnt black and no live tuft grows in it
  (default).
- **Kinds of ground** come from a texture of the tiles (road, the base's yard, dry ground, damp
  forest floor and lake shore), read through a warp of about a metre and cut with dab noise, so
  the border between grass and road wanders and breaks into dabs instead of following tiles.
  Roads are trodden brown dirt with stones; dry ground paler ochre; the forest floor darker;
  shores a band of dried, cracked crust above wet mud.
- **The old roads**: over the dirt, broken stretches of warm grey asphalt (`#37332b` to
  `#474136`) crumbling at their edges, cracked, weeds of olive and straw in the cracks,
  potholes through to the dirt, and a faded yellow lane line (`#857a50`) in broken dashes down
  the crest of the road. The crest comes from a texture of the road's depth (`roadTexture`:
  four texels a tile, the road tiles blurred over a tile so a staircase of tiles becomes a
  smooth band, then an exact distance transform), so the line runs smoothly down the middle of
  a diagonal road; the ground's shader finds it with four extra reads. Under the asphalt the
  road is still the dirt road, so where it reads as a road is unchanged (default).
- **The base's yard** is the same ground trodden bare, in the same palette: the lit ground
  (`#5e512a` `#62552c`) with darker scuffs (`#4d4325`), paler ochre where it has dried, browner
  bare dirt (`#5a4628`) where it is walked most, a rare dark crack, and no green but along its
  edge, where a straw tuft or a stone holds on (painted, and as props on the yard's edge tiles).
  It reads worn next to the grass by being flatter and browner, not by being another colour.
  House floors take the same (default).
- **The map's edge** is a forest: past the last tile the ground comes down to the world
  beyond with no step (a step drew the outline pass's black line along it), and a lake that
  runs to the edge rises to it as a bank. The world beyond is a frame around the map, never a
  sheet under it: a sheet at its height lay over the lakes and drew them as flat brown ground.
  The floor there
  goes damp and dark, and a band of about 22 tiles of dark pines and broadleaves stands on it,
  thin at first and shoulder to shoulder further in, both its sides wandering by a few tiles.
  Zoomed right out, bare ground shows again past the band (default).
- **Trees** stand on tree tiles, sized against the survivors: dry pines about 2.6 to 3.6 m
  (tiers of drooping boughs, darker below; a fifth of them dying, tiers missing, the lowest
  browned and dead stubs out), broadleaves about 2.4 to 3.3 m (a forked trunk under eleven
  lumps of yellowing olive), and the dead: bleached grey trees with bare limbs, snags leaning
  hard and snapped at head height with the top lying at the foot, and burnt black trunks
  snapped off ragged with ash on the break. Outside burnt ground over a third of trees are dead
  and one stand in four is mostly dead; on burnt ground nearly all are burnt black. Crowns are
  dry olive (`#383a23` to `#655e32`), each tree tinted a little drier. They cast the sun's
  shadow. The forest beyond the map's edge is chosen the same way, and stands at about half
  its density where it burnt, black snags in a clearing of ash (default).
- **On open ground**: knee-high bushes (half of them dead, a tangle of bare grey twigs, the
  rest dry and browning), grass tufts of five blades (most dead straw, some olive going over;
  none on ash), stones, and near woods fallen logs and stumps with pale cut ends, charred on
  burnt ground. Bushes, logs and stumps cast shadows; tufts and stones are too small to be
  worth the shadow pass. Loose wasteland props (bones, barrels, signs) are `scene/wasteland.ts`'s.
- **Ruined walls** keep their styles, their colours passed through `mute` (0.72 saturation,
  0.24 dust) so no paint is brighter than old cloth, and their own material (`wallMaterial`)
  puts the fire and the years on them: whole runs of wall scorched, soot climbing them in
  streaks to a broken top gone black, and grime a hand high at their foot, all cut against
  noise into whole pixels. Water is low and stagnant, murky brown-olive (`#2a2c22`, `#393b2c`)
  with a dull sheen, sunk 10 cm below where it stood, so the shore's first ring of slope is a
  mud bank.
- **Cost**: props are instanced and culled by block as before. Triangles rose about a fifth at
  the default zoom and nearly doubled zoomed right out (bigger trees with real tiers, and many
  more tufts); the wasteland pass took some back (dead, snapped and burnt trees are a fraction
  of a pine's tiers) and added three instanced meshes (burnt tree, snag, dead bush) and a wall
  material. The ground's shader reads its textures about twenty times a pixel: the four layers,
  the warp and kinds, the yard's cracks, puddles and snow, and new for the wasteland a crack
  field, two of scorch and five of the road's depth (an R8 texture of 16 texels a tile, 4 MB on
  a 640 by 400 map, built on the CPU with the map).

## The common dead

`web/src/scene/creeps/common.ts`: the walker, the runner, the crawler (the swarmer) and the
burster, built in the survivors' units (a person 1.33 tall, seven heads) and drawn at a
survivor's height (`CreepRig.scale`, the survivors' 1.15 and a twentieth more, as a survivor
stands 1.4 to the top of its hair), whatever their radius in the sim. Limbs are tapered prisms
between joints, five-sided (four on the burster), so a limb has a lit and a shaded side without
being a block; stains, blotches and hand prints are single-sided plates of two triangles. The
stoop, the head thrust forward and the hang of the arms are the joints' rest angles, so the
animation moves the pose they are drawn in; the crawler's pose is built in. Shirt, trousers,
skin and hair are the per-creep key colours (`creeps.ts`), chosen by value as well as hue so a
figure never goes one grey: shirts from dirty off-white (luma about 145 to 170, six in fourteen)
through faded grey-blue, denim, khaki and olive to a dark vest; skin a sickly grey-green or tan
a clear step darker than any pale shirt (luma 100 to 127); trousers dark (under 80); hair
near-black to dull brown, or bald. Blood prints on the shirt are big enough to read at game
zoom (two fresh red hand-sized plates and a gore patch over the old brown); the dark red
blotches on arms and faces are fixed. Effects on the dead keep these colours, as light treatments: being slowed
multiplies them toward a cold blue (no added light), a hit brightens them for 90 ms rather
than painting them white, burning is a weak warm cast with a faint flickering glow, and being
hunted by you a weak red cast with a faint slow pulse, so a creep hit again and again (a frost
pulse, a turret's stream, a burn) stays itself, and a burning or hunting one is not one flat
orange or red. Near models 418 to 594 triangles, far ones 212 to 250: the hands, face, hems, boots and
blotches are each under a tenth of the figure's height, so `farParts` drops them (default).

## The bosses

The abomination, the broodmother and the goliath (`web/src/scene/creeps/bosses.ts`) are built in
metres against the 1.8 m survivor and set in the world by the rig's `scale`, so each stands at
its true size: big enough to read as a boss and to cover its sim radius. They are grounded body
horror made of people and what they wore, nothing that glows, dead skin from the palette,
blotched with blood, and one small true accent each.

- **Abomination**, about 3.1 m and as wide: four or five of the dead grown into one heap on two
  legs that were never the same person's. A man in a bloodied white shirt leads out of the
  front; a flannel shirt, a grey hoodie and an upside-down denim jacket (a leg in jeans kicking
  out of it) are fused into the mass; heads sunk into the shoulders; arms everywhere, two long
  ones it knuckles along on. The accent is a nurse's teal scrubs sleeve on a dead arm.
- **Broodmother**, about 2.6 m long: a woman's chest and head rising out of the front of a belly
  swollen to the ground and a back swollen behind it, the brood pressing out under the skin (a
  hand, a face, a knee), on all fours on her own thin limbs. Her dress, burst down the back, is
  stretched in strips over the swell; its faded plum is her accent.
- **Goliath**, about 4.8 m, near three survivors: a giant man still in his work clothes, a
  welder's leather apron and gauntlet, a rigger's harness, work trousers and steel-toed boots,
  stitched where he split, a chain wound round his right fist and dragging, the welding hood
  pushed up on his head with a yellow sticker on it, his accent.

Each keeps under 1600 triangles near and 250 far: the big shapes are open-ended prisms and a
lump or two, and anything long and thin that is not silhouette (veins, straps, a dead arm) is
made of short pieces, so the far model drops it.

## How the dead move

The common dead and the bosses are animated in their joint tables (`common.ts`, `bosses.ts`)
and the shared shader (`creeps.ts`); the picture's postures are the rest poses, and the motion
keeps them broken rather than square. The heavy and special dead (`heavy.ts`) take the same
gait, flinch and death from their own joint tables, but hold their pose by rest angles alone:
they use none of `tilt`, `crouch` or `lunge`, and the crumple's `edge` and `lie` are the
shader's defaults for them (the notes below on those apply to the common dead and the bosses):

- **Never a straight limb or a square pose.** Every elbow and knee rests bent; a joint's `tilt`
  holds it off true (a listing spine, a head hung to one side, an elbow turned out) and lolls it
  slowly, each joint out of step with the next; the right side gets its own rest angles where a
  mirrored twin would stand too even.
- **Gaits** match each rig's `stride` so the planted foot does not skate: the walker steps with
  its left and drags its stiff, turned-out right, lurching over the good leg, one arm hanging
  loose and swinging late, the other half raised with the elbow bent; the runner sprints bent
  double, heels kicked up, the arms pumping with the claws hooked; the crawler goes hand and
  opposite knee together, the reaching hand lifting; the burster waddles on wide legs, the
  belly rolling after the hips; the abomination heaves on a leg and the opposite knuckled arm,
  its extra arms groping out of time; the broodmother walks like a beast, the elbows out like
  a crab's and the belly and back swinging after her steps; the goliath treads slowly, sinking
  into each step, the chained arm swinging less than the other.
- **Blows** wind up the other way first (an optional `crouch` sinks the pelvis) and land fast,
  the body carried forward (`lunge`); the burster swells, arms flung wide.
- **Deaths crumple** (default): the knees give and the body folds over 0.3 s, then it tips over
  (accelerating, as a fall does) about an edge ahead of the feet (`edge`), letting go of most
  of the fold, the arms less, and sinks (`lie`) to lie on the ground. A rig with `fall` 0 (the
  crawler, the broodmother) collapses flat where it is, its limbs giving.

## The heavy and special dead

The brute, mauler, hound, spitter and hurler (`web/src/scene/creeps/heavy.ts`) are built on the
same footing as the common dead, so all the dead read as one family: in the survivors' units (an
ordinary man 1.33 tall, seven heads, the walker's frame), limbs and trunks as tapered prisms
between joint points, the same head (the walker's, a seventh of the height, a little less on
the brute), bands, stains and blotches as plates lying on the prisms' faces. `scale` stands an
ordinary man at a survivor's 1.8 in the world. The stoop, the reach, the hang of the arms and
the bend of the knees are the joints' rest angles, so the gait moves the pose they are drawn in.
Their key colours (shirt, trousers, skin, hair) vary per creep, the mauler's excepted; their kit is painted and fixed.

- **Spitter**: the picture's grabber, an ordinary man of a survivor's build leaning in with both
  arms out, elbows bent and hands drooping, one arm higher than the other, one foot ahead; a
  torn bloodied shirt and dark trousers, the throat swollen into a sac under a dropped jaw, a
  yellow-green run down the shirt from the mouth.
- **Brute**: the picture's: about 2.05 m, a head taller and broad, but a man's head on a bull
  neck, sloped shoulders, long arms hanging forward with the elbows out, real legs with the
  knees soft; the trunk is the hi-vis vest itself, open down the middle on the blue-grey work
  shirt, pale bands up each front and round the belly, the sleeves rolled, a yellow hard hat
  sitting up on the crown so the face shows under the brim. He lumbers: the body dips on each
  footfall and rolls over the standing leg, the shoulders counter the hips, and both fists come
  down together.
- **Mauler**: told from the brute at a glance: about 1.22 times a man and top-heavy, a hump of
  shoulders (peak 1.42 units) over a sunk head, wide shoulders on narrow hips, short crouched
  legs, the chest leaning forward at rest. Its colours are fixed, none per instance: a bone-pale
  smock with stains and a ragged hem, soaked brown-red in the skirt with clots and drips,
  leather straps crossed on the back, grey-green dead skin with blood to the elbows, dark
  wellingtons, a paler head with a dark fringe. A thick rusted iron meat hook stands over its
  back above the hump, the tallest point (1.59 units); there is no cleaver. It charges low and
  quick, trunk pitched forward and dipping at each footfall, the long arms hanging in front.
  The wind-up (also the grab's reach and hold) rears on bent knees with both arms raised
  together; the blow, and the throw, which is sent as one, drives both fists into the ground;
  it dies on its knees and then on its face. 476 near, 226 far triangles. Default: the numbers
  above were the implementer's, not the owner's.
- **Hound**: a big dead dog, 0.75 m at the shoulder: a deep chest and tucked waist in prisms, a
  tan coat with a dark saddle (the instance's hair) worn through to ribs and raw skin, the head
  carried low with the lips gone from the teeth. It gallops, crouches and leaps.
- **Hurler**: tall and rangy in a torn canvas jacket open on the shirt, a swollen left shoulder
  and a long thick bare arm with a lump of concrete and rebar in the hand at the knee, the right
  arm thin in its sleeve.

Near models 330 to 580 triangles, far ones under 250: the far model keeps the trunk, limbs,
head and hat and drops the hands, boots, faces, bands and stains (default).

## The wasteland's dressing

`web/src/scene/wasteland.ts` dresses the map as the end of the world: what people left, what
was left of them, and the army's warnings that did not hold. It is set dressing only: nothing in
it collides, nothing is searched, and the sim never hears of it.

- **Same world for everyone.** It is placed from the map alone (tiles, sites, the core, the
  build radius) with a hash, so every player sees the same props in the same places. Nothing
  assumes the map's size.
- **What there is.** Skeletons and bones, blood stains and drag marks, suitcases and clothes,
  tyres, oil drums (tinted per instance) and jerrycans, pallets, a shopping trolley on its side,
  wire and picket fences and their broken bits, coils of razor wire, power poles with sagging
  wires (some fallen), bent road signs, boards that say QUARANTINE, KEEP OUT and TURN BACK in
  the HUD's 3x5 pixel font (painted on both faces), traffic cones, shell craters, burnt patches,
  trash, body bags, graves, and crows. The countryside's: round bales lying on their curve and
  small square ones (grey-gold, some rotted dark, now and then one burnt black on a scorch),
  scarecrows on their posts in a brown coat and hat, leaning, arms out across the default view,
  wheelbarrows tipped on their side, galvanised troughs with green water, stone well heads with
  a hand pump, a farm cart down on the side its wheel came off, feed sacks, a dead cow on its
  side (brown, black or tan by tint) and dead sheep. The roadside's: bicycles let fall, wheelie
  bins knocked over, mattresses and armchairs dragged out of houses. The army's: czech hedgehogs
  of three steel angles, green ammunition cans and an open crate, spent brass, sandbags in a ring
  half fallen in, stretchers, a soldier's field grave (rifle in the mound, helmet on the butt),
  a supply drop's parachute spread over its crate, a tank's tracks pressed into the ground as
  two ruts, torn sheets of painted metal, a helicopter's bent rotor blade, long scorch streaks
  and spent red flares.
- **Writing on the ground.** What the last people painted in white for a helicopter or for
  whoever came after, in the same pixel font, a kind each: HELP, SOS, ALL HOPE IS GONE, ALIVE
  INSIDE, DEAD INSIDE, NO CURE, GOD HELP US, FORGIVE US, TURN BACK, SEND FOOD, THEY ARE HERE,
  RUN, WE ARE STILL HERE, NO FUEL, SAVE US, the paint can dropped at the end. They are rare, under ten on
  a map, so finding one is an event: about one house in thirty has one (the better houses a
  little more often, and more hopeful), a landmark has one about one time in four, and it fits
  the place: NO FUEL at the gas station, NO CURE at the quarantine camp, GOD HELP US at the
  church, SOS by the crashed plane. Two or three lie far out in open country. A writing only goes on
  bare ground: no tree beside it or between it and the camera, no bush, log or stump of the
  terrain's under it, no other prop on it, and none later laid over it.
- **Where it goes tells the story.** Poles stand along roads on one verge every few tiles, wired
  to their neighbours. Where each road leaves the base is a checkpoint that failed: wire dragged
  to the verges, cones knocked over, a QUARANTINE board, drums, a burnt patch, the dead in bags.
  A wreck has its people's luggage, a drag mark, sometimes one of them. Houses get a half-gone
  yard fence, bags by a wall and their junk round them; the station oil by its pumps and garage
  junk; the plane its luggage, seats and torn metal along the scar, scorch streaks where it slid,
  burnt ground and craters, but not under its wing; the church a graveyard on the side away from
  its tower; the shrine bones and fire. A checkpoint also has hedgehogs dragged to the shoulders,
  a sandbagged post with brass by it and burnt-out flares; the army's trucks and armoured vans
  ammunition, brass and their ruts round them; an ambulance sometimes its stretcher; an outpost
  sandbags at two corners and sometimes a parachute; the quarantine camp and the checkpoint
  landmarks the camp's leavings (sandbags, ammunition, stretchers, flares) round them. One house
  in three was a farm, its yard on one side with bales, sacks, a barrow, a trough or a cart,
  and most farms their crop field beyond it.
  Open country has a fence line now and then (stopping at a field's edge), fields gone to waste
  (a row of bales, often beside the crop field they came off, a crop field on its own, a few
  dead sheep or a cow with crows at them, rarely a supply drop with whoever went out to it),
  and little else.
- **The crop field.** A plot about 7.6 by 5.8 m of furrowed soil with a bare headland round
  it, seven rows of the failed crop on the ridges: dry stalks and weed in long low clumps,
  straw to weed green, shin high at most, with gaps where it never came up. It lies square to
  the map, on open grass, sand or dirt clear of roads, water, trees, the terrain's bushes and
  anything already laid, and nothing is laid on it after. A scarecrow stands in the bare middle
  of the middle row, a crow on an arm one time in two and often a few on the ground in the
  rows. A scarecrow is never put up alone: it always stands in its field. One instance a field
  (`crop`, 336 triangles); `Wasteland.cropField(x, z, seed)` lays one, for the farms, the open
  country and `millSite`. Ruts and scorch streaks
  near a road run along it. Density rises from nothing at the build radius to full twelve
  tiles out.
- **Tables.** What lies about is picked by weight from a table for where it is: `ROAD`, `RUIN`
  (by walls and houses), `OPEN`, `CRASH` (the plane), `GARAGE` (the station), `CAMP` (the
  army's places), and, exported for the sites being added elsewhere, `ARMOR` (round a wrecked
  tank or APC: brass, ruts, ammunition, hedgehogs, scorch, sandbags, a field grave), `HELI`
  (round a crashed helicopter: torn metal, flares, scorch, a rotor blade, a stretcher, bones)
  and `MILL` (round a windmill: bales, sacks, a barrow, a trough, a cart, a well head).
  `strew(table, x, z, rIn, rOut, n, seed)` scatters one round a point, and `armorSite`,
  `heliSite` and `millSite` dress such a site (the windmill with its crop field and scarecrow);
  the hook for them is marked in `Wasteland.site()`. A site kind the file does not know yet
  gets its footprint kept clear.
- **Never in the way of reading the game.** Nothing on water, on solid tiles, in a wreck's box,
  on a site's loot, inside a landmark or the helipad, or inside the build radius: the yard stays
  clean. Nothing upright is the size or colour of a find, a survivor or a creep; the dead are
  bones and bags lying flat in bone and old-blood browns (darker than the game's own fresh gore).
  Fog of war covers it as it does everything lit.
- **Crows** sit on carrion and on pole crossarms, turn, hop and peck, and take off when a
  survivor comes within about 4.5 tiles or a creep within 3, flying away and coming back after
  a while. Three instanced meshes: sitting, wings up, wings down, holding only the crows whose
  reach (wider in flight) is in view.
- **Cost.** One instanced mesh a kind, 56 in all with the crows, culled by 16-tile block like
  the terrain's scatter. Every prop has a rank: set pieces (poles, wires, boards, checkpoints,
  scarecrows, carts, parachutes) are kept at every detail level, the rest go by rank as the
  detail governor's day steps come (`detail.ts` Settings `props`: all at full detail and after
  the first, then 80%, 65%, 50%, 40% of them after the second to the fifth), and the low kinds
  stop casting shadows from the third. The night's shadow steps leave them alone. On the demo's
  480x300 map: 2912 props at full detail (2782 before the countryside and the army's kinds),
  2588 / 2372 / 2105 / 1942 after the second to the fifth day step,
  four crop fields and 166 crows (197 before). Kinds run from 72 triangles (a wire) to 832 (the QUARANTINE board); the new
  ones from 80 (ruts) to 357 (the cart) and 337 (the cow), most under 150. F3's `tris` at the
  default zoom moved by under 10k, down rather than up as the fields and their headlands take
  ground the scatter had (698k to 686k at the base, 777k to 771k by a farm, 884k to 877k in a
  hamlet, 731k to 726k by the army's trucks); a view with many of the new kinds in it draws up to about 25 more
  calls.

## The world's finds

Everything a survivor searches or picks up is in `web/src/scene/loot.ts` (sites) and
`web/src/scene/guns.ts` (dropped weapons), and `#lab=loot&plain&nohud` lines it all up, closed
above and searched below, with survivors among it for scale.

- **Scale.** Props (the fridge, the crate, the pump, the counter) are built in metres at 0.85
  units to the metre, which is the survivors' own size (a 1.8 m person is about 1.53 units). Vehicles are built in metres too, but at 0.55 units to the metre:
  the sim's solid box for each wreck (`wreckHalf` in `internal/game/wreck.go`) is about two
  thirds of a real car against a survivor, and the model has to fit the box a survivor walks
  round. So a wreck is a true-proportioned vehicle at two thirds of its size beside a person;
  growing the boxes would change play and the golden game, which is a decision for the game,
  not the art. The motorbike, whose box is small, gets 0.7 units to the metre, nearer its true
  size, upright on its side stand. The plane, its engine, the church and the shrine's altar are
  built in tiles, at the size their walls take on the map.
- **What makes them read.** Wheels sit in cut arches, with glass, door seams, handles, mirrors,
  lights and bumpers as real steps in depth (about 4 cm or more), so the outline pass draws them.
  Paint is one faded body colour per car, picked per instance from a dusty list; a company
  colour is the only bright thing on a vehicle: the cruiser's light bar, the ambulance's red
  band, the bus's yellow, the armoured van's teal stripe.
- **Searched.** The open model swings doors, bonnets, boots, lids and fridge doors on their
  hinges, empties what was inside onto the ground, and is drawn at 0.72 of its colour with no
  glint. The glint sits 0.4 over the closed model's top, measured from its geometry.
- **Cost.** Each kind and state is one instanced mesh in one material, so the finds cost at most
  one draw per kind and state on screen, plus one for the glints and one for the station's
  canopy. Closed / open triangles: house 276/308, car 1036/1168, crate 432/420, pickup
  1072/1064, cruiser 1072/1216, ambulance 1004/1112, bus 1056/1116, army truck 1352/1464, counter
  396/300, pump 364/196, fire engine 1492/1840, armoured van 1056/1128, camper 1066/1138,
  motorbike 532/568, plane 1564/1576, engine 232/88, church 1844/1812, shrine 656/468.
- **The army's wrecks and the windmill** (`armor.ts`, `helicrash.ts`, `windmill.ts`). The tank
  and the APC are vehicles at 0.55 units a metre in the army truck's olive, held to their sim
  boxes (the APC 2.3 by 1.04 tiles, the tank 2.6 by 1.24, its gun reaching about a tile past):
  the tank a burnt-out main battle tank, soot over the engine deck and hatches, never searched
  so only built closed; the APC an eight-wheeled carrier, ramp shut or, searched, lowered. The
  helicopter is the flying Huey's own hull at about 0.78 of it, belly-landed and
  rolled a little onto its side with a crumpled nose, a red troop seat showing through its
  cargo door until it is searched, tail boom
  and a rotor blade broken off beside it, inside a 3 by 1.2 tile box. The windmill is built in
  tiles like the church: a stone tower mill (tower 5.6 tiles, sails' top tip 10.3, under the
  church's 11.4 spire) on a solid circle of radius 1.1, its lattice sails turning. Each is in
  the lab (`#lab=loot&fig=16` to 19). Heights and the windmill's proportions are defaults.
- **The deck's places** (`watertower.ts`, `boathouse.ts`, `survivorcamp.ts`, `scrapyard.ts`,
  `fairground.ts`, `sawmill.ts`; the lab's `#lab=places&site=NAME`, with `&searched` for the
  opened state). Each is built to its sim box and size (`docs/game-design.md`, "Small places" and
  "Yards"). The fairground is the one lit place: its bulbs glow, additive and with no light of
  their own, once its generator is thrown. The scrapyard has no lamp, a default. Heights
  and proportions are defaults.
- **The military base** (`base.ts`, laid by `places.ts` from `BASE_PLAN`) is built in tiles,
  piece by piece where the plan puts it: the fence a wall per tile (posts, chain-link, one coil
  of razor wire a run and a barbed strand each side, thinned to about 440 triangles a tile, as
  the hundred-odd tiles of it are most of the base's cost), the armoury a pale concrete
  blockhouse with "ARMORY" and "12" stencilled on it as the Huey wears "U.S. ARMY", the
  sandbags in runs and corners, the hangar a ribbed half-round in faded grey-green, the towers
  on lattice legs, the hut, the snapped barrier in red and white, the helipad's slabs with a
  worn ring and H, a windsock, and the torn stretch lying flat. No terrain block stands under
  any of them. Over the whole base the frame draws about 240k triangles more than the same
  view of open ground, outline and shadow passes included. The armoury's lettering and how
  pale its concrete reads at dusk are defaults.
- **Not here.** The ruins' walls and the shrine's court are `web/src/scene/terrain.ts` (the
  shrine's plan is shared from `shrine.ts`); the airdropped crate on its way down and the Huey
  are the helicopter's and the effects'. A dropped weapon is the model the survivor carries
  (`gunParts` in `heroGuns.ts`), lying on its side on the ground, drawn at 1.3 where the hand holds it at 1.15.
