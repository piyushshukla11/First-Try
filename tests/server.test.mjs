// Online server checks with real sockets: room info, map/mode/teams on join, ping, crouch sync,
// movement sanity, team damage rules, and keeping your score when you reconnect.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import WebSocket from 'ws';

const PORT = 18000 + Math.floor(Math.random() * 1000);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srv = spawn(process.execPath, ['server/server.js'], { cwd: root, env: { ...process.env, PORT: String(PORT) }, stdio: ['ignore', 'pipe', 'inherit'] });
let failures = 0;
const fail = (m) => (failures++, console.log(`FAIL: ${m}`));
const ok = (cond, m) => (cond ? console.log(`ok   ${m}`) : fail(m));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

await new Promise((res, rej) => {
  const t = setTimeout(() => rej(new Error('server did not start')), 20000);
  srv.stdout.on('data', (d) => String(d).includes('server on') && (clearTimeout(t), res()));
});
const api = async (code) => (await fetch(`http://localhost:${PORT}/api/room?code=${code}`)).json();

function client(join, port = PORT) {
  const ws = new WebSocket(`ws://localhost:${port}/ws`);
  const c = { ws, snaps: [], welcome: null, pong: null, last: null };
  ws.on('message', (d) => {
    const m = JSON.parse(d);
    if (m.t === 'welcome') c.welcome = m;
    if (m.t === 'snap') c.last = m;
    if (m.t === 'pong') c.pong = m;
    if (m.t === 'chat') (c.chats ??= []).push(m);
    if (m.t === 'mapchange') c.mapchange = m;
  });
  c.ready = new Promise((r) => ws.on('open', () => (ws.send(JSON.stringify({ t: 'join', ...join })), r())));
  c.send = (m) => ws.send(JSON.stringify(m));
  c.row = (id) => c.last?.a.find((r) => r[0] === id);
  c.events = [];
  ws.on('message', (d) => {
    const m = JSON.parse(d);
    if (m.t === 'snap') c.events.push(...m.ev);
  });
  c.until = async (f, ms = 5000) => {
    for (let t = 0; t < ms; t += 50) {
      if (f()) return true;
      await sleep(50);
    }
    return false;
  };
  return c;
}

