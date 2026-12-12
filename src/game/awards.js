// End-of-match awards, worked out from each fighter's match stats (kept by the sim: damage dealt,
// headshots, best kill streak, flag captures, Hunters taken down). Shared by offline matches and the
// server, which sends the list with the final snapshot.
export const newStats = () => ({ dmg: 0, head: 0, streak: 0, best: 0, flags: 0, hunters: 0 });

const AWARDS = [
  { id: 'flags', title: 'Flag runner', unit: 'captures', min: 1, val: (a) => a.stats.flags },
  { id: 'hunters', title: 'Hunter slayer', unit: 'Hunters down', min: 1, val: (a) => a.stats.hunters },
  { id: 'streak', title: 'Rampage', unit: 'kills in a row', min: 3, val: (a) => a.stats.best },
  { id: 'head', title: 'Sharpshooter', unit: 'headshots', min: 2, val: (a) => a.stats.head },
  { id: 'dmg', title: 'Heavy hitter', unit: 'damage', min: 150, val: (a) => Math.round(a.stats.dmg) },
  // fewest deaths among those who got at least 3 kills
  { id: 'alive', title: 'Untouchable', unit: 'deaths', low: true, val: (a) => (a.kills >= 3 ? a.deaths : null) },
];

// [{ id, title, name, actorId, value, unit }], at most one award per fighter where possible
export function awardsFor(actors) {
  const out = [];
  const given = new Set();
  for (const aw of AWARDS) {
    const ranked = actors
      .filter((a) => a.stats)
      .map((a) => ({ a, v: aw.val(a) }))
      .filter(({ v }) => v != null && (aw.low || v >= aw.min))
      .sort((x, y) => (aw.low ? x.v - y.v : y.v - x.v));
    if (!ranked.length) continue;
    const pick = ranked.find(({ a, v }) => !given.has(a) && v === ranked[0].v) || ranked[0];
    given.add(pick.a);
    const unit = pick.v === 1 ? { captures: 'capture', 'Hunters down': 'Hunter down', headshots: 'headshot', deaths: 'death' }[aw.unit] || aw.unit : aw.unit;
    out.push({ id: aw.id, title: aw.title, name: pick.a.name, actorId: pick.a.id, value: pick.v, unit });
  }
  return out.slice(0, 4);
}
