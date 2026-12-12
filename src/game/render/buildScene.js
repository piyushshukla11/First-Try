// Builds the X-ray architectural scene. Every floor is a handful of merged meshes
// (one per colour), so the whole 9-level building draws in a few dozen calls.
import * as THREE from 'three';
import { BoxBatch, mixHex, rectMinus } from './geom.js';
import { HX, HZ, STOREY, SLAB_T, CEIL_H, WALL_H, WALL_T, DOOR_H, ST, TYPES, PALETTE } from '../constants.js';
import { pieceBox, isOpen } from '../layout/process.js';
import { STAIRS, localRect, holeRect } from '../layout/stairs.js';
import { columnPositions } from '../world/world.js';

function makeMeshes(group, batches, kind, opts = {}) {
  const meshes = [];
  for (const [color, batch] of batches) {
    if (!batch.count) continue;
    const mat = new THREE.MeshLambertMaterial({
      color,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
      emissive: opts.emissive ? color : '#000000',
    });
    const mesh = new THREE.Mesh(batch.geometry(), mat);
    mat.userData.base = new THREE.Color(color);
    mesh.userData.kind = kind;
    mesh.renderOrder = opts.order ?? 1;
    group.add(mesh);
    let line = null;
    if (batch.lines.length && opts.edges !== false) {
      const lmat = new THREE.LineBasicMaterial({ color: mixHex(color, '#ffffff', 0.55), transparent: true, opacity: 0.9, depthWrite: false });
      line = new THREE.LineSegments(batch.edgeGeometry(), lmat);
      line.renderOrder = (opts.order ?? 1) + 1;
      group.add(line);
    }
    meshes.push({ mesh, line, kind });
  }
  return meshes;
}

const get = (map, key) => {
  if (!map.has(key)) map.set(key, new BoxBatch());
  return map.get(key);
};

