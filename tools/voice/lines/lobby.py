"""Build "Back to the lobby, Bobby!" (shout_m_12, shout_f_12) after the measured clip in lobby.json.

Piper speaks the phrase whole; PSOLA moves seventeen edges (each vowel's start and end, the b's
murmur, the comma's pause) onto the clip's measured times and lays the clip's pitch line on
(semitones from its median, moved to the voice's level); the said-line chain; the measured
syllable levels; -12 LUFS loudest 400 ms; MP3. Each take is checked by faster-whisper base and
small on its MP3, and refused if either mishears it.

  lobby.py                        rebuild both kept takes into web/src/sound/samples/impacts
  lobby.py --out DIR [--wav DIR]  the same into DIR (to compare with the committed files)
  lobby.py --grid --voice m --work DIR [--say ...] [--noise ...] [--seeds ...]
                                  every candidate, with what the recognizers heard
  lobby.py --take m:0:0.5:3 --work DIR
                                  one candidate alone in a fresh process

The clip is never needed: only its numbers, in lobby.json, are.
"""
import argparse
import itertools
import json
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import voice as V  # noqa: E402

REF = json.loads((HERE / "lobby.json").read_text())
OUT = V.REPO / "web/src/sound/samples/impacts"
N = 12

# Guessed, not measured: each voice's level, the chain's ratio and drive, the room before the
# murmur, the fade after the last vowel.
LEVEL = {"m": 150.0, "f": 240.0}
LEAD = 0.06
TAIL = 0.04
RATIO, DRIVE = 4, 1.6
MURMUR_LP = 450          # Hz, twice two-pole: the murmur's band (measured: nothing over 1 kHz)
MURMUR_BOOST = 6.0       # dB, the most the murmur is raised over "Back" to reach its level
MURMUR_XF = 0.01         # s, the hand-over to the whole voice, ending 5 ms before the release
EXPECT = "back to the lobby bobby"

# Piper's phonemes that sit on the clip's edges, in order: "V" is a stressed vowel (its stress
# mark, which carries the vowel's first frames) or, unstressed, the vowel itself.
PATTERN = ["b", "V", "k", "t", "v", "ð", "v", "l", "V", "b", "v", "END", "b", "V", "b", "v",
           "END"]
VOWELS = set("aeiouæɑɒɐəɛɪʊʌɜɔ")

# The kept takes. Piper's seeded noise runs on from call to call within one process, so a take
# is the one made after the same calls before it: "warm" lists what was said with that voice
# and seed first, in the grid run that made it (the grid's order: text, then noise, then seed).
KEPT = {
    "m": {"say": "Back to the lobby, Bobby.", "noise": 0.5, "seed": 1,
          "warm": [("Back to the lobby, Bobby!", 0.5), ("Back to the lobby, Bobby!", 0.667),
                   ("Back to the lobby, Bobby!", 0.8)]},
    "f": {"say": "Back to the lobby, Bobby!", "noise": 0.5, "seed": 3, "warm": []},
}
GRID = {"say": ["Back to the lobby, Bobby!", "Back to the lobby, Bobby."],
        "noise": [0.5, 0.667, 0.8], "seeds": [1, 2, 3]}


def edges(phones):
    """Piper's times for the clip's edges (lobby.json's edge_names), from its alignment."""
    out, i = [], 0
    for want in PATTERN:
        while i < len(phones):
            p, a, b = phones[i]
            if want == "V" and (p == "ˈ" or p[0] in VOWELS):
                break
            if want == "v" and p[0] in VOWELS:
                break
            if want == "END" and p in (",", "!", ".", "?", "$", " "):
                break
            if p == want:
                break
            i += 1
        else:
            raise ValueError(f"no {want!r} in {[p for p, _, _ in phones]}")
        out.append(phones[i][1])
        if want == "V":    # past the stress mark and its vowel
            while i < len(phones) and (phones[i][0] == "ˈ" or phones[i][0][0] in VOWELS
                                       or phones[i][0] == "ː"):
                i += 1
        else:
            i += 1
    return out


def said_chain(x, sr, ratio, drive):
    y = V.ffilter(x, sr, "highpass=f=170:p=2,equalizer=f=300:t=q:w=1:g=-3,"
                         "equalizer=f=2300:t=q:w=1:g=6,equalizer=f=4200:t=q:w=1:g=2,"
                         "lowpass=f=7200:p=2,"
                         f"acompressor=threshold=-24dB:ratio={ratio}:attack=5:release=90:makeup=6")
    return np.tanh(drive * y) / np.tanh(drive)


def intensity_max(x, sr, a, b):
    t, db = V.intensity(x, sr, step=0.005)
    m = (t >= a) & (t <= b)
    return float(db[m].max())


