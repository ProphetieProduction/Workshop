// Classeur des règles d'équipe de Grok Engine (Proprietaire, 21 nov. 2026, 21 h 17) : une base SQLite à part (node:sqlite), une règle = une ligne.
// Les bots lisent les règles qui les concernent (`regles --qui <bot> [--projet <slug>]`) au lieu de relire des MD.
// Les règles ne vivent que dans cette base (11 déc. 2026) : aucun MD de règles, même généré.
//
// Module : const C = require('./classeur.js'); C.regles({ qui, projet }), C.voir(id), C.chercher(texte), C.ajouter({...}),
//          C.remplacer(id, texte, { qui }), C.synchroniser(), C.examinerReponse(Q, decision, { qui, note, details }), C.importer(manifeste, { essai }), C.lecture(opt) (lecture seule)
// CLI    : node Tools/Workshop/Core/classeur.js --aide
//
// Base    : Databases/Taches/classeur.db (GROK_CLASSEUR_DB pour les tests ; sinon <GROK_DONNEES>/classeur.db, dossier d'essai), hors git. WAL + busy_timeout + clés étrangères.
// Export  : classeur-export.json à côté de la base (GROK_CLASSEUR_EXPORT sinon), refait après chaque écriture (suivi par git).
// Schéma  : versionné (PRAGMA user_version). Aucune règle ne s'efface ; texte et provenance d'une règle ne changent jamais
//           (déclencheurs) : remplacer crée une nouvelle version et garde l'ancienne. Historique, sources, alias : ajout seulement.
// Doublons et contradictions : genie.js (corpus, score, contradictions, gardeFou). Doublon = même texte canonique (chiffres,
//           négations, noms de bots gardés) ET même portée -> la provenance s'ajoute, pas de nouvelle règle. Ressemblance forte ou
//           contradiction avec une portée qui se recoupe -> la proposition reste « en-question » et une QUESTION part dans taches.db
//           (T.questionBot, de « Classeur », ancien = « classeur:<empreinte> » unique : jamais deux fois la même question).
//           Rien n'est remplacé sans la réponse de Proprietaire. Si taches.db est indisponible, la question attend dans la boîte d'envoi
//           (table outbox) et part au prochain `synchroniser` (ou au prochain ajout).
// Codes   : 0 ok, 2 usage, 4 introuvable ou refus, 1 autre erreur.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');

const ENGINE = require('./chemins.js').ENGINE;
const VERSION = 5;
const ATTENTE_MS = 8000;
// États (règles, boîte d'envoi), portées, rôles : noyau/etats.js (une seule définition ; `classeur.js etats` les liste).
const ET = require('./etats.js'), RG = ET.REGLE, OB = ET.OUTBOX;
const ETATS = RG.codes;
const PORTEES = ET.PORTEE.codes;
const PROPRIETAIRE = ET.ROLES.proprietaire.qui; // seuls à remplacer une règle (le Workshop agit au nom de Proprietaire)
const AUTEURS_IMPORT = ['proprietaire', 'document'];
const AUTORITE = ['proprietaire', 'wiki', 'wishlist', 'chat']; // sert à RECOMMANDER dans une question, jamais à remplacer seul
const MAX = { texte: 1000, details: 20000, extrait: 4000, fichier: 400, raison: 2000 };
const RE_BOT = /^[a-z0-9][a-z0-9-]{0,39}$/, RE_PROJET = /^[a-z0-9][a-z0-9-]{0,59}$/;
const RE_DATE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})?)?$/;

const maintenant = () => new Date().toISOString();
const aujourdhui = () => maintenant().slice(0, 10);
const erreur = (m, code, statut) => Object.assign(new Error(m), { code_sortie: code, statut });
const usage = m => erreur(m, 2, 400);
const introuvable = m => erreur(m, 4, 404);
const refus = m => erreur(m, 4, 409);
const sansAccents = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '');
// Texte canonique : minuscules, sans accents ni ponctuation ; chiffres, négations et noms de bots GARDÉS (≠ genie.normaliser).
const canon = s => sansAccents(String(s || '').toLowerCase()).replace(/[^a-z0-9]+/g, ' ').trim();
const empreinte = (...x) => crypto.createHash('sha1').update(x.map(v => v === undefined || v === null ? '' : String(v)).join('\u0001')).digest('hex');
const G = () => require('./genie.js');
const T = () => require('./taches.js');

// Sans GROK_CLASSEUR_DB : classeur.db du dossier de données, donc celui d'essai si GROK_DONNEES est posé : un essai ne touche jamais la vraie base.
function fichierBase() { const CH = require('./chemins.js'); return path.resolve(process.env.GROK_CLASSEUR_DB || (CH.donneesEssai() ? path.join(path.resolve(CH.donneesEssai()), 'classeur.db') : CH.CLASSEUR)); }
function fichierExport() { return path.resolve(process.env.GROK_CLASSEUR_EXPORT || path.join(path.dirname(fichierBase()), 'classeur-export.json')); }

