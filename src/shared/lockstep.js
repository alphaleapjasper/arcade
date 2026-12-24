// Online play for "lockstep" games (Glowguard co-op): the server stamps every input with a 60 Hz
// tick and tells everyone "you may now simulate up to tick N"; every client runs the same rules on
// the same inputs, so all screens agree. A fingerprint of the state is compared every second.
// (Fuse has the same loop written into its own page; this is the reusable version.)
//
//   const ls = lockstep(conn, firstRoundMsg, {
//     onRound(m),          // set up a fresh simulation for round m (m.seed, m.players...)
//     apply(seat, k),      // an input stamped for the tick about to run
//     step(),              // advance the simulation one tick
//     hash() -> int,       // fingerprint of everything that matters
//     done() -> bool,      // the simulation has ended (stop stepping)
//   });
//   ls.send(k)  your input (an int or an array of up to 8 ints)
//   ls.run(dt)  call every frame: runs the confirmed ticks at real-time pace, catching up when behind
//   ls.end(w)   report the result (the first report counts)
//   ls.quiet    true while catching up fast (skip sounds)
export const TICK = 1 / 60;

export function lockstep(conn, first, opts) {
  const st = { r: 0, sim: 0, confirmed: -1, acc: 0, buf: new Map(), desyncs: 0, quiet: false };
  const off = [];

  function queue([tick, seat, k]) {
    let list = st.buf.get(tick);
    if (!list) st.buf.set(tick, (list = []));
    list.push([seat, k]);
  }

  function onRound(m) {
    Object.assign(st, { r: m.r, sim: 0, confirmed: -1, acc: 0 });
    st.buf.clear();
    opts.onRound(m);
    // joining late or coming back: the whole round so far, replayed quickly by run()
    if (m.log) { for (const e of m.log) queue(e); st.confirmed = m.n; }
  }

  off.push(conn.on('round', onRound));
  off.push(conn.on('tk', (m) => {
    if (m.r !== st.r) return;
    for (const e of m.i) queue(e);
    st.confirmed = Math.max(st.confirmed, m.n);
  }));
  off.push(conn.on('desync', () => { st.desyncs++; console.warn('lockstep: desync'); }));

  function tickOnce() {
    const list = st.buf.get(st.sim);
    if (list) {
      for (const [seat, k] of list) opts.apply(seat, k);
      st.buf.delete(st.sim);
    }
    opts.step();
    st.sim++;
    if (st.sim % 60 === 0) conn.send({ t: 'h', r: st.r, n: st.sim, h: opts.hash() });
  }

  function run(dt) {
    if (opts.done?.()) return 0;
    const ready = st.confirmed + 1 - st.sim;
    if (ready <= 0) { st.acc = Math.min(st.acc + dt, TICK * 2); return 0; }
    st.acc += dt;
    let want = Math.floor(st.acc / TICK);
    if (ready > 90) want = ready;                     // back from the background: catch up at once
    else if (ready > 6) want += Math.ceil((ready - 6) / 3);
    const n = Math.min(ready, want, 6000);
    st.acc = Math.max(0, Math.min(st.acc - n * TICK, TICK * 2));
    st.quiet = n > 90;
    for (let i = 0; i < n && !opts.done?.(); i++) tickOnce();
    st.quiet = false;
    return n;
  }

  onRound(first);
  return {
    get quiet() { return st.quiet; },
    get round() { return st.r; },
    send(k) { conn.send({ t: 'in', r: st.r, k }); },
    end(w) { conn.send({ t: 'end', r: st.r, w }); },
    run,
    state: () => ({ r: st.r, sim: st.sim, confirmed: st.confirmed, desyncs: st.desyncs }),
    destroy() { off.forEach((f) => f()); },
  };
}
