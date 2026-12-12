// Kessler District: a city-block arena. A wide avenue, three cross streets, a market square, a car
// park, a container yard and a pocket park, ringed by tall buildings. Seven low-rise buildings can be
// entered; each has a stair to its roof, so the rooftops are a second storey of sniper nests.
//
// Everything here is plain data (boxes + descriptors) so the server and tests can use it too:
//   solids    - tall closed buildings (colliders that phase cannot pass)
//   buildings - enterable buildings: walls, doors, rooms, stair, furniture, roof props
//   props     - street furniture and vehicles, each with its collider boxes
import { STOREY, ST } from '../constants.js';
import { localRect, toWorld } from './stairs.js';

export const CITY = { name: 'KESSLER DISTRICT', code: 'KSD', hx: 62, hz: 46 };
export const CITY_LEVELS = [
  { name: 'Street', code: 'ST', programme: 'Streets, shops and the market square', kind: 'street' },
  { name: 'Rooftops', code: 'RF', programme: 'Flat roofs of the low-rise buildings', kind: 'roof' },
];

export const T = 0.25; // exterior wall thickness
const DOOR = 1.8; // shop doors are double doors
const PARAPET = 1.05;
const WALL_TOP = STOREY; // exterior walls run to the roof slab top
const IN_H = 3.0; // interior partitions up to the ceiling

const rect = (x0, z0, x1, z1) => ({ x0: Math.min(x0, x1), z0: Math.min(z0, z1), x1: Math.max(x0, x1), z1: Math.max(z0, z1) });

// ------------------------------------------------------------------ props
// Every prop: { model, x, z, rot, ...params, boxes: [collider boxes] }. rot is about +y (radians).
function footprint(x, z, len, wid, rot) {
  const c = Math.abs(Math.cos(rot));
  const s = Math.abs(Math.sin(rot));
  const hx = (len * c + wid * s) / 2;
  const hz = (len * s + wid * c) / 2;
  return { x0: x - hx, x1: x + hx, z0: z - hz, z1: z + hz };
}
const solidProp = (model, x, z, len, wid, h, rot = 0, extra = {}, y0 = 0) => ({ model, x, z, rot, len, wid, h, y0, ...extra, boxes: [{ ...footprint(x, z, len, wid, rot), y0, y1: y0 + h }] });

