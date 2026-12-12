// Every ability does what its description says (on the city map, team deathmatch, bots frozen).
import { getMap } from '../src/game/maps.js';
import { GameSim } from '../src/game/sim.js';
import { HEROES } from '../src/game/actors/characters.js';
import { POWERS, active, ULT_MAX } from '../src/game/actors/powers.js';
import { stepBody } from '../src/game/actors/body.js';

let failures = 0;
const ok = (c, m) => (c ? console.log(`ok   ${m}`) : (failures++, console.log(`FAIL: ${m}`)));
const { world, nav } = getMap('city');

// a fresh scene: you (Red) plus one Red teammate and two Blue enemies, nobody moving by themselves
function scene() {
  const sim = new GameSim(world, nav);
  sim.setBattle(true, 3, { mode: 'tdm' });
  const [you, ...bots] = sim.actors;
  for (const b of bots) b.brain.update = () => {};
  const mate = bots.find((b) => b.team === you.team);
  const [e1, e2] = bots.filter((b) => b.team !== you.team);
  const put = (a, x, z, yaw = 0, y = 0) => {
    Object.assign(a.body, { x, y, z, vy: 0, grounded: true, lvx: 0, lvz: 0 });
    a.yaw = yaw;
    a.alive = true;
    a.health = 100;
    a.spawnedAt = -99;
  };
  const as = (a, heroId) => {
    sim.setHero(a, heroId);
    a.ult = ULT_MAX;
  };
  const run = (sec) => {
    for (let k = 0; k < sec * 60; k++) {
      sim.update(1 / 60);
      for (const a of sim.actors) if (a.alive) stepBody(sim.world, a.body, 0, 0, 1 / 60);
    }
  };
  // open ground in the market square
  put(you, 0, -12, 0);
  put(mate, -3, -12, 0);
  put(e1, 0, -15.5, Math.PI);
  put(e2, 0, -8, 0);
  return { sim, you, mate, e1, e2, put, as, run };
}

ok(HEROES.length === 6 && HEROES.every((h) => h.abilities.length === 2 && POWERS[h.ult]?.ult), 'six characters, each with two abilities and an ultimate');

