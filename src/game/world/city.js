// An outdoor map as a physical world: the street storey (streets, yards, building interiors) and the
// rooftop storey (the flat roofs of the enterable buildings, reached by their stairs). The layout and
// the map's own spots (spawns, Domination points, flags) come from a map description: KESSLER here,
// others in their own layout files.
import { STOREY, RADIUS } from '../constants.js';
import { CITY, CITY_LEVELS, TEAM_ZONES, buildCity } from '../layout/city.js';
import { stairColliders, toWorld, inHole } from '../layout/stairs.js';
import { makeGrid, rasterize, floodFrom, labelRooms } from '../layout/grid.js';
import { BaseWorld } from './base.js';
import { ST } from '../constants.js';

function stairEnclosure(st, base, top) {
  const r = (u0, u1, v0, v1) => {
    const a = toWorld(st, u0, v0);
    const b = toWorld(st, u1, v1);
    return { x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), z0: Math.min(a.z, b.z), z1: Math.max(a.z, b.z), y0: base, y1: top, kind: 'wall', color: '#8a8a8a', stairWall: true };
  };
  return [r(0, ST.len + 0.15, -0.15, 0), r(0, ST.len + 0.15, ST.wid, ST.wid + 0.15), r(ST.len, ST.len + 0.15, -0.15, ST.wid + 0.15)];
}

// Kessler District
export const KESSLER = {
  id: 'city',
  info: CITY,
  levels: CITY_LEVELS,
  build: buildCity,
  teamZones: TEAM_ZONES,
  overview: { pos: [64, 112, 98], target: [4, 0, 2] },
  spawn: [0, -5.6],
  // the west end of the avenue, the fountain in the square, the east end of the avenue
  dom: [
    { id: 'A', x: -46, z: 0, r: 5.5 },
    { id: 'B', x: 0, z: -19, r: 6.5 },
    { id: 'C', x: 46, z: 0, r: 5.5 },
  ],
  // Red's base at the west end of the avenue, Blue's at the east end
  flags: [
    [-53, 0.5],
    [53, -0.5],
  ],
  crates: ['street', 'plaza', 'yard', 'park'],
};