function buildFloor(world, f) {
  const group = new THREE.Group();
  group.name = `floor-${f.level}`;
  const roof = f.level === world.roof;
  const base = f.base;
  const wallH = roof ? 3.0 : WALL_H;

  const walls = new Map();
  for (const p of f.pieces) {
    const b = pieceBox(p, base);
    get(walls, p.color).box(b.x0, base, b.z0, b.x1, base + wallH, b.z1);
  }
  for (const d of f.doors) {
    const color = TYPES[f.rooms[d.a]?.type]?.color || '#aaaaaa';
    const h = WALL_T / 2;
    const [x0, x1, z0, z1] = d.axis === 'x' ? [d.p - d.w / 2, d.p + d.w / 2, d.c - h, d.c + h] : [d.c - h, d.c + h, d.p - d.w / 2, d.p + d.w / 2];
    get(walls, color).box(x0, base + DOOR_H, z0, x1, base + wallH, z1);
  }
  for (const b of f.extra) {
    if (b.render) get(walls, b.color).box(b.x0, b.y0, b.z0, b.x1, b.render === 'rail' ? b.y0 + 1.0 : b.y1 - 0.02, b.z1);
  }

  const furn = new Map();
  for (const it of f.furniture) get(furn, it.color).box(it.x0, it.y0, it.z0, it.x1, it.y1, it.z1);

  const tints = new Map();
  for (const r of f.rooms) get(tints, TYPES[r.type]?.color || '#888888').quad(r.x0, r.z0, r.x1, r.z1, base + 0.012);

  // ceiling light panels
  const lights = new BoxBatch();
  if (!roof) {
    for (const r of f.rooms) {
      if (r.type === 'stair' || r.type === 'lift') continue;
      const w = r.x1 - r.x0;
      const d = r.z1 - r.z0;
      const nx = Math.max(1, Math.round(w / 3.6));
      const nz = Math.max(1, Math.round(d / 3.6));
      for (let i = 0; i < nx; i++) {
        for (let j = 0; j < nz; j++) {
          const cx = r.x0 + ((i + 0.5) * w) / nx;
          const cz = r.z0 + ((j + 0.5) * d) / nz;
          lights.box(cx - 0.6, base + CEIL_H - 0.03, cz - 0.15, cx + 0.6, base + CEIL_H - 0.01, cz + 0.15, false);
        }
      }
    }
  }

  // stairs: two real flights per storey + the half landing
  const stairs = new BoxBatch();
  if (!roof) {
    for (const st of STAIRS) {
      for (let k = 0; k < ST.risers; k++) {
        const u0 = ST.land + k * ST.tread;
        const u1 = u0 + ST.tread;
        const a = localRect(st, u0, u1, ST.laneA[0], ST.laneA[1]);
        const ta = base + (k + 1) * ST.rise;
        stairs.box(a.x0, ta - 0.32, a.z0, a.x1, ta, a.z1);
        const b = localRect(st, u0, u1, ST.laneB[0], ST.laneB[1]);
        const tb = base + ST.risers * ST.rise + (ST.risers - k) * ST.rise;
        stairs.box(b.x0, tb - 0.32, b.z0, b.x1, tb, b.z1);
      }
      const l = localRect(st, ST.flightEnd, ST.len, 0, ST.wid);
      stairs.box(l.x0, base + 1.5, l.z0, l.x1, base + 1.8, l.z1);
    }
  } else {
    // stair-house and lift-room roofs
    for (const st of STAIRS) {
      const r = localRect(st, 0, ST.len, 0, ST.wid);
      stairs.box(r.x0 - 0.06, base + 3.0, r.z0 - 0.06, r.x1 + 0.06, base + 3.15, r.z1 + 0.06);
    }
    stairs.box(-1.66, base + 3.0, -1.66, 1.66, base + 3.15, 1.66);
  }

  // lift doors (brushed grey, open) with a light frame
  const liftDoors = new BoxBatch();
  const liftFrame = new BoxBatch();
  const liftIdx = f.rooms.findIndex((r) => r.type === 'lift');
  for (const d of f.doors.filter((dd) => dd.a === liftIdx || dd.b === liftIdx)) {
    if (d.axis !== 'x') continue;
    const z = d.c;
    const lo = d.p - d.w / 2;
    const hi = d.p + d.w / 2;
    liftDoors.box(lo - 0.55, base, z + 0.07, lo, base + DOOR_H, z + 0.11, false);
    liftDoors.box(hi, base, z + 0.07, hi + 0.55, base + DOOR_H, z + 0.11, false);
    liftFrame.box(lo - 0.08, base, z - 0.1, lo, base + DOOR_H + 0.08, z + 0.02);
    liftFrame.box(hi, base, z - 0.1, hi + 0.08, base + DOOR_H + 0.08, z + 0.02);
    liftFrame.box(lo - 0.08, base + DOOR_H, z - 0.1, hi + 0.08, base + DOOR_H + 0.08, z + 0.02);
  }

  const parts = {
    walls: makeMeshes(group, walls, 'walls', { order: 3 }),
    furn: makeMeshes(group, furn, 'furn', { order: 2 }),
    tints: makeMeshes(group, tints, 'tints', { order: 1, edges: false }),
    lights: makeMeshes(group, new Map([['#f5f5f5', lights]]), 'lights', { emissive: true, edges: false, order: 2 }),
    stairs: makeMeshes(group, new Map([['#bdbdbd', stairs]]), 'stairs', { order: 2 }),
    lift: [
      ...makeMeshes(group, new Map([['#9ca3af', liftDoors]]), 'liftDoors', { order: 3, edges: false }),
      ...makeMeshes(group, new Map([['#e5e5e5', liftFrame]]), 'liftFrame', { order: 3 }),
    ],
  };
  return { group, parts, level: f.level, state: null };
}

