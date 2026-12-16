// "Today": the player's level and XP, the day streak and today's three challenges (src/shared/daily.js),
// each linking to its game. Drawn in the phone lobby's Today sheet and on the desktop page.
import { Profile } from '../shared/profile.js';
import { GAMES } from './games.js';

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
      <span class="td-ring" style="--p:${(pr * 100).toFixed(1)}%"><b>${lv}</b></span>
      <span class="td-name"><b>${esc(Profile.name)}</b><small>Level ${lv} · ${Math.round(pr * 100)}% to level ${lv + 1}</small></span>
      <span class="td-streak${streak ? ' on' : ''}" title="Days in a row with all three challenges done">🔥 <b>${streak}</b></span>
    </div>
    <p class="td-head"><b>Today's challenges</b><span>${done}/${list.length} · new ones in ${untilMidnight()}</span></p>
    <ul class="td-list">${list.map((c) => {
      const g = GAMES.find((x) => x.id === c.game);
      const href = g ? g.href : '#games';
      const colors = g ? g.colors : ['#29e7ff', '#ff3df2'];
      return `<li class="${c.done ? 'done' : ''}" style="--a:${colors[0]};--b:${colors[1]}">
        <a href="${href}"><span class="td-txt">${c.done ? '✓ ' : ''}${esc(c.text)}</span>
        <span class="td-bar"><i style="width:${(100 * c.have / c.need).toFixed(1)}%"></i></span>
        <span class="td-n">${c.done ? '+50 XP' : `${c.have.toLocaleString()} / ${c.need.toLocaleString()}`}</span></a></li>`;
    }).join('')}</ul>
    <p class="td-foot">All three: +${Math.min(250, 50 * (streak + (done === list.length ? 0 : 1)))} XP streak bonus. Online matches count too.</p>`;
}
