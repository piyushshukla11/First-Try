// Bot behaviour: patrol the whole building (walking the stairs or riding the lift between floors),
// spot enemies by sight or sound, fight from range while strafing, chase last-known positions,
// and use their powers (X-ray to hunt through walls, Cloak to engage or escape).
import { STOREY } from '../constants.js';
import { STAIR_PATH_UP, STAIR_PATH_DOWN, toWorld, toLocal } from '../layout/stairs.js';
import { stepBody } from './body.js';
import { active, ready, trigger } from './powers.js';
import { yawTo, angleDiff } from './actor.js';
import { WEAPONS } from './weapons.js';

const RUN = 3.6;
const STRAFE = 2.4;

export class BotBrain {
  constructor(actor, game) {
    this.a = actor;
    this.g = game;
    this.route = [];
    this.step = null;
    this.think = Math.random() * 0.2;
    this.target = null;
    this.targetVisible = false;
    this.lastSeen = null;
    this.lastSeenAt = -99;
    this.spottedAt = -99;
    this.strafeDir = 1;
    this.strafeSwap = 0;
    this.burst = 0;
    this.stuck = { t: 0, x: 0, z: 0 };
    this.idleSince = 0;
  }

  get level() {
    return this.g.world.floorOf(this.a.body.y);
  }

  reset() {
    this.route = [];
    this.step = null;
    this.target = null;
    this.targetVisible = false;
    this.lastSeen = null;
  }

  // ------------------------------------------------------------ routing
  planRoute(level, x, z) {
    const { world } = this.g;
    const steps = [];
    let L = this.level;
    if (L !== level) {
      const n = Math.abs(level - L);
      const useLift = n >= 2 ? Math.random() < 0.6 : Math.random() < 0.25;
      if (useLift) {
        steps.push({ kind: 'path', x: 0, z: 0.1 });
        steps.push({ kind: 'lift', to: level });
        steps.push({ kind: 'way', pts: [{ x: 0, z: -2.6 }] });
      } else {
        const st = world.stairs.reduce((best, s) => {
          const e = toWorld(s, 0.8, 1.4);
          const d = Math.hypot(e.x - this.a.x, e.z - this.a.z);
          return !best || d < best.d ? { s, d } : best;
        }, null).s;
        const dir = level > L ? 1 : -1;
        const seq = dir > 0 ? STAIR_PATH_UP : STAIR_PATH_DOWN;
        const entry = toWorld(st, seq[0][0], seq[0][1]);
        steps.push({ kind: 'path', x: entry.x, z: entry.z });
        for (let k = 0; k < n; k++) {
          steps.push({ kind: 'way', pts: seq.map(([u, v]) => toWorld(st, u, v)), stair: true });
          if (k < n - 1) steps.push({ kind: 'way', pts: [entry], stair: true });
        }
        steps.push({ kind: 'way', pts: [toWorld(st, -1.4, 1.4)] });
      }
    }
    steps.push({ kind: 'path', x, z, final: true });
    this.route = steps;
    this.step = null;
    L = level;
    return steps;
  }

  nextStep() {
    this.step = this.route.shift() || null;
    if (!this.step) return;
    if (this.step.kind === 'path') {
      const pts = this.g.nav.find(this.level, this.a.x, this.a.z, this.step.x, this.step.z);
      if (!pts) {
        this.route = [];
        this.step = null;
        return;
      }
      this.step.pts = pts.slice(1);
    }
    this.step.i = 0;
  }

  followStep(dt, speed) {
    const s = this.step;
    if (!s) return false;
    if (s.kind === 'lift') {
      if (!this.a.riding && !s.started) {
        s.started = true;
        this.g.startRide(this.a, s.to);
      } else if (!this.a.riding && s.started) this.nextStep();
      return true;
    }
    const p = s.pts[s.i];
    if (!p) {
      this.nextStep();
      return !!this.step;
    }
    const dx = p.x - this.a.x;
    const dz = p.z - this.a.z;
    const d = Math.hypot(dx, dz);
    const tol = s.stair ? 0.18 : 0.35;
    if (d < tol) {
      s.i++;
      if (s.i >= s.pts.length) this.nextStep();
      return true;
    }
    const v = Math.min(speed, d * 6);
    this.move((dx / d) * v, (dz / d) * v, dt);
    if (!this.targetVisible) this.turnTo(yawTo(dx, dz), dt, 7);
    return true;
  }

