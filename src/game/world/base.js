// What every map's physical world shares: per-level colliders in a spatial hash, circle-vs-box
// collision with sliding, door nudging, ray casts, the reachability grid and spawn queries.
// A map subclass supplies the floors, stairs and walkable slabs (hasSlab).
import { STOREY, RADIUS, STEP_UP, ST } from '../constants.js';
import { toLocal, flightHeight, inHole, holeRect } from '../layout/stairs.js';

const HASH = 2; // spatial-hash cell (m)

export class BaseWorld {
  // grid: from makeGrid(); stairs: list of stair records (from/to storeys)
  init(grid, stairs, levels) {
    this.grid = grid;
    this.hx = grid.hx;
    this.hz = grid.hz;
    this.stairs = stairs;
    this.levels = levels;
    this.roof = levels - 1;
    this.hnx = Math.ceil((2 * this.hx + 2) / HASH);
    this.hnz = Math.ceil((2 * this.hz + 2) / HASH);
  }

  hashBoxes(boxes) {
    const { hnx, hnz, hx, hz } = this;
    const cells = Array.from({ length: hnx * hnz }, () => []);
    boxes.forEach((b, k) => {
      const i0 = Math.max(0, Math.floor((b.x0 + hx + 1) / HASH));
      const i1 = Math.min(hnx - 1, Math.floor((b.x1 + hx + 1) / HASH));
      const j0 = Math.max(0, Math.floor((b.z0 + hz + 1) / HASH));
      const j1 = Math.min(hnz - 1, Math.floor((b.z1 + hz + 1) / HASH));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) cells[j * hnx + i].push(k);
    });
    return cells;
  }

  floorOf(y) {
    return Math.max(0, Math.min(this.roof, Math.floor((y + 0.3) / STOREY)));
  }

  inStairHole(L, x, z) {
    for (const st of this.stairs) if (L > (st.from ?? 0) && L <= (st.to ?? this.roof) && inHole(st, x, z)) return true;
    return false;
  }

  // Is there a walkable slab on storey L at (x, z)? (Storey 0 is the ground everywhere.)
  hasSlab(L, x, z) {
    return L === 0;
  }

  // Highest walkable surface at (x, z) that is no higher than a step above the feet.
  ground(x, z, y) {
    const lim = y + STEP_UP;
    let best = -Infinity;
    for (const st of this.stairs) {
      if (!inHole(st, x, z)) continue;
      const { u, v } = toLocal(st, x, z);
      const h = flightHeight(u, v);
      if (h === null) continue;
      for (let n = st.from ?? 0; n < (st.to ?? this.roof); n++) {
        const g = n * STOREY + h;
        if (g <= lim && g > best) best = g;
      }
    }
    for (let L = 0; L <= this.roof; L++) {
      const g = L * STOREY;
      if (g > lim || g <= best) continue;
      if (this.hasSlab(L, x, z)) best = g;
    }
    return best === -Infinity ? 0 : best;
  }

  *nearby(level, x, z, r) {
    const f = this.floors[level];
    if (!f) return;
    const { hnx, hnz, hx, hz } = this;
    const i0 = Math.max(0, Math.floor((x - r + hx + 1) / HASH));
    const i1 = Math.min(hnx - 1, Math.floor((x + r + hx + 1) / HASH));
    const j0 = Math.max(0, Math.floor((z - r + hz + 1) / HASH));
    const j1 = Math.min(hnz - 1, Math.floor((z + r + hz + 1) / HASH));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) for (const k of f.hash[j * hnx + i]) yield f.colliders[k];
  }

  // Push a circle out of every wall it overlaps, which makes it slide along walls.
  collide(p, r = RADIUS, phase = false) {
    const f = this.floorOf(p.y);
    const lo = p.y + 0.1;
    const hi = p.y + 1.8;
    for (let iter = 0; iter < 4; iter++) {
      let moved = false;
      // ability walls first, the building last: when squeezed between the two, the building wins
      for (let L = f - 2; L <= f + 1; L++) {
        for (const b of L === f - 2 ? this.dynamic || [] : this.nearby(L, p.x, p.z, r + 0.1)) {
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
    // never leave the site
    p.x = Math.max(-this.hx + r, Math.min(this.hx - r, p.x));
    p.z = Math.max(-this.hz + r, Math.min(this.hz - r, p.z));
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
      for (const b of this.rayCandidates(L, ox, oz, dx, dz, best)) {
        const t = rayBox(ox, oy, oz, dx, dy, dz, b, best);
        if (t < best) {
          best = t;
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
    // walls raised by abilities
    for (const b of this.dynamic || []) {
      const t = rayBox(ox, oy, oz, dx, dy, dz, b, best);
      if (t < best) {
        best = t;
        const px = ox + dx * t;
        const pz = oz + dz * t;
        const xs = Math.min(Math.abs(px - b.x0), Math.abs(px - b.x1));
        const zs = Math.min(Math.abs(pz - b.z0), Math.abs(pz - b.z1));
        hit.nx = xs < zs ? (Math.abs(px - b.x0) < Math.abs(px - b.x1) ? -1 : 1) : 0;
        hit.nz = xs < zs ? 0 : Math.abs(pz - b.z0) < Math.abs(pz - b.z1) ? -1 : 1;
        hit.ny = 0;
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
        if (L === 0 || this.hasSlab(L, x, z)) {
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

  // Boxes a ray may touch on one storey. Small sites test everything; big ones walk the hash.
  rayCandidates(L, ox, oz, dx, dz, maxT) {
    const f = this.floors[L];
    if (f.colliders.length < 400) return f.colliders;
    // walk the hash cells the ray crosses (2D DDA), collecting each box once
    const out = [];
    const stamp = (f.rayStamp = (f.rayStamp || 0) + 1);
    f.seen ??= new Uint32Array(f.colliders.length);
    const { hnx, hnz, hx, hz } = this;
    let i = Math.floor((ox + hx + 1) / HASH);
    let j = Math.floor((oz + hz + 1) / HASH);
    const si = dx > 0 ? 1 : -1;
    const sj = dz > 0 ? 1 : -1;
    const tdx = Math.abs(dx) > 1e-9 ? HASH / Math.abs(dx) : Infinity;
    const tdz = Math.abs(dz) > 1e-9 ? HASH / Math.abs(dz) : Infinity;
    const fx = (ox + hx + 1) / HASH - i;
    const fz = (oz + hz + 1) / HASH - j;
    let tx = Math.abs(dx) > 1e-9 ? (dx > 0 ? 1 - fx : fx) * tdx : Infinity;
    let tz = Math.abs(dz) > 1e-9 ? (dz > 0 ? 1 - fz : fz) * tdz : Infinity;
    let t = 0;
    for (let guard = 0; guard < 4000 && t <= maxT + HASH; guard++) {
      if (i >= 0 && j >= 0 && i < hnx && j < hnz) {
        for (const k of f.hash[j * hnx + i]) {
          if (f.seen[k] === stamp) continue;
          f.seen[k] = stamp;
          out.push(f.colliders[k]);
        }
      } else if ((i < 0 && si < 0) || (j < 0 && sj < 0) || (i >= hnx && si > 0) || (j >= hnz && sj > 0)) break;
      if (tx < tz) {
        t = tx;
        tx += tdx;
        i += si;
      } else {
        t = tz;
        tz += tdz;
        j += sj;
      }
    }
    return out;
  }

  isFree(level, x, z) {
    const c = this.grid.index(x, z);
    return c >= 0 && this.floors[level].reach[c] === 1;
  }

  nearestFree(level, x, z, maxR = 40) {
    const g = this.grid;
    const reach = this.floors[level].reach;
    const c0 = g.index(Math.max(-g.hx + 0.1, Math.min(g.hx - 0.1, x)), Math.max(-g.hz + 0.1, Math.min(g.hz - 0.1, z)));
    if (c0 >= 0 && reach[c0]) return { x, z };
    const i0 = c0 % g.nx;
    const j0 = Math.floor(c0 / g.nx);
    for (let r = 1; r < maxR / g.cell; r++) {
      let best = null;
      let bd = Infinity;
      for (let j = j0 - r; j <= j0 + r; j++) {
        for (let i = i0 - r; i <= i0 + r; i++) {
          if (Math.max(Math.abs(i - i0), Math.abs(j - j0)) !== r) continue;
          if (i < 0 || j < 0 || i >= g.nx || j >= g.nz) continue;
          const c = j * g.nx + i;
          if (!reach[c]) continue;
          const d = (i - i0) ** 2 + (j - j0) ** 2;
          if (d < bd) {
            bd = d;
            best = c;
          }
        }
      }
      if (best !== null) return { x: g.x(best), z: g.z(best) };
    }
    return this.randomFree(level);
  }

  // A random reachable spot on a storey; filter(x, z) can restrict it (team spawn zones).
  randomFree(level, rnd = Math.random, avoidStairs = true, filter = null) {
    const g = this.grid;
    const reach = this.floors[level].reach;
    for (let k = 0; k < 6000; k++) {
      const c = Math.floor(rnd() * g.n);
      if (!reach[c]) continue;
      const x = g.x(c);
      const z = g.z(c);
      if (avoidStairs && this.stairs.some((st) => inHole(st, x, z) || this.onLanding(st, x, z))) continue;
      if (filter && !filter(x, z)) continue;
      return { x, z };
    }
    if (filter) return this.randomFree(level, rnd, avoidStairs, null);
    const f = this.floors[level];
    return { x: f.spawn[0], z: f.spawn[1] };
  }

  onLanding(st, x, z) {
    const { u, v } = toLocal(st, x, z);
    return u > -0.6 && u < ST.land && v > -0.3 && v < ST.wid + 0.3;
  }

  roomAt(level, x, z) {
    const f = this.floors[level];
    const c = this.grid.index(x, z);
    if (c < 0) return null;
    const k = f.lab[c];
    return k >= 0 ? f.rooms[k] : null;
  }

  stairNear(x, y, z, reach = 2.2) {
    const L = this.floorOf(y);
    for (const st of this.stairs) {
      if (L < (st.from ?? 0) || L > (st.to ?? this.roof)) continue;
      const { u, v } = toLocal(st, x, z);
      if (u > -reach && u < ST.land + 0.6 && v > -0.4 && v < ST.wid + 0.4) return st;
    }
    return null;
  }

  liftNear() {
    return false;
  }

  holes() {
    return this.stairs.map(holeRect);
  }

  // where a fighter may (re)spawn; team 0 / 1 in team matches, null for free-for-all
  spawnPoint(team, rnd = Math.random) {
    const L = Math.floor(rnd() * this.levels);
    return { level: L, ...this.randomFree(L, rnd) };
  }

  levelInfo(L) {
    return { name: `Level ${L}`, code: String(L), programme: '', kind: 'street' };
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
