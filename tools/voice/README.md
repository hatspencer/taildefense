# tools/voice: the taunt lines

The taunt lines `web/src/sound/samples/impacts/shout_{m,f}_N.mp3` are not recordings. Piper
speaks, Praat PSOLA moves timing and pitch, a light shout chain and levelling finish, and a
speech recognizer has to hear every word before a take is kept.
`web/src/sound/samples/CREDITS-sfx.md` says what was measured for each line and what Piper was
given to say. A reference clip is used as numbers only: it is never sampled, cloned or
committed.

| File | What it does |
| --- | --- |
| `voice.py` | The building blocks: Piper, PSOLA, the chain, levelling, MP3, faster-whisper, and the analysis the others share. |
| `measure.py` | Measures a reference clip as numbers, printed and as JSON. |
| `plot.py` | Draws a built line's pitch and intensity over a measured JSON. |
| `lines/<line>.py` | Builds one line, with its measured numbers as data. |
| `lines/<line>.json` | A line's measured numbers, where they are not in its script. |
| `Containerfile`, `enter.sh` | The image and the entry `./build.sh voice` runs. |
| `requirements.txt` | The packages the tools need, pinned. |
| `requirements.lock` | Every package, resolved, with hashes. The container installs exactly these. |
| `lock.py` | Adds the hashes to `requirements.lock`. |
| `requirements-measure.txt` | Optional: yt-dlp and demucs, to fetch a song and separate its vocal. |

## Run the tools

Every tool runs in a container through `./build.sh voice`, from the checkout's root.
`<scratchpad>` stands for your scratchpad's path, or any folder outside the checkout:

```sh
./build.sh voice measure <scratchpad>/clip.wav --json <scratchpad>/clip.json
./build.sh voice plot <scratchpad>/overlay.png --ref <scratchpad>/clip.json <scratchpad>/take.wav
./build.sh voice lines/turtles
./build.sh voice python -c 'import voice'
```

- The first word names the tool: `measure` is `tools/voice/measure.py`, `lines/turtles` is
  `tools/voice/lines/turtles.py`.
- A relative path is read from the checkout's root. An absolute path in the checkout is
  rewritten to its place in the container.
- An absolute path outside the checkout is mounted into the container at the same path, also
  after an option's `=`. A path with a space in it does not work.
- `build.sh` refuses to mount `/`, your home, its parent and the dot-folders in your home.
- Run the command in the bare form `./build.sh voice ...`, with no variable before it.
- A line script run with no arguments writes into `web/src/sound/samples/impacts/`. Use
  `--out` to write somewhere else first.

The first run builds the image and fills `.voicecache` in the main checkout. A git worktree
uses the main checkout's `.voicecache` by itself. `.voicecache` holds:

- `venv-<stamp>`: the packages of `requirements.lock`, one folder for each `requirements.lock`
  and image. A run removes the others after three days unused;
- `voices`: the two Piper voices, fetched once and checked against `VOICE_SHA256` in `voice.py`;
- `hf`: the whisper models `base` and `small`, fetched once;
- `pip`: pip's download cache.

The image holds Fedora's Python 3.12 and ffmpeg 9.0.3 with LAME 4.0, pinned in `Containerfile`.
The shipped MP3s name the ffmpeg and LAME versions in their header, so another ffmpeg changes
the bytes. To add a package:

1. Add it to `requirements.txt`, pinned.
2. Run `./build.sh voice relock` to rewrite `requirements.lock`, with hashes.

A changed `Containerfile` builds a new image. A successful run removes a voice image of another
`Containerfile` after three days unused.

The voices: `en_US-joe-medium` (the man) and `en_US-ljspeech-high` (the woman) from
rhasspy/piper-voices (MIT; their model cards name only CC0 or public-domain training speech).

## Measure a reference clip

Run `measure.py` on the whole clip before the first render of a line after it:

```sh
./build.sh voice measure <scratchpad>/clip.wav --json <scratchpad>/clip.json --plot <scratchpad>/clip.png
```

One run prints, and writes as JSON:

- the noise floor, and where the voice starts and stops over it, from Praat's intensity;
- what faster-whisper `base` and `small` hear, with each word's times as heard and clamped to
  the voice;
- the pitch track over the voice, its median and range;
- an octave check of every voiced frame against its harmonics, and the harmonics at three
  times to read by eye;
- each syllable nucleus's level, each word's level, and the level of any window named with
  `--syl 'I:0.46-0.60,like:0.62-0.75'`;
- the intensity contour, for `plot.py`.

The recognizer's word times are not the voice's times. On the turtles clip, whisper put "I" at
0.00 s, and the voice started at 0.46 s over 0.45 s of room noise. The voice onset in the
output comes from the intensity.

Options:

- `--floor` and `--ceiling` set the pitch range in Hz. A child or a high voice needs a floor
  of 150 or so.
- `--t0` and `--t1` measure part of a long clip. The times stay on the clip's clock.
- `--threshold` changes the voicing threshold (default 0.45, `VOICING` in `voice.py`). The
  plot and the pitch error read it back from the JSON, so they agree.
- `--no-asr` skips the recognizer.

When the measurement and a brief's description of the clip disagree, the measurement wins.

## Plot a line against its reference

```sh
./build.sh voice plot <scratchpad>/overlay.png --ref tools/voice/lines/turtles.json \
  <scratchpad>/takes/shout_m_1.wav <scratchpad>/takes/shout_f_1.wav
```

- Each take's JSON beside its WAV places it: `zero` is the reference's 0 s on the take's clock,
  and `base` is the take's semitone 0 in Hz. Without `zero`, the take's voice onset goes on
  the reference's onset.
