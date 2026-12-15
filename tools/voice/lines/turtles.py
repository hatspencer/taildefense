"""Build "I like turtles!" (shout_m_1, shout_f_1) after the measured clip in turtles.json.

Piper speaks the phrase whole; PSOLA moves each syllable's edges onto the clip's measured
times and lays the clip's pitch frames on (semitones from its median, moved to the voice's
level); the said-line chain; the measured syllable levels; -12 LUFS loudest 400 ms; MP3.
Each take is checked by faster-whisper base and small on its MP3, and refused if either
mishears it.

  turtles.py                      rebuild both kept takes into web/src/sound/samples/impacts
  turtles.py --out DIR            the same into DIR (to compare with the committed files)
  turtles.py --grid --voice m --work DIR [--say ...] [--noise ...] [--seeds ...]
                                  every candidate, with what the recognizers heard

The clip is never needed: only its numbers, in turtles.json, are.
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

REF = json.loads((HERE / "turtles.json").read_text())
OUT = V.REPO / "web/src/sound/samples/impacts"

# Guessed, not measured: each voice's level, the chain's ratio and drive, the s's floor.
LEVEL = {"m": 150.0, "f": 240.0}
LEAD = 0.06              # room before "I" on the output
S_FLOOR = 8.0            # the s is cut toward the clip's level by no more than this, dB
RATIO, DRIVE = 4, 1.6
EXPECT = "i like turtles"

# The kept takes. Piper's seeded noise runs on from call to call within one process, so a take
# is the one made after the same calls before it: "warm" lists what was said with that voice
# and seed first, in the grid run that made it (the grid's order: text, then noise, then seed).
KEPT = {
    "m": {"say": "I like turtles!", "noise": 0.5, "seed": 3,
          "warm": [("I like turtles.", 0.5), ("I like turtles.", 0.667),
                   ("I like turtles.", 0.8)]},
    "f": {"say": "I like turtles!", "noise": 0.5, "seed": 1,
          "warm": [("I like turtles.", 0.5), ("I like turtles.", 0.667),
                   ("I like turtles.", 0.8)]},
}
GRID = {"say": ["I like turtles.", "I like turtles!"], "noise": [0.5, 0.667, 0.8],
        "seeds": [1, 2, 3]}


def edges(phones):
    """The clip's nine edges on Piper's clock, from its phoneme alignment: I vowel on, l on,
    like-vowel on, k on, tur on, the t of "-tles" on, its schwa on, the s on, the s off."""
    ph = [(p, a, b) for p, a, b in phones if p not in ("^", "$", ".", "!", "?", ",")]
    syms = [p for p, _, _ in ph]
    st = [a for _, a, _ in ph]
    en = [b for _, _, b in ph]
    i_l = syms.index("l")
    i_k = syms.index("k")
    i_ss = [i for i, s in enumerate(syms) if s == "ˈ"]  # stress marks: like, tur
    i_flap = next(i for i in range(i_ss[1] + 1, len(syms)) if syms[i] in ("ɾ", "t", "ʔ", "d"))
    i_schwa = i_flap + 1
    i_z = syms.index("z", i_schwa)
    return [st[0], st[i_l], st[i_ss[0]], st[i_k], st[i_ss[1]], st[i_flap], st[i_schwa],
            st[i_z], en[i_z]]


def onset(x, sr, rel_db=-35):
    w = int(0.005 * sr)
    env = np.sqrt(np.convolve(x ** 2, np.ones(w) / w, "same"))
    return np.nonzero(env > env.max() * 10 ** (rel_db / 20))[0][0] / sr


def said_chain(x, sr, ratio, drive):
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


def build(models, voice, say, noise, seed, ratio=RATIO, drive=DRIVE):
    ref = REF
    x, sr, phones = V.speak(models, voice, say, noise_scale=noise, seed=seed)
    x = np.concatenate([x, np.zeros(int(0.3 * sr))])   # Praat's overlap-add ends a little short
    pe = edges(phones)
    # The first edge from the audio: Piper's alignment puts its leading silence loosely.
    # "I" opens on its vowel, so its audible onset is the vowel's.
    pe[0] = min(onset(x, sr), pe[1] - 0.05)
    # Output clock = the clip's clock shifted so "I" starts at LEAD.
    shift = ref["edges"][0] - LEAD
    out = [e - shift for e in ref["edges"]]
    # Line Piper's onset up with the output's: cut its leading silence or pad it.
    cut = pe[0] - out[0]
    if cut >= 0:
        x = x[int(cut * sr):]
    else:
        x = np.concatenate([np.zeros(int(-cut * sr)), x])
    cut = int(cut * sr) / sr
    pe = [e - cut for e in pe]
    tm = [(0.0, 0.0)]
    tm += list(zip(pe, out))
    dur = len(x) / sr
    tm.append((dur, out[-1] + (dur - pe[-1])))
    seg_stretch = [round(float((out[i + 1] - out[i]) / (pe[i + 1] - pe[i])), 2)
                   for i in range(8)]
    # Pitch: the clip's frames in semitones from its median, at the voice's level.
    med = ref["median"]
    pts = [(t - shift, LEVEL[voice] * (h / med)) for t, h in ref["pitch"]]
    pts = [(pts[0][0] - 0.05, pts[0][1])] + pts + [(pts[-1][0] + 0.3, pts[-1][1])]
    pts = [(t, h) for t, h in pts if t >= 0]
    y = V.psola(x, sr, tm, pts, floor=60 if voice == "m" else 100)
    y = said_chain(y, sr, ratio, drive)
    # Measured syllable levels, put back after the compressor.
    syl = {k: (a - shift, b - shift) for k, (a, b) in ref["syl"].items() if k != "s"}
    got = {k: intensity_max(y, sr, a, b) for k, (a, b) in syl.items()}
    top = max(got.values())
    want = ref["level_db"]
    gain = {k: want[k] - (got[k] - top) for k in syl}
    g0 = gain["I"]
    gain = {k: v - g0 for k, v in gain.items()}   # "I" stays put
    t = np.arange(len(y)) / sr
    bounds = [(0, gain["I"]), (out[1] - 0.01, gain["I"]), (out[1] + 0.01, gain["like"]),
              (out[3] + 0.03, gain["like"]), (out[4] - 0.03, gain["tur"]),
              (out[5], gain["tur"]), (out[6], gain["tles"]), (t[-1], gain["tles"])]
    bt = np.array(bounds)
    y = y * 10 ** (np.interp(t, bt[:, 0], bt[:, 1]) / 20)
    # The final s: the clip's sits 15.8 dB under its "-tles" (RMS), faint; ours is cut toward
    # that but never more than S_FLOOR dB, and ends where the clip's does.
    s0, s1 = out[7], out[8]

    def rms_db(z, a, b):
        seg = z[int(a * sr):int(b * sr)]
        return 10 * np.log10(np.mean(seg ** 2) + 1e-12)
    s_now = rms_db(y, s0, s1) - rms_db(y, out[6], out[7])
    s_gain = float(np.clip(ref["s_under_tles_db"] - s_now, -S_FLOOR, 0))
    ramp = np.clip((t - (s0 - 0.01)) / 0.02, 0, 1)
    y = y * 10 ** (s_gain * ramp / 20)
    tail = np.clip((s1 + 0.03 - t) / 0.04, 0, 1)
    y = y * tail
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
            "zero": -shift - i0 / sr, "base": LEVEL[voice], "stretch": seg_stretch,
            "gain_db": {k: round(v, 1) for k, v in gain.items()}, "s_gain_db": round(s_gain, 1),
            "s_was_db": round(s_now, 1), "length": len(y) / sr, "ratio": ratio,
            "drive": drive}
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
          info["stretch"], info["gain_db"], info["heard"], flush=True)


def kept(models, voice, out, wav_dir=None):
    k = KEPT[voice]
    for say, noise in k["warm"]:
        V.speak(models, voice, say, noise_scale=noise, seed=k["seed"])
    y, sr, info = build(models, voice, k["say"], k["noise"], k["seed"])
    mp3 = Path(out) / f"shout_{voice}_1.mp3"
    tmp = mp3.with_suffix(".new.mp3")
    wav = Path(wav_dir) / f"shout_{voice}_1.wav" if wav_dir else None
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
            # each voice has its own Piper session here, fresh as in the grid run it came from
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
            name = f"turtles_{v}_{si}_{n:g}_{s}"
            try:
                y, sr, info = build(a.models, v, say, n, s)
            except Exception as e:  # noqa: BLE001
                print(name, "error", e, flush=True)
                continue
            info = finish(y, sr, info, work / f"{name}.mp3", work / f"{name}.wav")
            show(name, info)


if __name__ == "__main__":
    main()
