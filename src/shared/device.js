// Which games this device can run. Pulse is light enough for a phone; the other rebuilt games are marked `heavy` in
// src/gallery/games.js and want a laptop, a desktop or a tablet. ?device=phone|tablet|computer in the URL overrides it.

/**
 * A phone, not a tablet or a computer: a small screen driven by a finger. iPads call themselves Macs, and an iPhone
 * asked for the desktop site does too, so size and touch decide, not the name. A touch laptop has a mouse first.
 * @param {{ua?: string, coarse?: boolean, mobile?: boolean, width: number, height: number}} d screen size in CSS pixels
 */
export function phoneLike({ ua = '', coarse = false, mobile = false, width, height }) {
  if (/iPhone|iPod/.test(ua)) return true;
  return Math.min(width, height) < 600 && (coarse || mobile || /Android/.test(ua));
}

function look() {
  const forced = new URLSearchParams(location.search).get('device'); if (forced) return forced === 'phone';
  return phoneLike({ ua: navigator.userAgent, coarse: matchMedia('(pointer: coarse)').matches, mobile: navigator.userAgentData?.mobile === true, width: screen.width, height: screen.height });
}
export const phone = typeof window !== 'undefined' && look();

/** Can this device run the rebuilt game? */
export const runsHere = (game, onPhone = phone) => !(onPhone && game.heavy);
/** The page to open for a game on this device: the rebuilt one, on a phone the lighter earlier version, or null when there is none. */
export const pageFor = (game, onPhone = phone) => (runsHere(game, onPhone) ? game.href : game.online || null);

/** Shares a game's address, or copies it where there is no share sheet. Returns what to tell the player, or '' when the sheet said it all. */
export async function sendLink(game, root = '../') {
  const url = new URL(root + game.href, location.href).href;
  try { if (navigator.share) { await navigator.share({ title: game.title, url }); return ''; } await navigator.clipboard.writeText(url); return 'Link copied'; } catch (err) { return err.name === 'AbortError' ? '' : 'Couldn’t copy the link'; }
}
