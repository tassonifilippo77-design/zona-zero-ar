// Logica "server" che gira sul telefono host. È l'unica fonte di verità:
// i client segnalano i colpi, l'host calcola danni, uccisioni, punteggi.
import { BASE, WEAPONS, LEGENDS, STREAKS, MODES } from './config.js';

const TICK = 200;

export class HostGame {
  constructor(net, code) {
    this.net = net;
    this.code = code;
    this.hostId = net.myId;
    this.phase = 'lobby'; // lobby | countdown | playing | ended
    this.settings = { mode: 'tdm', scoreLimit: MODES.tdm.scoreLimit, timeMin: 10, respawnSec: 8 };
    this.players = new Map();
    this.sigs = {};
    this.faces = {};
    this.scores = { red: 0, blue: 0 };
    this.teamUav = { red: 0, blue: 0 };
    this.endsAt = 0;
    this.startsAt = 0;
    this.timers = [];
    this.lastResult = null;
    net.onHostMessage = (from, msg) => this.handle(from, msg);
    net.onPeerLeave = (id) => this.leave(id);
    this.interval = setInterval(() => this.tick(), TICK);
  }

  destroy() {
    clearInterval(this.interval);
    this.timers.forEach(clearTimeout);
  }

  get mode() { return MODES[this.settings.mode]; }

  isEnemy(a, b) {
    if (a.id === b.id) return false;
    return this.mode.teams ? a.team !== b.team : true;
  }

  // ---------- lobby ----------
  newPlayer(id, name) {
    const counts = { red: 0, blue: 0 };
    for (const p of this.players.values()) counts[p.team]++;
    const legendIds = Object.keys(LEGENDS);
    return {
      id, name: String(name || 'Giocatore').slice(0, 14),
      team: counts.red <= counts.blue ? 'red' : 'blue',
      legend: legendIds[this.players.size % legendIds.length],
      weapon: 'ar', ready: false, scanned: false, color: null, connected: true,
      hp: BASE.maxHp, shield: BASE.maxShield, alive: true, respawnAt: 0,
      kills: 0, deaths: 0, damage: 0, streak: 0, ult: 0, tacReadyAt: 0,
      buffs: {}, lastHitAt: 0, lastShotAt: 0, empUntil: 0,
    };
  }

  maxShield(p) { return BASE.maxShield + (p.legend === 'bastione' ? 25 : 0); }

  lobbySnapshot() {
    return {
      t: 'lobby', code: this.code, hostId: this.hostId, phase: this.phase, settings: this.settings,
      players: [...this.players.values()].map((p) => ({
        id: p.id, name: p.name, team: p.team, legend: p.legend, weapon: p.weapon,
        ready: p.ready, scanned: p.scanned, hasFace: !!p.hasFace, color: p.color, connected: p.connected,
      })),
      result: this.lastResult,
    };
  }

  pushLobby() { this.net.broadcast(this.lobbySnapshot()); }

  pushSigs() { this.net.broadcast({ t: 'sigs', sigs: this.sigs, faces: this.faces }); }

