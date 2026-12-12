// Loads a Pulse chart and lines it up with the decoded song.
//
// Charts are timed against the song as the chart tool decoded it. Browsers' mp3 decoders can add
// a different amount of silence at the start, so we compare the opening's loudness shape (1 ms
// blocks, stored in chart.anchor) with the decoded AudioBuffer and shift every note by the lag
// that matches best (searched within +-80 ms).

export async function loadChart(base, id) {
  const res = await fetch(`${base}pulse/charts/${id}.json`);
  if (!res.ok) throw new Error(`chart ${id}: ${res.status}`);
  return res.json();
}

export function decoderLag(buffer, anchorB64, maxLagMs = 80) {
  const ref = Uint8Array.from(atob(anchorB64), (c) => c.charCodeAt(0));
  const sr = buffer.sampleRate;
  const win = Math.round(sr / 1000);
  const n = ref.length + maxLagMs * 2;
  const chans = [];
  for (let c = 0; c < buffer.numberOfChannels; c++) chans.push(buffer.getChannelData(c));
  const blocks = new Float32Array(n);
  let peak = 1e-9;
  for (let b = 0; b < n; b++) {
    let s = 0;
    const a = b * win;
    for (let i = a; i < a + win && i < chans[0].length; i++) {
      let v = 0;
      for (const ch of chans) v += ch[i];
      s += Math.abs(v / chans.length);
    }
    blocks[b] = s / win;
    if (b < ref.length && blocks[b] > peak) peak = blocks[b];
  }
  for (let b = 0; b < n; b++) blocks[b] = Math.sqrt(blocks[b] / peak) * 255;
  // Pearson correlation of ref against blocks shifted by each lag (lag > 0: audio comes later).
  const R = ref.length;
  let rm = 0; for (let i = 0; i < R; i++) rm += ref[i];
  rm /= R;
  let rv = 0; for (let i = 0; i < R; i++) rv += (ref[i] - rm) ** 2;
  let best = -2, bestLag = 0;
  for (let lag = -maxLagMs; lag <= maxLagMs; lag++) {
    let bm = 0, cnt = 0;
    for (let i = Math.max(0, -lag); i < R && i + lag < n; i++) { bm += blocks[i + lag]; cnt++; }
    bm /= cnt;
    let cov = 0, bv = 0;
    for (let i = Math.max(0, -lag); i < R && i + lag < n; i++) {
      const x = blocks[i + lag] - bm;
      cov += (ref[i] - rm) * x; bv += x * x;
    }
    const r = cov / Math.sqrt(rv * bv + 1e-9);
    if (r > best) { best = r; bestLag = lag; }
  }
  return { lag: bestLag / 1000, confidence: best };
}

/** Beat times (s) for the visuals, shifted by the decoder lag. */
export function beatTimes(chart, lag = 0) {
  const out = [];
  for (let t = chart.offset; t < chart.duration; t += chart.period) out.push(t + lag);
  return out;
}
