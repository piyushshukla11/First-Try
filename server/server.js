// Phaseline multiplayer server: serves the built game (dist/) and runs one match per room.
// Clients own their own movement; the server owns health, kills, respawns and the bots.
//   npm run build && npm start      -> http://localhost:8080
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { getMap, MAPS, MODES, isTeamMode } from '../src/game/maps.js';
import { GameSim } from '../src/game/sim.js';
import { Actor } from '../src/game/actors/actor.js';
import { characterFor, heroById, DEFAULT_HERO } from '../src/game/actors/characters.js';
import { POWERS } from '../src/game/actors/powers.js';
import { awardsFor, newStats } from '../src/game/awards.js';
import { WEAPONS, maxShotDamage } from '../src/game/actors/weapons.js';
import { STOREY } from '../src/game/constants.js';

const PORT = +(process.env.PORT || 8080);
const MAX_PLAYERS = 6;
// match length and the break between matches (overridable for tests: MATCH_SECONDS, MATCH_BREAK)
const MATCH = { seconds: +process.env.MATCH_SECONDS || 600, intermission: +process.env.MATCH_BREAK || 12 };
// a player's proposal to switch map / mode mid-match: open this long, one per player this often
const PROPOSAL = { seconds: 30, cooldown: 45 };
const TICK = 1 / 30;
const SNAP_EVERY = 2; // ticks -> 15 snapshots/s
const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
const ACCENTS = ['#38bdf8', '#f472b6', '#facc15', '#4ade80', '#fb923c', '#c084fc'];

for (const id of Object.keys(MAPS)) {
  const t0 = Date.now();
  getMap(id);
  console.log(`map ${id} built in ${Date.now() - t0} ms`);
}

// ---------------------------------------------------------------- static files
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  // room lookup, so a client can load the right map before joining: GET /api/room?code=xyz
  if (url.pathname === '/api/room') {
    const code = cleanCode(url.searchParams.get('code'));
    const r = rooms.get(code);
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(r ? { code, exists: true, map: r.map, mode: r.mode, players: r.clients.size, max: MAX_PLAYERS } : { code, exists: false }));
    return;
  }
  let file = path.normalize(path.join(DIST, decodeURIComponent(url.pathname)));
  if (!file.startsWith(DIST)) {
    res.writeHead(403).end();
    return;
  }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html');
  if (!fs.existsSync(file)) {
    res.writeHead(500).end('Run "npm run build" first.');
    return;
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': file.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' });
  fs.createReadStream(file).pipe(res);
});

// ---------------------------------------------------------------- rooms
const rooms = new Map();
const r2 = (v) => Math.round(v * 100) / 100;

const cleanCode = (c) => (String(c || 'halden').toLowerCase().replace(/[^a-z0-9-]/g, '') || 'halden').slice(0, 24);

class Room {
  constructor(code, bots, map, mode) {
    this.code = code;
    this.map = MAPS[map] ? map : 'tower';
    this.mode = MODES[mode] ? mode : 'ffa';
    const { world, nav } = getMap(this.map);
    this.world = world;
    this.sim = new GameSim(world, nav, { localPlayer: false });
    this.botCount = Math.max(0, Math.min(8, bots | 0));
    this.sim.setBattle(true, this.botCount, { mode: this.mode });
    this.vote = null; // between matches: { options: [{ map, mode }], votes: Map(actor id -> option) }
    this.proposal = null; // mid-match: { map, mode, by, byName, yes: Set(actor id), endsAt (ms) }
    this.clients = new Map(); // ws -> actor (the first one is the host)
    this.recent = new Map(); // name -> score of players who dropped, for reconnects
    this.matchNo = 1;
    this.events = [];
    this.tickN = 0;
    this.match = { endsAt: this.sim.now + MATCH.seconds, over: false, restartAt: 0, winner: null, winnerId: null };
    this.timer = setInterval(() => this.tick(), TICK * 1000);
    console.log(`room "${code}" opened: ${this.map} · ${this.mode} · ${this.sim.bots.length} bots`);
  }