{
  const { sim, you, e1, as } = scene();
  as(you, 'lumen');
  you.ult = 10;
  ok(!sim.useAbility(you, 'overwatch'), 'an ultimate cannot be used before it is charged');
  sim.damage(e1, you, 40);
  ok(you.ult > 10 + 40 * 0.4, 'dealing damage charges the ultimate');
  ok(sim.useAbility(you, 'pulse') && sim.spottedFor(you, e1) && !sim.spottedFor(you, you), 'Pulse reveals enemies to your team');
  you.ult = ULT_MAX;
  ok(sim.useAbility(you, 'overwatch') && active(sim.actors.find((a) => a !== you && a.team === you.team), 'xray', sim.now), 'Overwatch gives your teammates X-Ray');
  ok(you.ult === 0, 'using an ultimate empties the charge');
  ok(!sim.useAbility(you, 'pulse'), 'abilities have cooldowns');
}
{
  const { sim, you, as, put } = scene();
  as(you, 'shade');
  put(you, 0, -12, Math.PI); // facing south, open pavement ahead
  sim.useAbility(you, 'veil');
  ok(active(you, 'phase', sim.now) && sim.isCloaked(you), 'Veilwalk: phase and cloak together');
  const z0 = you.z;
  sim.useAbility(you, 'blink');
  ok(Math.abs(you.z - z0) > 6, 'Blink moves you forward');
}
{
  const { sim, you, e1, as, run } = scene();
  as(you, 'magpie');
  sim.useAbility(you, 'cloak');
  sim.fireRay(you, { x: you.x, y: 1.6, z: you.z }, { x: 0, y: 0, z: -1 }, 1, 1, 'rifle');
  ok(!sim.isCloaked(you), 'firing breaks Cloak');
  sim.useAbility(you, 'vanish');
  sim.fireRay(you, { x: you.x, y: 1.6, z: you.z }, { x: 0, y: 0, z: -1 }, 1, 1, 'rifle');
  ok(sim.isCloaked(you), 'firing does not break Vanish');
  you.powers.decoy.readyAt = 0;
  sim.useAbility(you, 'decoy');
  ok(sim.decoys.length === 1, 'Decoy spawns a copy');
  run(0.5);
  const d = sim.decoys[0];
  ok(Math.hypot(d.x - you.x, d.z - you.z) > 1.5, 'the decoy runs off');
  const dir = { x: d.x - e1.x, y: 0, z: d.z - e1.z };
  const n = Math.hypot(dir.x, dir.z);
  sim.fireRay(e1, { x: e1.x, y: d.body.y + 1.2, z: e1.z }, { x: dir.x / n, y: 0, z: dir.z / n }, 30, 60, 'rifle');
  run(0.05);
  ok(sim.decoys.length === 0, 'a decoy pops when shot');
}
{
  const { sim, you, e1, as, run } = scene();
  as(you, 'bulwark');
  sim.useAbility(you, 'barrier'); // facing north: a wall 2.2 m ahead, across the line to e1
  ok(sim.walls.length === 1, 'Barrier raises a wall');
  const hit = sim.fireRay(e1, { x: e1.x, y: 1.4, z: e1.z }, { x: 0, y: 0, z: 1 }, 30, 60, 'rifle');
  ok(!hit.hit && you.health === 100, 'the wall stops bullets');
  const p = { x: you.x, y: 0, z: you.z - 2.2 };
  sim.world.collide(p);
  ok(Math.abs(p.z - (you.z - 2.2)) > 0.1, 'the wall stops people');
  sim.useAbility(you, 'fortify');
  sim.damage(you, e1, 50);
  ok(Math.abs(you.health - 70) < 0.01, 'Fortify takes 40% off damage');
  sim.useAbility(you, 'bunker');
  ok(sim.walls.length === 5, 'Bunker raises four more walls');
  run(POWERS.barrier.life + 0.1);
  ok(sim.walls.length === 0, 'the walls come down again');
}
{
  const { sim, you, mate, e1, e2, as, put, run } = scene();
  as(you, 'kestrel');
  put(e1, 0, -16, Math.PI);
  sim.useAbility(you, 'shockwave');
  ok(e1.health < 100 && e2.health === 100 && mate.health === 100, 'Shockwave hits the enemy in front only (not behind, not a teammate)');
  run(0.3);
  ok(e1.z < -16.5, 'and throws them back');
  // Leap onto the Corner Café roof from the pavement in front of it
  put(you, -50, -4.5, 0);
  sim.useAbility(you, 'leap');
  for (let k = 0; k < 150; k++) {
    sim.update(1 / 60);
    stepBody(sim.world, you.body, 0, 0, 1 / 60);
  }
  ok(world.floorOf(you.body.y) === 1 && world.roomAt(1, you.x, you.z)?.type === 'roof', `Leap reaches a roof (landed at y=${you.body.y.toFixed(2)})`);
  // Skyfall: up, then a slam where you land
  put(you, 0, -12, 0);
  put(e1, 0, -14, 0);
  e1.health = 100;
  sim.useAbility(you, 'skyfall');
  run(2.5);
  ok(e1.health < 60, `Skyfall slams nearby enemies (enemy at ${e1.health.toFixed(0)} HP)`);
}
{
  const { sim, you, mate, e2, as, run } = scene();
  as(you, 'mender');
  for (const a of [you, mate, e2]) {
    a.health = 40;
    a.lastDamageAt = sim.now; // no natural regeneration during the check
  }
  sim.useAbility(you, 'mend');
  run(1);
  ok(you.health > 50 && mate.health > 40 && e2.health === 40, 'Mend heals you and teammates in the field, not enemies');
  sim.useAbility(you, 'haste');
  ok(active(you, 'haste', sim.now) && active(mate, 'haste', sim.now) && !active(e2, 'haste', sim.now), 'Haste speeds up you and nearby teammates');
  mate.health = 10;
  sim.useAbility(you, 'lifeline');
  ok(mate.health === 100 && active(mate, 'fortify', sim.now), 'Lifeline heals teammates to full and fortifies them');
}
{
  // replaying someone else's ability (online) creates the same walls but never deals damage
  const { sim, you, e1, as, put } = scene();
  as(e1, 'kestrel');
  put(you, 0, -14, 0);
  sim.useAbility(e1, 'shockwave', { replica: true, at: { x: e1.x, y: 0, z: e1.z, yaw: e1.yaw } });
  ok(you.health === 100, 'a replayed Shockwave does no damage (the server decides that)');
  as(e1, 'bulwark');
  sim.useAbility(e1, 'barrier', { replica: true, at: { x: 5, y: 0, z: -20, yaw: 0 } });
  ok(sim.walls.length === 1, 'a replayed Barrier raises the same wall');
}

