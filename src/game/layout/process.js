// Turns a floor's room list into a playable floor: trimmed rooms, doors, walls, furniture,
// colliders and a reachability grid in which every free spot is connected to the spawn.
import { HX, HZ, GRID, NX, NZ, WALL_T, WALL_H, DOOR_W, RADIUS, STOREY, TYPES, ST } from '../constants.js';
import { STAIRS, localRect } from './stairs.js';

const EPS = 1e-6;
export const isOpen = (r) => !!(r.open || TYPES[r.type]?.open);
export const areaOf = (r) => (r.x1 - r.x0) * (r.z1 - r.z0);
const contains = (a, b) => b.x0 >= a.x0 - EPS && b.x1 <= a.x1 + EPS && b.z0 >= a.z0 - EPS && b.z1 <= a.z1 + EPS;
const overlaps = (a, b) => a.x0 < b.x1 - EPS && b.x0 < a.x1 - EPS && a.z0 < b.z1 - EPS && b.z0 < a.z1 - EPS;
const expand = (r, m) => ({ x0: r.x0 - m, z0: r.z0 - m, x1: r.x1 + m, z1: r.z1 + m });

// ---------------------------------------------------------------- overlaps
// Partially overlapping rooms are trimmed: the cut that loses the least area wins.
// Stairs and lift cores are never cut. Full containment is kept (an en-suite inside a bedroom).
export function trimOverlaps(rooms) {
  const fixed = (r) => r.type === 'stair' || r.type === 'lift';
  for (let guard = 0; guard < 500; guard++) {
    let changed = false;
    for (let i = 0; i < rooms.length && !changed; i++) {
      for (let j = i + 1; j < rooms.length && !changed; j++) {
        const a = rooms[i];
        const b = rooms[j];
        if (!overlaps(a, b) || contains(a, b) || contains(b, a)) continue;
        const options = [];
        for (const [v, o] of [[a, b], [b, a]]) {
          if (fixed(v)) continue;
          const cuts = [];
          if (o.x0 > v.x0) cuts.push({ ...v, x1: o.x0 });
          if (o.x1 < v.x1) cuts.push({ ...v, x0: o.x1 });
          if (o.z0 > v.z0) cuts.push({ ...v, z1: o.z0 });
          if (o.z1 < v.z1) cuts.push({ ...v, z0: o.z1 });
          for (const c of cuts) if (c.x1 - c.x0 > 0.5 && c.z1 - c.z0 > 0.5) options.push({ v, c, loss: areaOf(v) - areaOf(c) });
        }
        if (!options.length) continue;
        options.sort((p, q) => p.loss - q.loss);
        const { v, c } = options[0];
        Object.assign(v, { x0: c.x0, x1: c.x1, z0: c.z0, z1: c.z1 });
        changed = true;
      }
    }
    if (!changed) break;
  }
  return rooms.filter((r) => r.x1 - r.x0 > 0.5 && r.z1 - r.z0 > 0.5);
}

// ---------------------------------------------------------------- grid helpers
export const cellIndex = (x, z) => {
  const i = Math.floor((x + HX) / GRID);
  const j = Math.floor((z + HZ) / GRID);
  if (i < 0 || j < 0 || i >= NX || j >= NZ) return -1;
  return j * NX + i;
};
export const cellX = (c) => -HX + ((c % NX) + 0.5) * GRID;
export const cellZ = (c) => -HZ + (Math.floor(c / NX) + 0.5) * GRID;

// Each cell holds the index of the smallest room covering it.
export function labelGrid(rooms) {
  const lab = new Int16Array(NX * NZ).fill(-1);
  const order = rooms.map((r, i) => i).sort((a, b) => areaOf(rooms[b]) - areaOf(rooms[a]));
  for (const k of order) {
    const r = rooms[k];
    const i0 = Math.max(0, Math.ceil((r.x0 + HX) / GRID - 0.5));
    const i1 = Math.min(NX - 1, Math.floor((r.x1 + HX) / GRID - 0.5));
    const j0 = Math.max(0, Math.ceil((r.z0 + HZ) / GRID - 0.5));
    const j1 = Math.min(NZ - 1, Math.floor((r.z1 + HZ) / GRID - 0.5));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) lab[j * NX + i] = k;
  }
  return lab;
}

