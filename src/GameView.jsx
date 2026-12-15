import { useEffect, useRef, useState } from 'react';
import { createGame } from './game/engine.js';
import { POWERS } from './game/actors/powers.js';
import { HEROES, heroById, botCharacter } from './game/actors/characters.js';
import { WEAPONS, PRIMARIES, GRENADES } from './game/actors/weapons.js';
import { MAPS, MAP_IDS, MODES, TEAMS, isTeamMode } from './game/maps.js';
import { roomInfo } from './game/net.js';
import { loadProfile, levelOf, resetProfile, XP } from './game/profile.js';
import { ACTIONS, bindingsFor, keyName, rebind, PAD_HELP } from './game/controls.js';

const Key = ({ k }) => <kbd>{k}</kbd>;
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const VIEWS = [
  ['overview', 'Menu'],
  ['fp', 'First Person'],
  ['plan', 'Map'],
];
const LIMITS = Object.fromEntries(Object.values(MODES).map((m) => [m.id, m.limits]));
const teamName = (t) => (t == null ? '' : TEAMS[t].name);
const teamColor = (t) => (t == null ? undefined : TEAMS[t].soft);

function HeroPicker({ value, onChange, compact = false }) {
  return (
    <div className={`heroes ${compact ? 'compact' : ''}`}>
      {HEROES.map((h) => (
        <button key={h.id} className={`herocard ${value === h.id ? 'on' : ''}`} style={{ '--hc': h.color }} onClick={() => onChange(h.id)} title={h.blurb}>
          <span className="hero-top">
            <i />
            <b>{h.name}</b>
            <span className="muted small">{h.role}</span>
          </span>
          {!compact && (
            <span className="hero-abil small">
              {h.abilities.map((id) => POWERS[id].name).join(' · ')} · <span className="ultname">{POWERS[h.ult].name}</span>
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

function HeroDetail({ id }) {
  const h = heroById(id);
  return (
    <div className="herodetail" style={{ '--hc': h.color }}>
      <div className="muted small">{h.blurb}</div>
      {[...h.abilities, h.ult].map((pid, i) => (
        <div key={pid} className="abil-row small">
          <kbd>{i + 1}</kbd> <b>{POWERS[pid].name}</b>
          {POWERS[pid].ult && <span className="ulttag">ULTIMATE</span>} <span className="muted">— {POWERS[pid].desc}</span>
        </div>
      ))}
    </div>
  );
}

function LoadoutPicker({ value, onChange }) {
  return (
    <div className="loadout">
      <div className="seg">
        {PRIMARIES.map((id) => (
          <button key={id} className={value.primary === id ? 'on' : ''} onClick={() => onChange({ ...value, primary: id })} title={`${WEAPONS[id].mag} rounds, ${WEAPONS[id].auto ? 'automatic' : 'one shot per click'}`}>
            {WEAPONS[id].name}
          </button>
        ))}
      </div>
      <div className="seg">
        {Object.entries(GRENADES).map(([id, g]) => (
          <button key={id} className={value.grenade === id ? 'on' : ''} onClick={() => onChange({ ...value, grenade: id })} title={g.desc}>
            {g.name} grenade
          </button>
        ))}
      </div>
      <div className="muted small">+ Pistol. {GRENADES[value.grenade].desc} Two per life; ammo crates give them back.</div>
    </div>
  );
}

const weaponName = (id) => WEAPONS[id]?.name || GRENADES[id]?.name || POWERS[id]?.name || id || '—';

function LevelBadge() {
  const lv = levelOf(loadProfile().xp);
  return (
    <span className="lvbadge" title={`${lv.into}/${lv.need} XP to the next level`}>
      LV {lv.level} <span>{lv.rank}</span>
    </span>
  );
}

function ProfileTab() {
  const [p, setP] = useState(loadProfile);
  const lv = levelOf(p.xp);
  const kd = p.deaths ? (p.kills / p.deaths).toFixed(2) : p.kills.toFixed(2);
  const hours = Math.floor(p.seconds / 3600);
  const mins = Math.floor((p.seconds % 3600) / 60);
  return (
    <>
      <div className="profile-head">
        <div className="lvbig">{lv.level}</div>
        <div>
          <b>{lv.rank}</b>
          <div className="muted small">
            {lv.into} / {lv.need} XP to level {lv.level + 1}
          </div>
          <div className="xpbar">
            <i style={{ width: `${(lv.into / lv.need) * 100}%` }} />
          </div>
        </div>
      </div>
      <div className="statgrid">
        {[
          ['Matches', p.matches],
          ['Wins', p.wins],
          ['Kills', p.kills],
          ['Deaths', p.deaths],
          ['K/D', kd],
          ['Headshots', p.headshots],
          ['Flag captures', p.flags],
          ['Points taken', p.points],
          ['Best streak', p.bestStreak],
          ['Time played', `${hours}h ${mins}m`],
        ].map(([k, v]) => (
          <div key={k}>
            <span className="muted small">{k}</span>
            <b className="mono">{v}</b>
          </div>
        ))}
      </div>
      <div className="mini-head mono">CHARACTERS</div>
      <table className="herostats">
        <tbody>
          {HEROES.map((h) => {
            const r = p.heroes[h.id] || { matches: 0, kills: 0, deaths: 0, wins: 0 };
            return (
              <tr key={h.id}>
                <td>
                  <i style={{ background: h.color }} /> {h.name}
                </td>
                <td className="mono muted">{r.matches} games</td>
                <td className="mono">{r.kills} K</td>
                <td className="mono muted">{r.deaths} D</td>
                <td className="mono muted">{r.wins} W</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="muted small">
        XP: {XP.kill} a kill (+{XP.head} headshot), {XP.flag} a flag capture, {XP.point} a point, {XP.match} a finished match, {XP.win} a win. Saved in this browser.
      </div>
      <button
        className="resetkeys"
        onClick={() => {
          if (confirm('Reset your level and stats?')) {
            resetProfile();
            setP(loadProfile());
          }
        }}
      >
        Reset stats
      </button>
    </>
  );
}

function MapPicker({ value, onChange }) {
  return (
    <div className="maps">
      {MAP_IDS.map((id) => (
        <button key={id} className={`mapcard ${value === id ? 'on' : ''} map-${id}`} onClick={() => onChange(id)}>
          <b>{MAPS[id].name}</b>
          <span className="muted small blurb">{MAPS[id].blurb}</span>
          <span className="mono muted small">{MAPS[id].size}</span>
        </button>
      ))}
    </div>
  );
}

function ModePicker({ value, onChange }) {
  return (
    <>
      <div className="seg wrap">
        {Object.values(MODES).map((m) => (
          <button key={m.id} className={value === m.id ? 'on' : ''} onClick={() => onChange(m.id)} title={m.blurb}>
            {m.name}
          </button>
        ))}
      </div>
      <div className="muted small modeblurb">{MODES[value]?.blurb}</div>
    </>
  );
}

function TeamBoard({ rows, limit, ts }) {
  return (
    <div className="teamboard">
      {[0, 1].map((t) => (
        <div key={t} className={`teamcol team-${t}`}>
          <div className="team-head">
            <span>{TEAMS[t].name}</span>
            <b className="mono">{ts ? ts[t] : rows.filter((r) => r.team === t).reduce((a, r) => a + r.k, 0)}</b>
          </div>
          <table>
            <tbody>
              {rows
                .filter((r) => r.team === t)
                .map((r) => (
                  <tr key={r.name} className={r.you ? 'you' : ''}>
                    <td>{r.name}</td>
                    <td className="mono">{r.k}</td>
                    <td className="mono muted">{r.d}</td>
                    <td className="mono muted ping">{r.ping != null ? `${r.ping} ms` : ''}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}

function Settings({ eng, onClose }) {
  const [s, setS] = useState(() => eng.settings());
  const set = (patch) => setS(eng.setSettings(patch));
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="panel modal">
        <div className="modal-head">
          <b>Settings</b>
          <button className="x" onClick={onClose}>
            ✕
          </button>
        </div>
        <label>Graphics</label>
        <div className="seg">
          {['low', 'medium', 'high'].map((q) => (
            <button key={q} className={s.quality === q ? 'on' : ''} onClick={() => set({ quality: q })}>
              {q[0].toUpperCase() + q.slice(1)}
            </button>
          ))}
        </div>
        <p className="muted small">Low: no shadows or glow, fastest. High: ambient occlusion and sharper shadows.</p>
        <label>
          Field of view <span className="mono muted">{s.fov}°</span>
        </label>
        <input type="range" min="60" max="100" value={s.fov} onChange={(e) => set({ fov: +e.target.value })} />
        <label>
          Mouse sensitivity <span className="mono muted">{s.sens.toFixed(2)}</span>
        </label>
        <input type="range" min="0.2" max="3" step="0.05" value={s.sens} onChange={(e) => set({ sens: +e.target.value })} />
        <label>
          Volume <span className="mono muted">{Math.round(s.volume * 100)}%</span>
        </label>
        <input type="range" min="0" max="1" step="0.05" value={s.volume} onChange={(e) => set({ volume: +e.target.value })} />
        <div className="checks">
          <label className="check">
            <input type="checkbox" checked={s.invertY} onChange={(e) => set({ invertY: e.target.checked })} /> Invert mouse Y
          </label>
          <label className="check">
            <input type="checkbox" checked={s.labels} onChange={(e) => set({ labels: e.target.checked })} /> Room labels in battle
          </label>
          <label className="check">
            <input type="checkbox" checked={s.autoQuality} onChange={(e) => set({ autoQuality: e.target.checked })} /> Lower graphics automatically when the game runs slow
          </label>
          <label className="check">
            <input type="checkbox" checked={s.stats} onChange={(e) => set({ stats: e.target.checked })} /> Show frame rate and ping (F3)
          </label>
        </div>
        <CrosshairEditor value={s.crosshair} onChange={(c) => set({ crosshair: c })} />
        <KeyBinds keys={s.keys || {}} onChange={(k) => set({ keys: k })} />
        <label>Controller</label>
        <div className="padhelp small">
          {PAD_HELP.map(([b, what]) => (
            <span key={b}>
              <b>{b}</b> <span className="muted">{what}</span>
            </span>
          ))}
        </div>
        <p className="muted small">Plug in a controller (Xbox or PlayStation layout) and move a stick: it takes over right away.</p>
      </div>
    </div>
  );
}

const XH_DEFAULT = { style: 'cross', color: '#ffffff', size: 9, gap: 4, thick: 2 };
// the crosshair, drawn from the settings (also used as the editor's preview)
function Crosshair({ cfg, className = '' }) {
  const c = { ...XH_DEFAULT, ...(cfg || {}) };
  const span = 2 * (c.size + c.gap) + c.thick;
  const mid = (span - c.thick) / 2;
  const bar = { position: 'absolute', background: c.color };
  const parts = [];
  if (c.style === 'cross' || c.style === 'crossdot') {
    parts.push({ ...bar, left: mid, top: 0, width: c.thick, height: c.size });
    parts.push({ ...bar, left: mid, bottom: 0, width: c.thick, height: c.size });
    parts.push({ ...bar, top: mid, left: 0, width: c.size, height: c.thick });
    parts.push({ ...bar, top: mid, right: 0, width: c.size, height: c.thick });
  }
  if (c.style === 'dot' || c.style === 'crossdot') parts.push({ ...bar, left: mid - c.thick * 0.5, top: mid - c.thick * 0.5, width: c.thick * 2, height: c.thick * 2, borderRadius: '50%' });
  if (c.style === 'circle') parts.push({ position: 'absolute', left: c.gap, top: c.gap, width: span - 2 * c.gap, height: span - 2 * c.gap, border: `${c.thick}px solid ${c.color}`, borderRadius: '50%', boxSizing: 'border-box', background: 'transparent' });
  return (
    <div className={`crosshair custom ${className}`} style={{ width: span, height: span }}>
      {parts.map((st, i) => (
        <i key={i} style={st} />
      ))}
    </div>
  );
}

function CrosshairEditor({ value, onChange }) {
  const c = { ...XH_DEFAULT, ...(value || {}) };
  const set = (patch) => onChange({ ...c, ...patch });
  return (
    <>
      <label>Crosshair</label>
      <div className="xh-edit">
        <div className="xh-preview">
          <Crosshair cfg={c} />
        </div>
        <div className="xh-controls">
          <div className="seg">
            {[['cross', 'Cross'], ['crossdot', 'Cross + dot'], ['dot', 'Dot'], ['circle', 'Circle']].map(([id, l]) => (
              <button key={id} className={c.style === id ? 'on' : ''} onClick={() => set({ style: id })}>
                {l}
              </button>
            ))}
          </div>
          <div className="swatches">
            {['#ffffff', '#4ade80', '#22d3ee', '#facc15', '#f472b6', '#f87171'].map((col) => (
              <button key={col} className={c.color === col ? 'on' : ''} style={{ background: col }} onClick={() => set({ color: col })} aria-label={col} />
            ))}
          </div>
          {[['size', 'Length', 2, 20], ['gap', 'Gap', 0, 14], ['thick', 'Thickness', 1, 5]].map(([k, l, lo, hi]) => (
            <label key={k} className="xh-range small">
              {l} <input type="range" min={lo} max={hi} value={c[k]} onChange={(e) => set({ [k]: +e.target.value })} />
            </label>
          ))}
        </div>
      </div>
    </>
  );
}

function KeyBinds({ keys, onChange }) {
  const [waiting, setWaiting] = useState(null);
  useEffect(() => {
    if (!waiting) return;
    const onKey = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code !== 'Escape') onChange(rebind(keys, waiting, e.code));
      setWaiting(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [waiting, keys]);
  const binds = bindingsFor(keys);
  return (
    <>
      <label>
        Keys <span className="muted small">· click one, then press the new key (Esc cancels)</span>
      </label>
      <div className="keybinds">
        {ACTIONS.map((a) => (
          <div key={a.id} className="kb-row">
            <span className="small">{a.label}</span>
            <button className={waiting === a.id ? 'on' : ''} onClick={() => setWaiting(a.id)}>
              {waiting === a.id ? 'Press a key…' : [...new Set(binds[a.id].map(keyName))].join(' / ')}
            </button>
          </div>
        ))}
      </div>
      <button className="resetkeys" onClick={() => onChange({})}>
        Reset keys to default
      </button>
    </>
  );
}

function Controls() {
  return (
    <div className="controls-list">
      <div>
        <Key k="W" />
        <Key k="A" />
        <Key k="S" />
        <Key k="D" /> move · <Key k="Shift" /> run · <Key k="C" /> crouch · <Key k="Space" /> jump
      </div>
      <div>
        <Key k="Click" /> fire · <Key k="RMB" /> aim · <Key k="R" /> reload
      </div>
      <div>
        <Key k="5" /> main gun · <Key k="6" /> pistol · wheel: switch · <Key k="G" /> grenade
      </div>
      <div>
        <Key k="1" /> <Key k="2" /> abilities · <Key k="3" /> or <Key k="X" /> ultimate
      </div>
      <div>
        <Key k="E" />/<Key k="Q" /> up/down at the lift or a stair (or walk the steps)
      </div>
      <div>
        <Key k="Tab" /> scores · <Key k="Esc" /> menu · <Key k="F3" /> frame rate · online: <Key k="Enter" /> chat, <Key k="T" /> team chat
      </div>
    </div>
  );
}

// Phones and tablets: a coarse pointer (a finger) and no fine one (a mouse)
const TOUCH = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches && !window.matchMedia?.('(pointer: fine)').matches;

// On-screen controls: a stick wherever the left thumb lands, drag anywhere on the right to look,
// and buttons. Each finger is tracked by its pointer id, so moving, looking and firing work together.
// keep a finger's moves coming to the control it started on (even when it slides off)
const capture = (e) => {
  try {
    e.currentTarget.setPointerCapture(e.pointerId);
  } catch {
    /* the pointer is already gone */
  }
};

function TouchControls({ api, h, setBoard }) {
  const stick = useRef(null); // { id, x0, y0 }
  const look = useRef(new Map()); // pointer id -> last x, y
  const [knob, setKnob] = useState(null);
  const [crouch, setCrouch] = useState(false);
  const [aim, setAim] = useState(false);
  const R = 56;
  const onStick = {
    onPointerDown: (e) => {
      capture(e);
      stick.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY };
      setKnob({ x0: e.clientX, y0: e.clientY, dx: 0, dy: 0 });
    },
    onPointerMove: (e) => {
      const s = stick.current;
      if (!s || s.id !== e.pointerId) return;
      let dx = e.clientX - s.x0;
      let dy = e.clientY - s.y0;
      const d = Math.hypot(dx, dy);
      if (d > R) {
        dx = (dx / d) * R;
        dy = (dy / d) * R;
      }
      api.stick(dx / R, dy / R);
      setKnob({ x0: s.x0, y0: s.y0, dx, dy });
    },
  };
  const endStick = (e) => {
    if (stick.current?.id !== e.pointerId) return;
    stick.current = null;
    api.stick(0, 0);
    setKnob(null);
  };
  // drag to look (also while holding the fire button)
  const lookDown = (e) => {
    capture(e);
    look.current.set(e.pointerId, [e.clientX, e.clientY]);
  };
  const lookMove = (e) => {
    const p = look.current.get(e.pointerId);
    if (!p) return;
    api.look(e.clientX - p[0], e.clientY - p[1]);
    look.current.set(e.pointerId, [e.clientX, e.clientY]);
  };
  const lookUp = (e) => look.current.delete(e.pointerId);
  const tap = (name) => ({
    onPointerDown: (e) => {
      e.stopPropagation();
      api.action(name);
    },
  });
  const pw = h.powers || [];
  return (
    <div className="touchui">
      <div className="tz-left" {...onStick} onPointerUp={endStick} onPointerCancel={endStick} />
      <div className="tz-right" onPointerDown={lookDown} onPointerMove={lookMove} onPointerUp={lookUp} onPointerCancel={lookUp} />
      {knob && (
        <div className="tstick" style={{ left: knob.x0, top: knob.y0 }}>
          <i style={{ transform: `translate(${knob.dx}px, ${knob.dy}px)` }} />
        </div>
      )}
      <button className="tb tmenu" onPointerDown={(e) => (e.stopPropagation(), api.stop())}>
        ❚❚
      </button>
      <button className="tb tscores" onPointerDown={(e) => (e.stopPropagation(), setBoard(true))} onPointerUp={() => setBoard(false)} onPointerCancel={() => setBoard(false)} onPointerLeave={() => setBoard(false)}>
        ☰
      </button>
      <div className="tbtns">
        <button
          className="tb fire"
          onPointerDown={(e) => {
            e.stopPropagation();
            lookDown(e);
            api.fire(true);
          }}
          onPointerMove={lookMove}
          onPointerUp={(e) => (lookUp(e), api.fire(false))}
          onPointerCancel={(e) => (lookUp(e), api.fire(false))}
        >
          FIRE
        </button>
        <button className={`tb aim ${aim ? 'on' : ''}`} onPointerDown={(e) => (e.stopPropagation(), api.aim(!aim), setAim(!aim))}>
          AIM
        </button>
        <button className="tb jump" {...tap('jump')}>
          JUMP
        </button>
        <button className={`tb crouch ${crouch ? 'on' : ''}`} onPointerDown={(e) => (e.stopPropagation(), api.crouch(!crouch), setCrouch(!crouch))}>
          CROUCH
        </button>
        <button className="tb reload" {...tap('reload')}>
          R
        </button>
        <button className="tb swap" {...tap('switch')}>
          ⇄
        </button>
        <button className="tb nade" {...tap('grenade')}>
          G{h.grenade ? <small>{h.grenade.count}</small> : null}
        </button>
      </div>
      <div className="tpowers">
        {pw.map((p, i) => (
          <button key={p.id} className={`tb pw ${p.ult ? 'ult' : ''} ${p.active ? 'on' : ''} ${(p.ult ? p.charge < 100 : p.cd > 0) ? 'cd' : ''}`} {...tap(['ability1', 'ability2', 'ultimate'][i])}>
            {p.name}
            <small>{p.ult ? `${p.charge}%` : p.cd > 0 ? Math.ceil(p.cd) : ''}</small>
          </button>
        ))}
      </div>
      {h.prompt && (
        <div className="tstairs">
          {h.prompt.up && (
            <button className="tb" {...tap('floorUp')}>
              ▲ UP
            </button>
          )}
          {h.prompt.down && (
            <button className="tb" {...tap('floorDown')}>
              ▼ DOWN
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export default function GameView({ view, setView, onReady }) {
  const [mapId, setMapId] = useState(() => (MAPS[localStorage.getItem('phaseline-map')] ? localStorage.getItem('phaseline-map') : 'tower'));
  const [matchMode, setMatchMode] = useState(() => (MODES[localStorage.getItem('phaseline-mode')] ? localStorage.getItem('phaseline-mode') : 'ffa'));
  const [roomState, setRoomState] = useState(null);
  const [hero, setHeroState] = useState(() => (HEROES.some((x) => x.id === localStorage.getItem('phaseline-hero')) ? localStorage.getItem('phaseline-hero') : HEROES[0].id));
  const heroRef = useRef(hero);
  const [loadout, setLoadoutState] = useState(() => {
    try {
      const l = JSON.parse(localStorage.getItem('phaseline-loadout') || '{}');
      return { primary: PRIMARIES.includes(l.primary) ? l.primary : 'rifle', grenade: GRENADES[l.grenade] ? l.grenade : 'frag' };
    } catch {
      return { primary: 'rifle', grenade: 'frag' };
    }
  });
  const loadoutRef = useRef(loadout);
  const pickLoadout = (l) => {
    setLoadoutState(l);
    loadoutRef.current = l;
    localStorage.setItem('phaseline-loadout', JSON.stringify(l));
    eng.current?.setLoadout(l.primary, l.grenade);
  };
  const pickHero = (id) => {
    setHeroState(id);
    heroRef.current = id;
    localStorage.setItem('phaseline-hero', id);
    eng.current?.setHero(id);
  };
  const pendingJoin = useRef(null);
  const host = useRef(null);
  const overlay = useRef(null);
  const map = useRef(null);
  const eng = useRef(null);
  const [hud, setHud] = useState(null);
  const hudRef = useRef(null);
  hudRef.current = hud;
  const [chat, setChat] = useState(null); // open chat input: { team, text }
  const [hostOpts, setHostOpts] = useState(null);
  const [board, setBoard] = useState(false);
  const [tab, setTab] = useState(() => (new URLSearchParams(location.search).get('room') ? 'online' : 'play'));
  const [bots, setBots] = useState(6);
  const [limits, setLimits] = useState(() => Object.fromEntries(Object.values(MODES).map((m) => [m.id, m.limits[1]])));
  const limit = limits[matchMode];
  const setLimit = (n) => setLimits((l) => ({ ...l, [matchMode]: n }));
  const [name, setName] = useState(() => localStorage.getItem('phaseline-name') || '');
  const [room, setRoom] = useState(() => new URLSearchParams(location.search).get('room') || 'halden');
  const [netBots, setNetBots] = useState(0);
  const [suggest, setSuggest] = useState(null); // joining a room that exists: another map / mode to put to its players
  const [copied, setCopied] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const wasLocked = useRef(false);

  useEffect(() => {
    localStorage.setItem('phaseline-map', mapId);
    setHud(null);
    const e = createGame({
      container: host.current,
      overlay: overlay.current,
      minimap: () => map.current,
      onHud: setHud,
      map: mapId,
      // joined a room that plays another map: switch to it, then join again
      onWrongMap: (j) => {
        pendingJoin.current = j;
        setMapId(j.map);
      },
    });
    eng.current = e;
    window.__phaseline = e;
    e.setHero(heroRef.current);
    e.setLoadout(loadoutRef.current.primary, loadoutRef.current.grenade);
    onReady(e);
    const j = pendingJoin.current;
    if (j && j.map === mapId) {
      pendingJoin.current = null;
      e.goOnline(j);
      e.setView('fp');
      setView('fp');
    }
    return () => e.dispose();
  }, [mapId]);
  useEffect(() => localStorage.setItem('phaseline-mode', matchMode), [matchMode]);

  useEffect(() => {
    eng.current?.setView(view);
    setDismissed(false);
  }, [view]);

  useEffect(() => {
    const down = (e) => {
      if (e.code === 'Tab' && view === 'fp') {
        e.preventDefault();
        setBoard(true);
      }
      // chat: Enter for everyone, T for your team (online, while playing)
      const typingNow = ['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName);
      if (view === 'fp' && !typingNow && hudRef.current?.online?.status === 'online' && (e.code === 'Enter' || e.code === 'KeyT')) {
        e.preventDefault();
        setChat({ team: e.code === 'KeyT' && hudRef.current?.team != null, text: '' });
      }
    };
    const up = (e) => e.code === 'Tab' && setBoard(false);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, [view]);

  const h = hud;
  const fp = view === 'fp';
  const mode = h?.mode;
  const battle = mode === 'battle' || mode === 'online';
  const online = h?.online;
  const over = !!h?.match?.over;

  // Esc releases the mouse: show the pause menu (and freeze offline matches)
  useEffect(() => {
    if (!h) return;
    if (wasLocked.current && !h.locked) setDismissed(false);
    wasLocked.current = h.locked;
  }, [h?.locked]);
  const paused = fp && h && !h.locked && !dismissed && !over;
  useEffect(() => {
    eng.current?.setPaused(paused && mode === 'battle');
  }, [paused, mode]);

  const roomCode = room.toLowerCase().replace(/[^a-z0-9-]/g, '') || 'halden';
  const shareUrl = `${location.origin}/?room=${roomCode}`;
  // what the room is playing (if it exists) so everyone loads the same map
  useEffect(() => {
    if (tab !== 'online' || view !== 'overview') return;
    let live = true;
    const t = setTimeout(async () => {
      const info = await roomInfo(roomCode);
      if (live) setRoomState(info);
    }, 250);
    const iv = setInterval(async () => {
      const info = await roomInfo(roomCode);
      if (live) setRoomState(info);
    }, 4000);
    return () => {
      live = false;
      clearTimeout(t);
      clearInterval(iv);
    };
  }, [roomCode, tab, view]);
  const join = async () => {
    const nm = name.trim() || `Player${Math.floor(Math.random() * 90 + 10)}`;
    localStorage.setItem('phaseline-name', nm);
    history.replaceState(null, '', `?room=${roomCode}`);
    const info = await roomInfo(roomCode);
    const roomMap = info.exists ? info.map : mapId;
    const want = info.exists && suggest && (suggest.map !== info.map || suggest.mode !== info.mode) ? suggest : null;
    const j = { name: nm, room: roomCode, bots: netBots, map: roomMap, mode: info.exists ? info.mode : matchMode, propose: want };
    setSuggest(null);
    if (roomMap !== mapId) {
      pendingJoin.current = j;
      setMapId(roomMap);
      return;
    }
    eng.current.goOnline(j);
    setView('fp');
  };
  const start = (m) => {
    eng.current.setMode(m, bots, { limit, mode: matchMode });
    setView('fp');
  };
  const resume = () => {
    setDismissed(true);
    if (TOUCH) eng.current.touch.start();
    else eng.current.lock();
  };
  const inMatch = h && (mode === 'battle' || mode === 'online');

  return (
    <div className={`gameview ${view === 'plan' ? 'hidden' : ''} ${h?.touch && fp ? 'touchmode' : ''}`}>
      <div ref={host} className="stage" />
      <div ref={overlay} className={`labels ${fp ? '' : 'off'}`} />

      {/* view switcher: always reachable outside a fight */}
      {(!fp || !battle) && (
        <div className={`topleft ${fp ? 'fp' : ''}`}>
          <div className="panel brand">
            <div className="brand-row">
              <span className="brand-title">{fp ? 'FIRST-PERSON' : view === 'plan' ? 'FLOOR PLAN' : 'PHASELINE'}</span>
              {fp && <span className="badge">{MAPS[h?.mapId]?.outdoor ? (h.mapId === 'docks' ? 'ON THE DOCKS' : 'IN THE CITY') : 'INSIDE THE BUILDING'}</span>}
            </div>
            <div className="brand-sub mono">{MAPS[mapId].name.toUpperCase()}</div>
          </div>
          <div className="panel switcher">
            {VIEWS.map(([id, label]) => (
              <button key={id} className={view === id ? 'on' : ''} onClick={() => setView(id)}>
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      {h && fp && (
        <>
          {h.hurt && <div className="fx hurt" />}
          {h.hurt && h.hurtDir != null && (
            <div className="dmgdir" style={{ transform: `rotate(${(-h.hurtDir * 180) / Math.PI}deg)` }}>
              <i />
            </div>
          )}
          {h.blind > 0 && <div className="fx blind" style={{ opacity: h.blind }} />}
          {h.phase && <div className="fx phase" />}
          {h.cloak && <div className="fx cloak" />}
          {h.xray && <div className="fx xray" />}
          {(h.blink || h.fade) && <div className="fx flash" />}
          {h.scoped && (
            <div className="scope">
              <i className="h" />
              <i className="v" />
            </div>
          )}
          {h.ads && <div className="reddot" />}
          <Crosshair cfg={h.crosshair} className={`${h.hit ? 'hit' : ''} ${h.hit && h.headHit ? 'head' : ''} ${h.scoped || h.ads ? 'hidden' : ''}`} />
          {h.banner && (
            <div className="banner">
              <span className="muted small">ELIMINATED</span>
              <b>{h.banner.name}</b>
              {h.banner.head && <span className="head">HEADSHOT</span>}
              {h.tally?.streak >= 3 && <span className="streak">{h.tally.streak} IN A ROW</span>}
            </div>
          )}

          {/* top-left: minimap + where you are */}
          <div className="panel minimap">
            <canvas ref={map} />
            <div className="where">
              <div className="where-floor mono">
                {h.levelName.toUpperCase()} · {h.level + 1}/{h.total}
              </div>
              <div className="where-room">
                {h.room}
                {h.sub ? <span className="muted"> · {h.sub}</span> : null}
              </div>
            </div>
          </div>

          {h.stats && (
            <div className="panel stats mono">
              {h.stats.fps} FPS{h.stats.ping != null ? ` · ${h.stats.ping} ms` : ''} · {h.stats.calls} calls · {h.stats.quality}
            </div>
          )}
          {h.notice && <div className="panel notice2">{h.notice}</div>}

          {/* top-centre: match status */}
          {battle && h.match && h.match.ts && (
            <div className="panel matchbar teambar">
              <span className="tscore team-0">
                {TEAMS[0].name} <b className="mono">{h.match.ts[0]}</b>
              </span>
              <span className="mono time">{mmss(h.match.left)}</span>
              <span className="tscore team-1">
                <b className="mono">{h.match.ts[1]}</b> {TEAMS[1].name}
              </span>
              <span className="sep" />
              <span className="muted small">FIRST TO {h.match.limit}</span>
              {h.flags && (
                <>
                  <span className="sep" />
                  {h.flags.map((f) => (
                    <span key={f.team} className={`flagbadge team-${f.team} ${f.state}`} title={f.state === 'carried' ? `${f.carrier} has it` : f.state}>
                      ⚑ <span className="small">{f.state === 'home' ? 'home' : f.state === 'carried' ? (f.you ? 'YOU' : f.carrier) : 'dropped'}</span>
                    </span>
                  ))}
                </>
              )}
              {h.points && (
                <>
                  <span className="sep" />
                  {h.points.map((p) => (
                    <span key={p.id} className={`ptbadge ${p.owner != null ? `own-${p.owner}` : ''} ${p.contested ? 'contested' : ''} ${p.here ? 'here' : ''}`} style={{ '--prog': `${Math.abs(p.prog)}%`, '--pc': p.prog < 0 ? TEAMS[0].color : TEAMS[1].color }}>
                      {p.id}
                    </span>
                  ))}
                </>
              )}
              {h.team != null && (
                <>
                  <span className="sep" />
                  <span className={`small team-${h.team}`}>YOU: {teamName(h.team).toUpperCase()}</span>
                </>
              )}
            </div>
          )}
          {battle && h.match && !h.match.ts && (
            <div className="panel matchbar">
              <span className="mono time">{mmss(h.match.left)}</span>
              <span className="sep" />
              <span className="muted small">FIRST TO {h.match.limit}</span>
              {h.match.lead && h.match.lead.k > 0 && (
                <>
                  <span className="sep" />
                  <span className={h.match.lead.you ? 'you' : ''}>
                    {h.match.lead.you ? 'You lead' : h.match.lead.name} <b className="mono">{h.match.lead.k}</b>
                  </span>
                </>
              )}
              {h.hunt && (
                <>
                  <span className="sep" />
                  <span className={`huntbadge ${h.hunt.you ? 'you' : ''}`}>
                    ☠ {h.hunt.you ? 'YOU ARE THE HUNTER' : <>HUNTER <b>{h.hunt.name}</b> <span className="small mono">{h.hunt.alive ? `${h.hunt.dist} m · ${h.hunt.hp} HP` : 'down'}</span></>}
                  </span>
                </>
              )}
              <span className="sep" />
              <span className="small">
                K <b className="mono">{h.board.find((r) => r.you)?.k ?? 0}</b> · D <b className="mono">{h.board.find((r) => r.you)?.d ?? 0}</b>
              </span>
            </div>
          )}

          {/* top-right: feed + online status */}
          <div className="topright">
            {online && (
              <div className={`panel netchip ${online.status === 'online' ? '' : 'warn'}`}>
                <span className="dot" /> {online.status === 'online' ? `ONLINE · ${online.room} · ${online.players}/6${online.ping != null ? ` · ${online.ping} ms` : ''}` : online.status === 'reconnecting' ? 'CONNECTION LOST · RECONNECTING…' : online.status.toUpperCase()}
              </div>
            )}
            {online?.prop && (
              <div className="panel netchip propchip">
                VOTE · {MAPS[online.prop.map]?.name} · {MODES[online.prop.mode]?.short} · {online.prop.yes}/{online.prop.need} yes · {online.prop.left}s
                {!online.prop.own && !online.prop.mine && <span className="muted"> · {TOUCH ? 'menu' : 'Esc'} to vote</span>}
              </div>
            )}
            {battle &&
              h.feed.map((f, i) => (
                <div key={i} className={`panel feed-row ${f.you ? 'you' : ''}`}>
                  {f.note ? (
                    <>
                      <b>{f.killer}</b> <span className="muted">{f.victim}</span>
                    </>
                  ) : (
                    <>
                      <b style={{ color: teamColor(f.kt) }}>{f.killer}</b>{' '}
                      <span className="muted small">
                        [{weaponName(f.weapon)}
                        {f.head ? ' · head' : ''}]
                      </span>{' '}
                      <span style={{ color: teamColor(f.vt) }}>{f.victim}</span>
                    </>
                  )}
                </div>
              ))}
          </div>

          {/* centre-bottom: lift / stair prompt, notices */}
          {h.riding ? (
            <div className="panel prompt">
              <span className="pulse" /> Riding to <b>{h.riding}</b> <span className="muted small">(E/Q to add floors)</span>
            </div>
          ) : h.prompt ? (
            <div className="panel prompt">
              <span>{h.prompt.kind === 'lift' ? 'Lift' : MAPS[h.mapId]?.outdoor ? 'Stair' : 'Fire stair'}</span>
              <button disabled={!h.prompt.up} onClick={() => eng.current.changeFloor(1)}>
                <Key k="E" /> Up
              </button>
              <button disabled={!h.prompt.down} onClick={() => eng.current.changeFloor(-1)}>
                <Key k="Q" /> Down
              </button>
              {h.prompt.kind === 'stair' && <span className="muted small">or walk the steps</span>}
            </div>
          ) : h.arrived ? (
            <div className="panel prompt">Arrived · {h.arrived}</div>
          ) : null}
          {battle && h.alive && (h.dry || h.pickup || h.protected) && (
            <div className={`panel notice ${h.dry && !h.pickup ? 'warn' : ''}`}>
              {h.pickup ? 'Ammo refilled' : h.dry ? (h.weapon.mag + h.weapon.res === 0 ? 'Out of ammo — switch weapon or find an ammo crate (white box)' : 'Reloading…') : 'Spawn protection'}
            </div>
          )}

          {/* bottom-left: health + powers */}
          <div className="bl">
            {battle && (
              <div className="panel health">
                <span className="hpnum mono">{h.health}</span>
                <div className="hpbar">
                  <i style={{ width: `${(h.health / (h.maxHealth || 100)) * 100}%` }} className={`${h.health < 35 ? 'low' : ''} ${h.maxHealth > 100 ? 'boost' : ''}`} />
                </div>
              </div>
            )}
            <div className="powers">
              {h.powers.map((p) => {
                const frac = p.active ? p.left / Math.max(0.01, p.duration) : p.ult ? p.charge / 100 : p.cd > 0 ? 1 - p.cd / p.cooldown : 1;
                const charging = p.ult && p.charge < 100 && !p.active;
                return (
                  <button key={p.id} className={`power ${p.ult ? 'ult' : ''} ${p.ult && p.charge >= 100 ? 'ready' : ''} ${p.active ? 'active' : ''} ${(p.cd > 0 || charging) && !p.active ? 'cooling' : ''}`} title={`${p.name} — ${p.desc}`} onClick={() => eng.current.usePower(p.id)}>
                    <span className="ring" style={{ '--p': `${Math.max(0, Math.min(1, frac)) * 360}deg` }} />
                    <span className="pkey mono">{p.key}</span>
                    <span className="pname">{p.name}</span>
                    <span className="ptime mono">{p.active ? `${p.left.toFixed(1)}s` : charging ? `${p.charge}%` : p.cd > 0 ? `${Math.ceil(p.cd)}s` : p.ult ? 'READY' : ''}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* bottom-right: weapon + ammo */}
          {battle && (
            <div className="br">
              <div className="panel weapon">
                <div className="wname">
                  {h.weapon.name} <span className="muted small">{h.weapon.auto ? 'AUTO' : 'SEMI'}</span>
                </div>
                <div className={`ammo mono ${h.weapon.mag === 0 ? 'empty' : h.weapon.mag <= Math.ceil(h.weapon.magMax / 4) ? 'low' : ''}`}>
                  <b>{h.weapon.mag}</b>
                  <span className="muted">/{h.weapon.magMax}</span>
                  <span className="reserve">{h.weapon.res}</span>
                </div>
                {h.weapon.reloading && (
                  <div className="reloadbar">
                    <i style={{ width: `${(h.weapon.reloadP * 100).toFixed(0)}%` }} />
                  </div>
                )}
              </div>
              <div className="slots">
                {h.weapons.map((w) => (
                  <div key={w.id} className={`slot ${w.cur ? 'on' : ''} ${w.mag + w.res === 0 ? 'out' : ''}`} title={`${w.mag}/${w.res}`}>
                    <span className="mono">{w.key}</span> {w.name}
                  </div>
                ))}
                {h.grenade && (
                  <div className={`slot ${h.grenade.count === 0 ? 'out' : ''}`} title={GRENADES[h.grenade.kind].desc}>
                    <span className="mono">G</span> {h.grenade.name} ×{h.grenade.count}
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="hint muted small">
            <Key k="Esc" /> menu {battle && <> · <Key k="Tab" /> scores</>} {!battle && <> · <Key k="V" /> x-ray walls · <Key k="PgUp" />/<Key k="PgDn" /> floors</>}
          </div>

          {online && (chat || h.chat.some((c) => c.age < 12000)) && (
            <div className="chatbox">
              {(chat ? h.chat.slice(-8) : h.chat.filter((c) => c.age < 12000).slice(-5)).map((c, i) => (
                <div key={i} className={`chatline ${c.you ? 'you' : ''}`}>
                  {c.teamOnly && <span className="muted">[team] </span>}
                  <b style={{ color: c.team != null ? TEAMS[c.team].soft : undefined }}>{c.from}:</b> {c.text}
                </div>
              ))}
              {chat && (
                <input
                  className="chatinput"
                  autoFocus
                  maxLength={140}
                  placeholder={chat.team ? 'Message your team… (Enter to send, Esc to cancel)' : 'Message everyone… (Enter to send, Esc to cancel)'}
                  value={chat.text}
                  onChange={(e) => setChat({ ...chat, text: e.target.value })}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') {
                      if (chat.text.trim()) eng.current.sendChat(chat.text.trim(), chat.team);
                      setChat(null);
                      e.target.blur();
                    } else if (e.key === 'Escape') {
                      setChat(null);
                      e.target.blur();
                    }
                  }}
                  onBlur={() => setChat(null)}
                />
              )}
            </div>
          )}

          {battle && (board || !h.alive) && !over && (
            <div className={`panel board ${h.match?.ts ? 'wide' : ''}`}>
              <div className="mini-head mono">
                SCOREBOARD · {MAPS[h.mapId]?.name.toUpperCase()} · {(MODES[h.match?.mode] || MODES.ffa).name.toUpperCase()}
                {h.match ? ` · FIRST TO ${h.match.limit}` : ''}
              </div>
              {h.match?.ts ? (
                <TeamBoard rows={h.board} ts={h.match.ts} />
              ) : (
              <table>
                <tbody>
                  {h.board.map((r) => (
                    <tr key={r.name} className={r.you ? 'you' : ''}>
                      <td>
                        {r.hunter ? <span className="hunt-mark">☠ </span> : null}
                        {r.name}
                      </td>
                      <td className="mono">{r.k}</td>
                      <td className="mono muted">{r.d}</td>
                      <td className="mono muted ping">{r.ping != null ? `${r.ping} ms` : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              )}
            </div>
          )}

          {!h.alive && !over && (online ? online.status === 'online' : true) && h.respawnIn < 99 && (
            <div className="dead">
              <div className="dead-title">ELIMINATED</div>
              <div className="muted">
                {h.killer ? `by ${h.killer} · ` : ''}respawning in {h.respawnIn.toFixed(1)}s
              </div>
            </div>
          )}

          {over && (
            <div className="modal-back">
              <div className="panel endcard">
                <div className={`end-title ${h.match.youWon ? 'win' : ''}`}>{h.match.youWon ? 'VICTORY' : h.match.ts && h.match.winnerTeam == null ? 'DRAW' : 'MATCH OVER'}</div>
                <div className="muted">
                  {h.match.ts
                    ? `${TEAMS[0].name} ${h.match.ts[0]} – ${h.match.ts[1]} ${TEAMS[1].name}` + (h.match.winnerTeam != null ? ` · ${h.match.winner} wins` : '')
                    : h.match.youWon
                      ? 'You topped the board.'
                      : `${h.match.winner} wins.`}
                </div>
                {h.match.ts ? (
                  <TeamBoard rows={h.board} ts={h.match.ts} />
                ) : (
                <table>
                  <tbody>
                    {h.board.map((r, i) => (
                      <tr key={r.name} className={r.you ? 'you' : ''}>
                        <td className="mono muted">{i + 1}</td>
                        <td>
                          {r.hunter ? <span className="hunt-mark">☠ </span> : null}
                          {r.name}
                        </td>
                        <td className="mono">{r.k}</td>
                        <td className="mono muted">{r.d}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                )}
                {h.match.awards?.length > 0 && (
                  <div className="awards">
                    {h.match.awards.map((w) => (
                      <div key={w.id} className={`award ${w.you ? 'you' : ''}`}>
                        <span className="small muted">{w.title.toUpperCase()}</span>
                        <b>{w.you ? 'You' : w.name}</b>
                        <span className="small mono">
                          {w.value} {w.unit}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
                {h.result && (
                  <div className="xpgain">
                    <div className="row">
                      <b>+{h.result.gained} XP</b>
                      <span className="muted small">
                        {h.result.after.level > h.result.before.level ? `Level up! ${h.result.before.level} → ${h.result.after.level} · ${h.result.after.rank}` : `Level ${h.result.after.level} · ${h.result.after.rank}`}
                      </span>
                    </div>
                    <div className="xpbar">
                      <i style={{ width: `${(h.result.after.into / h.result.after.need) * 100}%` }} />
                    </div>
                  </div>
                )}
                {online ? (
                  <>
                    {online.vote && (
                      <div className="vote">
                        <div className="mini-head mono">VOTE FOR THE NEXT MATCH</div>
                        {online.vote.options.map((o, i) => (
                          <button key={i} className={online.vote.mine === i ? 'on' : ''} onClick={() => eng.current.castVote(i)}>
                            <b>{MAPS[o.map]?.name}</b> <span className="muted">· {MODES[o.mode]?.name}</span>
                            {i === 0 && <span className="muted small"> (again)</span>}
                            <span className="mono votes">{online.vote.counts[i] || 0}</span>
                          </button>
                        ))}
                      </div>
                    )}
                    <div className="muted small">Next match in {h.match.restartIn ?? 0}s</div>
                  </>
                ) : (
                  <div className="row">
                    <button className="primary" onClick={() => eng.current.restart()}>
                      Play again
                    </button>
                    <button onClick={() => setView('overview')}>Main menu</button>
                  </div>
                )}
              </div>
            </div>
          )}

          {h.touch && fp && !paused && !over && h.alive && <TouchControls api={eng.current.touch} h={h} setBoard={setBoard} />}

          {paused && (
            <div className="modal-back pause" onMouseDown={(e) => e.target === e.currentTarget && resume()}>
              <div className="panel pausecard">
                <div className="end-title">{h.alive || !battle ? (inMatch ? 'PAUSED' : 'READY') : 'ELIMINATED'}</div>
                <div className="muted small">{mode === 'online' ? 'Online matches keep running while you are in this menu.' : inMatch ? 'The match is frozen.' : MAPS[h.mapId]?.outdoor ? 'Walk the map.' : 'Walk the building.'}</div>
                <button className="primary big" onClick={resume}>
                  {inMatch ? 'Resume' : 'Start walking'} <span className="small">{TOUCH ? 'tap to play' : 'click to capture the mouse'}</span>
                </button>
                {online && online.status === 'online' && (
                  <div className="field roompanel">
                    <label>
                      Room “{online.room}” <span className="muted small">· {online.players}/6 players{online.host ? ' · you are the host' : ''}</span>
                    </label>
                    <div className="roomlist">
                      {h.board
                        .filter((r) => r.ping != null || r.you)
                        .map((r) => (
                          <span key={r.name} className={`chip ${r.you ? 'you' : ''}`}>
                            <i style={{ background: r.team != null ? TEAMS[r.team].color : '#e5e5e5' }} />
                            {r.name} <span className="muted">{r.ping != null ? `${r.ping} ms` : ''}</span>
                          </span>
                        ))}
                    </div>
                    <div className="row">
                      {h.team != null && (
                        <button onClick={() => eng.current.switchTeam()}>
                          Switch to {TEAMS[1 - h.team].name}
                        </button>
                      )}
                      {!hostOpts && !online.prop && (
                        <button onClick={() => setHostOpts({ map: h.mapId, mode: h.match?.mode || 'ffa', bots: online.bots })}>{online.host ? 'Change map / mode' : 'Propose map / mode'}</button>
                      )}
                    </div>
                    {online.prop && (
                      <div className="proposal">
                        <div>
                          <b>{online.prop.own ? 'You' : online.prop.name}</b> {online.prop.own ? 'want' : 'wants'} <b>{MAPS[online.prop.map]?.name}</b> · {MODES[online.prop.mode]?.name}
                          <span className="mono muted small">
                            {' '}
                            {online.prop.yes}/{online.prop.need} yes · {online.prop.left}s
                          </span>
                        </div>
                        {!online.prop.own && (
                          <div className="seg">
                            <button className={online.prop.mine ? 'on' : ''} onClick={() => eng.current.voteProposal(true)}>
                              Yes, switch
                            </button>
                            <button className={!online.prop.mine ? 'on' : ''} onClick={() => eng.current.voteProposal(false)}>
                              No, stay
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                    {!online.host && hostOpts && (
                      <div className="hostbox">
                        <MapPicker value={hostOpts.map} onChange={(m) => setHostOpts({ ...hostOpts, map: m })} />
                        <ModePicker value={hostOpts.mode} onChange={(m) => setHostOpts({ ...hostOpts, mode: m })} />
                        <div className="row">
                          <button
                            className="primary"
                            disabled={hostOpts.map === h.mapId && hostOpts.mode === h.match?.mode}
                            onClick={() => {
                              eng.current.proposeMap(hostOpts.map, hostOpts.mode);
                              setHostOpts(null);
                            }}
                          >
                            Propose · the room votes
                          </button>
                          <button onClick={() => setHostOpts(null)}>Cancel</button>
                        </div>
                      </div>
                    )}
                    {online.host && hostOpts && (
                      <div className="hostbox">
                        <MapPicker value={hostOpts.map} onChange={(m) => setHostOpts({ ...hostOpts, map: m })} />
                        <ModePicker value={hostOpts.mode} onChange={(m) => setHostOpts({ ...hostOpts, mode: m })} />
                        <div className="seg">
                          {[0, 2, 4, 6].map((n) => (
                            <button key={n} className={hostOpts.bots === n ? 'on' : ''} onClick={() => setHostOpts({ ...hostOpts, bots: n })}>
                              {n} bots
                            </button>
                          ))}
                        </div>
                        <div className="row">
                          <button
                            className="primary"
                            onClick={() => {
                              eng.current.hostApply(hostOpts);
                              setHostOpts(null);
                            }}
                          >
                            Apply · new match for everyone
                          </button>
                          <button onClick={() => setHostOpts(null)}>Cancel</button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
                <div className="field">
                  <label>
                    Character{' '}
                    <span className="muted small">{h.hero?.next ? `· ${heroById(h.hero.next).name} from your next spawn` : `· playing ${h.hero?.name}`}</span>
                  </label>
                  <HeroPicker value={h.hero?.next || h.hero?.id || hero} onChange={pickHero} compact />
                </div>
                {inMatch && (
                  <div className="field">
                    <label>
                      Loadout <span className="muted small">{h.loadout?.next ? '· from your next spawn' : ''}</span>
                    </label>
                    <LoadoutPicker value={loadout} onChange={pickLoadout} />
                  </div>
                )}
                <div className="row">
                  <button onClick={() => setSettingsOpen(true)}>Settings</button>
                  <button onClick={() => setView('plan')}>{MAPS[h.mapId]?.outdoor ? 'Map' : 'Floor plan'}</button>
                  <button
                    onClick={() => {
                      if (mode === 'online') eng.current.leave();
                      setView('overview');
                    }}
                  >
                    {mode === 'online' ? 'Leave match' : 'Main menu'}
                  </button>
                </div>
                <Controls />
              </div>
            </div>
          )}
        </>
      )}

      {/* hidden minimap canvas keeps its ref outside first person */}
      {!(h && fp) && <canvas ref={map} style={{ display: 'none' }} />}

      {h && view === 'overview' && (
        <div className="menu">
          <div className="logo">
            PHASE<span>LINE</span>
            <LevelBadge />
          </div>
          <div className="tagline">{MAPS[mapId]?.outdoor ? (mapId === 'docks' ? 'Fight along a harbour quay, through container stacks and over the rooftops.' : 'Fight across a city district and its rooftops.') : 'Fight through a nine-storey tower.'} See through walls. Walk through them.</div>
          {inMatch && h.alive !== undefined && (
            <button className="primary big" onClick={() => setView('fp')}>
              Resume {mode === 'online' ? 'online match' : 'match'}
            </button>
          )}
          <div className="tabs">
            {[
              ['play', 'Play'],
              ['online', 'Online'],
              ['explore', 'Explore'],
              ['profile', 'Profile'],
              ['help', 'How to play'],
            ].map(([id, label]) => (
              <button key={id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>
                {label}
              </button>
            ))}
            <button onClick={() => setSettingsOpen(true)}>Settings</button>
          </div>
          <div className="panel tabbody">
            {tab === 'play' && (
              <>
                <div className="field">
                  <label>Map</label>
                  <MapPicker value={mapId} onChange={setMapId} />
                </div>
                <div className="field">
                  <label>Mode</label>
                  <ModePicker value={matchMode} onChange={setMatchMode} />
                </div>
                <div className="field">
                  <label>Character</label>
                  <HeroPicker value={hero} onChange={pickHero} />
                  <HeroDetail id={hero} />
                </div>
                <div className="field">
                  <label>Loadout</label>
                  <LoadoutPicker value={loadout} onChange={pickLoadout} />
                </div>
                <div className="field">
                  <label>Bots</label>
                  <div className="seg">
                    {[2, 4, 6, 8].map((n) => (
                      <button key={n} className={bots === n ? 'on' : ''} onClick={() => setBots(n)}>
                        {n}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="field">
                  <label>{MODES[matchMode].unit[0].toUpperCase() + MODES[matchMode].unit.slice(1)} to win</label>
                  <div className="seg">
                    {LIMITS[matchMode].map((n) => (
                      <button key={n} className={limit === n ? 'on' : ''} onClick={() => setLimit(n)}>
                        {n}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="roster">
                  {isTeamMode(matchMode) && (
                    <span className="chip">
                      <i style={{ background: TEAMS[0].color }} />
                      You <span className="muted">· {TEAMS[0].name} team</span>
                    </span>
                  )}
                  {Array.from({ length: bots }, (_, i) => botCharacter(i)).map((c, i) => (
                    <span key={c.id} className="chip">
                      <i style={{ background: isTeamMode(matchMode) ? TEAMS[i % 2 === 0 ? 1 : 0].color : c.color }} />
                      {c.name} <span className="muted">{c.role} · {WEAPONS[c.weapon].name}</span>
                    </span>
                  ))}
                </div>
                <button className="primary big" onClick={() => start('battle')} disabled={!h || h.mapId !== mapId}>
                  {!h || h.mapId !== mapId ? 'Loading map…' : 'Start battle'}{' '}
                  <span className="small">
                    {MAPS[mapId].name} · {MODES[matchMode].name.toLowerCase()} · 8 minutes
                  </span>
                </button>
              </>
            )}
            {tab === 'online' && (
              <>
                <div className="online-form">
                  <input placeholder="Your name" maxLength={16} value={name} onChange={(e) => setName(e.target.value)} />
                  <input placeholder="Room code" maxLength={24} value={room} onChange={(e) => setRoom(e.target.value)} />
                </div>
                <div className={`roominfo ${roomState?.exists ? 'live' : ''}`}>
                  {roomState?.offline
                    ? 'Online play needs the game server (npm start).'
                    : roomState?.exists
                      ? `Room “${roomCode}” is playing ${MAPS[roomState.map]?.name || roomState.map} · ${MODES[roomState.mode]?.name || roomState.mode} · ${roomState.players}/${roomState.max} players. You will join that.`
                      : `“${roomCode}” is a new room: it will play the map and mode you pick here.`}
                </div>
                {roomState?.exists && !suggest && (
                  <button className="suggest" onClick={() => setSuggest({ map: roomState.map, mode: roomState.mode })}>
                    Want another map or mode? Suggest one
                  </button>
                )}
                {roomState?.exists && suggest && (
                  <>
                    <div className="field">
                      <label>
                        Suggest a map <span className="muted small">· the room votes when you join (the host's pick applies at once)</span>
                      </label>
                      <MapPicker value={suggest.map} onChange={(m) => setSuggest({ ...suggest, map: m })} />
                    </div>
                    <div className="field">
                      <label>Mode</label>
                      <ModePicker value={suggest.mode} onChange={(m) => setSuggest({ ...suggest, mode: m })} />
                    </div>
                    <button className="suggest" onClick={() => setSuggest(null)}>
                      Keep what the room is playing
                    </button>
                  </>
                )}
                {!roomState?.exists && (
                  <>
                    <div className="field">
                      <label>Map</label>
                      <MapPicker value={mapId} onChange={setMapId} />
                    </div>
                    <div className="field">
                      <label>Mode</label>
                      <ModePicker value={matchMode} onChange={setMatchMode} />
                    </div>
                  </>
                )}
                <div className="field">
                  <label>Character</label>
                  <HeroPicker value={hero} onChange={pickHero} compact />
                </div>
                <div className="field">
                  <label>Loadout</label>
                  <LoadoutPicker value={loadout} onChange={pickLoadout} />
                </div>
                <div className="field">
                  <label>Bots in a new room</label>
                  <div className="seg">
                    {[0, 2, 4].map((n) => (
                      <button key={n} className={netBots === n ? 'on' : ''} onClick={() => setNetBots(n)}>
                        {n}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="muted small">Up to 6 players per room. Matches: first to 25 kills (team deathmatch: 50 team kills; domination: 200 points) or 10 minutes, then a new one starts.</div>
                <div className="row">
                  <button className="primary" onClick={join}>
                    Join “{roomCode}”
                  </button>
                  <button
                    onClick={() => {
                      navigator.clipboard?.writeText(shareUrl);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1500);
                    }}
                  >
                    {copied ? 'Copied!' : 'Copy invite link'}
                  </button>
                </div>
              </>
            )}
            {tab === 'explore' && (
              <>
                <div className="field">
                  <label>Map</label>
                  <MapPicker value={mapId} onChange={setMapId} />
                </div>
                <div className="field">
                  <label>Character (try the abilities)</label>
                  <HeroPicker value={hero} onChange={pickHero} compact />
                </div>
                <div className="muted">No enemies. {MAPS[mapId]?.outdoor ? 'Walk the streets, go into the shops and climb to the roofs.' : 'Walk every floor, ride the lift, climb the stairs.'} Press V for the see-through blueprint look.</div>
                <button className="primary big" onClick={() => start('explore')} disabled={!h || h.mapId !== mapId}>
                  Explore {MAPS[mapId].name}
                </button>
              </>
            )}
            {tab === 'profile' && <ProfileTab />}
            {tab === 'help' && (
              <>
                <Controls />
                <div className="mini-head mono">CHARACTERS</div>
                <div className="muted small">Each character has two abilities (1, 2) and an ultimate (3 or X) that charges as you deal damage and score kills.</div>
                <ul className="power-list">
                  {HEROES.map((x) => (
                    <li key={x.id}>
                      <b style={{ color: x.color }}>{x.name}</b> <span className="muted">({x.role})</span> — {x.abilities.map((id) => POWERS[id].name).join(', ')}; ultimate {POWERS[x.ult].name}
                    </li>
                  ))}
                </ul>
                <div className="mini-head mono">WEAPONS</div>
                <ul className="power-list">
                  {[...PRIMARIES, 'pistol'].map((id) => (
                    <li key={id}>
                      <b>{WEAPONS[id].name}</b>{' '}
                      <span className="muted">
                        — {WEAPONS[id].mag}/{WEAPONS[id].reserve} rounds, {WEAPONS[id].auto ? 'automatic' : 'one shot per click'}
                      </span>
                    </li>
                  ))}
                  {Object.entries(GRENADES).map(([id, g]) => (
                    <li key={id}>
                      <kbd>G</kbd> <b>{g.name} grenade</b> <span className="muted">— {g.desc}</span>
                    </li>
                  ))}
                </ul>
                <div className="muted small">You carry one main gun (5), the pistol (6) and two grenades of one kind (G). Automatic guns climb and drift in a fixed pattern you can learn to pull against.</div>
                <div className="muted small">White boxes in corridors are ammo crates.</div>
              </>
            )}
          </div>
        </div>
      )}

      {settingsOpen && eng.current && <Settings eng={eng.current} onClose={() => setSettingsOpen(false)} />}
    </div>
  );
}
