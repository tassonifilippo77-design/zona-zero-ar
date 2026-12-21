// Avvio dell'app: menu, lobby, scansione maglia, instradamento tra le schermate.
import { WEAPONS, LEGENDS, MODES, TEAMS } from './config.js';
import { Net, LocalNet, makeCode } from './net.js';
import { HostGame } from './host.js';
import { Game } from './game.js';
import { loadDetector, Sampler, histogram, dominantColor } from './vision.js';
import { loadFace, describeFaces } from './face.js';
import { unlockAudio } from './audio.js';
import { legendIcon, weaponIcon } from './art.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('zz-' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('zz-' + k, JSON.stringify(v)); } catch { /* ignora */ } },
};

export const app = {
  net: null,
  host: null,
  myId: null,
  code: '',
  lobby: null,     // ultima istantanea della lobby
  sigs: {},        // firme colore di tutti
  faces: {},       // impronte del volto di tutti
  training: false,
  get me() { return this.lobby?.players.find((p) => p.id === this.myId) || null; },
  get isHost() { return !!this.host; },
  get mode() { return MODES[this.lobby?.settings.mode || 'tdm']; },
  roster() { const m = {}; for (const p of this.lobby?.players || []) m[p.id] = p; return m; },
  send(msg) { this.net?.send(msg); },
};

app.weaponCards = weaponCards;
const game = new Game(app);

// ---------- schermate ----------
function show(id) {
  for (const s of document.querySelectorAll('.screen')) s.classList.toggle('active', s.id === id);
  if (id === 'game') game.enter(); else game.leave();
}
function current() { return document.querySelector('.screen.active')?.id; }

function dialog(text, { ok = 'OK', cancel = null } = {}) {
  return new Promise((res) => {
    $('dlgText').textContent = text;
    $('dlgOk').textContent = ok;
    $('dlgNo').style.display = cancel ? '' : 'none';
    $('dlgNo').textContent = cancel || '';
    $('dialog').classList.add('show');
    const done = (v) => { $('dialog').classList.remove('show'); $('dlgOk').onclick = $('dlgNo').onclick = null; res(v); };
    $('dlgOk').onclick = () => done(true);
    $('dlgNo').onclick = () => done(false);
  });
}
app.dialog = dialog;

function homeMsg(t, err = false) { $('homeMsg').textContent = t; $('homeMsg').classList.toggle('err', err); }

// ---------- home ----------
$('nick').value = store.get('nick', '');
const joinParam = new URLSearchParams(location.search).get('join');
if (joinParam) $('joinCode').value = joinParam.toUpperCase().slice(0, 4);

function nick() {
  const n = $('nick').value.trim();
  if (!n) { $('nick').focus(); homeMsg('Scegli un nome prima di entrare.', true); return null; }
  store.set('nick', n);
  return n;
}

function wireNet(net) {
  app.net = net;
  net.onMessage = onMessage;
  net.onDisconnect = async () => {
    if (!app.net || app.isHost) return;
    resetSession();
    show('home');
    await dialog('Connessione con la partita persa. L\'host potrebbe essere uscito.');
  };
}

let busy = false;
$('btnCreate').onclick = async () => {
  const name = nick(); if (!name || busy) return;
  unlockAudio();
  if (typeof Peer === 'undefined') { homeMsg('Libreria di rete non caricata. Ricarica la pagina.', true); return; }
  busy = true; homeMsg('Creo la partita…');
  try {
    let code, net;
    for (let i = 0; i < 4; i++) {
      code = makeCode(); net = new Net();
      try { await net.host(code); break; } catch (e) {
        net.close(); net = null;
        if (e?.type !== 'unavailable-id') throw e;
      }
    }
    if (!net) throw new Error('nessun codice libero');
    app.code = code; app.training = false;
    wireNet(net);
    app.host = new HostGame(net, code);
    app.myId = net.myId;
    document.body.classList.add('is-host');
    app.send({ t: 'join', name });
    homeMsg('');
    show('lobby');
    loadAI();
  } catch (e) {
    console.error(e);
    homeMsg('Non riesco a collegarmi al server di gioco. Controlla la connessione internet.', true);
  } finally { busy = false; }
};

