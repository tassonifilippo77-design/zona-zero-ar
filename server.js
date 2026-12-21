// Server di sviluppo: serve i file del gioco e un server PeerJS locale.
// Uso: npm run dev  → apri http://localhost:8080/?peer=localhost:9000
const http = require('http');
const fs = require('fs');
const path = require('path');
const { PeerServer } = require('peer');

const ROOT = path.join(__dirname, 'public');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json', '.tflite': 'application/octet-stream' };

http.createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let file = path.normalize(path.join(ROOT, p === '/' ? 'index.html' : p));
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('404'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
}).listen(8080, '0.0.0.0', () => console.log('Gioco:  http://localhost:8080/?peer=localhost:9000'));

PeerServer({ port: 9000, host: '0.0.0.0', path: '/' }, () => console.log('PeerJS: localhost:9000'));
