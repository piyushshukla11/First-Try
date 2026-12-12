// Weapon table + per-player ammo state. Shared by the game, the bots and the server
// (the server uses the table to cap the damage a client may report).
//   mag: rounds per magazine · reserve: spare rounds you carry (refilled by ammo crates and on respawn)
//   pellets > 1: shotgun (damage is per pellet) · zoom: FOV when aiming with right-click
export const WEAPONS = {
  rifle: {
    name: 'Rifle', key: '5', auto: true, interval: 0.11, mag: 30, reserve: 90, reload: 1.9,
    body: 22, head: 55, pellets: 1, spread: 0.005, moveSpread: 0.02, aimSpread: 0.002,
    recoil: 0.018, range: 90, zoom: 52, sound: 'rifle',
  },
  smg: {
    name: 'SMG', key: '6', auto: true, interval: 0.065, mag: 32, reserve: 128, reload: 1.5,
    body: 15, head: 34, pellets: 1, spread: 0.016, moveSpread: 0.026, aimSpread: 0.01,
    recoil: 0.011, range: 50, zoom: 60, sound: 'smg',
  },
  shotgun: {
    name: 'Shotgun', key: '7', auto: false, interval: 0.85, mag: 6, reserve: 24, reload: 2.3,
    body: 11, head: 16, pellets: 9, spread: 0.075, moveSpread: 0.095, aimSpread: 0.06,
    recoil: 0.07, range: 30, zoom: 62, sound: 'shotgun',
  },
  sniper: {
    name: 'Sniper', key: '8', auto: false, interval: 1.25, mag: 5, reserve: 20, reload: 2.6,
    body: 75, head: 150, pellets: 1, spread: 0.045, moveSpread: 0.08, aimSpread: 0.0006,
    recoil: 0.09, range: 140, zoom: 18, scope: true, sound: 'sniper',
  },
  pistol: {
    name: 'Pistol', key: '9', auto: false, interval: 0.2, mag: 12, reserve: 60, reload: 1.2,
    body: 24, head: 60, pellets: 1, spread: 0.006, moveSpread: 0.018, aimSpread: 0.003,
    recoil: 0.03, range: 70, zoom: 58, sound: 'pistol',
  },
};

export const LOADOUT = ['rifle', 'smg', 'shotgun', 'sniper', 'pistol'];
// What a player carries: one main gun, the pistol, and one kind of grenade.
export const PRIMARIES = ['rifle', 'smg', 'shotgun', 'sniper'];
export const SLOT_KEYS = ['5', '6']; // main gun, pistol
export const GRENADES = {
  frag: { name: 'Frag', fuse: 2.2, radius: 6.5, damage: 110, desc: 'Bounces, then explodes: up to 110 damage within 6.5 m.' },
  flash: { name: 'Flash', fuse: 1.4, radius: 16, blind: 2.6, desc: 'Blinds everyone who is looking at it (up to 2.6 s).' },
};
export const GRENADE_COUNT = 2;
export const loadoutIds = (primary) => [PRIMARIES.includes(primary) ? primary : 'rifle', 'pistol'];

// Recoil pattern: where the n-th shot of a burst kicks the view (pitch up, yaw sideways), in radians.
// The same every time, so it can be learned: climb first, then a drift that swings side to side.
export function recoilKick(id, n) {
  const w = WEAPONS[id];
  if (!w.auto) return { pitch: w.recoil * 0.12, yaw: 0 };
  const climb = n < 7 ? 1 : 0.45;
  const swing = n < 4 ? 0.15 : Math.sin(n * 0.55) * (id === 'smg' ? 0.9 : 0.6);
  return { pitch: w.recoil * 0.16 * climb, yaw: w.recoil * 0.11 * swing };
}
// shots in a burst open up the spread a little
export const bloom = (id, n) => (WEAPONS[id].auto ? 1 + Math.min(n, 10) * 0.07 : 1);
export const DRAW_TIME = 0.35;

// Largest damage one shot of a weapon can do to one target (server-side sanity cap).
export const maxShotDamage = (id) => {
  const w = WEAPONS[id];
  return w ? w.head * w.pellets : 0;
};

export class Arsenal {
  constructor(ids = LOADOUT, grenade = 'frag') {
    this.ids = ids;
    this.grenade = grenade;
    this.grenades = GRENADE_COUNT;
    this.cur = ids[0];
    this.mag = {};
    this.res = {};
    this.reloadUntil = 0;
    this.reloadStart = 0;
    this.drawUntil = 0;
    this.readyAt = 0;
    this.refill();
  }

  get w() {
    return WEAPONS[this.cur];
  }

  // change what you carry (takes effect now; the engine calls this on spawn)
  setLoadout(ids, grenade) {
    this.ids = ids;
    this.grenade = grenade;
    if (!ids.includes(this.cur)) this.cur = ids[0];
    this.refill();
  }

  refill() {
    this.grenades = GRENADE_COUNT;
    for (const id of this.ids) {
      this.mag[id] = WEAPONS[id].mag;
      this.res[id] = WEAPONS[id].reserve;
    }
    this.reloadUntil = 0;
  }

  // Ammo crate: top every reserve back up. Returns true if anything was added.
  topUp() {
    let added = false;
    if (this.grenades < GRENADE_COUNT) {
      this.grenades = GRENADE_COUNT;
      added = true;
    }
    for (const id of this.ids) {
      if (this.res[id] < WEAPONS[id].reserve) {
        this.res[id] = WEAPONS[id].reserve;
        added = true;
      }
    }
    return added;
  }

  select(id, now) {
    if (id === this.cur || !this.ids.includes(id)) return false;
    this.cur = id;
    this.reloadUntil = 0; // switching cancels a reload
    this.drawUntil = now + DRAW_TIME;
    return true;
  }

  cycle(dir, now) {
    const i = this.ids.indexOf(this.cur);
    return this.select(this.ids[(i + dir + this.ids.length) % this.ids.length], now);
  }

  reloading(now) {
    return this.reloadUntil > now;
  }

  reloadProgress(now) {
    if (!this.reloading(now)) return 0;
    return (now - this.reloadStart) / (this.reloadUntil - this.reloadStart);
  }

  startReload(now) {
    const w = this.w;
    if (this.reloading(now) || this.mag[this.cur] >= w.mag || this.res[this.cur] <= 0) return false;
    this.reloadStart = now;
    this.reloadUntil = now + w.reload;
    return true;
  }

  update(now) {
    if (this.reloadUntil && now >= this.reloadUntil) {
      const take = Math.min(this.w.mag - this.mag[this.cur], this.res[this.cur]);
      this.mag[this.cur] += take;
      this.res[this.cur] -= take;
      this.reloadUntil = 0;
      return true;
    }
    return false;
  }

  // 'ok' | 'wait' | 'empty' (magazine empty, reload started) | 'dry' (nothing left at all)
  tryFire(now) {
    if (now < this.readyAt || now < this.drawUntil || this.reloading(now)) return 'wait';
    if (this.mag[this.cur] <= 0) return this.startReload(now) ? 'empty' : 'dry';
    this.mag[this.cur]--;
    this.readyAt = now + this.w.interval;
    if (this.mag[this.cur] === 0) this.startReload(now);
    return 'ok';
  }
}
