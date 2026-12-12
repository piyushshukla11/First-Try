// Thin WebSocket client for online matches (see server/server.js for the protocol).
export function connectNet({ room, name, bots, onWelcome, onSnap, onClose, onFull }) {
  const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
  const ws = new WebSocket(url);
  let open = false;
  ws.onopen = () => {
    open = true;
    ws.send(JSON.stringify({ t: 'join', room, name, bots }));
  };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.t === 'welcome') onWelcome?.(m);
    else if (m.t === 'snap') onSnap?.(m);
    else if (m.t === 'full') onFull?.(m);
  };
  ws.onclose = () => onClose?.(open);
  return {
    send(m) {
      if (ws.readyState === 1) ws.send(JSON.stringify(m));
    },
    close() {
      ws.onclose = null;
      ws.close();
    },
  };
}
