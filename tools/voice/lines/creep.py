"""Build the sung taunt "'Cause I'm a creep, I'm a weirdo..." (shout_m_3, shout_f_3).

Piper speaks each half whole; PSOLA stretches only the vowels onto the measured onsets and lays
the measured pitch line on them; the light shout chain, the measured loudness shape, levelling
to -12 LUFS loudest 400 ms and MP3. Every take is checked with faster-whisper base and small.
See ../README.md for the commands. Each take's WAV gets a JSON beside it, and the score laid on
its clock (.score.json), for plot.py.

The score below is numbers measured from the vocal of the song's second chorus (see measure.py
and README.md): times in seconds, pitch in semitones from G (G2 = 98 Hz for the man, G3 = 196 Hz
for the woman), loudness in dB under the line's loudest. Nothing of the recording is used.
"""
import argparse
import itertools
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import voice as V  # noqa: E402

# ------------------------------------------------------------------ the score (measured)
#
# Each half on its own clock: the first from 7.79 s into the measured chorus window (so "I'm"
# sits at 0.25 and "'cause", which is longer than the song's "but", has 0.08 s more room), the
# second from the onset of its "I'm" (13.30 s into the window).
# vowels: onset of each vowel nucleus in order; end: where the last one ends.
# pitch: (t, semitones) breakpoints, linear between.  gain: (t, dB), linear between.
SCORE = {
    "p1": {
        "vowels": [0.08, 0.25, 0.57, 0.71],          # 'cause, I'm, a, creep
        "end": 1.66,                                 # "creep" voiced 0.71-1.51, its tail to 1.66
        "pitch": [(0.00, -0.3), (0.24, -0.3), (0.27, 1.0), (0.29, 1.1), (0.42, 0.1),
                  (0.55, 0.15), (0.59, 2.0), (0.64, 2.6), (0.70, 2.9), (0.76, 4.0),
                  (0.78, 4.15), (0.95, 4.1), (1.00, 3.9), (1.19, 3.45), (1.23, 5.6),
                  (1.27, 5.0), (1.30, 4.25), (1.49, 4.1), (1.70, 4.0)],
        # "cree-eep": a dip of 13 dB at 0.97-1.05 and 5 dB to 1.17, then the re-attack. The
        # song's tail falls 8 dB by 1.51 and 22 by 1.66 and swallows the p; here only 6, and
        # the p at full level, or the word is heard as "Cree" or "creed".
        "gain": [(0.00, 0), (0.95, 0), (0.97, -10), (1.05, -10), (1.07, -5), (1.17, -5),
                 (1.20, -7), (1.22, 0), (1.49, 0), (1.51, -3), (1.58, -5), (1.66, -6),
                 (1.67, 0), (1.80, 0)],
    },
    "p2": {
        "vowels": [0.00, 0.37, 0.56, 1.69],          # I'm, a, weir, do
        "end": 3.97,                                 # voicing off; a breathy fade after
        "pitch": [(0.00, 1.4), (0.06, 1.4), (0.13, 0.13), (0.22, -0.9), (0.25, -0.86),
                  (0.31, 0.0), (0.36, 0.5), (0.40, 2.1), (0.45, 2.3), (0.52, 2.0),
                  (0.56, 2.4), (0.58, 3.8), (0.61, 4.36), (0.67, 4.6), (0.70, 4.63),
                  (0.80, 4.4), (0.90, 4.25), (1.00, 4.35), (1.10, 4.3), (1.20, 4.0),
                  (1.30, 4.15), (1.40, 4.05), (1.59, 4.0), (1.62, 3.4), (1.65, 2.2),
                  (1.685, 0.5), (1.715, -0.4), (1.80, -0.4), (1.84, -0.9), (2.00, -0.9),
                  (2.26, -1.05), (2.285, -1.7), (2.315, -2.8), (2.40, -3.3), (2.465, -4.0),
                  (2.50, -4.45), (2.65, -4.0), (3.00, -3.8), (3.70, -3.8), (3.85, -4.2),
                  (3.97, -4.6), (4.20, -4.7)],
        "gain": [(0.00, 0), (2.50, -1), (3.00, -3), (3.50, -8), (3.75, -14), (3.95, -16),
                 (3.98, -26), (4.10, -32), (4.20, -45)],
        # The held "o" on -4: 4.7 Hz, +-0.6 st, setting in 0.15 s after the note lands (2.50)
        # and full by 0.30 s, a crest at 2.825, to the end of the voicing.
        "vibrato": {"from": 2.50, "onset": 0.15, "full": 0.30, "to": 3.97, "rate": 4.7,
                    "depth": 0.6, "crest": 2.825},
    },
}
SONG_GAP = 3.85          # "creep"'s tail to "I'm" in the song
BASE_HZ = {"m": 98.0, "f": 196.0}   # G2, G3

