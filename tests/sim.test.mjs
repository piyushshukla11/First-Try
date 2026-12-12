// Headless battle on every map and mode: bots roam the whole map, change storeys and fight.
// Checks they never get stuck, never end up inside walls, never leave the map, and (team
// deathmatch) never kill a teammate.
//   node tests/sim.test.mjs [map] [mode]     (default: every map, both modes)
import { getMap, MAP_IDS } from '../src/game/maps.js';
import { GameSim } from '../src/game/sim.js';

const [argMap, argMode] = process.argv.slice(2);
const runs = [];
for (const m of argMap ? [argMap] : MAP_IDS) for (const mode of argMode ? [argMode] : ['ffa', 'tdm', 'dom', 'ctf', 'hunt']) runs.push([m, mode]);
let totalFails = 0;
for (const [mapId, mode] of runs) totalFails += run(mapId, mode);
console.log(totalFails ? `${totalFails} FAILURE(S)` : 'sim: all checks passed');
process.exit(totalFails ? 1 : 0);

function run(mapId, mode) {
console.log(`\n=== ${mapId} · ${mode} ===`);
let seed = 12345;
Math.random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

const t0 = Date.now();
const { world, nav } = getMap(mapId);
console.log(`world + nav ready in ${Date.now() - t0} ms`);
const HX = world.hx;
const HZ = world.hz;
const sim = new GameSim(world, nav);
sim.setBattle(true, 8, { mode });
sim.player.alive = false; // spectate: bots fight each other
sim.player.respawnAt = Infinity;
if (mode === 'hunt' && sim.hunter === sim.player) sim.makeHunter(sim.bots[0]);
let hunters = 0;
let preyKills = 0;
let badHp = 0;

const dt = 1 / 30;
const SECONDS = 240;
const levelsVisited = new Map(sim.bots.map((b) => [b, new Set()]));
const track = new Map(sim.bots.map((b) => [b, { x: b.x, z: b.z, t: 0, idle: 0 }]));
let stuckEvents = 0;
let insideWall = 0;
let outside = 0;
let floorChanges = 0;
let kills = 0;
let scored = 0; // kills by someone else (blowing yourself up doesn't score)
let shots = 0;
let friendly = 0;
let captures = 0;
const flagEvents = {};
const lastLevel = new Map(sim.bots.map((b) => [b, world.floorOf(b.body.y)]));
let worstStall = 0;
const tStart = Date.now();

for (let k = 0; k < SECONDS / dt; k++) {
  sim.update(dt);
  for (const e of sim.drainEvents()) {
    if (e.type === 'kill') {
      kills++;
      if (e.attacker && e.attacker !== e.target) scored++;
      if (mode === 'hunt' && e.attacker && e.attacker !== e.target && e.attacker !== sim.hunter && e.target !== sim.hunter) preyKills++;
      if (mode !== 'ffa' && mode !== 'hunt' && e.attacker && e.attacker !== e.target && e.attacker.team === e.target.team) friendly++;
    }
    if (e.type === 'shot') shots++;
    if (e.type === 'hunter') hunters++;
    if (e.type === 'point' && e.team != null) captures++;
    if (e.type === 'flag') flagEvents[e.what] = (flagEvents[e.what] || 0) + 1;
  }
  if (mode === 'hunt') for (const a of sim.actors) if (a.alive && a.health > sim.maxHp(a) + 0.01) badHp++;
  for (const b of sim.bots) {
    if (!b.alive) {
      track.get(b).t = sim.now;
      continue;
    }
    const L = world.floorOf(b.body.y);
    levelsVisited.get(b).add(L);
    if (L !== lastLevel.get(b) && !b.riding) {
      floorChanges++;
      lastLevel.set(b, L);
    }
    if (b.x < -HX || b.x > HX || b.z < -HZ || b.z > HZ || b.body.y < -0.01) outside++;
    if (b.body.phase) continue; // walking through walls on purpose (Phase)
    const probe = { x: b.x, y: b.body.y, z: b.z };
    world.collide(probe);
    if (Math.hypot(probe.x - b.x, probe.z - b.z) > 0.05) {
      insideWall++;
      console.log(`  inside wall: ${b.name} at (${b.x.toFixed(2)}, ${b.body.y.toFixed(2)}, ${b.z.toFixed(2)}) -> (${probe.x.toFixed(2)}, ${probe.z.toFixed(2)}) phase=${b.body.phase} step=${b.brain.step?.kind}`);
    }
    const tr = track.get(b);
    // how far the bot got from where the window started (walking away and back is not a stall)
    tr.far = Math.max(tr.far || 0, Math.hypot(b.x - tr.x, b.z - tr.z) + Math.abs(b.body.y - (tr.y ?? b.body.y)));
    if (sim.now - tr.t >= 8) {
      const moved = tr.far;
      tr.far = 0;
      const fighting = b.brain.targetVisible;
      if (moved < 0.5 && !fighting && !b.riding) {
        stuckEvents++;
        console.log(`  stall: ${b.name} at (${b.x.toFixed(1)}, ${b.body.y.toFixed(1)}, ${b.z.toFixed(1)}) step=${b.brain.step?.kind} riding=${!!b.riding} vy=${b.body.vy.toFixed(2)} grounded=${b.body.grounded} target=${b.brain.target?.name} tv=${b.brain.targetVisible} slam=${b.slam} lv=${b.body.lvx?.toFixed(1)}`);
      }
      worstStall = Math.max(worstStall, moved < 0.5 ? 8 : 0);
      Object.assign(tr, { x: b.x, z: b.z, y: b.body.y, t: sim.now });
    }
  }
}

const allLevels = new Set();
for (const s of levelsVisited.values()) s.forEach((l) => allLevels.add(l));
console.log(`simulated ${SECONDS}s with ${sim.bots.length} bots in ${Date.now() - tStart} ms`);
console.log(`levels visited: ${[...allLevels].sort((a, b) => a - b).join(',')}  floor changes: ${floorChanges}  shots: ${shots}  kills: ${kills}`);
console.log(`stalls: ${stuckEvents}  inside-wall frames: ${insideWall}  outside-building frames: ${outside}`);
for (const b of sim.bots) console.log(`  ${b.name.padEnd(7)} ${b.team == null ? '' : ['red ', 'blue'][b.team]} K ${b.kills}  D ${b.deaths}  levels ${[...levelsVisited.get(b)].sort().join(',')}`);
if (mode === 'tdm') console.log(`team score: red ${sim.teamScore[0]} · blue ${sim.teamScore[1]}  friendly kills: ${friendly}`);

let fails = 0;
// (Hunt pulls everyone to wherever the Hunter is, and capture the flag to the two flags' storeys, so
// allow those to miss one storey)
if (allLevels.size < world.levels - ((mode === 'hunt' || mode === 'ctf') && world.levels > 2 ? 1 : 0)) (fails++, console.log('FAIL: bots did not reach every level'));
if (stuckEvents > 2) (fails++, console.log('FAIL: bots got stuck'));
if (insideWall > 0) (fails++, console.log('FAIL: bots inside walls'));
if (outside > 0) (fails++, console.log('FAIL: bots left the building'));
if (kills === 0) (fails++, console.log('FAIL: no fights happened'));
if (friendly > 0) (fails++, console.log('FAIL: teammates killed each other'));
if (mode === 'tdm' && sim.teamScore[0] + sim.teamScore[1] !== scored) (fails++, console.log('FAIL: team score does not add up'));
if (mode === 'dom') {
  console.log(`points: ${sim.points.map((p) => `${p.id}=${p.owner == null ? '-' : ['red', 'blue'][p.owner]}`).join(' ')}  score red ${sim.teamScore[0]} · blue ${sim.teamScore[1]}  captures: ${captures}`);
  if (captures < 3) (fails++, console.log('FAIL: bots did not fight over the points'));
  if (sim.teamScore[0] + sim.teamScore[1] < 30) (fails++, console.log('FAIL: points did not score'));
}
if (mode === 'ctf') {
  console.log(`flags: ${JSON.stringify(flagEvents)}  captures red ${sim.teamScore[0]} · blue ${sim.teamScore[1]}`);
  if (!flagEvents.taken) (fails++, console.log('FAIL: nobody took a flag'));
  if (!(sim.teamScore[0] + sim.teamScore[1] > 0) && !flagEvents.returned) (fails++, console.log('FAIL: flags were never captured or returned'));
}
if (mode === 'hunt') {
  console.log(`hunter changes: ${hunters}  prey-on-prey kills: ${preyKills}  hunter now: ${sim.hunter?.name} (${sim.hunter?.health.toFixed(0)} HP)`);
  if (hunters < 3) (fails++, console.log('FAIL: the Hunter role did not change hands'));
  if (preyKills > 0) (fails++, console.log('FAIL: prey killed each other'));
  if (badHp > 0) (fails++, console.log('FAIL: health above the maximum'));
}
if (mode !== 'ffa' && mode !== 'hunt' && Math.abs(sim.bots.filter((b) => b.team === 0).length - sim.bots.filter((b) => b.team === 1).length) > 1) (fails++, console.log('FAIL: teams are unbalanced'));
return fails;
}
