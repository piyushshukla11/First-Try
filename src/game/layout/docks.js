// Gullhaven Docks: a working harbour. The quay runs along the north edge under two gantry cranes,
// with open water beyond; behind it a haul road, a container yard stacked into lanes, and offices,
// sheds and a fish market you can enter, each with a stair to its roof. Red holds the west end,
// Blue the east. Same shape of data as the city (see city.js), so the city world and renderer use it.
import { STOREY } from '../constants.js';
import { P, makeBuilding, item, rect } from './city.js';

export const DOCKS = { name: 'GULLHAVEN DOCKS', code: 'GHD', hx: 60, hz: 44 };
export const DOCKS_LEVELS = [
  { name: 'Quayside', code: 'QY', programme: 'The quay, the container yard and the sheds', kind: 'street' },
  { name: 'Rooftops', code: 'RF', programme: 'Flat roofs of the dock buildings', kind: 'roof' },
];

// a gantry crane straddling the quay: four legs (colliders) and the beam, boom and cab high above
const crane = (x, z0, z1, span = 12, color = '#d97706') => {
  const legs = [];
  for (const lx of [x - span / 2, x + span / 2]) for (const lz of [z0, z1]) legs.push({ x0: lx - 0.45, x1: lx + 0.45, z0: lz - 0.45, z1: lz + 0.45, y0: 0, y1: 19 });
  return { model: 'crane', x, z: (z0 + z1) / 2, rot: 0, span, z0, z1, color, boxes: legs };
};
const quayBollard = (x, z) => ({ model: 'bollard', x, z, rot: 0, boxes: [{ x0: x - 0.2, x1: x + 0.2, z0: z - 0.2, z1: z + 0.2, y0: 0, y1: 0.7 }] });

