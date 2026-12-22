# taildefense

Co-op wave defense over a tailnet: a Go binary `td` (host, client, launcher) and a TypeScript
three.js browser client embedded from `internal/web/dist`.

- Build, test and run Go and Node only through `./build.sh` (containers); never a Go or Node on
  the PATH. `./build.sh check` before committing.
- A change to how the game plays fails the golden game; rewrite it with `./build.sh golden` only
  when the change is meant, so the diff shows it.
- `./build.sh check` plays a few waves and the golden game five, on Normal: that neither moved
  says nothing about the late game, the night or a weapon the bots don't hold. A change to the
  rules in `internal/game` or to a command in `internal/netplay` also gets `./build.sh soak`,
  and `./build.sh fuzz` when a command changed (a `checker` runs them), before its branch is
  called done. A failure met on the way, yours or not, is reported with its replay line.
- A bug met in a real game is a failing test first. Then say why the playtests never met it and
  widen them in the same branch (the bots, the kits, the fuzzers, `World.Check`): a new weapon,
  evolution, ability or command is not done until a playtest uses it.
- The demo (`#demo`) is the page on a fake host. What the Go sim decides (walking and paths,
  orders, what is found or hidden, loot, waves) is checked in a Go test or on a real host
  (`docs/development.md`, "A map td made"), and a report says which of the three it was.
- A report from the owner's game with a screenshot: what the picture shows that you cannot
  explain is probably the complaint. Ask before building on a guess.
- Commits and pull requests carry no attribution lines: no `Co-Authored-By`, no
  `Claude-Session`, no "Generated with" footer or session link.
- An agent's commits follow these rules, subagents too. `CONTRIBUTING.md`, "Commits", is the
  loose form for people: the figures and the four rules bind agents only, and a person's
  `Co-Authored-By` is theirs to add.
  - Never a merge commit. A branch that needs what is new on `main` is rebased on it, and a
    worktree's branch comes into another by rebase or cherry-pick, never `git merge` or a
    plain `git pull`.
  - The subject is one imperative sentence of at most 72 characters, no full stop: what the
    change does, not the files it touched and not the whole story.
  - A description is optional, after one empty line, wrapped at 72. It follows the four rules
    below (20 and 25 words, one instruction per sentence, one name per thing, active voice),
    and two or more items are a list. The detail that used to fill the subject goes here or
    in the docs.
  - A branch with many commits is squashed before its pull request is called ready: one
    commit, or a few that are each a complete change passing `./build.sh check`. Squashing
    or rebasing a branch already pushed needs `git push --force-with-lease`; ask first on a
    branch someone else may hold.
- `main` takes changes only through pull requests: the remote refuses a direct push. Push a
  branch and open a pull request from it.
- In a worktree, `./build.sh` uses the main checkout's `.gocache` by itself, so run it without
  an environment prefix: the allow rules match only the bare `./build.sh <target>` form.
- Subagents in `.claude/agents/`, each on the cheapest model that does the job:
  - `implementer` (Opus, medium effort): one scoped change from a written brief, checked and
    committed on a branch. Give it its own worktree.
  - `checker` (Haiku): runs `./build.sh check` or a long run and returns only what failed.
  - `browser-check` (Sonnet): looks at the client through the Playwright MCP, keeps the
    screenshots in `screenshots/` and returns what it saw.
  - `model-builder` (Opus): builds or reworks one family of models in `web/src/scene` and
    iterates on its renders against `docs/artdirection.png`. One family and one worktree each;
    several in parallel. It ends with a simplify pass (hidden faces, boxes that are one face,
    sub-pixel parts) and reports triangles before and after: a model built or reworked is not
    done, whoever built it, until that pass is in the report, also when it is under budget.
  - `animator` (Opus): how one family of figures moves, judged on frame strips.
  - `art-critic` (Sonnet): holds screenshots beside the picture and lists the differences; a
    read that is not the author's. Edits nothing. Run it on a model-builder's or animator's
    shot list as soon as that agent reports, and send its findings back to the same agent for
    another round, before the branch is called done: a critic's read after everything is
    merged costs a whole pass.
  - A look that needs the sim to change (where a thing stands, its size on the map) is two
    briefs: an `implementer` for `internal/game` and the golden game, a `model-builder` for
    the view.
  - `sound-engineer` (Opus): designs or redesigns sounds in `web/src/sound`, judged by
    render, measurement and spectrogram; the owner's ear is the last judge.
  - `docs-sync` (Sonnet): updates the docs after a verified change.
