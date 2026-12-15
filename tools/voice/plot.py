"""Overlay any built line on its reference: pitch and intensity on one picture, one pair of panels
per take, on the take's clock. Usage:

  plot.py out.png --ref ref.json [take.wav ...] [--zero s] [--base Hz] [--voice m|f]

The reference is measure.py's JSON, a line's data file, or a score a line script wrote (any JSON
with "pitch": [[t, Hz]] and "median" or "base"; "intensity", "marks" and "words" are drawn when
there). Each take may have a JSON beside it (same name, .json) that the line script wrote:
"zero" (where the reference's 0 s falls on the take), "base" (the take's semitone 0, Hz),
"voice" (m or f, for the pitch range), "heard", and "ref" (a reference file of its own, beside
it). Without "zero" the take's voice onset is put on the reference's. The take is tracked at
the reference's own voicing threshold, the one its pitch error is figured with, and that error
is printed and put in the title. With no take, the reference is drawn alone.
"""
import argparse
import json
import sys
from pathlib import Path

import matplotlib
import numpy as np

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

sys.path.insert(0, str(Path(__file__).resolve().parent))
import voice as V  # noqa: E402


def ref_marks(ref):
    if "marks" in ref:
        return ref["marks"]
    ws = ref.get("words", {}).get("small") or ref.get("words", {}).get("base") or []
    return [[w["voiced"][0], w["word"]] for w in ws if w.get("voiced")]


def ref_span(ref):
    if "voice" in ref and isinstance(ref["voice"], dict):
        return ref["voice"]["onset"], ref["voice"]["offset"]
    if ref.get("pitch"):
        return ref["pitch"][0][0], ref["pitch"][-1][0]
    if ref.get("intensity"):
        return ref["intensity"][0][0], ref["intensity"][-1][0]
    return 0.0, 0.0


def norm_db(t, db, a, b):
    m = (t >= a) & (t <= b) & np.isfinite(db)
    return db - (db[m].max() if m.any() else np.nanmax(db))


def panel(ax, ax2, ref, zero, label):
    rt, rs = V.ref_semitones(ref)
    rt = rt + zero
    base = V.ref_base(ref)
    if len(rt):
        # the same gaps pitch_rms leaves out, left open
        xs, ys = [rt[0]], [rs[0]]
        gaps = {a for a, _ in V.ref_gaps(ref, rt)}
        for i in range(1, len(rt)):
            if rt[i - 1] in gaps:
                xs.append(rt[i - 1])
                ys.append(np.nan)
            xs.append(rt[i])
            ys.append(rs[i])
        ax.plot(xs, ys, "-", color="#888", lw=3, label=f"{label}, st from {base:.0f} Hz")
    else:
        ax.text(0.5, 0.5, f"{label}: no voiced frames", transform=ax.transAxes, ha="center")
    a, b = ref_span(ref)
    if "intensity" in ref:
        it = np.array(ref["intensity"], dtype=float)
        ax2.plot(it[:, 0] + zero, norm_db(it[:, 0], it[:, 1], a, b), color="#888", lw=3,
                 label=label)
    for t, name in ref_marks(ref):
        for x in (ax, ax2):
            x.axvline(t + zero, color="#bbb", lw=0.8, ls=":")
        ax.text(t + zero + 0.005, 0.97, name, fontsize=8, color="#666",
                transform=ax.get_xaxis_transform(), va="top")
    return a, b


def draw(out, ref, takes, zero=None, base=None, voice=None):
    """ref: a reference dict (or None when every take names its own); takes: WAV paths."""
    rows = max(1, len(takes))
    fig, axes = plt.subplots(2 * rows, 1, figsize=(14, 4.2 * rows),
                             gridspec_kw={"height_ratios": [3, 1] * rows}, squeeze=False)
    axes = axes[:, 0]
    if not takes:
        ax, ax2 = axes
        lo, hi = panel(ax, ax2, ref, 0.0, "reference")
        base = V.ref_base(ref)
        med = f"median {base:.0f} Hz" if base else "no voiced frames"
        ax.set_title(f"{ref.get('clip', 'reference')}: {med}", fontsize=9)
        _finish(ax, ax2, 0, ref.get("duration", hi + 0.1))
    for n, wav in enumerate(takes):
        wav = Path(wav)
        side = wav.with_suffix(".json")
        info = json.loads(side.read_text()) if side.exists() else {}
        r = ref
        if info.get("ref"):
            r = json.loads((wav.parent / info["ref"]).read_text())
        if r is None:
            raise SystemExit(f"{wav}: no --ref and no \"ref\" in {side}")
        x, sr = V.read_wav(wav)
        v = voice or info.get("voice")
        floor, ceiling = V.PITCH_RANGE.get(v, (60, 600))
        thr = r.get("params", {}).get("voicing_threshold", V.VOICING)
        it_t, it_db = V.intensity(x, sr)
        z = zero if zero is not None else info.get("zero")
        if z is None:
            z = V.voice_span(it_t, it_db)[0] - ref_span(r)[0]
        t, f = V.track_pitch(x, sr, floor=floor, ceiling=ceiling, threshold=thr)
        b = base or info.get("base") or float(np.nanmedian(f))
        rms, frames, cover = V.pitch_rms(x, sr, r, z, b, floor, ceiling, thr)
        print(f"{wav.name}: pitch rms {rms:.2f} st over {frames} frames "
              f"({cover:.0%} of the reference's), voicing threshold {thr}")
        ax, ax2 = axes[2 * n], axes[2 * n + 1]
        panel(ax, ax2, r, z, "reference")
        ax.plot(t, 12 * np.log2(f / b), ".", ms=4, color="#c03",
                label=f"{wav.name}, st from {b:.0f} Hz")
        a0, a1 = ref_span(r)
        ax2.plot(it_t, norm_db(it_t, it_db, a0 + z, a1 + z), color="#c03", lw=1, label="take")
        heard = f", heard {info['heard']}" if "heard" in info else ""
        ax.set_title(f"{wav.name}{heard}; pitch rms {rms:.2f} st over {frames} frames "
                     f"(threshold {thr})", fontsize=9)
        _finish(ax, ax2, 0, len(x) / sr)
    fig.tight_layout()
    fig.savefig(out, dpi=72)


def _finish(ax, ax2, lo, hi):
    ax.set_ylabel("semitones")
    ax.grid(True, alpha=0.4)
    if ax.get_legend_handles_labels()[0]:
        ax.legend(loc="lower left", fontsize=8)
    ax2.set_ylim(-45, 3)
    ax2.set_ylabel("dB")
    ax2.grid(True, alpha=0.4)
    for x in (ax, ax2):
        x.set_xlim(lo, hi)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("out")
    ap.add_argument("takes", nargs="*")
    ap.add_argument("--ref", help="reference JSON (measure.py's, or a line's data file)")
    ap.add_argument("--zero", type=float, help="the reference's 0 s on every take's clock")
    ap.add_argument("--base", type=float, help="every take's semitone 0, Hz")
    ap.add_argument("--voice", choices=["m", "f"])
    a = ap.parse_args()
    ref = json.loads(Path(a.ref).read_text()) if a.ref else None
    if ref is None and not a.takes:
        ap.error("give --ref, takes, or both")
    draw(a.out, ref, a.takes, a.zero, a.base, a.voice)


if __name__ == "__main__":
    main()
