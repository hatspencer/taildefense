"""Building blocks for the taunt lines: Piper speaks, Praat PSOLA moves time and pitch, a light
shout chain and levelling finish, faster-whisper checks the words; and the analysis measure.py,
plot.py and the line scripts share (voice span, intensity, pitch with one voicing threshold).
See README.md.

Everything here works on mono float64 numpy arrays at the rate given; files only at the edges.
"""
import hashlib
import json
import os
import re
import subprocess
import urllib.request
import wave
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]

VOICES = {
    # voice: Piper model file (rhasspy/piper-voices)
    "m": "en_US-joe-medium.onnx",
    "f": "en_US-ljspeech-high.onnx",
}
# Where each lives on huggingface.co/rhasspy/piper-voices, and the bytes every take so far was
# made with: a voice that changed upstream is refused, not used.
VOICE_URL = "https://huggingface.co/rhasspy/piper-voices/resolve/main/"
VOICE_PATH = {
    "en_US-joe-medium": "en/en_US/joe/medium/",
    "en_US-ljspeech-high": "en/en_US/ljspeech/high/",
}
VOICE_SHA256 = {
    "en_US-joe-medium.onnx": "abf4b998e34045cbd00eaf050de2de620f81ded6eb8b85a24b022a1c2b3f08d2",
    "en_US-joe-medium.onnx.json": "9b91a652090ffa8a49e36569afa9acc8ead2b3a22a950e8e6ca11914f3e85d56",
    "en_US-ljspeech-high.onnx": "5d4f08ba6a2a48c44592eed3ce56bf85e9de3dd4e20df90541ae68a8310c029a",
    "en_US-ljspeech-high.onnx.json": "7e1f4634af596d83cca997fb7a931ba80b70f8a316a2655ee69c55365e0ace14",
}

# Praat's voicing threshold for every pitch track here: measure.py, plot.py and each line's
# pitch error. A looser one (0.3) keeps creaky frames a stricter one drops, and an overlay drawn
# with it disagrees with the error printed beside it (1.04 st drawn against 0.14 st true).
VOICING = 0.45
# Pitch floor and ceiling per voice, for tracking a take.
PITCH_RANGE = {"m": (60, 320), "f": (100, 520)}


# ---------------------------------------------------------------- the voices

def _sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


_CHECKED = {}


def models_dir(path=None):
    """The folder with the Piper voices: path, else $TD_VOICE_MODELS, else .voicecache/voices.
    A voice not there yet is fetched; every file is checked against VOICE_SHA256, once."""
    if path in _CHECKED:
        return _CHECKED[path]
    d = Path(path or os.environ.get("TD_VOICE_MODELS") or REPO / ".voicecache" / "voices")
    d.mkdir(parents=True, exist_ok=True)
    for name, want in VOICE_SHA256.items():
        f = d / name
        if not f.exists():
            stem = name.split(".onnx")[0]
            url = VOICE_URL + VOICE_PATH[stem] + name
            print(f"fetching {url}", flush=True)
            tmp = f.with_suffix(f.suffix + ".part")
            urllib.request.urlretrieve(url, tmp)
            tmp.rename(f)
        got = _sha256(f)
        if got != want:
            f.unlink()      # fetched again next time, not kept as if it were the voice
            raise SystemExit(f"{f}: sha256 {got}, not the {want} the takes were made with")
    _CHECKED[path] = d
    return d


# ---------------------------------------------------------------- files

def read_wav(path):
    with wave.open(str(path)) as w:
        sr, n, ch = w.getframerate(), w.getnframes(), w.getnchannels()
        x = np.frombuffer(w.readframes(n), dtype=np.int16).astype(np.float64) / 32768
    if ch > 1:
        x = x.reshape(-1, ch).mean(axis=1)
    return x, sr


def write_wav(path, x, sr):
    y = np.clip(np.round(x * 32767), -32768, 32767).astype(np.int16)
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(y.tobytes())


def decode(path, sr=16000):
    """Any audio file to mono float32 at sr, through ffmpeg."""
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-ac", "1", "-ar", str(sr),
                          "-f", "f32le", "-"], check=True, capture_output=True).stdout
    return np.frombuffer(raw, dtype=np.float32)


# ---------------------------------------------------------------- Piper

_PIPER = {}


