// "Today": the player's level and XP, the day streak and today's three challenges (src/shared/daily.js),
// each linking to its game. Drawn in the phone lobby's Today sheet and on the desktop page.
import { Profile } from '../shared/profile.js';
import { GAMES } from './games.js';
import { pageFor } from '../shared/device.js';
import { AVATARS, avatarSrc, nextReward } from '../shared/rewards.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** How many of today's challenges are done: [done, of]. */
export function todayCount() {
  const { list } = Profile.daily();
  return [list.filter((c) => c.done).length, list.length];
}

/** Hours and minutes until local midnight, e.g. "5 h 12 min". */
function untilMidnight(now = new Date()) {
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const m = Math.max(1, Math.round((end - now) / 60000));
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
}

export function renderToday(el) {
  const { list, streak } = Profile.daily();
  const lv = Profile.level(), pr = Profile.progress();
  const done = list.filter((c) => c.done).length;
  el.innerHTML = `
    <div class="td-me">
      <span class="td-ring td-av" style="--p:${(pr * 100).toFixed(1)}%"><img src="${avatarSrc(Profile.avatar())}" alt="" width="40" height="40"><b>${lv}</b></span>
      <span class="td-name"><b>${esc(Profile.name)}</b><small>Level ${lv} · ${Math.round(pr * 100)}% to level ${lv + 1}</small></span>
      <span class="td-streak${streak ? ' on' : ''}" title="Days in a row with all three challenges done">${streak === 1 ? '1 day' : `${streak} days`} in a row</span>
    </div>
    <p class="td-head"><b>Today's challenges</b><span>${done}/${list.length} · new ones in ${untilMidnight()}</span></p>
    <ul class="td-list">${list.map((c) => {
      const g = GAMES.find((x) => x.id === c.game);
      const href = g ? pageFor(g) || g.href : GAMES.find((x) => x.id === 'fuse').online;      // an online match: Fuse's earlier version has them
      const colors = g ? g.colors : ['#29e7ff', '#ff3df2'];
      return `<li class="${c.done ? 'done' : ''}" style="--a:${colors[0]};--b:${colors[1]}">
        <a href="${href}"><span class="td-txt">${c.done ? '✓ ' : ''}${esc(c.text)}</span>
        <span class="td-bar"><i style="width:${(100 * c.have / c.need).toFixed(1)}%"></i></span>
        <span class="td-n">${c.done ? '+50 XP' : `${c.have.toLocaleString()} / ${c.need.toLocaleString()}`}</span></a></li>`;
    }).join('')}</ul>
    <p class="td-foot">All three: +${Math.min(250, 50 * (streak + (done === list.length ? 0 : 1)))} XP streak bonus. Online matches count too.</p>
    ${rewards(lv)}`;
  el.querySelector('.td-pics')?.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-av]');
    if (b && Profile.setAvatar(b.dataset.av)) renderToday(el);
  });
}

/** The reward track: every profile picture, unlocked ones pickable, the rest showing their level. */
function rewards(lv) {
  const next = nextReward(lv), mine = Profile.avatar();
  return `<p class="td-head"><b>Profile pictures</b><span>${next ? `Next: ${esc(next.name)} at level ${next.level}` : 'All unlocked'}</span></p>
    <div class="td-pics">${AVATARS.map((a) => {
      const open = lv >= a.level;
      return `<button type="button" data-av="${a.id}" class="${a.id === mine ? 'on' : ''}${open ? '' : ' locked'}" ${open ? '' : 'disabled'}
        aria-label="${esc(a.name)}${open ? '' : `, unlocks at level ${a.level}`}" aria-pressed="${a.id === mine}">
        <img src="${avatarSrc(a.id)}" alt="" width="56" height="56" loading="lazy" decoding="async">${open ? '' : `<small>Lv ${a.level}</small>`}</button>`;
    }).join('')}</div>`;
}
