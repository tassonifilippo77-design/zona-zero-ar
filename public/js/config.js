// Dati di gioco: armi, ruoli (leggende), killstreak, modalità.
// Tutto ciò che serve per bilanciare il gioco sta qui.

export const BASE = {
  maxHp: 100,
  maxShield: 50,
  regenDelay: 5000,      // ms senza danni prima che la vita si rigeneri (stile CoD)
  regenPerSec: 20,
  respawnMs: 8000,
  countdownMs: 5000,
};

// spread = raggio di dispersione come frazione del lato corto dello schermo
export const WEAPONS = {
  ar: {
    id: 'ar', name: 'VX-9 Fulmine', kind: 'Fucile d\'assalto',
    dmg: 18, interval: 100, mag: 30, reload: 2000, auto: true,
    hipSpread: 0.055, adsSpread: 0.012, zoom: 1.6, headMult: 1.5, pellets: 1,
    stats: { danno: 55, cadenza: 75, precisione: 65, mobilita: 60 },
  },
  smg: {
    id: 'smg', name: 'Vespa K7', kind: 'Mitraglietta',
    dmg: 13, interval: 66, mag: 35, reload: 1600, auto: true,
    hipSpread: 0.04, adsSpread: 0.022, zoom: 1.3, headMult: 1.35, pellets: 1,
    stats: { danno: 40, cadenza: 95, precisione: 50, mobilita: 90 },
  },
  sniper: {
    id: 'sniper', name: 'Longinus', kind: 'Cecchino',
    dmg: 95, interval: 1200, mag: 5, reload: 3000, auto: false,
    hipSpread: 0.22, adsSpread: 0.003, zoom: 3.2, headMult: 2.0, pellets: 1, scope: true,
    stats: { danno: 100, cadenza: 10, precisione: 100, mobilita: 25 },
  },
  shotgun: {
    id: 'shotgun', name: 'Ariete 12', kind: 'Fucile a pompa',
    dmg: 12, interval: 850, mag: 6, reload: 2600, auto: false,
    hipSpread: 0.09, adsSpread: 0.065, zoom: 1.2, headMult: 1.25, pellets: 8,
    stats: { danno: 95, cadenza: 25, precisione: 30, mobilita: 70 },
  },
  pistol: {
    id: 'pistol', name: 'P-11 Spina', kind: 'Pistola',
    dmg: 24, interval: 300, mag: 12, reload: 1300, auto: false,
    hipSpread: 0.035, adsSpread: 0.01, zoom: 1.4, headMult: 1.75, pellets: 1,
    stats: { danno: 50, cadenza: 45, precisione: 80, mobilita: 100 },
  },
};

// Ruoli in stile "leggende": passiva, tattica (cooldown), ultimate (si carica facendo danni)
export const LEGENDS = {
  bastione: {
    id: 'bastione', name: 'Bastione', role: 'Difensore', color: '#4aa3ff',
    passive: 'Scudo massimo +25',
    tac: { name: 'Barriera', desc: 'Scudo pieno e −40% danni subiti per 6 s', cd: 30000 },
    ult: { name: 'Fortezza', desc: 'Invulnerabile per 5 s', cost: 400 },
  },
  medico: {
    id: 'medico', name: 'Medico', role: 'Supporto', color: '#3ee08f',
    passive: 'La vita si rigenera dopo 3 s',
    tac: { name: 'Siringa', desc: '+50 vita subito', cd: 20000 },
    ult: { name: 'Rianimazione', desc: 'Vita e scudo pieni a tutta la squadra', cost: 350 },
  },
  spettro: {
    id: 'spettro', name: 'Spettro', role: 'Assalto', color: '#ff5c8a',
    passive: 'Ricarica il 25% più veloce',
    tac: { name: 'Adrenalina', desc: '+20% danni e +30% cadenza per 8 s', cd: 30000 },
    ult: { name: 'Colpo fantasma', desc: 'I prossimi 6 colpi fanno danno doppio', cost: 350 },
  },
  radar: {
    id: 'radar', name: 'Radar', role: 'Ricognitore', color: '#ffc43d',
    passive: 'Vedi la vita dei nemici inquadrati',
    tac: { name: 'Marchio', desc: 'I nemici che colpisci subiscono +25% danni per 8 s', cd: 25000 },
    ult: { name: 'Drone UAV', desc: 'La squadra fa +15% danni e vede le vite per 15 s', cost: 400 },
  },
};

export const STREAKS = [
  { kills: 3, id: 'shield', name: 'Ricarica scudo', desc: 'Scudo ricaricato' },
  { kills: 5, id: 'airstrike', name: 'Bombardamento', desc: '60 danni a tutti i nemici dopo 5 s' },
  { kills: 7, id: 'emp', name: 'Impulso EMP', desc: 'Nemici senza mirino AI né abilità per 10 s' },
];

export const MODES = {
  tdm: { id: 'tdm', name: 'Deathmatch a squadre', short: 'TDM', teams: true, respawn: true, scoreLimit: 30 },
  ffa: { id: 'ffa', name: 'Tutti contro tutti', short: 'FFA', teams: false, respawn: true, scoreLimit: 15 },
  lms: { id: 'lms', name: 'Ultima squadra in piedi', short: 'LMS', teams: true, respawn: false, scoreLimit: 0 },
};

export const TEAMS = {
  red: { id: 'red', name: 'Rossi', color: '#ff3d3d' },
  blue: { id: 'blue', name: 'Blu', color: '#2f8cff' },
};

// Riconoscimento: soglie per abbinare il colore della maglia
export const ID = {
  minScore: 0.62,   // somiglianza minima (0..1) per dire "è lui"
  margin: 0.03,     // distacco minimo dal secondo candidato
  detectScore: 0.4, // confidenza minima del modello per "persona"
};
