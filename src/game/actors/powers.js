// Ability registry. Each character has two abilities (keys 1 and 2) and an ultimate (key 3) that
// charges as they deal damage and score kills. An ability has a duration (0 = instant) and a cooldown;
// what it does lives in sim.js (useAbility), so the same rules run offline, on the server and on clients.
//
// Effects such as X-Ray, Phase or Cloak can also be granted for a while by someone else's ability
// (a team-wide X-Ray, an ultimate): those go in actor.fx[effect] = until, and `active()` checks both.
export const POWERS = {
  // Lumen: recon
  xray: { name: 'X-Ray', duration: 7, cooldown: 16, desc: 'Walls turn see-through; every fighter nearby is outlined (but not invisible ones).' },
  pulse: { name: 'Pulse', duration: 0, cooldown: 14, range: 30, reveal: 4, desc: 'Sonar: every enemy within 30 m (except invisible ones) is revealed to your team for 4 s.' },
  overwatch: { name: 'Overwatch', ult: true, duration: 0, effect: 6, desc: 'Your whole team gets X-Ray for 6 s.' },
  // Shade: infiltrator
  phase: { name: 'Phase', duration: 4, cooldown: 18, desc: 'Walk straight through interior walls and furniture.' },
  blink: { name: 'Blink', duration: 0, cooldown: 7, range: 8, desc: 'Skip up to 8 m forward, past any barrier in the way.' },
  veil: { name: 'Veilwalk', ult: true, duration: 0, effect: 6, desc: 'Phase and Cloak at once for 6 s.' },
  // Magpie: trickster
  cloak: { name: 'Cloak', duration: 6, cooldown: 20, desc: 'Turn invisible. Firing breaks the cloak.' },
  decoy: { name: 'Decoy', duration: 0, cooldown: 12, life: 6, desc: 'A copy of you runs forward for 6 s, drawing fire.' },
  vanish: { name: 'Vanish', ult: true, duration: 0, effect: 8, desc: 'Invisible for 8 s, and firing does not break it.' },
  // Bulwark: defender
  barrier: { name: 'Barrier', duration: 0, cooldown: 16, life: 10, desc: 'Raise a 3 m wall in front of you for 10 s. Stops bullets and people.' },
  fortify: { name: 'Fortify', duration: 5, cooldown: 16, desc: 'Take 40% less damage for 5 s.' },
  bunker: { name: 'Bunker', ult: true, duration: 0, life: 8, desc: 'Walls rise on all four sides of you for 8 s.' },
  // Kestrel: mobility
  leap: { name: 'Leap', duration: 0, cooldown: 9, desc: 'Launch forward and up: high enough to reach a roof.' },
  shockwave: { name: 'Shockwave', duration: 0, cooldown: 12, range: 7, damage: 25, desc: 'Blast enemies in front of you back (25 damage).' },
  skyfall: { name: 'Skyfall', ult: true, duration: 0, radius: 6, damage: 75, desc: 'Leap high and slam down: up to 75 damage around where you land.' },
  // Mender: support
  mend: { name: 'Mend', duration: 0, cooldown: 18, life: 6, radius: 5, heal: 14, desc: 'A healing field (14 HP/s for you and teammates) for 6 s.' },
  haste: { name: 'Haste', duration: 0, cooldown: 14, effect: 4, radius: 9, desc: 'You and nearby teammates move 45% faster for 4 s.' },
  lifeline: { name: 'Lifeline', ult: true, duration: 0, effect: 3, desc: 'Every teammate is healed to full and fortified for 3 s.' },
};

export const ULT_MAX = 100;
export const ULT_GAIN = { damage: 0.45, kill: 18, second: 0.7 }; // per damage point, per kill, per second

export function newPowerState(ids) {
  const s = {};
  for (const id of ids) s[id] = { until: 0, readyAt: 0 };
  return s;
}

// is the effect on? (own ability running, or granted by someone else)
export function active(actor, id, now) {
  const p = actor.powers[id];
  return (!!p && now < p.until) || (actor.fx?.[id] ?? 0) > now;
}

export function ready(actor, id, now) {
  const p = actor.powers[id];
  if (!p) return false;
  if (POWERS[id]?.ult) return (actor.ult ?? 0) >= ULT_MAX;
  return now >= p.readyAt;
}

// start an ability's timers (its effect is applied by sim.useAbility)
export function trigger(actor, id, now) {
  const def = POWERS[id];
  const p = actor.powers[id];
  if (!def || !p || !ready(actor, id, now)) return false;
  p.until = now + def.duration;
  if (def.ult) actor.ult = 0;
  else p.readyAt = now + def.duration + def.cooldown;
  return true;
}

export function cancel(actor, id, now) {
  const p = actor.powers[id];
  if (p && now < p.until) p.until = now;
  if (actor.fx && actor.fx[id] > now) actor.fx[id] = now;
}

export function grant(actor, effect, until) {
  actor.fx ??= {};
  actor.fx[effect] = Math.max(actor.fx[effect] ?? 0, until);
}