// ---------- Ouverture et schéma ----------
let base = null, baseFichier = '';
function ouvrir() {
  const f = fichierBase();
  if (base && baseFichier === f) return base;
  fermer();
  if (!fs.existsSync(path.dirname(f))) throw erreur('dossier de la base absent : ' + path.dirname(f) + ' (aucun dossier n\'est créé)', 1, 500);
  const db = new DatabaseSync(f);
  db.exec('PRAGMA busy_timeout = ' + ATTENTE_MS);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  migrer(db);
  base = db; baseFichier = f;
  return db;
}
function fermer() { if (base) { try { base.close(); } catch (e) { /* déjà fermée */ } } base = null; baseFichier = ''; }
function migrer(db) {
  const v = () => db.prepare('PRAGMA user_version').get().user_version;
  if (v() > VERSION) throw erreur('classeur.db est en version ' + v() + ', ce code connaît la ' + VERSION + ' : mets classeur.js à jour', 1, 500);
  if (v() < VERSION) enTransaction(db, () => { if (v() < 1) schemaV1(db); if (v() < 2) schemaV2(db); if (v() < 3) schemaV3(db); if (v() < 4) schemaV4(db); if (v() < 5) schemaV5(db); });
  ajusterDeclencheurs(db);
}
// Déclencheurs ajustés sans changer de version (idempotent à l'ouverture : DROP + CREATE dans une transaction, aucune donnée touchée).
// outbox_fermee : seule transition permise après « a-examiner » = a-examiner -> resolue (commande examiner), réponse et question intactes.
// regles_texte_fige : les détails peuvent s'ALLONGER (précision ajoutée à la suite par examiner --details), jamais être réécrits.
const DECLENCHEURS = {
  outbox_fermee: `CREATE TRIGGER outbox_fermee BEFORE UPDATE ON outbox WHEN OLD.etat = 'resolue'
      OR (OLD.etat = 'a-examiner' AND NOT (NEW.etat = 'resolue' AND NEW.question IS OLD.question AND NEW.reponse IS OLD.reponse AND NEW.qui IS OLD.qui
        AND NEW.type IS OLD.type AND NEW.cree IS OLD.cree AND NEW.publie IS OLD.publie AND NEW.resultat IS NOT NULL AND NEW.resolue IS NOT NULL))
      OR NEW.ancien IS NOT OLD.ancien OR NEW.regle IS NOT OLD.regle OR NEW.cible IS NOT OLD.cible
      OR NEW.texte IS NOT OLD.texte OR NEW.contexte IS NOT OLD.contexte OR NEW.options IS NOT OLD.options
      BEGIN SELECT RAISE(ABORT, 'question du Classeur fermée ou figée'); END`,
  regles_texte_fige: `CREATE TRIGGER regles_texte_fige BEFORE UPDATE ON regles WHEN OLD.id NOT LIKE '~%' AND (NEW.id IS NOT OLD.id OR NEW.texte IS NOT OLD.texte OR NEW.canon IS NOT OLD.canon
      OR (NEW.details IS NOT OLD.details AND substr(NEW.details, 1, length(OLD.details)) IS NOT OLD.details) OR NEW.portee IS NOT OLD.portee OR NEW.bot IS NOT OLD.bot
      OR NEW.projet IS NOT OLD.projet OR NEW.auteur IS NOT OLD.auteur OR NEW.par IS NOT OLD.par OR NEW.date IS NOT OLD.date OR NEW.cree IS NOT OLD.cree)
      BEGIN SELECT RAISE(ABORT, 'texte et provenance d''une règle ne changent pas : remplacer crée une nouvelle version'); END`,
};
function ajusterDeclencheurs(db) {
  const lu = n => (db.prepare("SELECT sql FROM sqlite_master WHERE type = 'trigger' AND name = ?").get(n) || {}).sql;
  if (!Object.keys(DECLENCHEURS).every(n => lu(n) === DECLENCHEURS[n]))
    enTransaction(db, () => { for (const n of Object.keys(DECLENCHEURS)) if (lu(n) !== DECLENCHEURS[n]) { db.exec('DROP TRIGGER IF EXISTS ' + n); db.exec(DECLENCHEURS[n]); } });
  ET.ajusterDeclencheurs(db, 'classeur', enTransaction); // regles_transition, outbox_transition : générés par etats.js (même méthode)
}
function schemaV1(db) {
  db.exec(`
    CREATE TABLE regles (
      n             INTEGER PRIMARY KEY AUTOINCREMENT,
      id            TEXT NOT NULL UNIQUE,
      texte         TEXT NOT NULL CHECK (length(trim(texte)) > 0 AND length(texte) <= ${MAX.texte} AND instr(texte, char(10)) = 0 AND instr(texte, char(13)) = 0),
      canon         TEXT NOT NULL CHECK (length(canon) > 0),
      details       TEXT NOT NULL DEFAULT '' CHECK (length(details) <= ${MAX.details}),
      portee        TEXT NOT NULL ${ET.check('PORTEE')},
      bot           TEXT CHECK (bot IS NULL OR length(bot) BETWEEN 1 AND 40),
      projet        TEXT CHECK (projet IS NULL OR length(projet) BETWEEN 1 AND 60),
      auteur        TEXT NOT NULL CHECK (length(auteur) BETWEEN 1 AND 40),
      par           TEXT NOT NULL CHECK (length(par) BETWEEN 1 AND 40),
      date          TEXT NOT NULL CHECK (length(date) BETWEEN 10 AND 40),
      etat          TEXT NOT NULL ${ET.check('REGLE')},
      remplace      TEXT REFERENCES regles(id),
      remplacee_par TEXT REFERENCES regles(id),
      question      TEXT,
      question_ancien TEXT,
      cree          TEXT NOT NULL,
      maj           TEXT NOT NULL,
      CHECK ((portee = 'tous' AND bot IS NULL AND projet IS NULL) OR (portee = 'bot' AND bot IS NOT NULL) OR (portee = 'projet' AND bot IS NULL AND projet IS NOT NULL)),
      CHECK (etat <> 'remplacee' OR remplacee_par IS NOT NULL)
    );
    CREATE INDEX regles_etat ON regles(etat, portee, bot, projet);
    CREATE INDEX regles_canon ON regles(canon);
    CREATE TRIGGER regles_sans_effacement BEFORE DELETE ON regles BEGIN SELECT RAISE(ABORT, 'une règle ne s''efface pas'); END;
    CREATE TRIGGER regles_texte_fige BEFORE UPDATE ON regles WHEN OLD.id NOT LIKE '~%' AND (NEW.id IS NOT OLD.id OR NEW.texte IS NOT OLD.texte OR NEW.canon IS NOT OLD.canon
      OR NEW.details IS NOT OLD.details OR NEW.portee IS NOT OLD.portee OR NEW.bot IS NOT OLD.bot OR NEW.projet IS NOT OLD.projet OR NEW.auteur IS NOT OLD.auteur
      OR NEW.par IS NOT OLD.par OR NEW.date IS NOT OLD.date OR NEW.cree IS NOT OLD.cree)
      BEGIN SELECT RAISE(ABORT, 'texte et provenance d''une règle ne changent pas : remplacer crée une nouvelle version'); END;
    CREATE TRIGGER regles_liens_figes BEFORE UPDATE ON regles WHEN (OLD.remplace IS NOT NULL AND NEW.remplace IS NOT OLD.remplace)
      OR (OLD.remplacee_par IS NOT NULL AND NEW.remplacee_par IS NOT OLD.remplacee_par) OR (OLD.etat = 'remplacee' AND NEW.etat <> 'remplacee')
      OR (OLD.question IS NOT NULL AND NEW.question IS NOT OLD.question) OR (OLD.question_ancien IS NOT NULL AND NEW.question_ancien IS NOT OLD.question_ancien)
      BEGIN SELECT RAISE(ABORT, 'une règle remplacée le reste ; ses liens ne changent plus'); END;
    CREATE TABLE sources (
      n          INTEGER PRIMARY KEY AUTOINCREMENT,
      regle      TEXT NOT NULL REFERENCES regles(id),
      cle        TEXT NOT NULL,
      fichier    TEXT CHECK (fichier IS NULL OR length(fichier) BETWEEN 1 AND ${MAX.fichier}),
      ligne      INTEGER CHECK (ligne IS NULL OR ligne >= 1),
      fin        INTEGER CHECK (fin IS NULL OR (ligne IS NOT NULL AND fin >= ligne)),
      extrait    TEXT CHECK (extrait IS NULL OR length(extrait) <= ${MAX.extrait}),
      date       TEXT,
      auteur     TEXT,
      par        TEXT,
      via        TEXT,
      indication TEXT,
      quand      TEXT NOT NULL,
      UNIQUE (regle, cle)
    );
    CREATE TRIGGER sources_sans_effacement BEFORE DELETE ON sources BEGIN SELECT RAISE(ABORT, 'une source ne s''efface pas'); END;
    CREATE TRIGGER sources_figees BEFORE UPDATE ON sources BEGIN SELECT RAISE(ABORT, 'une source ne change pas'); END;
    CREATE TABLE alias (
      cle    TEXT PRIMARY KEY,
      regle  TEXT NOT NULL REFERENCES regles(id),
      canon  TEXT NOT NULL,
      texte  TEXT NOT NULL,
      role   TEXT NOT NULL ${ET.check('ROLE_ALIAS')},
      quand  TEXT NOT NULL
    );
    CREATE TRIGGER alias_sans_effacement BEFORE DELETE ON alias BEGIN SELECT RAISE(ABORT, 'une clé d''import ne s''efface pas'); END;
    CREATE TRIGGER alias_figes BEFORE UPDATE ON alias BEGIN SELECT RAISE(ABORT, 'une clé d''import ne change pas'); END;
    CREATE TABLE historique (
      n      INTEGER PRIMARY KEY AUTOINCREMENT,
      regle  TEXT NOT NULL REFERENCES regles(id),
      quand  TEXT NOT NULL,
      qui    TEXT NOT NULL,
      action TEXT NOT NULL,
      de_etat TEXT,
      a_etat TEXT,
      note   TEXT
    );
    CREATE INDEX historique_regle ON historique(regle, n);
    CREATE TRIGGER historique_sans_effacement BEFORE DELETE ON historique BEGIN SELECT RAISE(ABORT, 'historique en ajout seulement'); END;
    CREATE TRIGGER historique_fige BEFORE UPDATE ON historique BEGIN SELECT RAISE(ABORT, 'historique en ajout seulement'); END;
    CREATE TABLE outbox (
      n        INTEGER PRIMARY KEY AUTOINCREMENT,
      ancien   TEXT NOT NULL UNIQUE,
      regle    TEXT NOT NULL REFERENCES regles(id),
      cible    TEXT NOT NULL REFERENCES regles(id),
      type     TEXT NOT NULL ${ET.check('TYPE_OUTBOX')},
      texte    TEXT NOT NULL,
      contexte TEXT NOT NULL,
      options  TEXT NOT NULL,
      etat     TEXT NOT NULL DEFAULT 'a-publier' ${ET.check('OUTBOX')},
      question TEXT,
      reponse  TEXT,
      qui      TEXT,
      resultat TEXT,
      cree     TEXT NOT NULL,
      publie   TEXT,
      resolue  TEXT
    );
    CREATE TRIGGER outbox_sans_effacement BEFORE DELETE ON outbox BEGIN SELECT RAISE(ABORT, 'une question du Classeur ne s''efface pas'); END;
    CREATE TRIGGER outbox_fermee BEFORE UPDATE ON outbox WHEN OLD.etat IN ${ET.sqlIn([OB.RESOLUE, OB.A_EXAMINER])} OR NEW.ancien IS NOT OLD.ancien OR NEW.regle IS NOT OLD.regle OR NEW.cible IS NOT OLD.cible
      OR NEW.texte IS NOT OLD.texte OR NEW.contexte IS NOT OLD.contexte OR NEW.options IS NOT OLD.options
      BEGIN SELECT RAISE(ABORT, 'question du Classeur fermée ou figée'); END;
  `);
  db.exec('PRAGMA user_version = 1');
}
// Personnages (Proprietaire, 22 nov. 2026) : fiches, sections et chemins d'assets dans la même base.
// Les textes (y compris les cadenas) restent dans classeur.db, hors git ; l'export JSON des règles ne les recopie pas.
function schemaV2(db) {
  db.exec(`
    CREATE TABLE personnages (
      id TEXT PRIMARY KEY,
      numero INTEGER NOT NULL UNIQUE,
      nom TEXT NOT NULL,
      presentation TEXT NOT NULL DEFAULT '',
      cree_le TEXT NOT NULL,
      modifie_le TEXT NOT NULL
    );
    CREATE TABLE sections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      personnage_id TEXT NOT NULL REFERENCES personnages(id),
      ordre INTEGER NOT NULL,
      titre TEXT NOT NULL,
      texte TEXT NOT NULL DEFAULT '',
      cadenas INTEGER NOT NULL DEFAULT 0 CHECK (cadenas IN (0, 1)),
      provenance TEXT NOT NULL DEFAULT '',
      empreinte TEXT,
      cree_le TEXT NOT NULL,
      modifie_le TEXT NOT NULL,
      UNIQUE (personnage_id, titre, provenance)
    );
    CREATE TABLE assets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      personnage_id TEXT NOT NULL REFERENCES personnages(id),
      type TEXT NOT NULL,
      chemin TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      cree_le TEXT NOT NULL,
      UNIQUE (personnage_id, type, chemin)
    );
    CREATE INDEX sections_perso ON sections (personnage_id, ordre, id);
    CREATE INDEX assets_perso ON assets (personnage_id, type, id);
  `);
  db.exec('PRAGMA user_version = 2');
}
// Documents historiques et notes du Classeur (Proprietaire, 22 nov. 2026) : même base, ce ne sont PAS des règles.
// Ni le statut ni le texte d'une règle ne changent ici. Les sources figées restent figées.
// Ressources et réglages du projet (ARCHITECTURE.md §3, étape 1, Proprietaire 23 nov. 2026) : ce qui est su et rangé, dans la même base.
// ressources : un fournisseur par ligne (crédits offerts, soldes, expirations) ; remplace Databases/Taches/INVENTAIRE-PERKS.json (devenu un export).
// historique_ressources : chaque changement de champ (qui, quand, avant, après), en ajout seulement : le suivi des crédits.
// reglages : une valeur JSON par clé (ex. projet.vision) ; remplace vision.json. Écriture : noyau/ressources.js seulement.
// Composition d'un personnage (Proprietaire, 25 nov. 2026) : de quoi il est fait. Un MODÈLE (corps riggé UE5 du Catalogue) + cheveux,
// voix et vêtements par défaut, animations, réglages (yeux, peau…). L'identité et la bible restent dans personnages/sections.
// Écriture : noyau/composition.js seulement. « aucun » est un choix (ex. chauve) ; NULL = pas encore décidé.
function schemaV5(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS composition (
      personnage_id TEXT PRIMARY KEY REFERENCES personnages(id),
      modele     TEXT,
      article    TEXT,
      cheveux    TEXT,
      voix       TEXT,
      vetements  TEXT,
      animations TEXT,
      reglages   TEXT NOT NULL DEFAULT '{}',
      derive_de  TEXT,
      qui        TEXT NOT NULL,
      cree_le    TEXT NOT NULL,
      maj        TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS historique_composition (
      n             INTEGER PRIMARY KEY AUTOINCREMENT,
      personnage_id TEXT NOT NULL REFERENCES personnages(id),
      quand TEXT NOT NULL, qui TEXT NOT NULL, champ TEXT NOT NULL, avant TEXT, apres TEXT
    );
    CREATE TRIGGER IF NOT EXISTS historique_composition_sans_effacement BEFORE DELETE ON historique_composition BEGIN
      SELECT RAISE(ABORT, 'l''historique d''une composition ne s''efface pas');
    END;
    CREATE TRIGGER IF NOT EXISTS historique_composition_sans_retouche BEFORE UPDATE ON historique_composition BEGIN
      SELECT RAISE(ABORT, 'l''historique d''une composition ne change pas');
    END;
  `);
  db.exec('PRAGMA user_version = 5');
}
function schemaV4(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ressources (
      id           TEXT PRIMARY KEY,
      nom          TEXT NOT NULL UNIQUE,
      outils       TEXT NOT NULL DEFAULT '[]',
      source       TEXT NOT NULL DEFAULT '',
      solde        REAL,
      unite        TEXT NOT NULL DEFAULT 'crédits',
      detail       TEXT NOT NULL DEFAULT '',
      expiration   TEXT NOT NULL DEFAULT '',
      reserve      REAL,
      cout_mesure  TEXT NOT NULL DEFAULT '',
      notes        TEXT NOT NULL DEFAULT '',
      debloque     INTEGER NOT NULL DEFAULT 0 CHECK (debloque IN (0, 1)),
      confirme_par TEXT NOT NULL DEFAULT '',
      solde_lu_le  TEXT NOT NULL DEFAULT '',
      cree         TEXT NOT NULL,
      maj          TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS historique_ressources (
      n         INTEGER PRIMARY KEY AUTOINCREMENT,
      ressource TEXT NOT NULL REFERENCES ressources(id),
      quand     TEXT NOT NULL,
      qui       TEXT NOT NULL,
      champ     TEXT NOT NULL,
      avant     TEXT,
      apres     TEXT,
      note      TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS historique_ressources_r ON historique_ressources (ressource, n);
    CREATE TRIGGER IF NOT EXISTS historique_ressources_sans_effacement BEFORE DELETE ON historique_ressources BEGIN
      SELECT RAISE(ABORT, 'l''historique des ressources ne s''efface pas');
    END;
    CREATE TRIGGER IF NOT EXISTS historique_ressources_sans_retouche BEFORE UPDATE ON historique_ressources BEGIN
      SELECT RAISE(ABORT, 'l''historique des ressources ne change pas');
    END;
    CREATE TRIGGER IF NOT EXISTS ressources_sans_effacement BEFORE DELETE ON ressources BEGIN
      SELECT RAISE(ABORT, 'une ressource ne s''efface pas (solde 0 et note)');
    END;
    CREATE TABLE IF NOT EXISTS reglages (
      cle    TEXT PRIMARY KEY,
      valeur TEXT NOT NULL,
      qui    TEXT NOT NULL,
      maj    TEXT NOT NULL
    );
  `);
  db.exec('PRAGMA user_version = 4');
}
function schemaV3(db) {
  db.exec(`
    CREATE TABLE documents (
      id TEXT PRIMARY KEY,
      titre TEXT NOT NULL,
      date TEXT,
      texte TEXT NOT NULL DEFAULT '',
      sorte TEXT NOT NULL DEFAULT 'historique',
      provenance TEXT NOT NULL DEFAULT '',
      qui TEXT NOT NULL,
      cree_le TEXT NOT NULL
    );
    CREATE INDEX documents_date ON documents (date, id);
  `);
  db.exec('PRAGMA user_version = 3');
}

function enTransaction(db, fn) {
  if (db.isTransaction) return fn();
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { try { db.exec('ROLLBACK'); } catch (x) { /* déjà annulée */ } throw e; }
}
// Écriture sur la vraie base : une transaction, puis l'export (après COMMIT).
function enEcriture(fn) { const db = ouvrir(); const r = enTransaction(db, () => fn(db)); exporterSiAuto(); return r; }