function labelAt(lab, x, z) {
  if (x <= -HX || x >= HX || z <= -HZ || z >= HZ) return -2;
  const c = cellIndex(x, z);
  return c < 0 ? -2 : lab[c];
}

// Rasterise collider boxes, inflated by the character radius, into a blocked-cell grid.
export function rasterBlocked(boxes, inflate) {
  const g = new Uint8Array(NX * NZ);
  for (const b of boxes) {
    const i0 = Math.max(0, Math.ceil((b.x0 - inflate + HX) / GRID - 0.5));
    const i1 = Math.min(NX - 1, Math.floor((b.x1 + inflate + HX) / GRID - 0.5));
    const j0 = Math.max(0, Math.ceil((b.z0 - inflate + HZ) / GRID - 0.5));
    const j1 = Math.min(NZ - 1, Math.floor((b.z1 + inflate + HZ) / GRID - 0.5));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) g[j * NX + i] = 1;
  }
  // the facade line itself
  for (let i = 0; i < NX; i++) {
    for (let j = 0; j < NZ; j++) {
      const x = -HX + (i + 0.5) * GRID;
      const z = -HZ + (j + 0.5) * GRID;
      if (x < -HX + inflate || x > HX - inflate || z < -HZ + inflate || z > HZ - inflate) g[j * NX + i] = 1;
    }
  }
  return g;
}

export function flood(blocked, start) {
  const reach = new Uint8Array(NX * NZ);
  if (start < 0 || blocked[start]) return reach;
  const q = new Int32Array(NX * NZ);
  let h = 0;
  let t = 0;
  q[t++] = start;
  reach[start] = 1;
  while (h < t) {
    const c = q[h++];
    const i = c % NX;
    const n = [i > 0 ? c - 1 : -1, i < NX - 1 ? c + 1 : -1, c - NX, c + NX];
    for (const m of n) {
      if (m < 0 || m >= NX * NZ || reach[m] || blocked[m]) continue;
      reach[m] = 1;
      q[t++] = m;
    }
  }
  return reach;
}

function unreachedComponents(blocked, reach) {
  const seen = new Uint8Array(NX * NZ);
  const comps = [];
  for (let c = 0; c < NX * NZ; c++) {
    if (blocked[c] || reach[c] || seen[c]) continue;
    const cells = [c];
    seen[c] = 1;
    for (let k = 0; k < cells.length; k++) {
      const d = cells[k];
      const i = d % NX;
      for (const m of [i > 0 ? d - 1 : -1, i < NX - 1 ? d + 1 : -1, d - NX, d + NX]) {
        if (m < 0 || m >= NX * NZ || seen[m] || blocked[m] || reach[m]) continue;
        seen[m] = 1;
        cells.push(m);
      }
    }
    comps.push(cells);
  }
  return comps.sort((a, b) => b.length - a.length);
}

// ---------------------------------------------------------------- doors
const SIDE = {
  n: (r) => ({ axis: 'x', c: r.z1, a: r.x0, b: r.x1, nx: 0, nz: 1 }),
  s: (r) => ({ axis: 'x', c: r.z0, a: r.x0, b: r.x1, nx: 0, nz: -1 }),
  e: (r) => ({ axis: 'z', c: r.x1, a: r.z0, b: r.z1, nx: 1, nz: 0 }),
  w: (r) => ({ axis: 'z', c: r.x0, a: r.z0, b: r.z1, nx: -1, nz: 0 }),
};
const onEdge = (e, p) => (e.axis === 'x' ? [p, e.c] : [e.c, p]);

