// What "Save for offline" fetches for each game: folders (ending in /) and files, under public/. The pages and their code are
// always saved. Measured by playing every mood, map, room and song at the top tier and noting what was asked for;
// tests/offline.cjs plays a saved game with the network cut.
const tex = (...names) => names.flatMap((n) => [`realm/tex/${n}_a.webp`, `realm/tex/${n}_n.webp`]), props = (...names) => names.map((n) => `realm/props/${n}.glb`);

export const NEEDS = {
  racer: ['realm/gt/', 'realm/ring/', 'realm/ringside/', ...tex('asphalt_track', 'asphalt_pit_lane', 'forrest_ground_01', 'sparse_grass', 'gravel_floor_02', 'leaves_forest_ground', 'concrete_wall_006', 'concrete_floor_02')],
  guard: [
    'realm/chars/warden.glb', 'realm/motion/', 'realm/arch/', 'realm/elder/', 'realm/garden/', 'realm/gloom/', 'realm/beacon/', 'realm/sky/dusk.hdr', 'guard/art/',
    ...['pulse', 'arc', 'frost', 'mortar', 'lance'].map((k) => `realm/icons/beacon-${k}.webp`), ...['day', 'evening', 'rain'].flatMap((m) => [`realm/ring/${m}_trees.json`, `realm/ring/${m}_trees.webp`, `realm/ring/${m}_trees_sun.webp`]),
    ...tex('lichen_rock', 'concrete_floor_02', 'rock_boulder_dry', 'curly_teddy_natural', 'green_metal_rust', 'metal_plate', 'concrete_moss', 'weathered_brown_planks', 'rough_linen', 'brown_leather', 'rusty_metal_02', 'leaves_forest_ground', 'forest_ground_04', 'leafy_grass', 'brown_mud_leaves_01', 'bark_brown_02'),
    ...props('rock_moss_set_01', 'rock_moss_set_02', 'fern_02', 'shrub_04', 'weed_plant_02', 'shrub_sorrel_01', 'grass_medium_02', 'dead_tree_trunk_02', 'pine_roots', 'island_tree_02', 'dry_branches_medium_01', 'namaqualand_stones_01'),
  ],
  fuse: [
    'fuse/music/', 'fuse/sfx/', 'realm/playset/', 'realm/rooms/', 'realm/toys/', 'realm/fx/blast.webp', ...['blip', 'ember', 'moss', 'pip'].flatMap((n) => [`realm/icons/fuse-${n}-win.webp`, `realm/icons/fuse-${n}-lose.webp`]),
    ...tex('weathered_brown_planks', 'wood_table_worn', 'large_floor_tiles_02', 'floor_tiles_06', 'poly_wool_herringbone', 'plywood', 'concrete_wall_008'),
    ...props('bench_vice_01', 'metal_toolbox', 'cross_pein_hammer', 'screwdrivers_02', 'adjustable_wrench', 'measuring_tape_01', 'spray_paint_bottles', 'small_oil_can_01', 'desk_lamp_arm_01', 'pliers', 'garden_gnome', 'watering_can_metal_01', 'planter_pot_clay', 'potted_plant_04', 'garden_gloves_01', 'football', 'baseball_01', 'wicker_basket_01', 'pot_enamel_01', 'brass_pan_01', 'jug_01', 'wooden_cutting_board', 'croissant', 'food_apple_01', 'lemon', 'wine_bottles_01', 'tea_set_01', 'boombox', 'book_encyclopedia_set_01', 'rubber_duck_toy', 'throw_pillows_01', 'gamepad', 'chess_set'),
  ],
  pulse: ['pulse/songs.json', 'pulse/songs/', 'pulse/charts/', 'pulse/art/', 'pulse/sfx/', 'realm/arena/', 'realm/club/', 'realm/show/', 'realm/fx/flame.webp', ...tex('concrete_floor_02')],
  paintball: [
    'paintball/', 'realm/motion/', 'realm/ring/evening_light.hdr', 'realm/ring/evening_sky.webp',
    'realm/ring/moods.json', 'realm/ring/evening_trees.json', 'realm/ring/evening_trees.webp',
    'realm/ring/evening_trees_sun.webp', 'realm/arch/slabs.glb', 'realm/arch/blocks.glb',
    ...tex('asphalt_02', 'asphalt_04', 'large_floor_tiles_02', 'concrete_floor_02', 'concrete_panels', 'concrete_wall_006', 'concrete_wall_008', 'concrete_moss', 'metal_plate', 'rusty_metal_02', 'rust_coarse_01', 'green_metal_rust', 'weathered_brown_planks', 'rough_linen', 'brown_leather', 'gravel_floor_02', 'rock_boulder_dry', 'brown_mud_leaves_01', 'curly_teddy_natural'),
    ...props('coastal_cliff_04', 'namaqualand_cliff_02', 'namaqualand_stones_01', 'rock_moss_set_01', 'weed_plant_02', 'shrub_04', 'fern_02', 'grass_medium_02', 'metal_toolbox', 'spray_paint_bottles'),
  ],
};
// A phone plays the earlier, lighter versions of the heavy games (src/shared/device.js), so it saves those.
const light = { racer: ['evening', 'rain'], guard: ['day', 'evening', 'rain'], fuse: ['workshop', 'patio', 'kitchen', 'lounge'] };
for (const g of ['racer', 'guard', 'fuse']) NEEDS[`${g}-phone`] = [`${g}/`, ...light[g].map((n) => `realm/light/${n}.hdr`)];

/** The files of one game, out of all there are. The hall comes along with whichever game is saved first. */
export const filesOf = (game, all) => all.filter((r) => ['realm/hall/', ...(NEEDS[game] || [`${game}/`])].some((n) => (n.endsWith('/') ? r.startsWith(n) : r === n)));
