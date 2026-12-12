// Shared dimensions (metres). The building is centred on the origin.
export const STOREY = 3.6; // floor-to-floor
export const SLAB_T = 0.3; // slab thickness (top of slab = floor level)
export const CEIL_H = 3.0; // finished ceiling height
export const WALL_H = STOREY - SLAB_T; // walls run up to the underside of the next slab
export const WALL_T = 0.12;
export const EYE = 1.65;
export const RADIUS = 0.25; // player / character collision circle
export const STEP_UP = 0.45;
export const DOOR_W = 1.1;
export const DOOR_H = 2.2;

// Floor plate: 64 x 44 m (x in [-32, 32], z in [-22, 22]).
export const HX = 32;
export const HZ = 22;

export const GRID = 0.2; // reachability grid cell
export const NX = Math.round((2 * HX) / GRID);
export const NZ = Math.round((2 * HZ) / GRID);

// Switch-back fire stair, in stair-local coordinates (u along the flight, v across the lanes).
// u in [0, 1.6]: floor-level landing (open side at u = 0)
// u in [1.6, 4.0]: two flights of 8 risers — lane A climbs away from the landing, lane B climbs back
// u in [4.0, 5.4]: half-landing at +1.8 m
export const ST = {
  len: 5.4,
  wid: 2.8,
  land: 1.6,
  flightEnd: 4.0,
  laneA: [0, 1.3],
  sep: [1.3, 1.5],
  laneB: [1.5, 2.8],
  risers: 8,
  rise: STOREY / 16,
  tread: 0.3,
};

export const PALETTE = {
  bg: '#050505',
  slab: '#171717',
  column: '#525252',
  edge: '#e5e5e5',
  red: '#dc2626',
};

// Each room type has its own grey (walls + faint floor tint). Red is reserved for fire safety.
export const TYPES = {
  corridor: { color: '#8f8f8f', open: true },
  lobby: { color: '#a3a3a3', open: true },
  roof: { color: '#9a9a9a', open: true },
  living: { color: '#bdbdbd' },
  bedroom: { color: '#d4d4d4' },
  kitchen: { color: '#9e9e9e' },
  bath: { color: '#e5e5e5' },
  office: { color: '#b0b0b0' },
  meeting: { color: '#c7c7c7' },
  hotel: { color: '#cfcfcf' },
  retail: { color: '#a8a8a8' },
  cafe: { color: '#b8b8b8' },
  lounge: { color: '#c2c2c2' },
  server: { color: '#7d7d7d' },
  service: { color: '#737373' },
  lift: { color: '#8a8a8a' },
  street: { color: '#6b6b6b', open: true },
  plaza: { color: '#8a8a8a', open: true },
  park: { color: '#6f8f5f', open: true },
  yard: { color: '#7a7a7a', open: true },
  arcade: { color: '#a5a0c8' },
  warehouse: { color: '#9a9a9a' },
  garage: { color: '#a59a80' },
  stair: { color: '#dc2626', safety: true },
  firecontrol: { color: '#ef4444', safety: true },
};
