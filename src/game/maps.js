// Map registry. Worlds are built once per process and shared (the server runs many rooms on them).
import { World } from './world/world.js';
import { CityWorld } from './world/city.js';
import { DOCKS, DOCKS_LEVELS, DOCKS_TEAM_ZONES, buildDocks } from './layout/docks.js';

// Gullhaven Docks (an outdoor map built like the city)
const GULLHAVEN = {
  id: 'docks',
  info: DOCKS,
  levels: DOCKS_LEVELS,
  build: buildDocks,
  teamZones: DOCKS_TEAM_ZONES,
  overview: { pos: [70, 105, 92], target: [0, 0, 0] },
  spawn: [0, -4],
  // the west lane, the middle of the container yard, the east lane
  dom: [
    { id: 'A', x: -35, z: -4, r: 5 },
    { id: 'B', x: 0, z: -4, r: 6.5 },
    { id: 'C', x: 35, z: -4, r: 5 },
  ],
  // Red's flag on the west berth, Blue's on the east berth
  flags: [
    [-50, -3],
    [50, -3],
  ],
  crates: ['street', 'plaza', 'yard'],
  sun: 25, // low in the south: looking out over the water is not looking into the sun
};
import { Nav } from './world/nav.js';

export const MAPS = {
  tower: {
    id: 'tower',
    name: 'Halden Tower',
    blurb: 'Nine storeys of offices, hotel floors and flats. Two fire stairs, a lift and a roof.',
    size: '64 × 44 m · 9 storeys',
    make: () => new World(),
  },
  city: {
    id: 'city',
    name: 'Kessler District',
    blurb: 'Streets, a market square, a container yard and seven buildings you can enter, with stairs to their roofs.',
    size: '124 × 92 m · street + rooftops',
    make: () => new CityWorld(),
    outdoor: true,
  },
  docks: {
    id: 'docks',
    name: 'Gullhaven Docks',
    blurb: 'A harbour quay under two cranes, a maze of container stacks, and six buildings to enter, with stairs to their roofs.',
    size: '120 × 88 m · quay + rooftops',
    make: () => new CityWorld(GULLHAVEN),
    outdoor: true,
  },
};
export const MAP_IDS = Object.keys(MAPS);
export const MODES = {
  ffa: { id: 'ffa', blurb: 'Everyone for themselves. Most kills wins.', name: 'Free-for-all', short: 'FFA', teams: false, limits: [10, 20, 30], online: 25, unit: 'kills' },
  tdm: { id: 'tdm', blurb: 'Red against Blue. Team kills count.', name: 'Team deathmatch', short: 'TDM', teams: true, limits: [25, 40, 60], online: 50, unit: 'team kills' },
  dom: { id: 'dom', blurb: 'Hold the three points A, B and C. Every point held scores for your team.', name: 'Domination', short: 'DOM', teams: true, limits: [100, 200, 300], online: 200, unit: 'points' },
  ctf: { id: 'ctf', blurb: 'Take the enemy flag and bring it to yours, while your own is at home.', name: 'Capture the flag', short: 'CTF', teams: true, limits: [3, 5, 7], online: 3, unit: 'captures' },
  hunt: { id: 'hunt', blurb: 'One Hunter with double health, seen by everyone, against everyone else. Kill the Hunter to become the Hunter. Only kills involving the Hunter count.', name: 'Hunt', short: 'HUNT', teams: false, limits: [8, 12, 20], online: 12, unit: 'kills' },
};
export const isTeamMode = (mode) => !!MODES[mode]?.teams;
export const TEAMS = [
  { id: 0, name: 'Red', color: '#ef4444', soft: '#fca5a5' },
  { id: 1, name: 'Blue', color: '#3b82f6', soft: '#93c5fd' },
];

const cache = new Map();
// { world, nav } for a map id (unknown ids fall back to the tower)
export function getMap(id) {
  const key = MAPS[id] ? id : 'tower';
  if (!cache.has(key)) {
    const world = MAPS[key].make();
    cache.set(key, { world, nav: new Nav(world) });
  }
  return cache.get(key);
}