function buildShell(world, scene) {
  const shell = new THREE.Group();
  const roof = world.roof;
  // slabs (instanced): ground slab is whole, every other level has the two stair shafts cut out
  const plate = { x0: -HX, x1: HX, z0: -HZ, z1: HZ };
  const holed = rectMinus(plate, STAIRS.map(holeRect));
  const slabMat = new THREE.MeshLambertMaterial({ color: PALETTE.slab, transparent: true, opacity: 0.62, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 });
  const groundB = new BoxBatch();
  groundB.box(-HX, -SLAB_T, -HZ, HX, 0, HZ);
  const holedB = new BoxBatch();
  for (const r of holed) holedB.box(r.x0, -SLAB_T, r.z0, r.x1, 0, r.z1);
  const slab0 = new THREE.Mesh(groundB.geometry(), slabMat);
  const slabs = new THREE.InstancedMesh(holedB.geometry(), slabMat, roof);
  const m = new THREE.Matrix4();
  for (let L = 1; L <= roof; L++) slabs.setMatrixAt(L - 1, m.makeTranslation(0, L * STOREY, 0));
  slabs.renderOrder = 0;
  slab0.renderOrder = 0;
  shell.add(slab0, slabs);
  const slabEdges = new BoxBatch();
  for (let L = 0; L <= roof; L++) {
    slabEdges.box(-HX, L * STOREY - SLAB_T, -HZ, HX, L * STOREY, HZ);
    if (L > 0) for (const h of STAIRS.map(holeRect)) slabEdges.box(h.x0, L * STOREY - SLAB_T, h.z0, h.x1, L * STOREY, h.z1);
  }
  const slabLineMat = new THREE.LineBasicMaterial({ color: '#d4d4d4', transparent: true, opacity: 0.55, depthWrite: false });
  shell.add(new THREE.LineSegments(slabEdges.edgeGeometry(), slabLineMat));

  // curtain wall glass + mullions + slab bands; parapet on the roof
  const glass = new BoxBatch();
  const bands = new BoxBatch();
  const parapet = new BoxBatch();
  const t = 0.04;
  for (let L = 0; L < roof; L++) {
    const y0 = L * STOREY;
    const y1 = y0 + STOREY - SLAB_T;
    glass.box(-HX, y0, -HZ - t, HX, y1, -HZ, false);
    glass.box(-HX, y0, HZ, HX, y1, HZ + t, false);
    glass.box(-HX - t, y0, -HZ, -HX, y1, HZ, false);
    glass.box(HX, y0, -HZ, HX + t, y1, HZ, false);
  }
  for (let L = 0; L <= roof; L++) {
    const y = L * STOREY;
    bands.box(-HX - 0.08, y - SLAB_T, -HZ - 0.08, HX + 0.08, y, -HZ + 0.02, false);
    bands.box(-HX - 0.08, y - SLAB_T, HZ - 0.02, HX + 0.08, y, HZ + 0.08, false);
    bands.box(-HX - 0.08, y - SLAB_T, -HZ, -HX + 0.02, y, HZ, false);
    bands.box(HX - 0.02, y - SLAB_T, -HZ, HX + 0.08, y, HZ, false);
  }
  const ry = roof * STOREY;
  parapet.box(-HX, ry, -HZ - 0.2, HX, ry + 1.1, -HZ + 0.05);
  parapet.box(-HX, ry, HZ - 0.05, HX, ry + 1.1, HZ + 0.2);
  parapet.box(-HX - 0.2, ry, -HZ, -HX + 0.05, ry + 1.1, HZ);
  parapet.box(HX - 0.05, ry, -HZ, HX + 0.2, ry + 1.1, HZ);
  const glassMat = new THREE.MeshLambertMaterial({ color: '#dbeafe', transparent: true, opacity: 0.14, depthWrite: false, side: THREE.DoubleSide });
  const glassMesh = new THREE.Mesh(glass.geometry(), glassMat);
  glassMesh.renderOrder = 5;
  const bandMat = new THREE.MeshLambertMaterial({ color: '#d4d4d4', transparent: true, opacity: 0.8 });
  const parapetMat = new THREE.MeshLambertMaterial({ color: '#737373', transparent: true, opacity: 0.85 });
  shell.add(glassMesh, new THREE.Mesh(bands.geometry(), bandMat), new THREE.Mesh(parapet.geometry(), parapetMat));
  shell.add(new THREE.LineSegments(parapet.edgeGeometry(), slabLineMat));

  // mullions (instanced)
  const mpos = [];
  for (let x = -HX; x <= HX + 1e-6; x += 1.6) {
    mpos.push([x, -HZ]);
    mpos.push([x, HZ]);
  }
  for (let z = -HZ + 1.6; z < HZ - 1e-6; z += 1.6) {
    mpos.push([-HX, z]);
    mpos.push([HX, z]);
  }
  const mullGeo = new THREE.BoxGeometry(0.07, STOREY - SLAB_T, 0.07);
  const mullMat = new THREE.MeshLambertMaterial({ color: '#e5e5e5', transparent: true, opacity: 0.75 });
  const mull = new THREE.InstancedMesh(mullGeo, mullMat, mpos.length * roof);
  let k = 0;
  for (let L = 0; L < roof; L++) for (const [x, z] of mpos) mull.setMatrixAt(k++, m.makeTranslation(x, L * STOREY + (STOREY - SLAB_T) / 2, z));
  shell.add(mull);

  // columns (instanced)
  const cols = columnPositions();
  const colGeo = new THREE.BoxGeometry(0.5, STOREY - SLAB_T, 0.5);
  const colMat = new THREE.MeshLambertMaterial({ color: PALETTE.column });
  const colMesh = new THREE.InstancedMesh(colGeo, colMat, cols.length * roof);
  k = 0;
  for (let L = 0; L < roof; L++) for (const [x, z] of cols) colMesh.setMatrixAt(k++, m.makeTranslation(x, L * STOREY + (STOREY - SLAB_T) / 2, z));
  shell.add(colMesh);

  // foundation, ground grid, context city
  const found = new THREE.Mesh(new THREE.BoxGeometry(2 * HX + 2, 1.4, 2 * HZ + 2), new THREE.MeshLambertMaterial({ color: '#0c0c0c' }));
  found.position.y = -SLAB_T - 0.7;
  shell.add(found);
  const grid = new THREE.GridHelper(900, 180, '#3a3a3a', '#1c1c1c');
  grid.position.y = -0.06;
  shell.add(grid);
  const city = new BoxBatch();
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 140; i++) {
    const a = rnd() * Math.PI * 2;
    const r = 75 + rnd() * 230;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const w = 12 + rnd() * 26;
    const d = 12 + rnd() * 26;
    const h = 8 + rnd() * rnd() * 90;
    city.box(x - w / 2, 0, z - d / 2, x + w / 2, h, z + d / 2);
  }
  const cityMesh = new THREE.Mesh(city.geometry(), new THREE.MeshLambertMaterial({ color: '#0e0e0e' }));
  const cityLines = new THREE.LineSegments(city.edgeGeometry(), new THREE.LineBasicMaterial({ color: '#525252', transparent: true, opacity: 0.5 }));
  shell.add(cityMesh, cityLines);
  for (const o of [glassMesh, found, grid, cityMesh, cityLines]) o.visible = false;
  scene.add(shell);
  return { shell, slabMat, glassMat };
}

