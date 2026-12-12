// The city, rendered: asphalt streets with markings and kerbs, a paved square, a park, brick and
// plaster shops you can walk into (with ceilings, lights, stairs and roofs), tall closed blocks with
// window grids, cars, buses, containers and street furniture, under the same sky and sun as the tower.
import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Kit } from './kit.js';
import { makeMaterials, floorMaterial } from './materials.js';
import { buildFurniture, plant } from './furniture.js';
import { signTexture } from './textures.js';
import { rectMinus, BoxBatch, mixHex } from './geom.js';
import { localRect, holeRect, toWorld } from '../layout/stairs.js';
import { ST, STOREY } from '../constants.js';
import { T as EXT_T } from '../layout/city.js';

const CEIL = 3.0;
const r = (x0, z0, x1, z1) => ({ x0: Math.min(x0, x1), z0: Math.min(z0, z1), x1: Math.max(x0, x1), z1: Math.max(z0, z1) });

// a rotated local frame for props: x along the prop's length, z across it
function local(kit, x, z, rot, y0 = 0) {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const at = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];
  return {
    box(mat, lx, ly, lz, sx, sy, sz) {
      const [px, pz] = at(lx, lz);
      kit.obox(mat, px, y0 + ly, pz, sx, sy, sz, rot);
    },
    cyl(mat, lx, ly, lz, rad, h, seg = 12, rTop = rad) {
      const [px, pz] = at(lx, lz);
      kit.cyl(mat, px, y0 + ly, pz, rad, h, seg, rTop);
    },
    at,
  };
}

// ------------------------------------------------------------------ ground
// a map's own ground plan (roads, special surfaces, painted lines), for outdoor maps other than
// Kessler District, whose streets are laid out by hand below
function buildPlanGround(world, kit, G) {
  const { hx, hz } = world;
  const site = r(-hx, -hz, hx, hz);
  const footprints = [...world.city.buildings, ...world.city.solids].map((b) => r(b.x0, b.z0, b.x1, b.z1));
  for (const q of G.roads) for (const p of rectMinus(q, footprints)) kit.floor('asphalt', p.x0, p.z0, p.x1, p.z1, 0.0);
  for (const s of G.special) for (const p of rectMinus(s.rect, [...footprints, ...G.roads])) kit.floor(s.mat, p.x0, p.z0, p.x1, p.z1, 0.0);
  for (const p of rectMinus(site, [...footprints, ...G.roads, ...G.special.map((s) => s.rect)])) kit.floor(G.base, p.x0, p.z0, p.x1, p.z1, 0.0);
  for (const ln of G.lines) {
    const [x0, z0] = ln.from;
    const [x1, z1] = ln.to;
    const len = Math.hypot(x1 - x0, z1 - z0);
    const ux = (x1 - x0) / len;
    const uz = (z1 - z0) / len;
    const step = ln.dash ? ln.dash * 2 : len;
    for (let t = 0; t < len; t += step) {
      const t1 = Math.min(len, t + (ln.dash || len));
      const ax = x0 + ux * t;
      const az = z0 + uz * t;
      const bx = x0 + ux * t1;
      const bz = z0 + uz * t1;
      if (footprints.some((f) => (ax + bx) / 2 > f.x0 && (ax + bx) / 2 < f.x1 && (az + bz) / 2 > f.z0 && (az + bz) / 2 < f.z1)) continue;
      kit.box(ln.mat, Math.min(ax, bx) - (uz ? 0.07 : 0), 0.002, Math.min(az, bz) - (ux ? 0.07 : 0), Math.max(ax, bx) + (uz ? 0.07 : 0), 0.008, Math.max(az, bz) + (ux ? 0.07 : 0), 'ny');
    }
  }
  // the ground beyond the map: water on one side (a quay wall drops to it), concrete elsewhere
  const w = G.water;
  if (w !== 'n') kit.floor('asphalt', -700, -700, 700, -hz, -0.02);
  if (w !== 's') kit.floor('asphalt', -700, hz, 700, 700, -0.02);
  kit.floor('asphalt', -700, -hz, -hx, hz, -0.02);
  kit.floor('asphalt', hx, -hz, 700, hz, -0.02);
  if (w === 'n') {
    kit.box('stone_dark', -700, -2.2, -hz - 0.6, 700, 0, -hz, 'py');
    kit.floor('sea', -900, -900, 900, -hz - 0.6, -1.3);
    kit.box('curb', -hx, 0, -hz - 0.6, hx, 0.12, -hz + 0.05);
  }
}

function buildGround(world, kit) {
  if (world.city.ground) return buildPlanGround(world, kit, world.city.ground);
  const { hx, hz } = world;
  const site = r(-hx, -hz, hx, hz);
  const roads = [
    r(-hx, -5, hx, 5), // avenue
    r(-36, -hz, -30, -5), r(-36, 5, -30, hz), // Mill Street
    r(30, -hz, 36, -5), r(30, 5, 36, hz), // Harbour Road
    r(-3, 5, 3, hz), // Bell Lane
  ];
  const special = [
    { mat: 'asphalt', rect: r(38, -36, 62, -7) }, // car park
    { mat: 'pavers', rect: r(-26, -31, 28, -7) }, // market square
    { mat: 'grass', rect: r(-28, 7, -5, 25) }, // park
    { mat: 'concrete_floor', rect: r(5, 7, 28, 28) }, // container yard
  ];
  const footprints = [...world.city.buildings, ...world.city.solids].map((b) => r(b.x0, b.z0, b.x1, b.z1));
  for (const q of roads) for (const p of rectMinus(q, footprints)) kit.floor('asphalt', p.x0, p.z0, p.x1, p.z1, 0.0);
  for (const s of special) for (const p of rectMinus(s.rect, [...footprints, ...roads])) kit.floor(s.mat, p.x0, p.z0, p.x1, p.z1, 0.0);
  for (const p of rectMinus(site, [...footprints, ...roads, ...special.map((s) => s.rect)])) kit.floor('sidewalk', p.x0, p.z0, p.x1, p.z1, 0.0);
  // the ground beyond the district (streets carry on to the horizon)
  kit.floor('asphalt', -700, -700, 700, -hz, -0.02);
  kit.floor('asphalt', -700, hz, 700, 700, -0.02);
  kit.floor('asphalt', -700, -hz, -hx, hz, -0.02);
  kit.floor('asphalt', hx, -hz, 700, hz, -0.02);

  // kerbs along every road edge that meets a pavement (low, so feet never visibly sink)
  const kerb = (x0, z0, x1, z1) => kit.box('curb', x0, 0, z0, x1, 0.07, z1, 'ny');
  for (const [x0, x1] of [[-hx, -36], [-30, -3], [3, 30], [36, hx]]) {
    kerb(x0, -5.15, x1, -5);
    kerb(x0, 5, x1, 5.15);
  }
  kerb(-30, -5.15, 30, -5); // the square side has no cross street on Bell Lane's north
  for (const [x0, x1] of [[-36.15, -36], [-30, -29.85], [29.85, 30], [36, 36.15]]) {
    kerb(x0, -hz, x1, -5.15);
    kerb(x0, 5.15, x1, hz);
  }
  kerb(-3.15, 5.15, -3, hz);
  kerb(3, 5.15, 3.15, hz);

  // markings: avenue centre line (double yellow, broken at junctions), lane dashes, zebra crossings
  const gaps = [[-36, -30], [-3, 3], [30, 36]];
  const inGap = (x) => gaps.some(([a, b]) => x > a - 3 && x < b + 3);
  for (let x = -hx; x < hx; x += 0.5) {
    if (inGap(x)) continue;
    kit.box('road_yellow', x, 0.002, -0.16, x + 0.5, 0.008, -0.06, 'ny');
    kit.box('road_yellow', x, 0.002, 0.06, x + 0.5, 0.008, 0.16, 'ny');
  }
  for (let x = -hx; x < hx; x += 6) {
    if (inGap(x) || inGap(x + 3)) continue;
    for (const z of [-2.5, 2.5]) kit.box('road_paint', x, 0.002, z - 0.07, x + 3, 0.008, z + 0.07, 'ny');
  }
  for (const cx of [-33, 0, 33]) {
    for (const zEdge of [-5, 5]) {
      if (cx === 0 && zEdge === -5) continue;
      const z0 = zEdge < 0 ? -9 : 5.6;
      for (let k = 0; k < 7; k++) {
        const x = cx - 2.7 + k * 0.85;
        kit.box('road_paint', x, 0.002, z0, x + 0.45, 0.008, z0 + 3.2, 'ny');
      }
    }
  }
  for (const cx of [-33, 33, 0]) {
    for (let z = cx === 0 ? 9 : -hz; z < hz; z += 6) {
      if (z > -12 && z < 12) continue;
      kit.box('road_paint', cx - 0.07, 0.002, z, cx + 0.07, 0.008, z + 3, 'ny');
    }
  }
  // car park bays
  for (const z0 of [-34, -23]) {
    for (let x = 40.3; x <= 61; x += 3.4) kit.box('road_paint', x - 0.05, 0.002, z0, x + 0.05, 0.008, z0 + 5, 'ny');
  }
  // park paths
  kit.floor('sidewalk', -28, 15.2, -5, 16.8, 0.004);
  kit.floor('sidewalk', -17.8, 7, -16.2, 25, 0.005);
}