async function joinGame() {
  const name = nick(); if (!name || busy) return;
  const code = $('joinCode').value.trim().toUpperCase();
  if (code.length !== 4) { homeMsg('Il codice ha 4 caratteri.', true); $('joinCode').focus(); return; }
  unlockAudio();
  if (typeof Peer === 'undefined') { homeMsg('Libreria di rete non caricata. Ricarica la pagina.', true); return; }
  busy = true; homeMsg('Mi collego alla partita ' + code + '…');
  const net = new Net();
  try {
    wireNet(net);
    await net.join(code);
    app.code = code; app.training = false;
    app.myId = net.myId;
    document.body.classList.remove('is-host');
    app.send({ t: 'join', name });
    homeMsg('');
    show('lobby');
    loadAI();
  } catch (e) {
    console.error(e);
    net.close(); app.net = null;
    homeMsg(e?.type === 'peer-unavailable' ? 'Partita ' + code + ' non trovata. Controlla il codice.' : 'Collegamento non riuscito. Riprova.', true);
  } finally { busy = false; }
}
$('btnJoin').onclick = joinGame;
$('joinCode').addEventListener('keydown', (e) => { if (e.key === 'Enter') joinGame(); });
$('joinCode').addEventListener('input', (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });

$('btnTraining').onclick = () => {
  const name = nick() || 'Recluta';
  unlockAudio();
  const net = new LocalNet();
  wireNet(net);
  app.training = true; app.code = 'SOLO';
  app.host = new HostGame(net, 'SOLO');
  app.myId = net.myId;
  const h = app.host;
  Object.assign(h.settings, { mode: 'ffa', scoreLimit: 999, timeMin: 30, respawnSec: 3 });
  h.players.set('dummy', h.newPlayer('dummy', 'Bersaglio'));
  document.body.classList.add('is-host');
  app.send({ t: 'join', name });
  app.send({ t: 'profile', weapon: store.get('weapon', 'ar'), legend: store.get('legend', 'spettro'), ready: true });
  setTimeout(() => app.send({ t: 'start' }), 50);
  loadAI();
};

function resetSession() {
  app.host?.destroy();
  app.net?.close();
  Object.assign(app, { net: null, host: null, myId: null, lobby: null, sigs: {}, faces: {}, training: false, code: '' });
  document.body.classList.remove('is-host');
}
app.quit = () => { resetSession(); show('home'); };

// ---------- messaggi dall'host ----------
function onMessage(msg) {
  switch (msg.t) {
    case 'welcome': app.myId = msg.id; applySavedProfile(); break;
    case 'lobby': app.lobby = msg; route(); renderLobby(); break;
    case 'sigs': app.sigs = msg.sigs || {}; app.faces = msg.faces || {}; break;
    case 'start': game.onStart(msg.inMs); break;
    case 'state': game.onState(msg); break;
    case 'ev': game.onEvent(msg); break;
    case 'end': renderEnd(msg); break;
    default: break;
  }
}

let savedApplied = false;
function applySavedProfile() {
  if (savedApplied || app.training) return;
  savedApplied = true;
  const sig = store.get('sig', null);
  app.send({ t: 'profile', weapon: store.get('weapon', 'ar'), legend: store.get('legend', 'bastione'), ...(sig ? { sig: sig.h, color: sig.c, face: sig.f } : {}) });
}

function route() {
  const ph = app.lobby?.phase;
  if (ph === 'countdown' || ph === 'playing') { if (current() !== 'game') show('game'); }
  else if (ph === 'ended') { if (app.training) app.quit(); else if (current() !== 'end') show('end'); }
  else if (ph === 'lobby') { if (current() !== 'lobby') show('lobby'); }
}

// ---------- lobby ----------
function stepper(key, val, unit) {
  return `<div class="stepper"><button data-step="${key}" data-d="-1" aria-label="Meno">−</button><b>${esc(val)}${unit}</b><button data-step="${key}" data-d="1" aria-label="Più">+</button></div>`;
}

