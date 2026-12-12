// Game rules without rendering: fighters, shooting, damage, lift rides, powers, respawns.
// The renderer (engine.js) drives the player from input; the headless test drives it directly.
import { STOREY, EYE } from './constants.js';
import { Actor, forward, yawTo } from './actors/actor.js';
import { BotBrain } from './actors/bot.js';
import { botCharacter, characterFor, DEFAULT_HERO, powersOf, heroById } from './actors/characters.js';
import { POWERS, active, trigger, cancel, grant, newPowerState, ULT_MAX, ULT_GAIN } from './actors/powers.js';
import { makeBody, stepBody } from './actors/body.js';
import { WEAPONS, GRENADES } from './actors/weapons.js';
import { newStats } from './awards.js';

const BOT_DAMAGE_SCALE = 0.45; // bots hit softer than players so fights stay fair
// ...except with the sniper, whose slow shots would otherwise make sniper bots harmless
const BOT_WEAPON_SCALE = { sniper: 0.75 };
export const SPAWN_PROTECTION = 1.5; // seconds of immunity after (re)spawning
export const CROUCH_DROP = 0.55; // how much lower eyes and head are when crouching
// Hunt: one Hunter against everyone. The Hunter has more health, everyone always knows where they
// are, and every few seconds their senses show them nearby prey. Prey can't hurt each other.
export const HUNT = { hp: 200, senseEvery: 9, senseFor: 3, senseRange: 38 };

export class GameSim {
  // localPlayer: false on the server, where every human is a remote actor.
  constructor(world, nav, { localPlayer = true } = {}) {
    // this match's own view of the (shared) map, with room for walls that abilities raise
    this.world = world.dynamic ? world : Object.assign(Object.create(world), { dynamic: [] });
    this.walls = this.world.dynamic; // Barrier / Bunker walls: { x0..z1, y0, y1, until, owner }
    this.decoys = []; // Decoy copies
    this.fields = []; // healing fields
    this.grenades = []; // grenades in flight
    this.nav = nav;
    this.now = 0;
    this.player = localPlayer ? new Actor(characterFor(DEFAULT_HERO, 'You'), true) : null;
    this.bots = [];
    this.remotes = []; // other humans (server: authoritative records, client: proxies)
    this.actors = this.player ? [this.player] : [];
    this.hitHandler = null; // online client: report hits to the server instead of applying damage
    this.events = [];
    this.battle = false;
    this.mode = 'ffa'; // 'ffa' | 'tdm' | 'dom'
    this.points = []; // Domination capture points
    this.flags = []; // Capture the flag: [red flag, blue flag]
    this.teamScore = [0, 0];
    this.hunter = null; // Hunt: the actor everyone is after
    this.senseAt = 0;
  }

  // can a hurt b? (free-for-all: anyone else; team deathmatch: the other team)
  hostile(a, b) {
    if (a?.isDecoy) a = a.owner;
    if (b?.isDecoy) return !!a && a !== b.owner && this.hostile(a, b.owner);
    if (!a || !b || a === b) return false;
    if (this.mode === 'hunt') return a === this.hunter || b === this.hunter;
    if (!this.teams || a.team == null || b.team == null) return true;
    return a.team !== b.team;
  }

  // full health: 100, or more for the Hunter
  maxHp(a) {
    return this.mode === 'hunt' && a === this.hunter ? HUNT.hp : 100;
  }

  // Hunt: hand the role to `a` (the Hunter's killer), or to a random fighter when there's nobody
  makeHunter(a = null) {
    const prev = this.hunter;
    if (!a || !this.actors.includes(a)) {
      const pool = this.actors.filter((o) => o !== prev);
      const alive = pool.filter((o) => o.alive);
      const from = alive.length ? alive : pool.length ? pool : this.actors;
      a = from[Math.floor(Math.random() * from.length)] || null;
    }
    this.hunter = a;
    if (!a) return;
    if (a.alive) a.health = HUNT.hp;
    a.ult = ULT_MAX; // a fresh Hunter starts with the ultimate ready
    this.senseAt = this.now + 2;
    this.events.push({ type: 'hunter', actor: a, prev });
  }

  get teams() {
    return this.mode === 'tdm' || this.mode === 'dom' || this.mode === 'ctf';
  }

  resetFlags() {
    this.flags = this.mode === 'ctf' && this.world.flagSpots ? this.world.flagSpots().map((p, i) => ({ team: i, home: { x: p.x, y: p.y, z: p.z }, x: p.x, y: p.y, z: p.z, state: 'home', carrier: null, droppedAt: 0 })) : [];
    for (const a of this.actors) a.flag = null;
  }

  // the team with fewer fighters (ties go to red)
  smallerTeam(except = null) {
    const n = [0, 0];
    for (const a of this.actors) if (a !== except && a.team != null) n[a.team]++;
    return n[1] < n[0] ? 1 : 0;
  }

