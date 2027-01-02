// Calibre les seuils de Genie sur une COPIE de la base (lecture seule) : jamais la vraie taches.db.
//   node Tools/Workshop/Core/calibrer-genie.js <copie.db>
// Positifs : les enfants « fusionnee » de l'import (doublons connus) contre leur parent. Négatifs : chaque tâche ouverte contre les
// autres (sans elle-même, ses enfants ni son parent). Mesure, par seuil : précision et rappel de « même idée ».
'use strict';
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const G = require('./genie.js');

const f = process.argv[2];
if (!f || path.resolve(f).toLowerCase() === path.join(require('./chemins.js').DONNEES_DEFAUT, 'taches.db').toLowerCase()) { console.error('usage : calibrer-genie.js <copie de taches.db> (jamais la vraie base)'); process.exit(2); }
const db = new DatabaseSync(path.resolve(f), { readOnly: true });
const T = db.prepare('SELECT id, projet, titre, details, etat, parent, ligne, priorite, palier, role FROM taches').all().map(t => Object.assign({}, t));
const C = G.corpus(T.map(G.texteTache));
const pool = T.filter(t => t.etat !== 'fusionnee' && t.etat !== 'jetee');
const P = new Map(G.preparer(pool, C).map(p => [p.t.id, p]));
const enfants = T.filter(t => t.etat === 'fusionnee' && t.parent && P.has(t.parent));
const meilleur = (q, exclus) => { let b = null; for (const p of P.values()) { if (p.t.projet !== q.t.projet || exclus.has(p.t.id)) continue; const s = G.score(q, p); if (!b || s > b.s) b = { s, id: p.t.id }; } return b; };
const pos = enfants.map(t => { const q = G.preparer([t], C)[0]; const b = meilleur(q, new Set()); return { attendu: t.parent, id: b.id, s: b.s, sParent: G.score(q, P.get(t.parent)), garde: G.gardeFou(q.texte, P.get(b.id).texte) }; });
const ouvertes = pool.filter(t => G.OUVERTS.includes(t.etat));
const neg = ouvertes.map(t => { const q = P.get(t.id); const ex = new Set([t.id, t.parent].concat(T.filter(x => x.parent === t.id).map(x => x.id))); const b = meilleur(q, ex); return { id: t.id, avec: b && b.id, s: b ? b.s : 0, garde: b ? G.gardeFou(q.texte, P.get(b.id).texte) : '' }; });
console.log('positifs (enfants fusionnés) : ' + pos.length + ' · négatifs (tâches ouvertes) : ' + neg.length + ' · le parent est le meilleur candidat : ' + pos.filter(p => p.id === p.attendu).length + '/' + pos.length);
console.log('seuil  rappel  précision  (VP, FP-mauvais-parent, FP-négatifs)');
const ligneSeuil = (s, f) => { const vp = pos.filter(p => f(p, s) && p.id === p.attendu).length, fpp = pos.filter(p => f(p, s) && p.id !== p.attendu).length, fpn = neg.filter(n => f(n, s)).length;
  return s.toFixed(2) + '   ' + (vp / pos.length).toFixed(2) + '    ' + (vp + fpp + fpn ? (vp / (vp + fpp + fpn)).toFixed(2) : '-') + '       (' + vp + ', ' + fpp + ', ' + fpn + ')'; };
console.log('« même idée » (score seul) :');
for (let s = 0.20; s <= 0.951; s += 0.05) console.log(ligneSeuil(s, (x, t) => x.s >= t));
console.log('fusion AUTOMATIQUE (score + garde-fous : test/fonction, numéros différents) :');
for (let s = 0.40; s <= 0.951; s += 0.05) console.log(ligneSeuil(s, (x, t) => x.s >= t && !x.garde));
// Contradictions (heuristiques) : combien de paires « même sujet » (score >= CONTRADICTION) en lèveraient une ?
{ const S = G.SEUILS.CONTRADICTION, paires = neg.filter(n => n.s >= S), phrase = t => t.split(/\s[;:]\s|\.\s/).slice(0, 2).join(' : ').slice(0, 220), k = paires.filter(n => G.contradictions(phrase(P.get(n.id).texte), P.get(n.avec).texte).length);
  console.log('contradiction (seuil ' + S + ') : ' + k.length + '/' + paires.length + ' paires ouvertes du même sujet en lèveraient une (souhait = début de la tâche, une phrase)'); 
  if (process.argv.includes('--contradictions')) for (const n of k.slice(0, 12)) console.log('  ' + n.id + ' ~ ' + n.avec + ' : ' + G.contradictions(phrase(P.get(n.id).texte), P.get(n.avec).texte).map(x => x.detail).join(' ; ')); }
console.log('seuils choisis : ' + JSON.stringify(G.SEUILS));
if (process.argv.includes('--details')) {
  console.log('\npositifs (score parent, meilleur) :'); for (const p of pos.sort((a, b) => a.s - b.s)) console.log('  ' + p.s.toFixed(3) + ' ' + (p.id === p.attendu ? 'ok ' : 'NON ' + p.id + ' au lieu de ') + p.attendu + ' (parent ' + p.sParent.toFixed(3) + ')');
  console.log('\nnégatifs les plus hauts :'); for (const n of neg.sort((a, b) => b.s - a.s).slice(0, 15)) console.log('  ' + n.s.toFixed(3) + ' ' + n.id + ' ~ ' + n.avec);
}
if (process.argv.includes('--paires')) {
  const s0 = +process.argv[process.argv.indexOf('--paires') + 1] || 0.5, vu = new Set(), txt = id => G.texteTache(T.find(t => t.id === id)).slice(0, 150);
  console.log('\nPaires >= ' + s0 + ' (à juger à la main) :');
  for (const n of neg.filter(n => n.s >= s0).sort((a, b) => b.s - a.s)) { const k = [n.id, n.avec].sort().join('|'); if (vu.has(k)) continue; vu.add(k); console.log('  ' + n.s.toFixed(3) + '\n    ' + n.id + ' : ' + txt(n.id) + '\n    ' + n.avec + ' : ' + txt(n.avec)); }
  for (const p of pos.filter(p => p.s >= s0 && p.id !== p.attendu)) console.log('  MAUVAIS PARENT ' + p.s.toFixed(3) + ' -> ' + p.id + ' au lieu de ' + p.attendu);
}
