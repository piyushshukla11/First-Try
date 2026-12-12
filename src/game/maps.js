// Map registry. Worlds are built once per process and shared (the server runs many rooms on them).
import { World } from './world/world.js';
import { CityWorld } from './world/city.js';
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
  },
};
export const MAP_IDS = Object.keys(MAPS);
export const MODES = {
  ffa: { id: 'ffa', name: 'Free-for-all', short: 'FFA' },
  tdm: { id: 'tdm', name: 'Team deathmatch', short: 'TDM' },
};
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
