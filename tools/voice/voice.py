"""Building blocks for the taunt lines: Piper speaks, Praat PSOLA moves time and pitch, a light
shout chain and levelling finish, faster-whisper checks the words. See README.md.

Everything here works on mono float64 numpy arrays at the rate given; files only at the edges.
"""
import json
import re
import subprocess
import wave
from pathlib import Path

import numpy as np

VOICES = {
    # voice: Piper model file (rhasspy/piper-voices)
    "m": "en_US-joe-medium.onnx",
    "f": "en_US-ljspeech-high.onnx",
}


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
    every process, and a take would not rebuild the same) and its phoneme timings exposed."""
    if (voice, seed) not in _PIPER:
        import onnx
        import onnxruntime
        from piper import PiperVoice
        from piper.config import PiperConfig
        from piper.patch_voice_with_alignment import add_alignment_output
        path = Path(models) / VOICES[voice]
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


def track_pitch(x, sr, step=0.01, floor=60, ceiling=700):
    import parselmouth
    snd = parselmouth.Sound(x, sampling_frequency=sr)
    p = snd.to_pitch_ac(time_step=step, pitch_floor=floor, pitch_ceiling=ceiling)
    f = p.selected_array["frequency"]
    return p.xs(), np.where(f > 0, f, np.nan)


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


def hear(path, sizes=("base", "small")):
    """What faster-whisper writes back from the file, per model size."""
    from faster_whisper import WhisperModel
    a = decode(path, 16000)
    out = {}
    for size in sizes:
        if size not in _WHISPER:
            _WHISPER[size] = WhisperModel(size, device="cpu", compute_type="int8", cpu_threads=4)
        m = _WHISPER[size]
        segs, _ = m.transcribe(a, language="en", beam_size=5, vad_filter=False)
        out[size] = " ".join(s.text.strip() for s in segs).strip()
    return out


def words(s):
    return re.sub(r"[^a-z' ]", " ", s.lower().replace("’", "'")).split()


def dump(path, obj):
    Path(path).write_text(json.dumps(obj, indent=1))