- `tools/shot.py '<hash>' screenshots/<name>.png` screenshots the built client from a headless
  Chrome of its own (`&webgl` in the hash: WebGPU loses its device headless). This machine
  holds two shots at once (more come out blank), and the tool queues every agent's shots to
  that by itself, so there is nothing to coordinate; a slow shot may be waiting its turn
  (`TD_SHOT_SLOTS` for a machine that holds more). `--list` shoots a
  kept list of views each round, `--tris` prints a model's triangles, `--feet` a figure's feet
  against the ground; `#lab=places` and `&site=<name>` look at the map's places, `&night` at
  dusk (`docs/development.md`).
- How `README.md`, `CONTRIBUTING.md`, `docs/settings.md`, `docs/development.md` and
  `web/PROTOCOL.md` are written (four rules taken from ASD-STE100, not its dictionary):
  - A sentence that tells the reader to do something has at most 20 words, one that describes
    at most 25. A code span counts as one word. Table cells and list items too.
  - One instruction per sentence.
  - One name per thing, always the same.
  - Active voice. Two or more steps are a numbered list.
  - A table cell holds a short item or at most two short sentences, and no code span longer
    than about 30 characters: GitHub does not wrap one, and it starves the other columns.
    Usage lines and flags go in a code block or a list under the table.
  The other docs (`docs/game-design.md`, `docs/art-direction.md`, `docs/playing.md`,
  `docs/weapons.md`, `docs/architecture.md`) keep their own voice.
- The game has two fogs. Name each in full, "weather fog" or "fog of war", and never the bare
  word "fog" in docs, commits, briefs or reports (`docs/game-design.md`, "Glossary"). A request
  that says only "fog" is asked back before work starts. In code, weather fog is `WFog`,
  `Weather.Fog`, `sightMul`, `uFogAmt` and `fogged()` (thick weather fog); fog of war is
  `FogOfWar`, `fogOfWar`, `Vision`, `fogImg`, `fogVersion` and the `FOG` setting. The scene's
  fog (`scene.fog`, `mat.fog`, `setFog`) is a third thing: distance haze.
- Where things are written down:
  - `README.md`: what td is, setup, dependencies, commands, keys, the architecture picture. Keep
    it short; longer text goes in `docs/`.
  - `docs/playing.md`: the player's guide, essentials only, in tables and short bullets; the
    numbers go in `docs/weapons.md` and the reasons in `docs/game-design.md`.
    `docs/settings.md`: settings, network, updates.
  - `CONTRIBUTING.md`: what gets merged, playing a branch with `td update -b`, the licence (MIT, in `LICENSE`).
  - `docs/architecture.md`: one tick end to end, and why it's built this way.
  - `docs/development.md`: playtests, the golden game, the demo and the animation lab.
  - `docs/art-direction.md`: the look, after `docs/artdirection.png`: what to take from the
    picture, the palette, the sizes agreed.
  - `docs/game-design.md`: design decisions and their reasons; update it with the code.
  - `docs/weapons.md`: the armory's weapons, their stats, upgrade tracks and costs, the
    ultimates and the blades (crits, mastery, arts, evolutions); update it with
    `internal/game/defs.go`.
  - `web/PROTOCOL.md`: the contract between `td` and the page; update it with the codec.
  - `.claude/framework-diff/`: what TypeScript and three.js changed after a model's training data,
    one item per fact with its source. The framework-diff skill writes it into the rules files
    `.claude/rules/framework-diff/*`, which load for the client's files. Never edit a rules file
    there: change the knowledge file, then sync. Sync after each upgrade of those libraries.
