// Rete P2P con PeerJS (WebRTC). Il telefono che crea la partita fa da "host":
// tiene lo stato ufficiale del gioco e lo inoltra a tutti gli altri.
/* global Peer */

const PREFIX = 'zonazero-v1-';

function peerOptions() {
  // ?peer=host:port permette di usare un server PeerJS proprio (es. in sviluppo locale)
  const q = new URLSearchParams(location.search).get('peer');
  const opts = { debug: 1 };
  if (q) {
    const [host, port] = q.split(':');
    Object.assign(opts, { host, port: Number(port) || 9000, path: '/', secure: location.protocol === 'https:' });
  }
  return opts;
}

export function makeCode() {
  const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 4; i++) s += a[Math.floor(Math.random() * a.length)];
  return s;
}

// Rete finta per il poligono di tiro: host e giocatore sullo stesso telefono
export class LocalNet {
  constructor() {
    this.isHost = true;
    this.myId = 'me';
    this.onMessage = () => {};
    this.onHostMessage = () => {};
    this.onPeerLeave = () => {};
    this.onDisconnect = () => {};
  }
  send(m) { queueMicrotask(() => this.onHostMessage(this.myId, m)); }
  sendTo(id, m) { if (id === this.myId) queueMicrotask(() => this.onMessage(m)); }
  broadcast(m) { queueMicrotask(() => this.onMessage(m)); }
  close() {}
}

export class Net {
  constructor() {
    this.peer = null;
    this.conns = new Map(); // solo host: peerId -> connessione
    this.hostConn = null;   // solo client
    this.isHost = false;
    this.myId = null;
    this.onMessage = () => {};      // (msg) messaggi verso questo giocatore
    this.onHostMessage = () => {};  // solo host: (fromId, msg)
    this.onPeerLeave = () => {};    // solo host: (id)
    this.onDisconnect = () => {};   // client: host perso
  }

  host(code) {
    this.isHost = true;
    return new Promise((resolve, reject) => {
      const peer = new Peer(PREFIX + code, peerOptions());
      this.peer = peer;
      const fail = (e) => reject(e);
      peer.once('error', fail);
      peer.on('open', (id) => {
        peer.off('error', fail);
        peer.on('error', (e) => console.warn('peer error', e));
        this.myId = id;
        resolve(id);
      });
      peer.on('connection', (conn) => {
        conn.on('open', () => this.conns.set(conn.peer, conn));
        conn.on('data', (d) => this.onHostMessage(conn.peer, d));
        const gone = () => {
          if (!this.conns.has(conn.peer)) return;
          this.conns.delete(conn.peer);
          this.onPeerLeave(conn.peer);
        };
        conn.on('close', gone);
        conn.on('error', gone);
      });
      peer.on('disconnected', () => { try { peer.reconnect(); } catch { /* ignora */ } });
    });
  }

  join(code) {
    this.isHost = false;
    return new Promise((resolve, reject) => {
      const peer = new Peer(peerOptions());
      this.peer = peer;
      let done = false;
      const timer = setTimeout(() => { if (!done) reject(new Error('timeout')); }, 15000);
      peer.on('error', (e) => {
        if (!done) { done = true; clearTimeout(timer); reject(e); }
        else console.warn('peer error', e);
      });
      peer.on('open', (id) => {
        this.myId = id;
        const conn = peer.connect(PREFIX + code, { reliable: true });
        this.hostConn = conn;
        conn.on('open', () => { done = true; clearTimeout(timer); resolve(id); });
        conn.on('data', (d) => this.onMessage(d));
        conn.on('close', () => this.onDisconnect());
        conn.on('error', () => this.onDisconnect());
      });
    });
  }

  // client -> host (l'host manda a se stesso senza passare dalla rete)
  send(msg) {
    if (this.isHost) queueMicrotask(() => this.onHostMessage(this.myId, msg));
    else if (this.hostConn?.open) this.hostConn.send(msg);
  }

  // host -> un giocatore
  sendTo(id, msg) {
    if (id === this.myId) { queueMicrotask(() => this.onMessage(msg)); return; }
    const c = this.conns.get(id);
    if (c?.open) c.send(msg);
  }

  // host -> tutti
  broadcast(msg) {
    for (const c of this.conns.values()) if (c.open) c.send(msg);
    queueMicrotask(() => this.onMessage(msg));
  }

  close() {
    try { this.peer?.destroy(); } catch { /* ignora */ }
    this.peer = null;
    this.conns.clear();
    this.hostConn = null;
  }
}
