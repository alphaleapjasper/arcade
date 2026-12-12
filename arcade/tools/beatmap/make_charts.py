"""Make Pulse charts from the songs: python3 make_charts.py [song_id ...]

Writes public/pulse/charts/<id>.json and public/pulse/songs.json (the song list the game reads).
Analysis is cached in .cache/ (delete it after replacing a song).
Notes sit on the song's beat grid (easy: beats, normal: 8ths, hard: 16ths) where the music has a
hit; lanes follow the melody (higher pitch moves right); holds go on sustained parts; chords on the
strongest downbeats. See README for the rules.
"""
import base64
import json
import os
import sys

import numpy as np

import analyze as A

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '..', '..'))
SONGS = os.path.join(ROOT, 'public', 'pulse', 'songs')
CHARTS = os.path.join(ROOT, 'public', 'pulse', 'charts')
CACHE = os.path.join(HERE, '.cache')

# Per difficulty: grid step (beats), target notes per second at full energy, min gap between notes
# (s), min same-lane gap (s), share of strong downbeats that become chords, hold settings.
DIFF = {
    'easy':   dict(step=1.0, nps=1.55, gap=0.36, lane_gap=0.7, chord=0.0, hold_min_beats=2.0, hold_share=0.35, min_strength=0.10),
    'normal': dict(step=0.5, nps=3.0, gap=0.19, lane_gap=0.36, chord=0.06, hold_min_beats=1.5, hold_share=0.22, hold_beats=2.0, min_strength=0.12),
    'hard':   dict(step=0.25, nps=5.2, gap=0.105, lane_gap=0.2, chord=0.12, hold_min_beats=1.0, hold_share=0.16, hold_beats=1.5, min_strength=0.14),
}


def analysis(song):
    os.makedirs(CACHE, exist_ok=True)
    path = os.path.join(SONGS, song['id'] + '.mp3')
    cache = os.path.join(CACHE, song['id'] + '.npz')
    if os.path.exists(cache) and os.path.getmtime(cache) > os.path.getmtime(path):
        d = np.load(cache, allow_pickle=True)
        return {k: d[k] for k in d.files}
    y = A.load(path)
    env, pitch, sustain, rms = A.bands(y)
    P, ph, resid = A.fit_grid(y, song['bpm'], env)
    T = len(y) / A.SR
    down = A.downbeat_phase(P, ph, env, T)
    d = dict(kick=env['kick'], snare=env['snare'], hat=env['hat'], melody=env['melody'], all=env['all'],
             pitch=pitch, sustain=sustain, rms=rms, P=P, ph=ph, resid=resid, T=T, down=down,
             anchor=A.anchor_env(y))
    np.savez_compressed(cache, **d)
    return d


def energy_curve(d, beats):
    """0-1 loudness per beat (smoothed over a bar), used for density and visuals."""
    rms = d['rms']
    e = np.array([A.mean_at(rms, t, t + float(d['P'])) for t in beats])
    e = np.convolve(e, np.ones(4) / 4, mode='same')
    lo, hi = np.percentile(e, 5), np.percentile(e, 97)
    return np.clip((e - lo) / (hi - lo + 1e-9), 0, 1)


def slot_strength(d, t, sub):
    """How strongly the music hits at time t. Drums count most; off-grid subdivisions count less."""
    k, s, h, m = (A.at(d[x], t) for x in ('kick', 'snare', 'hat', 'melody'))
    w_metric = {0: 1.0, 1: 0.8, 2: 0.62, 3: 0.48}[sub]
    return w_metric * (1.0 * k + 1.1 * s + 0.35 * h + 0.9 * m), (k, s, h, m)