const P = {
  car: (x, z, rot, color = '#8b1e1e', kind = 'sedan') => solidProp('car', x, z, 4.4, 1.85, 1.45, rot, { color, kind }),
  van: (x, z, rot, color = '#e8e8e4') => solidProp('van', x, z, 5.2, 2.05, 2.25, rot, { color }),
  bus: (x, z, rot) => solidProp('bus', x, z, 11.5, 2.55, 3.1, rot, { color: '#d49a1c' }),
  barrier: (x, z, rot = 0) => solidProp('barrier', x, z, 3.0, 0.62, 0.85, rot),
  container: (x, z, rot, color, len = 6.06, y0 = 0) => solidProp('container', x, z, len, 2.44, 2.59, rot, { color }, y0),
  dumpster: (x, z, rot = 0, color = '#2f5d3a') => solidProp('dumpster', x, z, 1.9, 1.15, 1.3, rot, { color }),
  stall: (x, z, rot, color) => ({ ...solidProp('stall', x, z, 3.0, 1.0, 1.05, rot, { color }), canopy: true }),
  planter: (x, z, size = 1.4, tree = true) => solidProp('planter', x, z, size, size, 0.6, 0, { tree }),
  tree: (x, z) => ({ model: 'tree', x, z, rot: 0, boxes: [{ x0: x - 0.22, x1: x + 0.22, z0: z - 0.22, z1: z + 0.22, y0: 0, y1: 4 }] }),
  bench: (x, z, rot = 0) => solidProp('bench', x, z, 1.8, 0.6, 0.48, rot),
  lamp: (x, z, rot = 0) => ({ model: 'lamp', x, z, rot, boxes: [{ x0: x - 0.12, x1: x + 0.12, z0: z - 0.12, z1: z + 0.12, y0: 0, y1: 5.5 }] }),
  bollard: (x, z) => ({ model: 'bollard', x, z, rot: 0, boxes: [{ x0: x - 0.12, x1: x + 0.12, z0: z - 0.12, z1: z + 0.12, y0: 0, y1: 0.9 }] }),
  sandbags: (x, z, rot = 0, len = 2.4) => solidProp('sandbags', x, z, len, 0.7, 1.05, rot),
  crates: (x, z, rot = 0, h = 1.1) => solidProp('crates', x, z, 1.2, 1.2, h, rot),
  pallets: (x, z, rot = 0) => solidProp('pallets', x, z, 1.2, 1.0, 0.75, rot),
  hedge: (x0, z0, x1, z1) => ({ model: 'hedge', x: (x0 + x1) / 2, z: (z0 + z1) / 2, rot: 0, rect: rect(x0, z0, x1, z1), boxes: [{ ...rect(x0, z0, x1, z1), y0: 0, y1: 1.0 }] }),
  fountain: (x, z) => ({ model: 'fountain', x, z, rot: 0, r: 3.2, boxes: [{ x0: x - 3.2, x1: x + 3.2, z0: z - 3.2, z1: z + 3.2, y0: 0, y1: 0.75 }, { x0: x - 0.6, x1: x + 0.6, z0: z - 0.6, z1: z + 0.6, y0: 0, y1: 2.6 }] }),
  shelter: (x, z, rot = 0) => {
    const back = footprint(x - Math.sin(rot) * 0.6, z - Math.cos(rot) * 0.6, 4, 0.12, rot);
    return { model: 'shelter', x, z, rot, boxes: [{ ...back, y0: 0, y1: 2.5 }] };
  },
  kiosk: (x, z, rot = 0, color = '#1f4e79') => solidProp('kiosk', x, z, 2.4, 1.8, 2.5, rot, { color }),
  booth: (x, z, rot = 0) => solidProp('booth', x, z, 1.0, 1.0, 2.3, rot),
  hydrant: (x, z) => ({ model: 'hydrant', x, z, rot: 0, boxes: [{ x0: x - 0.18, x1: x + 0.18, z0: z - 0.18, z1: z + 0.18, y0: 0, y1: 0.8 }] }),
  light: (x, z, rot = 0) => ({ model: 'trafficlight', x, z, rot, boxes: [{ x0: x - 0.12, x1: x + 0.12, z0: z - 0.12, z1: z + 0.12, y0: 0, y1: 4 }] }),
  cones: (x, z) => ({ model: 'cone', x, z, rot: 0, boxes: [] }),
  // roof props (y0 = roof level)
  ac: (x, z, rot = 0) => solidProp('ac', x, z, 2.0, 1.3, 1.5, rot, {}, STOREY),
  tank: (x, z) => solidProp('tank', x, z, 2.4, 2.4, 2.6, 0, {}, STOREY),
  skylight: (x, z, len = 3, wid = 2) => solidProp('skylight', x, z, len, wid, 0.6, 0, {}, STOREY),
};

// ------------------------------------------------------------------ enterable buildings
// side: n = -z edge, s = +z edge, w = -x edge, e = +x edge; door p = position along the edge
function exteriorWalls(b) {
  const { x0, z0, x1, z1 } = b;
  const out = { walls: [], doors: [], pieces: [] };
  const sides = {
    n: { axis: 'x', c: z0 + T / 2, a: x0, b: x1, box: (a, bb) => ({ x0: a, x1: bb, z0, z1: z0 + T }) },
    s: { axis: 'x', c: z1 - T / 2, a: x0, b: x1, box: (a, bb) => ({ x0: a, x1: bb, z0: z1 - T, z1 }) },
    w: { axis: 'z', c: x0 + T / 2, a: z0, b: z1, box: (a, bb) => ({ x0, x1: x0 + T, z0: a, z1: bb }) },
    e: { axis: 'z', c: x1 - T / 2, a: z0, b: z1, box: (a, bb) => ({ x0: x1 - T, x1, z0: a, z1: bb }) },
  };
  for (const [side, s] of Object.entries(sides)) {
    const gaps = b.doors.filter((d) => d.side === side).map((d) => d.p).sort((p, q) => p - q);
    let a = s.a;
    for (const p of gaps) {
      out.walls.push({ ...s.box(a, p - DOOR / 2), side });
      out.pieces.push({ axis: s.axis, c: s.c, a, b: p - DOOR / 2, color: b.color, ext: true });
      out.doors.push({ axis: s.axis, c: s.c, p, w: DOOR, building: b.id, outside: true, side });
      a = p + DOOR / 2;
    }
    out.walls.push({ ...s.box(a, s.b), side });
    out.pieces.push({ axis: s.axis, c: s.c, a, b: s.b, color: b.color, ext: true });
  }
  return out;
}

