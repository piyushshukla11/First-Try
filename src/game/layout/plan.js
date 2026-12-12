// Floor programme: the data the building is generated from.
// Every floor is a list of rooms: { id, name, type, x0, z0, x1, z1, ... }.
import { HX, HZ } from '../constants.js';

export const BUILDING = { name: 'HALDEN TOWER', code: 'HLD' };

export const LEVELS = [
  { kind: 'lobby', name: 'Ground Floor', code: 'G00-LBY', programme: 'Lobby & Retail' },
  { kind: 'office', name: 'Level 1', code: 'L01-OFF', programme: 'Offices' },
  { kind: 'office', name: 'Level 2', code: 'L02-OFF', programme: 'Offices' },
  { kind: 'hotel', name: 'Level 3', code: 'L03-HTL', programme: 'Hotel' },
  { kind: 'hotel', name: 'Level 4', code: 'L04-HTL', programme: 'Hotel' },
  { kind: 'residential', name: 'Level 5', code: 'L05-RES', programme: 'Residences' },
  { kind: 'residential', name: 'Level 6', code: 'L06-RES', programme: 'Residences' },
  { kind: 'penthouse', name: 'Level 7', code: 'L07-PH', programme: 'Penthouses' },
  { kind: 'roof', name: 'Roof', code: 'R08-RF', programme: 'Roof Deck' },
];

export const ROOF_LEVEL = LEVELS.length - 1;

const R = (id, name, type, x0, z0, x1, z1, extra = {}) => ({ id, name, type, x0, z0, x1, z1, ...extra });

// Perimeter bands; `front` is the side facing the corridor.
const ZONES = {
  south: { x0: -HX, x1: HX, z0: -HZ, z1: -12, front: 'n' },
  north: { x0: -HX, x1: HX, z0: 12, z1: HZ, front: 's' },
  west: { x0: -HX, x1: -24.4, z0: -9.6, z1: 9.6, front: 'e' },
  east: { x0: 24.4, x1: HX, z0: -9.6, z1: 9.6, front: 'w' },
};

// Maps unit-local (s along the front, t depth from the front) to a world rect.
export function mapper(u, front) {
  switch (front) {
    case 'n':
      return (s0, s1, t0, t1) => ({ x0: u.x0 + s0, x1: u.x0 + s1, z0: u.z1 - t1, z1: u.z1 - t0 });
    case 's':
      return (s0, s1, t0, t1) => ({ x0: u.x0 + s0, x1: u.x0 + s1, z0: u.z0 + t0, z1: u.z0 + t1 });
    case 'e':
      return (s0, s1, t0, t1) => ({ x0: u.x1 - t1, x1: u.x1 - t0, z0: u.z0 + s0, z1: u.z0 + s1 });
    default:
      return (s0, s1, t0, t1) => ({ x0: u.x0 + t0, x1: u.x0 + t1, z0: u.z0 + s0, z1: u.z0 + s1 });
  }
}
const along = (u, front) => (front === 'n' || front === 's' ? u.x1 - u.x0 : u.z1 - u.z0);
const depth = (u, front) => (front === 'n' || front === 's' ? u.z1 - u.z0 : u.x1 - u.x0);

function fillBand(zone, specs) {
  const L = along(zone, zone.front);
  const total = specs.reduce((a, s) => a + s.w, 0);
  const M = mapper(zone, zone.front);
  const D = depth(zone, zone.front);
  let s = 0;
  return specs.map((spec, i) => {
    const s1 = i === specs.length - 1 ? L : +(s + (spec.w * L) / total).toFixed(2);
    const rect = M(s, s1, 0, D);
    s = s1;
    return { ...spec, rect, front: zone.front };
  });
}

const rectOf = (r) => [r.x0, r.z0, r.x1, r.z1];

export function bedroomsFromName(name) {
  if (/penthouse/i.test(name)) return 3;
  const m = /(\d)\s*BHK/i.exec(name);
  return m ? +m[1] : 0;
}