// ---------- Validation des entrées ----------
function phrase(v, quoi) {
  if (v !== undefined && v !== null && typeof v !== 'string') throw usage((quoi || 'texte') + ' : une chaîne de caractères');
  const s0 = String(v || '');
  if (/[\r\n]/.test(s0.trim())) throw usage((quoi || 'texte') + ' : une seule phrase, sur une ligne (le reste va dans --details)');
  const s = s0.replace(/[ \t ]+/g, ' ').trim();
  if (!s) throw usage((quoi || 'texte') + ' vide : rien n\'est écrit');
  if (s.length > MAX.texte) throw usage((quoi || 'texte') + ' trop long (' + s.length + ' caractères, max ' + MAX.texte + ') : le reste va dans --details');
  if (!canon(s) || !/[a-z]/.test(canon(s))) throw usage((quoi || 'texte') + ' sans mots : ' + s);
  return s;
}
function long(v, quoi, max) {
  if (v !== undefined && v !== null && typeof v !== 'string') throw usage(quoi + ' : une chaîne de caractères');
  const s = String(v || '').replace(/\r\n?/g, '\n').trim();
  if (s.length > max) throw usage(quoi + ' trop long (' + s.length + ' caractères, max ' + max + ')');
  return s;
}
function slug(v, quoi, re) {
  if (v === undefined || v === null || v === '') return null;
  const s = String(v).trim().toLowerCase();
  if (!re.test(s)) throw usage(quoi + ' invalide : « ' + String(v).slice(0, 60) + ' » (minuscules, chiffres, tirets)');
  return s;
}
function laDate(v, quoi) {
  if (v === undefined || v === null || v === '') return null;
  const s = String(v).trim(), m = RE_DATE.exec(s);
  if (!m) throw usage((quoi || 'date') + ' invalide : « ' + s.slice(0, 40) + ' » (AAAA-MM-JJ, heure en option)');
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3] || (m[4] && (+m[4] > 23 || +m[5] > 59))) throw usage((quoi || 'date') + ' impossible : ' + s);
  return s;
}
function portee(c) {
  const p = String(c.portee || '').trim().toLowerCase();
  if (!PORTEES.includes(p)) throw usage('--portee requise : tous, bot ou projet (reçu « ' + String(c.portee || '').slice(0, 20) + ' »)');
  const bot = slug(c.bot, 'bot', RE_BOT), projet = slug(c.projet, 'projet', RE_PROJET);
  if (p === 'tous' && (bot || projet)) throw usage('portée « tous » : ni --bot ni --projet (sinon portée bot ou projet)');
  if (p === 'bot' && !bot) throw usage('portée « bot » : --bot <nom> requis');
  if (p === 'projet' && !projet) throw usage('portée « projet » : --projet <slug> requis');
  if (p === 'projet' && bot) throw usage('portée « projet » : pas de --bot (portée bot + --projet pour restreindre un bot à un projet)');
  return { portee: p, bot, projet };
}
// Source : { fichier, ligne?, fin?, extrait?, date?, cle?, indication? } ou « fichier:ligne[-fin] »
function lireSource(s, quoi) {
  if (typeof s === 'string') {
    const m = /^(.*?):(\d+)(?:-(\d+))?$/.exec(s.trim());
    s = m ? { fichier: m[1], ligne: +m[2], fin: m[3] ? +m[3] : undefined } : { fichier: s.trim() };
  }
  if (!s || typeof s !== 'object') throw usage((quoi || 'source') + ' illisible');
  const fichier = s.fichier === undefined || s.fichier === null || s.fichier === '' ? null : long(s.fichier, 'source.fichier', MAX.fichier);
  if (fichier && /[\n\u0000]/.test(fichier)) throw usage('source.fichier : une seule ligne');
  const ent = (v, q) => { if (v === undefined || v === null || v === '') return null; const n = Number(v); if (!Number.isInteger(n) || n < 1) throw usage(q + ' : entier >= 1 (reçu « ' + String(v).slice(0, 20) + ' »)'); return n; };
  const ligne = ent(s.ligne, 'source.ligne'), fin = ent(s.fin, 'source.fin');
  if (fin && !ligne) throw usage('source.fin sans source.ligne');
  if (fin && fin < ligne) throw usage('source.fin (' + fin + ') avant source.ligne (' + ligne + ')');
  if (ligne && !fichier) throw usage('source.ligne sans source.fichier');
  const extrait = long(s.extrait, 'source.extrait', MAX.extrait) || null;
  const indication = long(s.indication, 'source.indication', 400) || null;
  if (!fichier && !extrait && !indication) throw usage((quoi || 'source') + ' vide : fichier, extrait ou indication');
  return { fichier, ligne, fin, extrait, date: laDate(s.date, 'source.date'), indication, cle: s.cle ? long(s.cle, 'source.cle', 200) : null };
}
const cleSource = s => s.cle || 's:' + empreinte(s.fichier, s.ligne, s.fin, s.extrait, s.indication).slice(0, 20);

// ---------- Lecture ----------
const COLS = 'id, texte, details, portee, bot, projet, auteur, par, date, etat, remplace, remplacee_par, question, question_ancien';
function trouver(db, id) {
  const r = db.prepare('SELECT n, ' + COLS + ', canon, cree, maj FROM regles WHERE id = ?').get(String(id || '').trim().toUpperCase());
  if (!r) throw introuvable('règle introuvable : ' + (id || '(sans id)'));
  return Object.assign({}, r);
}
const compacte = r => ({ id: r.id, texte: r.texte, portee: r.portee, bot: r.bot || null, projet: r.projet || null, etat: r.etat });
// Ce qui s'applique : sans filtre, tout ; sinon les générales, celles du bot (sans projet, ou du projet demandé) et celles du projet demandé.
// Sans --projet on n'invente PAS les projets d'un bot : ses règles restreintes à un projet n'apparaissent qu'avec --projet.
function sApplique(r, qui, projet) {
  if (!qui && !projet) return true;
  if (r.portee === 'tous') return true;
  if (r.portee === 'projet') return !!projet && r.projet === projet;
  if (qui && r.bot !== qui) return false;
  if (r.projet) return !!projet && r.projet === projet;
  return !!qui;
}
function etatsVoulus(opt) { return opt.toutes ? ETATS.slice() : [RG.ACTIVE].concat(opt.enQuestion ? [RG.EN_QUESTION] : []); }
function listerSur(db, opt) {
  opt = opt || {};
  const qui = slug(opt.qui, 'bot (--qui)', RE_BOT), projet = slug(opt.projet, 'projet', RE_PROJET), E = etatsVoulus(opt);
  const L = db.prepare('SELECT n, ' + COLS + ' FROM regles WHERE etat IN (' + E.map(() => '?').join(',') + ') ORDER BY n').all(...E).map(r => Object.assign({}, r));
  return { qui, projet, etats: E, regles: L.filter(r => sApplique(r, qui, projet)), autresProjets: [...new Set(L.filter(r => r.projet && !sApplique(r, qui, projet) && (!qui || r.portee === 'projet' || r.bot === qui)).map(r => r.projet))].sort() };
}
function regles(opt) { const r = listerSur(ouvrir(), opt); return Object.assign(r, { regles: r.regles.map(compacte) }); }
function sourcesDe(db, id) { return db.prepare('SELECT cle, fichier, ligne, fin, extrait, date, auteur, par, via, indication, quand FROM sources WHERE regle = ? ORDER BY n').all(id).map(s => Object.assign({}, s)); }
function voirSur(db, id) {
  const r = trouver(db, id);
  return Object.assign(compacte(r), { details: r.details, auteur: r.auteur, par: r.par, date: r.date, remplace: r.remplace || null, remplacee_par: r.remplacee_par || null,
    question: r.question || null, question_ancien: r.question_ancien || null, cree: r.cree, maj: r.maj,
    sources: sourcesDe(db, r.id),
    alias: db.prepare('SELECT cle, role, quand FROM alias WHERE regle = ? ORDER BY quand, cle').all(r.id).map(a => Object.assign({}, a)),
    questions: db.prepare('SELECT ancien, regle, cible, type, etat, question, reponse, qui, resultat FROM outbox WHERE regle = ? OR cible = ? ORDER BY n').all(r.id, r.id).map(o => Object.assign({}, o)),
    historique: db.prepare('SELECT quand, qui, action, de_etat, a_etat, note FROM historique WHERE regle = ? ORDER BY n').all(r.id).map(h => Object.assign({}, h)) });
}
function voir(id) { return voirSur(ouvrir(), id); }
function chercher(texte, opt) {
  opt = opt || {};
  const q = canon(texte), brut = String(texte || '').trim();
  if (!q) throw usage('chercher "texte" : texte requis');
  if (brut.length > 200) throw usage('recherche trop longue (max 200)');
  const like = s => '%' + s.replace(/[\\%_]/g, c => '\\' + c) + '%', E = etatsVoulus(Object.assign({ toutes: true }, opt));
  return ouvrir().prepare('SELECT n, ' + COLS + " FROM regles WHERE (canon LIKE ? ESCAPE '\\' OR details LIKE ? ESCAPE '\\') AND etat IN (" + E.map(() => '?').join(',') + ') ORDER BY n')
    .all(like(q), like(brut), ...E).map(compacte);
}

