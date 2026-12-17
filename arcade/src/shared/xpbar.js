// The XP strip on a results screen: your arcade level, a bar that fills with what the run earned
// (bursting into a level-up when it overflows), and today's challenges this run completed.
// award is what Profile.award()/addOnline() returned.
import { haptic } from './ui.js';
import { audio } from './audio.js';
import { avatarSrc } from './rewards.js';

// game pages sit one folder below the gallery
const base = () => (/\/(pulse|charge|racer|fuse|guard|lab)\/[^/]*$/.test(location.pathname) ? '../' : '');

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Put the strip in `parent`, before `before` (or at the end), replacing an older one. Returns the element. */
export function xpStrip(parent, award, before = null) {
  parent.querySelector(':scope > .g-xp')?.remove();
  if (!award) return null;
  const el = document.createElement('div');
  el.className = 'g-xp';
  const total = award.xp + (award.dailyXp || 0);
  el.innerHTML = `<div class="g-xp-top"><span class="g-xp-lv">Level <b>${award.before.level}</b></span><span class="g-xp-gain">+${total} XP</span></div>
    <div class="g-xp-bar"><i style="width:${(award.before.progress * 100).toFixed(1)}%"></i></div>
    ${award.completed?.length ? `<ul class="g-xp-daily">${award.completed.map((c) => `<li><span>✓ ${c.text}</span><b>+50</b></li>`).join('')}
      ${award.allDone ? `<li class="all"><span>🔥 All of today's challenges · ${award.streak}-day streak</span><b>+${award.dailyXp - 50 * award.completed.length}</b></li>` : ''}</ul>` : ''}
    ${award.unlocks?.length ? `<div class="g-xp-unlock">${award.unlocks.map((a) => `<img src="${avatarSrc(a.id, base())}" alt="" width="40" height="40">`).join('')}
      <span><b>Unlocked: ${award.unlocks.map((a) => a.name).join(', ')}</b><small>New profile picture. Pick it in Today on the home screen.</small></span></div>` : ''}`;
  parent.insertBefore(el, before && before.parentElement === parent ? before : null);
  play(el, award);
  return el;
}

async function play(el, award) {
  const fill = el.querySelector('.g-xp-bar i'), lv = el.querySelector('.g-xp-lv b');
  const to = award.after.progress * 100;
  if (reduced()) { fill.style.width = `${to}%`; lv.textContent = award.after.level; el.querySelector('.g-xp-unlock')?.classList.add('on'); return; }
  await wait(250);
  for (let l = award.before.level; l < award.after.level; l++) {
    fill.style.width = '100%';
    await wait(560);
    lv.textContent = l + 1;
    el.classList.remove('up'); void el.offsetWidth; el.classList.add('up');
    haptic('success');
    if (audio.ctx) audio.tick({ freq: 990, volume: 0.18, decay: 0.45, type: 'triangle' });
    fill.style.transition = 'none'; fill.style.width = '0%'; void fill.offsetWidth; fill.style.transition = '';
  }
  fill.style.width = `${to}%`;
  const un = el.querySelector('.g-xp-unlock');
  if (un) { await wait(300); un.classList.add('on'); haptic('success'); }
  if (award.completed?.length) {
    await wait(400);
    for (const li of el.querySelectorAll('.g-xp-daily li')) { li.classList.add('on'); haptic('light'); await wait(220); }
  }
}
