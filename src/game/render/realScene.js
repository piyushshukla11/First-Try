// The realistic building: textured floors, plastered walls with skirting and door frames, suspended
// ceilings with light panels, concrete fire stairs, a glass curtain wall, sky, plaza and city.
import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Kit } from './kit.js';
import { makeMaterials, floorMaterial, wallMaterial } from './materials.js';
import { buildFurniture, plant } from './furniture.js';
import { rectMinus } from './geom.js';
import { pieceBox } from '../layout/process.js';
import { STAIRS, localRect, holeRect, toWorld } from '../layout/stairs.js';
import { columnPositions } from '../world/world.js';
import { HX, HZ, STOREY, CEIL_H, WALL_H, WALL_T, DOOR_H, ST } from '../constants.js';

const contains = (a, b) => b.x0 >= a.x0 - 1e-6 && b.x1 <= a.x1 + 1e-6 && b.z0 >= a.z0 - 1e-6 && b.z1 <= a.z1 + 1e-6;

function buildFloor(world, f, M) {
  const group = new THREE.Group();
  group.name = `real-${f.level}`;
  const kit = new Kit(M);
  const base = f.base;
  const roof = f.level === world.roof;
  const kind = f.info.kind;
  const wallTop = base + (roof ? 3.0 : WALL_H);

  // ---------------------------------------------------------------- floor finishes
  for (const r of f.rooms) {
    const mat = floorMaterial(r, kind);
    let rects;
    if (r.type === 'stair') {
      const st = STAIRS.find((s) => s.roomId === r.id);
      rects = f.level === 0 ? [r] : [localRect(st, 0, ST.land, 0, ST.wid)];
    } else rects = rectMinus(r, f.rooms.filter((o) => o !== r && contains(r, o)));
    for (const q of rects) kit.floor(mat, q.x0, q.z0, q.x1, q.z1, base + 0.004);
  }

  // ---------------------------------------------------------------- walls, skirting, stripes
  for (const p of f.pieces) {
    const b = pieceBox(p, base);
    const mat = p.types.has('lift') ? 'steel' : wallMaterial(p.types);
    kit.box(mat, b.x0, base, b.z0, b.x1, wallTop, b.z1);
    const e = 0.012;
    kit.box('skirting', b.x0 - (p.axis === 'z' ? e : 0), base, b.z0 - (p.axis === 'x' ? e : 0), b.x1 + (p.axis === 'z' ? e : 0), base + 0.09, b.z1 + (p.axis === 'x' ? e : 0));
    if (p.types.has('stair')) {
      kit.box('safety_red', b.x0 - (p.axis === 'z' ? e : 0), base + 1.0, b.z0 - (p.axis === 'x' ? e : 0), b.x1 + (p.axis === 'z' ? e : 0), base + 1.1, b.z1 + (p.axis === 'x' ? e : 0));
    }
  }
  // lintels + door frames
  const liftIdx = f.rooms.findIndex((r) => r.type === 'lift');
  for (const d of f.doors) {
    const h = WALL_T / 2;
    const lo = d.p - d.w / 2;
    const hi = d.p + d.w / 2;
    const types = new Set([f.rooms[d.a]?.type, f.rooms[d.b]?.type].filter(Boolean));
    const mat = wallMaterial(types);
    const isLift = d.a === liftIdx || d.b === liftIdx;
    const fm = isLift ? 'chrome' : 'frame';
    const t = h + 0.02;
    if (d.axis === 'x') {
      kit.box(mat, lo, base + DOOR_H, d.c - h, hi, wallTop, d.c + h);
      kit.box(fm, lo - 0.06, base, d.c - t, lo, base + DOOR_H + 0.06, d.c + t);
      kit.box(fm, hi, base, d.c - t, hi + 0.06, base + DOOR_H + 0.06, d.c + t);
      kit.box(fm, lo, base + DOOR_H, d.c - t, hi, base + DOOR_H + 0.06, d.c + t);
    } else {
      kit.box(mat, d.c - h, base + DOOR_H, lo, d.c + h, wallTop, hi);
      kit.box(fm, d.c - t, base, lo - 0.06, d.c + t, base + DOOR_H + 0.06, lo);
      kit.box(fm, d.c - t, base, hi, d.c + t, base + DOOR_H + 0.06, hi + 0.06);
      kit.box(fm, d.c - t, base + DOOR_H, lo, d.c + t, base + DOOR_H + 0.06, hi);
    }
    if (isLift && d.axis === 'x') {
      // brushed steel lift doors (open), call panel
      kit.box('steel', lo - 0.55, base, d.c + 0.07, lo, base + DOOR_H, d.c + 0.1);
      kit.box('steel', hi, base, d.c + 0.07, hi + 0.55, base + DOOR_H, d.c + 0.1);
      kit.box('plastic_black', hi + 0.2, base + 1.0, d.c - h - 0.02, hi + 0.32, base + 1.25, d.c - h);
      kit.box('led_green', hi + 0.24, base + 1.15, d.c - h - 0.026, hi + 0.28, base + 1.19, d.c - h - 0.02);
    }
  }

  // ---------------------------------------------------------------- stair cores
  for (const b of f.extra) {
    if (b.render === 'sep') kit.box('concrete', b.x0, b.y0, b.z0, b.x1, b.y1 - 0.01, b.z1);
    if (b.render === 'rail') {
      kit.box('steel', b.x0, b.y0 + 0.95, b.z0, b.x1, b.y0 + 1.0, b.z1);
      kit.box('steel', b.x0, b.y0 + 0.5, b.z0, b.x1, b.y0 + 0.53, b.z1);
      const alongX = b.x1 - b.x0 > b.z1 - b.z0;
      for (const k of [0, 0.5, 1]) {
        const x = alongX ? b.x0 + (b.x1 - b.x0) * k : (b.x0 + b.x1) / 2;
        const z = alongX ? (b.z0 + b.z1) / 2 : b.z0 + (b.z1 - b.z0) * k;
        kit.box('steel', x - 0.025, b.y0, z - 0.025, x + 0.025, b.y0 + 1.0, z + 0.025);
      }
    }
  }
  for (const st of STAIRS) {
    if (!roof) {
      for (let k = 0; k < ST.risers; k++) {
        const u0 = ST.land + k * ST.tread;
        for (const [lane, top] of [[ST.laneA, base + (k + 1) * ST.rise], [ST.laneB, base + ST.risers * ST.rise + (ST.risers - k) * ST.rise]]) {
          const a = localRect(st, u0, u0 + ST.tread, lane[0], lane[1]);
          kit.box('concrete', a.x0, top - 0.3, a.z0, a.x1, top, a.z1);
          // contrasting nosing on the edge you step onto
          const nose = lane === ST.laneA ? localRect(st, u0, u0 + 0.04, lane[0], lane[1]) : localRect(st, u0 + ST.tread - 0.04, u0 + ST.tread, lane[0], lane[1]);
          kit.box('metal_black', nose.x0, top - 0.005, nose.z0, nose.x1, top + 0.004, nose.z1);
        }
      }
      const l = localRect(st, ST.flightEnd, ST.len, 0, ST.wid);
      kit.box('concrete', l.x0, base + 1.5, l.z0, l.x1, base + 1.8, l.z1);
      kit.floor('concrete_floor', l.x0, l.z0, l.x1, l.z1, base + 1.803);
    } else {
      const r = localRect(st, 0, ST.len, 0, ST.wid);
      kit.box('concrete', r.x0 - 0.06, base + 3.0, r.z0 - 0.06, r.x1 + 0.06, base + 3.2, r.z1 + 0.06);
    }
    if (f.level > 0) {
      // slab edge around the shaft opening
      const h = holeRect(st);
      kit.box('concrete', h.x0, base - 0.6, h.z0, h.x1, base, h.z0 + 0.06);
      kit.box('concrete', h.x0, base - 0.6, h.z1 - 0.06, h.x1, base, h.z1);
      const u16 = localRect(st, ST.land, ST.land + 0.06, 0, ST.wid);
      kit.box('concrete', u16.x0, base - 0.6, u16.z0, u16.x1, base, u16.z1);
    }
    // EXIT sign hanging over the stair entrance
    const c = toWorld(st, 0.15, ST.wid / 2);
    const across = Math.abs(st.vx) > 0.5;
    kit.box('exit_sign', c.x - (across ? 0.2 : 0.03), base + 2.45, c.z - (across ? 0.03 : 0.2), c.x + (across ? 0.2 : 0.03), base + 2.62, c.z + (across ? 0.03 : 0.2));
    kit.box('metal_black', c.x - 0.01, base + 2.62, c.z - 0.01, c.x + 0.01, base + (roof ? 3.0 : CEIL_H), c.z + 0.01);
  }
  if (roof) kit.box('concrete', -1.66, base + 3.0, -1.66, 1.66, base + 3.2, 1.66);

  // ---------------------------------------------------------------- ceiling + lights
  if (!roof) {
    const ceil = rectMinus({ x0: -HX, x1: HX, z0: -HZ, z1: HZ }, STAIRS.map(holeRect));
    for (const q of ceil) {
      kit.floor('ceiling', q.x0, q.z0, q.x1, q.z1, base + CEIL_H, true);
      // the structural slab above the ceiling: a thick occluder so sunlight can't leak between storeys
      kit.box('concrete_dark', q.x0, base + CEIL_H + 0.02, q.z0, q.x1, base + STOREY - 0.006, q.z1, 'ny');
    }
    for (const r of f.rooms) {
      if (r.type === 'stair') continue;
      const w = r.x1 - r.x0;
      const d = r.z1 - r.z0;
      const corridor = r.type === 'corridor';
      const nx = Math.max(1, Math.round(w / (corridor ? 4 : 3.2)));
      const nz = Math.max(1, Math.round(d / (corridor ? 4 : 3.2)));
      for (let i = 0; i < nx; i++) {
        for (let j = 0; j < nz; j++) {
          const cx = r.x0 + ((i + 0.5) * w) / nx;
          const cz = r.z0 + ((j + 0.5) * d) / nz;
          if (f.rooms.some((o) => o !== r && contains(r, o) && cx > o.x0 && cx < o.x1 && cz > o.z0 && cz < o.z1)) continue;
          const [hx, hz] = r.type === 'lift' ? [0.4, 0.4] : w > d ? [0.6, 0.3] : [0.3, 0.6];
          kit.box('light_panel', cx - hx, base + CEIL_H - 0.012, cz - hz, cx + hx, base + CEIL_H - 0.001, cz + hz);
        }
      }
    }
    // planters in the core hall
    for (const [x, z] of [[-3.4, -9.0], [3.4, -9.0], [-3.4, 9.0], [3.4, 9.0]]) plant(kit, x, base, z);
  }

  buildFurniture(kit, f.furniture);
  const meshes = kit.build(group, { cast: true, receive: true });
  return { group, meshes, level: f.level };
}