// ---------- Écriture ----------
function hist(db, regle, qui, action, de, a, note) {
  db.prepare('INSERT INTO historique (regle, quand, qui, action, de_etat, a_etat, note) VALUES (?,?,?,?,?,?,?)').run(regle, maintenant(), qui, action, de || null, a || null, note || null);
}
function insererRegle(db, r, etat, liens) {
  const q = maintenant(), tmp = '~' + process.pid + '-' + Date.now() + '-' + Math.random().toString(36).slice(2);
  const x = db.prepare('INSERT INTO regles (id, texte, canon, details, portee, bot, projet, auteur, par, date, etat, remplace, question_ancien, cree, maj) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(tmp, r.texte, canon(r.texte), r.details || '', r.portee, r.bot, r.projet, r.auteur, r.par, r.date, etat, (liens && liens.remplace) || null, (liens && liens.question_ancien) || null, q, q);
  const n = Number(x.lastInsertRowid), id = 'R-' + String(n).padStart(4, '0');
  db.prepare('UPDATE regles SET id = ? WHERE n = ?').run(id, n);
  return id;
}
function ajouterSources(db, regle, sources, meta) {
  let k = 0; const st = db.prepare('INSERT OR IGNORE INTO sources (regle, cle, fichier, ligne, fin, extrait, date, auteur, par, via, indication, quand) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)');
  for (const s of sources) k += Number(st.run(regle, cleSource(s), s.fichier, s.ligne, s.fin, s.extrait, s.date || meta.date || null, meta.auteur || null, meta.par || null, meta.via || null, s.indication, maintenant()).changes);
  return k;
}
const memePortee = (a, b) => a.portee === b.portee && (a.bot || null) === (b.bot || null) && (a.projet || null) === (b.projet || null);
// Deux portées se recoupent si une même situation peut tomber sous les deux (bots distincts, projets distincts : non).
function recoupe(a, b) {
  if (a.portee === 'tous' || b.portee === 'tous') return true;
  const ba = a.portee === 'bot' ? a.bot : null, bb = b.portee === 'bot' ? b.bot : null;
  if (ba && bb && ba !== bb) return false;
  if (a.projet && b.projet && a.projet !== b.projet) return false;
  return true;
}
const doublonExact = (db, r) => db.prepare("SELECT n, " + COLS + " FROM regles WHERE canon = ? AND etat IN " + ET.sqlIn(RG.EN_PLACE) + " ORDER BY n").all(canon(r.texte)).find(x => memePortee(x, r)) || null;
// Contrôle Genie (ajout normal) -> { decision: 'doublon'|'question'|'nouvelle', cible?, type?, raisons }
function examiner(db, r) {
  const d = doublonExact(db, r);
  if (d) return { decision: 'doublon', cible: d, raisons: ['même texte (canonique) et même portée que ' + d.id] };
  const actives = db.prepare("SELECT n, " + COLS + " FROM regles WHERE etat = 'active' ORDER BY n").all().map(x => Object.assign({}, x));
  const cands = actives.filter(x => recoupe(x, r));
  if (!cands.length) return { decision: 'nouvelle', raisons: ['aucune règle active de même portée'] };
  const g = G(), C = g.corpus(actives.map(x => x.texte).concat([r.texte])), prep = t => ({ v: C.vecteur(t), g: g.trigrammes(t) }), s = prep(r.texte);
  const notes = cands.map(x => ({ x, score: g.score(s, prep(x.texte)) })).sort((a, b) => b.score - a.score || a.x.n - b.x.n);
  for (const c of notes.filter(c => c.score >= g.SEUILS.CONTRADICTION)) {
    const k = g.contradictions(r.texte, c.x.texte);
    if (k.length) return { decision: 'question', type: 'contradiction', cible: c.x, score: c.score, raisons: k.map(y => y.detail.replace(/la tâche/g, c.x.id).replace(/le souhait/g, 'la proposition')) };
  }
  const top = notes[0];
  if (top.score >= g.SEUILS.COMPLEMENT) {
    const gf = g.gardeFou(r.texte, top.x.texte);
    return { decision: 'question', type: 'ressemblance', cible: top.x, score: top.score, raisons: ['ressemble beaucoup à ' + top.x.id + ' (score ' + Math.round(top.score * 100) / 100 + ')' + (gf ? ' ; ' + gf : '') + ' : pas de fusion automatique'] };
  }
  return { decision: 'nouvelle', raisons: ['rien d\'assez proche (meilleur : ' + top.x.id + ', ' + Math.round(top.score * 100) / 100 + ')'] };
}
function autorite(db, r) {
  if (r.auteur === 'proprietaire') return 'proprietaire';
  const f = sourcesDe(db, r.id).map(s => String(s.fichier || '')).join('\n');
  if (/(^|[\\/])Wiki_/i.test(f)) return 'wiki';
  if (/WISHLIST/i.test(f)) return 'wishlist';
  return 'chat';
}
const decrire = (db, r) => r.id + ' (' + r.etat + ', portée ' + r.portee + (r.bot ? ' ' + r.bot : '') + (r.projet ? ' projet ' + r.projet : '') + ', auteur ' + r.auteur + ', rapportée par ' + r.par + ', ' + r.date + ') : « ' + r.texte + ' »\n  sources : ' +
  (sourcesDe(db, r.id).map(s => (s.fichier ? s.fichier + (s.ligne ? ':' + s.ligne + (s.fin ? '-' + s.fin : '') : '') : '(sans fichier)') + (s.extrait ? ' « ' + s.extrait.replace(/\s+/g, ' ').slice(0, 300) + ' »' : '') + (s.indication ? ' [' + s.indication + ']' : '')).join(' ; ') || 'aucune');
const OPTIONS = (ancien, cand) => ['Garder ' + ancien + ' et laisser la proposition en question', 'Remplacer ' + ancien + ' par ' + cand, 'Garder les deux règles actives', 'Ce n\'est pas une règle : retirer la proposition'];
// Met la question en boîte d'envoi (même transaction que la proposition) ; publiée après COMMIT.
function mettreEnOutbox(db, candId, cibleId, type, raisons, qui) {
  const cand = trouver(db, candId), cible = trouver(db, cibleId), ancien = 'classeur:' + empreinte('question', cand.id, cible.id).slice(0, 16);
  const aC = autorite(db, cand), aA = autorite(db, cible), rC = AUTORITE.indexOf(aC), rA = AUTORITE.indexOf(aA);
  const reco = rA < rC ? 'garder ' + cible.id + ' (autorité ' + aA + ' > ' + aC + ')' : rC < rA ? 'remplacer ' + cible.id + ' par ' + cand.id + ' (autorité ' + aC + ' > ' + aA + ')' : 'même autorité (' + aA + ') : à toi de voir';
  const pourquoi = type === 'manifeste' && raisons && raisons[0] ? String(raisons[0]).replace(/\s+/g, ' ').slice(0, 240) : '';
  const texte = pourquoi ? 'Classeur : ' + cand.id + ' ou ' + cible.id + ' ? ' + pourquoi + (/[.?!]$/.test(pourquoi) ? '' : '.') + ' On garde laquelle ?'
    : 'Classeur : la règle proposée ' + cand.id + (type === 'contradiction' ? ' contredit ' : ' ressemble beaucoup à ') + cible.id + '. On garde laquelle ?';
  const contexte = 'Proposition ' + decrire(db, cand) + '\nRègle en place ' + decrire(db, cible) + '\nRaisons : ' + (raisons || []).join(' ; ') +
    '\nOrdre d\'autorité : proprietaire > wiki > wishlist > chat. Recommandation (rien n\'est fait sans ta réponse) : ' + reco + '.' +
    '\nUne réponse libre reste « en question » pour examen : seuls les quatre choix agissent (le quatrième retire la proposition : elle passe à « remplacée »).';
  db.prepare('INSERT INTO outbox (ancien, regle, cible, type, texte, contexte, options, cree) VALUES (?,?,?,?,?,?,?,?)').run(ancien, cand.id, cible.id, type, texte, contexte, JSON.stringify(OPTIONS(cible.id, cand.id)), maintenant());
  if (!cand.question_ancien) db.prepare('UPDATE regles SET question_ancien = ?, maj = ? WHERE id = ?').run(ancien, maintenant(), cand.id);
  hist(db, cand.id, qui, 'question', cand.etat, cand.etat, 'question ' + ancien + ' (' + type + ' avec ' + cible.id + ') : ' + (raisons || []).join(' ; '));
  hist(db, cible.id, qui, 'question', cible.etat, cible.etat, 'proposition ' + cand.id + ' en question (' + type + ') ; ' + cible.id + ' reste ' + cible.etat);
  return ancien;
}
function lireRegle(c) {
  c = c || {};
  const qui = slug(c.qui, '--qui (le bot qui écrit)', RE_BOT); if (!qui) throw usage('--qui requis : le bot qui écrit');
  const par = slug(c.par, '--par (le bot rapporteur)', RE_BOT) || qui;
  const auteur = slug(c.auteur, '--auteur', RE_BOT); if (!auteur) throw usage('--auteur requis (proprietaire, ou l\'auteur réel) : jamais attribué à Proprietaire par défaut');
  const texte = phrase(c.texte, 'règle'), details = long(c.details, 'details', MAX.details), P = portee(c);
  const date = laDate(c.date) || aujourdhui();
  let sources = (Array.isArray(c.sources) ? c.sources : c.source ? [c.extrait ? { ...(typeof c.source === 'string' ? lireSource(c.source) : c.source), extrait: c.extrait } : c.source] : []).map((s, i) => lireSource(s, 'source ' + (i + 1)));
  if (sources.length > 50) throw usage('trop de sources (max 50)');
  if (!sources.length) sources = [{ fichier: null, ligne: null, fin: null, extrait: null, date, indication: 'sans fichier source : ' + (auteur === 'proprietaire' ? 'dite par Proprietaire' : 'auteur ' + auteur) + ', rapportée par ' + par + ' le ' + date, cle: null }];
  return Object.assign({ qui, par, auteur, texte, details, date, sources }, P);
}
// Ajout normal (runtime) : contrôle Genie complet.
function ajouter(c, opt) {
  opt = opt || {};
  const r = lireRegle(c);
  const res = enEcriture(db => {
    const ex = examiner(db, r), meta = { auteur: r.auteur, par: r.par, date: r.date, via: 'ajout:' + r.qui };
    if (ex.decision === 'doublon') {
      const k = ajouterSources(db, ex.cible.id, r.sources, meta);
      hist(db, ex.cible.id, r.qui, 'doublon', ex.cible.etat, ex.cible.etat, 'même texte et même portée (rapportée par ' + r.par + ', auteur ' + r.auteur + ') : ' + k + ' source(s) ajoutée(s), pas de nouvelle règle');
      return { resultat: 'doublon', id: ex.cible.id, sources_ajoutees: k, raisons: ex.raisons };
    }
    const etat = ex.decision === 'question' ? 'en-question' : 'active', id = insererRegle(db, r, etat);
    ajouterSources(db, id, r.sources, meta);
    hist(db, id, r.qui, 'ajouter', null, etat, 'auteur ' + r.auteur + ', rapportée par ' + r.par + ' : ' + ex.raisons.join(' ; '));
    if (ex.decision !== 'question') return { resultat: 'ajoutee', id, raisons: ex.raisons };
    const ancien = mettreEnOutbox(db, id, ex.cible.id, ex.type, ex.raisons, r.qui);
    return { resultat: 'question', id, cible: ex.cible.id, ancien, type: ex.type, raisons: ex.raisons };
  });
  if (res.resultat === 'question' && !opt.sansPublier) res.publication = publier();
  return res;
}
// en-question -> active (réponse de Proprietaire, ou examen) ; remplace : l'id de la règle qu'elle remplace (lien figé ensuite).
function activerRegle(db, cand, qui, remplace) {
  ET.transition(RG, cand.etat, RG.ACTIVE, qui);
  if (remplace) db.prepare("UPDATE regles SET etat = 'active', remplace = ?, maj = ? WHERE id = ?").run(remplace, maintenant(), cand.id);
  else db.prepare("UPDATE regles SET etat = 'active', maj = ? WHERE id = ?").run(maintenant(), cand.id);
}
// Remplacement explicite (Proprietaire ou le Workshop seulement) : nouvelle version active, l'ancienne reste « remplacee ».
function remplacerSur(db, ancienne, nouvelle, qui, note) {
  ET.transition(RG, ancienne.etat, RG.REMPLACEE, qui); // active|en-question -> remplacee, Proprietaire seulement
  db.prepare("UPDATE regles SET etat = 'remplacee', remplacee_par = ?, maj = ? WHERE id = ?").run(nouvelle, maintenant(), ancienne.id);
  hist(db, ancienne.id, qui, 'remplacee', ancienne.etat, 'remplacee', 'remplacée par ' + nouvelle + (note ? ' : ' + note : ''));
}
function remplacer(id, texte, c) {
  c = c || {};
  const qui = slug(c.qui, '--qui', RE_BOT);
  if (!qui || !PROPRIETAIRE.includes(qui)) throw refus('seuls Proprietaire (proprietaire) et le Workshop (atelier) remplacent une règle ; un bot propose avec `ajouter` (question à Proprietaire)');
  const t = phrase(texte, 'nouvelle règle'), details = long(c.details, 'details', MAX.details), raison = long(c.raison, 'raison', MAX.raison), date = laDate(c.date) || aujourdhui();
  const sources = (c.source ? [lireSource(c.source)] : []).concat(Array.isArray(c.sources) ? c.sources.map(s => lireSource(s)) : []);
  return enEcriture(db => {
    const a = trouver(db, id);
    if (!RG.EN_PLACE.includes(a.etat)) throw refus(a.id + ' est « ' + a.etat + ' »' + (a.remplacee_par ? ' (par ' + a.remplacee_par + ')' : '') + ' : on remplace la version en place');
    if (canon(t) === a.canon) throw refus('même texte que ' + a.id + ' : rien à remplacer');
    const r = { texte: t, details, portee: a.portee, bot: a.bot, projet: a.projet, auteur: 'proprietaire', par: qui, date };
    const nid = insererRegle(db, r, 'active', { remplace: a.id });
    ajouterSources(db, nid, sources.length ? sources : [{ fichier: null, ligne: null, fin: null, extrait: null, date, indication: 'remplacement de ' + a.id + ' par ' + qui + (raison ? ' : ' + raison : ''), cle: null }], { auteur: 'proprietaire', par: qui, date, via: 'remplacer:' + qui });
    hist(db, nid, qui, 'remplacer', null, 'active', 'remplace ' + a.id + (raison ? ' : ' + raison : ''));
    remplacerSur(db, a, nid, qui, raison);
    return { resultat: 'remplacee', id: nid, remplace: a.id };
  });
}

// ---------- Questions (taches.db) : publication et réponses ----------
function questionParAncien(ancien) { return T().questions().find(q => q.ancien === ancien) || null; }
// Publie les questions en attente. Idempotent : une question déjà posée (même ancien) est retrouvée, jamais reposée.
function publier() {
  const db = ouvrir(), L = db.prepare("SELECT * FROM outbox WHERE etat = 'a-publier' ORDER BY n").all(), R = { publiees: 0, retrouvees: 0, en_attente: 0, erreur: null };
  for (const o of L) {
    let q;
    try {
      q = questionParAncien(o.ancien);
      if (q) R.retrouvees++;
      else {
        try { q = T().questionBot({ de: 'Classeur', question: o.texte, contexte: o.contexte, options: JSON.parse(o.options), ancien: o.ancien }); R.publiees++; }
        catch (e) { q = questionParAncien(o.ancien); if (!q) throw e; R.retrouvees++; } // course : un autre l'a posée entre-temps
      }
    } catch (e) { R.erreur = 'taches.db indisponible, ' + (L.length - R.publiees - R.retrouvees) + ' question(s) restent dans la boîte d\'envoi : ' + e.message; break; }
    enTransaction(db, () => {
      if (db.prepare('SELECT etat FROM outbox WHERE n = ?').get(o.n).etat !== OB.A_PUBLIER) return; // déjà publiée par un autre
      ET.transition(OB, OB.A_PUBLIER, OB.PUBLIEE, 'classeur');
      const x = db.prepare("UPDATE outbox SET etat = 'publiee', question = ?, publie = ? WHERE n = ? AND etat = 'a-publier'").run(q.id, maintenant(), o.n);
      if (!x.changes) return;
      const r = trouver(db, o.regle);
      if (!r.question && r.question_ancien === o.ancien) db.prepare('UPDATE regles SET question = ?, maj = ? WHERE id = ?').run(q.id, maintenant(), r.id);
      hist(db, o.regle, 'classeur', 'publier', r.etat, r.etat, o.ancien + ' posée dans taches.db : ' + q.id);
    });
  }
  R.en_attente = db.prepare("SELECT COUNT(*) AS n FROM outbox WHERE etat = 'a-publier'").get().n;
  if (R.publiees || R.retrouvees) exporterSiAuto();
  return R;
}
// Lit les réponses de Proprietaire (panneau 🧞 Questions) et les applique. Seuls les trois libellés exacts agissent ; un texte libre
// est noté et la proposition reste « en-question » (à examiner, rien n'est deviné). Idempotent.
function synchroniser() {
  const P = publier(), db = ouvrir(), R = { publication: P, appliquees: 0, a_examiner: 0, en_attente: 0 };
  const L = db.prepare("SELECT * FROM outbox WHERE etat = 'publiee' ORDER BY n").all();
  if (!L.length) return R;
  let Q; try { Q = new Map(T().questions().filter(q => q.ancien && q.ancien.startsWith('classeur:')).map(q => [q.ancien, q])); }
  catch (e) { R.erreur = 'taches.db indisponible : ' + e.message; return R; }
  let change = false;
  for (const o of L) {
    const q = Q.get(o.ancien);
    if (!q || q.etat !== 'repondue') { R.en_attente++; continue; }
    const opts = JSON.parse(o.options), rep = String(q.reponse || '').trim(), qui = q.qui || 'proprietaire', choix = opts.indexOf(rep);
    enTransaction(db, () => {
      const cur = db.prepare('SELECT etat FROM outbox WHERE n = ?').get(o.n); if (cur.etat !== 'publiee') return;
      const cand = trouver(db, o.regle), cible = trouver(db, o.cible);
      let resultat = '', etat = OB.RESOLUE;
      if (choix === 0) { resultat = 'garder ' + cible.id; hist(db, cand.id, qui, 'repondre', cand.etat, cand.etat, q.id + ' : « ' + rep + ' » ; ' + cand.id + ' reste en question'); hist(db, cible.id, qui, 'repondre', cible.etat, cible.etat, q.id + ' : Proprietaire garde ' + cible.id); }
      else if (choix === 1 && cand.etat === RG.EN_QUESTION && cible.etat === RG.ACTIVE) {
        activerRegle(db, cand, qui, cible.id);
        hist(db, cand.id, qui, 'remplacer', RG.EN_QUESTION, RG.ACTIVE, q.id + ' : « ' + rep + ' »');
        remplacerSur(db, cible, cand.id, qui, 'réponse ' + q.id);
        resultat = 'remplacer ' + cible.id + ' par ' + cand.id;
      } else if (choix === 2 && cand.etat === RG.EN_QUESTION) {
        activerRegle(db, cand, qui);
        hist(db, cand.id, qui, 'activer', RG.EN_QUESTION, RG.ACTIVE, q.id + ' : « ' + rep + ' » (' + cible.id + ' reste ' + cible.etat + ')');
        resultat = 'garder les deux';
      } else if (choix === 3 && cand.etat === RG.EN_QUESTION) { // T-000615 : « pas une règle, on la retire » : la proposition refusée passe à remplacée (liée à la règle en place), elle ne reste plus en question
        remplacerSur(db, cand, cible.id, qui, 'réponse ' + q.id + ' : pas une règle, retirée');
        hist(db, cible.id, qui, 'repondre', cible.etat, cible.etat, q.id + ' : proposition ' + cand.id + ' retirée (pas une règle) ; ' + cible.id + ' reste ' + cible.etat);
        resultat = 'retirer ' + cand.id;
      } else {
        etat = OB.A_EXAMINER; resultat = choix < 0 ? 'réponse libre : à examiner' : 'choix « ' + rep + ' » impossible maintenant (' + cand.id + ' ' + cand.etat + ', ' + cible.id + ' ' + cible.etat + ') : à examiner';
        hist(db, cand.id, qui, 'repondre', cand.etat, cand.etat, q.id + ' : ' + resultat + ' — « ' + rep.replace(/\s+/g, ' ').slice(0, 500) + ' »');
      }
      ET.transition(OB, OB.PUBLIEE, etat, 'classeur'); // publiee -> resolue | a-examiner (etats.js)
      db.prepare('UPDATE outbox SET etat = ?, reponse = ?, qui = ?, resultat = ?, resolue = ? WHERE n = ?').run(etat, rep, qui, resultat, maintenant(), o.n);
      if (etat === OB.RESOLUE) R.appliquees++; else R.a_examiner++;
      change = true;
    });
  }
  if (change) exporterSiAuto();
  return R;
}
// Réponse libre de Proprietaire (outbox « a-examiner ») tranchée par Proprietaire ou le Workshop : garder-les-deux (choix 3), garder (choix 1),
// remplacer (choix 2). Historique sur la candidate ET la cible : numéro de question, réponse libre (500 car.), note. Idempotent.
const DECISIONS = ET.DECISION_EXAMEN.codes; // dimension fermée de etats.js
function examinerReponse(question, decision, c) {
  c = c || {};
  const qui = slug(c.qui, '--qui', RE_BOT);
  if (!qui || !PROPRIETAIRE.includes(qui)) throw refus('seuls Proprietaire (proprietaire) et le Workshop (atelier) tranchent une réponse libre ; un bot propose avec `ajouter` (question à Proprietaire)');
  const d = String(decision || '').trim().toLowerCase();
  if (!DECISIONS.includes(d)) throw usage('décision : garder-les-deux, garder ou remplacer (reçu « ' + String(decision || '').slice(0, 30) + ' »)');
  const qid = String(question || '').trim().toUpperCase();
  if (!/^Q-\d{1,9}$/.test(qid)) throw usage('examiner Q-xxxx : numéro de question requis (reçu « ' + String(question || '').slice(0, 30) + ' »)');
  const note = long(c.note, 'note', MAX.raison), ajout = long(c.details, 'details', MAX.details), voulu = 'examen : ' + d;
  return enEcriture(db => {
    const o = db.prepare('SELECT * FROM outbox WHERE question = ? ORDER BY n').get(qid);
    if (!o) throw introuvable('aucune question du Classeur ne porte le numéro ' + qid);
    if (o.etat === 'resolue' && o.resultat === voulu) return { resultat: 'deja', question: qid, decision: d, regle: o.regle, cible: o.cible, etat_regle: trouver(db, o.regle).etat, etat_cible: trouver(db, o.cible).etat };
    if (o.etat !== 'a-examiner') throw refus(qid + ' n\'est pas à examiner (état « ' + o.etat + ' »' + (o.resultat ? ' : ' + o.resultat : '') + ')');
    const cand = trouver(db, o.regle), cible = trouver(db, o.cible), etats = ' (' + cand.id + ' ' + cand.etat + ', ' + cible.id + ' ' + cible.etat + ')';
    if (d === 'garder-les-deux' && cand.etat !== 'en-question') throw refus('garder-les-deux impossible maintenant' + etats);
    if (d === 'remplacer' && !(cand.etat === 'en-question' && cible.etat === 'active')) throw refus('remplacer impossible maintenant' + etats);
    const cite = 'examen ' + qid + ' (' + d + ') de la réponse libre de Proprietaire : « ' + String(o.reponse || '').replace(/\s+/g, ' ').trim().slice(0, 500) + ' »' + (note ? ' ; note : ' + note : '');
    let plus = '';
    if (ajout) {
      const det = cand.details ? cand.details + '\n' + ajout : ajout;
      if (det.length > MAX.details) throw usage('détails trop longs après ajout (' + det.length + ' caractères, max ' + MAX.details + ')');
      db.prepare('UPDATE regles SET details = ?, maj = ? WHERE id = ?').run(det, maintenant(), cand.id);
      plus = ' ; précision ajoutée aux détails : « ' + ajout.replace(/\s+/g, ' ').slice(0, 500) + ' »';
    }
    if (d === 'garder') {
      hist(db, cand.id, qui, 'examiner', cand.etat, cand.etat, cite + ' ; ' + cand.id + ' reste ' + cand.etat + plus);
      hist(db, cible.id, qui, 'examiner', cible.etat, cible.etat, cite + ' ; ' + cible.id + ' gardée');
    } else if (d === 'garder-les-deux') {
      activerRegle(db, cand, qui);
      hist(db, cand.id, qui, 'activer', RG.EN_QUESTION, RG.ACTIVE, cite + ' (' + cible.id + ' reste ' + cible.etat + ')' + plus);
      hist(db, cible.id, qui, 'examiner', cible.etat, cible.etat, cite + ' ; ' + cand.id + ' active aussi, ' + cible.id + ' reste ' + cible.etat);
    } else {
      activerRegle(db, cand, qui, cible.id);
      hist(db, cand.id, qui, 'remplacer', RG.EN_QUESTION, RG.ACTIVE, cite + plus);
      remplacerSur(db, cible, cand.id, qui, cite);
    }
    ET.transition(OB, o.etat, OB.RESOLUE, qui, { action: 'examiner' });
    db.prepare("UPDATE outbox SET etat = 'resolue', resultat = ?, resolue = ? WHERE n = ? AND etat = 'a-examiner'").run(voulu, maintenant(), o.n);
    return { resultat: 'examinee', question: qid, decision: d, regle: cand.id, cible: cible.id, etat_regle: trouver(db, cand.id).etat, etat_cible: trouver(db, cible.id).etat, details_ajoutes: !!ajout };
  });
}

// ---------- Import (manifeste relu par le chargé de projet) ----------
// { version: 1, regles: [{ cle, texte, details?, portee, bot?, projet?, auteur: 'proprietaire'|'document', par, date, sources: [{ fichier, ligne, fin?, extrait }],
//   fusionAvec?, remplace?, questionAvec?, raison?, etat? }] }
// Idempotent par clé stable. Sans fusionAvec/remplace/questionAvec : contrôle de doublon EXACT seulement (pas de Genie, pas de
// questions par milliers) ; une règle revue distincte entre telle quelle. Tout ou rien (une transaction).
function lireManifeste(m) {
  if (!m || typeof m !== 'object' || Array.isArray(m)) throw usage('manifeste : un objet { version: 1, regles: [...] }');
  if (m.version !== 1) throw usage('manifeste : version 1 attendue (reçu ' + JSON.stringify(m.version) + ')');
  if (!Array.isArray(m.regles)) throw usage('manifeste : regles doit être un tableau');
  if (m.regles.length > 5000) throw usage('manifeste : trop de règles (max 5000)');
  const vues = new Set();
  return m.regles.map((x, i) => {
    const ou = 'regles[' + i + ']' + (x && x.cle ? ' (' + String(x.cle).slice(0, 80) + ')' : '');
    try {
      if (!x || typeof x !== 'object') throw usage('objet attendu');
      const cle = long(x.cle, 'cle', 200); if (!cle || /\s/.test(cle)) throw usage('cle stable requise, sans espace');
      if (vues.has(cle)) throw usage('cle en double dans le manifeste'); vues.add(cle);
      const auteur = String(x.auteur || '').trim().toLowerCase(); if (!AUTEURS_IMPORT.includes(auteur)) throw usage('auteur : proprietaire ou document (reçu « ' + String(x.auteur || '').slice(0, 30) + ' »)');
      const par = slug(x.par, 'par', RE_BOT); if (!par) throw usage('par requis (bot rapporteur)');
      const date = laDate(x.date); if (!date) throw usage('date requise');
      if (!Array.isArray(x.sources) || !x.sources.length) throw usage('sources requises (fichier, ligne, extrait)');
      const sources = x.sources.map((s, k) => { const v = lireSource(s, 'sources[' + k + ']'); if (!v.fichier || !v.ligne || !v.extrait) throw usage('sources[' + k + '] : fichier, ligne et extrait requis'); return v; });
      const liens = ['fusionAvec', 'remplace', 'questionAvec'].filter(k => x[k] !== undefined && x[k] !== null && x[k] !== '');
      if (liens.length > 1) throw usage('un seul lien parmi fusionAvec, remplace, questionAvec');
      const lien = liens[0] || null, vers = lien ? long(x[lien], lien, 200) : null;
      if (vers === cle) throw usage(lien + ' vers sa propre clé');
      const raison = long(x.raison, 'raison', MAX.raison);
      if (lien === 'remplace' && auteur !== 'proprietaire') throw usage('remplace : seulement une règle de Proprietaire (auteur proprietaire)');
      if (lien === 'remplace' && !/\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}\s+(?:janv|févr|fevr|mars|avr|mai|juin|juil|août|aout|sept|oct|nov|déc|dec)\w*\.?\s+\d{4}\b/i.test(raison)) throw usage('remplace : raison datée requise (preuve claire, ex. « Proprietaire, 2026-11-21 21 h 17 : ... »)');
      const etat = x.etat === undefined || x.etat === null || x.etat === '' ? null : String(x.etat);
      if (etat && !RG.initiaux.includes(etat)) throw usage('etat : active ou en-question (remplacee vient de « remplace »)');
      if (etat && lien) throw usage('etat et ' + lien + ' ensemble : ambigu');
      return Object.assign({ cle, auteur, par, date, sources, lien, vers, raison, etat: etat || 'active', texte: phrase(x.texte, 'texte'), details: long(x.details, 'details', MAX.details) }, portee(x));
    } catch (e) { e.message = ou + ' : ' + e.message; throw e; }
  });
}
function importerSur(db, L, R) {
  const alias = cle => db.prepare('SELECT * FROM alias WHERE cle = ?').get(cle);
  const regleDe = (cle, ou) => { const a = alias(cle); if (!a) throw usage(ou + ' : clé inconnue « ' + cle + ' » (doit venir plus haut dans le manifeste ou être déjà importée)'); return trouver(db, a.regle); };
  const poserAlias = (cle, regle, r, role) => db.prepare('INSERT INTO alias (cle, regle, canon, texte, role, quand) VALUES (?,?,?,?,?,?)').run(cle, regle, canon(r.texte), r.texte, role, maintenant());
  for (const r of L) {
    const ou = 'clé « ' + r.cle + ' »', meta = { auteur: r.auteur, par: r.par, date: r.date, via: 'import:' + r.cle };
    const a = alias(r.cle);
    if (a) { // déjà importée : même texte exigé ; nouvelles sources seulement
      if (a.canon !== canon(r.texte)) throw refus(ou + ' : texte changé sous la même clé (avant « ' + a.texte + ' », maintenant « ' + r.texte + ' ») : refusé, aucun remplacement silencieux ; nouvelle clé + remplace');
      const k = ajouterSources(db, a.regle, r.sources, meta);
      if (k) hist(db, a.regle, 'import', 'source', null, null, ou + ' : ' + k + ' source(s) de plus');
      R.deja++; continue;
    }
    if (r.lien === 'fusionAvec') {
      const c = regleDe(r.vers, ou);
      if (!memePortee(c, r)) throw refus(ou + ' : fusionAvec ' + c.id + ' de portée différente (' + c.portee + (c.bot ? ' ' + c.bot : '') + (c.projet ? ' ' + c.projet : '') + ') : refusé');
      poserAlias(r.cle, c.id, r, 'fusion');
      const k = ajouterSources(db, c.id, r.sources, meta);
      hist(db, c.id, 'import', 'fusion', c.etat, c.etat, ou + ' fusionnée (alias, ' + k + ' source(s)) : « ' + r.texte + ' »');
      R.doublons++; R.detail.push({ cle: r.cle, resultat: 'fusion', id: c.id }); continue;
    }
    if (r.lien === 'remplace') {
      const c = regleDe(r.vers, ou);
      if (!RG.EN_PLACE.includes(c.etat)) throw refus(ou + ' : remplace ' + c.id + ' qui est déjà « ' + c.etat + ' »');
      const id = insererRegle(db, r, 'active', { remplace: c.id });
      poserAlias(r.cle, id, r, 'remplace'); ajouterSources(db, id, r.sources, meta);
      hist(db, id, 'import', 'remplacer', null, 'active', ou + ' remplace ' + c.id + ' : ' + r.raison);
      remplacerSur(db, c, id, 'import', r.raison);
      R.remplacees++; R.detail.push({ cle: r.cle, resultat: 'remplace', id, remplace: c.id }); continue;
    }
    if (r.lien === 'questionAvec') {
      const c = regleDe(r.vers, ou);
      const id = insererRegle(db, r, 'en-question');
      poserAlias(r.cle, id, r, 'question'); ajouterSources(db, id, r.sources, meta);
      hist(db, id, 'import', 'ajouter', null, 'en-question', ou + ' : en question avec ' + c.id + (r.raison ? ' (' + r.raison + ')' : ''));
      const ancien = mettreEnOutbox(db, id, c.id, 'manifeste', [r.raison || 'question demandée par le manifeste relu'], 'import');
      R.questions++; R.detail.push({ cle: r.cle, resultat: 'question', id, cible: c.id, ancien }); continue;
    }
    const d = doublonExact(db, r);
    if (d) {
      poserAlias(r.cle, d.id, r, 'doublon');
      const k = ajouterSources(db, d.id, r.sources, meta);
      hist(db, d.id, 'import', 'doublon', d.etat, d.etat, ou + ' : même texte et même portée (' + k + ' source(s) ajoutée(s))');
      R.doublons++; R.detail.push({ cle: r.cle, resultat: 'doublon', id: d.id }); continue;
    }
    const id = insererRegle(db, r, r.etat);
    poserAlias(r.cle, id, r, 'regle'); ajouterSources(db, id, r.sources, meta);
    hist(db, id, 'import', 'importer', null, r.etat, ou + ' (auteur ' + r.auteur + ', rapportée par ' + r.par + ')');
    R.importees++; R.detail.push({ cle: r.cle, resultat: 'importee', id });
  }
  return R;
}
// Copie en mémoire de la vraie base (lecture seule) : l'essai ne touche ni la base ni taches.db.
const TABLES = ['regles', 'sources', 'alias', 'historique', 'outbox', 'personnages', 'sections', 'assets', 'documents', 'ressources', 'historique_ressources', 'reglages', 'composition', 'historique_composition'];
function copieMemoire() {
  const m = new DatabaseSync(':memory:'); m.exec('PRAGMA foreign_keys = ON'); migrer(m);
  const f = fichierBase();
  if (!fs.existsSync(f)) return m;
  const src = new DatabaseSync(f, { readOnly: true });
  try {
    src.exec('PRAGMA busy_timeout = ' + ATTENTE_MS);
    const v = src.prepare('PRAGMA user_version').get().user_version;
    if (v > VERSION) throw erreur('essai : classeur.db en version ' + v + ' (ce code connaît la ' + VERSION + ')', 1, 500);
    if (v < 1) throw erreur('essai : classeur.db sans schéma (version ' + v + ')', 1, 500);
    m.exec('PRAGMA foreign_keys = OFF');
    for (const t of TABLES) {
      if (!src.prepare("SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = ?").get(t)) continue;
      const rows = src.prepare('SELECT * FROM ' + t).all(); if (!rows.length) continue;
      const cols = Object.keys(rows[0]), st = m.prepare('INSERT INTO ' + t + ' (' + cols.join(',') + ') VALUES (' + cols.map(() => '?').join(',') + ')');
      for (const r of rows) st.run(...cols.map(c => r[c]));
    }
    m.exec('PRAGMA foreign_keys = ON');
  } finally { src.close(); }
  return m;
}
function importer(manifeste, opt) {
  opt = opt || {};
  const L = lireManifeste(manifeste);
  const R = { importees: 0, doublons: 0, remplacees: 0, questions: 0, deja: 0, essai: !!opt.essai, detail: [] };
  if (opt.essai) { const m = copieMemoire(); try { enTransaction(m, () => importerSur(m, L, R)); } finally { m.close(); } return R; }
  enEcriture(db => importerSur(db, L, R));
  if (R.questions && !opt.sansPublier) R.publication = publier();
  return R;
}