  move(vx, vz, dt) {
    stepBody(this.g.world, this.a.body, vx, vz, dt);
    this.a.moving = Math.hypot(vx, vz);
  }

  turnTo(yaw, dt, rate) {
    const d = angleDiff(yaw, this.a.yaw);
    const m = Math.min(Math.abs(d), rate * dt);
    this.a.yaw += Math.sign(d) * m;
  }

  // ------------------------------------------------------------ senses
  perceive(now) {
    const { a, g } = this;
    const xr = active(a, 'xray', now);
    let best = null;
    let bd = Infinity;
    let bestLos = false;
    for (const o of g.actors) {
      if (o === a || !o.alive || o.riding) continue;
      if (Math.abs(o.body.y - a.body.y) > 2.4) continue;
      const dx = o.x - a.x;
      const dz = o.z - a.z;
      const d = Math.hypot(dx, dz);
      if (d > (xr ? 32 : 40)) continue;
      if (g.isCloaked(o, now) && d > 2.5 && !xr) continue;
      const los = g.los(a, o);
      if (!xr) {
        if (!los) continue;
        const ang = Math.abs(angleDiff(yawTo(dx, dz), a.yaw));
        if (ang > 1.25 && d > 4 && now - a.lastDamageAt > 1) continue;
      }
      const score = d - (los ? 6 : 0);
      if (score < bd) {
        bd = score;
        best = o;
        bestLos = los;
      }
    }
    if (best) {
      if (!this.target || this.target !== best) this.spottedAt = now;
      this.target = best;
      this.targetVisible = bestLos;
      this.lastSeen = { x: best.x, z: best.z, level: g.world.floorOf(best.body.y) };
      this.lastSeenAt = now;
      if (this.a.powers.cloak && ready(a, 'cloak', now) && (a.health < 45 || Math.random() < 0.08)) trigger(a, 'cloak', now);
    } else {
      this.target = null;
      this.targetVisible = false;
      if (this.a.powers.xray && ready(a, 'xray', now) && now - this.lastSeenAt > 7 && Math.random() < 0.15) trigger(a, 'xray', now);
    }
  }

  hear(x, z, level, now) {
    if (this.targetVisible) return;
    if (level !== this.level) return;
    if (now - (this.heardAt || -99) < 2) return; // already heading for the noise
    this.heardAt = now;
    this.lastSeen = { x, z, level };
    this.lastSeenAt = now;
    this.route = [];
    this.step = null;
  }

  onDamaged(attacker, now) {
    if (!attacker || this.targetVisible) return;
    this.lastSeen = { x: attacker.x, z: attacker.z, level: this.g.world.floorOf(attacker.body.y) };
    this.lastSeenAt = now;
    this.a.yaw = yawTo(attacker.x - this.a.x, attacker.z - this.a.z);
    this.route = [];
    this.step = null;
    if (this.a.powers.cloak && ready(this.a, 'cloak', now) && Math.random() < 0.4) trigger(this.a, 'cloak', now);
  }

  // ------------------------------------------------------------ update
  update(dt, now) {
    const { a, g } = this;
    if (!a.alive || a.riding) return;
    this.think -= dt;
    if (this.think <= 0) {
      this.think = 0.14 + Math.random() * 0.1;
      if (!this.onStairs()) this.perceive(now);
    }
    a.moving = 0;

    if (this.target && this.targetVisible && this.target.alive) {
      this.fight(dt, now);
      this.checkStuck(dt, true);
      return;
    }
    if (!this.step && !this.route.length) {
      if (this.lastSeen && now - this.lastSeenAt < 7) {
        this.planRoute(this.lastSeen.level, this.lastSeen.x, this.lastSeen.z);
        this.lastSeen = null;
      } else if (this.target && active(a, 'xray', now)) {
        this.planRoute(g.world.floorOf(this.target.body.y), this.target.x, this.target.z);
      } else {
        this.wander();
      }
    }
    if (!this.step) this.nextStep();
    this.followStep(dt, RUN);
    this.checkStuck(dt, false);
  }

