// Career XP / levels and key rebinding (pure logic; the browser stores the results).
import { levelOf, xpForLevel, createTally, addKill, addDeath, addObjective, XP } from '../src/game/profile.js';
import { bindingsFor, rebind, codeMap, keyName } from '../src/game/controls.js';

let failures = 0;
const ok = (c, m) => (c ? console.log(`ok   ${m}`) : (failures++, console.log(`FAIL: ${m}`)));

ok(levelOf(0).level === 1 && levelOf(xpForLevel(1)).level === 2 && levelOf(xpForLevel(1) - 1).level === 1, 'levels start at 1 and go up when the XP for a level is reached');
ok(xpForLevel(10) > xpForLevel(2), 'later levels need more XP');
ok(levelOf(0).rank === 'Recruit' && levelOf(60000).rank !== 'Recruit', 'ranks rise with level');
const t = createTally('lumen');
addKill(t, false);
addKill(t, true);
addKill(t, false);
addDeath(t);
addKill(t, false);
addObjective(t, 'flag');
ok(t.kills === 4 && t.headshots === 1 && t.deaths === 1, 'a match tally counts kills, headshots and deaths');
ok(t.bestStreak === 3 && t.streak === 1, 'a death ends a streak; the best one is kept');
ok(t.xp === 4 * XP.kill + XP.head + XP.flag, 'XP adds up from kills, headshots and objectives');

const def = bindingsFor({});
ok(def.forward.includes('KeyW') && def.jump[0] === 'Space', 'default keys');
const k1 = rebind({}, 'jump', 'KeyF');
ok(bindingsFor(k1).jump[0] === 'KeyF', 'an action can be given a new key');
const k2 = rebind({}, 'reload', 'KeyG'); // G was the grenade key
ok(bindingsFor(k2).reload[0] === 'KeyG' && !bindingsFor(k2).grenade.includes('KeyG'), 'taking a key from another action unbinds it there');
ok(codeMap(bindingsFor(k2)).get('KeyG').join() === 'reload', 'each key does one thing');
ok(keyName('KeyW') === 'W' && keyName('Digit5') === '5' && keyName('ShiftLeft') === 'Shift', 'key names are readable');

console.log(failures ? `\n${failures} FAILURE(S)` : '\nprofile + controls: all checks passed');
process.exit(failures ? 1 : 0);
