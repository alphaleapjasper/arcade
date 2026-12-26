// The entry list: number, driver and colour for each livery (tools/forge/livery.py paints them in this order).
export const TEAMS = [
  ['27', 'Rook', 'Arcade Works', '#e8551c'], ['7', 'Vega', 'Vega Racing', '#0f6f78'], ['88', 'Onyx', 'Onyx Motorsport', '#c39a45'], ['19', 'Sable', 'Sable & Co', '#2f7a57'], ['4', 'Lyra', 'Pulse Racing', '#a23bd6'], ['63', 'Ember', 'Team Fuse', '#ff7a2a'],
  ['11', 'Fern', 'Glowguard GT', '#d9b90f'], ['52', 'Prism', 'Charge Engineering', '#d6202f'], ['31', 'Nord', 'Nordvik', '#a9c9d8'], ['90', 'Hale', 'Halden Tyres', '#e0a800'], ['5', 'Marlow', 'Meridian', '#b5121e'], ['44', 'Sol', 'Solara', '#b4b8bd'],
].map(([n, driver, team, colour]) => ({ n, driver, team, colour }));
export const MOODS = [{ id: 'evening', name: 'Evening sun' }, { id: 'day', name: 'Midday' }, { id: 'rain', name: 'Rain' }];
/** 74.21 -> 1:14.21 */
export const clock = (t) => (t > 0 ? `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}` : '-:--.--');
