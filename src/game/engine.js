// Rendering + input. Owns the Three.js scene and drives the player; game rules live in sim.js.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { World } from './world/world.js';
import { Nav } from './world/nav.js';
import { buildScene } from './render/buildScene.js';
import { buildRealScene } from './render/realScene.js';
import { createPost } from './render/post.js';
import { makeFigure, setFigureOpacity } from './render/figures.js';
import { drawPlan, drawMarker } from './render/plan2d.js';
import { GameSim, norm } from './sim.js';
import { WEAPONS, Arsenal, DRAW_TIME } from './actors/weapons.js';
import * as audio from './audio.js';
import { stepBody, jump } from './actors/body.js';
import { forward, yawTo } from './actors/actor.js';
import { POWERS, active } from './actors/powers.js';
import { STOREY, EYE, ST } from './constants.js';
import { LEVELS, BUILDING } from './layout/plan.js';
import { toWorld } from './layout/stairs.js';
import { areaOf } from './layout/process.js';
import { connectNet } from './net.js';
import { Actor } from './actors/actor.js';
import { BOT_CHARACTERS, PLAYER_CHARACTER } from './actors/characters.js';

const WALK = 3.2;
const RUN = 6.5;
const SENS = 0.0022;
const LABEL_RANGE = 15;

