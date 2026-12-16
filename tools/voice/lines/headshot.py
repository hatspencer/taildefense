"""Build "Boom, headshot!" (shout_m_14, shout_f_14) after the measured clip in headshot.json.

Piper speaks the phrase whole; PSOLA moves ten edges (b, "oo", m, the m's end, h, e, d, sh, "o",
t) onto the clip's measured times and lays the clip's octave-checked pitch frames on (semitones
from its median, moved to the voice's level); the shout chain; the measured syllable levels;
-12 LUFS loudest 400 ms; MP3. Each take is checked by faster-whisper base and small on its MP3,
and refused if either mishears it.

  headshot.py                      rebuild both kept takes into web/src/sound/samples/impacts
  headshot.py --out DIR            the same into DIR (to compare with the committed files)
  headshot.py --grid --voice m --work DIR [--say ...] [--noise ...] [--seeds ...] [--length ...]
                                   every candidate, with what the recognizers heard

The clip is never needed: only its numbers, in headshot.json, are.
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

REF = json.loads((HERE / "headshot.json").read_text())
OUT = V.REPO / "web/src/sound/samples/impacts"
LINE = 14

# Guessed, not measured: each voice's level (as for the other shouts, "cookie" and "English"),
# the chain's ratio and drive, the room before the b.
LEVEL = {"m": 170.0, "f": 265.0}
LEAD = 0.06
# The clip's d is a 25 ms closure; squeezed that far Piper's d fuses with the sh ("hedgehog",
# "Hatcher"). It keeps Piper's length up to D_MIN seconds, taken from the end of the e.
D_MIN = 0.05
RATIO, DRIVE = 6, 2.2
EXPECT = ("boom headshot", "boom head shot")

# The kept takes. Piper's seeded noise runs on from call to call within one process, so a take
# is the one made after the same calls before it: "warm" lists what was said with that voice
# and seed first, in the grid run that made it (the grid's order: text, length, noise, seed).
KEPT = {
    "m": {"say": "Boom, head shot!", "length": 1.0, "noise": 0.5, "seed": 1, "warm": []},
    "f": {"say": "Boom, head shot!", "length": 1.0, "noise": 0.667, "seed": 1,
          "warm": [("Boom, head shaht!", 1.0, 0.5), ("Boom, head shaht!", 1.0, 0.667),
                   ("Boom, head shot!", 1.0, 0.5)]},
}
# The grid runs that made them: the man's with --voice m and the woman's with --voice f, each
# in its own process, the woman's with the two texts in the other order.
GRID = {"say": ["Boom, head shot!", "Boom, head shaht!"], "length": [1.0],
        "noise": [0.5, 0.667], "seeds": [1, 2, 3]}

PUNCT = ("^", "$", ".", "!", "?", ",", " ", "-")


def edges(phones):
    """The clip's edges on Piper's clock, from its phoneme alignment: b on, the "oo" on (its
    stress mark), m on, m off, h on, e on, d on, sh on, the "o" on, t on, t off."""
    ph = [(p, a, b) for p, a, b in phones if p not in PUNCT]
    syms = [p for p, _, _ in ph]
    st = [a for _, a, _ in ph]
    en = [b for _, _, b in ph]
    i_b = syms.index("b")
    i_m = syms.index("m")
    i_h = syms.index("h", i_m)
    i_d = syms.index("d", i_h)
    i_sh = syms.index("ʃ", i_d)
    i_t = len(syms) - 1 - syms[::-1].index("t")
    return [st[i_b], st[i_b + 1], st[i_m], en[i_m], st[i_h], st[i_h + 1], st[i_d], st[i_sh],
            st[i_sh + 1], st[i_t], en[i_t]]


def onset(x, sr, rel_db=-35):
    w = int(0.005 * sr)
    env = np.sqrt(np.convolve(x ** 2, np.ones(w) / w, "same"))
    return np.nonzero(env > env.max() * 10 ** (rel_db / 20))[0][0] / sr


def shout_chain(x, sr, ratio, drive):
    y = V.ffilter(x, sr, "highpass=f=170:p=2,equalizer=f=300:t=q:w=1:g=-3,"
                         "equalizer=f=2300:t=q:w=1:g=6,equalizer=f=4200:t=q:w=1:g=2,"
                         "lowpass=f=7200:p=2,"
                         f"acompressor=threshold=-24dB:ratio={ratio}:attack=5:release=90:makeup=6")
    return np.tanh(drive * y) / np.tanh(drive)


def intensity_max(x, sr, a, b):
    import parselmouth
    snd = parselmouth.Sound(x, sampling_frequency=sr)
    it = snd.to_intensity(minimum_pitch=100, time_step=0.005)
    return max(it.get_value(t) or -99 for t in np.arange(a, b, 0.005))


def build(models, voice, say, length, noise, seed, ratio=RATIO, drive=DRIVE):
    ref = REF
    x, sr, phones = V.speak(models, voice, say, length_scale=length, noise_scale=noise,
                            seed=seed)
    x = np.concatenate([x, np.zeros(int(0.3 * sr))])   # Praat's overlap-add ends a little short
    pe = edges(phones)
    # The b from the audio: Piper's alignment puts its leading silence loosely.
    pe[0] = min(onset(x, sr), pe[1] - 0.02)
    shift = ref["edges"][0] - LEAD
    # The clip's t is not heard over its noise: Piper's t keeps its own length.
    out = [e - shift for e in ref["edges"]] + [ref["edges"][-1] - shift + (pe[-1] - pe[-2])]
    out[6] = min(out[6], out[7] - min(D_MIN, pe[7] - pe[6]))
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
    names = ["b", "oo", "m", "pause", "h", "e", "d", "sh", "o", "t"]
    stretch = {n: round(float((out[i + 1] - out[i]) / max(pe[i + 1] - pe[i], 1e-4)), 2)
               for i, n in enumerate(names)}
    # Pitch: the clip's frames in semitones from its median, at the voice's level.
    med = ref["median"]
    pts = [(t - shift, LEVEL[voice] * (h / med)) for t, h in ref["pitch"]]
    pts = [(pts[0][0] - 0.05, pts[0][1])] + pts + [(pts[-1][0] + 0.3, pts[-1][1])]
    pts = [(t, h) for t, h in pts if t >= 0]
    y = V.psola(x, sr, tm, pts, floor=60 if voice == "m" else 100)
    y = shout_chain(y, sr, ratio, drive)
    # Measured syllable levels, put back after the compressor.
    syl = {k: (a - shift, b - shift) for k, (a, b) in ref["syl"].items()}
    got = {k: intensity_max(y, sr, a, b) for k, (a, b) in syl.items()}
    top = max(got.values())
    want = ref["level_db"]
    gain = {k: want[k] - (got[k] - top) for k in syl}
    g0 = gain["boo"]
    gain = {k: round(v - g0, 2) for k, v in gain.items()}   # "boo" stays put
    t = np.arange(len(y)) / sr
    bt = np.array([(0, gain["boo"]), (syl["boo"][1] - 0.02, gain["boo"]),
                   (syl["m"][0] + 0.02, gain["m"]), (syl["m"][1], gain["m"]),
                   (syl["head"][0], gain["head"]), (syl["head"][1], gain["head"]),
                   (syl["shot"][0] - 0.06, gain["shot"]), (t[-1], gain["shot"])])
    y = y * 10 ** (np.interp(t, bt[:, 0], bt[:, 1]) / 20)
    y = V.level(y, sr, ceiling_db=-2.0)
    # Trim silence only.
    w = int(0.005 * sr)
    env = np.sqrt(np.convolve(y ** 2, np.ones(w) / w, "same"))
    on = np.nonzero(env > env.max() * 10 ** (-55 / 20))[0]
    i0 = max(0, on[0] - int(0.02 * sr))
    y = y[i0:min(len(y), on[-1] + int(0.05 * sr))]
    f = int(0.02 * sr)
    y[-f:] *= np.linspace(1, 0, f)
    info = {"voice": voice, "say": say, "length_scale": length, "noise": noise, "seed": seed,
            "sr": sr, "zero": -shift - i0 / sr, "base": LEVEL[voice], "stretch": stretch,
            "gain_db": {k: round(v, 1) for k, v in gain.items()}, "length": len(y) / sr,
            "ratio": ratio, "drive": drive}
    return y, sr, info


def passes(heard):
    return all(" ".join(V.words(s)) in EXPECT for s in heard.values())


def finish(y, sr, info, mp3, wav=None):
    """Encode, hear and measure one take; its JSON beside the WAV (for plot.py)."""
    V.encode_mp3(y, sr, mp3)
    dec = V.decode(mp3, 32000).astype(np.float64)
    info["heard"] = V.hear(mp3)
    info["pass"] = passes(info["heard"])
    lo, hi = V.PITCH_RANGE[info["voice"]]
    rms, frames, cover = V.pitch_rms(dec, 32000, REF, info["zero"], LEVEL[info["voice"]], lo, hi)
    info["pitch_rms_st"], info["pitch_frames"], info["voiced_cover"] = rms, frames, cover
    if wav:
        V.write_wav(wav, dec, 32000)
        V.dump(Path(wav).with_suffix(".json"), info)
    return info


def show(name, info):
    print(name, "PASS" if info["pass"] else "fail", f"{info['length']:.2f}s",
          f"pitch rms {info['pitch_rms_st']:.2f} st over {info['pitch_frames']} frames",
          info["stretch"], info["gain_db"], info["heard"], flush=True)


def kept(models, voice, out, wav_dir=None):
    k = KEPT[voice]
    for say, length, noise in k["warm"]:
        V.speak(models, voice, say, length_scale=length, noise_scale=noise, seed=k["seed"])
    y, sr, info = build(models, voice, k["say"], k["length"], k["noise"], k["seed"])
    mp3 = Path(out) / f"shout_{voice}_{LINE}.mp3"
    tmp = mp3.with_suffix(".new.mp3")
    wav = Path(wav_dir) / f"shout_{voice}_{LINE}.wav" if wav_dir else None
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
    ap.add_argument("--work", help="the grid's folder")
    ap.add_argument("--say", action="append", help="grid: what Piper says (repeatable)")
    ap.add_argument("--length", help="grid: length scales, comma list")
    ap.add_argument("--noise", help="grid: noise scales, comma list")
    ap.add_argument("--seeds", help="grid: noise seeds, comma list")
    a = ap.parse_args()
    voices = [a.voice] if a.voice else ["m", "f"]
    if not a.grid:
        Path(a.out).mkdir(parents=True, exist_ok=True)
        if a.wav:
            Path(a.wav).mkdir(parents=True, exist_ok=True)
        for v in voices:
            # each voice has its own Piper session here, fresh as in the grid run it came from
            kept(a.models, v, a.out, a.wav)
        return
    if not a.work:
        ap.error("--grid needs --work")
    work = Path(a.work)
    work.mkdir(parents=True, exist_ok=True)
    says = a.say or GRID["say"]
    lengths = [float(n) for n in a.length.split(",")] if a.length else GRID["length"]
    noises = [float(n) for n in a.noise.split(",")] if a.noise else GRID["noise"]
    seeds = [int(s) for s in a.seeds.split(",")] if a.seeds else GRID["seeds"]
    for v in voices:
        for (si, say), ls, n, s in itertools.product(enumerate(says), lengths, noises, seeds):
            name = f"headshot_{v}_{si}_{ls:g}_{n:g}_{s}"
            try:
                y, sr, info = build(a.models, v, say, ls, n, s)
            except Exception as e:  # noqa: BLE001
                print(name, "error", e, flush=True)
                continue
            info = finish(y, sr, info, work / f"{name}.mp3", work / f"{name}.wav")
            show(name, info)


if __name__ == "__main__":
    main()
