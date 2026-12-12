// The tower map: every floor of Halden Tower, the roof, both fire stairs and the lift.
import { HX, HZ, STOREY } from '../constants.js';
import { LEVELS, ROOF_LEVEL, BUILDING, floorRooms } from '../layout/plan.js';
import { processFloor, pieceBox } from '../layout/process.js';
import { STAIRS, stairColliders } from '../layout/stairs.js';
import { makeGrid } from '../layout/grid.js';
import { BaseWorld, rayBox } from './base.js';

export { rayBox };
const TOWER_STAIRS = STAIRS.map((st) => ({ ...st, from: 0, to: ROOF_LEVEL }));

function facade(level) {
  const base = level * STOREY;
  const top = level === ROOF_LEVEL ? base + 6 : base + STOREY; // parapet stops jumps, not just walking
  const t = 0.4;
  return [
    { x0: -HX - t, x1: HX + t, z0: -HZ - t, z1: -HZ, y0: base, y1: top, kind: 'facade' },
    { x0: -HX - t, x1: HX + t, z0: HZ, z1: HZ + t, y0: base, y1: top, kind: 'facade' },
    { x0: -HX - t, x1: -HX, z0: -HZ, z1: HZ, y0: base, y1: top, kind: 'facade' },
    { x0: HX, x1: HX + t, z0: -HZ, z1: HZ, y0: base, y1: top, kind: 'facade' },
  ];
}

export function columnPositions() {
  const out = [];
  const seen = new Set();
  const add = (x, z) => {
    const k = `${x.toFixed(2)},${z.toFixed(2)}`;
    if (!seen.has(k)) {
      seen.add(k);
      out.push([x, z]);
    }
  };
  for (let i = 0; i <= 8; i++) {
    add(-HX + i * 8, -HZ);
    add(-HX + i * 8, HZ);
  }
  for (let k = 0; k <= 8; k++) {
    add(-HX, -HZ + k * 5.5);
    add(HX, -HZ + k * 5.5);
  }
  return out;
}

function columns(level) {
  const base = level * STOREY;
  const h = level === ROOF_LEVEL ? 1.1 : STOREY;
  return columnPositions().map(([x, z]) => ({ x0: x - 0.25, x1: x + 0.25, z0: z - 0.25, z1: z + 0.25, y0: base, y1: base + h, kind: 'column' }));
}

export class World extends BaseWorld {
  constructor() {
    super();
    this.id = 'tower';
    this.name = BUILDING.name;
    this.code = BUILDING.code;
    this.init(makeGrid(HX, HZ), TOWER_STAIRS, LEVELS.length);
    this.hasLift = true;
    this.overview = { pos: [78, 62, 92], target: [0, 13, 0] };
    this.floors = [];
    for (let L = 0; L < this.levels; L++) {
      const extra = [...facade(L), ...columns(L), ...stairColliders(L, ROOF_LEVEL, this.stairs)];
      const f = processFloor(L, floorRooms(L), extra);
      f.info = LEVELS[L];
      f.bounds = { hx: HX, hz: HZ };
      f.stairs = this.stairs;
      f.colliders = [...f.pieces.map((p) => pieceBox(p, f.base)), ...f.furniture.map((it) => ({ ...it, kind: 'furn' })), ...extra];
      f.hash = this.hashBoxes(f.colliders);
      f.doorList = f.doors;
      this.floors.push(f);
    }
  }

  hasSlab(L, x, z) {
    if (L === 0) return true;
    return x > -HX && x < HX && z > -HZ && z < HZ && !this.inStairHole(L, x, z);
  }

  liftNear(x, z) {
    return x > -2.1 && x < 2.1 && z > -3.4 && z < 1.6;
  }

  levelInfo(L) {
    return LEVELS[L];
  }

  // team matches: one team starts in the west wing, the other in the east wing, on any floor
  spawnPoint(team, rnd = Math.random) {
    const L = Math.floor(rnd() * this.levels);
    const filter = team == null ? null : team === 0 ? (x) => x < -10 : (x) => x > 10;
    return { level: L, ...this.randomFree(L, rnd, true, filter) };
  }

  // Domination: west wing low, core hall in the middle, east wing high
  domPoints() {
    return [
      { id: 'A', level: 1, x: -21, z: 4 },
      { id: 'B', level: 4, x: 0, z: -7 },
      { id: 'C', level: 7, x: 21, z: 4 },
    ].map((p) => ({ ...p, ...this.nearestFree(p.level, p.x, p.z), y: p.level * STOREY, r: 4.5 }));
  }

  // Capture the flag: Red's base in the west wing (floor 2), Blue's in the east wing (floor 8)
  flagSpots() {
    return [
      { level: 1, x: -26, z: 0 },
      { level: 7, x: 26, z: 0 },
    ].map((p) => ({ ...p, ...this.nearestFree(p.level, p.x, p.z), y: p.level * STOREY }));
  }

  crateSpots(L) {
    return { count: 6, types: ['corridor', 'lobby', 'roof'] };
  }
}
