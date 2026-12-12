import { useEffect, useRef, useState } from 'react';
import { drawPlan, drawMarker } from './game/render/plan2d.js';

export default function FloorPlanView({ engine, onWalk }) {
  const [level, setLevel] = useState(() => engine.getLevel());
  const ref = useRef(null);
  const world = engine.world;
  const floor = world.floors[Math.min(level, world.levels - 1)];
  const LEVELS = world.floors.map((f) => world.levelInfo(f.level));

  useEffect(() => {
    const c = ref.current;
    const draw = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      c.width = c.clientWidth * dpr;
      c.height = c.clientHeight * dpr;
      const ctx = c.getContext('2d');
      const T = drawPlan(ctx, floor, { x: 0, y: 0, w: c.width, h: c.height, pad: 24 * dpr }, { labels: true });
      const p = engine.getPlayer();
      if (p.level === level) drawMarker(ctx, T, p.x, p.z, p.yaw, '#ffffff', true);
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(c);
    return () => ro.disconnect();
  }, [floor, level, engine]);

  const rooms = floor.rooms.filter((r) => r.type !== 'lift').length;
  return (
    <div className="planview">
      <canvas ref={ref} />
      <div className="panel plan-side">
        <div className="plan-head mono">
          FLOOR PLAN · {level + 1}/{LEVELS.length}
        </div>
        <div className="plan-name">
          {LEVELS[level].name} <span className="muted">· {LEVELS[level].programme}</span>
        </div>
        <div className="mono muted small">
          {world.code}-{LEVELS[level].code} · {rooms} areas · {floor.doors.length} doors · {world.hx * 2} × {world.hz * 2} m
        </div>
        <div className="levels">
          {[...LEVELS.keys()].reverse().map((i) => (
            <button key={i} className={i === level ? 'on' : ''} onClick={() => setLevel(i)}>
              <span className="mono">{LEVELS[i].code.slice(0, 3)}</span> {LEVELS[i].name} <span className="muted">· {LEVELS[i].programme}</span>
            </button>
          ))}
        </div>
        <button className="primary" onClick={onWalk}>
          Walk in first person
        </button>
      </div>
    </div>
  );
}