// ---------- Lecture seule (Accueil) : n'ouvre la base qu'en lecture, ne la crée jamais ----------
function lecture(opt) {
  opt = opt || {};
  const qui = slug(opt.bot, 'bot', RE_BOT), projet = slug(opt.projet, 'projet', RE_PROJET), f = fichierBase();
  if (!fs.existsSync(f)) return { ok: true, absente: true, regles: [], bots: [], projets: [], documents: [], filtres: { bot: qui, projet, enQuestion: !!opt.enQuestion } };
  const db = new DatabaseSync(f, { readOnly: true });
  try {
    db.exec('PRAGMA busy_timeout = ' + ATTENTE_MS);
    const v = db.prepare('PRAGMA user_version').get().user_version;
    if (v > VERSION) throw erreur('classeur.db en version ' + v + ' (ce code connaît la ' + VERSION + ')', 1, 500);
    if (v < 1) throw erreur('classeur.db sans schéma (version ' + v + ')', 1, 500);
    const r = listerSur(db, { qui, projet, enQuestion: !!opt.enQuestion });
    const bots = db.prepare("SELECT DISTINCT bot FROM regles WHERE bot IS NOT NULL AND etat <> 'remplacee' ORDER BY bot").all().map(x => x.bot);
    const projets = db.prepare("SELECT DISTINCT projet FROM regles WHERE projet IS NOT NULL AND etat <> 'remplacee' ORDER BY projet").all().map(x => x.projet);
    return { ok: true, regles: r.regles.map(x => Object.assign(compacte(x), { details: x.details, auteur: x.auteur, par: x.par, date: x.date, question: x.question || null,
      sources: sourcesDe(db, x.id).map(s => ({ fichier: s.fichier, ligne: s.ligne, fin: s.fin, extrait: s.extrait, indication: s.indication })) })), bots, projets, documents: lectureDocuments(db), filtres: { bot: qui, projet, enQuestion: !!opt.enQuestion } };
  } finally { db.close(); }
}

