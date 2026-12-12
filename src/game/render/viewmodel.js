// First-person arms + weapon, drawn in their own pass on top of the world (so they never clip
// into walls). Handles sway, bob, recoil, reload and weapon-switch animation, muzzle flash.
import * as THREE from 'three';
import { buildGun, gunMaterials, GUN_IDS } from './guns.js';

// hand positions per weapon (gun-local): right on the grip, left on the fore-end
const HANDS = {
  rifle: { r: [0, -0.1, 0.07], l: [0, -0.03, -0.36], pos: [0.15, -0.17, -0.5], ads: [0, -0.095, -0.36] },
  smg: { r: [0, -0.1, 0.05], l: [0, -0.15, -0.05], pos: [0.14, -0.16, -0.42], ads: [0, -0.084, -0.32] },
  shotgun: { r: [0, -0.1, 0.09], l: [0, -0.04, -0.4], pos: [0.15, -0.17, -0.55], ads: [0, -0.042, -0.42] },
  sniper: { r: [0, -0.11, 0.09], l: [0, -0.03, -0.38], pos: [0.16, -0.17, -0.58], ads: [0, -0.11, -0.4] },
  pistol: { r: [0, -0.08, 0.02], l: [-0.02, -0.09, 0.02], pos: [0.12, -0.13, -0.34], ads: [0, -0.044, -0.3] },
};

function limb(mat, r) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.15, 1, 10), mat);
  return m;
}
function place(m, a, b) {
  const d = new THREE.Vector3().subVectors(b, a);
  m.position.copy(a).addScaledVector(d, 0.5);
  m.scale.set(1, d.length(), 1);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
}

export function createViewmodel() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.01, 10);
  scene.add(camera);
  scene.add(new THREE.HemisphereLight('#f3efe7', '#4a4440', 1.4));
  const key = new THREE.DirectionalLight('#ffffff', 1.6);
  key.position.set(1, 2, 1);
  scene.add(key);
  const mats = gunMaterials();
  const sleeve = new THREE.MeshStandardMaterial({ color: '#2b2e33', roughness: 0.9 });
  const glove = new THREE.MeshStandardMaterial({ color: '#141518', roughness: 0.6 });

  const rig = new THREE.Group(); // sway / bob / recoil
  camera.add(rig);
  const holder = new THREE.Group(); // gun-local space
  holder.scale.setScalar(0.8);
  rig.add(holder);
  const guns = {};
  for (const id of GUN_IDS) {
    const g = buildGun(id, mats);
    g.group.visible = false;
    holder.add(g.group);
    guns[id] = g;
  }
  // arms: forearm from off-screen to each hand, glove at the hand
  const rArm = limb(sleeve, 0.04);
  const lArm = limb(sleeve, 0.038);
  const rHand = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.07, 0.1), glove);
  const lHand = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.11), glove);
  holder.add(rArm, lArm, rHand, lHand);

  const flash = new THREE.Mesh(
    new THREE.PlaneGeometry(0.22, 0.22),
    new THREE.MeshBasicMaterial({ color: '#ffd9a0', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
  );
  holder.add(flash);
  const flash2 = flash.clone();
  flash2.rotation.y = Math.PI / 2;
  holder.add(flash2);

  let cur = null;
  const v = (a) => new THREE.Vector3(...a);
  function setWeapon(id) {
    if (id === cur) return;
    cur = id;
    for (const [k, g] of Object.entries(guns)) g.group.visible = k === id;
    const h = HANDS[id];
    rHand.position.copy(v(h.r));
    lHand.position.copy(v(h.l));
    // forearms run back toward the bottom corners of the screen (gun-local)
    place(rArm, v(h.r).add(new THREE.Vector3(0, -0.02, 0.04)), v(h.r).add(new THREE.Vector3(0.12, -0.28, 0.42)));
    place(lArm, v(h.l).add(new THREE.Vector3(0, -0.02, 0.03)), v(h.l).add(new THREE.Vector3(-0.2, -0.3, 0.38)));
    flash.position.set(0, 0.005, guns[id].muzzle - 0.06);
    flash2.position.copy(flash.position);
  }

  const st = { sway: new THREE.Vector2(), swayV: new THREE.Vector2(), ads: 0, kick: 0, flashT: 0, rot: 0 };
  return {
    scene,
    camera,
    setWeapon,
    muzzleWorld(mainCamera) {
      if (!cur) setWeapon('rifle');
      // muzzle position in world space (the viewmodel camera matches the main camera)
      const p = new THREE.Vector3(0, 0.005, guns[cur].muzzle);
      holder.localToWorld(p);
      camera.worldToLocal(p);
      return p.applyMatrix4(mainCamera.matrixWorld);
    },
    look(dx, dy) {
      st.swayV.x += dx * 0.00004;
      st.swayV.y += dy * 0.00004;
    },
    fire(kick) {
      st.kick = Math.min(st.kick + kick, 0.2);
      st.flashT = 0.05;
      st.rot = Math.random() * Math.PI;
    },
    // ads 0..1, bob phase, moving 0..1, draw 0..1 (1 = just switched), reload 0..1 progress
    update(dt, { aspect, fov, ads, bob, moving, draw, reload, visible }) {
      if (!cur) setWeapon('rifle');
      camera.aspect = aspect;
      camera.fov = fov;
      camera.updateProjectionMatrix();
      rig.visible = visible;
      st.swayV.multiplyScalar(Math.exp(-dt * 10));
      st.sway.add(st.swayV).multiplyScalar(Math.exp(-dt * 8));
      st.kick *= Math.exp(-dt * 14);
      st.flashT = Math.max(0, st.flashT - dt);
      const h = HANDS[cur];
      const p = v(h.pos).lerp(v(h.ads), ads);
      const bx = Math.sin(bob * 0.5) * 0.012 * moving * (1 - ads * 0.8);
      const by = -Math.abs(Math.cos(bob * 0.5)) * 0.01 * moving * (1 - ads * 0.8);
      const rl = Math.sin(reload * Math.PI);
      holder.position.set(p.x + bx - st.sway.x, p.y + by + st.sway.y - draw * 0.25 - rl * 0.08, p.z + st.kick);
      holder.rotation.set(st.kick * 2.2 - rl * 0.6 - draw * 0.6, st.sway.x * 2, rl * 0.35 + st.sway.x * 1.5);
      const f = st.flashT > 0 ? 1 : 0;
      flash.material.opacity = f;
      flash.rotation.z = st.rot;
      flash.scale.setScalar(0.7 + Math.random() * 0.6);
    },
  };
}