  join(ws, name, hero) {
    // the same name coming back while its old connection has gone quiet: a reconnect, replace it
    const want = (String(name || 'Player').replace(/[^\w .-]/g, '').trim() || 'Player').slice(0, 16);
    for (const [oldWs, old] of this.clients) {
      if (old.name === want && (oldWs.readyState !== 1 || this.sim.now - (old.lastStateAt ?? -99) > 6)) {
        this.leave(oldWs);
        oldWs.terminate();
      }
    }
    if (this.clients.size >= MAX_PLAYERS) {
      ws.send(JSON.stringify({ t: 'full', max: MAX_PLAYERS }));
      ws.close();
      return null;
    }
    const used = new Set([...this.clients.values()].map((a) => a.name));
    let nm = (String(name || 'Player').replace(/[^\w .-]/g, '').trim() || 'Player').slice(0, 16);
    while (used.has(nm)) nm = `${nm}+`;
    const used2 = new Set([...this.clients.values()].map((o) => o.char.color));
    const color = ACCENTS.find((c) => !used2.has(c)) || ACCENTS[0];
    const a = new Actor(characterFor(heroById(hero || DEFAULT_HERO).id, nm, { accent: color }), true);
    a.remote = true;
    a.ws = ws;
    if (isTeamMode(this.mode)) a.team = this.sim.smallerTeam();
    // back after a dropped connection: keep score and team
    const back = this.recent.get(nm);
    if (back && Date.now() - back.at < 120000 && back.match === this.matchNo) {
      a.kills = back.kills;
      a.deaths = back.deaths;
      if (isTeamMode(this.mode) && back.team != null) a.team = back.team;
    }
    this.recent.delete(nm);
    clearTimeout(this.closeTimer);
    this.sim.addRemote(a);
    this.sim.spawn(a);
    this.clients.set(ws, a);
    ws.send(JSON.stringify({ t: 'welcome', id: a.id, name: nm, room: this.code, map: this.map, mode: this.mode, team: a.team ?? null, spawn: this.spawnMsg(a), max: MAX_PLAYERS }));
    this.events.push({ k: 'join', name: nm });
    console.log(`[${this.code}] ${nm} joined (${this.clients.size}/${MAX_PLAYERS})`);
    return a;
  }

  leave(ws) {
    const a = this.clients.get(ws);
    if (!a) return;
    this.clients.delete(ws);
    this.sim.removeRemote(a);
    this.recent.set(a.name, { kills: a.kills, deaths: a.deaths, team: a.team, at: Date.now(), match: this.matchNo });
    this.events.push({ k: 'leave', name: a.name });
    console.log(`[${this.code}] ${a.name} left (${this.clients.size}/${MAX_PLAYERS})`);
    if (!this.clients.size) {
      // keep the room (and its match) for a minute so a dropped player can come back
      this.closeTimer = setTimeout(() => {
        if (this.clients.size) return;
        clearInterval(this.timer);
        rooms.delete(this.code);
        console.log(`room "${this.code}" closed`);
      }, 60000);
    }
  }

  get hostId() {
    return this.clients.values().next().value?.id ?? null;
  }

