'use strict';
// Noms, rôles, bureaux et apparences des bots affichés par l'Accueil : lus uniquement dans la table bots de taches.db.
// La disposition ne fournit que les positions et le décor des bureaux.
function completer(P, N) {
  if (!P) return P;
  N = N || {};
  const affiche = n => String(n || '').split(/[-_\s]+/).filter(Boolean).map(m => m[0].toUpperCase() + m.slice(1)).join(' ');
  const parBureau = {};
  for (const [nom, x] of Object.entries(N)) {
    if (x && x.bureau) parBureau[x.bureau] = Object.assign({ nom }, x);
  }
  const poser = (o, cle, x) => {
    x = x || N[cle] || {};
    o.cle = cle;
    o.nom = affiche(cle);
    o.alias = [o.nom, cle];
    o.role = x.role || '';
    o.palier = x.palier || '';
  };
  const elements = (P.scene && P.scene.elements) || [];
  const visible = (e, occ) => occ && (occ.actif !== false || (e && !e.libre));
  for (const e of elements) {
    if (!e.bot) continue;
    const occ = parBureau[e.id];
    // Les anciens personnages inactifs d'une pièce personnelle y restent visibles.
    if (visible(e, occ)) {
      e.occupe = true;
      e.apparence = occ.apparence || '';
      poser(e.bot, occ.nom, occ);
    } else {
      e.occupe = false;
      e.apparence = '';
      e.bot.cle = '';
      e.bot.nom = '';
      e.bot.alias = [];
      e.bot.role = '';
      e.bot.palier = '';
    }
  }
  for (const p of P.postes || []) if (p.bot) poser(p.bot, p.bot.cle);
  for (const it of P.itinerants || []) poser(it, it.cle);
  return P;
}
function table() {
  const N = {};
  try {
    for (const r of require('../Core/taches.js').ouvrir().prepare('SELECT nom, palier, role, bureau, apparence, actif FROM bots').all()) {
      N[r.nom] = { role: r.role || '', palier: r.palier || '', bureau: r.bureau || null, apparence: r.apparence || null, actif: r.actif !== 0 };
    }
  } catch (e) { /* pas de table bots : aucun inscrit */ }
  return N;
}
function script(N) { return '\n;(' + completer.toString() + ')(window.POSTES, ' + JSON.stringify(N || table()) + ');\n'; }
module.exports = { completer, table, script };
