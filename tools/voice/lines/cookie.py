"""Build "Put that cookie down!" (shout_m_8, shout_f_8) after the measured clip in cookie.json.

Piper speaks the phrase whole; PSOLA moves each phoneme edge onto the clip's measured times and
lays the clip's pitch frames on (semitones from its median, moved to the voice's level); a low,
pressed chain; the measured levels of each piece; -12 LUFS on the loudest 400 ms; MP3. Each take
is checked by faster-whisper base and small on its MP3, and refused if either mishears it.

  cookie.py                       rebuild both kept takes into web/src/sound/samples/impacts
  cookie.py --out DIR [--wav DIR] the same into DIR (to compare with the committed files)
  cookie.py --grid --voice m --work DIR [--say ...] [--noise ...] [--seeds ...]
                                  every candidate, with what the recognizers heard

The clip is never needed: only its numbers, in cookie.json, are.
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

REF = json.loads((HERE / "cookie.json").read_text())
OUT = V.REPO / "web/src/sound/samples/impacts"

# Guessed, not measured: each voice's level (the man on the clip's own median, a man's; the
# woman a little under her plain reading's 211 Hz), the chain, and the fade after the n.
LEVEL = {"m": 118.0, "f": 200.0}
LEAD = 0.06              # room before the p on the output
EXPECT = "put that cookie down"
# The chain: rumble off under the voice, the 300 Hz box down, presence and the 3.5-4 kHz edge
# the clip's open "down" carries lifted, 4:1, then tanh drive for the clip's pressed, rough voice.
HIGHPASS = {"m": 75, "f": 120}
# The man's chest: the clip's closed vowels carry as much under 180 Hz as from 180 Hz to 1 kHz,
# Piper's man 15 dB less.
LOWSHELF = {"m": 6, "f": 0}
RATIO, DRIVE = 4, 2.2
# Effort per piece: the clip's open "down" is pressed and bright (1-4 kHz 9 dB over the band
# under 1 kHz), its closed vowels dark (18 to 29 dB under). Each piece's tilt is moved toward
# the clip's by a shelf at TILT_HZ, by TILT_PART of the difference and at most TILT_MAX dB.
TILT_HZ, TILT_PART, TILT_MAX = 1000.0, 0.7, 10.0
# Closures: where the take is louder than the clip between two pieces (a voiced d, a t's
# murmur), it is cut toward the clip's level by at most GAP_MAX dB.
GAP_MAX = 20.0

# The kept takes. Piper's seeded noise runs on from call to call within one process, so a take
# is the one made after the same calls before it: "warm" lists what was said with that voice
# and seed first, in the grid run that made it (the grid's order: text, then noise, then seed).
KEPT = {
    "m": {"say": "Put that cookie down!", "noise": 0.5, "seed": 3, "warm": []},
    "f": {"say": "Put that cookie down!", "noise": 0.667, "seed": 1, "warm": []},
}
GRID = {"say": ["Put that cookie down!", "Put that cookie down."], "noise": [0.5, 0.667, 0.8],
        "seeds": [1, 2, 3]}
VOWELS = {1, 4, 7, 9, 11}   # the edges that open a vowel: put, that, coo, -kie, down


def edges(phones):
    """The clip's 14 edges on Piper's clock, from its phoneme alignment (cookie.json's
    edge_names): p, put's vowel, t, dh, that's vowel, t, k, coo's vowel, k, -kie's vowel, d,
    down's vowel, n, the n's end. A vowel opens at its stress mark, where Piper puts one."""
    ph = [(p, a, b) for p, a, b in phones if p not in ("^", "$", ".", "!", "?", ",")]
    syms = [p for p, _, _ in ph]
    st = [a for _, a, _ in ph]
    en = [b for _, _, b in ph]

    def nxt(sym, i):
        return next(j for j in range(i + 1, len(syms)) if syms[j] == sym)

    i_p = nxt("p", -1)
    i_v1 = i_p + 1
    i_t1 = nxt("t", i_v1)
    i_dh = nxt("ð", i_t1)
    i_v2 = i_dh + 1
    i_t2 = nxt("t", i_v2)
    i_k1 = nxt("k", i_t2)
    i_v3 = i_k1 + 1
    i_k2 = nxt("k", i_v3)
    i_v4 = i_k2 + 1
    i_d = nxt("d", i_v4)
    i_v5 = i_d + 1
    i_n = nxt("n", i_v5)
    idx = [i_p, i_v1, i_t1, i_dh, i_v2, i_t2, i_k1, i_v3, i_k2, i_v4, i_d, i_v5, i_n]
    return [st[i] for i in idx] + [en[i_n]]


def onset(x, sr, rel_db=-35):
    w = int(0.005 * sr)
    env = np.sqrt(np.convolve(x ** 2, np.ones(w) / w, "same"))
    return np.nonzero(env > env.max() * 10 ** (rel_db / 20))[0][0] / sr


def chain(x, sr, voice, ratio=RATIO, drive=DRIVE):
    low = f"lowshelf=f=160:g={LOWSHELF[voice]}," if LOWSHELF[voice] else ""
    y = V.ffilter(x, sr, f"highpass=f={HIGHPASS[voice]}:p=2,{low}equalizer=f=300:t=q:w=1:g=-3,"
                         "equalizer=f=1800:t=q:w=1:g=3,equalizer=f=3800:t=q:w=1:g=4,"
                         "lowpass=f=7500:p=2,"
                         f"acompressor=threshold=-24dB:ratio={ratio}:attack=5:release=90:makeup=6")
    return np.tanh(drive * y) / np.tanh(drive)


def band_tilt(x, sr, a, b):
    """1-4 kHz over the band under 1 kHz, dB, in a Hann window over a..b."""
    s = x[int(a * sr):int(b * sr)]
    s = s * np.hanning(len(s))
    p = np.abs(np.fft.rfft(s, 8192)) ** 2
    f = np.fft.rfftfreq(8192, 1 / sr)
    return float(10 * np.log10(p[(f >= 1000) & (f < 4000)].sum() + 1e-20)
                 - 10 * np.log10(p[f < 1000].sum() + 1e-20))


def shelf_over_time(x, sr, gt, f0=TILT_HZ, n=1024, hop=256):
    """A zero-phase high shelf whose gain follows gt (pairs of time, dB), by STFT: each
    frame's spectrum times a shelf an octave wide around f0."""
    w = np.hanning(n)
    pad = np.concatenate([np.zeros(n), x, np.zeros(n)])
    f = np.fft.rfftfreq(n, 1 / sr)
    shape = 1 / (1 + np.exp(-np.log2(np.maximum(f, 1) / f0) * 4))
    gt = np.array(gt)
    y = np.zeros(len(pad))
    norm = np.zeros(len(pad))
    for i in range(0, len(pad) - n, hop):
        t = (i + n / 2 - n) / sr
        g = np.interp(t, gt[:, 0], gt[:, 1])
        spec = np.fft.rfft(pad[i:i + n] * w) * 10 ** (g * shape / 20)
        y[i:i + n] += np.fft.irfft(spec, n) * w
        norm[i:i + n] += w ** 2
    y = y / np.maximum(norm, 1e-9)
    return y[n:n + len(x)]


