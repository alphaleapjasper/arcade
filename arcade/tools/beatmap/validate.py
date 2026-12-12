"""Check Pulse charts: python3 validate.py [--plots] [--preview]

For every song and difficulty:
  - notes are sorted, inside the song, and on the beat grid (within 1 ms of a 16th);
  - most notes sit on a real hit in the music (onset strength above a floor);
  - minimum gaps hold, no two notes in one lane at once, never more than two fingers down;
  - hold notes end before the next note in their lane.
--plots writes out/<id>.png (loudness, drum hits and every difficulty's notes for the first 40 s).
--preview writes out/<id>_<diff>.wav: the song with a tick on every note, to hear the sync.
Exits non-zero if any hard rule fails.
"""
import json
import os
import sys

import numpy as np

import analyze as A
from make_charts import CHARTS, DIFF, SONGS, analysis

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'out')


def check(song, chart, d):
    errors, notes_info = [], []
    P, ph, T = chart['period'], chart['offset'], chart['duration']
    for name, notes in chart['charts'].items():
        cfg = DIFF[name]
        last = -1
        on_hit = 0
        for t, lane, ln in notes:
            if t < last - 1e-9:
                errors.append(f'{name}: not sorted at {t}')
            last = t
            if not (0.5 < t < T - 0.5) or t + ln > T - 0.2:
                errors.append(f'{name}: note outside the song at {t}')
            pos = (t - ph) / (P / 4)
            if abs(pos - round(pos)) * P / 4 > 0.001:
                errors.append(f'{name}: off grid at {t:.4f} ({(pos - round(pos)) * P / 4 * 1000:.2f} ms)')
            if lane not in (0, 1, 2, 3):
                errors.append(f'{name}: bad lane {lane}')
            hit = max(A.at(d[k], t, 0.03) for k in ('kick', 'snare', 'hat', 'melody'))
            on_hit += hit >= cfg['min_strength']
        # Gaps, lanes and fingers.
        times = sorted(set(n[0] for n in notes))
        gaps = np.diff(times) if len(times) > 1 else np.array([1.0])
        if gaps.min() < cfg['gap'] - 0.002:
            errors.append(f'{name}: gap {gaps.min():.3f}s below {cfg["gap"]}')
        by_lane = {l: sorted((n[0], n[0] + n[2]) for n in notes if n[1] == l) for l in range(4)}
        for l, spans in by_lane.items():
            for (a0, a1), (b0, _) in zip(spans, spans[1:]):
                if b0 < a1 + 0.04:
                    errors.append(f'{name}: lane {l} note at {b0:.3f} overlaps the one before')
        events = []
        for t, lane, ln in notes:
            events.append((t, ln))
        for t, ln in events:
            down = sum(1 for u, m in events if (abs(u - t) < 0.001) or (m > 0 and u < t - 0.001 and t <= u + m + 0.001))
            if down > 2:
                errors.append(f'{name}: {down} fingers needed at {t:.3f}')
                break
        nps = len(notes) / T
        notes_info.append(f'{name}: {len(notes)} notes, {nps:.2f}/s, {sum(1 for n in notes if n[2] > 0)} holds, '
                          f'{len(notes) - len(times)} chord notes, on a hit {on_hit / max(1, len(notes)) * 100:.0f}%, min gap {gaps.min():.3f}s')
        if on_hit / max(1, len(notes)) < 0.9:
            errors.append(f'{name}: only {on_hit / len(notes) * 100:.0f}% of notes on a hit')
    return errors, notes_info


def plot(song, chart, d):
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    fr = A.SR / A.HOP
    t0, t1 = 0, 40
    fig, axes = plt.subplots(4, 1, figsize=(18, 9), sharex=True, gridspec_kw=dict(height_ratios=[2, 1, 1, 1]))
    ts = np.arange(len(d['kick'])) / fr
    m = (ts >= t0) & (ts <= t1)
    ax = axes[0]
    ax.plot(ts[m], d['kick'][m], lw=0.6, label='kick', color='#e4572e')
    ax.plot(ts[m], d['snare'][m] * 0.8 + 1.2, lw=0.6, label='snare', color='#29335c')
    ax.plot(ts[m], d['melody'][m] * 0.8 + 2.4, lw=0.6, label='melody', color='#17bebb')
    for b in np.arange(chart['offset'], t1, chart['period']):
        ax.axvline(b, color='#bbbbbb', lw=0.4, zorder=0)
    ax.set_title(f"{chart['title']}  {chart['bpm']} BPM: drum and melody hits with the beat grid")
    ax.legend(loc='upper right')
    for ax, name in zip(axes[1:], ('easy', 'normal', 'hard')):
        for t, lane, ln in chart['charts'][name]:
            if t0 <= t <= t1:
                ax.plot([t, t + max(ln, 0.02)], [lane, lane], lw=4 if ln else 6, color='#7b2cbf' if ln else '#ff006e', solid_capstyle='butt')
        ax.set_ylim(-0.6, 3.6)
        ax.set_yticks([0, 1, 2, 3])
        ax.set_ylabel(name)
        for b in np.arange(chart['offset'], t1, chart['period']):
            ax.axvline(b, color='#dddddd', lw=0.4, zorder=0)
    axes[-1].set_xlabel('seconds')
    fig.tight_layout()
    os.makedirs(OUT, exist_ok=True)
    fig.savefig(os.path.join(OUT, song['id'] + '.png'), dpi=80)
    plt.close(fig)


def preview(song, chart, name):
    import soundfile as sf
    y = A.load(os.path.join(SONGS, song['id'] + '.mp3')) * 0.6
    tick = np.sin(2 * np.pi * 2200 * np.arange(int(0.03 * A.SR)) / A.SR) * np.exp(-np.arange(int(0.03 * A.SR)) / (0.006 * A.SR)) * 0.5
    for t, lane, ln in chart['charts'][name]:
        i = int(t * A.SR)
        y[i:i + len(tick)] += tick[: len(y) - i]
    os.makedirs(OUT, exist_ok=True)
    sf.write(os.path.join(OUT, f"{song['id']}_{name}.wav"), np.clip(y, -1, 1), A.SR)


def main():
    songs = json.load(open(os.path.join(HERE, 'songs.json')))
    bad = 0
    for song in songs:
        chart = json.load(open(os.path.join(CHARTS, song['id'] + '.json')))
        d = analysis(song)
        errors, info = check(song, chart, d)
        print(f"{song['id']}: {'OK' if not errors else 'FAIL'}")
        for line in info:
            print('   ', line)
        for e in errors[:12]:
            print('    !', e)
        bad += bool(errors)
        if '--plots' in sys.argv:
            plot(song, chart, d)
        if '--preview' in sys.argv:
            for name in chart['charts']:
                preview(song, chart, name)
    sys.exit(1 if bad else 0)


if __name__ == '__main__':
    main()