{
  // invisibility beats X-Ray and Pulse: only getting very close gives you away
  const { sim, you, e1, as, put } = scene();
  as(you, 'magpie');
  as(e1, 'lumen');
  put(e1, 0, -20, Math.PI); // 8 m north of you, facing you
  sim.useAbility(e1, 'xray');
  e1.brain.perceive(sim.now);
  ok(e1.brain.target === you, 'a bot with X-Ray sees you when you are not invisible');
  e1.brain.target = null;
  sim.useAbility(you, 'cloak');
  e1.brain.perceive(sim.now);
  ok(e1.brain.target !== you, 'X-Ray does not show an invisible enemy');
  you.spotted = { until: sim.now + 3, by: sim.sideOf(e1) };
  e1.brain.perceive(sim.now);
  ok(e1.brain.target !== you && !sim.spottedFor(e1, you), 'nor does a Pulse');
  put(e1, 0, -14, Math.PI);
  e1.brain.perceive(sim.now);
  ok(e1.brain.target === you, 'but a bot 2 m away notices you');
}

// grenades and loadouts
{
  const { sim, you, mate, e1, put, run } = scene();
  put(you, 0, -26, 0);
  put(mate, -2, -12, 0);
  put(e1, 2, -12, 0);
  sim.throwGrenade(you, 'frag', { x: 1, y: 1.5, z: -16 }, { x: 0.3, y: 2, z: 2.5 });
  run(3);
  ok(e1.health < 60 && mate.health === 100, `a frag hurts enemies near it but not teammates (enemy at ${e1.health.toFixed(0)} HP)`);
  put(e1, 6, -12, Math.PI); // facing +z (toward the flash)
  const e2 = sim.actors.find((a) => a !== e1 && a.team === e1.team);
  put(e2, -6, -12, 0); // facing -z (away)
  sim.throwGrenade(you, 'flash', { x: 0, y: 1.2, z: -5 }, { x: 0, y: 0, z: 0.5 });
  run(1.6);
  const left = (a) => (a.fx?.blind ?? 0) - sim.now;
  ok(left(e1) > 1 && left(e1) > left(e2) * 2, `a flash blinds whoever looks at it much longer (${left(e1).toFixed(1)} s vs ${Math.max(0, left(e2)).toFixed(1)} s)`);
}
{
  const { Arsenal, loadoutIds, recoilKick } = await import('../src/game/actors/weapons.js');
  const arms = new Arsenal(loadoutIds('shotgun'), 'flash');
  ok(arms.ids.join() === 'shotgun,pistol' && arms.grenades === 2, 'a loadout is one main gun, the pistol and two grenades');
  arms.grenades = 0;
  ok(arms.topUp() && arms.grenades === 2, 'an ammo crate gives the grenades back');
  const a = [0, 1, 2, 3, 8].map((n) => recoilKick('rifle', n));
  const b = [0, 1, 2, 3, 8].map((n) => recoilKick('rifle', n));
  ok(JSON.stringify(a) === JSON.stringify(b) && a[0].pitch > a[4].pitch, 'recoil follows the same pattern every burst and settles after the first shots');
}

console.log(failures ? `\n${failures} FAILURE(S)` : '\nabilities: all checks passed');
process.exit(failures ? 1 : 0);
