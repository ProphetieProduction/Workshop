// Statut de chaque bot : sa face dans l'Accueil (éveillé / endormi, bulle) et son post-it dans la liste de tâches.
// UNE seule dérivation, côté serveur, depuis taches.db seulement : passes vivantes, tâches et questions. Aucun fichier JSON, aucune ambiance.
// La règle (états fermés : travaille, attente, repos) est dans noyau/etats.js : ET.STATUT_BOT.depuis(etats, nQuestions, nPasses).
// Servi par : Accueil GET /api/statuts-bots, /api/bureau et /api/flux (champ etat des bots) .
//   node Tools/Workshop/Core/statut-bots.js [--json]      (l'état réel de chaque bot, lu dans la base)
// Test : node Tools/Workshop/Core/test-statut-bots.js (base temporaire).
'use strict';
const ET = require('./etats.js');
const TB = require('./taches.js');
const S = ET.STATUT_BOT, TA = ET.TACHE, QU = ET.QUESTION, QUESTION_BOT = ET.TYPE_QUESTION.BOT;
const AUTEUR_ATELIER = 'atelier'; // questions publiées par l'observateur de l'Accueil : pas un bot
const coupe = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const ligne = t => ({ id: t.id, texte: coupe(t.titre, 160), projet: t.projet || '', note: coupe(t.note, 160) });

// Fonction pure : taches = lignes de la table taches (pris_par, role, etat, ...), questions = lignes de la table questions.
// presence (facultatif) = { passes: { <bot>: [passes vivantes] } (taches.js passesVivantes), bots: clés à juger même sans tâche,
//   roles: { <rôle unique>: <bot> } (table bots) }. Une tâche compte pour le bot qui la tient (pris_par), sinon pour le bot de son
//   rôle unique ; une tâche de palier que personne ne tient encore n'est à personne (T-000760 : une tâche ne porte plus un nom de bot).
const botDeTache = (t, roles) => String(t.pris_par || (t.role && roles && roles[t.role]) || '').toLowerCase();
// Une passe ouverte = au travail (etats.js STATUT_BOT.depuis) ; sans passe connue, aucun bot ne travaille.
// T-000869 : sauf une réservation ou une réception HTTP sans prise confirmée. presence.phases = taches.js phasesVivantes() ;
// une passe « reservation » ou « reception » ne compte pas comme travail, et l'état réel est donné dans phase / phaseLibelle.
function deriver(taches, questions, presence) {
  const res = {};
  const de = k => res[k] || (res[k] = { statut: S.REPOS, enCours: [], bloquees: [], questions: [], finies: [], aFaire: 0, etats: [] });
  const roles = (presence || {}).roles || {};
  for (const t of taches || []) {
    const k = botDeTache(t, roles); if (!k) continue;
    const b = de(k); b.etats.push(t.etat);
    if (t.etat === TA.EN_COURS) b.enCours.push(ligne(t));
    else if (t.etat === TA.BLOQUEE) b.bloquees.push(ligne(t));
    else if (t.etat === TA.FINIE) b.finies.push(Object.assign(ligne(t), { fin: t.fin || '', maj: t.maj || '' }));
    else if (TA.OUVERTS.includes(t.etat)) b.aFaire++;
  }
  for (const q of questions || []) {
    if (q.etat !== QU.OUVERTE || q.type !== QUESTION_BOT) continue;
    const k = String(q.bot || '').toLowerCase(); if (!k || k === AUTEUR_ATELIER) continue;
    de(k).questions.push({ id: q.id, texte: coupe(q.texte, 160), tache: q.tache || '' });
  }
  const P = presence || {}, passes = P.passes || {};
  for (const k of (P.bots || []).concat(Object.keys(passes))) de(String(k).toLowerCase());
  const quand = x => String(x.fin || x.maj || '');
  for (const k of Object.keys(res)) {
    const b = res[k];
    b.finies.sort((x, y) => quand(y) < quand(x) ? -1 : quand(y) > quand(x) ? 1 : 0); // la plus récente d'abord
    for (const f of b.finies) { delete f.fin; delete f.maj; }
    const L = passes[k] || [];
    b.passes = L.map(x => ({ id: x.id, tache: x.tache, debut: x.debut, bail: x.bail }));
    const PH = (P.phases || {})[k] || [];
    const phaseDe = x => (PH.find(y => y.passe === x.id) || null);
    b.passes = b.passes.map(x => { const ph = phaseDe(x); return ph ? Object.assign(x, { phase: ph.phase, phaseLibelle: ph.libelle }) : x; });
    const travail = PH.length ? L.filter(x => { const ph = phaseDe(x); return !ph || ph.auTravail; }).length : L.length;
    b.statut = S.depuis(b.etats, b.questions.length, travail);
    b.contact = P.contacts?.[k]?.quand || '';
    const signal = Math.max(Date.parse(b.contact) || 0, ...L.map(p => Date.parse(p.debut) || 0));
    b.inactif = !!(P.publique && L.length && signal && Date.now() - signal >= 15 * 60000);
    // Une réservation reste valide même quand le dernier signe de vie date.
    if (b.inactif) {
      b.statut = S.ATTENTE;
      b.phase = 'reservation';
      b.phaseLibelle = require('./langue/serveur').lire() === 'fr' ? 'Réservation sans contact récent' : 'Reserved, no recent contact';
    }
    const principale = PH.find(y => y.auTravail) || PH[0] || null;
    if (principale && !b.inactif) { b.phase = principale.phase; b.phaseLibelle = principale.libelle; }
    if (principale && !principale.auTravail && b.statut === S.REPOS) b.statut = S.ATTENTE; // réservée ou reçue : ni « au travail » ni « au repos »
    Object.assign(b, { nEnCours: b.enCours.length, nBloquees: b.bloquees.length, nQuestions: b.questions.length, nFinies: b.finies.length });
    delete b.etats;
  }
  return res;
}
// Rôles uniques -> bot (table bots de taches.db). Base sans table bots : aucun.
function rolesBots() {
  const R = {};
  try { for (const r of TB.ouvrir().prepare('SELECT nom, role FROM bots WHERE role IS NOT NULL AND actif = 1').all()) R[r.role] = r.nom; } catch (e) { /* pas de table bots */ }
  return R;
}
// Lecture de la base : tâches vivantes (ouvertes + finies), questions ouvertes, passes vivantes, rôles des bots.
// opts.bots : toutes les clés à juger (un bot sans tâche doit aussi recevoir sa face).
function statuts(opts) {
  opts = opts || {};
  const L = TB.liste({ etat: TA.VIVANTS.join(',') });
  let phases = {}; try { phases = TB.phasesVivantes(); } catch (e) { phases = {}; }
  return deriver(L, TB.questions({ ouvertes: true }), { passes: TB.passesVivantes(), phases, contacts: TB.contacts(), publique: require('./installation').publique, bots: opts.bots || [], roles: rolesBots() });
}
const VIDE = () => ({ statut: S.REPOS, enCours: [], bloquees: [], questions: [], finies: [], aFaire: 0, nEnCours: 0, nBloquees: 0, nQuestions: 0, nFinies: 0 });
function de(map, cle) { return (map && map[String(cle || '').toLowerCase()]) || VIDE(); }

