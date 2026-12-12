// Small localStorage wrapper. Everything a game saves lives under one key per game.
export function load(key, fallback) {
  try {
    const raw = localStorage.getItem('arcade.' + key);
    if (!raw) return structuredClone(fallback);
    return Object.assign(structuredClone(fallback), JSON.parse(raw));
  } catch {
    return structuredClone(fallback);
  }
}

export function save(key, value) {
  try { localStorage.setItem('arcade.' + key, JSON.stringify(value)); } catch { /* private mode: play without saving */ }
}
