// Bullet holes on walls (fade after a while), spark bursts on impact, red puffs on body hits,
// and a short muzzle light so gunfire lights up the room.
import * as THREE from 'three';

const MAX_DECALS = 160;
const MAX_SPARKS = 24;
const PER_BURST = 10;

function holeTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, 'rgba(10,10,10,1)');
  g.addColorStop(0.35, 'rgba(25,25,25,0.9)');
  g.addColorStop(0.6, 'rgba(60,60,60,0.35)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createEffects(scene) {
  const decalMat = new THREE.MeshBasicMaterial({ map: holeTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
  const decals = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.09, 0.09), decalMat, MAX_DECALS);
  decals.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  decals.count = 0;
  decals.frustumCulled = false;
  scene.add(decals);
  let di = 0;
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const zAxis = new THREE.Vector3(0, 0, 1);

  // sparks: one Points object, each burst owns PER_BURST slots
  const n = MAX_SPARKS * PER_BURST;
  const pos = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  const vel = new Float32Array(n * 3);
  const life = new Float32Array(n);
  const pgeo = new THREE.BufferGeometry();
  pgeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  pgeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const sparks = new THREE.Points(pgeo, new THREE.PointsMaterial({ size: 0.05, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  sparks.frustumCulled = false;
  scene.add(sparks);
  let si = 0;

  const muzzle = new THREE.PointLight('#ffc27a', 0, 7, 2);
  scene.add(muzzle);
  let muzzleT = 0;

  return {
    hole(p, nrm) {
      const k = di++ % MAX_DECALS;
      const nv = new THREE.Vector3(nrm.x, nrm.y, nrm.z);
      q.setFromUnitVectors(zAxis, nv);
      const s = 0.7 + Math.random() * 0.6;
      m4.compose(new THREE.Vector3(p.x + nrm.x * 0.008, p.y + nrm.y * 0.008, p.z + nrm.z * 0.008), q, new THREE.Vector3(s, s, s));
      decals.setMatrixAt(k, m4);
      decals.count = Math.min(MAX_DECALS, Math.max(decals.count, k + 1));
      decals.instanceMatrix.needsUpdate = true;
    },
    burst(p, nrm, blood = false) {
      const b = si++ % MAX_SPARKS;
      for (let i = 0; i < PER_BURST; i++) {
        const k = b * PER_BURST + i;
        pos[k * 3] = p.x;
        pos[k * 3 + 1] = p.y;
        pos[k * 3 + 2] = p.z;
        const r = () => (Math.random() - 0.5) * 2;
        const sp = blood ? 1.2 : 3 + Math.random() * 3;
        vel[k * 3] = (nrm.x + r() * 0.6) * sp;
        vel[k * 3 + 1] = (nrm.y + r() * 0.6 + 0.4) * sp;
        vel[k * 3 + 2] = (nrm.z + r() * 0.6) * sp;
        life[k] = blood ? 0.35 : 0.18 + Math.random() * 0.15;
        if (blood) {
          col[k * 3] = 0.55;
          col[k * 3 + 1] = 0.05;
          col[k * 3 + 2] = 0.04;
        } else {
          col[k * 3] = 1;
          col[k * 3 + 1] = 0.75;
          col[k * 3 + 2] = 0.35;
        }
      }
    },
    flash(p) {
      muzzle.position.set(p.x, p.y, p.z);
      muzzle.intensity = 6;
      muzzleT = 0.05;
    },
    update(dt) {
      for (let k = 0; k < n; k++) {
        if (life[k] <= 0) {
          if (pos[k * 3 + 1] > -900) pos[k * 3 + 1] = -999;
          continue;
        }
        life[k] -= dt;
        vel[k * 3 + 1] -= 9.8 * dt;
        pos[k * 3] += vel[k * 3] * dt;
        pos[k * 3 + 1] += vel[k * 3 + 1] * dt;
        pos[k * 3 + 2] += vel[k * 3 + 2] * dt;
      }
      pgeo.attributes.position.needsUpdate = true;
      pgeo.attributes.color.needsUpdate = true;
      muzzleT -= dt;
      muzzle.intensity = muzzleT > 0 ? 6 : 0;
    },
  };
}