// ------------------------------------------------------------------ closed buildings
function windowGrid(kit, s, mat, frameMat, y0, rowH = 3.5, colW = 3.2) {
  const sides = [
    { a: s.x0, b: s.x1, fixed: s.z0, axis: 'x', out: -1 },
    { a: s.x0, b: s.x1, fixed: s.z1, axis: 'x', out: 1 },
    { a: s.z0, b: s.z1, fixed: s.x0, axis: 'z', out: -1 },
    { a: s.z0, b: s.z1, fixed: s.x1, axis: 'z', out: 1 },
  ];
  for (const sd of sides) {
    const n = Math.max(1, Math.floor((sd.b - sd.a) / colW));
    const step = (sd.b - sd.a) / n;
    for (let y = y0; y + 2.2 < s.h - 0.6; y += rowH) {
      for (let i = 0; i < n; i++) {
        const c = sd.a + (i + 0.5) * step;
        const w = Math.min(1.6, step * 0.55);
        const t0 = sd.fixed + sd.out * 0.0;
        const t1 = sd.fixed + sd.out * 0.06;
        if (sd.axis === 'x') {
          kit.box(mat, c - w / 2, y, Math.min(t0, t1), c + w / 2, y + 2.0, Math.max(t0, t1));
          kit.box(frameMat, c - w / 2 - 0.08, y - 0.12, Math.min(t0, sd.fixed + sd.out * 0.12), c + w / 2 + 0.08, y, Math.max(t0, sd.fixed + sd.out * 0.12));
        } else {
          kit.box(mat, Math.min(t0, t1), y, c - w / 2, Math.max(t0, t1), y + 2.0, c + w / 2);
          kit.box(frameMat, Math.min(t0, sd.fixed + sd.out * 0.12), y - 0.12, c - w / 2 - 0.08, Math.max(t0, sd.fixed + sd.out * 0.12), y, c + w / 2 + 0.08);
        }
      }
    }
  }
}

function solidBuilding(kit, s) {
  const skins = ['city', 'brick_red', 'plaster_light'];
  const skin = skins[s.style % skins.length];
  // ground-floor shopfront band, fascia, then the upper storeys
  kit.box('concrete_dark', s.x0 - 0.04, 0, s.z0 - 0.04, s.x1 + 0.04, 0.5, s.z1 + 0.04, 'ny');
  kit.box('window', s.x0 - 0.02, 0.5, s.z0 - 0.02, s.x1 + 0.02, 3.4, s.z1 + 0.02, 'ny');
  kit.box('spandrel', s.x0 - 0.08, 3.4, s.z0 - 0.08, s.x1 + 0.08, 4.3, s.z1 + 0.08);
  kit.box(skin, s.x0, 4.3, s.z0, s.x1, s.h, s.z1, 'py');
  if (skin !== 'city') windowGrid(kit, s, 'window', 'window_frame', 5.2);
  kit.floor('city_roof', s.x0, s.z0, s.x1, s.z1, s.h);
  for (const [x0, z0, x1, z1] of [[s.x0, s.z0, s.x1, s.z0 + 0.3], [s.x0, s.z1 - 0.3, s.x1, s.z1], [s.x0, s.z0, s.x0 + 0.3, s.z1], [s.x1 - 0.3, s.z0, s.x1, s.z1]]) kit.box('concrete', x0, s.h, z0, x1, s.h + 0.9, z1);
  // rooftop plant
  const cx = (s.x0 + s.x1) / 2;
  const cz = (s.z0 + s.z1) / 2;
  kit.box('hvac', cx - 2, s.h, cz - 1.5, cx + 1, s.h + 1.8, cz + 1);
  kit.cyl('steel', cx + 2.5, s.h, cz + 1.5, 1.1, 2.6, 14);
}

