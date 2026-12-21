// Riconoscimento volti sul telefono (face-api, nessuna foto lascia il dispositivo:
// viaggia solo un'impronta numerica di 128 valori).
let faceapi = null;
let loading = null;

export function loadFace() {
  if (loading) return loading;
  loading = (async () => {
    faceapi = await import('../vendor/face/face-api.esm.js');
    const base = new URL('../models/face/', import.meta.url).href;
    await faceapi.tf.setBackend('webgl').catch(() => faceapi.tf.setBackend('cpu'));
    await faceapi.tf.ready();
    await Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri(base),
      faceapi.nets.faceLandmark68TinyNet.loadFromUri(base),
      faceapi.nets.faceRecognitionNet.loadFromUri(base),
    ]);
    return faceapi;
  })();
  loading.catch(() => { loading = null; });
  return loading;
}

export function faceReady() { return !!faceapi && faceapi.nets.faceRecognitionNet.isLoaded; }

// Trova i volti nell'immagine e calcola l'impronta di ciascuno
export async function describeFaces(input, inputSize = 320) {
  if (!faceReady()) return [];
  const res = await faceapi
    .detectAllFaces(input, new faceapi.TinyFaceDetectorOptions({ inputSize, scoreThreshold: 0.45 }))
    .withFaceLandmarks(true)
    .withFaceDescriptors();
  return res.map((r) => {
    const b = r.detection.box;
    return { x: b.x, y: b.y, w: b.width, h: b.height, desc: r.descriptor };
  });
}

export function faceDistance(a, b) {
  let s = 0;
  for (let i = 0; i < 128; i++) { const d = a[i] - b[i]; s += d * d; }
  return Math.sqrt(s);
}

// Giocatore col volto più simile; null se nessuno è abbastanza vicino
export function matchFace(desc, faces, excludeId, maxDist = 0.48, margin = 0.05) {
  const all = [];
  for (const [id, f] of Object.entries(faces)) {
    if (id === excludeId || !f || f.length !== 128) continue;
    all.push({ id, dist: faceDistance(desc, f) });
  }
  all.sort((x, y) => x.dist - y.dist);
  const [best, second] = all;
  if (!best || best.dist > maxDist) return null;
  if (second && second.dist - best.dist < margin) return null; // due giocatori troppo simili: meglio non indovinare
  return best;
}