  // Change map / mode / bots: a fresh match; every player reconnects (loading the new map if needed).
  switchTo(map, mode, bots = this.botCount) {
    this.map = MAPS[map] ? map : this.map;
    this.mode = MODES[mode] ? mode : this.mode;
    this.botCount = Math.max(0, Math.min(8, bots | 0));
    const { world, nav } = getMap(this.map);
    this.world = world;
    this.sim = new GameSim(world, nav, { localPlayer: false });
    this.sim.setBattle(true, this.botCount, { mode: this.mode });
    this.match = { endsAt: this.sim.now + MATCH.seconds, over: false, restartAt: 0, winner: null, winnerId: null };
    this.matchNo++;
    this.recent.clear();
    this.vote = null;
    this.proposal = null;
    this.events = [];
    const msg = JSON.stringify({ t: 'mapchange', map: this.map, mode: this.mode });
    const socks = [...this.clients.keys()];
    this.clients.clear();
    for (const ws of socks) {
      if (ws.readyState === 1) ws.send(msg);
      ws.close(4000, 'map change');
    }
    clearTimeout(this.closeTimer);
    this.closeTimer = setTimeout(() => {
      if (this.clients.size) return;
      clearInterval(this.timer);
      rooms.delete(this.code);
      console.log(`room "${this.code}" closed`);
    }, 60000);
    console.log(`[${this.code}] now playing ${this.map} · ${this.mode} · ${this.botCount} bots`);
  }

  // three choices for the next match: this one again, and two others
  voteOptions() {
    const all = [];
    for (const map of Object.keys(MAPS)) for (const mode of Object.keys(MODES)) if (map !== this.map || mode !== this.mode) all.push({ map, mode });
    all.sort(() => Math.random() - 0.5);
    // prefer one with the other map and one with this map
    const other = all.find((o) => o.map !== this.map);
    const same = all.find((o) => o.map === this.map);
    return [{ map: this.map, mode: this.mode }, ...[other, same].filter(Boolean)].slice(0, 3);
  }

  // yes votes from players still here, and how many are needed: more than half of them
  proposalTally() {
    const here = new Set([...this.clients.values()].map((o) => o.id));
    const yes = [...this.proposal.yes].filter((id) => here.has(id));
    return { yes, need: Math.floor(here.size / 2) + 1 };
  }

  // passes as soon as enough say yes; lapses when time runs out
  checkProposal() {
    const p = this.proposal;
    if (!p) return;
    const { yes, need } = this.proposalTally();
    if (yes.length >= need) {
      console.log(`[${this.code}] ${p.byName}'s vote passed: ${p.map} · ${p.mode}`);
      this.switchTo(p.map, p.mode);
    } else if (Date.now() >= p.endsAt) {
      this.proposal = null;
      this.events.push({ k: 'proposefail', name: p.byName });
    }
  }

  voteCounts() {
    const c = this.vote ? this.vote.options.map(() => 0) : [];
    if (this.vote) for (const i of this.vote.votes.values()) c[i]++;
    return c;
  }

  send(a, msg) {
    if (a.ws?.readyState === 1) a.ws.send(JSON.stringify(msg));
  }

  spawnMsg(a) {
    return { x: r2(a.x), y: r2(a.body.y), z: r2(a.z), yaw: r2(a.yaw) };
  }