// interior partition: axis 'x' runs along x at z = c, from a to b, with door gaps (1.1 m)
function partition(pt, color) {
  const w = 1.1;
  const h = 0.06;
  const walls = [];
  const pieces = [];
  const doors = [];
  let a = pt.a;
  for (const p of [...(pt.doors || [])].sort((x, y) => x - y)) {
    if (p - w / 2 > a) {
      walls.push(pt.axis === 'x' ? { x0: a, x1: p - w / 2, z0: pt.c - h, z1: pt.c + h } : { x0: pt.c - h, x1: pt.c + h, z0: a, z1: p - w / 2 });
      pieces.push({ axis: pt.axis, c: pt.c, a, b: p - w / 2, color });
    }
    doors.push({ axis: pt.axis, c: pt.c, p, w });
    a = p + w / 2;
  }
  if (pt.b > a) {
    walls.push(pt.axis === 'x' ? { x0: a, x1: pt.b, z0: pt.c - h, z1: pt.c + h } : { x0: pt.c - h, x1: pt.c + h, z0: a, z1: pt.b });
    pieces.push({ axis: pt.axis, c: pt.c, a, b: pt.b, color });
  }
  return { walls, pieces, doors };
}

// A stair tucked into a corner of the building, 0.15 m off both walls (its enclosure fills the gap).
// along: the axis the flights run along; u points into the corner, the landing opens away from it.
function cornerStair(b, corner, along, id) {
  const X0 = b.x0 + T + 0.15;
  const X1 = b.x1 - T - 0.15;
  const Z0 = b.z0 + T + 0.15;
  const Z1 = b.z1 - T - 0.15;
  const east = corner.includes('e');
  const south = corner.includes('s');
  let st;
  if (along === 'x') {
    const ux = east ? 1 : -1;
    const vz = south ? -1 : 1;
    st = { ox: east ? X1 - ST.len : X0 + ST.len, oz: south ? Z1 : Z0, ux, uz: 0, vx: 0, vz };
  } else {
    const uz = south ? 1 : -1;
    const vx = east ? -1 : 1;
    st = { ox: east ? X1 : X0, oz: south ? Z1 - ST.len : Z0 + ST.len, ux: 0, uz, vx, vz: 0 };
  }
  return { id, roomId: `${id}-stair`, ...st, from: 0, to: 1, building: id };
}

// the enclosure around a stair (both storeys: stairwell below, bulkhead above)
function stairWalls(st, base, top) {
  const r = (u0, u1, v0, v1) => ({ ...localRect(st, u0, u1, v0, v1), y0: base, y1: top, kind: 'wall', color: '#8a8a8a', stairWall: true });
  return [r(0, ST.len + 0.15, -0.15, 0), r(0, ST.len + 0.15, ST.wid, ST.wid + 0.15), r(ST.len, ST.len + 0.15, -0.15, ST.wid + 0.15)];
}

const item = (name, x0, z0, x1, z1, h, fx = 0, fz = 1, type = 'retail') => ({ name, ...rect(x0, z0, x1, z1), y0: 0, y1: h, h, fx, fz, type });

function makeBuilding(def) {
  const b = { color: '#a8a8a8', partitions: [], furniture: [], roofProps: [], rooms: [], ...def };
  Object.assign(b, rect(def.x0, def.z0, def.x1, def.z1));
  const ext = exteriorWalls(b);
  b.walls = ext.walls.map((w) => ({ ...w, y0: 0, y1: WALL_TOP, kind: 'wall', color: b.color, ext: true }));
  b.pieces = ext.pieces;
  b.doors = ext.doors;
  for (const pt of b.partitions) {
    const p = partition(pt, '#cfcfcf');
    b.walls.push(...p.walls.map((w) => ({ ...w, y0: 0, y1: IN_H, kind: 'wall', color: '#cfcfcf' })));
    b.pieces.push(...p.pieces);
    b.doors.push(...p.doors);
  }
  b.stair = cornerStair(b, def.stairCorner, def.stairAlong, def.id);
  b.parapets = [
    { x0: b.x0, x1: b.x1, z0: b.z0, z1: b.z0 + T },
    { x0: b.x0, x1: b.x1, z0: b.z1 - T, z1: b.z1 },
    { x0: b.x0, x1: b.x0 + T, z0: b.z0 + T, z1: b.z1 - T },
    { x0: b.x1 - T, x1: b.x1, z0: b.z0 + T, z1: b.z1 - T },
  ].map((r) => ({ ...r, y0: STOREY, y1: STOREY + PARAPET, kind: 'wall', color: b.color, parapet: true }));
  b.rooms.unshift({ id: `${b.id}-in`, name: b.name, type: b.type, ...rect(b.x0 + T, b.z0 + T, b.x1 - T, b.z1 - T), indoor: true, building: b.id });
  b.rooms.forEach((r) => {
    r.indoor = true;
    r.building = b.id;
  });
  b.rooms.push({ id: `${b.id}-stair`, name: 'Stair', type: 'stair', ...localRect(b.stair, 0, ST.len, 0, ST.wid), indoor: true, building: b.id });
  b.roofRoom = { id: `${b.id}-roof`, name: `${b.name} roof`, type: 'roof', ...rect(b.x0, b.z0, b.x1, b.z1), building: b.id };
  return b;
}

