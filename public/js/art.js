// Grafica vettoriale delle armi in prima persona e icone dei ruoli.
// Ogni arma è disegnata orizzontale (canna a sinistra) e poi ruotata verso il centro dello schermo.

const METAL = '#262b33', METAL2 = '#363d48', EDGE = '#4b5464', ACC = '#ff6a1a', GLOVE = '#1b1e22', GLOVE2 = '#2c3036';

function parts(id) {
  switch (id) {
    case 'smg': return {
      muzzle: [150, 146],
      body: `
        <rect x="150" y="139" width="70" height="14" rx="3" fill="${METAL}"/>
        <rect x="205" y="126" width="85" height="40" rx="7" fill="${METAL2}"/>
        <path d="M280 118 H420 L430 135 V178 H280 Z" fill="${METAL}"/>
        <rect x="300" y="104" width="34" height="14" rx="3" fill="${EDGE}"/>
        <path d="M290 175 h28 l6 110 h-28 z" fill="${METAL2}"/>
        <path d="M368 176 h32 l14 70 h-32 z" fill="${METAL}"/>
        <path d="M430 132 h50 v12 h-40 v26 h-10 z" fill="${EDGE}"/>
        <rect x="215" y="150" width="70" height="5" fill="${ACC}"/>`,
      hand: [240, 182],
    };
    case 'sniper': return {
      muzzle: [10, 148],
      body: `
        <rect x="10" y="141" width="210" height="12" rx="3" fill="${METAL}"/>
        <rect x="0" y="137" width="22" height="20" rx="3" fill="${EDGE}"/>
        <rect x="170" y="128" width="120" height="38" rx="6" fill="${METAL2}"/>
        <path d="M280 120 H410 L420 138 V180 H280 Z" fill="${METAL}"/>
        <rect x="250" y="82" width="150" height="26" rx="12" fill="${GLOVE2}"/>
        <rect x="236" y="78" width="26" height="34" rx="8" fill="${METAL}"/>
        <rect x="390" y="80" width="22" height="30" rx="8" fill="${METAL}"/>
        <rect x="300" y="106" width="14" height="16" fill="${EDGE}"/><rect x="350" y="106" width="14" height="16" fill="${EDGE}"/>
        <path d="M300 178 h30 l4 50 h-30 z" fill="${METAL2}"/>
        <path d="M372 178 h32 l14 68 h-32 z" fill="${METAL}"/>
        <path d="M418 124 L500 130 V200 L470 196 L440 172 H418 Z" fill="${METAL2}"/>
        <rect x="180" y="150" width="100" height="5" fill="${ACC}"/>`,
      hand: [215, 182],
    };
    case 'shotgun': return {
      muzzle: [40, 146],
      body: `
        <rect x="40" y="136" width="200" height="16" rx="4" fill="${METAL}"/>
        <rect x="40" y="154" width="180" height="12" rx="4" fill="${METAL2}"/>
        <rect x="120" y="148" width="90" height="34" rx="10" fill="${EDGE}"/>
        <path d="M128 156 h74 M128 164 h74 M128 172 h74" stroke="${METAL}" stroke-width="3"/>
        <path d="M238 124 H400 L410 140 V182 H238 Z" fill="${METAL}"/>
        <rect x="236" y="116" width="10" height="10" fill="${ACC}"/>
        <path d="M360 180 h32 l14 70 h-32 z" fill="${METAL2}"/>
        <path d="M408 128 L500 140 V206 L466 202 L436 176 H408 Z" fill="${METAL2}"/>
        <rect x="250" y="160" width="120" height="5" fill="${ACC}"/>`,
      hand: [165, 190],
    };
    case 'pistol': return {
      muzzle: [250, 146],
      body: `
        <path d="M250 128 H420 L428 140 V166 H250 Z" fill="${METAL2}"/>
        <path d="M262 134 h150" stroke="${EDGE}" stroke-width="3"/>
        <rect x="254" y="160" width="150" height="20" rx="4" fill="${METAL}"/>
        <rect x="402" y="118" width="12" height="12" fill="${EDGE}"/><rect x="262" y="120" width="8" height="10" fill="${ACC}"/>
        <path d="M352 176 h52 l22 100 h-50 z" fill="${METAL}"/>
        <path d="M330 178 q8 26 30 22" stroke="${METAL}" stroke-width="6" fill="none"/>`,
      hand: [395, 245],
    };
    default: return { // fucile d'assalto
      muzzle: [30, 147],
      body: `
        <rect x="30" y="140" width="120" height="14" rx="3" fill="${METAL}"/>
        <rect x="22" y="136" width="20" height="22" rx="3" fill="${EDGE}"/>
        <rect x="130" y="126" width="140" height="40" rx="7" fill="${METAL2}"/>
        <path d="M140 132 h120" stroke="${EDGE}" stroke-width="3" stroke-dasharray="10 6"/>
        <path d="M262 118 H420 L430 135 V180 H262 Z" fill="${METAL}"/>
        <rect x="292" y="100" width="54" height="20" rx="4" fill="${EDGE}"/>
        <rect x="300" y="94" width="38" height="8" rx="3" fill="${METAL}"/>
        <path d="M290 178 h36 q4 50 -12 92 h-34 q16 -42 10 -92 z" fill="${METAL2}"/>
        <path d="M372 178 h32 l14 70 h-32 z" fill="${METAL}"/>
        <path d="M428 126 L500 134 V200 L470 196 L446 176 H428 Z" fill="${METAL2}"/>
        <rect x="140" y="152" width="125" height="5" fill="${ACC}"/>`,
      hand: [205, 184],
    };
  }
}