// Runs along each edge of a room where the inside is the room itself and the outside is one neighbour.
function edgeRuns(room, idx, lab) {
  const runs = [];
  for (const side of ['n', 's', 'e', 'w']) {
    const e = SIDE[side](room);
    let cur = null;
    for (let p = e.a + 0.05; p < e.b - 0.01; p += 0.1) {
      const [px, pz] = onEdge(e, p);
      const inside = labelAt(lab, px - e.nx * 0.25, pz - e.nz * 0.25);
      const outside = labelAt(lab, px + e.nx * 0.25, pz + e.nz * 0.25);
      const key = inside === idx && outside !== idx ? outside : null;
      if (cur && cur.key === key) cur.b = p;
      else {
        if (cur) runs.push(cur);
        cur = key !== null ? { key, a: p, b: p, side, e } : null;
      }
    }
    if (cur) runs.push(cur);
  }
  for (const r of runs) {
    r.a -= 0.05;
    r.b += 0.05;
    r.len = r.b - r.a;
  }
  return runs;
}

function makeDoor(run, p, roomIdx) {
  return { axis: run.e.axis, c: run.e.c, p, w: DOOR_W, a: roomIdx, b: run.key, auto: false };
}

function placeDoors(rooms, lab) {
  const doors = [];
  const need = DOOR_W + 0.3;
  rooms.forEach((r, idx) => {
    if (isOpen(r) || r.type === 'stair') return;
    let runs = edgeRuns(r, idx, lab).filter((run) => run.len >= need && run.key >= 0);
    runs = runs.filter((run) => !['stair', 'lift'].includes(rooms[run.key].type));
    if (r.doorSide) runs = runs.filter((run) => run.side === r.doorSide);
    if (!runs.length) return;
    const score = (run) => {
      const n = rooms[run.key];
      const pi = r.pref ? r.pref.indexOf(n.id) : -1;
      if (pi >= 0) return 1000 - pi;
      if (isOpen(n)) return 500;
      if (n.flat && n.flat === r.flat && n.type === 'living') return 200; // free space inside the same unit
      if (r.flat && n.flat && n.flat !== r.flat) return 0; // never into a neighbour's flat
      return 10; // through a wall, last resort
    };
    runs.sort((a, b) => score(b) - score(a) || b.len - a.len);
    const best = runs[0];
    if (score(best) === 0) return;
    const mid = (best.a + best.b) / 2;
    // Large rooms on an open area get extra doors: more routes through the building.
    const big = areaOf(r) > 55 && isOpen(rooms[best.key]) && !r.flat;
    if (big && best.len >= 9) {
      doors.push(makeDoor(best, best.a + best.len * 0.25, idx));
      doors.push(makeDoor(best, best.a + best.len * 0.75, idx));
    } else doors.push(makeDoor(best, mid, idx));
    if (big) {
      for (const run of runs.slice(1)) {
        if (run.side !== best.side && isOpen(rooms[run.key]) && run.len >= 2.5) {
          doors.push(makeDoor(run, (run.a + run.b) / 2, idx));
          break;
        }
      }
    }
  });
  return doors;
}

