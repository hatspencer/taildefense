"""Measure a sung or spoken reference as numbers: pitch (semitones from a base) and intensity.

Measurement only: the reference stays outside the repository and only the numbers printed
here are written down (in the line's data file). Usage:

  measure.py vocals.wav --t0 4 --t1 12 --base 196 [--plot out.png] [--step 0.01]

prints one row per voiced frame: time, Hz, semitones from --base, dB.
"""
import argparse

import numpy as np
import parselmouth


def track(path, t0, t1, step=0.01, floor=70, ceiling=700):
    snd = parselmouth.Sound(path)
    if snd.n_channels > 1:
        snd = snd.convert_to_mono()
    snd = snd.extract_part(max(t0, snd.xmin), min(t1, snd.xmax), preserve_times=True)
    pitch = snd.to_pitch_ac(time_step=step, pitch_floor=floor, pitch_ceiling=ceiling,
                            voicing_threshold=0.5)
    inten = snd.to_intensity(minimum_pitch=floor, time_step=step)
    t = pitch.xs()
    f0 = pitch.selected_array["frequency"]
    db = np.array([inten.get_value(x) or np.nan for x in t])
    return t, f0, db


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("wav")
    ap.add_argument("--t0", type=float, default=0)
    ap.add_argument("--t1", type=float, default=1e9)
    ap.add_argument("--base", type=float, default=196.0, help="Hz of semitone 0 (G3 = 196)")
    ap.add_argument("--step", type=float, default=0.01)
    ap.add_argument("--plot")
    a = ap.parse_args()
    t, f0, db = track(a.wav, a.t0, a.t1, a.step)
    st = np.where(f0 > 0, 12 * np.log2(np.maximum(f0, 1) / a.base), np.nan)
    for x, f, s, d in zip(t, f0, st, db):
        if f > 0:
            print(f"{x:7.3f} {f:7.1f} {s:+6.2f} {d:5.1f}")
    if a.plot:
        import matplotlib
        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
        fig, ax = plt.subplots(2, 1, figsize=(16, 7), sharex=True)
        ax[0].plot(t, st, ".", ms=3)
        ax[0].set_ylabel("st from base")
        ax[0].grid(True)
        ax[0].set_yticks(range(-8, 10))
        ax[1].plot(t, db)
        ax[1].set_ylabel("dB")
        ax[1].grid(True)
        fig.tight_layout()
        fig.savefig(a.plot, dpi=80)


if __name__ == "__main__":
    main()