  // ------------------------------------------------------------ setup
  setBattle(on, botCount = 6, { mode = 'ffa' } = {}) {
    this.battle = on;
    this.mode = mode;
    this.teamScore = [0, 0];
    this.bots = [];
    this.rebuild();
    const tdm = this.teams;
    this.points = mode === 'dom' && this.world.domPoints ? this.world.domPoints().map((p) => ({ ...p, owner: null, prog: 0, n: [0, 0] })) : [];
    this.domT = 0;
    this.resetFlags();
    this.hunter = null;
    if (this.player) this.player.team = tdm ? 0 : null;
    for (const r of this.remotes) r.team = tdm ? r.team ?? this.smallerTeam(r) : null;
    if (on) {
      for (let i = 0; i < botCount; i++) {
        const b = new Actor(botCharacter(i));
        b.brain = new BotBrain(b, this);
        b.team = tdm ? this.smallerTeam() : null;
        this.bots.push(b);
        this.rebuild();
        this.spawn(b);
      }
    }
    this.rebuild();
    for (const a of this.actors) {
      a.kills = 0;
      a.deaths = 0;
      a.health = 100;
      a.stats = newStats();
    }
    if (on && mode === 'hunt') this.makeHunter();
  }

  rebuild() {
    this.actors = [...(this.player ? [this.player] : []), ...this.remotes, ...this.bots];
  }

  addRemote(a) {
    this.remotes.push(a);
    this.rebuild();
  }

  removeRemote(a) {
    this.remotes = this.remotes.filter((r) => r !== a);
    this.rebuild();
  }

  // level: force a storey (explore mode); otherwise the map picks a spot for the fighter's team
  spawn(a, level) {
    const team = this.teams ? a.team : null;
    const pick = () => (level != null ? { level, ...this.world.randomFree(level) } : this.world.spawnPoint(team));
    let p = pick();
    for (let k = 0; k < 20; k++) {
      const clash = this.actors.some((o) => o !== a && o.alive && this.hostile(a, o) && Math.abs(o.body.y - p.level * STOREY) < 2 && Math.hypot(o.x - p.x, o.z - p.z) < 14);
      if (!clash) break;
      p = pick();
    }
    const L = p.level;
    Object.assign(a.body, { x: p.x, y: L * STOREY, z: p.z, vy: 0, grounded: true, phase: false, lvx: 0, lvz: 0 });
    a.yaw = yawTo(-p.x, -p.z) + (Math.random() - 0.5) * 1.2; // face into the building
    a.health = this.maxHp(a);
    a.alive = true;
    a.spawnedAt = this.now;
    a.riding = null;
    a.crouch = false;
    a.revealUntil = 0;
    a.fx = {};
    a.nades = 2;
    a.nadesThrown = 0;
    a.spotted = null;
    a.slam = null;
    Object.assign(a.body, { lvx: 0, lvz: 0 });
    if (a.nextHero) {
      this.setHero(a, a.nextHero);
      a.nextHero = null;
    }
    for (const id of Object.keys(a.powers)) a.powers[id].until = 0;
    a.brain?.reset();
  }

  // switch character (abilities and cooldowns start fresh; the ultimate charge is lost)
  setHero(a, heroId) {
    const h = heroById(heroId);
    a.char = characterFor(h.id, a.name);
    a.heroId = h.id;
    a.powers = newPowerState(powersOf(h));
    a.ult = 0;
  }

  // ------------------------------------------------------------ helpers for abilities
  // a revealed enemy: Pulse marks them for the user's team (or just the user, free-for-all)
  spottedFor(viewer, target, now = this.now) {
    if (this.mode === 'hunt' && target === this.hunter && viewer !== target) return true; // everyone knows where the Hunter is
    if (this.isCloaked(target, now)) return false; // invisible: a Pulse (or the Hunter's senses) can't mark you
    const s = target.spotted;
    return !!s && s.until > now && s.by === this.sideOf(viewer);
  }

  sideOf(a) {
    return this.teams && a.team != null ? `t${a.team}` : `a${a.id}`;
  }

  allies(a) {
    return this.actors.filter((b) => b.alive && !this.hostile(a, b));
  }

  // whether this copy of the game decides health (offline, or the server)
  get authority() {
    return !this.hitHandler;
  }

  // shove someone: bots and the local player are moved here; remote humans are told to move
  knock(t, vx, vz, vy) {
    if (t.remote) {
      this.events.push({ type: 'knock', target: t, vx, vz, vy });
      return;
    }
    if (t.proxy || t.riding) return;
    t.body.lvx = vx;
    t.body.lvz = vz;
    t.body.vy = vy;
    t.body.grounded = false;
  }

  heal(t, amount) {
    if (!this.authority || !t.alive) return;
    t.health = Math.min(this.maxHp(t), t.health + amount);
  }

  // ------------------------------------------------------------ queries
  isCloaked(a, now = this.now) {
    if (a.flag) return false; // a flag carrier can't hide
    if (this.mode === 'hunt' && a === this.hunter) return false; // nor can the Hunter
    return active(a, 'cloak', now) && now >= a.revealUntil;
  }

  eye(a) {
    return { x: a.x, y: a.body.y + (a.isPlayer ? EYE : 1.58) - (a.crouch ? CROUCH_DROP : 0), z: a.z };
  }

