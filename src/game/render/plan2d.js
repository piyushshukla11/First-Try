// 2D floor plan, used by the HUD minimap and the Floor Plan view. North (-z) is up.
import { HX as TOWER_HX, HZ as TOWER_HZ, ST, TYPES, WALL_T } from '../constants.js';
import { STAIRS, localRect, toWorld } from '../layout/stairs.js';
import { isOpen } from '../layout/process.js';

export function planTransform(x, y, w, h, pad = 8, HX = TOWER_HX, HZ = TOWER_HZ) {
  const s = Math.min((w - 2 * pad) / (2 * HX), (h - 2 * pad) / (2 * HZ));
  const ox = x + (w - 2 * HX * s) / 2;
  const oy = y + (h - 2 * HZ * s) / 2;
  return { s, X: (v) => ox + (v + HX) * s, Y: (v) => oy + (v + HZ) * s, ox, oy };
}

export function drawPlan(ctx, floor, box, { labels = false } = {}) {
  const HX = floor.bounds?.hx ?? TOWER_HX;
  const HZ = floor.bounds?.hz ?? TOWER_HZ;
  const T = planTransform(box.x, box.y, box.w, box.h, box.pad ?? 8, HX, HZ);
  const { s, X, Y } = T;
  ctx.save();
  ctx.fillStyle = '#0b0b0b';
  ctx.fillRect(X(-HX), Y(-HZ), 2 * HX * s, 2 * HZ * s);
  // closed city blocks
  for (const b of floor.blocks || []) {
    ctx.fillStyle = '#3a3a3a';
    ctx.fillRect(X(b.x0), Y(b.z0), (b.x1 - b.x0) * s, (b.z1 - b.z0) * s);
    ctx.strokeStyle = '#737373';
    ctx.strokeRect(X(b.x0), Y(b.z0), (b.x1 - b.x0) * s, (b.z1 - b.z0) * s);
  }
  const city = !!floor.blocks;
  for (const r of floor.rooms) {
    const t = TYPES[r.type] || {};
    ctx.globalAlpha = t.safety ? 0.32 : city ? (r.id === 'district' ? 0.22 : isOpen(r) ? 0.2 : 0.32) : isOpen(r) ? 0.1 : 0.18;
    ctx.fillStyle = t.color || '#888';
    ctx.fillRect(X(r.x0), Y(r.z0), (r.x1 - r.x0) * s, (r.z1 - r.z0) * s);
  }
  ctx.globalAlpha = 1;
  // furniture
  ctx.fillStyle = '#1f1f1f';
  ctx.strokeStyle = '#3f3f3f';
  ctx.lineWidth = 1;
  for (const it of floor.furniture) {
    ctx.fillStyle = it.color === '#dc2626' ? '#7f1d1d' : '#1f1f1f';
    ctx.fillRect(X(it.x0), Y(it.z0), (it.x1 - it.x0) * s, (it.z1 - it.z0) * s);
    if (s > 4) ctx.strokeRect(X(it.x0), Y(it.z0), (it.x1 - it.x0) * s, (it.z1 - it.z0) * s);
  }
  // stairs: treads
  ctx.strokeStyle = '#f87171';
  ctx.lineWidth = 1;
  for (const st of floor.stairs || STAIRS) {
    for (let k = 0; k <= ST.risers; k++) {
      const u = ST.land + k * ST.tread;
      const a = toWorld(st, u, 0);
      const b = toWorld(st, u, ST.wid);
      ctx.beginPath();
      ctx.moveTo(X(a.x), Y(a.z));
      ctx.lineTo(X(b.x), Y(b.z));
      ctx.stroke();
    }
    const sep = localRect(st, ST.land, ST.flightEnd, ST.sep[0], ST.sep[1]);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(X(sep.x0), Y(sep.z0), (sep.x1 - sep.x0) * s, Math.max(1, (sep.z1 - sep.z0) * s));
  }
  // lift
  const lift = floor.rooms.find((r) => r.type === 'lift');
  if (lift) {
    ctx.strokeStyle = '#737373';
    ctx.beginPath();
    ctx.moveTo(X(lift.x0), Y(lift.z0));
    ctx.lineTo(X(lift.x1), Y(lift.z1));
    ctx.moveTo(X(lift.x1), Y(lift.z0));
    ctx.lineTo(X(lift.x0), Y(lift.z1));
    ctx.stroke();
  }
  // walls
  ctx.lineCap = 'square';
  for (const p of floor.pieces) {
    ctx.strokeStyle = p.color === '#dc2626' || p.color === '#ef4444' ? '#f87171' : '#e5e5e5';
    ctx.lineWidth = Math.max(1.2, WALL_T * s * 1.2);
    ctx.beginPath();
    if (p.axis === 'x') {
      ctx.moveTo(X(p.a), Y(p.c));
      ctx.lineTo(X(p.b), Y(p.c));
    } else {
      ctx.moveTo(X(p.c), Y(p.a));
      ctx.lineTo(X(p.c), Y(p.b));
    }
    ctx.stroke();
  }
  // facade / roof edges
  ctx.strokeStyle = '#a3a3a3';
  ctx.lineWidth = Math.max(1.5, s * 0.2);
  if (floor.level > 0 && floor.blocks) for (const r of floor.rooms) ctx.strokeRect(X(r.x0), Y(r.z0), (r.x1 - r.x0) * s, (r.z1 - r.z0) * s);
  else ctx.strokeRect(X(-HX), Y(-HZ), 2 * HX * s, 2 * HZ * s);
  if (labels && s > 5) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const r of floor.rooms) {
      const w = (r.x1 - r.x0) * s;
      const h = (r.z1 - r.z0) * s;
      if (w < 34 || h < 14 || r.type === 'lift') continue;
      const name = r.type === 'living' && r.unit ? r.unit : r.name;
      const size = Math.max(8, Math.min(12, s * 0.9));
      ctx.font = `${size}px ui-sans-serif, system-ui, sans-serif`;
      ctx.fillStyle = TYPES[r.type]?.safety ? '#fca5a5' : '#d4d4d4';
      const lines = ctx.measureText(name).width > w - 6 ? name.split(/ (?=[^ ]+$)| — /) : [name];
      lines.forEach((ln, i) => ctx.fillText(ln, X((r.x0 + r.x1) / 2), Y((r.z0 + r.z1) / 2) + (i - (lines.length - 1) / 2) * (size + 2)));
    }
  }
  ctx.restore();
  return T;
}

export function drawMarker(ctx, T, x, z, yaw, color = '#ffffff', cone = true) {
  const px = T.X(x);
  const py = T.Y(z);
  if (cone) {
    const a = -yaw - Math.PI / 2; // world forward (-sin yaw, -cos yaw) -> canvas angle
    const r = Math.max(14, T.s * 6);
    const g = ctx.createRadialGradient(px, py, 0, px, py, r);
    g.addColorStop(0, 'rgba(255,255,255,0.45)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.arc(px, py, r, a - 0.6, a + 0.6);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(px, py, Math.max(2.5, T.s * 0.35), 0, Math.PI * 2);
  ctx.fill();
}