// the backdrop: blocks just outside the district on every side, and a ring of distant towers
function buildSurroundings(world, kit) {
  const { hx, hz } = world;
  let seed = 31;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const G = world.city.ground;
  const streets = G ? G.exits : { x: [[-36, -30], [-3, 3], [30, 36]], z: [[-5, 5]] };
  const skins = ['city', 'brick_red', 'plaster_light', 'brick_tan'];
  const row = (along, fixed, out, openings) => {
    let a = along === 'x' ? -hx - 30 : -hz;
    const end = along === 'x' ? hx + 30 : hz;
    while (a < end) {
      const w = 10 + rnd() * 16;
      let b = Math.min(end, a + w);
      const hit = openings.find(([o0, o1]) => b > o0 - 2 && a < o1 + 2);
      if (hit) {
        if (a < hit[0] - 2) b = hit[0] - 2;
        else {
          a = hit[1] + 2;
          continue;
        }
      }
      const d = 14 + rnd() * 14;
      const h = Math.round((12 + rnd() * rnd() * 70) / 3.5) * 3.5;
      const s = along === 'x' ? { x0: a, x1: b, z0: out < 0 ? fixed - d : fixed + 0.5, z1: out < 0 ? fixed - 0.5 : fixed + d, h, style: 0 } : { z0: a, z1: b, x0: out < 0 ? fixed - d : fixed + 0.5, x1: out < 0 ? fixed - 0.5 : fixed + d, h, style: 0 };
      const skin = skins[Math.floor(rnd() * skins.length)];
      kit.box('concrete_dark', s.x0, 0, s.z0, s.x1, 0.5, s.z1, 'ny');
      kit.box('window', s.x0, 0.5, s.z0, s.x1, 3.4, s.z1, 'ny');
      kit.box(skin, s.x0, 3.4, s.z0, s.x1, h, s.z1, 'py');
      if (skin !== 'city' && h < 40) windowGrid(kit, s, 'window', 'window_frame', 4.6);
      kit.floor('city_roof', s.x0, s.z0, s.x1, s.z1, h);
      a = b + 0.2;
    }
  };
  if (G?.water !== 'n') row('x', -hz, -1, streets.x);
  if (G?.water !== 's') row('x', hz, 1, streets.x);
  row('z', -hx, -1, streets.z);
  row('z', hx, 1, streets.z);
  // hoardings across each street where it leaves the district
  const hoard = (x0, z0, x1, z1) => {
    kit.box('pallet', x0, 0, z0, x1, 2.4, z1);
    kit.box('stripe_red', x0 - 0.01, 2.2, z0 - 0.01, x1 + 0.01, 2.4, z1 + 0.01);
  };
  for (const [a, b] of streets.x) {
    if (G?.water !== 'n') hoard(a - 2, -hz - 0.4, b + 2, -hz - 0.25);
    if (G?.water !== 's') hoard(a - 2, hz + 0.25, b + 2, hz + 0.4);
  }
  // open water: a few ships riding at anchor, and a far shore
  if (G?.water === 'n') {
    const ship = (x, z, len, wid, hull) => {
      kit.box(hull, x - len / 2, -1.5, z - wid / 2, x + len / 2, 6, z + wid / 2);
      kit.box('plaster_light', x + len * 0.25, 6, z - wid * 0.4, x + len * 0.42, 14, z + wid * 0.4);
      kit.box('window', x + len * 0.25 - 0.02, 11.5, z - wid * 0.4 - 0.02, x + len * 0.42 + 0.02, 12.6, z + wid * 0.4 + 0.02);
      for (let k = 0; k < 6; k++) {
        const cx = x - len * 0.4 + k * len * 0.105;
        kit.box(['stripe_red', 'carpet_blue', 'grass', 'brick_tan'][k % 4], cx, 6, z - wid * 0.4, cx + len * 0.09, 6 + 2.6 * (1 + (k % 2)), z + wid * 0.4);
      }
    };
    ship(-60, -hz - 70, 150, 24, 'metal_black');
    ship(130, -hz - 150, 110, 18, 'safety_red');
    for (let i = 0; i < 70; i++) {
      const x = -650 + rnd() * 1300;
      const w = 20 + rnd() * 40;
      const h = 8 + rnd() * rnd() * 60;
      kit.box('city', x, 0, -hz - 520 - rnd() * 60, x + w, h, -hz - 490);
    }
  }
  for (const [a, b] of streets.z) {
    hoard(-hx - 0.4, a - 2, -hx - 0.25, b + 2);
    hoard(hx + 0.25, a - 2, hx + 0.4, b + 2);
  }
  // distant skyline
  for (let i = 0; i < 160; i++) {
    const ang = rnd() * Math.PI * 2;
    const rad = 130 + rnd() * 360;
    const x = Math.cos(ang) * rad;
    const z = Math.sin(ang) * rad;
    if (Math.abs(x) < hx + 40 && Math.abs(z) < hz + 40) continue;
    if (G?.water === 'n' && z < 0) continue;
    const w = 14 + rnd() * 26;
    const d = 14 + rnd() * 26;
    const h = Math.round((14 + rnd() * rnd() * 130) / 3.5) * 3.5;
    kit.box('city', x - w / 2, 0, z - d / 2, x + w / 2, h, z + d / 2, 'py');
    kit.floor('city_roof', x - w / 2, z - d / 2, x + w / 2, z + d / 2, h);
  }
}

// ------------------------------------------------------------------ enterable buildings
function stairFlights(kit, st, base) {
  for (let k = 0; k < ST.risers; k++) {
    const u0 = ST.land + k * ST.tread;
    for (const [lane, top] of [[ST.laneA, base + (k + 1) * ST.rise], [ST.laneB, base + ST.risers * ST.rise + (ST.risers - k) * ST.rise]]) {
      const a = localRect(st, u0, u0 + ST.tread, lane[0], lane[1]);
      kit.box('concrete', a.x0, top - 0.3, a.z0, a.x1, top, a.z1);
      const nose = lane === ST.laneA ? localRect(st, u0, u0 + 0.04, lane[0], lane[1]) : localRect(st, u0 + ST.tread - 0.04, u0 + ST.tread, lane[0], lane[1]);
      kit.box('metal_black', nose.x0, top - 0.005, nose.z0, nose.x1, top + 0.004, nose.z1);
    }
  }
  const l = localRect(st, ST.flightEnd, ST.len, 0, ST.wid);
  kit.box('concrete', l.x0, base + 1.5, l.z0, l.x1, base + 1.8, l.z1);
  kit.floor('concrete_floor', l.x0, l.z0, l.x1, l.z1, base + 1.803);
}

function railBox(kit, b) {
  kit.box('steel', b.x0, b.y0 + 0.95, b.z0, b.x1, b.y0 + 1.0, b.z1);
  kit.box('steel', b.x0, b.y0 + 0.5, b.z0, b.x1, b.y0 + 0.53, b.z1);
  const alongX = b.x1 - b.x0 > b.z1 - b.z0;
  for (const k of [0, 0.5, 1]) {
    const x = alongX ? b.x0 + (b.x1 - b.x0) * k : (b.x0 + b.x1) / 2;
    const z = alongX ? (b.z0 + b.z1) / 2 : b.z0 + (b.z1 - b.z0) * k;
    kit.box('steel', x - 0.025, b.y0, z - 0.025, x + 0.025, b.y0 + 1.0, z + 0.025);
  }
}

