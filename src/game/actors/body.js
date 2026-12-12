// Character physics shared by the player and the bots: circle vs walls with sliding,
// door-frame nudging, step-following ground (stairs), gravity and jumping.
import { RADIUS } from '../constants.js';

export const GRAVITY = 22;
export const JUMP_V = 6.2;

export function makeBody(x, y, z) {
  return { x, y, z, vy: 0, grounded: true, phase: false };
}

export function stepBody(world, b, vx, vz, dt) {
  // momentum from a leap or a knock-back, kept while airborne
  if (b.lvx || b.lvz) {
    vx += b.lvx;
    vz += b.lvz;
  }
  b.x += vx * dt;
  b.z += vz * dt;
  if (!b.phase) world.doorNudge(b, vx, vz, dt);
  world.collide(b, RADIUS, b.phase);
  const y0 = b.y;
  const g = world.ground(b.x, b.z, b.y);
  if (b.grounded && b.vy <= 0 && g >= b.y - 0.55) {
    b.y = g;
    b.vy = 0;
  } else {
    b.grounded = false;
    b.vy -= GRAVITY * dt;
    b.y += b.vy * dt;
    const g2 = world.ground(b.x, b.z, Math.max(b.y, g));
    if (b.y <= g2) {
      b.y = g2;
      b.vy = 0;
      b.grounded = true;
    }
  }
  if (b.grounded && b.vy <= 0) b.lvx = b.lvz = 0;
  // stepping down a stair can bring walls that end at the old height into play: check again
  if (Math.abs(b.y - y0) > 0.01) world.collide(b, RADIUS, b.phase);
}

export function jump(b) {
  if (!b.grounded) return false;
  b.vy = JUMP_V;
  b.grounded = false;
  return true;
}