# What Piper is given to say, per voice and half: candidates, each tried at a few noise scales
# and seeds of its noise.
# Repeated vowel symbols give the held vowels more of Piper's own sound to stretch; a word after
# the held "o" keeps it off the phrase's falling, creaky end (cut away below).
SAY = {
    "m": {
        "p1": ["'Cause I'm a creep.", "[[ kˈɔːz aɪm ɐ kɹˈiːiːiːp ]]",
               "[[ kˈɔːz aɪm ɐ kɹˈiːiːiːiːiːp ]]", "'Cause I'm a creep and",
               "[[ kˈɔːz aɪm ɐ kɹˈiːiːiːp ænd ]]"],
        "p2": ["I'm a weirdo and", "[[ aɪm ɐ wˈɪɹdoːoːoː ænd ]]",
               "[[ aɪm ɐ wˈiːiːiːɹdoːoːoːoːoː ænd ]]", "[[ aɪm ɐ wˈɪɪɪɹdoːoːoːoːoː ænd ]]"],
    },
    "f": {
        "p1": ["'Cause I'm a creep.", "[[ kˈɔːz aɪm ɐ kɹˈiːiːiːp ]]",
               "[[ kˈɔːz aɪm ɐ kɹˈiːiːiːiːiːp ]]", "'Cause I'm a creep and",
               "[[ kˈɔːz aɪm ɐ kɹˈiːiːiːp ænd ]]"],
        "p2": ["I'm a weirdo and", "[[ aɪm ɐ wˈiədoːoːoː ænd ]]",
               "[[ aɪm ɐ wˈiːiːiːədoːoːoːoːoː ænd ]]", "[[ aɪm ɐ wˈɪɹdoːoːoː ænd ]]"],
    },
}
NOISE = [0.667, 0.5, 0.8]
SEEDS = [1, 2, 3]
LEAD = 0.15              # room before "'cause"'s vowel for its k
EXPECT = "cause i'm a creep i'm a weirdo"

VOWELS = set("aeiouɐɑɒɔəɛɜɪʊʌæɚɝ")
PAUSE = set("^$ ,.!?;:")


# ------------------------------------------------------------------ helpers

def curve(points, t):
    p = np.array(points, dtype=float)
    return np.interp(t, p[:, 0], p[:, 1])


def nuclei(phones):
    """The held part of each syllable [(start, end)]: a vowel with the stress mark before it,
    its length marks and repeats of the same vowel. A second vowel straight after (the glide
    of a diphthong, the schwa of "weir") is not held: it keeps its length like a consonant."""
    out, cur, sym, glide = [], None, None, False
    for i, (ph, a, b) in enumerate(phones):
        nxt = phones[i + 1][0] if i + 1 < len(phones) else ""
        if ph in "ˈˌ" and nxt[:1] in VOWELS:
            if cur is not None:
                out.append(tuple(cur))
            cur, sym, glide = [a, a], None, False
        elif ph == "ː" and cur is not None and not glide:
            cur[1] = b
        elif ph[:1] in VOWELS and cur is not None and (sym is None or ph == sym) and not glide:
            cur[1], sym = b, ph
        elif ph[:1] in VOWELS and cur is not None:
            glide = True
        elif ph[:1] in VOWELS and not glide:
            cur, sym = [a, b], ph
        else:
            if cur is not None:
                out.append(tuple(cur))
            cur, sym, glide = None, None, False
    if cur is not None:
        out.append(tuple(cur))
    return out


