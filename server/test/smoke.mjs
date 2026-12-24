// Smoke test against a running server: two players quick-match Fuse (with bots), play a second of
// lockstep ticks and check both see the same inputs. node server/test/smoke.mjs [ws://host:port]
const base = process.argv[2] || 'ws://localhost:8787';
const open = (url) => new Promise((res, rej) => { const ws = new WebSocket(url); const got = []; ws.onmessage = (e) => got.push(JSON.parse(e.data)); ws.onopen = () => res({ ws, got }); ws.onerror = rej; });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = fn(); if (v) return v; await wait(50); } throw new Error('timed out'); };

const a = await open(`${base}/q/fuse?name=Neon%20Fox&look=1`);
const b = await open(`${base}/q/fuse?name=Lucky%20Yak&look=1`);
const ma = await until(() => a.got.find((m) => m.t === 'match'));
const mb = await until(() => b.got.find((m) => m.t === 'match'));
if (ma.code !== mb.code) throw new Error('different rooms');
console.log('matched into', ma.code, 'seats', ma.seat, mb.seat);
const ra = await open(`${base}/r/${ma.code}?token=${ma.token}`);
const rb = await open(`${base}/r/${mb.code}?token=${mb.token}`);
const round = await until(() => ra.got.find((m) => m.t === 'round'));
console.log('round', round.r, 'bots', round.bots, 'starts in', round.in, 'ms');
await wait(round.in + 200);
ra.ws.send(JSON.stringify({ t: 'in', r: 1, k: 3 }));
rb.ws.send(JSON.stringify({ t: 'in', r: 1, k: 6 }));
await wait(1000);
const ins = (c) => JSON.stringify(c.got.filter((m) => m.t === 'tk').flatMap((m) => m.i));
const ta = ra.got.filter((m) => m.t === 'tk');
console.log('ticks seen', ta.length, 'last n', ta.at(-1).n, 'inputs', ins(ra));
if (ins(ra) !== ins(rb) || !ins(ra).includes(',0,3]') || !ins(ra).includes(',1,6]')) throw new Error('inputs differ');
for (const c of [ra, rb]) c.ws.send(JSON.stringify({ t: 'leave' }));
console.log('OK');
process.exit(0);
