// Grand bureau du Workshop : dessin (placeholders isométriques) + caméra (glisser, pincer, molette, double-tap).
// Données : postes.js (window.POSTES). Aucune librairie. Utilise workshop.js ($, esc).
'use strict';
// Langue de l'interface (/langue/langue.js, chargé en premier) : tl() pour bureau.js, scene.js et accueil.js (aucun conflit avec un « t » local).
// Repli : la clé elle-même. lib(cle, texte) : libellé traduit si la clé existe, sinon le texte des données (postes.js). LOC() : locale des dates.
const tl = (k, v) => (window.Langue ? window.Langue.t(k, v) : k);
const lib = (k, texte) => { const v = tl(k); return v === k ? (texte === undefined ? k : texte) : v; };
const LOC = () => (window.Langue && window.Langue.code === 'fr' ? 'fr' : 'en');
const P = window.POSTES;
// Scène (postes.js « scene », montage 1920 × 1080 de l'installation) : si elle existe, elle remplace le monde de placeholders (scene.js).
const SC = P.scene && Array.isArray(P.scene.elements) && P.scene.elements.length && Array.isArray(P.scene.toile) ? P.scene : null;
const MW = SC ? SC.toile[0] : P.monde.largeur, MH = SC ? SC.toile[1] : P.monde.hauteur;
const ENCRE = '#4a2f45';