// ---------- Export (suivi par git, trié et stable) ----------
function exporter() {
  const db = ouvrir(), f = fichierExport();
  return enTransaction(db, () => {
    const regles = db.prepare('SELECT ' + COLS + ', cree, maj FROM regles ORDER BY n').all().map(r => Object.assign({}, r));
    for (const r of regles) {
      r.sources = sourcesDe(db, r.id);
      r.historique = db.prepare('SELECT quand, qui, action, de_etat, a_etat, note FROM historique WHERE regle = ? ORDER BY n').all(r.id).map(h => Object.assign({}, h));
    }
    const alias = db.prepare('SELECT cle, regle, role, texte, quand FROM alias ORDER BY cle').all().map(a => Object.assign({}, a));
    const questions = db.prepare('SELECT ancien, regle, cible, type, texte, options, etat, question, reponse, qui, resultat, cree, publie, resolue FROM outbox ORDER BY n').all().map(o => Object.assign({}, o, { options: JSON.parse(o.options) }));
    const o = { format: 1, version_base: VERSION, description: 'Copie lisible de classeur.db (règles d\'équipe de Grok Engine). Générée par ' + require('./chemins.js').PROGRAMME_REL + '/noyau/classeur.js après chaque écriture : ne pas modifier à la main.', regles, alias, questions };
    const texte = JSON.stringify(o, null, 1) + '\n';
    let avant = null; try { avant = fs.readFileSync(f, 'utf8'); } catch (e) { /* pas encore d'export */ }
    if (avant !== texte) ecrireAtomique(f, texte);
    return { fichier: f, regles: regles.length, change: avant !== texte };
  });
}
function exporterSiAuto() { if (process.env.GROK_CLASSEUR_SANS_EXPORT !== '1') exporter(); }
function ecrireAtomique(f, texte) {
  const tmp = f + '.' + process.pid + '.' + Date.now() + '.tmp';
  fs.writeFileSync(tmp, texte, 'utf8');
  for (let k = 0; ; k++) {
    try { fs.renameSync(tmp, f); return; }
    catch (e) {
      if (k >= 8 || !/EPERM|EBUSY|EACCES/.test(e.code)) { try { fs.unlinkSync(tmp); } catch (x) { /* rien */ } throw e; }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25 * (k + 1));
    }
  }
}

const MAX_DOC = 200000;
const SORTES_DOC = ['historique', 'note'];
// Réglage <config>/acteurs.json : { "details": ["<bot>"] } = bots autorisés en plus de proprietaire et atelier (défaut : aucun).
const QUI_DETAILS = ['proprietaire', 'atelier'].concat(require('./chemins.js').reglage('acteurs', {}).details || []);

function titreDoc(v) {
  if (v !== undefined && v !== null && typeof v !== 'string') throw usage('titre : une chaîne de caractères');
  const s = String(v || '').replace(/\r\n/g, '\n').replace(/[ \t]+/g, ' ').trim();
  if (!s) throw usage('titre vide : rien n\'est écrit');
  if (/[\r\n]/.test(s)) throw usage('titre : une seule ligne');
  if (s.length > 200) throw usage('titre trop long (' + s.length + ' caractères, max 200)');
  return s;
}
function documentsSur(db) {
  if (!db.prepare("SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = 'documents'").get()) return [];
  return db.prepare('SELECT id, titre, date, texte, sorte, provenance, qui, cree_le FROM documents ORDER BY date, id').all()
    .map(d => Object.assign({}, d));
}
function lectureDocuments(db) {
  return documentsSur(db).map(d => ({ id: d.id, titre: d.titre, date: d.date, texte: d.texte, sorte: d.sorte, provenance: d.provenance, qui: d.qui, cree_le: d.cree_le }));
}

