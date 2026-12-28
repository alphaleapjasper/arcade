// Shared single-source arena specification for Chromafront ("The Foundry Yard").
// Zero DOM, zero Three.js imports: consumed identically by:
//   1. src/paintball/rules.js   (deterministic 60 Hz collisions, ballistics, capture points, AI nav)
//   2. src/paintball/world.js   (Three.js photorealistic meshes, lightmap UVs, puddles, shafts)
//   3. tools/gi-baker/export-scene.mjs + bake.cpp (offline C++ multi-bounce GI path tracer)
//
// Coordinate system: X = West(-38) to East(+38), Y = Up(0..12), Z = North(-27) to South(+27).
// Golden-hour afternoon sun shines from West-Southwest (-X, +Y, +Z) through the Turbine Hall's
// tall broken arched windows and the Loading Dock's broken skylights.

export const ARENA_BOUNDS = { minX: -38, maxX: 38, minY: 0, maxY: 13, minZ: -27, maxZ: 27 };

// Normalized direction TOWARD the golden-hour sun (low afternoon WSW).
export const SUN_DIR = (() => {
  const x = -0.84, y = 0.36, z = 0.405;
  const len = Math.hypot(x, y, z);
  return [x / len, y / len, z / len];
})();

export const LIGHTMAP_SIZE = 1024;
export const PROBE_GRID = {
  nx: 38, ny: 7, nz: 27,
  min: [-37, 0.7, -26],
  max: [37, 10.3, 26],
};

// Material diffuse albedos (linear-ish sRGB used by the C++ GI path tracer for realistic color bleed).
export const MAT_ALBEDO = {
  asphalt:       [0.14, 0.14, 0.15],
  concrete:      [0.44, 0.42, 0.39],
  concrete_dark: [0.24, 0.24, 0.23],
  plaster:       [0.62, 0.57, 0.49],
  brick:         [0.42, 0.21, 0.15],
  tile_teal:     [0.19, 0.46, 0.44],
  tile_ivory:    [0.64, 0.61, 0.54],
  metal_rust:    [0.34, 0.16, 0.10],
  metal_steel:   [0.24, 0.27, 0.30],
  container_org: [0.68, 0.24, 0.09],
  container_blu: [0.12, 0.30, 0.38],
  wood:          [0.42, 0.30, 0.18],
  sandbag:       [0.50, 0.44, 0.31],
  bunker_yel:    [0.66, 0.50, 0.12],
  graffiti_wall: [0.56, 0.50, 0.44],
};

/**
 * Helper to create an axis-aligned box solid.
 * min/max are [x, y, z]; lmFaces is bitmask or 'all' | 'top' | 'none' of faces receiving lightmap UVs.
 * Face order: 0:+X, 1:-X, 2:+Y, 3:-Y, 4:+Z, 5:-Z.
 */
function box(id, x0, y0, z0, x1, y1, z1, mat, opts = {}) {
  return {
    id,
    kind: 'box',
    min: [Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)],
    max: [Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)],
    mat,
    collide: opts.collide ?? true,
    bulletBlock: opts.bulletBlock ?? true,
    giBlock: opts.giBlock ?? true,
    lm: opts.lm ?? true,
    lmScale: opts.lmScale ?? 1,
    tag: opts.tag ?? '',
    faces: opts.faces ?? 0b111111, // which faces are visible & lightmapped
  };
}

/**
 * Sloped walkable ramp (always axis-aligned in X/Z, sloping linearly from lowY at start to highY at end).
 * axis: 'x' | 'z'; dir: +1 (rises toward +axis) | -1 (rises toward -axis).
 */
function ramp(id, x0, z0, x1, z1, lowY, highY, axis, dir, mat) {
  return {
    id,
    kind: 'ramp',
    min: [Math.min(x0, x1), lowY, Math.min(z0, z1)],
    max: [Math.max(x0, x1), highY, Math.max(z0, z1)],
    lowY,
    highY,
    axis,
    dir,
    mat,
    collide: true,
    bulletBlock: true,
    giBlock: true,
    lm: true,
  };
}

