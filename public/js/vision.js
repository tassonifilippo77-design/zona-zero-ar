// Visione: rilevamento persone con AI (MediaPipe, gira sul telefono) +
// identificazione del giocatore tramite "firma colore" della maglia.
import { FilesetResolver, ObjectDetector } from '../vendor/mediapipe/vision_bundle.mjs';
import { ID } from './config.js';

let detectorPromise = null;

export function loadDetector() {
  if (detectorPromise) return detectorPromise;
  detectorPromise = (async () => {
    const base = new URL('../', import.meta.url);
    const files = await FilesetResolver.forVisionTasks(new URL('vendor/mediapipe/wasm', base).href);
    const make = (delegate) => ObjectDetector.createFromOptions(files, {
      baseOptions: { modelAssetPath: new URL('models/efficientdet_lite0.tflite', base).href, delegate },
      runningMode: 'VIDEO',
      scoreThreshold: ID.detectScore,
      categoryAllowlist: ['person'],
      maxResults: 6,
    });
    // Solo CPU: su alcuni dispositivi la modalità GPU non dà errori ma non trova nessuna persona.
    return make('CPU');
  })();
  detectorPromise.catch(() => { detectorPromise = null; });
  return detectorPromise;
}

// ---------- firma colore ----------
// 12 tinte x 2 livelli di saturazione + 3 grigi (scuro, medio, chiaro) = 27 classi
export const BINS = 27;

function binOf(r, g, b) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const v = max / 255;
  const s = max === 0 ? 0 : (max - min) / max;
  if (s < 0.22 || v < 0.16) return v < 0.3 ? 24 : v < 0.68 ? 25 : 26;
  let h;
  const d = max - min;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  const hb = Math.floor(h / 30) % 12;
  return hb * 2 + (s > 0.55 ? 1 : 0);
}

export function histogram(img, x0, y0, w, h) {
  const out = new Float32Array(BINS);
  const { data, width } = img;
  x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0));
  const x1 = Math.min(img.width, Math.floor(x0 + w));
  const y1 = Math.min(img.height, Math.floor(y0 + h));
  let n = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * width + x) * 4;
      out[binOf(data[i], data[i + 1], data[i + 2])]++;
      n++;
    }
  }
  if (n) for (let i = 0; i < BINS; i++) out[i] /= n;
  return out;
}

function soften(a) {
  const hue = new Float32Array(12);
  for (let h = 0; h < 12; h++) hue[h] = a[h * 2] + a[h * 2 + 1];
  const out = new Float32Array(15);
  for (let h = 0; h < 12; h++) out[h] = hue[h] * 0.6 + hue[(h + 11) % 12] * 0.2 + hue[(h + 1) % 12] * 0.2;
  out[12] = a[24] * 0.75 + a[25] * 0.25;
  out[13] = a[25] * 0.6 + a[24] * 0.2 + a[26] * 0.2;
  out[14] = a[26] * 0.75 + a[25] * 0.25;
  let sum = 0;
  for (let i = 0; i < 15; i++) sum += out[i];
  if (sum) for (let i = 0; i < 15; i++) out[i] /= sum;
  return out;
}

// Somiglianza di Bhattacharyya (1 = identici) su colori ammorbiditi
export function similarity(a, b) {
  const A = soften(a), B = soften(b);
  let s = 0;
  for (let i = 0; i < 15; i++) s += Math.sqrt(A[i] * B[i]);
  return s;
}

export function dominantColor(img, x0, y0, w, h) {
  const sums = new Map();
  const { data, width } = img;
  for (let y = Math.floor(y0); y < Math.min(img.height, y0 + h); y++) {
    for (let x = Math.floor(x0); x < Math.min(img.width, x0 + w); x++) {
      const i = (y * width + x) * 4;
      const k = binOf(data[i], data[i + 1], data[i + 2]);
      const e = sums.get(k) || [0, 0, 0, 0];
      e[0] += data[i]; e[1] += data[i + 1]; e[2] += data[i + 2]; e[3]++;
      sums.set(k, e);
    }
  }
  let best = null;
  for (const e of sums.values()) if (!best || e[3] > best[3]) best = e;
  if (!best) return '#888888';
  const hx = (v) => Math.round(v / best[3]).toString(16).padStart(2, '0');
  return '#' + hx(best[0]) + hx(best[1]) + hx(best[2]);
}

// Riduce il fotogramma a una piccola immagine da analizzare
export class Sampler {
  constructor(width = 160) {
    this.w = width;
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
  }
  grab(video) {
    const vw = video.videoWidth, vh = video.videoHeight;
    if (!vw) return null;
    const h = Math.round((this.w * vh) / vw);
    if (this.canvas.width !== this.w || this.canvas.height !== h) { this.canvas.width = this.w; this.canvas.height = h; }
    this.ctx.drawImage(video, 0, 0, this.w, h);
    return { img: this.ctx.getImageData(0, 0, this.w, h), scale: this.w / vw };
  }
}

// Zona del busto dentro il riquadro della persona (esclude testa, braccia, gambe)
export function torsoHistogram(frame, box) {
  const s = frame.scale;
  const x = (box.x + box.w * 0.28) * s;
  const y = (box.y + box.h * 0.2) * s;
  const w = box.w * 0.44 * s;
  const h = box.h * 0.32 * s;
  if (w < 2 || h < 2) return null;
  return histogram(frame.img, x, y, w, h);
}

// Restituisce il giocatore più somigliante (o null se incerto)
export function matchPlayer(hist, sigs, excludeId) {
  const scores = [];
  for (const [id, sig] of Object.entries(sigs)) {
    if (id === excludeId || !sig) continue;
    scores.push({ id, score: similarity(hist, sig) });
  }
  scores.sort((a, b) => b.score - a.score);
  const best = scores[0];
  if (!best || best.score < ID.minScore) return null;
  const second = scores[1];
  return { id: best.id, score: best.score, sure: !second || best.score - second.score >= ID.margin, ranking: scores };
}