  los(a, b) {
    const e = this.eye(a);
    const tx = b.x;
    const ty = b.body.y + (b.crouch ? 0.8 : 1.2);
    const tz = b.z;
    const dx = tx - e.x;
    const dy = ty - e.y;
    const dz = tz - e.z;
    const d = Math.hypot(dx, dy, dz);
    if (d < 0.01) return true;
    return this.world.raycast(e.x, e.y, e.z, dx / d, dy / d, dz / d, d) >= d - 0.05;
  }

  // ------------------------------------------------------------ lift
  startRide(a, to) {
    const world = this.world;
    const toLevel = Math.max(0, Math.min(world.roof, to));
    const from = a.riding ? a.riding.to : world.floorOf(a.body.y);
    if (toLevel === from && !a.riding) return false;
    const fromY = a.riding ? a.body.y : a.body.y;
    const n = Math.abs(toLevel * STOREY - fromY) / STOREY;
    a.riding = { fromY, to: toLevel, toY: toLevel * STOREY, t0: this.now, dur: Math.min(2.6, Math.max(0.7, 0.45 + n * 0.55)) };
    a.body.x = Math.max(-0.9, Math.min(0.9, a.body.x));
    a.body.z = Math.max(-0.9, Math.min(0.9, a.body.z));
    return true;
  }

  updateRide(a) {
    const r = a.riding;
    if (!r) return;
    const t = Math.min(1, (this.now - r.t0) / r.dur);
    const s = t * t * (3 - 2 * t);
    a.body.y = r.fromY + (r.toY - r.fromY) * s;
    a.body.vy = 0;
    if (t >= 1) {
      a.body.y = r.toY;
      a.body.grounded = true;
      a.riding = null;
      if (a.isPlayer) this.events.push({ type: 'arrived', level: r.to });
    }
  }

  // ------------------------------------------------------------ shooting
  rayActor(ox, oy, oz, dx, dy, dz, o, maxT) {
    let best = null;
    // head sphere
    const hy = o.body.y + 1.58 - (o.crouch ? CROUCH_DROP : 0);
    const hr = 0.2;
    const lx = ox - o.x;
    const ly = oy - hy;
    const lz = oz - o.z;
    const b = lx * dx + ly * dy + lz * dz;
    const c = lx * lx + ly * ly + lz * lz - hr * hr;
    const disc = b * b - c;
    if (disc >= 0) {
      const t = -b - Math.sqrt(disc);
      if (t > 0 && t < maxT) best = { t, head: true };
    }
    // body cylinder
    const r = 0.32;
    const A = dx * dx + dz * dz;
    if (A > 1e-9) {
      const B = lx * dx + lz * dz;
      const C = lx * lx + lz * lz - r * r;
      const D = B * B - A * C;
      if (D >= 0) {
        const t = (-B - Math.sqrt(D)) / A;
        const y = oy + dy * t;
        if (t > 0 && t < (best ? best.t : maxT) && y > o.body.y && y < o.body.y + (o.crouch ? 0.95 : 1.42)) best = { t, head: false };
      }
    }
    return best;
  }

  fireRay(shooter, o, d, dmgBody, dmgHead, weapon = 'rifle', quiet = false) {
    const maxT = WEAPONS[weapon]?.range ?? 90;
    const wh = this.world.raycastHit(o.x, o.y, o.z, d.x, d.y, d.z, maxT);
    let tHit = wh.t;
    let hit = null;
    let head = false;
    for (const a of [...this.actors, ...this.decoys]) {
      if (a === shooter || !a.alive || !this.hostile(shooter, a)) continue; // shots pass teammates
      const r = this.rayActor(o.x, o.y, o.z, d.x, d.y, d.z, a, tHit);
      if (r && r.t < tHit) {
        tHit = r.t;
        hit = a;
        head = r.head;
      }
    }
    if (hit?.isDecoy) {
      // a decoy pops when shot
      hit.until = this.now;
      this.events.push({ type: 'fx', kind: 'decoy-pop', at: { x: hit.x, y: hit.body.y + 1, z: hit.z } });
    }
    const end = { x: o.x + d.x * tHit, y: o.y + d.y * tHit, z: o.z + d.z * tHit };
    const surface = !hit && tHit < maxT ? { x: wh.nx, y: wh.ny, z: wh.nz } : null;
    this.events.push({ type: 'shot', shooter, from: o, to: end, hit: !!hit, weapon, quiet, normal: surface });
    if (active(shooter, 'cloak', this.now) && !active(shooter, 'vanish', this.now)) {
      cancel(shooter, 'cloak', this.now);
      shooter.revealUntil = this.now + 0.8;
    }
    // gunfire is loud
    const L = this.world.floorOf(shooter.body.y);
    for (const b of this.bots) if (b !== shooter && b.alive && Math.hypot(b.x - shooter.x, b.z - shooter.z) < 24) b.brain.hear(shooter.x, shooter.z, L, this.now);
    if (hit && !hit.isDecoy) {
      if (this.hitHandler) this.hitHandler(hit, shooter, head ? dmgHead : dmgBody, head, weapon);
      else this.damage(hit, shooter, head ? dmgHead : dmgBody, head, weapon);
    }
    return { hit, head, end };
  }