def piecewise(syl, val, t_end):
    """Points (t, v) holding each piece's value over it, ramping across the gaps between."""
    pts = []
    for k, (a, b) in sorted(syl.items(), key=lambda kv: kv[1][0]):
        pts += [(a, val[k]), (b, val[k])]
    return [(0.0, pts[0][1])] + pts + [(t_end, pts[-1][1])]


def intensity_max(x, sr, a, b):
    t, db = V.intensity(x, sr, step=0.005)
    m = (t >= a) & (t <= b)
    return float(db[m].max())


def build(models, voice, say, noise, seed, ratio=RATIO, drive=DRIVE):
    ref = REF
    x, sr, phones = V.speak(models, voice, say, noise_scale=noise, seed=seed)
    x = np.concatenate([x, np.zeros(int(0.3 * sr))])   # Praat's overlap-add ends a little short
    pe = edges(phones)
    # The first edge from the audio: the p's closure is silent, its burst is the onset.
    pe[0] = min(onset(x, sr), pe[1] - 0.015)
    # Output clock = the clip's clock shifted so the p's burst sits at LEAD.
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
    # Pitch: the clip's frames in semitones from its median, at the voice's level.
    med = ref["median"]
    pts = [(t - shift, LEVEL[voice] * (h / med)) for t, h in ref["pitch"]]
    pts = [(pts[0][0] - 0.05, pts[0][1])] + pts + [(pts[-1][0] + 0.3, pts[-1][1])]
    pts = [(t, h) for t, h in pts if t >= 0]
    y = V.psola(x, sr, tm, pts, floor=60 if voice == "m" else 100)
    y = chain(y, sr, voice, ratio, drive)
    syl = {k: (a - shift, b - shift) for k, (a, b) in ref["syl"].items()}
    # Effort: each piece's tilt toward the clip's.
    tilt = {k: float(np.clip(TILT_PART * (ref["tilt_db"][k] - band_tilt(y, sr, a, b)),
                             -TILT_MAX, TILT_MAX)) for k, (a, b) in syl.items()}
    y = shelf_over_time(y, sr, piecewise(syl, tilt, len(y) / sr))
    # Measured levels of each piece, put back after the compressor; consonants between two
    # pieces ride a ramp from one's gain to the next's, the p rides put's.
    got = {k: intensity_max(y, sr, a, b) for k, (a, b) in syl.items()}
    top = max(got.values())
    gain = {k: ref["level_db"][k] - (got[k] - top) for k in syl}
    g0 = max(gain.values())
    gain = {k: v - g0 for k, v in gain.items()}   # cut only
    t = np.arange(len(y)) / sr
    gt = np.array(piecewise(syl, gain, t[-1]))
    y = y * 10 ** (np.interp(t, gt[:, 0], gt[:, 1]) / 20)
    # Closures: between two pieces, cut where the take stands over the clip (both relative to
    # their own loudest frame). Not before the first piece: the p stays whole.
    ti, di = V.intensity(y, sr, step=0.005)
    rt = np.array(ref["intensity"])
    rdb = np.interp(ti + shift, rt[:, 0], rt[:, 1])
    over = (di - di.max()) - (rdb - rdb.max())
    cutdb = -np.clip(over, 0, GAP_MAX)
    order = sorted(syl.values())
    inside = np.zeros(len(ti), bool)
    for (a0, b0), (a1, b1) in zip(order, order[1:]):
        inside |= (ti > b0) & (ti < a1)
    cutdb = np.where(inside, cutdb, 0.0)
    k = np.ones(5) / 5
    cutdb = np.convolve(cutdb, k, "same")
    y = y * 10 ** (np.interp(t, ti, cutdb) / 20)
    # The n ends where the clip's does, its last 60 ms faded as the clip's falls away.
    end = out[-1]
    y = y * np.clip((end + 0.03 - t) / 0.06, 0, 1)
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
            "vowel_stretch_max": max(stretch[i] for i in VOWELS),
            "gain_db": {k: round(v, 1) for k, v in gain.items()},
            "tilt_db": {k: round(v, 1) for k, v in tilt.items()},
            "gap_cut_db": round(float(cutdb.min()), 1), "length": len(y) / sr,
            "ratio": ratio, "drive": drive}
    return y, sr, info


