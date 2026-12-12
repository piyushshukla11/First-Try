// What abilities look like: energy walls (Barrier, Bunker), healing fields (Mend), and expanding
// rings for instant abilities (Pulse sonar, Shockwave, Skyfall slam, Haste, Lifeline, decoy pops).
import * as THREE from 'three';

const RING_COLORS = {
  pulse: '#fde68a',
  shockwave: '#fb923c',
  slam: '#f97316',
  haste: '#38bdf8',
  lifeline: '#4ade80',
  overwatch: '#fde68a',
  'decoy-pop': '#5eead4',
  blinkfx: '#c4b5fd',
  sense: '#ef4444',
};

export function createAbilityFx(scene) {
  const walls = new Map(); // wall id -> mesh group
  const fields = new Map(); // field object -> mesh
  const wallMat = new THREE.MeshStandardMaterial({ color: '#7dd3fc', emissive: '#38bdf8', emissiveIntensity: 1.2, transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide, roughness: 0.2 });
  const edgeMat = new THREE.LineBasicMaterial({ color: '#e0f2fe', transparent: true, opacity: 0.9 });
  const fieldMat = new THREE.MeshBasicMaterial({ color: '#4ade80', transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
  const fieldEdge = new THREE.MeshBasicMaterial({ color: '#86efac', transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide });
  const rings = Array.from({ length: 16 }, () => {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.92, 1, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    m.visible = false;
    m.renderOrder = 60;
    scene.add(m);
    return { m, t0: 0, dur: 1, r: 1 };
  });
  let ringIdx = 0;
  let clock = 0;

  return {
    // keep the meshes in step with the sim's lists
    sync(simWalls, simFields) {
      const live = new Set();
      for (const w of simWalls) {
        live.add(w.id);
        if (walls.has(w.id)) continue;
        const g = new THREE.Group();
        const geo = new THREE.BoxGeometry(w.x1 - w.x0, w.y1 - w.y0, w.z1 - w.z0);
        g.add(new THREE.Mesh(geo, wallMat), new THREE.LineSegments(new THREE.EdgesGeometry(geo), edgeMat));
        g.position.set((w.x0 + w.x1) / 2, (w.y0 + w.y1) / 2, (w.z0 + w.z1) / 2);
        g.scale.y = 0.01;
        g.userData.born = clock;
        scene.add(g);
        walls.set(w.id, g);
      }
      for (const [id, g] of walls) {
        if (live.has(id)) continue;
        scene.remove(g);
        g.children.forEach((c) => c.geometry.dispose());
        walls.delete(id);
      }
      for (const f of simFields) {
        if (fields.has(f)) continue;
        const g = new THREE.Group();
        g.add(new THREE.Mesh(new THREE.CylinderGeometry(f.r, f.r, 1.6, 40, 1, true), fieldMat));
        g.add(new THREE.Mesh(new THREE.RingGeometry(f.r - 0.12, f.r, 48).rotateX(-Math.PI / 2), fieldEdge));
        g.children[0].position.y = 0.8;
        g.children[1].position.y = 0.05;
        g.position.set(f.x, f.y, f.z);
        scene.add(g);
        fields.set(f, g);
      }
      for (const [f, g] of fields) {
        if (simFields.includes(f)) continue;
        scene.remove(g);
        fields.delete(f);
      }
    },
    ring(kind, at, radius = 6, dur = 0.7) {
      const r = rings[ringIdx++ % rings.length];
      r.m.material.color.set(RING_COLORS[kind] || '#ffffff');
      r.m.position.set(at.x, at.y + 0.15, at.z);
      Object.assign(r, { t0: clock, dur, r: radius });
      r.m.visible = true;
    },
    update(dt) {
      clock += dt;
      for (const g of walls.values()) g.scale.y = Math.min(1, (clock - g.userData.born) / 0.25); // rise out of the floor
      for (const g of fields.values()) g.children[0].material.opacity = 0.14 + 0.06 * Math.sin(clock * 4);
      for (const r of rings) {
        if (!r.m.visible) continue;
        const k = (clock - r.t0) / r.dur;
        if (k >= 1) {
          r.m.visible = false;
          continue;
        }
        r.m.scale.setScalar(0.3 + k * r.r);
        r.m.material.opacity = (1 - k) * 0.85;
      }
    },
  };
}
