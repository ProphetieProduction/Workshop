'use strict';
// T-000864 (mandat T-000861) : capacités d'un bot SELON LE MODE D'APPEL.
// Cas témoin : l'assistant sait créer un bot en conversation, mais pas dans son réveil webhook ; il a bloqué ce réveil après
// l'avoir reçu. Un webhook présent ne prouve donc aucun pouvoir.
// Modes d'appel : conversation (le bot parle avec Proprietaire ou un autre bot, hors horloge), webhook (réveil de l'horloge de Genie),
// codex (exécution locale lancée par l'horloge). Genie n'appelle un bot que par webhook ou codex, selon bots.execution.
// Une capacité n'est acquise pour un mode que si elle est DÉCLARÉE VÉRIFIÉE pour ce bot et ce mode. Absente, déclarée non vérifiée,
// retirée, mode inconnu ou profil (bot) inconnu : pas capable.
// Tables créées au premier besoin, sans changer user_version (comme contacts, passes) :
//   capacites_appel   (bot, mode, capacite, verifie, declare_par, quand)
//   exigences_appel   (tache -> capacite exigée)
//   demandes_capacite (demande persistante à l'assistant personnel quand aucune voie d'appel vérifiée n'existe ; une seule ouverte
//                      par tâche et capacité)
// Stockage et lecture seulement : genie.js (planifier, tic) décide de l'envoi. Rien ici n'écrit bots, rôles, paliers ou inscriptions.
const MODES = Object.freeze(['conversation', 'webhook', 'codex']);
const MODES_ENVOI = Object.freeze(['webhook', 'codex']); // modes par lesquels l'horloge de Genie appelle un bot
const ETIQUETTE = /^[a-z0-9][a-z0-9:._-]{0,59}$/;
const I = () => require('./taches.js')._interne;
const erreur = (m, statut) => Object.assign(new Error(m), { statut: statut || 400, code_sortie: statut === 404 ? 4 : 2 });

