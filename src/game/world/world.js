// The whole building as one physical world: every floor, the roof, both fire stairs and the lift.
import { HX, HZ, STOREY, NX, NZ, RADIUS, STEP_UP, ST } from '../constants.js';
import { LEVELS, ROOF_LEVEL, floorRooms } from '../layout/plan.js';
import { processFloor, pieceBox, cellIndex, cellX, cellZ } from '../layout/process.js';
import { STAIRS, toLocal, flightHeight, inHole, stairColliders, holeRect } from '../layout/stairs.js';

const HASH = 2; // spatial-hash cell (m)
const HNX = Math.ceil((2 * HX + 2) / HASH);
const HNZ = Math.ceil((2 * HZ + 2) / HASH);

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

export class World {
  constructor() {
    this.levels = LEVELS.length;
    this.roof = ROOF_LEVEL;
    this.stairs = STAIRS;
    this.floors = [];
    for (let L = 0; L < this.levels; L++) {
      const extra = [...facade(L), ...columns(L), ...stairColliders(L, ROOF_LEVEL)];
      const f = processFloor(L, floorRooms(L), extra);
      f.info = LEVELS[L];
      f.colliders = [...f.pieces.map((p) => pieceBox(p, f.base)), ...f.furniture.map((it) => ({ ...it, kind: 'furn' })), ...extra];
      f.hash = this.#hash(f.colliders);
      f.doorList = f.doors;
      this.floors.push(f);
    }
  }

