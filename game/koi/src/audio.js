// Koi: sound, made in the browser with no audio files. Starts on the first tap.
'use strict';
(function (root) {
  const SCALE = [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3];          // major pentatonic
  const S = { on: true, ctx: null, out: null };

  S.start = () => {
    if (S.ctx || !S.on) { if (S.ctx && S.ctx.state === 'suspended') S.ctx.resume(); return; }
    const AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return;
    try {
      S.ctx = new AC();
      S.out = S.ctx.createGain(); S.out.gain.value = 0.5; S.out.connect(S.ctx.destination);
      // A quiet bed of water: filtered noise.
      const len = S.ctx.sampleRate * 2, buf = S.ctx.createBuffer(1, len, S.ctx.sampleRate), d = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) { last = (last + (Math.random() * 2 - 1) * 0.04) * 0.985; d[i] = last * 3; }
      const src = S.ctx.createBufferSource(); src.buffer = buf; src.loop = true;
      const lp = S.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700;
      const g = S.ctx.createGain(); g.gain.value = 0.06;
      src.connect(lp); lp.connect(g); g.connect(S.out); src.start();
    } catch (e) { S.ctx = null; }
  };

  function tone(freq, when, dur, vol, type, glide) {
    if (!S.ctx || !S.on) return;
    const t = S.ctx.currentTime + when, o = S.ctx.createOscillator(), g = S.ctx.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t);
    if (glide) o.frequency.exponentialRampToValueAtTime(freq * glide, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(S.out); o.start(t); o.stop(t + dur + 0.05);
  }
  const note = (i) => 196 * SCALE[((i % 5) + 5) % 5] * Math.pow(2, Math.floor(i / 5));

  S.plip = () => tone(900, 0, 0.12, 0.12, 'sine', 0.45);
  S.gulp = () => tone(260, 0, 0.1, 0.08, 'triangle', 1.7);
  // Each fusion rings a note; bigger kinds and longer chains climb the scale.
  S.chime = (tier, chain) => {
    const i = tier - 1 + (chain - 1) * 2;
    tone(note(i), 0, 0.9, 0.2, 'sine');
    tone(note(i) * 2, 0.01, 0.5, 0.06, 'triangle');
    tone(note(i + 2), 0.07, 0.7, 0.09, 'sine');
  };
  S.dragon = () => { for (let i = 0; i < 9; i++) tone(note(5 + i), i * 0.09, 1.2, 0.16, 'sine'); };
  S.warn = () => tone(180, 0, 0.25, 0.07, 'triangle', 0.8);
  S.over = () => { [7, 5, 3, 0].forEach((n, i) => tone(note(n), i * 0.16, 0.9, 0.14, 'sine')); };
  S.set = (on) => { S.on = on; if (S.out) S.out.gain.value = on ? 0.5 : 0; if (on) S.start(); };

  root.KoiSound = S;
})(window);