def time_map(nuc, onsets, end, margin=0.025):
    """Anchors (t_in, t_out): consonants keep their length and sit just before their vowel;
    each vowel keeps its first and last 25 ms and stretches between. Also each vowel's
    stretch factor."""
    assert len(nuc) >= len(onsets), (nuc, onsets)
    nuc = nuc[:len(onsets)]
    anchors, stretch = [(0.0, onsets[0] - nuc[0][0])], []
    for k, ((a, b), o) in enumerate(zip(nuc, onsets)):
        if k + 1 < len(onsets):
            # The consonants keep their length unless the vowel would be left shorter than
            # Piper said it; then they give up to 40% of theirs.
            c = nuc[k + 1][0] - b
            e = max(onsets[k + 1] - c, min(o + (b - a), onsets[k + 1] - 0.6 * c))
        else:
            e = end
        assert e > o, f"vowel {k} has no room: {o:.3f}-{e:.3f}"
        m = min(margin, (b - a) / 4, (e - o) / 4)
        anchors += [(a, o), (a + m, o + m), (b - m, e - m), (b, e)]
        stretch.append((e - o) / (b - a))
    return anchors, stretch


def make_pitch(part, base, t_end):
    t = np.arange(-LEAD, t_end, 0.005)
    st = curve(part["pitch"], t)
    vib = part.get("vibrato")
    if vib:
        a = np.clip((t - vib["from"] - vib["onset"]) / (vib["full"] - vib["onset"]), 0, 1)
        a = a * (t <= vib["to"] + 0.1)
        st = st + vib["depth"] * a * np.cos(2 * np.pi * vib["rate"] * (t - vib["crest"]))
    return t, base * 2 ** (st / 12)


def render_half(models, voice, part_name, say, noise, seed):
    """One half through PSOLA. Returns (audio, sr, c0, phones, nuclei, stretch), c0 being the
    half's clock at the audio's first sample."""
    part = SCORE[part_name]
    x, sr, phones = V.speak(models, voice, say, noise_scale=noise, seed=seed)
    nuc = nuclei(phones)
    n = len(part["vowels"])
    after = [ph for ph, a, b in phones if a >= nuc[n - 1][1] - 1e-4][:1]
    if len(nuc) > n and after and after[0] in PAUSE:
        # A held vowel with a word after it already leans toward that word in its last part
        # (stretched tenfold, the lean is heard as an r or a d): hold only its first 70%.
        a, b = nuc[n - 1]
        nuc[n - 1] = (a, a + 0.7 * (b - a))
    anchors, stretch = time_map(nuc, part["vowels"], part["end"])
    c0 = anchors[0][1]
    tm = [(a, b - c0) for a, b in anchors]
    dur = len(x) / sr
    tm.append((dur, tm[-1][1] + dur - tm[-1][0]))
    pt, hz = make_pitch(part, BASE_HZ[voice], part["end"] + 0.6)
    y = V.psola(x, sr, tm, [(t - c0, h) for t, h in zip(pt, hz) if t - c0 >= 0])
    if len(nuc) > n:
        # A word said after the last syllable only kept it off the phrase's falling end: cut
        # it at the first pause after that syllable's vowel, fading 40 ms.
        end_in = min([a for ph, a, b in phones if ph in PAUSE and a >= nuc[n - 1][1] - 1e-4]
                     + [nuc[n - 1][1] if after and after[0] in PAUSE else nuc[n][0]])
        cut = int(np.interp(end_in, *zip(*tm)) * sr)
        y = y[:cut].copy()
        f = int(0.04 * sr)
        y[-f:] *= np.linspace(1, 0, f)
    return y, sr, c0, phones, nuc[:n], stretch


def audible(y, sr, rel_db=-45):
    env = np.sqrt(np.convolve(y ** 2, np.ones(int(0.01 * sr)) / int(0.01 * sr), "same"))
    on = np.nonzero(env > env.max() * 10 ** (rel_db / 20))[0]
    return on[0] / sr, on[-1] / sr