export function buildDocks() {
  const solids = [];
  const S = (name, x0, z0, x1, z1, h, style = 0) => solids.push({ name, ...rect(x0, z0, x1, z1), h, style });
  const props = [];
  const add = (...ps) => props.push(...ps);
  const buildings = [];
  const B = (def) => buildings.push(makeBuilding(def));

  // ---- closed buildings along the south edge
  S('Cold Store', -60, 28, -40, 44, 14, 2);
  S('Sorting Sheds', -30, 30, -17, 44, 10, 1);
  S('Grain Silo', 18, 30, 30, 44, 30, 2);
  S('Bay 4 Warehouse', 40, 28, 60, 44, 16, 1);

  // ---- enterable buildings
  B({
    id: 'harbour', name: "Harbour Master's Office", type: 'office', color: '#8a6f5a', wall: 'brick_red', floor: 'wood_dark',
    x0: -58, z0: -21, x1: -42, z1: -7,
    doors: [{ side: 'e', p: -12 }, { side: 'n', p: -46 }, { side: 's', p: -46 }],
    partitions: [{ axis: 'z', c: -50, a: -20.75, b: -7.25, doors: [-14] }],
    rooms: [{ id: 'harbour-chart', name: 'Chart room', type: 'office', ...rect(-57.75, -20.75, -50, -7.25) }],
    stairCorner: 'sw', stairAlong: 'x',
    sign: { text: 'HARBOUR MASTER', side: 'e', bg: '#0f2a3d', fg: '#e0f2fe' },
    furniture: [
      item('Desk', -48, -19.5, -46.4, -18.7, 0.75, 0, 1, 'office'), item('Desk', -45, -19.5, -43.4, -18.7, 0.75, 0, 1, 'office'),
      item('Cabinet', -49.6, -12, -49.1, -10, 1.2, 1, 0, 'office'), item('Chart table', -56, -19, -52, -17.6, 0.95, 0, 1, 'office'),
    ],
    roofProps: [P.ac(-46, -17), P.tank(-54, -17)],
  });
  B({
    id: 'netloft', name: 'Net Loft', type: 'warehouse', color: '#6b7280', wall: 'corrugated_grey', floor: 'concrete_floor',
    x0: -58, z0: 1, x1: -42, z1: 15,
    doors: [{ side: 'e', p: 8 }, { side: 'n', p: -52 }, { side: 's', p: -48 }],
    stairCorner: 'nw', stairAlong: 'z',
    sign: { text: 'NET LOFT', side: 'e', bg: '#1f2933', fg: '#fbbf24' },
    furniture: [
      item('Shelving', -53, 5, -49, 5.6, 2.0, 0, 1, 'service'), item('Shelving', -53, 10, -49, 10.6, 2.0, 0, -1, 'service'),
      item('Net bales', -46, 11.5, -43, 14.5, 1.3, 0, -1, 'service'),
    ],
    extraProps: [P.crates(-55.5, 12.5, 0.2), P.pallets(-46, 3.5)],
    roofProps: [P.ac(-46, 5), P.skylight(-50, 11)],
  });
  B({
    id: 'customs', name: 'Customs House', type: 'office', color: '#a8a29e', wall: 'plaster_light', floor: 'tiles_grey',
    x0: 42, z0: -21, x1: 58, z1: -7,
    doors: [{ side: 'w', p: -12 }, { side: 'n', p: 46 }, { side: 's', p: 46 }],
    partitions: [{ axis: 'z', c: 50, a: -20.75, b: -7.25, doors: [-14] }],
    rooms: [{ id: 'customs-hold', name: 'Inspection room', type: 'service', ...rect(50, -20.75, 57.75, -7.25) }],
    stairCorner: 'se', stairAlong: 'x',
    sign: { text: 'CUSTOMS', side: 'w', bg: '#1e3a8a', fg: '#dbeafe', glow: true },
    furniture: [
      item('Counter', 43, -18.5, 48, -17.8, 1.05, 0, 1, 'lobby'), item('Bench', 42.4, -11, 42.9, -9, 0.45, 1, 0, 'lobby'),
      item('Inspection table', 52, -18, 56, -16.6, 0.9, 0, 1, 'service'), item('Shelving', 53, -12, 57.5, -11.5, 1.8, 0, 1, 'service'),
    ],
    roofProps: [P.ac(46, -17), P.ac(54, -16, Math.PI / 2)],
  });
  B({
    id: 'pump', name: 'Pump House', type: 'garage', color: '#9a6b4f', wall: 'brick_tan', floor: 'concrete_floor',
    x0: 42, z0: 1, x1: 56, z1: 15,
    doors: [{ side: 'w', p: 8 }, { side: 'n', p: 50 }, { side: 's', p: 46 }],
    stairCorner: 'ne', stairAlong: 'z',
    sign: { text: 'PUMP HOUSE', side: 'w', bg: '#111827', fg: '#f87171' },
    furniture: [item('Pump', 47, 7, 50, 10, 1.6, 0, 1, 'service'), item('Cabinet', 42.4, 12, 42.9, 14, 1.2, 1, 0, 'service')],
    extraProps: [P.pallets(53, 12.5), P.crates(44, 3, 0.3)],
    roofProps: [P.tank(46, 11), P.ac(52, 11)],
  });
  B({
    id: 'market', name: 'Fish Market', type: 'retail', color: '#94a3b8', wall: 'plaster_light', floor: 'tiles_white',
    x0: -14, z0: 26, x1: 14, z1: 42,
    doors: [{ side: 'n', p: -7 }, { side: 'n', p: 7 }, { side: 'w', p: 31 }, { side: 'e', p: 31 }],
    partitions: [{ axis: 'x', c: 37, a: -13.75, b: 4, doors: [-6] }],
    rooms: [{ id: 'market-ice', name: 'Ice room', type: 'kitchen', ...rect(-13.75, 37, 4, 41.75) }],
    stairCorner: 'se', stairAlong: 'x',
    sign: { text: 'FISH MARKET', side: 'n', bg: '#0c4a6e', fg: '#bae6fd', glow: true },
    furniture: [
      ...[-9, -3, 3, 9].flatMap((x) => [item('Fish counter', x - 1.6, 29.5, x + 1.6, 30.5, 0.95, 0, -1, 'retail'), item('Fish counter', x - 1.6, 33, x + 1.6, 34, 0.95, 0, 1, 'retail')]),
      item('Counter', -13.5, 41, -6, 41.6, 0.9, 0, -1, 'kitchen'), item('Fridge', -4, 41, -3.2, 41.6, 1.9, 0, -1, 'kitchen'),
    ],
    roofProps: [P.ac(-8, 30), P.ac(0, 30), P.skylight(-6, 35, 5, 2), P.skylight(5, 35, 5, 2)],
  });
  B({
    id: 'cranecab', name: 'Crane Control', type: 'office', color: '#64748b', wall: 'concrete', floor: 'tiles_grey',
    x0: -6, z0: -44, x1: 6, z1: -34,
    doors: [{ side: 's', p: -2 }, { side: 'e', p: -40 }, { side: 'w', p: -38 }],
    stairCorner: 'nw', stairAlong: 'x',
    sign: { text: 'CRANE CONTROL', side: 's', bg: '#1f2937', fg: '#fde68a' },
    furniture: [item('Console', 1, -43.4, 5, -42.6, 1.0, 0, 1, 'office'), item('Desk', 2, -37, 3.6, -36.2, 0.75, 0, -1, 'office')],
    roofProps: [P.ac(2, -37)],
  });

  // ---- the quay (z -44..-30): crane legs, containers waiting to be loaded, bollards at the edge
  const cc = ['#9a3412', '#1e3a8a', '#166534', '#b45309', '#6b7280', '#7f1d1d', '#0f766e'];
  add(crane(-30, -42, -33), crane(26, -42, -33, 12, '#ca8a04'));
  add(P.container(-30, -39.5, 0, cc[0]), P.container(-30, -39.5, 0, cc[1], 6.06, 2.59), P.container(-31, -35.6, 0.05, cc[2]));
  add(P.container(25, -39.5, 0, cc[3], 12.19), P.container(28, -35.6, -0.04, cc[4]));
  add(P.container(-48, -39, 0, cc[5], 12.19), P.container(-48, -39, 0, cc[6], 12.19, 2.59), P.container(-16, -38.5, Math.PI / 2, cc[1]));
  add(P.container(14, -38.5, Math.PI / 2, cc[2]), P.container(45, -39, 0, cc[0], 12.19), P.container(54, -35.5, 0.08, cc[3]));
  for (let x = -57; x <= 57; x += 7.5) add(quayBollard(x, -43.4));
  add(P.van(-40, -32, 0.05, '#e2e8f0'), P.car(10, -32.2, 0.1, '#0f172a'), P.crates(-21, -34, 0.2), P.crates(-20, -35.3, 0, 1.8), P.pallets(36, -33));
  add(P.lamp(-22, -31), P.lamp(8, -31), P.lamp(38, -31), P.lamp(-52, -31), P.sandbags(-10, -32, 0), P.sandbags(18, -32, 0));

  // ---- haul road (z -30..-24) and the south road (z 16..22)
  add(P.van(-24, -27.5, 0.04, '#fafafa'), P.car(30, -26.5, Math.PI + 0.1, '#7f1d1d'), P.barrier(-6, -26, 0.15), P.barrier(4, -28, -0.1));
  add(P.van(-24, 19, Math.PI, '#1e40af'), P.car(26, 18, 0.2, '#a16207'), P.barrier(-3, 20.5, 0), P.barrier(6, 17.5, 0.1), P.dumpster(-38, 24.5), P.dumpster(38, 25));
  for (const x of [-48, -24, 0, 24, 48]) add(P.lamp(x, 23.4, Math.PI));

  // ---- west and east roads (x -38..-32, x 32..38) between the yard and the bases
  add(P.car(-35, -16, Math.PI / 2, '#334155'), P.barrier(-35, 4, Math.PI / 2 + 0.2), P.sandbags(-33, 10, Math.PI / 2));
  add(P.car(35, -14, -Math.PI / 2, '#e5e7eb'), P.barrier(35, 6, Math.PI / 2 - 0.2), P.sandbags(33, -4, Math.PI / 2));
  add(P.booth(-40, -24.5), P.booth(40, -24.5), P.kiosk(-39.5, 20, Math.PI / 2, '#0f766e'));

  // ---- the container yard (x -30..30, z -22..14): stacks in rows with lanes, an open middle
  const stack = (x, z, rot, a, b, len = 6.06) => {
    add(P.container(x, z, rot, cc[a % cc.length], len));
    if (b != null) add(P.container(x, z, rot, cc[b % cc.length], len, 2.59));
  };
  stack(-24, -18, 0, 0, 1); stack(-14, -18, 0, 2); stack(14, -18, 0, 3, 4); stack(24, -18, 0, 5);
  stack(-26, -9, Math.PI / 2, 6, 0); stack(-16, -10, 0, 1); stack(16, -10, 0, 2, 3); stack(26, -9, Math.PI / 2, 4);
  stack(-22, 3, 0, 5, 6, 12.19); stack(22, 3, 0, 0, null, 12.19); stack(-8, 10, Math.PI / 2, 1, 2); stack(8, 10, Math.PI / 2, 3);
  stack(-26, 11, 0, 4); stack(26, 11, 0, 5, 6);
  add(P.crates(-6, -14, 0.2), P.crates(-5, -15.2, 0, 1.8), P.pallets(6, -13), P.sandbags(0, -11, 0), P.sandbags(0, 3, 0));
  add(P.crates(-11, 2, 0.4), P.pallets(11, 2.5), P.crates(12, -3.5, 0.1, 1.6), P.crates(-12, -5, 0), P.dumpster(-2, 13, 0, '#1e3a8a'));

  // ---- bases: the lanes between the buildings at each end
  add(P.sandbags(-44, -3, Math.PI / 2), P.crates(-56, -4, 0.3), P.pallets(-56, -1.5), P.crates(56, -4, 0.1), P.pallets(56, -1.5), P.sandbags(44, -3, Math.PI / 2));
  add(P.dumpster(-58.5, 20, Math.PI / 2), P.crates(-45, 24, 0.2), P.dumpster(58.5, 20, Math.PI / 2), P.crates(45, 24, 0.3));
  // fish market forecourt and the alleys either side of it
  add(P.bench(-6, 24.6, 0), P.bench(6, 24.6, 0), P.planter(-16, 24.5, 1.4, true), P.planter(16, 24.5, 1.4, true), P.crates(-15.5, 38, 0.2), P.pallets(16, 34));

  for (const b of buildings) if (b.extraProps) add(...b.extraProps);
  for (const b of buildings) add(...b.roofProps);

  const zones = [
    { id: 'docks', name: 'Gullhaven Docks', type: 'yard', ...rect(-60, -44, 60, 44) },
    { id: 'quay', name: 'The quay', type: 'street', ...rect(-60, -44, 60, -30) },
    { id: 'haul', name: 'Haul road', type: 'street', ...rect(-60, -30, 60, -24) },
    { id: 'yard', name: 'Container yard', type: 'yard', ...rect(-30, -22, 30, 14) },
    { id: 'south', name: 'Ropewalk', type: 'street', ...rect(-60, 16, 60, 22) },
    { id: 'west', name: 'Slipway Lane', type: 'street', ...rect(-38, -24, -32, 16) },
    { id: 'east', name: 'Beacon Lane', type: 'street', ...rect(32, -24, 38, 16) },
    { id: 'redbase', name: 'West berth', type: 'yard', ...rect(-60, -7, -40, 1) },
    { id: 'bluebase', name: 'East berth', type: 'yard', ...rect(40, -7, 60, 1) },
    { id: 'forecourt', name: 'Market forecourt', type: 'plaza', ...rect(-17, 22, 17, 26) },
  ];
  const stairs = buildings.map((b) => b.stair);
  // the renderer's ground plan: roads, special surfaces, and what lies beyond the edges
  const ground = {
    base: 'concrete_floor',
    roads: [rect(-60, -30, 60, -24), rect(-60, 16, 60, 22), rect(-38, -24, -32, 16), rect(32, -24, 38, 16)],
    special: [
      { mat: 'stone_dark', rect: rect(-60, -44, 60, -30) },
      { mat: 'pavers', rect: rect(-17, 22, 17, 26) },
    ],
    // painted lines: a dashed centre line along each road, yellow safety lines on the quay
    lines: [
      { mat: 'road_paint', from: [-60, -27], to: [60, -27], dash: 3 },
      { mat: 'road_paint', from: [-60, 19], to: [60, 19], dash: 3 },
      { mat: 'road_paint', from: [-35, -24], to: [-35, 16], dash: 3 },
      { mat: 'road_paint', from: [35, -24], to: [35, 16], dash: 3 },
      { mat: 'road_yellow', from: [-60, -42.6], to: [60, -42.6] },
      { mat: 'road_yellow', from: [-60, -30.4], to: [60, -30.4] },
    ],
    water: 'n', // open water beyond the north edge
    exits: { x: [], z: [[-30, -24], [16, 22]] }, // where roads leave the map (east and west edges)
  };
  return { solids, buildings, props, zones, stairs, ground };
}

// spawn areas for team matches (west vs east)
export const DOCKS_TEAM_ZONES = [
  [rect(-60, -30, -32, 22)],
  [rect(32, -30, 60, 22)],
];

export { STOREY };