def build(models, voice, say, noise, seed, ratio=RATIO, drive=DRIVE):
    ref = REF
    x, sr, phones = V.speak(models, voice, say, noise_scale=noise, seed=seed)
    x = np.concatenate([x, np.zeros(int(0.3 * sr))])   # Praat's overlap-add ends a little short
    pe = edges(phones)
    # Output clock = the clip's clock shifted so the murmur of "Back" starts at LEAD.
    shift = ref["edges"][0] - LEAD
    out = [e - shift for e in ref["edges"]]
    cut = pe[0] - out[0]
    if cut >= 0:
        x = x[int(cut * sr):]
    else:
        x = np.concatenate([np.zeros(int(-cut * sr)), x])
    cut = int(cut * sr) / sr
    pe = [e - cut for e in pe]
    tm = [(0.0, 0.0)] + list(zip(pe, out))
    dur = len(x) / sr
    tm.append((dur, out[-1] + (dur - pe[-1])))
    stretch = [round(float((out[i + 1] - out[i]) / (pe[i + 1] - pe[i])), 2)
               for i in range(len(out) - 1)]
    # Pitch: the clip's line in semitones from its median, at the voice's level.
    med = ref["median"]
    pts = [(t - shift, LEVEL[voice] * (h / med)) for t, h in ref["pitch"]]
    pts = [(out[0] - 0.02, pts[0][1])] + pts + [(pts[-1][0] + 0.3, pts[-1][1])]
    pts = [(t, h) for t, h in pts if t >= 0]
    y = V.psola(x, sr, tm, pts, floor=60 if voice == "m" else 100)
    # The murmur before "Back" is the lips closed: on the clip nothing of it reaches 1 kHz (40
    # dB under its fundamental band), and Piper's b stretched that long opens into an "uh". Its
    # stretch is low-passed, handing over to the whole voice just before the b's release.
    t = np.arange(len(y)) / sr
    lp = V.ffilter(y, sr, f"lowpass=f={MURMUR_LP}:p=2,lowpass=f={MURMUR_LP}:p=2")
    k = np.clip((t - (out[1] - MURMUR_XF - 0.005)) / MURMUR_XF, 0, 1)
    y = lp * (1 - k) + y * k
    y = said_chain(y, sr, ratio, drive)
    # Measured syllable levels, put back after the compressor.
    syl = {k: (a - shift, b - shift) for k, (a, b) in ref["syl"].items()}
    got = {k: intensity_max(y, sr, a, b) for k, (a, b) in syl.items()}
    top = max(got.values())
    want = ref["level_db"]
    gain = {k: want[k] - (got[k] - top) for k in syl}
    # Piper's man barely voices his b: his murmur comes up no more than MURMUR_BOOST over "Back".
    gain["b"] = min(gain["b"], gain["Back"] + MURMUR_BOOST)
    g0 = max(gain.values())
    gain = {k: v - g0 for k, v in gain.items()}    # cuts only
    t = np.arange(len(y)) / sr
    pts_g = []
    for k, (a, b) in sorted(syl.items(), key=lambda kv: kv[1][0]):
        pts_g += [(a, gain[k]), (b, gain[k])]
    pts_g = sorted(pts_g)
    gt = np.array([p[0] for p in pts_g])
    gv = np.array([p[1] for p in pts_g])
    y = y * 10 ** (np.interp(t, gt, gv) / 20)
    y = y * np.clip((out[-1] + TAIL - t) / TAIL, 0, 1)
    y = V.level(y, sr, ceiling_db=-2.0)
    # Trim silence only.
    w = int(0.005 * sr)
    env = np.sqrt(np.convolve(y ** 2, np.ones(w) / w, "same"))
    on = np.nonzero(env > env.max() * 10 ** (-55 / 20))[0]
    i0 = max(0, on[0] - int(0.02 * sr))
    y = y[i0:min(len(y), on[-1] + int(0.05 * sr))]
    f = int(0.02 * sr)
    y[-f:] *= np.linspace(1, 0, f)
    info = {"voice": voice, "say": say, "noise": noise, "seed": seed, "sr": sr,
            "zero": -shift - i0 / sr, "base": LEVEL[voice], "stretch": stretch,
            "gain_db": {k: round(v, 1) for k, v in gain.items()}, "length": len(y) / sr,
            "ratio": ratio, "drive": drive}
    return y, sr, info


def passes(heard):
    return all(" ".join(V.words(s)) == EXPECT for s in heard.values())


