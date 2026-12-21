// Schermata di gioco: fotocamera + AI + HUD + armi.
import { WEAPONS, LEGENDS, STREAKS, BASE } from './config.js';
import { loadDetector, Sampler, torsoHistogram, matchPlayer } from './vision.js';
import { loadFace, faceReady, describeFaces, matchFace } from './face.js';
import { sfx, buzz } from './audio.js';
import { gunSVG, legendIcon } from './art.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const fmtTime = (ms) => { const s = Math.ceil(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

export class Game {
  constructor(app) {
    this.app = app;
    this.el = $('game');
    this.video = $('cam');
    this.canvas = $('ov');
    this.ctx = this.canvas.getContext('2d');
    this.sampler = new Sampler(160);
    this.running = false;
    this.stream = null;
    this.detector = null;
    this.boxes = [];
    this.lastDetect = 0;
    this.lastIdent = 0;
    this.st = null;      // ultimo stato dall'host
    this.meSt = null;    // il mio stato
    this.ads = false;
    this.adsAmt = 0;
    this.zoom = 1;
    this.bloom = 1;
    this.firePointers = new Set();
    this.lastShot = 0;
    this.reloadEnd = 0;
    this.empUntil = 0;
    this.lastHitPos = {};
    this.lastToast = {};
    this.lastBeat = 0;
    this.lastCd = -1;
    this.killedBy = null;
    this.wasAlive = true;
    this.setWeapon('ar');
    this.bindInput();
    addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.firePointers.clear(); });
  }

  get roster() { return this.app.roster(); }
  get myId() { return this.app.myId; }
  get w() { return WEAPONS[this.weaponId]; }

  // ---------- ciclo di vita ----------
  enter() {
    if (this.running) return;
    this.running = true;
    this.el.className = 'screen active';
    this.boxes = [];
    this.resize();
    this.startCamera();
    $('loading').classList.add('show');
    $('loadTxt').textContent = 'Avvio fotocamera e AI…';
    loadDetector().then((d) => { this.detector = d; this.checkLoaded(); })
      .catch(() => { $('loadTxt').textContent = 'AI non disponibile: impossibile riconoscere i bersagli su questo dispositivo.'; });
    loadFace().catch(() => {});
    navigator.wakeLock?.request('screen').then((l) => { this.wake = l; }).catch(() => {});
    const me = this.roster[this.myId];
    if (me) this.setWeapon(me.weapon);
    this.ammo = this.w.mag;
    this.renderAmmo();
    $('feed').innerHTML = '';
    this.raf = requestAnimationFrame((t) => this.loop(t));
  }

  leave() {
    if (!this.running) return;
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.stopCamera();
    this.wake?.release?.().catch(() => {});
    this.firePointers.clear();
    for (const id of ['loading', 'countdown', 'dead', 'pause']) $(id).classList.remove('show');
  }

  checkLoaded() {
    if (this.detector && this.video.videoWidth) $('loading').classList.remove('show');
  }

  async startCamera() {
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false,
      });
      if (!this.running) { this.stopCamera(); return; }
      this.video.srcObject = this.stream;
      await this.video.play().catch(() => {});
      this.video.onloadedmetadata = () => this.checkLoaded();
      setTimeout(() => this.checkLoaded(), 300);
    } catch (e) {
      console.error(e);
      $('loadTxt').textContent = 'Serve la fotocamera per giocare. Consenti l\'accesso nelle impostazioni del browser e ricarica.';
    }
  }

  stopCamera() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
  }

  pauseCamera(on) {
    if (!this.running) return;
    if (on) this.stopCamera(); else this.startCamera();
  }

  resize() {
    const dpr = Math.min(2, devicePixelRatio || 1);
    this.W = this.el.clientWidth || innerWidth;
    this.H = this.el.clientHeight || innerHeight;
    this.canvas.width = this.W * dpr;
    this.canvas.height = this.H * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  setWeapon(id) {
    if (!WEAPONS[id]) id = 'ar';
    if (this.weaponId === id) return;
    this.weaponId = id;
    this.ammo = WEAPONS[id].mag;
    this.reloadEnd = 0;
    this.el.classList.remove('reloading');
    $('gun').innerHTML = gunSVG(id);
    this.renderAmmo();
  }

  // ---------- input ----------
  bindInput() {
    const fireDown = (e) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      this.firePointers.add(e.pointerId);
      e.currentTarget.classList.add('active');
      this.tryShoot(performance.now());
    };
    const fireUp = (e) => {
      this.firePointers.delete(e.pointerId);
      e.currentTarget.classList.remove('active');
    };
    for (const id of ['btnFire', 'btnFireL']) {
      const b = $(id);
      b.addEventListener('pointerdown', fireDown);
      b.addEventListener('pointerup', fireUp);
      b.addEventListener('pointercancel', fireUp);
      b.addEventListener('lostpointercapture', fireUp);
    }
    const tap = (id, fn) => $(id).addEventListener('pointerdown', (e) => { e.preventDefault(); fn(); });
    tap('btnAds', () => this.toggleAds());
    tap('btnReload', () => this.startReload());
    tap('btnTac', () => this.useTac());
    tap('btnUlt', () => this.useUlt());
    tap('btnMenu', () => $('pause').classList.add('show'));
    $('btnResume').onclick = () => { $('pause').classList.remove('show'); this.app.goFullscreen(); };
    $('btnQuit').onclick = async () => {
      $('pause').classList.remove('show');
      if (await this.app.dialog(this.app.isHost && !this.app.training ? 'Sei l\'host: se esci la partita finisce per tutti.' : 'Vuoi abbandonare la partita?', { ok: 'Abbandona', cancel: 'Resta' })) this.app.quit();
    };
    $('btnFull').onclick = () => this.app.goFullscreen();
    $('deadWeapons').addEventListener('click', (e) => {
      const b = e.target.closest('[data-weapon]'); if (!b) return;
      try { localStorage.setItem('zz-weapon', JSON.stringify(b.dataset.weapon)); } catch { /* ignora */ }
      this.app.send({ t: 'profile', weapon: b.dataset.weapon });
      $('deadWeapons').querySelectorAll('.pick').forEach((x) => x.classList.toggle('sel', x === b));
    });
    $('btnScanDead').onclick = () => this.app.openScan();
    // tastiera (per provare da computer)
    addEventListener('keydown', (e) => {
      if (!this.running || e.repeat) return;
      if (e.code === 'Space') { this.firePointers.add('kb'); this.tryShoot(performance.now()); e.preventDefault(); }
      if (e.code === 'KeyR') this.startReload();
      if (e.code === 'KeyA') this.toggleAds();
      if (e.code === 'KeyQ') this.useTac();
      if (e.code === 'KeyE') this.useUlt();
    });
    addEventListener('keyup', (e) => { if (e.code === 'Space') this.firePointers.delete('kb'); });
  }

  toggleAds() {
    if (!this.alive) return;
    this.ads = !this.ads;
    $('btnAds').classList.toggle('active', this.ads);
    this.el.classList.toggle('ads', this.ads);
  }

  get alive() { return !!this.meSt?.alive && this.st?.phase === 'playing'; }
  get emp() { return this.empUntil > Date.now(); }

  useTac() {
    const m = this.meSt;
    if (!this.alive || !m || m.tac > 0 || this.emp) { sfx.empty(); return; }
    this.app.send({ t: 'tac' });
  }

  useUlt() {
    const m = this.meSt;
    const me = this.roster[this.myId];
    if (!this.alive || !m || !me || m.ult < LEGENDS[me.legend].ult.cost || this.emp) { sfx.empty(); return; }
    this.app.send({ t: 'ult' });
  }

  // ---------- armi ----------
  startReload() {
    if (!this.alive || this.reloadEnd || this.ammo >= this.w.mag) return;
    const me = this.roster[this.myId];
    const mult = me?.legend === 'spettro' ? 0.75 : 1;
    this.reloadEnd = performance.now() + this.w.reload * mult;
    this.el.classList.add('reloading');
    $('center').textContent = 'Ricarica…';
    sfx.reload();
  }

  finishReload() {
    this.reloadEnd = 0;
    this.ammo = this.w.mag;
    this.el.classList.remove('reloading');
    $('center').textContent = '';
    sfx.reloadDone();
    this.renderAmmo();
  }

  spreadPx() {
    const w = this.w;
    const base = w.hipSpread * (1 - this.adsAmt) + w.adsSpread * this.adsAmt;
    return base * Math.min(this.W, this.H) * this.bloom;
  }

  tryShoot(now) {
    if (!this.alive || this.reloadEnd) return;
    const w = this.w;
    const adren = this.meSt?.bf?.adren > 0;
    if (now - this.lastShot < w.interval * (adren ? 0.77 : 1)) return;
    if (this.ammo <= 0) {
      if (now - this.lastShot > 250) { sfx.empty(); this.lastShot = now; }
      this.startReload();
      return;
    }
    this.lastShot = now;
    this.ammo--;
    this.renderAmmo();
    sfx.shot(w.id);
    buzz(w.id === 'sniper' || w.id === 'shotgun' ? 45 : 14);
    const gun = $('gun');
    gun.classList.remove('fire', 'kick');
    void gun.offsetWidth;
    gun.classList.add('fire', 'kick');
    clearTimeout(this.kickT);
    this.kickT = setTimeout(() => gun.classList.remove('kick'), 70);

    // dispersione: ogni pallino cade a caso nel cerchio del mirino
    const spread = this.spreadPx();
    const cx = this.W / 2, cy = this.H / 2;
    const hits = new Map();
    let ally = false, unknown = false;
    for (let i = 0; i < w.pellets; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = spread * Math.sqrt(Math.random());
      const px = cx + Math.cos(a) * r, py = cy + Math.sin(a) * r;
      const box = this.boxAt(px, py);
      if (!box) continue;
      const target = this.resolve(box);
      if (target.rel === 'enemy') {
        const h = hits.get(target.id) || { pellets: 0, head: false, x: px, y: py };
        h.pellets++;
        if (py < box.sy + box.sh * 0.17) h.head = true;
        hits.set(target.id, h);
      } else if (target.rel === 'ally') ally = true;
      else unknown = true;
    }
    for (const [id, h] of hits) {
      this.lastHitPos[id] = { x: h.x, y: h.y };
      this.app.send({ t: 'hit', target: id, weapon: w.id, head: h.head, pellets: h.pellets });
    }
    if (!hits.size && ally) this.toast('Alleato! Non sparare', 'ally', 'ally');
    else if (!hits.size && unknown) this.toast('Non so chi è: colore maglia non riconosciuto', 'bad', 'unk');
    else if (!hits.size && !this.boxes.length) this.toast('Nessuna persona nel mirino', '', 'miss');

    if (w.id !== 'sniper') this.bloom = Math.min(2.2, this.bloom + (w.auto ? 0.12 : 0.35));
    if (this.ammo === 0) setTimeout(() => this.startReload(), 250);
  }

  // riquadro (in coordinate schermo) sotto un punto; se più d'uno, il più vicino al centro
  boxAt(x, y) {
    let best = null, bd = Infinity;
    for (const b of this.boxes) {
      if (x >= b.sx && x <= b.sx + b.sw && y >= b.sy && y <= b.sy + b.sh) {
        const d = Math.hypot(b.sx + b.sw / 2 - x, b.sy + b.sh / 2 - y);
        if (d < bd) { bd = d; best = b; }
      }
    }
    return best;
  }

  // chi è il riquadro? amico, nemico o sconosciuto
  resolve(box) {
    if (this.app.training) return { id: 'dummy', rel: 'enemy' };
    const R = this.roster;
    const me = R[this.myId];
    const teams = this.app.mode.teams;
    const isEnemy = (p) => p && p.id !== this.myId && (!teams || p.team !== me?.team);
    if (box.pid && R[box.pid]) return { id: box.pid, rel: isEnemy(R[box.pid]) ? 'enemy' : 'ally' };
    // ripiego: se c'è un solo nemico vivo, è sicuramente lui
    const alive = new Set((this.st?.players || []).filter((p) => p.alive).map((p) => p.id));
    const enemies = Object.values(R).filter((p) => isEnemy(p) && alive.has(p.id));
    if (enemies.length === 1 && (!teams || !box.maybeAlly)) return { id: enemies[0].id, rel: 'enemy', guess: true };
    return { id: null, rel: 'unknown' };
  }

  // ---------- visione ----------
  detect(t) {
    const v = this.video;
    if (!this.detector || !v.videoWidth || v.readyState < 2) return;
    let res;
    try { res = this.detector.detectForVideo(v, t); } catch (e) { console.warn(e); return; }
    const prev = this.boxes;
    const boxes = (res.detections || []).map((d) => {
      const bb = d.boundingBox;
      return { x: bb.originX, y: bb.originY, w: bb.width, h: bb.height, score: d.categories?.[0]?.score || 0 };
    });
    // mantiene l'identità tra un fotogramma e l'altro (sovrapposizione dei riquadri)
    for (const b of boxes) {
      let bestP = null, bestI = 0.3;
      for (const p of prev) { const i = iou(b, p); if (i > bestI) { bestI = i; bestP = p; } }
      if (bestP) { b.pid = bestP.pid; b.maybeAlly = bestP.maybeAlly; b.idScore = bestP.idScore; b.faceLock = bestP.faceLock; }
    }
    if (t - this.lastIdent > 180 && boxes.length) {
      this.lastIdent = t;
      const frame = this.sampler.grab(v);
      if (frame) for (const b of boxes) this.identify(frame, b);
    }
    this.boxes = boxes;
  }

  identify(frame, b) {
    if (b.faceLock > performance.now()) return; // riconosciuto dal volto: vale di più
    const hist = torsoHistogram(frame, b);
    if (!hist) return;
    const R = this.roster;
    const me = R[this.myId];
    const teams = this.app.mode.teams;
    const m = matchPlayer(hist, this.app.sigs, this.myId);
    if (!m) { b.pid = null; b.maybeAlly = false; return; }
    const isAlly = (id) => teams && R[id] && R[id].team === me?.team;
    if (m.sure) { b.pid = m.id; b.idScore = m.score; b.maybeAlly = isAlly(m.id); return; }
    // incerto tra due: se sono entrambi nemici va bene il migliore
    const second = m.ranking[1];
    if (!isAlly(m.id) && !isAlly(second.id)) { b.pid = m.id; b.idScore = m.score; b.maybeAlly = false; }
    else { b.pid = null; b.maybeAlly = true; }
  }

  // Cerca i volti nell'inquadratura e li abbina ai riquadri delle persone
  findFaces(t) {
    if (this.app.training || this.emp) return;
    const v = this.video;
    if (!v.videoWidth) return;
    this.faceBusy = true;
    this.lastFace = t;
    describeFaces(v, 320).then((faces) => {
      const R = this.roster;
      const me = R[this.myId];
      const teams = this.app.mode.teams;
      const until = performance.now() + 5000;
      for (const f of faces) {
        const m = matchFace(f.desc, this.app.faces || {}, this.myId);
        if (!m) continue;
        const fx = f.x + f.w / 2, fy = f.y + f.h / 2;
        // il volto deve stare nella parte alta del riquadro di una persona
        const b = this.boxes.find((bx) => fx >= bx.x && fx <= bx.x + bx.w && fy >= bx.y && fy <= bx.y + bx.h * 0.45);
        if (!b) continue;
        b.pid = m.id;
        b.faceLock = until;
        b.maybeAlly = !!(teams && R[m.id] && R[m.id].team === me?.team);
      }
    }).catch((e) => console.warn(e)).finally(() => { this.faceBusy = false; });
  }

  // da coordinate video a coordinate schermo (con zoom di mira)
  layout() {
    const v = this.video;
    const vw = v.videoWidth || 1280, vh = v.videoHeight || 720;
    const s = Math.max(this.W / vw, this.H / vh);
    const ox = (this.W - vw * s) / 2, oy = (this.H - vh * s) / 2;
    const cx = this.W / 2, cy = this.H / 2, z = this.zoom;
    for (const b of this.boxes) {
      b.sx = cx + (ox + b.x * s - cx) * z;
      b.sy = cy + (oy + b.y * s - cy) * z;
      b.sw = b.w * s * z;
      b.sh = b.h * s * z;
    }
  }

  // ---------- ciclo principale ----------
  loop(t) {
    if (!this.running) return;
    this.raf = requestAnimationFrame((tt) => this.loop(tt));
    const dt = Math.min(0.1, (t - (this.lastT || t)) / 1000);
    this.lastT = t;

    if (!this.alive && this.ads) this.toggleAds();
    this.adsAmt += ((this.ads ? 1 : 0) - this.adsAmt) * Math.min(1, dt * 12);
    this.zoom = 1 + (this.w.zoom - 1) * this.adsAmt;
    this.video.style.transform = this.zoom > 1.001 ? `scale(${this.zoom.toFixed(3)})` : '';
    this.el.classList.toggle('scoped', !!this.w.scope && this.adsAmt > 0.85);
    this.bloom = Math.max(1, this.bloom - dt * 2.2);

    if (t - this.lastDetect > 90) { this.lastDetect = t; this.detect(t); }
    if (!this.faceBusy && this.boxes.length && faceReady() && t - (this.lastFace || 0) > 450) this.findFaces(t);
    this.layout();

    if (this.firePointers.size && this.w.auto) this.tryShoot(t);
    if (this.reloadEnd && t >= this.reloadEnd) this.finishReload();

    this.draw();
    this.el.classList.toggle('emp', this.emp);
    this.vigAmt = Math.max(0, (this.vigAmt || 0) - dt * 0.9);
    const vo = this.vigAmt.toFixed(3);
    if (vo !== this._vo) { $('vig').style.opacity = vo; this._vo = vo; }

    // battito cardiaco a vita bassa
    const low = this.alive && this.meSt.hp < 35;
    $('lowhp').classList.toggle('on', low);
    if (low && t - this.lastBeat > 1100) { this.lastBeat = t; sfx.heartbeat(); }
  }

  draw() {
    const c = this.ctx;
    c.clearRect(0, 0, this.W, this.H);
    const cx = this.W / 2, cy = this.H / 2;
    let under = null;
    const stP = {};
    for (const p of this.st?.players || []) stP[p.id] = p;
    const R = this.roster;
    const me = R[this.myId];
    const legend = me?.legend;
    const seeHp = this.app.training || legend === 'radar' || (this.st?.uav?.[me?.team] > 0) || this.meSt?.bf?.uav > 0;

    for (const b of this.boxes) {
      const tgt = this.resolve(b);
      if (cx >= b.sx && cx <= b.sx + b.sw && cy >= b.sy && cy <= b.sy + b.sh) under = tgt;
      if (this.emp) continue;
      const ps = tgt.id ? stP[tgt.id] : null;
      const dead = ps && !ps.alive;
      const col = dead ? '#8a8a8a' : tgt.rel === 'enemy' ? '#ff3d3d' : tgt.rel === 'ally' ? '#4aa3ff' : '#ffffff';
      brackets(c, b.sx, b.sy, b.sw, b.sh, col);
      // etichetta
      let label = tgt.rel === 'unknown' ? '?' : (this.app.training ? 'BERSAGLIO' : (R[tgt.id]?.name || '?')) + (tgt.guess ? ' ?' : '');
      if (dead) label += ' · KO';
      c.font = '600 14px "Chakra Petch", sans-serif';
      const tw = c.measureText(label).width + 14;
      const lx = clamp(b.sx + b.sw / 2 - tw / 2, 4, this.W - tw - 4), ly = clamp(b.sy - 26, 52, this.H - 60);
      c.fillStyle = 'rgba(8,10,14,.7)';
      c.fillRect(lx, ly, tw, 20);
      c.fillStyle = col;
      c.fillText(label, lx + 7, ly + 15);
      if (seeHp && ps && tgt.rel === 'enemy' && !dead) {
        const bw = Math.max(60, tw);
        const bx = b.sx + b.sw / 2 - bw / 2;
        c.fillStyle = 'rgba(8,10,14,.7)'; c.fillRect(bx, ly + 22, bw, 7);
        c.fillStyle = '#49b6ff'; c.fillRect(bx, ly + 22, bw * (ps.sh / ps.msh) * 0.4, 7);
        c.fillStyle = '#fff'; c.fillRect(bx + bw * 0.4, ly + 22, bw * 0.6 * (ps.hp / 100), 7);
      }
    }
    // mirino
    const cr = $('cross');
    cr.style.setProperty('--g', `${Math.max(4, this.spreadPx()).toFixed(1)}px`);
    cr.classList.toggle('enemy', !this.emp && under?.rel === 'enemy');
    cr.classList.toggle('ally', !this.emp && under?.rel === 'ally');
  }

  // ---------- messaggi dall'host ----------
  onStart() {
    this.killedBy = null;
    this.ammo = this.w.mag;
    this.reloadEnd = 0;
    this.empUntil = 0;
    this.renderAmmo();
    $('feed').innerHTML = '';
  }

  onState(msg) {
    this.st = msg;
    const me = msg.players.find((p) => p.id === this.myId);
    this.meSt = me;
    if (!me || !this.running) return;
    if (me.w !== this.weaponId && (!me.alive || msg.phase !== 'playing')) this.setWeapon(me.w);

    // conto alla rovescia
    const cd = msg.phase === 'countdown' ? Math.ceil(msg.startIn / 1000) : 0;
    $('countdown').classList.toggle('show', cd > 0);
    if (cd !== this.lastCd) {
      if (cd > 0) { $('cdNum').textContent = cd; sfx.beep(false); }
      else if (this.lastCd > 0) { sfx.beep(true); this.banner('VIA!', ''); }
      this.lastCd = cd;
    }

    this.renderTop(msg);
    this.renderVitals(me);
    this.renderAbilities(me);
    this.renderDead(me, msg);
    this.el.classList.toggle('dead', !me.alive && msg.phase === 'playing');
    this.wasAlive = me.alive;
  }

  renderTop(msg) {
    const me = this.roster[this.myId];
    const s = this.app.lobby.settings;
    const time = fmtTime(msg.timeLeft);
    let html;
    if (this.app.training) {
      html = `<div class="mid">POLIGONO<small>Abbattuti: ${this.meSt.k} · ${time}</small></div>`;
    } else if (s.mode === 'tdm') {
      html = `<div class="sc red ${me?.team === 'red' ? 'me' : ''}">${msg.scores.red}</div><div class="mid">${time}<small>Obiettivo ${s.scoreLimit}</small></div><div class="sc blue ${me?.team === 'blue' ? 'me' : ''}">${msg.scores.blue}</div>`;
    } else if (s.mode === 'ffa') {
      const lead = [...msg.players].sort((a, b) => b.k - a.k)[0];
      const leadName = lead ? this.roster[lead.id]?.name : '';
      html = `<div class="sc" style="background:rgba(255,106,26,.85)">${this.meSt.k}</div><div class="mid">${time}<small>Primo: ${esc(leadName)} ${lead?.k ?? 0} / ${s.scoreLimit}</small></div>`;
    } else {
      const R = this.roster;
      const alive = { red: 0, blue: 0 };
      for (const p of msg.players) if (p.alive && R[p.id]) alive[R[p.id].team]++;
      html = `<div class="sc red ${me?.team === 'red' ? 'me' : ''}">${alive.red}</div><div class="mid">${time}<small>Vivi per squadra</small></div><div class="sc blue ${me?.team === 'blue' ? 'me' : ''}">${alive.blue}</div>`;
    }
    if (html !== this._top) { $('topbar').innerHTML = html; this._top = html; }
  }

  renderVitals(m) {
    const me = this.roster[this.myId];
    const L = LEGENDS[me?.legend] || LEGENDS.bastione;
    const key = `${L.id}|${me?.name}`;
    if (this._vk !== key) {
      $('vLegend').innerHTML = legendIcon(L.id, L.color);
      $('vName').textContent = `${me?.name || ''} · ${L.name}`;
      this._vk = key;
    }
    $('shBar').style.transform = `scaleX(${clamp(m.sh / m.msh, 0, 1)})`;
    $('hpBar').style.transform = `scaleX(${clamp(m.hp / BASE.maxHp, 0, 1)})`;
    $('shTxt').textContent = m.sh > 0 ? m.sh : '';
    $('hpTxt').textContent = m.hp;
    $('hpBar').parentElement.classList.toggle('low', m.hp < 35);
    const b = m.bf || {};
    const chips = [];
    if (b.barrier) chips.push(`Barriera ${Math.ceil(b.barrier / 1000)}`);
    if (b.invuln) chips.push(`Invulnerabile ${Math.ceil(b.invuln / 1000)}`);
    if (b.adren) chips.push(`Adrenalina ${Math.ceil(b.adren / 1000)}`);
    if (b.marker) chips.push(`Marchio ${Math.ceil(b.marker / 1000)}`);
    if (b.phantom) chips.push(`Fantasma ×${b.phantom}`);
    if (b.uav || this.st?.uav?.[me?.team]) chips.push('UAV');
    if (b.marked) chips.push('Marcato!');
    if (m.st >= 2) chips.push(`Serie ${m.st}`);
    const html = chips.map((x) => `<span>${x}</span>`).join('');
    if (html !== this._chips) { $('vBuffs').innerHTML = html; this._chips = html; }
  }

  renderAbilities(m) {
    const me = this.roster[this.myId];
    const L = LEGENDS[me?.legend] || LEGENDS.bastione;
    const tac = $('btnTac'), ult = $('btnUlt');
    const tp = 1 - m.tac / L.tac.cd;
    tac.style.setProperty('--p', clamp(tp, 0, 1));
    tac.classList.toggle('ready', m.tac === 0);
    tac.querySelector('.lbl').innerHTML = m.tac > 0 ? `${Math.ceil(m.tac / 1000)}` : esc(L.tac.name.toUpperCase());
    const up = m.ult / L.ult.cost;
    ult.style.setProperty('--p', clamp(up, 0, 1));
    ult.classList.toggle('ready', up >= 1);
    ult.querySelector('.lbl').innerHTML = up >= 1 ? 'ULT' : `${Math.floor(up * 100)}%`;
    tac.classList.toggle('off', this.emp);
    ult.classList.toggle('off', this.emp);
  }

  renderDead(m, msg) {
    const show = !m.alive && msg.phase === 'playing';
    const box = $('dead');
    if (show && !box.classList.contains('show')) {
      $('deadWeapons').innerHTML = this.app.weaponCards(this.roster[this.myId]?.weapon);
      $('btnScanDead').style.display = this.roster[this.myId]?.scanned || this.app.training ? 'none' : '';
      this.firePointers.clear();
    }
    box.classList.toggle('show', show);
    if (!show) return;
    const k = this.killedBy ? this.roster[this.killedBy] : null;
    $('deadBy').textContent = this.killedByCause === 'airstrike' ? `Bombardamento di ${k?.name || '?'}` : k ? `da ${k.name}` : '';
    $('deadTimer').textContent = m.rIn > 0 ? `Rinasci tra ${Math.ceil(m.rIn / 1000)} s · scegli l'arma` : this.app.mode.respawn ? 'In attesa…' : 'Sei fuori. Resta fermo e aspetta la fine del round.';
  }

  renderAmmo() {
    $('wName').textContent = this.w.name;
    $('ammoNow').textContent = this.ammo;
    $('ammoMax').textContent = '/' + this.w.mag;
    $('ammo').classList.toggle('low', this.ammo <= Math.ceil(this.w.mag * 0.25));
  }

  onEvent(ev) {
    const R = this.roster;
    const name = (id) => (id && R[id]?.name) || '?';
    const me = R[this.myId];
    const isEnemyOf = (pid, team) => this.app.mode.teams ? me?.team !== team : pid !== this.myId;
    switch (ev.k) {
      case 'dmg': this.onDamage(ev); break;
      case 'hitc': {
        const hm = $('hitmark');
        hm.className = ev.kill ? 'kill' : ev.head ? 'head' : '';
        void hm.offsetWidth;
        hm.classList.add('show');
        sfx.hit(ev.head);
        const pos = this.lastHitPos[ev.target] || { x: this.W / 2, y: this.H / 2 };
        this.dmgNumber(pos.x + 20, pos.y - 10, ev.amt, ev.head ? 'head' : ev.broke ? 'sh' : '');
        if (ev.broke) this.toast('Scudo distrutto', '', 'broke');
        if (ev.kill) {
          sfx.kill();
          buzz([30, 40, 30]);
          this.toast(`Eliminato ${this.app.training ? 'il bersaglio' : name(ev.target)}`, 'kill');
          if (ev.head) this.toast('Colpo alla testa', 'head');
        }
        break;
      }
      case 'kill': {
        this.addFeed(ev);
        if (ev.victim === this.myId) {
          this.killedBy = ev.killer;
          this.killedByCause = ev.cause;
          this.ads && this.toggleAds();
          buzz([200, 80, 200]);
        }
        break;
      }
      case 'respawn': {
        sfx.respawn();
        this.ammo = this.w.mag;
        this.reloadEnd = 0;
        this.el.classList.remove('reloading');
        $('center').textContent = '';
        this.renderAmmo();
        break;
      }
      case 'streak': {
        const st = STREAKS.find((s) => s.id === ev.s);
        if (ev.p === this.myId) this.banner(st.name.toUpperCase(), `Serie di ${st.kills} uccisioni · ${st.desc}`);
        else this.addFeedText(`${esc(name(ev.p))} ha ottenuto ${st.name}`);
        break;
      }
      case 'airstrike': {
        if (isEnemyOf(ev.p, ev.team)) { this.banner('BOMBARDAMENTO IN ARRIVO', `Lanciato da ${name(ev.p)} · 5 secondi`, true); sfx.alarm(); buzz([300, 200, 300, 200, 300]); }
        else this.banner('BOMBARDAMENTO ALLEATO', 'Impatto tra 5 secondi');
        setTimeout(() => { if (this.running) { sfx.explosion(); this.shake(); } }, ev.inMs);
        break;
      }
      case 'emp': {
        if (isEnemyOf(ev.p, ev.team)) { this.empUntil = Date.now() + ev.ms; sfx.emp(); this.banner('IMPULSO EMP', 'Mirino AI e abilità disattivati per 10 s', true); }
        else this.banner('EMP SUI NEMICI', 'Sistemi nemici disturbati');
        break;
      }
      case 'ability': {
        if (ev.p === this.myId) {
          sfx.ability();
          const L = LEGENDS[me?.legend];
          this.toast(ev.a === 'tac' ? L.tac.name : L.ult.name, 'kill');
          buzz(40);
        } else if (ev.a === 'ult' && R[ev.p]?.legend === 'medico' && this.app.mode.teams && R[ev.p]?.team === me?.team) {
          this.toast(`${name(ev.p)} ha curato la squadra`, 'ally');
        }
        break;
      }
      case 'left': this.addFeedText(`${esc(name(ev.p))} ha lasciato la partita`); break;
      default: break;
    }
  }

  onDamage(ev) {
    const R = this.roster;
    // la vignettatura rossa si somma ai colpi ravvicinati e poi sfuma (vedi loop)
    this.vigAmt = Math.min(1, Math.max(this.vigAmt || 0, 0.15) + 0.3 + clamp(ev.amt / 50, 0, 1) * 0.5);
    if (ev.broke) {
      const s = $('shieldFx');
      s.style.opacity = '1';
      setTimeout(() => { s.style.opacity = '0'; }, 160);
      sfx.shieldBreak();
    }
    if (ev.cause === 'airstrike') sfx.explosion();
    else if (this.meSt && this.meSt.sh > 0 && !ev.broke) sfx.shieldHit();
    else sfx.hurt();
    this.shake();
    buzz(ev.amt > 40 ? [120] : [50]);
    if (ev.from && ev.amt > 0) this.toast(`Colpito da ${R[ev.from]?.name || '?'}`, 'bad', 'hurt');
  }

  // ---------- effetti HUD ----------
  shake() {
    this.el.classList.remove('shake');
    void this.el.offsetWidth;
    this.el.classList.add('shake');
  }

  toast(text, cls = '', key = null) {
    const now = Date.now();
    if (key) { if (now - (this.lastToast[key] || 0) < 1200) return; this.lastToast[key] = now; }
    const t = document.createElement('div');
    t.className = 'toast ' + cls;
    t.textContent = text;
    $('toasts').appendChild(t);
    setTimeout(() => t.remove(), 1650);
    while ($('toasts').children.length > 4) $('toasts').firstChild.remove();
  }

  banner(title, sub, danger = false) {
    $('banner').innerHTML = `<div class="bn ${danger ? 'danger' : ''}">${esc(title)}${sub ? `<small>${esc(sub)}</small>` : ''}</div>`;
  }

  dmgNumber(x, y, amt, cls) {
    const d = document.createElement('div');
    d.className = 'dnum ' + cls;
    d.textContent = amt;
    d.style.left = `${x + (Math.random() * 30 - 15)}px`;
    d.style.top = `${y}px`;
    $('nums').appendChild(d);
    setTimeout(() => d.remove(), 820);
  }

  addFeed(ev) {
    const R = this.roster;
    const teams = this.app.mode.teams;
    const nm = (id) => {
      if (!id) return '<span>—</span>';
      const p = R[id];
      const cls = !teams ? (id === this.myId ? 'r' : '') : p?.team === 'red' ? 'r' : 'b';
      return `<span class="${cls}">${esc(this.app.training && id === 'dummy' ? 'Bersaglio' : p?.name || '?')}</span>`;
    };
    const wname = ev.cause === 'airstrike' ? 'Bombardamento' : WEAPONS[ev.weapon]?.name || '';
    const mine = ev.killer === this.myId || ev.victim === this.myId;
    this.pushFeed(`${nm(ev.killer)}<span class="w">${esc(wname)}</span>${ev.head ? '<span class="h">◎ </span>' : ''}${nm(ev.victim)}`, mine);
  }

  addFeedText(html) { this.pushFeed(`<span class="w" style="margin:0">${html}</span>`, false); }

  pushFeed(html, mine) {
    const li = document.createElement('li');
    li.innerHTML = html;
    if (mine) li.className = 'me';
    $('feed').appendChild(li);
    setTimeout(() => li.remove(), 7000);
    while ($('feed').children.length > 5) $('feed').firstChild.remove();
  }
}

function iou(a, b) {
  const x1 = Math.max(a.x, b.x), y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w), y2 = Math.min(a.y + a.h, b.y + b.h);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  return inter / (a.w * a.h + b.w * b.h - inter || 1);
}

function brackets(c, x, y, w, h, col) {
  const l = Math.min(26, w * 0.25, h * 0.2);
  c.strokeStyle = col;
  c.lineWidth = 3;
  c.shadowColor = 'rgba(0,0,0,.7)';
  c.shadowBlur = 4;
  c.beginPath();
  c.moveTo(x, y + l); c.lineTo(x, y); c.lineTo(x + l, y);
  c.moveTo(x + w - l, y); c.lineTo(x + w, y); c.lineTo(x + w, y + l);
  c.moveTo(x + w, y + h - l); c.lineTo(x + w, y + h); c.lineTo(x + w - l, y + h);
  c.moveTo(x + l, y + h); c.lineTo(x, y + h); c.lineTo(x, y + h - l);
  c.stroke();
  c.shadowBlur = 0;
}

