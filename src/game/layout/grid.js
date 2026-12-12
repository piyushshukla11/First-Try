// A reachability grid over a rectangular site centred on the origin (x in [-hx, hx], z in [-hz, hz]).
// Every map has one; the tower's is 64 x 44 m, the city's is much larger.
import { GRID } from '../constants.js';

export function makeGrid(hx, hz, cell = GRID) {
  const nx = Math.round((2 * hx) / cell);
  const nz = Math.round((2 * hz) / cell);
  return {
    hx,
    hz,
    cell,
    nx,
    nz,
    n: nx * nz,
    index(x, z) {
      const i = Math.floor((x + hx) / cell);
      const j = Math.floor((z + hz) / cell);
      if (i < 0 || j < 0 || i >= nx || j >= nz) return -1;
      return j * nx + i;
    },
    x: (c) => -hx + ((c % nx) + 0.5) * cell,
    z: (c) => -hz + (Math.floor(c / nx) + 0.5) * cell,
  };
}

// Rasterise boxes, inflated by the character radius, into a blocked-cell grid. The site edge is blocked.
export function rasterize(grid, boxes, inflate, out = new Uint8Array(grid.n)) {
  const { hx, hz, cell, nx, nz } = grid;
  for (const b of boxes) {
    const i0 = Math.max(0, Math.ceil((b.x0 - inflate + hx) / cell - 0.5));
    const i1 = Math.min(nx - 1, Math.floor((b.x1 + inflate + hx) / cell - 0.5));
    const j0 = Math.max(0, Math.ceil((b.z0 - inflate + hz) / cell - 0.5));
    const j1 = Math.min(nz - 1, Math.floor((b.z1 + inflate + hz) / cell - 0.5));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) out[j * nx + i] = 1;
  }
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const x = -hx + (i + 0.5) * cell;
      const z = -hz + (j + 0.5) * cell;
      if (x < -hx + inflate || x > hx - inflate || z < -hz + inflate || z > hz - inflate) out[j * nx + i] = 1;
    }
  }
  return out;
}

// 4-connected flood fill from one or more start cells.
export function floodFrom(grid, blocked, starts) {
  const { nx, n } = grid;
  const reach = new Uint8Array(n);
  const q = new Int32Array(n);
  let h = 0;
  let t = 0;
  for (const s of starts) {
    if (s < 0 || blocked[s] || reach[s]) continue;
    reach[s] = 1;
    q[t++] = s;
  }
  while (h < t) {
    const c = q[h++];
    const i = c % nx;
    if (i > 0 && !reach[c - 1] && !blocked[c - 1]) {
      reach[c - 1] = 1;
      q[t++] = c - 1;
    }
    if (i < nx - 1 && !reach[c + 1] && !blocked[c + 1]) {
      reach[c + 1] = 1;
      q[t++] = c + 1;
    }
    if (c - nx >= 0 && !reach[c - nx] && !blocked[c - nx]) {
      reach[c - nx] = 1;
      q[t++] = c - nx;
    }
    if (c + nx < n && !reach[c + nx] && !blocked[c + nx]) {
      reach[c + nx] = 1;
      q[t++] = c + nx;
    }
  }
  return reach;
}

// Smallest-room-wins label grid (room index per cell, -1 where no room).
export function labelRooms(grid, rooms) {
  const { hx, hz, cell, nx, nz } = grid;
  const lab = new Int16Array(grid.n).fill(-1);
  const area = (r) => (r.x1 - r.x0) * (r.z1 - r.z0);
  const order = rooms.map((r, i) => i).sort((a, b) => area(rooms[b]) - area(rooms[a]));
  for (const k of order) {
    const r = rooms[k];
    const i0 = Math.max(0, Math.ceil((r.x0 + hx) / cell - 0.5));
    const i1 = Math.min(nx - 1, Math.floor((r.x1 + hx) / cell - 0.5));
    const j0 = Math.max(0, Math.ceil((r.z0 + hz) / cell - 0.5));
    const j1 = Math.min(nz - 1, Math.floor((r.z1 + hz) / cell - 0.5));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) lab[j * nx + i] = k;
  }
  return lab;
}