  onMessage(a, m) {
    const sim = this.sim;
    if (m.t === 's') {
      if (!a.alive) return;
      if (![m.x, m.y, m.z, m.yaw].every(Number.isFinite)) return;
      // sanity: stay on the map, and no faster than running (plus one blink) since the last update
      const w = this.world;
      if (Math.abs(m.x) > w.hx + 1 || Math.abs(m.z) > w.hz + 1 || m.y < -1 || m.y > (w.roof + 2) * STOREY) return;
      const dt = Math.max(0.05, sim.now - (a.lastStateAt ?? sim.now));
      const fresh = sim.now - (a.spawnedAt ?? -99) < 1;
      if (!fresh && a.lastStateAt != null && Math.hypot(m.x - a.x, m.z - a.z) > 9 * dt + 9) {
        a.rejected = (a.rejected || 0) + 1;
        if (a.rejected % 20 === 1) console.log(`[${this.code}] ${a.name}: rejected a move of ${Math.hypot(m.x - a.x, m.z - a.z).toFixed(1)} m`);
        if (a.rejected < 15) return; // a few in a row means the server is out of date, not a cheat: accept
      }
      a.rejected = 0;
      a.lastStateAt = sim.now;
      a.crouch = !!m.cr;
      a.ping = Math.max(0, Math.min(9999, m.pg | 0));
      Object.assign(a.body, { x: m.x, y: m.y, z: m.z });
      a.yaw = m.yaw;
      a.pitch = m.pitch || 0;
      a.moving = m.mv || 0;
      if (WEAPONS[m.w]) a.weapon = m.w;
      a.flags = { ph: !!m.ph, xr: !!m.xr };
      a.fx ??= {};
      a.fx.cloak = m.cl ? sim.now + 0.5 : 0;
    } else if (m.t === 'shot') {
      if (!a.alive || !m.o || !m.e) return;
      const ends = (Array.isArray(m.e) ? m.e : [m.e]).slice(0, 4).filter((p) => p && [p.x, p.y, p.z].every(Number.isFinite));
      if (![m.o.x, m.o.y, m.o.z].every(Number.isFinite) || !ends.length) return;
      this.events.push({ k: 'shot', by: a.id, o: m.o, e: ends, w: WEAPONS[m.w] ? m.w : 'rifle' });
      if (a.fx) a.fx.cloak = 0;
      const L = this.world.floorOf(a.body.y);
      for (const b of sim.bots) if (b.alive && Math.hypot(b.x - a.x, b.z - a.z) < 24) b.brain.hear(a.x, a.z, L, sim.now);
    } else if (m.t === 'chat') {
      // text chat: everyone, or your team only
      const text = String(m.text || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 140);
      if (!text || Date.now() - (a.chatAt || 0) < 600) return;
      a.chatAt = Date.now();
      const teamOnly = !!m.team && isTeamMode(this.mode) && a.team != null;
      const msg = { t: 'chat', from: a.name, fromId: a.id, team: a.team ?? null, teamOnly, text };
      for (const o of this.clients.values()) if (!teamOnly || o.team === a.team) this.send(o, msg);
    } else if (m.t === 'team') {
      // switch sides, if that doesn't make the teams uneven
      if (!isTeamMode(this.mode) || (m.team !== 0 && m.team !== 1) || m.team === a.team) return;
      const n = [0, 0];
      for (const o of sim.actors) if (o !== a && o.team != null) n[o.team]++;
      if (n[m.team] > n[1 - m.team]) return this.send(a, { t: 'notice', text: `${m.team ? 'Blue' : 'Red'} already has more players` });
      a.team = m.team;
      a.alive = false;
      a.respawnAt = sim.now + 1;
      this.events.push({ k: 'teamswitch', name: a.name, team: a.team });
    } else if (m.t === 'host') {
      // the host changes the room: map, mode, bots (starts a new match)
      if (a.id !== this.hostId) return;
      this.switchTo(m.map, m.mode, m.bots ?? this.botCount);
    } else if (m.t === 'propose') {
      // anyone can ask for another map / mode; the host's own choice applies straight away
      if (!MAPS[m.map] || !MODES[m.mode] || (m.map === this.map && m.mode === this.mode)) return;
      if (a.id === this.hostId) return this.switchTo(m.map, m.mode);
      if (this.match.over) return this.send(a, { t: 'notice', text: 'Vote for the next match on the results screen' });
      if (this.proposal) return this.send(a, { t: 'notice', text: 'A map vote is already running' });
      if (Date.now() - (a.proposedAt ?? -1e9) < PROPOSAL.cooldown * 1000) return this.send(a, { t: 'notice', text: 'Wait a little before proposing again' });
      a.proposedAt = Date.now();
      this.proposal = { map: m.map, mode: m.mode, by: a.id, byName: a.name, yes: new Set([a.id]), endsAt: Date.now() + PROPOSAL.seconds * 1000 };
      this.events.push({ k: 'propose', name: a.name, map: m.map, mode: m.mode });
      console.log(`[${this.code}] ${a.name} proposes ${m.map} · ${m.mode}`);
      this.checkProposal();
    } else if (m.t === 'pv') {
      // a yes / no on the running proposal
      if (!this.proposal) return;
      if (m.yes) this.proposal.yes.add(a.id);
      else this.proposal.yes.delete(a.id);
      this.checkProposal();
    } else if (m.t === 'vote') {
      if (!this.vote || !(m.i >= 0 && m.i < this.vote.options.length)) return;
      this.vote.votes.set(a.id, m.i | 0);
    } else if (m.t === 'gren') {
      // a thrown grenade: the server's copy is the one that does damage
      if (!a.alive || this.match.over || ![m.x, m.y, m.z, m.vx, m.vy, m.vz].every(Number.isFinite)) return;
      if (Math.hypot(m.x - a.x, m.z - a.z) > 4 || Math.hypot(m.vx, m.vy, m.vz) > 25) return;
      if (sim.now - (a.nadeAt ?? -99) < 0.6 || (a.nadesThrown ?? 0) >= 6) return;
      a.nadeAt = sim.now;
      a.nadesThrown = (a.nadesThrown ?? 0) + 1;
      sim.throwGrenade(a, m.kind === 'flash' ? 'flash' : 'frag', { x: m.x, y: m.y, z: m.z }, { x: m.vx, y: m.vy, z: m.vz });
    } else if (m.t === 'hero') {
      a.nextHero = heroById(m.id).id; // from the next spawn
    } else if (m.t === 'ab') {
      // a player's ability: apply it here (damage, walls, decoys, team effects) and tell everyone
      if (!a.alive || ![m.x, m.y, m.z, m.yaw].every(Number.isFinite)) return;
      if (m.id === 'slam') {
        if (!a.slamOk) return;
        a.slamOk = false;
      } else if (!POWERS[m.id] || !a.powers[m.id]) return;
      if (Math.hypot(m.x - a.x, m.z - a.z) > 12) return; // must be where they are
      if (this.match.over) return;
      const ok = sim.useAbility(a, m.id, { force: true, at: { x: m.x, y: m.y, z: m.z, yaw: m.yaw } });
      if (ok && m.id === 'skyfall') a.slamOk = true;
    } else if (m.t === 'hit') {
      const target = sim.actors.find((o) => o.id === m.id);
      if (!a.alive || !target || !target.alive || target === a || !sim.hostile(a, target)) return;
      const w = WEAPONS[m.w];
      if (!w) return;
      if (Math.hypot(target.x - a.x, target.body.y - a.body.y, target.z - a.z) > w.range + 5) return;
      // no faster than the weapon can fire, and no more than one shot can do
      a.lastHit ??= new Map();
      const last = a.lastHit.get(target.id) ?? -99;
      if (sim.now - last < w.interval * 0.6) return;
      a.lastHit.set(target.id, sim.now);
      if (this.match.over) return;
      sim.damage(target, a, Math.max(0, Math.min(maxShotDamage(m.w), +m.dmg || 0)), !!m.head, m.w);
    }
  }

