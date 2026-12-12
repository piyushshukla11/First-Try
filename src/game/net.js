// Thin WebSocket client for online matches (see server/server.js for the protocol).
export function connectNet({ room, name, bots, map, mode, hero, onWelcome, onSnap, onClose, onFull, onPing, onChat, onMapChange, onNotice }) {
  const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
  const ws = new WebSocket(url);
  let open = false;
  let pinger = 0;
  ws.onopen = () => {
    open = true;
    ws.send(JSON.stringify({ t: 'join', room, name, bots, map, mode, hero }));
    // round-trip time every 2 s
    pinger = setInterval(() => ws.readyState === 1 && ws.send(JSON.stringify({ t: 'ping', c: performance.now() })), 2000);
  };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.t === 'welcome') onWelcome?.(m);
    else if (m.t === 'snap') onSnap?.(m);
    else if (m.t === 'full') onFull?.(m);
    else if (m.t === 'pong') onPing?.(Math.round(performance.now() - m.c));
    else if (m.t === 'chat') onChat?.(m);
    else if (m.t === 'mapchange') onMapChange?.(m);
    else if (m.t === 'notice') onNotice?.(m);
  };
  ws.onclose = () => {
    clearInterval(pinger);
    onClose?.(open);
  };
  return {
    send(m) {
      if (ws.readyState === 1) ws.send(JSON.stringify(m));
    },
    close() {
      clearInterval(pinger);
      ws.onclose = null;
      ws.close();
    },
  };
}

// What a room is playing (map, mode, players), or { exists: false } for a new code.
export async function roomInfo(code) {
  try {
    const r = await fetch(`/api/room?code=${encodeURIComponent(code)}`, { cache: 'no-store' });
    if (!r.ok) return { exists: false };
    return await r.json();
  } catch {
    return { exists: false, offline: true };
  }
}
