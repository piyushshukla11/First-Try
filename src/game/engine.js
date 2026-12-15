// Rendering + input. Owns the Three.js scene and drives the player; game rules live in sim.js.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { getMap, MAPS, TEAMS, MODES, isTeamMode } from './maps.js';
import { buildScene } from './render/buildScene.js';
import { buildRealScene } from './render/realScene.js';
import { buildCityScene, buildCityXray } from './render/cityScene.js';
import { createPost } from './render/post.js';
import { makeHumanoid } from './render/humanoid.js';
import { gunMaterials } from './render/guns.js';
import { createViewmodel } from './render/viewmodel.js';
import { createEffects } from './render/effects.js';
import { drawPlan, drawMarker } from './render/plan2d.js';
import { GameSim, norm, CROUCH_DROP } from './sim.js';
import { WEAPONS, Arsenal, DRAW_TIME, GRENADES, loadoutIds, recoilKick, bloom } from './actors/weapons.js';
import * as audio from './audio.js';
import { stepBody, jump } from './actors/body.js';
import { forward, yawTo } from './actors/actor.js';
import { POWERS, active, ULT_MAX } from './actors/powers.js';
import { STOREY, EYE, ST } from './constants.js';
import { toWorld } from './layout/stairs.js';
import { areaOf } from './layout/process.js';
import { connectNet } from './net.js';
import { createTally, addKill, addDeath, addObjective, commitTally } from './profile.js';
import { bindingsFor, codeMap, PAD } from './controls.js';
import { Actor } from './actors/actor.js';
import { characterFor, heroById } from './actors/characters.js';
import { createAbilityFx } from './render/abilityFx.js';
import { awardsFor } from './awards.js';

const WALK = 3.2;
const RUN = 6.5;
const CROUCH_SPEED = 1.8;
const SENS = 0.0022;
const LABEL_RANGE = 15;

