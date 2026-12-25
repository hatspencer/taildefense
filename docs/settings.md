# Settings, networking and updates

What the settings do, how the game uses the network, and how td keeps itself up to date. The
README lists the commands. `td config` shows each setting and where its value came from.

## Settings

The launcher lists the settings on two screens, each setting with the control its kind takes. It
saves a change the moment you make it, to the same file `td config` writes. Each screen says so
above its list.

Host a game, on the menu, opens the host screen:

- Start hosting is first and picked out, so enter, enter hosts.
- Below it are the settings only a hosted game reads (`DIFFICULTY`, `FOG`, `WAVES`, `MODE`,
  `WIPE`, `SECOND_LOOT`, `EVAC`, `TAUNT_COOLDOWN`, `SLACK_TOKEN`, `SLACK_CHANNEL`). They change there and nowhere else in the launcher.
- y copies the command the others join with.
- esc goes back.

Settings has the rest (`NAME`, `PORT`, `BROWSER`, `END_SOUND`, `VOLUME`, `MUSIC`, `RETICLE`,
`RETICLE_SIZE`, `TAUNTS`). `TAUNT_FAVOURITE` has no row:
you pick it on the Taunts screen. `PORT` stays there because joining scans on it too. The controls
are the same on both screens.

There is no Save step and nothing to confirm. The launcher saves every step of a slider, picker or
switch as it happens. Going back with esc undoes none of them, and drops only a field you are typing
in.