def load_voice(models, voice, seed=1):
    """Piper's voice with its two noise generators seeded (left alone they draw new noise in
    every process, and a take would not rebuild the same) and its phoneme timings exposed.
    models is the voices' folder, or None for models_dir()'s. A seeded generator runs on from
    one call to the next in a process: the nth take said with a seed is not the first."""
    if (voice, seed) not in _PIPER:
        import onnx
        import onnxruntime
        from piper import PiperVoice
        from piper.config import PiperConfig
        from piper.patch_voice_with_alignment import add_alignment_output
        path = models_dir(models) / VOICES[voice]
        m = onnx.load(str(path))
        for node in m.graph.node:
            if node.op_type == "RandomNormalLike":
                node.attribute.append(onnx.helper.make_attribute("seed", float(seed)))
        add_alignment_output(m)
        cfg = PiperConfig.from_dict(json.loads(Path(f"{path}.json").read_text()))
        # One thread: the sums come out the same on every machine and every run, so the
        # rounded phoneme durations do too.
        opt = onnxruntime.SessionOptions()
        opt.intra_op_num_threads = 1
        opt.inter_op_num_threads = 1
        sess = onnxruntime.InferenceSession(m.SerializeToString(), sess_options=opt,
                                            providers=["CPUExecutionProvider"])
        _PIPER[(voice, seed)] = PiperVoice(config=cfg, session=sess)
    return _PIPER[(voice, seed)]


def speak(models, voice, text, length_scale=None, noise_scale=None, noise_w=None, seed=1):
    """Piper says text (or raw phonemes in [[ ]]). Returns (audio, sr, phones), phones a list of
    (phoneme, start s, end s) from the model's own durations."""
    from piper import SynthesisConfig
    v = load_voice(models, voice, seed)
    cfg = SynthesisConfig(length_scale=length_scale, noise_scale=noise_scale,
                          noise_w_scale=noise_w, normalize_audio=True)
    audio, phones, t = [], [], 0.0
    sr = v.config.sample_rate
    for chunk in v.synthesize(text, syn_config=cfg, include_alignments=True):
        a = chunk.audio_float_array.astype(np.float64)
        for al in chunk.phoneme_alignments or []:
            d = al.num_samples / sr
            phones.append((al.phoneme, round(t, 4), round(t + d, 4)))
            t += d
        t = sum(len(x) for x in audio) / sr + len(a) / sr
        audio.append(a)
    return np.concatenate(audio), sr, phones


# ---------------------------------------------------------------- PSOLA

def psola(x, sr, time_map, pitch, floor=60, ceiling=600):
    """Praat's PSOLA: time_map is [(t_in, t_out)] (piecewise linear, increasing), pitch is
    [(t_out, Hz)] laid on the output clock. Returns the resynthesis."""
    import parselmouth
    from parselmouth.praat import call
    tm = sorted(time_map)
    # Praat's overlap-add never returns more than three times its input: pad with silence so
    # a long hold is not cut short, and give the padding its own length.
    dur = len(x) / sr
    out_len = tm[-1][1] + (dur - tm[-1][0])
    pad = max(0.0, (out_len + 0.5) / 3 - dur + 0.1)
    x = np.concatenate([x, np.zeros(int(pad * sr) + 1)])
    # Praat fills unvoiced stretches with random numbers: seed them so a take rebuilds the same.
    parselmouth.praat.run("random_initializeWithSeedUnsafelyButPredictably (1)")
    snd = parselmouth.Sound(x, sampling_frequency=sr)
    man = call(snd, "To Manipulation", 0.005, floor, ceiling)
    # Praat's duration tier holds the local stretch factor at input times.
    dt = call("Create DurationTier", "dur", 0, snd.duration)
    for (a0, b0), (a1, b1) in zip(tm, tm[1:]):
        k = (b1 - b0) / max(a1 - a0, 1e-6)
        call(dt, "Add point", a0 + 1e-4, k)
        call(dt, "Add point", a1 - 1e-4, k)
    call([man, dt], "Replace duration tier")
    # The pitch tier is on input time: map the output-clock points back.
    tin = np.array([a for a, _ in tm])
    tout = np.array([b for _, b in tm])
    pt = call("Create PitchTier", "pitch", 0, snd.duration)
    for t, hz in pitch:
        call(pt, "Add point", float(np.interp(t, tout, tin)), hz)
    call([man, pt], "Replace pitch tier")
    out = call(man, "Get resynthesis (overlap-add)")
    y = out.values[0].astype(np.float64)
    n = int(round(out_len * sr))
    assert len(y) >= n, f"PSOLA returned {len(y) / sr:.3f} s of {out_len:.3f}"
    return y[:n]


# ---------------------------------------------------------------- analysis

