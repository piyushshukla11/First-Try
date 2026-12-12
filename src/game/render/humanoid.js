// Articulated fighter: suit, armour plates in the character's colour, helmet with a glowing visor,
// legs and arms on joints. Procedural animation: walk/run cycle, aim pitch, hit flinch, death fall.
import * as THREE from 'three';
import { buildGun } from './guns.js';

const geo = {
  thigh: new THREE.CapsuleGeometry(0.075, 0.3, 4, 10),
  shin: new THREE.CapsuleGeometry(0.06, 0.3, 4, 10),
  boot: new THREE.BoxGeometry(0.12, 0.09, 0.24),
  pelvis: new THREE.BoxGeometry(0.32, 0.17, 0.2),
  torso: new THREE.CapsuleGeometry(0.16, 0.26, 4, 12),
  vest: new THREE.BoxGeometry(0.36, 0.38, 0.25),
  pack: new THREE.BoxGeometry(0.28, 0.34, 0.12),
  pouch: new THREE.BoxGeometry(0.08, 0.09, 0.05),
  upper: new THREE.CapsuleGeometry(0.055, 0.2, 4, 8),
  fore: new THREE.CapsuleGeometry(0.048, 0.2, 4, 8),
  hand: new THREE.BoxGeometry(0.07, 0.08, 0.1),
  pad: new THREE.SphereGeometry(0.075, 10, 8),
  neck: new THREE.CylinderGeometry(0.055, 0.06, 0.08, 10),
  helmet: new THREE.SphereGeometry(0.145, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.62),
  head: new THREE.SphereGeometry(0.115, 14, 12),
  visor: new THREE.BoxGeometry(0.2, 0.06, 0.06),
  ring: new THREE.RingGeometry(0.45, 0.55, 32),
};

function limbTo(parent, geom, mat, len) {
  // a capsule hanging down from its joint
  const m = new THREE.Mesh(geom, mat);
  m.position.y = -len / 2;
  m.castShadow = true;
  parent.add(m);
  return m;
}