- Sliders: `VOLUME`, `MUSIC`, `RETICLE_SIZE` and `TAUNT_COOLDOWN`. ←/→ (or h/l) move one by 5
  (the reticle's size by 10, the taunt cooldown by 1) to the next step, no further than its range. Press enter to type an exact number.
- Switches: `FOG` (the fog of war) and `RETICLE`. ←/→, enter or space flip them.
- Pickers: `DIFFICULTY`, `WAVES`, `MODE`, `WIPE`, `SECOND_LOOT` and `EVAC`. ←/→ step through their values, round the
  end, and enter or space goes to the next.
- `BROWSER` is a picker too, through `auto`, `default`, each browser installed and `none`. Press
  enter on it to type a command instead.
- `TAUNTS` opens a screen of its own. Press enter, space or → on its row. The screen has one
  switch per taunt line. ←/→, enter or space flip a switch, and td saves it at once. esc goes back.
- On the Taunts screen, f makes the line under the cursor your favourite. A star marks it.
- Press f on the favourite to go back to `random`.
- On the Taunts screen, p plays the line under the cursor, on or off. The row says `♪ playing`.
  p does nothing until the line ends. esc stops it.
- Typed fields: the rest (`NAME`, `PORT`, `END_SOUND` and the Slack keys). You type them after
  enter. esc leaves a field as it was, unsaved.

When an environment variable overrides a setting, the launcher says so beside its value. It still
saves a change to that setting, with a warning that the shell's value still wins.

`DIFFICULTY` is `easy`, `normal` (the default), `hard` or `brutal`, for the games you host. It
scales creep health and wave size, gold, the time between waves and how tough the loot guards
are. It also scales how long a downed survivor can be revived (20 s on normal).

Hard and brutal are played at night:

- Out past the base you see only a few steps round you (twice as far with a rifle).
- The map is black until someone on the team has been there.
- The dead come out of the dark.
- Nobody tells you how many guards a site has left.

Brutal's night is darker still. You see a small pool round you and down your flashlight's beam.
Only what you, a teammate, the generator or a turret lights right now shows. Ground found before
goes back to black.

On brutal:

- You start with only a crowbar and no gold.
- The base has no walls or gates until you build them.
- The helipad is 64 tiles out.
- Loot comes once: a searched site never restocks and a shrine never refills. If the
  host lowers the difficulty mid-game, sites restock and shrines refill again.

A restart keeps the game's difficulty. The host can also change it mid-game by clicking the
difficulty chip at the top left.

`WAVES` is how long the games you host are: `15`, `20`, `30` (the default) or `40` waves, or
`endless`. After the last wave the evac Huey comes for the survivors and the game ends. `endless`
goes on until the generator falls. `--waves` sets it for one run, and the launcher's host screen
picks one. The host can also lengthen a game in play with the small `+` button by the wave counter
on the top bar. Each press lengthens the game by one step, up to endless, until the last wave is
cleared. A restart keeps the length the game had, extended or not.

`MODE` is the kind of game you host: `standard` (the default), or `blades`, a game with no guns.
In a blades game everyone picks a crowbar, a katana or a greatsword when they join (and again after
a restart). The armory sells no gun, and nothing out past the walls hands one over. Turrets, traps
and abilities are as ever. `--mode` sets it for one run, and the launcher's host screen picks it.
A restart keeps it.

`WIPE` is what happens when every survivor is down at once:

- `difficulty` (the default) ends the game on hard and brutal, and waits out the revive on easy
  and normal.
- `over` ends it on every difficulty.
- `respawn` never does: the downed come back at the base once their revive runs out.

`--wipe` sets it for one run. A rule other than the default shows on the launcher's host line and
in the Slack announcement. A restart and a change of difficulty keep it.

`SECOND_LOOT` is how often searching a place deeper, right after its search, finds something:

- `sometimes` (the default): about 30% of deeper searches do. The rest find nothing.
- `always`: every deeper search that no hit breaks off finds something.
- `off`: a place is searched once, and the game offers no deeper search.

A deeper search never finds a jackpot or a legendary blade, whatever the setting.
`--second-loot` sets it for one run. A value other than the default shows in the Slack
announcement. A restart and a change of difficulty keep it.

`EVAC` is how the games you host end with the evac Huey, after the last wave:

- `pad` (the default): clearing the last wave calls the Huey to a helipad near the generator.
- `radio`: clearing the last wave opens the radio. Someone must throw the radio mast's switch
  before a deadline, or the game is over and nobody gets out.

In a `radio` game the Huey lands on the military base's helipad. The deadline depends on the
walk from the generator to the mast, and it is shorter on harder difficulties. The waves go on
while the radio is open. An endless game has no evac, so `EVAC` changes nothing there.

`--evac` sets it for one run. A value other than the default shows in the Slack announcement.
A restart and a change of difficulty keep it.

`TAUNT_COOLDOWN` is the seconds between a survivor's taunts (J) in the games you host. It takes
5 to 120 seconds, and the default is 12. Everyone in the game waits the same time.
`--taunt-cooldown` sets it for one run. A restart and a change of difficulty keep it.

`FOG` is the fog of war, `off` by default. On, the games you host hide whatever the team cannot see, on any
difficulty. At night (hard and brutal) they always do.

`VOLUME` is the game's sound, `0` to `100`, `70` by default. `0` (or `off`) turns sound off
altogether. It is this machine's own: everyone in a game sets their own. The slider in the game's
menu (F10) changes it as you drag. It saves the level when you let go, and the next game starts
there.

`MUSIC` is the game's music, `0` to `100` of the volume, `50` by default. `0` (or `off`) turns the
music off and leaves the sound. It is this machine's own too, with its own slider under the
volume's in the menu.

Screen shake is a setting of the game page, not of td. It is on by default. A blast near you, a
slam that hits you and a hard hit on the generator shake the view.

- Press F2 in the game to turn screen shake off or on.
- The page saves your choice in the browser, so the next game keeps it.
- Add `&shake=0` to the page's address to start one game without it.

`END_SOUND` is your soundbite: the path of an MP3 that every player hears when a game ends with you
as its MVP. The MVP is the field report's, with the most kills. The soundbite plays whether the
game was won or lost, in place of the music cue the game ends on. It is empty by default, which
is none.

The file is an MP3:

- of at most 60 s and 1 MiB,
- that starts with its first frame (after an ID3 tag, if it has one),
- and is nearly all frames.

Only its first 15 s play, the last second of those fading out. A shorter one plays to its end.

`td config end_sound ~/sounds/mine.mp3` or the launcher's settings read and measure the file
before keeping its path. They say what is wrong with one that will not do. `td config end_sound ""`
clears it.

It is yours whether you host or join. td reads it again as a game starts and sends it to the host.
The host keeps it while the game and its restarts last, and sends it to everyone when you are MVP.
If the file has gone since td kept its path, or no longer passes its checks, td says so in the
terminal. You then play without it. When the MVP has no soundbite, every page plays the usual
victory or defeat cue. A page that has not received the soundbite within 3 s of the end plays
that cue too. Bots have none. The soundbite plays through the same mix as the other music cues.
So each listener's own `VOLUME` and `MUSIC` set how loud it is. Moving either changes it as it
plays. Either at `0` silences it.

`RETICLE` is `on` by default: a small reticle lies on the ground under the cursor. It shows where a
dash, a weapon art, an airstrike or an ultimate aimed at the cursor will go. A level 4 airstrike
shows its own line instead. Even on, the reticle appears only once you have one of these:

- the dash bought,
- the airstrike bought, below level 4,
- the crowbar or a legendary blade in hand,
- a weapon whose ultimate is aimed at a point (the rocket launcher).

`off` never draws it. It is this machine's own, like the volume. Its switch is under the music's
slider in the menu (F10). The switch takes effect the moment it flips, and td saves it then.

`RETICLE_SIZE` is that reticle's size, `50` to `300` percent, `100` by default. The reticle already
grows as the camera pulls back, so it stays about the same size on screen. This is a multiplier on
top of that. It has its own slider in the menu, under the reticle's switch. The slider resizes it
as you drag and saves it when you let go.

`TAUNTS` is the taunt lines your survivor may shout on J. It is this machine's own. Everyone in
the game hears your choice. A change applies from your next join. The taunt wheel (J held)
shows only these lines, by their names below. The values:

- `all` turns every line on.
- `none` turns every line off. J and the taunt slot then send no taunt and say where to turn
  lines on.
- `default` turns on every line but `fuck-you` and `starwarz`. This is the default.
- A comma list names the lines that are on: `fuck-you`, `turtles`, `name`, `creep`, `starwarz`,
  `brother`, `scum`, `bankruptcy`, `cookie`, `britney`, `christmas`, `english`, `lobby` and
  `loot`.

A list saved with `headshot`, a line td no longer has, keeps its other lines.
An empty value is refused. `td config taunts all` turns them back on, and `--reset` restores the
default. The Settings row reads like `12 of 14 on`. With a favourite it also shows a star and the
line's name.

`TAUNT_FAVOURITE` is the line you shout with a double tap of J or a click on the taunt slot. It
takes `random` (the default) or one line's name. It is this machine's own, and no command-line
flag sets it. A change applies from the next game you join or host.

- With `random`, td picks one of your lines that are on.
- A favourite that `TAUNTS` turns off also plays a random line.

The Taunts screen plays a line in the man's voice, because the host picks your survivor's look
when you join. It plays as loud as `VOLUME`, and not at all at `0`. td has no sound of its own. It
runs the first player program it finds:

- Linux: `ffplay`, `mpv`, `mpg123`, `gst-play-1.0`, `pw-play` or `paplay`.
- macOS: `afplay`.

With none of them installed, the screen names the programs td looked for.

`BROWSER` is `auto` by default. With `auto`, td finds the browsers installed (Chrome, Chromium,
Brave, Edge, Vivaldi, Firefox, and Safari on macOS) and starts the best one full screen. It runs as
an app window with a profile of its own that keeps the GPU busy even unfocused. When the game ends,
td closes it. It also prints a clickable link per browser it found, so you can start the game in
another one. It adds a plain link for any browser. The other values:

- A browser's name (`chrome`, `firefox`…) always uses that one.
- `default` opens an ordinary tab in the system's browser.
- `none` only prints the links.
- Anything else is a command run with the URL.

The prefs file also holds what the game page remembers between games. These lines start with
`PAGE_`. They are not settings, so `td config` and the launcher do not show them:

- `PAGE_FIRSTRUN`: you have closed the First steps window.
- `PAGE_PIXEL`: your choice of pixel view (F4).
- `PAGE_WEBGPU_FAILED` and `PAGE_WEBGPU_PROVEN`: how WebGPU did in your browser.

They stay on this machine and hold for every browser on it. To reset one, delete its line.

In any browser the page keeps the browser's own shortcuts (save, print, find, zoom, reload,
DevTools) out of the game. It also asks before you close a running game's page. `--no-browser` does
the same as `none` for one run, which is handy over SSH.

