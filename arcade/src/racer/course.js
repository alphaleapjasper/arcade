// Skyline Rush course: a seeded, endless sequence of sections (barrier gates, traffic, cell runs,
// boost pads, jumps over gaps). Pure logic with no three.js, so it can be tested in Node.
//
// Every item is placed by `e`, the distance the car will have driven when it meets the item.
// Barriers, cells, pads and ramps stand still, so e is simply where they are. Traffic pods drive
// forward at POD_F times the car's speed, whatever that speed is; a pod met at e is therefore at
// carS + (1 - POD_F) * (e - carS) right now. Spacing rows by e keeps every section fair however
// the car's speed changes (boosts, knocks).

export const LANES = [-3.2, 0, 3.2];
export const ROAD_HALF = 5.2;        // half the road's width
export const TILE = 8;               // road tiles are this long; gaps are whole tiles
export const POD_F = 0.45;
export const CAR = { hw: 0.8, len: 3.4 };
export const JUMP = { vy: 10.5, g: 26 };
export const SIZE = {
  barrier: { hw: 1.3, len: 0.9, h: 1.15 },
  pod: { hw: 0.82, len: 3.0, h: 1.0 },
  cell: { r: 0.6 },
  pad: { hw: 1.4, len: 5 },
  ramp: { len: 6, h: 1.4 },
};

/** How far (in e, the car's distance) an obstacle of this type blocks its lane before and after e. */
export function reachE(type) {
  const r = (SIZE[type].len + CAR.len) / 2;
  return type === 'pod' ? r / (1 - POD_F) : r;
}

/** Cruise speed (m/s) at distance s: 26 at the start, rising toward 56. */
export function speedAt(s) { return 26 + 30 * (1 - Math.exp(-s / 4500)); }