def word_levels(y, sr, info):
    """Each syllable's loudest intensity on the take, dB under the loudest, for the report."""
    z = info["zero"]
    got = {k: intensity_max(y, sr, a + z, b + z) for k, (a, b) in REF["syl"].items()}
    top = max(got.values())
    return {k: round(v - top, 1) for k, v in got.items()}


def finish(y, sr, info, mp3, wav=None):
    """Encode, hear and measure one take; its JSON beside the WAV (for plot.py)."""
    V.encode_mp3(y, sr, mp3)
    dec = V.decode(mp3, 32000).astype(np.float64)
    info["heard"] = V.hear(mp3)
    info["pass"] = passes(info["heard"])
    lo, hi = V.PITCH_RANGE[info["voice"]]
    rms, frames, cover = V.pitch_rms(dec, 32000, REF, info["zero"], LEVEL[info["voice"]], lo, hi)
    info["pitch_rms_st"], info["pitch_frames"], info["voiced_cover"] = rms, frames, cover
    info["level_db"] = word_levels(dec, 32000, info)
    if wav:
        V.write_wav(wav, dec, 32000)
        V.dump(Path(wav).with_suffix(".json"), info)
    return info


def show(name, info):
    print(name, "PASS" if info["pass"] else "fail", f"{info['length']:.2f}s",
          f"pitch rms {info['pitch_rms_st']:.2f} st over {info['pitch_frames']} frames",
          "stretch", info["stretch"], "levels", info["level_db"], info["heard"], flush=True)


def kept(models, voice, out, wav_dir=None):
    k = KEPT[voice]
    for say, noise in k["warm"]:
        V.speak(models, voice, say, noise_scale=noise, seed=k["seed"])
    y, sr, info = build(models, voice, k["say"], k["noise"], k["seed"])
    mp3 = Path(out) / f"shout_{voice}_{N}.mp3"
    tmp = mp3.with_suffix(".new.mp3")
    wav = Path(wav_dir) / f"shout_{voice}_{N}.wav" if wav_dir else None
    try:
        info = finish(y, sr, info, tmp, wav)
        show(mp3.name, info)
        if not info["pass"]:
            sys.exit(f"{mp3.name} does not pass; nothing written")
        tmp.replace(mp3)
    finally:
        tmp.unlink(missing_ok=True)
    return mp3


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--models", help="the Piper voices' folder (default: voice.models_dir())")
    ap.add_argument("--voice", choices=["m", "f"], help="one voice only")
    ap.add_argument("--out", default=str(OUT), help="where the kept takes' MP3s go")
    ap.add_argument("--wav", help="also write each kept take as decoded WAV + JSON here")
    ap.add_argument("--grid", action="store_true", help="render every candidate into --work")
    ap.add_argument("--take", help="one candidate alone: voice:say index:noise:seed")
    ap.add_argument("--work", help="the grid's folder")
    ap.add_argument("--say", action="append", help="grid: what Piper says (repeatable)")
    ap.add_argument("--noise", help="grid: noise scales, comma list")
    ap.add_argument("--seeds", help="grid: noise seeds, comma list")
    a = ap.parse_args()
    voices = [a.voice] if a.voice else ["m", "f"]
    says = a.say or GRID["say"]
    if a.take:
        if not a.work:
            ap.error("--take needs --work")
        v, si, n, s = a.take.split(":")
        Path(a.work).mkdir(parents=True, exist_ok=True)
        name = f"lobby_{v}_{si}_{float(n):g}_{s}_alone"
        y, sr, info = build(a.models, v, says[int(si)], float(n), int(s))
        info = finish(y, sr, info, Path(a.work) / f"{name}.mp3", Path(a.work) / f"{name}.wav")
        show(name, info)
        return
    if not a.grid:
        Path(a.out).mkdir(parents=True, exist_ok=True)
        if a.wav:
            Path(a.wav).mkdir(parents=True, exist_ok=True)
        for v in voices:
            kept(a.models, v, a.out, a.wav)
        return
    if not a.work:
        ap.error("--grid needs --work")
    work = Path(a.work)
    work.mkdir(parents=True, exist_ok=True)
    noises = [float(n) for n in a.noise.split(",")] if a.noise else GRID["noise"]
    seeds = [int(s) for s in a.seeds.split(",")] if a.seeds else GRID["seeds"]
    for v in voices:
        for (si, say), n, s in itertools.product(enumerate(says), noises, seeds):
            name = f"lobby_{v}_{si}_{n:g}_{s}"
            try:
                y, sr, info = build(a.models, v, say, n, s)
            except Exception as e:  # noqa: BLE001
                print(name, "error", e, flush=True)
                continue
            info = finish(y, sr, info, work / f"{name}.mp3", work / f"{name}.wav")
            show(name, info)


if __name__ == "__main__":
    main()