// windows along one exterior wall box (skipping door gaps, which are separate boxes)
function wallWindows(kit, w, building) {
  const alongX = w.x1 - w.x0 > w.z1 - w.z0;
  const len = alongX ? w.x1 - w.x0 : w.z1 - w.z0;
  if (len < 2.4) return;
  const n = Math.floor(len / 2.8);
  if (!n) return;
  const step = len / n;
  const shop = building.doors.some((d) => d.outside && d.side === w.side);
  const [wy0, wy1, ww] = shop ? [0.55, 2.5, Math.min(2.2, step - 0.6)] : [1.0, 2.4, Math.min(1.3, step - 0.8)];
  for (let i = 0; i < n; i++) {
    const c = (alongX ? w.x0 : w.z0) + (i + 0.5) * step;
    if (alongX) {
      kit.box('window', c - ww / 2, wy0, w.z0 - 0.02, c + ww / 2, wy1, w.z1 + 0.02);
      kit.box('window_frame', c - ww / 2 - 0.06, wy0 - 0.08, w.z0 - 0.06, c + ww / 2 + 0.06, wy0, w.z1 + 0.06);
      kit.box('window_frame', c - ww / 2 - 0.06, wy1, w.z0 - 0.04, c + ww / 2 + 0.06, wy1 + 0.06, w.z1 + 0.04);
    } else {
      kit.box('window', w.x0 - 0.02, wy0, c - ww / 2, w.x1 + 0.02, wy1, c + ww / 2);
      kit.box('window_frame', w.x0 - 0.06, wy0 - 0.08, c - ww / 2 - 0.06, w.x1 + 0.06, wy0, c + ww / 2 + 0.06);
      kit.box('window_frame', w.x0 - 0.04, wy1, c - ww / 2 - 0.06, w.x1 + 0.04, wy1 + 0.06, c + ww / 2 + 0.06);
    }
  }
}

function roomFloor(room, b) {
  if (room.type === 'kitchen') return 'tiles_grey';
  if (room.type === 'office') return 'carpet_grey';
  if (room.type === 'service') return 'concrete_floor';
  if (room.type === 'lobby') return 'stone_light';
  return b.floor || floorMaterial(room, 'retail');
}

function buildBuilding(kit, M, b, signs, group) {
  const st = b.stair;
  const inner = r(b.x0 + EXT_T, b.z0 + EXT_T, b.x1 - EXT_T, b.z1 - EXT_T);
  const hole = holeRect(st);
  // floors: each room minus the rooms inside it, minus the stair flights
  const stairFoot = localRect(st, 0, ST.len, 0, ST.wid);
  const rooms = b.rooms.filter((q) => q.type !== 'stair');
  for (const q of rooms) {
    const kids = rooms.filter((o) => o !== q && o.x0 >= q.x0 - 1e-6 && o.x1 <= q.x1 + 1e-6 && o.z0 >= q.z0 - 1e-6 && o.z1 <= q.z1 + 1e-6);
    for (const p of rectMinus(q, [...kids, stairFoot])) kit.floor(roomFloor(q, b), p.x0, p.z0, p.x1, p.z1, 0.004);
  }
  const landing = localRect(st, 0, ST.land, 0, ST.wid);
  kit.floor('concrete_floor', landing.x0, landing.z0, landing.x1, landing.z1, 0.004);
  // walls, parapets with coping, lintels over the doors
  for (const w of b.walls) {
    if (w.ext) {
      kit.box(b.wall, w.x0, 0, w.z0, w.x1, STOREY, w.z1);
      wallWindows(kit, w, b);
    } else kit.box('plaster_light', w.x0, 0, w.z0, w.x1, CEIL, w.z1);
  }
  for (const p of b.parapets) {
    kit.box(b.wall, p.x0, STOREY, p.z0, p.x1, p.y1, p.z1);
    kit.box('concrete', p.x0 - 0.03, p.y1, p.z0 - 0.03, p.x1 + 0.03, p.y1 + 0.08, p.z1 + 0.03);
  }
  kit.box('concrete_dark', b.x0 - 0.05, 0, b.z0 - 0.05, b.x1 + 0.05, 0.35, b.z1 + 0.05, 'ny'); // plinth
  for (const d of b.doors) {
    const half = d.w / 2;
    const ext = d.outside;
    const th = ext ? EXT_T / 2 : 0.06;
    const top = ext ? STOREY : CEIL;
    const mat = ext ? b.wall : 'plaster_light';
    const fm = ext ? 'window_frame' : 'frame';
    const dh = ext ? 2.5 : 2.2;
    if (d.axis === 'x') {
      kit.box(mat, d.p - half, dh, d.c - th, d.p + half, top, d.c + th);
      kit.box(fm, d.p - half - 0.07, 0, d.c - th - 0.02, d.p - half, dh + 0.07, d.c + th + 0.02);
      kit.box(fm, d.p + half, 0, d.c - th - 0.02, d.p + half + 0.07, dh + 0.07, d.c + th + 0.02);
      kit.box(fm, d.p - half, dh, d.c - th - 0.02, d.p + half, dh + 0.07, d.c + th + 0.02);
    } else {
      kit.box(mat, d.c - th, dh, d.p - half, d.c + th, top, d.p + half);
      kit.box(fm, d.c - th - 0.02, 0, d.p - half - 0.07, d.c + th + 0.02, dh + 0.07, d.p - half);
      kit.box(fm, d.c - th - 0.02, 0, d.p + half, d.c + th + 0.02, dh + 0.07, d.p + half + 0.07);
      kit.box(fm, d.c - th - 0.02, dh, d.p - half, d.c + th + 0.02, dh + 0.07, d.p + half);
    }
    if (ext) {
      // awning over the street doors
      const sgn = { n: -1, s: 1, w: -1, e: 1 }[d.side];
      const aw = M.paint(b.awning || mixHex(b.color, '#000000', 0.25).getStyle());
      if (d.axis === 'x') kit.box(aw, d.p - half - 0.6, 2.75, Math.min(d.c, d.c + sgn * 1.2), d.p + half + 0.6, 2.85, Math.max(d.c, d.c + sgn * 1.2));
      else kit.box(aw, Math.min(d.c, d.c + sgn * 1.2), 2.75, d.p - half - 0.6, Math.max(d.c, d.c + sgn * 1.2), 2.85, d.p + half + 0.6);
    }
  }
  // ceiling + structural slab (the roof), with the stair opening
  for (const q of rectMinus(inner, [hole])) {
    kit.floor('ceiling', q.x0, q.z0, q.x1, q.z1, CEIL, true);
    kit.box('concrete_dark', q.x0, CEIL + 0.02, q.z0, q.x1, STOREY, q.z1, 'py');
  }
  for (const q of rectMinus(inner, [hole])) kit.floor('membrane', q.x0, q.z0, q.x1, q.z1, STOREY);
  // light panels on a grid
  for (let x = inner.x0 + 1.6; x < inner.x1 - 1; x += 3.2) {
    for (let z = inner.z0 + 1.6; z < inner.z1 - 1; z += 3.2) {
      if (x > hole.x0 - 0.8 && x < hole.x1 + 0.8 && z > hole.z0 - 0.8 && z < hole.z1 + 0.8) continue;
      kit.box('light_panel', x - 0.6, CEIL - 0.012, z - 0.3, x + 0.6, CEIL - 0.001, z + 0.3);
    }
  }
  // stair: flights, enclosure (stairwell below, bulkhead with a cap above), rails, signs
  stairFlights(kit, st, 0);
  const encl = (base, top) => {
    const rr = (u0, u1, v0, v1) => localRect(st, u0, u1, v0, v1);
    for (const q of [rr(0, ST.len + 0.15, -0.15, 0), rr(0, ST.len + 0.15, ST.wid, ST.wid + 0.15), rr(ST.len, ST.len + 0.15, -0.15, ST.wid + 0.15)]) kit.box('concrete', q.x0, base, q.z0, q.x1, top, q.z1);
  };
  encl(0, CEIL);
  encl(STOREY, STOREY + 2.6);
  const cap = localRect(st, -0.3, ST.len + 0.15, -0.15, ST.wid + 0.15);
  kit.box('concrete', cap.x0, STOREY + 2.6, cap.z0, cap.x1, STOREY + 2.78, cap.z1);
  kit.floor('membrane', cap.x0, cap.z0, cap.x1, cap.z1, STOREY + 2.781);
  const sep = localRect(st, ST.land, ST.flightEnd, ST.sep[0], ST.sep[1]);
  kit.box('concrete', sep.x0, 0, sep.z0, sep.x1, STOREY - 0.01, sep.z1);
  railBox(kit, { ...localRect(st, ST.land - 0.05, ST.land + 0.05, ST.laneB[0], ST.laneB[1]), y0: 0 });
  railBox(kit, { ...localRect(st, ST.land - 0.05, ST.land + 0.05, ST.laneA[0], ST.sep[1]), y0: STOREY });
  for (const base of [0, STOREY]) {
    const c = toWorld(st, 0.15, ST.wid / 2);
    const across = Math.abs(st.vx) > 0.5;
    kit.box('exit_sign', c.x - (across ? 0.2 : 0.03), base + 2.3, c.z - (across ? 0.03 : 0.2), c.x + (across ? 0.2 : 0.03), base + 2.47, c.z + (across ? 0.03 : 0.2));
  }
  // furniture inside; props on the roof are built with the street props
  buildFurniture(kit, b.furniture);
  // shop sign over the main street door
  if (b.sign) {
    const d = b.doors.find((dd) => dd.outside && dd.side === b.sign.side) || b.doors.find((dd) => dd.outside);
    const w = Math.min(7, Math.max(3.5, b.sign.text.length * 0.42));
    const mat = new THREE.MeshStandardMaterial({ map: signTexture(b.sign.text, b.sign.bg, b.sign.fg, b.sign.glow), roughness: 0.5 });
    if (b.sign.glow) {
      mat.emissive = new THREE.Color('#ffffff');
      mat.emissiveMap = mat.map;
      mat.emissiveIntensity = 0.9;
    }
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.156), mat);
    const out = { n: [0, -1], s: [0, 1], w: [-1, 0], e: [1, 0] }[d.side];
    const edge = d.axis === 'x' ? (d.side === 'n' ? b.z0 : b.z1) : d.side === 'w' ? b.x0 : b.x1;
    if (d.axis === 'x') mesh.position.set(d.p, 3.2, edge + out[1] * 0.04);
    else mesh.position.set(edge + out[0] * 0.04, 3.2, d.p);
    mesh.rotation.y = Math.atan2(out[0], out[1]);
    signs.push(mesh);
    group.add(mesh);
    // the board behind the letters
    if (d.axis === 'x') kit.box('metal_black', d.p - w / 2 - 0.08, 3.2 - w * 0.078 - 0.08, Math.min(edge, edge + out[1] * 0.035), d.p + w / 2 + 0.08, 3.2 + w * 0.078 + 0.08, Math.max(edge, edge + out[1] * 0.035));
    else kit.box('metal_black', Math.min(edge, edge + out[0] * 0.035), 3.2 - w * 0.078 - 0.08, d.p - w / 2 - 0.08, Math.max(edge, edge + out[0] * 0.035), 3.2 + w * 0.078 + 0.08, d.p + w / 2 + 0.08);
  }
}

