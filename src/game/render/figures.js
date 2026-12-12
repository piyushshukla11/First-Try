import * as THREE from 'three';

const bodyGeo = new THREE.CapsuleGeometry(0.27, 0.8, 4, 10);
const headGeo = new THREE.SphereGeometry(0.17, 14, 10);
const visorGeo = new THREE.BoxGeometry(0.26, 0.07, 0.1);
const gunGeo = new THREE.BoxGeometry(0.08, 0.1, 0.55);
const ringGeo = new THREE.RingGeometry(0.45, 0.55, 32);

// A plain monochrome fighter: capsule body, head, a red visor so you can read where it faces.
export function makeFigure(accent) {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshLambertMaterial({ color: accent, transparent: true, opacity: 1 });
  const darkMat = new THREE.MeshLambertMaterial({ color: '#262626', transparent: true, opacity: 1 });
  const visorMat = new THREE.MeshBasicMaterial({ color: '#ef4444', transparent: true, opacity: 1 });
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  body.position.y = 0.67;
  const head = new THREE.Mesh(headGeo, darkMat);
  head.position.y = 1.58;
  const visor = new THREE.Mesh(visorGeo, visorMat);
  visor.position.set(0, 1.6, -0.13);
  const gun = new THREE.Mesh(gunGeo, darkMat);
  gun.position.set(0.24, 1.15, -0.35);
  g.add(body, head, visor, gun);
  g.userData.mats = [bodyMat, darkMat, visorMat];

  // X-ray silhouette: drawn on top of everything while the viewer has X-ray active
  const ghostMat = new THREE.MeshBasicMaterial({ color: '#ef4444', transparent: true, opacity: 0.55, depthTest: false, depthWrite: false });
  const ghost = new THREE.Group();
  const gb = new THREE.Mesh(bodyGeo, ghostMat);
  gb.position.y = 0.67;
  const gh = new THREE.Mesh(headGeo, ghostMat);
  gh.position.y = 1.58;
  ghost.add(gb, gh);
  ghost.renderOrder = 999;
  gb.renderOrder = 999;
  gh.renderOrder = 999;
  ghost.visible = false;
  g.add(ghost);
  g.userData.ghost = ghost;

  // overview marker
  const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: '#ef4444', side: THREE.DoubleSide, depthTest: false, transparent: true }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.05;
  ring.renderOrder = 998;
  ring.visible = false;
  g.add(ring);
  g.userData.ring = ring;
  return g;
}

export function setFigureOpacity(fig, o) {
  for (const m of fig.userData.mats) m.opacity = o;
}