def build(models, voice, say1, say2, noise, seed, gap):
    """One take: (line, sr, info)."""
    y1, sr, t01, ph1, n1, s1 = render_half(models, voice, "p1", say1, noise, seed)
    y2, sr2, t02, ph2, n2, s2 = render_half(models, voice, "p2", say2, noise, seed)
    assert sr == sr2
    # Half clocks onto the line: half 1's zero at LEAD; half 2's zero where its audible start
    # sits gap seconds after half 1's audible end.
    a1, e1 = audible(y1, sr)
    a2, e2 = audible(y2, sr)
    start1 = LEAD + t01                       # where y1's sample 0 goes on the line
    end1 = start1 + e1
    start2 = end1 + gap - a2
    n = int((start2 + len(y2) / sr + 0.05) * sr)
    line = np.zeros(n)
    i1, i2 = int(round(start1 * sr)), int(round(start2 * sr))
    if i1 < 0:                                 # never cut into the first consonant
        assert a1 + start1 > 0.005, "lead too short for the first consonant"
        y1, i1 = y1[-i1:], 0
    line[i1:i1 + len(y1)] += y1
    line[i2:i2 + len(y2)] += y2
    # Real silence in the gap (only material under -45 dB of each half's peak lies there).
    g0, g1 = int((end1 + 0.01) * sr), int((start2 + a2 - 0.01) * sr)
    if g1 > g0:
        line[g0:g1] = 0
    line = V.sung_chain(line, sr)
    # The measured loudness shape, on the line's clock.
    t = np.arange(len(line)) / sr
    z1, z2 = LEAD, start2 - t02               # each half's clock zero on the line
    # Piper's held "o" swells toward the word said after it: level the hold first (150 ms
    # window, so the vibrato's own swell stays) so that the shape below is the one heard.
    vib = SCORE["p2"]["vibrato"]
    h0, h1 = int((z2 + vib["from"]) * sr), min(len(line), int((z2 + vib["to"]) * sr))
    w = int(0.15 * sr)
    env = np.sqrt(np.convolve(line ** 2, np.ones(w) / w, "same"))
    flat = np.ones_like(line)
    flat[h0:h1] = np.clip(env[h0] / np.maximum(env[h0:h1], 1e-9), 10 ** (-12 / 20), 10 ** (6 / 20))
    flat[h1:] = flat[h1 - 1]
    line = line * flat
    gdb = np.zeros_like(t)
    m1 = t < (end1 + gap / 2)
    gdb[m1] = curve(SCORE["p1"]["gain"], t[m1] - z1)
    gdb[~m1] = curve(SCORE["p2"]["gain"], t[~m1] - z2)
    line = line * 10 ** (gdb / 20)
    line = V.level(line, sr)
    # Trim silence only: 20 ms before the first audible sample, 50 ms after the last.
    a, e = audible(line, sr, -55)
    i0 = max(0, int((a - 0.02) * sr))
    line = line[i0:int(min(len(line) / sr, e + 0.05) * sr)]
    info = {"voice": voice, "say": [say1, say2], "noise": noise, "seed": seed, "gap": gap,
            "zero1": z1 - i0 / sr, "zero2": z2 - i0 / sr, "sr": sr,
            "stretch1": [round(float(s), 2) for s in s1],
            "stretch2": [round(float(s), 2) for s in s2],
            "length": len(line) / sr}
    return line, sr, info


def score_on_take(info):
    """The score on a take's clock, in plot.py's reference form: pitch at the voice's base, the
    loudness shape as intensity, the vowel onsets as marks."""
    base = BASE_HZ[info["voice"]]
    pitch, gain, marks = [], [], []
    for part, zero in (("p1", info["zero1"]), ("p2", info["zero2"])):
        p = SCORE[part]
        t, hz = make_pitch(p, base, p["end"])
        m = t >= min(p["vowels"]) - 0.08
        pitch += [[round(float(a + zero), 3), round(float(h), 2)] for a, h in zip(t[m], hz[m])]
        gt = np.arange(p["gain"][0][0], p["gain"][-1][0], 0.01)
        gain += [[round(float(a + zero), 3), round(float(g), 2)]
                 for a, g in zip(gt, curve(p["gain"], gt))]
        marks += [[round(v + zero, 3), ""] for v in p["vowels"]]
    return {"clip": "the score in creep.py", "base": base, "median": base, "pitch": pitch,
            "intensity": gain, "marks": marks,
            "params": {"step": 0.005, "voicing_threshold": V.VOICING}}