  onStairs() {
    return this.g.world.stairs.some((st) => {
      const { u, v } = toLocal(st, this.a.x, this.a.z);
      return u > 1.5 && u < 5.5 && v > -0.1 && v < 2.9;
    });
  }

  wander() {
    const { world } = this.g;
    let level = this.level;
    if (Math.random() < 0.3) {
      level = Math.max(0, Math.min(world.roof, level + (Math.random() < 0.5 ? -1 : 1) * (Math.random() < 0.7 ? 1 : 2)));
    }
    const p = world.randomFree(level);
    this.planRoute(level, p.x, p.z);
  }

  fight(dt, now) {
    const { a, g } = this;
    const t = this.target;
    const dx = t.x - a.x;
    const dz = t.z - a.z;
    const d = Math.hypot(dx, dz);
    const want = yawTo(dx, dz);
    this.turnTo(want, dt, 6);
    // move: keep a fighting distance and strafe
    this.strafeSwap -= dt;
    if (this.strafeSwap <= 0) {
      this.strafeDir = Math.random() < 0.5 ? -1 : 1;
      this.strafeSwap = 0.6 + Math.random() * 1.4;
    }
    const fx = dx / (d || 1);
    const fz = dz / (d || 1);
    // each weapon has its own preferred range: shotguns rush, snipers hang back
    const w = WEAPONS[a.char.weapon || 'rifle'];
    const [near, far] = w.pellets > 1 ? [2.5, 7] : w.scope ? [12, 30] : [5, 16];
    let along = 0;
    if (d > far) along = 1;
    else if (d < near) along = -0.8;
    const vx = fx * along * RUN * 0.8 + -fz * this.strafeDir * STRAFE;
    const vz = fz * along * RUN * 0.8 + fx * this.strafeDir * STRAFE;
    const bx = a.x;
    const bz = a.z;
    this.move(vx, vz, dt);
    if (Math.hypot(a.x - bx, a.z - bz) < 0.3 * STRAFE * dt) this.strafeDir *= -1;
    // shoot after a short reaction time, in bursts
    if (now - this.spottedAt < (w.scope ? 0.8 : 0.4)) return;
    if (Math.abs(angleDiff(want, a.yaw)) > (w.scope ? 0.06 : 0.15)) return;
    if (now < a.fireReadyAt) return;
    if (d > w.range) return;
    g.botShoot(a, t, d);
    this.burst++;
    if (this.burst >= (w.auto ? 4 : 1)) {
      this.burst = 0;
      a.fireReadyAt = now + Math.max(w.interval, 0.45) + Math.random() * 0.6;
    } else a.fireReadyAt = now + w.interval * 1.3;
    this.route = [];
    this.step = null;
  }

  checkStuck(dt, fighting) {
    const s = this.stuck;
    s.t += dt;
    if (s.t < 1.6) return;
    const moved = Math.hypot(this.a.x - s.x, this.a.z - s.z);
    s.t = 0;
    s.x = this.a.x;
    s.z = this.a.z;
    if (!fighting && this.step && this.step.kind !== 'lift' && moved < 0.3) {
      this.route = [];
      this.step = null;
      // a stair walk that stalled: put the bot back on the floor it is on
      const L = this.level;
      if (Math.abs(this.a.body.y - L * STOREY) > 0.05 && !this.onStairs()) {
        const p = this.g.world.nearestFree(L, this.a.x, this.a.z);
        Object.assign(this.a.body, { x: p.x, z: p.z, y: L * STOREY, vy: 0, grounded: true });
      }
    }
  }
}
