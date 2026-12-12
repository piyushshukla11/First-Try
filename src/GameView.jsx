import { useEffect, useRef, useState } from 'react';
import { createGame } from './game/engine.js';
import { POWERS } from './game/actors/powers.js';
import { BOT_CHARACTERS } from './game/actors/characters.js';
import { WEAPONS, LOADOUT } from './game/actors/weapons.js';
import { BUILDING } from './game/layout/plan.js';

const Key = ({ k }) => <kbd>{k}</kbd>;
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const VIEWS = [
  ['overview', 'Menu'],
  ['fp', 'First Person'],
  ['plan', 'Floor Plan'],
];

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
        </div>
      </div>
    </div>
  );
}

function Controls() {
  return (
    <div className="controls-list">
      <div>
        <Key k="W" />
        <Key k="A" />
        <Key k="S" />
        <Key k="D" /> move · <Key k="Shift" /> run · <Key k="Space" /> jump
      </div>
      <div>
        <Key k="Click" /> fire · <Key k="RMB" /> aim · <Key k="R" /> reload
      </div>
      <div>
        <Key k="5" />–<Key k="9" /> or wheel: weapons
      </div>
      <div>
        <Key k="1" />–<Key k="4" /> powers
      </div>
      <div>
        <Key k="E" />/<Key k="Q" /> up/down at the lift or a stair (or walk the steps)
      </div>
      <div>
        <Key k="Tab" /> scores · <Key k="Esc" /> menu
      </div>
    </div>
  );
}