// ------------------------------------------------------------------ props
function buildProp(kit, M, p, inst) {
  const L = local(kit, p.x, p.z, p.rot || 0, p.y0 || 0);
  switch (p.model) {
    case 'car': {
      const paint = M.paint(p.kind === 'taxi' ? '#e3b21a' : p.kind === 'police' ? '#f4f4f2' : p.color);
      const len = p.len;
      const wid = p.wid;
      L.box(paint, 0, 0.32, 0, len, 0.5, wid);
      L.box(paint, -0.15, 0.82, 0, len * 0.86, 0.14, wid * 0.98);
      L.box('car_glass', -0.25, 0.96, 0, len * 0.5, 0.4, wid * 0.86);
      L.box(paint, -0.25, 1.36, 0, len * 0.44, 0.07, wid * 0.84);
      L.box('rubber', 0, 0.22, 0, len + 0.04, 0.16, wid * 0.9);
      for (const s of [-1, 1]) {
        L.box('headlight', len / 2 + 0.005, 0.62, s * wid * 0.32, 0.03, 0.12, 0.32);
        L.box('taillight', -len / 2 - 0.005, 0.66, s * wid * 0.34, 0.03, 0.12, 0.26);
      }
      if (p.kind === 'police') {
        L.box(M.paint('#1e3a8a'), 0.3, 0.45, 0, len * 0.5, 0.34, wid + 0.01);
        L.box('led_red', -0.2, 1.43, -0.22, 0.25, 0.1, 0.4);
        L.box(M.paint('#0b3bff', { emissive: '#1d4ed8', emissiveIntensity: 2 }), -0.2, 1.43, 0.22, 0.25, 0.1, 0.4);
      }
      if (p.kind === 'taxi') L.box('lamp', -0.25, 1.43, 0, 0.5, 0.14, 0.24);
      for (const [lx, lz] of [[len * 0.32, wid / 2 - 0.12], [len * 0.32, -wid / 2 + 0.12], [-len * 0.32, wid / 2 - 0.12], [-len * 0.32, -wid / 2 + 0.12]]) inst.wheel(L.at(lx, lz), p.rot, 0.34, p.y0 || 0);
      break;
    }
    case 'van': {
      const paint = M.paint(p.color);
      L.box(paint, -0.3, 0.32, 0, p.len - 0.6, 1.9, p.wid);
      L.box(paint, p.len / 2 - 0.45, 0.32, 0, 0.9, 1.0, p.wid);
      L.box('car_glass', p.len / 2 - 0.75, 1.32, 0, 0.3, 0.7, p.wid * 0.9);
      L.box('car_glass', 0, 1.45, 0, p.len * 0.55, 0.45, p.wid + 0.01);
      L.box('rubber', 0, 0.2, 0, p.len + 0.04, 0.18, p.wid * 0.9);
      for (const s of [-1, 1]) L.box('headlight', p.len / 2 + 0.005, 0.7, s * p.wid * 0.32, 0.03, 0.14, 0.3);
      for (const [lx, lz] of [[p.len * 0.33, p.wid / 2 - 0.12], [p.len * 0.33, -p.wid / 2 + 0.12], [-p.len * 0.33, p.wid / 2 - 0.12], [-p.len * 0.33, -p.wid / 2 + 0.12]]) inst.wheel(L.at(lx, lz), p.rot, 0.36, 0);
      break;
    }
    case 'bus': {
      const paint = M.paint(p.color);
      L.box(paint, 0, 0.35, 0, p.len, 2.75, p.wid);
      L.box('car_glass', 0, 1.35, 0, p.len - 1.2, 1.1, p.wid + 0.02);
      L.box('car_glass', p.len / 2 + 0.005, 1.0, 0, 0.03, 1.6, p.wid * 0.9);
      L.box(M.paint('#2b2b2b'), 0, 0.25, 0, p.len + 0.04, 0.3, p.wid + 0.02);
      for (const lx of [p.len * 0.36, -p.len * 0.3]) for (const s of [-1, 1]) inst.wheel(L.at(lx, s * (p.wid / 2 - 0.15)), p.rot, 0.5, 0);
      break;
    }
    case 'barrier': {
      L.box('barrier', 0, 0, 0, p.len, 0.22, 0.62);
      L.box('barrier', 0, 0.22, 0, p.len, 0.4, 0.38);
      L.box('barrier', 0, 0.62, 0, p.len, 0.23, 0.2);
      for (let k = -1; k <= 1; k++) L.box(k % 2 ? 'stripe_red' : 'stripe_white', k * 0.9, 0.5, 0, 0.5, 0.2, 0.41);
      break;
    }
    case 'container': {
      const axis = Math.abs(Math.sin(p.rot)) < 0.02 || Math.abs(Math.cos(p.rot)) < 0.02;
      const mat = M.tinted('corrugated', p.color, 2.4);
      if (axis) {
        const b = p.boxes[0];
        kit.box(mat, b.x0, b.y0, b.z0, b.x1, b.y1, b.z1);
      } else L.box(mat, 0, 0, 0, p.len, p.h, p.wid);
      L.box(M.paint('#2f2f2f'), p.len / 2 - 0.02, 0.05, 0, 0.06, p.h - 0.1, p.wid - 0.1);
      L.box('steel', p.len / 2 + 0.02, 0.2, -0.3, 0.04, p.h - 0.4, 0.05);
      L.box('steel', p.len / 2 + 0.02, 0.2, 0.3, 0.04, p.h - 0.4, 0.05);
      break;
    }
    case 'dumpster': {
      const paint = M.paint(p.color);
      L.box(paint, 0, 0.12, 0, p.len, 1.05, p.wid);
      L.box(M.paint('#1f2937'), 0, 1.17, 0, p.len + 0.06, 0.08, p.wid + 0.06);
      for (const s of [-1, 1]) L.cyl('rubber', s * (p.len / 2 - 0.15), 0, 0, 0.07, 0.12, 8);
      break;
    }
    case 'stall': {
      const canvas = M.paint(p.color, { metalness: 0, roughness: 0.9 });
      L.box('wood_light', 0, 0, 0.0, p.len, 1.05, p.wid);
      L.box('crate', 0, 1.05, 0, p.len - 0.2, 0.18, p.wid - 0.2);
      for (const [lx, lz] of [[-1.45, -0.45], [1.45, -0.45], [-1.45, 1.4], [1.45, 1.4]]) L.box('metal_black', lx, 0, lz, 0.06, 2.3, 0.06);
      L.box(canvas, 0, 2.3, 0.5, p.len + 0.3, 0.06, 2.3);
      for (let k = -1; k <= 1; k += 2) L.box('stripe_white', k * 0.75, 2.301, 0.5, 0.5, 0.062, 2.31);
      break;
    }
    case 'planter': {
      L.box('concrete', 0, 0, 0, p.len, 0.6, p.wid);
      L.box('soil', 0, 0.6, 0, p.len - 0.16, 0.01, p.wid - 0.16);
      if (p.tree) inst.tree(p.x, p.z, 0.6, 1);
      else plant(kit, p.x, 0.6, p.z, 1.3);
      break;
    }
    case 'tree':
      inst.tree(p.x, p.z, 0, 1.25);
      L.box('soil', 0, 0, 0, 1.4, 0.02, 1.4);
      break;
    case 'bench':
      L.box('wood_light', 0, 0.42, 0, p.len, 0.05, 0.45);
      L.box('wood_light', 0, 0.55, -0.24, p.len, 0.4, 0.05);
      for (const s of [-1, 1]) L.box('metal_black', s * (p.len / 2 - 0.15), 0, 0, 0.06, 0.45, 0.5);
      break;
    case 'lamp':
      L.cyl('metal_black', 0, 0, 0, 0.09, 5.4, 10, 0.06);
      L.box('metal_black', 0, 5.3, 0.6, 0.1, 0.08, 1.3);
      L.box('lamp_head', 0, 5.18, 1.15, 0.3, 0.1, 0.5);
      break;
    case 'bollard':
      L.cyl('metal_black', 0, 0, 0, 0.1, 0.9, 10);
      break;
    case 'sandbags': {
      const n = Math.max(2, Math.round(p.len / 0.6));
      for (let row = 0; row < 3; row++) for (let i = 0; i < n - (row % 2); i++) L.box('sandbag', -p.len / 2 + 0.3 + i * (p.len - 0.6) / Math.max(1, n - 1) + (row % 2) * 0.3, row * 0.33, 0, 0.56, 0.31, 0.62 - row * 0.06);
      break;
    }
    case 'crates':
      L.box('crate', 0, 0, 0, p.len, p.h, p.wid);
      L.box('pallet', 0, p.h - 0.04, 0, p.len + 0.02, 0.05, p.wid + 0.02);
      for (const s of [-1, 1]) L.box('pallet', s * (p.len / 2 - 0.05), 0, p.wid / 2 + 0.005, 0.08, p.h, 0.02);
      break;
    case 'pallets':
      for (let k = 0; k < 5; k++) L.box('pallet', 0, k * 0.15, 0, p.len, 0.12, p.wid);
      break;
    case 'hedge': {
      const q = p.rect;
      kit.box('hedge', q.x0, 0, q.z0, q.x1, 1.0, q.z1);
      break;
    }
    case 'fountain': {
      const R = p.r;
      kit.box('stone_light', p.x - R, 0, p.z - R, p.x + R, 0.75, p.z - R + 0.4);
      kit.box('stone_light', p.x - R, 0, p.z + R - 0.4, p.x + R, 0.75, p.z + R);
      kit.box('stone_light', p.x - R, 0, p.z - R + 0.4, p.x - R + 0.4, 0.75, p.z + R - 0.4);
      kit.box('stone_light', p.x + R - 0.4, 0, p.z - R + 0.4, p.x + R, 0.75, p.z + R - 0.4);
      kit.floor('water', p.x - R + 0.4, p.z - R + 0.4, p.x + R - 0.4, p.z + R - 0.4, 0.55);
      kit.cyl('stone_light', p.x, 0, p.z, 0.5, 2.0, 16, 0.35);
      kit.cyl('stone_light', p.x, 2.0, p.z, 1.2, 0.25, 20, 1.4);
      kit.cyl('water', p.x, 2.25, p.z, 1.15, 0.02, 20);
      kit.cyl('stone_light', p.x, 2.27, p.z, 0.15, 0.4, 10, 0.08);
      break;
    }
    case 'shelter':
      L.box('shopfront', 0, 0.1, -0.6, 4, 2.3, 0.06);
      L.box('metal_black', 0, 2.4, 0, 4.3, 0.1, 1.5);
      for (const s of [-1, 1]) L.box('metal_black', s * 2, 0, -0.6, 0.08, 2.4, 0.08);
      L.box('wood_light', 0, 0.45, -0.4, 3, 0.05, 0.35);
      break;
    case 'kiosk': {
      const paint = M.paint(p.color);
      L.box(paint, 0, 0, 0, p.len, 1.1, p.wid);
      L.box('window', 0, 1.1, 0, p.len - 0.1, 1.0, p.wid - 0.1);
      L.box(paint, 0, 2.1, 0, p.len + 0.4, 0.35, p.wid + 0.4);
      break;
    }
    case 'booth':
      L.box('metal_black', 0, 0, 0, p.len, 0.3, p.wid);
      L.box('shopfront', 0, 0.3, 0, p.len - 0.04, 1.8, p.wid - 0.04);
      L.box(M.paint('#9f1239'), 0, 2.1, 0, p.len + 0.05, 0.2, p.wid + 0.05);
      break;
    case 'hydrant':
      L.cyl(M.paint('#b91c1c'), 0, 0, 0, 0.13, 0.65, 10);
      L.cyl(M.paint('#b91c1c'), 0, 0.65, 0, 0.09, 0.12, 10, 0.04);
      L.box(M.paint('#b91c1c'), 0, 0.42, 0, 0.4, 0.1, 0.1);
      break;
    case 'trafficlight':
      L.cyl('metal_black', 0, 0, 0, 0.08, 3.6, 10);
      L.box('metal_black', 0, 2.6, 0.18, 0.3, 0.95, 0.25);
      L.box('signal_red', 0, 3.25, 0.31, 0.16, 0.16, 0.02);
      L.box('metal_black', 0, 2.97, 0.31, 0.16, 0.16, 0.02);
      L.box('signal_green', 0, 2.69, 0.31, 0.16, 0.16, 0.02);
      break;
    case 'cone':
      L.box('cone', 0, 0, 0, 0.4, 0.04, 0.4);
      L.cyl('cone', 0, 0.04, 0, 0.16, 0.6, 10, 0.03);
      break;
    case 'crane': {
      // a gantry crane: four legs, a portal beam, the boom out over the water and the cab
      const paint = M.paint(p.color);
      const sx = p.span / 2;
      const sz = (p.z1 - p.z0) / 2;
      for (const lx of [-sx, sx]) {
        for (const lz of [-sz, sz]) L.box(paint, lx, 0, lz, 0.9, 19, 0.9);
        L.box(paint, lx, 17.5, 0, 0.8, 1.2, p.z1 - p.z0 + 0.9);
        L.box(paint, lx, 6, 0, 0.5, 0.6, p.z1 - p.z0);
        L.box('metal_black', lx, 0, 0, 1.4, 0.6, p.z1 - p.z0 + 2.2);
      }
      for (const lz of [-sz, sz]) L.box(paint, 0, 17.5, lz, p.span + 0.9, 1.2, 0.8);
      L.box(paint, 0, 19, -sz - 14, 2.2, 1.5, p.z1 - p.z0 + 40);
      L.box(paint, 0, 20.5, sz + 1, 1.4, 6, 1.4);
      L.box('plaster_light', 0, 15.6, -sz - 1.5, 3, 2.6, 2.6);
      L.box('window', 0, 16.2, -sz - 2.82, 2.6, 1.4, 0.04);
      L.box('metal_black', 0, 9, -sz - 1.5, 0.05, 6.6, 0.05);
      break;
    }
    case 'ac':
      L.box('hvac', 0, 0, 0, p.len, 1.35, p.wid);
      L.box('metal_black', 0, 1.35, 0, p.len, 0.04, p.wid);
      L.cyl('metal_black', 0, 1.39, 0, 0.42, 0.12, 16);
      L.box('metal_black', 0, -0.0, 0, p.len + 0.1, 0.1, p.wid + 0.1);
      break;
    case 'tank':
      for (const [lx, lz] of [[-0.8, -0.8], [0.8, -0.8], [-0.8, 0.8], [0.8, 0.8]]) L.box('metal_black', lx, 0, lz, 0.1, 0.6, 0.1);
      L.cyl('steel', 0, 0.6, 0, 1.15, 1.9, 18);
      L.cyl('metal_black', 0, 2.5, 0, 1.2, 0.1, 18, 0.3);
      break;
    case 'skylight':
      L.box('metal_black', 0, 0, 0, p.len, 0.45, p.wid);
      L.box('shopfront', 0, 0.45, 0, p.len - 0.1, 0.15, p.wid - 0.1);
      break;
    default:
      for (const b of p.boxes) kit.box('crate', b.x0, b.y0, b.z0, b.x1, b.y1, b.z1);
  }
}