function buildShell(world, M, group) {
  const roof = world.roof;
  const kit = new Kit(M);
  const t = 0.03;
  for (let L = 0; L < roof; L++) {
    const y0 = L * STOREY;
    const y1 = y0 + CEIL_H;
    // glass from floor to ceiling, opaque spandrel from ceiling to the next floor
    kit.box('glass', -HX, y0, -HZ - t, HX, y1, -HZ);
    kit.box('glass', -HX, y0, HZ, HX, y1, HZ + t);
    kit.box('glass', -HX - t, y0, -HZ, -HX, y1, HZ);
    kit.box('glass', HX, y0, -HZ, HX + t, y1, HZ);
    const s0 = y1;
    const s1 = (L + 1) * STOREY;
    kit.box('spandrel', -HX - 0.12, s0, -HZ - 0.12, HX + 0.12, s1, -HZ);
    kit.box('spandrel', -HX - 0.12, s0, HZ, HX + 0.12, s1, HZ + 0.12);
    kit.box('spandrel', -HX - 0.12, s0, -HZ, -HX, s1, HZ);
    kit.box('spandrel', HX, s0, -HZ, HX + 0.12, s1, HZ);
  }
  // roof parapet with coping
  const ry = roof * STOREY;
  for (const [x0, z0, x1, z1] of [[-HX - 0.12, -HZ - 0.12, HX + 0.12, -HZ + 0.15], [-HX - 0.12, HZ - 0.15, HX + 0.12, HZ + 0.12], [-HX - 0.12, -HZ, -HX + 0.15, HZ], [HX - 0.15, -HZ, HX + 0.12, HZ]]) {
    kit.box('concrete', x0, ry, z0, x1, ry + 1.05, z1);
    kit.box('mullion', x0 - 0.02, ry + 1.05, z0 - 0.02, x1 + 0.02, ry + 1.12, z1 + 0.02);
  }
  // ground-floor plinth and a canopy over the entrance
  kit.box('spandrel', -HX - 0.12, -0.6, -HZ - 0.12, HX + 0.12, 0, HZ + 0.12);
  kit.box('mullion', -11, 3.3, -HZ - 3.2, 11, 3.5, -HZ);
  // plaza + streets
  kit.floor('pavers', -70, -55, 70, 55, -0.02);
  for (const [x0, z0, x1, z1] of [[-700, -700, 700, -55], [-700, 55, 700, 700], [-700, -55, -70, 55], [70, -55, 700, 55]]) kit.floor('asphalt', x0, z0, x1, z1, -0.06);
  for (const z of [-63, 63]) for (let x = -300; x < 300; x += 6) kit.box('lane', x, -0.05, z - 0.08, x + 3, -0.04, z + 0.08);
  for (const x of [-78, 78]) for (let z = -300; z < 300; z += 6) kit.box('lane', x - 0.08, -0.05, z, x + 0.08, -0.04, z + 3);
  for (const [x, z] of [[-40, -40], [40, -40], [-40, 40], [40, 40], [-55, 0], [55, 0], [0, 45]]) plant(kit, x, -0.02, z, 2.2);
  // context city (window facades, some lit)
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 170; i++) {
    const a = rnd() * Math.PI * 2;
    const r = 95 + rnd() * 320;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (Math.abs(x) < 90 && Math.abs(z) < 72) continue;
    const w = 14 + rnd() * 26;
    const d = 14 + rnd() * 26;
    const h = Math.round((10 + rnd() * rnd() * 110) / 3.5) * 3.5;
    kit.box('city', x - w / 2, 0, z - d / 2, x + w / 2, h, z + d / 2, 'py');
    kit.floor('city_roof', x - w / 2, z - d / 2, x + w / 2, z + d / 2, h);
  }
  kit.build(group, { cast: false, receive: true });

  // columns + mullions (instanced)
  const m4 = new THREE.Matrix4();
  const cols = columnPositions();
  const col = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, STOREY - 0.3, 0.5), M.column, cols.length * roof);
  let k = 0;
  for (let L = 0; L < roof; L++) for (const [x, z] of cols) col.setMatrixAt(k++, m4.makeTranslation(x, L * STOREY + (STOREY - 0.3) / 2, z));
  col.castShadow = true;
  col.receiveShadow = true;
  group.add(col);
  const mp = [];
  for (let x = -HX; x <= HX + 1e-6; x += 1.6) mp.push([x, -HZ - 0.05], [x, HZ + 0.05]);
  for (let z = -HZ + 1.6; z < HZ - 1e-6; z += 1.6) mp.push([-HX - 0.05, z], [HX + 0.05, z]);
  const mul = new THREE.InstancedMesh(new THREE.BoxGeometry(0.07, STOREY, 0.12), M.mullion, mp.length * roof);
  k = 0;
  for (let L = 0; L < roof; L++) for (const [x, z] of mp) mul.setMatrixAt(k++, m4.makeTranslation(x, L * STOREY + STOREY / 2, z));
  group.add(mul);
}