// ---------------------------------------------------------------- walls
export function wallPieces(rooms, doors) {
  const lines = new Map();
  rooms.forEach((r) => {
    if (isOpen(r)) return;
    const color = TYPES[r.type]?.color || '#aaaaaa';
    const prio = TYPES[r.type]?.safety ? 3 : r.type === 'lift' ? 2 : 1;
    for (const side of ['n', 's', 'e', 'w']) {
      if (r.openSide === side) continue;
      const e = SIDE[side](r);
      if (e.axis === 'x' && Math.abs(Math.abs(e.c) - HZ) < EPS) continue; // facade handles the plate edge
      if (e.axis === 'z' && Math.abs(Math.abs(e.c) - HX) < EPS) continue;
      const key = `${e.axis}:${e.c.toFixed(3)}`;
      if (!lines.has(key)) lines.set(key, { axis: e.axis, c: e.c, ivs: [] });
      lines.get(key).ivs.push({ a: e.a, b: e.b, color, prio, type: r.type });
    }
  });
  const pieces = [];
  for (const { axis, c, ivs } of lines.values()) {
    const bps = [...new Set(ivs.flatMap((iv) => [iv.a, iv.b]))].sort((p, q) => p - q);
    let segs = [];
    for (let k = 0; k < bps.length - 1; k++) {
      const p = bps[k];
      const q = bps[k + 1];
      const mid = (p + q) / 2;
      const cover = ivs.filter((iv) => iv.a <= mid && iv.b >= mid);
      if (!cover.length) continue;
      cover.sort((x, y) => y.prio - x.prio);
      const types = new Set(cover.map((cv) => cv.type));
      const last = segs[segs.length - 1];
      if (last && Math.abs(last.b - p) < EPS && last.color === cover[0].color) {
        last.b = q;
        types.forEach((t) => last.types.add(t));
      } else segs.push({ a: p, b: q, color: cover[0].color, types, doorA: false, doorB: false });
    }
    for (const d of doors) {
      if (d.axis !== axis || Math.abs(d.c - c) > 1e-3) continue;
      const lo = d.p - d.w / 2;
      const hi = d.p + d.w / 2;
      const next = [];
      for (const s of segs) {
        if (hi <= s.a || lo >= s.b) {
          next.push(s);
          continue;
        }
        if (lo > s.a + 0.02) next.push({ ...s, b: lo, doorB: true });
        if (hi < s.b - 0.02) next.push({ ...s, a: hi, doorA: true });
      }
      segs = next;
    }
    for (const s of segs) pieces.push({ axis, c, ...s });
  }
  return pieces;
}

export function pieceBox(p, base) {
  const h = WALL_T / 2;
  const a = p.a - (p.doorA ? 0 : h);
  const b = p.b + (p.doorB ? 0 : h);
  const box = p.axis === 'x' ? { x0: a, x1: b, z0: p.c - h, z1: p.c + h } : { x0: p.c - h, x1: p.c + h, z0: a, z1: b };
  return { ...box, y0: base, y1: base + WALL_H, kind: 'wall', color: p.color };
}

// ---------------------------------------------------------------- furniture
const F = (n, a, b, h, how = 'wall', extra = {}) => ({ n, a, b, h, how, ...extra });