// instanced wheels and tree crowns (round shapes, cheap)
function makeInstances(M) {
  const wheels = [];
  const crowns = [];
  const trunks = [];
  return {
    wheel([x, z], rot, rad, y0) {
      wheels.push({ x, z, rot, rad, y0 });
    },
    tree(x, z, y0, s) {
      trunks.push({ x, z, y0, s });
      crowns.push({ x, z, y: y0 + 3.0 * s, s: 1.5 * s });
      crowns.push({ x: x + 0.6 * s, z: z + 0.3 * s, y: y0 + 2.5 * s, s: 1.05 * s });
      crowns.push({ x: x - 0.5 * s, z: z - 0.4 * s, y: y0 + 2.7 * s, s: 1.1 * s });
    },
    build(group) {
      const m4 = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const e = new THREE.Euler();
      const v = new THREE.Vector3();
      const sc = new THREE.Vector3();
      const tyre = new THREE.CylinderGeometry(1, 1, 1, 16).rotateX(Math.PI / 2);
      const wm = new THREE.InstancedMesh(tyre, M.rubber, wheels.length);
      wheels.forEach((w, i) => {
        e.set(0, w.rot, 0);
        q.setFromEuler(e);
        m4.compose(v.set(w.x, w.y0 + w.rad, w.z), q, sc.set(w.rad, w.rad, 0.24));
        wm.setMatrixAt(i, m4);
      });
      const hub = new THREE.InstancedMesh(tyre, M.steel, wheels.length);
      wheels.forEach((w, i) => {
        e.set(0, w.rot, 0);
        q.setFromEuler(e);
        m4.compose(v.set(w.x, w.y0 + w.rad, w.z), q, sc.set(w.rad * 0.55, w.rad * 0.55, 0.26));
        hub.setMatrixAt(i, m4);
      });
      const crownGeo = new THREE.IcosahedronGeometry(1, 1);
      const cm = new THREE.InstancedMesh(crownGeo, M.foliage, crowns.length);
      crowns.forEach((c, i) => {
        e.set(c.x * 0.3, c.z * 0.7, 0);
        q.setFromEuler(e);
        m4.compose(v.set(c.x, c.y, c.z), q, sc.set(c.s, c.s * 0.85, c.s));
        cm.setMatrixAt(i, m4);
      });
      const trunkGeo = new THREE.CylinderGeometry(0.12, 0.18, 1, 8).translate(0, 0.5, 0);
      const tm = new THREE.InstancedMesh(trunkGeo, M.bark, trunks.length);
      trunks.forEach((t, i) => {
        m4.compose(v.set(t.x, t.y0, t.z), q.identity(), sc.set(t.s, 2.8 * t.s, t.s));
        tm.setMatrixAt(i, m4);
      });
      for (const m of [wm, hub, cm, tm]) {
        m.castShadow = true;
        m.receiveShadow = true;
        group.add(m);
      }
    },
  };
}

