// Effetti sonori sintetizzati al volo (nessun file audio da scaricare).
let ctx = null;
let master = null;
let noiseBuf = null;

export function unlockAudio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.8;
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp).connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
}

function noise(t, dur, { freq = 1200, q = 0.7, type = 'bandpass', gain = 1, attack = 0.002 } = {}) {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  const f = ctx.createBiquadFilter();
  f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(f).connect(g).connect(master);
  src.start(t, Math.random() * 0.5);
  src.stop(t + dur + 0.05);
  return f;
}

function tone(t, dur, f0, f1 = f0, { type = 'sine', gain = 0.5, attack = 0.003 } = {}) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.05);
}

const SHOTS = {
  ar: { n: 0.16, f: 1500, thump: 120, g: 0.9 },
  smg: { n: 0.1, f: 2200, thump: 160, g: 0.7 },
  pistol: { n: 0.12, f: 1800, thump: 140, g: 0.8 },
  sniper: { n: 0.5, f: 900, thump: 70, g: 1.2 },
  shotgun: { n: 0.4, f: 700, thump: 60, g: 1.3 },
};

export const sfx = {
  shot(w) {
    if (!ctx) return;
    const s = SHOTS[w] || SHOTS.ar;
    const t = ctx.currentTime;
    noise(t, s.n, { freq: s.f, q: 0.6, gain: s.g });
    noise(t, s.n * 1.6, { freq: 400, type: 'lowpass', gain: s.g * 0.6 });
    tone(t, 0.12, s.thump * 2, s.thump * 0.5, { gain: 0.6 });
  },
  empty() { if (!ctx) return; const t = ctx.currentTime; tone(t, 0.04, 2400, 1800, { type: 'square', gain: 0.15 }); },
  reload() {
    if (!ctx) return;
    const t = ctx.currentTime;
    noise(t, 0.06, { freq: 3000, gain: 0.5 });
    noise(t + 0.25, 0.08, { freq: 2200, gain: 0.6 });
  },
  reloadDone() { if (!ctx) return; const t = ctx.currentTime; noise(t, 0.05, { freq: 3500, gain: 0.6 }); tone(t, 0.05, 900, 600, { type: 'square', gain: 0.12 }); },
  hit(head) {
    if (!ctx) return;
    const t = ctx.currentTime;
    tone(t, 0.06, head ? 2600 : 1700, head ? 2400 : 1500, { type: 'triangle', gain: 0.45 });
    if (head) tone(t + 0.05, 0.12, 3200, 3000, { gain: 0.3 });
  },
  kill() { if (!ctx) return; const t = ctx.currentTime; tone(t, 0.12, 880, 880, { type: 'triangle', gain: 0.5 }); tone(t + 0.1, 0.25, 1320, 1320, { type: 'triangle', gain: 0.5 }); },
  hurt() { if (!ctx) return; const t = ctx.currentTime; tone(t, 0.25, 140, 50, { gain: 0.9 }); noise(t, 0.15, { freq: 300, type: 'lowpass', gain: 0.6 }); },
  shieldHit() { if (!ctx) return; const t = ctx.currentTime; tone(t, 0.15, 600, 300, { type: 'sawtooth', gain: 0.18 }); },
  shieldBreak() { if (!ctx) return; const t = ctx.currentTime; const f = noise(t, 0.5, { freq: 5000, type: 'highpass', gain: 0.8 }); f.frequency.exponentialRampToValueAtTime(800, t + 0.5); tone(t, 0.4, 1200, 200, { type: 'sawtooth', gain: 0.2 }); },
  heartbeat() { if (!ctx) return; const t = ctx.currentTime; tone(t, 0.12, 70, 50, { gain: 0.8 }); tone(t + 0.2, 0.12, 65, 45, { gain: 0.6 }); },
  beep(hi) { if (!ctx) return; tone(ctx.currentTime, 0.15, hi ? 1320 : 880, hi ? 1320 : 880, { type: 'square', gain: 0.2 }); },
  ability() { if (!ctx) return; const t = ctx.currentTime; tone(t, 0.4, 300, 1400, { type: 'sawtooth', gain: 0.15 }); noise(t, 0.4, { freq: 2000, gain: 0.3, attack: 0.1 }); },
  alarm() {
    if (!ctx) return;
    const t = ctx.currentTime;
    for (let i = 0; i < 4; i++) tone(t + i * 0.6, 0.55, 500, 900, { type: 'square', gain: 0.18 });
  },
  explosion() { if (!ctx) return; const t = ctx.currentTime; noise(t, 1.4, { freq: 200, type: 'lowpass', gain: 1.4, attack: 0.01 }); tone(t, 0.8, 90, 30, { gain: 1 }); },
  emp() { if (!ctx) return; const t = ctx.currentTime; tone(t, 0.8, 2000, 60, { type: 'sawtooth', gain: 0.3 }); noise(t, 0.8, { freq: 4000, gain: 0.4 }); },
  respawn() { if (!ctx) return; const t = ctx.currentTime; [523, 659, 784].forEach((f, i) => tone(t + i * 0.08, 0.2, f, f, { type: 'triangle', gain: 0.3 })); },
};

export function buzz(pattern) {
  try { navigator.vibrate?.(pattern); } catch { /* non supportato */ }
}