  botShoot(a, t, dist) {
    const e = this.eye(a);
    const ty = t.body.y + (t.crouch ? 0.75 : 1.15);
    let dx = t.x - e.x;
    let dy = ty - e.y;
    let dz = t.z - e.z;
    const d = Math.hypot(dx, dy, dz);
    dx /= d;
    dy /= d;
    dz /= d;
    const moving = t.isPlayer ? t.moving : t.moving;
    const err = 0.03 + dist * 0.0012 + (moving > 4 ? 0.04 : moving > 0.5 ? 0.02 : 0) + (this.isCloaked(t) ? 0.08 : 0);
    const wid = a.char.weapon || 'rifle';
    const w = WEAPONS[wid];
    const g = (k) => (Math.random() + Math.random() + Math.random() - 1.5) * k * 1.4;
    const aim = norm({ x: dx + g(err), y: dy + g(err) * 0.5, z: dz + g(err) });
    const body = w.body * (BOT_WEAPON_SCALE[wid] ?? BOT_DAMAGE_SCALE);
    for (let p = 0; p < w.pellets; p++) {
      const s = w.pellets > 1 ? w.spread : 0;
      const dir = norm({ x: aim.x + g(s), y: aim.y + g(s) * 0.6, z: aim.z + g(s) });
      this.fireRay(a, { x: e.x, y: e.y - 0.15, z: e.z }, dir, body, body * 2, wid, p > 0);
    }
  }

  damage(target, attacker, amount, head = false, weapon = null) {
    if (!target.alive) return;
    if (attacker && attacker !== target && !this.hostile(attacker, target)) return; // no friendly fire
    if (this.now - (target.spawnedAt ?? -99) < SPAWN_PROTECTION) return;
    if (active(target, 'fortify', this.now)) amount *= 0.6;
    amount = Math.min(amount, target.health);
    if (attacker && attacker !== target) {
      attacker.ult = Math.min(ULT_MAX, (attacker.ult ?? 0) + amount * ULT_GAIN.damage);
      (attacker.stats ??= newStats()).dmg += amount;
    }
    target.health -= amount;
    target.lastDamageAt = this.now;
    this.events.push({ type: 'damage', target, attacker, amount, head });
    target.brain?.onDamaged(attacker, this.now);
    if (target.health <= 0) {
      target.health = 0;
      target.alive = false;
      target.riding = null;
      target.deaths++;
      (target.stats ??= newStats()).streak = 0;
      if (attacker && attacker !== target) {
        const st = (attacker.stats ??= newStats());
        st.streak++;
        st.best = Math.max(st.best, st.streak);
        if (head) st.head++;
        if (this.mode === 'hunt' && target === this.hunter) st.hunters++;
        attacker.kills++;
        attacker.ult = Math.min(ULT_MAX, (attacker.ult ?? 0) + ULT_GAIN.kill);
        if (this.mode === 'tdm' && attacker.team != null) this.teamScore[attacker.team]++;
      }
      target.respawnAt = this.now + (target.isPlayer ? 3.5 : 4.5);
      this.events.push({ type: 'kill', target, attacker, head, weapon });
      if (this.mode === 'hunt' && target === this.hunter && this.authority) this.makeHunter(attacker && attacker !== target ? attacker : null);
    }
  }

  // ------------------------------------------------------------ abilities
  // Use one of a's abilities. opts.replica: re-play someone else's ability from the network at
  // opts.at (no timers, no damage: the server decides that). opts.force: skip the cooldown check
  // (the server trusts the owner's clock), but an ultimate still needs a full charge.
  useAbility(a, id, opts = {}) {
    const def = POWERS[id];
    if (!def && id !== 'slam') return false;
    const now = this.now;
    const at = opts.at || { x: a.x, y: a.body.y, z: a.z, yaw: a.yaw };
    if (!opts.replica && id !== 'slam') {
      if (!a.powers[id]) return false;
      if (opts.force && !def.ult) a.powers[id].readyAt = Math.min(a.powers[id].readyAt, now);
      if (!trigger(a, id, now)) return false;
    }
    const ok = this.#effect(a, id, at, opts.replica);
    if (ok === false) {
      if (a.powers[id]) a.powers[id].readyAt = now; // nothing happened: no cooldown
      return false;
    }
    this.events.push({ type: 'ability', actor: a, id, at: { x: at.x, y: at.y, z: at.z, yaw: at.yaw }, replica: !!opts.replica });
    return true;
  }

