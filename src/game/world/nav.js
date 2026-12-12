// Navigation grid + A* for characters. One grid per storey; stair shafts are excluded
// (characters cross storeys with scripted stair walks or the lift). Each storey's grid is split into
// connected regions (separate rooftops in the city) so routes can plan which stairs to use.
import { STOREY } from '../constants.js';
import { pieceBox } from '../layout/process.js';
import { inHole } from '../layout/stairs.js';

const G = 0.3;
const INFLATE = 0.3;

export class Nav {
  constructor(world) {
    this.world = world;
    this.hx = world.hx;
    this.hz = world.hz;
    this.W = Math.round((2 * world.hx) / G);
    this.H = Math.round((2 * world.hz) / G);
    const N = this.W * this.H;
    // A* scratch space, reused between searches (stamp-based reset)
    this.gScore = new Float32Array(N);
    this.from = new Int32Array(N);
    this.visit = new Uint32Array(N);
    this.closedAt = new Uint32Array(N);
    this.stamp = 0;
    this.maxIter = Math.max(60000, Math.round(N * 0.6));
    this.grids = world.floors.map((f) => this.#build(f));
    this.regions = this.grids.map((g) => this.#regions(g));
  }

  #build(f) {
    const { W, H, hx, hz } = this;
    const g = new Uint8Array(W * H);
    const boxes = f.navBoxes || [...f.pieces.map((p) => pieceBox(p, f.base)), ...f.furniture, ...f.extra];
    for (const b of boxes) {
      const i0 = Math.max(0, Math.ceil((b.x0 - INFLATE + hx) / G - 0.5));
      const i1 = Math.min(W - 1, Math.floor((b.x1 + INFLATE + hx) / G - 0.5));
      const j0 = Math.max(0, Math.ceil((b.z0 - INFLATE + hz) / G - 0.5));
      const j1 = Math.min(H - 1, Math.floor((b.z1 + INFLATE + hz) / G - 0.5));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) g[j * W + i] = 1;
    }
    const stairs = this.world.stairs.filter((st) => f.level >= (st.from ?? 0) && f.level <= (st.to ?? this.world.roof));
    for (let j = 0; j < H; j++) {
      for (let i = 0; i < W; i++) {
        const x = -hx + (i + 0.5) * G;
        const z = -hz + (j + 0.5) * G;
        if (x < -hx + INFLATE || x > hx - INFLATE || z < -hz + INFLATE || z > hz - INFLATE) g[j * W + i] = 1;
        else if (stairs.some((st) => inHole(st, x, z))) g[j * W + i] = 1;
        else if (!this.world.hasSlab(f.level, x, z) && f.level > 0) g[j * W + i] = 1;
      }
    }
    // keep only the parts connected to where fighters can actually be (the reachability grid)
    const seeds = (f.navSeeds || [f.spawn]).map(([x, z]) => this.cell(x, z));
    const seen = new Uint8Array(W * H);
    const q = [];
    for (const s of seeds) {
      if (g[s] || seen[s]) continue;
      seen[s] = 1;
      q.push(s);
    }
    for (let k = 0; k < q.length; k++) {
      const c = q[k];
      const i = c % W;
      for (const m of [i > 0 ? c - 1 : -1, i < W - 1 ? c + 1 : -1, c - W, c + W]) {
        if (m < 0 || m >= W * H || seen[m] || g[m]) continue;
        seen[m] = 1;
        q.push(m);
      }
    }
    for (let c = 0; c < W * H; c++) if (!seen[c]) g[c] = 1;
    return g;
  }