// ------------------------------------------------------------------ scene
export function buildCityScene(world, scene, renderer) {
  const M = makeMaterials();
  const city = world.city;
  const street = new THREE.Group();
  street.name = 'city-street';
  const shell = new THREE.Group();
  shell.name = 'city-shell';
  const signs = [];

  const kit = new Kit(M);
  buildGround(world, kit);
  for (const s of city.solids) solidBuilding(kit, s);
  for (const b of city.buildings) buildBuilding(kit, M, b, signs, street);
  const inst = makeInstances(M);
  for (const p of city.props) buildProp(kit, M, p, inst);
  inst.build(street);
  const meshes = kit.build(street, { cast: true, receive: true });
  const far = new Kit(M);
  buildSurroundings(world, far);
  far.build(shell, { cast: false, receive: true });
  scene.add(street, shell);

  // sky, environment and lights (as in the tower scene)
  const sky = new Sky();
  sky.scale.setScalar(9000);
  const u = sky.material.uniforms;
  u.turbidity.value = 2.6;
  u.rayleigh.value = 2.2;
  u.mieCoefficient.value = 0.003;
  u.mieDirectionalG.value = 0.82;
  if (u.cloudCoverage) u.cloudCoverage.value = 0.35;
  const sunDir = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - 34), THREE.MathUtils.degToRad(world.def?.sun ?? 215));
  u.sunPosition.value.copy(sunDir);
  scene.add(sky);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  scene.environment = pmrem.fromScene(room, 0.04).texture;
  scene.environmentIntensity = 0.5;
  room.dispose?.();
  pmrem.dispose();
  const hemi = new THREE.HemisphereLight('#e7ecf3', '#6a625a', 0.75);
  const sun = new THREE.DirectionalLight('#ffe4bd', 2.8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 360;
  sun.shadow.bias = -0.0009;
  sun.shadow.normalBias = 0.03;
  scene.add(hemi, sun, sun.target);
  const fills = [0, 1, 2, 3].map(() => {
    const l = new THREE.PointLight('#fff1dc', 0, 9, 2);
    scene.add(l);
    return l;
  });

  let shadowExt = 0;
  return {
    floors: [{ group: street, meshes, level: 0 }],
    shell,
    sky,
    materials: M,
    sunDir,
    update(level, look, px, py, pz, indoor = false) {
      const all = look === 'overview';
      street.visible = look !== 'xray';
      shell.visible = look !== 'xray';
      const target = all ? new THREE.Vector3(0, 0, 0) : new THREE.Vector3(px, py, pz);
      sun.target.position.copy(target);
      sun.position.copy(target).addScaledVector(sunDir, 180);
      const ext = all ? 80 : 34;
      if (shadowExt !== ext) {
        shadowExt = ext;
        sun.shadow.camera.left = sun.shadow.camera.bottom = -ext;
        sun.shadow.camera.right = sun.shadow.camera.top = ext;
        sun.shadow.camera.updateProjectionMatrix();
      }
      // interior lights only when you are inside a building
      const gx = Math.round(px / 6) * 6;
      const gz = Math.round(pz / 6) * 6;
      const offs = [[0, 0], [6, 0], [0, 6], [6, 6]];
      fills.forEach((l, i) => {
        l.intensity = !all && indoor ? 3.0 : 0;
        l.position.set(gx + offs[i][0] - 3, CEIL - 0.25, gz + offs[i][1] - 3);
      });
    },
    setShadows(on, size = 2048) {
      sun.castShadow = on;
      if (on && sun.shadow.mapSize.x !== size) {
        sun.shadow.mapSize.set(size, size);
        sun.shadow.map?.dispose();
        sun.shadow.map = null;
      }
    },
  };
}

