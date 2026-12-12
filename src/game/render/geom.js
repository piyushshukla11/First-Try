import * as THREE from 'three';

// Accumulates axis-aligned boxes (and their 12 edges) into one mesh + one line set.
export class BoxBatch {
  constructor() {
    this.pos = [];
    this.nrm = [];
    this.idx = [];
    this.lines = [];
    this.count = 0;
  }

  box(x0, y0, z0, x1, y1, z1, edges = true) {
    const faces = [
      [[1, 0, 0], [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]]],
      [[-1, 0, 0], [[x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [x0, y0, z0]]],
      [[0, 1, 0], [[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]]],
      [[0, -1, 0], [[x0, y0, z1], [x0, y0, z0], [x1, y0, z0], [x1, y0, z1]]],
      [[0, 0, 1], [[x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [x0, y0, z1]]],
      [[0, 0, -1], [[x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0]]],
    ];
    for (const [n, vs] of faces) {
      const b = this.pos.length / 3;
      for (const v of vs) {
        this.pos.push(...v);
        this.nrm.push(...n);
      }
      this.idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    if (edges) {
      const c = [
        [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1],
        [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1],
      ];
      const e = [0, 1, 1, 2, 2, 3, 3, 0, 4, 5, 5, 6, 6, 7, 7, 4, 0, 4, 1, 5, 2, 6, 3, 7];
      for (const k of e) this.lines.push(...c[k]);
    }
    this.count++;
  }

  quad(x0, z0, x1, z1, y) {
    const b = this.pos.length / 3;
    this.pos.push(x0, y, z0, x0, y, z1, x1, y, z1, x1, y, z0);
    this.nrm.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
    this.idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    this.count++;
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }

  edgeGeometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.lines, 3));
    g.computeBoundingSphere();
    return g;
  }
}

export function mixHex(a, b, t) {
  const ca = new THREE.Color(a);
  const cb = new THREE.Color(b);
  return ca.lerp(cb, t);
}

// Rectangle minus holes, as a list of rectangles.
export function rectMinus(r, holes) {
  const xs = [...new Set([r.x0, r.x1, ...holes.flatMap((h) => [h.x0, h.x1])])].filter((x) => x >= r.x0 && x <= r.x1).sort((a, b) => a - b);
  const zs = [...new Set([r.z0, r.z1, ...holes.flatMap((h) => [h.z0, h.z1])])].filter((z) => z >= r.z0 && z <= r.z1).sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i < xs.length - 1; i++) {
    let cur = null;
    for (let j = 0; j < zs.length - 1; j++) {
      const mx = (xs[i] + xs[i + 1]) / 2;
      const mz = (zs[j] + zs[j + 1]) / 2;
      const inHole = holes.some((h) => mx > h.x0 && mx < h.x1 && mz > h.z0 && mz < h.z1);
      if (inHole) {
        if (cur) out.push(cur);
        cur = null;
      } else if (cur) cur.z1 = zs[j + 1];
      else cur = { x0: xs[i], x1: xs[i + 1], z0: zs[j], z1: zs[j + 1] };
    }
    if (cur) out.push(cur);
  }
  return out;
}