  tick() {
    if (this.proposal) {
      const n = this.matchNo;
      this.checkProposal(); // players leaving can also tip it over
      if (this.matchNo !== n) return;
    }
    const sim = this.sim;
    const mt = this.match;
    if (!mt.over) {
      sim.update(TICK);
      if (isTeamMode(this.mode)) {
        const [r, b] = sim.teamScore;
        if (Math.max(r, b) >= MODES[this.mode].online || sim.now >= mt.endsAt) {
          const win = r === b ? null : r > b ? 0 : 1;
          Object.assign(mt, { over: true, restartAt: sim.now + MATCH.intermission, winner: win == null ? 'Draw' : ['Red', 'Blue'][win], winnerTeam: win, winnerId: null, awards: awardsFor(sim.actors) });
          this.vote = { options: this.voteOptions(), votes: new Map() };
          console.log(`[${this.code}] match over, ${mt.winner} (${r}-${b})`);
        }
      } else {
        const top = [...sim.actors].sort((x, y) => y.kills - x.kills)[0];
        if (top && (top.kills >= MODES[this.mode].online || sim.now >= mt.endsAt)) {
          Object.assign(mt, { over: true, restartAt: sim.now + MATCH.intermission, winner: top.name, winnerId: top.id, winnerTeam: null, awards: awardsFor(sim.actors) });
          this.vote = { options: this.voteOptions(), votes: new Map() };
          console.log(`[${this.code}] match over, ${top.name} wins with ${top.kills}`);
        }
      }
    } else {
      sim.now += TICK;
      if (sim.now >= mt.restartAt && this.vote) {
        // the vote decides what is next (ties and no votes: the same again)
        const counts = this.voteCounts();
        const best = counts.indexOf(Math.max(...counts));
        const pick = this.vote.options[counts[best] > 0 ? best : 0];
        this.vote = null;
        if (pick.map !== this.map || pick.mode !== this.mode) {
          this.switchTo(pick.map, pick.mode);
          return;
        }
      }
      if (sim.now >= mt.restartAt) {
        // new match: reset scores, respawn everyone
        sim.teamScore = [0, 0];
        for (const p of sim.points) Object.assign(p, { owner: null, prog: 0, n: [0, 0] });
        sim.resetFlags();
        sim.hunter = null;
        this.matchNo++;
        for (const a of sim.actors) {
          a.kills = 0;
          a.deaths = 0;
          a.stats = newStats();
          sim.spawn(a);
          if (a.remote) this.events.push({ k: 'respawn', id: a.id, ...this.spawnMsg(a) });
        }
        if (this.mode === 'hunt') sim.makeHunter();
        Object.assign(mt, { over: false, endsAt: sim.now + MATCH.seconds, winner: null, winnerId: null, winnerTeam: null, awards: null });
      }
    }
    for (const e of sim.drainEvents()) {
      if (e.type === 'shot' && !e.shooter.remote) this.events.push({ k: 'shot', by: e.shooter.id, o: e.from, e: e.to, w: e.weapon, q: e.quiet ? 1 : 0 });
      else if (e.type === 'damage') this.events.push({ k: 'dmg', to: e.target.id, from: e.attacker?.id ?? null, amt: Math.round(e.amount) });
      else if (e.type === 'kill') this.events.push({ k: 'kill', victim: e.target.name, vid: e.target.id, killer: e.attacker?.name || null, kid: e.attacker?.id ?? null, head: !!e.head, w: e.weapon || null });
      else if (e.type === 'respawn') this.events.push({ k: 'respawn', id: e.actor.id, ...this.spawnMsg(e.actor) });
      else if (e.type === 'ability' && !e.replica) this.events.push({ k: 'ab', by: e.actor.id, id: e.id, x: r2(e.at.x), y: r2(e.at.y), z: r2(e.at.z), yaw: r2(e.at.yaw ?? 0) });
      else if (e.type === 'grenade' && !e.replica) this.events.push({ k: 'gren', by: e.actor.id, kind: e.kind, x: r2(e.at.x), y: r2(e.at.y), z: r2(e.at.z), vx: r2(e.vel.x), vy: r2(e.vel.y), vz: r2(e.vel.z) });
      else if (e.type === 'flag') this.events.push({ k: 'flag', what: e.what, team: e.flag.team, by: e.actor?.id ?? null, name: e.actor?.name ?? null });
      else if (e.type === 'point') this.events.push({ k: 'pt', id: e.point.id, team: e.team ?? null, from: e.from ?? null });
      else if (e.type === 'hunter') this.events.push({ k: 'hunter', id: e.actor.id, name: e.actor.name, prev: e.prev?.id ?? null });
      else if (e.type === 'knock') this.events.push({ k: 'kb', to: e.target.id, vx: r2(e.vx), vz: r2(e.vz), vy: r2(e.vy) });
    }
    if (++this.tickN % SNAP_EVERY) return;
    const a = sim.actors.map((o) => [
      o.id,
      o.name,
      o.char.heroId,
      r2(o.x),
      r2(o.body.y),
      r2(o.z),
      r2(o.yaw),
      Math.ceil(o.health),
      o.alive ? 1 : 0,
      sim.isCloaked(o) ? 1 : 0,
      r2(o.moving || 0),
      o.kills,
      o.deaths,
      o.char.color || o.char.accent,
      o.weapon || o.char.weapon || 'rifle',
      r2(o.pitch || 0),
      o.team ?? -1,
      o.crouch ? 1 : 0,
      o.remote ? o.ping ?? 0 : null,
      o.remote ? 1 : 0,
      Math.floor(o.ult || 0),
    ]);
    for (const e of this.events) {
      if (e.k === 'shot') {
        const rp = (p) => ({ x: r2(p.x), y: r2(p.y), z: r2(p.z) });
        e.o = rp(e.o);
        e.e = Array.isArray(e.e) ? e.e.map(rp) : rp(e.e);
      }
    }
    const m = { host: this.hostId, bots: this.botCount, vote: this.vote ? { options: this.vote.options, counts: this.voteCounts() } : null, prop: this.proposal ? { map: this.proposal.map, mode: this.proposal.mode, by: this.proposal.by, name: this.proposal.byName, ...this.proposalTally(), left: Math.max(0, Math.ceil((this.proposal.endsAt - Date.now()) / 1000)) } : null, mode: this.mode, map: this.map, limit: MODES[this.mode].online, ts: sim.teamScore, pts: sim.points.map((p) => [p.owner ?? -1, Math.round(p.prog), p.n[0] && p.n[1] ? 1 : 0]), hunter: sim.hunter?.id ?? null, flags: sim.flags.map((f) => [f.state, r2(f.x), r2(f.y), r2(f.z), f.carrier?.id ?? null]), winnerTeam: mt.winnerTeam ?? null, left: Math.max(0, Math.round(mt.endsAt - sim.now)), over: mt.over, winner: mt.winner, winnerId: mt.winnerId, awards: mt.over ? mt.awards : null, restartIn: mt.over ? Math.max(0, Math.ceil(mt.restartAt - sim.now)) : 0 };
    const msg = JSON.stringify({ t: 'snap', a, ev: this.events, n: this.clients.size, m });
    this.events = [];
    for (const ws of this.clients.keys()) if (ws.readyState === 1) ws.send(msg);
  }
}

