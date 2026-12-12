import { makeBody } from './body.js';
import { newPowerState } from './powers.js';

let nextId = 1;

export class Actor {
  constructor(char, isPlayer = false) {
    this.id = nextId++;
    this.char = char;
    this.name = char.name;
    this.isPlayer = isPlayer;
    this.body = makeBody(0, 0, -5);
    this.yaw = 0;
    this.pitch = 0;
    this.health = 100;
    this.alive = true;
    this.powers = newPowerState(char.powers);
    this.kills = 0;
    this.deaths = 0;
    this.respawnAt = 0;
    this.fireReadyAt = 0;
    this.revealUntil = 0;
    this.lastDamageAt = -99;
    this.riding = null;
    this.figure = null;
    this.brain = null;
    this.moving = 0;
  }

  get x() {
    return this.body.x;
  }
  get z() {
    return this.body.z;
  }
}

export const forward = (yaw) => ({ x: -Math.sin(yaw), z: -Math.cos(yaw) });
export const yawTo = (dx, dz) => Math.atan2(-dx, -dz);
export const angleDiff = (a, b) => {
  let d = a - b;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
};