// ---------- Lignes de la wishlist et tâches du palier : statut et bot depuis la base ----------
// Une ligne (WISHLIST.md, paliers.json) trouve sa tâche par sa clé de souhait (K.cle : id propre, sinon empreinte du texte) ou son id.
// Statut affiché = la case que wishlist-md.js écrit pour cet état (ET.MARQUE_WISHLIST.depuis) : en cours / bloquée -> « cours »,
// finie / validée -> « fait », sinon « afaire ». Le bot n'est donné QUE pour « cours » (le bot qui la tient : pris_par). Sans tâche : jamais « cours », jamais de bot.
const K = require('./cle-wishlist.js');
const LIGNE = { '~': 'cours', x: 'fait', ' ': 'afaire' }; // vocabulaire des lignes de la liste de tâches (case de WISHLIST.md)
function indexSouhaits(lignes) {
  const m = new Map(), poser = (k, t) => { k = String(k || ''); if (k && !m.has(k)) m.set(k, t); };
  for (const t of lignes || []) { poser(t.cle, t); poser(t.id, t); poser(K.idPropre(t.ligne || t.titre), t); }
  return m;
}
function ligneDepuisBase(item, idx) {
  const t = (idx && (idx.get(K.cle(item || {})) || (item && item.id && idx.get(String(item.id))))) || null;
  if (!t) return { tache: '', etat: '', statut: item && item.fait ? LIGNE.x : LIGNE[' '], bot: '' };
  const statut = LIGNE[ET.MARQUE_WISHLIST.depuis(t.etat)] || LIGNE[' '];
  return { tache: t.id, etat: t.etat, statut, bot: statut === LIGNE['~'] ? String(t.pris_par || '') : '' };
}
function souhaits() { return indexSouhaits(TB.tableau()); }

module.exports = { deriver, statuts, rolesBots, botDeTache, de, VIDE, indexSouhaits, ligneDepuisBase, souhaits, LIGNE };

if (require.main === module) {
  try {
    const m = statuts();
    if (process.argv.includes('--json')) { console.log(JSON.stringify(m, null, 1)); process.exit(0); }
    for (const k of Object.keys(m).sort()) { const b = m[k];
      console.log(k.padEnd(14) + (b.phase && b.statut !== S.TRAVAILLE && ['reservation', 'reception'].includes(b.phase) ? b.phaseLibelle : S.nomDe(b.statut)).padEnd(12) + ' en cours ' + b.nEnCours + ', bloquées ' + b.nBloquees + ', questions ' + b.nQuestions + ', finies ' + b.nFinies + ', à faire ' + b.aFaire); }
  } catch (e) { console.error('Erreur : taches.db : ' + e.message); process.exit(1); }
}