`SLACK_TOKEN` is the Slack bot token, `xoxb-…`, that announces the games you host in a Slack
channel. It is empty by default, which is off. `td config slack_token ""` or `td config slack_token
--reset` clears it again. A token is a secret, so td keeps it in the prefs file, which td writes
readable only by you. The token never shows in clear: `td config` and the launcher's settings show
`xoxb-…` and its last four characters. The launcher edits it from an empty field, where leaving
the field empty changes nothing.

`SLACK_CHANNEL` is the channel the games you host are announced in. It is a name, with or without
its `#` (kept as `#name`), or a channel ID such as `C0123ABCD`. It is empty by default. td announces
games only with both it and the token set. With `td serve` on a machine of its own,
`TAILDEFENSE_SLACK_TOKEN` and `TAILDEFENSE_SLACK_CHANNEL` set them without a prefs file.
[Slack](#slack) says what gets posted and how to set it up.

On a Linux laptop with two GPUs the browser draws on the one that drives the screen, usually the
integrated one. The discrete GPU of such a laptop often has no outputs of its own. Every frame drawn
there has to be copied across, which at 5K made the game slower, not faster.

## Slack

With `SLACK_TOKEN` and `SLACK_CHANNEL` both set, td announces a game you host (`td`, `td host` or
`td serve`) in the channel once it is listening:

> **Ada** is hosting taildefense on **box**
> Join with `td join box` · needs td 4f1c2ab
> Hard · 30 waves · blades · fog of war · 2 bots

The announcement always carries the join command and the td version the host runs, since the host
refuses a player on another version. The difficulty and the number of waves always show. The mode,
the wipe rule, the second loot, the evac, fog of war and bots follow, each only when it is not
the default.

When a game ends, td posts the final scoreboard picture as a reply in the announcement's thread.
The host's page draws that picture and keeps it in the screenshots folder. Every game of the same
hosting (a restart too) replies in that one thread. `td serve` has no page, so it replies with a
line of text instead. The line gives the waves held, the kills, who played, and whether the Huey
got out or the generator fell. The announcement keeps the length the game started with. The reply
has the one it ended with, if the host extended it. When only this machine can reach a game
(tailscale down), td does not announce it at all, and says so when it starts.

Slack never holds up a game. The posts go one after another off to the side. A post waits at most
10 s and the scoreboard picture 30 s. A failure shows once in the terminal, with what to do about
it. Leaving right at the end still gives the scoreboard picture a few seconds to go out.

To set it up:

1. Create a Slack app at [api.slack.com/apps](https://api.slack.com/apps) ("From scratch", in your
   workspace).
2. Under OAuth & Permissions, give it the bot token scopes `chat:write` and `files:write`.
3. Install it to the workspace.
4. Copy the Bot User OAuth Token (`xoxb-…`).
5. Invite the bot to the channel: `/invite @name` in the channel.
6. Run `td config slack_token xoxb-…`.
7. Run `td config slack_channel C0123ABCD`.
8. Run `td doctor`. It checks the token and says which workspace and bot it is and the channel it
   announces in.

Use the channel's ID, which is at the bottom of the channel's details. Slack takes a channel's name
only for a public channel. With the ID, the scoreboard picture can still go to the channel when the
announcement itself failed.

What leaves the machine:

- the host's name and this machine's name,
- the game's settings and version,
- the scoreboard picture with the players' names (or, from `td serve`, their names in the text).

The token goes only to Slack.

## Network

The host listens on its tailnet address and on loopback, port 7787, TCP and UDP. It listens on no
other interface unless `TAILDEFENSE_LISTEN` names one. That variable replaces those addresses with
a comma-separated list of hosts or `host:port` pairs, and UDP binds the same ones. The game runs
over TCP. Frames, the world sent every tick, go over UDP when it
gets through both ways. So a lost packet costs one frame rather than a stall. When UDP does not get
through, frames fall back to TCP on their own. They come back to UDP once it gets through again, as
after a phone's hotspot drops out for a moment. F3 says which, and why, on its `arrv` line.

Only the machine on the other end of a player's TCP connection, which the tailnet vouches for, can
take that player's frames over UDP. `TAILDEFENSE_NO_UDP=1`, on the host or a player, keeps every
frame on TCP.

The host identifies players by their tailnet login (`tailscale whois`). So someone who drops and
rejoins keeps their gold and weapons. Tagged devices share one login. The host tells them apart by
the MagicDNS name Tailscale gave each, not by the hostname a machine reports.

A game holds 8, bots included. Someone who left keeps their place until a newcomer needs it. Once
all 8 places are taken, a newcomer gets the place of whoever has been gone longest. The newcomer is
a fresh survivor who keeps what was built from that place. The game is full only when all 8 are
playing. A restart starts with only those still there.

td serves the game page only on `127.0.0.1`, on a random port. Its URL carries a random token. The
page's WebSocket refuses a wrong token or a page from another origin. One tab plays at a time.
Opening the URL again takes over from the old tab.

Lag? Run `td doctor`. Tailscale sends game traffic straight between machines when it can and
through a DERP relay when it cannot. A relay adds tens of milliseconds. `td ls` and the launcher's
join list show each game's path beside its ping ("23ms direct", "61ms DERP fra" in yellow).
`td doctor` says why a path is relayed:

- UDP blocked: allow outbound UDP, 3478 for STUN and 41641 for Tailscale.
- A hard NAT.
- A router with no UPnP, NAT-PMP or PCP: enable UPnP or NAT-PMP, or forward UDP 41641 to the
  machine.

`tailscale ping HOST` nudges a direct path and shows which one it took.

## Updates

The version is the git commit. td never updates itself. Only `td update` does, run by you from the
shell or from the launcher (`u`, or Update td now on its menu).

At most once an hour the launcher asks the repository (`git ls-remote` of main) whether main has
moved past the installed commit. This does not hold up its start. td caches the answer in
`~/.taildefense/selfcheck`. When main has moved on, the launcher's header says "a newer td is out:
OLD → NEW · td update installs it · or press u". Offline, or when the remote does not answer, it
says nothing. `td host`, `td join` and `td serve` say the same in the terminal and in the game page.
An install following a branch hears about its branch, never main. A pinned one (below) hears about
nothing.

A host and its players must run the same td. A host refuses a player whose version differs from
its own. The refusal names both versions and says to run `td update` on both machines. The
launcher's join list and `td ls` mark such games with ✗.

What `td update` trusts: it clones the repository the install came from, then builds and runs what
is there. The file `~/.taildefense/.repo` records that repository's address, and `TAILDEFENSE_REPO`
overrides it. td shows the address without any login or token an https URL carries. What it builds
is main's tip, or the branch (`-b`) or commit (`-c`) asked for. The clone's own `build.sh` runs the
build, in a container, and the binary it builds installs itself. So whoever can push to that branch
decides what runs on your machine the next time you update. Nothing checks the code beyond git
fetching it.

Git runs with nobody to answer it, in a session of its own with no terminal. So ssh can neither ask
for a passphrase nor confirm a host it does not already know. It fails the fetch rather than
trusting that host on first sight. There is no askpass either, and no https login prompt. Your own
`GIT_SSH_COMMAND` or `core.sshCommand` stays as it is, so ssh uses the key you chose for the host.
Either load that key into an ssh agent, or use a key without a passphrase. Every fetch is bounded:
the check for a newer td gives up after 5 s, the news after an update after 30 s.

Earlier tds had an `AUTOUPDATE` setting that updated in the background. td reads a prefs file that
still holds it as if it did not. The next change to a setting drops the line.

After installing, `td update` lists the commits it brought in, newest first. It reads them from its
own clone, deepened by 200 commits with blobs left out, which takes about a second. When it cannot
find the installed commit there, it shows the latest 15 instead, labelled as such, rather than a
guess. That happens after a dirty local build, a branch switch, or an install over 200 commits old.
The list is best-effort: a fetch that fails never fails the update. Commit subjects are anybody's
text. So td strips their escapes and control characters where it reads git's log. It does so before
it prints the list, keeps it for the launcher, or shows it in the launcher's changelog.

`td update -c COMMIT` (or `--commit COMMIT`) builds and installs one commit of main, given as 7 to
40 hex digits. Use it to go back to a version that worked, or to bisect a regression by playing. It
clones main's history without file contents (commits and trees only). The ordinary update stays one
commit deep. Before building anything, it refuses a hash that is not on main, or that is too short
to name one commit. Going back, the list after installing is the commits it took out.

td then pins the install: `~/.taildefense/.pin` holds the commit, and td forgets a followed
branch. A pinned td is never told of a newer one, nor asks. The launcher, `td version` and
`td doctor` say "pinned to" the commit. A plain `td update` stays: it says so and does nothing. If
another build has taken the pinned commit's place, it rebuilds the pinned commit.

- `td update -f` returns to main.
- `td update -b BRANCH` goes to a branch.
- `-c` with another commit moves the pin.

A host and its players still need the same commit, so a pinned host's players pin the same one.

A commit from before pins existed knows nothing of the record. It is also from when the launcher
updated itself. So it goes back to main's tip on its own, unless `td config autoupdate off` (a
setting that td still had). `td update -c` says so when it installs such a commit.

