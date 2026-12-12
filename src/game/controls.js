// Every rebindable action, its default keys and its label. Settings keep overrides as
// settings.keys[action] = 'KeyCode'; the default list is used when there is no override.
export const ACTIONS = [
  ['forward', 'Move forward', ['KeyW', 'ArrowUp']],
  ['back', 'Move back', ['KeyS', 'ArrowDown']],
  ['left', 'Move left', ['KeyA', 'ArrowLeft']],
  ['right', 'Move right', ['KeyD', 'ArrowRight']],
  ['run', 'Run', ['ShiftLeft', 'ShiftRight']],
  ['crouch', 'Crouch (hold)', ['KeyC', 'ControlLeft']],
  ['jump', 'Jump', ['Space']],
  ['reload', 'Reload', ['KeyR']],
  ['ability1', 'Ability 1', ['Digit1']],
  ['ability2', 'Ability 2', ['Digit2']],
  ['ultimate', 'Ultimate', ['Digit3', 'KeyX']],
  ['grenade', 'Throw grenade', ['KeyG']],
  ['primary', 'Main gun', ['Digit5']],
  ['pistol', 'Pistol', ['Digit6']],
  ['floorUp', 'Stairs / lift up', ['KeyE']],
  ['floorDown', 'Stairs / lift down', ['KeyQ']],
].map(([id, label, keys]) => ({ id, label, keys }));

export function bindingsFor(overrides = {}) {
  const out = {};
  for (const a of ACTIONS) out[a.id] = overrides[a.id] ? [overrides[a.id]] : a.keys;
  return out;
}

// code -> [actions]
export function codeMap(binds) {
  const m = new Map();
  for (const [id, codes] of Object.entries(binds)) for (const c of codes) m.set(c, [...(m.get(c) || []), id]);
  return m;
}

// a readable name for a key code: KeyW -> W, Digit5 -> 5, ShiftLeft -> Shift
export function keyName(code) {
  if (!code) return '—';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Arrow')) return { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' }[code];
  if (code.startsWith('Numpad')) return `Num ${code.slice(6)}`;
  return code.replace(/(Left|Right)$/, '').replace('Control', 'Ctrl');
}

// rebinding: give `action` the key `code`; whatever had that key alone loses it
export function rebind(overrides, action, code) {
  const next = { ...overrides, [action]: code };
  const binds = bindingsFor(next);
  for (const a of ACTIONS) {
    if (a.id === action) continue;
    if (binds[a.id].length === 1 && binds[a.id][0] === code) next[a.id] = 'Unbound';
    else if (binds[a.id].includes(code) && !overrides[a.id]) next[a.id] = binds[a.id].find((c) => c !== code);
  }
  return next;
}

// Gamepad (standard mapping) buttons
export const PAD = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, BACK: 8, START: 9, LS: 10, RS: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
export const PAD_HELP = [
  ['Left stick', 'move (push fully to run)'],
  ['Right stick', 'look'],
  ['RT / LT', 'fire / aim'],
  ['A', 'jump'],
  ['B', 'crouch (hold)'],
  ['X', 'reload'],
  ['Y', 'switch gun'],
  ['LB / RB', 'abilities 1 / 2'],
  ['D-pad up', 'ultimate'],
  ['D-pad down', 'grenade'],
  ['D-pad left/right', 'stairs down / up'],
  ['Start', 'pause'],
];