// A flat is split into real rooms from its name (1BHK / 2BHK / 3BHK / Penthouse).
function flat(out, id, unitName, rect, front) {
  const M = mapper(rect, front);
  const w = along(rect, front);
  const d = depth(rect, front);
  const tl = d >= 9 ? 4.4 : 3.4;
  const beds = bedroomsFromName(unitName);
  const common = { unit: unitName, flat: id };
  const liv = `${id}-liv`;
  out.push(R(liv, 'Living / Dining', 'living', ...rectOf(M(0, w, 0, tl)), common));
  const slots = [{ k: 'bath', w: 2.0 }, { k: 'kitchen', w: 2.8 }];
  for (let b = 2; b <= beds; b++) slots.push({ k: 'bed', w: 3.2, n: b });
  if (/penthouse/i.test(unitName)) slots.push({ k: 'study', w: 3.2 });
  slots.push({ k: 'master', w: 4.0 });
  const scale = w / slots.reduce((a, s) => a + s.w, 0);
  let s = 0;
  slots.forEach((slot, i) => {
    const s1 = i === slots.length - 1 ? w : +(s + slot.w * scale).toFixed(2);
    const r = rectOf(M(s, s1, tl, d));
    const sid = `${id}-${slot.k}${slot.n || ''}`;
    if (slot.k === 'bath') out.push(R(sid, 'Bathroom', 'bath', ...r, { ...common, pref: [liv] }));
    if (slot.k === 'kitchen') out.push(R(sid, 'Kitchen', 'kitchen', ...r, { ...common, pref: [liv] }));
    if (slot.k === 'bed') out.push(R(sid, `Bedroom ${slot.n}`, 'bedroom', ...r, { ...common, pref: [liv] }));
    if (slot.k === 'study') out.push(R(sid, 'Study', 'office', ...r, { ...common, pref: [liv] }));
    if (slot.k === 'master') {
      out.push(R(sid, 'Master Bedroom', 'bedroom', ...r, { ...common, pref: [liv], master: true }));
      const ed = Math.min(2.4, d - tl - 1.2);
      out.push(R(`${id}-ens`, 'En-suite', 'bath', ...rectOf(M(s1 - 1.8, s1, d - ed, d)), { ...common, pref: [sid], parent: sid }));
    }
    s = s1;
  });
}

function hotelRoom(out, id, name, rect, front) {
  const M = mapper(rect, front);
  const w = along(rect, front);
  out.push(R(id, name, 'hotel', ...rectOf(rect)));
  out.push(R(`${id}-ens`, 'En-suite', 'bath', ...rectOf(M(w - 2.0, w, 0, 2.4)), { pref: [id], parent: id, unit: name }));
}

function skeleton(out) {
  out.push(R('corrS', 'South Corridor', 'corridor', -HX, -12, HX, -9.6, { open: true }));
  out.push(R('corrN', 'North Corridor', 'corridor', -HX, 9.6, HX, 12, { open: true }));
  out.push(R('corrW', 'West Corridor', 'corridor', -24.4, -9.6, -22, 9.6, { open: true }));
  out.push(R('corrE', 'East Corridor', 'corridor', 22, -9.6, 24.4, 9.6, { open: true }));
  out.push(R('hall', 'Core Hall', 'lobby', -4, -9.6, 4, 9.6, { open: true }));
}

function core(out) {
  out.push(R('stairW', 'Fire Stair W', 'stair', -9.4, -1.4, -4, 1.4, { openSide: 'e', stair: 'W' }));
  out.push(R('stairE', 'Fire Stair E', 'stair', 4, -1.4, 9.4, 1.4, { openSide: 'w', stair: 'E' }));
  out.push(R('lift', 'Lift', 'lift', -1.6, -1.6, 1.6, 1.6, { doorSide: 's' }));
}

const INNER = {
  inWS: [-9.4, -9.6, -4, -1.4],
  inWN: [-9.4, 1.4, -4, 9.6],
  blWS: [-22, -9.6, -9.4, 0],
  blWN: [-22, 0, -9.4, 9.6],
  inES: [4, -9.6, 9.4, -1.4],
  inEN: [4, 1.4, 9.4, 9.6],
  blES: [9.4, -9.6, 22, 0],
  blEN: [9.4, 0, 22, 9.6],
};
function inner(out, names) {
  for (const [k, [name, type]] of Object.entries(names)) out.push(R(k, name, type, ...INNER[k]));
}

function units(out, zone, specs, level) {
  for (const u of fillBand(ZONES[zone], specs)) {
    const id = u.id || `${zone}-${u.name}`.replace(/\W+/g, '');
    if (u.flat) flat(out, id, u.name, u.rect, u.front);
    else if (u.hotel) hotelRoom(out, id, u.name, u.rect, u.front);
    else out.push(R(id, u.name, u.type, ...rectOf(u.rect), { open: !!u.open, multiDoor: !!u.multiDoor }));
  }
  return level;
}