  // connected-component id per walkable cell (-1 blocked)
  #regions(g) {
    const { W, H } = this;
    const reg = new Int32Array(W * H).fill(-1);
    let id = 0;
    const q = new Int32Array(W * H);
    for (let s = 0; s < W * H; s++) {
      if (g[s] || reg[s] >= 0) continue;
      let h = 0;
      let t = 0;
      q[t++] = s;
      reg[s] = id;
      while (h < t) {
        const c = q[h++];
        const i = c % W;
        for (const m of [i > 0 ? c - 1 : -1, i < W - 1 ? c + 1 : -1, c - W, c + W]) {
          if (m < 0 || m >= W * H || g[m] || reg[m] >= 0) continue;
          reg[m] = id;
          q[t++] = m;
        }
      }
      id++;
    }
    return reg;
  }

  // region of the nearest walkable cell (-1 if none)
  region(level, x, z) {
    const c = this.nearestWalkable(level, x, z);
    return c < 0 ? -1 : this.regions[level][c];
  }

  cell(x, z) {
    const { W, H } = this;
    const i = Math.min(W - 1, Math.max(0, Math.floor((x + this.hx) / G)));
    const j = Math.min(H - 1, Math.max(0, Math.floor((z + this.hz) / G)));
    return j * W + i;
  }

  cx(c) {
    return -this.hx + ((c % this.W) + 0.5) * G;
  }

  cz(c) {
    return -this.hz + (Math.floor(c / this.W) + 0.5) * G;
  }

  walkable(level, x, z) {
    return !this.grids[level][this.cell(x, z)];
  }

  nearestWalkable(level, x, z) {
    const { W, H } = this;
    const g = this.grids[level];
    const c0 = this.cell(x, z);
    if (!g[c0]) return c0;
    const i0 = c0 % W;
    const j0 = Math.floor(c0 / W);
    for (let r = 1; r < 30; r++) {
      for (let j = j0 - r; j <= j0 + r; j++) {
        for (let i = i0 - r; i <= i0 + r; i++) {
          if (i < 0 || j < 0 || i >= W || j >= H) continue;
          if (Math.max(Math.abs(i - i0), Math.abs(j - j0)) !== r) continue;
          if (!g[j * W + i]) return j * W + i;
        }
      }
    }
    return -1;
  }

  // A* on an 8-connected grid without corner cutting; returns a smoothed list of {x, z}.
  find(level, sx, sz, tx, tz) {
    const { W, H } = this;
    const g = this.grids[level];
    const s = this.nearestWalkable(level, sx, sz);
    const t = this.nearestWalkable(level, tx, tz);
    if (s < 0 || t < 0) return null;
    if (this.regions[level][s] !== this.regions[level][t]) return null; // no way through on this storey
    const stamp = ++this.stamp;
    const { gScore, from, visit, closedAt } = this;
    const heap = new MinHeap();
    const ti = t % W;
    const tj = Math.floor(t / W);
    const hfn = (c) => {
      const dx = Math.abs((c % W) - ti);
      const dz = Math.abs(Math.floor(c / W) - tj);
      return Math.max(dx, dz) + 0.4142 * Math.min(dx, dz);
    };
    visit[s] = stamp;
    gScore[s] = 0;
    from[s] = -1;
    heap.push(s, hfn(s));
    let found = false;
    let iter = 0;
    while (heap.size && iter++ < this.maxIter) {
      const c = heap.pop();
      if (c === t) {
        found = true;
        break;
      }
      if (closedAt[c] === stamp) continue;
      closedAt[c] = stamp;
      const i = c % W;
      const j = Math.floor(c / W);
      for (let dj = -1; dj <= 1; dj++) {
        for (let di = -1; di <= 1; di++) {
          if (!di && !dj) continue;
          const ni = i + di;
          const nj = j + dj;
          if (ni < 0 || nj < 0 || ni >= W || nj >= H) continue;
          const m = nj * W + ni;
          if (g[m] || closedAt[m] === stamp) continue;
          if (di && dj && (g[j * W + ni] || g[nj * W + i])) continue;
          const ng = gScore[c] + (di && dj ? 1.4142 : 1);
          if (visit[m] !== stamp || ng < gScore[m]) {
            visit[m] = stamp;
            gScore[m] = ng;
            from[m] = c;
            heap.push(m, ng + hfn(m));
          }
        }
      }
    }
    if (!found) return null;
    const cells = [];
    for (let c = t; c !== -1; c = from[c]) cells.push(c);
    cells.reverse();
    // string-pulling
    const pts = cells.map((c) => ({ x: this.cx(c), z: this.cz(c) }));
    const out = [pts[0]];
    let k = 0;
    while (k < pts.length - 1) {
      let far = k + 1;
      for (let m = Math.min(pts.length - 1, k + 90); m > k + 1; m--) {
        if (this.clear(level, pts[k], pts[m])) {
          far = m;
          break;
        }
      }
      out.push(pts[far]);
      k = far;
    }
    out.push({ x: tx, z: tz, end: true });
    if (!this.walkable(level, tx, tz)) out.pop();
    return out;
  }

  clear(level, a, b) {
    const g = this.grids[level];
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    const n = Math.ceil(d / 0.12);
    for (let k = 1; k < n; k++) {
      const x = a.x + ((b.x - a.x) * k) / n;
      const z = a.z + ((b.z - a.z) * k) / n;
      if (g[this.cell(x, z)]) return false;
    }
    return true;
  }

  levelBase(level) {
    return level * STOREY;
  }
}

class MinHeap {
  constructor() {
    this.k = [];
    this.v = [];
  }
  get size() {
    return this.k.length;
  }
  push(key, val) {
    const { k, v } = this;
    k.push(key);
    v.push(val);
    let i = k.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (v[p] <= v[i]) break;
      [k[p], k[i]] = [k[i], k[p]];
      [v[p], v[i]] = [v[i], v[p]];
      i = p;
    }
  }
  pop() {
    const { k, v } = this;
    const top = k[0];
    const lk = k.pop();
    const lv = v.pop();
    if (k.length) {
      k[0] = lk;
      v[0] = lv;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < k.length && v[l] < v[m]) m = l;
        if (r < k.length && v[r] < v[m]) m = r;
        if (m === i) break;
        [k[m], k[i]] = [k[i], k[m]];
        [v[m], v[i]] = [v[i], v[m]];
        i = m;
      }
    }
    return top;
  }
}