export function createGame({ container, overlay, minimap, onHud, map = 'tower', onWrongMap }) {
  // ------------------------------------------------------------ three setup
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.info.autoReset = false; // count the whole frame across all passes
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.82;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  container.appendChild(renderer.domElement);
  const canvas = renderer.domElement;
  canvas.tabIndex = 0;
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog('#b9c6d3', 520, 3200);
  const camera = new THREE.PerspectiveCamera(72, 1, 0.05, 12000);
  camera.rotation.order = 'YXZ';
  scene.add(camera);

  const { world: mapWorld, nav } = getMap(map);
  // this game's view of the shared map, with its own list of ability walls
  const world = Object.assign(Object.create(mapWorld), { dynamic: [] });
  const isCity = !!world.city; // outdoor maps (the city, the docks) share a renderer
  const real = isCity ? buildCityScene(world, scene, renderer) : buildRealScene(world, scene, renderer);
  const vis = isCity ? buildCityXray(world, scene) : buildScene(world, scene); // the see-through look (X-Ray, V in Explore)
  vis.shell.shell.visible = false;
  // first-person arms + weapon (own render pass) and impact effects
  const vm = createViewmodel();
  const fx = createEffects(scene);
  const post = createPost(renderer, scene, camera, vm);
  const settings = { quality: 'medium', fov: 74, sens: 1, volume: 0.6, invertY: false, labels: false, stats: false, autoQuality: true, keys: {}, crosshair: { style: 'cross', color: '#ffffff', size: 9, gap: 4, thick: 2 }, ...loadSettings() };
  let binds = {}; // action -> key codes (see controls.js)
  let byCode = new Map(); // key code -> actions
  applySettings();
  const sim = new GameSim(world, nav);
  const afx = createAbilityFx(scene);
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
  controls.autoRotateSpeed = 0.35;
  controls.maxDistance = 400;
  controls.minDistance = 8;
  controls.enabled = false;


  const arms = new Arsenal(loadoutIds('rifle'), 'frag');
  // what you carry next: { primary, grenade } (applied when you spawn)
  let nextLoadout = null;
  function armUp() {
    if (nextLoadout) {
      arms.setLoadout(loadoutIds(nextLoadout.primary), nextLoadout.grenade);
      nextLoadout = null;
    } else arms.refill();
  }
  function setLoadout(primary, grenade) {
    nextLoadout = { primary, grenade: GRENADES[grenade] ? grenade : 'frag' };
    // right away outside a fight, or while you wait to respawn
    if (S.mode === 'explore' || (!sim.battle && !net) || !player.alive) armUp();
    emitHud();
  }

  // ammo crates in corridors, halls, streets and on roofs; refill every reserve, 25 s cooldown
  const crates = [];
  {
    let seed = 4242;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const crateGeo = new THREE.BoxGeometry(0.6, 0.36, 0.4);
    const crateEdges = new THREE.EdgesGeometry(crateGeo);
    for (let L = 0; L < world.levels; L++) {
      const spots = world.crateSpots(L);
      let n = 0;
      for (let tries = 0; n < spots.count && tries < 6000; tries++) {
        const p = world.randomFree(L, rnd);
        const r = world.roomAt(L, p.x, p.z);
        if (!r || !spots.types.includes(r.type)) continue;
        if (world.stairNear(p.x, L * STOREY, p.z, 3) || world.liftNear(p.x, p.z)) continue;
        if (crates.some((c) => c.level === L && Math.hypot(c.x - p.x, c.z - p.z) < (spots.spacing || 10))) continue;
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
      const team = sim.teams && a.team != null ? TEAMS[a.team] : null;
      const f = makeHumanoid({ color: team ? team.color : a.char.color || a.char.accent || '#9ca3af', gunMats: gunMaterials(), weapon: a.char.weapon || 'rifle' });
      f.team = a.team;
      f.root.userData.h = f;
      scene.add(f.root);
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
    touch: { on: false, lx: 0, ly: 0, crouch: false }, // on-screen controls (touch screens)
    locked: false,
    dragging: false,
    firing: false,
    lastMouse: null,
    camY: 0,
    bob: 0,
    prompt: null,
    feed: [],
    chat: [],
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
  Object.assign(player.body, { x: world.floors[0].spawn[0], z: world.floors[0].spawn[1], y: 0 });
  player.yaw = 0;
  S.camY = EYE;

  const levelOf = (a) => world.floorOf(a.body.y);

  // ------------------------------------------------------------ input
  const typing = () => ['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName);
  // actions from keys (rebindable: controls.js); held actions are read with down('run') etc.
  binds = bindingsFor(settings.keys);
  byCode = codeMap(binds);
  const down = (action) => binds[action].some((c) => S.keys.has(c)) || !!S.pad?.[action];
  function doAction(action) {
    const slots = Object.keys(player.powers); // [ability 1, ability 2, ultimate]
    if (action === 'floorUp') changeFloor(1);
    else if (action === 'floorDown') changeFloor(-1);
    else if (action === 'jump') player.alive && !player.riding && jump(player.body);
    else if (action === 'reload') reload();
    else if (action === 'primary') selectWeapon(arms.ids[0]);
    else if (action === 'pistol') selectWeapon(arms.ids[1]);
    else if (action === 'grenade') throwGrenade();
    else if (action === 'ability1') usePower(slots[0]);
    else if (action === 'ability2') usePower(slots[1]);
    else if (action === 'ultimate') usePower(slots[2]);
  }
  const onKeyDown = (e) => {
    if (S.view !== 'fp' || typing()) return;
    if (['Space', 'PageUp', 'PageDown', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
    if (e.repeat) return;
    S.keys.add(e.code);
    for (const action of byCode.get(e.code) || []) doAction(action);
    if (e.code === 'PageUp') jumpFloor(1);
    if (e.code === 'PageDown') jumpFloor(-1);
    if (e.code === 'F3') {
      e.preventDefault();
      applySettings({ stats: !settings.stats });
    }
    if (e.code === 'KeyV' && S.mode === 'explore') S.xrayLook = !S.xrayLook;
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
    vm.look(dx, dy);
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
    if (!sim.useAbility(player, id)) {
      if (POWERS[id]?.ult) S.notice = { text: `${POWERS[id].name} is charging (${Math.floor(player.ult || 0)}%)`, t: performance.now() };
    }
  }

  // choose a character: right away outside a match, otherwise from your next spawn
  function setHero(id) {
    const h = heroById(id);
    if (S.mode === 'explore' || !sim.battle && !net) {
      sim.setHero(player, h.id);
      player.nextHero = null;
    } else {
      player.nextHero = h.id === player.char.heroId ? null : h.id;
      if (!player.alive && !net) {
        sim.setHero(player, h.id);
        player.nextHero = null;
      }
    }
    if (net) net.send({ t: 'hero', id: h.id });
    emitHud();
  }

  function throwGrenade() {
    const now = sim.now;
    if (!player.alive || player.riding || S.mode === 'explore' || arms.grenades <= 0 || now < (S.nadeAt || 0)) return;
    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    const at = { x: camera.position.x + dir.x * 0.4, y: camera.position.y - 0.1 + dir.y * 0.4, z: camera.position.z + dir.z * 0.4 };
    const speed = 15;
    sim.throwGrenade(player, arms.grenade, at, { x: dir.x * speed, y: dir.y * speed + 3.2, z: dir.z * speed });
    arms.grenades--;
    S.nadeAt = now + 0.8;
    vm.fire(0.04);
    audio.sfx('switch');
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
    if (p.kind === 'stair' && (to < (p.st.from ?? 0) || to > (p.st.to ?? world.roof))) return;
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
    // shots in quick succession make a burst: it follows the gun's recoil pattern and opens up a little
    S.burst = now - (S.lastShotAt ?? -9) < w.interval * 1.9 ? (S.burst || 0) + 1 : 0;
    S.lastShotAt = now;
    const spread = (S.aiming ? w.aimSpread : player.moving > 0.5 ? w.moveSpread : w.spread) * (player.crouch ? 0.65 : 1) * bloom(arms.cur, S.burst);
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
    const kick = recoilKick(arms.cur, S.burst);
    const steady = (S.aiming ? 0.8 : 1) * (player.crouch ? 0.75 : 1);
    player.pitch = Math.min(1.45, player.pitch + kick.pitch * steady);
    player.yaw -= kick.yaw * steady;
    vm.fire(w.recoil * 0.9);
    fx.flash(vm.muzzleWorld(camera));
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
        armUp();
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
    // keys give -1/0/1, a controller stick anything in between
    const pad = S.pad;
    const f = Math.max(-1, Math.min(1, (down('forward') ? 1 : 0) - (down('back') ? 1 : 0) + (pad ? -pad.ly : 0)));
    const r = Math.max(-1, Math.min(1, (down('right') ? 1 : 0) - (down('left') ? 1 : 0) + (pad ? pad.lx : 0)));
    player.crouch = down('crouch') && player.body.grounded;
    const stickRun = pad && Math.hypot(pad.lx, pad.ly) > 0.92;
    const speed = (player.crouch ? CROUCH_SPEED : down('run') || stickRun ? RUN : WALK) * (active(player, 'haste', sim.now) ? 1.45 : 1) * (pad && !down('forward') && !down('back') && !down('left') && !down('right') ? Math.min(1, Math.hypot(pad.lx, pad.ly) * 1.15) : 1);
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
      if (st) S.prompt = { kind: 'stair', st, up: L < (st.to ?? world.roof), down: L > (st.from ?? 0) };
    }
  }

  function updateCamera(dt) {
    if (S.view !== 'fp') return;
    const target = player.body.y + EYE - (player.crouch ? CROUCH_DROP : 0);
    if (Math.abs(target - S.camY) > 1.2) S.camY = target;
    S.camY += (target - S.camY) * (1 - Math.exp(-dt * (player.crouch !== S.wasCrouch ? 12 : 18)));
    S.wasCrouch = player.crouch;
    const bobAmt = player.moving > 0 && player.body.grounded ? Math.min(1, player.moving / WALK) : 0;
    const bob = Math.sin(S.bob) * 0.04 * bobAmt;
    // explosions nearby shake the view
    const sk = Math.max(0, 1 - (performance.now() - (S.shakeAt ?? -9e9)) / 450) * (S.shakeAmp || 0);
    camera.position.set(player.x + (Math.random() - 0.5) * sk, S.camY + bob + (Math.random() - 0.5) * sk, player.z + (Math.random() - 0.5) * sk);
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
    const ads = canAim ? 1 : 0;
    S.ads = (S.ads ?? 0) + (ads - (S.ads ?? 0)) * (1 - Math.exp(-dt * 14));
    vm.setWeapon(arms.cur);
    vm.update(dt, {
      aspect: camera.aspect,
      fov: Math.min(camera.fov, 70),
      ads: S.ads,
      bob: S.bob,
      moving: bobAmt,
      draw: Math.max(0, (arms.drawUntil - now) / DRAW_TIME),
      reload: arms.reloadProgress(now),
      visible: S.mode !== 'explore' && player.alive && !S.scoped && !player.riding,
    });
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
    binds = bindingsFor(settings.keys);
    byCode = codeMap(binds);
    return settings;
  }

  function lookNow() {
    if (S.view === 'overview') return 'overview';
    if (active(player, 'xray', sim.now) || active(player, 'phase', sim.now)) return 'xray';
    return S.mode === 'explore' && S.xrayLook ? 'xray' : 'solid';
  }

  function updateFigures(dt) {
    const L = S.view === 'fp' ? levelOf(player) : null;
    const xr = active(player, 'xray', sim.now) && S.view === 'fp';
    const now = sim.now;
    // decoys: a figure each while they run
    for (const [a] of figures) if (a.isDecoy && !sim.decoys.includes(a)) dropFigure(a);
    for (const a of [...sim.actors, ...sim.decoys]) {
      const h = figureFor(a);
      if (a.alive) a.diedAt = null;
      else if (a.diedAt == null) a.diedAt = now;
      const corpse = !a.alive && now - a.diedAt < 3;
      const show = (a.alive || corpse) && (a.isPlayer ? S.view !== 'fp' : true) && (L === null || Math.abs(levelOf(a) - L) <= 1);
      h.root.visible = show;
      if (!show) continue;
      h.root.position.set(a.x, a.body.y, a.z);
      h.root.rotation.y = a.yaw;
      h.setWeapon(a.isPlayer ? arms.cur : a.weapon || a.char.weapon || 'rifle');
      if (a.lastDamageAt !== a.seenDamageAt) {
        a.seenDamageAt = a.lastDamageAt;
        h.hit(performance.now() / 1000);
      }
      h.update(dt, { speed: a.riding ? 0 : a.moving || 0, pitch: a.pitch || 0, alive: a.alive, now: performance.now() / 1000, crouch: !!a.crouch });
      const cloaked = a.alive && sim.isCloaked(a, now);
      h.setOpacity(cloaked ? (a.isPlayer ? 0.25 : 0.06 + 0.04 * Math.sin(now * 20)) : 1);
      h.setGhost(a.alive && !a.isPlayer && ((xr && !cloaked && Math.hypot(a.x - player.x, a.z - player.z) < 40) || sim.spottedFor(player, a, now))); // X-Ray misses the invisible
      h.ring.visible = S.view === 'overview' && a.alive;
    }
  }

  function updateSeen(dt) {
    S.seenT -= dt;
    if (S.seenT > 0) return;
    S.seenT = 0.15;
    const xr = active(player, 'xray', sim.now);
    const dyMax = world.openSky ? 7 : 2.4;
    const range = world.openSky ? 60 : 35;
    for (const b of others()) {
      if (b.alive && (!sim.hostile(player, b) || sim.spottedFor(player, b))) {
        S.seen.set(b, true); // teammates, and enemies revealed by a Pulse, are always marked
        continue;
      }
      const near = Math.abs(b.body.y - player.body.y) < dyMax && Math.hypot(b.x - player.x, b.z - player.z) < range;
      const vis = b.alive && near && !sim.isCloaked(b) && ((xr && Math.hypot(b.x - player.x, b.z - player.z) < 40) || sim.los(player, b));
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
      for (const lb of settings.labels || S.mode === 'explore' ? f.labels : []) {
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
        const mate = !sim.hostile(player, b);
        const hunter = sim.mode === 'hunt' && b === sim.hunter;
        const col = hunter ? '#f87171' : sim.teams && b.team != null ? TEAMS[b.team].soft : null;
        const hp = (Math.max(0, b.health) / sim.maxHp(b)) * 100;
        const html = `<span${col ? ` style="color:${col}"` : ''}>${hunter ? '☠ ' : mate ? '◆ ' : ''}${b.name}</span><i style="width:${hp.toFixed(0)}%${col ? `;background:${col}` : ''}"></i>`;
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
    // big maps: draw the whole storey once at high resolution and show a window around the player
    const zoom = isCity ? 34 : 0; // metres from the centre to the edge of the minimap
    if (!planCache.has(L)) {
      const off = document.createElement('canvas');
      const ppm = zoom ? Math.max(4, W / (2 * zoom)) : 0; // pixels per metre of the cached map
      off.width = zoom ? Math.round(2 * world.hx * ppm) : W;
      off.height = zoom ? Math.round(2 * world.hz * ppm) : H;
      const T = drawPlan(off.getContext('2d'), world.floors[L], { x: 0, y: 0, w: off.width, h: off.height, pad: zoom ? 0 : 6 * dpr });
      planCache.set(L, { off, T });
    }
    const { off, T: full } = planCache.get(L);
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    let T = full;
    if (zoom) {
      const pxPerM = W / (2 * zoom);
      const k = pxPerM / full.s;
      const cx = full.X(player.x);
      const cy = full.Y(player.z);
      const sw = W / k;
      const sh = H / k;
      ctx.fillStyle = '#050505';
      ctx.fillRect(0, 0, W, H);
      ctx.drawImage(off, cx - sw / 2, cy - sh / 2, sw, sh, 0, 0, W, H);
      T = { s: pxPerM, X: (v) => (full.X(v) - (cx - sw / 2)) * k, Y: (v) => (full.Y(v) - (cy - sh / 2)) * k };
    } else ctx.drawImage(off, 0, 0);
    for (const b of others()) {
      if (!S.seen.get(b) || (levelOf(b) !== L && !world.openSky)) continue;
      const mate = !sim.hostile(player, b);
      drawMarker(ctx, T, b.x, b.z, b.yaw, mate ? TEAMS[b.team]?.color || '#60a5fa' : '#ef4444', false);
    }
    if (sim.mode === 'ctf' && S.mode !== 'explore') {
      for (const f of sim.flags) {
        if (world.floorOf(f.y + 0.1) !== L && !world.openSky) continue;
        ctx.fillStyle = TEAMS[f.team].color;
        ctx.font = `bold ${14 * dpr}px ui-sans-serif, system-ui`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('⚑', T.X(f.x), T.Y(f.z));
      }
    }
    if (sim.mode === 'dom' && S.mode !== 'explore') {
      for (const p of sim.points) {
        if (world.floorOf(p.y + 0.1) !== L) continue;
        ctx.strokeStyle = p.owner == null ? '#e5e5e5' : TEAMS[p.owner].color;
        ctx.lineWidth = 2 * dpr;
        ctx.beginPath();
        ctx.arc(T.X(p.x), T.Y(p.z), Math.max(6 * dpr, p.r * T.s), 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = ctx.strokeStyle;
        ctx.font = `bold ${11 * dpr}px ui-sans-serif, system-ui`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(p.id, T.X(p.x), T.Y(p.z));
      }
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
      if (e.type === 'ability') {
        abilityFx(e);
        // your own ability, online: the server applies it for everyone
        if (net && e.actor === player && !e.replica) net.send({ t: 'ab', id: e.id, x: r2(e.at.x), y: r2(e.at.y), z: r2(e.at.z), yaw: r2(e.at.yaw ?? player.yaw) });
        continue;
      }
      if (e.type === 'fx') {
        afx.ring(e.kind, e.at, 1.5, 0.4);
        continue;
      }
      if (e.type === 'grenade') {
        if (net && e.actor === player && !e.replica) net.send({ t: 'gren', kind: e.kind, x: r2(e.at.x), y: r2(e.at.y), z: r2(e.at.z), vx: r2(e.vel.x), vy: r2(e.vel.y), vz: r2(e.vel.z) });
        continue;
      }
      if (e.type === 'bounce') {
        const d = Math.hypot(e.at.x - player.x, e.at.z - player.z);
        if (d < 25) audio.step(d * 0.5, false, e.at);
        continue;
      }
      if (e.type === 'boom') {
        boomFx(e);
        continue;
      }
      if (e.type === 'point') {
        pointNews(e.point.id, e.team, e.from);
        creditObjective('point', e.team, e.point);
        continue;
      }
      if (e.type === 'hunter') {
        hunterNews(e.actor, e.prev);
        continue;
      }
      if (e.type === 'sense') {
        // the Hunter's senses: a sonar ring; if it's you, a ping as nearby prey light up
        afx.ring('sense', { x: e.actor.x, y: e.actor.body.y, z: e.actor.z }, 12, 0.9);
        if (e.actor === player) audio.sfx('switch');
        continue;
      }
      if (e.type === 'flag') {
        flagNews(e.what, e.flag.team, e.actor?.name ?? null, e.actor === player);
        if (e.what === 'captured' && e.actor === player) creditObjective('flag', player.team);
        continue;
      }
      if (e.type === 'shot') {
        if (e.shooter !== player && !e.quiet) {
          const src = e.from;
          const dist = Math.hypot(src.x - player.x, src.z - player.z, src.y - player.body.y);
          audio.shot(e.weapon || 'rifle', dist, Math.abs(world.floorOf(src.y - 1.5) - levelOf(player)), src);
        }
        if (e.normal) {
          fx.hole(e.to, e.normal);
          if (!e.quiet || Math.random() < 0.3) fx.burst(e.to, e.normal);
        } else if (e.hit) fx.burst(e.to, { x: 0, y: 0.3, z: 0 }, true);
        if (e.shooter && e.shooter !== player && !e.quiet) fx.flash(e.from);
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
        S.feed.push({ t: performance.now(), killer: e.attacker?.name || '—', victim: e.target.name, head: e.head, weapon: e.weapon, you: e.attacker === player || e.target === player, kt: sim.teams ? e.attacker?.team ?? null : null, vt: sim.teams ? e.target.team ?? null : null });
        if (e.attacker === player && e.target !== player) {
          audio.sfx('kill');
          S.banner = { t: performance.now(), name: e.target.name, head: e.head };
          if (S.tally) addKill(S.tally, e.head);
        }
        if (e.target === player) {
          audio.sfx('death');
          if (S.tally) addDeath(S.tally);
        }
        if (S.feed.length > 6) S.feed.shift();
        if (e.target === player) S.killer = e.attacker?.name || null;
      } else if (e.type === 'arrived') {
        S.arrivedAt = performance.now();
      }
    }
    const t = performance.now();
    for (const tr of tracers) tr.line.material.opacity = tr.until > t ? ((tr.until - t) / 90) * 0.9 : 0;
  }

  const r2 = (v) => Math.round(v * 100) / 100;
  // Domination: a point changed hands
  function pointNews(id, team, from) {
    const t = performance.now();
    const text = team == null ? `${TEAMS[from]?.name || ''} lost ${id}` : `${TEAMS[team].name} captured ${id}`;
    S.feed.push({ t, killer: team == null ? TEAMS[from]?.name || '' : TEAMS[team].name, victim: team == null ? `lost ${id}` : `captured ${id}`, note: true, kt: team ?? from });
    if (S.feed.length > 6) S.feed.shift();
    S.notice = { text, t };
    audio.sfx(team != null && team === player.team ? 'pickup' : 'switch');
  }

  // Capture the flag: news in the feed and a sound (good news for your team sounds different)
  function flagNews(what, flagTeam, name, you) {
    const t = performance.now();
    const fname = `${TEAMS[flagTeam].name} flag`;
    const text = { taken: `${name} took the ${fname}`, dropped: `${name || 'The carrier'} dropped the ${fname}`, returned: name ? `${name} returned the ${fname}` : `The ${fname} went home`, captured: `${name} captured the ${fname}!` }[what];
    S.feed.push({ t, killer: name || TEAMS[flagTeam].name, victim: text.replace(name || '', '').trim(), note: true, kt: what === 'taken' || what === 'captured' ? 1 - flagTeam : flagTeam });
    if (S.feed.length > 6) S.feed.shift();
    S.notice = { text: you && what === 'taken' ? `You have the ${fname}: bring it home!` : text, t };
    const good = (flagTeam === player.team) === (what === 'returned');
    audio.sfx(what === 'captured' ? (good ? 'kill' : 'death') : good ? 'pickup' : 'switch');
  }

  // Hunt: who the Hunter is now
  function hunterNews(who, prev) {
    if (!who) return;
    const t = performance.now();
    const you = who === player;
    S.feed.push({ t, killer: you ? 'You' : who.name, victim: 'became the Hunter', note: true, hunt: true });
    if (S.feed.length > 6) S.feed.shift();
    S.notice = { text: you ? 'You are the Hunter: everyone is after you' : prev === player ? `${who.name} is the Hunter now` : `${who.name} is the Hunter: take them down`, t };
    audio.sfx(you ? 'pickup' : 'switch');
  }

  // Hunt: a red beam and a ring follow the Hunter so everyone can find them
  const huntFx = (() => {
    const col = '#ef4444';
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 24, 10, 1, true), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.16, depthWrite: false, blending: THREE.AdditiveBlending }));
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.75, 0.9, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide }));
    beam.visible = ring.visible = false;
    scene.add(beam, ring);
    return { beam, ring };
  })();
  function updateHunt() {
    const h = sim.mode === 'hunt' && S.mode !== 'explore' && S.view !== 'plan' ? sim.hunter : null;
    const on = !!h && h.alive && !(h === player && S.view === 'fp');
    huntFx.beam.visible = huntFx.ring.visible = on;
    if (!on) return;
    huntFx.beam.position.set(h.x, h.body.y + 14, h.z);
    huntFx.ring.position.set(h.x, h.body.y + 0.05, h.z);
    huntFx.ring.scale.setScalar(1 + 0.12 * Math.sin(performance.now() / 180));
  }

  // flags: a pole and cloth in the team colour, a ring marking each base, a floating marker
  const flagFx = (world.flagSpots?.() || []).map((p, i) => {
    const col = TEAMS[i].color;
    const flag = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 2.4, 8), new THREE.MeshStandardMaterial({ color: '#d4d4d4', metalness: 0.8, roughness: 0.3 }));
    pole.position.y = 1.2;
    const clothGeo = new THREE.PlaneGeometry(1.0, 0.62, 8, 2);
    clothGeo.translate(0.5, 0, 0);
    const cloth = new THREE.Mesh(clothGeo, new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.35, side: THREE.DoubleSide, roughness: 0.8 }));
    cloth.position.y = 2.05;
    flag.add(pole, cloth);
    const base = new THREE.Mesh(new THREE.RingGeometry(1.25, 1.5, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide }));
    base.position.set(p.x, p.y + 0.04, p.z);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 26, 10, 1, true), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.14, depthWrite: false, blending: THREE.AdditiveBlending }));
    flag.visible = base.visible = beam.visible = false;
    scene.add(flag, base, beam);
    const el = document.createElement('div');
    el.className = 'point-tag';
    el.style.display = 'none';
    overlay.appendChild(el);
    return { flag, cloth, clothGeo, base, beam, el, col };
  });
  function updateFlags() {
    const on = sim.mode === 'ctf' && sim.flags.length && S.mode !== 'explore' && S.view !== 'plan';
    const w = container.clientWidth;
    const h = container.clientHeight;
    const tt = performance.now() / 1000;
    flagFx.forEach((fx, i) => {
      const f = sim.flags[i];
      fx.flag.visible = fx.base.visible = fx.beam.visible = !!on && !!f;
      if (!on || !f) {
        fx.el.style.display = 'none';
        return;
      }
      const carried = f.state === 'carried' && f.carrier;
      const hide = carried && f.carrier === player && S.view === 'fp';
      fx.flag.visible = !hide;
      if (carried) {
        fx.flag.position.set(f.carrier.x - Math.sin(f.carrier.yaw) * -0.25, f.carrier.body.y + 0.2, f.carrier.z - Math.cos(f.carrier.yaw) * -0.25);
        fx.flag.rotation.y = f.carrier.yaw + Math.PI / 2;
      } else {
        fx.flag.position.set(f.x, f.y, f.z);
        fx.flag.rotation.y = tt * 0.6;
      }
      // the cloth ripples
      const pos = fx.clothGeo.attributes.position;
      for (let k = 0; k < pos.count; k++) pos.setZ(k, Math.sin(pos.getX(k) * 5 - tt * 7) * 0.07 * pos.getX(k));
      pos.needsUpdate = true;
      fx.beam.position.set(f.x, f.y + 13, f.z);
      fx.beam.visible = f.state !== 'home' || true;
      const sp = S.view === 'fp' && !hide ? project(f.x, f.y + 2.9, f.z, w, h) : null;
      if (!sp) {
        fx.el.style.display = 'none';
        return;
      }
      const d = Math.hypot(f.x - player.x, f.z - player.z);
      fx.el.style.display = 'block';
      fx.el.style.color = fx.col;
      fx.el.style.borderColor = fx.col;
      fx.el.textContent = `⚑ ${f.state === 'home' ? '' : f.state === 'carried' ? 'TAKEN ' : 'DROPPED '}${d > 6 ? `${Math.round(d)} m` : ''}`.trim();
      fx.el.style.transform = `translate(-50%, -100%) translate(${sp[0].toFixed(1)}px, ${sp[1].toFixed(1)}px)`;
    });
  }

  // Domination markers: a coloured ring and a light beam over each point, and a floating letter
  const pointFx = (world.domPoints?.() || []).map((p) => {
    const g = new THREE.Group();
    const ringMat = new THREE.MeshBasicMaterial({ color: '#e5e5e5', transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide });
    const ring = new THREE.Mesh(new THREE.RingGeometry(p.r - 0.18, p.r, 64).rotateX(-Math.PI / 2), ringMat);
    ring.position.y = 0.04;
    const fillMat = new THREE.MeshBasicMaterial({ color: '#e5e5e5', transparent: true, opacity: 0.08, depthWrite: false, side: THREE.DoubleSide });
    const fill = new THREE.Mesh(new THREE.CircleGeometry(p.r - 0.18, 64).rotateX(-Math.PI / 2), fillMat);
    fill.position.y = 0.03;
    const beamMat = new THREE.MeshBasicMaterial({ color: '#e5e5e5', transparent: true, opacity: 0.12, depthWrite: false, blending: THREE.AdditiveBlending });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 30, 12, 1, true), beamMat);
    beam.position.y = 15;
    g.add(ring, fill, beam);
    g.position.set(p.x, p.y, p.z);
    g.visible = false;
    scene.add(g);
    const el = document.createElement('div');
    el.className = 'point-tag';
    el.textContent = p.id;
    el.style.display = 'none';
    overlay.appendChild(el);
    return { id: p.id, g, ringMat, fillMat, beamMat, el, p };
  });
  function updatePoints() {
    const on = sim.mode === 'dom' && sim.points.length && S.mode !== 'explore';
    const w = container.clientWidth;
    const h = container.clientHeight;
    pointFx.forEach((f, i) => {
      const pt = sim.points[i];
      f.g.visible = !!on && S.view !== 'plan';
      if (!on || !pt) {
        f.el.style.display = 'none';
        return;
      }
      const col = pt.owner == null ? '#e5e5e5' : TEAMS[pt.owner].color;
      f.ringMat.color.set(col);
      f.beamMat.color.set(col);
      // the fill shows capture progress toward whoever is pulling it
      f.fillMat.color.set(pt.prog < 0 ? TEAMS[0].color : pt.prog > 0 ? TEAMS[1].color : '#e5e5e5');
      f.fillMat.opacity = 0.05 + (Math.abs(pt.prog) / 100) * 0.2;
      const contested = pt.contested ?? (pt.n && pt.n[0] && pt.n[1]);
      f.ringMat.opacity = contested ? 0.35 + 0.35 * Math.sin(performance.now() / 120) : 0.6;
      const sp = S.view === 'fp' ? project(pt.x, pt.y + 3.2, pt.z, w, h) : null;
      if (!sp) {
        f.el.style.display = 'none';
        return;
      }
      f.el.style.display = 'block';
      f.el.style.color = col;
      f.el.style.borderColor = col;
      const d = Math.hypot(pt.x - player.x, pt.z - player.z);
      f.el.textContent = d > 8 ? `${pt.id} ${Math.round(d)} m` : pt.id;
      f.el.style.transform = `translate(-50%, -100%) translate(${sp[0].toFixed(1)}px, ${sp[1].toFixed(1)}px)`;
    });
  }
  // sound and rings for an ability (yours, a bot's, or another player's replayed from the network)
  function abilityFx(e) {
    const a = e.actor;
    const at = e.at;
    const d = Math.hypot(at.x - player.x, at.z - player.z);
    const near = d < 40 && Math.abs(at.y - player.body.y) < 8;
    const ringFor = { pulse: [30, 1.2], shockwave: [7, 0.45], slam: [6.5, 0.6], haste: [9, 0.6], lifeline: [12, 0.9], overwatch: [10, 0.9] };
    if (ringFor[e.id]) afx.ring(e.id, at, ...ringFor[e.id]);
    if (a === player) {
      if (e.id !== 'slam') audio.sfx('power');
      if (e.id === 'blink') {
        S.blinkAt = performance.now();
        S.camY = player.body.y + EYE;
      }
      if (e.id === 'pulse') S.pulseAt = performance.now();
    } else if (near && ['shockwave', 'slam', 'barrier', 'bunker'].includes(e.id)) audio.shot('shotgun', d, 0, at);
    if (e.id === 'slam' && near) audio.shot('sniper', d, 0, at);
  }

  // grenades in flight (small meshes that follow the sim) and their explosions
  const nadeGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.13, 10);
  const nadeMats = { frag: new THREE.MeshStandardMaterial({ color: '#3f4a2c', roughness: 0.6, metalness: 0.3 }), flash: new THREE.MeshStandardMaterial({ color: '#9ca3af', roughness: 0.4, metalness: 0.6 }) };
  const nadeMeshes = new Map();
  function updateGrenades() {
    const live = new Set();
    for (const g of sim.grenades) {
      live.add(g.id);
      let m = nadeMeshes.get(g.id);
      if (!m) {
        m = new THREE.Mesh(nadeGeo, nadeMats[g.kind] || nadeMats.frag);
        m.castShadow = true;
        scene.add(m);
        nadeMeshes.set(g.id, m);
      }
      m.position.set(g.x, g.y, g.z);
      m.rotation.set(g.t * 9, g.t * 5, 0);
    }
    for (const [id, m] of nadeMeshes) {
      if (live.has(id)) continue;
      scene.remove(m);
      nadeMeshes.delete(id);
    }
  }
  function boomFx(e) {
    const at = e.at;
    const d = Math.hypot(at.x - player.x, at.y - player.body.y - 1, at.z - player.z);
    const floors = Math.abs(world.floorOf(at.y) - levelOf(player));
    if (e.kind === 'frag') {
      for (let k = 0; k < 4; k++) fx.burst(at, { x: Math.random() - 0.5, y: 1, z: Math.random() - 0.5 });
      fx.flash(at);
      afx.ring('slam', at, 6.5, 0.55);
      audio.shot('shotgun', d * 0.6, floors, at);
      audio.shot('sniper', d * 0.6, floors, at);
      if (d < 18 && floors === 0) {
        S.shakeAt = performance.now();
        S.shakeAmp = 0.22 * (1 - d / 18);
      }
    } else {
      fx.flash(at);
      afx.ring('pulse', at, 3, 0.3);
      audio.shot('pistol', d * 0.4, floors, at);
    }
  }

  function gunMuzzle() {
    const v = vm.muzzleWorld(camera);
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
    const info = world.levelInfo(L);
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
      floorCode: `${world.code}-${info.code}`,
      mapId: world.id,
      mapName: world.name,
      team: sim.teams ? player.team : null,
      teamMode: sim.teams,
      room: rt.room,
      sub: rt.sub,
      area: rt.area,
      prompt: S.prompt ? { kind: S.prompt.kind, up: S.prompt.up, down: S.prompt.down } : null,
      riding: player.riding ? world.levelInfo(player.riding.to).name : null,
      arrived: tnow - S.arrivedAt < 1200 ? info.name : null,
      locked: S.locked || padActive() || (S.touch.on && S.view === 'fp'),
      touch: S.touch.on,
      pad: !!S.pad,
      crosshair: settings.crosshair,
      xrayLook: S.xrayLook,
      health: Math.ceil(player.health),
      maxHealth: sim.maxHp(player),
      hunt: sim.mode === 'hunt' && sim.hunter ? { name: sim.hunter.name, you: sim.hunter === player, alive: sim.hunter.alive, dist: Math.round(Math.hypot(sim.hunter.x - player.x, sim.hunter.z - player.z)), hp: Math.ceil(sim.hunter.health) } : null,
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
      weapons: arms.ids.map((id, i) => ({ id, name: WEAPONS[id].name, key: String(5 + i), mag: arms.mag[id], res: arms.res[id], cur: id === arms.cur })),
      scoped: !!S.scoped,
      ads: (S.ads ?? 0) > 0.7 && !S.scoped,
      dry: tnow - (S.dryAt || -9e9) < 1500 || arms.mag[arms.cur] + arms.res[arms.cur] === 0,
      pickup: tnow - (S.pickupAt || -9e9) < 1200,
      protected: now - (player.spawnedAt ?? -99) < 1.5,
      headHit: !!S.hitHead,
      alive: player.alive,
      respawnIn: player.alive ? 0 : Math.max(0, player.respawnAt - now),
      killer: S.killer,
      hero: { id: player.char.heroId, name: heroById(player.char.heroId).name, color: player.char.color, next: player.nextHero || null },
      powers: Object.keys(player.powers).map((id, i) => {
        const p = player.powers[id];
        const def = POWERS[id];
        const fxLeft = Math.max(0, (player.fx?.[id] ?? 0) - now);
        return {
          id,
          name: def.name,
          key: String(i + 1),
          desc: def.desc,
          ult: !!def.ult,
          charge: def.ult ? Math.floor(player.ult || 0) : null,
          active: now < p.until || fxLeft > 0,
          left: Math.max(0, p.until - now, fxLeft),
          duration: def.duration || def.effect || 1,
          cd: def.ult ? 0 : Math.max(0, p.readyAt - now),
          cooldown: (def.cooldown || 1) + (def.duration || 0),
        };
      }),
      flags: sim.mode === 'ctf' ? sim.flags.map((f) => ({ team: f.team, state: f.state, carrier: f.carrier?.name ?? null, you: f.carrier === player })) : null,
      points: sim.mode === 'dom' ? sim.points.map((p) => ({ id: p.id, owner: p.owner, prog: p.prog, contested: !!(p.contested ?? (p.n && p.n[0] && p.n[1])), here: player.alive && Math.hypot(player.x - p.x, player.z - p.z) < p.r && Math.abs(player.body.y - p.y) < 2 })) : null,
      grenade: { name: GRENADES[arms.grenade].name, kind: arms.grenade, count: arms.grenades },
      loadout: { primary: arms.ids[0], grenade: arms.grenade, next: nextLoadout },
      blind: Math.min(1, Math.max(0, ((player.fx?.blind ?? 0) - now) / 1.2)),
      haste: active(player, 'haste', now),
      fortify: active(player, 'fortify', now),
      feed: S.feed.filter((f) => tnow - f.t < 7000),
      hit: tnow - S.hitAt < 140,
      hurt: tnow - S.hurtAt < 350,
      hurtDir: S.hurtFrom != null ? S.hurtFrom - player.yaw : null,
      blink: tnow - S.blinkAt < 250,
      fade: tnow - S.fadeAt < 300,
      phase: active(player, 'phase', now),
      cloak: active(player, 'cloak', now),
      xray: active(player, 'xray', now),
      online: net || S.netStatus === 'reconnecting' || S.netStatus === 'switching map' ? { room: S.room, players: S.netPlayers, status: S.netStatus, ping: S.ping ?? null, host: !!S.host, bots: S.roomBots ?? 0, vote: S.vote ? { ...S.vote, mine: S.myVote ?? null } : null, prop: S.prop ? { ...S.prop, yes: S.prop.yes.length, mine: S.prop.yes.includes(myId), own: S.prop.by === myId } : null } : null,
      chat: S.chat.map((c) => ({ ...c, age: tnow - c.t })),
      result: S.result ? { gained: S.result.gained, before: S.result.before, after: S.result.after } : null,
      tally: S.tally ? { kills: S.tally.kills, streak: S.tally.streak, xp: S.tally.xp } : null,
      board: sim.battle || net ? [...sim.actors].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths).map((a) => ({ name: a.name, k: a.kills, d: a.deaths, you: a.isPlayer, alive: a.alive, team: sim.teams ? a.team ?? null : null, hunter: sim.mode === 'hunt' && a === sim.hunter, ping: net ? (a.isPlayer ? S.ping : a.human ? a.ping : null) : null })) : [],
      stats: settings.stats ? { fps: S.fps || 0, ping: net ? S.ping ?? null : null, calls: renderer.info.render.calls, quality: settings.quality } : null,
      notice: S.notice && tnow - S.notice.t < 4000 ? S.notice.text : null,
      crouch: !!player.crouch,
      bots: net ? sim.actors.filter((a) => a.proxy && !a.human).length : sim.bots.length,
      banner: S.banner && tnow - S.banner.t < 1800 ? S.banner : null,
      paused: !!S.paused,
      labels: settings.labels,
      match: (() => {
        if (net) return S.netMatch || null;
        const m = S.match;
        if (!m) return null;
        const lead = [...sim.actors].sort((a, b) => b.kills - a.kills)[0];
        return { mode: sim.mode, limit: m.limit, ts: sim.teams ? [...sim.teamScore] : null, winnerTeam: m.winnerTeam ?? null, left: Math.max(0, m.endsAt - sim.now), over: m.over, winner: m.winner, youWon: m.youWon, awards: m.awards ? m.awards.map((w) => ({ ...w, you: w.actorId === player.id })) : null, lead: lead ? { name: lead.name, k: lead.kills, you: lead === player } : null };
      })(),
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
    if (fig) scene.remove(fig.root);
    figures.delete(a);
  }

  function leaveOnline() {
    S.ping = null;
    S.prop = null;
    clearTimeout(S.retryTimer);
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

  function goOnline({ name, room, bots, mode = 'ffa', propose = null }, retry = 0) {
    leaveOnline();
    clearTimeout(S.retryTimer);
    S.lastJoin = { name, room, bots, mode, propose };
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
      map: world.id,
      mode,
      hero: player.nextHero || player.char.heroId,
      onWelcome: (m) => {
        if (m.map && m.map !== world.id) {
          // the room plays another map: reload with it and join again
          leaveOnline();
          S.netStatus = 'switching map';
          onWrongMap?.({ name, room, bots, map: m.map, mode: m.mode, propose });
          return;
        }
        myId = m.id;
        player.name = m.name;
        player.team = m.team ?? null;
        sim.mode = m.mode || 'ffa';
        sim.points = sim.mode === 'dom' && world.domPoints ? world.domPoints().map((p) => ({ ...p, owner: null, prog: 0, n: [0, 0] })) : [];
        sim.resetFlags();
        S.room = m.room;
        S.netStatus = 'online';
        if (!S.tally) startTally();
        respawnAt(m.spawn);
        // picked another map / mode for a room that already exists: put it to the room, once
        const pr = S.lastJoin.propose;
        S.lastJoin.propose = null;
        if (pr && (pr.map !== m.map || pr.mode !== m.mode)) net.send({ t: 'propose', map: pr.map, mode: pr.mode });
      },
      onSnap: applySnap,
      onPing: (ms) => (S.ping = S.ping == null ? ms : Math.round(S.ping * 0.6 + ms * 0.4)),
      onChat: (m) => {
        S.chat.push({ t: performance.now(), from: m.from, team: m.team, teamOnly: m.teamOnly, text: m.text, you: m.fromId === myId });
        if (S.chat.length > 30) S.chat.shift();
        if (m.fromId !== myId) audio.sfx('switch');
      },
      onNotice: (m) => (S.notice = { text: m.text, t: performance.now() }),
      onMapChange: (m) => {
        // the room moves on to another map or mode: everyone reconnects to the new match
        S.mapChange = { map: m.map, mode: m.mode };
        S.netStatus = 'switching map';
      },
      onFull: (m) => (S.netStatus = `room full (${m.max} players)`),
      onClose: (wasOpen) => {
        if (S.mapChange) {
          const mc = S.mapChange;
          S.mapChange = null;
          const j = { ...S.lastJoin, map: mc.map, mode: mc.mode };
          if (mc.map !== world.id) {
            leaveOnline();
            onWrongMap?.(j);
          } else setTimeout(() => goOnline(j), 300);
          return;
        }
        if (!['online', 'connecting', 'reconnecting'].includes(S.netStatus)) return;
        // dropped: try again (the server keeps your score for a while)
        const next = wasOpen ? 1 : retry + 1; // a connection that worked starts the count again
        if (next <= 6 && (wasOpen || retry > 0)) {
          S.netStatus = 'reconnecting';
          S.retryTimer = setTimeout(() => net && goOnline(S.lastJoin, next), 1000 + next * 800);
        } else S.netStatus = 'disconnected';
      },
    });
  }

  function respawnAt(p) {
    if (player.nextHero) {
      sim.setHero(player, player.nextHero);
      player.nextHero = null;
    }
    player.fx = {};
    Object.assign(player.body, { x: p.x, y: p.y, z: p.z, vy: 0, grounded: true, phase: false });
    player.yaw = p.yaw;
    player.pitch = 0;
    player.alive = true;
    player.riding = null;
    player.health = 100;
    player.spawnedAt = sim.now;
    armUp();
    for (const id of Object.keys(player.powers)) player.powers[id].until = 0;
    S.camY = player.body.y + EYE;
    S.killer = null;
  }

  function applySnap(m) {
    const t = performance.now();
    S.netPlayers = m.n;
    if (m.m) {
      S.host = m.m.host === myId;
      S.roomBots = m.m.bots;
      S.vote = m.m.vote || null;
      if (!S.vote) S.myVote = null;
      S.prop = m.m.prop || null;
      const lead = m.a.reduce((b, r) => (!b || r[11] > b[11] ? r : b), null);
      const tdm = isTeamMode(m.m.mode);
      if (m.m.flags && sim.flags.length === m.m.flags.length) {
        player.flag = null;
        for (const p of proxies.values()) p.flag = null;
        m.m.flags.forEach(([state, x, y, z, cid], i) => {
          const f = sim.flags[i];
          const carrier = cid == null ? null : cid === myId ? player : proxies.get(cid) || null;
          Object.assign(f, { state, x, y, z, carrier });
          if (carrier) carrier.flag = f;
        });
      }
      if (m.m.mode === 'hunt') sim.hunter = m.m.hunter == null ? null : m.m.hunter === myId ? player : proxies.get(m.m.hunter) || null;
      if (m.m.pts && sim.points.length === m.m.pts.length) {
        m.m.pts.forEach(([owner, prog, contested], i) => Object.assign(sim.points[i], { owner: owner >= 0 ? owner : null, prog, contested: !!contested }));
      }
      // a match ended / a new one began: save your stats, start counting again
      if (m.m.over && S.netMatch && !S.netMatch.over) finishTally(true, isTeamMode(m.m.mode) ? m.m.winnerTeam != null && m.m.winnerTeam === player.team : m.m.winnerId === myId);
      if (!m.m.over && S.netMatch?.over) startTally();
      S.netMatch = {
        mode: m.m.mode || 'ffa',
        limit: m.m.limit,
        ts: tdm ? m.m.ts : null,
        winnerTeam: m.m.winnerTeam ?? null,
        left: m.m.left,
        over: m.m.over,
        winner: tdm && m.m.winnerTeam != null ? `${TEAMS[m.m.winnerTeam].name} team` : m.m.winner,
        youWon: tdm ? m.m.winnerTeam != null && m.m.winnerTeam === player.team : m.m.winnerId === myId,
        awards: m.m.awards ? m.m.awards.map((w) => ({ ...w, you: w.actorId === myId })) : null,
        restartIn: m.m.restartIn,
        lead: lead ? { name: lead[1], k: lead[11], you: lead[0] === myId } : null,
      };
    }
    const seen = new Set();
    for (const [id, name, heroId, x, y, z, yaw, hp, alive, cloak, moving, kills, deaths, accent, weapon, pitch, team, crouch, ping, human, ult] of m.a) {
      if (id === myId) {
        player.team = team >= 0 ? team : null;
        player.ult = ult ?? player.ult;
        if (heroId && heroId !== player.char.heroId && !player.nextHero) sim.setHero(player, heroId);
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
        a = new Actor(characterFor(heroId, name));
        a.proxy = true;
        a.human = !!human;
        a.netId = id;
        a.team = team >= 0 ? team : null;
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
      if (heroId && heroId !== a.char.heroId) {
        sim.setHero(a, heroId); // they switched character: new look
        dropFigure(a);
      }
      a.fx = a.fx || {};
      a.fx.cloak = cloak ? Infinity : 0;
      const tm = team >= 0 ? team : null;
      if (tm !== a.team) {
        a.team = tm; // switched sides: new colours
        dropFigure(a);
      }
      a.ult = ult;
      a.moving = moving;
      a.weapon = weapon;
      a.pitch = pitch || 0;
      a.crouch = !!crouch;
      a.ping = ping;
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
        const teamOf = (id) => (!sim.teams ? null : id === myId ? player.team : [...proxies.values()].find((p) => p.netId === id)?.team ?? null);
        S.feed.push({ t, killer: e.killer || '—', victim: e.victim, head: e.head, weapon: e.w, you: e.kid === myId || e.vid === myId, kt: teamOf(e.kid), vt: teamOf(e.vid) });
        if (e.kid === myId && e.vid !== myId) {
          audio.sfx('kill');
          S.banner = { t, name: e.victim, head: e.head };
          if (S.tally) addKill(S.tally, e.head);
        }
        if (e.vid === myId) {
          audio.sfx('death');
          if (S.tally) addDeath(S.tally);
        }
        if (S.feed.length > 6) S.feed.shift();
        if (e.vid === myId) S.killer = e.killer;
      } else if (e.k === 'respawn' && e.id === myId) {
        respawnAt(e);
      } else if (e.k === 'ab' && e.by !== myId) {
        // someone else's ability: replay its effect here (walls, decoys, fields, team buffs)
        const who = proxies.get(e.by);
        if (who) sim.useAbility(who, e.id, { replica: true, at: { x: e.x, y: e.y, z: e.z, yaw: e.yaw } });
      } else if (e.k === 'gren' && e.by !== myId) {
        const who = proxies.get(e.by);
        if (who) sim.throwGrenade(who, e.kind, { x: e.x, y: e.y, z: e.z }, { x: e.vx, y: e.vy, z: e.vz }, { replica: true });
      } else if (e.k === 'propose') {
        S.notice = { text: `${e.name} wants ${MAPS[e.map]?.name || e.map} · ${MODES[e.mode]?.name || e.mode}: vote in the menu`, t };
        audio.sfx('switch');
      } else if (e.k === 'proposefail') {
        S.notice = { text: `Not enough votes: staying on this map`, t };
      } else if (e.k === 'teamswitch') {
        S.feed.push({ t, killer: e.name, victim: `joined ${TEAMS[e.team]?.name || ''}`, note: true, kt: e.team });
        if (S.feed.length > 6) S.feed.shift();
      } else if (e.k === 'hunter') {
        sim.hunter = e.id === myId ? player : proxies.get(e.id) || null;
        hunterNews(sim.hunter, e.prev === myId ? player : proxies.get(e.prev) || null);
      } else if (e.k === 'flag') {
        flagNews(e.what, e.team, e.name, e.by === myId);
        if (e.what === 'captured' && e.by === myId) creditObjective('flag', player.team);
      } else if (e.k === 'pt') {
        pointNews(e.id, e.team, e.from);
        creditObjective('point', e.team, sim.points.find((p) => p.id === e.id));
      } else if (e.k === 'kb' && e.to === myId && player.alive) {
        Object.assign(player.body, { lvx: e.vx, lvz: e.vz, vy: e.vy, grounded: false });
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
      w: arms.cur,
      xr: active(player, 'xray', sim.now) ? 1 : 0,
      cr: player.crouch ? 1 : 0,
      pg: S.ping ?? 0,
    });
  }

  function logic(dt) {
    const over = net ? S.netMatch?.over : S.match?.over;
    if (S.tally && !over && !S.paused) S.tally.seconds += dt;
    if (net) {
      interpolate();
      sim.update(dt);
      updatePlayer(dt);
      sendState(dt);
      updatePrompt();
      handleEvents();
      return;
    }
    const frozen = S.paused || S.match?.over; // offline: the pause menu and the results screen stop time
    if ((S.view === 'fp' || !sim.battle) && !frozen) {
      sim.update(dt);
      if (S.view === 'fp') updatePlayer(dt);
      checkMatch();
    }
    updatePrompt();
    handleEvents();
  }

  // offline match: first to the kill limit, or the most kills when time runs out
  function checkMatch() {
    const m = S.match;
    if (!m || m.over || !sim.battle) return;
    if (sim.teams) {
      const [r, b] = sim.teamScore;
      if (Math.max(r, b) < m.limit && sim.now < m.endsAt) return;
      m.over = true;
      m.winnerTeam = r === b ? null : r > b ? 0 : 1;
      m.winner = m.winnerTeam == null ? 'Draw' : `${TEAMS[m.winnerTeam].name} team`;
      m.youWon = m.winnerTeam === player.team;
      S.firing = false;
      audio.sfx(m.youWon ? 'kill' : 'death');
      if (document.pointerLockElement === canvas) document.exitPointerLock();
      m.awards = awardsFor(sim.actors);
      finishTally(true, m.youWon);
      return;
    }
    const top = [...sim.actors].sort((a, b) => b.kills - a.kills)[0];
    if (top.kills >= m.limit || sim.now >= m.endsAt) {
      m.over = true;
      m.winner = top.name;
      m.youWon = top === player;
      S.firing = false;
      audio.sfx(m.youWon ? 'kill' : 'death');
      if (document.pointerLockElement === canvas) document.exitPointerLock();
      m.awards = awardsFor(sim.actors);
      finishTally(true, m.youWon);
    }
  }

  // ------------------------------------------------------------ career stats (profile.js)
  function startTally() {
    S.tally = createTally(player.char.heroId);
    S.result = null;
  }
  function finishTally(finished, won) {
    const t = S.tally;
    S.tally = null;
    if (!t || (!finished && !t.kills && !t.deaths && t.seconds < 30)) return null;
    S.result = commitTally(t, { finished, won });
    return S.result;
  }
  // you were in the circle (or carrying the flag) when your team took it
  function creditObjective(kind, team, at) {
    if (!S.tally || team == null || team !== player.team || !player.alive) return;
    if (kind === 'point' && at && Math.hypot(player.x - at.x, player.z - at.z) > (at.r || 6)) return;
    addObjective(S.tally, kind);
  }

  function footsteps(dt) {
    // your own steps (on the bob cycle) and nearby fighters' steps, quieter with distance
    if (player.alive && player.moving > 0 && player.body.grounded) {
      const ph = Math.floor(S.bob / Math.PI);
      if (ph !== S.stepPh) {
        S.stepPh = ph;
        audio.step(0, player.moving > 4, null, player.crouch);
      }
    }
    for (const a of sim.actors) {
      if (a === player || !a.alive || !(a.moving > 0.5) || sim.isCloaked(a)) continue;
      const d = Math.hypot(a.x - player.x, a.z - player.z);
      if (d > 18 || Math.abs(a.body.y - player.body.y) > 2.5) continue;
      a.stepT = (a.stepT || Math.random() * 0.4) - dt;
      if (a.stepT <= 0) {
        a.stepT = a.moving > 4 ? 0.3 : 0.45;
        audio.step(d, a.moving > 4, { x: a.x, y: a.body.y + 0.1, z: a.z }, a.crouch);
      }
    }
  }
  // ------------------------------------------------------------ controller (standard gamepad mapping)
  function pollPad(dt) {
    const gp = [...(navigator.getGamepads?.() || [])].find((g) => g && g.connected);
    if (!gp) {
      // touch screens: the on-screen stick drives the same path as a controller's left stick
      const t = S.touch;
      S.pad = t.on && S.view === 'fp' ? { lx: t.lx, ly: t.ly, crouch: t.crouch } : null;
      return;
    }
    const dz = (v = 0) => (Math.abs(v) < 0.18 ? 0 : (v - Math.sign(v) * 0.18) / 0.82);
    const val = (i) => gp.buttons[i]?.value ?? 0;
    const btn = (i) => !!gp.buttons[i]?.pressed;
    const prev = S.padPrev || [];
    const pressed = (i) => btn(i) && !prev[i];
    const lx = dz(gp.axes[0]);
    const ly = dz(gp.axes[1]);
    const rx = dz(gp.axes[2]);
    const ry = dz(gp.axes[3]);
    if (lx || ly || rx || ry || gp.buttons.some((b) => b.pressed)) S.padAt = performance.now();
    if (pressed(PAD.START) && S.view === 'fp') {
      S.padPaused = !S.padPaused;
      S.firing = false;
    }
    const live = S.view === 'fp' && !S.padPaused && performance.now() - (S.padAt ?? -9e9) < 15000;
    S.pad = live ? { lx, ly, crouch: btn(PAD.B) } : null;
    if (live) {
      const k = 2.9 * settings.sens * (camera.fov / settings.fov) * dt; // radians a second at full tilt
      player.yaw -= rx * Math.abs(rx) * k;
      player.pitch = Math.max(-1.45, Math.min(1.45, player.pitch - ry * Math.abs(ry) * k * 0.75 * (settings.invertY ? -1 : 1)));
      vm.look(rx * 25, ry * 25);
      const rt = val(PAD.RT) > 0.4;
      if (rt !== !!S.padFire) {
        S.firing = rt;
        if (rt) S.pressFresh = true;
        S.padFire = rt;
      }
      const lt = val(PAD.LT) > 0.4;
      if (lt !== !!S.padAim) {
        S.aiming = lt;
        S.padAim = lt;
      }
      if (pressed(PAD.A)) doAction('jump');
      if (pressed(PAD.X)) doAction('reload');
      if (pressed(PAD.Y) && arms.cycle(1, sim.now)) audio.sfx('switch');
      if (pressed(PAD.LB)) doAction('ability1');
      if (pressed(PAD.RB)) doAction('ability2');
      if (pressed(PAD.UP)) doAction('ultimate');
      if (pressed(PAD.DOWN)) doAction('grenade');
      if (pressed(PAD.LEFT)) doAction('floorDown');
      if (pressed(PAD.RIGHT)) doAction('floorUp');
    }
    S.padPrev = gp.buttons.map((b) => b.pressed);
  }
  const padActive = () => !!S.pad || (performance.now() - (S.padAt ?? -9e9) < 15000 && !S.padPaused && S.view === 'fp');

  // frame rate (shown with F3) and automatic graphics lowering when the game runs slow
  const listenDir = new THREE.Vector3();
  const QUALITY_STEPS = ['high', 'medium', 'low'];
  function trackFps(t) {
    S.fpsN = (S.fpsN || 0) + 1;
    S.fpsT0 ??= t;
    if (t - S.fpsT0 < 1000) return;
    S.fps = Math.round((S.fpsN * 1000) / (t - S.fpsT0));
    S.fpsN = 0;
    S.fpsT0 = t;
    // judge over 5 s of first-person play, after a warm-up
    const playing = S.view === 'fp' && !S.paused && document.visibilityState === 'visible';
    if (!playing) {
      S.slow = [];
      S.fpSince = null;
      return;
    }
    S.fpSince ??= t;
    if (!settings.autoQuality || t - S.fpSince < 6000) return;
    S.slow = [...(S.slow || []), S.fps].slice(-5);
    const i = QUALITY_STEPS.indexOf(settings.quality);
    if (S.slow.length === 5 && S.slow.every((f) => f < 40) && i >= 0 && i < QUALITY_STEPS.length - 1) {
      applySettings({ quality: QUALITY_STEPS[i + 1] });
      S.notice = { text: `Low frame rate: graphics set to ${QUALITY_STEPS[i + 1]}`, t: performance.now() };
      S.slow = [];
    }
  }

  function frame() {
    raf = requestAnimationFrame(frame);
    const t = performance.now();
    const dt = Math.min(0.05, (t - last) / 1000);
    last = t;
    if (S.view === 'plan') return;
    trackFps(t);
    pollPad(dt);
    logic(dt);
    updateCamera(dt);
    if (S.view === 'fp') {
      camera.getWorldDirection(listenDir);
      audio.setListener(camera.position.x, camera.position.y, camera.position.z, listenDir.x, listenDir.y, listenDir.z);
    }
    if (S.view === 'overview') {
      controls.autoRotate = true;
      controls.update();
    }
    if (S.view === 'fp') footsteps(dt);
    const L = S.view === 'fp' ? levelOf(player) : 0;
    const look = lookNow();
    real.update(L, look, player.x, player.body.y, player.z, S.view === 'fp' && world.indoorAt?.(L, player.x, player.z));
    vis.setStyle(L, look === 'xray' ? 'xray' : 'none');
    vis.shell.shell.visible = look === 'xray';
    updateSeen(dt);
    updateFigures(dt);
    updateLabels();
    updateCrates(t);
    fx.update(dt);
    afx.sync(sim.walls, sim.fields);
    afx.update(dt);
    updateGrenades();
    updatePoints();
    updateFlags();
    updateHunt();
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
    renderer.info.reset();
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
    frameView();
  }
  // on the menu, shift the picture right so the tower sits beside the menu panel
  function frameView() {
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (S.view === 'overview' && w > 900) camera.setViewOffset(w + 440, h, 0, 0, w, h);
    else camera.clearViewOffset();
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
      vm.update(0, { aspect: camera.aspect, fov: 60, ads: 0, bob: 0, moving: 0, draw: 0, reload: 0, visible: false });
      camera.fov = 50;
      camera.rotation.set(0, 0, 0);
      camera.position.set(...world.overview.pos);
      controls.target.set(...world.overview.target);
      frameView();
      controls.update();
    } else if (v === 'fp') {
      camera.fov = settings.fov;
      frameView();
      S.camY = player.body.y + EYE;
      if (prev === 'overview') canvas.focus();
    }
    emitHud();
  }

  function setMode(m, botCount = S.botCount, opts = {}) {
    finishTally(false, false);
    leaveOnline();
    S.mode = m;
    S.botCount = botCount;
    S.matchMode = opts.mode || S.matchMode || 'ffa';
    S.paused = false;
    S.lastOpts = { ...opts, mode: S.matchMode };
    S.match = m === 'battle' ? { limit: opts.limit || MODES[S.matchMode].limits[1], endsAt: sim.now + (opts.minutes || 8) * 60, over: false } : null;
    for (const a of sim.actors) a.diedAt = null;
    for (const [a, fig] of figures) {
      if (!a.isPlayer) {
        scene.remove(fig.root);
        figures.delete(a);
      }
    }
    sim.setBattle(m === 'battle', botCount, { mode: m === 'battle' ? S.matchMode : 'ffa' });
    const pf = figures.get(player);
    if (pf) {
      scene.remove(pf.root);
      figures.delete(player);
    }
    armUp();
    S.feed = [];
    S.killer = null;
    if (m === 'battle') {
      sim.spawn(player);
      startTally();
    }
    S.camY = player.body.y + EYE;
    emitHud();
  }

  S.view = 'none';
  setView('overview');
  raf = requestAnimationFrame(frame);

  return {
    world,
    map: world.id,
    setView,
    setMode,
    changeFloor,
    usePower,
    setHero,
    setLoadout,
    sendChat: (text, team = false) => net?.send({ t: 'chat', text, team }),
    switchTeam: () => net && player.team != null && net.send({ t: 'team', team: 1 - player.team }),
    hostApply: (o) => net?.send({ t: 'host', map: o.map, mode: o.mode, bots: o.bots }),
    // ask the room for another map / mode (the host's applies at once); yes / no on someone else's
    proposeMap: (map, mode) => net?.send({ t: 'propose', map, mode }),
    voteProposal: (yes) => net?.send({ t: 'pv', yes: !!yes }),
    castVote: (i) => {
      S.myVote = i;
      net?.send({ t: 'vote', i });
    },
    getHero: () => player.nextHero || player.char.heroId,
    toggleLook: () => (S.xrayLook = !S.xrayLook),
    goOnline,
    setPaused: (p) => {
      S.paused = !!p && !net;
      if (p) {
        S.firing = false;
        S.keys.clear();
      }
    },
    restart: () => setMode(S.mode, S.botCount, { ...S.lastOpts, limit: S.match?.limit }),
    leave: () => {
      finishTally(false, false);
      leaveOnline();
      setMode('explore');
    },
    settings: () => ({ ...settings }),
    setSettings: (patch) => ({ ...applySettings(patch) }),
    lock: () => {
      S.padPaused = false;
      canvas.requestPointerLock?.()?.catch?.(() => {});
    },
    // touch controls (phones and tablets): the on-screen stick, look drags and buttons
    touch: {
      start: () => {
        audio.unlockAudio();
        S.touch.on = true;
      },
      stop: () => {
        Object.assign(S.touch, { on: false, lx: 0, ly: 0, crouch: false });
        S.firing = false;
        S.aiming = false;
      },
      stick: (lx, ly) => Object.assign(S.touch, { lx, ly }),
      // dx, dy: how far the finger moved, in CSS pixels
      look: (dx, dy) => {
        if (S.view !== 'fp') return;
        const k = 0.0042 * settings.sens * (camera.fov / settings.fov);
        player.yaw -= dx * k;
        player.pitch = Math.max(-1.45, Math.min(1.45, player.pitch - dy * k * (settings.invertY ? -1 : 1)));
        vm.look(dx * 0.6, dy * 0.6);
      },
      fire: (on) => {
        S.firing = on;
        if (on) S.pressFresh = true;
      },
      aim: (on) => (S.aiming = on),
      crouch: (on) => (S.touch.crouch = on),
      action: (name) => {
        if (S.view !== 'fp') return;
        if (name === 'switch') {
          if (arms.cycle(1, sim.now)) audio.sfx('switch');
        } else doAction(name);
      },
    },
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
      finishTally(false, false);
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
      renderer.forceContextLoss();
      renderer.domElement.remove();
      for (const el of [...labelPool, ...tagPool, ...pointFx.map((f) => f.el), ...flagFx.map((f) => f.el)]) el.remove();
    },
  };
}
