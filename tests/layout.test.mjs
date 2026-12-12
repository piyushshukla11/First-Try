// Acceptance checks for the generated building (run: npm test).
import { World } from '../src/game/world/world.js';
import { bedroomsFromName } from '../src/game/layout/plan.js';
import { NX, NZ, STOREY, ST } from '../src/game/constants.js';
import { STAIRS, toWorld, STAIR_PATH_UP, STAIR_PATH_DOWN } from '../src/game/layout/stairs.js';
import { makeBody, stepBody } from '../src/game/actors/body.js';

let failures = 0;
const fail = (m) => {
  failures++;
  console.log('  FAIL', m);
};

const t0 = Date.now();
const world = new World();
console.log(`built ${world.levels} levels in ${Date.now() - t0} ms`);

for (const f of world.floors) {
  const reachedRooms = new Set();
  for (let c = 0; c < NX * NZ; c++) if (f.reach[c] && f.lab[c] >= 0) reachedRooms.add(f.lab[c]);
  const missing = f.rooms.filter((r, i) => !reachedRooms.has(i));
  console.log(`L${f.level} ${f.info.name.padEnd(13)} rooms=${String(f.rooms.length).padStart(3)} doors=${String(f.doors.length).padStart(3)} furniture=${String(f.furniture.length).padStart(3)} unreachable-cells=${f.unreachable}`);
  for (const l of f.log) console.log('     fix:', l);
  if (f.unreachable) fail(`L${f.level}: ${f.unreachable} free cells cannot be reached`);
  for (const r of missing) fail(`L${f.level}: room "${r.name}" (${r.id}) cannot be entered`);
  // flats contain the bedrooms their names promise
  const flats = new Map();
  for (const r of f.rooms) if (r.flat) flats.set(r.flat, r.unit);
  for (const [id, unit] of flats) {
    const beds = f.rooms.filter((r) => r.flat === id && r.type === 'bedroom').length;
    const want = bedroomsFromName(unit);
    if (beds !== want) fail(`L${f.level}: ${unit} has ${beds} bedrooms, expected ${want}`);
    const kinds = new Set(f.rooms.filter((r) => r.flat === id).map((r) => r.name));
    for (const k of ['Living / Dining', 'Kitchen', 'Master Bedroom', 'En-suite', 'Bathroom']) if (!kinds.has(k)) fail(`${unit} lacks ${k}`);
  }
  // hotel rooms get an en-suite
  for (const r of f.rooms.filter((x) => x.type === 'hotel')) {
    if (!f.rooms.some((x) => x.parent === r.id && x.name === 'En-suite')) fail(`${r.name} lacks en-suite`);
  }
  // spawn is free
  if (!world.isFree(f.level, 0, -5)) fail(`L${f.level}: spawn not free`);
}

// every staircase: climb every storey, and descend it again, by walking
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
for (const st of STAIRS) {
  for (let n = 0; n < world.roof; n++) {
    const start = toWorld(st, STAIR_PATH_UP[0][0], STAIR_PATH_UP[0][1]);
    const b = makeBody(start.x, n * STOREY, start.z);
    walk(b, STAIR_PATH_UP, st);
    const want = (n + 1) * STOREY;
    if (Math.abs(b.y - want) > 0.01) fail(`stair ${st.id} up from L${n}: ended at y=${b.y.toFixed(2)}, expected ${want.toFixed(2)}`);
    // step off at the top: walk out of the stair onto the floor
    const out = toWorld(st, -1.5, 1.4);
    walk(b, [[-1.5, 1.4]], st);
    if (Math.hypot(b.x - out.x, b.z - out.z) > 0.2 || Math.abs(b.y - want) > 0.01) fail(`stair ${st.id}: could not step off at L${n + 1}`);
    const b2 = makeBody(toWorld(st, ...STAIR_PATH_DOWN[0]).x, want, toWorld(st, ...STAIR_PATH_DOWN[0]).z);
    walk(b2, STAIR_PATH_DOWN, st);
    if (Math.abs(b2.y - n * STOREY) > 0.01) fail(`stair ${st.id} down to L${n}: ended at y=${b2.y.toFixed(2)}`);
  }
}
console.log(`stairs: ${STAIRS.length} shafts x ${world.roof} storeys walked up and down`);
console.log(failures ? `\n${failures} FAILURE(S)` : '\nlayout: all checks passed');
process.exit(failures ? 1 : 0);