  handle(from, msg) {
    if (!msg || typeof msg !== 'object') return;
    const p = this.players.get(from);
    const isHost = from === this.hostId;
    switch (msg.t) {
      case 'join': {
        if (!p) {
          const np = this.newPlayer(from, msg.name);
          if (this.phase !== 'lobby') {
            np.alive = this.mode.respawn;
            np.respawnAt = this.mode.respawn ? Date.now() + 3000 : 0;
            np.alive = false;
          }
          this.players.set(from, np);
        } else {
          p.connected = true;
        }
        this.net.sendTo(from, { t: 'welcome', id: from });
        this.pushLobby();
        this.pushSigs();
        if (this.phase === 'playing') this.net.sendTo(from, { t: 'start', inMs: 0 });
        break;
      }
      case 'profile': {
        if (!p) return;
        const inLobby = this.phase === 'lobby' || this.phase === 'ended';
        if (inLobby && msg.team && this.mode.teams && (msg.team === 'red' || msg.team === 'blue')) p.team = msg.team;
        if (inLobby && msg.legend && LEGENDS[msg.legend]) p.legend = msg.legend;
        if (msg.weapon && WEAPONS[msg.weapon] && (inLobby || !p.alive)) p.weapon = msg.weapon;
        if (typeof msg.ready === 'boolean') p.ready = msg.ready;
        if (typeof msg.name === 'string' && msg.name.trim()) p.name = msg.name.trim().slice(0, 14);
        const hasSig = Array.isArray(msg.sig) && msg.sig.length === 27;
        const hasFace = Array.isArray(msg.face) && msg.face.length === 128;
        if (hasSig || hasFace) {
          if (hasSig) this.sigs[from] = msg.sig.map(Number); else delete this.sigs[from];
          if (hasFace) this.faces[from] = msg.face.map(Number); else delete this.faces[from];
          p.scanned = true;
          p.hasFace = hasFace;
          p.color = typeof msg.color === 'string' ? msg.color.slice(0, 7) : null;
          this.pushSigs();
        }
        this.pushLobby();
        break;
      }
      case 'settings': {
        if (!isHost || this.phase === 'playing' || this.phase === 'countdown') return;
        const s = msg.settings || {};
        if (MODES[s.mode]) {
          if (s.mode !== this.settings.mode) this.settings.scoreLimit = MODES[s.mode].scoreLimit;
          this.settings.mode = s.mode;
        }
        if (Number.isFinite(s.scoreLimit)) this.settings.scoreLimit = Math.max(1, Math.min(200, s.scoreLimit));
        if (Number.isFinite(s.timeMin)) this.settings.timeMin = Math.max(1, Math.min(60, s.timeMin));
        if (Number.isFinite(s.respawnSec)) this.settings.respawnSec = Math.max(2, Math.min(30, s.respawnSec));
        this.pushLobby();
        break;
      }
      case 'shuffle': {
        if (!isHost || this.phase === 'playing') return;
        const list = [...this.players.values()].sort(() => Math.random() - 0.5);
        list.forEach((pl, i) => { pl.team = i % 2 ? 'blue' : 'red'; });
        this.pushLobby();
        break;
      }
      case 'start': if (isHost) this.start(); break;
      case 'toLobby': if (isHost) this.toLobby(); break;
      case 'hit': this.onHit(p, msg); break;
      case 'tac': this.onTac(p); break;
      case 'ult': this.onUlt(p); break;
      default: break;
    }
  }

  leave(id) {
    const p = this.players.get(id);
    if (!p) return;
    if (this.phase === 'lobby' || this.phase === 'ended') {
      this.players.delete(id);
      delete this.sigs[id];
      delete this.faces[id];
    } else {
      p.connected = false;
      p.alive = false;
      p.respawnAt = 0;
      this.feed({ k: 'left', p: id });
      this.checkLastStanding();
    }
    this.pushLobby();
  }

  // ---------- partita ----------
  start() {
    if (this.phase === 'playing' || this.phase === 'countdown') return;
    this.timers.forEach(clearTimeout);
    this.timers = [];
    this.scores = { red: 0, blue: 0 };
    this.teamUav = { red: 0, blue: 0 };
    this.lastResult = null;
    for (const p of this.players.values()) {
      Object.assign(p, {
        hp: BASE.maxHp, shield: this.maxShield(p), alive: p.connected, respawnAt: 0,
        kills: 0, deaths: 0, damage: 0, streak: 0, ult: 0, tacReadyAt: 0,
        buffs: {}, lastHitAt: 0, lastShotAt: 0, empUntil: 0,
      });
    }
    if (!this.mode.teams) for (const p of this.players.values()) p.team = 'red';
    this.phase = 'countdown';
    this.startsAt = Date.now() + BASE.countdownMs;
    this.pushLobby();
    this.net.broadcast({ t: 'start', inMs: BASE.countdownMs });
    this.timers.push(setTimeout(() => {
      this.phase = 'playing';
      this.endsAt = Date.now() + this.settings.timeMin * 60000;
      this.pushLobby();
    }, BASE.countdownMs));
  }

  toLobby() {
    this.phase = 'lobby';
    for (const [id, p] of this.players) {
      if (!p.connected) { this.players.delete(id); delete this.sigs[id]; delete this.faces[id]; } else p.ready = false;
    }
    this.pushLobby();
  }

  feed(ev) { this.net.broadcast({ t: 'ev', ...ev }); }

  onHit(shooter, msg) {
    if (this.phase !== 'playing' || !shooter || !shooter.alive) return;
    const target = this.players.get(msg.target);
    const w = WEAPONS[msg.weapon];
    if (!target || !target.alive || !w || !this.isEnemy(shooter, target)) return;
    const now = Date.now();
    const adren = shooter.buffs.adren > now;
    const minGap = w.interval * (adren ? 0.77 : 1) * 0.6;
    if (now - shooter.lastShotAt < minGap) return; // anti-spam
    shooter.lastShotAt = now;
    const pellets = Math.max(1, Math.min(w.pellets, msg.pellets | 0 || 1));
    let dmg = w.dmg * pellets * (msg.head ? w.headMult : 1);
    if (adren) dmg *= 1.2;
    if ((shooter.buffs.phantom | 0) > 0) { dmg *= 2; shooter.buffs.phantom--; }
    if (this.teamUav[shooter.team] > now || shooter.buffs.uav > now) dmg *= 1.15;
    if (shooter.buffs.marker > now) target.buffs.marked = now + 8000;
    if (target.buffs.marked > now) dmg *= 1.25;
    this.damage(target, Math.round(dmg), shooter, { head: !!msg.head, weapon: w.id });
  }