/** Build the full Foundry Yard layout deterministically. */
export function buildArena() {
  const solids = [];
  const add = (s) => solids.push(s);

  // =========================================================================
  // 1. GROUND SLABS (3 distinct architectural surfaces, zero overlap)
  // =========================================================================
  // West Wing — Ruined Turbine Hall glazed teal/ivory tile floor (x: -36..-12)
  add(box('floor_hall', -37.2, -0.5, -26.2, -12.0, 0.0, 26.2, 'tile_teal', { faces: 0b000100, lmScale: 1.25, tag: 'tile' }));
  // Central Courtyard — Weathered broken asphalt (x: -12..12)
  add(box('floor_yard', -12.0, -0.5, -26.2, 12.0, 0.0, 26.2, 'asphalt', { faces: 0b000100, lmScale: 1.0, tag: 'asphalt' }));
  // East Wing — Loading Dock concrete slab (x: 12..37.2)
  add(box('floor_dock', 12.0, -0.5, -26.2, 37.2, 0.0, 26.2, 'concrete', { faces: 0b000100, lmScale: 1.1, tag: 'concrete' }));

  // =========================================================================
  // 2. PERIMETER WALLS (North & South courtyard boundaries + Wing end walls)
  // =========================================================================
  // North perimeter wall (z = -26.5..-25.8)
  add(box('wall_n_west', -37.0, 0, -26.6, -12.0, 10.6, -25.8, 'concrete', { tag: 'interior' }));
  add(box('wall_n_mid',  -12.0, 0, -26.6,  12.0,  5.6, -25.8, 'brick',    { tag: 'exterior' }));
  add(box('wall_n_east',  12.0, 0, -26.6,  37.0,  9.2, -25.8, 'concrete_dark', { tag: 'interior' }));

  // South perimeter wall (z = 25.8..26.6)
  add(box('wall_s_west', -37.0, 0,  25.8, -12.0, 10.6,  26.6, 'concrete', { tag: 'interior' }));
  add(box('wall_s_mid',  -12.0, 0,  25.8,  12.0,  5.6,  26.6, 'brick',    { tag: 'exterior' }));
  add(box('wall_s_east',  12.0, 0,  25.8,  37.0,  9.2,  26.6, 'concrete_dark', { tag: 'interior' }));

  // =========================================================================
  // 3. WEST WING — RUINED TURBINE HALL (Afterlight Signature GI Showcase!)
  // =========================================================================
  // West exterior wall (x = -37.0..-36.0) with 5 tall arched broken windows!
  // Lower dado wall (y: 0..2.1) — sits in deep shadow beneath windows, lit by golden floor bounce!
  add(box('hall_w_dado', -37.0, 0, -25.8, -36.0, 2.1, 25.8, 'graffiti_wall', { lmScale: 1.4, tag: 'graffiti' }));
  // Upper lintel above windows (y: 8.8..10.8)
  add(box('hall_w_lintel', -37.0, 8.8, -25.8, -36.0, 10.8, 25.8, 'plaster', { lmScale: 1.1 }));
  // Piers between the 5 tall windows (window openings at z = [-20..-14], [-11..-5], [-3..3], [5..11], [14..20])
  const westPiers = [
    [-25.8, -20.2],
    [-14.2, -11.2],
    [ -5.2,  -3.2],
    [  3.2,   5.2],
    [ 11.2,  14.2],
    [ 20.2,  25.8],
  ];
  westPiers.forEach(([za, zb], i) => {
    add(box(`hall_w_pier_${i}`, -37.0, 2.1, za, -36.0, 8.8, zb, 'plaster', { lmScale: 1.25 }));
  });
  // Thin vertical window mullions (giBlock true, casts crisp window bar shadows on floor!)
  [-17.2, -8.2, 0.0, 8.2, 17.2].forEach((mz, i) => {
    add(box(`hall_mullion_v_${i}`, -36.65, 2.1, mz - 0.08, -36.35, 8.8, mz + 0.08, 'metal_rust', { lm: false }));
    add(box(`hall_mullion_h_${i}`, -36.65, 5.4, mz - 2.9, -36.35, 5.56, mz + 2.9, 'metal_rust', { lm: false }));
  });

  // Turbine Hall East Wall (facing courtyard at x = -12.8..-12.0) — 3 wide breached archways
  // Openings: North (-18..-11), Center (-4.5..4.5), South (11..18)
  const hallEastPiers = [
    [-25.8, -18.0],
    [-11.0,  -4.5],
    [  4.5,  11.0],
    [ 18.0,  25.8],
  ];
  hallEastPiers.forEach(([za, zb], i) => {
    add(box(`hall_e_pier_${i}`, -12.8, 0, za, -12.0, 10.6, zb, 'brick', { lmScale: 1.15 }));
  });
  // Upper fascia above the 3 east archways (y: 5.6..10.6)
  add(box('hall_e_beam_n', -12.8, 5.6, -18.0, -12.0, 10.6, -11.0, 'brick'));
  add(box('hall_e_beam_c', -12.8, 6.4,  -4.5, -12.0, 10.6,   4.5, 'brick'));
  add(box('hall_e_beam_s', -12.8, 5.6,  11.0, -12.0, 10.6,  18.0, 'brick'));

  // Turbine Hall Roof — partially collapsed concrete slabs & beams so golden light pours through holes!
  add(box('hall_roof_n', -37.0, 10.4, -26.2, -12.0, 11.0, -13.5, 'concrete_dark', { lmScale: 0.9 }));
  add(box('hall_roof_s', -37.0, 10.4,  13.5, -12.0, 11.0,  26.2, 'concrete_dark', { lmScale: 0.9 }));
  // Partial overhang on West and East edges with a dramatic jagged central skylight gap (-13.5..13.5, x:-31..-17 open!)
  add(box('hall_roof_w_strip', -37.0, 10.4, -13.5, -31.0, 11.0, 13.5, 'concrete_dark', { lmScale: 0.85 }));
  add(box('hall_roof_e_strip', -17.5, 10.4, -13.5, -12.0, 11.0, 13.5, 'concrete_dark', { lmScale: 0.85 }));
  // Cross rafters spanning the broken skylight (cast dramatic diagonal striped shadows!)
  [-9.0, -3.0, 3.0, 9.0].forEach((rz, i) => {
    add(box(`hall_rafter_${i}`, -31.0, 10.2, rz - 0.35, -17.5, 10.9, rz + 0.35, 'metal_rust', { lm: false }));
  });

  // Interior Concrete Columns inside Turbine Hall (2 rows, 4 columns)
  [-15, -5.5, 5.5, 15].forEach((cz, i) => {
    add(box(`hall_col_w_${i}`, -29.2, 0, cz - 0.55, -28.1, 10.4, cz + 0.55, 'concrete', { lmScale: 1.0 }));
    add(box(`hall_col_e_${i}`, -18.2, 0, cz - 0.55, -17.1, 10.4, cz + 0.55, 'concrete', { lmScale: 1.0 }));
  });

  // Elevated Steel Catwalk along East side of Turbine Hall (x: -17.2..-13.0, y: 3.4..3.7, z: -13..13)
  add(box('catwalk_deck', -17.0, 3.4, -13.0, -12.9, 3.7, 13.0, 'metal_steel', { lmScale: 1.0, tag: 'metal' }));
  // Catwalk waist-high cover parapet facing west (x = -17.0..-16.8) with firing gaps
  add(box('catwalk_rail_n', -17.0, 3.7, -12.8, -16.8, 4.75, -5.2, 'metal_rust', { lm: false }));
  add(box('catwalk_rail_c', -17.0, 3.7,  -3.4, -16.8, 4.75,  3.4, 'metal_rust', { lm: false }));
  add(box('catwalk_rail_s', -17.0, 3.7,   5.2, -16.8, 4.75, 12.8, 'metal_rust', { lm: false }));
  // Two walkable ramps up to the catwalk (North & South ends)
  add(ramp('catwalk_ramp_n', -16.8, -21.5, -13.4, -13.0, 0.0, 3.7, 'z', +1, 'metal_steel'));
  add(ramp('catwalk_ramp_s', -16.8,  13.0, -13.4,  21.5, 0.0, 3.7, 'z', -1, 'metal_steel'));

  // Turbine Hall Tactical Cover (around Flag A at x=-24, z=0)
  add(box('hall_turbine_base', -26.0, 0, -1.6, -21.8, 1.35, 1.6, 'tile_ivory', { lmScale: 1.25 }));
  add(box('hall_cov_nw', -33.2, 0, -10.5, -30.8, 1.45, -8.8, 'concrete', { lmScale: 1.0 }));
  add(box('hall_cov_sw', -33.2, 0,   8.8, -30.8, 1.45, 10.5, 'concrete', { lmScale: 1.0 }));
  add(box('hall_cov_nc', -25.0, 0, -13.5, -21.5, 1.55, -12.4, 'sandbag', { lmScale: 1.0 }));
  add(box('hall_cov_sc', -25.0, 0,  12.4, -21.5, 1.55,  13.5, 'sandbag', { lmScale: 1.0 }));
  add(box('hall_crate_w1', -32.4, 0, -2.5, -30.8, 1.6, -0.9, 'wood', { lmScale: 1.0 }));
  add(box('hall_crate_w2', -32.4, 0,  1.2, -30.8, 1.3,  2.8, 'wood', { lmScale: 1.0 }));

  // =========================================================================
  // 4. CENTRAL COURTYARD (Open Golden-Hour Arena + Puddles + Shipping Containers)
  // =========================================================================
  // Burnt-Orange Shipping Container (Northwest-center, x: -7.5..-4.5, z: -12.5..-5.0, open-ended hollow tunnel!)
  add(box('cont_org_w', -7.5, 0, -12.5, -7.25, 2.75, -5.0, 'container_org', { lmScale: 1.2, tag: 'metal' }));
  add(box('cont_org_e', -4.75, 0, -12.5, -4.5, 2.75, -5.0, 'container_org', { lmScale: 1.2, tag: 'metal' }));
  add(box('cont_org_t', -7.5, 2.55, -12.5, -4.5, 2.78, -5.0, 'container_org', { lmScale: 1.1, tag: 'metal' }));

  // Weathered Blue-Teal Shipping Container (Southeast-center, x: 4.5..7.5, z: 5.0..12.5, open tunnel!)
  add(box('cont_blu_w', 4.5, 0, 5.0, 4.75, 2.75, 12.5, 'container_blu', { lmScale: 1.2, tag: 'metal' }));
  add(box('cont_blu_e', 7.25, 0, 5.0, 7.5, 2.75, 12.5, 'container_blu', { lmScale: 1.2, tag: 'metal' }));
  add(box('cont_blu_t', 4.5, 2.55, 5.0, 7.5, 2.78, 12.5, 'container_blu', { lmScale: 1.1, tag: 'metal' }));

  // Central Flag B Cover Ring (x=0, z=0) — Concrete Jersey Barriers & Tactical Yellow Bunkers
  add(box('yard_bar_nw', -4.2, 0, -3.4, -1.6, 1.25, -2.7, 'concrete', { lmScale: 1.1 }));
  add(box('yard_bar_ne',  1.6, 0, -3.4,  4.2, 1.25, -2.7, 'concrete', { lmScale: 1.1 }));
  add(box('yard_bar_sw', -4.2, 0,  2.7, -1.6, 1.25,  3.4, 'concrete', { lmScale: 1.1 }));
  add(box('yard_bar_se',  1.6, 0,  2.7,  4.2, 1.25,  3.4, 'concrete', { lmScale: 1.1 }));
  add(box('yard_bunk_w', -8.8, 0, -1.6, -7.2, 1.9,  1.6, 'bunker_yel', { lmScale: 1.15 }));
  add(box('yard_bunk_e',  7.2, 0, -1.6,  8.8, 1.9,  1.6, 'bunker_yel', { lmScale: 1.15 }));

  // Courtyard North & South Mid-lane Cover (sandbags + stacked crates)
  add(box('yard_sand_n',  2.0, 0, -13.5,  6.5, 1.35, -12.4, 'sandbag', { lmScale: 1.0 }));
  add(box('yard_sand_s', -6.5, 0,  12.4, -2.0, 1.35,  13.5, 'sandbag', { lmScale: 1.0 }));
  add(box('yard_crate_n', -1.8, 0, -17.5,  1.8, 1.75, -15.8, 'wood', { lmScale: 1.0 }));
  add(box('yard_crate_s', -1.8, 0,  15.8,  1.8, 1.75,  17.5, 'wood', { lmScale: 1.0 }));

  // Spawn Protection Baffles (North Cobalt Spawn & South Amber Spawn)
  add(box('spawn_n_baffle', -5.5, 0, -21.8, 5.5, 2.4, -21.0, 'concrete', { lmScale: 1.0 }));
  add(box('spawn_s_baffle', -5.5, 0,  21.0, 5.5, 2.4,  21.8, 'concrete', { lmScale: 1.0 }));

  // =========================================================================
  // 5. EAST WING — LOADING DOCK & CORRUGATED WAREHOUSE (Flag C at x=24, z=0)
  // =========================================================================
  // East exterior wall (x = 36.0..37.0) with high clerestory windows
  add(box('dock_e_lower', 36.0, 0, -25.8, 37.0, 5.4, 25.8, 'concrete', { lmScale: 1.1 }));
  add(box('dock_e_upper', 36.0, 7.6, -25.8, 37.0, 9.2, 25.8, 'metal_steel', { lmScale: 0.9 }));
  [-20, -10, 0, 10, 20].forEach((pz, i) => {
    add(box(`dock_e_pier_${i}`, 36.0, 5.4, pz - 1.2, 37.0, 7.6, pz + 1.2, 'concrete_dark', { lm: false }));
  });

  // Loading Dock West Wall (x = 12.0..12.8) — 3 wide rolling-shutter dock bays
  const dockWestPiers = [
    [-25.8, -17.5],
    [-10.5,  -4.8],
    [  4.8,  10.5],
    [ 17.5,  25.8],
  ];
  dockWestPiers.forEach(([za, zb], i) => {
    add(box(`dock_w_pier_${i}`, 12.0, 0, za, 12.8, 9.2, zb, 'metal_steel', { lmScale: 1.05, tag: 'metal' }));
  });
  add(box('dock_w_header_n', 12.0, 4.8, -17.5, 12.8, 9.2, -10.5, 'metal_steel', { tag: 'metal' }));
  add(box('dock_w_header_c', 12.0, 5.2,  -4.8, 12.8, 9.2,   4.8, 'metal_steel', { tag: 'metal' }));
  add(box('dock_w_header_s', 12.0, 4.8,  10.5, 12.8, 9.2,  17.5, 'metal_steel', { tag: 'metal' }));

  // Loading Dock Roof with 3 skylight cutouts letting sun shafts drop into the dark warehouse
  add(box('dock_roof_n', 12.0, 8.8, -26.2, 37.0, 9.3, -14.5, 'metal_steel', { lmScale: 0.85 }));
  add(box('dock_roof_s', 12.0, 8.8,  14.5, 37.0, 9.3,  26.2, 'metal_steel', { lmScale: 0.85 }));
  add(box('dock_roof_w', 12.0, 8.8, -14.5, 19.0, 9.3,  14.5, 'metal_steel', { lmScale: 0.85 }));
  add(box('dock_roof_e', 28.5, 8.8, -14.5, 37.0, 9.3,  14.5, 'metal_steel', { lmScale: 0.85 }));
  add(box('dock_roof_m1', 19.0, 8.8, -6.5, 28.5, 9.3, -3.5, 'metal_steel', { lmScale: 0.85 }));
  add(box('dock_roof_m2', 19.0, 8.8,  3.5, 28.5, 9.3,  6.5, 'metal_steel', { lmScale: 0.85 }));

  // Raised Concrete Loading Platform along East side (x: 29.5..36.0, y: 0..1.25, z: -12..12)
  add(box('dock_plat', 29.5, 0, -12.0, 36.0, 1.25, 12.0, 'concrete', { lmScale: 1.15 }));
  add(ramp('dock_ramp_n', 29.8, -16.5, 35.5, -12.0, 0.0, 1.25, 'z', +1, 'concrete'));
  add(ramp('dock_ramp_s', 29.8,  12.0, 35.5,  16.5, 0.0, 1.25, 'z', -1, 'concrete'));

  // Loading Dock Interior Cover (crates, concrete pillars, tactical bunkers around Flag C at x=23.5, z=0)
  [-12, 12].forEach((pz, i) => {
    add(box(`dock_col_${i}`, 20.5, 0, pz - 0.5, 21.5, 8.8, pz + 0.5, 'metal_rust', { lmScale: 0.9 }));
  });
  add(box('dock_crate_c1', 21.5, 0, -4.6, 25.0, 1.75, -3.1, 'wood', { lmScale: 1.1 }));
  add(box('dock_crate_c2', 21.5, 0,  3.1, 25.0, 1.75,  4.6, 'wood', { lmScale: 1.1 }));
  add(box('dock_crate_n',  16.2, 0, -11.5, 18.4, 2.1, -9.2, 'wood', { lmScale: 1.0 }));
  add(box('dock_crate_s',  16.2, 0,   9.2, 18.4, 2.1, 11.5, 'wood', { lmScale: 1.0 }));
  add(box('dock_bunk_e',   30.0, 1.25, -2.5, 31.1, 2.55, 2.5, 'concrete', { lmScale: 1.0 }));
  add(box('dock_bunk_ne',  24.5, 0, -15.5, 27.5, 1.45, -14.2, 'sandbag', { lmScale: 1.0 }));
  add(box('dock_bunk_se',  24.5, 0,  14.2, 27.5, 1.45,  15.5, 'sandbag', { lmScale: 1.0 }));

  // =========================================================================
  // Cover in the scanned prop kit has the same transforms in the renderer, simulation and bake.
  const dressing = {
    oil_drum: [
      [-20.8,0,-1.8],[-20.2,0,-1.1],[-26.6,0,1.7],[-7.9,0,-4.3],[-4.1,0,-4.4],[7.9,0,4.3],
      [15.4,0,-8.5],[15.4,0,8.5],[26.2,0,-3.6],[26.2,0,3.6],[30.5,1.25,-3.2],[30.5,1.25,3.2],
      [-31,0,-11.5],[-31,0,11.5],[-25.8,0,-12.95],[-25.6,0,-13.7],[-30.4,0,11.8],
    ],
    culvert_pipes: [[-9.8,0,18.8],[9.8,0,-18.8]],
    pallet_stack: [[-10.8,0,-22.2],[10.6,0,22.2],[-34.7,0,-6.4],[-32.5,0,17.3]],
    cinderblock_wall: [[-28.8,0,-18.2],[21,0,-17.5],[-5.2,0,-21],[5.2,0,21]],
    turbine_gen: [[-23.9,1.35,0]],
  };
  const sizes = {
    oil_drum: [0.31,0.94,0.31], culvert_pipes: [1.32,2.12,1.44],
    pallet_stack: [0.73,1.23,0.63], cinderblock_wall: [1.26,1.33,0.19], turbine_gen: [1.91,2.7,1.34],
  };
  for (const [kind, placements] of Object.entries(dressing)) {
    const [w,h,d] = sizes[kind];
    placements.forEach(([x,y,z], i) => {
      const material = kind === 'pallet_stack' ? 'wood' : ['oil_drum','turbine_gen'].includes(kind) ? 'metal_rust' : 'concrete';
      add(box(kind+'_'+i, x-w,y,z-d, x+w,y+h,z+d,material,{lm:false, tag:'prop'}));
    });
  }

  // 6. PUDDLES (Real-time planar reflections in Courtyard & Turbine Hall!)
  // =========================================================================
  const puddles = [
    // Large gleaming puddle inside Turbine Hall reflecting the 5 tall arched windows!
    { id: 'puddle_hall_main', x: -24.5, z: -6.8, rx: 4.8, rz: 4.2, y: 0.016 },
    { id: 'puddle_hall_south', x: -25.2, z: 7.4, rx: 4.2, rz: 3.6, y: 0.016 },
    // Courtyard rainwater puddles reflecting shipping containers, brick arches & golden sky
    { id: 'puddle_yard_center', x: -1.4, z: -6.8, rx: 3.8, rz: 2.9, y: 0.016 },
    { id: 'puddle_yard_south', x: 1.2, z: 7.2, rx: 4.0, rz: 3.2, y: 0.016 },
    // Loading dock damp puddle beneath skylight
    { id: 'puddle_dock', x: 23.6, z: 0.2, rx: 3.4, rz: 2.8, y: 0.016 },
  ];

  // =========================================================================
  // 7. CONQUEST FLAGS, SPAWNS & TACTICAL NAV/COVER GRAPH
  // =========================================================================
  const flags = [
    { id: 'A', name: 'Turbine Hall', x: -24.0, y: 0, z: 0.0, radius: 5.2 },
    { id: 'B', name: 'Foundry Yard', x:   0.0, y: 0, z: 0.0, radius: 5.5 },
    { id: 'C', name: 'Loading Dock', x:  23.5, y: 0, z: 0.0, radius: 5.2 },
  ];

  // Team 0 = Cobalt (North, facing South), Team 1 = Ember (South, facing North)
  const spawns = {
    0: [
      { x: -20.2, y: 0, z: -12.2, yaw: 2.55 },
      { x: -8,  y: 0, z: -23.5, yaw: Math.PI },
      { x:  0,  y: 0, z: -23.8, yaw: Math.PI },
      { x:  8,  y: 0, z: -23.5, yaw: Math.PI },
      { x:  22, y: 0, z: -22.5, yaw: Math.PI },
      { x: -15, y: 0, z: -23.2, yaw: Math.PI },
    ],
    1: [
      { x: -26.8, y: 0, z:  14.8, yaw: -0.25 },
      { x: -8,  y: 0, z:  23.5, yaw: 0 },
      { x:  0,  y: 0, z:  23.8, yaw: 0 },
      { x:  6,  y: 0, z:  23.5, yaw: 0 },
      { x:  22, y: 0, z:  22.5, yaw: 0 },
      { x: -15, y: 0, z:  23.2, yaw: 0 },
    ],
  };

  // Tactical navigation & cover waypoints (connected automatically by LoS + walkable checks)
  const waypoints = [
    // North spawns & connectors
    { id: 0,  x: -24, y: 0, z: -22, flag: -1 },
    { id: 1,  x: -10, y: 0, z: -21, flag: -1 },
    { id: 2,  x:   0, y: 0, z: -23, flag: -1 },
    { id: 3,  x:  10, y: 0, z: -21, flag: -1 },
    { id: 4,  x:  23, y: 0, z: -22, flag: -1 },
    // Turbine Hall (West Wing)
    { id: 5,  x: -32, y: 0, z: -15, flag: 0, cover: true },
    { id: 6,  x: -24, y: 0, z: -15, flag: 0, cover: true },
    { id: 7,  x: -20, y: 0, z:  -9, flag: 0 },
    { id: 8,  x: -33, y: 0, z:  -5, flag: 0, cover: true },
    { id: 9,  x: -24, y: 0, z:  -4, flag: 0 }, // near Flag A
    { id: 10, x: -20, y: 0, z:   0, flag: 0 }, // Flag A east
    { id: 11, x: -28, y: 0, z:   0, flag: 0 }, // Flag A west
    { id: 12, x: -24, y: 0, z:   4, flag: 0 },
    { id: 13, x: -33, y: 0, z:   5, flag: 0, cover: true },
    { id: 14, x: -20, y: 0, z:   9, flag: 0 },
    { id: 15, x: -24, y: 0, z:  15, flag: 0, cover: true },
    { id: 16, x: -32, y: 0, z:  15, flag: 0, cover: true },
    // Catwalk elevated flank
    { id: 17, x: -15, y: 3.7, z: -10, flag: 0, cover: true },
    { id: 18, x: -15, y: 3.7, z:   0, flag: 0, cover: true },
    { id: 19, x: -15, y: 3.7, z:  10, flag: 0, cover: true },
    // Central Courtyard
    { id: 20, x:  -9, y: 0, z: -15, flag: 1 },
    { id: 21, x:   0, y: 0, z: -13, flag: 1, cover: true },
    { id: 22, x:   9, y: 0, z: -15, flag: 1 },
    { id: 23, x:  -6, y: 0, z:  -8.5, flag: 1, cover: true }, // inside orange container
    { id: 24, x:   1, y: 0, z:  -6, flag: 1, cover: true },
    { id: 25, x:  -9.5, y: 0, z: 0, flag: 1, cover: true },
    { id: 26, x:   0, y: 0, z:   0, flag: 1 }, // Flag B center
    { id: 27, x:   9.5, y: 0, z: 0, flag: 1, cover: true },
    { id: 28, x:  -1, y: 0, z:   6, flag: 1, cover: true },
    { id: 29, x:   6, y: 0, z:   8.5, flag: 1, cover: true }, // inside blue container
    { id: 30, x:  -9, y: 0, z:  15, flag: 1 },
    { id: 31, x:   0, y: 0, z:  13, flag: 1, cover: true },
    { id: 32, x:   9, y: 0, z:  15, flag: 1 },
    // Loading Dock (East Wing)
    { id: 33, x:  15, y: 0, z: -15, flag: 2 },
    { id: 34, x:  24, y: 0, z: -12, flag: 2, cover: true },
    { id: 35, x:  16, y: 0, z:  -6, flag: 2, cover: true },
    { id: 36, x:  16, y: 0, z:   0, flag: 2 },
    { id: 37, x:  23.5, y: 0, z: 0, flag: 2 }, // Flag C
    { id: 38, x:  16, y: 0, z:   6, flag: 2, cover: true },
    { id: 39, x:  24, y: 0, z:  12, flag: 2, cover: true },
    { id: 40, x:  15, y: 0, z:  15, flag: 2 },
    // Dock platform elevated flank
    { id: 41, x:  32.5, y: 1.25, z: -8, flag: 2, cover: true },
    { id: 42, x:  32.5, y: 1.25, z:  0, flag: 2, cover: true },
    { id: 43, x:  32.5, y: 1.25, z:  8, flag: 2, cover: true },
    // South spawns & connectors
    { id: 44, x: -24, y: 0, z:  22, flag: -1 },
    { id: 45, x: -10, y: 0, z:  21, flag: -1 },
    { id: 46, x:   0, y: 0, z:  23, flag: -1 },
    { id: 47, x:  10, y: 0, z:  21, flag: -1 },
    { id: 48, x:  23, y: 0, z:  22, flag: -1 },
    // Archway & dock door threshold connectors (prevents wall-clipping paths)
    { id: 49, x: -12.4, y: 0, z: -14.5, flag: -1 },
    { id: 50, x: -12.4, y: 0, z:   0.0, flag: -1 },
    { id: 51, x: -12.4, y: 0, z:  14.5, flag: -1 },
    { id: 52, x:  12.4, y: 0, z: -14.0, flag: -1 },
    { id: 53, x:  12.4, y: 0, z:   0.0, flag: -1 },
    { id: 54, x:  12.4, y: 0, z:  14.0, flag: -1 },
    { id: 55, x: -15.0, y: 0, z: -22.0, flag: -1 },
    { id: 56, x: -15.0, y: 0, z:  22.0, flag: -1 },
    { id: 57, x:  32.5, y: 0, z: -18.0, flag: -1 },
    { id: 58, x:  32.5, y: 0, z:  18.0, flag: -1 },
    // Clear approaches on either side of the container doorways.
    { id: 59, x: -6, y: 0, z: -14, flag: 1 },
    { id: 60, x: -6, y: 0, z: -3.7, flag: 1 },
    { id: 61, x:  6, y: 0, z:  14, flag: 1 },
    { id: 62, x:  6, y: 0, z:  3.7, flag: 1 },
  ];

  // =========================================================================
  // 8. DETERMINISTIC LIGHTMAP UV ATLAS PACKING (Shared by Baker & Renderer!)
  // =========================================================================
  // Extract every lightmapped face as a quad: { solidId, faceIdx, o, u, v, n, w, h, mat, lmRect }
  // Face indices: 0:+X, 1:-X, 2:+Y, 3:-Y, 4:+Z, 5:-Z.
  const quads = [];
  for (const s of solids) {
    if (!s.lm) continue;
    if (s.kind === 'box') {
      const [x0, y0, z0] = s.min, [x1, y1, z1] = s.max;
      const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
      const defs = [
        // 0: +X (right)  -> u along -Z, v along +Y
        { bit: 1 << 0, o: [x1, y0, z1], u: [0, 0, -dz], v: [0, dy, 0], n: [1, 0, 0], w: dz, h: dy },
        // 1: -X (left)   -> u along +Z, v along +Y
        { bit: 1 << 1, o: [x0, y0, z0], u: [0, 0, dz], v: [0, dy, 0], n: [-1, 0, 0], w: dz, h: dy },
        // 2: +Y (top)    -> u along +X, v along -Z
        { bit: 1 << 2, o: [x0, y1, z1], u: [dx, 0, 0], v: [0, 0, -dz], n: [0, 1, 0], w: dx, h: dz },
        // 3: -Y (bottom) -> u along +X, v along +Z
        { bit: 1 << 3, o: [x0, y0, z0], u: [dx, 0, 0], v: [0, 0, dz], n: [0, -1, 0], w: dx, h: dz },
        // 4: +Z (front)  -> u along +X, v along +Y
        { bit: 1 << 4, o: [x0, y0, z1], u: [dx, 0, 0], v: [0, dy, 0], n: [0, 0, 1], w: dx, h: dy },
        // 5: -Z (back)   -> u along -X, v along +Y
        { bit: 1 << 5, o: [x1, y0, z0], u: [-dx, 0, 0], v: [0, dy, 0], n: [0, 0, -1], w: dx, h: dy },
      ];
      for (let f = 0; f < 6; f++) {
        const d = defs[f];
        if (!(s.faces & d.bit)) continue;
        // Skip bottom faces sitting on the ground y <= 0.01 (never visible)
        if (f === 3 && y0 <= 0.01) continue;
        // Skip outer faces of outer perimeter walls (outside playable bounds)
        if (f === 1 && x0 <= -36.9) continue;
        if (f === 0 && x1 >= 36.9) continue;
        if (f === 5 && z0 <= -26.5) continue;
        if (f === 4 && z1 >= 26.5) continue;
        // Skip roof top faces (above 10m, unseen)
        if (f === 2 && y1 >= 9.2) continue;
        quads.push({
          solidId: s.id,
          faceIdx: f,
          o: d.o, u: d.u, v: d.v, n: d.n,
          w: d.w, h: d.h,
          mat: s.mat,
          lmScale: s.lmScale || 1,
        });
      }
    } else if (s.kind === 'ramp') {
      const [x0, , z0] = s.min, [x1, , z1] = s.max;
      const dx = x1 - x0, dz = z1 - z0, dy = s.highY - s.lowY;
      // Top sloped surface only
      let o, u, v, w, h;
      if (s.axis === 'z' && s.dir > 0) {
        o = [x0, s.lowY, z0]; u = [dx, 0, 0]; v = [0, dy, dz];
        w = dx; h = Math.hypot(dy, dz);
      } else if (s.axis === 'z' && s.dir < 0) {
        o = [x1, s.lowY, z1]; u = [-dx, 0, 0]; v = [0, dy, -dz];
        w = dx; h = Math.hypot(dy, dz);
      } else if (s.axis === 'x' && s.dir > 0) {
        o = [x0, s.lowY, z1]; u = [0, 0, -dz]; v = [dx, dy, 0];
        w = dz; h = Math.hypot(dy, dx);
      } else {
        o = [x1, s.lowY, z0]; u = [0, 0, dz]; v = [-dx, dy, 0];
        w = dz; h = Math.hypot(dy, dx);
      }
      // Wind the sloped surface toward the player and the sky.
      o = o.map((c, i) => c + u[i]);
      u = u.map(c => -c);
      // Normal = normalize(u x v)
      const nx = u[1] * v[2] - u[2] * v[1];
      const ny = u[2] * v[0] - u[0] * v[2];
      const nz = u[0] * v[1] - u[1] * v[0];
      const nl = Math.hypot(nx, ny, nz) || 1;
      quads.push({
        solidId: s.id,
        faceIdx: 2,
        o, u, v, n: [nx / nl, ny / nl, nz / nl],
        w, h, mat: s.mat, lmScale: 1,
      });
    }
  }

  // Deterministic shelf-pack all quads into LIGHTMAP_SIZE x LIGHTMAP_SIZE with 2px gutter padding.
  // Find maximum texels-per-meter scale via binary search so we maximize atlas utilization!
  const PAD = 2;
  const order = quads.map((q, idx) => ({ q, idx }));
  const tryPack = (tpm) => {
    const items = order.map(({ q, idx }) => {
      const pw = Math.max(4, Math.ceil(q.w * tpm * (q.lmScale || 1)));
      const ph = Math.max(4, Math.ceil(q.h * tpm * (q.lmScale || 1)));
      return { idx, pw, ph };
    });
    // Sort tallest first for tight shelf packing
    items.sort((a, b) => b.ph - a.ph || b.pw - a.pw || a.idx - b.idx);
    let x = PAD, y = PAD, rowH = 0;
    const rects = new Array(quads.length);
    for (const it of items) {
      if (it.pw + PAD * 2 > LIGHTMAP_SIZE) return null;
      if (x + it.pw + PAD > LIGHTMAP_SIZE) {
        x = PAD;
        y += rowH + PAD;
        rowH = 0;
      }
      if (y + it.ph + PAD > LIGHTMAP_SIZE) return null;
      rects[it.idx] = { x, y, w: it.pw, h: it.ph };
      x += it.pw + PAD;
      if (it.ph > rowH) rowH = it.ph;
    }
    return rects;
  };

  let lo = 1.0, hi = 24.0, best = null;
  for (let iter = 0; iter < 18; iter++) {
    const mid = (lo + hi) * 0.5;
    const res = tryPack(mid);
    if (res) { best = res; lo = mid; }
    else hi = mid;
  }
  const lmMap = new Map();
  for (let i = 0; i < quads.length; i++) {
    const r = best[i];
    quads[i].rect = r;
    // Inset UVs by 0.5 texel so bilinear filtering stays strictly inside each chart!
    quads[i].uv = {
      u0: (r.x + 0.5) / LIGHTMAP_SIZE,
      v0: (r.y + 0.5) / LIGHTMAP_SIZE,
      u1: (r.x + r.w - 0.5) / LIGHTMAP_SIZE,
      v1: (r.y + r.h - 0.5) / LIGHTMAP_SIZE,
    };
    lmMap.set(`${quads[i].solidId}:${quads[i].faceIdx}`, quads[i]);
  }

  return {
    bounds: ARENA_BOUNDS,
    sunDir: SUN_DIR,
    solids,
    dressing,
    quads,
    lmMap,
    texelsPerMeter: lo,
    puddles,
    flags,
    spawns,
    waypoints,
  };
}

/** Query the floor surface material under (x, z) for surface-aware footsteps & puddles. */
export function surfaceAt(arena, x, y, z) {
  if (y > 0 && x >= -16.8 && x <= -13.4 && Math.abs(z) >= 13 && Math.abs(z) <= 21.5) return 'metal';
  if (y > 2.5 && x >= -17.2 && x <= -12.8 && z >= -22 && z <= 22) return 'metal';
  if (y < 0.2) {
    for (const p of arena.puddles) {
      const dx = (x - p.x) / p.rx, dz = (z - p.z) / p.rz;
      if (dx * dx + dz * dz <= 0.92) return 'puddle';
    }
  }
  if (x < -12) return 'tile';
  if (x > 12) return 'concrete';
  return 'asphalt';
}
