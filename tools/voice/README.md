# tools/voice: the sung taunt line

Builds `web/src/sound/samples/impacts/shout_m_3.mp3` and `shout_f_3.mp3`, "'Cause I'm a creep,
I'm a weirdo...". No recording goes into them: Piper speaks, Praat PSOLA moves timing and pitch,
a light shout chain and levelling finish, and a speech recognizer has to hear every word before
a take is kept. `web/src/sound/samples/CREDITS-sfx.md` says what was measured and what Piper was
given to say.

- `voice.py`: Piper with phoneme timings, PSOLA onto a time map and a pitch line, the chain,
  levelling to -12 LUFS on the loudest 400 ms, MP3 (mono 32 kHz 64 kbps), faster-whisper.
- `creep.py`: the score (measured numbers: vowel onsets, pitch line, loudness shape, vibrato)
  and the build: every candidate of what Piper says x noise scale, or one take with `--take`.
- `plot.py`: the score's pitch line against what each take sings, and its loudness.
- `measure.py`: how the numbers were read off a reference (optional, below).

## Set-up

Nothing here lives in the repository but the scripts: keep the venv, the voices and every
render in a scratch folder outside it. `ffmpeg` must be on the PATH.

```sh
W=/some/scratch/folder
uv venv -p 3.12 $W/venv
VIRTUAL_ENV=$W/venv uv pip install -r tools/voice/requirements.txt
mkdir -p $W/voices && cd $W/voices
for v in en/en_US/joe/medium/en_US-joe-medium en/en_US/ljspeech/high/en_US-ljspeech-high; do
  curl -sSLO https://huggingface.co/rhasspy/piper-voices/resolve/main/$v.onnx
  curl -sSLO https://huggingface.co/rhasspy/piper-voices/resolve/main/$v.onnx.json
done
```

The voices: `en_US-joe-medium` (the man) and `en_US-ljspeech-high` (the woman) from
rhasspy/piper-voices (MIT; their model cards name only CC0 or public-domain training speech).
faster-whisper fetches its `base` and `small` models from Hugging Face on first use.

## Rebuild both takes

From the repository root, with `W` the scratch folder above. A take is `i,j,k,s`: the index of
what Piper says for each half (`SAY` in `creep.py`), of the noise scale (`NOISE`) and of the
noise seed (`SEEDS`). Piper runs on one thread with its noise seeded, so a take rebuilds
sample for sample; `--take` refuses to write a take the recognizers do not both hear right.

```sh
P=$W/venv/bin/python
# the takes kept: the man 0,1,0,1, the woman 0,1,0,2
$P tools/voice/creep.py --models $W/voices --work $W/takes --voice m --take 0,1,0,1 \
  --mp3 web/src/sound/samples/impacts/shout_m_3.mp3 --wav $W/shout_m_3.wav
$P tools/voice/creep.py --models $W/voices --work $W/takes --voice f --take 0,1,0,2 \
  --mp3 web/src/sound/samples/impacts/shout_f_3.mp3 --wav $W/shout_f_3.wav
# listening copies with the song's whole rest (3.85 s), not shipped
$P tools/voice/creep.py --models $W/voices --work $W/takes --voice m --take 0,1,0,1 --gap 3.85 \
  --wav $W/fullgap_m.wav
$P tools/voice/creep.py --models $W/voices --work $W/takes --voice f --take 0,1,0,2 --gap 3.85 \
  --wav $W/fullgap_f.wav
# the score against what each take sings (each WAV needs its .json from the work folder)
$P tools/voice/plot.py $W/overlay.png $W/takes/creep_m_0101_gap1.wav $W/takes/creep_f_0102_gap1.wav
# every candidate, with what the recognizers heard (slow: whisper runs on each);
# --only limits the grid, e.g. '0,1,*,*'
$P tools/voice/creep.py --models $W/voices --work $W/takes --voice f --only '0,1,*,*'
```

Few candidates pass: the recognizers often hear the held "creep" as "Cree", "creed" or
"queen", and "weirdo" as "world" or "weird word". The ones kept passed at gaps of 1, 1.25, 1.5
and 3.85 s.

## How the reference was measured (optional)

The numbers in `creep.py` were read off the vocal of the song's second chorus: the official
audio fetched with yt-dlp, the vocal separated with demucs (htdemucs, CPU), then `measure.py`
(Praat's pitch and intensity at 10 ms) and a look at its plot. The downloads were deleted once
the numbers were written down; nothing of them is in the repository or in any take.

```sh
uv venv -p 3.12 $W/refvenv
VIRTUAL_ENV=$W/refvenv uv pip install -r tools/voice/requirements-measure.txt
$W/refvenv/bin/python tools/voice/measure.py vocals.wav --t0 0 --t1 18 --base 196 --plot c2.png
```