  // the effect itself (runs everywhere; damage and healing only where this copy has authority)
  #effect(a, id, at, replica) {
    const now = this.now;
    const local = !a.proxy && !a.remote; // this copy moves the actor
    const f = forward(at.yaw);
    const within = (t, r) => Math.hypot(t.x - at.x, t.z - at.z) < r && Math.abs(t.body.y - at.y) < 3;
    switch (id) {
      case 'blink': {
        if (!local) return true;
        const L = this.world.floorOf(a.body.y);
        for (let d = POWERS.blink.range; d >= 1; d -= 0.25) {
          const x = a.x + f.x * d;
          const z = a.z + f.z * d;
          if (this.world.isFree(L, x, z)) {
            this.events.push({ type: 'blink', actor: a, from: { x: a.x, z: a.z }, to: { x, z } });
            a.body.x = x;
            a.body.z = z;
            a.body.y = this.world.ground(x, z, a.body.y + 0.2);
            return true;
          }
        }
        return false;
      }
      case 'pulse':
        for (const t of this.actors) {
          if (t.alive && this.hostile(a, t) && Math.hypot(t.x - at.x, t.z - at.z, t.body.y - at.y) < POWERS.pulse.range) t.spotted = { until: now + POWERS.pulse.reveal, by: this.sideOf(a) };
        }
        return true;
      case 'overwatch':
        for (const b of this.allies(a)) grant(b, 'xray', now + POWERS.overwatch.effect);
        return true;
      case 'veil':
        grant(a, 'phase', now + POWERS.veil.effect);
        grant(a, 'cloak', now + POWERS.veil.effect);
        return true;
      case 'vanish':
        grant(a, 'cloak', now + POWERS.vanish.effect);
        grant(a, 'vanish', now + POWERS.vanish.effect);
        a.revealUntil = 0;
        return true;
      case 'decoy': {
        const d = new Decoy(a, at, now + POWERS.decoy.life);
        this.decoys.push(d);
        return true;
      }
      case 'barrier': {
        // snapped to the nearest axis so it is an exact box for collisions and bullets
        const alongX = Math.abs(f.z) >= Math.abs(f.x);
        const cx = at.x + (alongX ? 0 : Math.sign(f.x) * 2.2);
        const cz = at.z + (alongX ? Math.sign(f.z) * 2.2 : 0);
        this.#wall(a, cx, cz, alongX, 3.2, at.y, now + POWERS.barrier.life);
        return true;
      }
      case 'bunker':
        for (const [dx, dz, ax] of [[0, -2.1, true], [0, 2.1, true], [-2.1, 0, false], [2.1, 0, false]]) this.#wall(a, at.x + dx, at.z + dz, ax, 3.4, at.y, now + POWERS.bunker.life);
        return true;
      case 'leap':
        if (!local) return true;
        if (!a.body.grounded || a.riding) return false;
        Object.assign(a.body, { vy: 15, grounded: false, lvx: f.x * 7.5, lvz: f.z * 7.5 });
        return true;
      case 'shockwave':
        for (const t of this.actors) {
          if (!t.alive || !this.hostile(a, t) || !within(t, POWERS.shockwave.range)) continue;
          const dx = t.x - at.x;
          const dz = t.z - at.z;
          const d = Math.hypot(dx, dz) || 1;
          if ((dx * f.x + dz * f.z) / d < 0.25 || !this.los(a, t)) continue; // a cone in front, not through walls
          if (!replica && this.authority) this.damage(t, a, POWERS.shockwave.damage, false, 'shockwave');
          if (!replica) this.knock(t, (dx / d) * 11, (dz / d) * 11, 6);
        }
        return true;
      case 'skyfall':
        if (!local) return true;
        if (a.riding) return false;
        Object.assign(a.body, { vy: 16.5, grounded: false, lvx: f.x * 5, lvz: f.z * 5 });
        a.slam = 'up';
        return true;
      case 'slam': {
        // Skyfall landing: damage falls off with distance, and everyone nearby is thrown back
        const R = POWERS.skyfall.radius;
        for (const t of this.actors) {
          if (!t.alive || !this.hostile(a, t) || !within(t, R)) continue;
          const dx = t.x - at.x;
          const dz = t.z - at.z;
          const d = Math.hypot(dx, dz) || 1;
          if (!replica && this.authority) this.damage(t, a, POWERS.skyfall.damage * (1 - (d / R) * 0.6), false, 'skyfall');
          if (!replica) this.knock(t, (dx / d) * 9, (dz / d) * 9, 7);
        }
        return true;
      }
      case 'mend':
        this.fields.push({ kind: 'heal', owner: a, x: at.x, y: at.y, z: at.z, r: POWERS.mend.radius, until: now + POWERS.mend.life });
        return true;
      case 'haste':
        for (const b of this.allies(a)) if (within(b, POWERS.haste.radius)) grant(b, 'haste', now + POWERS.haste.effect);
        return true;
      case 'lifeline':
        for (const b of this.allies(a)) {
          this.heal(b, 100);
          grant(b, 'fortify', now + POWERS.lifeline.effect);
        }
        return true;
      default:
        return true; // timed abilities (X-Ray, Phase, Cloak, Fortify) work through their timers
    }
  }

  // ------------------------------------------------------------ grenades
  // Throw from `at` with velocity `vel`. opts.replica: someone else's grenade replayed from the
  // network (it bounces and goes off here too, but only the server's copy does damage).
  throwGrenade(a, kind, at, vel, opts = {}) {
    if (!GRENADES[kind]) return null;
    const g = { id: (this.nadeId = (this.nadeId || 0) + 1), owner: a, kind, x: at.x, y: at.y, z: at.z, vx: vel.x, vy: vel.y, vz: vel.z, t: 0, replica: !!opts.replica };
    this.grenades.push(g);
    this.events.push({ type: 'grenade', actor: a, kind, at: { x: at.x, y: at.y, z: at.z }, vel: { ...vel }, replica: g.replica });
    return g;
  }

  #updateGrenades(dt) {
    const steps = 3;
    const h = dt / steps;
    for (const g of this.grenades) {
      for (let k = 0; k < steps && !g.done; k++) {
        g.vy -= 18 * h;
        const sp = Math.hypot(g.vx, g.vy, g.vz);
        if (sp > 1e-3) {
          const dx = g.vx / sp;
          const dy = g.vy / sp;
          const dz = g.vz / sp;
          const step = sp * h;
          const hit = this.world.raycastHit(g.x, g.y, g.z, dx, dy, dz, step + 0.06);
          if (hit.t < step + 0.06) {
            // bounce off the surface, losing most of the speed
            const t = Math.max(0, hit.t - 0.06);
            g.x += dx * t;
            g.y += dy * t;
            g.z += dz * t;
            const vn = g.vx * hit.nx + g.vy * hit.ny + g.vz * hit.nz;
            g.vx = (g.vx - 2 * vn * hit.nx) * 0.42;
            g.vy = (g.vy - 2 * vn * hit.ny) * 0.38;
            g.vz = (g.vz - 2 * vn * hit.nz) * 0.42;
            if (hit.ny > 0.7 && Math.abs(g.vy) < 1.2) g.vy = 0;
            if (!g.bounced || Math.abs(vn) > 2) this.events.push({ type: 'bounce', at: { x: g.x, y: g.y, z: g.z } });
            g.bounced = true;
          } else {
            g.x += g.vx * h;
            g.y += g.vy * h;
            g.z += g.vz * h;
          }
        }
        g.t += h;
        if (g.t >= GRENADES[g.kind].fuse) this.#explode(g);
      }
    }
    this.grenades = this.grenades.filter((g) => !g.done);
  }

  #explode(g) {
    g.done = true;
    const def = GRENADES[g.kind];
    const at = { x: g.x, y: g.y + 0.25, z: g.z };
    this.events.push({ type: 'boom', kind: g.kind, at, owner: g.owner });
    const sees = (t, ty) => {
      const dx = t.x - at.x;
      const dy = ty - at.y;
      const dz = t.z - at.z;
      const d = Math.hypot(dx, dy, dz) || 0.01;
      return this.world.raycast(at.x, at.y, at.z, dx / d, dy / d, dz / d, d) >= d - 0.1;
    };
    for (const t of this.actors) {
      if (!t.alive) continue;
      const self = t === g.owner;
      if (!self && !this.hostile(g.owner, t)) continue; // no friendly fire
      const d = Math.hypot(t.x - at.x, t.body.y + 1 - at.y, t.z - at.z);
      if (d > def.radius) continue;
      if (g.kind === 'frag') {
        if (g.replica || !this.authority || !sees(t, t.body.y + 1)) continue;
        const dmg = Math.max(12, def.damage * (1 - d / def.radius)) * (self ? 0.5 : 1);
        this.damage(t, g.owner, dmg, false, 'frag');
        if (!t.remote && !t.proxy && t.alive) this.knock(t, ((t.x - at.x) / (d || 1)) * 5, ((t.z - at.z) / (d || 1)) * 5, 3);
      } else if (g.kind === 'flash') {
        // only blinds people looking toward it (the view is local: the client handles its own player)
        if (t.proxy || t.remote) continue;
        const e = this.eye(t);
        if (!sees(t, e.y)) continue;
        const f = forward(t.yaw);
        const ex = at.x - e.x;
        const ez = at.z - e.z;
        const el = Math.hypot(ex, ez) || 1;
        const dot = (f.x * ex + f.z * ez) / el;
        const k = (dot > 0.35 ? 1 : dot > -0.2 ? 0.45 : 0.12) * (1 - (d / def.radius) * 0.5);
        if (k > 0.05) grant(t, 'blind', this.now + def.blind * k);
      }
    }
  }

  #wall(owner, cx, cz, alongX, len, y, until) {
    const h = len / 2;
    const t = 0.15;
    this.walls.push({ x0: alongX ? cx - h : cx - t, x1: alongX ? cx + h : cx + t, z0: alongX ? cz - t : cz - h, z1: alongX ? cz + t : cz + h, y0: y, y1: y + 2.4, kind: 'wall', barrier: true, until, owner, id: (this.wallId = (this.wallId || 0) + 1) });
  }

  // backwards-compatible name
  usePower(a, id) {
    return this.useAbility(a, id);
  }

  // ------------------------------------------------------------ tick
  update(dt) {
    this.now += dt;
    const now = this.now;
    this.#updateAbilities(dt, now);
    this.#updateGrenades(dt);
    if (this.mode === 'dom' && this.authority && (this.battle || this.remotes.length)) this.#updatePoints(dt);
    if (this.mode === 'ctf' && this.authority && (this.battle || this.remotes.length)) this.#updateFlags();
    if (this.mode === 'hunt' && (this.battle || this.remotes.length)) this.#updateHunt(now);
    for (const a of this.actors) {
      if (a.proxy) continue; // drawn from network snapshots
      if (!a.alive) {
        if (this.battle && now >= a.respawnAt && !a.isPlayer) this.spawn(a);
        else if (a.remote && now >= a.respawnAt) {
          this.spawn(a);
          this.events.push({ type: 'respawn', actor: a });
        }
        continue;
      }
      if (a.remote) {
        // the owner's client moves it; the server only heals it
        if (now - a.lastDamageAt > 5 && a.health < this.maxHp(a)) a.health = Math.min(this.maxHp(a), a.health + 14 * dt);
        continue;
      }
      if (a.riding) this.updateRide(a);
      // phase ends inside a wall: step out to the nearest free spot
      const ph = active(a, 'phase', now);
      if (a.body.phase && !ph) {
        const L = this.world.floorOf(a.body.y);
        if (!this.world.isFree(L, a.x, a.z)) {
          const p = this.world.nearestFree(L, a.x, a.z);
          a.body.x = p.x;
          a.body.z = p.z;
        }
      }
      a.body.phase = ph;
      if (this.hitHandler && a === this.player) continue; // online: the server owns your health
      if (now - a.lastDamageAt > 5 && a.health < this.maxHp(a)) a.health = Math.min(this.maxHp(a), a.health + 14 * dt);
    }
    const movable = (a) => !a.riding && !a.proxy && !a.remote;
    if (this.battle || this.remotes.length) {
      for (const b of this.bots) b.brain.update(dt, now);
      // fighters do not overlap
      for (let i = 0; i < this.actors.length; i++) {
        for (let j = i + 1; j < this.actors.length; j++) {
          const a = this.actors[i];
          const b = this.actors[j];
          if (!a.alive || !b.alive || Math.abs(a.body.y - b.body.y) > 1.5) continue;
          // two bots meeting on a narrow stair slip past each other (pushing would deadlock them)
          if (a.brain && b.brain && (a.brain.onStairs() || b.brain.onStairs())) continue;
          const dx = b.x - a.x;
          const dz = b.z - a.z;
          const d = Math.hypot(dx, dz);
          if (d > 0.01 && d < 0.55) {
            const push = (0.55 - d) / 2;
            if (movable(a)) {
              a.body.x -= (dx / d) * push;
              a.body.z -= (dz / d) * push;
              this.world.collide(a.body, undefined, a.body.phase);
            }
            if (movable(b)) {
              b.body.x += (dx / d) * push;
              b.body.z += (dz / d) * push;
              this.world.collide(b.body, undefined, b.body.phase);
            }
          }
        }
      }
    }
  }

  // Hunt: keep someone in the role (the Hunter may leave), and the Hunter's senses: every few
  // seconds, prey nearby show up for them through walls. Every copy of the game runs the senses
  // (they only decide what is drawn and what bots know); only the authority picks Hunters.
  #updateHunt(now) {
    if (this.authority && this.actors.length > 1 && (!this.hunter || !this.actors.includes(this.hunter))) this.makeHunter();
    const h = this.hunter;
    if (!h || !h.alive || now < this.senseAt) return;
    this.senseAt = now + HUNT.senseEvery;
    const by = this.sideOf(h);
    for (const t of this.actors) {
      if (t !== h && t.alive && Math.hypot(t.x - h.x, t.z - h.z, t.body.y - h.body.y) < HUNT.senseRange) t.spotted = { until: now + HUNT.senseFor, by };
    }
    this.events.push({ type: 'sense', actor: h });
  }

  // Domination: standing in a circle captures it (faster with more teammates, frozen while contested);
  // every point held scores 1 every 2 s
  #updatePoints(dt) {
    for (const p of this.points) {
      const n = [0, 0];
      for (const a of this.actors) if (a.alive && a.team != null && Math.hypot(a.x - p.x, a.z - p.z) < p.r && Math.abs(a.body.y - p.y) < 2) n[a.team]++;
      p.n = n;
      if ((n[0] && n[1]) || (!n[0] && !n[1])) continue;
      const t = n[0] ? 0 : 1;
      const dir = t === 0 ? -1 : 1; // red pulls toward -100, blue toward +100
      const rate = (100 / 7) * Math.min(2, 1 + (n[t] - 1) * 0.5);
      const before = p.prog;
      p.prog = Math.max(-100, Math.min(100, p.prog + dir * rate * dt));
      if (p.owner != null && p.owner !== t && Math.sign(p.prog) !== Math.sign(before) && before !== 0) {
        this.events.push({ type: 'point', point: p, team: null, from: p.owner });
        p.owner = null;
      }
      if (p.owner !== t && Math.abs(p.prog) >= 100) {
        p.owner = t;
        this.events.push({ type: 'point', point: p, team: t });
      }
    }
    this.domT += dt;
    while (this.domT >= 2) {
      this.domT -= 2;
      for (const p of this.points) if (p.owner != null) this.teamScore[p.owner]++;
    }
  }

  // Capture the flag: take the enemy flag by touching it, bring it to your own flag (which must be at
  // home) to score. A carrier who dies drops it; touching your own dropped flag sends it home, and a
  // flag left on the ground goes home by itself after 25 s.
  #updateFlags() {
    const now = this.now;
    const near = (a, f) => Math.hypot(a.x - f.x, a.z - f.z) < 1.5 && Math.abs(a.body.y - f.y) < 2;
    for (const f of this.flags) {
      if (f.state === 'carried') {
        const c = f.carrier;
        if (!c || !c.alive || !this.actors.includes(c)) {
          f.state = 'dropped';
          f.droppedAt = now;
          if (c) {
            f.x = c.x;
            f.z = c.z;
            f.y = this.world.ground(c.x, c.z, c.body.y + 0.3);
            c.flag = null;
          }
          f.carrier = null;
          this.events.push({ type: 'flag', what: 'dropped', flag: f, actor: c });
        } else {
          f.x = c.x;
          f.y = c.body.y;
          f.z = c.z;
        }
      } else if (f.state === 'dropped' && now - f.droppedAt > 25) {
        this.#flagHome(f);
        this.events.push({ type: 'flag', what: 'returned', flag: f, actor: null });
      }
    }
    for (const a of this.actors) {
      if (!a.alive || a.team == null || a.riding) continue;
      for (const f of this.flags) {
        if (f.state === 'carried' || !near(a, f)) continue;
        if (f.team !== a.team) {
          f.state = 'carried';
          f.carrier = a;
          a.flag = f;
          this.events.push({ type: 'flag', what: 'taken', flag: f, actor: a });
        } else if (f.state === 'dropped') {
          this.#flagHome(f);
          this.events.push({ type: 'flag', what: 'returned', flag: f, actor: a });
        } else if (f.state === 'home' && a.flag) {
          const enemy = a.flag;
          this.#flagHome(enemy);
          this.teamScore[a.team]++;
          a.captures = (a.captures || 0) + 1;
          a.ult = Math.min(ULT_MAX, (a.ult ?? 0) + 30);
          this.events.push({ type: 'flag', what: 'captured', flag: enemy, actor: a });
          (a.stats ??= newStats()).flags++;
        }
      }
    }
  }

  #flagHome(f) {
    if (f.carrier) f.carrier.flag = null;
    Object.assign(f, { state: 'home', carrier: null, x: f.home.x, y: f.home.y, z: f.home.z });
  }

  #updateAbilities(dt, now) {
    // expire walls, decoys and fields; walk the decoys; heal inside fields
    for (let i = this.walls.length - 1; i >= 0; i--) if (this.walls[i].until <= now) this.walls.splice(i, 1);
    for (const d of this.decoys) if (d.until <= now) d.alive = false;
    this.decoys = this.decoys.filter((d) => d.alive);
    for (const d of this.decoys) d.step(this.world, dt);
    this.fields = this.fields.filter((f) => f.until > now);
    for (const f of this.fields) {
      for (const b of this.allies(f.owner)) if (Math.hypot(b.x - f.x, b.z - f.z) < f.r && Math.abs(b.body.y - f.y) < 2) this.heal(b, POWERS.mend.heal * dt);
    }
    for (const a of this.actors) {
      if (!a.alive || a.proxy) continue;
      if (this.authority || a !== this.player) a.ult = Math.min(ULT_MAX, (a.ult ?? 0) + ULT_GAIN.second * dt);
      // Skyfall: the slam happens where you land
      if (a.slam === 'up' && !a.body.grounded) a.slam = 'air';
      else if (a.slam === 'air' && a.body.grounded) {
        a.slam = null;
        this.useAbility(a, 'slam');
      }
    }
  }

  drainEvents() {
    const e = this.events;
    this.events = [];
    return e;
  }
}