function renderLobby() {
  const L = app.lobby; if (!L) return;
  const me = app.me;
  const mode = MODES[L.settings.mode];
  const host = app.isHost;
  $('lobbyCode').textContent = L.code;

  // impostazioni
  const s = L.settings;
  $('settings').innerHTML = `
    <div class="seg" id="modeSeg">${Object.values(MODES).map((m) => `<button class="btn small ${m.id === s.mode ? 'sel' : ''}" data-mode="${m.id}" ${host ? '' : 'disabled'}>${m.name}</button>`).join('')}</div>
    <div class="set-grid" style="margin-top:12px">
      ${mode.scoreLimit ? `<div class="set-row">Obiettivo uccisioni${host ? stepper('scoreLimit', s.scoreLimit, '') : `<b>${s.scoreLimit}</b>`}</div>` : ''}
      <div class="set-row">Durata${host ? stepper('timeMin', s.timeMin, ' min') : `<b>${s.timeMin} min</b>`}</div>
      ${mode.respawn ? `<div class="set-row">Rinascita dopo${host ? stepper('respawnSec', s.respawnSec, ' s') : `<b>${s.respawnSec} s</b>`}</div>` : ''}
    </div>`;

  // giocatori
  const row = (p) => `<div class="prow">
      <span class="sw ${p.color ? 'has' : ''}" style="${p.color ? `background:${esc(p.color)}` : ''}" title="Colore maglia"></span>
      <span class="nm">${esc(p.name)}${p.id === app.myId ? '<small>tu</small>' : ''}${p.id === L.hostId ? '<small>host</small>' : ''}</span>
      <span class="meta">${legendIcon(p.legend, LEGENDS[p.legend]?.color)}<span>${esc(WEAPONS[p.weapon]?.name)}</span>
        ${p.scanned ? `<span class="pill">${p.hasFace ? 'Viso ✓' : 'Solo maglia'}</span>` : ''}${!p.scanned ? '<span class="pill no">Niente scansione</span>' : p.ready ? '<span class="pill ok">Pronto</span>' : '<span class="pill">In attesa</span>'}</span>
    </div>`;
  if (mode.teams) {
    $('roster').innerHTML = ['red', 'blue'].map((t) => {
      const list = L.players.filter((p) => p.team === t);
      return `<div class="team-col"><h4 style="color:${TEAMS[t].color}">${TEAMS[t].name} · ${list.length}</h4>${list.map(row).join('') || '<p class="msg">Nessuno</p>'}</div>`;
    }).join('');
  } else {
    $('roster').innerHTML = L.players.map(row).join('');
  }

  // equipaggiamento
  if (me) {
    $('teamPick').innerHTML = mode.teams ? ['red', 'blue'].map((t) => `<button class="btn t-${t} ${me.team === t ? 'sel' : ''}" data-team="${t}">Squadra ${TEAMS[t].name}</button>`).join('') : '';
    $('teamPick').style.display = mode.teams ? '' : 'none';
    $('legendPick').innerHTML = Object.values(LEGENDS).map((l) => `
      <button class="pick ${me.legend === l.id ? 'sel' : ''}" data-legend="${l.id}">
        <span class="ph">${legendIcon(l.id, l.color)}${l.name}</span><span class="role">${l.role} · ${l.passive}</span>
        <p><b>${l.tac.name}:</b> ${l.tac.desc}</p><p><b>${l.ult.name}:</b> ${l.ult.desc}</p>
      </button>`).join('');
    $('weaponPick').innerHTML = weaponCards(me.weapon);
    $('btnReady').textContent = me.ready ? 'Pronto ✓' : 'Pronto';
    $('btnReady').classList.toggle('on', me.ready);
    $('btnScan').textContent = me.scanned ? 'Rifai scansione' : 'Scansiona viso e maglia';
  }

  // avvio (host)
  const connected = L.players.filter((p) => p.connected);
  const notReady = connected.filter((p) => !p.ready || !p.scanned).length;
  $('btnStart').disabled = !host || notReady > 0;
  $('btnStart').textContent = notReady ? `Mancano ${notReady}` : 'Avvia partita';
}

export function weaponCards(sel) {
  const lab = { danno: 'Danno', cadenza: 'Cadenza', precisione: 'Precisione', mobilita: 'Agilità' };
  return Object.values(WEAPONS).map((w) => `
    <button class="pick ${sel === w.id ? 'sel' : ''}" data-weapon="${w.id}">
      ${weaponIcon(w.id)}
      <span class="ph">${w.name}</span><span class="role">${w.kind}</span>
      ${Object.entries(w.stats).map(([k, v]) => `<span class="stat">${lab[k]}<i style="--v:${v}%"></i></span>`).join('')}
    </button>`).join('');
}

$('lobby').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  unlockAudio();
  if (b.dataset.mode) app.send({ t: 'settings', settings: { mode: b.dataset.mode } });
  if (b.dataset.step) {
    const k = b.dataset.step, d = Number(b.dataset.d);
    const step = { scoreLimit: 5, timeMin: 1, respawnSec: 1 }[k];
    const cur = app.lobby.settings[k];
    app.send({ t: 'settings', settings: { [k]: k === 'scoreLimit' && cur + d * step < 5 ? cur + d : cur + d * step } });
  }
  if (b.dataset.team) app.send({ t: 'profile', team: b.dataset.team });
  if (b.dataset.legend) { store.set('legend', b.dataset.legend); app.send({ t: 'profile', legend: b.dataset.legend }); }
  if (b.dataset.weapon) { store.set('weapon', b.dataset.weapon); app.send({ t: 'profile', weapon: b.dataset.weapon }); }
});