function catalogue(r) {
  const w = r.x1 - r.x0;
  const d = r.z1 - r.z0;
  const A = w * d;
  const L = Math.max(w, d);
  const S = Math.min(w, d);
  switch (r.type) {
    case 'bedroom':
      return r.master
        ? [F('Bed', 1.8, 2.1, 0.55), F('Wardrobe', 1.8, 0.6, 2.0), F('Side table', 0.5, 0.45, 0.5)]
        : [F('Bed', 1.4, 2.0, 0.55), F('Wardrobe', 1.2, 0.6, 2.0), F('Desk', 1.0, 0.5, 0.75)];
    case 'living':
      return [F('Sofa', 2.2, 0.9, 0.8), F('TV unit', 1.8, 0.45, 0.5), F('Dining table', 1.6, 0.9, 0.75, 'center'), F('Armchair', 0.9, 0.9, 0.8)];
    case 'kitchen':
      return A > 40
        ? [F('Counter', 3.0, 0.7, 0.9), F('Counter', 3.0, 0.7, 0.9), F('Prep island', 2.4, 1.0, 0.9, 'grid', { aisle: [2.2, 2.2] })]
        : [F('Counter', 2.4, 0.6, 0.9), F('Counter', 1.6, 0.6, 0.9), F('Fridge', 0.7, 0.7, 1.9)];
    case 'bath':
      if (A > 30) return [F('WC', 0.9, 1.4, 2.0), F('WC', 0.9, 1.4, 2.0), F('WC', 0.9, 1.4, 2.0), F('Basins', 2.4, 0.55, 0.85), F('Basins', 2.4, 0.55, 0.85)];
      return [F('Toilet', 0.45, 0.7, 0.8), F('Basin', 0.6, 0.45, 0.85)];
    case 'hotel':
      return [F('Bed', 1.6, 2.0, 0.55), F('Desk', 1.2, 0.55, 0.75), F('Wardrobe', 1.0, 0.6, 2.0)];
    case 'office':
      if (A > 60) return [F('Desk', 1.6, 0.8, 0.75, 'grid', { aisle: [1.4, 1.6] })];
      return [F('Desk', 1.6, 0.8, 0.75), F('Cabinet', 1.0, 0.45, 1.2)];
    case 'meeting':
      return [F('Meeting table', Math.min(L - 3, 4.5), Math.min(S - 3, 1.4), 0.75, 'center', { long: true })];
    case 'retail':
      return [F('Counter', 2.4, 0.7, 1.0), F('Shelving', 2.4, 0.5, 1.6, 'grid', { aisle: [1.8, 1.8] })];
    case 'cafe':
      return [F('Counter', 3.0, 0.7, 1.0), F('Table', 0.8, 0.8, 0.75, 'grid', { aisle: [1.4, 1.4] })];
    case 'lounge':
      if (r.id === 'pool') return [F('Pool', w - 4, d - 5, 0.5, 'center', { solid: true })];
      return [F('Sofa', 2.4, 0.9, 0.8), F('Sofa', 2.4, 0.9, 0.8), F('Sofa', 2.4, 0.9, 0.8), F('Low table', 1.0, 0.6, 0.45, 'grid', { aisle: [3.0, 3.0] })];
    case 'server':
      return [F('Rack', 0.6, 2.4, 2.1, 'grid', { aisle: [1.3, 1.6] })];
    case 'service':
      return [F('Shelving', 1.8, 0.5, 1.8), F('Shelving', 1.8, 0.5, 1.8), F('Shelving', 1.8, 0.5, 1.8)];
    case 'firecontrol':
      return [F('Fire panel', 2.4, 0.5, 1.8, 'wall', { red: true }), F('Desk', 1.6, 0.8, 0.75, 'center')];
    case 'lobby':
      if (r.id === 'hall') return [];
      return [F('Reception desk', 3.2, 0.9, 1.1, 'center'), F('Bench', 2.0, 0.6, 0.45, 'grid', { aisle: [4.5, 4.5] })];
    case 'roof':
      return [F('Plant unit', 3.0, 2.0, 1.8, 'grid', { aisle: [6.5, 6.0] })];
    default:
      return [];
  }
}

