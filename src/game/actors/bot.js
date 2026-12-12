// Bot behaviour: patrol the whole building (walking the stairs or riding the lift between floors),
// spot enemies by sight or sound, fight from range while strafing, chase last-known positions,
// and use their powers (X-ray to hunt through walls, Cloak to engage or escape).
import { STOREY } from '../constants.js';
import { STAIR_PATH_UP, STAIR_PATH_DOWN, toWorld, toLocal } from '../layout/stairs.js';
import { stepBody } from './body.js';
import { active, ready } from './powers.js';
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
  // Steps to reach (x, z) on storey `level`: walk to a stair (or the lift), climb or descend storey by
  // storey, then walk to the spot. Storeys can be split into separate regions (city rooftops), so the
  // stairs are chosen by a breadth-first search over (storey, region) nodes.
  planRoute(level, x, z) {
    const { world, nav } = this.g;
    const steps = [];
    const L = this.level;
    const sameRegion = L === level && nav.region(L, this.a.x, this.a.z) === nav.region(level, x, z);
    if (!sameRegion) {
      const n = Math.abs(level - L);
      const useLift = world.hasLift && L !== level && (n >= 2 ? Math.random() < 0.6 : Math.random() < 0.25);
      if (useLift) {
        steps.push({ kind: 'path', x: 0, z: 0.1 });
        steps.push({ kind: 'lift', to: level });
        steps.push({ kind: 'way', pts: [{ x: 0, z: -2.6 }] });
      } else {
        const hops = this.stairHops(L, level, x, z);
        if (!hops) {
          // unreachable target: wander on this storey instead
          const p = world.randomFree(L);
          this.route = [{ kind: 'path', x: p.x, z: p.z, final: true }];
          this.step = null;
          return this.route;
        }
        hops.forEach((h, k) => {
          const seq = h.dir > 0 ? STAIR_PATH_UP : STAIR_PATH_DOWN;
          const entry = toWorld(h.st, seq[0][0], seq[0][1]);
          const prev = hops[k - 1];
          if (prev && prev.st === h.st && prev.dir === h.dir) steps.push({ kind: 'way', pts: [entry], stair: true });
          else steps.push({ kind: 'path', x: entry.x, z: entry.z });
          steps.push({ kind: 'way', pts: seq.map(([u, v]) => toWorld(h.st, u, v)), stair: true });
          const next = hops[k + 1];
          if (!next || next.st !== h.st || next.dir !== h.dir) steps.push({ kind: 'way', pts: [toWorld(h.st, -1.4, 1.4)] });
        });
      }
    }
    steps.push({ kind: 'path', x, z, final: true });
    this.route = steps;
    this.step = null;
    return steps;
  }

  // shortest list of { st, dir } stair hops from where the bot is to (level, x, z), or null
  stairHops(fromL, toL, x, z) {
    const { world, nav } = this.g;
    const key = (L, r) => `${L}:${r}`;
    const start = key(fromL, nav.region(fromL, this.a.x, this.a.z));
    const goal = key(toL, nav.region(toL, x, z));
    if (start === goal) return [];
    // stair edges: bottom node (n, region of the up-entry) <-> top node (n+1, region of the down-entry)
    const edges = new Map();
    const link = (a, b, hop) => {
      if (!edges.has(a)) edges.set(a, []);
      edges.get(a).push({ to: b, hop });
    };
    for (const st of world.stairs) {
      for (let n = st.from ?? 0; n < (st.to ?? world.roof); n++) {
        const lo = toWorld(st, STAIR_PATH_UP[0][0], STAIR_PATH_UP[0][1]);
        const hi = toWorld(st, STAIR_PATH_DOWN[0][0], STAIR_PATH_DOWN[0][1]);
        const a = key(n, nav.region(n, lo.x, lo.z));
        const b = key(n + 1, nav.region(n + 1, hi.x, hi.z));
        link(a, b, { st, dir: 1, d: Math.hypot(lo.x - this.a.x, lo.z - this.a.z) });
        link(b, a, { st, dir: -1, d: Math.hypot(hi.x - this.a.x, hi.z - this.a.z) });
      }
    }
    // BFS, trying nearer stairs first from the start node
    const prev = new Map([[start, null]]);
    const q = [start];
    for (let k = 0; k < q.length; k++) {
      const node = q[k];
      if (node === goal) break;
      const out = [...(edges.get(node) || [])];
      if (node === start) out.sort((p, r) => p.hop.d - r.hop.d);
      else {
        const inSt = prev.get(node)?.hop.st; // keep climbing the same stair
        out.sort((p, r) => (r.hop.st === inSt) - (p.hop.st === inSt));
      }
      for (const e of out) {
        if (prev.has(e.to)) continue;
        prev.set(e.to, { node, hop: e.hop });
        q.push(e.to);
      }
    }
    if (!prev.has(goal)) return null;
    const hops = [];
    for (let n = goal; prev.get(n); n = prev.get(n).node) hops.unshift(prev.get(n).hop);
    return hops;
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
    this.moved = true;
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
    if (active(a, 'blind', now)) {
      // flashed: can't see anything
      this.targetVisible = false;
      return;
    }
    const xr = active(a, 'xray', now);
    let best = null;
    let bd = Infinity;
    let bestLos = false;
    const dyMax = g.world.openSky ? 7 : 2.4;
    for (const o of [...g.actors, ...g.decoys]) {
      if (o === a || !o.alive || o.riding || !g.hostile(a, o)) continue;
      if (Math.abs(o.body.y - a.body.y) > dyMax) continue;
      const dx = o.x - a.x;
      const dz = o.z - a.z;
      const d = Math.hypot(dx, dz);
      const known = xr || g.spottedFor(a, o, now); // seen through walls (X-Ray, or a teammate's Pulse)
      if (d > (known ? 32 : 40)) continue;
      if (g.isCloaked(o, now) && d > 2.5 && !g.spottedFor(a, o, now)) continue; // X-Ray doesn't show the invisible; a Pulse does
      const los = g.los(a, o);
      if (!known) {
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

    } else {
      this.target = null;
      this.targetVisible = false;
      // nobody in sight for a while: scout
      if (now - this.lastSeenAt > 7 && Math.random() < 0.15) this.tryAny(['xray', 'pulse'], now);
    }
  }

  hear(x, z, level, now) {
    if (this.targetVisible) return;
    if (level !== this.level && !this.g.world.openSky) return;
    if (now - (this.heardAt || -99) < 2) return; // already heading for the noise
    this.heardAt = now;
    this.lastSeen = { x, z, level };
    this.lastSeenAt = now;
    this.route = [];
    this.step = null;
  }

  onDamaged(attacker, now) {
    if (!attacker || this.targetVisible || !this.g.hostile(this.a, attacker)) return;
    this.lastSeen = { x: attacker.x, z: attacker.z, level: this.g.world.floorOf(attacker.body.y) };
    this.lastSeenAt = now;
    this.a.yaw = yawTo(attacker.x - this.a.x, attacker.z - this.a.z);
    this.route = [];
    this.step = null;
    if (Math.random() < 0.4) this.tryAny(['cloak', 'fortify', 'barrier'], now);
  }

  // ------------------------------------------------------------ update
  // think and move; bots that didn't walk this frame still fall (after a leap, a knock-back)
  update(dt, now) {
    this.moved = false;
    this.decide(dt, now);
    const a = this.a;
    if (!this.moved && a.alive && !a.riding && (!a.body.grounded || a.body.lvx || a.body.lvz)) stepBody(this.g.world, a.body, 0, 0, dt);
  }

  decide(dt, now) {
    const { a, g } = this;
    if (!a.alive || a.riding) return;
    this.think -= dt;
    if (this.think <= 0) {
      this.think = 0.14 + Math.random() * 0.1;
      if (!this.onStairs()) this.perceive(now);
    }
    a.moving = 0;

    // breaking off a fight (after a Blink or into Phase): run straight away for a moment
    if (now < (this.escapeUntil ?? 0)) {
      a.crouch = false;
      this.turnTo(this.escapeYaw, dt, 9);
      const f = { x: -Math.sin(this.escapeYaw), z: -Math.cos(this.escapeYaw) };
      const x0 = a.x;
      const z0 = a.z;
      this.move(f.x * RUN, f.z * RUN, dt);
      if (Math.hypot(a.x - x0, a.z - z0) < RUN * dt * 0.2 || this.onStairs()) this.escapeUntil = 0; // ran into something
      if (now >= this.escapeUntil) {
        this.route = [];
        this.step = null;
      }
      return;
    }

    if (this.target && this.targetVisible && this.target.alive) {
      this.fight(dt, now);
      this.checkStuck(dt, true);
      return;
    }
    a.crouch = false;
    // objectives that move (flags, the Hunter): re-plan every few seconds
    if ((g.flags.length || g.mode === 'hunt') && now - (this.ctfAt ?? 0) > 3.5 && !this.onStairs() && !(this.step?.stair)) {
      this.route = [];
      this.step = null;
      if (g.mode === 'hunt') this.ctfAt = now; // (patrols don't set it themselves)
    }
    if (!this.step && !this.route.length && this.onStairs()) this.route = this.stairEscape();
    if (this.lastSeen && now - this.lastSeenAt < 3 && now - this.lastSeenAt > 0.8 && Math.random() < dt * 0.6) {
      const ls = this.lastSeen;
      if (ls.level === this.level) this.throwAt('frag', ls.x, ls.level * STOREY, ls.z, now);
    }
    if (!this.step && !this.route.length) {
      if (g.flags.length && !(this.lastSeen && now - this.lastSeenAt < 2)) {
        this.wander(); // capture the flag: the objective comes first
      } else if (this.lastSeen && now - this.lastSeenAt < 7) {
        this.planRoute(this.lastSeen.level, this.lastSeen.x, this.lastSeen.z);
        this.lastSeen = null;
      } else if (this.target && this.target.alive && (active(a, 'xray', now) || g.spottedFor(a, this.target, now))) {
        this.planRoute(g.world.floorOf(this.target.body.y), this.target.x, this.target.z);
      } else {
        this.wander();
      }
    }
    if (!this.step) this.nextStep();
    if (Math.random() < dt * 0.15) this.tryAny(['haste', 'blink'], now); // moving on: hurry
    this.followStep(dt, RUN * (active(a, 'haste', now) ? 1.45 : 1));
    this.checkStuck(dt, false);
  }

  // ------------------------------------------------------------ grenades
  // lob a grenade so it lands at (tx, ty, tz)
  throwAt(kind, tx, ty, tz, now) {
    const { a, g } = this;
    if (!(a.nades > 0) || now < (this.nadeAt || 0)) return false;
    const e = g.eye(a);
    const dx = tx - e.x;
    const dz = tz - e.z;
    const d = Math.hypot(dx, dz);
    if (d < 6 || d > 26) return false;
    const hs = Math.min(16, Math.max(7, d * 0.85));
    const T = d / hs;
    const vy = (ty + 0.3 - e.y + 0.5 * 18 * T * T) / T;
    g.throwGrenade(a, kind, { x: e.x, y: e.y - 0.2, z: e.z }, { x: (dx / d) * hs, y: vy, z: (dz / d) * hs });
    a.nades--;
    this.nadeAt = now + 6 + Math.random() * 6;
    return true;
  }

  // ------------------------------------------------------------ abilities
  tryAny(ids, now) {
    for (const id of ids) if (ready(this.a, id, now) && this.g.useAbility(this.a, id)) return true;
    return false;
  }

  // a small playbook per situation; abilities the bot's character lacks are skipped
  fightAbilities(now, d, w) {
    const a = this.a;
    if (now < (this.abilityAt || 0)) return;
    this.abilityAt = now + 0.6 + Math.random() * 0.8;
    const hurt = a.health < 50;
    const u = a.char.ult;
    if (u && ready(a, u, now)) {
      const want = { overwatch: true, veil: hurt, vanish: true, bunker: hurt, skyfall: d < 14, lifeline: a.health < 40 }[u];
      if (want && this.g.useAbility(a, u)) return;
    }
    if (hurt && this.tryAny(['mend', 'fortify', 'barrier', 'decoy', 'cloak'], now)) return;
    // hurt: break off the fight. Phase and run through the nearest walls, or Blink away and run
    if (hurt && this.target && !this.onStairs() && !this.step?.stair) {
      const away = yawTo(a.x - this.target.x, a.z - this.target.z) + (Math.random() - 0.5) * 1.2;
      const escape = (sec) => {
        this.escapeYaw = away;
        this.escapeUntil = now + sec;
        this.route = [];
        this.step = null;
      };
      if (a.powers.phase && this.g.useAbility(a, 'phase')) return escape(2.2);
      if (a.powers.blink && ready(a, 'blink', now)) {
        const keep = a.yaw;
        a.yaw = away;
        const ok = this.g.useAbility(a, 'blink');
        a.yaw = ok ? away : keep;
        if (ok) return escape(1.2);
      }
    }
    if (d < 6.5 && this.tryAny(['shockwave'], now)) return;
    if (d > 12 && w.pellets > 1 && this.tryAny(['leap', 'blink'], now)) return; // shotguns close in
    if (Math.random() < 0.25) this.tryAny(['decoy', 'haste', 'fortify', 'pulse'], now);
    // sometimes a grenade at someone in the open at mid range
    const t = this.target;
    if (t && d > 8 && Math.random() < 0.12) this.throwAt(Math.random() < 0.25 ? 'flash' : 'frag', t.x, t.body.y, t.z, now);
  }

  // a fight interrupted a stair walk: finish it (down lane A, or up lane B / from the half-landing)
  stairEscape() {
    const st = this.g.world.stairs.find((s) => {
      const { u, v } = toLocal(s, this.a.x, this.a.z);
      return u > 1.5 && u < 5.5 && v > -0.1 && v < 2.9;
    });
    if (!st) return [];
    const { u, v } = toLocal(st, this.a.x, this.a.z);
    const pts = u >= 4 ? [[4.7, 2.15], [0.8, 2.15]] : v < 1.4 ? [[0.8, 0.65]] : [[0.8, 2.15]];
    return [{ kind: 'way', pts: pts.map(([pu, pv]) => toWorld(st, pu, pv)), stair: true }, { kind: 'way', pts: [toWorld(st, -1.4, 1.4)] }];
  }

  onStairs() {
    return this.g.world.stairs.some((st) => {
      const { u, v } = toLocal(st, this.a.x, this.a.z);
      return u > 1.5 && u < 5.5 && v > -0.1 && v < 2.9;
    });
  }

  wander() {
    const { world } = this.g;
    // Capture the flag: carry it home, chase whoever has ours, return ours, attack, or guard
    const flags = this.g.flags;
    if (flags.length && this.a.team != null) {
      const mine = flags[this.a.team];
      const theirs = flags[1 - this.a.team];
      const go = (p, spread = 0) => {
        const L = world.floorOf(p.y + 0.3);
        const ang = Math.random() * Math.PI * 2;
        const q = world.nearestFree(L, p.x + Math.cos(ang) * spread, p.z + Math.sin(ang) * spread);
        this.planRoute(L, q.x, q.z);
        this.ctfAt = this.g.now;
      };
      if (this.a.flag) return go(mine.home);
      if (mine.state === 'carried') return go(mine); // chase the carrier
      if (mine.state === 'dropped') return go(mine);
      const attacker = this.a.id % 3 !== 0 || Math.random() < 0.2;
      if (attacker) return go(theirs);
      return go(mine.home, 6);
    }
    // Hunt: prey close in on the Hunter (whose spot everyone knows); the Hunter heads for the
    // nearest prey it knows of, or roams
    const g = this.g;
    const me = this.a;
    if (g.mode === 'hunt' && g.hunter && g.now - (this.stuckAt ?? -99) > 5 && Math.random() < (me === g.hunter ? 0.8 : 0.6)) {
      const prey = me === g.hunter ? g.actors.filter((o) => o !== me && o.alive && g.spottedFor(me, o)) : [];
      const t = me === g.hunter ? prey.sort((p, q) => Math.hypot(p.x - me.x, p.z - me.z) - Math.hypot(q.x - me.x, q.z - me.z))[0] : g.hunter.alive ? g.hunter : null;
      if (t) {
        const L = world.floorOf(t.body.y + 0.3);
        // close in from all sides (not all up the same stair): a spot a few metres off, on any level
        const ang = Math.random() * Math.PI * 2;
        const d = me === g.hunter ? 2 : 3 + Math.random() * 7;
        const LL = me === g.hunter || Math.random() < 0.6 ? L : Math.floor(Math.random() * world.levels);
        const q = world.nearestFree(LL, t.x + Math.cos(ang) * d, t.z + Math.sin(ang) * d);
        this.planRoute(LL, q.x, q.z);
        this.ctfAt = g.now - Math.random() * 2;
        return;
      }
    }
    // Domination: go for points your team doesn't hold (mostly), or guard one it does
    const pts = this.g.points;
    if (pts.length && this.a.team != null && Math.random() < 0.85) {
      const mine = (p) => p.owner === this.a.team && !(p.n[0] && p.n[1]);
      const want = pts.filter((p) => !mine(p));
      const pool = want.length && Math.random() < 0.8 ? want : pts;
      // nearer points are likelier
      const w = pool.map((p) => 1 / (8 + Math.hypot(p.x - this.a.x, p.z - this.a.z) + Math.abs(p.y - this.a.body.y) * 6));
      let r = Math.random() * w.reduce((x, y) => x + y, 0);
      const p = pool.find((_, i) => (r -= w[i]) <= 0) || pool[0];
      const ang = Math.random() * Math.PI * 2;
      const d = Math.random() * p.r * 0.7;
      const q = world.nearestFree(p.level, p.x + Math.cos(ang) * d, p.z + Math.sin(ang) * d);
      this.planRoute(p.level, q.x, q.z);
      return;
    }
    let level = this.level;
    if (world.levels > 1 && Math.random() < (world.openSky ? 0.22 : 0.3)) {
      if (world.openSky) level = level === 0 ? 1 : 0;
      else level = Math.max(0, Math.min(world.roof, level + (Math.random() < 0.5 ? -1 : 1) * (Math.random() < 0.7 ? 1 : 2)));
    }
    // in team matches, half the patrols head for the other team's half of the map
    const team = this.a.team;
    const push = team != null && Math.random() < 0.5 ? (x) => (team === 0 ? x > -world.hx * 0.2 : x < world.hx * 0.2) : null;
    const p = world.randomFree(level, Math.random, true, push);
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
    // capture the flag: carriers and attackers keep moving on the objective, shooting as they go
    const onObjective = g.flags.length && (a.flag || a.id % 3 !== 0);
    // at range, rifles and snipers sometimes crouch and hold still while they shoot (not on the attack)
    if (now >= (this.crouchUntil || 0)) {
      a.crouch = false;
      if (w.pellets === 1 && d > near + 3 && !onObjective && Math.random() < dt * 0.5) this.crouchUntil = now + 1.2 + Math.random() * 1.8;
    } else a.crouch = true;
    const mv = a.crouch ? 0 : 1;
    const fast = active(a, 'haste', now) ? 1.45 : 1;
    const vx = (fx * along * RUN * 0.8 + -fz * this.strafeDir * STRAFE) * mv * fast;
    const vz = (fz * along * RUN * 0.8 + fx * this.strafeDir * STRAFE) * mv * fast;
    this.fightAbilities(now, d, w);
    if (active(a, 'blind', now)) return; // flashed: no shooting
    const bx = a.x;
    const bz = a.z;
    const push = onObjective && !a.crouch;
    if (push && !this.step && !this.route.length && now - (this.ctfAt ?? 0) > 1) this.wander();
    if (push && (this.step || this.route.length)) {
      if (!this.step) this.nextStep();
      this.followStep(dt, RUN * 0.85 * fast);
    } else {
      this.move(vx, vz, dt);
      if (Math.hypot(a.x - bx, a.z - bz) < 0.3 * STRAFE * dt) this.strafeDir *= -1;
    }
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
    if (!push) {
      this.route = [];
      this.step = null;
    }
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
      this.stuckAt = this.g.now; // the next plan goes somewhere else for a bit
      // head to head with another fighter (say at the top of a stair, both after the same spot):
      // one of the two steps aside so the other gets past
      const other = this.g.actors.find((o) => o !== this.a && o.alive && Math.abs(o.body.y - this.a.body.y) < 1.5 && Math.hypot(o.x - this.a.x, o.z - this.a.z) < 0.9);
      if (other && this.a.id > other.id && !this.onStairs()) {
        const L = this.level;
        const ang = Math.atan2(this.a.z - other.z, this.a.x - other.x) + (Math.random() - 0.5) * 1.6;
        const p = this.g.world.nearestFree(L, this.a.x + Math.cos(ang) * 2, this.a.z + Math.sin(ang) * 2);
        this.planRoute(L, p.x, p.z);
        return;
      }
      const L = this.level;
      // shoved into a gap the route planner counts as blocked (beside furniture): step out of it
      if (!this.onStairs() && !this.a.body.phase && !this.g.world.isFree(L, this.a.x, this.a.z)) {
        const p = this.g.world.nearestFree(L, this.a.x, this.a.z, 2);
        if (p && Math.hypot(p.x - this.a.x, p.z - this.a.z) < 1) Object.assign(this.a.body, { x: p.x, z: p.z });
      }
      // a stair walk that stalled: put the bot back on the floor it is on
      if (Math.abs(this.a.body.y - L * STOREY) > 0.05 && !this.onStairs()) {
        const p = this.g.world.nearestFree(L, this.a.x, this.a.z);
        Object.assign(this.a.body, { x: p.x, z: p.z, y: L * STOREY, vy: 0, grounded: true });
      }
    }
  }
}