  damage(target, amount, src, { head = false, weapon = '', cause = '' } = {}) {
    const now = Date.now();
    if (!target.alive) return;
    if (target.buffs.invuln > now) amount = 0;
    if (target.buffs.barrier > now) amount = Math.round(amount * 0.6);
    let left = amount;
    let broke = false;
    if (target.shield > 0 && left > 0) {
      const s = Math.min(target.shield, left);
      target.shield -= s;
      left -= s;
      broke = target.shield <= 0;
    }
    target.hp -= left;
    target.lastHitAt = now;
    const dealt = amount;
    const kill = target.hp <= 0;
    if (src) {
      src.damage += dealt;
      src.ult = Math.min(LEGENDS[src.legend].ult.cost, src.ult + dealt);
    }
    this.net.sendTo(target.id, { t: 'ev', k: 'dmg', from: src?.id || null, amt: dealt, head, broke, cause });
    if (src) this.net.sendTo(src.id, { t: 'ev', k: 'hitc', target: target.id, amt: dealt, head, broke, kill });
    if (kill) this.kill(target, src, weapon, head, cause);
  }

  kill(victim, killer, weapon, head, cause) {
    const now = Date.now();
    victim.hp = 0;
    victim.shield = 0;
    victim.alive = false;
    victim.deaths++;
    victim.streak = 0;
    victim.respawnAt = this.mode.respawn ? now + this.settings.respawnSec * 1000 : 0;
    if (killer) {
      killer.kills++;
      killer.streak++;
      if (this.mode.teams) this.scores[killer.team]++;
      const st = STREAKS.find((s) => s.kills === killer.streak);
      if (st) this.streak(killer, st);
    }
    this.feed({ k: 'kill', killer: killer?.id || null, victim: victim.id, weapon, head, cause });
    this.checkWin();
    this.checkLastStanding();
  }

  streak(p, st) {
    const now = Date.now();
    this.feed({ k: 'streak', p: p.id, s: st.id });
    if (st.id === 'shield') p.shield = this.maxShield(p);
    if (st.id === 'airstrike') {
      this.feed({ k: 'airstrike', p: p.id, team: p.team, inMs: 5000 });
      this.timers.push(setTimeout(() => {
        if (this.phase !== 'playing') return;
        for (const t of this.players.values()) {
          if (t.alive && this.isEnemy(p, t)) this.damage(t, 60, p, { weapon: 'airstrike', cause: 'airstrike' });
        }
      }, 5000));
    }
    if (st.id === 'emp') {
      for (const t of this.players.values()) if (this.isEnemy(p, t)) t.empUntil = now + 10000;
      this.feed({ k: 'emp', p: p.id, team: p.team, ms: 10000 });
    }
  }

  onTac(p) {
    const now = Date.now();
    if (this.phase !== 'playing' || !p || !p.alive || now < p.tacReadyAt || p.empUntil > now) return;
    const L = LEGENDS[p.legend];
    if (p.legend === 'bastione') { p.shield = this.maxShield(p); p.buffs.barrier = now + 6000; }
    if (p.legend === 'medico') p.hp = Math.min(BASE.maxHp, p.hp + 50);
    if (p.legend === 'spettro') p.buffs.adren = now + 8000;
    if (p.legend === 'radar') p.buffs.marker = now + 8000;
    p.tacReadyAt = now + L.tac.cd;
    this.feed({ k: 'ability', p: p.id, a: 'tac' });
  }

  onUlt(p) {
    const now = Date.now();
    if (this.phase !== 'playing' || !p || !p.alive || p.empUntil > now) return;
    const L = LEGENDS[p.legend];
    if (p.ult < L.ult.cost) return;
    if (p.legend === 'bastione') p.buffs.invuln = now + 5000;
    if (p.legend === 'medico') {
      for (const t of this.players.values()) {
        if (t.alive && (t.id === p.id || (this.mode.teams && t.team === p.team))) {
          t.hp = BASE.maxHp; t.shield = this.maxShield(t);
        }
      }
    }
    if (p.legend === 'spettro') p.buffs.phantom = 6;
    if (p.legend === 'radar') {
      if (this.mode.teams) this.teamUav[p.team] = now + 15000; else p.buffs.uav = now + 15000;
    }
    p.ult = 0;
    this.feed({ k: 'ability', p: p.id, a: 'ult' });
  }

