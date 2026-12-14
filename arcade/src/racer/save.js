// Skyline Rush save: best run, totals, missions and the car skin, kept in localStorage.
import { load, save } from '../shared/store.js';
import { SKINS } from './look.js';

// Mission kinds. `run` ones count within one run; the others add up over all runs.
// Each completed mission comes back one level harder.
export const KINDS = {
  dist: { text: (n) => `Drive ${n.toLocaleString()} m in one run`, goal: (l) => [800, 1500, 2500, 3500, 5000, 7000][Math.min(l, 5)] + Math.max(0, l - 5) * 2000, run: true, stat: 'dist' },
  near: { text: (n) => `${n} near misses in one run`, goal: (l) => 5 + l * 6, run: true, stat: 'near' },
  cells: { text: (n) => `Collect ${n} energy cells`, goal: (l) => 40 + l * 60, run: false, stat: 'cells' },
  boosts: { text: (n) => `Boost ${n} times in one run`, goal: (l) => 2 + l * 2, run: true, stat: 'boosts' },
  score: { text: (n) => `Score ${n.toLocaleString()} in one run`, goal: (l) => [5000, 12000, 25000, 45000, 70000, 100000][Math.min(l, 5)] + Math.max(0, l - 5) * 40000, run: true, stat: 'score' },
  jumps: { text: (n) => `Make ${n} jumps in one run`, goal: (l) => 2 + l * 2, run: true, stat: 'jumps' },
  smash: { text: (n) => `Smash ${n} obstacles while boosting`, goal: (l) => 3 + l * 4, run: false, stat: 'smash' },
};

const fresh = {
  best: 0, bestDist: 0, runs: 0, totalDist: 0,
  done: 0,                                   // missions completed (unlocks skins)
  levels: {},                                // kind -> level
  missions: [{ k: 'dist', p: 0 }, { k: 'near', p: 0 }, { k: 'cells', p: 0 }],
  skin: 0,
  settings: { sound: true, music: true, vibrate: true, tilt: false, steer: 1, lefty: false },
};

export const Save = {
  data: load('racer', fresh),
  write() { save('racer', this.data); },

  mission(i) {
    const m = this.data.missions[i];
    const lvl = this.data.levels[m.k] | 0;
    const K = KINDS[m.k];
    const goal = K.goal(lvl);
    return { kind: m.k, text: K.text(goal), goal, progress: Math.min(goal, m.p), done: m.p >= goal };
  },

  /** Count one finished run. Returns {best, completed: [text], unlocked: [skin names]}. */
  finishRun(sum) {
    const d = this.data;
    const best = sum.score > d.best;
    d.best = Math.max(d.best, sum.score);
    d.bestDist = Math.max(d.bestDist, sum.dist);
    d.runs++; d.totalDist += sum.dist;
    const before = this.unlockedSkins().length;
    const completed = [];
    d.missions.forEach((m, i) => {
      const K = KINDS[m.k];
      const v = sum[K.stat] || 0;
      m.p = K.run ? Math.max(m.p, v) : m.p + v;
      const goal = K.goal(d.levels[m.k] | 0);
      if (m.p >= goal) {
        completed.push(K.text(goal));
        d.done++;
        d.levels[m.k] = (d.levels[m.k] | 0) + 1;
        d.missions[i] = { k: this.nextKind(), p: 0 };
      }
    });
    const unlocked = SKINS.slice(before, this.unlockedSkins().length).map((s) => s.name);
    this.write();
    return { best, completed, unlocked };
  },

  nextKind() {
    const used = new Set(this.data.missions.map((m) => m.k));
    const free = Object.keys(KINDS).filter((k) => !used.has(k));
    return free[Math.floor(Math.random() * free.length)];
  },

  unlockedSkins() { return SKINS.filter((s) => this.data.done >= s.need); },
  setSkin(i) { if (SKINS[i] && this.data.done >= SKINS[i].need) { this.data.skin = i; this.write(); } },
  reset() { this.data = structuredClone(fresh); this.write(); },
};