export function createGame({ container, overlay, minimap, onHud }) {
  // ------------------------------------------------------------ three setup
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.82;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  container.appendChild(renderer.domElement);
  const canvas = renderer.domElement;
  canvas.tabIndex = 0;
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog('#c9d1da', 420, 2600);
  const camera = new THREE.PerspectiveCamera(72, 1, 0.05, 12000);
  camera.rotation.order = 'YXZ';
  scene.add(camera);

  const world = new World();
  const nav = new Nav(world);
  const real = buildRealScene(world, scene, renderer);
  const vis = buildScene(world, scene); // the see-through blueprint look (X-Ray, V in Explore)
  vis.shell.shell.visible = false;
  const post = createPost(renderer, scene, camera);
  const settings = { quality: 'medium', fov: 74, sens: 1, volume: 0.6, invertY: false, labels: false, ...loadSettings() };
  applySettings();
  const sim = new GameSim(world, nav);
  const player = sim.player;
  const ownArea = new Map();
  for (const f of world.floors) {
    for (const r of f.rooms) {
      const kids = f.rooms.filter((o) => o !== r && o.x0 >= r.x0 && o.x1 <= r.x1 && o.z0 >= r.z0 && o.z1 <= r.z1);
      ownArea.set(r, areaOf(r) - kids.reduce((a, k) => a + areaOf(k), 0));
    }
  }

  const controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 15, 0);
  controls.enableDamping = true;
  controls.maxDistance = 400;
  controls.minDistance = 8;
  controls.enabled = false;

  // viewmodels: one model per weapon, plus a muzzle flash
  const gun = new THREE.Group();
  const gunMat = new THREE.MeshLambertMaterial({ color: '#2a2a2a' });
  const railMat = new THREE.MeshBasicMaterial({ color: '#d4d4d4' });
  const MODELS = {
    rifle: [[0.07, 0.09, 0.46, 0, 0, 0], [0.03, 0.02, 0.3, 0, 0.055, -0.04, railMat], [0.05, 0.14, 0.07, 0, -0.09, 0.1], [0.045, 0.12, 0.05, 0, -0.09, -0.06]],
    smg: [[0.075, 0.1, 0.3, 0, 0, 0.04], [0.04, 0.2, 0.05, 0, -0.13, -0.02], [0.05, 0.13, 0.06, 0, -0.08, 0.13], [0.025, 0.025, 0.12, 0, 0.01, -0.16, railMat]],
    shotgun: [[0.09, 0.09, 0.5, 0, 0, 0], [0.055, 0.05, 0.36, 0, -0.07, -0.05, railMat], [0.06, 0.14, 0.08, 0, -0.09, 0.17]],
    sniper: [[0.06, 0.08, 0.7, 0, 0, -0.08], [0.06, 0.06, 0.22, 0, 0.08, 0.02, railMat], [0.05, 0.15, 0.07, 0, -0.1, 0.17], [0.03, 0.09, 0.03, 0, -0.07, -0.05]],
    pistol: [[0.05, 0.08, 0.2, 0, 0, 0.05], [0.045, 0.14, 0.05, 0, -0.1, 0.12], [0.02, 0.015, 0.16, 0, 0.047, 0.04, railMat]],
  };
  const MUZZLE = { rifle: -0.25, smg: -0.24, shotgun: -0.27, sniper: -0.45, pistol: -0.06 };
  const models = {};
  for (const [id, parts] of Object.entries(MODELS)) {
    const g = new THREE.Group();
    for (const [w, h, d, x, y, z, mat] of parts) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat || gunMat);
      m.position.set(x, y, z);
      g.add(m);
    }
    g.visible = false;
    gun.add(g);
    models[id] = g;
  }
  gun.position.set(0.15, -0.15, -0.55);
  gun.scale.setScalar(0.6);
  const flash = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.9 }));
  flash.visible = false;
  gun.add(flash);
  gun.visible = false;
  camera.add(gun);
  const arms = new Arsenal();

  // ammo crates: 6 per level in corridors, halls and on the roof; refill every reserve, 25 s cooldown
  const crates = [];
  {
    let seed = 4242;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const crateGeo = new THREE.BoxGeometry(0.6, 0.36, 0.4);
    const crateEdges = new THREE.EdgesGeometry(crateGeo);
    for (let L = 0; L < world.levels; L++) {
      let n = 0;
      for (let tries = 0; n < 6 && tries < 4000; tries++) {
        const p = world.randomFree(L, rnd);
        const r = world.roomAt(L, p.x, p.z);
        if (!r || !['corridor', 'lobby', 'roof'].includes(r.type)) continue;
        if (world.stairNear(p.x, 0, p.z, 3) || world.liftNear(p.x, p.z)) continue;
        if (crates.some((c) => c.level === L && Math.hypot(c.x - p.x, c.z - p.z) < 10)) continue;
        const mat = new THREE.MeshLambertMaterial({ color: '#e5e5e5', emissive: '#404040', transparent: true, opacity: 0.95 });
        const lineMat = new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true });
        const g = new THREE.Group();
        g.add(new THREE.Mesh(crateGeo, mat), new THREE.LineSegments(crateEdges, lineMat));
        g.position.set(p.x, L * STOREY + 0.35, p.z);
        scene.add(g);
        crates.push({ level: L, x: p.x, z: p.z, readyAt: 0, g, mat, lineMat });
        n++;
      }
    }
  }

  // tracers
  const tracers = Array.from({ length: 32 }, () => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 1], 3));
    const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, depthWrite: false }));
    line.frustumCulled = false;
    line.renderOrder = 50;
    scene.add(line);
    return { line, until: 0 };
  });
  let tracerIdx = 0;

  // figures
  const figures = new Map();
  const figureFor = (a) => {
    if (!figures.has(a)) {
      const f = makeFigure(a.char.accent);
      if (a.isPlayer) f.userData.ring.material.color.set('#ffffff');
      scene.add(f);
      figures.set(a, f);
    }
    return figures.get(a);
  };

  // labels (DOM, constant screen size)
  const labelPool = [];
  const tagPool = [];
  const mkEl = (cls) => {
    const el = document.createElement('div');
    el.className = cls;
    el.style.display = 'none';
    overlay.appendChild(el);
    return el;
  };
  for (let i = 0; i < 48; i++) labelPool.push(mkEl('room-label'));
  for (let i = 0; i < 12; i++) tagPool.push(mkEl('name-tag'));

  // ------------------------------------------------------------ state
  const S = {
    view: 'overview',
    mode: 'explore',
    xrayLook: false,
    keys: new Set(),
    locked: false,
    dragging: false,
    firing: false,
    lastMouse: null,
    camY: 0,
    bob: 0,
    prompt: null,
    feed: [],
    hitAt: -9,
    hurtAt: -9,
    blinkAt: -9,
    fadeAt: -9,
    killer: null,
    recoil: 0,
    flashUntil: 0,
    level: 0,
    seen: new Map(),
    seenT: 0,
    hudT: 0,
    mapT: 0,
    running: true,
    botCount: 6,
    arrivedAt: -9,
  };
  sim.spawn(player, 0);
  Object.assign(player.body, { x: 0, z: -5, y: 0 });
  player.yaw = 0;
  S.camY = EYE;

  const levelOf = (a) => world.floorOf(a.body.y);

  // ------------------------------------------------------------ input
  const onKeyDown = (e) => {
    if (S.view !== 'fp') return;
    if (['Space', 'PageUp', 'PageDown', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
    if (e.repeat) return;
    S.keys.add(e.code);
    if (e.code === 'KeyE') changeFloor(1);
    if (e.code === 'KeyQ') changeFloor(-1);
    if (e.code === 'PageUp') jumpFloor(1);
    if (e.code === 'PageDown') jumpFloor(-1);
    if (e.code === 'Space' && player.alive && !player.riding) jump(player.body);
    if (e.code === 'KeyR') reload();
    for (const [id, w] of Object.entries(WEAPONS)) if (e.code === `Digit${w.key}`) selectWeapon(id);
    if (e.code === 'KeyV' && S.mode === 'explore') S.xrayLook = !S.xrayLook;
    for (const [id, p] of Object.entries(POWERS)) if (e.code === `Digit${p.key}`) usePower(id);
  };
  const onKeyUp = (e) => S.keys.delete(e.code);
  const onMouseDown = (e) => {
    if (S.view !== 'fp') return;
    audio.unlockAudio();
    canvas.focus();
    if (S.locked) {
      if (e.button === 0 && S.mode !== 'explore') {
        S.firing = true;
        S.pressFresh = true;
      }
      if (e.button === 2 && S.mode !== 'explore') S.aiming = true;
      return;
    }
    S.dragging = true;
    S.dragMoved = 0;
    S.lastMouse = [e.clientX, e.clientY];
  };
  const onMouseMove = (e) => {
    if (S.view !== 'fp') return;
    let dx = 0;
    let dy = 0;
    if (S.locked) {
      dx = e.movementX;
      dy = e.movementY;
    } else if (S.dragging && S.lastMouse) {
      dx = e.clientX - S.lastMouse[0];
      dy = e.clientY - S.lastMouse[1];
      S.lastMouse = [e.clientX, e.clientY];
      S.dragMoved += Math.abs(dx) + Math.abs(dy);
    } else return;
    const k = SENS * settings.sens * (S.locked ? 1 : 1.6) * (camera.fov / settings.fov); // slower when zoomed
    player.yaw -= dx * k;
    player.pitch = Math.max(-1.45, Math.min(1.45, player.pitch - dy * k * (settings.invertY ? -1 : 1)));
  };
  const onMouseUp = (e) => {
    if (S.view === 'fp' && S.dragging && S.dragMoved < 4 && !S.locked) {
      canvas.requestPointerLock?.()?.catch?.(() => {});
    }
    S.dragging = false;
    if (e.button === 2) S.aiming = false;
    else S.firing = false;
  };
  const onWheel = (e) => {
    if (S.view !== 'fp' || S.mode === 'explore') return;
    e.preventDefault();
    if (arms.cycle(Math.sign(e.deltaY), sim.now)) audio.sfx('switch');
  };
  const onLockChange = () => {
    S.locked = document.pointerLockElement === canvas;
    if (!S.locked) {
      S.firing = false;
      S.aiming = false;
    }
  };
  const onBlur = () => {
    S.keys.clear();
    S.firing = false;
    S.aiming = false;
  };
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keydown', audio.unlockAudio);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  window.addEventListener('keyup', onKeyUp);
  canvas.addEventListener('mousedown', onMouseDown);
  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('mouseup', onMouseUp);
  window.addEventListener('blur', onBlur);
  document.addEventListener('pointerlockchange', onLockChange);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  // ------------------------------------------------------------ actions
  function usePower(id) {
    if (!player.alive || player.riding || !player.powers[id]) return;
    if (!sim.usePower(player, id)) return;
    audio.sfx('power');
    if (id === 'blink') {
      S.blinkAt = performance.now();
      S.camY = player.body.y + EYE;
    }
  }

  function reload() {
    if (player.alive && arms.startReload(sim.now)) audio.sfx('reload');
  }

  function selectWeapon(id) {
    if (player.alive && arms.select(id, sim.now)) audio.sfx('switch');
  }

  function changeFloor(dir) {
    if (!player.alive) return;
    if (player.riding) {
      sim.startRide(player, player.riding.to + dir);
      return;
    }
    const p = S.prompt;
    if (!p) return;
    const L = levelOf(player);
    const to = L + dir;
    if (to < 0 || to > world.roof) return;
    if (p.kind === 'lift') {
      sim.startRide(player, to);
      player.yaw = 0;
    } else if (p.kind === 'stair') {
      const land = toWorld(p.st, 0.8, ST.wid / 2);
      Object.assign(player.body, { x: land.x, z: land.z, y: to * STOREY, vy: 0, grounded: true });
      player.yaw = yawTo(-p.st.ux, -p.st.uz); // facing out of the stair
      player.pitch = 0;
      S.camY = player.body.y + EYE;
      S.fadeAt = performance.now();
    }
  }

  function jumpFloor(dir) {
    if (S.mode !== 'explore' || !player.alive || player.riding) return;
    const to = levelOf(player) + dir;
    if (to < 0 || to > world.roof) return;
    const p = world.nearestFree(to, player.x, player.z);
    Object.assign(player.body, { x: p.x, z: p.z, y: to * STOREY, vy: 0, grounded: true });
    S.camY = player.body.y + EYE;
    S.fadeAt = performance.now();
  }

  const gauss = () => Math.random() + Math.random() + Math.random() - 1.5;
  function shootPlayer() {
    const now = sim.now;
    const w = arms.w;
    if (!w.auto && !S.pressFresh) return; // semi-automatic: one shot per click
    const r = arms.tryFire(now);
    if (r === 'wait') return;
    S.pressFresh = false;
    if (r === 'empty') {
      audio.sfx('reload');
      return;
    }
    if (r === 'dry') {
      audio.sfx('dry');
      S.dryAt = performance.now();
      return;
    }
    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    const spread = S.aiming ? w.aimSpread : player.moving > 0.5 ? w.moveSpread : w.spread;
    const o = { x: camera.position.x, y: camera.position.y, z: camera.position.z };
    if (net) S.pending = new Map();
    const ends = [];
    let hit = false;
    let head = false;
    for (let p = 0; p < w.pellets; p++) {
      const d = norm({ x: dir.x + gauss() * spread, y: dir.y + gauss() * spread, z: dir.z + gauss() * spread });
      const res = sim.fireRay(player, o, d, w.body, w.head, arms.cur, p > 0);
      if (ends.length < 4) ends.push(res.end);
      if (res.hit) {
        hit = true;
        head ||= res.head;
      }
    }
    if (net) {
      for (const [id, h] of S.pending) net.send({ t: 'hit', id, dmg: Math.round(h.dmg), head: h.head, w: arms.cur });
      S.pending = null;
      net.send({ t: 'shot', w: arms.cur, o: gunMuzzle(), e: ends });
    }
    if (hit) {
      S.hitAt = performance.now();
      S.hitHead = head;
      audio.sfx(head ? 'head' : 'hit');
    }
    audio.shot(arms.cur);
    S.recoil = Math.min(S.recoil + w.recoil, 0.14);
    player.pitch = Math.min(1.45, player.pitch + w.recoil * 0.12); // most kick recovers by itself
    S.flashUntil = performance.now() + 45;
  }

  function checkCrates() {
    const L = levelOf(player);
    for (const c of crates) {
      if (c.level !== L || sim.now < c.readyAt) continue;
      if (Math.hypot(c.x - player.x, c.z - player.z) > 1.1) continue;
      if (arms.topUp()) {
        if (arms.mag[arms.cur] === 0) arms.startReload(sim.now);
        c.readyAt = sim.now + 25;
        audio.sfx('pickup');
        S.pickupAt = performance.now();
      }
    }
  }

  function updateCrates(t) {
    const L = S.view === 'fp' ? levelOf(player) : null;
    for (const c of crates) {
      c.g.visible = S.mode !== 'explore' && (L === null || Math.abs(c.level - L) <= 1);
      if (!c.g.visible) continue;
      const ready = sim.now >= c.readyAt;
      c.mat.opacity = ready ? 0.95 : 0.15;
      c.lineMat.opacity = ready ? 1 : 0.3;
      c.g.rotation.y = t * 0.0008 + c.x;
      c.g.position.y = c.level * STOREY + 0.35 + (ready ? Math.sin(t * 0.003 + c.z) * 0.05 : 0);
    }
  }

  // ------------------------------------------------------------ per-frame
  function updatePlayer(dt) {
    const now = sim.now;
    if (!player.alive) {
      if (!net && now >= player.respawnAt) {
        sim.spawn(player);
        arms.refill();
        S.camY = player.body.y + EYE;
        S.killer = null;
      }
      return;
    }
    if (arms.update(now)) audio.sfx('reloaded');
    if (S.mode !== 'explore') checkCrates();
    if (player.riding) {
      player.moving = 0;
      return;
    }
    const k = S.keys;
    const f = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    const r = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const speed = k.has('ShiftLeft') || k.has('ShiftRight') ? RUN : WALK;
    const fw = forward(player.yaw);
    let vx = fw.x * f + -fw.z * r;
    let vz = fw.z * f + fw.x * r;
    const len = Math.hypot(vx, vz);
    if (len > 0) {
      vx = (vx / len) * speed;
      vz = (vz / len) * speed;
    }
    stepBody(world, player.body, vx, vz, dt);
    player.moving = len > 0 ? speed : 0;
    if (len > 0 && player.body.grounded) S.bob += dt * speed * 2.4;
    if (S.firing && S.mode !== 'explore') shootPlayer();
  }

  function updatePrompt() {
    const L = levelOf(player);
    S.prompt = null;
    if (!player.alive || player.riding || S.view !== 'fp') return;
    if (Math.abs(player.body.y - L * STOREY) > 0.1) return;
    if (world.liftNear(player.x, player.z)) S.prompt = { kind: 'lift', up: L < world.roof, down: L > 0 };
    else {
      const st = world.stairNear(player.x, player.body.y, player.z);
      if (st) S.prompt = { kind: 'stair', st, up: L < world.roof, down: L > 0 };
    }
  }

  function updateCamera(dt) {
    if (S.view !== 'fp') return;
    const target = player.body.y + EYE;
    if (Math.abs(target - S.camY) > 1.2) S.camY = target;
    S.camY += (target - S.camY) * (1 - Math.exp(-dt * 18));
    const bobAmt = player.moving > 0 && player.body.grounded ? Math.min(1, player.moving / WALK) : 0;
    const bob = Math.sin(S.bob) * 0.04 * bobAmt;
    camera.position.set(player.x, S.camY + bob, player.z);
    S.recoil *= Math.exp(-dt * 14);
    camera.rotation.set(player.pitch + S.recoil, player.yaw, 0);
    const blinkK = Math.max(0, 1 - (performance.now() - S.blinkAt) / 300);
    const w = arms.w;
    const now = sim.now;
    const canAim = S.aiming && S.mode !== 'explore' && player.alive && !player.riding && !arms.reloading(now) && now >= arms.drawUntil;
    S.fovCur = S.fovCur ?? settings.fov;
    S.fovCur += ((canAim ? w.zoom * (settings.fov / 72) ** 0.5 : settings.fov) - S.fovCur) * (1 - Math.exp(-dt * 16));
    S.scoped = canAim && w.scope && S.fovCur < 30;
    const fov = S.fovCur + blinkK * 14;
    if (Math.abs(camera.fov - fov) > 0.01) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    gun.visible = S.mode !== 'explore' && player.alive && !S.scoped;
    for (const [id, m] of Object.entries(models)) m.visible = id === arms.cur;
    flash.position.set(0, 0.01, MUZZLE[arms.cur]);
    const ads = canAim ? 1 : 0;
    S.ads = (S.ads ?? 0) + (ads - (S.ads ?? 0)) * (1 - Math.exp(-dt * 14));
    const draw = Math.max(0, (arms.drawUntil - now) / DRAW_TIME);
    const rl = arms.reloadProgress(now);
    gun.position.set(
      0.15 * (1 - S.ads) + Math.sin(S.bob * 0.5) * 0.006 * bobAmt,
      -0.15 + 0.06 * S.ads + Math.abs(Math.cos(S.bob * 0.5)) * 0.006 * bobAmt - draw * 0.2 - Math.sin(rl * Math.PI) * 0.08,
      -0.55 + S.recoil * 1.5,
    );
    gun.rotation.set(-Math.sin(rl * Math.PI) * 0.7, 0, Math.sin(rl * Math.PI) * 0.3);
    flash.visible = performance.now() < S.flashUntil;
  }

  function loadSettings() {
    try {
      return JSON.parse(localStorage.getItem('phaseline-settings') || '{}');
    } catch {
      return {};
    }
  }

  function applySettings(patch = {}) {
    Object.assign(settings, patch);
    localStorage.setItem('phaseline-settings', JSON.stringify(settings));
    const q = post.setQuality(settings.quality);
    real.setShadows(q.shadows, q.shadowSize);
    renderer.shadowMap.enabled = q.shadows;
    audio.setVolume(settings.volume);
    return settings;
  }

  function lookNow() {
    if (S.view === 'overview') return 'overview';
    if (active(player, 'xray', sim.now) || active(player, 'phase', sim.now)) return 'xray';
    return S.mode === 'explore' && S.xrayLook ? 'xray' : 'solid';
  }

  function updateFigures() {
    const L = S.view === 'fp' ? levelOf(player) : null;
    const xr = active(player, 'xray', sim.now) && S.view === 'fp';
    const now = sim.now;
    for (const a of sim.actors) {
      const fig = figureFor(a);
      const show = a.alive && (a.isPlayer ? S.view !== 'fp' : true) && (L === null || Math.abs(levelOf(a) - L) <= 1);
      fig.visible = show;
      if (!show) continue;
      fig.position.set(a.x, a.body.y, a.z);
      fig.rotation.y = a.yaw;
      const cloaked = sim.isCloaked(a, now);
      setFigureOpacity(fig, cloaked ? (a.isPlayer ? 0.25 : 0.05 + 0.04 * Math.sin(now * 20)) : 1);
      fig.userData.ghost.visible = xr && !a.isPlayer && Math.hypot(a.x - player.x, a.z - player.z) < 40;
      fig.userData.ring.visible = S.view === 'overview';
    }
  }

  function updateSeen(dt) {
    S.seenT -= dt;
    if (S.seenT > 0) return;
    S.seenT = 0.15;
    const xr = active(player, 'xray', sim.now);
    for (const b of others()) {
      const near = Math.abs(b.body.y - player.body.y) < 2.4 && Math.hypot(b.x - player.x, b.z - player.z) < 35;
      const vis = b.alive && near && ((xr && Math.hypot(b.x - player.x, b.z - player.z) < 40) || (!sim.isCloaked(b) && sim.los(player, b)));
      S.seen.set(b, vis);
    }
  }

  const v3 = new THREE.Vector3();
  function project(x, y, z, w, h) {
    v3.set(x, y, z).project(camera);
    if (v3.z > 1 || v3.z < -1) return null;
    return [((v3.x + 1) / 2) * w, ((1 - v3.y) / 2) * h];
  }

  function updateLabels() {
    const w = container.clientWidth;
    const h = container.clientHeight;
    let n = 0;
    let t = 0;
    if (S.view === 'fp') {
      const L = levelOf(player);
      const f = world.floors[L];
      const cand = [];
      for (const lb of f.labels) {
        const d = Math.hypot(lb.x - player.x, lb.z - player.z);
        if (d < LABEL_RANGE) cand.push([d, lb]);
      }
      cand.sort((a, b) => a[0] - b[0]);
      for (const [d, lb] of cand) {
        if (n >= labelPool.length) break;
        const p = project(lb.x, lb.y, lb.z, w, h);
        if (!p) continue;
        const el = labelPool[n++];
        if (el.textContent !== lb.text) el.textContent = lb.text;
        el.style.display = 'block';
        el.style.opacity = String(Math.min(1, (LABEL_RANGE - d) / 3));
        el.style.transform = `translate(-50%, -100%) translate(${p[0].toFixed(1)}px, ${p[1].toFixed(1)}px)`;
      }
      for (const b of others()) {
        if (!S.seen.get(b) || t >= tagPool.length) continue;
        const p = project(b.x, b.body.y + 2.05, b.z, w, h);
        if (!p) continue;
        const el = tagPool[t++];
        const html = `<span>${b.name}</span><i style="width:${Math.max(0, b.health).toFixed(0)}%"></i>`;
        if (el.dataset.h !== html) {
          el.innerHTML = html;
          el.dataset.h = html;
        }
        el.style.display = 'block';
        el.style.transform = `translate(-50%, -100%) translate(${p[0].toFixed(1)}px, ${p[1].toFixed(1)}px)`;
      }
    }
    for (let i = n; i < labelPool.length; i++) if (labelPool[i].style.display !== 'none') labelPool[i].style.display = 'none';
    for (let i = t; i < tagPool.length; i++) if (tagPool[i].style.display !== 'none') tagPool[i].style.display = 'none';
  }

  const planCache = new Map();
  function updateMinimap() {
    const c = typeof minimap === 'function' ? minimap() : minimap;
    if (!c) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = c.clientWidth * dpr;
    const H = c.clientHeight * dpr;
    if (!W || !H) return;
    if (c.width !== W || c.height !== H) {
      c.width = W;
      c.height = H;
      planCache.clear();
    }
    const L = levelOf(player);
    if (!planCache.has(L)) {
      const off = document.createElement('canvas');
      off.width = W;
      off.height = H;
      const T = drawPlan(off.getContext('2d'), world.floors[L], { x: 0, y: 0, w: W, h: H, pad: 6 * dpr });
      planCache.set(L, { off, T });
    }
    const { off, T } = planCache.get(L);
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(off, 0, 0);
    for (const b of others()) {
      if (!S.seen.get(b) || levelOf(b) !== L) continue;
      drawMarker(ctx, T, b.x, b.z, b.yaw, '#ef4444', false);
    }
    if (S.mode !== 'explore') {
      for (const c of crates) {
        if (c.level !== L) continue;
        ctx.fillStyle = sim.now >= c.readyAt ? '#f5f5f5' : '#525252';
        const px = T.X(c.x);
        const py = T.Y(c.z);
        ctx.fillRect(px - 2.5 * dpr, py - 2.5 * dpr, 5 * dpr, 5 * dpr);
      }
    }
    if (player.alive) drawMarker(ctx, T, player.x, player.z, player.yaw, '#ffffff', true);
  }

  function handleEvents() {
    for (const e of sim.drainEvents()) {
      if (e.type === 'shot') {
        if (e.shooter !== player && !e.quiet) {
          const src = e.from;
          const dist = Math.hypot(src.x - player.x, src.z - player.z, src.y - player.body.y);
          audio.shot(e.weapon || 'rifle', dist, Math.abs(world.floorOf(src.y - 1.5) - levelOf(player)));
        }
        const t = tracers[tracerIdx++ % tracers.length];
        const from = e.shooter === player ? gunMuzzle() : e.from;
        const pos = t.line.geometry.attributes.position;
        pos.setXYZ(0, from.x, from.y, from.z);
        pos.setXYZ(1, e.to.x, e.to.y, e.to.z);
        pos.needsUpdate = true;
        t.line.geometry.computeBoundingSphere();
        t.line.material.color.set(e.shooter === player ? '#ffffff' : '#fca5a5');
        t.until = performance.now() + 90;
      } else if (e.type === 'damage' && e.target === player) {
        S.hurtAt = performance.now();
        audio.sfx('hurt');
        S.hurtFrom = e.attacker ? yawTo(e.attacker.x - player.x, e.attacker.z - player.z) : null;
      } else if (e.type === 'kill') {
        S.feed.push({ t: performance.now(), killer: e.attacker?.name || '—', victim: e.target.name, head: e.head, weapon: e.weapon, you: e.attacker === player || e.target === player });
        if (e.attacker === player) audio.sfx('kill');
        if (e.target === player) audio.sfx('death');
        if (S.feed.length > 6) S.feed.shift();
        if (e.target === player) S.killer = e.attacker?.name || null;
      } else if (e.type === 'arrived') {
        S.arrivedAt = performance.now();
      }
    }
    const t = performance.now();
    for (const tr of tracers) tr.line.material.opacity = tr.until > t ? ((tr.until - t) / 90) * 0.9 : 0;
  }

  function gunMuzzle() {
    const v = new THREE.Vector3(0.16, -0.14, -0.72);
    camera.localToWorld(v);
    return { x: v.x, y: v.y, z: v.z };
  }

  function roomText(L) {
    const r = world.roomAt(L, player.x, player.z);
    if (!r) return { room: '—', area: 0, sub: '' };
    const area = ownArea.get(r) || 0;
    if (r.unit) return { room: r.type === 'living' ? r.unit : r.unit, sub: r.name, area };
    return { room: r.name, sub: '', area };
  }

  function emitHud() {
    const L = levelOf(player);
    const info = LEVELS[L];
    const rt = roomText(L);
    const now = sim.now;
    const tnow = performance.now();
    onHud?.({
      view: S.view,
      mode: S.mode,
      level: L,
      total: world.levels,
      levelName: info.name,
      programme: info.programme,
      floorCode: `${BUILDING.code}-${info.code}`,
      room: rt.room,
      sub: rt.sub,
      area: rt.area,
      prompt: S.prompt ? { kind: S.prompt.kind, up: S.prompt.up, down: S.prompt.down } : null,
      riding: player.riding ? LEVELS[player.riding.to].name : null,
      arrived: tnow - S.arrivedAt < 1200 ? info.name : null,
      locked: S.locked,
      xrayLook: S.xrayLook,
      health: Math.ceil(player.health),
      weapon: {
        id: arms.cur,
        name: arms.w.name,
        mag: arms.mag[arms.cur],
        magMax: arms.w.mag,
        res: arms.res[arms.cur],
        reloading: arms.reloading(now),
        reloadP: arms.reloadProgress(now),
        auto: arms.w.auto,
      },
      weapons: arms.ids.map((id) => ({ id, name: WEAPONS[id].name, key: WEAPONS[id].key, mag: arms.mag[id], res: arms.res[id], cur: id === arms.cur })),
      scoped: !!S.scoped,
      dry: tnow - (S.dryAt || -9e9) < 1500 || arms.mag[arms.cur] + arms.res[arms.cur] === 0,
      pickup: tnow - (S.pickupAt || -9e9) < 1200,
      protected: now - (player.spawnedAt ?? -99) < 1.5,
      headHit: !!S.hitHead,
      alive: player.alive,
      respawnIn: player.alive ? 0 : Math.max(0, player.respawnAt - now),
      killer: S.killer,
      powers: Object.keys(player.powers).map((id) => {
        const p = player.powers[id];
        const def = POWERS[id];
        return {
          id,
          name: def.name,
          key: def.key,
          desc: def.desc,
          active: now < p.until,
          left: Math.max(0, p.until - now),
          duration: def.duration,
          cd: Math.max(0, p.readyAt - now),
          cooldown: def.cooldown + def.duration,
        };
      }),
      feed: S.feed.filter((f) => tnow - f.t < 7000),
      hit: tnow - S.hitAt < 140,
      hurt: tnow - S.hurtAt < 350,
      hurtDir: S.hurtFrom != null ? S.hurtFrom - player.yaw : null,
      blink: tnow - S.blinkAt < 250,
      fade: tnow - S.fadeAt < 300,
      phase: active(player, 'phase', now),
      cloak: active(player, 'cloak', now),
      xray: active(player, 'xray', now),
      online: net ? { room: S.room, players: S.netPlayers, status: S.netStatus } : null,
      board: sim.battle || net ? [...sim.actors].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths).map((a) => ({ name: a.name, k: a.kills, d: a.deaths, you: a.isPlayer, alive: a.alive })) : [],
      bots: net ? sim.actors.filter((a) => a.proxy && !a.human).length : sim.bots.length,
    });
  }

  // ------------------------------------------------------------ loop
  let last = performance.now();
  let raf = 0;
  // ------------------------------------------------------------ online
  let net = null;
  let myId = null;
  const proxies = new Map(); // net id -> Actor
  const others = () => sim.actors.filter((a) => a !== player);
  const INTERP_MS = 110;

  function dropFigure(a) {
    const fig = figures.get(a);
    if (fig) scene.remove(fig);
    figures.delete(a);
  }

  function leaveOnline() {
    if (!net) return;
    net.close();
    net = null;
    myId = null;
    for (const a of proxies.values()) dropFigure(a);
    proxies.clear();
    sim.remotes = [];
    sim.hitHandler = null;
    sim.rebuild();
  }

  function goOnline({ name, room, bots }) {
    leaveOnline();
    S.mode = 'online';
    S.room = room;
    S.netStatus = 'connecting';
    S.netPlayers = 0;
    S.feed = [];
    sim.setBattle(false);
    player.alive = false;
    player.respawnAt = Infinity;
    // a shotgun blast hits with many pellets: add them up per target, send once per shot
    sim.hitHandler = (target, shooter, dmg, head) => {
      if (shooter !== player || target.netId == null || !S.pending) return;
      const h = S.pending.get(target.netId) || { dmg: 0, head: false };
      h.dmg += dmg;
      h.head ||= head;
      S.pending.set(target.netId, h);
    };
    net = connectNet({
      room,
      name,
      bots,
      onWelcome: (m) => {
        myId = m.id;
        player.name = m.name;
        S.room = m.room;
        S.netStatus = 'online';
        respawnAt(m.spawn);
      },
      onSnap: applySnap,
      onFull: (m) => (S.netStatus = `room full (${m.max} players)`),
      onClose: () => {
        if (S.netStatus === 'online' || S.netStatus === 'connecting') S.netStatus = 'disconnected';
      },
    });
  }

  function respawnAt(p) {
    Object.assign(player.body, { x: p.x, y: p.y, z: p.z, vy: 0, grounded: true, phase: false });
    player.yaw = p.yaw;
    player.pitch = 0;
    player.alive = true;
    player.riding = null;
    player.health = 100;
    player.spawnedAt = sim.now;
    arms.refill();
    for (const id of Object.keys(player.powers)) player.powers[id].until = 0;
    S.camY = player.body.y + EYE;
    S.killer = null;
  }

  function applySnap(m) {
    const t = performance.now();
    S.netPlayers = m.n;
    const seen = new Set();
    for (const [id, name, charId, x, y, z, yaw, hp, alive, cloak, moving, kills, deaths, accent] of m.a) {
      if (id === myId) {
        player.health = hp;
        player.kills = kills;
        player.deaths = deaths;
        if (!alive && player.alive) {
          player.alive = false;
          player.respawnAt = sim.now + 3.5;
        }
        continue;
      }
      seen.add(id);
      let a = proxies.get(id);
      if (!a) {
        const human = charId === 'human';
        const ch = human ? { ...PLAYER_CHARACTER, name, accent } : BOT_CHARACTERS.find((c) => c.id === charId) || BOT_CHARACTERS[0];
        a = new Actor({ ...ch, powers: ['cloak'] });
        a.proxy = true;
        a.human = human;
        a.netId = id;
        a.buf = [];
        Object.assign(a.body, { x, y, z });
        proxies.set(id, a);
        sim.remotes.push(a);
        sim.rebuild();
      }
      if (alive && !a.alive) a.buf = [];
      a.buf.push({ t, x, y, z, yaw });
      if (a.buf.length > 20) a.buf.shift();
      a.health = hp;
      a.alive = !!alive;
      a.powers.cloak.until = cloak ? Infinity : 0;
      a.moving = moving;
      a.kills = kills;
      a.deaths = deaths;
    }
    for (const [id, a] of proxies) {
      if (seen.has(id)) continue;
      dropFigure(a);
      proxies.delete(id);
      sim.remotes = sim.remotes.filter((r) => r !== a);
      sim.rebuild();
    }
    for (const e of m.ev) {
      if (e.k === 'shot' && e.by !== myId) {
        const ends = Array.isArray(e.e) ? e.e : [e.e];
        ends.forEach((to, i) => sim.events.push({ type: 'shot', shooter: proxies.get(e.by) || null, from: e.o, to, weapon: e.w || 'rifle', quiet: i > 0 || !!e.q }));
      } else if (e.k === 'dmg' && e.to === myId) {
        const src = proxies.get(e.from);
        sim.events.push({ type: 'damage', target: player, attacker: src || null, amount: e.amt });
      } else if (e.k === 'kill') {
        S.feed.push({ t, killer: e.killer || '—', victim: e.victim, head: e.head, weapon: e.w, you: e.kid === myId || e.vid === myId });
        if (e.kid === myId) audio.sfx('kill');
        if (e.vid === myId) audio.sfx('death');
        if (S.feed.length > 6) S.feed.shift();
        if (e.vid === myId) S.killer = e.killer;
      } else if (e.k === 'respawn' && e.id === myId) {
        respawnAt(e);
      } else if (e.k === 'join' || e.k === 'leave') {
        S.feed.push({ t, killer: e.name, victim: e.k === 'join' ? 'joined' : 'left', note: true });
        if (S.feed.length > 6) S.feed.shift();
      }
    }
  }

  function interpolate() {
    const rt = performance.now() - INTERP_MS;
    for (const a of proxies.values()) {
      const b = a.buf;
      if (!b.length) continue;
      let i = b.length - 1;
      while (i > 0 && b[i - 1].t > rt) i--;
      const p1 = b[i];
      const p0 = b[i - 1] || p1;
      const k = p1.t === p0.t ? 1 : Math.max(0, Math.min(1, (rt - p0.t) / (p1.t - p0.t)));
      a.body.x = p0.x + (p1.x - p0.x) * k;
      a.body.y = p0.y + (p1.y - p0.y) * k;
      a.body.z = p0.z + (p1.z - p0.z) * k;
      let dy = p1.yaw - p0.yaw;
      while (dy > Math.PI) dy -= 2 * Math.PI;
      while (dy < -Math.PI) dy += 2 * Math.PI;
      a.yaw = p0.yaw + dy * k;
    }
  }

  function sendState(dt) {
    S.sendT = (S.sendT || 0) - dt;
    if (!net || myId == null || S.sendT > 0) return;
    S.sendT = 1 / 20;
    if (!player.alive) return;
    net.send({
      t: 's',
      x: Math.round(player.x * 100) / 100,
      y: Math.round(player.body.y * 100) / 100,
      z: Math.round(player.z * 100) / 100,
      yaw: Math.round(player.yaw * 1000) / 1000,
      pitch: Math.round(player.pitch * 100) / 100,
      mv: player.moving,
      cl: sim.isCloaked(player) ? 1 : 0,
      ph: active(player, 'phase', sim.now) ? 1 : 0,
      xr: active(player, 'xray', sim.now) ? 1 : 0,
    });
  }

  function logic(dt) {
    if (net) {
      interpolate();
      sim.update(dt);
      updatePlayer(dt);
      sendState(dt);
      updatePrompt();
      handleEvents();
      return;
    }
    if (S.view === 'fp' || !sim.battle) {
      sim.update(dt);
      if (S.view === 'fp') updatePlayer(dt);
    }
    updatePrompt();
    handleEvents();
  }
  function frame() {
    raf = requestAnimationFrame(frame);
    const t = performance.now();
    const dt = Math.min(0.05, (t - last) / 1000);
    last = t;
    if (S.view === 'plan') return;
    logic(dt);
    updateCamera(dt);
    if (S.view === 'overview') controls.update();
    const L = S.view === 'fp' ? levelOf(player) : 0;
    const look = lookNow();
    real.update(L, look, player.x, player.body.y, player.z);
    vis.setStyle(L, look === 'xray' ? 'xray' : 'none');
    vis.shell.shell.visible = look === 'xray';
    updateSeen(dt);
    updateFigures();
    updateLabels();
    updateCrates(t);
    S.hudT -= dt;
    if (S.hudT <= 0) {
      S.hudT = 0.1;
      emitHud();
    }
    S.mapT -= dt;
    if (S.mapT <= 0 && S.view === 'fp') {
      S.mapT = 0.08;
      updateMinimap();
    }
    post.render();
  }

  function resize() {
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    post.setSize(w, h);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  resize();

  function setView(v) {
    if (v === S.view) return;
    const prev = S.view;
    S.view = v;
    S.keys.clear();
    S.firing = false;
    if (v !== 'fp' && document.pointerLockElement === canvas) document.exitPointerLock();
    controls.enabled = v === 'overview';
    if (v === 'overview') {
      gun.visible = false;
      camera.fov = 50;
      camera.rotation.set(0, 0, 0);
      camera.position.set(78, 62, 92);
      controls.target.set(0, 13, 0);
      camera.updateProjectionMatrix();
      controls.update();
    } else if (v === 'fp') {
      camera.fov = settings.fov;
      camera.updateProjectionMatrix();
      S.camY = player.body.y + EYE;
      if (prev === 'overview') canvas.focus();
    }
    emitHud();
  }

  function setMode(m, botCount = S.botCount) {
    leaveOnline();
    S.mode = m;
    S.botCount = botCount;
    for (const [a, fig] of figures) {
      if (!a.isPlayer) {
        scene.remove(fig);
        figures.delete(a);
      }
    }
    sim.setBattle(m === 'battle', botCount);
    arms.refill();
    S.feed = [];
    S.killer = null;
    if (m === 'battle') sim.spawn(player, Math.floor(Math.random() * world.levels));
    S.camY = player.body.y + EYE;
    emitHud();
  }

  S.view = 'none';
  setView('overview');
  raf = requestAnimationFrame(frame);

  return {
    world,
    setView,
    setMode,
    changeFloor,
    usePower,
    toggleLook: () => (S.xrayLook = !S.xrayLook),
    goOnline,
    settings: () => ({ ...settings }),
    setSettings: (patch) => ({ ...applySettings(patch) }),
    lock: () => canvas.requestPointerLock?.()?.catch?.(() => {}),
    getLevel: () => levelOf(player),
    getPlayer: () => ({ x: player.x, z: player.z, yaw: player.yaw, level: levelOf(player) }),
    // test hooks
    _debug: { sim, world, player, S, camera, arms, crates, real, post, scene, renderer, teleport: (L, x, z, yaw = 0) => {
        player.riding = null;
        Object.assign(player.body, { x, z, y: L * STOREY, vy: 0, grounded: true });
        player.yaw = yaw;
        S.camY = L * STOREY + EYE;
      },
      info: () => ({ ...renderer.info.render }),
      // run the game loop at a fixed 60 Hz step without rendering (input stays live)
      advance: (seconds) => {
        for (let k = 0; k < Math.round(seconds * 60); k++) logic(1 / 60);
        return { x: player.x, y: player.body.y, z: player.z, level: levelOf(player) };
      },
    },
    dispose() {
      leaveOnline();
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('pointerlockchange', onLockChange);
      controls.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      for (const el of [...labelPool, ...tagPool]) el.remove();
    },
  };
}