def make(song, d, name, cfg, rng):
    cfg = dict(cfg, nps=cfg['nps'] * (0.8 + 0.2 * song['bpm'] / 120))
    P, ph, T = float(d['P']), float(d['ph']), float(d['T'])
    beats = np.arange(ph, T - 0.05, P)
    energy = energy_curve(d, beats)
    step = cfg['step']
    end_t = T - 1.2
    # Start after the music is properly going: the first beat with real energy and a hit.
    cand = []
    n_sub = int(round(1 / step))
    for bi, bt in enumerate(beats):
        for j in range(n_sub):
            t = bt + j * step * P
            if t < 1.2 or t > end_t:
                continue
            beat_pos = j * step  # 0, .25, .5, .75
            sub = 0 if (bi - int(d['down'])) % 4 == 0 and j == 0 else (1 if j == 0 else (2 if abs(beat_pos - 0.5) < 1e-6 else 3))
            st, parts = slot_strength(d, t, sub)
            e = energy[bi]
            if e < 0.06 or max(parts) < cfg['min_strength']:
                continue
            cand.append(dict(t=t, beat=bi + beat_pos, score=st * (0.45 + 0.75 * e), e=e, sub=sub, parts=parts))
    # How many notes: target density scaled by energy.
    active = sum(P * (0.35 + 0.65 * e) for e in energy if e >= 0.06)
    target = int(cfg['nps'] * active)
    cand.sort(key=lambda c: -c['score'])
    picked = []
    times = []
    for c in cand:
        if len(picked) >= target:
            break
        i = np.searchsorted(times, c['t'])
        near = [times[k] for k in (i - 1, i) if 0 <= k < len(times)]
        if any(abs(c['t'] - x) < cfg['gap'] - 1e-6 for x in near):
            continue
        picked.append(c)
        times.insert(i, c['t'])
    picked.sort(key=lambda c: c['t'])

    # Lanes from the melody contour, with playability rules.
    notes = []
    lane = int(rng.integers(0, 4))
    last_pitch = None
    lane_free_at = [0.0] * 4     # when a lane is free again (holds)
    last_t_lane = [-9.0] * 4
    hold_until = -1.0            # one hold at a time keeps it to two fingers
    for idx, c in enumerate(picked):
        t = c['t']
        p = float(d['pitch'][min(len(d['pitch']) - 1, A.frame_of(t + 0.03))])
        move = 0
        if last_pitch is not None:
            dp = p - last_pitch
            if dp > 1.5:
                move = 1 if dp < 7 else 2
            elif dp < -1.5:
                move = -1 if dp > -7 else -2
            else:
                move = int(rng.choice([-1, 1, 0], p=[0.42, 0.42, 0.16]))
        if len(notes) >= 2 and notes[-1][1] == notes[-2][1] == lane and move == 0:
            move = int(rng.choice([-1, 1]))   # no third note in a row in one lane
        last_pitch = p
        want = lane + move
        if want < 0:
            want = -want
        if want > 3:
            want = 6 - want
        want = int(np.clip(want, 0, 3))

        def ok(l):
            return lane_free_at[l] <= t - 0.05 and t - last_t_lane[l] >= cfg['lane_gap']

        order = sorted(range(4), key=lambda l: (abs(l - want), rng.random()))
        choice = next((l for l in order if ok(l)), None)
        if choice is None:
            choice = next((l for l in order if lane_free_at[l] <= t - 0.05), None)
        if choice is None:
            continue
        lane = choice
        note = [round(t, 4), lane, 0.0]
        # Hold: on sustained music with room before the next note.
        nxt = picked[idx + 1]['t'] if idx + 1 < len(picked) else end_t
        gap_beats = (nxt - t) / P
        sus = A.mean_at(d['sustain'], t, t + P)
        on_beat = abs(c['beat'] - round(c['beat'])) < 1e-6 or abs(c['beat'] * 2 - round(c['beat'] * 2)) < 1e-6
        if name == 'easy':
            # Easy: a hold only where nothing else happens until it ends.
            if gap_beats >= cfg['hold_min_beats'] + 0.5 and sus > 0.5 and rng.random() < cfg['hold_share'] * 2.2 and t > hold_until:
                length = min(np.floor((gap_beats - 0.5) / 0.5) * 0.5 * P, 4 * P)
                if length >= P * 0.9:
                    note[2] = round(float(length), 4)
                    lane_free_at[lane] = t + length
                    hold_until = t + length
        elif on_beat and sus > 0.45 and t > hold_until + 2 * P and rng.random() < cfg['hold_share'] and t + cfg['hold_beats'] * P < end_t:
            # Normal/Hard: hold one lane while the other three keep going (two fingers at most;
            # no chords are added during a hold).
            length = cfg['hold_beats'] * P
            note[2] = round(float(length), 4)
            lane_free_at[lane] = t + length
            hold_until = t + length
        notes.append(note)
        last_t_lane[lane] = t + (note[2] or 0.0)

    # Chords on the strongest downbeats and section starts (never during a hold).
    if cfg['chord'] > 0:
        on_beat = [n for n in notes if abs(((n[0] - ph) / P) - round((n[0] - ph) / P)) < 0.02 and n[2] == 0]
        strength = sorted(on_beat, key=lambda n: -A.at(d['kick'], n[0]) - A.at(d['snare'], n[0]) - A.at(d['all'], n[0]))
        k = int(len(on_beat) * cfg['chord'])
        taken = set()
        holds = [(n[0], n[0] + n[2]) for n in notes if n[2] > 0]
        extra = []
        for n in strength[:k]:
            if any(a - 0.05 <= n[0] <= b + 0.05 for a, b in holds):
                continue
            free = [l for l in range(4) if l != n[1] and not any(abs(m[0] - n[0]) < cfg['lane_gap'] and m[1] == l for m in notes)]
            if not free:
                continue
            l2 = min(free, key=lambda l: (abs(abs(l - n[1]) - 2), rng.random()))
            extra.append([n[0], l2, 0.0])
            taken.add(n[0])
        notes += extra
    notes.sort(key=lambda n: (n[0], n[1]))
    return notes, energy, beats