try {
  ok((await api('srvtest')).exists === false, 'unknown room reports exists: false');

  const A = client({ room: 'srvtest', name: 'Alpha', bots: 0, map: 'city', mode: 'tdm', hero: 'bulwark' });
  await A.ready;
  await A.until(() => A.welcome);
  ok(A.welcome?.map === 'city' && A.welcome?.mode === 'tdm' && A.welcome?.team === 0, 'creator gets the map and mode they asked for, on Red');
  const info = await api('srvtest');
  ok(info.exists && info.map === 'city' && info.mode === 'tdm' && info.players === 1, 'room info lists map, mode and players');

  A.send({ t: 'ping', c: 123.5 });
  await A.until(() => A.pong);
  ok(A.pong?.c === 123.5, 'ping is answered with pong');

  const B = client({ room: 'srvtest', name: 'Bravo', bots: 0, map: 'tower', mode: 'ffa' });
  await B.ready;
  await B.until(() => B.welcome);
  ok(B.welcome?.map === 'city' && B.welcome?.mode === 'tdm' && B.welcome?.team === 1, 'joiner gets the room map and mode (not their own), on Blue');
  const C = client({ room: 'srvtest', name: 'Charlie', bots: 0 });
  await C.ready;
  await C.until(() => C.welcome);
  ok(C.welcome?.team === 0, 'third player balances onto Red');

  // B crouches at its spawn
  const bs = B.welcome.spawn;
  B.send({ t: 's', x: bs.x, y: bs.y, z: bs.z, yaw: 0, pitch: 0, mv: 0, w: 'rifle', cr: 1, pg: 42 });
  await A.until(() => A.row(B.welcome.id)?.[17] === 1);
  const rowB = A.row(B.welcome.id);
  ok(rowB?.[17] === 1 && rowB?.[18] === 42, 'crouch and ping reach the other players');

  // characters and abilities
  ok(B.row(A.welcome.id)?.[2] === 'bulwark' && B.row(A.welcome.id)?.[19] === 1, 'others see which character a human plays');
  A.send({ t: 'ab', id: 'barrier', x: A.welcome.spawn.x, y: A.welcome.spawn.y, z: A.welcome.spawn.z, yaw: 0 });
  await B.until(() => B.events.some((e) => e.k === 'ab' && e.id === 'barrier' && e.by === A.welcome.id));
  ok(B.events.some((e) => e.k === 'ab' && e.id === 'barrier' && e.by === A.welcome.id), 'an ability is relayed to everyone');
  A.send({ t: 'ab', id: 'pulse', x: A.welcome.spawn.x, y: A.welcome.spawn.y, z: A.welcome.spawn.z, yaw: 0 });
  await sleep(300);
  ok(!B.events.some((e) => e.k === 'ab' && e.id === 'pulse'), "abilities your character doesn't have are refused");
  A.send({ t: 'ab', id: 'bunker', x: A.welcome.spawn.x, y: A.welcome.spawn.y, z: A.welcome.spawn.z, yaw: 0 });
  await sleep(300);
  ok(!B.events.some((e) => e.k === 'ab' && e.id === 'bunker'), 'an uncharged ultimate is refused');
  B.send({ t: 'hero', id: 'kestrel' });
  A.send({ t: 'gren', kind: 'frag', x: A.welcome.spawn.x, y: A.welcome.spawn.y + 1.5, z: A.welcome.spawn.z, vx: 0, vy: 3, vz: 8 });
  await B.until(() => B.events.some((e) => e.k === 'gren' && e.by === A.welcome.id));
  ok(B.events.some((e) => e.k === 'gren' && e.by === A.welcome.id && e.kind === 'frag'), 'a thrown grenade is relayed to everyone');

  // a 100 m jump is ignored
  await sleep(300);
  B.send({ t: 's', x: bs.x + 100, y: bs.y, z: bs.z, yaw: 0, pitch: 0, mv: 0, w: 'rifle' });
  await sleep(400);
  ok(Math.abs(A.row(B.welcome.id)[3] - bs.x) < 1, 'impossible moves are rejected');

  // damage: after spawn protection, Alpha hits Bravo (enemy) and Charlie (teammate)
  await sleep(1700);
  const as = A.welcome.spawn;
  A.send({ t: 's', x: as.x, y: as.y, z: as.z, yaw: 0, pitch: 0, mv: 0, w: 'rifle' });
  const cs = C.welcome.spawn;
  C.send({ t: 's', x: cs.x, y: cs.y, z: cs.z, yaw: 0, pitch: 0, mv: 0, w: 'rifle' });
  await sleep(300);
  // sniper range covers the whole map, so it doesn't matter where everyone spawned
  let kills = 0;
  for (let i = 0; i < 16 && kills === 0; i++) {
    A.send({ t: 'hit', id: B.welcome.id, dmg: 200, head: true, w: 'sniper' });
    A.send({ t: 'hit', id: C.welcome.id, dmg: 200, head: true, w: 'sniper' });
    await sleep(400);
    kills = A.row(A.welcome.id)?.[11] ?? 0;
  }
  ok(kills === 1, 'hits on an enemy kill them');
  ok(A.row(C.welcome.id)?.[7] === 100, 'hits on a teammate do nothing');
  ok(A.last?.m?.ts?.[0] === 1, 'the kill counts for Red');

  // reconnect: Alpha drops and comes back with the same name
  A.ws.terminate();
  await sleep(500);
  const A2 = client({ room: 'srvtest', name: 'Alpha', bots: 0 });
  await A2.ready;
  await A2.until(() => A2.welcome && A2.last);
  await A2.until(() => A2.row(A2.welcome.id));
  ok(A2.welcome?.name === 'Alpha' && A2.welcome?.team === 0 && A2.row(A2.welcome.id)?.[11] === 1, 'a reconnecting player keeps name, team and kills');

  // chat: everyone, and team-only (Alpha and Charlie are Red, Bravo is Blue)
  A2.send({ t: 'chat', text: 'hello all' });
  await B.until(() => B.chats?.some((m) => m.text === 'hello all'));
  ok(B.chats?.some((m) => m.text === 'hello all' && m.from === 'Alpha'), 'chat reaches everyone');
  await sleep(700);
  A2.send({ t: 'chat', text: 'push B', team: true });
  await C.until(() => C.chats?.some((m) => m.text === 'push B'));
  await sleep(300);
  ok(C.chats?.some((m) => m.text === 'push B' && m.teamOnly) && !B.chats?.some((m) => m.text === 'push B'), 'team chat reaches only the team');

  // switching team is refused when it would make teams uneven, allowed when it wouldn't
  B.send({ t: 'team', team: 0 });
  await sleep(400);
  ok(B.row(B.welcome.id)?.[16] === 1, 'cannot switch to the bigger team');
  C.send({ t: 'team', team: 1 });
  await C.until(() => C.row(C.welcome.id)?.[16] === 1);
  ok(C.row(C.welcome.id)?.[16] === 1, 'can switch to the smaller team');

  // the host (first player in the room) changes the map: everyone is told and reconnects
  ok(B.last?.m?.host === A2.welcome.id || B.last?.m?.host === B.welcome.id, 'the room has a host');
  const host = [A2, B, C].find((c) => c.welcome.id === B.last.m.host);
  const guest = [A2, B, C].find((c) => c !== host);
  guest.send({ t: 'host', map: 'tower', mode: 'ffa', bots: 0 });
  await sleep(400);
  ok(!guest.mapchange, 'only the host can change the map');
  host.send({ t: 'host', map: 'tower', mode: 'ffa', bots: 2 });
  await guest.until(() => guest.mapchange);
  ok(guest.mapchange?.map === 'tower' && guest.mapchange?.mode === 'ffa', 'the host can change map and mode for everyone');
  const after = await api('srvtest');
  ok(after.map === 'tower' && after.mode === 'ffa', 'the room now plays the new map');

  // Capture the flag: walk onto the enemy flag, carry it home, score
  const F = client({ room: 'ctftest', name: 'Foxtrot', bots: 0, map: 'city', mode: 'ctf' });
  await F.ready;
  await F.until(() => F.welcome && F.last?.m?.flags);
  const myTeam = F.welcome.team;
  const [, ex, ey, ez] = F.last.m.flags[1 - myTeam];
  const [, hx, hy, hz] = F.last.m.flags[myTeam];
  const st = (x, y, z) => F.send({ t: 's', x, y, z, yaw: 0, pitch: 0, mv: 3, w: 'rifle' });
  st(ex, ey, ez); // within a second of spawning, any move is accepted
  await F.until(() => F.last?.m?.flags?.[1 - myTeam]?.[0] === 'carried');
  ok(F.last.m.flags[1 - myTeam][0] === 'carried' && F.last.m.flags[1 - myTeam][4] === F.welcome.id, 'touching the enemy flag picks it up');
  for (let k = 0; k < 18; k++) st(hx, hy, hz); // the server accepts a far move after it insists
  await F.until(() => F.last?.m?.ts?.[myTeam] === 1);
  ok(F.last?.m?.ts?.[myTeam] === 1 && F.last.m.flags[1 - myTeam][0] === 'home', 'bringing it to your own flag scores a capture and sends it home');
  ok(F.events.some((e) => e.k === 'flag' && e.what === 'captured'), 'everyone is told about the capture');
  F.ws.close();

  // a Domination room: three points in the snapshot
  const D = client({ room: 'domtest', name: 'Delta', bots: 2, map: 'city', mode: 'dom' });
  await D.ready;
  await D.until(() => D.welcome && D.last);
  ok(D.welcome?.mode === 'dom' && D.welcome?.team != null && D.last?.m?.pts?.length === 3 && D.last?.m?.limit === 200, 'a Domination room sends three capture points and a 200-point limit');
  D.ws.close();

  // a Hunt room: someone is always the Hunter, and the Hunter has more health
  const H = client({ room: 'hunttest', name: 'Hotel', bots: 3, map: 'tower', mode: 'hunt' });
  await H.ready;
  await H.until(() => H.welcome && H.last?.m?.hunter != null);
  const hid = H.last?.m?.hunter;
  ok(H.welcome?.mode === 'hunt' && H.welcome?.team == null && H.last?.m?.limit === 12 && H.row(hid), 'a Hunt room names a Hunter (one of the fighters) and plays to 12');
  ok(H.last.a.some((r) => r[7] > 100), 'the Hunter has more than 100 health');
  H.ws.close();

  // a guest proposes another map mid-match: it passes only once more than half the room says yes
  const P1 = client({ room: 'proptest', name: 'Papa', bots: 0, map: 'tower', mode: 'ffa' });
  await P1.ready;
  await P1.until(() => P1.welcome);
  const P2 = client({ room: 'proptest', name: 'Quebec', hero: 'shade' });
  await P2.ready;
  await P2.until(() => P2.welcome);
  const P3 = client({ room: 'proptest', name: 'Romeo' });
  await P3.ready;
  await P3.until(() => P3.welcome && P3.last);
  P2.send({ t: 'propose', map: 'docks', mode: 'hunt' });
  await P3.until(() => P3.last?.m?.prop);
  const pr = P3.last?.m?.prop;
  ok(pr?.map === 'docks' && pr?.mode === 'hunt' && pr.yes.length === 1 && pr.need === 2 && P3.events.some((e) => e.k === 'propose'), 'a guest can propose a map: everyone sees it, 1 of 2 needed votes');
  P3.send({ t: 'propose', map: 'city', mode: 'ffa' });
  await sleep(300);
  ok(P3.last?.m?.prop?.map === 'docks', 'only one proposal runs at a time');
  P3.send({ t: 'pv', yes: false });
  await sleep(300);
  ok(!P1.mapchange && P1.last?.m?.prop, 'a no vote does not pass it');
  P3.send({ t: 'pv', yes: true });
  await P1.until(() => P1.mapchange);
  ok(P1.mapchange?.map === 'docks' && P1.mapchange?.mode === 'hunt', 'a majority yes switches the room for everyone');
  for (const c of [P1, P2, P3]) c.ws.close();

  for (const c of [A2, B, C]) c.ws.close();

  // end of a match: a vote on what's next; the most votes wins (a short-match server for this)
  const PORT2 = PORT + 1;
  const srv2 = spawn(process.execPath, ['server/server.js'], { cwd: root, env: { ...process.env, PORT: String(PORT2), MATCH_SECONDS: '2', MATCH_BREAK: '2' }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((res) => srv2.stdout.on('data', (d) => String(d).includes('server on') && res()));
  const V = client({ room: 'votetest', name: 'Victor', bots: 0, map: 'city', mode: 'ffa' }, PORT2);
  await V.ready;
  await V.until(() => V.last?.m?.vote, 8000);
  const vote = V.last?.m?.vote;
  ok(Array.isArray(V.last?.m?.awards), 'the final snapshot carries the match awards');
  ok(vote?.options?.length === 3 && vote.options[0].map === 'city' && vote.options[0].mode === 'ffa', 'when a match ends, three choices are offered (the first is the same again)');
  V.send({ t: 'vote', i: 1 });
  await V.until(() => V.mapchange, 8000);
  ok(V.mapchange?.map === vote.options[1].map && V.mapchange?.mode === vote.options[1].mode, 'the choice with the most votes is played next');
  srv2.kill();
  await sleep(400);
  ok((await api('srvtest')).exists === true, 'an empty room is kept for a minute (so people can rejoin)');
} catch (e) {
  fail(e.stack || String(e));
} finally {
  srv.kill();
}
console.log(failures ? `\n${failures} FAILURE(S)` : '\nserver: all checks passed');
process.exit(failures ? 1 : 0);
