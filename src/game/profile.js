// Your saved career, kept in this browser: XP and level, totals, per-character records, best streak.
// XP: 100 a kill (+25 for a headshot), 300 a flag capture, 150 a point capture, 200 for finishing a
// match and 500 more for winning it. Each level needs a little more XP than the one before.
const KEY = 'phaseline-profile';

export const XP = { kill: 100, head: 25, flag: 300, point: 150, match: 200, win: 500 };
export const RANKS = ['Recruit', 'Private', 'Corporal', 'Sergeant', 'Lieutenant', 'Captain', 'Major', 'Colonel', 'Commander', 'Legend'];

export const xpForLevel = (level) => 800 + (level - 1) * 250; // XP needed to go from `level` to the next
export function levelOf(xp) {
  let level = 1;
  let left = xp;
  while (left >= xpForLevel(level)) {
    left -= xpForLevel(level);
    level++;
  }
  return { level, into: left, need: xpForLevel(level), rank: RANKS[Math.min(RANKS.length - 1, Math.floor((level - 1) / 5))] };
}

const blank = () => ({ xp: 0, matches: 0, wins: 0, kills: 0, deaths: 0, headshots: 0, flags: 0, points: 0, bestStreak: 0, seconds: 0, heroes: {} });

export function loadProfile() {
  try {
    return { ...blank(), ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  } catch {
    return blank();
  }
}

function save(p) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* storage full or disabled: keep playing */
  }
}

// One match's tally; the engine feeds it events and commits it when the match ends (or you leave).
export function createTally(heroId) {
  return { hero: heroId, kills: 0, deaths: 0, headshots: 0, flags: 0, points: 0, streak: 0, bestStreak: 0, xp: 0, seconds: 0 };
}

export function addKill(t, head) {
  t.kills++;
  t.streak++;
  t.bestStreak = Math.max(t.bestStreak, t.streak);
  t.xp += XP.kill + (head ? XP.head : 0);
  if (head) t.headshots++;
}

export function addDeath(t) {
  t.deaths++;
  t.streak = 0;
}

export function addObjective(t, kind) {
  if (kind === 'flag') {
    t.flags++;
    t.xp += XP.flag;
  } else {
    t.points++;
    t.xp += XP.point;
  }
}

// add a finished match to the profile; returns { before, after, gained } levels for the results screen
export function commitTally(t, { finished = true, won = false } = {}) {
  const p = loadProfile();
  const before = levelOf(p.xp);
  const gained = t.xp + (finished ? XP.match : 0) + (won ? XP.win : 0);
  p.xp += gained;
  p.matches += finished ? 1 : 0;
  p.wins += won ? 1 : 0;
  p.kills += t.kills;
  p.deaths += t.deaths;
  p.headshots += t.headshots;
  p.flags += t.flags;
  p.points += t.points;
  p.seconds += Math.round(t.seconds);
  p.bestStreak = Math.max(p.bestStreak, t.bestStreak);
  const h = (p.heroes[t.hero] ??= { matches: 0, kills: 0, deaths: 0, wins: 0 });
  h.matches += finished ? 1 : 0;
  h.kills += t.kills;
  h.deaths += t.deaths;
  h.wins += won ? 1 : 0;
  save(p);
  return { before, after: levelOf(p.xp), gained, profile: p };
}

export function resetProfile() {
  save(blank());
}
