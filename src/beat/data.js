// Each song's own light: four lane colours that can't be mistaken for one another, and the colour of its dusk.
export const LIGHT = {
  neon_drive: { lanes: ['#ff3df2', '#ffd23d', '#ff86d2', '#29e7ff'], dusk: '#ff3df2' }, starlight_run: { lanes: ['#ffd84d', '#ff7a3d', '#b98bff', '#ff5fa2'], dusk: '#ff5fa2' }, overdrive: { lanes: ['#ff3b3b', '#ffd23d', '#ff6fa8', '#ff9a2b'], dusk: '#ff3b3b' },
  bloom: { lanes: ['#7dffb2', '#8fdcff', '#ff9be6', '#b06bff'], dusk: '#b06bff' }, circuit_breaker: { lanes: ['#3d8bff', '#d6e4ff', '#8f6bff', '#3dffe0'], dusk: '#3d8bff' },
};
/** A song without an entry gets its two theme colours and the steps between. */
export const lightOf = (song) => LIGHT[song.id] || { lanes: [song.theme.a, song.theme.sun, '#ffffff', song.theme.b], dusk: song.theme.a };
