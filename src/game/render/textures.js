// Procedural textures drawn on canvases: no image files to download or license.
// Every texture tiles seamlessly and is mapped in world space (see kit.js), so `scale` is metres per tile.
import * as THREE from 'three';

let seed = 1337;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

// Tileable value noise.
function valueNoise(cells) {
  const g = new Float32Array(cells * cells).map(() => rnd());
  return (u, v) => {
    const x = (((u % 1) + 1) % 1) * cells;
    const y = (((v % 1) + 1) % 1) * cells;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = x - x0;
    const fy = y - y0;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const at = (i, j) => g[(j % cells) * cells + (i % cells)];
    const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * sx;
    const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * sx;
    return a + (b - a) * sy;
  };
}
function fbm(octaves, base = 4) {
  const ns = Array.from({ length: octaves }, (_, i) => valueNoise(base << i));
  return (u, v) => {
    let s = 0;
    let amp = 0.5;
    let tot = 0;
    for (const n of ns) {
      s += n(u, v) * amp;
      tot += amp;
      amp *= 0.5;
    }
    return s / tot;
  };
}

// Paint per pixel: fn(u, v) -> [r, g, b, h] (h = height for the bump map, 0..1).
function paint(size, fn) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const b = document.createElement('canvas');
  b.width = b.height = size;
  const cx = c.getContext('2d');
  const bx = b.getContext('2d');
  const img = cx.createImageData(size, size);
  const bump = bx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [r, g, bl, h = 0.5] = fn(x / size, y / size, x, y);
      const k = (y * size + x) * 4;
      img.data[k] = r;
      img.data[k + 1] = g;
      img.data[k + 2] = bl;
      img.data[k + 3] = 255;
      const hv = Math.max(0, Math.min(255, h * 255));
      bump.data[k] = bump.data[k + 1] = bump.data[k + 2] = hv;
      bump.data[k + 3] = 255;
    }
  }
  cx.putImageData(img, 0, 0);
  bx.putImageData(bump, 0, 0);
  return { color: c, bump: b };
}

function tex(canvas, srgb = true) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const mix = (a, b, t) => a + (b - a) * t;
const clamp = (v) => Math.max(0, Math.min(255, v));

