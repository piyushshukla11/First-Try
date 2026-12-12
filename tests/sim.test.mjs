// Headless battle: bots roam the whole building, change floors and fight each other.
// Checks they never get stuck, never end up inside walls and never fall out of the building.
import { World } from '../src/game/world/world.js';
import { Nav } from '../src/game/world/nav.js';
import { GameSim } from '../src/game/sim.js';
import { STOREY, HX, HZ } from '../src/game/constants.js';

let seed = 12345;
Math.random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

const world = new World();
const t0 = Date.now();
const nav = new Nav(world);
console.log(`nav grids built in ${Date.now() - t0} ms`);
const sim = new GameSim(world, nav);
sim.setBattle(true, 8);
sim.player.alive = false; // spectate: bots fight each other
sim.player.respawnAt = Infinity;

const dt = 1 / 30;
const SECONDS = 240;
const levelsVisited = new Map(sim.bots.map((b) => [b, new Set()]));
const track = new Map(sim.bots.map((b) => [b, { x: b.x, z: b.z, t: 0, idle: 0 }]));
let stuckEvents = 0;
let insideWall = 0;
let outside = 0;
let floorChanges = 0;
let kills = 0;
let shots = 0;
const lastLevel = new Map(sim.bots.map((b) => [b, world.floorOf(b.body.y)]));
let worstStall = 0;
const tStart = Date.now();

for (let k = 0; k < SECONDS / dt; k++) {
  sim.update(dt);
  for (const e of sim.drainEvents()) {
    if (e.type === 'kill') kills++;
    if (e.type === 'shot') shots++;
  }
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
    const probe = { x: b.x, y: b.body.y, z: b.z };
    world.collide(probe);
    if (Math.hypot(probe.x - b.x, probe.z - b.z) > 0.05) insideWall++;
    const tr = track.get(b);
    if (sim.now - tr.t >= 8) {
      const moved = Math.hypot(b.x - tr.x, b.z - tr.z) + Math.abs(b.body.y - (tr.y ?? b.body.y));
      const fighting = b.brain.targetVisible;
      if (moved < 0.5 && !fighting && !b.riding) {
        stuckEvents++;
        console.log(`  stall: ${b.name} at (${b.x.toFixed(1)}, ${b.body.y.toFixed(1)}, ${b.z.toFixed(1)}) step=${b.brain.step?.kind}`);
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
for (const b of sim.bots) console.log(`  ${b.name.padEnd(7)} K ${b.kills}  D ${b.deaths}  levels ${[...levelsVisited.get(b)].sort().join(',')}`);

let fails = 0;
if (allLevels.size < world.levels) (fails++, console.log('FAIL: bots did not reach every level'));
if (stuckEvents > 2) (fails++, console.log('FAIL: bots got stuck'));
if (insideWall > 0) (fails++, console.log('FAIL: bots inside walls'));
if (outside > 0) (fails++, console.log('FAIL: bots left the building'));
if (kills === 0) (fails++, console.log('FAIL: no fights happened'));
console.log(fails ? `${fails} FAILURE(S)` : 'sim: all checks passed');
process.exit(fails ? 1 : 0);