$('btnReady').onclick = async () => {
  const me = app.me; if (!me) return;
  if (!me.scanned && !me.ready) {
    const go = await dialog('Prima fai la scansione di viso e maglia: serve agli altri telefoni per riconoscerti quando ti colpiscono.', { ok: 'Scansiona ora', cancel: 'Dopo' });
    if (go) openScan();
    return;
  }
  goFullscreen();
  app.send({ t: 'profile', ready: !me.ready });
};
$('btnStart').onclick = () => { goFullscreen(); app.send({ t: 'start' }); };
$('btnShuffle').onclick = () => app.send({ t: 'shuffle' });
$('btnLeave').onclick = async () => {
  if (await dialog(app.isHost ? 'Se esci tu, la partita si chiude per tutti.' : 'Vuoi uscire dalla lobby?', { ok: 'Esci', cancel: 'Resta' })) app.quit();
};
$('btnShare').onclick = async () => {
  const url = `${location.origin}${location.pathname}?join=${app.code}${new URLSearchParams(location.search).get('peer') ? '&peer=' + new URLSearchParams(location.search).get('peer') : ''}`;
  try {
    if (navigator.share) await navigator.share({ title: 'Zona Zero', text: `Entra nella mia partita: codice ${app.code}`, url });
    else { await navigator.clipboard.writeText(url); $('btnShare').textContent = 'Copiato!'; setTimeout(() => { $('btnShare').textContent = 'Copia invito'; }, 1500); }
  } catch { /* annullato */ }
};

function goFullscreen() {
  const el = document.documentElement;
  if (!document.fullscreenElement && el.requestFullscreen) {
    el.requestFullscreen({ navigationUI: 'hide' }).then(() => screen.orientation?.lock?.('landscape').catch(() => {})).catch(() => {});
  }
}
app.goFullscreen = goFullscreen;

// ---------- AI ----------
function loadAI() {
  const el = $('aiStatus');
  el.className = 'ai-status'; el.textContent = 'AI: caricamento modello…';
  Promise.all([loadDetector(), loadFace().catch((e) => { console.warn('volti non disponibili', e); })])
    .then(([, f]) => { el.textContent = f ? 'AI pronta: persone e volti' : 'AI pronta: persone (volti non disponibili)'; el.classList.add('ok'); })
    .catch((e) => { console.error(e); el.textContent = 'AI non disponibile su questo dispositivo'; el.classList.add('err'); });
}

// ---------- scansione giocatore (viso + maglia) ----------
let scanStream = null, scanFacing = 'user', scanResult = null;
const sampler = new Sampler(200);

async function startScanCam() {
  scanStream?.getTracks().forEach((t) => t.stop());
  try {
    scanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: scanFacing, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    $('scanCam').srcObject = scanStream;
    $('scanCam').classList.toggle('mirror', scanFacing === 'user');
    await $('scanCam').play().catch(() => {});
  } catch (e) {
    console.error(e);
    $('scanMsg').textContent = 'Non riesco ad aprire la fotocamera. Dai il permesso dalle impostazioni del browser.';
  }
}

export function openScan() {
  scanResult = null;
  $('scanSwatch').style.background = '';
  $('scanGo').textContent = 'Scansiona';
  $('scanMsg').textContent = 'Fatti un selfie a un braccio di distanza: viso nell\'ovale e maglia sotto. Gli altri ti riconosceranno da viso e maglia.';
  $('scan').classList.add('show');
  game.pauseCamera?.(true);
  startScanCam();
}
app.openScan = openScan;

function closeScan() {
  scanStream?.getTracks().forEach((t) => t.stop());
  scanStream = null;
  $('scan').classList.remove('show');
  game.pauseCamera?.(false);
}

