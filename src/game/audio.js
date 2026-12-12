// Procedural sound (WebAudio, no files): gunshots per weapon, reload, dry fire, hit/kill ticks,
// hurt thud, pickups. Distant shots are quieter and muffled; shots on other floors more so.
let ctx = null;
let master = null;
let noiseBuf = null;

function init() {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = 0.55;
  master.connect(ctx.destination);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return ctx;
}

export function unlockAudio() {
  const c = init();
  if (c && c.state === 'suspended') c.resume();
}

export function setVolume(v) {
  if (init()) master.gain.value = v;
}

const SHOTS = {
  rifle: { dur: 0.16, freq: 2600, q: 0.8, thump: 110, vol: 0.9 },
  smg: { dur: 0.09, freq: 3400, q: 1, thump: 150, vol: 0.65 },
  shotgun: { dur: 0.34, freq: 1500, q: 0.6, thump: 70, vol: 1.1 },
  sniper: { dur: 0.55, freq: 1900, q: 0.5, thump: 55, vol: 1.2 },
  pistol: { dur: 0.12, freq: 3000, q: 0.9, thump: 130, vol: 0.75 },
};

function noise(at, dur, freq, q, vol, dest) {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = freq;
  f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, at);
  g.gain.exponentialRampToValueAtTime(0.001, at + dur);
  src.connect(f).connect(g).connect(dest);
  src.start(at, Math.random() * 0.5, dur + 0.05);
}

function tone(at, dur, f0, f1, vol, type = 'sine', dest = master) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, at);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), at + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, at);
  g.gain.exponentialRampToValueAtTime(0.001, at + dur);
  o.connect(g).connect(dest);
  o.start(at);
  o.stop(at + dur + 0.02);
}

// dist in metres, floors = storeys between listener and source
export function shot(weapon, dist = 0, floors = 0) {
  if (!init() || ctx.state !== 'running') return;
  const s = SHOTS[weapon] || SHOTS.rifle;
  const vol = s.vol / (1 + dist / 9) / (1 + floors * 2.5);
  if (vol < 0.02) return;
  const at = ctx.currentTime + dist / 340;
  const muffle = ctx.createBiquadFilter();
  muffle.type = 'lowpass';
  muffle.frequency.value = Math.max(500, 9000 / (1 + dist / 12) / (1 + floors * 3));
  muffle.connect(master);
  noise(at, s.dur, s.freq, s.q, vol, muffle);
  tone(at, s.dur * 0.8, s.thump * 2, s.thump * 0.5, vol * 0.8, 'sine', muffle);
}

// footstep: soft thump + scuff; dist in metres (0 = yours)
export function step(dist = 0, run = false) {
  if (!init() || ctx.state !== 'running') return;
  const vol = (run ? 0.22 : 0.14) / (1 + dist / 4);
  if (vol < 0.01) return;
  const t = ctx.currentTime;
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = 900 / (1 + dist / 10);
  f.connect(master);
  noise(t, 0.07, 500 + Math.random() * 300, 1.2, vol, f);
  tone(t, 0.06, 110, 60, vol * 0.8, 'sine', f);
}

export function sfx(kind) {
  if (!init() || ctx.state !== 'running') return;
  const t = ctx.currentTime;
  switch (kind) {
    case 'dry':
      tone(t, 0.04, 1800, 1200, 0.25, 'square');
      break;
    case 'reload':
      tone(t, 0.05, 900, 600, 0.2, 'square');
      tone(t + 0.18, 0.06, 1300, 800, 0.2, 'square');
      break;
    case 'reloaded':
      tone(t, 0.05, 1500, 1100, 0.22, 'square');
      break;
    case 'switch':
      tone(t, 0.06, 700, 500, 0.18, 'triangle');
      break;
    case 'hit':
      tone(t, 0.05, 2400, 2000, 0.25, 'triangle');
      break;
    case 'head':
      tone(t, 0.08, 3200, 2600, 0.3, 'triangle');
      break;
    case 'kill':
      tone(t, 0.1, 880, 880, 0.3, 'triangle');
      tone(t + 0.1, 0.18, 1320, 1320, 0.3, 'triangle');
      break;
    case 'hurt':
      tone(t, 0.18, 160, 60, 0.6, 'sine');
      break;
    case 'pickup':
      tone(t, 0.08, 600, 900, 0.25, 'triangle');
      tone(t + 0.08, 0.12, 900, 1400, 0.25, 'triangle');
      break;
    case 'power':
      tone(t, 0.25, 300, 1200, 0.2, 'sawtooth');
      break;
    case 'death':
      tone(t, 0.6, 300, 40, 0.5, 'sawtooth');
      break;
    default:
  }
}
