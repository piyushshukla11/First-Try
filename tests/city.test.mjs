// Outdoor map checks (the city and the docks): every street, interior and roof is reachable; every stair can be climbed and
// descended on foot; a bot can walk from the street onto every roof and back; team spawns are split.
import { getMap, MAPS } from '../src/game/maps.js';
import { GameSim } from '../src/game/sim.js';
import { makeBody, stepBody } from '../src/game/actors/body.js';
import { toWorld, STAIR_PATH_UP, STAIR_PATH_DOWN } from '../src/game/layout/stairs.js';
import { STOREY } from '../src/game/constants.js';

let failures = 0;
const fail = (m) => (failures++, console.log(`FAIL: ${m}`));
for (const id of Object.keys(MAPS).filter((m) => MAPS[m].outdoor)) check(id);
console.log(failures ? `\n${failures} FAILURE(S)` : '\noutdoor maps: all checks passed');
process.exit(failures ? 1 : 0);

function check(mapId) {
console.log(`\n=== ${mapId} ===`);
const t0 = Date.now();
const { world, nav } = getMap(mapId);
console.log(`${mapId} built in ${Date.now() - t0} ms: ${world.city.buildings.length} buildings, ${world.city.props.length} props, ${world.city.solids.length} closed blocks`);
const g = world.grid;

for (const f of world.floors) {
  let n = 0;
  for (const v of f.reach) n += v;
  console.log(`L${f.level} ${f.info.name.padEnd(9)} colliders=${f.colliders.length} walkable=${((n * g.cell * g.cell) | 0)} m2 unreachable-cells=${f.unreachable}`);
  if (f.unreachable > 0) fail(`L${f.level}: ${f.unreachable} cells cannot be reached`);
}

// every room of every building (and every roof) has reachable floor
const reachableIn = (L, r) => {
  for (let x = r.x0 + 0.1; x < r.x1; x += 0.2) for (let z = r.z0 + 0.1; z < r.z1; z += 0.2) if (world.isFree(L, x, z)) return true;
  return false;
};
for (const b of world.city.buildings) {
  for (const r of b.rooms) if (!reachableIn(0, r)) fail(`${b.name}: ${r.name} cannot be reached`);
  if (!reachableIn(1, b.roofRoom)) fail(`${b.name}: roof cannot be reached`);
}

// walk each stair up and down
function walk(body, pts, st) {
  for (const [u, v] of pts) {
    const p = toWorld(st, u, v);
    for (let k = 0; k < 600; k++) {
      const dx = p.x - body.x;
      const dz = p.z - body.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.12) break;
      const s = Math.min(3.2, d * 8);
      stepBody(world, body, (dx / d) * s, (dz / d) * s, 1 / 60);
    }
  }
}
for (const st of world.stairs) {
  const start = toWorld(st, ...STAIR_PATH_UP[0]);
  const b = makeBody(start.x, 0, start.z);
  walk(b, STAIR_PATH_UP, st);
  if (Math.abs(b.y - STOREY) > 0.01) fail(`${st.id} stair up: ended at y=${b.y.toFixed(2)}`);
  walk(b, [[-1.5, 1.4]], st);
  const out = toWorld(st, -1.5, 1.4);
  if (Math.hypot(b.x - out.x, b.z - out.z) > 0.2 || Math.abs(b.y - STOREY) > 0.01) fail(`${st.id}: could not step out onto the roof`);
  if (!world.isFree(1, out.x, out.z)) fail(`${st.id}: the roof outside the bulkhead is not walkable`);
  const top = toWorld(st, ...STAIR_PATH_DOWN[0]);
  const b2 = makeBody(top.x, STOREY, top.z);
  walk(b2, STAIR_PATH_DOWN, st);
  if (Math.abs(b2.y) > 0.01) fail(`${st.id} stair down: ended at y=${b2.y.toFixed(2)}`);
}
console.log(`stairs: ${world.stairs.length} walked up and down`);

// a bot walks from the avenue onto every roof, then to the next roof (down, across, up)
let seed = 99;
Math.random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const sim = new GameSim(world, nav);
sim.setBattle(true, 1);
sim.player.alive = false;
sim.player.respawnAt = Infinity;
const bot = sim.bots[0];
bot.health = 1e9;
bot.brain.perceive = () => {};
Object.assign(bot.body, { x: world.floors[0].spawn[0], y: 0, z: world.floors[0].spawn[1] });
const tw0 = Date.now();
for (const b of world.city.buildings) {
  const tx = (b.x0 + b.x1) / 2;
  const tz = (b.z0 + b.z1) / 2;
  const goal = world.nearestFree(1, tx, tz);
  bot.brain.wander = () => {};
  bot.brain.planRoute(1, goal.x, goal.z);
  let ok = false;
  for (let k = 0; k < 90 * 30; k++) {
    sim.update(1 / 30);
    sim.drainEvents();
    if (world.floorOf(bot.body.y) === 1 && Math.hypot(bot.x - goal.x, bot.z - goal.z) < 1.2) {
      ok = true;
      break;
    }
    if (!bot.brain.route.length && !bot.brain.step) bot.brain.planRoute(1, goal.x, goal.z);
  }
  if (!ok) fail(`bot could not reach the roof of ${b.name} (stuck at ${bot.x.toFixed(1)}, ${bot.body.y.toFixed(1)}, ${bot.z.toFixed(1)})`);
}
console.log(`bot toured all ${world.city.buildings.length} roofs in ${Date.now() - tw0} ms (${sim.now.toFixed(0)} s of game time)`);

// team spawns: red in the west half, blue in the east half, never inside a building
for (const team of [0, 1]) {
  for (let k = 0; k < 40; k++) {
    const p = world.spawnPoint(team);
    if (team === 0 ? p.x > -27 : p.x < 27) fail(`team ${team} spawn on the wrong side (${p.x.toFixed(1)}, ${p.z.toFixed(1)})`);
    if (world.roomAt(0, p.x, p.z)?.indoor) fail(`team ${team} spawn inside a building`);
    if (!world.isFree(p.level, p.x, p.z)) fail('spawn not on a free cell');
  }
}
}