/** Difficulty 0..1 by distance. */
export function difficulty(s) { return Math.min(1, s / 7000); }

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Course {
  constructor(seed = 1) {
    this.seed = seed;
    this.r = rng(seed);
    this.items = [];          // sorted by e
    this.gaps = [];           // {s0, s1}: no road between (world distance)
    this.next = 0;            // generation cursor (e)
    this.id = 0;
    this.last = '';
    // A calm start: a line of cells down the middle.
    for (let i = 0; i < 8; i++) this.add('cell', 70 + i * 9, LANES[1], { y: 0.9 });
    this.next = 170;
  }

  add(type, e, x, extra) {
    const it = Object.assign({ id: ++this.id, type, e, x, hit: false, passed: false, dead: false }, extra);
    this.items.push(it);
    return it;
  }

  /** Generate sections until the cursor is past s. */
  ensure(s) {
    const before = this.items.length;
    while (this.next < s) this.section();
    if (this.items.length !== before) this.items.sort((a, b) => a.e - b.e);
  }

  /** Forget items and gaps well behind the car. */
  prune(s) {
    let k = 0;
    while (k < this.items.length && this.items[k].e < s - 40) k++;
    if (k) this.items.splice(0, k);
    while (this.gaps.length && this.gaps[0].s1 < s - 40) this.gaps.shift();
  }

  gapAt(s) {
    for (const g of this.gaps) if (s >= g.s0 && s < g.s1) return g;
    return null;
  }

  pick(list) {
    let total = 0;
    for (const [, w] of list) total += w;
    let x = this.r() * total;
    for (const [k, w] of list) { x -= w; if (x <= 0) return k; }
    return list[list.length - 1][0];
  }

  lanes(n) {   // n distinct random lane indexes
    const all = [0, 1, 2];
    for (let i = 2; i > 0; i--) { const j = Math.floor(this.r() * (i + 1)); [all[i], all[j]] = [all[j], all[i]]; }
    return all.slice(0, n);
  }

  // Sections come from a shuffled bag, so every kind turns up in each stretch of road.
  section() {
    const d = difficulty(this.next);
    if (!this.bag || !this.bag.length) {
      this.bag = ['gates', 'gates', 'traffic', 'cells', 'boost', 'jump', 'slalom'];
      if (d > 0.3) this.bag.push('traffic', 'jump');
      if (d > 0.6) this.bag.push('gates', 'slalom');
      for (let i = this.bag.length - 1; i > 0; i--) { const j = Math.floor(this.r() * (i + 1)); [this.bag[i], this.bag[j]] = [this.bag[j], this.bag[i]]; }
    }
    let type = this.bag.pop();
    if (type === this.last && this.bag.length) { const other = this.bag.pop(); this.bag.unshift(type); type = other; }
    this.last = type;
    this[type](d);
    this.next += 34 + this.r() * 30 * (1 - 0.5 * d);
  }

  // Rows of barriers; each row leaves at least one lane open, sometimes with cells in it.
  gates(d) {
    const n = 3 + Math.floor(this.r() * 3 + d * 3);
    let e = this.next;
    for (let i = 0; i < n; i++) {
      const v = speedAt(e);
      const blocked = this.r() < 0.22 + 0.5 * d ? 2 : 1;
      const lanes = this.lanes(blocked);
      for (const l of lanes) this.add('barrier', e, LANES[l]);
      const gap = reachE('barrier') * 2 + Math.max(20, v * (0.95 - 0.38 * d));
      if (this.r() < 0.45) {
        const open = [0, 1, 2].filter((l) => !lanes.includes(l));
        const l = open[Math.floor(this.r() * open.length)];
        for (let k = 1; k <= 3; k++) this.add('cell', e + gap * (0.25 * k), LANES[l], { y: 0.9 });
      }
      e += gap;
    }
    this.next = e;
  }

  // Single barriers swinging side to side: weave through.
  slalom(d) {
    const n = 4 + Math.floor(this.r() * 3 + d * 2);
    let e = this.next, side = this.r() < 0.5 ? 0 : 2;
    for (let i = 0; i < n; i++) {
      this.add('barrier', e, LANES[side]);
      if (d > 0.35 && this.r() < 0.5) this.add('barrier', e, LANES[1]);
      side = 2 - side;
      e += reachE('barrier') * 2 + Math.max(18, speedAt(e) * (0.8 - 0.3 * d));
    }
    this.next = e;
  }

  // Slower traffic pods, met one or two at a time.
  traffic(d) {
    const n = 3 + Math.floor(this.r() * 3 + d * 3);
    let e = this.next;
    for (let i = 0; i < n; i++) {
      const pair = this.r() < 0.15 + 0.35 * d;
      const lanes = this.lanes(pair ? 2 : 1);
      const hue = Math.floor(this.r() * 4);
      for (const l of lanes) this.add('pod', e, LANES[l], { hue });
      // A pod blocks its lane over 2 x reach in e, so add that to the time left to change lanes.
      e += reachE('pod') * 2 + Math.max(16, speedAt(e) * (0.8 - 0.25 * d));
    }
    this.next = e;
  }

  // A weaving trail of energy cells.
  cells() {
    const n = 8 + Math.floor(this.r() * 4);
    const ph = this.r() * Math.PI * 2, f = 0.35 + this.r() * 0.3;
    for (let i = 0; i < n; i++) this.add('cell', this.next + i * 7, Math.sin(ph + i * f) * 3.2, { y: 0.9 });
    this.next += n * 7;
  }

  // A boost pad, then cells down the same lane.
  boost() {
    const l = Math.floor(this.r() * 3);
    this.add('pad', this.next, LANES[l]);
    for (let i = 0; i < 6; i++) this.add('cell', this.next + 14 + i * 8, LANES[l], { y: 0.9 });
    this.next += 70;
  }

  // A full-width ramp, a gap in the road, and cells along the flight.
  jump() {
    const e = this.next, v = speedAt(e);
    this.add('ramp', e, 0);
    const take = e + SIZE.ramp.len;
    const T = 2 * JUMP.vy / JUMP.g;               // time in the air
    const flight = v * T;                         // the car never flies slower than cruise speed
    const s0 = Math.ceil((take + TILE) / TILE) * TILE;
    const s1 = Math.floor((take + flight * 0.72) / TILE) * TILE;
    if (s1 > s0) this.gaps.push({ s0, s1 });
    for (let i = 1; i <= 5; i++) {
      const t = T * i / 6;
      this.add('cell', take + v * t, 0, { y: 0.9 + JUMP.vy * t - 0.5 * JUMP.g * t * t });
    }
    this.next = take + flight + 30;
  }
}