## Uninstalling

`td uninstall`, or Uninstall on the launcher's menu, removes td in one of two ways. Uninstall is
the last item above Quit, and is there only when the td running is the installed one.

Keeping the settings, the default, it removes what `td install` put in place:

- the link `~/.local/bin/td` if it points at the installed binary. It leaves any other file or link
  there alone, and says so.
- the binary `~/.taildefense/td`, and a `td.new` an interrupted install left
- the records beside it (`.version`, `.repo`, `.branch`, `.pin`, `.sha256`)
- the launcher's caches there (`selfcheck`, `.news`, a half-written `.selfcheck-*`)
- any update clone a killed `td update` left in `~/.cache`
- stopped containers its builds left in Docker or Podman, labelled `dev.taildefense.build=td`
- the golang and node images `build.sh` recorded pulling (in `~/.cache/taildefense-images`), the
  ones of the current pins included

An image goes only while nothing else names or uses it: no tag, no other repository's digest, no
container of any kind made from it. The uninstall never forces one and prunes nothing. An image
kept, or an engine that does not answer, is one line, and the uninstall goes on. Since td never
updates itself, it sets up no timer, service or cron job, so there is nothing else to undo. The
prefs file in `~/.config/taildefense` and the screenshots in `~/.taildefense/screenshots` stay, and
the output says where.

