// Game rules without rendering: fighters, shooting, damage, lift rides, powers, respawns.
// The renderer (engine.js) drives the player from input; the headless test drives it directly.
import { STOREY, EYE } from './constants.js';
import { Actor, forward, yawTo } from './actors/actor.js';
import { BotBrain } from './actors/bot.js';
import { BOT_CHARACTERS, PLAYER_CHARACTER } from './actors/characters.js';
import { POWERS, active, trigger, cancel } from './actors/powers.js';
import { WEAPONS } from './actors/weapons.js';

const BOT_DAMAGE_SCALE = 0.45; // bots hit softer than players so fights stay fair
export const SPAWN_PROTECTION = 1.5; // seconds of immunity after (re)spawning
export const CROUCH_DROP = 0.55; // how much lower eyes and head are when crouching

export class GameSim {
  // localPlayer: false on the server, where every human is a remote actor.
  constructor(world, nav, { localPlayer = true } = {}) {
    this.world = world;
    this.nav = nav;
    this.now = 0;
    this.player = localPlayer ? new Actor(PLAYER_CHARACTER, true) : null;
    this.bots = [];
    this.remotes = []; // other humans (server: authoritative records, client: proxies)
    this.actors = this.player ? [this.player] : [];
    this.hitHandler = null; // online client: report hits to the server instead of applying damage
    this.events = [];
    this.battle = false;
    this.mode = 'ffa'; // 'ffa' | 'tdm'
    this.teamScore = [0, 0];
  }

  // can a hurt b? (free-for-all: anyone else; team deathmatch: the other team)
  hostile(a, b) {
    if (!a || !b || a === b) return false;
    if (this.mode !== 'tdm' || a.team == null || b.team == null) return true;
    return a.team !== b.team;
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
    const tdm = mode === 'tdm';
    if (this.player) this.player.team = tdm ? 0 : null;
    for (const r of this.remotes) r.team = tdm ? r.team ?? this.smallerTeam(r) : null;
    if (on) {
      for (let i = 0; i < botCount; i++) {
        const b = new Actor(BOT_CHARACTERS[i % BOT_CHARACTERS.length]);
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
    }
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
    const team = this.mode === 'tdm' ? a.team : null;
    const pick = () => (level != null ? { level, ...this.world.randomFree(level) } : this.world.spawnPoint(team));
    let p = pick();
    for (let k = 0; k < 20; k++) {
      const clash = this.actors.some((o) => o !== a && o.alive && this.hostile(a, o) && Math.abs(o.body.y - p.level * STOREY) < 2 && Math.hypot(o.x - p.x, o.z - p.z) < 14);
      if (!clash) break;
      p = pick();
    }
    const L = p.level;
    Object.assign(a.body, { x: p.x, y: L * STOREY, z: p.z, vy: 0, grounded: true, phase: false });
    a.yaw = yawTo(-p.x, -p.z) + (Math.random() - 0.5) * 1.2; // face into the building
    a.health = 100;
    a.alive = true;
    a.spawnedAt = this.now;
    a.riding = null;
    a.crouch = false;
    a.revealUntil = 0;
    for (const id of Object.keys(a.powers)) a.powers[id].until = 0;
    a.brain?.reset();
  }

  // ------------------------------------------------------------ queries
  isCloaked(a, now = this.now) {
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
    for (const a of this.actors) {
      if (a === shooter || !a.alive || !this.hostile(shooter, a)) continue; // shots pass teammates
      const r = this.rayActor(o.x, o.y, o.z, d.x, d.y, d.z, a, tHit);
      if (r && r.t < tHit) {
        tHit = r.t;
        hit = a;
        head = r.head;
      }
    }
    const end = { x: o.x + d.x * tHit, y: o.y + d.y * tHit, z: o.z + d.z * tHit };
    const surface = !hit && tHit < maxT ? { x: wh.nx, y: wh.ny, z: wh.nz } : null;
    this.events.push({ type: 'shot', shooter, from: o, to: end, hit: !!hit, weapon, quiet, normal: surface });
    if (shooter.powers.cloak) {
      cancel(shooter, 'cloak', this.now);
      shooter.revealUntil = this.now + 0.8;
    }
    // gunfire is loud
    const L = this.world.floorOf(shooter.body.y);
    for (const b of this.bots) if (b !== shooter && b.alive && Math.hypot(b.x - shooter.x, b.z - shooter.z) < 24) b.brain.hear(shooter.x, shooter.z, L, this.now);
    if (hit) {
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
    const body = w.body * BOT_DAMAGE_SCALE;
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
    target.health -= amount;
    target.lastDamageAt = this.now;
    this.events.push({ type: 'damage', target, attacker, amount, head });
    target.brain?.onDamaged(attacker, this.now);
    if (target.health <= 0) {
      target.health = 0;
      target.alive = false;
      target.riding = null;
      target.deaths++;
      if (attacker && attacker !== target) {
        attacker.kills++;
        if (this.mode === 'tdm' && attacker.team != null) this.teamScore[attacker.team]++;
      }
      target.respawnAt = this.now + (target.isPlayer ? 3.5 : 4.5);
      this.events.push({ type: 'kill', target, attacker, head, weapon });
    }
  }

  // ------------------------------------------------------------ powers
  usePower(a, id) {
    return trigger(a, id, this.now, {
      blink: (actor) => {
        const f = forward(actor.yaw);
        const L = this.world.floorOf(actor.body.y);
        const range = POWERS.blink.range;
        for (let d = range; d >= 1; d -= 0.25) {
          const x = actor.x + f.x * d;
          const z = actor.z + f.z * d;
          if (this.world.isFree(L, x, z)) {
            this.events.push({ type: 'blink', actor, from: { x: actor.x, z: actor.z }, to: { x, z } });
            actor.body.x = x;
            actor.body.z = z;
            actor.body.y = this.world.ground(x, z, actor.body.y + 0.2);
            return true;
          }
        }
        return false;
      },
    });
  }

  // ------------------------------------------------------------ tick
  update(dt) {
    this.now += dt;
    const now = this.now;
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
        if (now - a.lastDamageAt > 5 && a.health < 100) a.health = Math.min(100, a.health + 14 * dt);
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
      if (now - a.lastDamageAt > 5 && a.health < 100) a.health = Math.min(100, a.health + 14 * dt);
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