def passes(heard):
    return all(" ".join(V.words(s)) == EXPECT for s in heard.values())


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
          f"vowel x{info['vowel_stretch_max']}", info["stretch"], info["gain_db"], info["heard"],
          flush=True)


def kept(models, voice, out, wav_dir=None):
    k = KEPT[voice]
    for say, noise in k["warm"]:
        V.speak(models, voice, say, noise_scale=noise, seed=k["seed"])
    y, sr, info = build(models, voice, k["say"], k["noise"], k["seed"])
    mp3 = Path(out) / f"shout_{voice}_8.mp3"
    tmp = mp3.with_suffix(".new.mp3")
    wav = Path(wav_dir) / f"shout_{voice}_8.wav" if wav_dir else None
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
    ap.add_argument("--noise", help="grid: noise scales, comma list")
    ap.add_argument("--seeds", help="grid: noise seeds, comma list")
    a = ap.parse_args()
    voices = [a.voice] if a.voice else ["m", "f"]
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
    says = a.say or GRID["say"]
    noises = [float(n) for n in a.noise.split(",")] if a.noise else GRID["noise"]
    seeds = [int(s) for s in a.seeds.split(",")] if a.seeds else GRID["seeds"]
    for v in voices:
        for (si, say), n, s in itertools.product(enumerate(says), noises, seeds):
            name = f"cookie_{v}_{si}_{n:g}_{s}"
            try:
                y, sr, info = build(a.models, v, say, n, s)
            except Exception as e:  # noqa: BLE001
                print(name, "error", e, flush=True)
                continue
            info = finish(y, sr, info, work / f"{name}.mp3", work / f"{name}.wav")
            show(name, info)


if __name__ == "__main__":
    main()
