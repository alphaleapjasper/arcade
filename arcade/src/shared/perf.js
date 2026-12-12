// Frame statistics for every page: frame interval, main-thread time spent in animation-frame
// callbacks (our JS + three's draw submission), draw calls and triangles per frame.
// `?fps` in the URL shows a small overlay; window.__perf exposes the numbers to tests.
import { quality } from './quality.js';

const N = 600;                         // ring buffer of recent frames
const gaps = new Float32Array(N), cpu = new Float32Array(N);
let n = 0, head = 0, lastTick = 0, frameCpu = 0, tickId = 0, curTick = -1;
let calls = 0, tris = 0, maxCalls = 0;

// Time every rAF callback; callbacks that run in the same browser tick add up to one frame.
const raf = window.requestAnimationFrame.bind(window);
window.requestAnimationFrame = (cb) => raf((t) => {
  if (t !== curTick) { flush(t); curTick = t; }
  const s = performance.now();
  try { cb(t); } finally { frameCpu += performance.now() - s; }
});

function flush(t) {
  if (lastTick) {
    gaps[head] = t - lastTick; cpu[head] = frameCpu;
    head = (head + 1) % N; n = Math.min(N, n + 1);
  }
  lastTick = t; frameCpu = 0; tickId++;
}

export function recordDraw(info) {
  calls = info.render.calls; tris = info.render.triangles;
  maxCalls = Math.max(maxCalls, calls);
}

function pct(arr, p) {
  const a = Array.from(arr.slice(0, n)).sort((x, y) => x - y);
  return a.length ? a[Math.min(a.length - 1, Math.floor(a.length * p))] : 0;
}

export function snapshot() {
  const g = gaps.slice(0, n), c = cpu.slice(0, n);
  const avg = (a) => a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0;
  const ag = avg(g);
  return {
    frames: n,
    fps: ag ? 1000 / ag : 0,
    frameMs: ag, frameP99: pct(g, 0.99),
    cpuMs: avg(c), cpuP99: pct(c, 0.99),
    long: Array.from(g).filter((v) => v > 50).length,   // visible hitches
    calls, maxCalls, tris, tier: quality.tier,
  };
}

export function reset() { n = 0; head = 0; maxCalls = 0; }

window.__perf = { snapshot, reset };

if (new URLSearchParams(location.search).has('fps')) {
  const el = document.createElement('div');
  el.style.cssText = 'position:fixed;left:6px;bottom:6px;z-index:9999;font:11px/1.35 ui-monospace,monospace;'
    + 'color:#9fffb0;background:rgba(0,0,0,.6);padding:4px 7px;border-radius:6px;pointer-events:none;white-space:pre';
  const add = () => document.body.appendChild(el);
  document.body ? add() : addEventListener('DOMContentLoaded', add);
  setInterval(() => {
    const s = snapshot();
    el.textContent = `${s.fps.toFixed(0)} fps  ${s.frameP99.toFixed(0)}ms p99\n`
      + `cpu ${s.cpuMs.toFixed(1)}ms  calls ${s.calls}\ntris ${(s.tris / 1000).toFixed(0)}k  tier ${s.tier}`;
    reset();
  }, 1000);
}