const MAKERS = {
  // oak planks, 8 boards across, staggered seams
  wood(size, tone = [150, 104, 66]) {
    const grain = fbm(4, 4);
    const fine = valueNoise(128);
    const boards = 8;
    const offs = Array.from({ length: boards }, () => rnd());
    const shade = Array.from({ length: boards * 3 }, () => 0.85 + rnd() * 0.3);
    return paint(size, (u, v) => {
      const bi = Math.floor(u * boards);
      const bu = u * boards - bi;
      const vv = (v + offs[bi]) % 1;
      const seg = Math.floor(vv * 3);
      const sv = vv * 3 - seg;
      const s = shade[bi * 3 + seg];
      const gr = grain(u * 0.6 + bi * 0.37, vv * 3) * 0.6 + fine(u * 2, vv * 0.2) * 0.4;
      const streak = 0.85 + 0.3 * Math.sin((u * boards * 6 + gr * 9) * Math.PI);
      const seam = bu < 0.015 || bu > 0.985 || sv < 0.006 ? 0.45 : 1;
      const k = s * (0.8 + gr * 0.35) * (0.92 + streak * 0.08) * seam;
      return [clamp(tone[0] * k), clamp(tone[1] * k), clamp(tone[2] * k), seam < 1 ? 0.1 : 0.5 + gr * 0.2];
    });
  },
  // office carpet tiles (4 x 4), alternating pile direction
  carpet(size, tone = [86, 92, 104]) {
    const n = valueNoise(256);
    const m = fbm(3, 8);
    return paint(size, (u, v) => {
      const ti = Math.floor(u * 4) + Math.floor(v * 4);
      const k = (ti % 2 ? 0.94 : 1.04) * (0.8 + n(u, v) * 0.35) * (0.9 + m(u, v) * 0.2);
      const fu = (u * 4) % 1;
      const fv = (v * 4) % 1;
      const seam = fu < 0.01 || fv < 0.01 ? 0.8 : 1;
      return [clamp(tone[0] * k * seam), clamp(tone[1] * k * seam), clamp(tone[2] * k * seam), 0.4 + n(u, v) * 0.3];
    });
  },
  // polished terrazzo / stone, 2 x 2 slabs with chips
  stone(size, tone = [196, 192, 184]) {
    const n = fbm(4, 4);
    const chips = valueNoise(160);
    const chips2 = valueNoise(97);
    return paint(size, (u, v) => {
      const fu = (u * 2) % 1;
      const fv = (v * 2) % 1;
      const grout = fu < 0.004 || fv < 0.004;
      const c = chips(u, v);
      const c2 = chips2(u, v);
      let k = 0.92 + n(u, v) * 0.12;
      let col = tone;
      if (c > 0.82) col = [120, 118, 114];
      else if (c2 > 0.86) col = [236, 234, 228];
      if (grout) k *= 0.7;
      return [clamp(col[0] * k), clamp(col[1] * k), clamp(col[2] * k), grout ? 0.2 : 0.5];
    });
  },
  // ceramic tiles 4 x 4 with grout
  tiles(size, tone = [226, 228, 230]) {
    const n = valueNoise(32);
    const shade = Array.from({ length: 16 }, () => 0.95 + rnd() * 0.08);
    return paint(size, (u, v) => {
      const i = Math.floor(u * 4);
      const j = Math.floor(v * 4);
      const fu = u * 4 - i;
      const fv = v * 4 - j;
      const grout = fu < 0.03 || fv < 0.03;
      if (grout) return [150, 150, 148, 0.15];
      const k = shade[j * 4 + i] * (0.97 + n(u, v) * 0.05);
      return [clamp(tone[0] * k), clamp(tone[1] * k), clamp(tone[2] * k), 0.55];
    });
  },
  concrete(size, tone = [140, 140, 138]) {
    const n = fbm(5, 4);
    const pores = valueNoise(256);
    return paint(size, (u, v) => {
      const k = 0.82 + n(u, v) * 0.3;
      const p = pores(u, v) > 0.9 ? 0.8 : 1;
      return [clamp(tone[0] * k * p), clamp(tone[1] * k * p), clamp(tone[2] * k * p), 0.4 + n(u, v) * 0.3];
    });
  },
  plaster(size, tone = [232, 229, 222]) {
    const n = fbm(4, 8);
    return paint(size, (u, v) => {
      const k = 0.96 + n(u, v) * 0.06;
      return [clamp(tone[0] * k), clamp(tone[1] * k), clamp(tone[2] * k), 0.45 + n(u, v) * 0.1];
    });
  },
  // suspended ceiling, 0.6 m tiles with fissures
  ceiling(size) {
    const n = valueNoise(200);
    return paint(size, (u, v) => {
      const fu = (u * 4) % 1;
      const fv = (v * 4) % 1;
      if (fu < 0.012 || fv < 0.012) return [190, 190, 188, 0.6];
      const k = n(u, v) > 0.78 ? 0.9 : 1;
      return [clamp(236 * k), clamp(236 * k), clamp(232 * k), k < 1 ? 0.35 : 0.5];
    });
  },
  fabric(size) {
    const n = valueNoise(256);
    return paint(size, (u, v, x, y) => {
      const weave = (x + y) % 4 < 2 ? 1 : 0.9;
      const k = weave * (0.88 + n(u, v) * 0.2);
      return [clamp(255 * k), clamp(255 * k), clamp(255 * k), 0.5 * weave];
    });
  },
  brushed(size) {
    const n = valueNoise(256);
    return paint(size, (u, v) => {
      const k = 0.85 + n(u * 0.02, v) * 0.25;
      return [clamp(200 * k), clamp(202 * k), clamp(206 * k), 0.5];
    });
  },
  pavers(size) {
    const n = fbm(4, 8);
    const shade = Array.from({ length: 64 }, () => 0.85 + rnd() * 0.25);
    return paint(size, (u, v) => {
      const j = Math.floor(v * 8);
      const i = Math.floor(u * 4 + (j % 2) * 0.5);
      const fu = (u * 4 + (j % 2) * 0.5) % 1;
      const fv = (v * 8) % 1;
      const joint = fu < 0.03 || fv < 0.05;
      const k = (joint ? 0.55 : shade[(j * 4 + i) % 64]) * (0.9 + n(u, v) * 0.15);
      return [clamp(150 * k), clamp(146 * k), clamp(140 * k), joint ? 0.1 : 0.55];
    });
  },
  asphalt(size) {
    const n = fbm(5, 8);
    const grit = valueNoise(256);
    return paint(size, (u, v) => {
      const k = 0.7 + n(u, v) * 0.35 + (grit(u, v) > 0.85 ? 0.2 : 0);
      return [clamp(52 * k), clamp(53 * k), clamp(56 * k), 0.5];
    });
  },
  // running-bond brick, 16 courses x 4 bricks per tile, with mortar joints
  brick(size, tone = [150, 72, 52]) {
    const n = fbm(4, 8);
    const shade = Array.from({ length: 128 }, () => 0.8 + rnd() * 0.35);
    return paint(size, (u, v) => {
      const j = Math.floor(v * 16);
      const uu = u * 4 + (j % 2) * 0.5;
      const i = Math.floor(uu);
      const fu = uu - i;
      const fv = v * 16 - j;
      if (fu < 0.04 || fv < 0.12) return [clamp(178 * (0.9 + n(u, v) * 0.15)), clamp(172 * (0.9 + n(u, v) * 0.15)), clamp(160 * (0.9 + n(u, v) * 0.15)), 0.15];
      const k = shade[(j * 4 + (i % 4)) % 128] * (0.88 + n(u, v) * 0.2);
      return [clamp(tone[0] * k), clamp(tone[1] * k), clamp(tone[2] * k), 0.6];
    });
  },
  // trimmed grass
  grass(size, tone = [74, 104, 52]) {
    const n = fbm(5, 8);
    const blades = valueNoise(256);
    return paint(size, (u, v) => {
      const k = 0.7 + n(u, v) * 0.45 + (blades(u, v) - 0.5) * 0.25;
      return [clamp(tone[0] * k), clamp(tone[1] * k), clamp(tone[2] * k), 0.4 + blades(u, v) * 0.3];
    });
  },
  // leafy hedge
  leaves(size, tone = [52, 84, 44]) {
    const n = valueNoise(64);
    const m = valueNoise(160);
    return paint(size, (u, v) => {
      const k = 0.55 + n(u, v) * 0.4 + m(u, v) * 0.3;
      return [clamp(tone[0] * k), clamp(tone[1] * k), clamp(tone[2] * k), m(u, v)];
    });
  },
  // corrugated sheet metal: 12 ribs per tile (vertical), light grime
  corrugated(size, tone = [170, 172, 176]) {
    const n = fbm(4, 4);
    return paint(size, (u, v) => {
      const rib = 0.5 + 0.5 * Math.cos(u * 12 * Math.PI * 2);
      const k = (0.75 + rib * 0.3) * (0.85 + n(u, v) * 0.2);
      return [clamp(tone[0] * k), clamp(tone[1] * k), clamp(tone[2] * k), rib];
    });
  },
  // roof membrane with seams
  membrane(size) {
    const n = fbm(4, 4);
    return paint(size, (u, v) => {
      const seam = (u * 2) % 1 < 0.01 ? 0.75 : 1;
      const k = (0.85 + n(u, v) * 0.2) * seam;
      return [clamp(118 * k), clamp(120 * k), clamp(122 * k), seam < 1 ? 0.7 : 0.45];
    });
  },
};

