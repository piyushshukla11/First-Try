// Furniture models built from parts in the item's local frame (x across, z = facing, y up).
// Each model stays inside the item's footprint, which is also its collision box.
import { frame } from './kit.js';

const FABRICS = ['fabric_charcoal', 'fabric_sand', 'fabric_navy', 'fabric_olive', 'fabric_rust'];
const pick = (arr, k) => arr[Math.abs(Math.floor(k * 7919)) % arr.length];

function legs(f, mat, w, d, h, t = 0.04, inset = 0.03) {
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) f.box(mat, sx * (w / 2 - inset - t / 2), 0, sz * (d / 2 - inset - t / 2), t, h, t);
}

function chair(f, lx, lz, faceZ, mat = 'fabric_charcoal') {
  // simple task chair: five-star base, pole, seat, back
  f.cyl('metal_black', lx, 0, lz, 0.22, 0.04, 8);
  f.cyl('metal_black', lx, 0.04, lz, 0.025, 0.38, 6);
  f.box(mat, lx, 0.42, lz, 0.46, 0.07, 0.44);
  f.box(mat, lx, 0.5, lz - faceZ * 0.21, 0.44, 0.48, 0.05);
}

const MODELS = {
  Bed(f, it) {
    const { W, D } = f;
    const z0 = -D / 2;
    f.box('wood_walnut', 0, 0.08, 0, W, 0.24, D);
    f.box('wood_walnut', 0, 0, z0 + 0.05, W, 1.05, 0.1);
    f.box('fabric_white', 0, 0.32, 0.02, W - 0.08, 0.2, D - 0.16);
    for (const s of W > 1.5 ? [-1, 1] : [0]) f.box('fabric_white', s * (W / 4), 0.52, z0 + 0.32, W > 1.5 ? W / 2 - 0.12 : W - 0.25, 0.12, 0.38);
    f.box(pick(FABRICS, it.x0 + it.z0), 0, 0.5, D * 0.12, W - 0.02, 0.07, D * 0.66);
    for (const sx of [-1, 1]) f.box('wood_walnut', sx * (W / 2 - 0.04), 0, D / 2 - 0.04, 0.06, 0.08, 0.06);
  },
  Wardrobe(f) {
    const { W, D } = f;
    f.box('wood_light', 0, 0, 0, W, 1.96, D);
    f.box('wood_light', 0, 1.96, 0, W + 0.02, 0.04, D + 0.02);
    const doors = Math.max(2, Math.round(W / 0.6));
    for (let i = 1; i < doors; i++) f.box('metal_black', -W / 2 + (i * W) / doors, 0.05, D / 2 + 0.002, 0.006, 1.86, 0.004);
    for (let i = 0; i < doors; i++) f.box('chrome', -W / 2 + ((i + 0.5) * W) / doors + (i % 2 ? -1 : 1) * (W / doors / 2 - 0.06), 0.9, D / 2 + 0.01, 0.015, 0.3, 0.02);
  },
  'Side table'(f) {
    f.box('wood_walnut', 0, 0, 0, f.W, 0.5, f.D);
    f.cyl('metal_black', 0, 0.5, 0, 0.06, 0.02, 10);
    f.cyl('chrome', 0, 0.52, 0, 0.012, 0.22, 6);
    f.cyl('lamp', 0, 0.68, 0, 0.13, 0.16, 14, 0.09);
  },
  Desk(f, it) {
    const { W, D } = f;
    f.box('wood_light', 0, 0.72, 0, W, 0.035, D);
    legs(f, 'metal_black', W, D, 0.72);
    f.box('metal_black', 0, 0.755, -D / 2 + 0.12, 0.22, 0.02, 0.16);
    f.box('metal_black', 0, 0.775, -D / 2 + 0.14, 0.04, 0.2, 0.03);
    f.box('plastic_black', 0, 0.9, -D / 2 + 0.12, 0.6, 0.36, 0.03);
    f.box('screen', 0, 0.92, -D / 2 + 0.136, 0.56, 0.32, 0.002);
    f.box('plastic_black', 0, 0.755, 0.05, 0.42, 0.015, 0.14);
    chair(f, (it.x0 * 13) % 0.2, D / 2 - 0.12, 1);
  },
  Sofa(f, it) {
    const { W, D } = f;
    const fab = pick(FABRICS, it.x0 * 3 + it.z0);
    f.box(fab, 0, 0.06, 0, W, 0.36, D);
    f.box(fab, 0, 0.42, -D / 2 + 0.11, W, 0.42, 0.22);
    for (const s of [-1, 1]) f.box(fab, s * (W / 2 - 0.1), 0.42, 0, 0.2, 0.2, D);
    const n = Math.max(2, Math.round((W - 0.4) / 0.7));
    for (let i = 0; i < n; i++) f.box(fab, -W / 2 + 0.2 + ((i + 0.5) * (W - 0.4)) / n, 0.42, 0.06, (W - 0.4) / n - 0.03, 0.1, D - 0.3);
    for (const s of [-1, 1]) for (const z of [-1, 1]) f.box('metal_black', s * (W / 2 - 0.08), 0, z * (D / 2 - 0.08), 0.04, 0.06, 0.04);
  },
  Armchair(f, it) {
    MODELS.Sofa(f, it);
  },
  'TV unit'(f) {
    const { W, D } = f;
    f.box('wood_walnut', 0, 0.08, 0, W, 0.38, D);
    for (const s of [-1, 1]) f.box('metal_black', s * (W / 2 - 0.06), 0, 0, 0.04, 0.08, D - 0.06);
    f.box('plastic_black', 0, 0.48, -D / 2 + 0.12, 0.3, 0.02, 0.18);
    f.box('plastic_black', 0, 0.5, -D / 2 + 0.12, 0.05, 0.08, 0.05);
    f.box('plastic_black', 0, 0.58, -D / 2 + 0.12, Math.min(1.4, W - 0.1), 0.78, 0.04);
    f.box('screen', 0, 0.6, -D / 2 + 0.141, Math.min(1.36, W - 0.14), 0.74, 0.002);
  },
  'Dining table'(f) {
    const { W, D } = f;
    f.box('wood_oak', 0, 0.72, 0, W, 0.04, D);
    legs(f, 'wood_walnut', W, D, 0.72, 0.06, 0.06);
    for (const sz of [-1, 1]) for (const sx of [-0.25, 0.25]) {
      const lz = sz * (D / 2 - 0.12);
      f.box('wood_walnut', sx * W, 0.44, lz, 0.42, 0.04, 0.4);
      legs({ box: (m, x, y, z, a, b, c) => f.box(m, sx * W + x, y, lz + z, a, b, c) }, 'wood_walnut', 0.42, 0.4, 0.44, 0.03);
      f.box('wood_walnut', sx * W, 0.48, lz + sz * 0.19, 0.42, 0.45, 0.03);
    }
  },
  Counter(f) {
    const { W, D } = f;
    f.box('plastic_black', 0, 0, 0.02, W - 0.04, 0.1, D - 0.06);
    f.box('laminate', 0, 0.1, 0, W, 0.76, D);
    f.box('counter_stone', 0, 0.86, 0.01, W + 0.02, 0.04, D + 0.03);
    const doors = Math.max(1, Math.round(W / 0.6));
    for (let i = 1; i < doors; i++) f.box('plastic_black', -W / 2 + (i * W) / doors, 0.14, D / 2 + 0.002, 0.006, 0.68, 0.004);
    for (let i = 0; i < doors; i++) f.box('chrome', -W / 2 + ((i + 0.5) * W) / doors, 0.78, D / 2 + 0.012, 0.16, 0.015, 0.02);
    if (W > 2) {
      f.box('steel', -W / 4, 0.86, 0, 0.5, 0.045, 0.38);
      f.cyl('chrome', -W / 4, 0.9, -D / 2 + 0.08, 0.015, 0.26, 6);
      f.box('chrome', -W / 4, 1.14, -D / 2 + 0.1, 0.03, 0.03, 0.18);
      // wall cabinets above
      f.box('laminate', 0, 1.5, -D / 2 + 0.17, W, 0.7, 0.34);
    }
  },
  'Prep island'(f) {
    MODELS.Counter(f);
  },
  Fridge(f) {
    const { W, D } = f;
    f.box('steel', 0, 0, 0, W, 1.9, D);
    f.box('metal_black', 0, 1.2, D / 2 + 0.002, W - 0.02, 0.008, 0.004);
    f.box('chrome', W / 2 - 0.08, 0.6, D / 2 + 0.03, 0.02, 1.0, 0.03);
  },
  Toilet(f) {
    const { D } = f;
    f.box('ceramic', 0, 0, -D / 2 + 0.1, 0.38, 0.8, 0.18);
    f.cyl('ceramic', 0, 0, 0.06, 0.15, 0.4, 14, 0.19);
    f.cyl('plastic_white', 0, 0.4, 0.06, 0.19, 0.03, 14);
  },
  Basin(f) {
    const { W, D } = f;
    f.box('ceramic', 0, 0, -D / 2 + 0.1, 0.14, 0.7, 0.14);
    f.box('ceramic', 0, 0.7, 0, W, 0.16, D);
    f.cyl('chrome', 0, 0.86, -D / 2 + 0.06, 0.015, 0.16, 6);
    f.box('mirror', 0, 1.15, -D / 2 + 0.01, W, 0.7, 0.01);
  },
  Basins(f) {
    const { W, D } = f;
    f.box('laminate', 0, 0.2, 0, W, 0.58, D);
    f.box('counter_stone', 0, 0.78, 0, W + 0.02, 0.05, D + 0.02);
    for (const s of [-1, 1]) {
      f.cyl('ceramic', s * W * 0.25, 0.83, 0, 0.18, 0.06, 14);
      f.cyl('chrome', s * W * 0.25, 0.83, -D / 2 + 0.07, 0.015, 0.2, 6);
    }
    f.box('mirror', 0, 1.1, -D / 2 + 0.01, W, 0.9, 0.01);
  },
  WC(f) {
    const { W, D } = f;
    f.box('laminate', -W / 2 + 0.015, 0.12, 0, 0.03, 1.9, D);
    f.box('laminate', W / 2 - 0.015, 0.12, 0, 0.03, 1.9, D);
    f.box('laminate', 0, 0.12, D / 2 - 0.015, W - 0.06, 1.9, 0.03);
    f.box('ceramic', 0, 0, -D / 2 + 0.12, 0.38, 0.8, 0.18);
    f.cyl('ceramic', 0, 0, -D / 2 + 0.5, 0.15, 0.4, 14, 0.19);
  },
  Cabinet(f) {
    const { W, D } = f;
    f.box('plaster_grey', 0, 0, 0, W, 1.2, D);
    for (let i = 1; i < 4; i++) f.box('metal_black', 0, i * 0.3, D / 2 + 0.002, W - 0.04, 0.006, 0.004);
    for (let i = 0; i < 4; i++) f.box('chrome', 0, i * 0.3 + 0.2, D / 2 + 0.012, 0.14, 0.02, 0.02);
  },
  'Meeting table'(f) {
    const { W, D } = f;
    f.box('wood_walnut', 0, 0.72, 0, W, 0.04, D);
    for (const s of [-1, 1]) f.box('metal_black', s * (W / 2 - 0.4), 0, 0, 0.08, 0.72, D * 0.6);
    const n = Math.max(1, Math.floor(W / 0.75));
    for (let i = 0; i < n; i++) {
      const lx = -W / 2 + ((i + 0.5) * W) / n;
      chair(f, lx, -D / 2 + 0.16, -1, 'leather_black');
      chair(f, lx, D / 2 - 0.16, 1, 'leather_black');
    }
  },
  Shelving(f, it) {
    const { W, D, } = f;
    const H = it.h;
    for (const s of [-1, 1]) f.box('metal_black', s * (W / 2 - 0.02), 0, 0, 0.04, H, D);
    const n = 4;
    for (let i = 0; i <= n; i++) {
      const y = 0.08 + (i * (H - 0.12)) / n;
      f.box('steel', 0, y, 0, W - 0.08, 0.025, D);
      if (i === n) break;
      let x = -W / 2 + 0.1;
      let k = it.x0 * 31 + it.z0 * 17 + i;
      while (x < W / 2 - 0.3) {
        k = (k * 1103515245 + 12345) % 2147483647;
        const bw = 0.18 + (k % 100) / 400;
        const bh = 0.12 + (k % 37) / 200;
        if (k % 5) f.box(k % 3 ? 'cardboard' : 'plastic_white', x + bw / 2, y + 0.025, 0, bw, Math.min(bh, (H - 0.12) / n - 0.06), D - 0.08);
        x += bw + 0.04;
      }
    }
  },
  Table(f) {
    f.cyl('wood_oak', 0, 0.71, 0, Math.min(f.W, f.D) / 2, 0.035, 18);
    f.cyl('metal_black', 0, 0, 0, 0.025, 0.71, 6);
    f.cyl('metal_black', 0, 0, 0, 0.22, 0.02, 12);
  },
  Pool(f) {
    const { W, D } = f;
    f.box('tiles_white', 0, 0, -D / 2 + 0.15, W, 0.5, 0.3);
    f.box('tiles_white', 0, 0, D / 2 - 0.15, W, 0.5, 0.3);
    f.box('tiles_white', -W / 2 + 0.15, 0, 0, 0.3, 0.5, D - 0.6);
    f.box('tiles_white', W / 2 - 0.15, 0, 0, 0.3, 0.5, D - 0.6);
    f.box('tiles_white', 0, 0, 0, W - 0.6, 0.05, D - 0.6);
    f.box('water', 0, 0.05, 0, W - 0.6, 0.38, D - 0.6);
  },
  'Low table'(f) {
    f.box('wood_walnut', 0, 0.38, 0, f.W, 0.05, f.D);
    legs(f, 'metal_black', f.W, f.D, 0.38, 0.03);
  },
  Rack(f) {
    const { W, D } = f;
    f.box('plastic_black', 0, 0, 0, W, 2.1, D);
    for (const s of [1, -1]) {
      for (let i = 0; i < 14; i++) {
        f.box('metal_black', 0, 0.1 + i * 0.14, s * (D / 2 + 0.002), W - 0.06, 0.1, 0.004);
        f.box(i % 3 ? 'led_green' : 'led_red', -W / 2 + 0.08, 0.14 + i * 0.14, s * (D / 2 + 0.006), 0.02, 0.02, 0.004);
      }
    }
  },
  'Fire panel'(f) {
    const { W, D } = f;
    f.box('safety_red', 0, 0.3, 0, W, 1.4, D);
    f.box('plastic_black', 0, 1.1, D / 2 + 0.002, W * 0.5, 0.35, 0.004);
    for (let i = 0; i < 6; i++) f.box(i % 2 ? 'led_green' : 'led_red', -W / 4 + i * 0.1, 0.9, D / 2 + 0.006, 0.03, 0.03, 0.004);
  },
  'Reception desk'(f) {
    const { W, D } = f;
    f.box('wood_walnut', 0, 0, 0, W, 1.05, D);
    f.box('counter_stone', 0, 1.05, 0.05, W + 0.04, 0.05, D + 0.12);
    f.box('stone_light', 0, 0.12, D / 2 + 0.005, W - 0.2, 0.8, 0.01);
    f.box('plastic_black', -W / 4, 1.1, -0.1, 0.5, 0.32, 0.03);
    f.box('screen', -W / 4, 1.12, -0.084, 0.46, 0.28, 0.002);
  },
  Bench(f) {
    const { W, D } = f;
    for (let i = 0; i < 4; i++) f.box('wood_oak', 0, 0.4, -D / 2 + 0.07 + (i * (D - 0.1)) / 4, W, 0.04, (D - 0.14) / 4);
    for (const s of [-1, 1]) f.box('metal_black', s * (W / 2 - 0.15), 0, 0, 0.05, 0.4, D - 0.04);
  },
  'Plant unit'(f) {
    const { W, D } = f;
    f.box('hvac', 0, 0, 0, W, 1.5, D);
    f.box('metal_black', 0, 1.5, 0, W, 0.05, D);
    for (const s of [-1, 1]) {
      f.cyl('metal_black', s * W * 0.25, 1.55, 0, Math.min(W, D) * 0.2, 0.2, 18);
      f.cyl('steel', s * W * 0.25, 1.75, 0, Math.min(W, D) * 0.03, 0.03, 8);
    }
    for (let i = 0; i < 10; i++) f.box('metal_black', -W / 2 + 0.2 + (i * (W - 0.4)) / 9, 0.2, D / 2 + 0.002, 0.03, 1.1, 0.004);
  },
};

export function buildFurniture(kit, items) {
  for (const it of items) {
    const f = frame(kit, it);
    const model = MODELS[it.name];
    if (model) model(f, it);
    else f.box('wood_light', 0, 0, 0, f.W, it.h, f.D);
  }
}

// Decorative potted plants (no collision): placed in hall corners.
export function plant(kit, x, y, z, s = 1) {
  kit.cyl('plastic_black', x, y, z, 0.22 * s, 0.45 * s, 12, 0.26 * s);
  kit.cyl('soil', x, y + 0.44 * s, z, 0.24 * s, 0.02, 12);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    kit.cyl('plant', x + Math.cos(a) * 0.12 * s, y + 0.46 * s, z + Math.sin(a) * 0.12 * s, 0.11 * s, (0.7 + (i % 3) * 0.25) * s, 6, 0.02);
  }
}