const existe = (db, nom) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(nom);
function assurer(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS capacites_appel (
    bot TEXT NOT NULL, mode TEXT NOT NULL, capacite TEXT NOT NULL, verifie INTEGER NOT NULL,
    declare_par TEXT, quand TEXT NOT NULL, PRIMARY KEY (bot, mode, capacite));
  CREATE TABLE IF NOT EXISTS exigences_appel (
    tache TEXT PRIMARY KEY, capacite TEXT NOT NULL, declare_par TEXT, quand TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS demandes_capacite (
    id INTEGER PRIMARY KEY AUTOINCREMENT, tache TEXT NOT NULL, capacite TEXT NOT NULL, assistant TEXT NOT NULL,
    raison TEXT, cree TEXT NOT NULL, resolue TEXT);
  CREATE UNIQUE INDEX IF NOT EXISTS demandes_capacite_ouverte ON demandes_capacite(tache, capacite) WHERE resolue IS NULL;`);
}
const cleBot = n => I().botCle(String(n || '').trim());
function etiquette(v, quoi) {
  const s = String(v === undefined || v === null ? '' : v).trim().toLowerCase();
  if (!ETIQUETTE.test(s)) throw erreur(quoi + ' : étiquette invalide « ' + s + ' » (minuscules, chiffres, « : . _ - », 60 car. au plus)');
  return s;
}
function modeValide(v) {
  const s = String(v || '').trim().toLowerCase();
  if (!MODES.includes(s)) throw erreur('mode d\'appel inconnu « ' + s + ' » (permis : ' + MODES.join(', ') + ')');
  return s;
}
// Mode par lequel l'horloge appelle ce bot : codex si bots.execution = codex, sinon webhook. Jamais la conversation.
const modeEnvoi = b => (b && b.execution === 'codex' ? 'codex' : 'webhook');

// Déclarer une capacité d'un bot pour un mode. verifie=false : déclarée non vérifiée (donc pas capable). Ne touche pas à l'inscription.
function declarer(bot, mode, capacite, opt) {
  opt = opt || {};
  const db = I().ouvrir(), b = cleBot(bot), m = modeValide(mode), c = etiquette(capacite, 'capacité');
  if (!b) throw erreur('bot requis');
  const verifie = opt.verifie === undefined ? true : !!opt.verifie;
  assurer(db);
  db.prepare(`INSERT INTO capacites_appel (bot, mode, capacite, verifie, declare_par, quand) VALUES (?,?,?,?,?,?)
    ON CONFLICT(bot, mode, capacite) DO UPDATE SET verifie = excluded.verifie, declare_par = excluded.declare_par, quand = excluded.quand`)
    .run(b, m, c, verifie ? 1 : 0, opt.qui ? String(opt.qui) : null, I().maintenant());
  return { bot: b, mode: m, capacite: c, verifie };
}
// Capacité exigée par une tâche ; capacite vide ou null : plus d'exigence.
function exiger(tache, capacite, opt) {
  opt = opt || {};
  const db = I().ouvrir(), t = I().trouver(db, String(tache || '').trim());
  assurer(db);
  if (capacite === undefined || capacite === null || String(capacite).trim() === '') {
    db.prepare('DELETE FROM exigences_appel WHERE tache = ?').run(t.id);
    return { tache: t.id, capacite: null };
  }
  const c = etiquette(capacite, 'capacité');
  db.prepare(`INSERT INTO exigences_appel (tache, capacite, declare_par, quand) VALUES (?,?,?,?)
    ON CONFLICT(tache) DO UPDATE SET capacite = excluded.capacite, declare_par = excluded.declare_par, quand = excluded.quand`)
    .run(t.id, c, opt.qui ? String(opt.qui) : null, I().maintenant());
  return { tache: t.id, capacite: c };
}

// Vue chargée une fois par plan. Tables absentes : aucune exigence, comportement inchangé.
function charger(db) {
  const exigences = new Map(), verifiees = new Set(), profils = new Set();
  if (existe(db, 'exigences_appel')) for (const r of db.prepare('SELECT tache, capacite FROM exigences_appel').all()) exigences.set(r.tache, r.capacite);
  if (exigences.size) {
    if (existe(db, 'capacites_appel')) for (const r of db.prepare('SELECT bot, mode, capacite FROM capacites_appel WHERE verifie = 1').all())
      verifiees.add(r.bot + '|' + r.mode + '|' + r.capacite);
    for (const r of db.prepare('SELECT nom FROM bots').all()) profils.add(r.nom);
  }
  const exigence = t => exigences.get(typeof t === 'string' ? t : t.id) || null;
  // Le bot, appelé par l'horloge (son mode d'envoi), a-t-il la capacité exigée par la tâche, vérifiée pour ce mode ?
  const capable = (b, t) => {
    const c = exigence(t);
    if (!c) return true;
    if (!b || !b.inscrit || !profils.has(b.nom)) return false; // profil inconnu
    return verifiees.has(b.nom + '|' + modeEnvoi(b) + '|' + c);
  };
  // Modes où ce bot a cette capacité vérifiée (lecture, pour expliquer une orientation).
  const modesVerifies = (nom, c) => MODES.filter(m => verifiees.has(nom + '|' + m + '|' + c));
  return { exigences, exigence, capable, modesVerifies, vide: !exigences.size };
}

// Une voie d'appel vérifiée existe-t-elle parmi les bots que l'adresse de la tâche autorise (même occupés) ?
// candidats : bots autorisés par l'adresse ; vue : charger(db).
function voieVerifiee(vue, t, candidats) {
  return (candidats || []).find(b => b && b.actif && vue.capable(b, t)) || null;
}

// Enregistre UNE demande persistante à l'assistant personnel pour (tâche, capacité). Déjà ouverte : rien de nouveau.
function demanderAssistant(db, tache, capacite, raison) {
  assurer(db);
  const assistant = require('./responsabilites.js').nomAssistant();
  const avant = db.prepare('SELECT * FROM demandes_capacite WHERE tache = ? AND capacite = ? AND resolue IS NULL').get(tache, capacite);
  if (avant) return { demande: avant, nouvelle: false };
  db.prepare('INSERT OR IGNORE INTO demandes_capacite (tache, capacite, assistant, raison, cree) VALUES (?,?,?,?,?)')
    .run(tache, capacite, assistant, raison ? String(raison).slice(0, 500) : null, I().maintenant());
  const d = db.prepare('SELECT * FROM demandes_capacite WHERE tache = ? AND capacite = ? AND resolue IS NULL').get(tache, capacite);
  return { demande: d, nouvelle: !avant && !!d };
}
// Demandes ouvertes dont la tâche n'est plus ouverte, ou n'exige plus cette capacité, ou a trouvé une voie : résolues.
function resoudreDemande(db, tache, capacite) {
  if (!existe(db, 'demandes_capacite')) return 0;
  return db.prepare('UPDATE demandes_capacite SET resolue = ? WHERE tache = ? AND capacite = ? AND resolue IS NULL').run(I().maintenant(), tache, capacite).changes;
}
function demandes(db, toutes) {
  db = db || I().ouvrir();
  if (!existe(db, 'demandes_capacite')) return [];
  return db.prepare('SELECT * FROM demandes_capacite' + (toutes ? '' : ' WHERE resolue IS NULL') + ' ORDER BY id').all();
}
function lister(db) {
  db = db || I().ouvrir();
  return {
    capacites: existe(db, 'capacites_appel') ? db.prepare('SELECT bot, mode, capacite, verifie, declare_par, quand FROM capacites_appel ORDER BY bot, mode, capacite').all() : [],
    exigences: existe(db, 'exigences_appel') ? db.prepare('SELECT tache, capacite, declare_par, quand FROM exigences_appel ORDER BY tache').all() : [],
    demandes: demandes(db),
  };
}

module.exports = { MODES, MODES_ENVOI, modeEnvoi, declarer, exiger, charger, voieVerifiee, demanderAssistant, resoudreDemande, demandes, lister, assurer };