def track_pitch(x, sr, step=0.01, floor=60, ceiling=700, threshold=VOICING):
    """Praat's autocorrelation pitch: (frame times, Hz with NaN where unvoiced)."""
    import parselmouth
    snd = parselmouth.Sound(x, sampling_frequency=sr)
    p = snd.to_pitch_ac(time_step=step, pitch_floor=floor, pitch_ceiling=ceiling,
                        voicing_threshold=threshold)
    f = p.selected_array["frequency"]
    return p.xs(), np.where(f > 0, f, np.nan)


def intensity(x, sr, step=0.01, floor=100):
    """Praat's intensity contour: (frame times, dB)."""
    import parselmouth
    it = parselmouth.Sound(x, sampling_frequency=sr).to_intensity(minimum_pitch=floor,
                                                                  time_step=step)
    return it.xs(), it.values[0].astype(np.float64)


def voice_span(t, db, margin=10.0, under_top=25.0, hold=0.03, warn_under=20.0):
    """Where the voice starts and stops on a clip with room noise under it, from Praat's
    intensity: the noise floor is the 5th percentile of the frames, and the voice is the frames
    at least margin dB over it for hold seconds running. When that floor is within under_top dB
    of the loudest frame, the clip (clean, or trimmed tight) has no stretch of noise to read, and
    the threshold is under_top dB under the loudest instead. A voice less than warn_under dB
    over the noise is warned of: its edges are uncertain. A recognizer's word times are not
    this: whisper put a clip's "I" at 0.00 s when its voice started at 0.46 s.
    Returns (onset, offset, floor dB, threshold dB)."""
    import sys
    q = np.sort(db[np.isfinite(db) & (db > -100)])     # digital silence reads -300
    if not len(q):
        return float(t[0]), float(t[-1]), float("nan"), float("nan")
    noise = float(np.percentile(q, 5))
    top = float(q[-1])
    thr = noise + margin
    if top - noise < under_top:
        thr = top - under_top
        print(f"note: no stretch of noise {under_top:g} dB under the voice; the voice is taken "
              f"as everything within {under_top:g} dB of its loudest", file=sys.stderr)
    if top - noise < warn_under:
        print(f"warning: the voice is only {top - noise:.1f} dB over the noise; its onset and "
              "offset are uncertain", file=sys.stderr)
    on = db >= thr
    step = t[1] - t[0] if len(t) > 1 else 0.01
    need = max(1, int(round(hold / step)))
    runs, i = [], 0
    while i < len(on):
        if on[i]:
            j = i
            while j < len(on) and on[j]:
                j += 1
            if j - i >= need:
                runs.append((i, j - 1))
            i = j
        else:
            i += 1
    if not runs:
        return float(t[0]), float(t[-1]), noise, thr
    return float(t[runs[0][0]]), float(t[runs[-1][1]]), noise, thr


def ref_base(ref):
    """A reference's semitone 0 in Hz: its "base", else its "median", else its frames' median;
    None when it has no voiced frames."""
    if ref.get("base"):
        return float(ref["base"])
    if ref.get("median"):
        return float(ref["median"])
    hz = [h for _, h in ref.get("pitch", [])]
    return float(np.median(hz)) if hz else None


def ref_semitones(ref):
    """A measured or scored reference's pitch frames: (times, semitones from ref_base). Both
    empty when it has no voiced frames."""
    pitch = ref.get("pitch", [])
    if not pitch:
        return np.zeros(0), np.zeros(0)
    rt = np.array([a for a, _ in pitch], dtype=float)
    hz = np.array([h for _, h in pitch], dtype=float)
    return rt, 12 * np.log2(hz / ref_base(ref))


def ref_gaps(ref, rt):
    """The unvoiced gaps between a reference's frames: pairs (a, b) more than 2.5 steps apart.
    plot.py leaves them open and pitch_rms leaves them out, so both read the same frames."""
    step = ref.get("params", {}).get("step", 0.01)
    return [(rt[i], rt[i + 1]) for i in range(len(rt) - 1) if rt[i + 1] - rt[i] > 2.5 * step]


def pitch_rms(x, sr, ref, zero, base, floor, ceiling, threshold=None):
    """How far a take's pitch is from a reference's, in semitones RMS, over the frames Praat
    calls voiced inside the reference's span and outside its unvoiced gaps; the take in semitones from base, the reference
    from its own base (ref_semitones), zero being the reference clock's 0 on the take's clock.
    The threshold is the reference's own if it names one, so a plot drawn with it agrees.
    Returns (rms, frames, frames / reference frames)."""
    if threshold is None:
        threshold = ref.get("params", {}).get("voicing_threshold", VOICING)
    t, f = track_pitch(x, sr, floor=floor, ceiling=ceiling, threshold=threshold)
    rt, rs = ref_semitones(ref)
    if not len(rt):
        return float("nan"), 0, 0.0
    rt = rt + zero
    st = 12 * np.log2(f / base)
    m = ~np.isnan(st) & (t >= rt[0]) & (t <= rt[-1])
    for a, b in ref_gaps(ref, rt):
        m &= ~((t > a) & (t < b))
    if not m.any():
        return float("nan"), 0, 0.0
    e = st[m] - np.interp(t[m], rt, rs)
    return float(np.sqrt(np.mean(e ** 2))), int(m.sum()), float(m.sum() / max(1, len(rt)))