export function buildRealScene(world, scene, renderer) {
  const M = makeMaterials();
  const floors = world.floors.map((f) => buildFloor(world, f, M));
  for (const fl of floors) scene.add(fl.group);
  const shell = new THREE.Group();
  buildShell(world, M, shell);
  scene.add(shell);

  // sky with sun + clouds, and an environment map made from it for reflections
  const sky = new Sky();
  sky.scale.setScalar(9000);
  const u = sky.material.uniforms;
  u.turbidity.value = 2.6;
  u.rayleigh.value = 2.2;
  u.mieCoefficient.value = 0.003;
  u.mieDirectionalG.value = 0.82;
  if (u.cloudCoverage) u.cloudCoverage.value = 0.35;
  const sunDir = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - 24), THREE.MathUtils.degToRad(215));
  u.sunPosition.value.copy(sunDir);
  scene.add(sky);
  // neutral studio-style environment for interior reflections/fill (the sky one makes rooms cold and blue)
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  scene.environment = pmrem.fromScene(room, 0.04).texture;
  scene.environmentIntensity = 0.42;
  room.dispose?.();
  pmrem.dispose();

  // lights: sky/ground fill, low sun with shadows, a few interior lights that follow the player
  const hemi = new THREE.HemisphereLight('#e9e4da', '#5d5650', 0.55);
  const sun = new THREE.DirectionalLight('#ffe1b5', 2.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = sun.shadow.camera.bottom = -34;
  sun.shadow.camera.right = sun.shadow.camera.top = 34;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 320;
  sun.shadow.bias = -0.0009;
  sun.shadow.normalBias = 0.025;
  scene.add(hemi, sun, sun.target);
  const fills = [0, 1, 2, 3].map(() => {
    const l = new THREE.PointLight('#fff1dc', 3.2, 9, 2);
    scene.add(l);
    return l;
  });

  let castLevel = -1;
  return {
    floors,
    shell,
    sky,
    materials: M,
    sunDir,
    // which floors to draw, which cast shadows, where the sun + fill lights sit
    update(level, look, px, py, pz) {
      const all = look === 'overview';
      for (const fl of floors) fl.group.visible = look !== 'xray' && (all || Math.abs(fl.level - level) <= 1);
      if (level !== castLevel) {
        castLevel = level;
        for (const fl of floors) for (const m of fl.meshes) m.castShadow = fl.level === level && !m.material.transparent;
      }
      const target = all ? new THREE.Vector3(0, 14, 0) : new THREE.Vector3(px, py, pz);
      sun.target.position.copy(target);
      sun.position.copy(target).addScaledVector(sunDir, 160);
      const ext = all ? 60 : 26;
      if (sun.shadow.camera.right !== ext) {
        sun.shadow.camera.left = sun.shadow.camera.bottom = -ext;
        sun.shadow.camera.right = sun.shadow.camera.top = ext;
        sun.shadow.camera.updateProjectionMatrix();
      }
      // interior fill lights on a 6 m grid around the player, just under the ceiling
      const by = level * STOREY + CEIL_H - 0.25;
      const gx = Math.round(px / 6) * 6;
      const gz = Math.round(pz / 6) * 6;
      const offs = [[0, 0], [6, 0], [0, 6], [6, 6]];
      fills.forEach((l, i) => {
        l.intensity = !all && level < world.roof ? 3.2 : 0; // keep the light count fixed (no shader recompiles)
        l.position.set(gx + offs[i][0] - 3, by, gz + offs[i][1] - 3);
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
