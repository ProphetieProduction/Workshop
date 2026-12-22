// Fournisseur LOCAL réel du Jukebox (palier 2) : synthèse procédurale gratuite, Node seul, aucun réseau, aucune clé.
// Boucles d'ambiance (nappe, drone, pluie, vent, pouls) et effets (clic, bip, whoosh, impact) choisis par les mots du prompt.
// WAV PCM 16 bits mono 22,05 kHz. Les ambiances bouclent sans coupure (fréquences calées sur un nombre entier de cycles).
// Enregistré par serveur.js via four.enregistrer() (même interface que les autres adaptateurs de ../noyau/fournisseurs.js).
'use strict';

function wav16(s, sr) {
  const n = s.length, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(s[i] * 32767))), 44 + i * 2);
  return b;
}

const SR = 22050, jobs = new Map();
let seq = 0;
const duree = d => Math.min(30, Math.max(1, Number(d.duree) || 8));
const MOTS = [
  ['pluie', /pluie|rain|orage|storm/i], ['vent', /vent|wind|brise/i], ['drone', /drone|sombre|dark|tension|menace|espace|space/i],
  ['pouls', /puls|rythm|beat|techno|action|combat|course|chase/i], ['clic', /clic|click|menu|bouton|button|\bui\b/i],
  ['bip', /bip|beep|alerte|alert|alarm/i], ['whoosh', /whoosh|swish|passage|transition/i],
  ['impact', /impact|explos|coup|hit|boom|porte|door/i], ['nappe', /nappe|pad|ambi|calme|calm|doux|soft|chill/i]];
const EFFETS = new Set(['clic', 'bip', 'whoosh', 'impact']);
const choisir = d => { const t = String(d.prompt || ''); const m = MOTS.find(x => x[1].test(t)); return m ? m[0] : 'nappe'; };
function rng(seed) { let x = (seed >>> 0) || 1; return () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; }; }
const hash = s => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };

function synth(type, du, seed, bpm) {
  const effet = EFFETS.has(type);
  if (effet) du = Math.min(du, type === 'clic' ? 0.25 : type === 'bip' ? 0.6 : 2.5);
  const n = Math.round(SR * du), s = new Float32Array(n), R = rng(seed), TAU = 2 * Math.PI;
  const cyc = f => Math.max(1, Math.round(f * du)) / du;
  const base = [110, 130.81, 146.83, 164.81, 98][seed % 5];
  if (type === 'nappe' || type === 'drone') {
    const rap = type === 'nappe' ? [1, 1.25, 1.5, 2] : [0.5, 0.75, 1, 1.0595];
    const fr = rap.map((r, i) => cyc(base * r * (1 + (i - 1.5) * 0.002))), lfo = cyc(0.5);
    for (let i = 0; i < n; i++) {
      const t = i / SR; let v = 0;
      fr.forEach((f, k) => { v += Math.sin(TAU * f * t + k) * (0.5 + 0.5 * Math.sin(TAU * lfo * t + k * 1.7)); });
      s[i] = v * (type === 'nappe' ? 0.14 : 0.18);
    }
  } else if (type === 'pluie' || type === 'vent') {
    let lp = 0, lp2 = 0;
    const k = type === 'pluie' ? 0.55 : 0.03, lfo = cyc(0.25);
    for (let i = 0; i < n; i++) {
      lp += k * ((R() * 2 - 1) - lp); lp2 += 0.3 * (lp - lp2);
      const m = type === 'vent' ? 0.6 + 0.4 * Math.sin(TAU * lfo * i / SR) : 1;
      s[i] = (type === 'pluie' ? lp * 0.6 + (R() < 0.004 ? (R() - 0.5) * 0.8 : 0) : lp2 * 6) * m * 0.5;
    }
    const x = Math.min(Math.floor(n / 4), SR); // fondu croisé de fin : boucle sans couture
    for (let i = 0; i < x; i++) { const a = i / x; s[i] = s[i] * a + s[n - x + i] * (1 - a); }
  } else if (type === 'pouls') {
    const pas = 60 / Math.max(60, Math.min(180, bpm || 110)), nb = Math.max(1, Math.round(du / pas)), L = du / nb;
    for (let b = 0; b < nb; b++) {
      const o = Math.round(b * L * SR);
      for (let i = 0; i < Math.min(n - o, Math.round(SR * 0.35)); i++) {
        const t = i / SR, e = Math.exp(-t * 12);
        s[o + i] += Math.sin(TAU * (60 + 90 * Math.exp(-t * 30)) * t) * e * 0.7 + (b % 2 ? Math.sin(TAU * base * 2 * t) * e * 0.15 : 0);
      }
    }
  } else if (type === 'clic') {
    for (let i = 0; i < n; i++) { const t = i / SR; s[i] = (Math.sin(TAU * 1800 * t) * 0.6 + (R() - 0.5) * 0.3) * Math.exp(-t * 60); }
  } else if (type === 'bip') {
    for (let i = 0; i < n; i++) { const t = i / SR, e = Math.min(1, t * 200, (du - t) * 40); s[i] = Math.sin(TAU * (t < du / 2 ? 880 : 1175) * t) * 0.4 * Math.max(0, e); }
  } else if (type === 'whoosh') {
    let lp = 0;
    for (let i = 0; i < n; i++) { const p = i / SR / du; lp += (0.02 + 0.5 * Math.sin(Math.PI * p)) * ((R() * 2 - 1) - lp); s[i] = lp * Math.sin(Math.PI * p) * 1.6; }
  } else { // impact
    let lp = 0;
    for (let i = 0; i < n; i++) { const t = i / SR; lp += 0.1 * ((R() * 2 - 1) - lp); s[i] = (Math.sin(TAU * (45 + 80 * Math.exp(-t * 14)) * t) * 0.8 + lp * 0.5) * Math.exp(-t * 3.5); }
  }
  let pic = 0;
  for (let i = 0; i < n; i++) pic = Math.max(pic, Math.abs(s[i]));
  if (pic > 0) for (let i = 0; i < n; i++) s[i] *= 0.8 / pic;
  if (effet) for (let i = 0; i < Math.min(40, n); i++) s[i] *= i / 40;
  return { wav: wav16(s, SR), duree: n / SR, boucle: !effet && type !== 'pouls' };
}

module.exports = {
  id: 'local', get nom() { return require('../../../Workshop/Core/langue/serveur.js').t('fournisseurs.local'); }, alias: [],
  capacites: () => ({ outils: ['musique'], formats: ['wav'], options: { variantes: 4, stems: false, duree_max_s: 30, types: MOTS.map(m => m[0]) }, simule: false, local: true, gratuit: true }),
  solde: () => ({ solde: null, unite: 'gratuit', jours: null, expiration: '', reserve: 0 }),
  estimer_cout: d => { const t = require('../../../Workshop/Core/langue/serveur.js').t; return { credits: 0, unite: t('fournisseurs.gratuit'), detail: t('fournisseurs.localDetail', { x: choisir(d), n: duree(d) }) }; },
  lancer: d => { const id = 'loc-' + Date.now().toString(36) + '-' + (++seq); jobs.set(id, { d }); return { id }; },
  etat: id => { if (!jobs.has(id)) throw new Error('travail inconnu'); return { etat: 'pret', progression: 1 }; },
  recuperer: id => {
    const j = jobs.get(id); if (!j) throw new Error('travail inconnu');
    const d = j.d, type = choisir(d), du = duree(d), h = hash(d.prompt || type), f = [];
    for (let v = 0; v <= Math.min(4, d.variantes | 0); v++) {
      const r = synth(type, du, h + v * 7919, Number(d.bpm));
      f.push({ nom: 'local-' + type + '-' + id + (v ? '-v' + v : '') + '.wav', base64: r.wav.toString('base64'), role: v ? 'variante' : 'principal', duree: Math.round(r.duree * 100) / 100 });
    }
    return { fichiers: f, cout: 0 };
  },
  _synth: synth, _choisir: choisir,
};