function furnish(rooms, doors, base, lab, fixedBoxes) {
  const items = [];
  const zones = doors.map((d) => {
    const half = d.w / 2;
    const r = d.axis === 'x' ? { x0: d.p - half, x1: d.p + half, z0: d.c, z1: d.c } : { x0: d.c, x1: d.c, z0: d.p - half, z1: d.p + half };
    return expand(r, 0.9);
  });
  for (const st of STAIRS) zones.push(expand(localRect(st, -2.0, 0.1, 0, ST.wid), 0.4)); // stair landing approach
  zones.push(expand({ x0: -2, x1: 2, z0: -7, z1: -3 }, 0.2)); // spawn clearance
  const children = (r) => rooms.filter((o) => o !== r && contains(r, o));

  // A gap between furniture and a wall or other furniture is either closed (< 0.15 m)
  // or wide enough to walk through (>= 0.8 m): never a slot a character can snag in.
  const narrow = (a, b) => {
    const dx = Math.max(b.x0 - a.x1, a.x0 - b.x1);
    const dz = Math.max(b.z0 - a.z1, a.z0 - b.z1);
    const gap = dx > 0 && dz > 0 ? Math.hypot(dx, dz) : Math.max(dx, dz);
    return gap > 0.15 && gap < 0.8;
  };
  const ok = (rect, r, kids) => {
    if (rect.x0 < r.x0 + 0.08 || rect.x1 > r.x1 - 0.08 || rect.z0 < r.z0 + 0.08 || rect.z1 > r.z1 - 0.08) return false;
    for (const k of kids) if (overlaps(rect, expand(k, 0.12)) || narrow(rect, k)) return false;
    for (const z of zones) if (overlaps(rect, z)) return false;
    for (const it of items) if (overlaps(rect, expand(it, 0.08)) || narrow(rect, it)) return false;
    for (const b of fixedBoxes) if (overlaps(rect, expand(b, 0.08)) || narrow(rect, b)) return false;
    const g = [rect.x0 - r.x0, r.x1 - rect.x1, rect.z0 - r.z0, r.z1 - rect.z1];
    if (g.some((v) => v > 0.2 && v < 0.85)) return false;
    // never straddle a wall of another room
    for (const [x, z] of [[rect.x0, rect.z0], [rect.x1, rect.z0], [rect.x0, rect.z1], [rect.x1, rect.z1], [(rect.x0 + rect.x1) / 2, (rect.z0 + rect.z1) / 2]]) {
      const l = labelAt(lab, Math.min(Math.max(x, r.x0 + 0.01), r.x1 - 0.01), Math.min(Math.max(z, r.z0 + 0.01), r.z1 - 0.01));
      if (l !== rooms.indexOf(r)) return false;
    }
    return true;
  };

  rooms.forEach((r, idx) => {
    const list = catalogue(r);
    if (!list.length) return;
    const kids = children(r);
    const myDoors = doors.filter((d) => d.a === idx || d.b === idx);
    const dp = myDoors[0] ? (myDoors[0].axis === 'x' ? [myDoors[0].p, myDoors[0].c] : [myDoors[0].c, myDoors[0].p]) : [(r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2];
    const sides = ['n', 's', 'e', 'w'].map((s) => SIDE[s](r));
    sides.sort((e1, e2) => {
      const m1 = onEdge(e1, (e1.a + e1.b) / 2);
      const m2 = onEdge(e2, (e2.a + e2.b) / 2);
      return Math.hypot(m2[0] - dp[0], m2[1] - dp[1]) - Math.hypot(m1[0] - dp[0], m1[1] - dp[1]);
    });
    // fx/fz: the direction the item faces (into the room for wall items), used to model it
    const add = (rect, f, fx = 0, fz = 1) => items.push({ ...rect, y0: base, y1: base + f.h, h: f.h, name: f.n, room: idx, type: r.type, fx, fz, color: f.red ? '#dc2626' : '#d4d4d4', solid: !!f.solid });

    for (const f of list) {
      if (f.a <= 0.2 || f.b <= 0.2) continue;
      if (f.how === 'wall') {
        let placed = false;
        for (const e of sides) {
          if (placed) break;
          const inset = WALL_T / 2 + 0.03;
          const mid = (e.a + e.b) / 2;
          for (let k = 0; k < 60 && !placed; k++) {
            const off = Math.ceil(k / 2) * 0.3 * (k % 2 ? 1 : -1);
            const p = mid + off;
            if (p - f.a / 2 < e.a || p + f.a / 2 > e.b) continue;
            const inA = e.c - (e.axis === 'x' ? e.nz : e.nx) * inset;
            const inB = e.c - (e.axis === 'x' ? e.nz : e.nx) * (inset + f.b);
            const q0 = Math.min(inA, inB);
            const q1 = Math.max(inA, inB);
            const rect = e.axis === 'x' ? { x0: p - f.a / 2, x1: p + f.a / 2, z0: q0, z1: q1 } : { x0: q0, x1: q1, z0: p - f.a / 2, z1: p + f.a / 2 };
            if (ok(rect, r, kids)) {
              add(rect, f, -e.nx, -e.nz);
              placed = true;
            }
          }
        }
      } else if (f.how === 'center') {
        const cx = (r.x0 + r.x1) / 2;
        const cz = (r.z0 + r.z1) / 2;
        const alongX = f.long ? r.x1 - r.x0 >= r.z1 - r.z0 : true;
        const ax = alongX ? f.a : f.b;
        const az = alongX ? f.b : f.a;
        for (let k = 0; k < 25; k++) {
          const ox = ((k % 5) - 2) * 0.6;
          const oz = (Math.floor(k / 5) - 2) * 0.6;
          const rect = { x0: cx + ox - ax / 2, x1: cx + ox + ax / 2, z0: cz + oz - az / 2, z1: cz + oz + az / 2 };
          if (ok(rect, r, kids)) {
            add(rect, f);
            break;
          }
        }
      } else if (f.how === 'grid') {
        const m = 1.3;
        const [gx, gz] = f.aisle;
        for (let x = r.x0 + m; x + f.a <= r.x1 - m; x += f.a + gx) {
          for (let z = r.z0 + m; z + f.b <= r.z1 - m; z += f.b + gz) {
            const rect = { x0: x, x1: x + f.a, z0: z, z1: z + f.b };
            if (ok(rect, r, kids)) add(rect, f, 0, Math.round((z - r.z0) / (f.b + gz)) % 2 ? -1 : 1);
          }
        }
      }
    }
  });
  return items;
}

// ---------------------------------------------------------------- reachability
const SPAWN = [0, -5];

function doorForComponent(comp, reach, pieces, lab, rooms) {
  const inComp = new Uint8Array(NX * NZ);
  for (const c of comp) inComp[c] = 1;
  let best = null;
  for (const p of pieces) {
    if (p.types.has('stair') || p.types.has('lift')) continue;
    const nx = p.axis === 'z' ? 1 : 0;
    const nz = p.axis === 'x' ? 1 : 0;
    let run = null;
    const flush = () => {
      if (!run) return;
      const len = run.b - run.a;
      if (len >= DOOR_W + 0.2) {
        const lab2 = labelAt(lab, ...(p.axis === 'x' ? [(run.a + run.b) / 2, p.c + run.sgn * 0.35] : [p.c + run.sgn * 0.35, (run.a + run.b) / 2]));
        const score = (lab2 >= 0 && isOpen(rooms[lab2]) ? 100 : 0) + len;
        if (!best || score > best.score) best = { score, p: (run.a + run.b) / 2, axis: p.axis, c: p.c, other: lab2 };
      }
      run = null;
    };
    for (let s = p.a + 0.1; s <= p.b - 0.1; s += 0.1) {
      const [x, z] = p.axis === 'x' ? [s, p.c] : [p.c, s];
      const c1 = cellIndex(x - nx * 0.35, z - nz * 0.35);
      const c2 = cellIndex(x + nx * 0.35, z + nz * 0.35);
      let sgn = 0;
      if (c1 >= 0 && c2 >= 0) {
        if (inComp[c1] && reach[c2]) sgn = 1;
        else if (inComp[c2] && reach[c1]) sgn = -1;
      }
      if (sgn && run && run.sgn === sgn) run.b = s;
      else {
        flush();
        if (sgn) run = { a: s, b: s, sgn };
      }
    }
    flush();
  }
  if (!best) return null;
  const mine = lab[comp[0]];
  return { axis: best.axis, c: best.c, p: best.p, w: DOOR_W, a: mine, b: best.other, auto: true };
}

export function processFloor(level, rawRooms, extraColliders) {
  const base = level * STOREY;
  const rooms = trimOverlaps(rawRooms.map((r) => ({ ...r })));
  const lab = labelGrid(rooms);
  const doors = placeDoors(rooms, lab);
  let pieces = wallPieces(rooms, doors);
  const standing = (b) => b.y0 < base + 1.8 && b.y1 > base + 0.1;
  const extra = extraColliders.filter(standing);
  let furniture = furnish(rooms, doors, base, lab, extra.filter((b) => b.kind !== 'facade'));
  const start = cellIndex(...SPAWN);
  const log = [];
  let blocked;
  let reach;
  let comps = [];
  for (let iter = 0; iter < 250; iter++) {
    blocked = rasterBlocked([...pieces.map((p) => pieceBox(p, base)), ...furniture, ...extra], RADIUS);
    reach = flood(blocked, start);
    comps = unreachedComponents(blocked, reach).filter((c) => c.length >= 4);
    if (!comps.length) break;
    let progress = false;
    for (const comp of comps) {
      const counts = new Map();
      for (const c of comp) counts.set(lab[c], (counts.get(lab[c]) || 0) + 1);
      const roomIdx = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
      let roomReached = false;
      for (let c = 0; c < NX * NZ && !roomReached; c++) if (reach[c] && lab[c] === roomIdx) roomReached = true;
      if (roomReached) {
        // a pocket cut off by furniture: drop the single item that walls it in the most
        const score = new Map();
        for (const c of comp) {
          const x = cellX(c);
          const z = cellZ(c);
          furniture.forEach((it, k) => {
            if (x > it.x0 - 0.7 && x < it.x1 + 0.7 && z > it.z0 - 0.7 && z < it.z1 + 0.7) score.set(k, (score.get(k) || 0) + 1);
          });
        }
        if (score.size) {
          const k = [...score.entries()].sort((a, b) => b[1] - a[1])[0][0];
          log.push(`removed ${furniture[k].name} in ${rooms[furniture[k].room]?.name} (it closed off a pocket)` + (globalThis.DBG ? ` comp@${cellX(comp[0]).toFixed(1)},${cellZ(comp[0]).toFixed(1)} n=${comp.length} item=${[furniture[k].x0, furniture[k].z0, furniture[k].x1, furniture[k].z1].map((v) => v.toFixed(2))}` : ''));
          furniture = furniture.filter((_, i) => i !== k);
          progress = true;
          break;
        }
      }
      const d = doorForComponent(comp, reach, pieces, lab, rooms);
      if (d) {
        log.push(`added door into ${rooms[d.a]?.name || 'pocket'} from ${rooms[d.b]?.name || '?'}`);
        doors.push(d);
        pieces = wallPieces(rooms, doors);
        furniture = furniture.filter((it) => !overlaps(it, expand({ x0: d.axis === 'x' ? d.p - 0.55 : d.c, x1: d.axis === 'x' ? d.p + 0.55 : d.c, z0: d.axis === 'x' ? d.c : d.p - 0.55, z1: d.axis === 'x' ? d.c : d.p + 0.55 }, 0.9)));
        progress = true;
        break;
      }
    }
    if (!progress) break;
  }

  // labels: above each room's front door (inside the room), otherwise at the room centre
  const labels = [];
  rooms.forEach((r, idx) => {
    if (r.type === 'lift') return;
    const d = doors.find((dd) => dd.a === idx) || doors.find((dd) => dd.b === idx);
    const text = r.type === 'living' && r.unit ? r.unit : r.name;
    if (d && !isOpen(r)) {
      const cx = (r.x0 + r.x1) / 2;
      const cz = (r.z0 + r.z1) / 2;
      const sgn = d.axis === 'x' ? Math.sign(cz - d.c) : Math.sign(cx - d.c);
      const [x, z] = d.axis === 'x' ? [d.p, d.c + sgn * 0.3] : [d.c + sgn * 0.3, d.p];
      labels.push({ text, x, y: base + 2.45, z, room: idx });
    } else {
      labels.push({ text, x: (r.x0 + r.x1) / 2, y: base + 2.6, z: (r.z0 + r.z1) / 2, room: idx });
    }
  });

  const unreachable = comps.reduce((a, c) => a + c.length, 0);
  return { level, base, rooms, lab, doors, pieces, furniture, extra, labels, reach, blocked, log, unreachable, spawn: SPAWN };
}
