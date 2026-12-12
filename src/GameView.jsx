import { useEffect, useRef, useState } from 'react';
import { createGame } from './game/engine.js';
import { POWERS } from './game/actors/powers.js';
import { BOT_CHARACTERS } from './game/actors/characters.js';
import { WEAPONS } from './game/actors/weapons.js';

const Key = ({ k }) => <kbd>{k}</kbd>;

export default function GameView({ view, setView, onReady }) {
  const host = useRef(null);
  const overlay = useRef(null);
  const map = useRef(null);
  const eng = useRef(null);
  const [hud, setHud] = useState(null);
  const [board, setBoard] = useState(false);
  const [bots, setBots] = useState(6);
  const params = new URLSearchParams(location.search);
  const [name, setName] = useState(() => localStorage.getItem('phaseline-name') || '');
  const [room, setRoom] = useState(() => params.get('room') || 'halden');
  const [netBots, setNetBots] = useState(0);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const e = createGame({ container: host.current, overlay: overlay.current, minimap: () => map.current, onHud: setHud });
    eng.current = e;
    window.__phaseline = e;
    onReady(e);
    return () => e.dispose();
  }, []);

  useEffect(() => {
    eng.current?.setView(view);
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

  const fp = view === 'fp';
  const h = hud;
  const battle = h?.mode === 'battle' || h?.mode === 'online';
  const online = h?.online;
  const roomCode = room.toLowerCase().replace(/[^a-z0-9-]/g, '') || 'halden';
  const shareUrl = `${location.origin}/?room=${roomCode}`;
  const join = () => {
    const nm = name.trim() || `Player${Math.floor(Math.random() * 90 + 10)}`;
    localStorage.setItem('phaseline-name', nm);
    eng.current.goOnline({ name: nm, room: roomCode, bots: netBots });
    history.replaceState(null, '', `?room=${roomCode}`);
    setView('fp');
  };
  const start = (mode) => {
    eng.current.setMode(mode, bots);
    setView('fp');
  };

  return (
    <div className={`gameview ${view === 'plan' ? 'hidden' : ''}`}>
      <div ref={host} className="stage" />
      <div ref={overlay} className="labels" />

      {h && fp && (
        <>
          {/* effects */}
          {h.hurt && <div className="fx hurt" />}
          {h.phase && <div className="fx phase" />}
          {h.cloak && <div className="fx cloak" />}
          {h.xray && <div className="fx xray" />}
          {(h.blink || h.fade) && <div className="fx flash" />}

          {/* top centre: where am I */}
          <div className="panel where">
            <div className="where-floor">
              {h.levelName} <span className="muted">· {h.programme}</span>
            </div>
            <div className="where-room">
              {h.room}
              {h.sub ? <span className="muted"> · {h.sub}</span> : null}
              {h.area > 0 && <span className="area mono"> {h.area.toFixed(1)} m²</span>}
            </div>
            <div className="mono small muted">{h.floorCode}</div>
          </div>

          {/* sniper scope */}
          {h.scoped && (
            <div className="scope">
              <i className="h" />
              <i className="v" />
            </div>
          )}

          {/* crosshair */}
          {h.ads && <div className="reddot" />}
          <div className={`crosshair ${h.hit ? 'hit' : ''} ${h.hit && h.headHit ? 'head' : ''} ${h.scoped || h.ads ? 'hidden' : ''}`}>
            <i />
            <i />
            <i />
            <i />
          </div>

          {/* minimap */}
          <div className="panel minimap">
            <div className="mini-head mono">
              FLOOR PLAN · {h.level + 1}/{h.total}
            </div>
            <canvas ref={map} />
          </div>

          {/* floor change prompt / lift ride */}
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
              {h.prompt.kind === 'stair' && <span className="muted small">or just walk the steps</span>}
            </div>
          ) : h.arrived ? (
            <div className="panel prompt">Arrived · {h.arrived}</div>
          ) : null}

          {/* powers */}
          <div className="powers">
            {h.powers.map((p) => {
              const frac = p.active ? p.left / Math.max(0.01, p.duration) : p.cd > 0 ? 1 - p.cd / p.cooldown : 1;
              return (
                <button key={p.id} className={`power panel ${p.active ? 'active' : ''} ${p.cd > 0 && !p.active ? 'cooling' : ''}`} title={p.desc} onClick={() => eng.current.usePower(p.id)}>
                  <span className="pkey">{p.key}</span>
                  <span className="pname">{p.name}</span>
                  <span className="ptime mono">{p.active ? `${p.left.toFixed(1)}s` : p.cd > 0 ? `${p.cd.toFixed(0)}s` : 'ready'}</span>
                  <span className="pbar" style={{ transform: `scaleX(${Math.max(0, Math.min(1, frac))})` }} />
                </button>
              );
            })}
          </div>

          {/* vitals */}
          {battle && (
            <div className="panel vitals">
              <div className="hp">
                <span className="mono">{h.health}</span>
                <div className="hpbar">
                  <i style={{ width: `${h.health}%` }} className={h.health < 35 ? 'low' : ''} />
                </div>
              </div>
              <div className="weapon-name">
                {h.weapon.name} <span className="muted small">{h.weapon.auto ? 'auto' : 'semi'}</span>
              </div>
              <div className={`ammo mono ${h.weapon.mag === 0 ? 'empty' : h.weapon.mag <= Math.ceil(h.weapon.magMax / 4) ? 'low' : ''}`}>
                <b>{h.weapon.mag}</b>
                <span className="muted"> / {h.weapon.magMax}</span>
                <span className="reserve"> · {h.weapon.res}</span>
              </div>
              {h.weapon.reloading && (
                <div className="reloadbar">
                  <i style={{ width: `${(h.weapon.reloadP * 100).toFixed(0)}%` }} />
                </div>
              )}
            </div>
          )}

          {battle && (
            <div className="weapons">
              {h.weapons.map((w) => (
                <div key={w.id} className={`panel wslot ${w.cur ? 'on' : ''} ${w.mag + w.res === 0 ? 'out' : ''}`}>
                  <kbd>{w.key}</kbd> {w.name}
                  <span className="mono small muted">
                    {' '}
                    {w.mag}/{w.res}
                  </span>
                </div>
              ))}
            </div>
          )}

          {battle && h.alive && (h.dry || h.pickup || h.protected) && (
            <div className={`panel notice ${h.dry && !h.pickup ? 'warn' : ''}`}>
              {h.pickup ? 'Ammo refilled' : h.dry ? (h.weapon.mag + h.weapon.res === 0 ? 'Out of ammo — switch weapon or find an ammo crate (white box)' : 'Reloading…') : 'Spawn protection'}
            </div>
          )}

          {/* kill feed */}
          {battle && h.feed.length > 0 && (
            <div className="feed">
              {h.feed.map((f, i) => (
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
          )}

          {battle && (board || !h.alive) && (
            <div className="panel board">
              <div className="mini-head mono">SCOREBOARD · {h.bots} BOTS</div>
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

          {online && (
            <div className={`panel netchip ${online.status === 'online' ? '' : 'warn'}`}>
              <span className="dot" /> {online.status === 'online' ? `ONLINE · ${online.room} · ${online.players}/6` : online.status.toUpperCase()}
            </div>
          )}

          {!h.alive && online?.status === 'online' && h.respawnIn < 99 && (
            <div className="dead">
              <div className="dead-title">ELIMINATED</div>
              <div className="muted">{h.killer ? `by ${h.killer} · ` : ''}respawning in {h.respawnIn.toFixed(1)}s</div>
            </div>
          )}

          {/* controls hint */}
          <div className="panel hint">
            {!h.locked && <b>Click to look around, or drag</b>}
            <span>
              <Key k="W" />
              <Key k="A" />
              <Key k="S" />
              <Key k="D" /> walk
            </span>
            <span>
              <Key k="Shift" /> run
            </span>
            <span>
              <Key k="Space" /> jump
            </span>
            <span>
              <Key k="E" />/<Key k="Q" /> up/down at lift or stairs
            </span>
            {battle ? (
              <>
                <span>
                  <Key k="Click" /> fire · <Key k="RMB" /> aim · <Key k="R" /> reload
                </span>
                <span>
                  <Key k="5" />–<Key k="9" />/wheel guns · <Key k="1" />–<Key k="4" /> powers · <Key k="Tab" /> score
                </span>
              </>
            ) : (
              <>
                <span>
                  <Key k="PgUp" />/<Key k="PgDn" /> any floor
                </span>
                <span>
                  <Key k="V" /> {h.xrayLook ? 'solid' : 'x-ray'} walls
                </span>
              </>
            )}
            {h.locked && (
              <span className="muted">
                <Key k="Esc" /> release mouse
              </span>
            )}
          </div>
        </>
      )}

      {/* hidden minimap canvas keeps its ref when not in first person */}
      {!(h && fp) && <canvas ref={map} style={{ display: 'none' }} />}

      {h && view === 'overview' && (
        <div className="panel lobby">
          <div className="lobby-title">PHASELINE</div>
          <div className="muted small">
            Halden Tower — 8 storeys + roof, 64 × 44 m floor plates, every room reachable. Two fire stairs you can actually climb, a lift to every level.
          </div>
          <div className="lobby-modes">
            <button className="primary" onClick={() => start('battle')}>
              Battle
              <span className="small">free-for-all vs bots</span>
            </button>
            <button onClick={() => start('explore')}>
              Explore
              <span className="small">walk the building, x-ray walls</span>
            </button>
          </div>
          <div className="mini-head mono">PLAY ONLINE · UP TO 6</div>
          <div className="online-form">
            <input placeholder="Your name" maxLength={16} value={name} onChange={(e) => setName(e.target.value)} />
            <input placeholder="Room code" maxLength={24} value={room} onChange={(e) => setRoom(e.target.value)} />
          </div>
          <div className="bots-row">
            <span className="muted small">Bots in a new room</span>
            {[0, 2, 4].map((n) => (
              <button key={n} className={netBots === n ? 'on' : ''} onClick={() => setNetBots(n)}>
                {n}
              </button>
            ))}
          </div>
          <div className="online-form">
            <button className="primary" onClick={join}>
              Join room “{roomCode}”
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
          <div className="mini-head mono">OFFLINE</div>
          <div className="bots-row">
            <span className="muted small">Bots</span>
            {[2, 4, 6, 8].map((n) => (
              <button key={n} className={bots === n ? 'on' : ''} onClick={() => setBots(n)}>
                {n}
              </button>
            ))}
          </div>
          <div className="mini-head mono">POWERS</div>
          <ul className="power-list">
            {Object.entries(POWERS).map(([id, p]) => (
              <li key={id}>
                <kbd>{p.key}</kbd> <b>{p.name}</b> <span className="muted">— {p.desc}</span>
              </li>
            ))}
          </ul>
          <div className="muted small">
            Bots: {BOT_CHARACTERS.slice(0, bots).map((c) => `${c.name} (${c.powers.map((p) => POWERS[p].name).join(' + ')})`).join(' · ')}
          </div>
        </div>
      )}
    </div>
  );
}
