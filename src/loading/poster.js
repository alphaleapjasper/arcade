// The loading screens. Each game page starts here, not at the game: the poster is up at once and the game's code is fetched
// behind it. The poster follows src/shared/loading.js, then opens onto the game. On a phone that can't run the game, the same
// poster says so and nothing heavy is downloaded.
//   ?poster=0.6  holds the poster at 60% and leaves the game out, for looking at it
import { GAMES } from '../gallery/games.js';
import { pageFor, runsHere, sendLink } from '../shared/device.js';
import { loading } from '../shared/loading.js';
import { clamp, el } from './draw.js';

const LONG = 7;             // seconds before a load needs explaining: a browser builds a game's shaders on the first visit, and Safari takes its time
const make = (tag, cls, html = '') => Object.assign(document.createElement(tag), { className: cls, innerHTML: html });
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches, touch = matchMedia('(pointer: coarse)').matches;
const caps = (keys) => keys.map((k) => (k === 'to' ? '<i>to</i>' : `<kbd>${k}</kbd>`)).join('');

/**
 * @param {string} id the game, as in src/gallery/games.js
 * @param {{files: number, share?: number, names?: boolean, color: string, count: (k: number) => [string, string], keys: [string[], string][], touch: string[],
 *   scene: (svg: SVGElement, calm: boolean) => {layout(w: number, h: number, floor: number): void, draw(k: number, t: number, dt: number): void, leave(p: number): string}, game: () => Promise<unknown>}} o
 *   files: how many the game loads; scene: the picture, drawn down to `floor`, with the words below it; names: it writes a row of names just under `floor`
 */
export function open(id, o) {
  const root = document.getElementById('loader'), game = GAMES.find((g) => g.id === id), here = runsHere(game), held = new URLSearchParams(location.search).get('poster'); let behind = [];      // the page under the poster: out of reach until it opens
  Object.assign(loading, { expect: o.files, share: o.share ?? 0.8 });
  if (here && held == null) o.game().catch((err) => { console.error(err); loading.fail('Some of the game didn’t download. Check your connection and try again.'); });

  // ---------------------------------------------------------------- the words
  const svg = el('svg', { class: 'p-art', 'aria-hidden': 'true' }), foot = make('div', 'p-foot'), count = make('div', 'p-count', '<b></b><span></span>'), [big, unit] = count.children; root.prepend(svg); root.append(foot);
  const bar = document.querySelector('meta[name=theme-color]'), after = bar?.content; if (bar) bar.content = o.color;
  if (here) {
    foot.append(count, make('ul', 'p-keys', (touch ? o.touch.map((t) => `<li>${t}</li>`) : o.keys.map(([k, does]) => `<li>${caps(k)}<span>${does}</span></li>`)).join('')));
    for (const [k, v] of Object.entries({ role: 'progressbar', 'aria-label': `Loading ${game.title}`, 'aria-valuemin': 0, 'aria-valuemax': 100 })) count.setAttribute(k, v);
    behind = [...document.body.children].filter((n) => n !== root); for (const n of behind) n.inert = true;
  } else { document.body.replaceChildren(root); foot.append(tooSmall(game)); }      // the game's own page is no use here

  // ---------------------------------------------------------------- the picture
  const scene = o.scene(svg, calm); let shown = here ? 0 : 0.62, last = 0, t = 0, leaving = 0, stop = false, said = -1, slow = null;
  function fit() { const w = innerWidth, h = innerHeight; svg.setAttribute('viewBox', `0 0 ${w} ${h}`); scene.layout(w, h, foot.getBoundingClientRect().top - (o.names ? Math.max(34, h * 0.047) : h * 0.028)); scene.draw(shown, t, 0); }
  function words() { const [n, u] = o.count(shown); if (big.textContent !== n) big.textContent = n; if (unit.textContent !== u) unit.textContent = u; const pc = Math.floor(shown * 20) * 5; if (pc !== said) { said = pc; count.setAttribute('aria-valuenow', pc); } }
  function frame(now) {
    if (stop) return; requestAnimationFrame(frame); const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016); last = now;
    if (loading.state === 'failed') return;
    if (!calm || here) t += dt;
    if (held != null) shown = clamp(+held); else if (here) {
      const done = loading.state === 'done'; shown += (loading.k - shown) * (1 - Math.exp(-dt * (done ? 9 : 2.4)));
      if (!done) shown = Math.max(shown, Math.min(shown + dt * 0.006, loading.k + (1 - loading.k) * 0.05));      // never quite still
      else if (shown > 0.996) { shown = 1; leaving += dt / (calm ? 0.35 : 0.75); }
    }
    if (here) words();
    if (here && held == null && t > LONG && !slow && loading.state === 'loading') { slow = make('p', 'p-wait', 'First time here, so this device is building the graphics. It’s much quicker after this.'); slow.setAttribute('role', 'status'); root.append(slow); }
    if (!leaving || !calm) scene.draw(shown, t, dt);
    if (leaving) { if (calm) root.style.opacity = 1 - leaving; else root.style.clipPath = `path(evenodd, "${scene.leave(Math.min(1, leaving))}")`; if (leaving >= 1) close(); }
  }
  function close() { stop = true; removeEventListener('resize', fit); if (bar) bar.content = after; root.hidden = true; root.replaceChildren(); }

  // ---------------------------------------------------------------- when the game speaks
  loading.listeners.add((l) => {
    if (l.state === 'done') { root.classList.add('done'); for (const n of behind) n.inert = false; }
    if (l.state !== 'failed') return;
    slow?.remove(); root.classList.add('failed'); root.setAttribute('role', 'alert');
    const box = make('div', 'p-note', '<h2>It didn’t load</h2><p></p><div class="p-act"><button type="button" class="p-go">Try again</button><a href="../">Back to the Arcade</a></div>');
    box.querySelector('p').textContent = l.text; box.querySelector('button').onclick = () => location.reload(); foot.replaceChildren(box); fit();
  });
  if (here) words(); fit(); addEventListener('resize', fit); document.fonts?.ready.then(() => { if (!stop) fit(); });
  root.classList.add('ready'); requestAnimationFrame(frame);
}

/** What a phone gets in place of a game it can't run. */
function tooSmall(game) {
  const lite = pageFor(game), box = make('div', 'p-note', `<h2>Made for a laptop or iPad</h2><p>${game.title} needs more graphics memory than a phone can spare. ${lite ? 'On your phone, play the lighter version.' : 'Send yourself the link and open it on a bigger screen.'}</p><div class="p-act">${lite ? '<a class="p-go">Play the phone version</a>' : ''}<button type="button" class="${lite ? '' : 'p-go'}">Send the link</button></div>`);
  if (lite) box.querySelector('a').href = `../${lite}`; const b = box.querySelector('button'); b.onclick = async () => { const said = await sendLink(game); if (said) { b.textContent = said; setTimeout(() => { b.textContent = 'Send the link'; }, 2600); } }; return box;
}