def level_of(name, notes, dur):
    nps = len(notes) / dur
    lo, ref, hi = {'easy': (1, 1.0, 4), 'normal': (4, 2.0, 7), 'hard': (8, 3.6, 12)}[name]
    return int(np.clip(round(lo + 1 + (nps - ref) * 2.2), lo, hi))


def main(ids):
    songs = json.load(open(os.path.join(HERE, 'songs.json')))
    os.makedirs(CHARTS, exist_ok=True)
    listing = []
    for song in songs:
        if ids and song['id'] not in ids:
            # keep listing entry from the existing chart
            path = os.path.join(CHARTS, song['id'] + '.json')
            if os.path.exists(path):
                c = json.load(open(path))
                listing.append({k: c[k] for k in ('id', 'title', 'genre', 'bpm', 'theme', 'duration', 'levels', 'counts')})
            continue
        d = analysis(song)
        P, T = float(d['P']), float(d['T'])
        out = dict(id=song['id'], title=song['title'], genre=song['genre'], theme=song['theme'],
                   bpm=round(60.0 / P, 3), period=round(P, 6), offset=round(float(d['ph']), 5),
                   downbeat=int(d['down']), duration=round(T, 3),
                   anchor=base64.b64encode(bytes(d['anchor'])).decode('ascii'),
                   charts={}, levels={}, counts={})
        energy = None
        for name, cfg in DIFF.items():
            notes, energy, beats = make(song, d, name, cfg, np.random.default_rng(sum(map(ord, song['id'] + name))))
            out['charts'][name] = notes
            out['levels'][name] = level_of(name, notes, T)
            out['counts'][name] = len(notes)
        out['energy'] = [round(float(e), 2) for e in energy]
        with open(os.path.join(CHARTS, song['id'] + '.json'), 'w') as f:
            json.dump(out, f, separators=(',', ':'))
        print(f"{song['id']:16s} bpm {out['bpm']:.3f} grid resid {float(d['resid'])*1000:.1f} ms  "
              + '  '.join(f"{k} {out['counts'][k]} notes (lv {out['levels'][k]}, {sum(1 for n in out['charts'][k] if n[2] > 0)} holds)" for k in DIFF))
        listing.append({k: out[k] for k in ('id', 'title', 'genre', 'bpm', 'theme', 'duration', 'levels', 'counts')})
    order = [s['id'] for s in songs]
    listing.sort(key=lambda s: order.index(s['id']))
    with open(os.path.join(ROOT, 'public', 'pulse', 'songs.json'), 'w') as f:
        json.dump(listing, f, indent=1)


if __name__ == '__main__':
    main(sys.argv[1:])
