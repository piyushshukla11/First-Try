// Material library (PBR). Textured materials use the procedural textures with a real-world scale.
import * as THREE from 'three';
import { texture } from './textures.js';

function textured(kind, scale, params = {}, texOpts = {}) {
  const t = texture(kind, texOpts);
  const sx = Array.isArray(scale) ? scale[0] : scale;
  const sy = Array.isArray(scale) ? scale[1] : scale;
  const m = new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0, ...params });
  for (const k of ['map', 'bumpMap', 'emissiveMap']) {
    if (!t[k]) continue;
    const c = t[k].clone();
    c.repeat.set(1 / sx, 1 / sy);
    c.needsUpdate = true;
    m[k] = c;
  }
  if (m.bumpMap) m.bumpScale = params.bumpScale ?? 1.2;
  if (m.emissiveMap) m.emissive = new THREE.Color('#ffffff');
  return m;
}

const plain = (color, params = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0, ...params });

export function makeMaterials() {
  const M = {
    // walls
    plaster_warm: textured('plaster', 3, { roughness: 0.92 }, { tone: [214, 206, 192] }),
    plaster_cool: textured('plaster', 3, { roughness: 0.92 }, { tone: [204, 208, 212] }),
    plaster_grey: textured('plaster', 3, { roughness: 0.95 }, { tone: [178, 180, 182] }),
    concrete: textured('concrete', 4, { roughness: 0.95 }),
    concrete_dark: textured('concrete', 4, { roughness: 0.95, color: '#8a8a8a' }),
    skirting: plain('#3a3b3d', { roughness: 0.5 }),
    frame: plain('#f0eee9', { roughness: 0.45 }),
    safety_red: plain('#b91c1c', { roughness: 0.5 }),
    // floors
    wood_oak: textured('wood', 2.4, { roughness: 0.55 }),
    wood_dark: textured('wood', 2.4, { roughness: 0.5 }, { tone: [96, 64, 42] }),
    carpet_blue: textured('carpet', 2, { roughness: 1 }, { tone: [72, 82, 102] }),
    carpet_grey: textured('carpet', 2, { roughness: 1 }, { tone: [104, 104, 108] }),
    carpet_wine: textured('carpet', 2, { roughness: 1 }, { tone: [112, 58, 62] }),
    stone_light: textured('stone', 2.4, { roughness: 0.35 }),
    stone_dark: textured('stone', 2.4, { roughness: 0.3 }, { tone: [92, 92, 96] }),
    tiles_white: textured('tiles', 1.2, { roughness: 0.3 }),
    tiles_grey: textured('tiles', 1.2, { roughness: 0.35 }, { tone: [150, 152, 156] }),
    concrete_floor: textured('concrete', 4, { roughness: 0.8, color: '#b8b8b4' }),
    membrane: textured('membrane', 4, { roughness: 0.9 }),
    steel_floor: textured('brushed', 1, { roughness: 0.35, metalness: 0.8 }),
    // ceiling + light
    ceiling: textured('ceiling', 2.4, { roughness: 0.95, color: '#d9d9d6' }),
    light_panel: new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#fff6e6', emissiveIntensity: 3.2, roughness: 0.4 }),
    exit_sign: new THREE.MeshStandardMaterial({ color: '#0f5132', emissive: '#22c55e', emissiveIntensity: 3.5 }),
    // furniture
    wood_light: textured('wood', 1.5, { roughness: 0.6 }, { tone: [196, 160, 118] }),
    wood_walnut: textured('wood', 1.5, { roughness: 0.5 }, { tone: [92, 60, 40] }),
    fabric_charcoal: textured('fabric', 0.4, { color: '#4a4c50', roughness: 1 }),
    fabric_sand: textured('fabric', 0.4, { color: '#bfae94', roughness: 1 }),
    fabric_navy: textured('fabric', 0.4, { color: '#2f3d5c', roughness: 1 }),
    fabric_olive: textured('fabric', 0.4, { color: '#5f6644', roughness: 1 }),
    fabric_rust: textured('fabric', 0.4, { color: '#9a5136', roughness: 1 }),
    fabric_white: textured('fabric', 0.4, { color: '#ecebe7', roughness: 1 }),
    leather_black: plain('#1c1c1e', { roughness: 0.45 }),
    metal_black: plain('#202124', { roughness: 0.4, metalness: 0.6 }),
    chrome: plain('#d8dadf', { roughness: 0.15, metalness: 1 }),
    steel: textured('brushed', 0.6, { roughness: 0.3, metalness: 0.85 }),
    ceramic: plain('#f4f4f2', { roughness: 0.15 }),
    counter_stone: textured('stone', 1.2, { roughness: 0.2 }, { tone: [60, 60, 62] }),
    laminate: plain('#d9d6cf', { roughness: 0.5 }),
    plastic_black: plain('#141416', { roughness: 0.4 }),
    plastic_white: plain('#e8e8e6', { roughness: 0.4 }),
    screen: new THREE.MeshStandardMaterial({ color: '#05070a', emissive: '#1e3a5f', emissiveIntensity: 0.9, roughness: 0.15 }),
    led_green: new THREE.MeshStandardMaterial({ color: '#000', emissive: '#4ade80', emissiveIntensity: 3 }),
    led_red: new THREE.MeshStandardMaterial({ color: '#000', emissive: '#ef4444', emissiveIntensity: 3 }),
    lamp: new THREE.MeshStandardMaterial({ color: '#fff', emissive: '#ffd9a0', emissiveIntensity: 2 }),
    cardboard: plain('#a07d55', { roughness: 0.95 }),
    plant: plain('#3f6b3a', { roughness: 0.8 }),
    soil: plain('#3a2c20', { roughness: 1 }),
    water: new THREE.MeshStandardMaterial({ color: '#2a8aa8', roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.8 }),
    sea: new THREE.MeshStandardMaterial({ color: '#1c4a5c', roughness: 0.18, metalness: 0.15 }),
    mirror: plain('#c9d3dc', { roughness: 0.02, metalness: 1 }),
    hvac: textured('brushed', 1, { roughness: 0.5, metalness: 0.6, color: '#9aa0a6' }),
    // shell / exterior
    glass: new THREE.MeshStandardMaterial({ color: '#8fb3c9', roughness: 0.04, metalness: 0.9, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.6 }),
    mullion: plain('#2b2f34', { roughness: 0.35, metalness: 0.8 }),
    spandrel: plain('#1d2126', { roughness: 0.25, metalness: 0.6 }),
    column: textured('concrete', 3, { roughness: 0.9, color: '#c9c7c2' }),
    pavers: textured('pavers', 3, { roughness: 0.85 }),
    asphalt: textured('asphalt', 8, { roughness: 0.95 }),
    city: textured('facade', [12, 14], { roughness: 0.6, metalness: 0.3, emissiveIntensity: 0.7 }, { lit: 0.3 }),
    city_roof: plain('#2a2c30', { roughness: 0.9 }),
    lane: plain('#d8d4c8', { roughness: 0.8 }),
    // city
    brick_red: textured('brick', [3.2, 3.2], { roughness: 0.9, bumpScale: 1.6 }),
    brick_tan: textured('brick', [3.2, 3.2], { roughness: 0.9, bumpScale: 1.6 }, { tone: [176, 140, 96] }),
    plaster_light: textured('plaster', 3, { roughness: 0.9 }, { tone: [222, 216, 204] }),
    plaster_dark: textured('plaster', 3, { roughness: 0.9 }, { tone: [92, 96, 112] }),
    corrugated_grey: textured('corrugated', [2.4, 2.4], { roughness: 0.55, metalness: 0.5, bumpScale: 2 }),
    grass: textured('grass', 3, { roughness: 1 }),
    hedge: textured('leaves', 1.5, { roughness: 1, bumpScale: 3 }),
    curb: textured('concrete', 2, { roughness: 0.9, color: '#c8c6c0' }),
    sidewalk: textured('pavers', 2, { roughness: 0.9, color: '#d6d2ca' }),
    window: new THREE.MeshStandardMaterial({ color: '#22313f', emissive: '#7d93a8', emissiveIntensity: 0.32, roughness: 0.08, metalness: 0.6, envMapIntensity: 1.4 }),
    window_frame: plain('#2a2d31', { roughness: 0.5, metalness: 0.5 }),
    shopfront: new THREE.MeshStandardMaterial({ color: '#3a4a58', roughness: 0.05, metalness: 0.4, transparent: true, opacity: 0.35, depthWrite: false, envMapIntensity: 1.6 }),
    rubber: plain('#151515', { roughness: 0.9 }),
    car_glass: new THREE.MeshStandardMaterial({ color: '#10161c', roughness: 0.05, metalness: 0.6, envMapIntensity: 1.5 }),
    headlight: new THREE.MeshStandardMaterial({ color: '#f1f1ea', emissive: '#fff8e0', emissiveIntensity: 0.6, roughness: 0.2 }),
    taillight: new THREE.MeshStandardMaterial({ color: '#5a0d0d', emissive: '#ff2a2a', emissiveIntensity: 0.5, roughness: 0.3 }),
    barrier: textured('concrete', 2, { roughness: 0.85, color: '#d9d6cf' }),
    stripe_red: plain('#c0392b', { roughness: 0.6 }),
    stripe_white: plain('#f1f1f1', { roughness: 0.6 }),
    sandbag: textured('fabric', 0.6, { color: '#9c8a64', roughness: 1 }),
    pallet: textured('wood', 1.2, { roughness: 0.9 }, { tone: [170, 140, 100] }),
    crate: textured('wood', 1.0, { roughness: 0.85 }, { tone: [150, 112, 70] }),
    bark: plain('#4a3626', { roughness: 1 }),
    foliage: textured('leaves', 1.2, { roughness: 1, bumpScale: 2, color: '#9fc58a' }),
    lamp_head: new THREE.MeshStandardMaterial({ color: '#fff', emissive: '#ffe2b0', emissiveIntensity: 0.9 }),
    signal_red: new THREE.MeshStandardMaterial({ color: '#300', emissive: '#ff3b30', emissiveIntensity: 2 }),
    signal_green: new THREE.MeshStandardMaterial({ color: '#030', emissive: '#34d399', emissiveIntensity: 2 }),
    cone: plain('#f97316', { roughness: 0.6 }),
    road_paint: plain('#e9e6dc', { roughness: 0.8 }),
    road_yellow: plain('#e0b43a', { roughness: 0.8 }),
  };
  // floors and ceilings are single quads: let both sides block the sun so light can't leak between storeys
  for (const m of Object.values(M)) m.shadowSide = THREE.DoubleSide;
  // paints and tinted sheet metal on demand: M.paint('#123456'), M.tinted('corrugated', '#9a3412')
  Object.defineProperty(M, 'paint', {
    enumerable: false,
    value(color, params = {}) {
      const key = `paint_${color}`;
      if (!M[key]) {
        M[key] = plain(color, { roughness: 0.32, metalness: 0.55, ...params });
        M[key].shadowSide = THREE.DoubleSide;
      }
      return key;
    },
  });
  Object.defineProperty(M, 'tinted', {
    enumerable: false,
    value(kind, color, scale = 2.4) {
      const key = `${kind}_${color}`;
      if (!M[key]) {
        M[key] = textured(kind, [scale, scale], { roughness: 0.6, metalness: 0.4, color, bumpScale: 2 }, { tone: [235, 235, 235] });
        M[key].shadowSide = THREE.DoubleSide;
      }
      return key;
    },
  });
  return M;
}