export function makeHumanoid({ color = '#9ca3af', gunMats, weapon = 'rifle' }) {
  const accent = new THREE.Color(color);
  const plate = accent.clone().lerp(new THREE.Color('#3a3d42'), 0.45);
  const M = {
    suit: new THREE.MeshStandardMaterial({ color: '#2b2e33', roughness: 0.9 }),
    plate: new THREE.MeshStandardMaterial({ color: plate, roughness: 0.55, metalness: 0.2 }),
    dark: new THREE.MeshStandardMaterial({ color: '#16171a', roughness: 0.6 }),
    skin: new THREE.MeshStandardMaterial({ color: '#c08a6a', roughness: 0.7 }),
    visor: new THREE.MeshStandardMaterial({ color: '#05070a', emissive: accent, emissiveIntensity: 2.4, roughness: 0.1, metalness: 0.5 }),
  };
  const mats = Object.values(M);
  const root = new THREE.Group();
  const add = (parent, geom, mat, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geom, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    parent.add(m);
    return m;
  };

  const hips = new THREE.Group();
  hips.position.y = 0.94;
  root.add(hips);
  add(hips, geo.pelvis, M.suit, 0, 0, 0);

  const legs = [-1, 1].map((s) => {
    const hip = new THREE.Group();
    hip.position.set(s * 0.1, -0.04, 0);
    hips.add(hip);
    limbTo(hip, geo.thigh, M.suit, 0.42);
    add(hip, geo.pad, M.plate, 0, -0.42, -0.06).scale.set(0.9, 0.9, 0.7);
    const knee = new THREE.Group();
    knee.position.y = -0.42;
    hip.add(knee);
    limbTo(knee, geo.shin, M.suit, 0.4);
    add(knee, geo.boot, M.dark, 0, -0.43, -0.04);
    return { hip, knee };
  });

  const spine = new THREE.Group();
  spine.position.y = 0.08;
  hips.add(spine);
  add(spine, geo.torso, M.suit, 0, 0.27, 0);
  add(spine, geo.vest, M.plate, 0, 0.3, -0.01);
  add(spine, geo.pack, M.dark, 0, 0.32, 0.17);
  for (const x of [-0.11, 0, 0.11]) add(spine, geo.pouch, M.dark, x, 0.17, -0.15);
  add(spine, geo.neck, M.suit, 0, 0.53, 0);
  const head = new THREE.Group();
  head.position.y = 0.66;
  spine.add(head);
  add(head, geo.head, M.skin, 0, 0, 0);
  add(head, geo.helmet, M.plate, 0, 0.015, 0.005).scale.set(1, 1, 1.05);
  add(head, geo.visor, M.visor, 0, 0.0, -0.1);

  const arms = [-1, 1].map((s) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(s * 0.23, 0.46, 0);
    spine.add(shoulder);
    add(shoulder, geo.pad, M.plate, 0, 0.0, 0).scale.set(1, 0.8, 1);
    limbTo(shoulder, geo.upper, M.suit, 0.28);
    const elbow = new THREE.Group();
    elbow.position.y = -0.28;
    shoulder.add(elbow);
    limbTo(elbow, geo.fore, M.suit, 0.26);
    add(elbow, geo.hand, M.dark, 0, -0.29, 0);
    return { shoulder, elbow };
  });

  // weapon held in front of the chest
  const guns = {};
  const gunMount = new THREE.Group();
  gunMount.position.set(0.1, 0.3, -0.32);
  spine.add(gunMount);
  const setWeapon = (id) => {
    if (!gunMats) return;
    if (!guns[id]) {
      guns[id] = buildGun(id, gunMats).group;
      gunMount.add(guns[id]);
    }
    for (const [k, g] of Object.entries(guns)) g.visible = k === id;
  };
  setWeapon(weapon);

  // overview marker
  const ring = new THREE.Mesh(geo.ring, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, depthTest: false, transparent: true }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.05;
  ring.renderOrder = 998;
  ring.visible = false;
  root.add(ring);

  // X-ray: swap every material for a red silhouette drawn through walls
  const ghostMat = new THREE.MeshBasicMaterial({ color: '#ff3b3b', transparent: true, opacity: 0.6, depthTest: false, depthWrite: false });
  const meshes = [];
  root.traverse((o) => {
    if (o.isMesh && o !== ring) {
      o.userData.mat = o.material;
      meshes.push(o);
    }
  });
  let ghosted = false;
  let opacity = 1;

  let phase = 0;
  let hitAt = -9;
  let deadT = 0;
  let cr = 0; // crouch amount 0..1

  return {
    root,
    ring,
    setWeapon,
    setGhost(on) {
      if (on === ghosted) return;
      ghosted = on;
      root.traverse((o) => {
        if (!o.isMesh || o === ring) return;
        if (!o.userData.mat) {
          o.userData.mat = o.material;
          meshes.push(o);
        }
        o.material = on ? ghostMat : o.userData.mat;
        o.renderOrder = on ? 999 : 0;
      });
    },
    setOpacity(o) {
      if (o === opacity) return;
      opacity = o;
      const all = new Set([...mats, ...Object.values(gunMats || {})]);
      for (const m of all) {
        const t = o < 1;
        if (m.transparent !== t) {
          m.transparent = t;
          m.depthWrite = !t;
          m.needsUpdate = true;
        }
        m.opacity = o;
      }
    },
    hit(now) {
      hitAt = now;
    },
    // speed m/s, pitch radians, alive, dt seconds, now seconds
    update(dt, { speed = 0, pitch = 0, alive = true, now = 0, crouch = false }) {
      cr += ((crouch && alive ? 1 : 0) - cr) * (1 - Math.exp(-dt * 12));
      if (!alive) {
        deadT = Math.min(1, deadT + dt * 2.2);
        const e = 1 - (1 - deadT) ** 3;
        root.rotation.x = e * (Math.PI / 2) * 0.96;
        hips.position.y = 0.94 - e * 0.75;
        return;
      }
      deadT = 0;
      root.rotation.x = 0;
      const k = Math.min(1, speed / 3.2);
      const run = speed > 4.5 ? 1.25 : 1;
      phase += dt * (2.2 + speed * 1.6);
      const sw = Math.sin(phase);
      const A = 0.55 * k * run;
      // crouch: thighs forward, knees bent, hips down, torso leaning in (walk swing shrinks)
      const ws = 1 - cr * 0.7;
      legs[0].hip.rotation.x = sw * A * ws + cr * 1.1;
      legs[1].hip.rotation.x = -sw * A * ws + cr * 1.1;
      legs[0].knee.rotation.x = -Math.max(0, -Math.cos(phase)) * A * 1.5 * ws - cr * 1.6;
      legs[1].knee.rotation.x = -Math.max(0, Math.cos(phase)) * A * 1.5 * ws - cr * 1.6;
      hips.position.y = 0.94 - cr * 0.33 + Math.abs(Math.cos(phase)) * 0.035 * k * ws;
      // aim pose: both arms forward holding the weapon, torso follows aim pitch
      const flinch = Math.max(0, 1 - (now - hitAt) / 0.25);
      spine.rotation.x = THREE.MathUtils.clamp(pitch, -0.7, 0.7) * 0.55 + flinch * 0.25 + k * 0.08 - cr * 0.22;
      spine.rotation.y = Math.sin(phase * 0.5) * 0.03 * k;
      head.rotation.x = THREE.MathUtils.clamp(pitch, -0.7, 0.7) * 0.35;
      arms[1].shoulder.rotation.set(1.15, 0, -0.15);
      arms[1].elbow.rotation.set(0.9, 0, 0);
      arms[0].shoulder.rotation.set(1.35, 0, 0.55);
      arms[0].elbow.rotation.set(0.55, 0, 0.2);
      gunMount.position.y = 0.3 + Math.sin(phase * 2) * 0.008 * k;
    },
  };
}