# ---------------------------------------------------------------- chain and level

def ffilter(x, sr, af, out_sr=None):
    """Run x through an ffmpeg audio filter graph."""
    out_sr = out_sr or sr
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-f", "f64le", "-ar", str(sr), "-ac", "1", "-i", "-",
         "-af", af, "-ar", str(out_sr), "-f", "f64le", "-"],
        input=x.astype(np.float64).tobytes(), check=True, capture_output=True).stdout
    return np.frombuffer(raw, dtype=np.float64).copy()


def sung_chain(x, sr):
    """The shout chain run light for a sung line: rumble off, presence lifted, 3:1, a little
    drive; dry (a slap echo over a held note is heard as the pitch moving)."""
    y = ffilter(x, sr, "highpass=f=90:p=2,equalizer=f=250:t=q:w=1:g=-2,"
                       "equalizer=f=2600:t=q:w=0.9:g=4,highshelf=f=6000:g=1.5,"
                       "acompressor=threshold=-22dB:ratio=3:attack=6:release=120:makeup=4")
    drive = 1.6
    return np.tanh(drive * y) / np.tanh(drive)


def momentary_max(x, sr):
    """Loudest EBU R128 momentary (400 ms) loudness, LUFS."""
    err = subprocess.run(
        ["ffmpeg", "-nostats", "-f", "f64le", "-ar", str(sr), "-ac", "1", "-i", "-",
         "-af", "ebur128", "-f", "null", "-"],
        input=x.astype(np.float64).tobytes(), capture_output=True).stderr.decode()
    m = [float(v) for v in re.findall(r"M:\s*(-?[\d.]+)", err)]
    return max(m)


def level(x, sr, lufs=-12.0, ceiling_db=-1.5):
    """Gain to put the loudest 400 ms at lufs; a soft knee keeps the peak under ceiling."""
    for _ in range(3):
        x = x * 10 ** ((lufs - momentary_max(x, sr)) / 20)
        c = 10 ** (ceiling_db / 20)
        x = np.where(np.abs(x) > 0.7 * c,
                     np.sign(x) * (0.7 * c + 0.3 * c * np.tanh((np.abs(x) - 0.7 * c) / (0.3 * c))),
                     x)
    return x


def encode_mp3(x, sr, path, out_sr=32000, kbps=64):
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f64le", "-ar", str(sr), "-ac", "1",
                    "-i", "-", "-ar", str(out_sr), "-c:a", "libmp3lame", "-b:a", f"{kbps}k",
                    "-map_metadata", "-1", "-write_xing", "1", str(path)],
                   input=x.astype(np.float64).tobytes(), check=True)


# ---------------------------------------------------------------- recognizer

_WHISPER = {}


def whisper(size):
    from faster_whisper import WhisperModel
    if size not in _WHISPER:
        _WHISPER[size] = WhisperModel(size, device="cpu", compute_type="int8", cpu_threads=4)
    return _WHISPER[size]


def hear(path, sizes=("base", "small")):
    """What faster-whisper writes back from the file, per model size."""
    a = decode(path, 16000)
    out = {}
    for size in sizes:
        segs, _ = whisper(size).transcribe(a, language="en", beam_size=5, vad_filter=False)
        out[size] = " ".join(s.text.strip() for s in segs).strip()
    return out


def hear_words(path, sizes=("base", "small")):
    """What faster-whisper writes back, with each word's times: {size: (text, [(word, start,
    end, probability)])}."""
    a = decode(path, 16000)
    out = {}
    for size in sizes:
        segs, _ = whisper(size).transcribe(a, language="en", beam_size=5, vad_filter=False,
                                           word_timestamps=True)
        segs = list(segs)
        ws = [(w.word.strip(), round(w.start, 3), round(w.end, 3), round(w.probability, 3))
              for s in segs for w in s.words]
        out[size] = (" ".join(s.text.strip() for s in segs).strip(), ws)
    return out


def words(s):
    return re.sub(r"[^a-z' ]", " ", s.lower().replace("’", "'")).split()


def dump(path, obj):
    Path(path).write_text(json.dumps(obj, indent=1))
