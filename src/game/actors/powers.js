// Power registry. Every power has a key, a duration (0 = instant) and a cooldown.
// The engine asks `active(actor, id)` to apply effects, so adding a power is:
// 1) add an entry here, 2) handle its effect where the engine checks `active(...)`
//    (or give it an `onUse` for an instant effect).
export const POWERS = {
  xray: {
    name: 'X-Ray',
    key: '1',
    duration: 7,
    cooldown: 16,
    desc: 'Walls turn see-through; every fighter nearby is outlined, even cloaked ones.',
  },
  phase: {
    name: 'Phase',
    key: '2',
    duration: 4,
    cooldown: 18,
    desc: 'Walk straight through interior walls and furniture.',
  },
  blink: {
    name: 'Blink',
    key: '3',
    duration: 0,
    cooldown: 7,
    range: 8,
    desc: 'Skip up to 8 m forward, past any barrier in the way.',
  },
  cloak: {
    name: 'Cloak',
    key: '4',
    duration: 6,
    cooldown: 20,
    desc: 'Turn invisible. Firing breaks the cloak.',
  },
};

export function newPowerState(ids) {
  const s = {};
  for (const id of ids) s[id] = { until: 0, readyAt: 0 };
  return s;
}

export function active(actor, id, now) {
  const p = actor.powers[id];
  return !!p && now < p.until;
}

export function ready(actor, id, now) {
  const p = actor.powers[id];
  return !!p && now >= p.readyAt;
}

export function trigger(actor, id, now, ctx) {
  const def = POWERS[id];
  const p = actor.powers[id];
  if (!def || !p || now < p.readyAt) return false;
  if (def.onUse && def.onUse(actor, ctx) === false) return false;
  if (id === 'blink' && ctx?.blink && !ctx.blink(actor)) return false;
  p.until = now + def.duration;
  p.readyAt = now + def.duration + def.cooldown;
  return true;
}

export function cancel(actor, id, now) {
  const p = actor.powers[id];
  if (p && now < p.until) p.until = now;
}
