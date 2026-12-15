"""Measure a reference clip as numbers, before the first render of a line after it.

Measurement only: the clip stays outside the repository, and only numbers leave this script
(printed, and as JSON with --json for a line's data file and for plot.py). One run gives:

- the noise floor and where the voice starts and stops on it (Praat intensity, not the
  recognizer: whisper put a clip's "I" at 0.00 s when its voice started at 0.46 s);
- what faster-whisper base and small hear, each word's times as heard and clamped to the voice;
- the pitch track over the voice (Praat autocorrelation at voice.VOICING), its median and range,
  and an octave check of every voiced frame against its own harmonics;
- each syllable's level: intensity peaks with a dip between them, each word's, and any windows
  named with --syl;
- the intensity contour, for plot.py.

Usage:

  measure.py clip.wav [--json out.json] [--t0 s --t1 s] [--floor Hz --ceiling Hz]
             [--syl 'I:0.46-0.60,like:0.62-0.75'] [--no-asr] [--plot out.png]

Times are on the clip's own clock. Any format ffmpeg reads will do.
"""
import argparse
import json
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import voice as V  # noqa: E402

SR = 48000


def harmonics(x, sr, t, f0=None, win=0.06, lo=60, hi=4000, n=8):
    """The spectral peaks at t (60 ms Hann window): the strongest n over 15% of the largest, in
    Hz, low to high; and with f0, the mean level (dB) at its multiples, at the odd multiples of
    f0/2 (there if the true pitch is an octave lower) and at f0's odd and even multiples (the
    even ones alone if it is an octave higher)."""
    i, w = int(t * sr), int(win * sr)
    seg = x[max(0, i - w // 2):i + w // 2]
    if len(seg) < w:
        return [], None
    nfft = 1 << 16
    sp = np.abs(np.fft.rfft(seg * np.hanning(len(seg)), nfft))
    fr = np.fft.rfftfreq(nfft, 1 / sr)
    m = (fr > lo) & (fr < hi)
    s2, f2 = sp[m], fr[m]
    pk = [j for j in range(1, len(s2) - 1)
          if s2[j] > s2[j - 1] and s2[j] > s2[j + 1] and s2[j] > 0.15 * s2.max()]
    pk = sorted(sorted(pk, key=lambda j: -s2[j])[:n])
    peaks = [round(float(f2[j])) for j in pk]
    if not f0:
        return peaks, None

    def at(f):
        band = (fr > f * 0.97) & (fr < f * 1.03)
        return float(sp[band].max()) if band.any() and f < sr / 2 else 0.0

    def mean_db(fs):
        v = [at(f) for f in fs if f < hi]
        return 20 * np.log10(np.mean(v) + 1e-12) if v else -240.0
    lv = {"f0": mean_db([k * f0 for k in range(1, 5)]),
          "half": mean_db([(k - 0.5) * f0 for k in range(1, 5)]),
          "odd": mean_db([(2 * k - 1) * f0 for k in range(1, 4)]),
          "even": mean_db([2 * k * f0 for k in range(1, 4)])}
    return peaks, lv


def octave_check(x, sr, frames, half_db=-6.0, odd_db=-15.0):
    """Each voiced frame against its harmonics. "high": the odd multiples of f0/2 come within
    half_db of f0's own, so the pitch is likely an octave lower than tracked. "low": f0's odd
    multiples sit odd_db or more under its even ones, so it is likely an octave higher."""
    suspect = []
    for t, f in frames:
        _, lv = harmonics(x, sr, t, f)
        if lv is None:
            continue
        if lv["half"] - lv["f0"] > half_db:
            suspect.append([t, f, "high", round(float(lv["half"] - lv["f0"]), 1)])
        elif lv["odd"] - lv["even"] < odd_db:
            suspect.append([t, f, "low", round(float(lv["odd"] - lv["even"]), 1)])
    return suspect


def nuclei(t, db, a, b, dip=2.0, under_top=25.0):
    """Syllable nuclei: intensity peaks inside [a, b] with a dip of at least dip dB to the
    lowest point between each and the next louder peak on either side, and within under_top dB
    of the loudest."""
    m = (t >= a) & (t <= b)
    tt, dd = t[m], db[m]
    if len(dd) < 3:
        return []
    top = dd.max()
    cand = [i for i in range(1, len(dd) - 1) if dd[i] >= dd[i - 1] and dd[i] > dd[i + 1]
            and dd[i] >= top - under_top]
    keep = []
    for i in cand:
        ok = True
        for side in (-1, 1):
            j, low = i, dd[i]
            while 0 <= j + side < len(dd) and dd[j + side] <= dd[i]:
                j += side
                low = min(low, dd[j])
            # a louder peak on this side: the dip to it must be deep enough
            if 0 <= j + side < len(dd) and dd[i] - low < dip:
                ok = False
        if ok:
            keep.append(i)
    return [{"t": round(float(tt[i]), 3), "db": round(float(dd[i] - top), 1)} for i in keep]


def window_max(t, db, a, b):
    m = (t >= a) & (t <= b)
    return float(db[m].max()) if m.any() else float("nan")


def measure(path, t0=0.0, t1=1e9, floor=75.0, ceiling=800.0, threshold=V.VOICING, step=0.01,
            syl=None, asr=True):
    x = V.decode(path, SR).astype(np.float64)
    x = x[int(max(0, t0) * SR):int(min(t1, len(x) / SR) * SR)]
    off = max(0.0, t0)
    it_t, it_db = V.intensity(x, SR, step=step, floor=100)
    onset, offset, noise, thr = V.voice_span(it_t, it_db)
    # The noise in dBFS: the RMS of the frames under the threshold, before and after the voice.
    w = int(step * SR)
    quiet = [x[int(tt * SR) - w // 2:int(tt * SR) + w // 2] for tt, d in zip(it_t, it_db)
             if d < thr and (tt < onset or tt > offset)]
    quiet = np.concatenate(quiet) if quiet else np.zeros(1)
    noise_dbfs = 10 * np.log10(np.mean(quiet ** 2) + 1e-20)
    top = window_max(it_t, it_db, onset, offset)
    pt, pf = V.track_pitch(x, SR, step=step, floor=floor, ceiling=ceiling, threshold=threshold)
    sel = ~np.isnan(pf) & (pt >= onset - step) & (pt <= offset + step)
    frames = [[round(float(a) + off, 3), round(float(h), 1)] for a, h in zip(pt[sel], pf[sel])]
    out = {
        "clip": Path(path).name,
        "sr": SR,
        "duration": round(len(x) / SR, 3),
        "window": [round(off, 3), round(off + len(x) / SR, 3)],
        "params": {"floor": floor, "ceiling": ceiling, "voicing_threshold": threshold,
                   "step": step},
        "noise_floor_db": round(noise, 1),
        "noise_floor_dbfs": round(float(noise_dbfs), 1),
        "voice": {"onset": round(onset + off, 3), "offset": round(offset + off, 3),
                  "threshold_db": round(thr, 1), "top_db": round(top, 1),
                  "over_noise_db": round(top - noise, 1)},
        "pitch": frames,
    }
    if frames:
        hz = np.array([h for _, h in frames])
        med = float(np.median(hz))
        st = 12 * np.log2(hz / med)
        out["median"] = round(med, 1)
        out["range_hz"] = [round(float(hz.min()), 1), round(float(hz.max()), 1)]
        out["range_st"] = [round(float(st.min()), 2), round(float(st.max()), 2)]
        local = [[a - off, h] for a, h in frames]
        sus = octave_check(x, SR, local)
        # the harmonics at the voice's loudest frame and a quarter either side, to read by eye
        tl = [a for a, _ in local]
        loud = max(local, key=lambda fr: window_max(it_t, it_db, fr[0] - 0.005, fr[0] + 0.005))
        picks = sorted({tl[len(tl) // 4], loud[0], tl[3 * len(tl) // 4]})
        hz_at = dict((a, h) for a, h in local)
        out["octave"] = {
            "checked": len(local),
            "suspect": [[round(a + off, 3), h, k, d] for a, h, k, d in sus],
            "harmonics": [{"t": round(a + off, 3), "f0": hz_at[a],
                           "peaks": harmonics(x, SR, a)[0]} for a in picks],
        }
        gaps = [[frames[i][0], frames[i + 1][0]] for i in range(len(frames) - 1)
                if frames[i + 1][0] - frames[i][0] > 1.5 * step + 1e-6]
        out["unvoiced_gaps"] = gaps
    out["nuclei"] = [dict(n, t=round(n["t"] + off, 3))
                     for n in nuclei(it_t, it_db, onset, offset)]
    if syl:
        lv = {k: window_max(it_t, it_db, a - off, b - off) for k, (a, b) in syl.items()}
        out["syl"] = {k: list(v) for k, v in syl.items()}
        out["level_db"] = {k: round(v - top, 1) for k, v in lv.items()}
    if asr:
        heard = V.hear_words(path if t0 <= 0 and t1 >= 1e8 else _cut(x), ("base", "small"))
        out["heard"] = {k: v[0] for k, v in heard.items()}
        words = {}
        for size, (_, ws) in heard.items():
            rows = []
            for wd, a, b, p in ws:
                a, b = a + off, b + off
                fa, fb = max(a, onset + off), min(b, offset + off)
                row = {"word": wd, "start": a, "end": b, "p": p}
                if fb > fa:
                    row["voiced"] = [round(fa, 3), round(fb, 3)]
                    row["level_db"] = round(window_max(it_t, it_db, fa - off, fb - off) - top, 1)
                else:
                    row["voiced"] = None
                rows.append(row)
            words[size] = rows
        out["words"] = words
    out["intensity"] = [[round(float(a) + off, 3), round(float(d), 1)]
                        for a, d in zip(it_t, it_db)]
    return out


_TMP = []


def _cut(x):
    import tempfile
    f = tempfile.NamedTemporaryFile(suffix=".wav", delete=False)
    _TMP.append(f.name)
    V.write_wav(f.name, x, SR)
    return f.name


def report(m):
    v = m["voice"]
    print(f"{m['clip']}: {m['duration']:.2f} s; noise floor {m['noise_floor_db']} dB "
          f"({m['noise_floor_dbfs']} dBFS); voice {v['onset']:.2f}-{v['offset']:.2f} s, "
          f"{v['over_noise_db']} dB over the noise")
    if "median" in m:
        print(f"pitch: {len(m['pitch'])} voiced frames, median {m['median']} Hz, "
              f"{m['range_hz'][0]}-{m['range_hz'][1]} Hz ({m['range_st'][0]:+.2f} to "
              f"{m['range_st'][1]:+.2f} st), voicing threshold {m['params']['voicing_threshold']}")
        o = m["octave"]
        print(f"octave check: {len(o['suspect'])} of {o['checked']} frames suspect"
              + "".join(f"\n  {a:.2f} s {h} Hz: {k} ({d:+} dB)" for a, h, k, d in o["suspect"]))
        for h in o["harmonics"]:
            print(f"  harmonics at {h['t']:.2f} s (tracked {h['f0']} Hz): {h['peaks']}")
        if m["unvoiced_gaps"]:
            print("unvoiced inside the voice: "
                  + ", ".join(f"{a:.2f}-{b:.2f}" for a, b in m["unvoiced_gaps"]))
    print("syllable nuclei (dB under the loudest): "
          + ", ".join(f"{n['t']:.2f} s {n['db']:+.1f}" for n in m["nuclei"]))
    if "level_db" in m:
        print("windows: " + ", ".join(f"{k} {m['syl'][k][0]:.2f}-{m['syl'][k][1]:.2f} "
                                      f"{v:+.1f} dB" for k, v in m["level_db"].items()))
    for size, rows in m.get("words", {}).items():
        print(f"{size}: {m['heard'][size]!r}")
        for r in rows:
            vs = (f"voiced {r['voiced'][0]:.2f}-{r['voiced'][1]:.2f} {r['level_db']:+.1f} dB"
                  if r["voiced"] else "outside the voice")
            print(f"  {r['start']:5.2f}-{r['end']:5.2f} {r['word']!r} p={r['p']:.2f}, {vs}")


def parse_syl(s):
    out = {}
    for part in filter(None, s.split(",")):
        name, span = part.rsplit(":", 1)
        a, b = span.split("-")
        out[name] = (float(a), float(b))
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("clip")
    ap.add_argument("--json", help="write every number here")
    ap.add_argument("--t0", type=float, default=0.0)
    ap.add_argument("--t1", type=float, default=1e9)
    ap.add_argument("--floor", type=float, default=75.0, help="pitch floor, Hz")
    ap.add_argument("--ceiling", type=float, default=800.0, help="pitch ceiling, Hz")
    ap.add_argument("--threshold", type=float, default=V.VOICING, help="voicing threshold")
    ap.add_argument("--step", type=float, default=0.01)
    ap.add_argument("--syl", default="", help="named windows: 'name:a-b,...' (clip seconds)")
    ap.add_argument("--no-asr", action="store_true", help="skip the recognizer")
    ap.add_argument("--plot", help="also draw the clip alone (plot.py)")
    a = ap.parse_args()
    m = measure(a.clip, a.t0, a.t1, a.floor, a.ceiling, a.threshold, a.step,
                parse_syl(a.syl), not a.no_asr)
    for f in _TMP:
        Path(f).unlink(missing_ok=True)
    report(m)
    if a.json:
        Path(a.json).write_text(json.dumps(m, indent=1, ensure_ascii=False))
    if a.plot:
        import plot
        plot.draw(a.plot, m, [])


if __name__ == "__main__":
    main()