// Room type -> floor material, per building programme.
export function floorMaterial(room, levelKind) {
  switch (room.type) {
    case 'living':
    case 'bedroom':
      return levelKind === 'penthouse' ? 'wood_dark' : 'wood_oak';
    case 'hotel':
      return 'carpet_grey';
    case 'kitchen':
      return 'tiles_grey';
    case 'bath':
      return 'tiles_white';
    case 'office':
      return 'carpet_blue';
    case 'meeting':
      return 'carpet_grey';
    case 'retail':
    case 'lobby':
      return levelKind === 'lobby' ? 'stone_dark' : levelKind === 'hotel' ? 'carpet_wine' : 'stone_light';
    case 'cafe':
    case 'lounge':
      return 'wood_dark';
    case 'corridor':
      return levelKind === 'office' ? 'carpet_grey' : levelKind === 'hotel' ? 'carpet_wine' : levelKind === 'penthouse' ? 'wood_dark' : 'stone_light';
    case 'lift':
      return 'steel_floor';
    case 'roof':
      return 'membrane';
    default:
      return 'concrete_floor';
  }
}

export function wallMaterial(types) {
  if (types.has('stair')) return 'concrete';
  if (types.has('server') || types.has('service') || types.has('firecontrol')) return 'plaster_grey';
  for (const t of ['living', 'bedroom', 'kitchen', 'bath', 'hotel', 'lounge', 'cafe']) if (types.has(t)) return 'plaster_warm';
  return 'plaster_cool';
}