  #hash(boxes) {
    const cells = Array.from({ length: HNX * HNZ }, () => []);
    boxes.forEach((b, k) => {
      const i0 = Math.max(0, Math.floor((b.x0 + HX + 1) / HASH));
      const i1 = Math.min(HNX - 1, Math.floor((b.x1 + HX + 1) / HASH));
      const j0 = Math.max(0, Math.floor((b.z0 + HZ + 1) / HASH));
      const j1 = Math.min(HNZ - 1, Math.floor((b.z1 + HZ + 1) / HASH));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) cells[j * HNX + i].push(k);
    });
    return cells;
  }

  floorOf(y) {
    return Math.max(0, Math.min(this.roof, Math.floor((y + 0.3) / STOREY)));
  }

  // Highest walkable surface at (x, z) that is no higher than a step above the feet.
  ground(x, z, y) {
    const lim = y + STEP_UP;
    let best = -Infinity;
    const inside = x > -HX && x < HX && z > -HZ && z < HZ;
    if (!inside) return 0;
    let hole = false;
    for (const st of STAIRS) {
      if (!inHole(st, x, z)) continue;
      hole = true;
      const { u, v } = toLocal(st, x, z);
      const h = flightHeight(u, v);
      if (h === null) continue;
      for (let n = 0; n < this.roof; n++) {
        const g = n * STOREY + h;
        if (g <= lim && g > best) best = g;
      }
    }
    for (let L = 0; L <= this.roof; L++) {
      if (L > 0 && hole) continue;
      const g = L * STOREY;
      if (g <= lim && g > best) best = g;
    }
    return best === -Infinity ? 0 : best;
  }

  *nearby(level, x, z, r) {
    const f = this.floors[level];
    if (!f) return;
    const i0 = Math.max(0, Math.floor((x - r + HX + 1) / HASH));
    const i1 = Math.min(HNX - 1, Math.floor((x + r + HX + 1) / HASH));
    const j0 = Math.max(0, Math.floor((z - r + HZ + 1) / HASH));
    const j1 = Math.min(HNZ - 1, Math.floor((z + r + HZ + 1) / HASH));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) for (const k of f.hash[j * HNX + i]) yield f.colliders[k];
  }

  // Push a circle out of every wall it overlaps, which makes it slide along walls.
  collide(p, r = RADIUS, phase = false) {
    const f = this.floorOf(p.y);
    const lo = p.y + 0.1;
    const hi = p.y + 1.8;
    for (let iter = 0; iter < 4; iter++) {
      let moved = false;
      for (let L = f - 1; L <= f + 1; L++) {
        for (const b of this.nearby(L, p.x, p.z, r + 0.1)) {
          if (phase && b.kind !== 'facade') continue;
          if (b.y1 <= lo || b.y0 >= hi) continue;
          const nx = Math.min(Math.max(p.x, b.x0), b.x1);
          const nz = Math.min(Math.max(p.z, b.z0), b.z1);
          const dx = p.x - nx;
          const dz = p.z - nz;
          const d2 = dx * dx + dz * dz;
          if (d2 >= r * r) continue;
          if (d2 > 1e-10) {
            const d = Math.sqrt(d2);
            p.x += (dx / d) * (r - d);
            p.z += (dz / d) * (r - d);
          } else {
            const pen = [p.x - b.x0 + r, b.x1 - p.x + r, p.z - b.z0 + r, b.z1 - p.z + r];
            const m = pen.indexOf(Math.min(...pen));
            if (m === 0) p.x = b.x0 - r;
            else if (m === 1) p.x = b.x1 + r;
            else if (m === 2) p.z = b.z0 - r;
            else p.z = b.z1 + r;
          }
          moved = true;
        }
      }
      if (!moved) break;
    }
  }

  // Near the edge of a doorway, nudge sideways toward the opening instead of catching on the frame.
  doorNudge(p, vx, vz, dt) {
    const f = this.floors[this.floorOf(p.y)];
    const speed = Math.hypot(vx, vz);
    if (speed < 0.1) return;
    for (const d of f.doors) {
      const across = d.axis === 'x' ? p.z - d.c : p.x - d.c;
      const off = d.axis === 'x' ? p.x - d.p : p.z - d.p;
      const vAcross = d.axis === 'x' ? vz : vx;
      if (Math.abs(across) > 0.75 || Math.abs(off) > d.w / 2 + RADIUS + 0.35) continue;
      if (vAcross * across > 0) continue; // moving away from the door line
      if (Math.abs(vAcross) < speed * 0.3) continue;
      const free = d.w / 2 - RADIUS - 0.04;
      if (Math.abs(off) <= free) continue;
      const push = Math.min(Math.abs(off) - free, speed * 1.2 * dt) * Math.sign(off);
      if (d.axis === 'x') p.x -= push;
      else p.z -= push;
    }
  }

  // First hit along a ray against walls, furniture, facade and slabs. Returns distance (maxT if nothing).
  raycast(ox, oy, oz, dx, dy, dz, maxT) {
    return this.raycastHit(ox, oy, oz, dx, dy, dz, maxT).t;
  }

  // Same, plus the surface normal of what was hit (for bullet holes).
  raycastHit(ox, oy, oz, dx, dy, dz, maxT) {
    const hit = { t: maxT, nx: 0, ny: 0, nz: 0 };
    let best = maxT;
    const y1 = oy + dy * maxT;
    const fa = this.floorOf(Math.min(oy, y1)) - 1;
    const fb = this.floorOf(Math.max(oy, y1)) + 1;
    for (let L = Math.max(0, fa); L <= Math.min(this.roof, fb); L++) {
      for (const b of this.floors[L].colliders) {
        const t = rayBox(ox, oy, oz, dx, dy, dz, b, best);
        if (t < best) {
          best = t;
          // which face: the axis whose slab entry set t
          const px = ox + dx * t;
          const py = oy + dy * t;
          const pz = oz + dz * t;
          const dists = [Math.abs(px - b.x0), Math.abs(px - b.x1), Math.abs(py - b.y0), Math.abs(py - b.y1), Math.abs(pz - b.z0), Math.abs(pz - b.z1)];
          const k = dists.indexOf(Math.min(...dists));
          hit.nx = k === 0 ? -1 : k === 1 ? 1 : 0;
          hit.ny = k === 2 ? -1 : k === 3 ? 1 : 0;
          hit.nz = k === 4 ? -1 : k === 5 ? 1 : 0;
        }
      }
    }
    // slabs (and the ground)
    if (Math.abs(dy) > 1e-6) {
      for (let L = 0; L <= this.roof; L++) {
        const py = L * STOREY - (L === 0 ? 0 : 0.15);
        const t = (py - oy) / dy;
        if (t <= 1e-4 || t >= best) continue;
        const x = ox + dx * t;
        const z = oz + dz * t;
        const inPlate = x > -HX && x < HX && z > -HZ && z < HZ;
        if (L === 0 || (inPlate && !STAIRS.some((st) => inHole(st, x, z)))) {
          best = t;
          hit.nx = 0;
          hit.nz = 0;
          hit.ny = dy < 0 ? 1 : -1;
        }
      }
    }
    hit.t = best;
    return hit;
  }

  isFree(level, x, z) {
    const c = cellIndex(x, z);
    return c >= 0 && this.floors[level].reach[c] === 1;
  }

  nearestFree(level, x, z, maxR = 40) {
    const reach = this.floors[level].reach;
    const c0 = cellIndex(Math.max(-HX + 0.1, Math.min(HX - 0.1, x)), Math.max(-HZ + 0.1, Math.min(HZ - 0.1, z)));
    if (c0 >= 0 && reach[c0]) return { x, z };
    const i0 = c0 % NX;
    const j0 = Math.floor(c0 / NX);
    for (let r = 1; r < maxR / 0.2; r++) {
      let best = null;
      let bd = Infinity;
      for (let j = j0 - r; j <= j0 + r; j++) {
        for (let i = i0 - r; i <= i0 + r; i++) {
          if (Math.max(Math.abs(i - i0), Math.abs(j - j0)) !== r) continue;
          if (i < 0 || j < 0 || i >= NX || j >= NZ) continue;
          const c = j * NX + i;
          if (!reach[c]) continue;
          const d = (i - i0) ** 2 + (j - j0) ** 2;
          if (d < bd) {
            bd = d;
            best = c;
          }
        }
      }
      if (best !== null) return { x: cellX(best), z: cellZ(best) };
    }
    return { x: 0, z: -5 };
  }

  randomFree(level, rnd = Math.random, avoidStairs = true) {
    const reach = this.floors[level].reach;
    for (let k = 0; k < 2000; k++) {
      const c = Math.floor(rnd() * NX * NZ);
      if (!reach[c]) continue;
      const x = cellX(c);
      const z = cellZ(c);
      if (avoidStairs && STAIRS.some((st) => inHole(st, x, z))) continue;
      return { x, z };
    }
    return { x: 0, z: -5 };
  }

  roomAt(level, x, z) {
    const f = this.floors[level];
    const c = cellIndex(x, z);
    if (c < 0) return null;
    const k = f.lab[c];
    return k >= 0 ? f.rooms[k] : null;
  }

  stairNear(x, y, z, reach = 2.2) {
    for (const st of STAIRS) {
      const { u, v } = toLocal(st, x, z);
      if (u > -reach && u < ST.land + 0.6 && v > -0.4 && v < ST.wid + 0.4) return st;
    }
    return null;
  }

  liftNear(x, z) {
    return x > -2.1 && x < 2.1 && z > -3.4 && z < 1.6;
  }

  holes() {
    return STAIRS.map(holeRect);
  }
}

export function rayBox(ox, oy, oz, dx, dy, dz, b, maxT) {
  let t0 = 0;
  let t1 = maxT;
  const axes = [
    [ox, dx, b.x0, b.x1],
    [oy, dy, b.y0, b.y1],
    [oz, dz, b.z0, b.z1],
  ];
  for (const [o, d, lo, hi] of axes) {
    if (Math.abs(d) < 1e-9) {
      if (o < lo || o > hi) return Infinity;
    } else {
      let ta = (lo - o) / d;
      let tb = (hi - o) / d;
      if (ta > tb) [ta, tb] = [tb, ta];
      if (ta > t0) t0 = ta;
      if (tb < t1) t1 = tb;
      if (t0 > t1) return Infinity;
    }
  }
  return t0 > 1e-4 ? t0 : Infinity;
}