export class CityWorld extends BaseWorld {
  constructor(def = KESSLER) {
    super();
    const CITY = def.info;
    const CITY_LEVELS = def.levels;
    this.def = def;
    this.id = def.id;
    this.name = CITY.name;
    this.code = CITY.code;
    this.openSky = true; // fighters see between storeys (street <-> roofs)
    const city = def.build();
    this.city = city;
    this.init(makeGrid(CITY.hx, CITY.hz), city.stairs, CITY_LEVELS.length);
    this.roofRects = city.buildings.map((b) => ({ x0: b.x0, x1: b.x1, z0: b.z0, z1: b.z1 }));
    this.overview = def.overview;
    const g = this.grid;
    const standing = (base) => (b) => b.y0 < base + 1.8 && b.y1 > base + 0.1;

    // ---------------------------------------------------------------- street storey
    const solidBoxes = city.solids.map((s) => ({ x0: s.x0, x1: s.x1, z0: s.z0, z1: s.z1, y0: 0, y1: s.h, kind: 'facade', solid: true }));
    const wallBoxes = city.buildings.flatMap((b) => b.walls);
    const stairBoxes0 = [...city.stairs.flatMap((st) => stairEnclosure(st, 0, 3.0)), ...stairColliders(0, 1, city.stairs)];
    const furniture0 = city.buildings.flatMap((b) => b.furniture.map((it) => ({ ...it, kind: 'furn', building: b.id })));
    const props0 = city.props.filter((p) => (p.boxes[0]?.y0 ?? 0) < STOREY - 0.5);
    const propBoxes0 = props0.flatMap((p) => p.boxes.map((b) => ({ ...b, kind: 'furn', prop: p.model })));
    const rooms0 = [...city.zones, ...city.buildings.flatMap((b) => b.rooms)];
    const doors0 = city.buildings.flatMap((b) => b.doors);
    const extra0 = [...solidBoxes, ...stairBoxes0];
    const col0 = [...wallBoxes, ...furniture0, ...propBoxes0, ...extra0];
    const spawn = def.spawn;
    const blocked0 = rasterize(g, col0.filter(standing(0)), RADIUS);
    const s0 = this.#freeCell(blocked0, spawn);
    const reach0 = floodFrom(g, blocked0, [s0]);
    const labels0 = city.buildings.map((b) => {
      const d = b.doors.find((dd) => dd.outside);
      return { text: b.name, x: d.axis === 'x' ? d.p : d.c, y: 2.9, z: d.axis === 'x' ? d.c : d.p, room: -1 };
    });
    const f0 = {
      level: 0,
      base: 0,
      rooms: rooms0,
      doors: doors0,
      pieces: city.buildings.flatMap((b) => b.pieces),
      furniture: [...furniture0, ...propBoxes0],
      extra: extra0,
      labels: labels0,
      blocked: blocked0,
      reach: reach0,
      spawn,
      navSeeds: [[g.x(s0), g.z(s0)]],
      colliders: col0,
      props: props0,
    };

    // ---------------------------------------------------------------- rooftop storey
    const parapets = city.buildings.flatMap((b) => b.parapets);
    const bulkheads = city.stairs.flatMap((st) => stairEnclosure(st, STOREY, STOREY + 2.6));
    const stairBoxes1 = stairColliders(1, 1, city.stairs);
    const props1 = city.props.filter((p) => (p.boxes[0]?.y0 ?? 0) >= STOREY - 0.5);
    const propBoxes1 = props1.flatMap((p) => p.boxes.map((b) => ({ ...b, kind: 'furn', prop: p.model })));
    const col1 = [...parapets, ...bulkheads, ...stairBoxes1, ...propBoxes1];
    const blocked1 = rasterize(g, col1.filter(standing(STOREY)), RADIUS);
    for (let c = 0; c < g.n; c++) if (!blocked1[c] && !this.hasSlab(1, g.x(c), g.z(c))) blocked1[c] = 1;
    const exits = city.stairs.map((st) => {
      const p = toWorld(st, 0.8, 2.15);
      return [p.x, p.z];
    });
    const reach1 = floodFrom(g, blocked1, exits.map(([x, z]) => g.index(x, z)));
    const f1 = {
      level: 1,
      base: STOREY,
      rooms: city.buildings.map((b) => b.roofRoom),
      doors: [],
      pieces: [],
      furniture: propBoxes1,
      extra: [...parapets, ...bulkheads, ...stairBoxes1],
      labels: [],
      blocked: blocked1,
      reach: reach1,
      spawn: exits[0],
      navSeeds: exits,
      colliders: col1,
      props: props1,
    };

    this.floors = [f0, f1];
    for (const f of this.floors) {
      f.info = CITY_LEVELS[f.level];
      f.bounds = { hx: CITY.hx, hz: CITY.hz };
      f.stairs = city.stairs;
      f.lab = labelRooms(g, f.rooms);
      f.hash = this.hashBoxes(f.colliders);
      f.navBoxes = f.colliders.filter(standing(f.base));
      f.blocks = city.solids;
      f.unreachable = 0;
      f.log = [];
    }
    // every walkable cell of every roof and building must be connected
    f0.unreachable = this.#pockets(blocked0, reach0, (x, z) => true);
    f1.unreachable = this.#pockets(blocked1, reach1, (x, z) => true);
  }

  #freeCell(blocked, [x, z]) {
    const g = this.grid;
    const c = g.index(x, z);
    if (!blocked[c]) return c;
    for (let r = 1; r < 60; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      const m = c + dj * g.nx + di;
      if (m >= 0 && m < g.n && !blocked[m]) return m;
    }
    return c;
  }

  // free cells that the flood did not reach (small slivers under 4 cells are ignored)
  #pockets(blocked, reach) {
    const g = this.grid;
    let n = 0;
    for (let c = 0; c < g.n; c++) if (!blocked[c] && !reach[c]) n++;
    return n;
  }

  hasSlab(L, x, z) {
    if (L === 0) return true;
    if (L !== 1) return false;
    for (const r of this.roofRects) {
      if (x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1) return !this.inStairHole(1, x, z);
    }
    return false;
  }

  levelInfo(L) {
    return this.def.levels[L];
  }

  // free-for-all: anywhere, mostly on the street; teams: west half vs east half of the street
  spawnPoint(team, rnd = Math.random) {
    if (team == null) {
      const L = rnd() < 0.15 ? 1 : 0;
      return { level: L, ...this.randomFree(L, rnd) };
    }
    const zones = this.def.teamZones[team];
    const filter = (x, z) => zones.some((r) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1) && !this.roomAt(0, x, z)?.indoor;
    return { level: 0, ...this.randomFree(0, rnd, true, filter) };
  }

  // Domination: three points on the street
  domPoints() {
    return this.def.dom.map((p) => ({ ...p, level: 0, y: 0 }));
  }

  // Capture the flag: Red's base in the west, Blue's in the east
  flagSpots() {
    return this.def.flags.map(([x, z]) => ({ level: 0, y: 0, x, z, ...this.nearestFree(0, x, z) }));
  }

  crateSpots(L) {
    return L === 0 ? { count: 14, types: this.def.crates, spacing: 14 } : { count: 5, types: ['roof'], spacing: 8 };
  }

  indoorAt(L, x, z) {
    return L === 0 && !!this.roomAt(0, x, z)?.indoor;
  }
}

export { inHole };