// ---------- Dessin ----------
function nuance(hex, f) { // f < 0 assombrit, f > 0 éclaircit
  const n = parseInt(hex.slice(1), 16); let r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  const m = v => Math.round(f < 0 ? v * (1 + f) : v + (255 - v) * f);
  return '#' + ((1 << 24) | (m(r) << 16) | (m(g) << 8) | m(b)).toString(16).slice(1);
}
function melange(a, b, t) { // couleur opaque a + (b − a) × t : la lueur des postes sans transparence (moins coûteuse à repeindre)
  const p = h => { const n = parseInt(String(h).trim().slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
  const A = p(a), B = p(b); return '#' + ((1 << 24) | A.map((v, i) => Math.round(v + (B[i] - v) * t)).reduce((s, v) => (s << 8) | v, 0)).toString(16).slice(1);
}
function varCss(nom, defaut) { const v = getComputedStyle(document.documentElement).getPropertyValue(nom).trim(); return v || defaut; }
// Boîte isométrique : (cx, cy) = point bas avant ; a = demi-largeur, b = demi-profondeur du dessus, h = hauteur.
function boite(cx, cy, a, b, h, c, attrs) {
  const t = cy - h;
  return '<g ' + (attrs || '') + ' stroke="' + ENCRE + '" stroke-width="3" stroke-linejoin="round">' +
    '<polygon points="' + [cx - a, t, cx, t - b, cx + a, t, cx, t + b].join(' ') + '" fill="' + nuance(c, .25) + '"/>' +
    '<polygon points="' + [cx - a, t, cx, t + b, cx, cy + b, cx - a, cy].join(' ') + '" fill="' + c + '"/>' +
    '<polygon points="' + [cx, t + b, cx + a, t, cx + a, cy, cx, cy + b].join(' ') + '" fill="' + nuance(c, -.22) + '"/></g>';
}
// Contour commun (pas de filtre : seulement des traits et des aplats).
const T3 = 'stroke="' + ENCRE + '" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"';
const T4 = 'stroke="' + ENCRE + '" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"';
// Écran : cadre + dalle (.lueur : clignote doucement quand le bot du poste travaille, s'éteint quand il dort).
const ecran = (x, y, l, h, c, dedans) => '<rect x="' + (x - l / 2) + '" y="' + (y - h) + '" width="' + l + '" height="' + h + '" rx="6" fill="' + ENCRE + '"/>' +
  '<rect class="lueur" x="' + (x - l / 2 + 5) + '" y="' + (y - h + 5) + '" width="' + (l - 10) + '" height="' + (h - 10) + '" rx="3" fill="' + (c || '#8fe3ff') + '"/>' + (dedans || '');
// Lignes de « code » dans un écran (aplats colorés).
function code(x, y, l, h, graine) {
  const cols = ['#ff7ab0', '#ffd34d', '#6fd3a8', '#7aa8ff', '#fffaf0'];
  let s = '<g class="code">'; const n = Math.max(3, Math.floor((h - 16) / 9));
  for (let i = 0; i < n; i++) { const ind = ((i * 7 + graine) % 3) * 8, lg = 14 + ((i * 13 + graine * 5) % 5) * 9; s += '<rect x="' + (x - l / 2 + 10 + ind) + '" y="' + (y - h + 10 + i * 9) + '" width="' + Math.min(lg, l - 24 - ind) + '" height="4" rx="2" fill="' + cols[(i + graine) % 5] + '"/>'; }
  return s + '</g>';
}
const clavier = (x, y, l, c) => '<path d="M' + (x - l / 2) + ' ' + y + ' l' + l + ' 0 l-14 -12 l' + (-(l - 28)) + ' 0z" fill="' + (c || '#cfd8e3') + '" ' + T3 + '/>';
const OBJETS = {
  'babillard': () => '<rect x="-130" y="-260" width="260" height="180" rx="14" fill="#a8642f" ' + T4 + '/>' +
    '<rect x="-116" y="-246" width="232" height="152" rx="8" fill="#e0a868"/>' +
    '<g ' + T3 + ' stroke-width="2"><rect x="-104" y="-236" width="52" height="56" fill="#fffdf2" transform="rotate(-6 -78 -208)"/><rect x="-42" y="-238" width="46" height="46" fill="#fff07a"/>' +
    '<rect x="14" y="-232" width="44" height="44" fill="#ffb3c8" transform="rotate(5 36 -210)"/><rect x="66" y="-236" width="40" height="40" fill="#bff0ff"/>' +
    '<rect x="-96" y="-168" width="48" height="48" fill="#c9f7b8" transform="rotate(4 -72 -144)"/><rect x="-34" y="-176" width="96" height="62" fill="#fffdf2"/><rect x="72" y="-178" width="36" height="40" fill="#fff07a" transform="rotate(-7 90 -158)"/></g>' +
    '<path d="M-26 -160 h70 M-26 -148 h56 M-26 -136 h64" stroke="#7aa8ff" stroke-width="4" stroke-linecap="round"/>' +
    '<circle cx="-78" cy="-232" r="5" fill="#ff4d6d"/><circle cx="-19" cy="-234" r="5" fill="#3fa9f5"/><circle cx="36" cy="-228" r="5" fill="#ffd34d"/><circle cx="86" cy="-232" r="5" fill="#6fd3a8"/>' +
    '<path d="M-90 -80 V0 M90 -80 V0" stroke="' + ENCRE + '" stroke-width="8" stroke-linecap="round"/>',
  // Papier « Arborescence » épinglé sur le babillard (mêmes coordonnées que le babillard : dx/dy identiques, z au-dessus).
  'postit-arbo': () => '<g transform="rotate(-5 76 -124)"><rect x="34" y="-160" width="84" height="66" fill="#ffcf8a" ' + T3 + ' stroke-width="3"/>' +
    '<path d="M46 -138 h10 M51 -138 v26 M51 -126 h12 M51 -112 h12 M70 -138 h34 M70 -126 h28 M70 -112 h30" stroke="' + ENCRE + '" stroke-width="3" stroke-linecap="round" fill="none"/>' +
    '<text x="76" y="-146" text-anchor="middle" font-size="11" font-weight="900" textLength="72" lengthAdjust="spacingAndGlyphs" fill="' + ENCRE + '">' + esc(tl('accueil.arbo.court')) + '</text>' +
    '<circle cx="76" cy="-160" r="5" fill="#ff4d6d"/></g>' +
    '<g class="pastille-arbo" style="display:none"><circle cx="128" cy="-178" r="15"/><text x="128" y="-173" text-anchor="middle">0</text></g>',
  'multi-ecrans': () => boite(0, 0, 150, 60, 70, '#c47a3f') +
    '<g>' + ecran(-100, -104, 96, 74, '#20243a', code(-100, -104, 96, 74, 1)) + ecran(0, -118, 108, 84, '#20243a', code(0, -118, 108, 84, 2)) + ecran(100, -104, 96, 74, '#20243a', code(100, -104, 96, 74, 3)) + '</g>' +
    '<path d="M-100 -104 v34 M0 -118 v48 M100 -104 v34" stroke="' + ENCRE + '" stroke-width="6"/>' + clavier(-10, -62, 120) + '<ellipse cx="72" cy="-66" rx="12" ry="7" fill="#cfd8e3" ' + T3 + '/>',
  'ecran-gamer': () => boite(0, 0, 160, 60, 70, '#2b2b4a') +
    '<path d="M-150 -22 l150 60 l150 -60" fill="none" stroke="#ff4dd8" stroke-width="5" class="rgb"/>' +
    '<rect class="rgb" x="-138" y="-236" width="276" height="150" rx="10" fill="none" stroke="#7af0ff" stroke-width="10"/>' +
    ecran(0, -92, 260, 138, '#1b1b33', '<g class="jeu"><rect x="-110" y="-200" width="220" height="70" rx="4" fill="#ff6ad5" opacity=".7"/><rect x="-110" y="-150" width="220" height="40" fill="#7af0ff" opacity=".5"/><circle cx="40" cy="-150" r="16" fill="#ffd34d"/><rect x="-60" y="-140" width="14" height="22" fill="#fffaf0"/></g>') +
    '<rect x="-20" y="-86" width="40" height="18" fill="' + ENCRE + '"/>' + clavier(-20, -62, 130, '#3d3d66') +
    '<g fill="#ff4dd8"><rect x="-70" y="-71" width="10" height="4"/><rect x="-40" y="-71" width="10" height="4" fill="#7af0ff"/><rect x="-10" y="-71" width="10" height="4" fill="#ffd34d"/><rect x="20" y="-71" width="10" height="4" fill="#6fd3a8"/></g>',
  'chaise': () => '<rect x="-34" y="-150" width="68" height="78" rx="16" fill="#5b6b8a" ' + T3 + '/><rect x="-36" y="-70" width="72" height="16" rx="7" fill="#4a5875" ' + T3 + '/>' +
    '<path d="M0 -54 V-14 M-28 -6 L0 -14 L28 -6" stroke="' + ENCRE + '" stroke-width="5" fill="none"/><circle cx="-28" cy="-4" r="5" fill="' + ENCRE + '"/><circle cx="28" cy="-4" r="5" fill="' + ENCRE + '"/>',
  'chaise-gamer': () => '<path d="M-40 -200 q40 -22 80 0 v128 h-80z" fill="#2b2b4a" ' + T3 + '/><path d="M-18 -204 v130 M18 -204 v130" stroke="#ff4dd8" stroke-width="7"/>' +
    '<rect x="-16" y="-192" width="32" height="18" rx="8" fill="#fffaf0" ' + T3 + '/><rect x="-44" y="-72" width="88" height="18" rx="8" fill="#2b2b4a" ' + T3 + '/>' +
    '<path d="M0 -54 V-14 M-30 -6 L0 -14 L30 -6" stroke="' + ENCRE + '" stroke-width="5" fill="none"/><circle cx="-30" cy="-4" r="5" fill="' + ENCRE + '"/><circle cx="30" cy="-4" r="5" fill="' + ENCRE + '"/>',
  'borne': () => '<path d="M-45 0 V-170 q0 -20 20 -20 h50 q20 0 20 20 V0z" fill="#ff7a3d" ' + T4 + '/>' + ecran(0, -105, 70, 60, '#2b2b4a') +
    '<text x="0" y="-122" text-anchor="middle" font-size="16" font-weight="900" fill="#fff07a">JEU</text><circle cx="-12" cy="-70" r="7" fill="#ffd34d"/><circle cx="12" cy="-70" r="7" fill="#3fa9f5"/>',
  'machine-coudre': () => boite(0, 0, 90, 36, 60, '#c47a3f') + '<path d="M-60 -60 v-55 q0 -18 18 -18 h70 q16 0 16 16 v22 h-24 v-10 h-46 v45z" fill="#ff7ab0" ' + T4 + '/>' +
    '<rect x="16" y="-110" width="8" height="26" fill="#cfd8e3" ' + T3 + '/><rect x="-36" y="-150" width="18" height="16" rx="3" fill="#7aa8ff" ' + T3 + '/>' +
    '<path d="M-30 -70 q30 10 70 -2 l14 30 q-40 14 -90 2z" fill="#9fe3ff" ' + T3 + '/>',
  'rouleaux': () => [['#ff9f7a', -50, 0, 120], ['#9c7aff', 0, 10, 150], ['#6fd3a8', 46, 4, 100]].map(([c, x, y, h]) =>
    '<rect x="' + (x - 18) + '" y="' + (y - h) + '" width="36" height="' + h + '" fill="' + c + '" ' + T3 + '/><ellipse cx="' + x + '" cy="' + (y - h) + '" rx="18" ry="7" fill="' + nuance(c, .3) + '" ' + T3 + '/><ellipse cx="' + x + '" cy="' + (y - h) + '" rx="5" ry="2" fill="' + ENCRE + '"/>').join(''),
  'mannequin': () => '<ellipse cx="0" cy="0" rx="40" ry="12" fill="' + ENCRE + '" opacity=".25"/><path d="M0 -70 V-4 M-30 -2 h60" stroke="' + ENCRE + '" stroke-width="7" stroke-linecap="round"/>' +
    '<path d="M-34 -170 q34 -22 68 0 l-4 46 q-6 22 -6 50 h-48 q0 -28 -6 -50z" fill="#ff9f7a" ' + T4 + '/><path d="M-30 -150 q30 16 60 0" fill="none" stroke="#fffaf0" stroke-width="3" stroke-dasharray="5 5"/><circle cx="0" cy="-186" r="16" fill="#e9d7c4" ' + T4 + '/>',
  'bac': () => '<g ' + T3 + '><rect x="-44" y="-112" width="22" height="50" rx="4" fill="#ffd34d" transform="rotate(-10 -33 -87)"/><rect x="-18" y="-118" width="22" height="56" rx="4" fill="#7aa8ff"/>' +
    '<rect x="8" y="-114" width="22" height="52" rx="4" fill="#ff7a9c" transform="rotate(8 19 -88)"/></g>' + boite(0, 0, 70, 30, 70, '#3fbf9f') + '<text x="-34" y="-20" font-size="20" font-weight="900" fill="#fffdf2">TRI</text>' +
    '<g ' + T3 + ' stroke-width="2"><path d="M74 -60 l14 26" fill="none"/><rect x="80" y="-36" width="30" height="18" rx="3" fill="#fffaf0" transform="rotate(14 95 -27)"/><path d="M-74 -56 l-12 30" fill="none"/><rect x="-104" y="-30" width="30" height="18" rx="3" fill="#fff07a" transform="rotate(-12 -89 -21)"/></g>',
  'etiquettes': () => '<path d="M-50 -130 h100" stroke="' + ENCRE + '" stroke-width="5"/><path d="M-50 -130 V0 M50 -130 V0" stroke="' + ENCRE + '" stroke-width="5"/>' +
    [['#fff07a', -30], ['#ffb3c8', 0], ['#bff0ff', 30]].map(([c, x]) => '<path d="M' + x + ' -130 v16" stroke="' + ENCRE + '" stroke-width="2"/><rect x="' + (x - 11) + '" y="-114" width="22" height="30" rx="3" fill="' + c + '" ' + T3 + ' stroke-width="2"/>').join(''),
  'classeur': () => boite(0, 0, 60, 26, 180, '#7aa8ff') + '<g fill="#fffdf2" ' + T3 + '><rect x="-48" y="-150" width="40" height="10" rx="4"/><rect x="-48" y="-100" width="40" height="10" rx="4"/><rect x="-48" y="-50" width="40" height="10" rx="4"/></g>',
  'piles': () => [[-40, 0, 6, '#fffaf0'], [10, 8, 9, '#fff07a'], [52, -4, 4, '#bff0ff']].map(([x, y, n, c]) => {
    let s = ''; for (let i = 0; i < n; i++) s += '<rect x="' + (x - 22 + (i % 2) * 3) + '" y="' + (y - 8 - i * 7) + '" width="44" height="8" rx="2" fill="' + c + '" ' + T3 + ' stroke-width="2"/>'; return s; }).join(''),
  'cartons': () => boite(-40, 0, 46, 22, 60, '#d9a066') + boite(-40, -60, 40, 19, 46, '#e4b27a') +
    boite(50, 4, 56, 26, 64, '#d9a066') + '<path d="M-6 -60 l-30 -24 l20 -6 l16 14z M106 -60 l30 -24 l-20 -6 l-16 14z" fill="#c98d4f" ' + T3 + '/>' +
    '<path d="M50 -38 v44" stroke="#c4a06a" stroke-width="7"/><circle cx="96" cy="-4" r="12" fill="#cfd8e3" ' + T3 + '/><circle cx="96" cy="-4" r="5" fill="#fffaf0"/>',
  'ordinateur': () => boite(0, 0, 110, 46, 66, '#b08a5a') + ecran(0, -100, 110, 74, '#20243a', code(0, -100, 110, 74, 4)) + '<path d="M0 -100 v34" stroke="' + ENCRE + '" stroke-width="6"/>' + clavier(0, -62, 90),
  'bureau-isole': () => boite(0, 0, 130, 52, 66, '#5d8f8a') + ecran(-20, -100, 120, 78, '#c9f2ff', '<rect x="-64" y="-162" width="60" height="6" rx="3" fill="#3fa9f5"/><rect x="-64" y="-148" width="80" height="6" rx="3" fill="#7aa8ff"/><circle cx="16" cy="-124" r="10" fill="#3fa9f5"/>') +
    '<path d="M-20 -100 v34" stroke="' + ENCRE + '" stroke-width="6"/>' + clavier(-20, -62, 80) +
    '<path d="M70 -86 h26 v28 q0 10 -10 10 h-6 q-10 0 -10 -10z" fill="#fffaf0" ' + T3 + '/><path d="M96 -80 q12 0 12 10 q0 10 -12 10" fill="none" ' + T3 + '/>' +
    '<path class="vapeur" d="M78 -94 q-6 -10 0 -20 M88 -94 q6 -10 0 -20" fill="none" stroke="#9aa3ad" stroke-width="3" stroke-linecap="round"/>' +
    '<path d="M-110 -66 q-10 -34 6 -44 q10 20 -6 44z M-104 -66 q10 -30 26 -34 q-4 24 -26 34z" fill="#6fd3a8" ' + T3 + '/>',
  'jukebox': () => '<path d="M-60 0 V-150 q0 -70 60 -70 q60 0 60 70 V0z" fill="#ff9d4d" ' + T4 + '/><path d="M-44 -90 V-150 q0 -54 44 -54 q44 0 44 54 V-90z" fill="#ffe27a" ' + T3 + '/>' +
    '<circle class="disque" cx="0" cy="-140" r="24" fill="' + ENCRE + '"/><circle cx="0" cy="-140" r="8" fill="#ff4d6d"/><rect x="-40" y="-72" width="80" height="50" rx="8" fill="#c4612a" ' + T3 + '/>',
  'micro': () => boite(0, 0, 60, 26, 50, '#7a6aa8') + '<path d="M0 -50 V-90" stroke="' + ENCRE + '" stroke-width="6"/><rect x="-16" y="-150" width="32" height="64" rx="16" fill="#9c7aff" ' + T4 + '/>' +
    '<path class="ondes" d="M26 -136 q12 18 0 36 M40 -146 q20 28 0 56" fill="none" stroke="#9c7aff" stroke-width="5" stroke-linecap="round"/>',
  'camera': () => '<path d="M0 -90 L-50 0 M0 -90 L50 0 M0 -90 V0" stroke="' + ENCRE + '" stroke-width="7" stroke-linecap="round"/><rect x="-60" y="-150" width="110" height="64" rx="14" fill="#3fa9f5" ' + T4 + '/>' +
    '<path d="M50 -132 l32 -16 v56 l-32 -16z" fill="#2b86c9" ' + T4 + '/><circle cx="-30" cy="-170" r="22" fill="#fff07a" ' + T4 + '/><circle cx="18" cy="-170" r="22" fill="#fff07a" ' + T4 + '/>' +
    '<circle class="rec" cx="-40" cy="-118" r="8" fill="#ff4d6d"/>',
};
// Têtes en logo géométrique (placeholders) : forme + couleur + couleur de détail, réglées dans postes.js (tete, couleur, detail).
function tete(forme, c, r, d) {
  d = d || '#fffaf0';
  const s = 'fill="' + c + '" ' + T4;
  const poly = (n, rot, rr) => '<polygon ' + s + ' points="' + Array.from({ length: n }, (_, i) => { const a = rot + i * 2 * Math.PI / n; return ((rr || r) * Math.cos(a)).toFixed(1) + ',' + ((rr || r) * Math.sin(a)).toFixed(1); }).join(' ') + '"/>';
  const pt = (rr, f) => '<circle r="' + (r * rr) + '" fill="' + (f || d) + '" ' + T3 + '/>';
  switch (forme) {
    case 'carre': return '<rect ' + s + ' x="' + -r * .85 + '" y="' + -r * .85 + '" width="' + r * 1.7 + '" height="' + r * 1.7 + '" rx="6"/><rect x="' + -r * .4 + '" y="' + -r * .4 + '" width="' + r * .8 + '" height="' + r * .8 + '" fill="' + d + '" ' + T3 + '/>';
    case 'triangle': return poly(3, -Math.PI / 2, r * 1.15) + '<polygon points="0,' + (-r * .35) + ' ' + (r * .3) + ',' + (r * .2) + ' ' + (-r * .3) + ',' + (r * .2) + '" fill="' + d + '"/>';
    case 'losange': return poly(4, -Math.PI / 2, r * 1.1) + pt(.3);
    case 'hexagone': return poly(6, 0) + '<path d="M' + (-r * .45) + ' 0 h' + (r * .9) + ' M0 ' + (-r * .45) + ' v' + (r * .9) + '" stroke="' + d + '" stroke-width="5" stroke-linecap="round"/>';
    case 'octogone': return poly(8, Math.PI / 8) + '<rect x="' + (-r * .5) + '" y="-4" width="' + r + '" height="8" rx="4" fill="' + d + '"/>';
    case 'etoile': return '<polygon ' + s + ' points="' + Array.from({ length: 10 }, (_, i) => { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * .5 : r * 1.1; return (rr * Math.cos(a)).toFixed(1) + ',' + (rr * Math.sin(a)).toFixed(1); }).join(' ') + '"/>' + pt(.18);
    case 'oeil': return '<circle ' + s + ' r="' + r + '"/><ellipse rx="' + r * .72 + '" ry="' + r * .42 + '" fill="' + d + '" ' + T3 + '/><circle class="pupille" r="' + r * .22 + '" fill="' + ENCRE + '"/>';
    case 'anneau': return '<circle ' + s + ' r="' + r + '"/><circle r="' + r * .55 + '" fill="' + d + '" ' + T3 + '/><circle r="' + r * .2 + '" fill="' + c + '"/>';
    case 'goutte': return '<path ' + s + ' d="M0 ' + -r * 1.15 + ' C' + r * .95 + ' ' + -r * .2 + ' ' + r * .85 + ' ' + r + ' 0 ' + r + ' C' + -r * .85 + ' ' + r + ' ' + -r * .95 + ' ' + -r * .2 + ' 0 ' + -r * 1.15 + 'z"/>' + '<path d="M' + (-r * .35) + ' ' + (r * .2) + ' q' + (r * .35) + ' ' + (r * .35) + ' ' + (r * .7) + ' 0" fill="none" stroke="' + d + '" stroke-width="4" stroke-linecap="round"/>';
    case 'cube': return poly(6, Math.PI / 6) + '<path d="M0 0 L0 ' + (-r) + ' M0 0 L' + (r * .87) + ' ' + (r * .5) + ' M0 0 L' + (-r * .87) + ' ' + (r * .5) + '" stroke="' + d + '" stroke-width="4"/>';
    default: return '<circle ' + s + ' r="' + r + '"/>' + pt(.35);
  }
}
// Bot placeholder : adulte proportionné (≈ 7 têtes), debout ou assis de face. Chemise de l'installation (texte : accueil.chemise) avec col et logo, porte-nom,
// tête = logo géométrique. Les animations d'état (classes travaille / attente / repos) sont en CSS (accueil.css).
function persoPour(b) { return persoPourCouche(b); }
function dessinBot(b) {
  { const S = persoPourCouche(b); if (S && S.couleur) b = Object.assign({}, b, { couleur: S.couleur }); }
  const peau = b.peau || '#e8b48f', ch = b.chemise || '#f4f1ea', pant = b.pantalon || '#4b5563', soul = b.souliers || '#3a2a36';
  const assis = !!b.assis, yE = assis ? -132 : -168, yH = assis ? -58 : -96; // épaules, hanches
  let jambes;
  if (assis) jambes = '<g class="jambes"><rect x="-26" y="' + (yH - 6) + '" width="52" height="20" rx="9" fill="' + pant + '" ' + T3 + '/>' +
    '<rect x="-24" y="' + (yH + 8) + '" width="17" height="' + (-yH - 18) + '" rx="7" fill="' + pant + '" ' + T3 + '/><rect x="7" y="' + (yH + 8) + '" width="17" height="' + (-yH - 18) + '" rx="7" fill="' + pant + '" ' + T3 + '/>' +
    '<ellipse cx="-17" cy="-6" rx="14" ry="7" fill="' + soul + '" ' + T3 + '/><g class="pied-d"><ellipse cx="17" cy="-6" rx="14" ry="7" fill="' + soul + '" ' + T3 + '/></g></g>';
  else jambes = '<g class="jambes"><g class="jambe-g"><rect x="-21" y="' + (yH - 4) + '" width="18" height="' + (-yH - 6) + '" rx="8" fill="' + pant + '" ' + T3 + '/><ellipse cx="-14" cy="-6" rx="15" ry="7" fill="' + soul + '" ' + T3 + '/></g>' +
    '<g class="jambe-d"><rect x="3" y="' + (yH - 4) + '" width="18" height="' + (-yH - 6) + '" rx="8" fill="' + pant + '" ' + T3 + '/><g class="pied-d"><ellipse cx="14" cy="-6" rx="15" ry="7" fill="' + soul + '" ' + T3 + '/></g></g></g>';
  // Bras : debout, le long du corps ; assis, avant-bras vers le clavier (mains devant le ventre).
  const bras = (cote) => {
    const k = cote === 'g' ? -1 : 1, xs = 31 * k;
    if (assis) return '<g class="bras-' + cote + '"><path d="M' + xs + ' ' + (yE + 6) + ' L' + (xs + 6 * k) + ' ' + (yE + 50) + ' L' + (12 * k) + ' ' + (yE + 62) + '" fill="none" stroke="' + ENCRE + '" stroke-width="17" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<path d="M' + xs + ' ' + (yE + 6) + ' L' + (xs + 6 * k) + ' ' + (yE + 50) + ' L' + (12 * k) + ' ' + (yE + 62) + '" fill="none" stroke="' + ch + '" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<g class="main main-' + cote + '"><circle cx="' + (12 * k) + '" cy="' + (yE + 64) + '" r="7" fill="' + peau + '" ' + T3 + '/></g></g>';
    return '<g class="bras-' + cote + '"><rect x="' + (k < 0 ? xs - 14 : xs) + '" y="' + (yE + 2) + '" width="14" height="66" rx="7" fill="' + ch + '" ' + T3 + '/>' +
      '<g class="main main-' + cote + '"><circle cx="' + (xs + 7 * k) + '" cy="' + (yE + 74) + '" r="7.5" fill="' + peau + '" ' + T3 + '/></g></g>';
  };
  const torse = '<path d="M-33 ' + (yE + 12) + ' Q-33 ' + yE + ' -20 ' + yE + ' L20 ' + yE + ' Q33 ' + yE + ' 33 ' + (yE + 12) + ' L27 ' + (yH + 6) + ' L-27 ' + (yH + 6) + 'Z" fill="' + ch + '" ' + T3 + '/>' +
    '<path d="M0 ' + (yE + 16) + ' V' + (yH + 4) + '" stroke="#d9d2c4" stroke-width="2"/><circle cx="0" cy="' + (yE + 30) + '" r="1.8" fill="#bdb4a4"/><circle cx="0" cy="' + (yE + 48) + '" r="1.8" fill="#bdb4a4"/>' +
    '<path d="M-11 ' + (yE - 1) + ' L0 ' + (yE + 14) + ' L11 ' + (yE - 1) + '" fill="' + peau + '" ' + T3 + ' stroke-width="2"/>' + // encolure
    '<path d="M-12 ' + (yE - 2) + ' L-2 ' + (yE + 14) + ' L-18 ' + (yE + 10) + 'Z M12 ' + (yE - 2) + ' L2 ' + (yE + 14) + ' L18 ' + (yE + 10) + 'Z" fill="#fffaf0" ' + T3 + ' stroke-width="2"/>' + // col
    '<g transform="translate(-17 ' + (yE + 24) + ')"><circle r="7" fill="#7a3b8f"/><path d="M-3 4 V-4 h3 q3 0 3 3 q0 3 -3 3 h-3" fill="none" stroke="#fffaf0" stroke-width="1.8"/></g>' + // logo de l'installation
    '<text x="6" y="' + (yE + 27) + '" text-anchor="middle" font-size="6.8" font-weight="900" fill="#7a3b8f">' + lib('accueil.chemise', 'Workshop') + '</text>' +
    '<rect x="-27" y="' + (yE + 36) + '" width="54" height="16" rx="3" fill="#fff" ' + T3 + ' stroke-width="2"/><text class="porte-nom" x="0" y="' + (yE + 48) + '" text-anchor="middle" font-size="' + (b.nom.length > 8 ? 8.5 : 10) + '" font-weight="900" fill="' + ENCRE + '">' + esc(b.nom) + '</text>';
  const cou = '<rect x="-7" y="' + (yE - 14) + '" width="14" height="16" fill="' + peau + '" ' + T3 + '/>';
  const yT = yE - 38;
  // Écouteurs : dans le groupe de la tête (ils suivent la tête qui penche quand il dort).
  const casque = b.casque ? '<path d="M-31 2 q31 -54 62 0" fill="none" stroke="' + ENCRE + '" stroke-width="7" stroke-linecap="round"/><path d="M-31 2 q31 -54 62 0" fill="none" stroke="#ff4dd8" stroke-width="3" stroke-linecap="round"/>' +
    '<rect x="-40" y="-8" width="14" height="26" rx="6" fill="#ff4dd8" ' + T3 + '/><rect x="26" y="-8" width="14" height="26" rx="6" fill="#ff4dd8" ' + T3 + '/>' : '';
  const repli = jambes + (assis ? '' : bras('g')) + torse + (assis ? bras('g') : '') + bras('d') + cou + '<g transform="translate(0 ' + yT + ')"><g class="tete">' + teteDe(b) + casque + '</g></g>' + (b.accessoires ? accessoires() : '');
  // Sprite fini de l'installation (bot.asset + taille, FORMAT-TETES.md) : affiché seulement une fois chargé ; d'ici là, ou s'il échoue,
  // le placeholder (corps + tête SVG) reste. Ancrage : bas de l'image au sol, centré en x.
  // Couche « personnages » : une image par variante (asset = variante par défaut ; variantes { travail, sommeil, attente, balai, coffre, … }).
  const S = persoPour(b), T = S ? (S.taille || [90, 230]) : null;
  const vars = S ? Object.entries(Object.assign(S.asset ? { defaut: S.asset } : {}, S.variantes || {})).map(([nom, v]) => [nom, typeof v === 'string' ? { asset: v } : (v || {})]).filter(([, v]) => v.asset) : [];
  const L = T ? T[0] : 0, H = T ? T[1] : 0;
  const corps = vars.length ? '<g class="repli">' + repli + '</g><g class="sprite-bot" style="display:none">' +
    vars.map(([nom, v]) => imageCouche('sprite var', v.asset, v.taille || T, v.ancre || S.ancre, ' data-var="' + esc(nom) + '"')).join('') + '</g>' : repli;
  const yO = vars.length ? Math.min(yT, -H + 26) : yT; // statut (voyant, zZz, ?) au-dessus de la tête, sprite ou placeholder
  return '<g transform="translate(' + (b.dx || 0) + ' ' + (b.dy || 0) + ')"><g class="bot repos' + (assis ? ' assis' : '') + '" data-bot="' + esc(b.cle) + '" tabindex="0" role="button" aria-label="' + esc(b.nom) + '">' +
    '<title>' + esc(b.nom) + '</title><ellipse class="ombre-bot" cx="0" cy="0" rx="' + (vars.length ? Math.round(L * .42) : 38) + '" ry="' + (vars.length ? 14 : 11) + '"/>' + corps +
    '<circle class="voyant" cx="' + (vars.length ? Math.round(L / 2) - 6 : 38) + '" cy="' + (yO - 30) + '" r="10"/>' +
    '<g class="zzz"><text x="30" y="' + (yO - 24) + '" font-size="22" font-weight="900">z</text><text x="44" y="' + (yO - 40) + '" font-size="18" font-weight="900">z</text><text x="56" y="' + (yO - 54) + '" font-size="14" font-weight="900">z</text></g>' +
    '<g class="attend"><circle cx="-52" cy="' + (yO - 26) + '" r="17" fill="#fff" ' + T3 + '/><text x="-52" y="' + (yO - 18) + '" text-anchor="middle" font-size="24" font-weight="900" fill="#e08a00">?</text></g></g></g>';
}
// Tête : SVG exact de l'installation (postes.js, « teteSvg », viewBox 200×200 centrée en 100,100) posé sur le logo géométrique.
// L'image reste cachée tant qu'elle n'est pas chargée ; si elle manque ou échoue, le logo géométrique reste (repli automatique).
function teteDe(b) {
  const logo = tete(b.tete, b.couleur, 26, b.detail);
  if (!b.teteSvg) return logo;
  return '<g class="tete-logo">' + logo + '</g><image class="tete-svg" href="' + esc(b.teteSvg) + '" x="-30" y="-30" width="60" height="60" style="display:none"/>';
}
// Chargement des couches : chaque image se montre une fois chargée ; en cas d'échec elle disparaît et le placeholder reste.
function precharger(img, ok, ko) { const t = new Image(); t.onload = () => { img.__nat = [t.naturalWidth || 1, t.naturalHeight || 1]; poserAncre(img); ok(); }; t.onerror = () => { img.remove(); ko(); }; t.src = img.getAttribute('href'); }
const ETAT_VARIANTE = { travaille: 'travail', repos: 'sommeil', attente: 'attente', pris: 'sommeil' };
function majVarianteSprite(bot) { // variante affichée : accessoire de l'itinérant, marche, état (travail / sommeil / attente), puis « defaut »
  const g = bot && bot.querySelector('.sprite-bot'); if (!g) return;
  const ok = [...g.querySelectorAll('image.var')].filter(i => i.__ok);
  const repli = bot.querySelector('.repli');
  if (!ok.length) { if (g.style.display !== 'none') { g.style.display = 'none'; if (repli) repli.style.display = ''; bot.classList.remove('a-sprite'); } return; }
  const it = bot.closest('.itinerant'), etat = Object.keys(ETAT_VARIANTE).find(c => bot.classList.contains(c));
  const voulu = [it && it.dataset.variante, bot.classList.contains('marche') && 'marche', etat && ETAT_VARIANTE[etat], 'defaut'].filter(Boolean);
  let choix = null; for (const v of voulu) { choix = ok.find(i => i.dataset.var === v); if (choix) break; }
  choix = choix || ok[0];
  if (bot.dataset.variante === choix.dataset.var && g.style.display !== 'none') return; // rien n'a changé
  for (const i of ok) i.style.display = i === choix ? '' : 'none';
  bot.dataset.variante = choix.dataset.var;
  if (g.style.display === 'none') { g.style.display = ''; if (repli) repli.style.display = 'none'; bot.classList.add('a-sprite');
    const perso = bot.closest('.perso'), pid = perso && perso.dataset.poste, po = pid && document.querySelector('.poste[data-poste="' + pid + '"]');
    if (po) po.classList.add('sprite-ok'); } // la chaise du poste se cache : le sprite a la sienne
}
function chargerSprites(racine) {
  const R = racine || document;
  R.querySelectorAll('.sprite-bot').forEach(g => { const bot = g.closest('.bot');
    g.querySelectorAll('image.var').forEach(img => precharger(img, () => { img.__ok = true; majVarianteSprite(bot); }, () => majVarianteSprite(bot))); });
  R.querySelectorAll('image.poste-asset').forEach(img => { const po = img.closest('.poste');
    precharger(img, () => { img.style.display = ''; po.classList.add('asset-ok');
      const z = po.querySelector('.zones-clic'); if (z) { z.style.display = ''; po.querySelector('.poste-repli').style.display = 'none'; } // sinon : objets invisibles mais cliquables
      const sol = document.querySelector('.sol-de-poste[data-poste="' + po.dataset.poste + '"]'); if (sol) sol.style.display = 'none'; }, () => {}); });
  const fonds = [...R.querySelectorAll('image.fond-asset')]; let reste = fonds.length, rate = false;
  fonds.forEach(img => precharger(img, () => { img.style.display = ''; if (--reste === 0 && !rate) { const r = R.querySelector('.fond-repli'); if (r) r.style.display = 'none'; } }, () => { rate = true; reste--; }));
  // Changement d'état ou d'accessoire (classes posées par accueil.js) -> variante du sprite.
  if (!chargerSprites.obs && window.MutationObserver) {
    chargerSprites.obs = new MutationObserver(l => { const vus = new Set(); for (const m of l) { const t = m.target; const bot = t.classList && t.classList.contains('bot') ? t : t.classList && t.classList.contains('itinerant') ? t.querySelector('.bot') : null; if (bot && !vus.has(bot)) { vus.add(bot); majVarianteSprite(bot); } } });
    chargerSprites.obs.observe($('mondeSvg'), { subtree: true, attributes: true, attributeFilter: ['class', 'data-variante'] });
  }
}
function chargerTetes(racine) {
  chargerSprites(racine);
  (racine || document).querySelectorAll('image.tete-svg').forEach(img => {
    const src = img.getAttribute('href'), logo = img.parentNode.querySelector('.tete-logo');
    const test = new Image();
    test.onload = () => { img.style.display = ''; if (logo) logo.style.display = 'none'; };
    test.onerror = () => { img.remove(); }; // repli : le logo reste
    test.src = src;
  });
}
// Accessoires des itinérants (affichés selon data-variante : coffre ou balai).
function accessoires() {
  return '<g class="acc acc-coffre"><path d="M36 -112 v-8 q0 -6 6 -6 h14 q6 0 6 6 v8" fill="none" stroke="' + ENCRE + '" stroke-width="4"/>' +
    '<rect x="22" y="-112" width="54" height="34" rx="5" fill="#e04848" ' + T3 + '/><rect x="22" y="-100" width="54" height="5" fill="#a83232"/><rect x="45" y="-104" width="8" height="10" rx="2" fill="#ffd34d" ' + T3 + ' stroke-width="2"/></g>' +
    '<g class="acc acc-balai"><path d="M30 -190 L58 -18" stroke="#a8642f" stroke-width="7" stroke-linecap="round"/><path d="M42 -26 l32 -6 l14 30 l-50 8z" fill="#ffd34d" ' + T3 + '/>' +
    '<path d="M52 -8 l-2 -14 M62 -10 l-2 -16 M72 -12 l-2 -16" stroke="#c49a1a" stroke-width="2"/></g>';
}
function dessinObjet(o) {
  const cible = o.outil ? ' data-outil="' + o.outil + '"' : o.action ? ' data-action="' + o.action + '"' : '';
  const actif = !!(o.outil || o.action);
  o = Object.assign({}, o, { etiquette: lib('accueil.objet.' + (o.outil || o.action || o.type), o.etiquette) });
  const corps = o.asset ? '<image href="' + esc(o.asset) + '" x="' + -(o.taille ? o.taille[0] : 200) / 2 + '" y="' + -(o.taille ? o.taille[1] : 200) + '" width="' + (o.taille ? o.taille[0] : 200) + '" height="' + (o.taille ? o.taille[1] : 200) + '"/>' : (OBJETS[o.type] || OBJETS.ordinateur)();
  return '<g transform="translate(' + (o.dx || 0) + ' ' + (o.dy || 0) + ')"><g class="objet' + (actif ? ' cliquable' : '') + (o.siege ? ' siege' : '') + '"' + cible + (actif ? ' tabindex="0" role="button" aria-label="' + esc(o.etiquette || o.type) + '"' : '') + '>' +
    '<title>' + esc(o.etiquette || o.type) + '</title><g class="dessin">' + corps + '</g>' +
    (actif && !o.sansEtiquette ? '<g class="etiq"><rect x="' + (-(o.etiquette.length * 6.4 + 22)) + '" y="18" width="' + (o.etiquette.length * 12.8 + 44) + '" height="30" rx="15"/><text x="0" y="39">' + esc(o.etiquette) + '</text></g>' : '') +
    (o.outil ? '<circle class="voyant-outil" data-voyant="' + o.outil + '" cx="' + (o.etiquette.length * 6.4 + 30) + '" cy="33" r="8"/>' : '') + '</g></g>';
}
// ---------- Couches (postes.js, « couches ») : fond, postes, personnages ----------
// Chaque couche a son placeholder (le dessin actuel) ; un asset ne le remplace qu'une fois chargé, couche par couche, sans erreur.
// Ancre : [x, y] en pixels de l'image (origine en haut à gauche, comme les points d'attache de FORMAT-TETES.md) = point posé au sol ;
// absente : bas de l'image, centré. Taille : [largeur, hauteur] en unités du monde (clé « taille » de la disposition).
const COUCHES = P.couches || {};
function postePourCouche(p) { const c = (COUCHES.postes || []).find(x => x.id === p.id); return c || (p.asset ? { asset: p.asset, taille: p.taille } : null); }
function persoPourCouche(b) {
  const c = (COUCHES.personnages || []).find(x => x.cle === b.cle);
  if (c) return c;
  return b.asset ? { asset: b.asset, taille: b.taille } : null; // ancienne forme : bot.asset
}
function imageCouche(cls, src, t, ancre, extra) { // image cachée tant qu'elle n'est pas chargée ; position finale posée au chargement si ancre
  return '<image class="' + cls + '" href="' + esc(src) + '" x="' + -t[0] / 2 + '" y="' + -t[1] + '" width="' + t[0] + '" height="' + t[1] + '"' +
    (ancre ? ' data-ancre="' + ancre[0] + ',' + ancre[1] + '"' : '') + ' preserveAspectRatio="xMidYMax meet" style="display:none"' + (extra || '') + '/>';
}
function poserAncre(img) { // ancre en pixels de l'image -> position dans le monde (taille / taille naturelle)
  const a = img.dataset.ancre; if (!a || !img.__nat) return;
  const [ax, ay] = a.split(',').map(Number), w = +img.getAttribute('width'), h = +img.getAttribute('height');
  const kx = ax <= 1 && ay <= 1 ? w : w / img.__nat[0], ky = ax <= 1 && ay <= 1 ? h : h / img.__nat[1]; // [0..1] : fraction de la taille
  img.setAttribute('x', (-ax * kx).toFixed(1)); img.setAttribute('y', (-ay * ky).toFixed(1));
}
function solPoste(p) {
  if (!p.sol) return '';
  const rx = p.isole ? 230 : 290, ry = p.isole ? 115 : 140;
  return '<g class="sol-de-poste" data-poste="' + p.id + '" transform="translate(' + p.x + ' ' + p.y + ')">' +
    '<ellipse class="sol-poste" cx="0" cy="10" rx="' + rx + '" ry="' + ry + '" fill="' + p.sol + '" stroke="' + nuance(p.sol, -.12) + '"/>' +
    '<ellipse class="lueur-poste" cx="0" cy="-6" rx="' + Math.round(rx * .78) + '" ry="' + Math.round(ry * .7) + '" fill="' + melange(p.sol, varCss('--lueur-couleur', '#fffdf4'), parseFloat(varCss('--lueur-op', '.32'))) + '"/></g>';
}
function meublePoste(p) { // couche « postes » : asset du poste (avec zones cliquables) ou objets placeholders
  const A = postePourCouche(p), sprite = !!persoPourCouche(p.bot || {}) && !!p.bot;
  const objets = (p.objets || []).map(o => ({ y: o.z !== undefined ? o.z : (o.dy || 0), html: dessinObjet(sprite && /^chaise/.test(o.type) ? Object.assign({ siege: true }, o) : o) }))
    .sort((a, c) => a.y - c.y).map(e => e.html).join(''); // z : ordre forcé (ex. papier sur le babillard)
  let s = '<g class="poste' + (p.isole ? ' isole' : '') + '" data-poste="' + p.id + '" data-y="' + p.y + '" transform="translate(' + p.x + ' ' + p.y + ')"><g class="poste-repli">' + objets + '</g>';
  if (A && A.asset) {
    s += imageCouche('poste-asset', A.asset, A.taille || [500, 400], A.ancre);
    if (Array.isArray(A.zoneClic) && A.zoneClic.length) s += '<g class="zones-clic" style="display:none">' + A.zoneClic.map(z => {
      const cible = z.outil ? ' data-outil="' + esc(z.outil) + '"' : z.action ? ' data-action="' + esc(z.action) + '"' : '';
      z = Object.assign({}, z, { etiquette: lib('accueil.objet.' + (z.outil || z.action), z.etiquette) });
      return '<rect class="zone-clic"' + cible + ' x="' + z.x + '" y="' + z.y + '" width="' + z.l + '" height="' + z.h + '" rx="' + (z.r || 14) + '" tabindex="0" role="button" aria-label="' + esc(z.etiquette || z.outil || z.action || '') + '"><title>' + esc(z.etiquette || '') + '</title></rect>';
    }).join('') + '</g>';
  }
  return s + '</g>';
}
function etiquettePoste(p) {
  p = Object.assign({}, p, { nom: lib('accueil.poste.' + p.id, p.nom) });
  return '<g data-poste="' + p.id + '" transform="translate(' + p.x + ' ' + p.y + ')"><g class="nom-poste"><rect x="' + (-(p.nom.length * 6.6 + 24)) + '" y="' + (p.isole ? 112 : 136) + '" width="' + (p.nom.length * 13.2 + 48) + '" height="38" rx="19"/><text x="0" y="' + (p.isole ? 138 : 162) + '">' + esc(p.nom) + '</text></g></g>';
}
function persoPoste(p) { // couche « personnages » : le bot du poste, à sa place au sol (x + dx, y + dy)
  const b = p.bot, y = p.y + (b.dy || 0);
  return '<g class="perso" data-perso="' + esc(b.cle) + '" data-poste="' + p.id + '" data-y="' + y + '">' + dessinBot(Object.assign({}, b, { dx: p.x + (b.dx || 0), dy: y })) + '</g>';
}
// Tri en profondeur isométrique : la scène (postes + personnages) est rangée par y au sol croissant (le plus bas à l'écran devant).
function placerEnProfondeur(el, y) {
  el.dataset.y = y; const sc = el.parentNode; if (!sc) return;
  let n = el.nextElementSibling, p = el.previousElementSibling;
  if (n && +n.dataset.y < y) { while (n && +n.dataset.y < y) n = n.nextElementSibling; sc.insertBefore(el, n); }
  else if (p && +p.dataset.y > y) { while (p && +p.dataset.y > y) p = p.previousElementSibling; sc.insertBefore(el, p ? p.nextElementSibling : sc.firstElementChild); }
}
function dessinZone(z) {
  z = Object.assign({}, z, { titre: lib('accueil.zone.' + z.id, z.titre), liens: z.liens.filter(l => l.outil !== 'chantier' || !z.liens.some(x => x.outil === 'soulforge')).map(l => Object.assign({}, l, { etiquette: lib('accueil.lien.' + (l.outil || l.action), l.etiquette) })) });
  let s = '<g class="zone" data-zone="' + z.id + '" style="transform-origin:' + (z.ancre === 'bas-droite' ? (z.x + z.l) + 'px ' + (z.y + z.h) + 'px' : z.x + 'px ' + z.y + 'px') + '"><rect x="' + z.x + '" y="' + z.y + '" width="' + z.l + '" height="' + z.h + '" rx="40" class="zone-fond"/>' +
    (z.ancre === 'bas-droite' // titre du côté du bord du monde : en vue d'ensemble, la zone grandit vers l'intérieur sans toucher les noms des postes
      ? '<text class="zone-titre" x="' + (z.x + z.l - 36) + '" y="' + (z.y + 66) + '" text-anchor="end">' : '<text class="zone-titre" x="' + (z.x + 36) + '" y="' + (z.y + 66) + '">') + esc(z.titre) + '</text>';
  let y = z.y + 100;
  if (z.rythme) { s += '<g class="rythme" data-action="aide"><rect x="' + (z.x + 36) + '" y="' + y + '" width="' + (z.l - 72) + '" height="54" rx="27"/><circle cx="' + (z.x + 66) + '" cy="' + (y + 27) + '" r="12"/><text x="' + (z.x + 90) + '" y="' + (y + 35) + '">' + esc(tl('accueil.rythme.libelle', { nom: '…' })) + '</text></g>'; y += 74; }
  for (const l of z.liens) {
    const cible = l.outil ? 'data-outil="' + l.outil + '"' : 'data-action="' + l.action + '"';
    s += '<g class="lien cliquable" ' + cible + ' tabindex="0" role="button" aria-label="' + esc(l.etiquette) + '"><rect x="' + (z.x + 36) + '" y="' + y + '" width="' + (z.l - 72) + '" height="56" rx="28"/>' +
      '<text x="' + (z.x + 64) + '" y="' + (y + 37) + '">' + l.icone + '  ' + esc(l.etiquette) + '</text>' + (l.action === 'wishlist' ? '<text class="compte-wl" x="' + (z.x + z.l - 60) + '" y="' + (y + 37) + '" text-anchor="end"></text>' : '') + '</g>';
    y += 68;
  }
  return s + '</g>';
}
function dessinerMonde() {
  if (SC) return dessinerScene(); // scene.js
  // Couche « fond » : placeholder (grande dalle organique, périphérie beige) ; asset unique ou tuiles par-dessus, placeholder caché une fois tout chargé.
  let s = '<g id="couche-fond"><g class="fond-repli">' +
    '<rect class="fond-monde" width="' + MW + '" height="' + MH + '"/>' +
    '<path class="dalle" d="M700 230 C1300 120 2500 110 3000 240 C3380 340 3450 760 3300 1080 C3180 1360 2900 1700 1900 1690 C1100 1700 520 1640 380 1300 C250 980 260 360 700 230z"/>' +
    '<g class="lignes-sol" fill="none"><path d="M500 520 L3250 520 M420 820 L3350 820 M420 1120 L3330 1120 M520 1420 L3150 1420"/></g>' +
    '<path class="ilot" d="M2860 200 C3060 160 3400 220 3440 420 C3470 600 3300 640 3120 620 C2940 600 2820 420 2860 200z" /></g>';
  const F = COUCHES.fond;
  if (F && F.tuiles && F.tuiles.asset) { const c = F.tuiles.colonnes || 1, l = F.tuiles.lignes || 1, tw = MW / c, th = MH / l;
    for (let j = 0; j < l; j++) for (let i = 0; i < c; i++) s += '<image class="fond-asset" href="' + esc(F.tuiles.asset.replace('{col}', i).replace('{lig}', j)) + '" x="' + i * tw + '" y="' + j * th + '" width="' + tw + '" height="' + th + '" preserveAspectRatio="none" style="display:none"/>'; }
  else if (F && F.asset) s += '<image class="fond-asset" href="' + esc(F.asset) + '" x="0" y="0" width="' + MW + '" height="' + MH + '" preserveAspectRatio="none" style="display:none"/>';
  s += '</g><g id="couche-zones">';
  P.zones.forEach(z => { s += dessinZone(z); });
  s += '</g><g id="couche-sols">' + P.postes.map(solPoste).join('') + '</g>';
  // Scène : couche « postes » et couche « personnages » mêlées, triées par y au sol. Itinérants : cachés tant qu'inactifs, re-triés en marchant.
  const scene = [];
  P.postes.forEach(p => { scene.push({ y: p.y, html: meublePoste(p) }); if (p.bot) scene.push({ y: p.y + (p.bot.dy || 0), html: persoPoste(p) }); });
  (P.itinerants || []).forEach(it => { const y = it.trajet ? it.trajet[0][1] : 0;
    scene.push({ y, html: '<g class="itinerant perso" data-iti="' + it.cle + '" data-perso="' + it.cle + '" data-variante="' + (it.defaut || 'coffre') + '" data-y="' + y + '" style="display:none">' + dessinBot(Object.assign({}, it, { dx: 0, dy: 0, accessoires: true })) + '</g>' }); });
  s += '<g id="scene">' + scene.sort((a, c) => a.y - c.y).map(e => e.html).join('') + '</g>';
  s += '<g id="couche-etiquettes">' + P.postes.map(etiquettePoste).join('') + '</g>';
  $('mondeSvg').setAttribute('viewBox', '0 0 ' + MW + ' ' + MH);
  $('mondeSvg').setAttribute('width', MW); $('mondeSvg').setAttribute('height', MH);
  $('mondeSvg').innerHTML = s;
  chargerTetes($('mondeSvg'));
}

// ---------- Caméra ----------
const monde = $('monde'), cameraEl = $('camera');
const cam = { x: 0, y: 0, s: 1 };
const RM = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const vw = () => monde.clientWidth, vh = () => monde.clientHeight;
// Scène 1920 × 1080 : on part de la scène entière (plein écran, bandes sombres si l'écran n'est pas en 16:9), zoom jusqu'à ×3.
const sDefaut = () => SC ? sMin() : Math.sqrt((vw() * vh()) / (MW * MH / 9)); // ≈ 1/9 de la surface visible
const sMin = () => Math.min(vw() / MW, vh() / MH);              // tout le bureau
const sMax = () => sDefaut() * (SC ? 3 : 2.6);
function borner() {
  cam.s = Math.max(sMin(), Math.min(sMax(), cam.s));
  const L = MW * cam.s, H = MH * cam.s;
  cam.x = L <= vw() ? (vw() - L) / 2 : Math.min(0, Math.max(vw() - L, cam.x));
  cam.y = H <= vh() ? (vh() - H) / 2 : Math.min(0, Math.max(vh() - H, cam.y));
}
let repos = 0;
function appliquer() {
  borner();
  cameraEl.style.transform = 'translate3d(' + cam.x.toFixed(1) + 'px,' + cam.y.toFixed(1) + 'px,0) scale(' + cam.s.toFixed(4) + ')';
  cameraEl.classList.add('bouge');
  clearTimeout(repos); repos = setTimeout(auRepos, 200);
}
// Calque GPU seulement pendant un geste (un calque permanent de cette taille se redessine à chaque animation des bots : mesuré plus lent).
// Au repos : rendu net, puis échelle des noms (--k-noms) et vue « loin », jamais pendant un geste (aucun recalcul de style en plein glisser).
let kNoms = 0, reglesNoms = null, nomsEls = null;
function auRepos() {
  sauverCamera();
  const loin = cam.s < sDefaut() * 0.6;
  monde.classList.toggle('loin', loin);
  if (!reglesNoms) { const st = getComputedStyle(document.documentElement); // lus une fois (réglages de accueil.css)
    reglesNoms = { cible: parseFloat(st.getPropertyValue('--nom-poste-min-px')) || 15, taille: parseFloat(st.getPropertyValue('--nom-poste-taille')) || 22, kmax: parseFloat(st.getPropertyValue('--nom-poste-k-max')) || 2.6 }; }
  const k = Math.min(reglesNoms.kmax, Math.max(1, Math.round(reglesNoms.cible / (reglesNoms.taille * cam.s) * 10) / 10));
  // --k-noms posé sur les seules étiquettes (une dizaine) : sur #monde, il invalidait le style de tout le dessin à chaque arrêt.
  if (!nomsEls || !nomsEls.length || !nomsEls[0].isConnected) { nomsEls = [...monde.querySelectorAll('.nom-poste')]; kNoms = 0; }
  if (k !== kNoms) { kNoms = k; for (const e of nomsEls) e.style.setProperty('--k-noms', k); }
  cameraEl.classList.remove('bouge');
}
function centrerSur(wx, wy, s) { cam.s = s; cam.x = vw() / 2 - wx * s; cam.y = vh() / 2 - wy * s; appliquer(); }
function centreMonde() { return { cx: (vw() / 2 - cam.x) / cam.s, cy: (vh() / 2 - cam.y) / cam.s }; }
function sauverCamera() { try { const c = centreMonde(); sessionStorage.setItem('accueil_camera', JSON.stringify({ cx: c.cx, cy: c.cy, f: cam.s / sDefaut() })); } catch (e) { /* rien */ } }
function lireCamera() { try { return JSON.parse(sessionStorage.getItem('accueil_camera') || 'null'); } catch (e) { return null; } }
let anim = 0;
function allerVers(wx, wy, s, ms) { // animation douce de la caméra (centre monde + zoom)
  cancelAnimationFrame(anim); arreterInertie();
  const a = centreMonde(), s0 = cam.s, t0 = performance.now(); ms = RM ? 0 : (ms || 350);
  const pas = t => {
    const k = ms ? Math.min(1, (t - t0) / ms) : 1, e = 1 - Math.pow(1 - k, 3);
    centrerSur(a.cx + (wx - a.cx) * e, a.cy + (wy - a.cy) * e, s0 + (s - s0) * e);
    if (k < 1) anim = requestAnimationFrame(pas);
  };
  anim = requestAnimationFrame(pas);
}
function zoomA(sx, sy, s) { // zoom autour d'un point de l'écran
  s = Math.max(sMin(), Math.min(sMax(), s));
  const wx = (sx - cam.x) / cam.s, wy = (sy - cam.y) / cam.s;
  cam.s = s; cam.x = sx - wx * s; cam.y = sy - wy * s; appliquer();
}
function vueEnsemble() { allerVers(MW / 2, MH / 2, sMin()); }
function vueDefaut() { if (SC) return vueEnsemble(); const p = P.postes.find(x => x.id === P.monde.depart) || P.postes[0]; allerVers(p.x, p.y - 80, sDefaut()); }
function zoomer(f) { zoomA(vw() / 2, vh() / 2, cam.s * f); }

// Gestes : 1 doigt/souris = glisser (inertie légère), 2 doigts = pincer, tap < 8 px = clic, double-tap = zoom.
const ptrs = new Map(); let geste = null, inertie = 0, dernierTap = null;
function arreterInertie() { cancelAnimationFrame(inertie); inertie = 0; }
monde.addEventListener('pointerdown', e => {
  if (e.button > 0) return;
  try { monde.setPointerCapture(e.pointerId); } catch (x) { /* rien */ }
  arreterInertie(); cancelAnimationFrame(anim);
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, cible: e.target });
  if (ptrs.size === 1) geste = { type: 'pan', bouge: false, hist: [{ t: performance.now(), x: e.clientX, y: e.clientY }] };
  else if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; geste = { type: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, s0: cam.s, m: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } }; if (typeof annulerGesteFenetre === 'function') annulerGesteFenetre(); }
});
monde.addEventListener('pointermove', e => {
  const p = ptrs.get(e.pointerId); if (!p || !geste) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
  if (geste.type === 'pan') {
    if (!geste.bouge && Math.hypot(e.clientX - p.x0, e.clientY - p.y0) > 8) { geste.bouge = true; monde.classList.add('glisse'); if (typeof annulerGesteFenetre === 'function') annulerGesteFenetre(); }
    if (geste.bouge) { cam.x += dx; cam.y += dy; appliquer(); geste.hist.push({ t: performance.now(), x: e.clientX, y: e.clientY }); if (geste.hist.length > 8) geste.hist.shift(); }
  } else if (geste.type === 'pinch' && ptrs.size >= 2) {
    const [a, b] = [...ptrs.values()]; const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const s = Math.max(sMin(), Math.min(sMax(), geste.s0 * Math.hypot(a.x - b.x, a.y - b.y) / geste.d0));
    const wx = (geste.m.x - cam.x) / cam.s, wy = (geste.m.y - cam.y) / cam.s; // point du monde sous les doigts
    cam.s = s; cam.x = m.x - wx * s; cam.y = m.y - wy * s; geste.m = m; appliquer();
  }
});
function finPointeur(e) {
  const p = ptrs.get(e.pointerId); if (!p) return; ptrs.delete(e.pointerId);
  if (!geste) return;
  if (geste.type === 'pinch') { // fin d'un pincement : jamais un clic de bureau (bouge=true si un doigt reste, sinon on sort sans tap())
    if (ptrs.size === 1) { const q = [...ptrs.values()][0]; geste = { type: 'pan', bouge: true, hist: [{ t: performance.now(), x: q.x, y: q.y }] }; } else if (!ptrs.size) geste = null; return; }
  if (ptrs.size) return;
  monde.classList.remove('glisse');
  if (!geste.bouge && e.type === 'pointerup') tap(p.cible, e.clientX, e.clientY);
  else if (geste.bouge && !RM) { // inertie légère
    const h = geste.hist, a = h[0], b = h[h.length - 1], dt = Math.max(1, b.t - a.t);
    let vx = (b.x - a.x) / dt, vy = (b.y - a.y) / dt; let t0 = performance.now();
    if (performance.now() - b.t < 80 && Math.hypot(vx, vy) > 0.15) {
      const pas = t => { const d = t - t0; t0 = t; cam.x += vx * d; cam.y += vy * d; appliquer(); const f = Math.pow(0.92, d / 16); vx *= f; vy *= f; if (Math.hypot(vx, vy) > 0.02) inertie = requestAnimationFrame(pas); };
      inertie = requestAnimationFrame(pas);
    }
  }
  geste = null;
}
monde.addEventListener('pointerup', finPointeur);
monde.addEventListener('pointercancel', finPointeur);
monde.addEventListener('wheel', e => {
  e.preventDefault(); arreterInertie();
  if (!e.ctrlKey && Math.abs(e.deltaX) > 0.5) { cam.x -= e.deltaX; cam.y -= e.deltaY; appliquer(); return; } // trackpad à deux doigts : glisser
  const k = e.ctrlKey ? 0.01 : 0.0015; // ctrl = pincement du trackpad
  zoomA(e.clientX, e.clientY, cam.s * Math.exp(-e.deltaY * k));
}, { passive: false });
function tap(cible, x, y) {
  if (typeof consommerTapFenetre === 'function' && consommerTapFenetre()) return; // fenêtre ouverte : ce tap la ferme seulement
  const el = cible && cible.closest ? cible.closest('[data-outil],[data-action],[data-bot]') : null;
  const maintenant = performance.now();
  if (el) { dernierTap = null; return actionMonde(el); }
  if (dernierTap && maintenant - dernierTap.t < 320 && Math.hypot(x - dernierTap.x, y - dernierTap.y) < 30) { // double-tap
    dernierTap = null;
    if (SC) { const wx = (x - cam.x) / cam.s, wy = (y - cam.y) / cam.s; return allerVers(wx, wy, cam.s >= sMax() * 0.98 ? sMin() : Math.min(sMax(), cam.s * 1.8)); }
    // Double-tap tolérant : le poste sous le doigt, sinon le poste le plus proche (même hors du sol, même dans le vide).
    const wx = (x - cam.x) / cam.s, wy = (y - cam.y) / cam.s;
    const poste = cible && cible.closest ? cible.closest('[data-poste]') : null;
    const p = (poste && P.postes.find(q => q.id === poste.dataset.poste)) || posteProche(wx, wy);
    allerVers(p.x, p.y - 80, Math.max(cam.s * 1.4, sDefaut() * 1.5));
    return;
  }
  dernierTap = { t: maintenant, x, y };
}
window.addEventListener('resize', () => { const c = centreMonde(); const f = cam.s / sDefaut(); centrerSur(c.cx, c.cy, f * sDefaut()); });
function posteProche(wx, wy) { let m = null, d = Infinity; for (const p of P.postes) { const k = Math.hypot(p.x - wx, (p.y - 80 - wy) * 1.6); if (k < d) { d = k; m = p; } } return m; }