export default function GameView({ view, setView, onReady }) {
  const host = useRef(null);
  const overlay = useRef(null);
  const map = useRef(null);
  const eng = useRef(null);
  const [hud, setHud] = useState(null);
  const [board, setBoard] = useState(false);
  const [tab, setTab] = useState(() => (new URLSearchParams(location.search).get('room') ? 'online' : 'play'));
  const [bots, setBots] = useState(6);
  const [limit, setLimit] = useState(20);
  const [name, setName] = useState(() => localStorage.getItem('phaseline-name') || '');
  const [room, setRoom] = useState(() => new URLSearchParams(location.search).get('room') || 'halden');
  const [netBots, setNetBots] = useState(0);
  const [copied, setCopied] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const wasLocked = useRef(false);

  useEffect(() => {
    const e = createGame({ container: host.current, overlay: overlay.current, minimap: () => map.current, onHud: setHud });
    eng.current = e;
    window.__phaseline = e;
    onReady(e);
    return () => e.dispose();
  }, []);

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
  const join = () => {
    const nm = name.trim() || `Player${Math.floor(Math.random() * 90 + 10)}`;
    localStorage.setItem('phaseline-name', nm);
    eng.current.goOnline({ name: nm, room: roomCode, bots: netBots });
    history.replaceState(null, '', `?room=${roomCode}`);
    setView('fp');
  };
  const start = (m) => {
    eng.current.setMode(m, bots, { limit });
    setView('fp');
  };
  const resume = () => {
    setDismissed(true);
    eng.current.lock();
  };
  const inMatch = h && (mode === 'battle' || mode === 'online');

  return (
    <div className={`gameview ${view === 'plan' ? 'hidden' : ''}`}>
      <div ref={host} className="stage" />
      <div ref={overlay} className={`labels ${fp ? '' : 'off'}`} />

      {/* view switcher: always reachable outside a fight */}
      {(!fp || !battle) && (
        <div className={`topleft ${fp ? 'fp' : ''}`}>
          <div className="panel brand">
            <div className="brand-row">
              <span className="brand-title">{fp ? 'FIRST-PERSON' : view === 'plan' ? 'FLOOR PLAN' : 'PHASELINE'}</span>
              {fp && <span className="badge">INSIDE THE BUILDING</span>}
            </div>
            <div className="brand-sub mono">{BUILDING.name}</div>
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
          <div className={`crosshair ${h.hit ? 'hit' : ''} ${h.hit && h.headHit ? 'head' : ''} ${h.scoped || h.ads ? 'hidden' : ''}`}>
            <i />
            <i />
            <i />
            <i />
          </div>
          {h.banner && (
            <div className="banner">
              <span className="muted small">ELIMINATED</span>
              <b>{h.banner.name}</b>
              {h.banner.head && <span className="head">HEADSHOT</span>}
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

          {/* top-centre: match status */}
          {battle && h.match && (
            <div className="panel matchbar">
              <span className="mono time">{mmss(h.match.left)}</span>
              <span className="sep" />
              <span className="muted small">FIRST TO {h.match.limit}</span>
              {h.match.lead && (
                <>
                  <span className="sep" />
                  <span className={h.match.lead.you ? 'you' : ''}>
                    {h.match.lead.you ? 'You lead' : h.match.lead.name} <b className="mono">{h.match.lead.k}</b>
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
                <span className="dot" /> {online.status === 'online' ? `ONLINE · ${online.room} · ${online.players}/6` : online.status.toUpperCase()}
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
                      <b>{f.killer}</b>{' '}
                      <span className="muted small">
                        [{f.weapon ? WEAPONS[f.weapon]?.name || f.weapon : '—'}
                        {f.head ? ' · head' : ''}]
                      </span>{' '}
                      {f.victim}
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
              <span>{h.prompt.kind === 'lift' ? 'Lift' : 'Fire stair'}</span>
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
                  <i style={{ width: `${h.health}%` }} className={h.health < 35 ? 'low' : ''} />
                </div>
              </div>
            )}
            <div className="powers">
              {h.powers.map((p) => {
                const frac = p.active ? p.left / Math.max(0.01, p.duration) : p.cd > 0 ? 1 - p.cd / p.cooldown : 1;
                return (
                  <button key={p.id} className={`power ${p.active ? 'active' : ''} ${p.cd > 0 && !p.active ? 'cooling' : ''}`} title={`${p.name} — ${p.desc}`} onClick={() => eng.current.usePower(p.id)}>
                    <span className="ring" style={{ '--p': `${Math.max(0, Math.min(1, frac)) * 360}deg` }} />
                    <span className="pkey mono">{p.key}</span>
                    <span className="pname">{p.name}</span>
                    <span className="ptime mono">{p.active ? `${p.left.toFixed(1)}s` : p.cd > 0 ? `${Math.ceil(p.cd)}s` : ''}</span>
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
              </div>
            </div>
          )}

          <div className="hint muted small">
            <Key k="Esc" /> menu {battle && <> · <Key k="Tab" /> scores</>} {!battle && <> · <Key k="V" /> x-ray walls · <Key k="PgUp" />/<Key k="PgDn" /> floors</>}
          </div>

          {battle && (board || !h.alive) && !over && (
            <div className="panel board">
              <div className="mini-head mono">SCOREBOARD{h.match ? ` · FIRST TO ${h.match.limit}` : ''}</div>
              <table>
                <tbody>
                  {h.board.map((r) => (
                    <tr key={r.name} className={r.you ? 'you' : ''}>
                      <td>{r.name}</td>
                      <td className="mono">{r.k}</td>
                      <td className="mono muted">{r.d}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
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
                <div className={`end-title ${h.match.youWon ? 'win' : ''}`}>{h.match.youWon ? 'VICTORY' : 'MATCH OVER'}</div>
                <div className="muted">{h.match.youWon ? 'You topped the board.' : `${h.match.winner} wins.`}</div>
                <table>
                  <tbody>
                    {h.board.map((r, i) => (
                      <tr key={r.name} className={r.you ? 'you' : ''}>
                        <td className="mono muted">{i + 1}</td>
                        <td>{r.name}</td>
                        <td className="mono">{r.k}</td>
                        <td className="mono muted">{r.d}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {online ? (
                  <div className="muted small">Next match in {h.match.restartIn ?? 0}s</div>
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

          {paused && (
            <div className="modal-back pause" onMouseDown={(e) => e.target === e.currentTarget && resume()}>
              <div className="panel pausecard">
                <div className="end-title">{h.alive || !battle ? (inMatch ? 'PAUSED' : 'READY') : 'ELIMINATED'}</div>
                <div className="muted small">{mode === 'online' ? 'Online matches keep running while you are in this menu.' : inMatch ? 'The match is frozen.' : 'Walk the building.'}</div>
                <button className="primary big" onClick={resume}>
                  {inMatch ? 'Resume' : 'Start walking'} <span className="small">click to capture the mouse</span>
                </button>
                <div className="row">
                  <button onClick={() => setSettingsOpen(true)}>Settings</button>
                  <button onClick={() => setView('plan')}>Floor plan</button>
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
          </div>
          <div className="tagline">Fight through a nine-storey tower. See through walls. Walk through them.</div>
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
                  <label>Kills to win</label>
                  <div className="seg">
                    {[10, 20, 30].map((n) => (
                      <button key={n} className={limit === n ? 'on' : ''} onClick={() => setLimit(n)}>
                        {n}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="roster">
                  {BOT_CHARACTERS.slice(0, bots).map((c) => (
                    <span key={c.id} className="chip">
                      <i style={{ background: c.color }} />
                      {c.name} <span className="muted">{WEAPONS[c.weapon].name} · {c.powers.map((p) => POWERS[p].name).join(' + ')}</span>
                    </span>
                  ))}
                </div>
                <button className="primary big" onClick={() => start('battle')}>
                  Start battle <span className="small">free-for-all · 8 minutes</span>
                </button>
              </>
            )}
            {tab === 'online' && (
              <>
                <div className="online-form">
                  <input placeholder="Your name" maxLength={16} value={name} onChange={(e) => setName(e.target.value)} />
                  <input placeholder="Room code" maxLength={24} value={room} onChange={(e) => setRoom(e.target.value)} />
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
                <div className="muted small">Up to 6 players per room. Matches: first to 25 kills or 10 minutes, then a new one starts.</div>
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
                <div className="muted">No enemies. Walk every floor, ride the lift, climb the stairs. Press V for the see-through blueprint look.</div>
                <button className="primary big" onClick={() => start('explore')}>
                  Explore the tower
                </button>
              </>
            )}
            {tab === 'help' && (
              <>
                <Controls />
                <div className="mini-head mono">POWERS</div>
                <ul className="power-list">
                  {Object.entries(POWERS).map(([id, p]) => (
                    <li key={id}>
                      <kbd>{p.key}</kbd> <b>{p.name}</b> <span className="muted">— {p.desc}</span>
                    </li>
                  ))}
                </ul>
                <div className="mini-head mono">WEAPONS</div>
                <ul className="power-list">
                  {LOADOUT.map((id) => (
                    <li key={id}>
                      <kbd>{WEAPONS[id].key}</kbd> <b>{WEAPONS[id].name}</b>{' '}
                      <span className="muted">
                        — {WEAPONS[id].mag}/{WEAPONS[id].reserve} rounds, {WEAPONS[id].auto ? 'automatic' : 'one shot per click'}
                      </span>
                    </li>
                  ))}
                </ul>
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
