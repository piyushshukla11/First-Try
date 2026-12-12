// Geometry kit: accumulate boxes / cylinders per material and merge them into one mesh per
// material. UVs are in metres (world space), so textures tile at real-world scale everywhere.
import * as THREE from 'three';

class Part {
  constructor() {
    this.pos = [];
    this.nrm = [];
    this.uv = [];
    this.idx = [];
  }
  get vcount() {
    return this.pos.length / 3;
  }
}

export class Kit {
  constructor(materials) {
    this.mats = materials; // key -> THREE.Material
    this.parts = new Map();
  }

  #p(mat) {
    if (!this.mats[mat]) throw new Error(`unknown material ${mat}`);
    if (!this.parts.has(mat)) this.parts.set(mat, new Part());
    return this.parts.get(mat);
  }

  // quad from 4 corners (counter-clockwise seen from the normal side)
  quad4(mat, a, b, c, d, n, uvs) {
    const p = this.#p(mat);
    const base = p.vcount;
    for (let i = 0; i < 4; i++) {
      const v = [a, b, c, d][i];
      p.pos.push(v[0], v[1], v[2]);
      p.nrm.push(n[0], n[1], n[2]);
      p.uv.push(uvs[i][0], uvs[i][1]);
    }
    p.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  // axis-aligned box; faces: skip any of 'px','nx','py','ny','pz','nz'
  box(mat, x0, y0, z0, x1, y1, z1, skip = '') {
    if (x1 - x0 < 1e-4 || y1 - y0 < 1e-4 || z1 - z0 < 1e-4) return;
    const q = (a, b, c, d, n, uv) => this.quad4(mat, a, b, c, d, n, uv);
    if (!skip.includes('px')) q([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], [[-z1, y0], [-z0, y0], [-z0, y1], [-z1, y1]]);
    if (!skip.includes('nx')) q([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], [[z0, y0], [z1, y0], [z1, y1], [z0, y1]]);
    if (!skip.includes('py')) q([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], [[x0, -z1], [x1, -z1], [x1, -z0], [x0, -z0]]);
    if (!skip.includes('ny')) q([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]);
    if (!skip.includes('pz')) q([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
    if (!skip.includes('nz')) q([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], [[-x1, y0], [-x0, y0], [-x0, y1], [-x1, y1]]);
  }

  // horizontal rectangle facing up (or down)
  floor(mat, x0, z0, x1, z1, y, down = false) {
    if (down) this.quad4(mat, [x1, y, z0], [x1, y, z1], [x0, y, z1], [x0, y, z0], [0, -1, 0], [[x1, z0], [x1, z1], [x0, z1], [x0, z0]]);
    else this.quad4(mat, [x0, y, z0], [x0, y, z1], [x1, y, z1], [x1, y, z0], [0, 1, 0], [[x0, -z0], [x0, -z1], [x1, -z1], [x1, -z0]]);
  }

  // box rotated about Y around its centre (cx, cz); sx along local x, sz along local z
  obox(mat, cx, y0, cz, sx, sy, sz, rot) {
    if (Math.abs(Math.sin(rot)) < 1e-6 || Math.abs(Math.cos(rot)) < 1e-6) {
      const swap = Math.abs(Math.sin(rot)) > 0.5;
      const hx = (swap ? sz : sx) / 2;
      const hz = (swap ? sx : sz) / 2;
      this.box(mat, cx - hx, y0, cz - hz, cx + hx, y0 + sy, cz + hz);
      return;
    }
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    const P = (lx, ly, lz) => [cx + lx * c + lz * s, ly, cz - lx * s + lz * c];
    const N = (lx, lz) => [lx * c + lz * s, 0, -lx * s + lz * c];
    const hx = sx / 2;
    const hz = sz / 2;
    const y1 = y0 + sy;
    const f = (a, b, cc, d, n) => this.quad4(mat, a, b, cc, d, n, [[0, 0], [1, 0], [1, 1], [0, 1]]);
    f(P(hx, y0, hz), P(hx, y0, -hz), P(hx, y1, -hz), P(hx, y1, hz), N(1, 0));
    f(P(-hx, y0, -hz), P(-hx, y0, hz), P(-hx, y1, hz), P(-hx, y1, -hz), N(-1, 0));
    f(P(-hx, y0, hz), P(hx, y0, hz), P(hx, y1, hz), P(-hx, y1, hz), N(0, 1));
    f(P(hx, y0, -hz), P(-hx, y0, -hz), P(-hx, y1, -hz), P(hx, y1, -hz), N(0, -1));
    f(P(-hx, y1, hz), P(hx, y1, hz), P(hx, y1, -hz), P(-hx, y1, -hz), [0, 1, 0]);
    f(P(-hx, y0, -hz), P(hx, y0, -hz), P(hx, y0, hz), P(-hx, y0, hz), [0, -1, 0]);
  }

  // vertical cylinder (optionally tapered), with caps
  cyl(mat, cx, y0, cz, r, h, seg = 12, rTop = r) {
    const p = this.#p(mat);
    const y1 = y0 + h;
    const base = p.vcount;
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      p.pos.push(cx + c * r, y0, cz + s * r, cx + c * rTop, y1, cz + s * rTop);
      p.nrm.push(c, 0, s, c, 0, s);
      const u = (i / seg) * Math.PI * 2 * r;
      p.uv.push(u, y0, u, y1);
    }
    for (let i = 0; i < seg; i++) {
      const k = base + i * 2;
      p.idx.push(k, k + 1, k + 3, k, k + 3, k + 2);
    }
    for (const [y, rr, ny] of [[y1, rTop, 1], [y0, r, -1]]) {
      if (rr <= 0) continue;
      const c0 = p.vcount;
      p.pos.push(cx, y, cz);
      p.nrm.push(0, ny, 0);
      p.uv.push(cx, cz);
      for (let i = 0; i <= seg; i++) {
        const a = (i / seg) * Math.PI * 2;
        p.pos.push(cx + Math.cos(a) * rr, y, cz + Math.sin(a) * rr);
        p.nrm.push(0, ny, 0);
        p.uv.push(cx + Math.cos(a) * rr, cz + Math.sin(a) * rr);
      }
      for (let i = 0; i < seg; i++) {
        if (ny > 0) p.idx.push(c0, c0 + i + 2, c0 + i + 1);
        else p.idx.push(c0, c0 + i + 1, c0 + i + 2);
      }
    }
  }

  // horizontal cylinder along z (gun barrels, rails), from z0 to z1
  cylZ(mat, cx, cy, z0, z1, r, seg = 10) {
    const p = this.#p(mat);
    const base = p.vcount;
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      p.pos.push(cx + c * r, cy + s * r, z0, cx + c * r, cy + s * r, z1);
      p.nrm.push(c, s, 0, c, s, 0);
      p.uv.push(i / seg, z0, i / seg, z1);
    }
    for (let i = 0; i < seg; i++) {
      const k = base + i * 2;
      p.idx.push(k, k + 3, k + 1, k, k + 2, k + 3);
    }
    for (const [z, nz] of [[z0, -1], [z1, 1]]) {
      const c0 = p.vcount;
      p.pos.push(cx, cy, z);
      p.nrm.push(0, 0, nz);
      p.uv.push(0, 0);
      for (let i = 0; i <= seg; i++) {
        const a = (i / seg) * Math.PI * 2;
        p.pos.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r, z);
        p.nrm.push(0, 0, nz);
        p.uv.push(Math.cos(a), Math.sin(a));
      }
      for (let i = 0; i < seg; i++) {
        if (nz > 0) p.idx.push(c0, c0 + i + 1, c0 + i + 2);
        else p.idx.push(c0, c0 + i + 2, c0 + i + 1);
      }
    }
  }

  // merge into one mesh per material
  build(group, { cast = false, receive = true } = {}) {
    const meshes = [];
    for (const [key, p] of this.parts) {
      if (!p.idx.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(p.pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(p.nrm, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(p.uv, 2));
      g.setIndex(p.idx);
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g, this.mats[key]);
      m.castShadow = cast && !this.mats[key].transparent;
      m.receiveShadow = receive;
      m.userData.mat = key;
      group.add(m);
      meshes.push(m);
    }
    this.parts.clear();
    return meshes;
  }
}

// A local frame for an item footprint: x across its width, z toward the way it faces.
export function frame(kit, it) {
  const rot = Math.atan2(it.fx, it.fz);
  const alongZ = Math.abs(it.fz) > 0.5;
  const W = alongZ ? it.x1 - it.x0 : it.z1 - it.z0;
  const D = alongZ ? it.z1 - it.z0 : it.x1 - it.x0;
  const cx = (it.x0 + it.x1) / 2;
  const cz = (it.z0 + it.z1) / 2;
  const base = it.y0;
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const at = (lx, lz) => [cx + lx * c + lz * s, cz - lx * s + lz * c];
  return {
    W,
    D,
    // box in local coordinates: centre (lx, lz), bottom ly, size (sx, sy, sz)
    box(mat, lx, ly, lz, sx, sy, sz) {
      const [x, z] = at(lx, lz);
      kit.obox(mat, x, base + ly, z, sx, sy, sz, rot);
    },
    cyl(mat, lx, ly, lz, r, h, seg = 12, rTop = r) {
      const [x, z] = at(lx, lz);
      kit.cyl(mat, x, base + ly, z, r, h, seg, rTop);
    },
  };
}
