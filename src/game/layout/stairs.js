// Switch-back fire stairs. Same footprint on every storey, so the shaft is continuous:
// walk up lane A, turn on the half-landing, walk up lane B and you are on the next floor.
import { ST, STOREY } from '../constants.js';

export const STAIRS = [
  { id: 'W', roomId: 'stairW', ox: -4, oz: -1.4, ux: -1, uz: 0, vx: 0, vz: 1 },
  { id: 'E', roomId: 'stairE', ox: 4, oz: -1.4, ux: 1, uz: 0, vx: 0, vz: 1 },
];

export function toLocal(st, x, z) {
  const dx = x - st.ox;
  const dz = z - st.oz;
  return { u: dx * st.ux + dz * st.uz, v: dx * st.vx + dz * st.vz };
}

export function toWorld(st, u, v) {
  return { x: st.ox + u * st.ux + v * st.vx, z: st.oz + u * st.uz + v * st.vz };
}

export function localRect(st, u0, u1, v0, v1) {
  const a = toWorld(st, u0, v0);
  const b = toWorld(st, u1, v1);
  return { x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), z0: Math.min(a.z, b.z), z1: Math.max(a.z, b.z) };
}

const laneSplit = (ST.sep[0] + ST.sep[1]) / 2;

// Height (above the storey's floor) of the flights that start on a storey, or null outside them.
export function flightHeight(u, v) {
  if (u < ST.land || u > ST.len || v < 0 || v > ST.wid) return null;
  const half = ST.risers * ST.rise;
  if (u >= ST.flightEnd) return half;
  const k = Math.min(ST.risers - 1, Math.floor((u - ST.land) / ST.tread));
  if (v < laneSplit) return (k + 1) * ST.rise;
  return half + (ST.risers - k) * ST.rise;
}

// The part of the slab cut away above a stair (everything past the floor-level landing).
export function holeRect(st) {
  return localRect(st, ST.land, ST.len, 0, ST.wid);
}

export function inHole(st, x, z) {
  const { u, v } = toLocal(st, x, z);
  return u > ST.land && u < ST.len && v > 0 && v < ST.wid;
}

// Extra colliders a storey gets from its stairs: lane separator and the safety rails that close
// the lane leading below the stair's lowest storey and the lane leading above its top one.
// A stair runs from storey st.from (default 0) to st.to (default the roof).
export function stairColliders(level, roofLevel, stairs = STAIRS) {
  const base = level * STOREY;
  const out = [];
  for (const st of stairs) {
    const from = st.from ?? 0;
    const to = st.to ?? roofLevel;
    if (level < from || level > to) continue;
    if (level < to) {
      out.push({ ...localRect(st, ST.land, ST.flightEnd, ST.sep[0], ST.sep[1]), y0: base, y1: base + STOREY, kind: 'wall', color: '#dc2626', render: 'sep' });
    }
    if (level === from) {
      out.push({ ...localRect(st, ST.land - 0.05, ST.land + 0.05, ST.laneB[0], ST.laneB[1]), y0: base, y1: base + 1.0, kind: 'wall', color: '#dc2626', render: 'rail' });
    }
    if (level === to) {
      out.push({ ...localRect(st, ST.land - 0.05, ST.land + 0.05, ST.laneA[0], ST.sep[1]), y0: base, y1: base + 1.0, kind: 'wall', color: '#dc2626', render: 'rail' });
    }
  }
  return out;
}

// Way-points (stair-local u, v) a character follows to climb or descend one storey.
export const STAIR_PATH_UP = [
  [0.8, 0.65],
  [4.7, 0.65],
  [4.7, 2.15],
  [0.8, 2.15],
];
export const STAIR_PATH_DOWN = [
  [0.8, 2.15],
  [4.7, 2.15],
  [4.7, 0.65],
  [0.8, 0.65],
];
