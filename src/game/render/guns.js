// Weapon models (shared by the first-person view and the characters). Barrel points down -z,
// the origin is the grip. Each returns where the muzzle is.
import * as THREE from 'three';
import { Kit } from './kit.js';

export function gunMaterials() {
  const std = (color, roughness, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
  return {
    gunmetal: std('#2a2d31', 0.35, 0.85),
    polymer: std('#18191b', 0.6),
    tan: std('#8a7a5c', 0.7),
    wood: std('#6b4329', 0.55),
    steel: std('#9ca3ab', 0.25, 0.9),
    lens: new THREE.MeshStandardMaterial({ color: '#0b1a2a', roughness: 0.05, metalness: 0.6, emissive: '#0a2a3f', emissiveIntensity: 0.4 }),
    dot: new THREE.MeshStandardMaterial({ color: '#000', emissive: '#ff3b3b', emissiveIntensity: 4 }),
  };
}

const MODELS = {
  rifle(k) {
    k.box('gunmetal', -0.03, -0.04, -0.2, 0.03, 0.05, 0.22);
    k.box('polymer', -0.034, -0.035, -0.5, 0.034, 0.04, -0.2);
    k.cylZ('gunmetal', 0, 0.005, -0.62, -0.5, 0.011);
    k.cylZ('gunmetal', 0, 0.005, -0.66, -0.62, 0.016);
    k.box('polymer', -0.02, -0.24, -0.12, 0.02, -0.04, -0.04);
    k.box('polymer', -0.018, -0.17, 0.05, 0.018, -0.04, 0.1);
    k.box('polymer', -0.022, -0.06, 0.22, 0.022, 0.04, 0.46);
    k.box('gunmetal', -0.012, 0.05, -0.42, 0.012, 0.062, 0.18);
    k.cylZ('polymer', 0, 0.095, -0.12, 0.04, 0.019);
    k.cylZ('lens', 0, 0.095, -0.125, -0.12, 0.016);
    k.box('polymer', -0.012, 0.062, -0.08, 0.012, 0.08, -0.04);
    return -0.66;
  },
  smg(k) {
    k.box('gunmetal', -0.03, -0.04, -0.17, 0.03, 0.05, 0.13);
    k.cylZ('gunmetal', 0, 0.005, -0.42, -0.17, 0.022);
    k.box('polymer', -0.018, -0.3, -0.08, 0.018, -0.04, -0.02);
    k.box('polymer', -0.018, -0.16, 0.03, 0.018, -0.04, 0.08);
    k.box('steel', -0.026, -0.02, 0.13, -0.018, 0.0, 0.36);
    k.box('steel', 0.018, -0.02, 0.13, 0.026, 0.0, 0.36);
    k.box('polymer', -0.026, -0.06, 0.34, 0.026, 0.02, 0.38);
    k.box('polymer', -0.02, 0.05, -0.06, 0.02, 0.1, 0.02);
    k.box('dot', -0.003, 0.075, -0.061, 0.003, 0.081, -0.058);
    return -0.42;
  },
  shotgun(k) {
    k.box('gunmetal', -0.034, -0.045, -0.16, 0.034, 0.055, 0.18);
    k.cylZ('gunmetal', 0, 0.022, -0.78, -0.16, 0.017);
    k.cylZ('gunmetal', 0, -0.022, -0.64, -0.16, 0.015);
    k.box('wood', -0.03, -0.05, -0.5, 0.03, 0.006, -0.3);
    k.box('wood', -0.018, -0.16, 0.06, 0.018, -0.045, 0.12);
    k.box('wood', -0.026, -0.09, 0.18, 0.026, 0.04, 0.52);
    k.cylZ('steel', 0, 0.044, -0.78, -0.76, 0.004);
    return -0.78;
  },
  sniper(k) {
    k.box('gunmetal', -0.028, -0.04, -0.2, 0.028, 0.045, 0.2);
    k.cylZ('gunmetal', 0, 0.0, -0.98, -0.2, 0.014);
    k.cylZ('gunmetal', 0, 0.0, -1.02, -0.96, 0.02);
    k.box('tan', -0.034, -0.05, -0.55, 0.034, 0.02, -0.2);
    k.box('polymer', -0.02, -0.18, 0.06, 0.02, -0.04, 0.12);
    k.box('tan', -0.03, -0.08, 0.2, 0.03, 0.05, 0.56);
    k.box('tan', -0.024, 0.05, 0.3, 0.024, 0.085, 0.5);
    k.box('polymer', -0.02, -0.12, -0.08, 0.02, -0.04, -0.02);
    k.cylZ('polymer', 0, 0.1, -0.2, 0.14, 0.026);
    k.cylZ('polymer', 0, 0.1, -0.24, -0.2, 0.034);
    k.cylZ('lens', 0, 0.1, -0.245, -0.24, 0.03);
    k.box('polymer', -0.012, 0.045, -0.12, 0.012, 0.075, -0.08);
    k.box('polymer', -0.012, 0.045, 0.06, 0.012, 0.075, 0.1);
    k.cylZ('steel', 0.045, 0.02, 0.08, 0.1, 0.012);
    return -1.02;
  },
  pistol(k) {
    k.box('gunmetal', -0.017, 0.0, -0.17, 0.017, 0.042, 0.04);
    k.box('polymer', -0.016, -0.03, -0.14, 0.016, 0.0, 0.03);
    k.box('polymer', -0.016, -0.14, 0.0, 0.016, -0.02, 0.05);
    k.box('steel', -0.004, 0.042, -0.16, 0.004, 0.05, -0.15);
    return -0.17;
  },
};

export const GUN_IDS = Object.keys(MODELS);

// returns { group, muzzle } with one merged mesh per material
export function buildGun(id, mats) {
  const kit = new Kit(mats);
  const muzzle = MODELS[id](kit);
  const group = new THREE.Group();
  kit.build(group, { cast: true, receive: false });
  return { group, muzzle };
}