- A take is tracked at the reference's voicing threshold. The pitch error in the title is
  figured from the same frames the plot draws.
- With `--ref` and no take, the reference is drawn alone.

## The lines

| Line | Script | Data | Rebuild |
| --- | --- | --- | --- |
| 1, "I like turtles!" | `lines/turtles.py` | `lines/turtles.json` | Byte for byte. |
| 3, "'Cause I'm a creep, I'm a weirdo..." | `lines/creep.py` | In the script | Sample for sample (see below). |
| 8, "Put that cookie down!" | `lines/cookie.py` | `lines/cookie.json` | Byte for byte. |
| 9 to 11 | Lost | | Their sessions' scripts were not kept. |
| 12, "Back to the lobby, Bobby!" | `lines/lobby.py` | `lines/lobby.json` | Byte for byte. |
| 13, "Loot or shoot, that is the question." | `lines/loot.py` | `lines/loot.json` | Byte for byte. |
| 14, "Boom, headshot!" | `lines/headshot.py` | `lines/headshot.json` | Byte for byte. |
| 0, 2, 4 to 7 | None | | No script in the checkout. `CREDITS-sfx.md` has the method. |

A line made or remade from now on gets its script here. The script must:

- hold the measured numbers as data, in the script or in a JSON beside it;
- name the kept takes: what Piper says, the noise scale, the seed, and the calls before it;
- rebuild the shipped MP3s with no arguments, without the reference clip.

Piper's noise is seeded, but the seeded generator runs on from call to call in one process.
The nth take said with a seed is therefore not the first. A kept take records the calls that
came before it in its grid run, or it was made alone in a process of its own.

### Line 1: "I like turtles!"

```sh
./build.sh voice lines/turtles                        # both kept takes into the game
./build.sh voice lines/turtles --out <scratchpad>/t --wav <scratchpad>/t   # elsewhere, with WAV + JSON
./build.sh voice lines/turtles --grid --voice f --work <scratchpad>/grid
```

The kept takes rebuild byte for byte: the man says "I like turtles!" at noise 0.5 with seed 3,
the woman at noise 0.5 with seed 1. Each comes after three calls with the same seed, as in the
grid run that made it.

### Line 3: "'Cause I'm a creep, I'm a weirdo..."

```sh
./build.sh voice lines/creep                          # both kept takes into the game
./build.sh voice lines/creep --voice m --take 0,1,0,1 --work <scratchpad>/c --gap 3.85 \
  --wav <scratchpad>/fullgap_m.wav                        # a listening copy with the song's rest
./build.sh voice lines/creep --voice f --only '0,1,*,*' --work <scratchpad>/c   # candidates
./build.sh voice plot <scratchpad>/overlay.png <scratchpad>/c/creep_m_0101_gap1.wav
```

A take is `i,j,k,s`: the index of what Piper says for each half (`SAY`), of the noise scale
(`NOISE`) and of the noise seed (`SEEDS`). The kept takes are the man's `0,1,0,1` and the
woman's `0,1,0,2`, each made alone. They rebuild sample for sample. The MP3s differ from the
shipped ones only in the header, which names ffmpeg 9.0.2, the build they were encoded with.
After a rebuild that changed only the header, `git checkout` the two files.
`--take` refuses to write a take the recognizers do not both hear right. Each take's
`.score.json` is the score on its clock, which `plot.py` draws as the reference.

Few candidates pass: the recognizers often hear the held "creep" as "Cree", "creed" or
"queen", and "weirdo" as "world" or "weird word". The kept takes passed at gaps of 1, 1.25,
1.5 and 3.85 s.

The numbers in `creep.py` were read off the vocal of the song's second chorus. The official
audio was fetched with yt-dlp and the vocal separated with demucs (htdemucs, CPU). The
downloads were deleted once the numbers were written down. `requirements-measure.txt` holds
those two tools; they are not in the container.

### Line 12: "Back to the lobby, Bobby!"

```sh
./build.sh voice lines/lobby                          # both kept takes into the game
./build.sh voice lines/lobby --out <scratchpad>/l --wav <scratchpad>/l   # elsewhere, with WAV + JSON
./build.sh voice lines/lobby --grid --voice f --work <scratchpad>/grid
```

The kept takes rebuild byte for byte. The man says "Back to the lobby, Bobby." at noise 0.5 with
seed 1, after three calls with that seed. The woman says "Back to the lobby, Bobby!" at noise 0.5
with seed 3, as the first call. `lobby.json` holds the clip's pitch line with three tracker
errors corrected from the harmonics; `pitch_praat` keeps the frames as Praat read them.

### Line 13: "Loot or shoot, that is the question."

```sh
./build.sh voice lines/loot                           # both kept takes into the game
./build.sh voice lines/loot --out <scratchpad>/l --wav <scratchpad>/l
./build.sh voice lines/loot --grid --voice m --work <scratchpad>/grid --length 1.0,1.2
```

The kept takes rebuild byte for byte. The woman says "Loot or shoot, that is the question."
at length scale 1.0, noise 0.667 and seed 2. The man says "Loo tor shoot, that is the
question." at length scale 1.0, noise 0.8 and seed 3. `KEPT` in the script lists the calls
before each.

The man's "Loot", spelt plainly, was never heard right by both recognizers. They heard
"would", "wood", "Luke" or "loop". The respelling moves the t onto "or", and Piper releases it.

`loot.json` holds the clip's pitch with seven frames corrected. The tracker read "the" and
"ques-" on the fourth harmonic, at 386-512 Hz. Their harmonics put them at 97-110 Hz.