// ------------------------------------------------------------------ X-ray look for the city
// Every collider as a see-through box with bright edges, per storey; solid blocks stay faint.
export function buildCityXray(world, scene) {
  const groups = world.floors.map((f) => {
    const g = new THREE.Group();
    const walls = new BoxBatch();
    const props = new BoxBatch();
    const blocks = new BoxBatch();
    for (const b of f.colliders) {
      if (b.solid) blocks.box(b.x0, b.y0, b.z0, b.x1, Math.min(b.y1, 14), b.z1);
      else if (b.kind === 'furn') props.box(b.x0, b.y0, b.z0, b.x1, b.y1, b.z1);
      else walls.box(b.x0, b.y0, b.z0, b.x1, b.y1, b.z1);
    }
    const mk = (batch, color, opacity, lineOpacity) => {
      if (!batch.count) return;
      const mesh = new THREE.Mesh(batch.geometry(), new THREE.MeshLambertMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide }));
      const line = new THREE.LineSegments(batch.edgeGeometry(), new THREE.LineBasicMaterial({ color: mixHex(color, '#ffffff', 0.5), transparent: true, opacity: lineOpacity, depthWrite: false }));
      mesh.renderOrder = 1;
      line.renderOrder = 2;
      g.add(mesh, line);
    };
    mk(walls, '#64748b', 0.42, 0.95);
    mk(props, '#475569', 0.3, 0.6);
    mk(blocks, '#334155', 0.22, 0.45);
    g.visible = false;
    scene.add(g);
    return { group: g, level: f.level };
  });
  const shellGroup = new THREE.Group();
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#0b0d10' }));
  ground.position.y = -0.03;
  shellGroup.add(ground);
  const grid = new THREE.GridHelper(Math.max(world.hx, world.hz) * 2 + 40, 80, '#3a3a3a', '#1c1c1c');
  grid.position.y = 0.01;
  shellGroup.add(grid);
  const slabs = new BoxBatch();
  for (const r0 of world.roofRects) slabs.box(r0.x0, STOREY - 0.3, r0.z0, r0.x1, STOREY, r0.z1);
  const slabMesh = new THREE.Mesh(slabs.geometry(), new THREE.MeshLambertMaterial({ color: '#2a2a2a', transparent: true, opacity: 0.35, depthWrite: false }));
  shellGroup.add(slabMesh);
  shellGroup.visible = false;
  scene.add(shellGroup);
  return {
    floors: groups,
    shell: { shell: shellGroup },
    setStyle(current, look) {
      for (const fv of groups) fv.group.visible = look === 'xray' && Math.abs(fv.level - current) <= 1;
    },
  };
}