// ------------------------------------------------------------------ the district
export function buildCity() {
  const solids = [];
  const S = (name, x0, z0, x1, z1, h, style = 0) => solids.push({ name, ...rect(x0, z0, x1, z1), h, style });
  const props = [];
  const add = (...ps) => props.push(...ps);
  const buildings = [];
  const B = (def) => buildings.push(makeBuilding(def));

  // ---- closed buildings (the walls of the arena)
  S('Dunmore Apartments', -62, -46, -44, -28, 27, 1);
  S('Kessler Savings Bank', 18, -46, 28, -32, 21, 2);
  S('Grand Meridian Hotel', 46, -46, 62, -36, 38, 0);
  S('Archive Building', -62, 32, -42, 46, 24, 2);
  S('Vantage Offices', 44, 10, 62, 30, 46, 0);
  S('Corner Block', 38, -46, 46, -40, 14, 1);
  S('Halvard House', -28, -46, -26, -31, 18, 1); // thin wing closing the square's corner

  // ---- enterable buildings
  B({
    id: 'cafe', name: 'Corner Café', type: 'cafe', color: '#9b5a43', wall: 'brick_red', floor: 'wood_dark',
    x0: -60, z0: -24, x1: -40, z1: -9,
    doors: [{ side: 's', p: -52 }, { side: 'e', p: -14 }, { side: 'n', p: -45 }],
    partitions: [{ axis: 'z', c: -53.5, a: -23.75, b: -18, doors: [-20.2] }],
    rooms: [{ id: 'cafe-k', name: 'Kitchen', type: 'kitchen', ...rect(-59.75, -23.75, -53.5, -18) }],
    stairCorner: 'nw', stairAlong: 'z',
    sign: { text: 'CORNER CAFÉ', side: 's', bg: '#2b1a12', fg: '#f6d7a7' },
    furniture: [
      item('Counter', -52.5, -23.6, -47.5, -22.9, 1.0, 0, 1, 'cafe'),
      item('Table', -50, -16.5, -49.2, -15.7, 0.75), item('Table', -46.5, -16.5, -45.7, -15.7, 0.75), item('Table', -43, -16.5, -42.2, -15.7, 0.75),
      item('Table', -50, -12.5, -49.2, -11.7, 0.75), item('Table', -46.5, -12.5, -45.7, -11.7, 0.75), item('Table', -43, -20, -42.2, -19.2, 0.75),
      item('Counter', -56.3, -23.6, -54.4, -22.9, 0.9, 0, 1, 'kitchen'), item('Fridge', -54.3, -23.6, -53.6, -22.9, 1.9, 0, 1, 'kitchen'),
    ],
    roofProps: [P.ac(-46, -20), P.ac(-49, -12.5, Math.PI / 2), P.skylight(-50, -17)],
  });
  B({
    id: 'arcade', name: 'Neon Arcade', type: 'arcade', color: '#4a4f66', wall: 'plaster_dark', floor: 'carpet_blue',
    x0: -26, z0: -45, x1: -4, z1: -31,
    doors: [{ side: 's', p: -20 }, { side: 's', p: -10 }, { side: 'e', p: -40 }],
    partitions: [{ axis: 'x', c: -40.5, a: -25.75, b: -17, doors: [-21] }],
    rooms: [{ id: 'arcade-back', name: 'Back office', type: 'office', ...rect(-25.75, -44.75, -17, -40.5) }],
    stairCorner: 'ne', stairAlong: 'x',
    sign: { text: 'NEON ARCADE', side: 's', bg: '#120a24', fg: '#f472b6', glow: true },
    furniture: [
      ...[-23, -20.5, -18, -15.5, -13, -10.5, -8].flatMap((x) => [item('Rack', x - 0.4, -38.6, x + 0.4, -37.8, 1.9, 0, 1, 'arcade'), item('Rack', x - 0.4, -34.4, x + 0.4, -33.6, 1.9, 0, -1, 'arcade')]),
      item('Desk', -24, -44.4, -22.4, -43.6, 0.75, 0, 1, 'office'), item('Cabinet', -19.5, -44.5, -18.5, -44, 1.2, 0, 1, 'office'),
      item('Counter', -15.5, -44.6, -12.5, -43.9, 1.0, 0, 1, 'retail'),
    ],
    roofProps: [P.ac(-22, -36), P.ac(-17, -36), P.tank(-9, -36), P.skylight(-15, -41, 4, 2)],
  });
  B({
    id: 'pharmacy', name: 'Halden Pharmacy', type: 'retail', color: '#8f9aa3', wall: 'plaster_light', floor: 'tiles_white',
    x0: 4, z0: -44, x1: 15, z1: -32,
    doors: [{ side: 's', p: 9.5 }, { side: 'w', p: -36 }],
    stairCorner: 'ne', stairAlong: 'z',
    sign: { text: 'PHARMACY', side: 's', bg: '#0c3b2e', fg: '#7ee8a5', glow: true },
    furniture: [
      item('Shelving', 5, -38.5, 7.6, -38, 1.6, 0, 1), item('Shelving', 5, -35.5, 7.6, -35, 1.6, 0, -1),
      item('Shelving', 9, -38.5, 11.2, -38, 1.6, 0, 1), item('Counter', 4.6, -43.5, 9, -42.8, 1.0, 0, 1),
    ],
    roofProps: [P.ac(7, -40), P.skylight(8, -35)],
  });
  B({
    id: 'police', name: 'Precinct 9', type: 'office', color: '#6f7780', wall: 'concrete', floor: 'tiles_grey',
    x0: -60, z0: 10, x1: -40, z1: 28,
    doors: [{ side: 'n', p: -50 }, { side: 'e', p: 24 }],
    partitions: [
      { axis: 'x', c: 17, a: -59.75, b: -40.25, doors: [-55, -44] },
      { axis: 'z', c: -50, a: 17, b: 27.75, doors: [22.5] },
    ],
    rooms: [
      { id: 'police-front', name: 'Front desk', type: 'lobby', ...rect(-59.75, 10.25, -40.25, 17) },
      { id: 'police-off', name: 'Squad room', type: 'office', ...rect(-50, 17, -40.25, 27.75) },
      { id: 'police-cells', name: 'Holding cells', type: 'service', ...rect(-59.75, 17, -50, 27.75) },
    ],
    stairCorner: 'sw', stairAlong: 'x',
    sign: { text: 'POLICE', side: 'n', bg: '#0b1f3a', fg: '#dbeafe', glow: true },
    furniture: [
      item('Reception desk', -53, 13, -47, 14, 1.1, 0, -1, 'lobby'),
      item('Bench', -59.5, 11, -59, 13, 0.45, 1, 0, 'lobby'), item('Bench', -41, 11, -40.5, 13, 0.45, -1, 0, 'lobby'),
      item('Desk', -48, 19.5, -46.4, 20.3, 0.75, 0, 1, 'office'), item('Desk', -44, 19.5, -42.4, 20.3, 0.75, 0, 1, 'office'),
      item('Desk', -48, 24, -46.4, 24.8, 0.75, 0, -1, 'office'), item('Cabinet', -43, 27.2, -41, 27.7, 1.2, 0, -1, 'office'),
      item('Shelving', -53.5, 17.4, -50.6, 17.9, 1.8, 0, 1, 'service'),
    ],
    roofProps: [P.ac(-45, 14), P.ac(-45, 18), P.tank(-55, 13)],
  });
  B({
    id: 'diner', name: 'Starlite Diner', type: 'cafe', color: '#b9b3a8', wall: 'plaster_light', floor: 'tiles_grey',
    x0: -27, z0: 27, x1: -7, z1: 44,
    doors: [{ side: 'n', p: -19 }, { side: 'e', p: 36 }, { side: 'w', p: 31 }],
    partitions: [{ axis: 'x', c: 38, a: -26.75, b: -14, doors: [-20] }],
    rooms: [{ id: 'diner-k', name: 'Kitchen', type: 'kitchen', ...rect(-26.75, 38, -14, 43.75) }],
    stairCorner: 'se', stairAlong: 'x',
    sign: { text: 'STARLITE DINER', side: 'n', bg: '#5b0f14', fg: '#fde68a', glow: true },
    furniture: [
      item('Counter', -22, 34.6, -14.5, 35.3, 1.05, 0, -1, 'cafe'),
      ...[-25, -21, -17, -13, -9].map((x) => item('Dining table', x - 0.8, 28.6, x + 0.8, 29.5, 0.75, 0, 1, 'cafe')),
      item('Counter', -26.5, 43, -20, 43.6, 0.9, 0, -1, 'kitchen'), item('Fridge', -16, 43, -15.3, 43.6, 1.9, 0, -1, 'kitchen'),
    ],
    roofProps: [P.ac(-20, 31), P.ac(-12, 31, Math.PI / 2), P.skylight(-20, 41)],
  });
  B({
    id: 'warehouse', name: 'Dockside Warehouse', type: 'warehouse', color: '#7d8590', wall: 'corrugated_grey', floor: 'concrete_floor',
    x0: 7, z0: 29, x1: 27, z1: 45,
    doors: [{ side: 'n', p: 12 }, { side: 'n', p: 22 }, { side: 'w', p: 38 }, { side: 'e', p: 34 }],
    stairCorner: 'se', stairAlong: 'z',
    sign: { text: 'DOCKSIDE', side: 'n', bg: '#1f2933', fg: '#fbbf24' },
    furniture: [
      item('Shelving', 9, 35, 13, 35.6, 2.2, 0, 1, 'service'), item('Shelving', 9, 39, 13, 39.6, 2.2, 0, -1, 'service'),
      item('Shelving', 15, 35, 19, 35.6, 2.2, 0, 1, 'service'), item('Shelving', 15, 39, 19, 39.6, 2.2, 0, -1, 'service'),
    ],
    extraProps: [P.crates(9.5, 43, 0, 2.0), P.crates(11, 43.2, 0.2), P.pallets(15, 43.5), P.crates(19.5, 32, 0, 1.6), P.pallets(10, 31.5), P.van(21.5, 35.5, Math.PI / 2, '#d6d3cc')],
    roofProps: [P.ac(11, 33), P.ac(16, 33), P.ac(11, 41), P.skylight(17, 41, 4, 2)],
  });
  B({
    id: 'garage', name: 'Rapid Auto Repair', type: 'garage', color: '#a0894f', wall: 'brick_tan', floor: 'concrete_floor',
    x0: 40, z0: 33, x1: 60, z1: 45,
    doors: [{ side: 'n', p: 44 }, { side: 'n', p: 52 }, { side: 'w', p: 41 }],
    partitions: [{ axis: 'z', c: 55, a: 33.25, b: 44.75, doors: [36] }],
    rooms: [{ id: 'garage-off', name: 'Parts store', type: 'service', ...rect(55, 33.25, 59.75, 44.75) }],
    stairCorner: 'se', stairAlong: 'z',
    sign: { text: 'RAPID AUTO', side: 'n', bg: '#111827', fg: '#f87171', glow: true },
    furniture: [item('Shelving', 56, 33.4, 59.5, 33.9, 2.0, 0, 1, 'service'), item('Cabinet', 41, 44.2, 43, 44.7, 1.2, 0, -1, 'service')],
    extraProps: [P.car(48, 39.5, Math.PI / 2, '#3b5b8c'), P.crates(43, 37.5, 0.3), P.pallets(52.5, 43.5)],
    roofProps: [P.ac(45, 36), P.tank(50, 41)],
  });

  // ---- open spaces and street furniture
  // the avenue (z -7..7): wrecks, a bus across two lanes, barriers and a checkpoint
  add(P.bus(-14, -2.4, 0.08), P.car(-44, 2.2, 0.35, '#2f4f6f'), P.car(-40, -3.2, -0.2, '#c9c6bd'), P.car(18, 3.1, Math.PI + 0.12, '#1f1f22'));
  add(P.car(10, -2.8, -0.55, '#7a1f1f', 'taxi'), P.van(44, -2.5, 0.05, '#e6e3dc'), P.car(54, 2.6, Math.PI, '#4b5d3a'), P.car(-56, -2.6, 0, '#8d8a82'));
  add(P.car(30, -3.0, Math.PI / 2 + 0.3, '#1e3a8a', 'police'), P.barrier(25, 2.5, 0.1), P.barrier(29.4, 3.2, 0.25), P.barrier(-24, 2.8, -0.1), P.barrier(-27.6, 2.2, 0.15));
  add(P.sandbags(2, -4.6, 0), P.sandbags(2, 4.6, 0), P.sandbags(-0.5, 0, Math.PI / 2, 2.0), P.barrier(-5, -2.8, Math.PI / 2), P.barrier(5.5, 2.5, Math.PI / 2));
  for (const x of [-52, -32, -18, 2, 16, 34, 50]) add(P.lamp(x, -6.4), P.lamp(x + 6, 6.4, Math.PI));
  add(P.shelter(-10, -5.9, Math.PI), P.shelter(40, 5.9, 0), P.booth(-35.6, -6.0), P.hydrant(-26.5, 6.2), P.hydrant(22, -6.2));
  add(P.light(-37.5, -6.2), P.light(-28.5, 6.2, Math.PI), P.light(28.5, -6.2), P.light(37.5, 6.2, Math.PI), P.light(-5.6, 6.2, Math.PI), P.light(5.6, 6.2));
  for (const x of [-20, -8, 8, 20, 46, 58]) add(P.planter(x, 0, 1.2, x % 4 === 0));
  // west street (x -38..-28)
  add(P.car(-36.5, -38, Math.PI / 2, '#6b7280'), P.car(-36.6, -20, Math.PI / 2 + 0.05, '#0f766e'), P.van(-29.6, -28, Math.PI / 2, '#f3f4f6'), P.car(-29.5, 18, -Math.PI / 2, '#92400e'));
  add(P.car(-36.4, 38, Math.PI / 2, '#334155'), P.dumpster(-30, 34), P.barrier(-33, 24, 0.4), P.barrier(-33.5, 14, -0.3), P.car(-33, 30, 0.9, '#9f1239'));
  // east street (x 28..38)
  add(P.car(36.4, -24, -Math.PI / 2, '#a16207'), P.car(29.6, -18, Math.PI / 2, '#1d4ed8'), P.car(33, -34, 0.6, '#52525b'), P.van(36.3, 20, -Math.PI / 2, '#0f172a'));
  add(P.car(29.7, 32, Math.PI / 2, '#e5e7eb'), P.barrier(33, 12, 0.2), P.barrier(32, 40, -0.2), P.sandbags(33, 26, 0.1));
  // south centre street (x -5..5)
  add(P.car(3.4, 14, Math.PI / 2, '#78350f'), P.car(-3.4, 24, -Math.PI / 2, '#15803d'), P.van(0.8, 36, 0.25, '#991b1b'), P.cones(-1.5, 42.5), P.cones(1.5, 42.8));
  // street-end barricades where roads meet the edge of the district
  for (const x of [-33, 0, 33]) for (const z of x === 0 ? [45.3] : [-45.3, 45.3]) add(P.barrier(x - 3.1, z, 0), P.barrier(x, z, 0), P.barrier(x + 3.1, z, 0));
  for (const x of [-61, 61]) add(P.barrier(x, -3.5, Math.PI / 2), P.barrier(x, 0, Math.PI / 2), P.barrier(x, 3.5, Math.PI / 2));

  // market square (x -26..28, z -30..-7)
  add(P.fountain(0, -19));
  const stallColors = ['#b91c1c', '#1d4ed8', '#15803d', '#a16207', '#7e22ce', '#0f766e'];
  [[-18, -24], [-12, -24], [-18, -14], [-12, -14], [12, -24], [18, -24], [12, -14], [18, -14]].forEach(([x, z], i) => add(P.stall(x, z, i % 2 ? 0 : Math.PI, stallColors[i % stallColors.length])));
  for (const [x, z] of [[-23, -28], [23, -28], [-23, -10], [23, -10], [-7, -28], [7, -28]]) add(P.planter(x, z, 1.6, true));
  add(P.bench(-6, -12, 0), P.bench(6, -12, 0), P.bench(-6, -26, Math.PI), P.bench(6, -26, Math.PI), P.kiosk(24.5, -20, Math.PI / 2, '#7c2d12'));
  add(P.crates(-22, -19, 0.3), P.crates(-21.2, -20.3, 0), P.pallets(21, -18.5, 0.2), P.crates(4, -29.5, 0.1));
  // the gap north of the square between the arcade and the pharmacy
  add(P.van(0, -41, Math.PI / 2 + 0.1, '#e5e5e5'), P.dumpster(-2.6, -33.5, 0, '#1e3a8a'), P.dumpster(16.5, -40, Math.PI / 2));

  // car park (x 38..62, z -36..-7) with a ticket booth
  const lotColors = ['#475569', '#9ca3af', '#7f1d1d', '#1e40af', '#e5e7eb', '#166534', '#0f172a', '#a16207', '#6b21a8', '#f5f5f4'];
  let k = 0;
  for (const z of [-31, -20]) {
    for (let x = 42; x <= 59; x += 3.4) {
      if ((x * 7 + z) % 3 < 1.1) continue; // empty bays
      add(P.car(x, z + (k % 2 ? 0.2 : -0.2), Math.PI / 2 + (k % 3 - 1) * 0.04, lotColors[k++ % lotColors.length]));
    }
  }
  add(P.booth(40.5, -11), P.barrier(44, -25.5, 0), P.barrier(51, -25.5, 0), P.barrier(58, -25.5, 0), P.lamp(47, -25.5), P.lamp(55, -25.5));
  // alley behind the café (z -28..-24) and the NW corner yard (x -44..-38)
  add(P.dumpster(-58, -26.1, 0), P.dumpster(-54.5, -26.1, 0, '#57534e'), P.crates(-49, -26, 0.2), P.pallets(-46, -26.4));
  add(P.crates(-40.5, -34, 0), P.crates(-41, -42, 0.4, 2.0), P.dumpster(-42.6, -38, Math.PI / 2));

  // police yard (x -42..-38, z 8..46) + alley (z 28..32)
  add(P.car(-45, 30, 0, '#1e3a8a', 'police'), P.car(-54, 30, 0.1, '#1e3a8a', 'police'), P.sandbags(-39, 20, Math.PI / 2));
  add(P.dumpster(-60, 30.4, Math.PI / 2, '#3f3f46'));

  // pocket park (x -28..-5, z 7..24): hedges, trees, a bandstand plinth
  add(P.hedge(-27, 10, -19, 11), P.hedge(-14, 10, -6, 11), P.hedge(-27, 21, -21, 22), P.hedge(-12, 21, -6, 22), P.hedge(-27, 11, -26, 17));
  for (const [x, z] of [[-24, 14], [-9, 14], [-24, 18.5], [-9, 18.5], [-17, 9], [-17, 23]]) add(P.tree(x, z));
  add(P.bench(-20, 16, Math.PI / 2), P.bench(-13, 16, -Math.PI / 2), P.planter(-16.5, 16, 2.6, false), P.lamp(-21, 12.5), P.lamp(-11, 20));
  add(P.booth(-6.5, 24.5), P.dumpster(-25.5, 25.4, 0, '#365314'));

  // container yard (x 5..28, z 7..27)
  const cc = ['#9a3412', '#1e3a8a', '#166534', '#b45309', '#6b7280', '#7f1d1d'];
  add(P.container(9.5, 11, 0, cc[0]), P.container(9.5, 11, 0, cc[1], 6.06, 2.59), P.container(20, 10.6, 0, cc[2], 12.19));
  add(P.container(24.5, 15.5, Math.PI / 2, cc[3]), P.container(24.5, 15.5, Math.PI / 2, cc[4], 6.06, 2.59), P.container(13, 17.5, Math.PI / 2 + 0.05, cc[5]));
  add(P.container(20, 22.2, 0, cc[1], 12.19), P.container(8.2, 23.8, 0.1, cc[2]), P.container(20, 22.2, 0, cc[0], 12.19, 2.59));
  add(P.crates(15.8, 14, 0), P.crates(16.9, 14.4, 0.3, 1.8), P.pallets(21, 17.8, 0.1), P.sandbags(6.5, 18, Math.PI / 2), P.pallets(26, 25.5));
  // east forecourt (x 38..44, z 7..33) and garage apron
  add(P.car(41, 14, 0.05, '#e4e4e7'), P.dumpster(42.6, 25, Math.PI / 2), P.crates(40, 31.2, 0.2), P.barrier(41, 8.5, 0));
  for (const b of buildings) if (b.extraProps) add(...b.extraProps);
  for (const b of buildings) add(...b.roofProps);

  // ---- zones on the street (named areas for the HUD, minimap colours and crate placement)
  const zones = [
    { id: 'district', name: 'Kessler District', type: 'street', ...rect(-62, -46, 62, 46) },
    { id: 'ave', name: 'Kessler Avenue', type: 'street', ...rect(-62, -7, 62, 7) },
    { id: 'west', name: 'Mill Street', type: 'street', ...rect(-38, -46, -28, 46) },
    { id: 'east', name: 'Harbour Road', type: 'street', ...rect(28, -46, 38, 46) },
    { id: 'south', name: 'Bell Lane', type: 'street', ...rect(-5, 7, 5, 46) },
    { id: 'square', name: 'Market Square', type: 'plaza', ...rect(-26, -31, 28, -7) },
    { id: 'lot', name: 'Car park', type: 'yard', ...rect(38, -36, 62, -7) },
    { id: 'park', name: 'Juniper Park', type: 'park', ...rect(-28, 7, -5, 25) },
    { id: 'yard', name: 'Container yard', type: 'yard', ...rect(5, 7, 28, 28) },
    { id: 'alley', name: 'Back alley', type: 'yard', ...rect(-62, -28, -40, -24) },
    { id: 'palley', name: 'Precinct alley', type: 'yard', ...rect(-62, 28, -38, 32) },
  ];
  const stairs = buildings.map((b) => b.stair);
  return { solids, buildings, props, zones, stairs };
}

// spawn areas for team matches (west vs east), on the street
export const TEAM_ZONES = [
  [rect(-62, -46, -28, 46)],
  [rect(28, -46, 62, 46)],
];

export { toWorld, P, makeBuilding, item, rect, solidProp };
