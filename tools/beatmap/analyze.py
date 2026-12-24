"""Audio analysis for Pulse charts: beat grid, per-band hits, melody pitch, energy and the anchor.

Everything here works on the delivered file (public/pulse/songs/<id>.mp3), so the chart lines up
with exactly what players hear. Used by make_charts.py and validate.py.
"""
import numpy as np
import librosa

SR = 44100
HOP = 128                      # 2.9 ms per frame
ANCHOR_LEVELS = (0.12, 0.25, 0.4)


def load(path):
    y, _ = librosa.load(path, sr=SR, mono=True)
    return y.astype(np.float32)


def anchor_env(y, seconds=6.0):
    """Loudness shape of the opening: mean |sample| per 1 ms for the first `seconds`, as bytes 0-255.

    The game computes the same thing on its decoded AudioBuffer (src/pulse/chart.js) and finds the
    lag (within +-80 ms) that matches best. That lag is the decoder's start padding, which differs
    between browsers and mp3 decoders, and the chart is shifted by it.
    """
    win = SR // 1000
    n = int(seconds * 1000)
    seg = np.abs(y[: n * win])
    if len(seg) < n * win:
        seg = np.pad(seg, (0, n * win - len(seg)))
    blocks = seg.reshape(n, win).mean(axis=1)
    blocks = blocks / (blocks.max() + 1e-9)
    return np.round(np.sqrt(blocks) * 255).astype(np.uint8)


def bands(y):
    """Onset envelopes for kick, snare and hats (percussive part) and melody (harmonic part)."""
    S = np.abs(librosa.stft(y, n_fft=2048, hop_length=HOP))
    H, P = librosa.decompose.hpss(S, margin=(1.0, 2.0))
    freqs = librosa.fft_frequencies(sr=SR, n_fft=2048)

    def flux(M, lo, hi):
        sel = (freqs >= lo) & (freqs < hi)
        m = np.log1p(M[sel] * 10.0)
        d = np.maximum(0.0, np.diff(m, axis=1, prepend=m[:, :1]))
        e = d.mean(axis=0)
        return e / (np.percentile(e, 99.5) + 1e-9)

    env = {
        'kick': flux(P, 30, 150),
        'snare': flux(P, 150, 3000),
        'hat': flux(P, 6000, 16000),
        'melody': flux(H, 200, 4000),
    }
    env['all'] = librosa.onset.onset_strength(S=librosa.amplitude_to_db(S, ref=np.max), sr=SR, hop_length=HOP)
    env['all'] = env['all'] / (np.percentile(env['all'], 99.5) + 1e-9)
    # Pitch class for lane direction: the strongest harmonic bin's pitch (in semitones).
    hmag = H[(freqs >= 150) & (freqs < 2500)]
    hf = freqs[(freqs >= 150) & (freqs < 2500)]
    pitch = 12 * np.log2(hf[np.argmax(hmag, axis=0)] / 440.0) + 69
    # How sustained the harmonic part is (for holds): harmonic energy vs. total.
    he = H.sum(axis=0)
    pe = P.sum(axis=0)
    sustain = he / (he + pe + 1e-9)
    rms = librosa.feature.rms(y=y, frame_length=2048, hop_length=HOP)[0]
    return env, pitch, sustain, rms


def frame_of(t):
    return int(round(t * SR / HOP))


def fit_grid(y, bpm_hint, env):
    """A constant-tempo grid (period, first_beat, residual): comb search over tempo and phase on the
    drum onset envelope, then the phase is nudged so grid beats sit on the attack peaks."""
    fr = SR / HOP
    drive = env['kick'] * 1.0 + env['snare'] * 0.8 + env['all'] * 0.6
    sm = np.convolve(drive, np.ones(3) / 3, mode='same')
    T = len(drive) / fr
    P0 = 60.0 / bpm_hint

    def best_for(Ps, phases):
        best = (-1.0, P0, 0.0)
        for P in Ps:
            k = np.arange(0, int((T - 0.1) / P))
            ts = phases[:, None] + P * k[None, :]
            idx = np.clip(np.round(ts * fr).astype(int), 0, len(sm) - 1)
            s = sm[idx].sum(axis=1)
            j = int(np.argmax(s))
            if s[j] > best[0]:
                best = (float(s[j]), float(P), float(phases[j]))
        return best

    _, P, ph = best_for(np.linspace(P0 * 0.98, P0 * 1.02, 401), np.arange(0, P0, 1 / fr))
    _, P, ph = best_for(np.linspace(P - P0 * 3e-4, P + P0 * 3e-4, 61), np.arange(ph - 0.006, ph + 0.006, 0.0003))
    # Nudge: median offset from each grid beat to its local attack peak (parabolic interpolation).
    offs = []
    for t in np.arange(ph, T - 0.1, P):
        a, b = int((t - 0.03) * fr), int((t + 0.03) * fr)
        if a < 1 or b >= len(drive) - 1:
            continue
        seg = drive[a:b]
        i = int(np.argmax(seg))
        if seg[i] < 0.25 or i == 0 or i == len(seg) - 1:
            continue
        l, c, r = seg[i - 1], seg[i], seg[i + 1]
        d = 0.5 * (l - r) / (l - 2 * c + r) if (l - 2 * c + r) != 0 else 0.0
        offs.append((a + i + d) / fr - t)
    offs = np.array(offs)
    shift = float(np.median(offs)) if len(offs) else 0.0
    ph += shift
    resid = float(np.median(np.abs(offs - shift))) if len(offs) else 0.0
    while ph - P > 0:
        ph -= P
    return P, ph, resid


def downbeat_phase(P, ph, env, T):
    """Which of the 4 beats in a bar is beat 1: the one with the most kick."""
    fr = SR / HOP
    sums = []
    for d in range(4):
        ts = np.arange(ph + d * P, T, 4 * P)
        idx = np.clip(np.round(ts * fr).astype(int), 0, len(env['kick']) - 1)
        sums.append(env['kick'][idx].sum() + 0.6 * env['all'][idx].sum())
    return int(np.argmax(sums))


def at(arr, t, w=0.025):
    """Max of an envelope within ±w seconds of t."""
    fr = SR / HOP
    a = max(0, int((t - w) * fr))
    b = min(len(arr), int((t + w) * fr) + 1)
    return float(arr[a:b].max()) if b > a else 0.0


def mean_at(arr, t0, t1):
    fr = SR / HOP
    a = max(0, int(t0 * fr))
    b = min(len(arr), int(t1 * fr) + 1)
    return float(arr[a:b].mean()) if b > a else 0.0