export function gunSVG(id) {
  const p = parts(id);
  const [mx, my] = p.muzzle;
  const [hx, hy] = p.hand;
  return `
  <svg viewBox="0 0 520 330" class="gun-svg" aria-hidden="true">
    <g transform="rotate(16 500 300)">
      <g class="flash" transform="translate(${mx} ${my})">
        <path d="M0 0 L-70 -14 L-40 -2 L-95 8 L-38 6 L-60 30 L-6 8 Z" fill="#ffd27a"/>
        <circle r="16" fill="#fff6d0"/>
      </g>
      ${p.body}
      <path d="M${hx - 40} ${hy - 14} q20 -16 70 -6 q20 8 12 34 l-10 120 h-80 z" fill="${GLOVE}"/>
      <path d="M${hx - 34} ${hy - 6} h58 M${hx - 30} ${hy + 6} h52" stroke="${GLOVE2}" stroke-width="5" stroke-linecap="round"/>
      <path d="M380 210 q40 -10 70 20 l40 110 h-110 z" fill="${GLOVE}"/>
    </g>
  </svg>`;
}

export function legendIcon(id, color = '#fff') {
  const shapes = {
    bastione: '<path d="M12 2 L21 6 V12 C21 17 17 21 12 22 C7 21 3 17 3 12 V6 Z"/>',
    medico: '<path d="M9 3 h6 v6 h6 v6 h-6 v6 h-6 v-6 h-6 v-6 h6 z"/>',
    spettro: '<path d="M13 2 L5 13 h6 l-2 9 l9 -12 h-6 z"/>',
    radar: '<circle cx="12" cy="12" r="9" fill="none" stroke-width="2.4"/><circle cx="12" cy="12" r="4.5" fill="none" stroke-width="2.4"/><path d="M12 12 L19 5" stroke-width="2.4"/>',
  };
  return `<svg viewBox="0 0 24 24" class="licon" fill="${color}" stroke="${color}" stroke-linejoin="round">${shapes[id] || ''}</svg>`;
}

export function weaponIcon(id) {
  const p = parts(id);
  return `<svg viewBox="0 70 520 230" class="wicon" aria-hidden="true">${p.body}</svg>`;
}