// Office-tower facade: 4 bays x 4 storeys of windows; some windows lit (emissive map).
function facade(size, lit = 0.28) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const e = document.createElement('canvas');
  e.width = e.height = size;
  const cx = c.getContext('2d');
  const ex = e.getContext('2d');
  cx.fillStyle = '#3b3e43';
  cx.fillRect(0, 0, size, size);
  ex.fillStyle = '#000';
  ex.fillRect(0, 0, size, size);
  const bw = size / 4;
  const bh = size / 4;
  for (let j = 0; j < 4; j++) {
    for (let i = 0; i < 4; i++) {
      const x = i * bw + bw * 0.08;
      const y = j * bh + bh * 0.18;
      const w = bw * 0.84;
      const h = bh * 0.66;
      const g = cx.createLinearGradient(x, y, x + w, y + h);
      g.addColorStop(0, '#1d2733');
      g.addColorStop(1, '#2d3a48');
      cx.fillStyle = g;
      cx.fillRect(x, y, w, h);
      if (rnd() < lit) {
        const warm = rnd() < 0.7;
        ex.fillStyle = warm ? `rgba(255,${200 + rnd() * 30},${140 + rnd() * 40},1)` : 'rgba(190,215,255,1)';
        ex.globalAlpha = 0.35 + rnd() * 0.65;
        ex.fillRect(x, y, w, h);
        ex.globalAlpha = 1;
      }
    }
  }
  return { color: c, emissive: e };
}

// A shop sign: text on a coloured board (drawn once per sign).
export function signTexture(text, bg = '#111', fg = '#fff', glow = false) {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 160;
  const x = c.getContext('2d');
  x.fillStyle = bg;
  x.fillRect(0, 0, c.width, c.height);
  x.font = '700 96px "Helvetica Neue", Arial, sans-serif';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  if (glow) {
    x.shadowColor = fg;
    x.shadowBlur = 24;
  }
  x.fillStyle = fg;
  const w = x.measureText(text).width;
  const sx = Math.min(1, (c.width - 60) / w);
  x.save();
  x.translate(c.width / 2, c.height / 2 + 4);
  x.scale(sx, 1);
  x.fillText(text, 0, 0);
  x.restore();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const cache = new Map();

// get('wood') -> { map, bumpMap, scale }
export function texture(kind, opts = {}) {
  const key = `${kind}:${JSON.stringify(opts)}`;
  if (cache.has(key)) return cache.get(key);
  const size = opts.size || 512;
  let out;
  if (kind === 'facade') {
    const f = facade(size, opts.lit);
    out = { map: tex(f.color), emissiveMap: tex(f.emissive) };
  } else {
    const p = MAKERS[kind](size, opts.tone);
    out = { map: tex(p.color), bumpMap: tex(p.bump, false) };
  }
  cache.set(key, out);
  return out;
}