function completerDetails(id, c) {
  const qui = slug(c && c.qui, '--qui', RE_BOT);
  if (!qui) throw usage('--qui requis');
  if (!QUI_DETAILS.includes(qui)) throw refus('completer-details : --qui ' + QUI_DETAILS.join(', ') + ' (reçu « ' + qui + ' »)');
  let ajout = (c && c.details !== undefined) ? long(c.details, 'details', MAX.details) : '';
  if (c && c.fichier) {
    const f = path.resolve(String(c.fichier));
    if (!fs.existsSync(f) || !fs.statSync(f).isFile()) throw introuvable('fichier introuvable : ' + f);
    const lu = long(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''), 'details', MAX.details);
    ajout = ajout ? ajout + '\n\n' + lu : lu;
  }
  if (!ajout) throw usage('completer-details : --details ou --fichier requis');
  return enEcriture(db => {
    const r = trouver(db, id);
    const det = r.details ? r.details + '\n\n' + ajout : ajout;
    if (det.length > MAX.details) throw usage('détails trop longs après ajout (' + det.length + ' caractères, max ' + MAX.details + ')');
    db.prepare('UPDATE regles SET details = ?, maj = ? WHERE id = ?').run(det, maintenant(), r.id);
    hist(db, r.id, qui, 'completer-details', r.etat, r.etat, 'détails complétés (+' + ajout.length + ' caractères) ; texte et état inchangés');
    return { id: r.id, etat: r.etat, texte: r.texte, details_longueur: det.length, ajout: ajout.length, qui };
  });
}

function prochainIdDocument(db) {
  const n = db.prepare("SELECT coalesce(max(CAST(substr(id, 3) AS INTEGER)), 0) n FROM documents WHERE id GLOB 'D-[0-9]*'").get().n;
  return 'D-' + String(n + 1).padStart(4, '0');
}
function archiverDocument(c, opt) {
  opt = opt || {};
  const qui = slug(c && c.qui, '--qui', RE_BOT);
  if (!qui) throw usage('--qui requis');
  const titre = titreDoc(c && c.titre);
  const date = laDate(c && c.date, 'date');
  let texte = (c && c.texte !== undefined) ? long(c.texte, 'texte', MAX_DOC) : '';
  if (c && c.fichier) {
    const f = path.resolve(String(c.fichier));
    if (!fs.existsSync(f) || !fs.statSync(f).isFile()) throw introuvable('fichier introuvable : ' + f);
    const lu = long(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''), 'texte', MAX_DOC);
    texte = texte ? texte + '\n\n' + lu : lu;
  }
  if (!texte) throw usage('archiver-document : --texte ou --fichier requis');
  const sorte = String((c && c.sorte) || 'historique').trim().toLowerCase();
  if (!SORTES_DOC.includes(sorte)) throw usage('sorte inconnue : ' + sorte + ' (historique, note)');
  const provenance = long((c && c.provenance) || '', 'provenance', 400);
  const travail = db => {
    if (!db.prepare("SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = 'documents'").get()) schemaV3(db);
    const deja = db.prepare('SELECT * FROM documents WHERE titre = ? AND ifnull(date, \'\') = ?').get(titre, date || '');
    if (deja) {
      if (deja.texte === texte) return { id: deja.id, titre: deja.titre, sorte: deja.sorte, deja: true, qui };
      throw refus('un document « ' + titre + ' » existe déjà avec un autre texte : ' + deja.id + ' (rien n\'est écrasé)');
    }
    const id = prochainIdDocument(db);
    db.prepare('INSERT INTO documents (id, titre, date, texte, sorte, provenance, qui, cree_le) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, titre, date || null, texte, sorte, provenance, qui, maintenant());
    return { id, titre, date: date || null, sorte, provenance, qui, deja: false };
  };
  if (opt.db) return travail(opt.db);
  const db = ouvrir();
  return enTransaction(db, () => travail(db));
}
function voirDocument(id) {
  const db = ouvrir();
  const d = db.prepare('SELECT id, titre, date, texte, sorte, provenance, qui, cree_le FROM documents WHERE id = ?').get(String(id || '').trim());
  if (!d) throw introuvable('document introuvable : ' + id);
  return Object.assign({}, d);
}


// ---------- CLI ----------
const QUI_RETIRER = ['proprietaire', 'atelier']; // plus de chargé ici (T-000760 : etats.js n'a plus ce rôle ; ses transitions le refuseraient)
const RAISON_RETIRER_DEFAUT = 'doublon créé par erreur, retiré sur le oui du propriétaire (22 nov. 2026, 21 h 35)';

function quiRetirer(c) {
  const qui = slug(c && c.qui, '--qui', RE_BOT);
  if (!qui) throw usage('--qui requis');
  if (!QUI_RETIRER.includes(qui)) throw refus('retirer : --qui proprietaire ou atelier (reçu « ' + qui + ' »)');
  return qui;
}
function raisonRetirer(c, defaut) {
  const r = long((c && (c.raison || c.note)) || defaut, 'raison', MAX.raison);
  if (!r) throw usage('--raison requise');
  return r;
}
function fermerOutboxSur(db, o, qui, resultat, raison) {
  if (o.etat !== OB.PUBLIEE && o.etat !== OB.A_EXAMINER) throw refus((o.question || o.ancien) + ' n\'est pas ouverte (état « ' + o.etat + ' »)');
  ET.transition(OB, o.etat, OB.RESOLUE, qui, { action: 'retirer' });
  db.prepare("UPDATE outbox SET etat = 'resolue', reponse = ?, qui = ?, resultat = ?, resolue = ? WHERE n = ? AND etat = ?")
    .run(raison, qui, resultat, maintenant(), o.n, o.etat);
}
function cloreQuestionTaches(qid, ancien, qui, raison) {
  const taches = T();
  if (typeof taches.cloreQuestionClasseur !== 'function') return { resultat: 'absent', avertissement: 'taches.js sans cloreQuestionClasseur' };
  try {
    return taches.cloreQuestionClasseur(qid || ancien, { qui, raison });
  } catch (e) {
    if (e.code_sortie === 4 && /introuvable/.test(e.message)) return { resultat: 'absente', id: qid || ancien };
    throw e;
  }
}

// Classe une règle comme doublon d'une règle déjà en place : elle passe à « remplacée » (remplacee_par = l'originale),
// sans nouvelle règle, sans changer le texte ni l'état de l'originale. Ferme la question liée (outbox + liste de tâches).
function retirer(id, c) {
  c = c || {};
  const qui = quiRetirer(c);
  const raison = raisonRetirer(c, RAISON_RETIRER_DEFAUT);
  const par = String(c.par || '').trim();
  if (!par) throw usage('retirer <R-0001> --par <R-0000> : l\'originale (qui reste) est requise');
  const R = enEcriture(db => {
    const d = trouver(db, id), orig = trouver(db, par);
    if (d.id === orig.id) throw usage('retirer : une règle ne peut pas être le doublon d\'elle-même');
    if (orig.etat === 'remplacee') throw refus(orig.id + ' est déjà remplacée' + (orig.remplacee_par ? ' par ' + orig.remplacee_par : '') + ' : indique la version en place');
    if (d.etat === 'remplacee') {
      if (d.remplacee_par === orig.id) {
        const dejaQ = db.prepare("SELECT * FROM outbox WHERE regle = ? ORDER BY n").all(d.id);
        return { resultat: 'deja', id: d.id, remplacee_par: orig.id, etat: d.etat, questions: dejaQ.map(o => ({ question: o.question, ancien: o.ancien })), qui };
      }
      throw refus(d.id + ' est déjà remplacée par ' + (d.remplacee_par || '?') + ' : rien n\'est écrasé');
    }
    if (!RG.EN_PLACE.includes(d.etat)) throw refus(d.id + ' est « ' + d.etat + ' » : on ne retire qu\'une règle en place (active ou en question)');
    ET.transition(RG, d.etat, RG.REMPLACEE, qui, { action: 'retirer' });
    db.prepare("UPDATE regles SET etat = 'remplacee', remplacee_par = ?, maj = ? WHERE id = ?").run(orig.id, maintenant(), d.id);
    hist(db, d.id, qui, 'retirer', d.etat, 'remplacee', 'remplacée par ' + orig.id + ' : ' + raison);
    const outs = db.prepare('SELECT * FROM outbox WHERE regle = ? AND etat IN ' + ET.sqlIn([OB.PUBLIEE, OB.A_EXAMINER]) + ' ORDER BY n').all(d.id);
    const fermees = [];
    for (const o of outs) {
      fermerOutboxSur(db, o, qui, 'sans objet : doublon de ' + orig.id, raison);
      fermees.push({ question: o.question, ancien: o.ancien });
    }
    return { resultat: 'retiree', id: d.id, remplacee_par: orig.id, de_etat: d.etat, questions: fermees, qui, raison };
  });
  R.questions_taches = [];
  for (const q of (R.questions || [])) {
    if (!q.question && !q.ancien) continue;
    R.questions_taches.push(cloreQuestionTaches(q.question, q.ancien, qui, raison));
  }
  return R;
}

// Ferme une question du Classeur (outbox + liste de tâches) sans changer l'état des règles. « sans objet ».
function fermerQuestion(question, c) {
  c = c || {};
  const qui = quiRetirer(c);
  const raison = raisonRetirer(c, 'sans objet, question fermée sur le oui de Proprietaire (22 nov. 2026, 21 h 35)');
  const qid = String(question || '').trim().toUpperCase();
  if (!/^Q-\d{1,9}$/.test(qid)) throw usage('fermer-question Q-xxxx : numéro de question requis (reçu « ' + String(question || '').slice(0, 30) + ' »)');
  const R = enEcriture(db => {
    const o = db.prepare('SELECT * FROM outbox WHERE question = ? ORDER BY n').get(qid);
    if (!o) throw introuvable('aucune question du Classeur ne porte le numéro ' + qid);
    if (o.etat === 'resolue') {
      if (o.qui === qui && o.reponse === raison) {
        return { resultat: 'deja', question: qid, regle: o.regle, cible: o.cible, etat_regle: trouver(db, o.regle).etat, ancien: o.ancien, qui };
      }
      throw refus(qid + ' est déjà résolue (' + (o.resultat || o.reponse || o.etat) + ') : rien n\'est écrasé');
    }
    fermerOutboxSur(db, o, qui, 'sans objet', raison);
    const cand = trouver(db, o.regle), cible = trouver(db, o.cible);
    hist(db, cand.id, qui, 'fermer-question', cand.etat, cand.etat, qid + ' fermée (sans objet) ; ' + cand.id + ' reste ' + cand.etat + ' : ' + raison);
    return { resultat: 'fermee', question: qid, regle: cand.id, cible: cible.id, etat_regle: cand.etat, etat_cible: cible.etat, ancien: o.ancien, qui, raison };
  });
  R.question_taches = cloreQuestionTaches(qid, R.ancien, qui, raison);
  return R;
}

const AIDE = `classeur.js : règles d'équipe de Grok Engine (base classeur.db). Une ligne par règle ; --json pour du JSON stable.
  regles --qui <bot> [--projet <slug>] [--en-question]   règles ACTIVES qui s'appliquent : générales + celles du bot ;
                                                         --projet ajoute celles du projet (sans --projet, aucun projet n'est deviné)
  voir <R-0001>                                          tout : détails, sources, alias, questions, historique
  chercher "texte" [--actives]                           dans le texte (sans accents) et les détails
  ajouter "phrase" --qui <bot> --auteur <proprietaire|auteur réel> --portee tous|bot|projet [--bot <b>] [--projet <p>]
          [--par <bot rapporteur>] [--details "..."] [--source fichier:ligne[-fin]] [--extrait "..."] [--date AAAA-MM-JJ]
                                                         doublon exact -> sources fusionnées ; contradiction / forte ressemblance
                                                         -> proposition « en-question » + question à Proprietaire (panneau 🧞 Questions)
  remplacer <R-0001> "nouvelle phrase" --qui proprietaire|atelier [--raison "..."] [--source ...]   (seuls Proprietaire et le Workshop)
  synchroniser                                           publie les questions en attente, applique les réponses de Proprietaire
  examiner <Q-0001> garder-les-deux|garder|remplacer --qui proprietaire|atelier [--note "..."] [--details "précision"]
                                                         tranche une réponse libre de Proprietaire (question « à examiner ») ;
                                                         --details s'ajoute à la suite des détails de la règle proposée
  retirer <R-0001> --par <R-0000> --qui proprietaire|atelier [--raison "..."]
                                                         classe un doublon : « remplacée par » l'originale, sans nouvelle règle ;
                                                         ferme la question liée (sans objet)
  fermer-question <Q-0001> --qui proprietaire|atelier [--raison "..."]
                                                         ferme la question (sans objet) sans changer l'état des règles
  completer-details <R-0001> --qui proprietaire|atelier|<bot autorisé> [--details "..."] [--fichier chemin]
                                                         ajoute à la suite des détails ; ni le texte ni l'état ne changent
  archiver-document "titre" --qui <bot> [--date AAAA-MM-JJ] [--sorte historique|note] [--fichier chemin] [--texte "..."] [--provenance "..."]
                                                         conservé tel quel ; ce n'est PAS une règle (rien n'est activé)
  documents                                              les documents historiques et notes (lecture)
  voir-document <D-0001>
  importer <manifeste.json> [--essai]                    manifeste relu (version 1) ; --essai : rien n'est écrit nulle part
  etats [regle|outbox|...] [--json]                      états officiels (noyau/etats.js) : codes, noms, alias, transitions et qui
  etat "en attente" [--entite regle] [--json]            l'état officiel d'un mot ; inconnu ou ambigu : refus avec la liste
  Codes : 0 ok, 2 usage, 4 introuvable ou refus, 1 autre erreur.`;
