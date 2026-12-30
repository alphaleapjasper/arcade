// What a game tells its loading screen (src/loading/): files as they arrive, then the steps after them, then done or failed.
// It only ever moves forward. No DOM, and no three.js: the loading screen shows before any of that has downloaded.
export const loading = {
  k: 0,                 // 0..1
  state: 'loading',     // loading | done | failed
  text: '',             // what went wrong
  expect: 1,            // files the game usually asks for, so the first few don't read as nearly there
  share: 0.8,           // how much of the bar the files are
  listeners: new Set(),

  files(done, wanted) { this.to(this.share * Math.min(1, done / Math.max(wanted, this.expect))); },
  /** Building and warming up after the files: 0..1. */
  step(p) { this.to(this.share + (1 - this.share) * Math.min(1, p)); },
  to(k) { if (this.state === 'loading' && k > this.k) { this.k = k; this.tell(); } },
  done() { if (this.state === 'loading') { this.k = 1; this.state = 'done'; this.tell(); } },
  fail(text) { if (this.state === 'loading') { this.state = 'failed'; this.text = text; this.tell(); } },
  tell() { this.listeners.forEach((f) => f(this)); },
};