const STYLES = {
  // walls, wallEdges, furniture, furnitureEdges, floor tint, stairs
  xray: [
    [0.42, 0.9, 0.3, 0.7, 0.2, 0.7],
    [0.16, 0.35, 0.08, 0.2, 0.08, 0.3],
  ],
  overview: [
    [0.3, 0.75, 0.15, 0.35, 0.14, 0.5],
    [0.2, 0.5, 0.08, 0.2, 0.1, 0.35],
  ],
};

export function buildScene(world, scene) {
  const floors = world.floors.map((f) => buildFloor(world, f));
  for (const fv of floors) scene.add(fv.group);
  const shell = buildShell(world, scene);

  // In solid mode wall bodies go dark so the light edge lines still read crisply.
  const setMat = (mat, opacity, solid, darken = 1) => {
    if (mat.userData.base) mat.color.copy(mat.userData.base).multiplyScalar(solid ? darken : 1);
    const transparent = !solid;
    if (mat.transparent !== transparent || mat.depthWrite !== solid) {
      mat.transparent = transparent;
      mat.depthWrite = solid;
      mat.needsUpdate = true;
    }
    mat.opacity = solid ? 1 : opacity;
  };

  // look: 'xray' (see-through walls), 'solid' (opaque walls, for fights), 'overview' (whole building)
  function setStyle(current, look) {
    if (look === 'none') {
      for (const fv of floors) {
        fv.group.visible = false;
        fv.state = 'none';
      }
      return;
    }
    for (const fv of floors) {
      const d = Math.abs(fv.level - current);
      const key = `${look}:${look === 'overview' ? 0 : Math.min(d, 2)}`;
      if (fv.state === key) continue;
      fv.state = key;
      const visible = look === 'overview' || d <= 1;
      fv.group.visible = visible;
      if (!visible) continue;
      const solid = look === 'solid';
      const s = solid ? [1, 0.9, 1, 0.75, 0.25, 1] : STYLES[look][look === 'overview' ? 0 : Math.min(d, 1)];
      for (const p of fv.parts.walls) {
        setMat(p.mesh.material, s[0], solid, 0.38);
        if (p.line) p.line.material.opacity = s[1];
      }
      for (const p of fv.parts.furn) {
        setMat(p.mesh.material, s[2], solid, 0.3);
        if (p.line) p.line.material.opacity = s[3];
      }
      for (const p of fv.parts.tints) setMat(p.mesh.material, s[4], false);
      for (const p of fv.parts.stairs) {
        setMat(p.mesh.material, s[5], solid, 0.45);
        if (p.line) p.line.material.opacity = s[1];
      }
      for (const p of fv.parts.lift) setMat(p.mesh.material, 0.9, solid);
      for (const p of fv.parts.lights) setMat(p.mesh.material, d === 0 || look === 'overview' ? 0.95 : 0.4, false);
    }
    const solidSlab = look === 'solid';
    setMat(shell.slabMat, look === 'overview' ? 0.35 : 0.62, solidSlab);
  }

  return { floors, shell, setStyle };
}

export { isOpen };