def passes(heard):
    for txt in heard.values():
        same = {"'cause": "cause", "because": "cause", "cuz": "cause", "cos": "cause"}
        w = [same.get(x, x) for x in V.words(txt) if x not in ("oh", "ooh")]
        if " ".join(w) != EXPECT:
            return False
    return True


# The kept takes (i,j,k,s as --take reads them), each made alone by --take in its own process.
KEPT = {"m": "0,1,0,1", "f": "0,1,0,2"}


def main():
    ap = argparse.ArgumentParser(
        description="With no --voice: rebuild both kept takes into --out (default: the game's "
                    "samples). With --voice: a grid of candidates, or one --take, into --work.")
    ap.add_argument("--models", help="the Piper voices' folder (default: voice.models_dir())")
    ap.add_argument("--voice", choices=["m", "f"])
    ap.add_argument("--work", help="scratch folder for takes")
    ap.add_argument("--out", default=str(V.REPO / "web/src/sound/samples/impacts"),
                    help="where the kept takes go when no --voice is given")
    ap.add_argument("--gap", type=float, default=1.0)
    ap.add_argument("--take", help="i,j,k,s: SAY p1 and p2 index, NOISE and SEEDS index")
    ap.add_argument("--only", default="", help="limit the grid: i,j,k,s with * for all")
    ap.add_argument("--mp3", help="write the chosen take here")
    ap.add_argument("--wav", help="and a WAV copy here")
    a = ap.parse_args()
    if a.voice is None:
        # Each kept take in a process of its own, as it was made: Piper's seeded noise runs on
        # from call to call within one.
        import subprocess
        import tempfile
        Path(a.out).mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory() as tmp:
            for v, take in KEPT.items():
                cmd = [sys.executable, __file__, "--voice", v, "--take", take, "--work", tmp,
                       "--mp3", str(Path(a.out) / f"shout_{v}_3.mp3")]
                if a.models:
                    cmd += ["--models", a.models]
                subprocess.run(cmd, check=True)
        return
    if not a.work:
        ap.error("--voice needs --work")
    work = Path(a.work)
    work.mkdir(parents=True, exist_ok=True)
    dims = [len(SAY[a.voice]["p1"]), len(SAY[a.voice]["p2"]), len(NOISE), len(SEEDS)]
    only = (a.only.split(",") if a.only else ["*"] * 4)
    grid = list(itertools.product(*[range(n) if o == "*" else [int(o)]
                                    for n, o in zip(dims, only)]))
    if a.take:
        grid = [tuple(int(v) for v in a.take.split(","))]
    for i, j, k, q in grid:
        name = f"creep_{a.voice}_{i}{j}{k}{q}_gap{a.gap:g}"
        line, sr, info = build(a.models, a.voice, SAY[a.voice]["p1"][i], SAY[a.voice]["p2"][j],
                               NOISE[k], SEEDS[q], a.gap)
        mp3 = work / f"{name}.mp3"
        V.encode_mp3(line, sr, mp3)
        V.write_wav(work / f"{name}.wav", line, sr)
        heard = V.hear(mp3)
        info["heard"] = heard
        info["pass"] = passes(heard)
        info["zero"], info["base"], info["ref"] = 0.0, BASE_HZ[a.voice], f"{name}.score.json"
        V.dump(work / f"{name}.score.json", score_on_take(info))
        V.dump(work / f"{name}.json", info)
        print(name, "PASS" if info["pass"] else "fail", f"{info['length']:.2f}s",
              info["stretch1"], info["stretch2"], heard, flush=True)
        if a.take and not info["pass"]:
            sys.exit(f"{name} does not pass; nothing written")
        if a.take and a.mp3:
            V.encode_mp3(line, sr, a.mp3)
        if a.take and a.wav:
            # the listening copy is the MP3 as the game decodes it
            V.write_wav(a.wav, V.decode(mp3, 32000).astype(np.float64), 32000)


if __name__ == "__main__":
    main()
