// A game whose 3D can't start would otherwise sit on "Loading…" for ever, with its Back button
// hidden under the loader. Say what happened on the loader instead, with a way back.
export function showLoadError(text) {
  const loader = document.getElementById('loader');
  if (!loader || loader.classList.contains('failed')) return;
  loader.classList.add('failed');
  loader.querySelector('.bar')?.remove();
  let p = loader.querySelector('p');
  if (!p) { p = document.createElement('p'); loader.append(p); }
  p.textContent = text;
  const back = document.createElement('a');
  back.href = '../';
  back.className = 'g-btn primary';
  back.textContent = 'Back to the Arcade';
  loader.append(back);
}