function lireArgs(argv) {
  const o = {}, pos = [], DRAPEAUX = ['json', 'essai', 'en-question', 'actives', 'aide', 'toutes'];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2), eq = k.indexOf('=');
      if (eq > 0) { o[k.slice(0, eq)] = k.slice(eq + 1); continue; }
      if (DRAPEAUX.includes(k)) { o[k] = true; continue; }
      if (i + 1 >= argv.length) throw usage('--' + k + ' : valeur manquante');
      o[k] = argv[++i];
    } else pos.push(a);
  }
  return { o, pos };
}
const restriction = r => r.portee === 'bot' ? ' [bot ' + r.bot + (r.projet ? ' · projet ' + r.projet : '') + ']' : r.portee === 'projet' ? ' [projet ' + r.projet + ']' : '';
const ligneCompacte = r => r.id + ' ' + (r.etat === 'en-question' ? '(en question) ' : r.etat === 'remplacee' ? '(remplacée) ' : '') + r.texte + restriction(r);
function cli(argv) {
  if (argv[0] === 'etats' || argv[0] === 'etat') return ET.cli(argv); // états officiels (etats.js) : aucune base ouverte
  const { o, pos } = lireArgs(argv), cmd = pos.shift(), J = !!o.json, out = x => process.stdout.write(x + '\n');
  if (cmd && (o.qui || o.par)) { try { T().noterContact(o.qui || o.par, 'classeur ' + cmd); } catch (e) { /* signe de vie seulement */ } }
  if (!cmd || o.aide || cmd === 'aide' || cmd === '--aide') { out(AIDE); return 0; }
  if (cmd === 'regles') {
    let sync = null; try { if (ouvrir().prepare('SELECT 1 FROM outbox WHERE etat IN ' + ET.sqlIn(OB.A_SYNCHRONISER) + ' LIMIT 1').get()) sync = synchroniser(); } catch (e) { process.stderr.write('(questions non synchronisées : ' + e.message + ')\n'); }
    const r = regles({ qui: o.qui, projet: o.projet, enQuestion: !!o['en-question'] });
    if (J) { out(JSON.stringify({ qui: r.qui, projet: r.projet, etats: r.etats, regles: r.regles, autres_projets: r.autresProjets }, null, 1)); return 0; }
    for (const x of r.regles) out(ligneCompacte(x));
    if (!r.regles.length) out('(aucune règle)');
    if (r.qui && !r.projet) out('# --projet <slug> ajoute les règles d\'un projet' + (r.autresProjets.length ? ' (dans la base : ' + r.autresProjets.join(', ') + ')' : ''));
    if (sync && (sync.appliquees || sync.a_examiner)) process.stderr.write('(réponses de Proprietaire appliquées : ' + sync.appliquees + ', à examiner : ' + sync.a_examiner + ')\n');
    return 0;
  }
  if (cmd === 'voir') {
    const v = voir(pos[0]);
    if (J) { out(JSON.stringify(v, null, 1)); return 0; }
    out(ligneCompacte(v)); out('  état ' + v.etat + ' · auteur ' + v.auteur + ' · rapportée par ' + v.par + ' · ' + v.date + (v.remplace ? ' · remplace ' + v.remplace : '') + (v.remplacee_par ? ' · remplacée par ' + v.remplacee_par : '') + (v.question ? ' · question ' + v.question : v.question_ancien ? ' · question en attente ' + v.question_ancien : ''));
    if (v.details) out('  détails : ' + v.details.replace(/\n/g, '\n            '));
    for (const s of v.sources) out('  source : ' + (s.fichier ? s.fichier + (s.ligne ? ':' + s.ligne + (s.fin ? '-' + s.fin : '') : '') : '(sans fichier)') + (s.extrait ? ' « ' + s.extrait.replace(/\s+/g, ' ') + ' »' : '') + (s.indication ? ' [' + s.indication + ']' : '') + ' (' + [s.auteur, s.par, s.date, s.via].filter(Boolean).join(', ') + ')');
    for (const a of v.alias) out('  clé : ' + a.cle + ' (' + a.role + ')');
    for (const h of v.historique) out('  ' + h.quand + ' ' + h.qui + ' ' + h.action + (h.a_etat ? ' -> ' + h.a_etat : '') + (h.note ? ' : ' + h.note : ''));
    return 0;
  }
  if (cmd === 'chercher') {
    const L = chercher(pos.join(' '), { toutes: !o.actives });
    if (J) { out(JSON.stringify(L, null, 1)); return 0; }
    for (const x of L) out(ligneCompacte(x)); if (!L.length) out('(rien)');
    return 0;
  }
  if (cmd === 'ajouter') {
    const r = ajouter({ texte: pos.join(' '), qui: o.qui, par: o.par, auteur: o.auteur, portee: o.portee, bot: o.bot, projet: o.projet, details: o.details, source: o.source, extrait: o.extrait, date: o.date });
    if (J) out(JSON.stringify(r, null, 1));
    else out(r.resultat === 'doublon' ? 'doublon de ' + r.id + ' : ' + r.sources_ajoutees + ' source(s) ajoutée(s)' : r.resultat === 'question' ? r.id + ' en question (' + r.type + ' avec ' + r.cible + ') : ' + r.raisons.join(' ; ') + (r.publication && r.publication.erreur ? '\n  ' + r.publication.erreur : '\n  question posée à Proprietaire (panneau 🧞 Questions)') : r.id + ' ajoutée');
    return 0;
  }
  if (cmd === 'remplacer') {
    const id = pos.shift(), r = remplacer(id, pos.join(' '), { qui: o.qui, raison: o.raison, details: o.details, source: o.source, date: o.date });
    out(J ? JSON.stringify(r, null, 1) : r.id + ' remplace ' + r.remplace); return 0;
  }
  if (cmd === 'synchroniser') { const r = synchroniser(); out(J ? JSON.stringify(r, null, 1) : 'publiées ' + r.publication.publiees + ' (retrouvées ' + r.publication.retrouvees + ', en attente ' + r.publication.en_attente + ') ; réponses appliquées ' + r.appliquees + ', à examiner ' + r.a_examiner + ', sans réponse ' + r.en_attente + (r.publication.erreur ? '\n' + r.publication.erreur : '') + (r.erreur ? '\n' + r.erreur : '')); return 0; }
  if (cmd === 'examiner') {
    if (pos.length !== 2) throw usage('examiner <Q-0001> garder-les-deux|garder|remplacer --qui proprietaire|atelier [--note "..."] [--details "..."]');
    const r = examinerReponse(pos[0], pos[1], { qui: o.qui, note: o.note, details: o.details });
    out(J ? JSON.stringify(r, null, 1) : r.question + (r.resultat === 'deja' ? ' déjà examinée (' + r.decision + ') : rien ne change' : ' examinée (' + r.decision + ')') + ' ; ' + r.regle + ' ' + r.etat_regle + ', ' + r.cible + ' ' + r.etat_cible);
    return 0;
  }
  if (cmd === 'importer') {
    if (!pos[0]) throw usage('importer <manifeste.json> [--essai]');
    let m; try { m = JSON.parse(fs.readFileSync(path.resolve(pos[0]), 'utf8').replace(/^﻿/, '')); } catch (e) { throw usage('manifeste illisible : ' + e.message); }
    const r = importer(m, { essai: !!o.essai });
    out(J ? JSON.stringify(r, null, 1) : (r.essai ? 'ESSAI (rien écrit) : ' : '') + 'importées ' + r.importees + ', doublons ' + r.doublons + ', remplacées ' + r.remplacees + ', questions ' + r.questions + ', déjà ' + r.deja + (r.publication && r.publication.erreur ? '\n' + r.publication.erreur : ''));
    return 0;
  }
  if (cmd === 'retirer') {
    if (!pos[0] || !o.par) throw usage('retirer <R-0001> --par <R-0000> --qui proprietaire|atelier [--raison "..."]');
    const r = retirer(pos[0], { qui: o.qui, par: o.par, raison: o.raison, note: o.note });
    out(J ? JSON.stringify(r, null, 1) : (r.resultat === 'deja' ? 'déjà ' : '') + r.id + ' remplacée par ' + r.remplacee_par + (r.questions && r.questions.length ? ' ; question(s) fermée(s) : ' + r.questions.map(q => q.question || q).join(', ') : ''));
    return 0;
  }
  if (cmd === 'fermer-question') {
    if (!pos[0]) throw usage('fermer-question <Q-0001> --qui proprietaire|atelier [--raison "..."]');
    const r = fermerQuestion(pos[0], { qui: o.qui, raison: o.raison, note: o.note });
    out(J ? JSON.stringify(r, null, 1) : (r.resultat === 'deja' ? 'déjà ' : '') + r.question + ' fermée (sans objet) ; ' + r.regle + ' reste ' + r.etat_regle);
    return 0;
  }
  if (cmd === 'completer-details') {
    if (!pos[0]) throw usage('completer-details <R-0001> --qui proprietaire|atelier|<bot autorisé> [--details "..."] [--fichier chemin]');
    const r = completerDetails(pos[0], { qui: o.qui, details: o.details, fichier: o.fichier });
    out(J ? JSON.stringify(r, null, 1) : r.id + ' détails complétés (+' + r.ajout + ' caractères, total ' + r.details_longueur + ') ; état ' + r.etat + ' inchangé');
    return 0;
  }
  if (cmd === 'archiver-document') {
    if (!pos[0] && !o.titre) throw usage('archiver-document "titre" --qui <bot> [--fichier|--texte] [--date] [--sorte historique|note]');
    const r = archiverDocument({ titre: o.titre || pos.join(' '), qui: o.qui, date: o.date, texte: o.texte, fichier: o.fichier, sorte: o.sorte, provenance: o.provenance });
    out(J ? JSON.stringify(r, null, 1) : (r.deja ? 'déjà là ' : 'archivé ') + r.id + '  ' + r.titre + '  (' + (r.sorte || '') + ')');
    return 0;
  }
  if (cmd === 'documents') {
    const L = documentsSur(ouvrir());
    out(J ? JSON.stringify(L, null, 1) : (L.length ? L.map(d => d.id + '  [' + d.sorte + ']  ' + d.titre + (d.date ? '  (' + d.date + ')' : '')).join('\n') : '(aucun)'));
    return 0;
  }
  if (cmd === 'voir-document') {
    if (!pos[0]) throw usage('voir-document <D-0001>');
    const v = voirDocument(pos[0]);
    if (J) out(JSON.stringify(v, null, 1));
    else console.log(v.id + '  [' + v.sorte + ']  ' + v.titre + (v.date ? '  (' + v.date + ')' : '') + '\n' + v.texte);
    return 0;
  }
  throw usage('commande inconnue : ' + cmd + ' (--aide)');
}

module.exports = { VERSION, ETATS, PORTEES, fichierBase, fichierExport, ouvrir, fermer, regles, voir, chercher, ajouter, remplacer, publier, synchroniser, examinerReponse, DECISIONS, importer, lecture, exporter,
  canon, recoupe, sApplique, OPTIONS, cli, _schemaV2: schemaV2, _schemaV3: schemaV3, copieMemoire, completerDetails, archiverDocument, voirDocument, documentsSur, lectureDocuments, retirer, fermerQuestion };

if (require.main === module) {
  let code = 0;
  try { code = cli(process.argv.slice(2)); }
  catch (e) { process.stderr.write('classeur : ' + e.message + '\n'); code = e.code_sortie || 1; }
  finally { fermer(); const t = require.cache[require.resolve('./taches.js')]; if (t) try { t.exports.fermer(); } catch (e) { /* déjà fermée */ } }
  process.exitCode = code;
}
