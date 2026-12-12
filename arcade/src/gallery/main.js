// Gallery entry: everything that can show without 3D (hero, game cards, a still poster of the hall)
// paints at once; the live 3D hall (three.js, effects, the game previews) loads after.
import '../shared/base.css';
import './gallery.css';
import { GAMES } from './games.js';

const $ = (s) => document.querySelector(s);

$('#cards').innerHTML = GAMES.map((g) => `
  <article class="card" style="--a:${g.colors[0]};--b:${g.colors[1]}">
    <span class="kind">${g.kind}</span>
    <h3>${g.title}</h3>
    <p>${g.about}</p>
    <p class="controls">${g.controls}</p>
    <a class="play" href="${g.href}">Play ${g.title}</a>
  </article>`).join('');

// Start the hall once the first paint is on screen.
requestAnimationFrame(() => setTimeout(() => {
  import('./hall.js').catch((err) => {
    console.warn('3D hall unavailable:', err);
    document.body.classList.add('no-hall');
  });
}, 0));
