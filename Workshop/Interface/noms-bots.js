// Noms et rôles des bots affichés par l'Accueil (T-000760) : lus dans la table bots de taches.db (registre de Genie), plus dans
// postes.js, qui ne garde que les positions et le visuel. Nom affiché = le nom du bot, tirets en espaces, majuscule à chaque mot
// (« mon-bot » -> « Mon Bot ») ; rôle = son rôle unique (charge:<projet> | specialiste:<specialite>), vide pour un ouvrier.
// Un poste dont le bot n'est pas (encore) inscrit garde un nom tiré de sa clé. Utilisé par serveur.js (postes.js servi à la page,
// BOTS_DEFAUT) et observateur.js. La base est celle de taches.js (GROK_TACHES_DB pour les tests).
'use strict';
// Remplit nom, alias, role et palier de chaque bot de POSTES (scène, postes, itinérants) depuis N = { <nom>: { role, palier } }.
// Fonction autonome : elle est aussi envoyée telle quelle à la page (script()), d'où le nom affiché recalculé ici.
function completer(P, N) {
  if (!P) return P;
  N = N || {};
  const affiche = n => String(n || '').split(/[-_\s]+/).filter(Boolean).map(m => m[0].toUpperCase() + m.slice(1)).join(' ');
  const poser = (o, cle) => { const x = N[cle] || {}; o.nom = affiche(cle); o.alias = [o.nom, cle]; o.role = x.role || ''; o.palier = x.palier || ''; };
  for (const e of (P.scene && P.scene.elements) || []) if (e.bot) poser(e.bot, e.id);
  for (const p of P.postes || []) if (p.bot) poser(p.bot, p.bot.cle);
  for (const it of P.itinerants || []) poser(it, it.cle);
  return P;
}
// Bots inscrits : { <nom>: { role, palier } }. Base illisible ou sans table bots : {}.
function table() {
  const N = {};
  try { for (const r of require('../Core/taches.js').ouvrir().prepare('SELECT nom, palier, role FROM bots').all()) N[r.nom] = { role: r.role || '', palier: r.palier || '' }; }
  catch (e) { /* pas de table bots : noms tirés des clés */ }
  return N;
}
// Script ajouté à postes.js quand l'Accueil le sert : la page reçoit les noms et rôles de la base.
function script(N) { return '\n;(' + completer.toString() + ')(window.POSTES, ' + JSON.stringify(N || table()) + ');\n'; }

module.exports = { completer, table, script };