Removing everything (`td uninstall --purge`) also takes what td wrote for the player:

- the screenshots it saved (`taildefense-*.png` in `~/.taildefense/screenshots`)
- the prefs file `prefs`, with its `.prefs.lock` and a half-written `.prefs-*`
- the `browser` folder of profiles td's browsers keep for the game

The prefs file and the `browser` folder are in the config folder: `TAILDEFENSE_CONFIG_DIR`, else
`$XDG_CONFIG_HOME/taildefense`, else `~/.config/taildefense`. What the game page remembers is in the
prefs file and goes with it. What an older td's page saved in your everyday browser stays there.

td never removes a file it did not write, and removes a folder only once nothing is left in it. So a
prefix or config folder pointed at a shared place loses only td's files. The output lists what it
removed and what it left. An `end_sound` file is yours and stays.

`TAILDEFENSE_PREFIX` and `TAILDEFENSE_BIN_DIR` point either way elsewhere, as they do the install.

On a terminal `td uninstall` asks first, naming which of the two it is about to do. Anything but y
is no. `-y` (`--yes`) goes ahead without asking. Without a terminal it refuses unless given `-y`.

The launcher asks on a screen of its own, each choice with what it removes under it:

- Cancel, picked out to begin with, and what esc does
- Uninstall, keep my settings
- Uninstall and remove everything

For either uninstall it then asks "Are you sure?" with No picked out. The y key says yes. Pressing
n, esc, or enter on No leaves td as it is. Either uninstall closes the launcher, since the td it
runs from is gone, and prints what went. A running td removing its own binary is fine on Linux and
macOS, the two systems td runs on. A checkout's `./build.sh install` or the one-line installer puts
td back.
