// Share a score: draws a 1200x630 score card from the live game view, then uses the system share
// sheet with the image where the browser allows it; otherwise copies the text and link and saves
// the image. No server involved.

const W = 1200, H = 630;

/**
 * opts: game (title), big (main number/text), line (second line), text (share message),
 * accent [a, b] (CSS colours), canvas (the game's WebGL canvas), toast(msg)
 */
export async function shareScore(opts) {
  const url = new URL('.', location.href).href;
  let blob = null;
  try { blob = await drawCard(opts, url); } catch (err) { console.warn('score card:', err); }
  const text = `${opts.text} ${url}`;
  const file = blob && new File([blob], `${opts.game.toLowerCase().replace(/\W+/g, '-')}-score.png`, { type: 'image/png' });
  try {
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], text: opts.text, url, title: opts.game });
      return 'shared';
    }
    if (navigator.share && !file) {
      await navigator.share({ text: opts.text, url, title: opts.game });
      return 'shared';
    }
  } catch (err) {
    if (err && err.name === 'AbortError') return 'cancelled';
  }
  // Fallback: copy the message and link, and download the card.
  let copied = false;
  try { await navigator.clipboard.writeText(text); copied = true; } catch { /* no clipboard permission */ }
  if (blob) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  (opts.toast || note)(copied ? (blob ? 'Score card saved · link copied' : 'Link copied') : (blob ? 'Score card saved' : 'Sharing is not available here'));
  return 'fallback';
}

// Grab the game view right after it has been drawn (WebGL clears its buffer once shown).
function snapshot(canvas) {
  return new Promise((ok) => requestAnimationFrame(() => {
    try {
      const c = document.createElement('canvas');
      c.width = canvas.width; c.height = canvas.height;
      c.getContext('2d').drawImage(canvas, 0, 0);
      ok(c);
    } catch { ok(null); }
  }));
}

export async function drawCard(opts, url) {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const x = c.getContext('2d');
  const [a, b] = opts.accent || ['#29e7ff', '#ff3df2'];
  x.fillStyle = '#0a0420';
  x.fillRect(0, 0, W, H);
  const shot = opts.canvas ? await snapshot(opts.canvas) : null;
  if (shot && shot.width > 0) {
    const s = Math.max(W / shot.width, H / shot.height);
    const w = shot.width * s, h = shot.height * s;
    x.drawImage(shot, (W - w) / 2, (H - h) / 2, w, h);
  }
  const g = x.createLinearGradient(0, 0, W, 0);
  g.addColorStop(0, 'rgba(8, 3, 26, .92)'); g.addColorStop(0.55, 'rgba(8, 3, 26, .55)'); g.addColorStop(1, 'rgba(8, 3, 26, .1)');
  x.fillStyle = g;
  x.fillRect(0, 0, W, H);
  const bar = x.createLinearGradient(0, 0, W, 0);
  bar.addColorStop(0, a); bar.addColorStop(1, b);
  x.fillStyle = bar;
  x.fillRect(0, H - 10, W, 10);

  await document.fonts?.ready;
  const font = (wgt, size) => `${wgt} ${size}px Fredoka, ui-rounded, system-ui, sans-serif`;
  x.textBaseline = 'alphabetic';
  x.fillStyle = '#d9cfff';
  x.font = font(600, 34);
  x.fillText('ARCADE · FREE 3D GAMES', 70, 110);
  x.fillStyle = '#ffffff';
  x.font = font(700, 64);
  x.fillText(opts.game, 70, 190);
  x.font = font(700, 150);
  x.shadowColor = a; x.shadowBlur = 40;
  x.fillStyle = bar;
  x.fillText(opts.big, 64, 360);
  x.shadowBlur = 0;
  x.fillStyle = '#ffffff';
  x.font = font(600, 40);
  if (opts.line) x.fillText(opts.line, 70, 430);
  x.fillStyle = '#a99bd6';
  x.font = font(600, 30);
  x.fillText(url.replace(/^https?:\/\//, '').replace(/\/$/, ''), 70, 560);
  return new Promise((ok) => c.toBlob(ok, 'image/png'));
}

// A small message at the bottom of the screen, for pages without their own toast.
function note(msg) {
  const el = document.createElement('div');
  el.textContent = msg;
  el.setAttribute('role', 'status');
  el.style.cssText = 'position:fixed;left:50%;bottom:calc(24px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:9999;padding:10px 18px;'
    + 'border-radius:999px;background:#1a0f38ee;color:#fff;font:600 15px/1.2 Fredoka,system-ui,sans-serif;box-shadow:0 8px 30px #0008;white-space:nowrap;transition:opacity .4s';
  document.body.appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; }, 2400);
  setTimeout(() => el.remove(), 2900);
}