// ---------------------------------------------------------------- sockets
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });
// drop connections that stopped answering (lost Wi-Fi, closed laptop) so their slot frees up
setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.alive === false) {
      ws.terminate();
      continue;
    }
    ws.alive = false;
    ws.ping();
  }
}, 10000);

wss.on('connection', (ws) => {
  ws.alive = true;
  ws.on('pong', () => (ws.alive = true));
  let room = null;
  let me = null;
  ws.on('message', (data) => {
    let m;
    try {
      m = JSON.parse(data);
    } catch {
      return;
    }
    if (m.t === 'join' && !room) {
      const code = cleanCode(m.room);
      room = rooms.get(code);
      if (!room) {
        room = new Room(code, m.bots ?? 0, m.map, m.mode);
        rooms.set(code, room);
      }
      me = room.join(ws, m.name, m.hero);
      if (!me) room = rooms.get(code) && room.clients.size ? room : null;
      return;
    }
    if (m.t === 'ping') {
      if (Number.isFinite(m.c)) ws.send(JSON.stringify({ t: 'pong', c: m.c }));
      return;
    }
    if (room && me) room.onMessage(me, m);
  });
  ws.on('close', () => room?.leave(ws));
});

server.listen(PORT, () => console.log(`Phaseline server on http://localhost:${PORT}`));