export function norm(v) {
  const l = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}

export { yawTo };

// A running copy of a fighter (Magpie's Decoy). Bots see and shoot it; it pops when hit.
export class Decoy {
  constructor(owner, at, until) {
    this.isDecoy = true;
    this.owner = owner;
    this.char = owner.char;
    this.name = owner.name;
    this.team = owner.team;
    this.id = `decoy-${owner.id}-${Math.round(at.x * 10)}-${Math.round(at.z * 10)}`;
    this.body = makeBody(at.x, at.y, at.z);
    this.yaw = at.yaw;
    this.pitch = 0;
    this.until = until;
    this.alive = true;
    this.health = 100;
    this.moving = 4.2;
    this.powers = {};
    this.fx = {};
    this.weapon = owner.weapon || owner.char.weapon;
  }
  get x() {
    return this.body.x;
  }
  get z() {
    return this.body.z;
  }
  step(world, dt) {
    const f = forward(this.yaw);
    const bx = this.body.x;
    const bz = this.body.z;
    stepBody(world, this.body, f.x * 4.2, f.z * 4.2, dt);
    // blocked: turn a little and keep running
    if (Math.hypot(this.body.x - bx, this.body.z - bz) < 4.2 * dt * 0.3) this.yaw += 0.9;
  }
}