$('scanFlip').onclick = () => { scanFacing = scanFacing === 'user' ? 'environment' : 'user'; startScanCam(); };
$('scanClose').onclick = closeScan;
$('scanGo').onclick = async () => {
  if (scanResult) { // salva
    store.set('sig', scanResult);
    app.send({ t: 'profile', sig: scanResult.h, color: scanResult.c, face: scanResult.f });
    closeScan();
    return;
  }
  const v = $('scanCam');
  if (!v.videoWidth) return;
  $('scanGo').disabled = true;
  $('scanMsg').textContent = 'Scansione… resta fermo e guarda il telefono';
  let faceApiOk = true;
  try { await loadFace(); } catch (e) { console.error(e); faceApiOk = false; }
  const descs = [];
  const acc = new Float32Array(27);
  let shirtN = 0, color = null;
  for (let i = 0; i < 10; i++) {
    const f = sampler.grab(v);
    if (f) {
      const W = f.img.width, H = f.img.height, k = f.scale;
      let x = W * 0.34, y = H * 0.58, w = W * 0.32, h = H * 0.32; // zona maglia se il viso non si vede
      if (faceApiOk) {
        const faces = await describeFaces(v, 416);
        // il viso più grande è quello di chi si sta scansionando
        const fc = faces.sort((a, b) => b.w * b.h - a.w * a.h)[0];
        if (fc) {
          descs.push(fc.desc);
          // la maglia sta sotto il viso
          x = (fc.x - fc.w * 0.3) * k; w = fc.w * 1.6 * k;
          y = (fc.y + fc.h * 1.45) * k; h = Math.min(fc.h * 1.3 * k, H - y);
        }
      }
      if (h > H * 0.08 && w > 4) {
        const hst = histogram(f.img, x, y, w, h);
        for (let j = 0; j < 27; j++) acc[j] += hst[j];
        shirtN++;
        if (!color) color = dominantColor(f.img, x, y, w, h);
      }
    }
    await new Promise((r) => setTimeout(r, 120));
  }
  $('scanGo').disabled = false;
  let face = null;
  if (descs.length >= 3) {
    face = new Array(128).fill(0);
    for (const d of descs) for (let j = 0; j < 128; j++) face[j] += d[j] / descs.length;
    face = face.map((x) => Math.round(x * 10000) / 10000);
  }
  if (!face && !shirtN) {
    $('scanMsg').textContent = 'Non vedo né il viso né la maglia. Riprova con più luce, tenendo il telefono a un braccio di distanza.';
    return;
  }
  scanResult = { h: shirtN ? Array.from(acc, (x) => Math.round((x / shirtN) * 1000) / 1000) : null, c: color, f: face };
  $('scanSwatch').style.background = color || '';
  $('scanGo').textContent = 'Salva';
  $('scanMsg').textContent = (face ? 'Viso ✓ ' : 'Viso non trovato ✗ ') + (shirtN ? 'Maglia ✓' : 'Maglia non trovata ✗') +
    (face && shirtN ? ' — tutto a posto, salva.' : ' — puoi salvare così o riprovare: più ne vede, meglio ti riconosce.');
};
$('btnScan').onclick = openScan;

// ---------- fine partita ----------
function renderEnd(r) {
  const R = app.roster();
  const me = R[app.myId];
  let title = 'PAREGGIO', sub = '';
  if (r.mode === 'ffa') {
    const w = r.board.find((b) => b.id === r.winner);
    title = r.winner === app.myId ? 'VITTORIA' : 'SCONFITTA';
    sub = w ? `Vince ${w.name} con ${w.kills} uccisioni` : '';
  } else if (r.winner) {
    title = me && me.team === r.winner ? 'VITTORIA' : 'SCONFITTA';
    sub = `Vincono i ${TEAMS[r.winner].name}` + (r.mode === 'tdm' ? ` · ${r.scores.red} – ${r.scores.blue}` : '');
  }
  $('endTitle').textContent = title;
  $('endTitle').style.color = title === 'VITTORIA' ? 'var(--acc)' : title === 'SCONFITTA' ? '#ff6a6a' : '#fff';
  $('endSub').textContent = sub;
  $('board').innerHTML = `<tr><th>Giocatore</th><th class="n">U</th><th class="n">M</th><th class="n">Danni</th></tr>` +
    r.board.map((b) => `<tr class="${b.id === app.myId ? 'me' : ''}"><td><span class="dot" style="background:${r.mode === 'ffa' ? '#aaa' : TEAMS[b.team].color}"></span>${esc(b.name)}</td><td class="n">${b.kills}</td><td class="n">${b.deaths}</td><td class="n">${b.damage}</td></tr>`).join('');
}
$('btnAgain').onclick = () => app.send({ t: 'toLobby' });
$('btnEndLeave').onclick = () => app.quit();

// sblocca l'audio al primo tocco (richiesto dai browser)
addEventListener('pointerdown', unlockAudio, { once: true });

// avviso se la pagina non è in HTTPS (la fotocamera non funzionerebbe)
if (!window.isSecureContext) homeMsg('Attenzione: apri il gioco da un indirizzo https, altrimenti la fotocamera non funziona.', true);

// PWA: installabile sulla home
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});

// strumenti di debug (solo con ?debug nell'indirizzo)
if (new URLSearchParams(location.search).has('debug')) window.zz = { app, game };