// ---------- Itinérants : présents seulement quand ils sont actifs ; marchent lentement sur le sol, détour vers l'outil touché ----------
const ITI = new Map(); // cle -> { def, el, x, y, route, i, pauseJusqua, actif, variante, cibleKey }
(P.itinerants || []).forEach(it => ITI.set(it.cle, { def: it, el: null, x: it.trajet[0][0], y: it.trajet[0][1], route: it.trajet.slice(), i: 0, pauseJusqua: 0, actif: false }));
function choisirVariante(it, titre) {
  for (const [nom, v] of Object.entries(it.variantes || {})) { try { if (new RegExp(v.mots, 'iu').test(titre || '')) return v.accessoire || nom; } catch (e) { /* regex invalide : ignorée */ } }
  return it.defaut || 'coffre';
}
function choisirArret(it, titre) { for (const a of it.arrets || []) { try { if (new RegExp(a.mots, 'iu').test(titre || '')) return a; } catch (e) { /* rien */ } } return null; }
// actif : bool ; titre : texte de la tâche (choix de l'accessoire et de l'arrêt) ; variante forcée (mode test).
function majItinerant(cle, actif, titre, variante) {
  const o = ITI.get(cle); if (!o) return;
  o.el = o.el || document.querySelector('.itinerant[data-iti="' + cle + '"]'); if (!o.el) return;
  const arret = actif ? choisirArret(o.def, titre) : null;
  o.el.dataset.variante = variante || choisirVariante(o.def, titre);
  const cleArret = arret ? arret.x + ',' + arret.y : '';
  if (actif && (!o.actif || cleArret !== o.cibleKey)) { // (re)calcule le trajet : boucle du sol, avec un détour vers l'arrêt
    const t = o.def.trajet.map(p => p.slice());
    if (arret) { let k = 0, d = Infinity; t.forEach((p, j) => { const q = Math.hypot(p[0] - arret.x, p[1] - arret.y); if (q < d) { d = q; k = j; } }); t.splice(k + 1, 0, [arret.x, arret.y, 'arret']); }
    o.route = t; o.cibleKey = cleArret;
    if (!o.actif) { o.i = 0; o.x = t[0][0]; o.y = t[0][1]; o.pauseJusqua = 0; }
    if (RM && arret) { o.x = arret.x; o.y = arret.y; }
  }
  o.actif = actif;
  o.el.style.display = actif ? '' : 'none';
  poserItinerant(o);
  if (actif) lancerMarche();
}
function poserItinerant(o) { o.el.setAttribute('transform', 'translate(' + o.x.toFixed(1) + ' ' + o.y.toFixed(1) + ')'); placerEnProfondeur(o.el, Math.round(o.y)); }
let marcheRAF = 0, marcheT = 0;
function lancerMarche() { if (!marcheRAF && !RM) { marcheT = performance.now(); marcheRAF = requestAnimationFrame(pasMarche); } }
function pasMarche(t) {
  marcheRAF = 0;
  const dt = Math.min(0.1, (t - marcheT) / 1000);
  if (dt < 1 / 30 - 0.002) { marcheRAF = requestAnimationFrame(pasMarche); return; } // ~30 i/s : il marche lentement, inutile de redessiner plus
  marcheT = t;
  let encore = false;
  const enPause = document.hidden || (typeof outilCourant !== 'undefined' && outilCourant); // outil affiché : on ne dessine pas le bureau
  for (const o of ITI.values()) {
    if (!o.actif || !o.el) continue; encore = true;
    if (enPause) continue;
    const bot = o.el.querySelector('.bot');
    if (t < o.pauseJusqua) { bot.classList.remove('marche'); continue; }
    const cible = o.route[(o.i + 1) % o.route.length];
    const dx = cible[0] - o.x, dy = cible[1] - o.y, d = Math.hypot(dx, dy), pas = (o.def.vitesse || 55) * dt;
    if (d <= pas) {
      o.x = cible[0]; o.y = cible[1]; o.i = (o.i + 1) % o.route.length;
      o.pauseJusqua = t + (cible[2] === 'arret' ? 9000 : 1500);
    } else { o.x += dx / d * pas; o.y += dy / d * pas; bot.classList.add('marche'); }
    poserItinerant(o);
  }
  if (encore) marcheRAF = requestAnimationFrame(pasMarche);
}
function demarrerCamera() {
  const c = lireCamera();
  if (c && isFinite(c.cx) && isFinite(c.f)) centrerSur(c.cx, c.cy, c.f * sDefaut());
  else if (SC) centrerSur(MW / 2, MH / 2, sMin());
  else { const p = P.postes.find(x => x.id === P.monde.depart) || P.postes[0]; centrerSur(p.x, p.y - 80, sDefaut()); }
}