  checkWin() {
    if (this.phase !== 'playing') return;
    const lim = this.settings.scoreLimit;
    if (this.settings.mode === 'tdm') {
      if (this.scores.red >= lim) this.end('red');
      else if (this.scores.blue >= lim) this.end('blue');
    } else if (this.settings.mode === 'ffa') {
      const top = [...this.players.values()].find((p) => p.kills >= lim);
      if (top) this.end(top.id);
    }
  }

  checkLastStanding() {
    if (this.phase !== 'playing' || this.settings.mode !== 'lms') return;
    const aliveTeams = new Set([...this.players.values()].filter((p) => p.alive).map((p) => p.team));
    const allTeams = new Set([...this.players.values()].filter((p) => p.connected).map((p) => p.team));
    if (allTeams.size < 2) { if (aliveTeams.size === 0) this.end(null); return; }
    if (aliveTeams.size <= 1) this.end([...aliveTeams][0] || null);
  }

  endByTime() {
    if (this.settings.mode === 'ffa') {
      const best = [...this.players.values()].sort((a, b) => b.kills - a.kills)[0];
      this.end(best ? best.id : null);
    } else if (this.settings.mode === 'lms') {
      const hp = { red: 0, blue: 0 };
      for (const p of this.players.values()) if (p.alive) hp[p.team] += p.hp + p.shield;
      this.end(hp.red === hp.blue ? null : hp.red > hp.blue ? 'red' : 'blue');
    } else {
      const { red, blue } = this.scores;
      this.end(red === blue ? null : red > blue ? 'red' : 'blue');
    }
  }

  end(winner) {
    if (this.phase === 'ended') return;
    this.phase = 'ended';
    this.timers.forEach(clearTimeout);
    this.timers = [];
    const board = [...this.players.values()].map((p) => ({
      id: p.id, name: p.name, team: p.team, kills: p.kills, deaths: p.deaths, damage: p.damage, legend: p.legend,
    })).sort((a, b) => b.kills - a.kills || b.damage - a.damage);
    this.lastResult = { winner, mode: this.settings.mode, scores: { ...this.scores }, board };
    for (const p of this.players.values()) p.ready = false;
    this.net.broadcast({ t: 'end', ...this.lastResult });
    this.pushLobby();
  }

  tick() {
    if (this.phase !== 'playing' && this.phase !== 'countdown') return;
    const now = Date.now();
    if (this.phase === 'playing') {
      for (const p of this.players.values()) {
        if (p.alive) {
          const delay = p.legend === 'medico' ? 3000 : BASE.regenDelay;
          if (now - p.lastHitAt > delay && p.hp < BASE.maxHp) {
            p.hp = Math.min(BASE.maxHp, p.hp + (BASE.regenPerSec * TICK) / 1000);
          }
        } else if (p.connected && p.respawnAt && now >= p.respawnAt) {
          Object.assign(p, { alive: true, hp: BASE.maxHp, shield: this.maxShield(p), respawnAt: 0, buffs: {}, lastHitAt: 0 });
          this.net.sendTo(p.id, { t: 'ev', k: 'respawn' });
        }
      }
      if (now >= this.endsAt) { this.endByTime(); return; }
    }
    const rem = (t) => Math.max(0, t - now);
    this.net.broadcast({
      t: 'state', phase: this.phase,
      timeLeft: this.phase === 'playing' ? rem(this.endsAt) : this.settings.timeMin * 60000,
      startIn: this.phase === 'countdown' ? rem(this.startsAt) : 0,
      scores: this.scores,
      uav: { red: rem(this.teamUav.red), blue: rem(this.teamUav.blue) },
      players: [...this.players.values()].map((p) => ({
        id: p.id, hp: Math.ceil(p.hp), sh: Math.ceil(p.shield), msh: this.maxShield(p), alive: p.alive,
        rIn: p.alive ? 0 : rem(p.respawnAt), k: p.kills, d: p.deaths, dmg: p.damage, st: p.streak,
        ult: p.ult, tac: rem(p.tacReadyAt), emp: rem(p.empUntil), w: p.weapon,
        bf: {
          barrier: rem(p.buffs.barrier || 0), invuln: rem(p.buffs.invuln || 0), adren: rem(p.buffs.adren || 0),
          marker: rem(p.buffs.marker || 0), marked: rem(p.buffs.marked || 0), uav: rem(p.buffs.uav || 0),
          phantom: p.buffs.phantom | 0,
        },
      })),
    });
  }
}