const programmes = {
  lobby(out) {
    units(out, 'south', [
      { name: 'Retail Unit A', type: 'retail', w: 11 },
      { name: 'Retail Unit B', type: 'retail', w: 10 },
      { name: 'Entrance Lobby', type: 'lobby', w: 22, open: true },
      { name: 'Café', type: 'cafe', w: 11 },
      { name: 'Retail Unit C', type: 'retail', w: 10 },
    ]);
    units(out, 'north', [
      { name: 'Fire Control Room', type: 'firecontrol', w: 8 },
      { name: 'Security Office', type: 'service', w: 8 },
      { name: 'Mail Room', type: 'service', w: 7 },
      { name: 'Loading Bay', type: 'service', w: 17 },
      { name: 'Management Office', type: 'office', w: 12 },
      { name: 'Staff Room', type: 'lounge', w: 12 },
    ]);
    units(out, 'west', [{ name: 'Fitness Studio', type: 'lounge', w: 1 }]);
    units(out, 'east', [{ name: 'Waiting Lounge', type: 'lounge', w: 1 }]);
    inner(out, {
      inWS: ['Toilets', 'bath'], inWN: ['Toilets', 'bath'], blWS: ['Reception Office', 'office'], blWN: ['Storage', 'service'],
      inES: ['First Aid', 'service'], inEN: ['Parcel Room', 'service'], blES: ['Café Kitchen', 'kitchen'], blEN: ['Plant Room', 'service'],
    });
  },
  office(out) {
    units(out, 'south', [
      { name: 'Open Office A', type: 'office', w: 20 },
      { name: 'Meeting Room 1', type: 'meeting', w: 6 },
      { name: 'Manager Office 1', type: 'office', w: 5 },
      { name: 'Manager Office 2', type: 'office', w: 5 },
      { name: 'Meeting Room 2', type: 'meeting', w: 8 },
      { name: 'Open Office B', type: 'office', w: 20 },
    ]);
    units(out, 'north', [
      { name: 'Open Office C', type: 'office', w: 24 },
      { name: 'Board Room', type: 'meeting', w: 10 },
      { name: 'Manager Office 3', type: 'office', w: 5 },
      { name: 'Manager Office 4', type: 'office', w: 5 },
      { name: 'Open Office D', type: 'office', w: 20 },
    ]);
    units(out, 'west', [{ name: 'Training Room', type: 'meeting', w: 1 }]);
    units(out, 'east', [{ name: 'Breakout Lounge', type: 'lounge', w: 1 }]);
    inner(out, {
      inWS: ['Pantry', 'kitchen'], inWN: ['Print Room', 'service'], blWS: ['Server Room', 'server'], blWN: ['Meeting Room 3', 'meeting'],
      inES: ['Toilets', 'bath'], inEN: ['Toilets', 'bath'], blES: ['Quiet Room', 'office'], blEN: ['Archive', 'service'],
    });
  },
  hotel(out, L) {
    let n = 1;
    const rooms = (count, w) =>
      Array.from({ length: count }, () => {
        const name = `Room ${L}${String(n++).padStart(2, '0')}`;
        return { name, id: `h${L}-${n}`, hotel: true, w };
      });
    units(out, 'south', rooms(16, 4));
    units(out, 'north', rooms(16, 4));
    units(out, 'west', rooms(4, 4.8));
    units(out, 'east', rooms(4, 4.8));
    inner(out, {
      inWS: ['Linen Room', 'service'], inWN: ['Housekeeping', 'service'], blWS: ['Breakfast Room', 'cafe'], blWN: ['Hotel Gym', 'lounge'],
      inES: ['Ice & Vending', 'service'], inEN: ['Luggage Store', 'service'], blES: ['Business Centre', 'office'], blEN: ['Laundry', 'service'],
    });
  },
  residential(out, L) {
    const letters = 'ABCDEFGHIJKL';
    let i = 0;
    const apt = (t, w) => ({ name: `Apt ${L}${letters[i++]} — ${t}`, flat: true, w });
    units(out, 'south', [apt('3BHK', 16), apt('2BHK', 12.4), apt('1BHK', 9.2), apt('1BHK', 9.2), apt('2BHK', 12.4)]);
    units(out, 'north', [apt('2BHK', 12.4), apt('1BHK', 9.2), apt('3BHK', 16), apt('1BHK', 9.2), apt('2BHK', 12.4)]);
    units(out, 'west', [apt('3BHK', 1)]);
    units(out, 'east', [apt('2BHK', 1)]);
    inner(out, {
      inWS: ['Laundry', 'service'], inWN: ['Bin Room', 'service'], blWS: ["Residents' Lounge", 'lounge'], blWN: ["Kids' Play Room", 'lounge'],
      inES: ['Storage Lockers', 'service'], inEN: ['Parcel Lockers', 'service'], blES: ['Co-working', 'office'], blEN: ['Residents Gym', 'lounge'],
    });
  },
  penthouse(out, L) {
    units(out, 'south', [{ name: `Penthouse ${L}A`, flat: true, w: 1 }, { name: `Penthouse ${L}B`, flat: true, w: 1 }]);
    units(out, 'north', [{ name: `Penthouse ${L}C`, flat: true, w: 1 }, { name: `Penthouse ${L}D`, flat: true, w: 1 }]);
    units(out, 'west', [{ name: 'Sky Lounge', type: 'lounge', w: 1 }]);
    units(out, 'east', [{ name: 'Indoor Pool', type: 'lounge', w: 1, id: 'pool' }]);
    inner(out, {
      inWS: ['Wine Room', 'service'], inWN: ['Concierge', 'office'], blWS: ['Private Cinema', 'lounge'], blWN: ['Spa', 'bath'],
      inES: ['Storage', 'service'], inEN: ['Butler Pantry', 'kitchen'], blES: ['Library', 'lounge'], blEN: ['Games Room', 'lounge'],
    });
  },
};

export function floorRooms(level) {
  const info = LEVELS[level];
  const out = [];
  if (info.kind === 'roof') {
    out.push(R('deck', 'Roof Deck', 'roof', -HX, -HZ, HX, HZ, { open: true }));
    core(out);
    return out;
  }
  skeleton(out);
  core(out);
  programmes[info.kind](out, level);
  return out;
}
