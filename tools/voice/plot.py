"""Overlay: the score's pitch line (drawn from the numbers in creep.py) against the pitch each
take actually sings, and its loudness, on the line's clock. Usage:

  plot.py out.png take1.wav [take2.wav ...]    (each with its .json from creep.py beside it)
"""
import json
import sys
from pathlib import Path

import matplotlib
import numpy as np

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

sys.path.insert(0, str(Path(__file__).resolve().parent))
import creep as C  # noqa: E402
import voice as V  # noqa: E402


def main():
    out, takes = sys.argv[1], sys.argv[2:]
    fig, axes = plt.subplots(2 * len(takes), 1, figsize=(16, 4.2 * len(takes)),
                             gridspec_kw={"height_ratios": [3, 1] * len(takes)})
    for n, wav in enumerate(takes):
        info = json.loads(Path(wav).with_suffix(".json").read_text())
        x, sr = V.read_wav(wav)
        base = C.BASE_HZ[info["voice"]]
        ax, ax2 = axes[2 * n], axes[2 * n + 1]
        for part, zero in (("p1", info["zero1"]), ("p2", info["zero2"])):
            p = C.SCORE[part]
            t, hz = C.make_pitch(p, base, p["end"])
            m = t >= min(p["vowels"]) - 0.08
            ax.plot(t[m] + zero, 12 * np.log2(hz[m] / 196.0), "-", color="#888", lw=3,
                    label="reference (measured numbers)" if part == "p1" else None)
            for v in p["vowels"]:
                ax.axvline(v + zero, color="#bbb", lw=0.8, ls=":")
            gt = np.arange(p["gain"][0][0], p["gain"][-1][0], 0.01)
            ax2.plot(gt + zero, C.curve(p["gain"], gt), "-", color="#888", lw=3)
        t, f = V.track_pitch(x, sr, floor=55 if info["voice"] == "m" else 100)
        ax.plot(t, 12 * np.log2(f / 196.0), ".", ms=3, color="#c03",
                label=f"output ({info['voice']}, {Path(wav).name})")
        ax.set_ylabel("semitones from G3")
        ax.grid(True, alpha=0.4)
        ax.legend(loc="upper right")
        ax.set_xlim(0, len(x) / sr)
        w = int(0.02 * sr)
        env = np.sqrt(np.convolve(x ** 2, np.ones(w) / w, "same"))
        db = 20 * np.log10(np.maximum(env, 1e-6) / env.max())
        ax2.plot(np.arange(len(x))[::40] / sr, db[::40], color="#c03", lw=1)
        ax2.set_ylim(-50, 3)
        ax2.set_ylabel("dB")
        ax2.set_xlim(0, len(x) / sr)
        ax2.grid(True, alpha=0.4)
    fig.tight_layout()
    fig.savefig(out, dpi=72)


if __name__ == "__main__":
    main()
