"""Cut a seamless loop from a music track.

Usage: python3 make_loop.py in.mp3 out.wav [bars]
Finds the beat, picks a run of whole bars from the steady middle of the track (skipping any intro
and the ending), and crossfades the audio just after the loop end into its start so it loops cleanly.
Prints tempo, loop start/length and loudness steadiness.
"""
import sys
import numpy as np
import librosa
import soundfile as sf

src, dst = sys.argv[1], sys.argv[2]
want_bars = int(sys.argv[3]) if len(sys.argv) > 3 else 32
y, sr = librosa.load(src, sr=44100, mono=False)
if y.ndim == 1:
    y = np.stack([y, y])
mono = y.mean(axis=0)
tempo, beats = librosa.beat.beat_track(y=mono, sr=sr, units="samples")
tempo = float(np.atleast_1d(tempo)[0])
rms = librosa.feature.rms(y=mono, frame_length=4096, hop_length=2048)[0]
times = librosa.frames_to_samples(np.arange(len(rms)), hop_length=2048)
rms = np.convolve(rms, np.ones(21) / 21, mode="same")  # about one second
med = np.median(rms)

def level(a, b):
    sel = rms[(times >= a) & (times < b)]
    return sel.mean() if len(sel) else 0

# Keep away from the first 6 s and the last 12 s (intros and endings).
lo, hi = 6 * sr, len(mono) - 12 * sr
cands = [i for i, b in enumerate(beats) if lo <= b]
best = None
for bars in (want_bars, 28, 24, 16):
    n = bars * 4
    for i in cands:
        if i + n + 1 >= len(beats) or beats[i + n] > hi:
            break
        a, b = beats[i], beats[i + n]
        seg = rms[(times >= a) & (times < b)]
        if len(seg) == 0 or seg.min() < 0.6 * med:
            continue  # a quiet gap or breakdown inside: skip
        score = seg.std() / seg.mean()
        if best is None or score < best[0]:
            best = (score, i, n, bars)
    if best:
        break
if not best:
    sys.exit("no steady stretch found")
_, i, n, bars = best
a, b = int(beats[i]), int(beats[i + n])
beat_len = int(np.median(np.diff(beats)))
xf = beat_len  # one beat of crossfade
seg = y[:, a:b].copy()
tail = y[:, b:b + xf]
ramp = np.linspace(0.0, 1.0, xf)
seg[:, :xf] = seg[:, :xf] * ramp + tail * (1.0 - ramp)
sf.write(dst, seg.T, sr)
s = rms[(times >= a) & (times < b)]
print(f"tempo {tempo:.1f} bpm  loop {a / sr:.1f}-{b / sr:.1f}s ({(b - a) / sr:.1f}s, {bars} bars)  steadiness {s.std() / s.mean():.2f}")
