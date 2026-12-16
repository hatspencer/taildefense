"""Build "Loot or shoot, that is the question." (shout_m_13, shout_f_13) after the measured
clip in loot.json.

Piper speaks the phrase whole; PSOLA moves 23 edges (each vowel's start, each consonant's
start, the pause, the end of "or") onto the clip's measured times and lays the clip's pitch
frames on (semitones from its median, moved to the voice's level); the said-line chain; the
measured word levels; -12 LUFS loudest 400 ms; MP3. Each take is checked by faster-whisper base and small on its MP3, and
refused if either mishears it.

  loot.py                         rebuild both kept takes into web/src/sound/samples/impacts
  loot.py --out DIR [--wav DIR]   the same into DIR (to compare with the committed files)
  loot.py --grid --voice m --work DIR [--say ...] [--length ...] [--noise ...] [--seeds ...]
          [--level Hz]
                                  every candidate, with what the recognizers heard

The clip is never needed: only its numbers, in loot.json, are.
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

REF = json.loads((HERE / "loot.json").read_text())
OUT = V.REPO / "web/src/sound/samples/impacts"
LINE = 13

# Guessed, not measured: each voice's level (the said taunts' 150 and 240 Hz), the room before
# the l, the chain's ratio and drive, how far a word's level is moved, how far a consonant is
# squeezed, and the "-tion" floor (at the clip's -15 dB the word's end is lost under the s).
LEVEL = {"m": 150.0, "f": 240.0}
LEAD = 0.12
RATIO, DRIVE = 4, 1.6
GAIN_MAX = 8.0          # dB a word is moved, up or down, to its measured level
TION_FLOOR = -9.0       # dB under the loudest word that "-tion" is put at, at the least
SQUEEZE = 0.6           # a consonant before a pause is not squeezed under this
EXPECT = "loot or shoot that is the question"

# The kept takes. Piper's seeded noise runs on from call to call within one process, so a take
# is the one made after the same calls before it: "warm" lists what was said with that voice and
# seed first, in the grid run that made it (the grid's order: text, length scale, noise, then seed).
SAY = "Loot or shoot, that is the question."
# The man's "Loot" spelt plainly was heard as "would", "wood", "Luke" or "loop" by one
# recognizer or the other in all 54 takes tried; "Loo tor" moves the t onto "or", where Piper
# releases it, as the clip does.
SAY_M = "Loo tor shoot, that is the question."
KEPT = {
    "m": {"say": SAY_M, "length": 1.0, "noise": 0.8, "seed": 3,
          "warm": [(SAY, ls, n) for ls in (1.0, 1.2) for n in (0.5, 0.667, 0.8)]
          + [(SAY_M, 1.0, 0.5), (SAY_M, 1.0, 0.667)]},
    "f": {"say": SAY, "length": 1.0, "noise": 0.667, "seed": 2, "warm": [(SAY, 1.0, 0.5)]},
}
GRID = {"say": [SAY, SAY_M, "Loot tor shoot, that is the question."], "length": [1.0, 1.2],
        "noise": [0.5, 0.667, 0.8], "seeds": [1, 2, 3]}

PUNCT = (",", ".", "!", "?")


def edges(phones):
    """The 23 edges on Piper's clock, from its phoneme alignment, in loot.json's edge_names
    order. Spaces and stress marks hold time in Piper's alignment and stay in; a stress mark
    starts its vowel."""
    ph = [(p, a, b) for p, a, b in phones if p not in ("^", "$")]
    syms = [p for p, _, _ in ph]
    st = [a for _, a, _ in ph]
    en = [b for _, _, b in ph]

    def find(sym, after=-1):
        if isinstance(sym, str):
            sym = (sym,)
        return next(i for i in range(after + 1, len(syms)) if syms[i] in sym)

    i_l = find("l")
    i_loot = find("ˈ", i_l)
    i_t1 = find("t", i_loot)
    i_or = find("ɔ", i_t1)
    i_or_end = next(i for i in range(i_or + 1, len(syms)) if syms[i] not in ("ː", "ɹ"))
    i_sh = find("ʃ", i_or_end)
    i_shoot = find("ˈ", i_sh)
    i_t2 = find("t", i_shoot)
    i_pause = find(PUNCT, i_t2)
    i_dh = find("ð", i_pause)
    i_that = find(("æ", "a"), i_dh)
    i_t3 = find("t", i_that)
    i_is = find("ɪ", i_t3)
    i_z = find("z", i_is)
    i_dh2 = find("ð", i_z)
    i_the = find("ə", i_dh2)
    i_k = find("k", i_the)
    i_ques = find("ˈ", i_k)
    i_s = find("s", i_ques)
    i_ch = find("t", i_s)
    i_tion = find("ə", i_ch)
    i_n = find("n", i_tion)
    idx = [i_l, i_loot, i_t1, i_or, i_or_end, i_sh, i_shoot, i_t2, i_pause, i_dh, i_that, i_t3, i_is,
           i_z, i_dh2, i_the, i_k, i_ques, i_s, i_ch, i_tion, i_n]
    return [st[i] for i in idx] + [en[i_n]]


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
    t, db = V.intensity(x, sr, step=0.005)
    m = (t >= a) & (t <= b)
    return float(db[m].max())


def build(models, voice, say, noise, seed, length=1.0, ratio=RATIO, drive=DRIVE):
    ref = REF
    x, sr, phones = V.speak(models, voice, say, length_scale=length, noise_scale=noise,
                            seed=seed)
    x = np.concatenate([x, np.zeros(int(0.3 * sr))])   # Praat's overlap-add ends a little short
    pe = edges(phones)
    # The first edge from the audio: Piper's alignment puts its leading silence loosely.
    pe[0] = min(onset(x, sr), pe[1] - 0.03)
    # Output clock = the clip's clock shifted so the l starts at LEAD.
    shift = ref["edges"][0] - LEAD
    out = [e - shift for e in ref["edges"]]
    # The ð of "that" comes out of the pause: the clip's is 20 ms, Piper's 30-70. Start it
    # earlier, into the pause, rather than squeeze it under SQUEEZE.
    n = ref["edge_names"].index("that")
    out[n - 1] = min(out[n - 1], out[n] - SQUEEZE * (pe[n] - pe[n - 1]))
    # Line Piper's onset up with the output's: cut its leading silence or pad it.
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
    stretch = {f"{ref['edge_names'][i]}{i}": round(float((out[i + 1] - out[i]) / (pe[i + 1] - pe[i])), 2)
               for i in range(len(out) - 1)}
    # Pitch: the clip's frames in semitones from its median, at the voice's level.
    med = ref["median"]
    pts = [(t - shift, LEVEL[voice] * (h / med)) for t, h in ref["pitch"]]
    pts = [(pts[0][0] - 0.05, pts[0][1])] + pts + [(pts[-1][0] + 0.3, pts[-1][1])]
    pts = [(t, h) for t, h in pts if t >= 0]
    y = V.psola(x, sr, tm, pts, floor=60 if voice == "m" else 100)
    y = said_chain(y, sr, ratio, drive)
    # Measured word levels, put back after the compressor: each word's vowel window to its
    # level under the loudest word, by at most GAIN_MAX, ramped through the consonants between.
    syl = {k: (a - shift, b - shift) for k, (a, b) in ref["syl"].items()}
    want = dict(ref["level_db"])
    want["tion"] = max(want["tion"], TION_FLOOR)
    got = {k: intensity_max(y, sr, a, b) for k, (a, b) in syl.items()}
    top = max(got.values())
    gain = {k: float(np.clip(want[k] - (got[k] - top), -GAIN_MAX, GAIN_MAX)) for k in syl}
    g0 = max(gain.values())
    gain = {k: v - g0 for k, v in gain.items()}   # cut only: nothing pushed into the clipper
    t = np.arange(len(y)) / sr
    keys = list(syl)
    pts_g = [(0.0, gain[keys[0]])]
    for k in keys:
        a, b = syl[k]
        pts_g += [(a, gain[k]), (b, gain[k])]
    pts_g.append((t[-1], gain[keys[-1]]))
    bt = np.array(pts_g)
    y = y * 10 ** (np.interp(t, bt[:, 0], bt[:, 1]) / 20)
    y = V.level(y, sr, ceiling_db=-2.0)
    # Trim silence only; the end fades over the n's last 30 ms past the clip's end.
    w = int(0.005 * sr)
    env = np.sqrt(np.convolve(y ** 2, np.ones(w) / w, "same"))
    on = np.nonzero(env > env.max() * 10 ** (-55 / 20))[0]
    i0 = max(0, on[0] - int(0.02 * sr))
    i1 = min(len(y), on[-1] + int(0.05 * sr), int((out[-1] + 0.08) * sr))
    y = y[i0:i1]
    f = int(0.04 * sr)
    y[-f:] *= np.linspace(1, 0, f)
    info = {"voice": voice, "say": say, "length": length, "noise": noise, "seed": seed, "sr": sr,
            "zero": -shift - i0 / sr, "base": LEVEL[voice], "stretch": stretch,
            "gain_db": {k: round(v, 1) for k, v in gain.items()}, "seconds": len(y) / sr,
            "ratio": ratio, "drive": drive}
    return y, sr, info


def passes(heard):
    return all(" ".join(V.words(s)) == EXPECT for s in heard.values())


def word_levels(y, sr, zero):
    """Each word's loudest intensity on the take, dB under the loudest, on the clip's windows."""
    got = {k: intensity_max(y, sr, a + zero, b + zero) for k, (a, b) in REF["syl"].items()}
    top = max(got.values())
    return {k: round(v - top, 1) for k, v in got.items()}


def finish(y, sr, info, mp3, wav=None):
    """Encode, hear and measure one take; its JSON beside the WAV (for plot.py)."""
    V.encode_mp3(y, sr, mp3)
    dec = V.decode(mp3, 32000).astype(np.float64)
    info["heard"] = V.hear(mp3)
    info["pass"] = passes(info["heard"])
    lo, hi = V.PITCH_RANGE[info["voice"]]
    rms, frames, cover = V.pitch_rms(dec, 32000, REF, info["zero"], info["base"], lo, hi)
    info["pitch_rms_st"], info["pitch_frames"], info["voiced_cover"] = rms, frames, cover
    info["word_db"] = word_levels(dec, 32000, info["zero"])
    if wav:
        V.write_wav(wav, dec, 32000)
        V.dump(Path(wav).with_suffix(".json"), info)
    return info


def show(name, info):
    print(name, "PASS" if info["pass"] else "fail", f"{info['seconds']:.2f}s",
          f"pitch rms {info['pitch_rms_st']:.2f} st over {info['pitch_frames']} frames",
          info["stretch"], info["gain_db"], info["word_db"], info["heard"], flush=True)


def kept(models, voice, out, wav_dir=None):
    k = KEPT[voice]
    for say, length, noise in k["warm"]:
        V.speak(models, voice, say, length_scale=length, noise_scale=noise, seed=k["seed"])
    y, sr, info = build(models, voice, k["say"], k["noise"], k["seed"], k["length"])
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
    ap.add_argument("--length", help="grid: Piper's length scales, comma list")
    ap.add_argument("--noise", help="grid: noise scales, comma list")
    ap.add_argument("--seeds", help="grid: noise seeds, comma list")
    ap.add_argument("--level", type=float, help="grid: the voice's level in Hz, for --voice")
    a = ap.parse_args()
    if a.level:
        if not (a.grid and a.voice):
            ap.error("--level is for --grid with --voice")
        LEVEL[a.voice] = a.level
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
    lengths = [float(n) for n in a.length.split(",")] if a.length else GRID["length"]
    for v in voices:
        for (si, say), ls, n, s in itertools.product(enumerate(says), lengths, noises, seeds):
            name = f"loot_{v}{LEVEL[v]:g}_{si}_{ls:g}_{n:g}_{s}"
            try:
                y, sr, info = build(a.models, v, say, n, s, ls)
            except Exception as e:  # noqa: BLE001
                print(name, "error", repr(e), flush=True)
                continue
            info = finish(y, sr, info, work / f"{name}.mp3", work / f"{name}.wav")
            show(name, info)


if __name__ == "__main__":
    main()
