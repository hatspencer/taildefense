# Contributing

taildefense is MIT licensed ([LICENSE](LICENSE)): play it, change it, fork it, ship your own.

## Reporting a problem

Open a [bug report](https://github.com/hatspencer/taildefense/issues/new?template=bug.yml). It
asks for `td version --offline`, your OS and the output of `td doctor`. Issues are public.
`td doctor` prints your tailnet name, machine name and tailnet IP, but never your Tailscale login.
To keep those private, replace them with `x` before you paste. Questions and ideas go in
[Discussions](https://github.com/hatspencer/taildefense/discussions).

## What gets merged

The maintainer merges a pull request into `main` when it fits the spirit of the game and they
like it. That is a matter of taste, not a checklist. A "no" says nothing about the quality of
the work: `main` is one person's idea of the game. `docs/game-design.md` records the decisions
made so far and why, which is the best guide to what fits. For anything large, open an issue
first. Ask there before you build it.

## Your own flavour

You can play a change that isn't merged. Keep it on a branch and install that branch:

```
td update -b your-branch      # build and install that branch
td update                     # later: pick up the branch's new commits
td update -f                  # back to main
td update -c 451fa65          # one commit of main, pinned until -f or -b: to find what broke a thing
```

- `td update` builds from the repository the install came from. For a branch in your fork, name
  the fork once: `TAILDEFENSE_REPO=https://github.com/you/taildefense.git td update -b your-branch`.
  A fresh machine can install straight from it with `install.sh`, which takes `TAILDEFENSE_REPO`
  and `TAILDEFENSE_INSTALL_BRANCH`.
- Everyone in a game runs the same build: a host refuses a player whose version differs. To play
  a flavour together, each player runs the same `td update -b`.
- td never updates itself. An install that follows a branch hears when that branch has new commits,
  and never hears about main. `td update` brings the new commits in.

Flavours are welcome to stay flavours for good. Rebase on `main` when you want what is new there.

## Sending a pull request

- Build and test only through `./build.sh` (containers; no Go or Node on the PATH needed). Run
  `./build.sh check` before you push.
- A change to how the game plays fails the golden game. Rewrite it with `./build.sh golden` only
  when the change is meant, so the diff shows it.
- Update what describes your change:
  - `docs/game-design.md` for a design decision
  - `docs/weapons.md` with `internal/game/defs.go`
  - `web/PROTOCOL.md` with the codec
  - `docs/playing.md` for what a player sees
- One change per pull request, against `main`.

## Commits

`main` has a linear history: one commit after another, and no merge commits.

- Put one change in each commit.
- Make sure that `./build.sh check` passes at each commit.
- Do not make merge commits. To get what is new on `main`, rebase your branch on `main`.
- Squash a pull request that has many commits before the merge. One commit is best.
- Keep more than one commit only when each commit is a complete change.
- The maintainer merges with a squash or a rebase, never with a merge commit.

A good commit message is short and to the point:

- The subject is one short line that says what the change does.
- A description is welcome when the subject cannot hold the reason or the detail.
- Put one empty line between the subject and the description.
- `Co-authored-by` lines are fine.

An example:

```
Hold the scoreboard's order while it is open

A give went to the wrong teammate when kills changed mid-wave.
The cards now take their order when the scoreboard opens.
```

These are guidelines, not a gate. The maintainer can tidy the message at the squash.

## Claude Code

taildefense is developed and maintained with [Claude Code](https://claude.com/claude-code). The
repository carries its setup:

- `CLAUDE.md`: the project's rules.
- `.claude/agents/`: the subagent definitions, such as `implementer.md`, `checker.md` and
  `browser-check.md`.
- `.claude/settings.json`: the `./build.sh` commands allowed without asking, and no attribution
  lines on commits that AI agents make.

You don't need Claude Code to contribute. The maintainer judges contributions written with any tool
or none the same way. If you do use it, it picks all of this up by itself. Put what is particular to
your machine in `CLAUDE.local.md` and `.claude/settings.local.json`, which git ignores.
`CLAUDE.md` holds stricter commit rules for agents, such as a length limit. They do not bind you.

## Licence of contributions

What you contribute is licensed under the MIT licence, like the rest of the project. You confirm
it is yours to give. Sounds, music and other assets must be CC0 or as permissive. Each one needs
a row in the `CREDITS.md` file of its folder (`web/fonts/`, `web/src/sound/*/`). Recorded sound
effects go in `web/src/sound/samples/CREDITS-sfx.md`. Those files keep the licences listed there.
