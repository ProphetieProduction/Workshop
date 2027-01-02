// Base de tâches unique de Grok Engine (= LA wishlist), SQLite (node:sqlite, zéro dépendance).
// Fondation BD, étape 1 (Proprietaire, 21 nov. 2026, 14 h 39) : une tâche n'existe qu'une fois ; la wishlist d'un projet
// n'est qu'un filtre (--projet). Un bot lit seulement ses lignes ouvertes (`mes`) au lieu de relire des MD.
//
// Module : const T = require('./taches.js'); T.ajouter({...}), T.changer(id, action, qui, note), T.mes(qui), T.liste({...}), T.voir(id), T.exporter()
// CLI    : node Tools/Workshop/Core/taches.js --aide
//
// Base     : Databases/Taches/taches.db (GROK_TACHES_DB pour les tests ; sinon <GROK_DONNEES>/taches.db, dossier d'essai). WAL + busy_timeout : plusieurs bots écrivent en même temps.
// Export   : taches-export.json à côté de la base (GROK_TACHES_EXPORT sinon), refait après chaque écriture : c'est l'historique suivi par git.
// Schéma   : versionné par PRAGMA user_version. L'historique est en ajout seulement (déclencheurs) ; aucune tâche ne s'efface.
// Codes    : 0 ok, 2 usage, 4 introuvable ou transition refusée, 1 autre erreur (base occupée, illisible).
// Passes   : `prendre` ouvre la passe (table passes) ; une tâche, une passe vivante (Proprietaire, 27 nov. 2026) : voir « Passes » plus bas.
// WISHLIST.md (étape 3, retirée le 23 nov. 2026) : c'était une copie générée ; taches.db est la seule liste. generer() reste pour les tests et l'import.
// refaite après chaque écriture si elle change. Une copie modifiée à la main n'est jamais écrasée (empreinte) : avertissement.
'use strict';
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const ENGINE = require('./chemins.js').ENGINE;
const VERSION = 5;
const ATTENTE_MS = 8000; // busy_timeout : une écriture attend son tour jusqu'à 8 s

// États, transitions, priorités, sources et acteurs : noyau/etats.js (une seule définition ; `taches.js etats` les liste).
const ET = require('./etats.js'), TA = ET.TACHE;
const R = require('./responsabilites.js');
const ETATS = TA.codes;            // fusionnee : fermée, absorbée dans son parent (pas une décision de Proprietaire)
const OUVERTS = TA.OUVERTS;        // ce qu'un bot a encore à faire (`mes`)
const VIVANTS = TA.VIVANTS;        // ouvertes + finie : on peut encore y fusionner ou y noter
const SOURCES = ET.SOURCE_TACHE.codes;
const SRC_COMMANDE = ET.SOURCE_COMMANDE; // source des tâches nées de bot.js (valeur stockée, voir etats.js)
const NOM_PRIO = Object.fromEntries(ET.PRIORITE.valeurs.map(v => [v.code, v.cle])); // 1 -> haute
const PROPRIETAIRE = ET.ROLES.proprietaire.qui;          // le Workshop agit au nom de Proprietaire : tout est permis
const PROGRAMMES = ET.ROLES.genie.qui;     // Genie (genie.js) : un programme, pas un bot. Il fusionne et note pour les souhaits, rien d'autre.
// Règle (Proprietaire, 21 nov. 14 h 48) : un bot n'avance QUE ses tâches (celles qu'il tient : pris_par, ou celles de son rôle). Une tâche finie reste à Proprietaire.

// Action de `changer` -> état visé, états de départ permis, réservée à Proprietaire ?, note obligatoire ? (dérivé de la table de etats.js)
const ACTIONS = Object.freeze(Object.fromEntries(TA.transitions.filter(r => r.commande).map(r => [r.action, Object.freeze({ a: r.vers, depuis: r.de, proprietaire: r.qui.every(x => x === 'proprietaire'), note: !!r.note })])));

const RACINE = () => path.resolve(process.env.GROK_RACINE || path.join(ENGINE, '..')); // dossier Grok (Jeux/, Grok_Engine/)
const DEFAUT_SECTION = require('./chemins.js').reglage('sectionsParDefaut', {}); // { "<projet>": "Section" } (<config>/sectionsParDefaut.json), défaut aucune // sinon « Nouvelles demandes (taches.db) »
const maintenant = () => new Date().toISOString();
const txt = (v, max) => String(v === undefined || v === null ? '' : v).replace(/[\r\n\t]+/g, ' ').trim().slice(0, max || 300);
const nom = v => txt(v, 40).toLowerCase();
const erreur = (m, code, statut) => Object.assign(new Error(m), { code_sortie: code, statut });
const usage = m => erreur(m, 2, 400);
const introuvable = m => erreur(m, 4, 404);
const refus = m => erreur(m, 4, 409);
// Rien ne se coupe au stockage (Proprietaire, 21 nov. 15 h 58) : seul l'affichage raccourcit. Un titre long garde une version courte
// (coupée sur un mot, « … ») et son texte complet va en tête de details. Trop long = erreur claire, jamais une coupe muette.
const MAX_TEXTE = 200000, TITRE_COURT = 160;
function entier(v, quoi) {
  const s = String(v === undefined || v === null ? '' : v).replace(/\r\n?/g, '\n').trim();
  if (s.length > MAX_TEXTE) throw usage((quoi || 'texte') + ' trop long (' + s.length + ' caractères, max ' + MAX_TEXTE + ') : rien n\'est coupé, rien n\'est écrit');
  return s;
}
const uneLigne = (v, quoi) => entier(v, quoi).replace(/\s+/g, ' '); // note, sous-ligne : tout le texte, sur une ligne
function titreCourt(v, max) {
  max = max || TITRE_COURT; const s = String(v || '').replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  let c = s.slice(0, max - 1); const e = c.lastIndexOf(' ');
  if (e >= max / 2) c = c.slice(0, e);
  return c.replace(/[\s,;:.!?(\[«"'’\-–—]+$/, '') + '…';
}
// -> { titre, details } ; si le titre a été raccourci, details commence par le texte complet (puis l'ancien details).
function formeTitre(titre, details) {
  const plein = entier(titre, 'titre'), d = entier(details, 'details'), t = titreCourt(plein);
  if (t === plein.replace(/\s+/g, ' ')) return { titre: t, details: d };
  return { titre: t, details: d === plein || d.startsWith(plein + '\n') ? d : plein + (d ? '\n\n' + d : '') };
}

// Texte complet d'une tâche : le début des détails (premier bloc), sinon le titre.
function texteComplet(t) {
  const d = String(t && t.details || '').trim();
  if (d) return d.split('\n\n')[0];
  return t.titre;
}

// Sans GROK_TACHES_DB : taches.db du dossier de données, donc celui d'essai si GROK_DONNEES est posé : un essai ne touche jamais la vraie base.
function fichierBase() { return path.resolve(process.env.GROK_TACHES_DB || path.join(require('./chemins.js').donnees(), 'taches.db')); }
function fichierExport() {
  if (process.env.GROK_TACHES_EXPORT) return path.resolve(process.env.GROK_TACHES_EXPORT);
  // Plusieurs bases d'essai nommées dans un dossier ne doivent pas écraser
  // le miroir de taches.db, ni le prendre pour la trace de leur installation.
  const f = path.parse(fichierBase());
  return path.join(f.dir, f.name + '-export.json');
}

// ---------- Ouverture et schéma ----------
let base = null, baseFichier = '';
// Le témoin reste à côté de la base si le fichier disparaît, même si le
// premier export a échoué. Sur les anciennes installations, le miroir suffit.
function verifierPresenceBase(f, vide = false) {
  if (!vide && fs.statSync(f, { throwIfNoEntry: false })?.size) return;
  const traces = [f + '.initialisee'];
  if (!vide) traces.push(f + '-wal', f + '-shm');
  if (process.env.GROK_TACHES_SANS_EXPORT !== '1') traces.push(fichierExport());
  if (traces.some(p => fs.existsSync(p)))
    throw erreur('Base de tâches absente ou vide sur une installation existante. Arrête le service et restaure la base avant de reprendre. Le miroir est préservé.', 1, 503);
}
function ouvrir() {
  const f = fichierBase();
  if (base && baseFichier === f) return base;
  fermer();
  fs.mkdirSync(path.dirname(f), { recursive: true });
  verifierPresenceBase(f);
  let db;
  try { db = new DatabaseSync(f); }
  catch (error) {
    // Propagate SQLITE_CANTOPEN (including extended codes) to every HTTP client.
    if (error.code === 'ERR_SQLITE_ERROR' && (error.errcode & 255) === 14) error.statut = 503;
    throw error;
  }
  try {
    initialiserBase(db, f);
    if (process.env.GROK_TACHES_SANS_EXPORT !== '1' && !fs.existsSync(f + '.initialisee')) {
      try { fs.writeFileSync(f + '.initialisee', 'Workshop\n', { flag: 'wx' }); }
      catch (e) { if (e.code !== 'EEXIST') throw e; }
    }
  } catch (e) {
    db.close();
    throw e;
  }
  base = db; baseFichier = f;
  reparerExport(db);
  return db;
}
function initialiserBase(db, f) {
  db.exec('PRAGMA busy_timeout = ' + ATTENTE_MS);
  if (!db.prepare('PRAGMA user_version').get().user_version) verifierPresenceBase(f, true);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  migrer(db);
  require('./projets.js').assurer(db, enTransaction); // table projects (T-000759) : semence hors Workshop, alias migrés, projet inconnu refusé
  assurerPokesProprietaire(db);
  assurerBesoins(db);
  reprendrePlaces(db, f);
  R.assurer(db, enTransaction);
  require('./recettes').assurer(db);
  // Une remise par événement de fin. L'état de la tâche reste l'unique verdict.
  db.exec(`CREATE TABLE IF NOT EXISTS remises_revue (
    fin_id INTEGER PRIMARY KEY REFERENCES historique(id),
    destinataire TEXT NOT NULL,
    etat TEXT NOT NULL ${ET.check('REMISE')},
    echeance INTEGER NOT NULL
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS supervisions (
    evenement INTEGER PRIMARY KEY, dossier TEXT NOT NULL UNIQUE REFERENCES taches(id)
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS rappels_supervision (
    coupure INTEGER REFERENCES historique(id), palier TEXT, bot TEXT NOT NULL, quand INTEGER NOT NULL,
    PRIMARY KEY(coupure,palier), UNIQUE(coupure,bot)
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS avant_geste (
    geste INTEGER PRIMARY KEY REFERENCES historique(id), fin TEXT, note TEXT, pris_par TEXT, questions TEXT NOT NULL
  )`);
  ET.ajusterDeclencheurs(db, 'taches', enTransaction); // gardes de transition générées par etats.js (idempotent, sans changer de version)
  assurerExport(db);
}
function fermer() { if (base) { try { base.close(); } catch (e) { /* déjà fermée */ } } base = null; baseFichier = ''; }
function ouverte() { return !!(base && baseFichier === fichierBase()); }

// Reprise unique de l'ancienne disposition. Ensuite, la table bots est la seule source des places et des apparences.
const PLACES_REPRISES = 0x57534231;
function reprendrePlaces(db, f) {
  const fait = () => db.prepare('PRAGMA application_id').get().application_id === PLACES_REPRISES;
  if (fait()) return;
  enTransaction(db, () => {
    if (fait()) return;
    const PF = require('../Interface/postes-fichier.js');
    const P = PF.disposition(PF.fichierPourBase(f));
    const bots = new Map(db.prepare('SELECT nom, bureau, apparence FROM bots').all().map(b => [b.nom, b]));
    const pris = new Set([...bots.values()].map(b => b.bureau).filter(Boolean));
    const elements = (P.scene && P.scene.elements) || [];
    const placements = elements.length
      ? elements.filter(e => e.bot && !e.libre).map(e => ({ bureau: e.id, nom: e.id, apparence: e.id }))
      : (P.postes || []).filter(p => p.bot && p.bot.cle).map(p => ({ bureau: p.id, nom: p.bot.cle, apparence: p.bot.cle }));
    const maj = db.prepare('UPDATE bots SET bureau = ?, apparence = ? WHERE nom = ?');
    for (const p of placements) {
      const b = bots.get(p.nom);
      if (!b || b.bureau) continue;
      if (pris.has(p.bureau)) continue;
      maj.run(p.bureau, b.apparence || p.apparence, p.nom);
      b.bureau = p.bureau;
      pris.add(p.bureau);
    }
    db.exec('PRAGMA application_id = ' + PLACES_REPRISES);
  });
}
function migrer(db) {
  const v = () => db.prepare('PRAGMA user_version').get().user_version;
  if (v() === VERSION) return;
  if (v() > VERSION) throw erreur('taches.db est en version ' + v() + ', ce code connaît la ' + VERSION + ' : mets taches.js à jour', 1, 500);
  // v2 reconstruit la table (nouvel état « fusionnee » dans le CHECK) : clés étrangères coupées le temps de la copie (règle SQLite)
  db.exec('PRAGMA foreign_keys = OFF');
  try {
    enTransaction(db, () => {
      if (v() < 1) schemaV1(db);
      if (v() < 2) schemaV2(db);
      if (v() < 3) schemaV3(db);
      if (v() < 4) schemaV4(db);
      if (v() < 5) schemaV5(db);
      const fk = db.prepare('PRAGMA foreign_key_check').all();
      if (fk.length) throw erreur('migration v2 : ' + fk.length + ' lien(s) cassé(s), rien changé', 1, 500);
    });
  } finally { db.exec('PRAGMA foreign_keys = ON'); }
}
function schemaV1(db) {
  {
    db.exec(`
      CREATE TABLE taches (
        n            INTEGER PRIMARY KEY AUTOINCREMENT,
        id           TEXT NOT NULL UNIQUE,
        projet       TEXT NOT NULL,
        titre        TEXT NOT NULL,
        details      TEXT NOT NULL DEFAULT '',
        demandeur    TEXT NOT NULL,
        destinataire TEXT,
        etat         TEXT NOT NULL DEFAULT 'envoyee' ${ET.checkIn('etat', ETATS.filter(e => e !== TA.FUSIONNEE))},
        priorite     INTEGER NOT NULL DEFAULT 2 ${ET.check('PRIORITE')},
        source       TEXT NOT NULL ${ET.check('SOURCE_TACHE')},
        parent       TEXT REFERENCES taches(id),
        note         TEXT NOT NULL DEFAULT '',
        cree         TEXT NOT NULL,
        maj          TEXT NOT NULL,
        fin          TEXT
      );
      CREATE INDEX taches_dest_etat ON taches(destinataire, etat);
      CREATE INDEX taches_projet_etat ON taches(projet, etat);
      CREATE INDEX taches_parent ON taches(parent);
      CREATE TABLE historique (
        id      INTEGER PRIMARY KEY AUTOINCREMENT,
        tache   TEXT NOT NULL REFERENCES taches(id),
        quand   TEXT NOT NULL,
        qui     TEXT NOT NULL,
        action  TEXT NOT NULL,
        de_etat TEXT,
        a_etat  TEXT,
        note    TEXT NOT NULL DEFAULT ''
      );
      CREATE INDEX historique_tache ON historique(tache, id);
      CREATE TRIGGER historique_sans_modif BEFORE UPDATE ON historique BEGIN SELECT RAISE(ABORT, 'historique en ajout seulement'); END;
      CREATE TRIGGER historique_sans_effacement BEFORE DELETE ON historique BEGIN SELECT RAISE(ABORT, 'historique en ajout seulement'); END;
      CREATE TRIGGER taches_sans_effacement BEFORE DELETE ON taches BEGIN SELECT RAISE(ABORT, 'une tâche ne s''efface pas : jette-la'); END;
    `);
    db.exec('PRAGMA user_version = 1');
  }
}
// v2 (étape 3) : place de la tâche dans un WISHLIST.md généré. ligne = texte d'origine après « - [ ] » ; sous = sous-lignes indentées.
function schemaV2(db) {
  db.exec(`
    CREATE TABLE taches_v2 (
      n            INTEGER PRIMARY KEY AUTOINCREMENT,
      id           TEXT NOT NULL UNIQUE,
      projet       TEXT NOT NULL,
      titre        TEXT NOT NULL,
      details      TEXT NOT NULL DEFAULT '',
      demandeur    TEXT NOT NULL,
      destinataire TEXT,
      etat         TEXT NOT NULL DEFAULT 'envoyee' ${ET.check('TACHE')},
      priorite     INTEGER NOT NULL DEFAULT 2 ${ET.check('PRIORITE')},
      source       TEXT NOT NULL ${ET.check('SOURCE_TACHE')},
      parent       TEXT REFERENCES taches(id),
      note         TEXT NOT NULL DEFAULT '',
      cree         TEXT NOT NULL,
      maj          TEXT NOT NULL,
      fin          TEXT,
      cle          TEXT UNIQUE,
      doc          TEXT,
      section      TEXT,
      rang         INTEGER,
      marque       TEXT,
      prefixe      TEXT,
      ligne        TEXT,
      sous         TEXT NOT NULL DEFAULT ''
    );
    INSERT INTO taches_v2 (n, id, projet, titre, details, demandeur, destinataire, etat, priorite, source, parent, note, cree, maj, fin)
      SELECT n, id, projet, titre, details, demandeur, destinataire, etat, priorite, source, parent, note, cree, maj, fin FROM taches;
    DROP TABLE taches;
    ALTER TABLE taches_v2 RENAME TO taches;
    CREATE INDEX taches_dest_etat ON taches(destinataire, etat);
    CREATE INDEX taches_projet_etat ON taches(projet, etat);
    CREATE INDEX taches_parent ON taches(parent);
    CREATE INDEX taches_doc ON taches(doc, rang);
    CREATE TRIGGER taches_sans_effacement BEFORE DELETE ON taches BEGIN SELECT RAISE(ABORT, 'une tâche ne s''efface pas : jette-la'); END;
    CREATE TABLE documents (
      doc       TEXT PRIMARY KEY,
      chemin    TEXT NOT NULL,
      projets   TEXT NOT NULL,
      gabarit   TEXT NOT NULL,
      empreinte TEXT NOT NULL,
      maj       TEXT NOT NULL
    );
  `);
  db.exec('PRAGMA user_version = 2');
}

// v3 (Genie, 21 nov. 2026) : les questions que pose la base (doublon, contradiction, information manquante), liées à l'historique.
function schemaV3(db) {
  db.exec(`
    CREATE TABLE questions (
      n        INTEGER PRIMARY KEY AUTOINCREMENT,
      id       TEXT NOT NULL UNIQUE,
      type     TEXT NOT NULL,
      sujet    TEXT NOT NULL DEFAULT '[]',
      texte    TEXT NOT NULL,
      choix    TEXT NOT NULL,
      souhait  TEXT NOT NULL,
      etat     TEXT NOT NULL DEFAULT 'ouverte' ${ET.check('QUESTION')},
      reponse  TEXT,
      qui      TEXT,
      quand    TEXT NOT NULL,
      repondue TEXT,
      resultat TEXT
    );
    CREATE INDEX questions_etat ON questions(etat, n);
    CREATE TABLE historique_questions (
      n        INTEGER PRIMARY KEY AUTOINCREMENT,
      question TEXT NOT NULL REFERENCES questions(id),
      quand    TEXT NOT NULL,
      qui      TEXT NOT NULL,
      action   TEXT NOT NULL,
      note     TEXT NOT NULL
    );
    CREATE TRIGGER historique_questions_sans_modif BEFORE UPDATE ON historique_questions BEGIN SELECT RAISE(ABORT, 'historique des questions en ajout seulement'); END;
    CREATE TRIGGER historique_questions_sans_effacement BEFORE DELETE ON historique_questions BEGIN SELECT RAISE(ABORT, 'historique des questions en ajout seulement'); END;
    CREATE TRIGGER questions_sans_effacement BEFORE DELETE ON questions BEGIN SELECT RAISE(ABORT, 'une question ne s''efface pas : réponds-y'); END;
    CREATE TRIGGER questions_reponse_gardee BEFORE UPDATE ON questions WHEN OLD.etat = 'repondue' BEGIN SELECT RAISE(ABORT, 'question déjà répondue : la réponse ne change plus'); END;
    ALTER TABLE historique ADD COLUMN question TEXT REFERENCES questions(id);
  `);
  db.exec('PRAGMA user_version = 3');
}
// v4 (21 nov. 2026, 17 h 31) : les questions des bots à Proprietaire (avant : a-repondre.json / reponses.json) vivent ici aussi.
// type « bot » ; de = auteur affiché (« Nom (via Autre nom) »), bot = son nom court, tache = la tâche concernée si on la connaît,
// ancien = id de l'ancien fichier (migration idempotente, jamais deux fois la même question).
function schemaV4(db) {
  db.exec(`
    ALTER TABLE questions ADD COLUMN de TEXT;
    ALTER TABLE questions ADD COLUMN bot TEXT;
    ALTER TABLE questions ADD COLUMN tache TEXT REFERENCES taches(id);
    ALTER TABLE questions ADD COLUMN contexte TEXT;
    ALTER TABLE questions ADD COLUMN ancien TEXT;
    CREATE UNIQUE INDEX questions_ancien ON questions(ancien) WHERE ancien IS NOT NULL;
    CREATE INDEX questions_bot ON questions(bot, etat);
  `);
  db.exec('PRAGMA user_version = 4');
}
// v5 (21 nov. 2026, 20 h 07) : les deux derniers registres entrent dans la base.
// validations : demande d'un bot « à valider par Proprietaire » (avant : validations.jsonl), liée à sa tâche (tache) et à l'élément (cible) ;
//   fermée une fois par le geste de Proprietaire (valider, annuler, modifier), jamais effacée, plus modifiée une fois fermée.
// feux_verts : un feu vert de Proprietaire (palier autorisé… ; avant : autorisations.json), sujet unique (« palier:U2 »), noté sur la tâche
//   du bot concerné ; ajout seulement.
function schemaV5(db) {
  db.exec(`
    CREATE TABLE validations (
      n       INTEGER PRIMARY KEY AUTOINCREMENT,
      id      TEXT NOT NULL UNIQUE,
      bot     TEXT NOT NULL,
      souhait TEXT NOT NULL,
      tache   TEXT REFERENCES taches(id),
      outil   TEXT NOT NULL,
      cible   TEXT NOT NULL,
      texte   TEXT NOT NULL,
      quand   TEXT NOT NULL,
      etat    TEXT NOT NULL DEFAULT 'a-valider' ${ET.check('VALIDATION')},
      geste   TEXT,
      ferme   TEXT,
      note    TEXT,
      detail  TEXT,
      ancien  INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX validations_etat ON validations(etat, bot, n);
    CREATE TRIGGER validations_sans_effacement BEFORE DELETE ON validations BEGIN SELECT RAISE(ABORT, 'une demande de validation ne s''efface pas'); END;
    CREATE TRIGGER validations_geste_garde BEFORE UPDATE ON validations WHEN OLD.etat = 'fermee' BEGIN SELECT RAISE(ABORT, 'demande déjà fermée : le geste ne change plus'); END;
    CREATE TABLE feux_verts (
      n      INTEGER PRIMARY KEY AUTOINCREMENT,
      id     TEXT NOT NULL UNIQUE,
      sujet  TEXT NOT NULL UNIQUE,
      texte  TEXT NOT NULL,
      tache  TEXT REFERENCES taches(id),
      bot    TEXT,
      quand  TEXT NOT NULL,
      par    TEXT NOT NULL,
      ancien INTEGER NOT NULL DEFAULT 0
    );
    CREATE TRIGGER feux_verts_sans_effacement BEFORE DELETE ON feux_verts BEGIN SELECT RAISE(ABORT, 'un feu vert ne s''efface pas'); END;
    CREATE TRIGGER feux_verts_gardes BEFORE UPDATE ON feux_verts WHEN OLD.id NOT LIKE '~%' BEGIN SELECT RAISE(ABORT, 'un feu vert ne change plus'); END;
  `);
  db.exec('PRAGMA user_version = 5');
}

// BEGIN IMMEDIATE : le verrou d'écriture est pris tout de suite (busy_timeout fait attendre les autres).
// Déjà dans une transaction (souhait, repondre : plusieurs écritures) : on y reste, tout ou rien.
const exportsDifferes = new WeakSet();
function enTransaction(db, fn) {
  if (db.isTransaction) return fn();
  db.exec('BEGIN IMMEDIATE');
  let r;
  try { r = fn(); db.exec('COMMIT'); }
  catch (e) { exportsDifferes.delete(db); try { db.exec('ROLLBACK'); } catch (x) { /* déjà annulée */ } throw e; }
  if (exportsDifferes.delete(db)) exporterSiAuto();
  return r;
}

// ---------- Comptes rendus de fin de passe ----------
// Tables créées au premier besoin, sans changer user_version : un taches.js plus ancien lit toujours la base.
// pokes_proprietaire : historique seulement (le bouton Poke de l'Accueil est retiré le 5 déc. 2026 ; l'horloge de Genie est le seul envoi).
// Rien ne l'écrit plus ; la table et sa colonne comptes_rendus.poke restent pour l'historique (jamais effacé).
const CODES_COMPTE_RENDU = Object.freeze(['pris', 'rien', 'bloque', 'erreur']);
function botCle(v) { return nom(v).replace(/_/g, '-'); }
function assurerPokesProprietaire(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS pokes_proprietaire (
      n            INTEGER PRIMARY KEY AUTOINCREMENT,
      id           TEXT NOT NULL UNIQUE,
      bot          TEXT NOT NULL,
      de           TEXT NOT NULL,
      quand        TEXT NOT NULL,
      poke_accueil TEXT,
      consomme     TEXT,
      consomme_par TEXT
    );
    CREATE INDEX IF NOT EXISTS pokes_proprietaire_bot_quand ON pokes_proprietaire(bot, quand);
    CREATE TRIGGER IF NOT EXISTS pokes_proprietaire_sans_effacement BEFORE DELETE ON pokes_proprietaire BEGIN
      SELECT RAISE(ABORT, 'un poke de Proprietaire ne s''efface pas');
    END;
    CREATE TABLE IF NOT EXISTS comptes_rendus (
      n      INTEGER PRIMARY KEY AUTOINCREMENT,
      id     TEXT NOT NULL UNIQUE,
      bot    TEXT NOT NULL,
      code   TEXT NOT NULL,
      tache  TEXT,
      raison TEXT NOT NULL DEFAULT '',
      quand  TEXT NOT NULL,
      poke   TEXT
    );
    CREATE INDEX IF NOT EXISTS comptes_rendus_bot_quand ON comptes_rendus(bot, quand);
    CREATE TRIGGER IF NOT EXISTS comptes_rendus_sans_effacement BEFORE DELETE ON comptes_rendus BEGIN
      SELECT RAISE(ABORT, 'un compte rendu ne s''efface pas');
    END;
    CREATE TRIGGER IF NOT EXISTS comptes_rendus_sans_retouche BEFORE UPDATE ON comptes_rendus BEGIN
      SELECT RAISE(ABORT, 'un compte rendu ne change pas');
    END;
    CREATE TABLE IF NOT EXISTS contacts (
      bot      TEXT PRIMARY KEY,
      quand    TEXT NOT NULL,
      commande TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS cibles (
      n       INTEGER PRIMARY KEY AUTOINCREMENT,
      tache   TEXT NOT NULL,
      cible   TEXT NOT NULL,
      outil   TEXT NOT NULL DEFAULT '',
      quand   TEXT NOT NULL,
      retire  TEXT
    );
    CREATE INDEX IF NOT EXISTS cibles_cible ON cibles(cible);
  `);
  assurerPasses(db);
}

// ---------- Adresse et besoins des tâches, bots inscrits (paliers et rôles uniques : T-000760, plan béton U3) ----------
// Stockage seulement : AUCUNE logique de choix ici (genie.js choisit). Colonnes et tables ajoutées au premier besoin, sans changer
// user_version (comme contacts, passes). Idempotent, sans perte de tâche.
//   taches.palier         : charge | specialiste | ouvrier (défaut ouvrier) : le SEUL mécanisme de destinataire, avec role
//   taches.role           : rôle unique (charge:<projet> | specialiste:<specialite>) ; NULL = n'importe quel bot libre du palier
//   taches.morceau        : « perso:lisa », « jeu:mars-lfg »… (continuité, un seul écrivain)
//   taches.un_seul_ecrivain : 0/1, porte sur le morceau
//   taches.verifie        : id de la tâche vérifiée (le bot qui l'a faite est exclu)
//   taches.pris_par       : le bot qui tient (ou a tenu) concrètement la tâche, écrit à l'ouverture de la passe : JAMAIS une adresse
//   bots (nom, palier, role UNIQUE, cout, webhook, actif, cree, modifie). webhook = RÉFÉRENCE (nom du fichier sous .keys/webhooks/) ;
//   jamais l'adresse ni la clé dans la base.
// Migration (une fois, puis plus rien à faire) : taches.destinataire (nom de bot) -> role/palier (le rôle du bot s'il en a un ; Proprietaire,
// le Workshop -> palier ouvrier ; sinon palier ouvrier) et pris_par (le bot qui l'a tenue, sauf tâche jamais commencée) ; une ligne
// d'historique « adresse » par tâche. bots_zones assets / test(s) -> specialiste:assets / specialiste:tests ; taches.zone idem.
// Retirés : taches.destinataire, acces_requis, cout_min, zone ; tables bots_acces, bots_zones.
const PALIERS = ET.PALIER.codes;
const COLONNES_TACHES = Object.freeze([['reserve_pour', 'TEXT'], ['experience', 'TEXT'], ['effort', 'TEXT ' + ET.checkIn('effort',['low','medium','high','xhigh'])],['livrable', 'TEXT ' + ET.checkIn('livrable', ['fabrication','standard','motion'])],['palier', "TEXT NOT NULL DEFAULT 'ouvrier' " + ET.checkIn('palier', PALIERS)], ['role', 'TEXT'], ['morceau', 'TEXT'],
  ['un_seul_ecrivain', 'INTEGER NOT NULL DEFAULT 0'], ['verifie', 'TEXT'], ['pris_par', 'TEXT'],
  ['etape', 'INTEGER CHECK (etape IS NULL OR etape >= 1)'], ['verification', 'TEXT'], ['sans_code', 'INTEGER NOT NULL DEFAULT 0 CHECK (sans_code IN (0, 1))']]);
const COLONNES_RETIREES = Object.freeze(['destinataire', 'acces_requis', 'cout_min', 'zone']);
const CHAMPS_BESOINS = Object.freeze(['morceau', 'un_seul_ecrivain', 'verifie']);
const ZONES_SPECIALITE = Object.freeze({ assets: 'specialiste:assets', test: 'specialiste:tests', tests: 'specialiste:tests' });
function assurerBesoins(db) {
  const cols = () => new Set(db.prepare('PRAGMA table_info(taches)').all().map(c => c.name));
  const colsBots = () => new Set(db.prepare('PRAGMA table_info(bots)').all().map(c => c.name));
  const table = n => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(n);
  // Widen the old two-value CHECK in one transaction without replacing the task table.
  const oldDelivery = () => cols().has('livrable') && !db.prepare("SELECT sql FROM sqlite_schema WHERE name='taches'").get().sql.includes("'motion'");
  if (oldDelivery()) enTransaction(db, () => {
    if (!oldDelivery()) return;
    const type = COLONNES_TACHES.find(([key]) => key === 'livrable')[1];
    db.exec('ALTER TABLE taches RENAME COLUMN livrable TO ancien_livrable');
    db.exec('ALTER TABLE taches ADD COLUMN livrable ' + type);
    db.exec('UPDATE taches SET livrable = ancien_livrable');
    const update=db.prepare("UPDATE taches SET livrable='motion' WHERE id=?");
    for(const t of db.prepare("SELECT id,titre FROM taches WHERE coalesce(livrable,'standard')='standard' AND etat IN " + ET.sqlIn(TA.VIVANTS) + " AND titre LIKE '%Perfect Motion%'").all()){
      if (livrableDe(t)==='motion') update.run(t.id);
    }
    db.exec('ALTER TABLE taches DROP COLUMN ancien_livrable');
  });
  const C0 = cols(), B0 = colsBots();
  if (COLONNES_TACHES.every(([c]) => C0.has(c)) && !COLONNES_RETIREES.some(c => C0.has(c)) && B0.has('palier') && B0.has('role') && B0.has('execution') && B0.has('modele') && B0.has('bureau') && B0.has('apparence') && B0.has('cle_hash') && !table('bots_acces') && !table('bots_zones')) return;
  enTransaction(db, () => {
    const C = cols();
    for (const [c, type] of COLONNES_TACHES) if (!C.has(c)) db.exec('ALTER TABLE taches ADD COLUMN ' + c + ' ' + type);
    db.exec(`
      CREATE INDEX IF NOT EXISTS taches_morceau ON taches(morceau, etat);
      CREATE INDEX IF NOT EXISTS taches_adresse ON taches(palier, role, etat);
      CREATE TABLE IF NOT EXISTS bots (
        nom     TEXT PRIMARY KEY,
        palier  TEXT NOT NULL DEFAULT 'ouvrier' ${ET.checkIn('palier', PALIERS)},
        role    TEXT,
        cout    INTEGER NOT NULL DEFAULT 2 CHECK (cout >= 1),
        webhook TEXT,
        actif   INTEGER NOT NULL DEFAULT 1 CHECK (actif IN (0, 1)),
        cree    TEXT NOT NULL,
        modifie   TEXT NOT NULL,
        bureau    TEXT,
        apparence TEXT,
        cle_hash  TEXT
      );
    `);
    const B = colsBots();
    if (!B.has('palier')) db.exec("ALTER TABLE bots ADD COLUMN palier TEXT NOT NULL DEFAULT 'ouvrier' " + ET.checkIn('palier', PALIERS));
    if (!B.has('modele')) db.exec('ALTER TABLE bots ADD COLUMN modele TEXT');
    if (!B.has('execution')) db.exec("ALTER TABLE bots ADD COLUMN execution TEXT NOT NULL DEFAULT 'webhook' " + ET.check('EXECUTION_BOT'));
    if (!B.has('role')) db.exec('ALTER TABLE bots ADD COLUMN role TEXT');
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS bots_role ON bots(role) WHERE role IS NOT NULL');
    if (!B.has('bureau')) db.exec('ALTER TABLE bots ADD COLUMN bureau TEXT');
    if (!B.has('apparence')) db.exec('ALTER TABLE bots ADD COLUMN apparence TEXT');
    if (!B.has('cle_hash')) db.exec('ALTER TABLE bots ADD COLUMN cle_hash TEXT');
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS bots_bureau ON bots(bureau) WHERE bureau IS NOT NULL');
    const quand = maintenant();
    const roleLibre = r => !db.prepare('SELECT 1 FROM bots WHERE role = ?').get(r);
    const donnerRole = (bot, r) => { if (roleLibre(r)) db.prepare('UPDATE bots SET role = ?, palier = ?, modifie = ? WHERE nom = ? AND role IS NULL').run(r, ET.PALIER.duRole(r), quand, bot); };
    // Zones assets / test(s) -> rôles de spécialiste (le premier bot de la zone, ordre du nom ; rôle unique).
    if (table('bots_zones')) {
      for (const r of db.prepare('SELECT bot, zone FROM bots_zones ORDER BY bot').all()) if (ZONES_SPECIALITE[r.zone]) donnerRole(r.bot, ZONES_SPECIALITE[r.zone]);
      db.exec('DROP TABLE bots_zones');
    }
    if (table('bots_acces')) db.exec('DROP TABLE bots_acces');
    const C2 = cols();
    // Tâches : zone assets / test(s) -> rôle de spécialiste (si elle n'avait pas déjà une adresse par destinataire).
    if (C2.has('zone')) for (const [z, r] of Object.entries(ZONES_SPECIALITE))
      db.prepare('UPDATE taches SET role = ?, palier = ? WHERE zone = ? AND role IS NULL' + (C2.has('destinataire') ? ' AND destinataire IS NULL' : '')).run(r, ET.PALIER.duRole(r), z);
    // Tâches : destinataire (nom de bot) -> role / palier, et pris_par (qui l'a tenue) ; une ligne d'historique par tâche.
    if (C2.has('destinataire')) {
      const hist = db.prepare('INSERT INTO historique (tache, quand, qui, action, de_etat, a_etat, note) VALUES (?,?,?,?,?,?,?)');
      for (const t of db.prepare('SELECT id, etat, destinataire, pris_par FROM taches WHERE destinataire IS NOT NULL ORDER BY n').all()) {
        const a = adresseDuNom(db, t.destinataire), bot = !PROPRIETAIRE.includes(nom(t.destinataire));
        const pris = t.pris_par || (bot && t.etat !== TA.ENVOYEE ? botCle(t.destinataire) : null);
        db.prepare('UPDATE taches SET role = ?, palier = ?, pris_par = ? WHERE id = ?').run(a.role, a.palier, pris, t.id);
        hist.run(t.id, quand, 'genie', 'adresse', t.etat, t.etat, 'destinataire ' + t.destinataire + ' -> ' + (a.role ? 'rôle ' + a.role : 'palier ' + a.palier) + (pris ? ' ; tenue par ' + pris : '') + ' (T-000760)');
      }
      db.exec('DROP INDEX IF EXISTS taches_dest_etat');
    }
    for (const c of COLONNES_RETIREES) if (C2.has(c)) db.exec('ALTER TABLE taches DROP COLUMN ' + c);
    if (!C.has('reserve_pour')) reprendreBauxAnciens(db, quand);
  });
}
// Migration des anciennes tâches commencées avant les passes. Le bail est
// borné, compte dans la limite du bot et ne se renouvelle pas au redémarrage.
// Ne jamais recréer une passe déjà close, notamment un dépôt en récupération.
function reprendreBauxAnciens(db, quand) {
  const anciennes = db.prepare(`SELECT id, pris_par FROM taches t WHERE etat=?
    AND NOT EXISTS (SELECT 1 FROM passes p WHERE p.tache=t.id) ORDER BY n`).all(TA.EN_COURS);
  for (const t of anciennes) {
    const bot = botCle(t.pris_par);
    const occupe = db.prepare('SELECT count(*) AS n FROM passes WHERE bot=? AND fin IS NULL AND bail>?').get(bot, quand).n;
    if (bot && occupe < paralleleDe(db, bot)) {
      enregistrerPasse(db, t, bot, 'migration', quand, BAIL_MIN_DEFAUT);
    } else {
      db.prepare('UPDATE taches SET etat=?, pris_par=NULL, maj=? WHERE id=?').run(TA.ENVOYEE, quand, t.id);
      db.prepare('INSERT INTO historique (tache,quand,qui,action,de_etat,a_etat,note) VALUES (?,?,?,?,?,?,?)')
        .run(t.id, quand, 'genie', 'liberer', TA.EN_COURS, TA.ENVOYEE, 'Migration : titulaire absent ou limite de passes atteinte.');
    }
  }
}
// Adresse d'un nom (ancien destinataire, ou « pour » d'un appelant qui nomme encore un bot) : traduite, JAMAIS stockée comme nom.
// Un rôle ou un palier écrit tel quel est pris tel quel ; Proprietaire ou le Workshop -> le chargé du projet s'il y en a un ; un bot inscrit avec un rôle ->
// ce rôle ; sinon palier ouvrier (n'importe quel ouvrier libre).
function adresseDuNom(db, v, projet) {
  const n = nom(v);
  if (!n) return ET.adresse({});
  if (ET.PALIER.duRole(n)) return ET.adresse({ role: n });
  if (PROPRIETAIRE.includes(n)) return projet && R.titulaire(db, projet) ? ET.adresse({ role: 'charge:' + projet }) : ET.adresse({});
  if (PALIERS.includes(n)) return ET.adresse({ palier: n });
  if (botCle(n)===R.nomAssistant()) return ET.adresse({role:ET.PALIER.ASSISTANT});
  if (projet && R.titulaire(db,projet)?.nom===botCle(n)) return ET.adresse({role:'charge:'+projet});
  const r = db.prepare('SELECT role FROM bots WHERE nom = ?').get(botCle(n));
  return r && r.role && ET.PALIER.duRole(r.role) ? ET.adresse({ role: r.role }) : ET.adresse({});
}
// Adresse d'une demande c : { role?, palier? } d'abord ; sinon c.pour / c.destinataire (nom, rôle ou palier) traduit ; sinon ouvrier.
function adresseDe(db, c) {
  c = c || {};
  if ((c.role !== undefined && c.role !== null && String(c.role).trim()) || (c.palier !== undefined && c.palier !== null && String(c.palier).trim())) return ET.adresse({ role: c.role, palier: c.palier });
  return adresseDuNom(db, c.pour !== undefined && c.pour !== null && c.pour !== '' ? c.pour : c.destinataire, c.projet);
}
// « pour » reste une adresse de rôle/palier pour le studio. Seul reservePour
// engage un destinataire précis. Recontrôler aussi au classement et à la prise.
function reservation(db, valeur) {
  if (valeur == null || valeur === '') return null;
  if (typeof valeur !== 'string' || !/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/i.test(valeur.trim()) || valeur.trim().length > 40)
    throw usage('Destinataire invalide.');
  const bot = botCle(valeur);
  if (!db.prepare('SELECT 1 FROM bots WHERE nom = ? AND actif = 1').get(bot))
    throw refus('Destinataire inconnu ou inactif : ' + bot);
  return bot;
}
function gardeReservation(db, t, bot) {
  if (t.reserve_pour && reservation(db, t.reserve_pour) !== botCle(bot))
    throw refus(t.id + ' est réservée à ' + t.reserve_pour);
}
const texteAdresse = a => a?.reserve_pour || a?.role || a?.palier || ET.PALIER.DEFAUT;
// Besoins d'une tâche (b déjà validé par genie.js lireBesoins) : seules les clés présentes sont écrites. Dans la transaction de l'appelant.
function ecrireBesoinsSql(db, id, b) {
  const k = CHAMPS_BESOINS.filter(c => b && b[c] !== undefined);
  if (!k.length) return;
  db.prepare('UPDATE taches SET ' + k.map(c => c + ' = ?').join(', ') + ' WHERE id = ?')
    .run(...k.map(c => c === 'un_seul_ecrivain' ? (b[c] ? 1 : 0) : (b[c] === '' ? null : b[c])), id);
}
// Le bot inscrit d'un nom : { palier, role } (non inscrit : ouvrier sans rôle).
function botInscrit(db, qui) {
  const b = botCle(qui), r = b ? db.prepare('SELECT palier, role FROM bots WHERE nom = ?').get(b) : null;
  if (r) return { palier: r.palier, role: r.role || null };
  return { palier: ET.PALIER.DEFAUT, role: null };
}
const {assistant, chargeDe} = R;
function botDuRole(db, role) {
  if (!role) return null;
  if (role===ET.PALIER.ASSISTANT || role.startsWith('charge:')) {
    const b = role===ET.PALIER.ASSISTANT ? assistant(db) : R.titulaire(db,role.slice(7));
    return b?.actif ? b.nom : null;
  }
  return db.prepare('SELECT nom FROM bots WHERE role=? AND actif=1').get(role)?.nom || null;
}
function projetDemande(db,c) {
  if (c.projet) return nom(c.projet);
  if (c.parent) return trouver(db,c.parent).projet;
  const projets = db.prepare('SELECT projet FROM mandats_production JOIN bots ON nom=bot WHERE bot=? AND actif=1').all(botCle(c.demandeur));
  return projets.length===1 ? projets[0].projet : '';
}
const estCharge = (db, qui, projet) => { const c = projet ? chargeDe(db, projet) : null; return !!c && c === botCle(qui); };
// Le bot qui tient la tâche : celui qui l'a reçue (pris_par), sinon le bot de son rôle unique ; une tâche de palier libre n'a personne.
function prisPar(db, id) { const r = db.prepare('SELECT pris_par FROM taches WHERE id = ?').get(id); return r ? r.pris_par || null : null; }
function responsable(db, t0) {
  if (t0.reserve_pour) return t0.reserve_pour;
  // Une ancienne prise n'est pas un mandat pour un dossier rendu à la file.
  if (t0.etat!==TA.EN_COURS && OUVERTS.includes(t0.etat) && t0.palier==='charge' && t0.role) return botDuRole(db,t0.role);
  return prisPar(db,t0.id) || botDuRole(db,t0.role);
}
const aLui = (db, t0, qui) => !!qui && responsable(db, t0) === botCle(qui);
// Le bot qui peut RECEVOIR cette tâche par son adresse : son rôle unique, ou (sans rôle) son palier. Un chargé ne reçoit
// jamais une tâche de palier ouvrier ; un ouvrier jamais une tâche de rôle.
function peutRecevoir(db, t0, qui) {
  if (t0.reserve_pour && (t0.reserve_pour !== botCle(qui) || !db.prepare('SELECT 1 FROM bots WHERE nom=? AND actif=1').get(t0.reserve_pour))) return false;
  if (t0.etat === TA.BLOQUEE && (t0.pris_par && t0.pris_par !== botCle(qui) || repriseAccompagnee(db, t0))) return false;
  const local = require('./execution-fonction');
  if (t0.role === local.role && local.order(db,t0.id)) return botCle(qui) === local.slot;
  if (t0.role) return botDuRole(db,t0.role)===botCle(qui);
  const b = botInscrit(db,qui);
  return botCle(qui)!==R.nomAssistant() && !/^(developpeur|releve):/.test(b.role) && b.palier===(t0.palier || ET.PALIER.DEFAUT);
}
const quiTient = (db, t0) => { const r = responsable(db, t0); return r ? r : texteAdresse(t0); };
// Besoins lus (lecture seule) : { palier, role, morceau, un_seul_ecrivain, verifie, pris_par }.
function besoinsDe(db, id) {
  const r = db.prepare('SELECT palier, role, morceau, un_seul_ecrivain, verifie, pris_par FROM taches WHERE id = ?').get(id);
  if (!r) return null;
  return { palier: r.palier || ET.PALIER.DEFAUT, role: r.role || null, morceau: r.morceau || null, un_seul_ecrivain: !!r.un_seul_ecrivain, verifie: r.verifie || null, pris_par: r.pris_par || null };
}

// ---------- Preuve d'une tâche : son étape, sa vérification, « sans code » ----------
//   taches.etape        : l'étape du projet (1, 2, 3…) ; NULL = hors étapes. À ne pas confondre avec le palier, qui est le niveau d'un bot.
//   taches.verification : une commande, lancée depuis la racine du dépôt du projet, qui prouve que la tâche est faite ; NULL = aucune.
//                         À ne pas confondre avec taches.verifie, qui est l'id d'une autre tâche que celle-ci contrôle.
//   taches.sans_code    : 1 = la tâche ne produit pas de code (décision, rangement) et finit sans commit.
// Ici : stockage, et qui a le droit d'écrire. La vérification est une commande qui sera exécutée : seuls le propriétaire et le chargé
// du projet (rôle charge:<projet>) l'écrivent, à la création (ajouter) ou après (definirPreuve). Le nom de l'appelant est celui qu'il
// déclare (--de, --qui), comme partout dans ce fichier.
const CHAMPS_PREUVE = Object.freeze(['etape', 'verification', 'sans_code']);
const ETAPE_MAX = 99, VERIFICATION_MAX = 500;
// Options lues (--etape, --verifier, --sans-code) ; valeur vide = effacer. -> objet, ou null si aucune n'est donnée.
function lirePreuve(o) {
  o = o || {};
  const p = {};
  if (o.etape !== undefined) {
    const s = String(o.etape).trim(), n = Number(s);
    if (s !== '' && (!Number.isInteger(n) || n < 1 || n > ETAPE_MAX)) throw usage('--etape : un entier de 1 à ' + ETAPE_MAX + ' (reçu « ' + o.etape + ' »)');
    p.etape = s === '' ? null : n;
  }
  if (o.verifier !== undefined) {
    const s = String(o.verifier).trim();
    if (/[\r\n]/.test(s)) throw usage('--verifier : une seule commande, sur une ligne');
    if (s.length > VERIFICATION_MAX) throw usage('--verifier : ' + VERIFICATION_MAX + ' caractères au plus (reçu ' + s.length + ') ; mets la suite dans un script');
    p.verification = s || null;
  }
  if (o['sans-code'] !== undefined) {
    const k = o['sans-code'] === true ? 'oui' : String(o['sans-code']).trim().toLowerCase();
    if (!['oui', 'non'].includes(k)) throw usage('--sans-code : oui ou non (reçu « ' + o['sans-code'] + ' »)');
    p.sans_code = k === 'oui';
  }
  return Object.keys(p).length ? p : null;
}
function gardePreuve(db, qui, projet) {
  const n = nom(qui);
  if (PROPRIETAIRE.includes(n) || botDuRole(db,'charge:'+projet)===botCle(n)) return;
  throw refus('l\'effort, l\'étape, la vérification et « sans code » d\'une tâche du projet ' + projet + ' : seuls le propriétaire et le chargé du projet (rôle charge:' + projet + ') les écrivent ; ' + (n || '(personne)') + ' ne l\'est pas');
}
// Dans la transaction de l'appelant ; seules les clés présentes sont écrites.
function ecrirePreuveSql(db, id, p) {
  const k = CHAMPS_PREUVE.filter(c => p && p[c] !== undefined);
  if (!k.length) return;
  db.prepare('UPDATE taches SET ' + k.map(c => c + ' = ?').join(', ') + ' WHERE id = ?').run(...k.map(c => c === 'sans_code' ? (p[c] ? 1 : 0) : p[c]), id);
}
function preuveSql(db, id) {
  const r = db.prepare('SELECT etape, verification, sans_code FROM taches WHERE id = ?').get(id);
  return r ? { etape: r.etape == null ? null : r.etape, verification: r.verification || null, sans_code: !!r.sans_code } : null;
}
const textePreuve = p => [p.etape != null ? 'étape ' + p.etape : '', p.verification ? 'vérification : ' + p.verification : '', p.sans_code ? 'sans code' : ''].filter(Boolean).join(' ; ') || 'aucune preuve demandée';
// Lecture seule. -> { etape, verification, sans_code }
function preuveDe(id) { const db = ouvrir(); return preuveSql(db, trouver(db, id).id); }
// Écrire la preuve d'une tâche ouverte (taches.js preuve). p : lu par lirePreuve. -> { tache, preuve }
function definirPreuve(id, p, opt) {
  const qui = nom(opt && opt.qui), db = ouvrir();
  if (!qui) throw usage('--qui requis');
  const t = enTransaction(db, () => {
    const t0 = trouver(db, id);
    if (!OUVERTS.includes(t0.etat)) throw refus(t0.id + ' : la preuve d\'une tâche « ' + t0.etat + ' » ne change plus (permis : ' + OUVERTS.join(', ') + ')');
    gardePreuve(db, qui, t0.projet);
    if (!CHAMPS_PREUVE.some(c => p && p[c] !== undefined)) return t0;
    ecrirePreuveSql(db, t0.id, p);
    const quand = maintenant();
    db.prepare('UPDATE taches SET maj = ? WHERE id = ?').run(quand, t0.id);
    db.prepare('INSERT INTO historique (tache, quand, qui, action, de_etat, a_etat, note) VALUES (?,?,?,?,?,?,?)').run(t0.id, quand, qui, 'preuve', t0.etat, t0.etat, textePreuve(preuveSql(db, t0.id)));
    return trouver(db, t0.id);
  });
  apresEcriture(t.id);
  return { tache: t, preuve: preuveSql(db, t.id) };
}

// ---------- Passes : une tâche, une passe vivante (Proprietaire, 27 nov. 2026, 15 h 09) ----------
// Lancer une passe (Claude Code, Grok CLI, un agent) EST une transition de la base : `prendre` ouvre la passe dans la même
// transaction que l'état en-cours ; `finir`, `liberer`, `bloquer` (et Proprietaire ou le chargé du projet : valider, jeter, assigner, fusionner) la ferment.
// Vivante = fin nulle et bail pas encore échu. Un bail échu = passe morte : elle est fermée (motif bail-expire) et la tâche
// revient à « envoyee » une seule fois au prochain passage du noyau (ramasserPasses). Les lanceurs (lancer-une.ps1, lancer-grok.ps1) refusent
// de démarrer sans l'id d'une passe vivante (genie.js passe-permise). Table créée au premier besoin, sans changer user_version
// (comme contacts) ; un index unique partiel garantit au niveau SQLite une seule passe ouverte par tâche.
// parallele_bots : nombre de passes vivantes permises par bot (défaut 1 ; `taches.js parallele <bot> <n> --qui proprietaire`).
const BAIL_MIN_DEFAUT = 60;      // bail d'une passe, en minutes (renouvelable : taches.js bail <passe> --qui <bot>)
const BAIL_MIN_MAX = 24 * 60;
const PARALLELE_DEFAUT = 1, PARALLELE_MAX = 10;
function assurerPasses(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS passes (
      n      INTEGER PRIMARY KEY AUTOINCREMENT,
      id     TEXT NOT NULL UNIQUE,
      bot    TEXT NOT NULL,
      tache  TEXT NOT NULL,
      outil  TEXT NOT NULL DEFAULT '',
      debut  TEXT NOT NULL,
      bail   TEXT NOT NULL,
      fin    TEXT,
      motif  TEXT
    );
    CREATE TABLE IF NOT EXISTS pending_delivery (
      passe TEXT PRIMARY KEY REFERENCES passes(id), token TEXT NOT NULL UNIQUE,
      scope TEXT NOT NULL, note TEXT NOT NULL, sha TEXT, claim TEXT, until_ms INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS executions_cli (
      passe TEXT PRIMARY KEY REFERENCES passes(id),
      modele TEXT NOT NULL, effort TEXT NOT NULL, pid INTEGER,
      modele_observe TEXT, effort_observe TEXT, session TEXT, dernier_signal TEXT, pid_cree TEXT
    );
    CREATE TABLE IF NOT EXISTS usage_passes (
      passe TEXT PRIMARY KEY REFERENCES executions_cli(passe),
      input_tokens INTEGER NOT NULL, output_tokens INTEGER NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS passes_une_ouverte ON passes(tache) WHERE fin IS NULL;
    CREATE INDEX IF NOT EXISTS passes_tache_n ON passes(tache,n);
    CREATE INDEX IF NOT EXISTS passes_bot_fin ON passes(bot, fin);
    CREATE INDEX IF NOT EXISTS passes_expiration ON passes(bail) WHERE fin IS NULL;
    CREATE TRIGGER IF NOT EXISTS passes_sans_effacement BEFORE DELETE ON passes BEGIN SELECT RAISE(ABORT, 'une passe ne s''efface pas : elle se ferme'); END;
    CREATE TRIGGER IF NOT EXISTS passes_fermee_gardee BEFORE UPDATE ON passes WHEN OLD.fin IS NOT NULL BEGIN SELECT RAISE(ABORT, 'passe déjà fermée : elle ne change plus'); END;
    CREATE TABLE IF NOT EXISTS parallele_bots (
      bot   TEXT PRIMARY KEY,
      n     INTEGER NOT NULL CHECK (n >= 0),
      par   TEXT NOT NULL,
      quand TEXT NOT NULL
    );
  `);
  // Identité du processus Codex (21 déc. 2026) : son heure de création, pour ne jamais prendre un PID recyclé pour la passe.
  if (!db.prepare('PRAGMA table_info(executions_cli)').all().some(c => c.name === 'pid_cree')) db.exec('ALTER TABLE executions_cli ADD COLUMN pid_cree TEXT');
}
function bailMinutes(v) {
  if (v === undefined || v === null || v === '') return BAIL_MIN_DEFAUT;
  const m = Number(v);
  if (!Number.isFinite(m) || m <= 0 || m > BAIL_MIN_MAX) throw usage('--bail : minutes entre 1 et ' + BAIL_MIN_MAX + ' (reçu « ' + v + ' »)');
  return m;
}
const finBail = (quand, minutes) => new Date(Date.parse(quand) + minutes * 60000).toISOString();
const vuePasse = p => p ? { id: p.id, bot: p.bot, tache: p.tache, outil: p.outil || '', debut: p.debut, bail: p.bail, fin: p.fin || null, motif: p.motif || null, vivante: !p.fin && p.bail > maintenant() } : null;
function paralleleDe(db, bot) {
  const r = db.prepare('SELECT n FROM parallele_bots WHERE bot = ?').get(botCle(bot));
  return r ? r.n : PARALLELE_DEFAUT;
}
// Ferme les passes au bail échu ; réutilise le traitement des interruptions de processus. Dans la transaction de l'appelant.
// -> ids des tâches libérées (pour l'export).
function ramasserPasses(db, quand) {
  const liberees = [];
  for (const p of db.prepare('SELECT * FROM passes WHERE fin IS NULL AND bail <= ?').all(quand)) {
    // Recheck the registered process after a service restart or a sleeping host.
    if (p.outil==='codex' && require('./execution-cli').prolonger(db,p.id,quand)) continue;
    // A declared, still running build owns its files even after a clock jump.
    if (p.outil!=='codex') {
      const x=db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='prises_webhook'").get()
        && db.prepare('SELECT pid,pid_cree FROM prises_webhook WHERE passe=?').get(p.id);
      if ((x?.pid && processusDeclare(x)!=='mort') || editeurActif(db,p.tache)) {
        db.prepare('UPDATE passes SET bail=? WHERE id=? AND fin IS NULL')
          .run(new Date(Date.parse(quand)+PRISE_SILENCE_MIN*60000).toISOString(),p.id);
        continue;
      }
    }
    if (p.outil === 'externe') {
      db.prepare("UPDATE passes SET fin = ?, motif = 'externe-echue' WHERE n = ? AND fin IS NULL").run(quand, p.n);
      const t = db.prepare('SELECT * FROM taches WHERE id = ?').get(p.tache);
      if (t && TA.EN_MAIN.includes(t.etat)) {
        const note = 'passe externe ' + p.id + ' échue (' + p.bail + ') : retour en file';
        db.prepare('UPDATE taches SET etat = ?, maj = ?, pris_par = NULL WHERE id = ?').run(TA.ENVOYEE, quand, t.id);
        db.prepare('INSERT INTO historique (tache, quand, qui, action, de_etat, a_etat, note) VALUES (?,?,?,?,?,?,?)')
          .run(t.id, quand, p.bot, 'liberer', t.etat, TA.ENVOYEE, note);
        liberees.push(t.id);
      }
      continue;
    }
    const r = interromprePasse(db, p.id, quand, 'bail échu ' + p.bail, EXPIRATION);
    if (r) liberees.push(r.tache);
  }
  return liberees;
}
// Un bail échu ou un processus disparu consomme la même reprise automatique.
// La seconde interruption laisse le travail en place pour une reprise accompagnée.
const MOTIF_COUPURE = 'processus-interrompu', EXPIRATION = 'bail-expire', MAX_COUPURES = 2;
function coupuresDAffilee(db, tache) {
  const fin = db.prepare("SELECT max(quand) AS q FROM historique WHERE tache = ? AND action IN ('finir','debloquer')").get(tache).q || '';
  let n = 0;
  for (const p of db.prepare('SELECT motif, debut FROM passes WHERE tache = ? AND fin IS NOT NULL ORDER BY n DESC LIMIT ?').all(tache, MAX_COUPURES)) {
    if (![MOTIF_COUPURE, EXPIRATION, 'prise-manquante'].includes(p.motif) || p.debut < fin) break;
    n++;
  }
  return n;
}
function interromprePasse(db, id, quand, detail, motif = MOTIF_COUPURE) {
  const p = db.prepare('SELECT * FROM passes WHERE id = ? AND fin IS NULL').get(id);
  if (!p) return null;
  db.prepare('UPDATE passes SET fin = ?, motif = ? WHERE n = ?').run(quand, motif, p.n);
  const t = db.prepare('SELECT id, etat FROM taches WHERE id = ?').get(p.tache);
  const r = { passe: p.id, tache: p.tache, etat: t ? t.etat : null, coupures: coupuresDAffilee(db, p.tache) };
  if (!t) return r;
  const quoi = 'passe ' + p.id + ' coupée' + (detail ? ' (' + txt(detail, 120) + ')' : '');
  let vers = t.etat, note = quoi + ' : tâche laissée « ' + t.etat + ' »';
  if (TA.EN_MAIN.includes(t.etat)) {
    const bloquer = r.coupures >= MAX_COUPURES, cible = bloquer ? TA.BLOQUEE : TA.ENVOYEE;
    if (ET.permis(TA, t.etat, cible, p.bot, { action: bloquer ? 'bloquer' : 'liberer', responsable: p.bot })) {
      vers = cible;
      note = bloquer ? 'coupée ' + r.coupures + ' fois (' + quoi + ') : reprise à décider, le travail reste sur le disque'
        : quoi + ' : tâche rendue pour reprise automatique, le travail reste sur le disque';
      if (bloquer) db.prepare('UPDATE taches SET etat = ?, maj = ?, note = ? WHERE id = ?').run(vers, quand, note, t.id);
      else db.prepare('UPDATE taches SET etat = ?, maj = ?, pris_par = NULL WHERE id = ?').run(vers, quand, t.id);
    }
  }
  db.prepare('INSERT INTO historique (tache, quand, qui, action, de_etat, a_etat, note) VALUES (?,?,?,?,?,?,?)')
    .run(t.id, quand, p.bot, motif, t.etat, vers, note);
  r.etat = vers;
  return r;
}
function interrompre(id, detail, motif, prise) {
  const db = ouvrir();
  const r = enTransaction(db, () => {
    // A worker may have renewed while the clock checked its process.
    // Reprise des prises manquantes (T-000869) : si le bot a déclaré sa prise entre-temps, on ne ferme rien.
    if (prise === 'sans-prise' && db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='prises_webhook'").get()
        && db.prepare('SELECT 1 FROM prises_webhook WHERE passe = ?').get(id)) return null;
    if (prise && prise !== 'sans-prise' && (!db.prepare('SELECT 1 FROM prises_webhook WHERE passe=? AND quand=? AND n=?').get(id,prise.quand,prise.n)
        || editeurActif(db,prise.tache))) return null;
    return interromprePasse(db, id, maintenant(), detail, motif || MOTIF_COUPURE);
  });
  if (r && r.tache) apresEcriture(r.tache);
  return r;
}
// Garde 1 (avant la garde d'état) : une passe vivante sur la tâche = « passe en cours » (un second réveil sur une tâche déjà prise).
function gardePasseTache(db, t0) {
  if (db.prepare('SELECT 1 FROM pending_delivery WHERE passe=(SELECT id FROM passes WHERE tache=? ORDER BY n DESC LIMIT 1)').get(t0.id))
    throw refus('Remise en attente de reprise pour '+t0.id);
  const vive = db.prepare('SELECT * FROM passes WHERE tache = ? AND fin IS NULL AND bail > ?').get(t0.id, maintenant());
  if (vive) throw refus('passe en cours : ' + t0.id + ' est déjà travaillée par ' + vive.bot + ' (passe ' + vive.id + ', bail jusqu\'à ' + vive.bail + ') ; rien n\'est lancé'); // garde-passe-vivante
}
// Ouvre la passe de la tâche t0 pour son bot (dans la transaction du prendre / reprendre). Refus : passe vivante sur la tâche,
// ou bot à son maximum de passes en parallèle. Rien n'est écrit en cas de refus (la transaction est annulée).
function ouvrirPasse(db, t0, qui, opt) {
  opt = opt || {};
  const local = require('./execution-fonction');
  const fonction = t0.role === local.role && local.order(db,t0.id);
  if ((fonction || opt.outil === 'fonction') &&
      (!fonction || opt.fonction !== local.token || botCle(qui) !== local.slot || opt.outil !== 'fonction'))
    throw refus('Cette commande doit être réservée par le plan local de Genie.');
  // Proprietaire qui ouvre à la main : la passe est au bot qui tient la tâche (ou à celui de son rôle), sinon à eux.
  const bot = botCle(PROPRIETAIRE.includes(nom(qui)) ? (responsable(db, t0) || qui) : qui), quand = maintenant();
  gardeReservation(db, t0, bot);
  require('./genie.js').gardePasse(db, bot, quand, t0, qui); // Genie dit si une passe peut s'ouvrir, dans la même transaction
  const max = paralleleDe(db, bot);
  const L = db.prepare('SELECT id, tache FROM passes WHERE bot = ? AND fin IS NULL AND bail > ?').all(bot, quand);
  if (L.length >= max) throw refus('passe en cours : ' + bot + ' a déjà ' + L.length + ' passe(s) vivante(s) (' + L.map(x => x.id + ' sur ' + x.tache).join(', ') + '), maximum ' + max + ' ; finis ou libère avant d\'en prendre une autre');
  return enregistrerPasse(db, t0, bot, opt.outil, quand, bailMinutes(opt.bail));
}
function enregistrerPasse(db, t0, bot, outil, quand, minutes) {
  const r = db.prepare('INSERT INTO passes (id, bot, tache, outil, debut, bail) VALUES (?,?,?,?,?,?)')
    .run('~' + process.pid + '-' + Date.now() + '-' + Math.random().toString(36).slice(2), bot, t0.id, txt(outil, 40), quand, finBail(quand, minutes));
  const n = Number(r.lastInsertRowid), id = 'P-' + String(n).padStart(6, '0');
  db.prepare('UPDATE passes SET id = ? WHERE n = ?').run(id, n);
  db.prepare('UPDATE taches SET pris_par = ? WHERE id = ?').run(bot, t0.id); // qui a reçu la tâche (Genie : verifie, continuité)
  return vuePasse(db.prepare('SELECT * FROM passes WHERE n = ?').get(n));
}
function fermerPassesTache(db, tache, motif, quand) {
  return db.prepare('UPDATE passes SET fin = ?, motif = ? WHERE tache = ? AND fin IS NULL').run(quand, txt(motif, 40), tache).changes;
}
// Une passe morte rend la tâche (de nouveau à faire) : l'horloge de Genie la redonne au tic suivant.
const exporterLiberees = ids => { for (const id of ids || []) apresEcriture(id); };
// Passe morte ramassée partout où le noyau passe (lecture des passes, prendre, bail…, et chaque tic de l'horloge).
function ramasser() {
  const db = ouvrir();
  if (!db.prepare('SELECT 1 FROM passes WHERE fin IS NULL AND bail <= ? LIMIT 1').get(maintenant())) return [];
  const ids = enTransaction(db, () => ramasserPasses(db, maintenant()));
  exporterLiberees(ids);
  return ids;
}
// Les passes (vivantes par défaut ; toutes : opt.toutes) ; opt.bot pour un seul bot.
function passes(opt) {
  opt = opt || {};
  ramasser();
  const ou = [], args = [];
  if (!opt.toutes) { ou.push('fin IS NULL AND bail > ?'); args.push(maintenant()); }
  if (opt.bot) { ou.push('bot = ?'); args.push(botCle(opt.bot)); }
  return ouvrir().prepare('SELECT * FROM passes' + (ou.length ? ' WHERE ' + ou.join(' AND ') : '') + ' ORDER BY n').all(...args).map(vuePasse);
}
function passe(id) {
  ramasser();
  const p = ouvrir().prepare('SELECT * FROM passes WHERE id = ?').get(String(id || '').trim().toUpperCase());
  if (!p) throw introuvable('passe introuvable : ' + (id || '(sans id)'));
  const v=vuePasse(p);
  if(p.outil==='codex') v.execution=ouvrir().prepare('SELECT * FROM executions_cli WHERE passe=?').get(p.id)||null;
  return v;
}
// Lecture seule, sans rien écrire (statut des bots, bandeau) : { <bot>: [passes vivantes] }.
function passesVivantes(bot) {
  const r = {};
  const q = 'SELECT * FROM passes WHERE fin IS NULL AND bail > ?' + (bot ? ' AND bot = ?' : '') + ' ORDER BY n';
  for (const p of ouvrir().prepare(q).all(maintenant(), ...(bot ? [bot] : []))) (r[p.bot] = r[p.bot] || []).push(vuePasse(p));
  return r;
}
// Renouveler le bail d'une passe vivante (longues passes). Le bot de la passe, Proprietaire ou le Workshop.
function renouvelerBail(cle, qui, minutes) {
  qui = nom(qui);
  if (!qui) throw usage('bail <passe|tâche> --qui <bot> [--minutes N]');
  const m = bailMinutes(minutes), db = ouvrir();
  let liberees = [];
  const r = enTransaction(db, () => {
    const quand = maintenant();
    liberees = ramasserPasses(db, quand);
    const c = String(cle || '').trim();
    const p = /^P-/i.test(c) ? db.prepare('SELECT * FROM passes WHERE id = ?').get(c.toUpperCase())
      : db.prepare('SELECT * FROM passes WHERE tache = (SELECT id FROM taches WHERE id = ? OR cle = ?) ORDER BY n DESC LIMIT 1').get(c, c);
    if (!p) throw introuvable('aucune passe pour ' + (c || '(rien)'));
    if (!PROPRIETAIRE.includes(qui) && botCle(qui) !== p.bot) throw refus('la passe ' + p.id + ' est à ' + p.bot + ' : seul son bot (ou Proprietaire) renouvelle son bail');
    if (p.fin) throw refus('passe ' + p.id + ' morte (' + (p.motif || 'fermée') + ' ' + p.fin + ') : reprends la tâche (taches.js prendre ' + p.tache + ')');
    db.prepare('UPDATE passes SET bail = ? WHERE n = ?').run(finBail(quand, m), p.n);
    return vuePasse(db.prepare('SELECT * FROM passes WHERE n = ?').get(p.n));
  });
  exporterLiberees(liberees);
  return r;
}
// ---------- Prise en charge d'une passe webhook (shift left, 22 déc. 2026) ----------
// Un ouvrier webhook qui travaille reste souvent muet dans la base jusqu'à « genie finir » : un silence ne prouve rien, et une
// passe abandonnée restait « en cours » jusqu'à la fin de son bail (2 h). Désormais le bot DÉCLARE sa passe prise en charge dès
// le réveil (taches.js prise <passe> --qui <bot>) et renouvelle ce signe pendant le travail, en nommant au besoin (--pid) un
// processus local qui fait le travail. Genie ne surveille que les passes déclarées : sans renouvellement depuis
// PRISE_SILENCE_MIN minutes ET sans processus déclaré encore vivant, la passe est fermée (processus-interrompu) et la tâche
// rendue, bloquée à la 2e coupure d'affilée. Une passe jamais déclarée garde l'ancien comportement (bail).
// « prise <passe> --voir » lit l'état sans rien renouveler : c'est ce que lit une relance pour savoir si un réveil la porte encore.
const PRISE_SILENCE_MIN = 10;
function assurerPrises(db) {
  db.exec('CREATE TABLE IF NOT EXISTS prises_webhook (passe TEXT PRIMARY KEY, bot TEXT NOT NULL, quand TEXT NOT NULL, depuis TEXT NOT NULL, pid INTEGER, pid_cree TEXT, n INTEGER NOT NULL DEFAULT 1)');
}
function trouverPasse(db, cle) {
  const c = String(cle || '').trim();
  return /^P-/i.test(c) ? db.prepare('SELECT * FROM passes WHERE id = ?').get(c.toUpperCase())
    : db.prepare('SELECT * FROM passes WHERE tache = (SELECT id FROM taches WHERE id = ? OR cle = ?) ORDER BY n DESC LIMIT 1').get(c, c);
}
// Heure de création d'un processus (ISO UTC), null s'il n'existe pas, undefined si la lecture est impossible.
function creationProcessus(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return null;
  try { process.kill(pid, 0); } catch (e) { if (e.code !== 'EPERM') return null; }
  try {
    if (process.platform !== 'win32') return new Date(fs.statSync('/proc/' + pid).ctimeMs).toISOString();
    const ps = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const script = "$p=Get-CimInstance Win32_Process -Filter 'ProcessId=" + pid + "';if($p){$p.CreationDate.ToUniversalTime().ToString('o')}";
    const out = require('child_process').execFileSync(ps, ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 20000, encoding: 'utf8' }).trim();
    return out || null;
  } catch (e) { return undefined; }
}
const memeCreation = (a, b) => { const x = Date.parse(a), y = Date.parse(b); return Number.isFinite(x) && Number.isFinite(y) && Math.abs(x - y) < 2000; };
// 'vivant' | 'mort' | 'inconnu' | null (aucun processus déclaré).
function processusDeclare(x) {
  if (!x || !x.pid) return null;
  const c = creationProcessus(x.pid);
  if (c === undefined) return 'inconnu';
  if (c === null) return 'mort';
  if (x.pid_cree && c && !memeCreation(c, x.pid_cree)) return 'mort'; // PID réutilisé par un autre processus
  return 'vivant';
}
// Only inspect the registered project on an idle/expired webhook. A stale
// lock file alone is not proof of work after an editor crash.
function editeurActif(db,tache) {
  const projet=db.prepare('SELECT projet FROM taches WHERE id=? AND NOT EXISTS (SELECT 1 FROM supervisions WHERE dossier=taches.id)').get(tache)?.projet;
  const dossier=projet && require('./projets').lire(db,projet)?.chemin;
  if (!dossier) return false;
  for (const dir of [dossier,path.join(dossier,'Unity')]) {
    const lock=path.join(dir,'Temp','UnityLockfile');
    try {
      fs.closeSync(fs.openSync(lock,'r'));
    } catch (e) {
      if (e.code==='EBUSY' || e.code==='EACCES' || e.code==='EPERM') return true;
      continue;
    }
    try {
      const instance=JSON.parse(fs.readFileSync(path.join(dir,'Library','EditorInstance.json'),'utf8'));
      if (!Number.isSafeInteger(instance.process_id) || instance.process_id<=0) continue;
      process.kill(instance.process_id,0);
      return true;
    } catch (e) { if (e.code==='EPERM') return true; }
  }
  return false;
}
function declarerPrise(cle, qui, opt) {
  opt = opt || {};
  qui = botCle(qui);
  if (!qui) throw usage('prise <P-…|id> --qui <bot> [--pid N | --sans-pid] | --voir');
  const db = ouvrir(); assurerPrises(db);
  return enTransaction(db, () => {
    const quand = maintenant();
    const p = trouverPasse(db, cle);
    if (!p) throw introuvable('aucune passe pour ' + (cle || '(rien)'));
    if (p.bot !== qui) throw refus('la passe ' + p.id + ' est à ' + p.bot + ' : seul son bot déclare sa prise en charge');
    if (p.fin || p.bail <= quand) throw refus('passe ' + p.id + ' morte (' + (p.motif || 'fermée ou bail échu') + ') : rien à déclarer');
    if (p.outil === 'fonction') throw refus('La fonction locale est déjà suivie par Genie.');
    if (p.outil === 'codex') throw refus('passe ' + p.id + ' Codex : son processus est suivi par Genie, pas de prise en charge à déclarer');
    let pid = null, cree = null;
    if (opt.pid !== undefined && opt.pid !== null && opt.pid !== '') {
      pid = Number(opt.pid);
      if (!Number.isSafeInteger(pid) || pid <= 0) throw usage('--pid : numéro de processus attendu (reçu « ' + opt.pid + ' »)');
      cree = creationProcessus(pid);
      if (cree === null) throw refus('processus ' + pid + ' introuvable : --pid doit nommer un processus qui tourne');
      if (cree === undefined) cree = null;
    }
    const avant = db.prepare('SELECT * FROM prises_webhook WHERE passe = ?').get(p.id);
    if (pid) db.prepare('INSERT INTO prises_webhook (passe, bot, quand, depuis, pid, pid_cree, n) VALUES (?,?,?,?,?,?,1) ON CONFLICT(passe) DO UPDATE SET quand = excluded.quand, pid = excluded.pid, pid_cree = excluded.pid_cree, n = n + 1')
      .run(p.id, qui, quand, quand, pid, cree);
    else if (opt.sansPid) db.prepare('INSERT INTO prises_webhook (passe, bot, quand, depuis, pid, pid_cree, n) VALUES (?,?,?,?,NULL,NULL,1) ON CONFLICT(passe) DO UPDATE SET quand = excluded.quand, pid = NULL, pid_cree = NULL, n = n + 1')
      .run(p.id, qui, quand, quand);
    else db.prepare('INSERT INTO prises_webhook (passe, bot, quand, depuis, n) VALUES (?,?,?,?,1) ON CONFLICT(passe) DO UPDATE SET quand = excluded.quand, n = n + 1')
      .run(p.id, qui, quand, quand);
    return Object.assign(etatPrise(db, p, quand), { premiere: !avant });
  });
}
function etatPrise(db, p, quand) {
  const x = db.prepare('SELECT * FROM prises_webhook WHERE passe = ?').get(p.id) || null;
  const vivante = !p.fin && p.bail > quand;
  const silence = x ? Math.round((Date.parse(quand) - Date.parse(x.quand)) / 1000) / 60 : null;
  const proc = processusDeclare(x);
  // T-000880 : une prise déclarée tient la passe tant qu'elle est vivante, même sans renouvellement.
  const porte = !!x && vivante;
  return { passe: p.id, bot: p.bot, tache: p.tache, vivante, declaree: !!x, depuis: x ? x.depuis : null, dernier: x ? x.quand : null,
    silence_min: silence, renouvellements: x ? x.n : 0, pid: x ? x.pid : null, processus: proc, seuil_min: PRISE_SILENCE_MIN, portee: porte };
}
// Lecture seule : ne renouvelle rien.
function voirPrise(cle) {
  const db = ouvrir(); assurerPrises(db);
  const p = trouverPasse(db, cle);
  if (!p) throw introuvable('aucune passe pour ' + (cle || '(rien)'));
  return etatPrise(db, p, maintenant());
}
function lignePrise(e) {
  const etat = e.vivante ? 'vivante' : 'morte';
  if (!e.declaree) return e.passe + ' ' + e.bot + ' ' + e.tache + ' (' + etat + ') : aucune prise en charge déclarée ; aucun réveil n\'a déclaré porter cette passe';
  return e.passe + ' ' + e.bot + ' ' + e.tache + ' (' + etat + ') : prise en charge déclarée depuis ' + e.depuis + ', dernier signe ' + e.dernier + ' (il y a ' + e.silence_min + ' min, seuil ' + e.seuil_min + ' min)'
    + (e.pid ? ', processus déclaré ' + e.pid + ' ' + e.processus : '') + ' -> ' + (e.portee ? 'un réveil porte encore cette passe' : 'plus aucun réveil ne porte cette passe');
}
// ---------- Envoi, prise confirmée et travail actif (T-000869, mandat T-000863, 23 déc. 2026) ----------
// Genie réserve la tâche (passe ouverte) puis poste au webhook ; un HTTP 2xx dit seulement que la routine a accepté le message.
// Chaque réservation webhook faite par le nouveau code est notée dans envois_webhook (reception = heure du 2xx, ou vide).
// Quatre états d'une passe vivante :
//   reservation : passe ouverte par Genie, webhook pas encore accepté (ou réception non notée) ;
//   reception   : le webhook a accepté le message, aucune prise en charge déclarée ;
//   prise       : prise en charge déclarée par le bot (taches.js prise) ;
//   activite    : travail réel, même silencieux : processus déclaré (--pid) encore vivant ou illisible, protection Unity
//                 (editeurActif, T-000860), ou passe Codex suivie par son processus.
// Une passe ouverte avant ce changement n'a pas de ligne envois_webhook : sans prise déclarée, elle garde l'état d'avant.
const MOTIF_PRISE_MANQUANTE = 'prise-manquante', PRISE_MANQUANTE_MIN = 15;
const LIBELLE_PHASE = { reservation: 'réservée par Genie, réception du réveil non notée, prise non confirmée',
  reception: 'réveil accepté par le webhook, prise non confirmée', prise: 'prise en charge confirmée',
  activite: 'au travail (travail réel, même silencieux)', anterieure: 'passe ouverte avant le suivi des envois' };
function assurerEnvois(db) {
  db.exec('CREATE TABLE IF NOT EXISTS envois_webhook (passe TEXT PRIMARY KEY, bot TEXT NOT NULL, tache TEXT NOT NULL, reservee TEXT NOT NULL, reception TEXT, code INTEGER)');
}
function noterReservation(passe, bot, tache) {
  if (!passe) return;
  const db = ouvrir(); assurerEnvois(db);
  db.prepare('INSERT OR IGNORE INTO envois_webhook (passe, bot, tache, reservee) VALUES (?,?,?,?)').run(passe, botCle(bot), tache, maintenant());
}
function noterReception(passe, code) {
  if (!passe) return;
  const db = ouvrir(); assurerEnvois(db);
  db.prepare('UPDATE envois_webhook SET reception = COALESCE(reception, ?), code = ? WHERE passe = ?').run(maintenant(), Number(code) || null, passe);
}
const tableExiste = (db, nom) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(nom);
// État d'une passe (ligne de passes). Lecture seule.
function phasePasse(db, p) {
  const codex = p.outil === 'codex' || !!db.prepare("SELECT 1 FROM bots WHERE nom = ? AND execution = 'codex'").get(p.bot);
  const x = tableExiste(db, 'prises_webhook') ? db.prepare('SELECT * FROM prises_webhook WHERE passe = ?').get(p.id) : null;
  const proc = x ? processusDeclare(x) : null;
  let phase;
  if (codex || p.outil === 'fonction') phase = 'activite';
  else if ((x && x.pid && proc !== 'mort') || editeurActif(db, p.tache)) phase = 'activite';
  else if (x) phase = 'prise';
  else if (tableExiste(db, 'envois_webhook') && db.prepare('SELECT reception FROM envois_webhook WHERE passe = ?').get(p.id)?.reception) phase = 'reception';
  else if (tableExiste(db, 'envois_webhook') && db.prepare('SELECT 1 FROM envois_webhook WHERE passe = ?').get(p.id)) phase = 'reservation';
  else phase = 'anterieure';
  return { passe: p.id, bot: p.bot, tache: p.tache, phase, libelle: LIBELLE_PHASE[phase], auTravail: phase === 'prise' || phase === 'activite' || phase === 'anterieure',
    declaree: !!x, processus: proc };
}
// Phases des passes vivantes, par bot. Lecture seule.
function phasesVivantes() {
  const db = ouvrir(), R = {};
  for (const p of db.prepare('SELECT * FROM passes WHERE fin IS NULL AND bail > ? ORDER BY n').all(maintenant())) (R[p.bot] = R[p.bot] || []).push(phasePasse(db, p));
  return R;
}
// Réponse tardive : la dernière passe de la tâche a été fermée faute de prise confirmée, ou une passe plus ancienne du même bot
// l'a été et la tâche a été redonnée depuis. -> la passe fermée, ou null.
function passeFermeeSansPrise(db, tache, qui) {
  const derniere = db.prepare('SELECT * FROM passes WHERE tache = ? ORDER BY n DESC LIMIT 1').get(tache);
  if (!derniere) return null;
  if (derniere.fin && derniere.motif === MOTIF_PRISE_MANQUANTE) return derniere;
  if (!derniere.fin && qui) return db.prepare('SELECT * FROM passes WHERE tache = ? AND bot = ? AND n < ? AND motif = ? ORDER BY n DESC LIMIT 1')
    .get(tache, botCle(qui), derniere.n, MOTIF_PRISE_MANQUANTE) || null;
  return null;
}

// Rouvrir une passe sur une tâche déjà en cours sans passe vivante (passe d'avant le 27 nov., ou fermée à la main).
function reprendre(id, qui, opt) {
  qui = nom(qui);
  if (!qui) throw usage('reprendre <id> --qui <bot>');
  const db = ouvrir();
  let liberees = [];
  const t = enTransaction(db, () => {
    liberees = ramasserPasses(db, maintenant());
    const t0 = trouver(db, id);
    if (!PROPRIETAIRE.includes(qui) && !aLui(db, t0, qui))
      throw refus(t0.id + ' est à ' + quiTient(db, t0) + ' : un bot ne reprend que ses propres tâches');
    if (t0.etat !== TA.EN_COURS) throw refus(t0.id + ' est « ' + t0.etat + ' » : reprendre sert à une tâche en cours sans passe vivante (sinon : prendre)');
    gardePasseTache(db, t0);
    if (!PROPRIETAIRE.includes(botCle(qui))) {
      const vieille = passeFermeeSansPrise(db, t0.id, null);
      if (vieille) throw refus(t0.id + ' : la passe ' + vieille.id + ' a été fermée faute de prise en charge confirmée ; un réveil tardif ne rouvre pas de passe, Genie redonne la tâche.');
    }
    const p = ouvrirPasse(db, t0, qui, opt);
    db.prepare('INSERT INTO historique (tache, quand, qui, action, de_etat, a_etat, note) VALUES (?,?,?,?,?,?,?)').run(t0.id, p.debut, qui, 'reprendre', t0.etat, t0.etat, 'passe ' + p.id);
    return Object.defineProperty(trouver(db, t0.id), 'passe', { value: p, enumerable: false });
  });
  exporterLiberees(liberees);
  apresEcriture(t.id);
  return t;
}
// Nombre de passes en parallèle d'un bot : lire (n absent) ou régler (Proprietaire ou le Workshop).
function parallele(bot, n, qui) {
  const b = botCle(bot);
  if (!b) throw usage('parallele <bot> [<n> --qui proprietaire]');
  const db = ouvrir();
  if (n === undefined || n === null || n === '') return { bot: b, n: paralleleDe(db, b), defaut: !db.prepare('SELECT 1 FROM parallele_bots WHERE bot = ?').get(b) };
  qui = nom(qui);
  if (!PROPRIETAIRE.includes(qui)) throw refus('seul Proprietaire (ou le Workshop) règle le nombre de passes en parallèle');
  const v = Number(n);
  if (!Number.isInteger(v) || v < 0 || v > PARALLELE_MAX) throw usage('parallele : entier de 0 à ' + PARALLELE_MAX);
  db.prepare('INSERT INTO parallele_bots (bot, n, par, quand) VALUES (?,?,?,?) ON CONFLICT(bot) DO UPDATE SET n = excluded.n, par = excluded.par, quand = excluded.quand').run(b, v, qui, maintenant());
  return { bot: b, n: v, defaut: false };
}
// Bandeau PASSE EN COURS (tête de chaque commande d'un bot) : '' si le bot n'a aucune passe vivante.
function lignePasse(qui) {
  const b = botCle(qui);
  if (!b || PAS_DES_BOTS.has(b)) return '';
  let L = [];
  try { L = passesVivantes(b)[b] || []; } catch (e) { return ''; }
  if (!L.length) return '';
  const p = L[0], heure = new Date(p.bail).toLocaleTimeString('fr-CA', { hour: '2-digit', minute: '2-digit' });
  return 'PASSE EN COURS : ' + L.map(x => x.id + ' sur ' + x.tache).join(', ') + ' (bail jusqu\'à ' + heure + '). Si tu ES cette passe, continue ' +
    '(longue passe : taches.js bail ' + p.id + ' --qui ' + b + '). Si la liste t\'écrit que ton CLI a fini (« continue ta passe »), c\'est la tienne : continue-la et finis ou bloque. Sinon (autre session) : ne commence rien, ne committe rien, réponds « passe en cours ».';
}

// ---------- Cibles : quelle tâche (ou question) vise quel objet (noyau/objets.js, Proprietaire 23 nov. 2026) ----------
// Un correctif demandé dans un outil ne s'écrit PAS dans la fiche de l'objet : la tâche porte la demande, ce lien dit sur quoi.
// L'outil voit « correctif en cours » en demandant à la base (ciblesOuvertes) ; la tâche fermée, la marque disparaît seule.
// cible = chemin relatif à Grok_Engine, en « / » (un dossier d'article, ou un fichier : un clip d'animation, une voix…).
function lierCible(tache, cible, outil) {
  const db = ouvrir(), c = String(cible || '').replace(/\\/g, '/');
  if (!tache || !c) throw usage('lierCible : tâche et cible requises');
  db.prepare('INSERT INTO cibles (tache, cible, outil, quand) VALUES (?,?,?,?)').run(String(tache), c, txt(outil, 40), maintenant());
}
function retirerCible(tache, cible) {
  ouvrir().prepare('UPDATE cibles SET retire = ? WHERE tache = ? AND cible = ? AND retire IS NULL').run(maintenant(), String(tache), String(cible || '').replace(/\\/g, '/'));
}
// { <cible>: [{ tache, sorte: 'tache'|'question', etat, titre, pour, outil }] } pour les liens encore vivants (tâche ouverte, question ouverte).
// pour : le rôle ou le palier de la tâche (« proprietaire » pour une question) ; jamais un nom de bot comme adresse.
// prefixe : ne garder que les cibles sous ce chemin (ex. « Catalog/Characters/Animations/Library »).
function ciblesOuvertes(prefixe) {
  const db = ouvrir(), p = String(prefixe || '').replace(/\\/g, '/'), res = {};
  const lignes = db.prepare('SELECT tache, cible, outil FROM cibles WHERE retire IS NULL' + (p ? " AND (cible = ? OR cible LIKE ? ESCAPE '!')" : '')).all(...(p ? [p, p.replace(/[!%_]/g, '!$&') + '/%'] : []));
  const vivantes = new Set([...TA.OUVERTS, TA.FINIE]);
  for (const l of lignes) {
    let x = null;
    if (/^Q-/.test(l.tache)) { const q = db.prepare('SELECT id, etat, texte FROM questions WHERE id = ?').get(l.tache); if (q && q.etat === 'ouverte') x = { tache: q.id, sorte: 'question', etat: q.etat, titre: q.texte, pour: 'proprietaire' }; }
    else { const t = db.prepare('SELECT id, etat, titre, palier, role FROM taches WHERE id = ?').get(l.tache); if (t && vivantes.has(t.etat)) x = { tache: t.id, sorte: 'tache', etat: t.etat, titre: t.titre, pour: texteAdresse(t) }; }
    if (x) (res[l.cible] = res[l.cible] || []).push(Object.assign(x, { outil: l.outil }));
  }
  return res;
}

// ---------- Contacts : le dernier signe de vie de chaque bot (ARCHITECTURE.md §5, Proprietaire 23 nov. 2026) ----------
// Une ligne par bot, réécrite à chaque commande d'un bot (taches.js, classeur.js, genie.js, bot.js, avec --qui).
// Le bot n'a rien à faire de plus : c'est un effet de ce qu'il fait déjà. Sert seulement à la face du bot (statut-bots.js).
// Proprietaire et le Workshop ne sont pas des bots : jamais notés. Ne fait JAMAIS échouer la commande (base occupée, droits…).
const PAS_DES_BOTS = new Set(['proprietaire', 'atelier', 'genie', 'observateur']);
function noterContact(qui, commande) {
  const b = botCle(qui);
  if (!b || PAS_DES_BOTS.has(b)) return false;
  try {
    ouvrir().prepare('INSERT INTO contacts (bot, quand, commande) VALUES (?,?,?) ON CONFLICT(bot) DO UPDATE SET quand = excluded.quand, commande = excluded.commande')
      .run(b, maintenant(), txt(commande, 40));
    return true;
  } catch (e) { return false; }
}
// { <bot>: { quand, commande } }
function contacts() {
  const r = {};
  for (const x of ouvrir().prepare('SELECT bot, quand, commande FROM contacts').all()) r[x.bot] = { quand: x.quand, commande: x.commande };
  return r;
}
function idJournal(prefixe, quand, bot) {
  return prefixe + '-' + String(quand).slice(0, 19).replace(/[-:]/g, '').replace('T', '-') + '-' + String(bot || 'x').slice(0, 12);
}
function insererCompteRendu(db, bot, code, idTache, raison, quand) {
  let id = idJournal('CR', quand, bot);
  if (db.prepare('SELECT id FROM comptes_rendus WHERE id = ?').get(id)) id += '-' + (1 + (db.prepare('SELECT n FROM comptes_rendus ORDER BY n DESC LIMIT 1').get() || { n: 0 }).n);
  db.prepare('INSERT INTO comptes_rendus (id, bot, code, tache, raison, quand) VALUES (?,?,?,?,?,?)')
    .run(id, bot, code, idTache || null, raison, quand);
  return id;
}
function compteRendu(qui, code, raison, tache, opt) {
  const bot = botCle(qui);
  if (!bot) throw usage('compte-rendu --qui <bot> requis');
  code = nom(code);
  if (!CODES_COMPTE_RENDU.includes(code)) throw usage('code de compte rendu inconnu : ' + (code || '(vide)') + ' (' + CODES_COMPTE_RENDU.join(', ') + ')');
  const idTache = String(tache || '').trim();
  if ((code === 'pris' || code === 'bloque') && !idTache) throw usage('compte-rendu ' + code + ' <id> --qui <bot> : l\'id de la tâche est requis');
  raison = uneLigne(raison || '', 'raison');
  const db = ouvrir();
  assurerPokesProprietaire(db);
  const r = enTransaction(db, () => {
    const quand = (opt && opt.quand) ? String(opt.quand) : maintenant();
    let titre = '';
    if (idTache) {
      try { const t0 = trouver(db, idTache); titre = t0.titre || ''; } catch (e) { if (code === 'pris' || code === 'bloque') throw e; }
    }
    const id = insererCompteRendu(db, bot, code, idTache, raison, quand);
    return { id, bot, code, tache: idTache || null, titre: titreCourt(titre, 80), raison, quand };
  });
  try { exporterSiAuto(); } catch (e) { /* le compte rendu est déjà dans la base */ }
  return r;
}
function typologieBulle(code) {
  if (code === 'pris') return 'pris';
  if (code === 'rien') return 'rien';
  if (code === 'bloque' || code === 'erreur') return 'alerte';
  return 'ancien'; // codes d'avant le 5 déc. 2026 : pas de bulle
}
function texteBulle(type, cr) {
  if (type === 'pris') return '✅ ' + (cr.tache || '') + (cr.titre ? ' ' + cr.titre : '');
  if (type === 'rien') return '🤷 rien';
  return '⚠️ ' + (cr.code === 'bloque' ? 'bloqué' : 'erreur') + (cr.tache ? ' ' + cr.tache : '');
}
// Bulle de la scène (étape 3, 28 nov. 2026) : aucune durée propre, elle vit autant que l'état qui la crée, lu dans la base.
// Le dernier compte rendu du bot reste jusqu'à sa passe suivante ; un « pris » (✅ tâche en cours) seulement tant que sa passe est ouverte.
function bulleCompteRendu(qui) {
  const bot = botCle(qui);
  if (!bot) return null;
  const db = ouvrir();
  assurerPokesProprietaire(db);
  const cr = db.prepare('SELECT * FROM comptes_rendus WHERE bot = ? ORDER BY quand DESC, n DESC LIMIT 1').get(bot);
  if (!cr) return null;
  if (db.prepare('SELECT 1 FROM passes WHERE bot = ? AND debut > ? LIMIT 1').get(bot, cr.quand)) return null; // une nouvelle passe l'efface
  let titre = '', etat = '';
  if (cr.tache) { try { const t = trouver(db, cr.tache); titre = t.titre || ''; etat = t.etat || ''; } catch (e) { /* tâche disparue */ } }
  const vue = { code: cr.code, tache: cr.tache || '', titre: titreCourt(titre, 40), raison: cr.raison || '', quand: cr.quand };
  let type = typologieBulle(cr.code);
  // T-000656 : un « pris » ✅ ne reste pas vert si la tâche a été bloquée depuis (capture de Proprietaire, 28 nov. 17 h 01 : T-000649) -> ⚠️ bloqué.
  if (type === 'pris' && etat === 'bloquee') { type = 'alerte'; vue.code = 'bloque'; }
  else if (type === 'pris' && !db.prepare('SELECT 1 FROM passes WHERE tache = ? AND fin IS NULL AND bail > ?').get(cr.tache, maintenant())) return null; // passe fermée
  if (type === 'ancien') return null; // Z de la scène suffisent
  return { bot, type, texte: texteBulle(type, vue).trim(), raison: vue.raison, quand: cr.quand, tache: vue.tache, titre: vue.titre, code: cr.code };
}
function bullesScene() {
  const db = ouvrir();
  assurerPokesProprietaire(db);
  return db.prepare('SELECT DISTINCT bot FROM comptes_rendus ORDER BY bot').all().map(r => bulleCompteRendu(r.bot)).filter(Boolean);
}

// ---------- Lecture ----------
const COLS = 'id, projet, titre, details, demandeur, palier, role, reserve_pour, pris_par, etat, priorite, source, parent, note, cree, maj, fin, livrable, effort, experience'; // court : mes, liste
const COLS_MD = COLS + ', cle, doc, section, rang, marque, prefixe, ligne, sous';
function trouver(db, id) {
  const t = db.prepare('SELECT ' + COLS + ' FROM taches WHERE id = ? OR cle = ?').get(String(id || '').trim(), String(id || '').trim());
  if (!t) throw introuvable('tâche introuvable : ' + (id || '(sans id)'));
  return t;
}
function voir(id) {
  const db = ouvrir();
  const trouvee = trouver(db, id);
  const tache = Object.assign({}, trouvee, db.prepare('SELECT cle, doc, section, rang, ligne, sous FROM taches WHERE id = ?').get(trouvee.id));
  const historique = db.prepare('SELECT quand, qui, action, de_etat, a_etat, note FROM historique WHERE tache = ? ORDER BY id').all(tache.id);
  const revue = tache.etat === TA.FINIE && db.prepare("SELECT destinataire,etat,echeance FROM remises_revue WHERE fin_id=(SELECT max(id) FROM historique WHERE tache=? AND action='finir')").get(tache.id);
  return revue ? { tache, historique, revue } : { tache, historique };
}
function listeEtats(etat) {
  if (!etat) return VIVANTS; // par défaut : tout ce qui n'est pas classé (validee, jetee, fusionnee)
  if (etat === 'tout') return ETATS;
  const l = String(etat).split(',').map(s => s.trim()).filter(Boolean); // codes exacts (le français courant : CLI liste, via etats.js)
  for (const e of l) if (!TA.connu(e)) throw usage('état inconnu : ' + e + ' (' + ETATS.join(', ') + ', tout ; `taches.js etat "' + e + '"` donne le code)');
  return l;
}
function liste(opt) {
  opt = opt || {};
  const etats = listeEtats(opt.etat);
  const ou = ['etat IN (' + etats.map(() => '?').join(',') + ')'], args = etats.slice();
  if (opt.projet) { ou.push('projet = ?'); args.push(require('./projets.js').resoudre(ouvrir(), nom(opt.projet)) || nom(opt.projet)); }
  // Adresse (T-000760) : --role r | --palier p ; --par <bot> : les tâches que ce bot tient (pris_par) ou celles de son rôle unique.
  if (opt.role) { ou.push('role = ?'); args.push(ET.roleValide(opt.role)); }
  if (opt.palier) { ou.push('palier = ? AND role IS NULL'); args.push(ET.PALIER.resoudre(opt.palier)); }
  if (opt.par) {
    const b = botCle(opt.par), db = ouvrir(), r = botInscrit(db,b).role;
    const roles = db.prepare("SELECT 'charge:'||projet role FROM mandats_production WHERE bot=?").all(b).map(x=>x.role);
    if (r && !r.startsWith('charge:') && r!==ET.PALIER.ASSISTANT) roles.push(r);
    if (b===R.nomAssistant()) roles.push(ET.PALIER.ASSISTANT);
    const rendu = "(palier='charge' AND role IS NOT NULL AND etat IN "+ET.sqlIn(OUVERTS.filter(e=>e!==TA.EN_COURS))+")";
    ou.push('(reserve_pour=? OR (reserve_pour IS NULL AND ((pris_par=? AND NOT '+rendu+')'+(roles.length?' OR (role IN ('+roles.map(()=>'?').join(',')+') AND (pris_par IS NULL OR '+rendu+'))':'')+')))');
    args.push(b,b,...roles);
  }
  return ouvrir().prepare('SELECT ' + COLS + ' FROM taches WHERE ' + ou.join(' AND ') + ' ORDER BY priorite, n').all(...args);
}
// Les tâches ouvertes d'un bot, et rien d'autre : celles qu'il tient (pris_par) et celles de son rôle unique ; triées pour le réveil
// (en cours et urgentes d'abord). L'affichage court est dans le CLI.
function mes(qui, opt) {
  qui = nom(qui); if (!qui) throw usage('--qui <bot> requis');
  return ordonnerMes(liste({ projet: opt && opt.projet, par: qui, etat: OUVERTS.join(',') }));
}

// ---------- Dépendances entre tâches (table attentes, 28 nov. 2026) ----------
//   node Tools/Workshop/Core/taches.js attend <id> <id-dont-elle-depend>... --qui <qui> [--retirer]
//   node Tools/Workshop/Core/taches.js ajouter "titre" ... --attend T-1,T-2
// Une tâche qui dépend d'une autre ne commence qu'une fois l'autre VALIDÉE (jugée par le chargé du projet ou Proprietaire, ou prouvée) :
// « finie » attend encore la revue et peut être refusée (22 déc. 2026, T-000826 lancée sur T-000825 finie puis refusée). Jetée et fusionnée ne libèrent pas.
// Celui qui crée une tâche dit de quoi elle dépend ; le chargé du projet complète si c'est manquant. Table créée au premier besoin,
// sans changer user_version. Le champ `parent` n'est PAS utilisé (il sert à la fusion des doublons).
const SATISFAITES = TA.FAITS; // finie, validee (continuité des morceaux, etc.)
const DEPENDANCES_SATISFAITES = Object.freeze([TA.VALIDEE]); // attentes : validee seulement (finie = encore en revue)
function tableAttentes(db) { return !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'attentes'").get(); }
function assurerAttentes(db) {
  if (tableAttentes(db)) return;
  enTransaction(db, () => db.exec(`
    CREATE TABLE IF NOT EXISTS attentes (
      n      INTEGER PRIMARY KEY AUTOINCREMENT,
      tache  TEXT NOT NULL REFERENCES taches(id),
      attend TEXT NOT NULL REFERENCES taches(id),
      quand  TEXT NOT NULL,
      par    TEXT NOT NULL,
      UNIQUE (tache, attend),
      CHECK (tache <> attend)
    );
    CREATE INDEX IF NOT EXISTS attentes_attend ON attentes(attend);
  `));
}
// Ce dont dépend une tâche : [{ id, etat, titre, ok }] (ok = validée).
function attenteDe(db, id) {
  if (!tableAttentes(db)) return [];
  return db.prepare('SELECT t.id, t.etat, t.titre FROM attentes a JOIN taches t ON t.id = a.attend WHERE a.tache = ? ORDER BY a.n').all(id)
    .map(r => ({ id: r.id, etat: r.etat, titre: r.titre, ok: DEPENDANCES_SATISFAITES.includes(r.etat) }));
}
// Parmi ces tâches, celles qui attendent encore quelque chose : Map id -> [dépendances pas encore faites].
function enAttente(db, ids) {
  const m = new Map();
  if (!ids || !ids.length || !tableAttentes(db)) return m;
  const q = db.prepare('SELECT a.tache, t.id, t.etat, t.titre FROM attentes a JOIN taches t ON t.id = a.attend WHERE a.tache = ?');
  for (const id of ids) {
    const manque = q.all(id).filter(r => !DEPENDANCES_SATISFAITES.includes(r.etat)).map(r => ({ id: r.id, etat: r.etat, titre: r.titre }));
    if (manque.length) m.set(id, manque);
  }
  return m;
}
// Tâches libérées par la fin de `id` : celles qui l'attendaient, encore ouvertes, et qui n'attendent plus rien (Genie choisit leur bot
// par leur palier ou leur rôle). [{ id, palier, role, etat }]. Lecture seule ; jamais d'erreur : en cas de doute, aucune.
function liberees(id) {
  try {
    const db = ouvrir();
    if (!tableAttentes(db)) return [];
    const ids = db.prepare('SELECT DISTINCT tache FROM attentes WHERE attend = ?').all(id).map(r => r.tache);
    if (!ids.length) return [];
    const encore = enAttente(db, ids), ouvertes = [TA.ENVOYEE, TA.RECUE, TA.EN_COURS];
    return ids.filter(x => !encore.has(x)).map(x => trouver(db, x)).filter(t => ouvertes.includes(t.etat))
      .map(t => ({ id: t.id, palier: t.palier, role: t.role || null, etat: t.etat }));
  } catch (e) { return []; }
}
// Ids de tâches qui attendent encore. Jamais d'erreur : en cas de doute, on ne filtre rien.
function idsEnAttente(ids) { try { return new Set(enAttente(ouvrir(), ids).keys()); } catch (e) { return new Set(); } }
function resoudreIds(db, ids) {
  const l = [].concat(ids || []).map(x => String(x).split(',')).reduce((a, b) => a.concat(b), []).map(s => s.trim()).filter(Boolean);
  return [...new Set(l.map(x => trouver(db, x).id))];
}
function atteint(db, depart, cible, vus) { // vrai si `cible` est dans les dépendances (directes ou non) de `depart`
  vus = vus || new Set();
  if (depart === cible) return true;
  if (vus.has(depart)) return false;
  vus.add(depart);
  return db.prepare('SELECT attend FROM attentes WHERE tache = ?').all(depart).some(r => atteint(db, r.attend, cible, vus));
}
// Avant de créer une tâche : vérifie ses dépendances (elles existent), sans rien écrire. -> ids canoniques.
function verifierDeps(deps) { return resoudreIds(ouvrir(), deps); }
// Dit de quoi la tâche `id` dépend (ajoute) ou n'en dépend plus (opt.retirer). Qui : le créateur de la tâche, le chargé du projet, le propriétaire.
function declarer(id, deps, qui, opt) {
  if (opt?.passe !== undefined && !lot) return enLot(() => declarer(id,deps,qui,opt));
  opt = opt || {};
  qui = nom(qui);
  if (!qui) throw usage('--qui requis (le créateur de la tâche, le chargé du projet ou Proprietaire)');
  const db = ouvrir();
  assurerAttentes(db);
  return enTransaction(db, () => {
    const t0 = trouver(db, id);
    if (!OUVERTS.includes(t0.etat)) throw refus(t0.id + ' : rouvre la tâche avant de modifier ses prérequis.');
    if (!(PROPRIETAIRE.includes(qui) || estCharge(db, qui, t0.projet) || PROGRAMMES.includes(qui) || (t0.demandeur && t0.demandeur === qui))) throw refus(t0.id + ' : seul son créateur (' + (t0.demandeur || '?') + '), le chargé du projet ou Proprietaire dit de quoi elle dépend');
    const l = resoudreIds(db, deps);
    if (!l.length) throw usage('attend <id> <id-dont-elle-depend>... --qui <qui> [--retirer]');
    const quand = maintenant();
    for (const d of l) {
      if (d === t0.id) throw usage(t0.id + ' ne peut pas dépendre d\'elle-même');
      if (opt.retirer) {
        if (db.prepare('DELETE FROM attentes WHERE tache = ? AND attend = ?').run(t0.id, d).changes) hist(db, t0.id, qui, 'attend-retire', t0.etat, 'n\'attend plus ' + d);
        continue;
      }
      if (atteint(db, d, t0.id)) throw refus('dépendance circulaire refusée : ' + d + ' dépend déjà (directement ou non) de ' + t0.id);
      if (db.prepare('INSERT OR IGNORE INTO attentes (tache, attend, quand, par) VALUES (?,?,?,?)').run(t0.id, d, quand, qui).changes) hist(db, t0.id, qui, 'attend', t0.etat, 'attend ' + d);
    }
    const attend = attenteDe(db, t0.id);
    if (opt.passe !== undefined) {
      if (opt.retirer || !estCharge(db,qui,t0.projet) || t0.role !== 'charge:'+t0.projet ||
          !db.prepare('SELECT 1 FROM passes WHERE id=? AND tache=? AND bot=? AND fin IS NULL AND bail>?').get(String(opt.passe),t0.id,botCle(qui),maintenant()))
        throw refus('La remise exige la passe active du chargé sur son mandat.');
      const pending = attend.filter(a=>!a.ok);
      if (!pending.length) throw refus('Tout est validé, poursuis le mandat.');
      const step = db.prepare('SELECT etape FROM taches WHERE id=?').get(t0.id).etape;
      for (const a of pending) {
        const dep = trouver(db,a.id);
        if (FERMEES.includes(dep.etat) || (step!=null && dep.projet===t0.projet && dep.etape>step))
          throw refus('Attente impossible sur '+a.id+' : vérifier son étape et son état.');
      }
      changer(t0.id,'liberer',qui,'Reprendre après validation de '+pending.map(a=>a.id).join(', '));
    }
    return { tache: trouver(db, t0.id), attend };
  });
}
// Garde du `prendre` d'un bot : une tâche qui attend une autre ne commence pas avant que l'autre soit finie.
// ---------- Les étapes d'un projet (plan béton P3.4) ----------
// L'étape ouverte d'un projet est la plus petite étape qui a encore une tâche pas fermée (fermée = validée, jetée ou fusionnée ; une
// tâche finie attend son jugement : son étape reste ouverte). Une tâche d'une étape plus haute n'est pas donnée ni prise.
// Une tâche sans étape n'est jamais retenue. Le propriétaire n'est pas retenu quand il prend à la main.
const FERMEES = Object.freeze([TA.VALIDEE, TA.JETEE, TA.FUSIONNEE]);
function etapesOuvertes() { // Map projet -> étape ouverte
  return new Map(ouvrir().prepare('SELECT projet, MIN(etape) AS e FROM taches WHERE etape IS NOT NULL AND etat NOT IN ' + ET.sqlIn(FERMEES) + ' GROUP BY projet').all().map(r => [r.projet, r.e]));
}
function gardeEtape(db, t0) {
  const r = db.prepare('SELECT etape FROM taches WHERE id = ?').get(t0.id);
  if (!r || r.etape == null) return;
  const o = db.prepare('SELECT MIN(etape) AS e FROM taches WHERE projet = ? AND etape IS NOT NULL AND etat NOT IN ' + ET.sqlIn(FERMEES)).get(t0.projet);
  if (o && o.e != null && r.etape > o.e) throw refus(t0.id + ' est à l\'étape ' + r.etape + ' du projet ' + t0.projet + ' : elle attend que l\'étape ' + o.e + ' soit fermée (toutes ses tâches validées ou jetées)');
}
function gardeDependances(db, t0) {
  const m = enAttente(db, [t0.id]).get(t0.id);
  if (m) throw refus(t0.id + ' attend ' + m.map(a => a.id + ' [' + a.etat + ']').join(', ') + ' : prise, livraison et validation exigent des tâches préalables VALIDÉES (taches.js attend ' + t0.id + ' <id> --retirer, par son créateur, le chargé du projet ou Proprietaire, si elle ne dépend plus d\'elles)');
}
// Une réouverture change aussi la révision des dossiers qui s'appuient
// sur ce verdict, même si le préalable est ensuite rapidement revalidé.
function signalerPrerequisRouvert(db, id, qui, quand) {
  if (!tableAttentes(db)) return;
  const enfants = db.prepare('SELECT t.id, t.etat FROM attentes a JOIN taches t ON t.id=a.tache WHERE a.attend=? AND t.etat IN ' + ET.sqlIn(VIVANTS)).all(id);
  for (const t of enfants) {
    db.prepare('UPDATE taches SET maj=? WHERE id=?').run(quand, t.id);
    hist(db, t.id, qui, 'prerequis-rouvert', t.etat, 'Prérequis rouvert : ' + id + '. Vérifie le travail avant la livraison.');
  }
}

// ---------- Écriture ----------
function prio(p) {
  if (p === undefined || p === null || p === '') return ET.PRIORITE.NORMALE;
  // écriture : codes stricts seulement (haute|normale|basse ou 1-3) ; « urgent » est l'alias lu par `etat urgent`
  const v = ET.PRIORITE.valeurs.find(x => x.cle === String(p).toLowerCase() || String(x.code) === String(p));
  if (!v) throw usage('priorité inconnue : ' + p + ' (haute, normale, basse ou 1-3)');
  return v.code;
}
// c : { projet, titre, details?, demandeur, role?, palier?, priorite?, source, parent?, id? (import seulement), quand? (import) }
// Adresse historique (T-000760) : role ou palier. c.reservePour ajoute une réservation nominative.
// Clé ou alias de la table projects -> clé canonique ; sinon refus clair (aucun repli).
function projetConnu(db, v) {
  const P = require('./projets.js'), cle = P.resoudre(db, v);
  if (!cle) throw usage('projet inconnu : ' + v + ' (projets : ' + P.tous(db).map(p => p.cle).join(', ') + ')');
  return cle;
}
// --unique : comparer la commande effective sous le verrou de l'ajout.
// Une tâche déjà prise garde son titulaire, sa note et son historique.
function demandeOuverte(db, champs, deps) {
  const lignes = db.prepare('SELECT * FROM taches WHERE projet = ? AND titre = ? ORDER BY n').all(champs.projet, champs.titre);
  for (const t of lignes) {
    if (!OUVERTS.includes(t.etat) || !Object.keys(champs).every(k => t[k] === champs[k])) continue;
    const attentes = attenteDe(db, t.id);
    if (attentes.length === deps.length && attentes.every(d => deps.includes(d.id))) return trouver(db, t.id);
  }
  return null;
}
// One durable assignment per blocking transition, including legacy HTTP receipts.
// The regular queue owns delivery, leases and retries. Never supervise a supervisor.
function superviser() {
  const db=ouvrir();
  const sql=`SELECT h.id evenement,h.action,t.id,t.projet,t.titre,h.note FROM taches t
    JOIN historique h ON h.id=(SELECT max(x.id) FROM historique x WHERE x.tache=t.id AND x.de_etat<>x.a_etat)
    WHERE t.etat='bloquee' AND h.a_etat=t.etat AND h.action IN ('refuser','processus-interrompu','bail-expire')
    AND NOT EXISTS (SELECT 1 FROM supervisions s WHERE s.dossier=t.id OR s.evenement=h.id)
    AND NOT EXISTS (SELECT 1 FROM pending_delivery d JOIN passes p ON p.id=d.passe WHERE p.tache=t.id)
    ORDER BY h.id LIMIT 20`;
  if (!db.prepare(sql).get()) return;
  const a=assistant(db);
  if (!a?.actif) return;
  enLot(()=>{
    for (const t of db.prepare(sql).all()) {
      const lead=chargeDe(db,t.projet);
      const refus=t.action==='refuser';
      const motifs=refus ? db.prepare("SELECT note FROM historique WHERE tache=? AND action='refuser' ORDER BY id DESC LIMIT 3").all(t.id).reverse().map(x=>x.note).join(' / ') : t.note;
      const details=['Supervision sans code. Consulte la tâche '+t.id+' et son historique. Responsable du projet : '+lead+'.',
        t.titre, motifs,
        refus ? 'Trois refus. Diagnostique avec le responsable, propose une reprise accompagnée et une correction à la source. Seul le responsable ou Proprietaire décide du déblocage.'
        : 'Deux interruptions. Vérifie les fichiers et commits conservés, les consignes du responsable et la cause. Si la reprise est sûre, termine cette supervision avec le diagnostic et les consignes au prochain bot. Cette décision remet automatiquement la tâche originale en file. Sinon bloque cette supervision avec la raison précise.',
        'Ne modifie pas le travail, ne recrée pas la tâche et ne valide pas la livraison.'].join('\n');
      const d=ajouter({projet:t.projet,parent:t.id,demandeur:'genie',source:'chat',role:ET.PALIER.ASSISTANT,priorite:'haute',
        titre:'Supervision '+t.id,details},ASSEMBLAGE);
      ecrirePreuveSql(db,d.id,{sans_code:true});
      db.prepare('INSERT INTO supervisions VALUES (?,?)').run(t.evenement,d.id);
      hist(db,t.id,'genie','supervision',TA.BLOQUEE,d.id+' · '+a.nom);
    }
  });
}
function reprendreSousSupervision(db,d,qui,note,quand) {
  const h=db.prepare(`SELECT h.* FROM supervisions s JOIN historique h ON h.id=s.evenement
    WHERE s.dossier=? AND h.action IN ('processus-interrompu','bail-expire')
    AND NOT EXISTS (SELECT 1 FROM historique x WHERE x.tache=h.tache AND x.id>h.id AND x.de_etat<>x.a_etat)`).get(d.id);
  if (!h) return;
  const a=assistant(db);
  if (!a?.actif || a.nom!==botCle(qui) || !note.trim() || !db.prepare('SELECT 1 FROM passes WHERE tache=? AND bot=? AND fin IS NULL AND bail>?').get(d.id,a.nom,quand))
    throw refus('Supervision : diagnostic et passe active de l’assistant requis.');
  if (db.prepare('SELECT 1 FROM pending_delivery d JOIN passes p ON p.id=d.passe WHERE p.tache=?').get(h.tache))
    throw refus('Livraison en cours de récupération.');
  ET.transition(TA,TA.BLOQUEE,TA.ENVOYEE,qui,{action:'debloquer',charge:a.nom});
  const message=d.id+' · '+note;
  db.prepare('UPDATE taches SET etat=?,maj=?,note=? WHERE id=? AND etat=?').run(TA.ENVOYEE,quand,message,h.tache,TA.BLOQUEE);
  db.prepare("INSERT INTO historique(tache,quand,qui,action,de_etat,a_etat,note) VALUES(?,?,?,'debloquer',?,?,?)")
    .run(h.tache,quand,qui,TA.BLOQUEE,TA.ENVOYEE,message);
}
// A declared delivery survives title edits, refusal and reassignment.
// NULL belongs to legacy imports. 'standard' cannot be supplied to downgrade an asset.
function livrableDe(c) {
  if (c.livrable != null) {
    if (nom(c.livrable) === 'motion') return 'motion';
    if (nom(c.livrable) !== 'fabrication') throw usage('--livrable fabrication|motion attendu');
    return 'fabrication';
  }
  return 'standard';
}
// Only an in-process planner can identify assembly of existing inputs.
// A CLI or JSON request cannot turn an asset order into a standard delivery.
const ASSEMBLAGE = Symbol('assemblage');
// Une déclaration explicite du demandeur vaut --en-cours ; les autres souhaits restent dans la file.
function demandeurFaitLuiMeme(demandeur, texte) {
  const norm = s => String(s || '').normalize('NFD').split('').filter(ch => ch < '\u0300' || ch > '\u036f').join('').replaceAll('’', "'").toLowerCase();
  const qui = norm(botCle(demandeur));
  if (!qui) return false;
  const esc = Array.from(qui).map(ch => /[a-z0-9_-]/.test(ch) ? ch : '\\' + ch).join('');
  const patterns = [
    new RegExp('(?:^|[^a-z0-9_-])(?:en cours|in progress|underway)\\s+(?:par|by)\\s+' + esc + '(?![a-z0-9_-])'),
    new RegExp('(?:^|[^a-z0-9_-])' + esc + '\\s+(?:est en train de|is (?:currently )?(?:implementing|working on|doing|handling))'),
    /(?:^|[^a-z])je (?:m'en occupe|m'en charge)(?![a-z])/,
    /(?:^|[^a-z])je (?:fais|realise|implemente|effectue|execute|prends en charge) (?:ce travail|cette tache|ceci|moi-meme|actuellement)/,
    /(?:^|[^a-z])(?:i am|i'm) (?:currently )?(?:implementing|working on|doing|handling) (?:this|it|the)(?![a-z])/
  ];
  for (const phrase of norm(texte).split(/[.!?;,\n]+/)) {
    for (const p of patterns) {
      const m = p.exec(phrase);
      if (!m) continue;
      const before = phrase.slice(0, m.index);
      if (/(?:^|\s)(?:si|if|lorsque|quand|when|pas|not|never|verifier|verifie|check|apres|after)(?:\s|$)/.test(before)) continue;
      if (/(?:n'|pas de |ne )$/.test(before)) continue;
      return true;
    }
  }
  return false;
}
// Le demandeur garde sa propre tâche tant qu'aucun ouvrier ne l'a prise.
function prendreExterne(id, qui) {
  qui = nom(qui);
  if (!qui) throw usage('prendre <id> --qui <demandeur> --en-cours');
  const db = ouvrir();
  const t = enTransaction(db, () => {
    const t0 = trouver(db, id), demandeur = botCle(t0.demandeur);
    gardeReservation(db, t0, demandeur);
    if (botCle(qui) !== demandeur && !PROPRIETAIRE.includes(qui))
      throw refus(t0.id + ' : seul son demandeur (' + t0.demandeur + ') peut garder cette tâche.');
    const p = db.prepare('SELECT * FROM passes WHERE tache = ? AND fin IS NULL').get(t0.id);
    if (p && p.outil === 'externe' && p.bot === demandeur && t0.etat === TA.EN_COURS) return { ...t0, passe: vuePasse(p) };
    if (p || ![TA.ENVOYEE, TA.RECUE].includes(t0.etat))
      throw refus(t0.id + ' : impossible de la garder, elle est « ' + t0.etat + ' »' + (t0.pris_par ? ' (' + t0.pris_par + ')' : '') + '.');
    const quand = maintenant();
    ET.transition(TA, t0.etat, TA.EN_COURS, PROPRIETAIRE[0], { action: 'prendre', responsable: demandeur, charge: null });
    const r = db.prepare('INSERT INTO passes (id, bot, tache, outil, debut, bail) VALUES (?,?,?,?,?,?)')
      .run('~' + process.pid + '-' + Date.now() + '-' + Math.random().toString(16).slice(2), demandeur, t0.id, 'externe', quand, finBail(quand, 120));
    const pid = 'P-' + String(Number(r.lastInsertRowid)).padStart(6, '0');
    db.prepare('UPDATE passes SET id = ? WHERE n = ?').run(pid, r.lastInsertRowid);
    db.prepare("UPDATE taches SET etat = ?, pris_par = ?, note = '', maj = ? WHERE id = ?").run(TA.EN_COURS, demandeur, quand, t0.id);
    db.prepare('INSERT INTO historique (tache, quand, qui, action, de_etat, a_etat, note) VALUES (?,?,?,?,?,?,?)')
      .run(t0.id, quand, qui, 'prendre', t0.etat, TA.EN_COURS, 'tenue par son demandeur ' + demandeur + ' ; en-cours (externe)');
    return { ...trouver(db, t0.id), passe: vuePasse(db.prepare('SELECT * FROM passes WHERE id = ?').get(pid)) };
  });
  apresEcriture(t.id);
  return t;
}
function ajouter(c, operation) {
  c = c || {};
  const experience = c.experience == null ? null : String(c.experience).trim();
  if (experience !== null) {
    // Share one read within this transaction only. A later batch sees new recipes.
    const recipes = lot?.recipes ?? new Set(require(require('./installation').resolve('Launcher/Recipes')).inventaire().map(r => r.id));
    if (lot) lot.recipes = recipes;
    if (!experience || !recipes.has(experience)) throw usage('Unknown recipe for --experience. See node Tools/Workshop/Core/recettes.js inventaire');
  }
  const livrable = operation === ASSEMBLAGE && c.livrable == null ? 'standard' : livrableDe(c);
  const projet = projetDemande(ouvrir(),c), demandeur = nom(c.demandeur), source = nom(c.source);
  const { titre, details } = formeTitre(c.titre, c.details);
  if (!projet && titre && demandeur && assistant(ouvrir()) && ['atelier','chat'].includes(source) && !c.id) {
    // La demande garde toutes ses options. Aucune tâche exécutable avant le classement.
    const s = { idee:titre, details, demandeur, par:demandeur, directe:c };
    return enLot(() => {
      reservation(ouvrir(), c.reservePour);
      return poserQuestion(ouvrir(),s,G().manque(s,[],require('./projets.js').tous(ouvrir()).map(p=>({projet:p.cle}))),[],[]);
    });
  }
  if (!projet) throw usage('--projet requis (une clé ou un alias de la table projects : taches.js projets)');
  if (!/^[a-z0-9][a-z0-9-]*$/.test(projet)) throw usage('projet invalide : ' + projet + ' (minuscules, chiffres, tirets)');
  if (!titre) throw usage('titre requis');
  if (!demandeur) throw usage('--de (ou --qui) requis : qui demande (proprietaire ou un bot)');
  if (source !== 'import' && !PROPRIETAIRE.includes(demandeur)) { const e = require('./genie.js').lireEntree(); if (!e.ouverte) throw refus(e.message); } // cadenas fermé
  if (!SOURCES.includes(source)) throw usage('source inconnue : ' + (source || '(vide)') + ' (' + SOURCES.join(', ') + ')');
  if (c.section !== undefined && !txt(c.section, 120)) throw usage('--section vide');
  if (c.id && source !== 'import' && source !== SRC_COMMANDE) throw usage('un id imposé est réservé à l\'import et aux commandes de bot.js');
  const db = ouvrir();
  let cleProjet = projetConnu(db, projet);
  let routeJeuNote = '';
  if (source !== 'import' && cleProjet === 'grok-engine') {
    const tLow = titre.trim().toLowerCase();
    const candidats = db.prepare("SELECT cle, nom, alias FROM projects WHERE cle <> 'grok-engine'").all().filter(p => {
      let al = []; try { al = JSON.parse(p.alias || '[]'); } catch { al = []; }
      const noms = [p.nom, ...al].map(s => String(s || '').trim().toLowerCase()).filter(s => s.length >= 3);
      return noms.some(n => tLow.startsWith(n) && /^\s*[—–\-:/|]/.test(tLow.slice(n.length)));
    });
    if (candidats.length === 1) {
      cleProjet = candidats[0].cle;
      routeJeuNote = ' ; routé vers ' + cleProjet;
    }
  }
  // Shift left : une Fabrication se prouve par un commit. Sans dépôt vérifiable pour ce projet, refus à la création, pas au « finir ».
  if (livrable !== 'standard' && source !== 'import') {
    const V = require('./verif-commit.js');
    if (V.actif() && !V.depotDe(cleProjet) && !V.depotParent(cleProjet))
      throw refus((livrable==='motion'?'Perfect Motion':'Fabrication')+' refusée à la création : le projet ' + cleProjet + ' n\'a aucun dépôt Git vérifiable (ni depot_git, ni dépôt qui englobe son dossier). '
        + 'Donne-lui un dépôt (taches.js projet depot ' + cleProjet + ' <chemin> --qui <qui>) avant de créer la tâche.');
  }
  const effort=c.effort??null;
  if(effort!==null){
    if(!['low','medium','high','xhigh'].includes(effort)) throw usage('--effort low|medium|high|xhigh');
    gardePreuve(db,demandeur,cleProjet);
  }
  if (c.preuve) gardePreuve(db, demandeur, cleProjet); // étape, vérification, sans code : le propriétaire ou le chargé du projet
  const quand = (source === 'import' && c.quand) ? String(c.quand) : maintenant();
  let reprise = false;
  const t = enTransaction(db, () => {
    const reserve = reservation(db, c.reservePour);
    const a = reserve && !c.role && !c.palier
      ? ET.adresse(reserve === R.nomAssistant() ? { role: ET.PALIER.ASSISTANT } : botInscrit(db, reserve))
      : adresseDe(db, c);
    if (reserve && !peutRecevoir(db, a, reserve)) throw refus('Adresse incompatible avec le destinataire ' + reserve);
    const parent = c.parent ? trouver(db, c.parent).id : null;
    const D = source === SRC_COMMANDE ? null : documentDe(db, cleProjet);
    const section = D ? txt(c.section, 120) || DEFAUT_SECTION[cleProjet] || require('./wishlist-md.js').SECTION_NOUVELLES : null;
    const priorite = prio(c.priorite);
    if (c.unique) {
      const b = c.besoins || {}, p = c.preuve || {};
      const existante = demandeOuverte(db, {
        projet: cleProjet, titre, details, demandeur, source, parent, section, priorite, livrable, effort, experience, palier: a.palier, role: a.role, reserve_pour: reserve,
        morceau: b.morceau || null, un_seul_ecrivain: Number(!!b.un_seul_ecrivain), verifie: b.verifie || null,
        etape: p.etape ?? null, verification: p.verification || null, sans_code: Number(!!p.sans_code)
      }, c.deps || []);
      if (existante) { reprise = true; return existante; }
    }
    const r = db.prepare('INSERT INTO taches (id, projet, titre, details, demandeur, palier, role, priorite, source, parent, cree, maj, livrable, effort, experience, reserve_pour) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(c.id ? txt(c.id, 40) : '~' + process.pid + '-' + Date.now() + '-' + Math.random().toString(36).slice(2),
        cleProjet, titre, details, demandeur, a.palier, a.role, priorite, source, parent, quand, quand, livrable, effort, experience, reserve);
    const n = Number(r.lastInsertRowid);
    if (D) db.prepare('UPDATE taches SET doc = ?, section = ? WHERE n = ?').run(D.doc, section, n);
    const id = c.id ? txt(c.id, 40) : 'T-' + String(n).padStart(6, '0');
    if (!c.id) db.prepare('UPDATE taches SET id = ? WHERE n = ?').run(id, n);
    if (c.besoins) ecrireBesoinsSql(db, id, c.besoins); // besoins (validés par genie.js lireBesoins) : stockés seulement
    if (c.preuve) ecrirePreuveSql(db, id, c.preuve);
    const sansDestinataire = !reserve && !c.role && !c.palier && !c.pour && !c.destinataire;
    const enCours = (!!c.enCours || (sansDestinataire && demandeurFaitLuiMeme(demandeur, titre + String.fromCharCode(10) + details))) && !c.id && source !== 'import';
    const etatInit = enCours ? TA.EN_COURS : TA.initiaux[0];
    if (enCours) {
      const botExt = botCle(demandeur);
      if (reserve && reserve !== botExt) throw refus('La réservation appartient à ' + reserve);
      db.prepare('UPDATE taches SET etat = ?, pris_par = ? WHERE id = ?').run(TA.EN_COURS, botExt, id);
      const rp = db.prepare('INSERT INTO passes (id, bot, tache, outil, debut, bail) VALUES (?,?,?,?,?,?)')
        .run('~' + process.pid + '-' + Date.now() + '-' + Math.random().toString(36).slice(2), botExt, id, 'externe', quand, finBail(quand, 120));
      const np = Number(rp.lastInsertRowid), pid = 'P-' + String(np).padStart(6, '0');
      db.prepare('UPDATE passes SET id = ? WHERE n = ?').run(pid, np);
    }
    db.prepare('INSERT INTO historique (tache, quand, qui, action, de_etat, a_etat, note) VALUES (?,?,?,?,?,?,?)')
      .run(id, quand, demandeur, 'ajouter', null, etatInit, source + ' -> ' + (reserve || texteAdresse(a)) + routeJeuNote + (enCours ? ' ; en-cours (externe)' : '') + (c.preuve ? ' ; ' + textePreuve(preuveSql(db, id)) : ''));
    if (c.deps?.length) declarer(id, c.deps, demandeur);
    return trouver(db, id);
  });
  if (!reprise) apresEcriture(t.id);
  return t;
}
// Preuve pour finir, à un seul endroit. Hors du verrou d'écriture : la vérification peut durer.
//   - un commit local fait depuis l'ouverture de la passe, dont le message cite l'id de la tâche (noyau/verif-commit.js, noyau/verif-gardes.js) ;
//   - les fichiers non commités ne comptent pas ;
//   - une tâche marquée sans code par le chargé finit sans commit ;
//   - sa commande de vérification est lancée depuis la racine du dépôt du projet ; si elle passe, la base valide la tâche (transition « prouver »).
// --sans-commit et --pas-a-moi sont refusés. Proprietaire et le Workshop ne sont pas concernés. -> { note, valider, commande? }
const VERIFICATION_MS = 120000, SORTIE_VERIFICATION = 400;
function citeTache(message, id) {
  return !!id && new RegExp('(^|[^A-Za-z0-9])' + String(id).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![A-Za-z0-9])').test(String(message || ''));
}
function lancerVerification(commande, cwd) {
  const r = require('child_process').spawnSync(commande, { shell: true, cwd, encoding: 'utf8', timeout: VERIFICATION_MS, windowsHide: true, maxBuffer: 1 << 20 });
  const sortie = ((r.stdout || '') + '\n' + (r.stderr || '')).replace(/\s+/g, ' ').trim().slice(0, SORTIE_VERIFICATION);
  if (r.error && r.error.code === 'ETIMEDOUT') return { ok: false, sortie: 'délai dépassé (' + (VERIFICATION_MS / 1000) + ' s)' + (sortie ? ' : ' + sortie : '') };
  if (r.error) return { ok: false, sortie: String(r.error.message || r.error).split('\n')[0].slice(0, SORTIE_VERIFICATION) };
  if (r.status === 0) return { ok: true, sortie };
  return { ok: false, sortie: 'code ' + r.status + (sortie ? ' : ' + sortie : '') };
}
function noterEchecVerification(db, id, qui, texte) {
  enTransaction(db, () => {
    const t0 = trouver(db, id), quand = maintenant();
    db.prepare('INSERT INTO historique (tache, quand, qui, action, de_etat, a_etat, note) VALUES (?,?,?,?,?,?,?)').run(t0.id, quand, qui, 'verification', t0.etat, t0.etat, uneLigne(texte, 'note').slice(0, 2000));
    db.prepare('UPDATE taches SET maj = ? WHERE id = ?').run(quand, t0.id);
  });
  apresEcriture(id);
}
// Une tâche citée et vérifiée suffit à attribuer un commit voisin. La passe
// courante reste prioritaire, même si le même message cite plusieurs tâches.
// Au moindre doute (ancien identifiant, message libre, passe seule), conserver
// toutes les passes qui se chevauchent, y compris celles déjà fermées.
function passesVoisines(db, id, depuis, commits) {
  const sql = 'SELECT id AS passe, tache FROM passes WHERE tache <> ? AND debut <= ? AND (fin IS NULL OR fin > ?)';
  const params = [id, maintenant(), depuis];
  const ids = new Set();
  for (const c of commits) {
    const tache = c.message.match(/(?<![A-Za-z0-9])T-[0-9]+(?![A-Za-z0-9])/);
    if (!tache) return db.prepare(sql).all(...params);
    if (tache[0] !== id) ids.add(tache[0]);
  }
  // Si tout est à nous, seule la présence d'une autre passe importe.
  if (!ids.size) return db.prepare(sql + ' LIMIT 1').all(...params);
  const rows = db.prepare(sql + ' AND tache IN (SELECT value FROM json_each(?))').all(...params, JSON.stringify([...ids]));
  for (const row of rows) ids.delete(row.tache);
  return ids.size ? db.prepare(sql).all(...params) : rows;
}

function gardesDuCommit(db, t0, qui, note, opt, v, passe, commits) {
  const go = opt && opt.goProprietaire != null ? String(opt.goProprietaire).trim() : '';
  const G = require('./verif-gardes.js');
  const paralleles = passesVoisines(db, t0.id, v.depuis, commits);
  let P;
  try { P = G.verifier(v.depot, Date.parse(v.depuis) || 0, { qui, goProprietaire: go, tache: t0.id, passe: passe || '', debut: v.depuis, autres: paralleles, livraison: true,
    verifierFichiers:fichiers=>require('./projets').verifierProduction(db,t0.projet,v.depot,fichiers) }, commits); }
  catch (e) { throw refus(t0.id + ' : « finir » : la vérification des gardes a échoué (' + String(e.message).split('\n')[0].slice(0, 160) + '). Relance.'); }
  const nonAttribuables = P.nonAttribuables || 0;
  P = P.filter(p => p.origine === 'commit'); // un fichier laissé dans le dossier n'est pas une preuve, et c'est souvent le travail d'un autre bot
  const liste = L => L.slice(0, 6).map(G.ligneProbleme).join(' ; ') + (L.length > 6 ? ' ; …' : '');
  const attribuer = 'Un commit compte pour ta passe s\'il cite l\'id de ta tâche (' + t0.id + ') dans son message ; le commit d\'un autre bot doit citer l\'id de SA tâche.';
  const secrets = P.filter(p => p.regle === 'secret' && p.attribue !== false), autres = P.filter(p => !(p.regle === 'secret' && p.attribue !== false));
  if (secrets.length) throw refus(t0.id + ' : « finir » refusé : ' + liste(secrets) + '. Aucune issue : retire la ligne du commit qui cite ' + t0.id + ' (git commit --amend ou un nouveau commit, jamais de push) ; '
    + 'un secret vit seulement dans Grok_Engine\\.keys\\ (hors git). Le secret n\'est pas affiché ici. ' + attribuer);
  if (autres.length) {
    const protege = autres.some(p => p.regle === 'protege');
    throw refus(t0.id + ' : « finir » refusé : ' + liste(autres) + '. Corrige le commit qui cite ' + t0.id + ', puis relance finir. '
      + (protege ? 'Si Proprietaire t\'a donné le go pour ce chemin protégé, relance avec --go-proprietaire "pourquoi" (la note reste dans l\'historique). ' : '') + attribuer);
  }
  if (go) note += ' [--go-proprietaire : ' + go + ']';
  if (nonAttribuables > 0) note += ' [gardes : ' + nonAttribuables + ' commit(s) non attribuable(s), non vérifié(s)]';
  return note;
}
// T-000888 : une tâche débloquée peut déjà avoir son vrai commit de livraison, fait avant l'ouverture de la passe courante.
// Ce commit ne compte que s'il est sur la branche courante (HEAD) et cite explicitement l'id de la tâche.
function commitsAnterieursCitant(depot, id) {
  const sortie = require('child_process').execFileSync('git', ['-C', depot, 'log', 'HEAD', '--format=%x1e%H%x1f%ct%x1f%B'], { encoding: 'utf8', windowsHide: true, timeout: 20000, maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'pipe'] });
  return sortie.split('\x1e').filter(b => b.trim()).map(b => {
    const [sha, ct, ...m] = b.split('\x1f');
    return { sha: sha.trim(), ms: Number(ct) * 1000, message: m.join('\x1f') };
  }).filter(c => c.sha && citeTache(c.message, id));
}
// « propre sur ce périmètre » : aucun changement non commité (index, dossier, non suivi) sur les fichiers touchés par ces commits.
function perimetrePropre(depot, commits) {
  const fichiers = new Set();
  const git = (...args) => require('child_process').execFileSync('git', ['-C', depot, ...args], { encoding: 'utf8', windowsHide: true, timeout: 20000, maxBuffer: 1 << 24, stdio: ['ignore', 'pipe', 'pipe'] });
  for (const c of commits) {
    const noms = git('diff-tree', '--root', '--no-commit-id', '--name-only', '-r', '-z', '-m', '--first-parent', c.sha);
    for (const f of noms.split('\0')) if (f) fichiers.add(f);
  }
  if (!fichiers.size) return true;
  return !require('./verif-commit').statutCible((...args)=>git('--literal-pathspecs',...args), fichiers).length;
}
// Livraison du Catalogue réutilisable : la recette Tools/Fabrication/<nom>/parts.json doit être
// commitée avec la tâche. Relu ici, sans charger Tools/Fabrication, pour que le Workshop reste autonome.
function preuvePartsCatalogue(tache, depot, commits) {
  const git = (...args) => require('child_process').execFileSync('git', ['-C', depot, ...args], { encoding: 'utf8', windowsHide: true, timeout: 15000, stdio: ['ignore', 'pipe', 'pipe'] });
  const files = new Map();
  const touched = [];
  for (const { sha } of commits) {
    const changed = git('diff-tree', '--root', '--no-commit-id', '--name-only', '-r', '-z', sha).split('\0');
    if (!git('branch', '--contains', sha, '--format=%(HEAD)').includes('*')) continue;
    for (const file of changed) {
      if (!file) continue;
      touched.push(file);
      if (!/^Tools\/Fabrication\/[a-z0-9_-]+\/parts\.json$/i.test(file) || files.has(file)) continue;
      files.set(file, sha);
    }
  }
  const attendu = tache.livrable === 'fabrication';
  if (!files.size && (!attendu || livraisonSansRecetteParts(tache, touched, git))) return [];
  if (!files.size) throw new Error('Fabrication: commit Tools/Fabrication/<name>/parts.json with ' + tache.id + ' before finishing');
  return Array.from(files, ([file, sha]) => ({ fichier: file, commit: sha }));
}
function commandeDeRecette(brief, git) {
  if (/(^|[^A-Za-z0-9_])Catalog\/Props\//i.test(brief)) return true;
  if (/reusable article via Fabrication/i.test(brief)) return true;
  if (/Level Design\s*·/i.test(brief) && /\bmake-[a-z0-9-]+/i.test(brief)) return true;
  if (/\(catalogue\)/i.test(brief)) return true;
  const re = /Tools\/Fabrication\/([a-z0-9_-]+)/gi;
  let m;
  while ((m = re.exec(brief))) {
    const name = m[1];
    if (/^figurine-/i.test(name) || /^ui$/i.test(name)) continue;
    try { git('cat-file', '-e', 'HEAD:Tools/Fabrication/' + name + '/parts.json'); return true; }
    catch {}
  }
  return false;
}
function livraisonSansRecetteParts(tache, touched, git) {
  const brief = String(tache.titre || '') + '\n' + String(tache.details || '');
  const declared = /(?:livrer|livre|livraison|ajouter|deliver|add)[^\n]{0,180}Tools\/Fabrication\/(?:figurine-[a-z0-9_-]+(?:\/essai-local)?|figurine\.py|FIGURINES\.md|[a-z0-9_-]+\/essai-local)/i.test(brief);
  if (!declared) return false;
  const purpose = /\binstall(?:er|ation)\b/i.test(brief) || /\bpr[ée]requis\b/i.test(brief) || /\bvoie\s+figurines?\b/i.test(brief);
  if (!purpose) return false;
  if (commandeDeRecette(brief, git)) return false;
  const paths = touched.map(f => String(f).replace(/\\/g, '/'));
  const delivered = paths.some(f => /^Tools\/Fabrication\/figurine-[a-z0-9_-]+(?:\/|$)/i.test(f)
    || /^Tools\/Fabrication\/[a-z0-9_-]+\/essai-local(?:\/|$)/i.test(f)
    || /^Tools\/Fabrication\/(?:figurine\.py|FIGURINES\.md)$/i.test(f));
  if (!delivered) return false;
  const recipeTouched = paths.some(f => {
    const m = /^Tools\/Fabrication\/([a-z0-9_-]+)\//i.exec(f);
    if (!m || /^figurine-/i.test(m[1]) || /^ui$/i.test(m[1])) return false;
    if (/\/essai-local(?:\/|$)/i.test(f)) return false;
    return true;
  });
  return !recipeTouched;
}

function preparerFin(db, t0, qui, note, opt) {
  const local = require('./execution-fonction');
  if (t0.role === local.role && local.order(db,t0.id)) {
    const commande = preuveSql(db,t0.id);
    if (opt?.fonction !== local.token || !opt.passe || !commande.sans_code || commande.verification)
      throw refus('Cette commande attend la preuve de brouillon du moteur local.');
  }
  if (opt && (opt.sansCommit || opt.pasAMoi)) throw usage('--sans-commit et --pas-a-moi n\'existent plus. La preuve est un commit qui cite l\'id de la tâche (' + t0.id + ') dans son message. Une tâche sans code est marquée par le chargé du projet (--sans-code oui) avant le travail.');
  const retained = t0.experience && require('./recettes').conclusion(note);
  const fabrication = t0.livrable === 'fabrication' || (t0.livrable == null && livrableDe(t0) === 'fabrication');
  const motion = (t0.livrable ?? livrableDe(t0)) === 'motion';
  if (PROPRIETAIRE.includes(qui) && !fabrication && !motion && !retained && !opt?.catalogue) return { note, valider: false };
  if (opt && opt.goProprietaire != null && !String(opt.goProprietaire).trim()) throw usage('finir --go-proprietaire demande une note : dis quel go de Proprietaire permet de toucher ce chemin (elle reste dans l\'historique)');
  const sansChangement = !!(opt && opt.sansChangement);
  if (sansChangement) {
    if (fabrication || motion || opt.livrer || opt.catalogue) throw refus('--sans-changement est réservé aux vérifications et tâches déjà en place sans changement de code.');
    if (String(note || '').trim().length < 30) throw refus('--sans-changement exige une preuve vérifiée dans le résumé (au moins 30 caractères).');
  }
  if (sansChangement && !/^\[sans-changement\]/i.test(String(note || '').trim())) note = '[sans-changement] ' + String(note || '').trim();
  const preuve = preuveSql(db, t0.id);
  const V = require('./verif-commit.js');
  const passe = db.prepare('SELECT id, debut, outil FROM passes WHERE tache = ? ORDER BY n DESC LIMIT 1').get(t0.id) || db.prepare("SELECT NULL AS id, quand AS debut FROM historique WHERE tache = ? AND action IN ('prendre', 'reprendre') ORDER BY quand DESC, rowid DESC LIMIT 1").get(t0.id);
  let v, cites, commits;
  // A registered subproject can share the parent repository without a depot_git override.
  // Codex developers resolve it through their working directory; every other worker (any tool) delivering Fabrication
  // falls back on the repository that contains the subproject folder (verif-commit.js depotParent).
  const direct = passe?.outil === 'codex' && t0.role?.startsWith('developpeur:');
  try {
    const depot = direct ? depotCodex(db,t0)
      : ((fabrication || motion || retained || opt?.livrer || opt?.recovery) && !V.depotDe(t0.projet) ? V.depotParent(t0.projet) || undefined : undefined);
    if (opt?.livrer) {
      const verifierPasse = () => {
        if (!V.actif() || !passe?.id || !db.prepare('SELECT 1 FROM passes WHERE id=? AND bot=? AND fin IS NULL AND bail>?').get(passe.id,qui,maintenant()))
          throw Error('Une passe active est requise pour committer.');
      };
      verifierPasse();
      if (opt.fichiers) require('./projets').verifierProduction(db,t0.projet,depot || V.depotDe(t0.projet),opt.fichiers);
      opt.ticket = require('./recovery').begin(db,t0,preuve,passe.id,note);
      opt.livrer(depot || V.depotDe(t0.projet), t0.id, (note || t0.titre)+'\n\nWorkshop-Delivery: '+opt.ticket, verifierPasse);
    }
    v = V.verifier(t0.projet, passe ? passe.debut : t0.cree, depot);
    if (v.verifie) {
      commits = require('./verif-gardes.js').candidatsTache(v.depot, Date.parse(v.depuis) || 0, t0.id, db);
      cites = commits.filter(c => citeTache(c.message, t0.id));
    }
  }
  catch (e) { throw refus(t0.id + ' : « finir » : la vérification git a échoué (' + String(e.message).split('\n')[0].slice(0, 160) + '). Relance.'); }
  // T-000888 : aucun commit citant la tâche depuis l'ouverture de la passe : accepter un commit antérieur
  // déjà sur la branche courante qui cite l'id, si le périmètre de ce commit est propre. Les gardes suivent.
  let refusPerimetre = null;
  const debloquee = !!db.prepare("SELECT 1 FROM historique WHERE tache = ? AND action = 'debloquer' LIMIT 1").get(t0.id);
  if (v.verifie && !(cites && cites.length) && debloquee) {
    const anterieurs = commitsAnterieursCitant(v.depot, t0.id);
    if (anterieurs.length) {
      if (!perimetrePropre(v.depot, anterieurs)) refusPerimetre = t0.id + ' : « finir » refusé : un commit antérieur cite ' + t0.id + ', mais le dépôt n\'est pas propre sur les fichiers de ce commit. Committe ou annule ces changements, puis relance finir.';
      else {
        cites = anterieurs;
        const vus = new Set((commits || []).map(c => c.sha));
        commits = (commits || []).concat(anterieurs.filter(c => !vus.has(c.sha)));
      }
    }
  }
  if (opt?.recovery) require('./recovery').evidence(opt.recovery,v,cites);
  if (direct && !v.verifie) throw refus(t0.id + " : dépôt du développeur non vérifiable.");
  // T-000867 : preuve native d'une livraison du catalogue hors Git (--catalogue "Catalog/.../modele.glb").
  let catalogueNat = null;
  if (opt && opt.catalogue != null && String(opt.catalogue).trim()) {
    if (opt.livrer) throw refus(t0.id + ' : « finir » refusé : une preuve de catalogue ne couvre pas un changement de code ; livre le code par un commit local qui cite ' + t0.id + ', puis finis la livraison du catalogue.');
    if (motion) throw refus(t0.id + ' : une preuve de catalogue ne couvre pas une livraison Perfect Motion.');
    try { catalogueNat = require('./preuve-catalogue.js').verifier(t0, String(opt.catalogue)); }
    catch (e) { throw refus(t0.id + ' : « finir » refusé : ' + e.message); }
  }
  if (retained) require('./recettes').preuveConservee(retained, v, cites);
  let deliveries = [];
  if (motion && !v.verifie) throw refus(t0.id + ' : Perfect Motion exige un dépôt Git vérifiable.');
  if (fabrication && !v.verifie && !(catalogueNat && !V.actif())) throw refus(t0.id + ' : Fabrication exige un dépôt Git vérifiable.');
  if (v.verifie) {
    const sansCodeOk = preuve.sans_code || sansChangement;
    if (sansChangement && !cites.length && !db.prepare('SELECT 1 FROM passes WHERE tache <> ? AND fin IS NULL LIMIT 1').get(t0.id)) {
      const sales = v.sales;
      if (sales.length) throw refus(t0.id + " : --sans-changement refusé : " + sales.length + " fichier(s) modifié(s) depuis l’ouverture de la passe (" + sales.slice(0, 5).join(", ") + "). Committe tes changements avec -- <fichiers> ou annule-les.");
    }
    if (refusPerimetre && !cites.length && !catalogueNat && (fabrication || motion || !sansCodeOk)) throw refus(refusPerimetre);
    if ((fabrication || motion || !sansCodeOk) && !cites.length && !catalogueNat) throw refus(V.messageRefus(t0.id, v));
    if (opt?.submission && !opt.livrer && passe?.id && cites.length && db.prepare('SELECT 1 FROM passes WHERE id=? AND fin IS NULL').get(passe.id))
      opt.ticket = require('./recovery').begin(db,t0,preuve,passe.id,note,cites[0].sha);
    if (cites.length) note = gardesDuCommit(db, t0, qui, note, opt, v, passe && passe.id, commits);
    // Tools/Fabrication + Catalog/Props : seulement pour le Catalogue réutilisable (projet grok-engine, ou tâche qui vise Catalog/).
    // Un modèle propre à un jeu se livre dans le dossier de son projet : le commit qui cite la tâche reste la preuve.
    // Level Design orders shared articles even when the production lives in a game.
    // The Workshop receipt survives edits to the task title and details.
    const sharedProp = fabrication && db.prepare(`SELECT 1 FROM historique
      WHERE tache=? AND action='validation-outil'
      AND json_extract(note,'$.resultat.level') IS NOT NULL LIMIT 1`).get(t0.id);
    const catalogue = sharedProp || t0.projet === 'grok-engine' || /(^|[^A-Za-z0-9_])Catalog\//.test((t0.titre || '') + '\n' + (t0.details || ''));
    if ((fabrication || t0.projet === 'grok-engine') && catalogue && cites.length) {
      try { deliveries.push(...preuvePartsCatalogue(t0, v.depot, cites)); }
      catch (e) { throw refus(t0.id + ' : livraison refusée : ' + e.message); }
    }
  }
  if (catalogueNat) {
    note = require('./preuve-catalogue.js').texte(catalogueNat) + (note ? ' — ' + note : '');
    deliveries.push(catalogueNat); // comme Fabrication : la revue du chargé reste ouverte, aucune validation automatique
  }
  if (deliveries.length && !motion) note += require('./preuve-catalogue').reviewSummary(db, deliveries);
  // T-000828 : un projet muni d'un game.manifest.json doit garder le vrai nom du jeu (nom-jeu.js verifier) pour qu'une tâche se finisse.
  const nomJeu = require('./nom-jeu.js').controleFinir(t0.projet);
  if (nomJeu && !nomJeu.ok) throw refus(t0.id + ' : « finir » refusé : le nom du jeu du projet ' + t0.projet + ' n\'est pas vérifié : ' + nomJeu.ecarts.join(' ; ')
    + '. Corrige avec node Tools/Workshop/Core/nom-jeu.js appliquer ' + t0.projet + ', puis relance finir.');
  if (preuve.verification) {
    const depot = direct ? v.depot : (V.depotDe(t0.projet) || V.depotParent(t0.projet));
    if (!depot) throw refus(t0.id + ' : « finir » refusé : la tâche demande une vérification (« ' + preuve.verification + ' »), mais le projet ' + t0.projet + ' n\'a pas de dépôt git d\'où la lancer.');
    const r = lancerVerification(preuve.verification, depot);
    if (!r.ok) {
      noterEchecVerification(db, t0.id, qui, 'vérification échouée : ' + (r.sortie || 'aucun message'));
      throw refus(t0.id + ' : « finir » refusé : la vérification a échoué. ' + (r.sortie || 'aucun message') + ' La tâche reste en cours.');
    }
    note = (note ? note + ' ' : '') + '[vérification réussie]';
    return { note, valider: !deliveries.length, commande: preuve.verification };
  }
  return { note, valider: false };
}
// opt (prendre) : { outil, bail (minutes) } pour la passe ouverte ; la passe est rendue dans t.passe (hors JSON).
// Une tâche fermée (validée, jetée ou fusionnée) ferme aussi ses questions encore ouvertes, dans la même transaction :
// chacune reçoit une courte ligne qui cite la tâche et son état final. Les nouveaux souhaits restent à décider.
// Le mot de l'état final vient de la table des états (etats.js), jamais d'une liste recopiée ici.
const motEtat = etat => String(ET.TACHE.nomDe(etat) || etat).replace(/\s*\(.*\)\s*$/, '');
function fermerQuestionsTacheFermee(db, id, etat, qui, quand) {
  if (!FERMEES.includes(etat)) return [];
  const mot = motEtat(etat);
  const fermees = [];
  // Un sujet de rapprochement n'est pas une dépendance : le souhait reste
  // à décider, y compris quand toutes ses suggestions viennent de se fermer.
  for (const row of db.prepare("SELECT * FROM questions WHERE etat = 'ouverte' AND type = 'bot'").all()) {
    let sujet = []; try { sujet = JSON.parse(row.sujet || '[]'); } catch (e) { sujet = []; }
    if (!Array.isArray(sujet)) sujet = [];
    const liees = [...new Set([row.tache].concat(sujet).filter(Boolean))];
    if (!liees.includes(id)) continue;
    // Une ancienne question liée à plusieurs tâches attend la fermeture de la dernière.
    if (liees.some(x => { if (x === id) return false; const t = db.prepare('SELECT etat FROM taches WHERE id = ?').get(x); return !!t && !FERMEES.includes(t.etat); })) continue;
    const texte = id + ' est ' + mot + ' : question fermée avec la tâche.';
    db.prepare("UPDATE questions SET etat = 'repondue', reponse = ?, qui = ?, repondue = ?, resultat = ? WHERE id = ?")
      .run(texte, qui, quand, JSON.stringify({ resultat: 'tache-fermee', tache: id, etat }), row.id);
    db.prepare('INSERT INTO historique_questions (question, quand, qui, action, note) VALUES (?,?,?,?,?)').run(row.id, quand, qui, 'tache-fermee', texte);
    fermees.push(row.id);
  }
  return fermees;
}

// Un essai = un verdict négatif. Les échecs réseau, les pauses et les contrôles locaux ne comptent pas.
const MAX_REFUS = 3;
function seuilAtteint(db,id) {
  return db.prepare("SELECT count(*) AS n FROM historique WHERE tache=? AND action='refuser' AND id>COALESCE((SELECT max(id) FROM historique WHERE tache=? AND (action='valider' OR action='prouver' OR (action='refuser' AND a_etat=?))),0)").get(id,id,TA.BLOQUEE).n >= MAX_REFUS-1;
}
function refusEnAttente(db,id) {
  return db.prepare("SELECT id FROM historique WHERE tache=? AND action='refuser' AND a_etat=? AND id=(SELECT max(id) FROM historique WHERE tache=? AND a_etat<>de_etat)").get(id,TA.BLOQUEE,id);
}
function repriseAccompagnee(db, t) {
  if (t.etat !== TA.BLOQUEE) return false;
  const h = db.prepare('SELECT action FROM historique WHERE tache=? AND de_etat<>a_etat ORDER BY id DESC LIMIT 1').get(t.id);
  return ['refuser', MOTIF_COUPURE, EXPIRATION, MOTIF_PRISE_MANQUANTE].includes(h?.action);
}
// Les deux gestes de validation (panneau et tri) partagent les mêmes gardes.
// L'outil peut traiter sa propre revue dans enLot, à condition de la fermer
// dans cette transaction. Un id d'une autre tâche ne lève jamais la garde.
function gardeValidation(db, t, sha256, validation) {
  gardeDependances(db, t);
  for (const v of db.prepare("SELECT id, outil FROM validations WHERE etat='a-valider' AND tache=?").all(t.id)) {
    if (validation !== v.id || !lot)
      throw refus(t.id + ' attend sa validation en un clic (' + v.id + ', ' + v.outil + ') : valide-le dans son outil.');
    // Un outil du studio peut rouvrir puis représenter la même pièce sans
    // nouvelle prise. Une autre prise ou un changement de commande l'invalide.
    if (db.prepare(`SELECT 1 FROM historique WHERE tache=? AND
        (action IN ('prendre','reprendre','refuser','corriger','assigner') OR
          (action='noter' AND qui='genie' AND (note LIKE 'Complément (%' OR note LIKE 'Souhait fusionné %')) OR
          (action='rouvrir' AND ?))
        AND id > COALESCE((SELECT max(id) FROM historique WHERE tache=? AND action='a-valider' AND instr(note, ?) > 0),0)`)
        .get(t.id, Number(!!require('./installation').publique), t.id, ', ' + v.id + ')'))
      throw refus('Cette revue concerne une ancienne édition de ' + t.id + '.');
    (lot.validations ||= new Set()).add(v.id);
  }
  // Anciennes bases : un complément avait pu être ajouté à une remise déjà finie.
  if (db.prepare(`SELECT 1 FROM historique WHERE tache=? AND id>COALESCE((SELECT max(id) FROM historique WHERE tache=? AND action='finir'),0)
      AND de_etat='finie' AND (action='corriger' OR (action='noter' AND qui='genie' AND (note LIKE 'Complément (%' OR note LIKE 'Souhait fusionné %')))`).get(t.id,t.id))
    throw refus('Commande modifiée après livraison : rouvre ' + t.id + ' avant validation.');
  require('./execution-fonction').approvals(db, t, sha256);
}
function gardePasseActive(db, t, qui, id) {
  if (typeof id !== 'string' || t.etat !== TA.EN_COURS || t.pris_par !== botCle(qui) ||
      !db.prepare('SELECT 1 FROM passes WHERE id=? AND tache=? AND bot=? AND fin IS NULL AND bail>?').get(id,t.id,t.pris_par,maintenant()))
    throw refus('Remise refusée : --passe doit désigner la passe active de ce développeur.');
  gardeReservation(db, t, qui);
}
// Dépôt d'une tâche de développeur Codex : celui du projet, sinon le dépôt Git du dossier de travail (execution-cli emplacement).
function depotCodex(db,tache) {
  return require('./verif-commit.js').depotDe(tache.projet) || require('./execution-cli.js').emplacement(require('./projets.js').lire(db,tache.projet)).top;
}
// A worker can finish only its own live dispatch, even after reassignment to the same bot.
// Shift left : une passe Codex FERMÉE (Codex sorti sans « finir ») dont le travail est déjà commité se remet quand même,
// par le bot de la passe ou par Proprietaire, si un commit local cite la tâche depuis l'ouverture de la passe. Sans ce commit : refus.
// Une passe Codex encore vivante reste protégée : seule elle, par son bot, avec --passe.
function verifierPasseCli(db,tache,qui,opt) {
  if(opt?.recovery) return require('./recovery').check(db,opt.recovery,tache,preuveSql(db,tache.id),qui);
  // Réponse tardive (T-000869) : après une fermeture faute de prise confirmée, une fin ou un blocage sans --passe de la passe
  // vivante actuelle ne finit rien ; avec --passe, la vérification ci-dessous exige la passe active.
  if (!PROPRIETAIRE.includes(botCle(qui)) && !opt?.passe) {
    const vieille = passeFermeeSansPrise(db, tache.id, qui);
    if (vieille) throw refus('Remise refusée : la passe ' + vieille.id + ' de ' + tache.id + ' a été fermée faute de prise en charge confirmée'
      + (vieille.fin ? '' : ' et la tâche a été redonnée depuis')
      + ' ; une réponse tardive ne finit ni ne bloque la tâche. Donne --passe <passe active>.');
  }
  const p=db.prepare('SELECT id,bot,outil,fin,bail,debut,motif FROM passes WHERE tache=? ORDER BY n DESC LIMIT 1').get(tache.id);
  if (opt?.passe !== undefined && !opt.submission) return gardePasseActive(db, tache, qui, opt.passe);
  if (!opt?.passe && !(p?.outil==='codex' && db.prepare('SELECT 1 FROM executions_cli WHERE passe=?').get(p.id))) {
    // Les commandes de studio sans passe gardent leurs usages historiques,
    // mais une passe expirée ou une ancienne édition ne vaut pas une reprise.
    if (!PROPRIETAIRE.includes(qui) && p && ((!p.fin && p.bail <= maintenant()) ||
        (p.fin && tache.etat === TA.ENVOYEE && ['finir','bail-expire','processus-interrompu','liberer','externe-echue'].includes(p.motif))))
      throw refus('Passe fermée ou expirée : reprends la tâche.');
    return;
  }
  const fermee = p && (p.fin || p.bail<=maintenant());
  if (fermee && p.outil==='codex' && (!opt?.passe || opt.passe===p.id) && (botCle(qui)===p.bot || PROPRIETAIRE.includes(botCle(qui)))) {
    let cite=false;
    try { cite=require('./verif-commit.js').commitsDepuis(depotCodex(db,tache),Date.parse(p.debut)||0).some(c=>citeTache(c.sujet,tache.id)); } catch (e) { cite=false; }
    if (cite) return;
    throw refus('Remise refusée : la passe Codex '+p.id+' est fermée et aucun commit local ne cite '+tache.id+' depuis son ouverture.');
  }
  if (!p || p.fin || p.bail<=maintenant() || p.bot!==botCle(qui) || p.id!==opt?.passe)
    throw refus('Remise refusée : --passe doit désigner la passe active de ce développeur.');
}
function changer(id, action, qui, note, opt) {
  opt = { ...opt };
  let A = ACTIONS[action];
  if (!A) throw usage('action inconnue : ' + action + ' (' + Object.keys(ACTIONS).join(', ') + ')');
  qui = nom(qui); note = uneLigne(note, 'note');
  if (!qui) throw usage('--qui requis');
  if (A.proprietaire && !PROPRIETAIRE.includes(qui)) throw refus('seul Proprietaire (ou le Workshop en son nom) peut « ' + action + ' » ; un bot s\'arrête à « finir »');
  if (A.note && !note) throw usage('« ' + action + ' » demande une note (la raison)');
  if (action === 'prendre') bailMinutes(opt && opt.bail);
  const db = ouvrir();
  let preuveFin = null, commandeVerifiee;
  if (action === 'finir') {
    const t0 = trouver(db, id);
    if (!PROPRIETAIRE.includes(qui) && !aLui(db, t0, qui))
      throw refus(t0.id + ' est à ' + quiTient(db, t0) + ' : un bot n\'avance que ses propres tâches (le chargé du projet assigne)');
    if (!ACTIONS.finir.depuis.includes(t0.etat)) throw refus(t0.id + ' : impossible de « finir » depuis « ' + t0.etat + ' » (permis depuis : ' + ACTIONS.finir.depuis.join(', ') + ')');
    if(opt?.passe) ramasser();
    verifierPasseCli(db,t0,qui,opt);
    gardeDependances(db, t0);
    commandeVerifiee = { ...t0, revision: derniereRevision(db, t0.id) };
    try { preuveFin = preparerFin(db, t0, qui, note, opt); }
    catch(e){
      if(opt.ticket) db.prepare('DELETE FROM pending_delivery WHERE token=?').run(opt.ticket);
      throw e;
    } // commit, gardes, vérification : hors du verrou
    note = preuveFin.note;
  }
  let liberees = [];
  const t = enTransaction(db, () => {
    liberees = ramasserPasses(db, maintenant());
    const t0 = trouver(db, id);
    if (action==='finir'||action==='bloquer') verifierPasseCli(db,t0,qui,opt);
    if (action === 'finir') gardeDependances(db, t0);
    if (commandeVerifiee && (commandeVerifiee.revision !== derniereRevision(db, t0.id) ||
        ['projet','titre','details','livrable','experience'].some(k=>commandeVerifiee[k] !== t0[k])))
      throw refus(t0.id + ' : commande modifiée pendant la vérification, relance la livraison');
    // Adresse (T-000760) : Genie donne la tâche (opt.attribuer, au prendre seulement) à un bot qui peut la RECEVOIR : celui de son rôle
    // unique, ou un bot de son palier (jamais un chargé pour une tâche d'ouvrier). Sinon : le bot qui la tient, ou celui du rôle.
    if (action === 'prendre' && !PROPRIETAIRE.includes(qui)) gardeReservation(db, t0, qui);
    if (t0.etat === TA.BLOQUEE && ['prendre','finir'].includes(action)) {
      if (repriseAccompagnee(db,t0) && !refusEnAttente(db,t0.id))
        throw refus('Interruptions répétées : reprise accompagnée requise par Proprietaire ou le chargé.');
      if (t0.pris_par && t0.pris_par !== botCle(qui) && !PROPRIETAIRE.includes(qui))
        throw refus('Blocage réservé au titulaire de ' + t0.id + '.');
    }
    const attribuee = action === 'prendre' && !!(opt && opt.attribuer) && t0.etat !== TA.EN_COURS && peutRecevoir(db, t0, qui);
    if (action === 'prendre' && opt.attribuer && !attribuee && (t0.reserve_pour || !aLui(db, t0, qui)))
      throw refus(t0.id + ' est pour ' + texteAdresse(t0) + ' : ' + botCle(qui) + ' (' + texteAdresse(botInscrit(db, qui)) + ') ne la reçoit pas');
    // Juger (valider, refuser) une tâche finie : le propriétaire ou le chargé de son projet (plan béton P3.3). Le chargé débloque aussi.
    const juger = JUGER.includes(action);
    const charge = juger || action==='debloquer' ? chargeDe(db,t0.projet) : null;
    const parCharge = action === 'debloquer' && !!charge && botCle(qui) === charge;
    if (action==='refuser' && seuilAtteint(db,t0.id)) A={...A,a:TA.BLOQUEE};
    if (t0.etat===TA.BLOQUEE && ['prendre','finir'].includes(action) && refusEnAttente(db,t0.id))
      throw refus('Trois refus : reprise accompagnée requise par Proprietaire ou le chargé.');
    if (juger && !PROPRIETAIRE.includes(qui) && botCle(qui) !== charge)
      throw refus(t0.id + ' : « ' + action + ' » : seuls le propriétaire et le chargé du projet ' + t0.projet + ' (rôle charge:' + t0.projet + ') jugent une tâche finie ; ' + qui + ' ne l\'est pas');
    if (!juger && !parCharge && !PROPRIETAIRE.includes(qui) && !attribuee && !aLui(db, t0, qui))
      throw refus(t0.id + ' est à ' + quiTient(db, t0) + ' : un bot n\'avance que ses propres tâches (le chargé du projet assigne)');
    // Prendre : la passe vivante de la tâche est vérifiée AVANT la garde d'état (un second réveil sur une tâche déjà prise
    // lit « passe en cours ») ; la passe s'ouvre après (limite en parallèle du bot), dans la même transaction.
    if (action === 'prendre') gardePasseTache(db, t0);
    // Réveil tardif (T-000869) : un bot ne reprend pas lui-même une tâche dont la passe a été fermée faute de prise confirmée ;
    // seule l'attribution de Genie (opt.attribuer) la redonne.
    if (action === 'prendre' && !(opt && opt.attribuer) && !PROPRIETAIRE.includes(botCle(qui))) {
      const vieille = passeFermeeSansPrise(db, t0.id, null);
      if (vieille && vieille.bot === botCle(qui)) throw refus(t0.id + ' : la passe ' + vieille.id + ' a été fermée faute de prise en charge confirmée ; un réveil tardif ne reprend pas la tâche, Genie la redonne.');
    }
    if (action === 'prendre' && !PROPRIETAIRE.includes(qui)) gardeDependances(db, t0); // elle attend une autre tâche : pas avant qu'elle soit finie
    if (action === 'prendre' && !PROPRIETAIRE.includes(qui) && t0.etat !== TA.EN_COURS) gardeEtape(db, t0); // son étape n'est pas encore ouverte
    if (!A.depuis.includes(t0.etat)) throw refus(t0.id + ' : impossible de « ' + action + ' » depuis « ' + t0.etat + ' » (permis depuis : ' + A.depuis.join(', ') + ')');
    if (action === 'valider') gardeValidation(db, t0, opt.sha256);
    ET.transition(TA, t0.etat, A.a, qui, { action, responsable: attribuee ? botCle(qui) : responsable(db, t0), charge }); // garde unique (etats.js) ; les messages ci-dessus restent ceux des bots
    const passe = action === 'prendre' ? ouvrirPasse(db, t0, qui, opt) : null;
    const quand = maintenant();
    if(opt.ticket || opt.recovery) db.prepare('DELETE FROM pending_delivery WHERE token=?').run(opt.ticket || opt.recovery.token);
    if (action==='finir') reprendreSousSupervision(db,t0,qui,note,quand);
    if (preuveFin?.valider && db.prepare("SELECT 1 FROM validations WHERE tache=? AND etat='a-valider'").get(t0.id))
      preuveFin.valider = false;
    note += require('./recettes').transition(db,t0,action,qui,quand,preuveFin?.valider);
    const fin = A.a === 'finie' || A.a === 'jetee' ? quand : (A.a === 'validee' ? (t0.fin || quand) : null);
    db.prepare('UPDATE taches SET etat = ?, maj = ?, fin = ?, note = CASE WHEN ? <> \'\' THEN ? ELSE note END WHERE id = ?')
      .run(A.a, quand, fin, action === 'valider' ? '' : note, note, t0.id);
    const evenement = db.prepare('INSERT INTO historique (tache, quand, qui, action, de_etat, a_etat, note) VALUES (?,?,?,?,?,?,?)')
      .run(t0.id, quand, qui, action, t0.etat, A.a, note); // la passe (id, bot, bail) est dans la table passes
    if (A.a !== TA.EN_COURS) fermerPassesTache(db, t0.id, action, quand); // finir, liberer, bloquer, valider, jeter… : la passe se ferme
    if (action === 'liberer' && opt && opt.envoiRefuse)
      db.prepare("UPDATE taches SET pris_par = NULL, note = '' WHERE id = ?").run(t0.id); // le refus reste dans l'historique
    if (t0.etat === TA.VALIDEE && action === 'rouvrir') signalerPrerequisRouvert(db, t0.id, qui, quand);
    if (A.a === TA.ENVOYEE && ['liberer','rouvrir','debloquer','refuser'].includes(action))
      db.prepare('UPDATE taches SET pris_par=NULL WHERE id=?').run(t0.id);
    const fermees = fermerQuestionsTacheFermee(db, t0.id, A.a, qui, quand);
    if (PROPRIETAIRE.includes(qui) && ['valider','jeter','rouvrir'].includes(action))
      memoriserGeste(db, evenement.lastInsertRowid, t0, fermees);
    if (preuveFin && preuveFin.valider) {
      ET.transition(TA, TA.FINIE, TA.VALIDEE, 'genie', { action: 'prouver' });
      const quand2 = maintenant();
      db.prepare('UPDATE taches SET etat = ?, maj = ? WHERE id = ?').run(TA.VALIDEE, quand2, t0.id);
      db.prepare('INSERT INTO historique (tache, quand, qui, action, de_etat, a_etat, note) VALUES (?,?,?,?,?,?,?)')
        .run(t0.id, quand2, 'genie', 'prouver', TA.FINIE, TA.VALIDEE, 'vérification réussie : ' + preuveFin.commande);
      fermerQuestionsTacheFermee(db, t0.id, TA.VALIDEE, 'genie', quand2);
    }
    // Le journal du prendre partage la transaction et l’export de la tâche.
    if (passe) {
      try { insererCompteRendu(db, botCle(qui), 'pris', t0.id, 'pris automatiquement au prendre', quand); }
      catch { /* La bulle reste facultative. */ }
    }
    const r = trouver(db, t0.id);
    return passe ? Object.defineProperty(r, 'passe', { value: passe, enumerable: false }) : r;
  });
  exporterLiberees(liberees);
  apresEcriture(t.id);
  return t;
}

// ---------- Le rappel au chargé de projet (plan béton P3.3) ----------
// Ce que la base doit annoncer au chargé d'un projet : les tâches de son projet finies par un bot (pas par le propriétaire) depuis son
// inscription comme chargé, pas encore annoncées depuis leur dernier « finir ». Deux listes : prouvées (la vérification a passé, la base
// les a déjà validées) et à juger (finies, sans preuve par commande). Une tâche refusée puis refinie est annoncée de nouveau, une fois.
// Ce qui est annoncé est noté dans l'historique (action « annoncer », par genie) : les reprises suivent le bail de revue. Lecture ici ; genie.js envoie.
const JUGER = Object.freeze(['valider', 'refuser']);
function chargesDeProjet() { return R.rappels(ouvrir(),true); }
// Un jugement en attente appartient au projet, même avant la création du chargé.
// Seules les annonces informatives de tâches déjà validées ont une date limite.
const annoncePour = bot => 'annoncée au chargé du projet (' + botCle(bot) + ')';
function aAnnoncer(projet, depuis) {
  const chef = chargeDe(ouvrir(),projet);
  const L = ouvrir().prepare('SELECT f.id AS fin_id,t.id, t.titre, t.etat, t.note, t.verification, t.pris_par, t.demandeur FROM taches t'
    + " JOIN (SELECT tache, MAX(id) AS id FROM historique WHERE action = 'finir' AND (qui NOT IN " + ET.sqlIn(PROPRIETAIRE) + " OR note LIKE '[Fabrication] %') GROUP BY tache) f ON f.tache = t.id"
    + " JOIN historique h ON h.id = f.id AND (h.quand >= ? OR t.etat = 'finie')"
    + " LEFT JOIN (SELECT tache, MAX(id) AS id FROM historique WHERE action = 'annoncer' GROUP BY tache) a ON a.tache = t.id"
    + ' LEFT JOIN remises_revue r ON r.fin_id=f.id'
    + ' WHERE t.projet = ? AND ((t.etat = ? AND (a.id IS NULL OR a.id < f.id))'
    + ' OR (t.etat = ? AND (r.fin_id IS NULL OR r.destinataire <> ? OR r.echeance <= ?))) ORDER BY f.id')
    .all(String(depuis || ''), projet, TA.VALIDEE, TA.FINIE, chef || '', Date.now());
  const vue = t => ({ id: t.id, fin_id:t.fin_id, titre: t.titre, note: (t.demandeur ? 'Demandeur : ' + t.demandeur + '. ' : '') + (t.note || ''), par: t.pris_par || '', verification: t.verification || '', demandeur: t.demandeur });
  return { prouvees: L.filter(t => t.etat === TA.VALIDEE).map(vue), a_juger: L.filter(t => t.etat === TA.FINIE).map(vue) };
}
// Les étapes du projet fermées depuis l'inscription du chargé et pas encore annoncées : { etape, taches, validees, jetees, suivante: [{ id, titre }] }.
// Annoncées une seule fois (table etapes_annoncees, créée au premier besoin, sans changer user_version).
const aEtapesAnnoncees = db => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'etapes_annoncees'").get();
function etapesFermees(projet, depuis) {
  const db = ouvrir();
  const deja = new Set(aEtapesAnnoncees(db) ? db.prepare('SELECT etape FROM etapes_annoncees WHERE projet = ?').all(projet).map(r => r.etape) : []);
  const L = db.prepare('SELECT etape, COUNT(*) AS n, SUM(etat = ?) AS validees, SUM(etat = ?) AS jetees, SUM(etat NOT IN ' + ET.sqlIn(FERMEES) + ') AS ouvertes, MAX(maj) AS fin'
    + ' FROM taches WHERE projet = ? AND etape IS NOT NULL GROUP BY etape ORDER BY etape').all(TA.VALIDEE, TA.JETEE, projet);
  const suivante = e => db.prepare('SELECT id, titre FROM taches WHERE projet = ? AND etape = ? AND etat NOT IN ' + ET.sqlIn(FERMEES) + ' ORDER BY n').all(projet, e + 1);
  return L.filter(r => !r.ouvertes && !deja.has(r.etape) && String(r.fin || '') >= String(depuis || ''))
    .map(r => ({ etape: r.etape, taches: r.n, validees: r.validees, jetees: r.jetees, suivante: suivante(r.etape) }));
}
function noterEtapes(projet, etapes, bot) {
  const db = ouvrir(), quand = maintenant();
  enTransaction(db, () => {
    if (chargeDe(db,projet)!==botCle(bot)) return;
    db.exec('CREATE TABLE IF NOT EXISTS etapes_annoncees (projet TEXT NOT NULL, etape INTEGER NOT NULL, quand TEXT NOT NULL, bot TEXT NOT NULL, PRIMARY KEY (projet, etape))');
    const ins = db.prepare('INSERT OR IGNORE INTO etapes_annoncees (projet, etape, quand, bot) VALUES (?, ?, ?, ?)');
    for (const e of etapes) ins.run(projet, e, quand, botCle(bot));
  });
}
// Note dans l'historique que ces tâches ont été annoncées au chargé (après un envoi réussi). -> nombre de lignes écrites.
// Une horloge concurrente ne peut pas envoyer la même revue. Un arrêt libère le bail après une minute.
function reserverRevue(taches,bot) {
  const db=ouvrir();
  return enTransaction(db,()=>{
    const reserve=db.prepare("INSERT INTO remises_revue(fin_id,destinataire,etat,echeance) VALUES (?,?,?,?) ON CONFLICT(fin_id) DO UPDATE SET destinataire=excluded.destinataire,etat=excluded.etat,echeance=excluded.echeance WHERE destinataire<>excluded.destinataire OR echeance<=?");
    const charges = new Map();
    return taches.filter(t=>{
      const x=trouver(db,t.id);
      if (!charges.has(x.projet)) charges.set(x.projet,chargeDe(db,x.projet));
      return x.etat===TA.FINIE && charges.get(x.projet)===bot && reserve.run(t.fin_id,bot,ET.REMISE.ENVOI,Date.now()+60000,Date.now()).changes===1;
    });
  });
}
function commencerRevue(id,qui) {
  const db=ouvrir(), t=trouver(db,id), bot=botCle(qui);
  if (chargeDe(db,t.projet)!==bot || t.etat!==TA.FINIE) return;
  db.prepare("UPDATE remises_revue SET etat=?,echeance=? WHERE destinataire=? AND fin_id=(SELECT max(id) FROM historique WHERE tache=? AND action='finir')").run(ET.REMISE.EN_REVUE,Date.now()+2*3600000,bot,t.id);
}
function noterAnnonce(ids, bot, revues=[]) {
  const db = ouvrir(), quand = maintenant();
  let n = 0;
  enTransaction(db, () => {
    const ins = db.prepare('INSERT INTO historique (tache, quand, qui, action, de_etat, a_etat, note) VALUES (?,?,?,?,?,?,?)');
    const recu=db.prepare("UPDATE remises_revue SET etat=?,echeance=? WHERE fin_id=? AND destinataire=? AND etat=?");
    const parProjet = new Map(), fins = new Map(revues.map(r=>[r.id,r.fin_id]));
    for (const id of ids) {
      const t0 = trouver(db,id);
      if (!parProjet.has(t0.projet)) parProjet.set(t0.projet,chargeDe(db,t0.projet));
      if (parProjet.get(t0.projet)!==bot) continue;
      if (fins.has(id)) recu.run(ET.REMISE.RECU,Date.now()+30*60000,fins.get(id),bot,ET.REMISE.ENVOI);
      ins.run(t0.id, quand, 'genie', 'annoncer', t0.etat, t0.etat, annoncePour(bot)); n++;
    }
  });
  return n;
}

// Ajouter une sous-ligne datée sous la tâche (note de décision, renvoi) : historique + copie générée. Rien n'est effacé.
function noter(id, qui, texte, passeId) {
  qui = nom(qui); texte = uneLigne(texte, 'texte');
  if (!qui) throw usage('--qui requis');
  if (!texte) throw usage('noter <id> --qui <bot> "texte"');
  const db = ouvrir();
  const t = enTransaction(db, () => {
    const t0 = trouver(db, id);
    if (passeId !== undefined) gardePasseActive(db, t0, qui, passeId);
    if (!OUVERTS.includes(t0.etat) && !PROPRIETAIRE.includes(qui))
      throw refus(t0.id + ' est déjà livrée ou fermée : aucune mise à jour du travail.');
    if (!PROPRIETAIRE.includes(qui) && !estCharge(db, qui, t0.projet) && !PROGRAMMES.includes(qui) && !aLui(db, t0, qui))
      throw refus(t0.id + ' est à ' + quiTient(db, t0) + ' : un bot ne note que ses propres tâches');
    const W = require('./wishlist-md.js'), quand = maintenant();
    const sous = db.prepare('SELECT sous FROM taches WHERE id = ?').get(t0.id).sous;
    const l = '  - ' + texte + ' (' + W.Cap(qui) + ', ' + W.dateLongue(quand) + ')';
    db.prepare('UPDATE taches SET sous = ?, maj = ? WHERE id = ?').run(sous ? sous + '\n' + l : l, quand, t0.id);
    db.prepare('INSERT INTO historique (tache, quand, qui, action, de_etat, a_etat, note) VALUES (?,?,?,?,?,?,?)').run(t0.id, quand, qui, 'noter', t0.etat, t0.etat, texte);
    return trouver(db, t0.id);
  });
  apresEcriture(t.id);
  return t;
}


// Rectifier le titre et les détails (le nouveau texte remplace l'ancien ; l'historique le garde) ou déplacer la tâche.
// Dans la ligne de wishlist, l'ancien texte complet (début des détails, sinon le titre) est remplacé par le nouveau complet.
// Le chargé du projet, le responsable des archives ou le propriétaire (Proprietaire ou le Workshop aussi). Aucun changement d'état, aucun réveil.
function corriger(id, qui, texte, raison, projet) {
  qui = nom(qui);
  const plein = texte !== undefined && texte !== null ? entier(texte, 'texte') : '';
  raison = uneLigne(raison, 'raison');
  let nouveauProjet = projet !== undefined && projet !== null && String(projet).trim() !== '' ? nom(projet) : '';
  if (!qui) throw usage('--qui requis');
  if (!plein && !nouveauProjet) throw usage('corriger <id> --qui <bot> "nouveau texte" ["raison"]  (ou --projet <p>)');
  if (nouveauProjet && !/^[a-z0-9][a-z0-9-]*$/.test(nouveauProjet)) throw usage('projet invalide : ' + nouveauProjet + ' (minuscules, chiffres, tirets)');
  const db = ouvrir();
  if (nouveauProjet) nouveauProjet = projetConnu(db, nouveauProjet);
  let ancienDoc = null;
  const t = enTransaction(db, () => {
    const t0 = trouver(db, id);
    if (!OUVERTS.includes(t0.etat)) throw refus(t0.id + ' : rouvre la tâche avant de la corriger.');
    if (!PROPRIETAIRE.includes(qui) && !estCharge(db, qui, t0.projet) && !CORRECTEURS.includes(qui) && !aLui(db, t0, qui))
      throw refus(t0.id + ' est à ' + quiTient(db, t0) + ' : seul le chargé du projet ou le bot qui la tient peut corriger une tâche');
    const f = plein ? formeTitre(plein, '') : { titre: t0.titre, details: t0.details };
    const texteChange = !!(plein && (f.titre !== t0.titre || f.details !== t0.details));
    const projetChange = !!(nouveauProjet && nouveauProjet !== t0.projet);
    if (!texteChange && !projetChange) {
      if (nouveauProjet) throw refus(t0.id + ' est déjà dans le projet ' + nouveauProjet);
      throw refus(t0.id + ' : le texte est déjà celui-là');
    }
    const meta = db.prepare('SELECT doc, section, ligne FROM taches WHERE id = ?').get(t0.id);
    ancienDoc = meta.doc;
    let doc = meta.doc, section = meta.section, ligne = meta.ligne;
    if (projetChange) {
      const D = documentDe(db, nouveauProjet);
      if (D) {
        doc = D.doc;
        section = DEFAUT_SECTION[nouveauProjet] || require('./wishlist-md.js').SECTION_NOUVELLES;
      } else { doc = null; section = null; }
    }
    if (texteChange && ligne != null) {
      const ancienComplet = texteComplet(t0), nouveauComplet = uneLigne(plein);
      if (ancienComplet && ligne.includes(ancienComplet)) ligne = ligne.replace(ancienComplet, nouveauComplet);
      else ligne = null;
    }
    const parts = [];
    if (texteChange) {
      parts.push('titre : « ' + t0.titre + ' » -> « ' + f.titre + ' »');
      if (f.details !== t0.details) parts.push('details : « ' + t0.details + ' » -> « ' + f.details + ' »');
    }
    if (projetChange) parts.push('projet : ' + t0.projet + ' -> ' + nouveauProjet);
    if (raison) parts.push('raison : ' + raison);
    const quand = maintenant();
    db.prepare('UPDATE taches SET titre = ?, details = ?, livrable = ?, projet = ?, doc = ?, section = ?, ligne = ?, maj = ? WHERE id = ?')
      .run(f.titre, f.details, (t0.livrable ?? livrableDe(t0)) === 'standard' ? livrableDe(f) : (t0.livrable ?? livrableDe(t0)), projetChange ? nouveauProjet : t0.projet, doc, section, ligne, quand, t0.id);
    db.prepare('INSERT INTO historique (tache, quand, qui, action, de_etat, a_etat, note) VALUES (?,?,?,?,?,?,?)')
      .run(t0.id, quand, qui, 'corriger', t0.etat, t0.etat, parts.join(' ; '));
    return trouver(db, t0.id);
  });
  apresEcriture(t.id);
  const nouveauDoc = (ouvrir().prepare('SELECT doc FROM taches WHERE id = ?').get(t.id) || {}).doc;
  if (ancienDoc && ancienDoc !== nouveauDoc) genererSiAuto(ancienDoc);
  return t;
}

// Corriger le demandeur d'une tâche (T-000651, 28 nov. 2026) : un ordre direct de Proprietaire noté par un autre (ajouter --de <bot>) doit compter « de Proprietaire »
// pour Genie (tâche urgente du propriétaire). Le chargé du projet, Proprietaire ou le Workshop seulement ; la raison est requise ; tracé dans l'historique ; aucun réveil.
function corrigerDemandeur(id, qui, demandeur, raison) {
  qui = nom(qui); demandeur = nom(demandeur); raison = uneLigne(raison, 'raison');
  if (!qui) throw usage('--qui requis');
  if (!demandeur || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(demandeur)) throw usage('--demandeur invalide : un nom (proprietaire ou un bot)');
  if (!raison) throw usage('corriger <id> --qui <qui> --demandeur proprietaire "raison" : la raison est requise (ex. ordre direct de Proprietaire, date)');
  const db = ouvrir();
  const t = enTransaction(db, () => {
    const t0 = trouver(db, id);
    if (!PROPRIETAIRE.includes(qui) && !estCharge(db, qui, t0.projet)) throw refus('seul le chargé du projet ' + t0.projet + ' (ou Proprietaire, ou le Workshop) corrige le demandeur d\'une tâche');
    if (!OUVERTS.includes(t0.etat)) throw refus(t0.id + ' : rouvre la tâche avant de modifier son demandeur.');
    if (nom(t0.demandeur) === demandeur) throw refus(t0.id + ' : le demandeur est déjà ' + demandeur);
    const quand = maintenant();
    db.prepare('UPDATE taches SET demandeur = ?, maj = ? WHERE id = ?').run(demandeur, quand, t0.id);
    db.prepare('INSERT INTO historique (tache, quand, qui, action, de_etat, a_etat, note) VALUES (?,?,?,?,?,?,?)')
      .run(t0.id, quand, qui, 'corriger', t0.etat, t0.etat, 'demandeur : ' + (t0.demandeur || 'personne') + ' -> ' + demandeur + ' ; raison : ' + raison);
    return trouver(db, t0.id);
  });
  apresEcriture(t.id);
  return t;
}

// Donner (ou redonner) une tâche ouverte à un rôle unique ou à un palier (T-000760 : jamais à un nom de bot) : le chargé du projet, Proprietaire ou
// le Workshop. adr : { role } | { palier }. Tenue par un bot : elle repart de « envoyee », sa passe meurt et pris_par est vidé.
function assigner(id, adr, qui, note) {
  qui = nom(qui); note = uneLigne(note, 'note');
  if (!qui) throw usage('--qui requis');
  if (!adr || typeof adr !== 'object' || (!adr.role && !adr.palier)) throw usage('assigner <id> --role <rôle> | --palier <palier> --qui <qui>');
  const a0 = ET.adresse(adr);
  const db = ouvrir();
  const t = enTransaction(db, () => {
    const t0 = trouver(db, id);
    if (!PROPRIETAIRE.includes(qui) && !estCharge(db, qui, t0.projet)) throw refus('seul le chargé du projet ' + t0.projet + ' (ou Proprietaire, ou le Workshop) assigne une tâche');
    if (!OUVERTS.includes(t0.etat)) throw refus(t0.id + ' : impossible d\'assigner une tâche « ' + t0.etat + ' » (permis : ' + OUVERTS.join(', ') + ')');
    if (!t0.reserve_pour && (t0.role || null) === a0.role && t0.palier === a0.palier) throw refus(t0.id + ' est déjà pour ' + texteAdresse(a0));
    const tenue = t0.etat !== TA.ENVOYEE;
    const e = tenue ? TA.ENVOYEE : t0.etat;
    if (e !== t0.etat) ET.transition(TA, t0.etat, e, qui, { action: 'assigner', charge: chargeDe(db, t0.projet) });
    const quand = maintenant();
    db.prepare("UPDATE taches SET palier = ?, role = ?, reserve_pour = NULL, etat = ?, maj = ?, pris_par = NULL, note = CASE WHEN note = 'envoi refusé : passe rendue' THEN '' ELSE note END WHERE id = ?").run(a0.palier, a0.role, e, quand, t0.id);
    fermerPassesTache(db, t0.id, 'assigner', quand); // autre adresse : la passe de l'ancien bot meurt
    db.prepare('INSERT INTO historique (tache, quand, qui, action, de_etat, a_etat, note) VALUES (?,?,?,?,?,?,?)')
      .run(t0.id, quand, qui, 'assigner', t0.etat, e, texteAdresse(t0) + ' -> ' + texteAdresse(a0) + (note ? ' : ' + note : ''));
    return trouver(db, t0.id);
  });
  apresEcriture(t.id);
  return t;
}
// Besoins d'une tâche ouverte (genie.js besoins) : b validé par genie.js lireBesoins ; opt.adresse : { role } | { palier } (absent =
// inchangée). Changer l'adresse d'une tâche en cours (ou en passe) : refusé. Stockage seulement (historique « besoins »). -> { tache, besoins }
function definirBesoins(id, b, opt) {
  opt = opt || {};
  const qui = nom(opt.qui) || 'genie', db = ouvrir();
  const nouvelle = opt.adresse ? ET.adresse(opt.adresse) : null;
  const t = enTransaction(db, () => {
    const t0 = trouver(db, id);
    if (!OUVERTS.includes(t0.etat)) throw refus(t0.id + ' : besoins d\'une tâche « ' + t0.etat + ' » : impossible (permis : ' + OUVERTS.join(', ') + ')');
    const k = CHAMPS_BESOINS.filter(c => b && b[c] !== undefined);
    const changeAdresse = !!nouvelle && (nouvelle.role !== (t0.role || null) || nouvelle.palier !== t0.palier);
    if (changeAdresse) {
      if (t0.reserve_pour) throw refus('Réservation nominative : utiliser assigner pour changer de destinataire.');
      if (t0.etat === TA.EN_COURS || db.prepare('SELECT 1 FROM passes WHERE tache = ? AND fin IS NULL AND bail > ?').get(t0.id, maintenant()))
        throw refus(t0.id + ' est en cours (' + (responsable(db, t0) || '?') + ') : son adresse ne change pas pendant le travail');
      db.prepare('UPDATE taches SET palier = ?, role = ? WHERE id = ?').run(nouvelle.palier, nouvelle.role, t0.id);
    }
    if (!k.length && !changeAdresse) return trouver(db, t0.id);
    ecrireBesoinsSql(db, t0.id, b);
    const quand = maintenant();
    db.prepare('UPDATE taches SET maj = ? WHERE id = ?').run(quand, t0.id);
    const v = besoinsDe(db, t0.id), d = trouver(db, t0.id);
    const resume = ['pour ' + texteAdresse(d), v.morceau ? 'morceau ' + v.morceau + (v.un_seul_ecrivain ? ' (un seul écrivain)' : '') : '',
      v.verifie ? 'vérifie ' + v.verifie : ''].filter(Boolean).join(' ; ');
    db.prepare('INSERT INTO historique (tache, quand, qui, action, de_etat, a_etat, note) VALUES (?,?,?,?,?,?,?)').run(t0.id, quand, qui, 'besoins', t0.etat, t0.etat, resume);
    return d;
  });
  apresEcriture(t.id);
  return { tache: t, besoins: besoinsDe(db, t.id) };
}

// Fusionner (doublon absorbé) : état fermé « fusionnee », parent = la tâche qui l'absorbe. Le chargé du projet, Proprietaire ou le Workshop (et Genie).
function fusionner(id, dans, qui, note) {
  qui = nom(qui); note = uneLigne(note, 'note');
  if (!qui) throw usage('--qui requis');
  if (!dans) throw usage('--dans <id> requis (la tâche qui absorbe)');
  const db = ouvrir();
  const t = enTransaction(db, () => {
    const t0 = trouver(db, id), cible = trouver(db, dans);
    if (!PROPRIETAIRE.includes(qui) && !PROGRAMMES.includes(qui) && !estCharge(db, qui, t0.projet)) throw refus('seul le chargé du projet ' + t0.projet + ' (ou Proprietaire, ou le Workshop, ou Genie) fusionne une tâche');
    const typeLivrable = t0.livrable ?? livrableDe(t0);
    if (typeLivrable !== 'standard' && (cible.livrable ?? livrableDe(cible)) !== typeLivrable) throw refus('Fusion impossible : le livrable '+typeLivrable+' serait perdu');
    if (db.prepare('SELECT 1 FROM cibles WHERE tache=? AND retire IS NULL').get(t0.id))
      throw refus('Une correction liée garde sa propre tâche jusqu’au verdict ou à son annulation.');
    if (cible.id === t0.id) throw refus(t0.id + ' ne peut pas se fusionner dans elle-même');
    if (t0.reserve_pour && t0.reserve_pour !== cible.reserve_pour) throw refus('Fusion impossible : destinataires différents.');
    if (!VIVANTS.includes(t0.etat)) throw refus(t0.id + ' : impossible de fusionner une tâche « ' + t0.etat + ' »');
    if (TA.MORTES.includes(cible.etat)) throw refus(cible.id + ' est « ' + cible.etat + ' » : fusionne dans une tâche vivante');
    ET.transition(TA, t0.etat, TA.FUSIONNEE, qui, { action: 'fusionner', charge: chargeDe(db, t0.projet) });
    const quand = maintenant(), n = 'fusionné dans ' + cible.id + (note ? ' : ' + note : '');
    db.prepare('UPDATE taches SET etat = ?, parent = ?, fin = ?, maj = ?, note = ? WHERE id = ?').run(TA.FUSIONNEE, cible.id, quand, quand, n, t0.id);
    fermerPassesTache(db, t0.id, 'fusionner', quand);
    db.prepare('INSERT INTO historique (tache, quand, qui, action, de_etat, a_etat, note) VALUES (?,?,?,?,?,?,?)').run(t0.id, quand, qui, 'fusionner', t0.etat, TA.FUSIONNEE, n);
    fermerQuestionsTacheFermee(db, t0.id, TA.FUSIONNEE, qui, quand);
    return trouver(db, t0.id);
  });
  apresEcriture(t.id);
  return t;
}

// Texte hors tâches modifié à la main (intro, règles, historique) : on le reprend dans le gabarit, SEULEMENT si chaque ligne de
// tâche (et ses sous-lignes) est restée identique à la base. Sinon refus avec la liste des écarts ; rien n'est écrit.
// Auteurs en plus, propres à l'installation (config « bots_texte », ex. le bot chargé des écrits) ; le programme seul n'en connaît aucun.
const BOTS_TEXTE = require('./chemins.js').reglage('bots_texte', []);
const CORRECTEURS = BOTS_TEXTE; // corriger une tâche : en plus du chargé du projet, du propriétaire et du bot qui la tient
const AUTEURS_TEXTE = ['proprietaire', 'atelier'].concat(BOTS_TEXTE);
function reprendreTexte(doc, qui) {
  qui = nom(qui);
  if (!AUTEURS_TEXTE.includes(qui)) throw refus('le texte hors tâches se reprend par ' + AUTEURS_TEXTE.join(', ') + ' (--qui)');
  const db = ouvrir(), W = require('./wishlist-md.js');
  return enTransaction(db, () => {
    const D = db.prepare('SELECT * FROM documents WHERE doc = ?').get(doc);
    if (!D) throw introuvable('document inconnu : ' + doc);
    const taches = db.prepare('SELECT n, ' + COLS_MD + ' FROM taches WHERE doc = ?').all(doc).map(t => Object.assign({}, t));
    const f = path.resolve(RACINE(), D.chemin);
    const actuel = fs.readFileSync(f, 'utf8');
    const C = W.composer(D.gabarit, taches);
    if (actuel === C.lignes.concat(C.fin, C.nl ? [''] : []).join('\n')) return { doc, change: false, ecarts: [] };
    // 1. le bas généré (jetées, fusionnées) doit être intact
    let L = actuel.split('\n'); const nl = L.length > 0 && L[L.length - 1] === ''; if (nl) L.pop();
    const finOk = C.fin.length === 0 || (L.length >= C.fin.length && L.slice(L.length - C.fin.length).join('\n') === C.fin.join('\n'));
    if (!finOk) throw refus('les sections générées du bas (' + Object.values(W.FERMEES_BAS).join(', ') + ') ont changé : rien repris');
    L = L.slice(0, L.length - C.fin.length);
    // 2. mêmes blocs de tâches, dans le même ordre
    const A = W.decouper(L.join('\n')).blocs, attendu = W.decouper(C.lignes.join('\n')).blocs;
    const texte = b => b.prefixe + b.ligne + (b.sous.length ? '\n' + b.sous.join('\n') : '');
    const ecarts = [];
    for (let i = 0; i < Math.max(A.length, attendu.length); i++) {
      const a = A[i], e = attendu[i];
      if (!a) ecarts.push('tâche ' + C.ordre[i] + ' absente du fichier');
      else if (!e) ecarts.push('l. ' + a.ligneNo + ' : nouvelle ligne de tâche (passe par taches.js ajouter) : ' + a.ligne.slice(0, 80));
      else if (texte(a) !== texte(e)) ecarts.push('l. ' + a.ligneNo + ' (' + C.ordre[i] + ') : la ligne de tâche ou ses sous-lignes diffèrent de la base');
      if (ecarts.length >= 20) { ecarts.push('…'); break; }
    }
    if (ecarts.length) throw Object.assign(refus('lignes de tâches différentes de la base, rien repris :\n  ' + ecarts.join('\n  ')), { ecarts });
    // 3. nouveau gabarit : le texte du fichier, chaque tâche à sa place (toutes deviennent placées)
    const g = W.gabaritAvecIds(W.decouper(L.concat(nl ? [''] : []).join('\n')).gabarit, C.ordre);
    const maj = db.prepare('UPDATE taches SET rang = ? WHERE id = ?');
    C.ordre.forEach((id, i) => maj.run(i, id));
    const apres = db.prepare('SELECT n, ' + COLS_MD + ' FROM taches WHERE doc = ?').all(doc).map(t => Object.assign({}, t));
    if (W.rendre(g, apres) !== actuel) throw erreur('reprise du texte : le rendu ne redonne pas le fichier, rien repris', 1, 500);
    db.prepare('UPDATE documents SET gabarit = ?, empreinte = ?, maj = ? WHERE doc = ?').run(g, sha1(actuel), maintenant(), doc);
    return { doc, change: true, ecarts: [], qui };
  });
}

// ---------- Import (étape 3 : importer-taches.js) ----------
// lot : { documents: [{doc, chemin, projets, gabarit, empreinte}], taches: [{...champs, historique: [{quand, qui, action, de_etat, a_etat, note}]}] }
// Une seule transaction. Une tâche dont l'id existe déjà est sautée (import idempotent) ; un document déjà là n'est pas remplacé.
function importer(lot) {
  const db = ouvrir(), r = { taches: 0, deja: 0, documents: 0, documents_deja: 0, historique: 0 };
  enTransaction(db, () => {
    for (const d of lot.documents || []) {
      if (db.prepare('SELECT 1 FROM documents WHERE doc = ?').get(d.doc)) { r.documents_deja++; continue; }
      db.prepare('INSERT INTO documents (doc, chemin, projets, gabarit, empreinte, maj) VALUES (?,?,?,?,?,?)').run(d.doc, d.chemin, JSON.stringify(d.projets), d.gabarit, d.empreinte, maintenant());
      r.documents++;
    }
    const ins = db.prepare('INSERT INTO taches (id, projet, titre, details, demandeur, palier, role, pris_par, etat, priorite, source, parent, note, cree, maj, fin, cle, doc, section, rang, marque, prefixe, ligne, sous) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
    const hist = db.prepare('INSERT INTO historique (tache, quand, qui, action, de_etat, a_etat, note) VALUES (?,?,?,?,?,?,?)');
    for (const t of lot.taches || []) {
      if (db.prepare('SELECT 1 FROM taches WHERE id = ?').get(t.id)) { r.deja++; continue; }
      if (!TA.connu(t.etat)) throw usage(t.id + ' : état inconnu ' + t.etat);
      const f = formeTitre(t.titre || t.id, t.details);
      // ancien lot : destinataire (nom de bot) traduit en adresse, et en pris_par si la tâche a été tenue
      const a = adresseDe(db, t), pris = t.pris_par || (t.destinataire && !PROPRIETAIRE.includes(nom(t.destinataire)) && t.etat !== TA.ENVOYEE ? botCle(t.destinataire) : null);
      ins.run(t.id, t.projet, f.titre, f.details, t.demandeur, a.palier, a.role, pris, t.etat, t.priorite || 2, t.source, t.parent || null, uneLigne(t.note, 'note'),
        t.cree, t.maj || t.cree, t.fin || null, t.cle || null, t.doc || null, t.section || null, t.rang == null ? null : t.rang, t.marque || null, t.prefixe || null, t.ligne == null ? null : t.ligne, t.sous || '');
      for (const h of t.historique || []) { hist.run(t.id, h.quand, h.qui, h.action, h.de_etat || null, h.a_etat || null, h.note || ''); r.historique++; }
      r.taches++;
    }
  });
  exporterSiAuto();
  for (const d of (lot.documents || [])) genererSiAuto(d.doc);
  return r;
}

// ---------- WISHLIST.md générée ----------
function documentDe(db, projet) {
  for (const d of db.prepare('SELECT doc, projets FROM documents ORDER BY doc').all()) if (JSON.parse(d.projets).includes(projet)) return d;
  return null;
}
const sha1 = t => require('crypto').createHash('sha1').update(t).digest('hex');
function generer(doc, opt) {
  opt = opt || {};
  const db = ouvrir(), W = require('./wishlist-md.js');
  return enTransaction(db, () => {
    const D = db.prepare('SELECT * FROM documents WHERE doc = ?').get(doc);
    if (!D) throw introuvable('document inconnu : ' + doc);
    const taches = db.prepare('SELECT n, ' + COLS_MD + ' FROM taches WHERE doc = ?').all(doc).map(t => Object.assign({}, t));
    const texte = W.rendre(D.gabarit, taches);
    const f = path.resolve(RACINE(), D.chemin);
    if (path.relative(RACINE(), f).startsWith('..') || path.isAbsolute(path.relative(RACINE(), f))) throw erreur('document hors de la racine Grok : ' + D.chemin, 4, 409);
    if (opt.essai) return { doc, fichier: f, texte, change: null };
    let actuel = null; try { actuel = fs.readFileSync(f, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    if (actuel !== null && sha1(actuel) !== D.empreinte && actuel !== texte)
      throw erreur(D.chemin + ' a été modifié à la main depuis le dernier rendu : rien écrit (passe par taches.js, ou réimporte le texte hors tâches)', 4, 409);
    const change = actuel !== texte;
    if (change) ecrireAtomique(f, texte);
    if (D.empreinte !== sha1(texte)) db.prepare('UPDATE documents SET empreinte = ?, maj = ? WHERE doc = ?').run(sha1(texte), maintenant(), doc);
    return { doc, fichier: f, taches: taches.length, change };
  });
}
function genererSiAuto(doc) {
  // Production : plus de copie WISHLIST.md (23 nov. 2026). En arbre d'essai (GROK_RACINE), le rendu reste utile aux tests.
  if (process.env.GROK_TACHES_SANS_MD === '1' || !process.env.GROK_RACINE) return;
  if (lot) { (lot.documents ||= new Set()).add(doc); return; }
  try { generer(doc); } catch (e) { console.error('Avertissement : ' + doc + ' pas regénéré (' + e.message + ')'); }
}
let lot = null; // pendant un souhait ou une réponse : ids écrits ; copies (export, WISHLIST.md) refaites une fois, après COMMIT
function enLot(fn) {
  if (lot) return fn();
  const db = ouvrir();
  lot = new Set(); let r, ids;
  try {
    r = enTransaction(db, () => {
      const resultat = fn();
      for (const id of lot.validations || []) {
        if (!db.prepare("SELECT 1 FROM validations WHERE id=? AND etat='fermee' AND geste='valider'").get(id))
          throw refus('La revue ' + id + ' doit être validée dans la même transaction.');
      }
      return resultat;
    });
  } finally { ids = lot; lot = null; }
  exporterSiAuto();
  if (process.env.GROK_RACINE && process.env.GROK_TACHES_SANS_MD !== '1') {
    try {
      const docs = new Set([...ids].map(id => db.prepare('SELECT doc FROM taches WHERE id = ?').get(id)?.doc).filter(Boolean));
      for (const d of ids.documents || []) docs.add(d);
      for (const d of docs) genererSiAuto(d);
    } catch (e) { console.warn('Workshop : copie Markdown différée (' + e.message + ')'); }
  }
  return r;
}
// Reçu d'un geste d'un outil, dans le même historique append-only et la même transaction que ses effets. Si le serveur plante
// après COMMIT mais avant son accusé (JSONL, réseau…), le même geste retrouve son résultat, il ne crée pas une deuxième tâche.
// cle = registre + id de validation (empreinte), proposition = empreinte du geste ; le rappel fn doit renvoyer { tache, ... }.
function decisionUnique(cle, proposition, fn) {
  return enLot(() => {
    const db = ouvrir();
    const ancien = db.prepare("SELECT note FROM historique WHERE action = 'validation-outil' AND json_extract(note, '$.cle') = ? ORDER BY id DESC LIMIT 1").get(cle);
    if (ancien) {
      const r = JSON.parse(ancien.note);
      if (r.proposition !== proposition) throw refus('ce geste a déjà été enregistré avec une autre réponse ; recharge la demande');
      return r.resultat;
    }
    const r = fn(), t = trouver(db, r.tache), quand = maintenant();
    db.prepare('INSERT INTO historique (tache, quand, qui, action, de_etat, a_etat, note) VALUES (?,?,?,?,?,?,?)')
      .run(t.id, quand, 'atelier', 'validation-outil', t.etat, t.etat, JSON.stringify({ cle, proposition, resultat: r }));
    apresEcriture(t.id);
    return r;
  });
}
function apresEcriture(id) { // la copie n'est refaite que si la tâche est dans un document (les tâches de bot.js n'y sont pas)
  if (lot) { lot.add(id); return; }
  exporterSiAuto();
  if (process.env.GROK_RACINE && process.env.GROK_TACHES_SANS_MD !== '1') {
    try { const r = ouvrir().prepare('SELECT doc FROM taches WHERE id = ?').get(id); if (r?.doc) genererSiAuto(r.doc); }
    catch (e) { console.warn('Workshop : copie Markdown différée (' + e.message + ')'); }
  }
}

// ---------- Genie : les souhaits (Proprietaire, 21 nov. 2026, 15 h 58 et 16 h 24) ----------
// souhait() sert le formulaire du Workshop (/api/souhait). Les agents passent tous par `taches.js ajouter`.
// Genie (genie.js, programme local, aucun modèle) décide ; ici on applique, en UNE transaction : nouvelle tâche, fusion (enfant
// « fusionnee » + note sur le parent), complément (note sur la tâche), ou question posée par la base (table questions).
const G = () => require('./genie.js');
const QUI_REPOND = PROPRIETAIRE; // Proprietaire, ou le Workshop en son nom
function hist(db, tache, qui, action, etat, note, question) {
  db.prepare('INSERT INTO historique (tache, quand, qui, action, de_etat, a_etat, note, question) VALUES (?,?,?,?,?,?,?,?)').run(tache, maintenant(), qui, action, etat, etat, note, question || null);
}
function lireSouhait(c) {
  c = c || {};
  const s = { idee: uneLigne(c.idee, 'idée'), details: entier(c.details, 'details'), demandeur: nom(c.de), par: nom(c.par), projet: nom(c.projet), separe: !!c.separe };
  const typeLivrable=livrableDe({titre:s.idee,details:s.details,livrable:c.livrable});
  if (typeLivrable !== 'standard') s.livrable = typeLivrable;
  if (!s.projet) s.projet = projetDemande(ouvrir(),s);
  if (!s.idee) throw usage('souhait : l\'idée est requise');
  if (!s.demandeur) throw usage('souhait : qui demande est requis');
  if (!s.par) throw usage('souhait : qui transmet à Genie est requis');
  if (s.projet && !/^[a-z0-9][a-z0-9-]*$/.test(s.projet)) throw usage('projet invalide : ' + s.projet);
  // Adresse (T-000760) : role / palier ; un « pour » qui nomme encore un bot est traduit tout de suite (jamais gardé comme nom).
  if (c.reservePour != null) s.reservePour = c.reservePour;
  if (c.role || c.palier || (!s.reservePour && c.pour !== undefined && c.pour !== null && String(c.pour).trim())) {
    if (c.pour && !/^[a-z0-9][a-z0-9:._-]{0,59}$/.test(nom(c.pour))) throw usage('pour invalide : ' + c.pour + ' (un rôle, un palier)');
    Object.assign(s, adresseDe(ouvrir(), c));
  }
  if (c.urgent !== undefined && c.urgent !== null && typeof c.urgent !== 'boolean') throw usage('urgent : vrai ou faux (booléen)');
  if (c.urgent === true) s.urgent = true; // gardé dans le souhait mémorisé par une question de Genie
  return s;
}
// « ⚡ Wish urgent » de Proprietaire : priorité haute pour la tâche nouvelle, fusionnée ou complétée (prioriser ne fait que monter).
// urgent n'est pas un état : c'est la valeur « haute » de la dimension priorité (etats.js PRIORITE, alias « urgent »).
const RAISON_URGENT = '⚡ Wish urgent (Proprietaire)';
const prioUrgente = (s, d) => s.urgent ? { priorite: ET.PRIORITE.HAUTE, raisons: [RAISON_URGENT] } : d ? { priorite: d.priorite, raisons: d.raisons_priorite } : null;
const marqueUrgent = (s, r) => s && s.urgent ? Object.assign(r, { urgent: true }) : r;
const sourceSouhait = s => s.par === 'atelier' ? 'atelier' : 'chat'; // un geste de Proprietaire dans un outil du Workshop, sinon le chat
const deQui = s => 'souhait de ' + require('./wishlist-md.js').Cap(s.demandeur) + ' via ' + require('./wishlist-md.js').Cap(s.par);
const avecDetails = s => s.idee + (s.details ? ' — ' + s.details.replace(/\s+/g, ' ') : '');
// Genie ne fait que monter une priorité (jamais la baisser). opt.qui (commande `prioriser`, Proprietaire, le Workshop ou le chargé du projet) : monte ou baisse, tracé au nom de qui.
function prioriser(db, id, p, raisons, opt) {
  const t = trouver(db, id), qui = opt && opt.qui;
  if (!p || (qui ? p === t.priorite : p >= t.priorite)) return;
  db.prepare('UPDATE taches SET priorite = ?, maj = ? WHERE id = ?').run(p, maintenant(), t.id);
  hist(db, t.id, qui || 'genie', 'prioriser', t.etat, 'priorite ' + t.priorite + ' -> ' + p + ' (' + (qui ? qui + ' : prioriser' : 'Genie : ' + (raisons || []).join(', ')) + ')');
  apresEcriture(t.id);
}
// `prioriser <id> haute|normale|basse --qui <qui>` (Proprietaire, 28 nov. 2026, 14 h 07) : change la priorité d'une tâche existante, avec trace dans l'historique.
// Proprietaire, le Workshop et le chargé du projet seulement. Aucun changement d'état, aucun réveil. Même priorité : rien n'est écrit.
function prioriserTache(id, priorite, qui) {
  qui = nom(qui);
  if (!qui) throw usage('prioriser <id> haute|normale|basse --qui <qui>');
  if (priorite === undefined || priorite === null || priorite === '') throw usage('prioriser <id> haute|normale|basse --qui <qui>');
  const p = prio(priorite);
  const db = ouvrir(), t0 = trouver(db, id);
  if (!PROPRIETAIRE.includes(qui) && !estCharge(db, qui, t0.projet)) throw refus('prioriser : seuls Proprietaire, le Workshop et le chargé du projet ' + t0.projet + ' changent la priorité d\'une tâche (pas ' + qui + ')');
  enTransaction(db, () => prioriser(db, id, p, [], { qui }));
  return trouver(db, id);
}
function tachesGenie(db) { return db.prepare('SELECT n, ' + COLS_MD + ' FROM taches').all().map(t => Object.assign({}, t)); }
function traiterSouhait(db, s) {
  const reserve = reservation(db, s.reservePour);
  if (reserve) s.reservePour = reserve;
  if (!s.projet && assistant(db)) return poserQuestion(db,s,G().manque(s,[],require('./projets.js').tous(db).map(p=>({projet:p.cle}))),[],[]);
  const T = tachesGenie(db).filter(t => t.reserve_pour === reserve && (!s.livrable || (t.livrable || livrableDe(t)) === s.livrable));
  const d = s.separe ? null : G().decider(s, T);
  if (d && d.decision === 'fusion') return fusionSouhait(db, s, d.cible, d);
  if (d && d.decision === 'complement') return noteSouhait(db, s, d.cible, d);
  if (d && d.decision === 'question') return poserQuestion(db, s, d.question, [...new Set([d.cible].concat(d.question.choix.map(c => c.cle.split(':')[1]).filter(Boolean)))], d.raisons);
  const pr = prioUrgente(s, d) || G().priorite(s, []);
  const m = s.projet ? null : G().manque({ ...s, projetsDisponibles: require('./projets.js').tous(db).map(p => p.cle) }, T, d ? d.candidats : []);
  if (m) return poserQuestion(db, s, m, [], d ? d.raisons : []);
  const t = ajouter({ projet: s.projet, titre: s.idee, details: s.details, livrable: s.livrable, demandeur: s.demandeur, role: s.role, palier: s.palier, reservePour: reserve, destinataire: s.destinataire /* souhait mémorisé avant T-000760 : traduit */, priorite: pr.priorite, source: sourceSouhait(s) });
  const raisons = d ? d.raisons : ['idée à part (réponse de Proprietaire)'];
  hist(db, t.id, 'genie', 'genie', t.etat, 'nouvelle tâche (' + deQui(s) + ') : ' + raisons.join(' ; ') + ' ; priorité ' + NOM_PRIO[pr.priorite] + ' : ' + pr.raisons.join(', '));
  return { resultat: 'nouvelle', id: t.id, raisons, priorite: pr.priorite };
}
function cibleSouhait(db, s, cibleId) {
  const c = trouver(db, cibleId);
  if (c.reserve_pour !== reservation(db, s.reservePour)) throw refus('Destinataire modifié : sépare ce souhait.');
  if (!VIVANTS.includes(c.etat)) throw refus(c.id + ' est « ' + c.etat + ' » : sépare ce souhait ou rouvre la tâche.');
  // La remise précédente et son résumé restent dans l'historique. Une
  // nouvelle exigence doit être livrée avant de pouvoir valider son résultat.
  if (c.etat === TA.FINIE) changer(c.id, 'rouvrir', 'atelier', 'Nouveau complément après livraison : ' + titreCourt(s.idee));
  return c;
}
function fusionSouhait(db, s, cibleId, d) {
  const c = cibleSouhait(db, s, cibleId);
  const e = ajouter({ projet: c.projet, titre: s.idee, details: s.details, livrable: s.livrable, demandeur: s.demandeur, reservePour: c.reserve_pour, role: s.role || (s.palier ? undefined : c.role), palier: s.palier || (s.role ? undefined : c.palier), source: sourceSouhait(s) });
  fusionner(e.id, c.id, 'genie', 'même idée (' + deQui(s) + ')');
  noter(c.id, 'genie', 'Souhait fusionné ' + e.id + ' (' + deQui(s) + ') : ' + avecDetails(s));
  const pf = prioUrgente(s, d); if (pf) prioriser(db, c.id, pf.priorite, pf.raisons);
  return { resultat: 'fusionnee', id: e.id, cible: c.id, raisons: d ? d.raisons : ['réponse de Proprietaire'] };
}
function noteSouhait(db, s, cibleId, d) {
  const c = cibleSouhait(db, s, cibleId);
  noter(c.id, 'genie', 'Complément (' + deQui(s) + ') : ' + avecDetails(s));
  const pn = prioUrgente(s, d); if (pn) prioriser(db, c.id, pn.priorite, pn.raisons);
  return { resultat: 'ajoutee', id: c.id, cible: c.id, raisons: d ? d.raisons : ['réponse de Proprietaire'] };
}
function poserQuestion(db, s, q, sujet, raisons) {
  const quand = maintenant();
  const r = db.prepare('INSERT INTO questions (id, type, sujet, texte, choix, souhait, quand) VALUES (?,?,?,?,?,?,?)')
    .run('~' + process.pid + '-' + Date.now() + '-' + Math.random().toString(36).slice(2), q.type, JSON.stringify(sujet), q.texte, JSON.stringify(q.choix), JSON.stringify(s), quand);
  const n = Number(r.lastInsertRowid), id = 'Q-' + String(n).padStart(4, '0');
  db.prepare('UPDATE questions SET id = ? WHERE n = ?').run(id, n);
  db.prepare('INSERT INTO historique_questions (question, quand, qui, action, note) VALUES (?,?,?,?,?)').run(id, quand, 'genie', 'poser', q.texte + ' (« ' + s.idee + ' », ' + deQui(s) + ')');
  for (const t of sujet) { const x = db.prepare('SELECT etat FROM taches WHERE id = ?').get(t); if (x) { hist(db, t, 'genie', 'question', x.etat, id + ' posée : ' + q.texte + ' (« ' + s.idee + ' », ' + deQui(s) + ')', id); apresEcriture(t); } }
  return { resultat: 'question', id, question: vueQuestion(db.prepare('SELECT * FROM questions WHERE id = ?').get(id)), raisons: raisons || [] };
}
function vueQuestion(q) {
  const j = (v, d) => { try { return JSON.parse(v); } catch (e) { return d; } };
  return { id: q.id, type: q.type, sujet: j(q.sujet, []), texte: q.texte, choix: j(q.choix, []), souhait: j(q.souhait, {}), etat: q.etat, reponse: q.reponse || null, qui: q.qui || null, quand: q.quand, repondue: q.repondue || null, resultat: j(q.resultat, null),
    de: q.de || null, bot: q.bot || null, tache: q.tache || null, contexte: q.contexte || null, ancien: q.ancien || null, historique: ouvrir().prepare('SELECT quand, qui, action, note FROM historique_questions WHERE question = ? ORDER BY n').all(q.id).map(h => Object.assign({}, h)) };
}
function souhait(c) { const s = lireSouhait(c); return marqueUrgent(s, enLot(() => traiterSouhait(ouvrir(), s))); }
function questions(opt) {
  opt = opt || {};
  return ouvrir().prepare('SELECT * FROM questions' + (opt.ouvertes ? " WHERE etat = 'ouverte'" : '') + ' ORDER BY n').all().map(vueQuestion);
}
function repondre(id, choix, qui) {
  qui = nom(qui); choix = String(choix || '').trim();
  if (!qui) throw usage('--qui requis');
  const a = assistant(ouvrir());
  const classement = a?.actif && a.nom === qui && /^projet:[a-z0-9-]+$/.test(choix);
  if (!QUI_REPOND.includes(qui) && !classement) throw refus('seul Proprietaire (ou le Workshop en son nom) répond à une question de Genie');
  return enLot(() => {
    const db = ouvrir(), cle = String(id || '').trim(), row = db.prepare('SELECT * FROM questions WHERE id = ? OR ancien = ?').get(cle.toUpperCase(), cle);
    if (!row) throw introuvable('question introuvable : ' + (id || '(sans id)'));
    const q = vueQuestion(row);
    if (q.etat !== ET.QUESTION.OUVERTE) throw refus(q.id + ' est déjà répondue (' + q.reponse + ', ' + q.qui + ')');
    ET.transition(ET.QUESTION, q.etat, ET.QUESTION.REPONDUE, qui, {action:'repondre', charge: classement && q.type === 'projet' ? a.nom : null});
    if (q.type === 'bot') return repondreBot(db, q, choix, qui, maintenant());
    const permis = q.choix.map(c => c.cle);
    const libre = (q.type === 'projet' && /^projet:[a-z0-9][a-z0-9-]*$/.test(choix)) || (q.type === 'destinataire' && /^(?:pour|role|palier):[a-z0-9][a-z0-9:._-]{0,59}$/.test(choix));
    if (!permis.includes(choix) && !libre) throw usage('choix inconnu pour ' + q.id + ' : ' + (choix || '(vide)') + ' (permis : ' + permis.join(', ') + ')');
    const i = choix.indexOf(':'), verbe = i < 0 ? choix : choix.slice(0, i), val = i < 0 ? '' : choix.slice(i + 1), s = Object.assign({}, q.souhait);
    let r;
    if (verbe === 'fusionner') r = fusionSouhait(db, s, val, null);
    else if (verbe === 'noter') r = noteSouhait(db, s, val, null);
    else if (verbe === 'separer') { s.separe = true; r = traiterSouhait(db, s); }
    else if (verbe === 'projet') {
      s.projet = projetConnu(db,val);
      r = s.directe ? {resultat:'nouvelle',id:ajouter({...s.directe,projet:s.projet}).id} : traiterSouhait(db,s);
    }
    else if (verbe === 'pour' || verbe === 'role' || verbe === 'palier') { // ancienne question « quel bot ? » : la réponse devient une adresse
      delete s.destinataire; Object.assign(s, verbe === 'role' ? ET.adresse({ role: val }) : verbe === 'palier' ? ET.adresse({ palier: val }) : adresseDuNom(db, val, s.projet)); r = traiterSouhait(db, s);
    }
    else if (verbe === 'jeter') r = { resultat: 'abandonne', raisons: ['laissé tomber par ' + qui] };
    else throw usage('choix inconnu : ' + choix);
    db.prepare("UPDATE questions SET etat = 'repondue', reponse = ?, qui = ?, repondue = ?, resultat = ? WHERE id = ?")
      .run(choix, qui, maintenant(), JSON.stringify({ resultat: r.resultat, id: r.id || null, cible: r.cible || null }), q.id);
    db.prepare('INSERT INTO historique_questions (question, quand, qui, action, note) VALUES (?,?,?,?,?)').run(q.id, maintenant(), qui, 'repondre', choix + ' -> ' + phraseSouhait(r));
    const touchees = new Set(q.sujet.concat(r.resultat !== 'question' && r.id ? [r.id] : [], r.cible ? [r.cible] : []));
    for (const t of touchees) { const x = db.prepare('SELECT etat FROM taches WHERE id = ?').get(t); if (x) { hist(db, t, qui, 'repondre', x.etat, 'réponse à ' + q.id + ' : ' + choix + ' -> ' + phraseSouhait(r), q.id); apresEcriture(t); } }
    return marqueUrgent(r.resultat === 'abandonne' ? null : s, Object.assign({}, r, { repondue: q.id, reponse: choix }));
  });
}
// ---------- Questions des bots à Proprietaire (type « bot ») ----------
// Un bot demande, Proprietaire répond (un choix ou un texte libre) dans le panneau des questions du Workshop.
// La réponse est notée sur la tâche liée (sous-ligne + historique) ; le bot la lit avec `mes` (rappel) et `reponses --qui <bot>`.
const nomBot = de => nom(String(de || '').replace(/\(.*$/, '').trim().split(/\s+/)[0] || ''); // « Nom (via Autre nom) » -> nom
function insererQuestionBot(db, c, quand) {
  const de = txt(c.de, 80), texte = uneLigne(c.question, 'question'), contexte = entier(c.contexte || '', 'contexte'), bot = nomBot(de);
  if (!de || !bot) throw usage('question : qui demande ? (--de / premier argument : le bot)');
  if (!texte) throw usage('question : le texte est requis');
  const options = (Array.isArray(c.options) ? c.options : []).map(o => uneLigne(o, 'option')).filter(Boolean).slice(0, 10);
  let tache = null;
  if (c.tache) {
    const t = trouver(db, c.tache);
    if (!c.ancien && FERMEES.includes(t.etat)) throw refus(t.id + ' est déjà fermée.');
    tache = t.id;
  }
  else if (!c.ancien) { // on la connaît si le bot n'a qu'une tâche en cours
    const l = db.prepare("SELECT id FROM taches WHERE pris_par = ? AND etat = 'en-cours'").all(botCle(bot));
    if (l.length === 1) tache = l[0].id;
  }
  const r = db.prepare('INSERT INTO questions (id, type, sujet, texte, choix, souhait, quand, de, bot, tache, contexte, ancien) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
    .run('~' + process.pid + '-' + Date.now() + '-' + Math.random().toString(36).slice(2), 'bot', JSON.stringify(tache ? [tache] : []), texte,
      JSON.stringify(options.map((o, i) => ({ cle: 'choix:' + (i + 1), libelle: o }))), '{}', quand, de, bot, tache, contexte || null, c.ancien ? txt(c.ancien, 80) : null);
  const n = Number(r.lastInsertRowid), id = 'Q-' + String(n).padStart(4, '0');
  db.prepare('UPDATE questions SET id = ? WHERE n = ?').run(id, n);
  db.prepare('INSERT INTO historique_questions (question, quand, qui, action, note) VALUES (?,?,?,?,?)').run(id, quand, bot, c.ancien ? 'migrer' : 'poser', texte + (c.ancien ? ' (ancien ' + c.ancien + ')' : ''));
  if (tache) { const x = db.prepare('SELECT etat FROM taches WHERE id = ?').get(tache); hist(db, tache, bot, 'question', x.etat, id + ' posée à Proprietaire : ' + texte, id); apresEcriture(tache); }
  return id;
}
// c : { de, question, contexte?, options?: [], tache? } -> la question (vue)
function questionBot(c) {
  c = c || {};
  return enLot(() => { const db = ouvrir(), id = insererQuestionBot(db, c, maintenant()); return vueQuestion(db.prepare('SELECT * FROM questions WHERE id = ?').get(id)); });
}
// T-000647 : une tâche bloquée par la question d'un bot repart dès que Proprietaire y répond (sauf si une autre question de la même tâche attend encore Proprietaire).
function debloquerApresReponse(db, q, qui, quand) {
  if (repriseAccompagnee(db, trouver(db, q.tache))) return;
  const autre = db.prepare("SELECT id FROM questions WHERE tache = ? AND etat = 'ouverte' AND id <> ? LIMIT 1").get(q.tache, q.id);
  if (autre) return;
  ET.transition(TA, TA.BLOQUEE, TA.ENVOYEE, qui, { action: 'debloquer' });
  db.prepare('UPDATE taches SET etat = ?, maj = ? WHERE id = ?').run(TA.ENVOYEE, quand, q.tache);
  fermerPassesTache(db, q.tache, 'debloquer', quand);
  db.prepare('INSERT INTO historique (tache, quand, qui, action, de_etat, a_etat, note, question) VALUES (?,?,?,?,?,?,?,?)')
    .run(q.tache, quand, qui, 'debloquer', TA.BLOQUEE, TA.ENVOYEE, 'débloquée : ' + q.id + ' a reçu sa réponse (retour à faire pour son bot)', q.id);
}
function repondreBot(db, q, choix, qui, quand) {
  const m = /^choix:(\d{1,2})$/.exec(choix), o = m ? q.choix[+m[1] - 1] : null;
  if (m && !o) throw usage('choix inconnu pour ' + q.id + ' : ' + choix + ' (choix:1 à choix:' + q.choix.length + ', ou une réponse libre)');
  const texte = o ? o.libelle : entier(choix, 'réponse');
  if (!texte) throw usage('réponse vide : un choix (choix:N) ou un texte libre');
  if (texte.length > 4000) throw usage('réponse trop longue (' + texte.length + ' caractères, max 4000)');
  const ligne1 = texte.replace(/\s+/g, ' ');
  ET.transition(ET.QUESTION, q.etat, ET.QUESTION.REPONDUE, qui); // aussi pour l'import de l'ancien fichier des questions (proprietaire)
  db.prepare("UPDATE questions SET etat = 'repondue', reponse = ?, qui = ?, repondue = ?, resultat = ? WHERE id = ?")
    .run(texte, qui, quand, JSON.stringify({ resultat: 'repondue', tache: q.tache }), q.id);
  db.prepare('INSERT INTO historique_questions (question, quand, qui, action, note) VALUES (?,?,?,?,?)').run(q.id, quand, qui, 'repondre', ligne1);
  if (q.tache) {
    const etat = sousLigne(db, q.tache, 'Réponse de Proprietaire à ' + q.id + ' (« ' + titreCourt(q.texte, 120) + ' ») : ' + ligne1, qui, quand);
    if (etat) { hist(db, q.tache, qui, 'repondre', etat, 'réponse de Proprietaire à ' + q.id + ' : ' + ligne1, q.id); if (etat === TA.BLOQUEE) debloquerApresReponse(db, q, qui, quand); apresEcriture(q.tache); }
  }
  return { resultat: 'repondue', id: q.id, question: q.id, tache: q.tache, reponse: texte, repondue: q.id };
}
// Réponses de Proprietaire aux questions d'un bot. Par défaut : celles qu'il n'a pas encore lues, puis marquées lues (historique « lire »).
// Lue / non lue : dimension LECTURE_REPONSE de etats.js (une ligne d'historique, pas un état de la question).
const LIRE = ET.LECTURE_REPONSE.ACTION;
const lecture = (db, id, qui) => db.prepare('SELECT 1 FROM historique_questions WHERE question = ? AND action = ? AND qui = ?').get(id, LIRE, qui) ? ET.LECTURE_REPONSE.LUE : ET.LECTURE_REPONSE.NON_LUE;
function reponses(qui, opt) {
  opt = opt || {}; qui = nom(qui); if (!qui) throw usage('reponses --qui <bot>');
  const db = ouvrir();
  const L = db.prepare("SELECT * FROM questions WHERE type = 'bot' AND bot = ? AND etat = ? ORDER BY repondue, n").all(qui, ET.QUESTION.REPONDUE)
    .filter(q => opt.toutes || lecture(db, q.id, qui) === ET.LECTURE_REPONSE.NON_LUE).map(vueQuestion);
  if (!opt.garder && L.length) enLot(() => { const q2 = ouvrir().prepare('INSERT INTO historique_questions (question, quand, qui, action, note) VALUES (?,?,?,?,?)'), quand = maintenant(); for (const q of L) if (!q.historique.some(h => h.action === LIRE && h.qui === qui)) q2.run(q.id, quand, qui, LIRE, 'réponse lue par ' + qui); });
  return L;
}
// Les anciens fichiers des questions (questions et réponses en JSON) ont été importés le 21 nov. 2026, puis retirés au ménage
// du 22 nov. 2026 : la base fait foi, plus rien n'est lu ni écrit à côté (la colonne « ancien » garde l'id d'origine).

// Sous-ligne datée sous une tâche (même forme que noter), dans la transaction en cours. Renvoie l'état de la tâche (null si absente).
function sousLigne(db, id, texte, qui, quand) {
  const x = db.prepare('SELECT etat, sous FROM taches WHERE id = ?').get(id); if (!x) return null;
  const W = require('./wishlist-md.js'), l = '  - ' + texte + ' (' + W.Cap(qui) + ', ' + W.dateLongue(quand) + ')';
  db.prepare('UPDATE taches SET sous = ?, maj = ? WHERE id = ?').run(x.sous ? x.sous + '\n' + l : l, quand, id);
  return x.etat;
}
const tacheOuNull = (db, id) => { try { return id ? trouver(db, id) : null; } catch (e) { if (e.statut === 404) return null; throw e; } };

// ---------- Demandes de validation (« à valider par Proprietaire », v5 ; avant : validations.jsonl) ----------
// Un bot demande à Proprietaire de confirmer un livrable (validation.js demander) : une étape de sa tâche (souhait = id ou clé de la tâche),
// liée à l'élément (outil + cible). Le geste de Proprietaire (valider, annuler, modifier) la ferme, dans la même transaction que ses effets.
const normCible = c => String(c || '').trim().replace(/\\/g, '/').toLowerCase();
function vueValidation(r) {
  return { type: 'demande', id: r.id, quand: r.quand, bot: r.bot, souhait: r.souhait, outil: r.outil, cible: r.cible, texte: r.texte, tache: r.tache || null,
    etat: r.etat, geste: r.detail ? JSON.parse(r.detail) : null, ancien: !!r.ancien };
}
// opt : { ouvertes, bot, id } -> [vue]
function validations(opt) {
  opt = opt || {}; const ou = [], a = [];
  if (opt.ouvertes) ou.push("etat = 'a-valider'");
  if (opt.bot) { ou.push('bot = ?'); a.push(nom(opt.bot)); }
  if (opt.id) { ou.push('id = ?'); a.push(String(opt.id)); }
  return ouvrir().prepare('SELECT * FROM validations' + (ou.length ? ' WHERE ' + ou.join(' AND ') : '') + ' ORDER BY n').all(...a).map(vueValidation);
}
function insererValidation(db, d, opt) {
  opt = opt || {};
  const bot = nom(d.bot), souhait = txt(d.souhait, 40), outil = nom(d.outil), cible = txt(d.cible, 400).replace(/\\/g, '/'), texte = txt(d.texte, 300), quand = isNaN(Date.parse(d.quand)) ? maintenant() : String(d.quand);
  if (!bot || !souhait || !outil || !cible || !texte) throw usage('demande de validation incomplète (bot, souhait, outil, cible, texte)');
  if (!opt.ancien) {
    const dup = db.prepare("SELECT id, cible FROM validations WHERE etat = 'a-valider' AND bot = ? AND souhait = ?").all(bot, souhait).find(x => normCible(x.cible) === normCible(cible));
    if (dup) throw refus('demande déjà ouverte : ' + dup.id + ' (même bot, souhait et cible)');
  }
  let id = d.id ? txt(d.id, 40) : '';
  if (!id) { // VAL-AAAAMMJJ-nnn (jour de la demande, heure de Toronto)
    const jour = quand.slice(0, 10).replace(/-/g, ''); let n = 0;
    for (const x of db.prepare("SELECT id FROM validations WHERE id LIKE ?").all('VAL-' + jour + '-%')) { const m = /^VAL-\d{8}-(\d+)$/.exec(x.id); if (m) n = Math.max(n, +m[1]); }
    id = 'VAL-' + jour + '-' + String(n + 1).padStart(3, '0');
  }
  let t = tacheOuNull(db, souhait); const g = opt.geste || null;
  // Le studio sait enregistrer un autre verdict sur une pièce déjà validée
  // (validation.js, geste « noter »), sans toucher au verdict de la tâche.
  if (t && !g && !opt.ancien && FERMEES.includes(t.etat) && (t.etat !== TA.VALIDEE || require('./installation').publique))
    throw refus(t.id + ' est déjà fermée.');
  if (g) gesteConnu(g.geste); // une demande fermée l'est par un geste de la liste fermée (etats.js GESTE_VALIDATION)
  if (!t && !g) { // ancien souhait sans tâche connue : une tâche de livraison au bot (elle attend Proprietaire, pas un travail à refaire)
    const pc = require('./projets.js').duChemin(db, String(cible || '').replace(/\\/g, '/').replace(/^grok_engine\//i, ''));
    if (!pc) throw usage('cible hors de tout projet connu (table projects) : ' + cible);
    t = ajouter({ projet: pc.cle, titre: 'À valider par Proprietaire : « ' + texte + ' »', demandeur: bot, pour: bot, source: SRC_COMMANDE,
      details: 'Livrable (' + outil + ') : ' + cible + '. Souhait d’origine : ' + souhait + ' (aucune tâche trouvée). Demande ' + id + '.' });
    db.prepare('UPDATE taches SET pris_par = ? WHERE id = ?').run(botCle(bot), t.id); // le bot l'a livrée : il la tient (adresse : son rôle, sinon ouvrier)
    changer(t.id, 'finir', 'atelier', 'Livrable prêt, à valider par Proprietaire (' + id + ')');
    t = trouver(db, t.id);
  }
  db.prepare('INSERT INTO validations (id, bot, souhait, tache, outil, cible, texte, quand, etat, geste, ferme, note, detail, ancien) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(id, bot, souhait, t ? t.id : null, outil, cible, texte, quand, g ? ET.VALIDATION.FERMEE : ET.VALIDATION.A_VALIDER, g ? txt(g.geste, 20) : null, g ? String(g.quand || '') : null, g && g.note ? String(g.note) : null, g ? JSON.stringify(g) : null, opt.ancien ? 1 : 0);
  if (t && !g) { // l'étape de la tâche : visible dans voir, WISHLIST.md, et `mes` du bot
    const l = 'À valider par Proprietaire : « ' + texte + ' » (' + outil + ', ' + id + ')';
    const etat = sousLigne(db, t.id, l, bot, quand); hist(db, t.id, bot, 'a-valider', etat, l + ' : ' + cible);
    apresEcriture(t.id);
  }
  return id;
}
// d : { bot, souhait, outil, cible, texte } -> la demande (vue). Doublon ouvert (même bot, souhait, cible) : 409.
function demanderValidation(d) { return enLot(() => { const db = ouvrir(), id = insererValidation(db, d || {}); return vueValidation(db.prepare('SELECT * FROM validations WHERE id = ?').get(id)); }); }
const gesteConnu = x => { if (!ET.GESTE_VALIDATION.connu(txt(x, 20))) throw usage('geste inconnu : « ' + txt(x, 20) + ' » (' + ET.GESTE_VALIDATION.codes.join(', ') + ')'); return txt(x, 20); };
// Ferme la demande avec le geste de Proprietaire (ligne { geste, quand, note?, base }) ; dans la transaction du geste (enLot).
// Le Workshop agit au nom de Proprietaire (outil, ou import d'un geste de l'ancien registre) : a-valider -> fermee (etats.js).
function fermerValidation(id, g) {
  return enLot(() => {
    const db = ouvrir(), r = db.prepare('SELECT * FROM validations WHERE id = ?').get(String(id || ''));
    if (!r) throw introuvable('demande ' + id + ' introuvable');
    if (r.etat === ET.VALIDATION.FERMEE) throw refus('demande ' + id + ' déjà fermée (' + r.geste + ', ' + r.ferme + ')');
    gesteConnu(g.geste); ET.transition(ET.VALIDATION, r.etat, ET.VALIDATION.FERMEE, 'atelier');
    db.prepare("UPDATE validations SET etat = 'fermee', geste = ?, ferme = ?, note = ?, detail = ? WHERE id = ?").run(txt(g.geste, 20), String(g.quand || maintenant()), g.note ? String(g.note) : null, JSON.stringify(g), r.id);
    if (r.tache) apresEcriture(r.tache);
    return vueValidation(db.prepare('SELECT * FROM validations WHERE id = ?').get(r.id));
  });
}
// L'ancien registre des demandes (fichier de lignes JSON) a été importé le 21 nov. 2026, puis retiré au ménage du 22 nov. 2026 :
// la base fait foi (colonne « ancien » = demande venue de l'import).

// ---------- Feux verts de Proprietaire (v5 ; avant : autorisations.json) ----------
// c : { sujet (unique, ex. « palier:U2 »), texte, pour (bot concerné), projet, tache?, details?, par, quand?, ancien? }
// Sur la tâche donnée (sous-ligne + historique « feu-vert »), sinon une nouvelle tâche de Proprietaire pour le bot (elle apparaît dans son `mes`).
// Rejouer le même sujet ne refait rien (deja: true).
function vueFeuVert(r) { return { id: r.id, sujet: r.sujet, texte: r.texte, tache: r.tache || null, bot: r.bot || null, quand: r.quand, par: r.par, ancien: !!r.ancien }; }
function feuxVerts(opt) {
  opt = opt || {}; const ou = [], a = [];
  if (opt.bot) { ou.push('bot = ?'); a.push(nom(opt.bot)); }
  if (opt.prefixe) { ou.push('sujet LIKE ?'); a.push(opt.prefixe + '%'); }
  return ouvrir().prepare('SELECT * FROM feux_verts' + (ou.length ? ' WHERE ' + ou.join(' AND ') : '') + ' ORDER BY n').all(...a).map(vueFeuVert);
}
function feuVert(c) {
  c = c || {}; const sujet = txt(c.sujet, 120), texte = uneLigne(c.texte, 'texte'), pour = nom(c.pour) || null, par = txt(c.par, 80) || 'Proprietaire';
  const pourAdresse = !!pour && (PALIERS.includes(pour) || !!ET.PALIER.duRole(pour)); // pour = un palier ou un rôle : la tâche y est adressée, mais ce n'est le bot de personne (feux_verts.bot reste vide)
  if (!sujet || !texte) throw usage('feu vert : sujet et texte requis');
  return enLot(() => {
    const db = ouvrir(), deja = db.prepare('SELECT * FROM feux_verts WHERE sujet = ?').get(sujet);
    if (deja) return Object.assign(vueFeuVert(deja), { deja: true });
    const quand = String(c.quand || maintenant());
    let t = c.tache ? trouver(db, c.tache) : null;
    if (!t && c.creer !== false && !c.projet) throw usage('feu vert : projet requis pour créer sa tâche (table projects)');
    // pour : le bot concerné par le feu vert (feux_verts.bot) ; sa tâche est adressée à son rôle, sinon au palier ouvrier (T-000760)
    if (!t && c.creer !== false) t = ajouter({ projet: c.projet, titre: texte, details: c.details, demandeur: 'proprietaire', pour: pour || undefined, source: SRC_COMMANDE, priorite: c.priorite });
    const r = db.prepare('INSERT INTO feux_verts (id, sujet, texte, tache, bot, quand, par, ancien) VALUES (?,?,?,?,?,?,?,?)')
      .run('~' + process.pid + '-' + Date.now() + '-' + Math.random().toString(36).slice(2), sujet, texte, t ? t.id : null, (pourAdresse ? null : pour) || (t && responsable(db, t)) || null, quand, par, c.ancien ? 1 : 0); // sans pour : le bot qui tient la tâche (pris_par ou bot de son rôle, T-000760)
    const n = Number(r.lastInsertRowid), id = 'FV-' + String(n).padStart(4, '0');
    db.prepare('UPDATE feux_verts SET id = ? WHERE n = ?').run(id, n);
    if (t) {
      const etat = c.tache ? sousLigne(db, t.id, texte + ' (' + id + ')', 'proprietaire', quand) : db.prepare('SELECT etat FROM taches WHERE id = ?').get(t.id).etat;
      hist(db, t.id, 'proprietaire', 'feu-vert', etat, id + ' ' + sujet + ' : ' + texte + ' (' + par + ')');
      apresEcriture(t.id);
    }
    return vueFeuVert(db.prepare('SELECT * FROM feux_verts WHERE id = ?').get(id));
  });
}

// Une ligne : « nouvelle T-000612 », « fusionnée dans W-123 (T-000613) », « ajoutée à W-123 », « question Q-0007 : ... »
function phraseSouhait(r) {
  if (r.resultat === 'nouvelle') return 'nouvelle ' + r.id;
  if (r.resultat === 'fusionnee') return 'fusionnée dans ' + r.cible + ' (' + r.id + ')';
  if (r.resultat === 'ajoutee') return 'ajoutée à ' + r.cible;
  if (r.resultat === 'repondue') return 'réponse notée' + (r.tache ? ' sur ' + r.tache : '') + ' (le bot la lit dans « mes » ou « reponses »)';
  if (r.resultat === 'question') return 'question ' + r.id + ' : ' + r.question.texte + ' (choix : ' + r.question.choix.map(c => c.cle).join(' | ') + ')';
  return 'abandonné';
}

// ---------- Réparation des textes coupés par l'ancien code (Proprietaire, 21 nov. 2026, 15 h 58) ----------
// 1. Import de l'étape 3 : titres coupés à 300. Le texte complet est repris de la source de l'import (ligne de WISHLIST.md ;
//    sous-ligne « Absorbe » du maître ; ligne archivée en tête de details) et mis en tête de details. Le titre ne bouge pas.
// 2. Ancien bot.js : titres coupés à 200, fin introuvable -> sous-ligne « texte coupé ... fin perdue » (personne ne le croit complet).
// Une ligne d'historique par tâche (qui = le réparateur du réglage acteurs, « workshop » par défaut). WISHLIST.md doit rester identique (rendu comparé avant d'écrire, sinon rien).
// Rejouable : une tâche déjà réparée est sautée. Sans appliquer : essai, rien écrit.
const NOTE_RESTAURE = 'texte complet restauré depuis la source d\'import', NOTE_COUPE = 'texte coupé à 200 caractères par l\'ancien bot.js, fin perdue';
const RE_ABSORBE_SOUS = /^\s*(?:-\s*)?Absorbe\s+([A-Z]{1,8}-\d+[a-z]?|P\d+(?:\.[0-9A-Za-z]+)?)\b\s*(.*)$/; // même forme que importer-taches.js
const RE_CASE = /^\s*-\s*\[[ xX~]\]\s*/;
function texteSource(db, t) {
  if (t.ligne != null) return { de: 'ligne de WISHLIST.md', texte: t.ligne };
  const m = /^Absorbe (\S+) /.exec(t.titre);
  if (t.etat === 'fusionnee' && t.parent && m) {
    const p = db.prepare('SELECT sous FROM taches WHERE id = ?').get(t.parent);
    for (const l of String((p && p.sous) || '').split('\n')) { const a = RE_ABSORBE_SOUS.exec(l); if (a && a[1] === m[1]) return { de: 'sous-ligne « Absorbe » de ' + t.parent, texte: 'Absorbe ' + a[1] + ' ' + a[2] }; }
  }
  const l = String(t.details || '').split('\n').find(x => RE_CASE.test(x));
  if (l) return { de: 'ligne archivée (details)', texte: l.replace(RE_CASE, '') };
  return null;
}
function reparerTextes(opt) {
  opt = opt || {};
  const db = ouvrir(), W = require('./wishlist-md.js'), qui = require('./chemins.js').reglage('acteurs', {}).reparateur || 'workshop';
  const rendu = () => JSON.stringify(db.prepare('SELECT doc, gabarit FROM documents ORDER BY doc').all()
    .map(D => [D.doc, W.rendre(D.gabarit, db.prepare('SELECT n, ' + COLS_MD + ' FROM taches WHERE doc = ?').all(D.doc).map(t => Object.assign({}, t)))]));
  const fait = (id, note) => !!db.prepare('SELECT 1 FROM historique WHERE tache = ? AND qui = ? AND note LIKE ?').get(id, qui, note + '%');
  const R = { essai: !opt.appliquer, import_300: 0, restaurees: [], deja_restaurees: [], completes: [], introuvables: [], commande_200: 0, marquees: [], deja_marquees: [], wishlist_identique: null };
  const ESSAI = new Error('essai');
  try {
    enTransaction(db, () => {
      const avant = rendu(), quand = maintenant();
      const hist = db.prepare('INSERT INTO historique (tache, quand, qui, action, de_etat, a_etat, note) VALUES (?,?,?,?,?,?,?)');
      for (const t of db.prepare("SELECT n, " + COLS_MD + " FROM taches WHERE source = 'import' AND length(titre) = 300 ORDER BY n").all()) {
        R.import_300++;
        if (fait(t.id, NOTE_RESTAURE)) { R.deja_restaurees.push(t.id); continue; }
        const s = texteSource(db, t), plein = s ? entier(s.texte) : '';
        if (!s || !plein.replace(/\s+/g, ' ').startsWith(t.titre)) { R.introuvables.push(t.id); continue; }
        if (plein.replace(/\s+/g, ' ') === t.titre) { R.completes.push(t.id); continue; } // il faisait vraiment 300 caractères
        const d = String(t.details || ''), details = d === plein || d.startsWith(plein + '\n') ? d : plein + (d ? '\n\n' + d : '');
        db.prepare('UPDATE taches SET details = ? WHERE id = ?').run(details, t.id);
        hist.run(t.id, quand, qui, 'restaurer', t.etat, t.etat, NOTE_RESTAURE + ' (' + s.de + ', ' + plein.length + ' caractères au lieu de 300)');
        R.restaurees.push({ id: t.id, de: s.de, longueur: plein.length });
      }
      for (const t of db.prepare("SELECT id, etat, titre, pris_par, demandeur, sous FROM taches WHERE source = '" + SRC_COMMANDE + "' AND length(titre) = 200 ORDER BY n").all()) {
        R.commande_200++;
        const vue = { id: t.id, bot: t.pris_par || t.demandeur, etat: t.etat, fin: t.titre.slice(-60) };
        if (fait(t.id, NOTE_COUPE)) { R.deja_marquees.push(vue); continue; }
        const l = '  - ' + NOTE_COUPE + ' (' + W.Cap(qui) + ', ' + W.dateLongue(quand) + ')';
        db.prepare('UPDATE taches SET sous = ? WHERE id = ?').run(t.sous ? t.sous + '\n' + l : l, t.id);
        hist.run(t.id, quand, qui, 'noter', t.etat, t.etat, NOTE_COUPE);
        R.marquees.push(vue);
      }
      R.wishlist_identique = rendu() === avant;
      if (!R.wishlist_identique) throw refus('réparation annulée : WISHLIST.md changerait (rien écrit)');
      if (!opt.appliquer) throw ESSAI;
    });
  } catch (e) { if (e !== ESSAI) throw e; return R; }
  exporterSiAuto();
  return R;
}

// ---------- Tri de Proprietaire (Accueil du Workshop) : gestes valider | garder | plus-tard | jeter, et annuler ----------
// Chaque geste est UNE ligne d'historique (qui proprietaire ou atelier ; son id = le n° du geste). Annuler = une ligne de plus (« #n geste »),
// qui remet l'état (et la priorité pour plus-tard) d'avant, seulement si la tâche n'a pas bougé depuis. Rien n'est effacé.
// « rouvrir » de Proprietaire compte comme décision « a-refaire » (validation en un clic, import du journal).
const GESTES_TRI = ET.GESTE_TRI.codes; // dimension fermée de etats.js (pas des états : un geste est une ligne d'historique)
function derniereRevision(db, id) {
  return db.prepare('SELECT max(id) AS revision FROM historique WHERE tache=?').get(id).revision;
}
function memoriserGeste(db, n, t, fermees) {
  db.prepare('INSERT INTO avant_geste (geste,fin,note,pris_par,questions) VALUES (?,?,?,?,?)')
    .run(n, t.fin, t.note, t.pris_par, JSON.stringify(fermees));
}
function retablirQuestions(db, ids, qui, quand) {
  // Les réponses sont immuables. La nouvelle question reprend le contexte
  // et les options de celle automatiquement classée par CE geste.
  for (const id of ids) {
    const q = vueQuestion(db.prepare('SELECT * FROM questions WHERE id=?').get(id));
    const nouvelle = insererQuestionBot(db, { de: q.de, question: q.texte, contexte: q.contexte,
      tache: q.tache, options: q.choix.map(x => x.libelle) }, quand);
    db.prepare('INSERT INTO historique_questions (question,quand,qui,action,note) VALUES (?,?,?,?,?)')
      .run(nouvelle, quand, qui, 'retablir', 'Question rétablie après annulation de la fermeture de ' + id);
  }
}
const NOM_GESTE = a => a === 'rouvrir' ? ET.GESTE_TRI.NOM_ROUVRIR : a;
function lireGestes(db) {
  const L = db.prepare('SELECT id AS n, tache, quand, qui, action, de_etat, a_etat, note FROM historique WHERE qui IN ' + ET.sqlIn(PROPRIETAIRE) + ' AND action IN ' + ET.sqlIn(ET.GESTE_TRI.HISTORIQUE) + ' ORDER BY id').all();
  const annulees = new Map();
  for (const g of L) if (g.action === 'annuler') { const m = /^#(\d+)/.exec(g.note || ''); if (m) annulees.set(+m[1], g.n); }
  const decisions = new Map(); // tâche -> dernier geste non annulé
  for (const g of L) if (g.action !== 'annuler' && !annulees.has(g.n)) decisions.set(g.tache, g);
  return { L, annulees, decisions };
}
// Un geste ne compte que s'il décrit encore la tâche : valider -> validee, jeter -> jetee ; garder, plus tard, à refaire -> encore à faire.
const pertinent = (g, etat) => g.action === 'valider' ? etat === 'validee' : g.action === 'jeter' ? etat === 'jetee' : statutTri(etat) === 'afaire';
const appareilDe = note => { const m = /\(([^()]*)\)\s*$/.exec(String(note || '').split(' · ')[0]); return m ? m[1] : ''; };
const vueGeste = g => ({ action: NOM_GESTE(g.action), le: g.quand, n: g.n, appareil: appareilDe(g.note) });
// { decisions: Map id -> { action, le, n, appareil }, entrees : du plus ancien au plus récent, gestes : nombre de lignes }
function gestesTri() {
  const db = ouvrir(), G = lireGestes(db);
  const titres = new Map(db.prepare('SELECT id, titre, section, etat FROM taches').all().map(t => [t.id, t]));
  const decisions = new Map(); for (const [k, g] of G.decisions) if (titres.has(k) && pertinent(g, titres.get(k).etat)) decisions.set(k, vueGeste(g));
  const entrees = G.L.map(g => {
    const t = titres.get(g.tache) || {}, m = /^#(\d+)\s+(\S+)/.exec(g.note || '');
    return Object.assign({ n: g.n, id: g.tache, titre: t.titre || '', section: t.section || '', action: NOM_GESTE(g.action), le: g.quand, appareil: appareilDe(g.note), auteur: 'Proprietaire' },
      g.action === 'annuler' && m ? { annule: +m[1], geste_annule: NOM_GESTE(m[2]) } : {}, G.annulees.has(g.n) ? { annulee_par: G.annulees.get(g.n) } : {});
  });
  return { decisions, entrees, gestes: G.L.length };
}
const statutTri = ET.STATUT_TRI.depuis; // finie, validee -> fait ; envoyee -> afaire ; le reste -> encours
// c : { id, action, qui (proprietaire|atelier), appareil, annule (n° du geste, pour annuler ; sinon le dernier) } -> entrée du geste
function trier(c) {
  c = c || {};
  const action = txt(c.action, 20), qui = nom(c.qui), appareil = txt(c.appareil, 60) || 'inconnu';
  if (!PROPRIETAIRE.includes(qui)) throw refus('le tri est réservé à Proprietaire (ou au Workshop en son nom)');
  if (action !== 'annuler' && !GESTES_TRI.includes(action)) throw usage('action inconnue (valider|garder|plus-tard|jeter|annuler)');
  const db = ouvrir(), W = require('./wishlist-md.js');
  const ins = (t0, quand, act, de, a, note) => Number(db.prepare('INSERT INTO historique (tache, quand, qui, action, de_etat, a_etat, note) VALUES (?,?,?,?,?,?,?)').run(t0.id, quand, qui, act, de, a, note).lastInsertRowid);
  const sousLigne = (t0, quand, texte) => { const s0 = db.prepare('SELECT sous FROM taches WHERE id = ?').get(t0.id).sous; const l = '  - ' + texte + ' (Proprietaire, ' + W.dateLongue(quand) + ')'; db.prepare('UPDATE taches SET sous = ?, maj = ? WHERE id = ?').run(s0 ? s0 + '\n' + l : l, quand, t0.id); };
  const r = enTransaction(db, () => {
    const G = lireGestes(db), quand = maintenant();
    if (action === 'annuler') {
      let cible = Number(c.annule);
      if (c.annule == null) {
        cible = G.L.findLast(g => g.action !== 'annuler' && !G.annulees.has(g.n) && (!c.id || g.tache === c.id))?.n;
      } else if (!Number.isSafeInteger(cible) || cible <= 0) throw usage('Numéro du geste à annuler invalide.');
      const g = G.L.find(x => x.n === cible);
      if (!g) throw erreur('rien à annuler', 4, 422);
      if (g.action === 'annuler') throw refus('on n\'annule pas une annulation : refais le geste');
      if (G.annulees.has(g.n)) throw refus('geste n° ' + g.n + ' déjà annulé');
      const t0 = trouver(db, g.tache);
      if ((c.id && t0.id !== c.id) || derniereRevision(db, t0.id) !== g.n || t0.etat !== g.a_etat)
        throw refus(t0.id + ' a bougé depuis ce geste : rien annulé.');
      const avant = db.prepare('SELECT * FROM avant_geste WHERE geste=?').get(g.n);
      // Une passe close n'est jamais ressuscitée par une annulation.
      const retour = g.de_etat === TA.EN_COURS ? TA.ENVOYEE : (g.de_etat || g.a_etat);
      if (g.de_etat && g.a_etat && g.de_etat !== g.a_etat) {
        if (retour === TA.VALIDEE) gardeValidation(db, t0, c.sha256);
        ET.transition(TA, t0.etat, retour, qui, { action: 'annuler' });
        const fin = avant ? avant.fin : (TA.AVEC_FIN.includes(retour) ? (t0.fin || quand) : null);
        db.prepare('UPDATE taches SET etat=?, fin=?, maj=?, note=?, pris_par=? WHERE id=?')
          .run(retour, fin, quand, avant ? avant.note : t0.note, retour === TA.ENVOYEE ? null : (avant ? avant.pris_par : t0.pris_par), t0.id);
        if (t0.etat === TA.VALIDEE) signalerPrerequisRouvert(db, t0.id, qui, quand);
        if (avant) retablirQuestions(db, JSON.parse(avant.questions), qui, quand);
        fermerQuestionsTacheFermee(db, t0.id, retour, qui, quand);
      }
      const p = /priorite (\d) -> (\d)/.exec(g.note || '');
      if (g.action === 'plus-tard' && p && t0.priorite === +p[2]) db.prepare('UPDATE taches SET priorite = ?, maj = ? WHERE id = ?').run(+p[1], quand, t0.id);
      if (g.action === 'garder' || g.action === 'plus-tard') sousLigne(t0, quand, 'Annulé : ' + (g.action === 'garder' ? 'gardé' : 'plus tard'));
      const n = ins(t0, quand, 'annuler', g.a_etat, retour, '#' + g.n + ' ' + g.action + ' · Tri du Workshop (' + appareil + ')');
      return { t: t0, entree: { n, id: t0.id, titre: t0.titre, action: 'annuler', annule: g.n, geste_annule: NOM_GESTE(g.action), le: quand, appareil, auteur: 'Proprietaire' } };
    }
    const t0 = trouver(db, c.id), st = statutTri(t0.etat);
    if (TA.MORTES.includes(t0.etat)) throw refus(t0.id + ' est déjà fermée (' + t0.etat + ')');
    if (st === 'encours') throw refus('souhait en cours : il ne se trie pas');
    if ((action === 'valider') !== (st === 'fait')) throw refus(action === 'valider' ? 'seul un souhait fait se valide' : 'garder, plus tard et jeter visent un souhait à faire');
    const d = G.decisions.get(t0.id);
    if (d && pertinent(d, t0.etat)) { const v = vueGeste(d); throw refus('souhait déjà trié (' + v.action + ', ' + v.le + (v.appareil ? ', ' + v.appareil : '') + ')'); }
    if (t0.etat === 'validee') throw refus(t0.id + ' est déjà validée');
    if (action === 'valider') gardeValidation(db, t0, c.sha256 ?? null, c.validation);
    let a = t0.etat, note = 'Tri du Workshop (' + appareil + ')';
    if (action === 'valider' || action === 'jeter') {
      a = action === 'valider' ? TA.VALIDEE : TA.JETEE;
      ET.transition(TA, t0.etat, a, qui, { action });
      require('./recettes').transition(db,t0,action,qui,quand);
      db.prepare('UPDATE taches SET etat = ?, fin = ?, maj = ? WHERE id = ?').run(a, t0.fin || quand, quand, t0.id);
    } else if (action === 'garder') sousLigne(t0, quand, 'Gardé au tri');
    else { // plus-tard : priorité basse
      sousLigne(t0, quand, 'Plus tard (tri) : priorité basse');
      if (t0.priorite !== 3) { db.prepare('UPDATE taches SET priorite = 3, maj = ? WHERE id = ?').run(quand, t0.id); note += ' · priorite ' + t0.priorite + ' -> 3'; }
    }
    const n = ins(t0, quand, action, t0.etat, a, note);
    if (FERMEES.includes(a)) memoriserGeste(db, n, t0, fermerQuestionsTacheFermee(db, t0.id, a, qui, quand));
    return { t: t0, entree: { n, id: t0.id, titre: t0.titre, section: '', action, le: quand, appareil, auteur: 'Proprietaire' } };
  });
  apresEcriture(r.t.id);
  return r.entree;
}
// Tâches des bots, pour l'Accueil et le bureau du Workshop (format proche de l'ancien taches.json) : tout ce qui est
// reçu, en cours, bloqué ou fini (à valider), plus l'historique des tâches nées de bot.js. Du plus ancien au plus récent (maj).
function tachesBots() {
  return ouvrir().prepare('SELECT ' + COLS + ' FROM taches WHERE etat IN ' + ET.sqlIn(TA.BUREAU) + " OR source = '" + SRC_COMMANDE + "' ORDER BY maj, n").all();
}
// Toutes les tâches avec leur place dans la wishlist (Accueil : colonnes du tableau).
function tableau() { return ouvrir().prepare('SELECT ' + COLS_MD + ' FROM taches ORDER BY n').all(); }
// Projets de la table projects (même sans tâche), avec leur nombre de tâches.
function projets() { return ouvrir().prepare('SELECT p.cle AS projet, p.nom, p.dossier, COUNT(t.n) AS n FROM projects p LEFT JOIN taches t ON t.projet = p.cle GROUP BY p.cle ORDER BY n DESC, p.cle').all(); }

// ---------- Export (suivi par git, trié et stable) ----------
// Le reçu du miroir est invalidé DANS la transaction de chaque modification,
// même si le processus s'arrête juste après COMMIT. Une seule ligne, rétablie
// sous le verrou d'export après le renommage. Aucune lecture complète en CLI
// si ni les données ni le fichier n'ont changé depuis le dernier export.
function assurerExport(db) {
  if (db.prepare("SELECT 1 FROM sqlite_schema WHERE name='miroir_taches'").get()) return;
  enTransaction(db, () => {
    db.exec('CREATE TABLE IF NOT EXISTS miroir_taches (id INTEGER PRIMARY KEY CHECK(id=1), taille INTEGER, modification REAL)');
    for (const [table, operations] of Object.entries({
      taches: ['INSERT','UPDATE'], documents: ['INSERT','UPDATE','DELETE'], historique: ['INSERT'],
      questions: ['INSERT','UPDATE'], historique_questions: ['INSERT'], validations: ['INSERT','UPDATE'], feux_verts: ['INSERT','UPDATE']
    })) {
      for (const op of operations) {
        db.exec('CREATE TRIGGER IF NOT EXISTS miroir_' + table + '_' + op + ' AFTER ' + op + ' ON ' + table +
          ' BEGIN DELETE FROM miroir_taches; END');
      }
    }
  });
}
let erreurExport = null;
function etatExport() { return { enAttente: !!erreurExport, code: erreurExport }; }
function reparerExport(db) {
  erreurExport = null;
  if (process.env.GROK_TACHES_SANS_EXPORT === '1') return;
  try {
    const recu = db.prepare('SELECT taille, modification FROM miroir_taches').get();
    if (recu) {
      const st = fs.statSync(fichierExport(), { throwIfNoEntry: false });
      if (st && st.size === recu.taille && st.mtimeMs === recu.modification) return;
    } else if (!db.prepare('SELECT 1 FROM taches UNION ALL SELECT 1 FROM questions UNION ALL SELECT 1 FROM documents LIMIT 1').get()) return;
    exporterSiAuto();
  } catch (e) { avertirExport(e); }
}
function avertirExport(e) {
  erreurExport = e.code || 'EXPORT';
  console.warn('Workshop : export JSON différé (' + erreurExport + '). Nouvelle tentative à la prochaine écriture ou au démarrage.');
}
// Fait sous le verrou d'écriture : deux exports simultanés ne peuvent pas laisser une copie plus vieille que la base.
function exporter() {
  const db = ouvrir(), f = fichierExport();
  if (db.isTransaction) {
    if (!lot) exportsDifferes.add(db);
    return { fichier: f, differe: true };
  }
  return enTransaction(db, () => {
    const taches = db.prepare('SELECT ' + COLS_MD + ' FROM taches ORDER BY n').all().map(t => Object.assign({}, t));
    const documents = db.prepare('SELECT doc, chemin, projets, gabarit FROM documents ORDER BY doc').all().map(d => ({ doc: d.doc, chemin: d.chemin, projets: JSON.parse(d.projets), gabarit: d.gabarit }));
    const H = new Map();
    for (const h of db.prepare('SELECT tache, quand, qui, action, de_etat, a_etat, note, question FROM historique ORDER BY id').all()) {
      const { tache, question, ...reste } = h; (H.get(tache) || H.set(tache, []).get(tache)).push(Object.assign({}, reste, question ? { question } : {}));
    }
    const questions = db.prepare('SELECT * FROM questions ORDER BY n').all().map(vueQuestion);
    const validations = db.prepare('SELECT * FROM validations ORDER BY n').all().map(vueValidation);
    const feux_verts = db.prepare('SELECT * FROM feux_verts ORDER BY n').all().map(vueFeuVert);
    for (const t of taches) {
      if (t.reserve_pour === null) delete t.reserve_pour; // miroir historique inchangé hors réservations
      t.historique = H.get(t.id) || [];
    }
    const o = { format: 1, version_base: VERSION,
      description: "Copie lisible de taches.db (base de tâches unique de Grok Engine = la wishlist). Générée par " + require('./chemins.js').PROGRAMME_REL + "/noyau/taches.js après chaque écriture : ne pas modifier à la main.",
      documents, taches, questions, validations, feux_verts };
    const texte = JSON.stringify(o, null, 1) + '\n';
    let avant = null; try { avant = fs.readFileSync(f, 'utf8'); } catch (e) { /* pas encore d'export */ }
    if (avant !== texte) ecrireAtomique(f, texte);
    const st = fs.statSync(f);
    db.prepare('INSERT OR REPLACE INTO miroir_taches VALUES (1,?,?)').run(st.size, st.mtimeMs);
    erreurExport = null;
    return { fichier: f, taches: taches.length, questions: questions.length, change: avant !== texte };
  });
}
// Regroupe seulement les copies JSON produites dans un même appel synchrone.
// Chaque réservation a déjà son propre COMMIT avant le départ du webhook.
let exportsGroupes = false, exportDemande = false;
function grouperExports(fn) {
  if (exportsGroupes) return fn();
  exportsGroupes = true;
  try { return fn(); }
  finally {
    exportsGroupes = false;
    if (exportDemande) {
      exportDemande = false;
      // Les départs sont déjà engagés. Toujours attendre leurs accusés.
      exporterSiAuto();
    }
  }
}
function exporterSiAuto() {
  if (process.env.GROK_TACHES_SANS_EXPORT === '1' || lot) return;
  if (exportsGroupes) exportDemande = true;
  else try { exporter(); } catch (e) { avertirExport(e); }
}
function ecrireAtomique(f, texte) { // temporaire puis renommage, Windows réessaie
  const tmp = f + '.' + process.pid + '.' + Date.now() + '.tmp';
  try { fs.writeFileSync(tmp, texte, 'utf8'); }
  catch (e) { try { fs.unlinkSync(tmp); } catch {} throw e; }
  for (let k = 0; ; k++) {
    try { fs.renameSync(tmp, f); return; }
    catch (e) {
      if (k >= 8 || !/EPERM|EBUSY|EACCES/.test(e.code)) { try { fs.unlinkSync(tmp); } catch (x) { /* rien */ } throw e; }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25 * (k + 1));
    }
  }
}

// ---------- CLI ----------
const AIDE = `taches.js : base de tâches unique de Grok Engine (= la wishlist). Une ligne par tâche ; --json pour du JSON.
  ajouter "titre" --de <qui> (ou --qui <qui>) [--projet <p>] [--unique] [--role <rôle> | --palier <palier>] [--source chat] [--section "titre de section"] [--details "..."] [--priorite haute|normale|basse] [--parent <id>]
        la seule entrée des agents pour un souhait ou une tâche ; --de : qui demande (toi, ou le propriétaire pour sa demande).
        Sans --projet : parent, dossier de la production où tu es, puis projet du chargé demandeur ; sinon classement par l’assistant.
        Adresse : un rôle unique (charge:<projet>, specialiste:<x>, developpeur:<profil>) ou un palier (défaut ouvrier) ; jamais un nom de bot.
        [--experience <recipe-id>] essai isolé, conclusion dans la note de livraison (recettes.js experiences).
        [--livrable fabrication|motion] exige un modèle contrôlé ou une prise rejouable et son reçu Git.
        --unique : reprend la même demande ouverte du projet (détails, adresse, preuve et dépendances inclus).
        [--morceau perso:lisa] [--un-seul-ecrivain oui|non] [--verifie T-…]
        [--etape N] [--verifier "commande"] [--sans-code oui|non]   réservés au propriétaire et au chargé du projet
  preuve <id> [--etape N] [--verifier "commande"] [--sans-code oui|non] --qui <qui>
                                                            l'étape du projet, la commande qui prouve la tâche, « sans code » (finit sans commit) ;
                                                            sans option : lit ; valeur vide : efface ; propriétaire ou chargé du projet seulement
  recue|prendre|liberer <id> --qui <bot> ["note"]           (ses tâches seulement ; prendre = en-cours ; liberer = retour à faire)
  ajouter, assigner, debloquer, rouvrir, attend --retirer et repondre ne font qu'écrire la base : l'horloge de Genie
                                                            (genie.js, un tic par seconde) envoie la tâche au bot au tic suivant
  prendre <id> --qui <bot> [--outil dossier] [--bail minutes]   ouvre AUSSI la passe (P-…) dans la même transaction : refus « passe en cours »
                                                            si la tâche a déjà une passe vivante ou si le bot est à son maximum (parallele) ;
                                                            genie.js finir|bloquer, et liberer, valider, jeter, assigner, fusionner, la ferment
  passe [<P-…>] --qui <bot>                                 la passe vivante du bot (ou celle-là) ; code 4 s'il n'y en a pas / si elle est morte
  passes [--qui bot] [--toutes]                             passes vivantes (toutes : aussi les fermées, avec le motif)
  bail <P-…|id> --qui <bot> [--minutes N]                   renouvelle le bail d'une passe vivante (défaut ${BAIL_MIN_DEFAUT} min) : longues passes
  prise <P-…|id> --qui <bot> [--pid N | --sans-pid]         déclare (ou renouvelle) la prise en charge d'une passe webhook ; --pid : processus local qui fait le travail
  prise <P-…|id> --voir                                     lit la prise en charge sans la renouveler : un réveil porte-t-il encore cette passe ?
  reprendre <id> --qui <bot> [--outil d] [--bail m]         rouvre une passe sur SA tâche déjà en cours sans passe vivante
  parallele <bot> [<n> --qui proprietaire]                  passes vivantes permises au bot (défaut ${PARALLELE_DEFAUT}) : lire, ou régler
  Bail échu = passe morte : la tâche revient à « envoyee » au passage suivant du noyau, et la liste le signale à Genie. Les lanceurs exigent -Passe <P-…> vivante.
  assigner <id> --role <rôle> | --palier <palier> --qui <qui> ["note"]   (le chargé du projet, Proprietaire ou le Workshop ; tenue : retour à « envoyee »)
  noter <id> --qui <bot> "texte"                            sous-ligne datée sous la tâche (historique)
  prioriser <id> haute|normale|basse --qui <qui>   change la priorité d'une tâche existante (haute = urgente) ; tracé dans l'historique, aucun réveil
  corriger <id> --qui <bot> "nouveau texte" ["raison"] [--projet p]
                                                            rectifie le titre (l'ancien reste dans l'historique, avec qui, quand et la raison) ;
                                                            --projet seul ou avec un nouveau texte déplace la tâche (même forme que ajouter) ;
                                                            corriger <id> --qui <qui> --demandeur proprietaire "raison" : change le demandeur (ordre direct de Proprietaire noté par un autre) ;
                                                            le chargé du projet ou le bot qui la tient ; ne réveille personne, ne change pas l'état
  md [--doc <doc>] --essai                                  affiche le rendu Markdown (WISHLIST.md n'est plus écrit)
  md --reprendre-texte --projet <p> --qui <bot>         reprend le texte hors tâches modifié à la main (refus si une tâche diffère)
  fusionner <id> --dans <id> --qui <qui> ["note"]           doublon absorbé : état fermé « fusionnee » (le chargé du projet, Proprietaire, le Workshop)
  valider <id> --qui <qui> ["note"]   refuser <id> --qui <qui> "raison"   troisième refus : blocage et alerte à l’assistant. Pour une tâche finie : le propriétaire ou le chargé de son projet
                                                            (refusée : elle redevient à faire, la raison dans sa note, et la base la redonne)
  jeter <id> --qui proprietaire ["note"]                           rouvrir <id> --qui proprietaire "raison"   (Proprietaire ou le Workshop seulement)
  mes --qui <bot> [--projet p] [--tout]                     tâches ouvertes du bot : celles qu'il tient et celles de son rôle (défaut : 8 premières)
  liste [--projet p] [--etat e1,e2|tout] [--role r | --palier p | --par bot]   défaut : tout sauf validee, jetee, fusionnee ;
                                                            --etat accepte le français courant (« en attente », « fini », « annulé »)
  etats [entite] [--json]                                   états officiels (noyau/etats.js) : codes, noms, alias, transitions et qui
  etat "en attente" [--entite tache] [--json]               l'état officiel d'un mot ; inconnu ou ambigu : refus avec la liste
  attend <id> <id>... --qui <créateur|chargé|proprietaire> [--retirer | --passe <passe du chargé à libérer>]   dit de quoi la tâche dépend (elle ne se donne qu'une fois les autres VALIDÉES) ; ajouter ... --attend T-1,T-2
  voir <id>                                                 la tâche et son historique
  projets [--json]                                          projets connus (table projects, semence Databases/projets.json) : clé, nom, dossier, alias
  projet ajouter [<clé>] --nom-jeu "<vrai nom du jeu>" [--evenement "<concours>"] [--depot-git <chemin>] [--alias a,b] [--vision "..."] [--nom-confirme] --qui <qui>
                                                            inscrit un nouveau projet : la seule façon, la même pour tous (jamais le fichier à la main) ;
                                                            --nom-jeu requis (T-000828) : la clé, le dossier Productions/Games/<Nom-Du-Jeu> et le dépôt viennent de lui, jamais de l'événement ;
                                                            mot de concours (jam, hackathon, contest, concours, program, programme, event) refusé, sauf --nom-confirme --qui proprietaire ;
                                                            écrit <dossier>/game.manifest.json (node Tools/Workshop/Core/nom-jeu.js verifier|appliquer <clé>)
                                                            chemins relatifs à Grok_Engine ; écrit Databases/projets.json (à commiter) et la base
  projet voir <clé> [--json]                                le projet : nom, dossier, dépôt, chargé, vision
  projet vision <clé> "le but ; ce qui doit être vrai à la fin" --qui <qui>   écrit la vision (le propriétaire ou le chargé du projet)
  projet depot <clé> <chemin> --qui <qui>                   donne au projet son dépôt git (relatif à Grok_Engine, « . » = la racine) ; le propriétaire ou le chargé
  export                                                    réécrit taches-export.json (fait aussi après chaque écriture)
  questions [--ouvertes]                                    les questions (Genie et bots)
  debloquer <id> --qui <qui> ["note"]                       une tâche bloquée repart (retour à faire) ; fait tout seul quand Proprietaire répond à la question d'un bot
  repondre Q-xxxx <choix> --qui proprietaire                       Genie : applique le choix (fusionner:X, noter:X, separer, projet:p, role:r, palier:p, jeter)
                                                            question d'un bot : choix:N ou une réponse libre ("texte")
  question "texte" --de <bot> [--tache <id>] [--contexte "..."] [--option "A|B"]   un bot pose une question à Proprietaire
                                                            (sans --tache : sa seule tâche en cours, s'il en a une seule)
  reponses --qui <bot> [--toutes] [--garder]                les réponses de Proprietaire à ses questions (nouvelles, puis marquées lues)
  compte-rendu --qui <bot> <code> ["raison"]                fin de réveil : pris <id>, rien, bloque <id>, erreur ; mémorisé dans la base
  reparer-textes [--appliquer]                              textes coupés par l'ancien code : import (300) restauré dans details, bot.js (200) marqué
Rien n'est coupé au stockage : un titre long garde une version courte (~${TITRE_COURT} car., coupée sur un mot, « … ») et le texte complet en tête de details.
Codes : 0 ok, 2 usage, 4 introuvable ou transition refusée.`;

function lireArgs(argv) {
  const pos = [], o = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--unique' || a === '--en-cours' || a === '--json' || a === '--essai' || a === '--reprendre-texte' || a === '--appliquer' || a === '--ouvertes' || a === '--toutes' || a === '--tout' || a === '--garder' || a === '--voir' || a === '--sans-pid' || a === '--retirer' || a === '--nom-confirme' || a === '--sans-commit' || a === '--pas-a-moi' || a === '--aide' || a === '-h' || a === '--help') { o[a.replace(/^-+/, '')] = true; continue; }
    if (a.startsWith('--')) {
      const k = a.slice(2), v = argv[i + 1];
      if (v === undefined || v.startsWith('--')) throw usage('--' + k + ' attend une valeur');
      o[k] = v; i++; continue;
    }
    pos.push(a);
  }
  return { pos, o };
}
const ligne = t => t.id + ' ' + t.projet + ' ' + t.etat + ' @' + texteAdresse(t) + (t.pris_par ? ' (' + t.pris_par + ')' : '') + (t.priorite !== 2 ? ' !' + NOM_PRIO[t.priorite] : '') + ' : ' + t.titre + (t.note ? ' — ' + t.note : '');

// Affichage de mes (Proprietaire, 28 nov. 2026) : par défaut, seulement les MES_MAX premières tâches, en ligne courte
// (id, état, titre court), plus le total par état. En cours et urgentes d'abord, puis à prendre, puis bloquées.
// L'ancien affichage complet : mes --tout (toutes les lignes, format d'avant). --json reste la liste complète.
const MES_MAX = 8, MES_TITRE = 80, REPONSES_MAX = 5;
const RANG_MES = { [TA.EN_COURS]: 0, [TA.RECUE]: 2, [TA.ENVOYEE]: 2, [TA.BLOQUEE]: 3 };
function rangMes(t) { return (t.etat !== 'bloquee' && ET.PRIORITE.urgente(t.priorite) && t.etat !== 'en-cours') ? 1 : (RANG_MES[t.etat] == null ? 2 : RANG_MES[t.etat]); }
function ordonnerMes(L) { return L.slice().sort((a, b) => rangMes(a) - rangMes(b) || a.priorite - b.priorite); }
function ligneCourte(t) { return (ET.PRIORITE.urgente(t.priorite) ? '⚡ URGENT ' : '') + t.id + ' ' + t.etat + ' : ' + titreCourt(t.titre, MES_TITRE); }
const NOM_ETAT_MES = { 'en-cours': ['en cours', 'en cours'], recue: ['reçue', 'reçues'], envoyee: ['à prendre', 'à prendre'], bloquee: ['bloquée', 'bloquées'] };
function phraseTotaux(L) {
  const n = L.length, c = {};
  for (const t of L) c[t.etat] = (c[t.etat] || 0) + 1;
  const parts = [TA.EN_COURS, TA.RECUE, TA.ENVOYEE, TA.BLOQUEE].filter(e => c[e]).map(e => c[e] + ' ' + NOM_ETAT_MES[e][c[e] > 1 ? 1 : 0]);
  return n + ' tâche' + (n > 1 ? 's' : '') + (parts.length ? ' : ' + parts.join(', ') : '') + '.';
}
function ligneReponse(q, court) { const rep = String(q.reponse || '').replace(/\s+/g, ' '); return '  ' + q.id + (q.tache ? ' [' + q.tache + ']' : '') + ' « ' + titreCourt(q.texte, court ? 60 : 100) + ' » -> ' + (court ? titreCourt(rep, 80) : rep); }

// Bandeau PASSE EN COURS en tête de chaque commande d'un bot (--json : sur stderr). Base d'essai (GROK_TACHES_DB) : rien.
function bandeauPasse(o) {
  if (process.env.GROK_TACHES_DB) return;
  const p = lignePasse(o.qui || o.de);
  if (p) (o.json ? process.stderr : process.stdout).write(p + '\n');
}
const lignePasseVue = p => p.id + ' ' + p.bot + ' ' + p.tache + (p.outil ? ' [' + p.outil + ']' : '') + ' depuis ' + p.debut + (p.vivante ? ' · vivante, bail jusqu\'à ' + p.bail : ' · morte' + (p.fin ? ' (' + (p.motif || 'fermée') + ' ' + p.fin + ')' : ' (bail échu ' + p.bail + ')'));
function cli(argv) {
  if (argv[0] === 'etats' || argv[0] === 'etat') return ET.cli(argv); // états officiels (etats.js) : aucune base ouverte
  const { pos, o } = lireArgs(argv);
  const cmd = pos.shift();
  const sortie = v => console.log(o.json ? JSON.stringify(v) : (Array.isArray(v) ? (v.length ? v.map(ligne).join('\n') : '(aucune)') : ligne(v)));
  if (!cmd || o.aide || o.h || o.help) { console.log(AIDE); return cmd || o.aide || o.h || o.help ? 0 : 2; }
  const CONNUS = { attend: ['qui', 'retirer'], corriger: ['qui', 'projet', 'demandeur'], noter: ['qui'], prioriser: ['qui'], md: ['doc', 'essai', 'reprendre-texte', 'projet', 'qui'], fusionner: ['dans', 'qui'], ajouter: ['unique', 'en-cours', 'experience', 'effort', 'livrable', 'projet', 'de', 'qui', 'role', 'palier', 'source', 'details', 'priorite', 'parent', 'section', 'attend', 'morceau', 'un-seul-ecrivain', 'verifie', 'etape', 'verifier', 'sans-code'], preuve: ['qui', 'etape', 'verifier', 'sans-code'], mes: ['qui', 'projet', 'tout'], liste: ['projet', 'etat', 'role', 'palier', 'par'], voir: [], export: [], projets: [], projet: ['nom', 'nom-jeu', 'evenement', 'nom-confirme', 'dossier', 'depot-git', 'alias', 'vision', 'qui'], assigner: ['role', 'palier', 'qui'], 'reparer-textes': ['appliquer'], questions: ['ouvertes'], repondre: ['qui'], question: ['de', 'qui', 'contexte', 'tache', 'option'], reponses: ['qui', 'toutes', 'garder'], 'compte-rendu': ['qui'], passe: ['qui'], passes: ['qui', 'toutes'], bail: ['qui', 'minutes'], prise: ['qui', 'pid', 'sans-pid', 'voir'], reprendre: ['qui', 'outil', 'bail'], parallele: ['qui'] };
  for (const a of Object.keys(ACTIONS)) if (a !== 'finir' && a !== 'bloquer') CONNUS[a] = a === 'prendre' ? ['qui', 'outil', 'bail', 'en-cours'] : ['qui']; // finir, bloquer : genie.js
  if (!CONNUS[cmd]) { console.error('commande inconnue : ' + (cmd || '(aucune)')); console.log(AIDE); return 2; } // commande inconnue : la liste des commandes
  for (const k of Object.keys(o)) if (k !== 'json' && !CONNUS[cmd].includes(k)) throw usage('option inconnue pour ' + cmd + ' : --' + k);
  if (cmd !== 'export' && cmd !== 'md') bandeauPasse(o);
  noterContact(o.qui || o.de, 'taches ' + cmd); // signe de vie du bot (statut-bots.js) ; Proprietaire et le Workshop ignorés
  if (cmd === 'ajouter') {
    if (o.de !== undefined && o.qui !== undefined && nom(o.de) !== nom(o.qui)) throw usage('--de ' + o.de + ' et --qui ' + o.qui + ' diffèrent : --qui est un autre nom de --de (le demandeur), donne-en un seul');
    const deps = o.attend ? verifierDeps(o.attend) : []; // de quoi elle dépend : vérifié AVANT de créer
    const besoins = require('./genie.js').lireBesoins(o); // besoins (--morceau, --verifie…) : validés par Genie, stockés ici
    const t = ajouter({ experience:o.experience, effort:o.effort, livrable: o.livrable, projet: o.projet || (o.parent ? undefined : require('./projets.js').productionDuDossier(ouvrir(), process.cwd()) || undefined), titre: pos.join(' '), details: o.details, demandeur: o.de !== undefined ? o.de : o.qui, role: o.role, palier: o.palier, priorite: o.priorite, source: o.source || 'chat', parent: o.parent, section: o.section, besoins, preuve: lirePreuve(o), unique: o.unique, enCours: !!o['en-cours'], deps });
    if (t.resultat === 'question' && !o.json) console.log(phraseSouhait(t)); else sortie(t);
    if (!o.json && t.id && t.demandeur && !PROPRIETAIRE.includes(botCle(t.demandeur))) {
      const d = botCle(t.demandeur);
      const cmd = (f, reste) => 'node "' + path.join(ENGINE, 'Tools', 'Workshop', 'Core', f).replaceAll(String.fromCharCode(92), '/') + '" ' + reste;
      const p = ouvrir().prepare("SELECT id FROM passes WHERE tache = ? AND bot = ? AND outil = 'externe' AND fin IS NULL").get(t.id, d);
      if (p) console.log('Tu tiens cette tâche ; elle ne sera pas envoyée aux ouvriers. En terminant : ' + cmd('genie.js', 'finir ' + t.id + ' "<preuve>" --qui ' + d + ' --passe ' + p.id) + ' (ajoute --sans-changement si aucun fichier ne change).');
      else if ([TA.ENVOYEE, TA.RECUE].includes(t.etat)) console.log('Tâche dans la file des ouvriers : ne fais rien de plus si elle est pour eux. Si tu fais ce travail toi-même : ' + cmd('taches.js', 'prendre ' + t.id + ' --qui ' + d + ' --en-cours') + ', puis ' + cmd('genie.js', 'finir ' + t.id + ' "<preuve>" --qui ' + d) + '.');
    }
  } else if (cmd === 'preuve') {
    if (!pos[0]) throw usage('preuve <id> [--etape N] [--verifier "commande"] [--sans-code oui|non] --qui <qui>');
    const p = lirePreuve(o);
    const r = p ? definirPreuve(pos[0], p, { qui: o.qui }) : { tache: voir(pos[0]).tache, preuve: preuveDe(pos[0]) };
    console.log(o.json ? JSON.stringify(r) : r.tache.id + ' : ' + textePreuve(r.preuve));
  } else if (ACTIONS[cmd]) {
    if (!pos[0]) throw usage(cmd + ' <id> --qui <bot> ["note"]');
    const tache = cmd === 'prendre' && o['en-cours'] ? prendreExterne(pos[0], o.qui) : changer(pos[0], cmd, o.qui, pos.slice(1).join(' '), { outil: o.outil, bail: o.bail, sansCommit: !!o['sans-commit'], pasAMoi: !!o['pas-a-moi'], goProprietaire: o['go-proprietaire'] });
    sortie(tache);
    if (tache.passe) (o.json ? process.stderr : process.stdout).write('PASSE ' + tache.passe.id + ' ouverte (bail jusqu\'à ' + tache.passe.bail + ') : lance avec -Passe ' + tache.passe.id + ' ; finir ou liberer la ferme.\n');  } else if (cmd === 'noter') {
    if (!pos[0]) throw usage('noter <id> --qui <bot> "texte"');
    sortie(noter(pos[0], o.qui, pos.slice(1).join(' ')));
  } else if (cmd === 'prioriser') {
    if (!pos[0] || !pos[1]) throw usage('prioriser <id> haute|normale|basse --qui <qui>');
    sortie(prioriserTache(pos[0], pos[1], o.qui));
  } else if (cmd === 'corriger') {
    if (!pos[0]) throw usage('corriger <id> --qui <bot> "nouveau texte" ["raison"]');
    if (o.demandeur !== undefined) sortie(corrigerDemandeur(pos[0], o.qui, o.demandeur, pos.slice(1).join(' ')));
    else sortie(corriger(pos[0], o.qui, pos[1], pos.slice(2).join(' '), o.projet));
  } else if (cmd === 'fusionner') {
    if (!pos[0]) throw usage('fusionner <id> --dans <id> --qui <qui> ["note"]');
    sortie(fusionner(pos[0], o.dans, o.qui, pos.slice(1).join(' ')));
  } else if (cmd === 'md' && o['reprendre-texte']) {
    let doc = o.doc;
    if (!doc) { if (!o.projet) throw usage('md --reprendre-texte --projet <p> --qui <qui>'); const D = documentDe(ouvrir(), nom(o.projet)); if (!D) throw introuvable('aucun document pour le projet ' + o.projet); doc = D.doc; }
    const r = reprendreTexte(doc, o.qui);
    console.log(o.json ? JSON.stringify(r) : doc + ' : ' + (r.change ? 'texte hors tâches repris' : 'rien à reprendre (identique)'));
  } else if (cmd === 'md') {
    if (!o.essai && !process.env.GROK_RACINE) throw refus('WISHLIST.md est retiré : la seule liste est taches.db (plus de copie générée). --essai affiche encore le rendu.');
    const docs = o.doc ? [o.doc] : ouvrir().prepare('SELECT doc FROM documents ORDER BY doc').all().map(d => d.doc);
    if (!docs.length) console.log('(aucun document : rien à générer)');
    for (const d of docs) {
      const r = generer(d, { essai: !!o.essai });
      if (o.essai) process.stdout.write(r.texte); else console.log(o.json ? JSON.stringify(r) : d + ' : ' + r.taches + ' tâche(s) -> ' + r.fichier + (r.change ? '' : ' (inchangé)'));
    }
  } else if (cmd === 'assigner') {
    if (!pos[0]) throw usage('assigner <id> --role <rôle> | --palier <palier> --qui <qui> ["note"]');
    const t = assigner(pos[0], { role: o.role, palier: o.palier }, o.qui, pos.slice(1).join(' '));
    sortie(t);
  } else if (cmd === 'attend') {
    if (!pos[0] || pos.length < 2) throw usage('attend <id> <id-dont-elle-depend>... --qui <qui> [--retirer]');
    const r = declarer(pos[0], pos.slice(1), o.qui, { retirer: !!o.retirer, passe:o.passe });
    console.log(o.json ? JSON.stringify(r) : r.tache.id + ' attend : ' + (r.attend.length ? r.attend.map(a => a.id + ' [' + a.etat + (a.ok ? ', fait' : '') + ']').join(', ') : '(rien)'));  } else if (cmd === 'mes') {
    const M = mes(o.qui, { projet: o.projet }); // en cours et urgentes d'abord, puis à prendre
    if (o.json) console.log(JSON.stringify(M.map(t => ET.PRIORITE.urgente(t.priorite) ? Object.assign({}, t, { urgent: true }) : t)));
    else if (!M.length) console.log('(aucune)');
    else if (o.tout) console.log(M.map(t => (ET.PRIORITE.urgente(t.priorite) ? '⚡ URGENT ' : '') + ligne(t)).join('\n'));
    else {
      const vues = M.slice(0, MES_MAX);
      console.log(vues.map(ligneCourte).join('\n'));
      console.log(phraseTotaux(M) + (M.length > MES_MAX ? ' Les ' + MES_MAX + ' premières (en cours et urgentes d\'abord). Le reste : taches.js mes --qui ' + nom(o.qui) + ' --tout.' : '') + ' Le détail d\'une tâche : taches.js voir <id>.');
    }
    if (!o.json) { // rappel : les réponses de Proprietaire pas encore lues (sans les marquer lues)
      const R = reponses(o.qui, { garder: true });
      const Vb = validations({ ouvertes: true, bot: o.qui });
      if (Vb.length) { console.log('À valider par Proprietaire (' + Vb.length + ', il décide dans l\'outil) :'); for (const d of Vb) console.log('  ' + d.id + (d.tache ? ' [' + d.tache + ']' : '') + ' « ' + d.texte + ' » ' + d.outil + ' · ' + d.cible); }
      const ouvertes = new Set(mes(o.qui).map(t => t.id)), F = feuxVerts({ bot: o.qui }).filter(f => f.tache && ouvertes.has(f.tache));
      if (F.length) { console.log('Feux verts de Proprietaire sur tes tâches ouvertes (' + F.length + ') :'); for (const f of F) console.log('  ' + f.id + ' [' + f.tache + '] ' + f.texte + ' (' + f.par + ', ' + f.quand + ')'); }
      if (R.length) {
        const recentes = R.slice().sort((a, b) => String(b.repondue || b.quand || '').localeCompare(String(a.repondue || a.quand || '')) || String(b.id).localeCompare(String(a.id)));
        const n = o.tout ? recentes.length : Math.min(REPONSES_MAX, recentes.length);
        const vues = recentes.slice(0, n);
        console.log('Réponses de Proprietaire à lire (' + R.length + ')' + (R.length > n ? ', les ' + n + ' plus récentes' : '') + ' : taches.js reponses --qui ' + nom(o.qui));
        for (const q of vues) console.log(ligneReponse(q, !o.tout));
        if (R.length > n) console.log('  Les autres : taches.js reponses --qui ' + nom(o.qui) + '  ·  taches.js mes --qui ' + nom(o.qui) + ' --tout');
      }
    }
  } else if (cmd === 'liste') { // lecture : --etat accepte aussi le français courant (« en attente », « fini ») ; inconnu ou ambigu = refus avec la liste
    if (o.etat && o.etat !== 'tout') o.etat = String(o.etat).split(',').map(e => e.trim()).filter(Boolean).map(e => TA.connu(e) ? e : ET.resoudre(TA, e).etat).join(',');
    sortie(liste(o));
  } else if (cmd === 'voir') {
    if (!pos[0]) throw usage('voir <id>');
    if (o.qui) commencerRevue(pos[0],o.qui);
    const v = voir(pos[0]);
    if (o.json) console.log(JSON.stringify(v));
    else {
      const t = v.tache;
      console.log(ligne(t));
      if (v.revue) console.log('  revue · '+v.revue.destinataire+' · '+v.revue.etat+' · '+new Date(v.revue.echeance).toISOString());
      console.log('  de ' + t.demandeur + ' via ' + t.source + ', cree ' + t.cree + (t.parent ? ', parent ' + t.parent : '') + (t.fin ? ', fin ' + t.fin : ''));
      if (t.details) console.log('  ' + t.details);
      { const A = attenteDe(ouvrir(), t.id); if (A.length) console.log('  attend : ' + A.map(a => a.id + ' [' + a.etat + (a.ok ? ', fait' : '') + ']').join(', ')); }
      if (t.doc) console.log('  wishlist ' + t.doc + ' · ' + t.section + (t.sous ? ' · ' + t.sous.split('\n').length + ' sous-ligne(s)' : ''));
      for (const h of v.historique) console.log('  ' + h.quand + ' ' + h.qui + ' ' + h.action + ' ' + (h.de_etat || '-') + ' -> ' + (h.a_etat || '-') + (h.note ? ' : ' + h.note : ''));
    }
  } else if (cmd === 'questions') {
    const L = questions({ ouvertes: !!o.ouvertes });
    if (o.json) console.log(JSON.stringify(L));
    else console.log(L.length ? L.map(q => q.id + ' ' + q.etat + ' ' + q.type + ' : ' + q.texte + ' — « ' + (q.souhait.idee || '') + ' »' + (q.etat === 'ouverte' ? ' (choix : ' + q.choix.map(c => c.cle).join(' | ') + ')' : ' -> ' + q.reponse + ' (' + q.qui + ')')).join('\n') : '(aucune)');
  } else if (cmd === 'repondre') {
    if (!pos[0] || !pos[1]) throw usage('repondre Q-xxxx <choix> --qui proprietaire');
    const r = repondre(pos[0], pos[1], o.qui);
    console.log(o.json ? JSON.stringify(r) : r.repondue + ' : ' + r.reponse + ' -> ' + phraseSouhait(r));  } else if (cmd === 'question') {
    const q = questionBot({ de: o.de !== undefined ? o.de : o.qui, question: pos.join(' '), contexte: o.contexte, tache: o.tache, options: o.option ? String(o.option).split('|') : [] });
    console.log(o.json ? JSON.stringify(q) : q.id + (q.tache ? ' (tâche ' + q.tache + ')' : ''));
  } else if (cmd === 'reponses') {
    const L = reponses(o.qui, { toutes: !!o.toutes, garder: !!o.garder });
    if (o.json) console.log(JSON.stringify(L));
    else console.log(L.length ? L.map(q => q.id + (q.tache ? ' [' + q.tache + ']' : '') + ' « ' + q.texte + ' » -> ' + q.reponse + ' (' + q.qui + ', ' + q.repondue + ')').join('\n') : '(aucune réponse ' + (o.toutes ? '' : 'nouvelle ') + 'de Proprietaire)');
  } else if (cmd === 'reparer-textes') {
    const r = reparerTextes({ appliquer: !!o.appliquer });
    if (o.json) console.log(JSON.stringify(r));
    else {
      console.log((r.essai ? 'ESSAI (rien écrit ; --appliquer pour écrire)' : 'Appliqué') + ' · WISHLIST.md identique : ' + (r.wishlist_identique ? 'oui' : 'NON'));
      console.log('Import coupé à 300 : ' + r.import_300 + ' · restaurées ' + r.restaurees.length + ' · déjà restaurées ' + r.deja_restaurees.length + ' · vraiment 300 ' + r.completes.length + ' · source introuvable ' + r.introuvables.length + (r.introuvables.length ? ' (' + r.introuvables.join(', ') + ')' : ''));
      console.log('Commandes de bot.js coupées à 200 (fin perdue) : ' + r.commande_200 + ' · marquées ' + r.marquees.length + ' · déjà marquées ' + r.deja_marquees.length);
      for (const x of r.marquees.concat(r.deja_marquees)) console.log('  ' + x.id + ' @' + x.bot + ' ' + x.etat + ' : « …' + x.fin + ' »');
    }
  } else if (cmd === 'compte-rendu') {
    const code = pos[0], besoinId = (code === 'pris' || code === 'bloque');
    if (!code) throw usage('compte-rendu --qui <bot> <code> ["raison"]  (codes : ' + CODES_COMPTE_RENDU.join(', ') + ' ; pris et bloque demandent un id)');
    const idTache = besoinId ? pos[1] : '';
    const raison = (besoinId ? pos.slice(2) : pos.slice(1)).join(' ');
    const r = compteRendu(o.qui, code, raison, idTache);
    console.log(o.json ? JSON.stringify(r) : r.bot + ' ' + r.code + (r.tache ? ' ' + r.tache : '') + (r.raison ? ' — ' + r.raison : '') + ' (' + r.quand + ')');
  } else if (cmd === 'passe') {
    let p;
    if (pos[0]) p = passe(pos[0]);
    else { if (!o.qui) throw usage('passe [<P-…>] --qui <bot>'); p = passes({ bot: o.qui })[0] || null; }
    if (o.json) console.log(JSON.stringify(p));
    else console.log(p ? lignePasseVue(p) : 'aucune passe vivante pour ' + botCle(o.qui));
    if (!p || !p.vivante) return 4;
  } else if (cmd === 'passes') {
    const L = passes({ bot: o.qui, toutes: !!o.toutes });
    console.log(o.json ? JSON.stringify(L) : L.length ? L.map(lignePasseVue).join('\n') : '(aucune passe' + (o.toutes ? '' : ' vivante') + ')');
  } else if (cmd === 'bail') {
    if (!pos[0]) throw usage('bail <P-…|id> --qui <bot> [--minutes N]');
    const p = renouvelerBail(pos[0], o.qui, o.minutes);
    console.log(o.json ? JSON.stringify(p) : 'bail renouvelé : ' + lignePasseVue(p));
  } else if (cmd === 'prise') {
    if (!pos[0]) throw usage('prise <P-…|id> --qui <bot> [--pid N | --sans-pid] | --voir');
    const e = o.voir ? voirPrise(pos[0]) : declarerPrise(pos[0], o.qui, { pid: o.pid, sansPid: !!o['sans-pid'] });
    console.log(o.json ? JSON.stringify(e) : (o.voir ? '' : (e.premiere ? 'prise en charge déclarée : ' : 'prise en charge renouvelée : ')) + lignePrise(e));
  } else if (cmd === 'reprendre') {
    if (!pos[0]) throw usage('reprendre <id> --qui <bot>');
    const t = reprendre(pos[0], o.qui, { outil: o.outil, bail: o.bail });
    sortie(t);
    (o.json ? process.stderr : process.stdout).write('PASSE ' + t.passe.id + ' ouverte (bail jusqu\'à ' + t.passe.bail + ') : lance avec -Passe ' + t.passe.id + '\n');
  } else if (cmd === 'parallele') {
    const r = parallele(pos[0], pos[1], o.qui);
    console.log(o.json ? JSON.stringify(r) : r.bot + ' : ' + r.n + ' passe(s) en parallèle' + (r.defaut ? ' (défaut)' : ''));
  } else if (cmd === 'projet') {
    const P = require('./projets.js'), sous = pos.shift();
    const montrer = p => {
      const db = ouvrir(), b = R.titulaire(db,p.cle);
      const route = {charge:b?.nom || null, joignable:R.joignable(b), revue:chargeDe(db,p.cle)};
      console.log(o.json ? JSON.stringify({...p,...route}) : p.cle + ' : ' + p.nom + ' (' + (p.dossier || 'sans dossier') + (p.depot_git ? ', dépôt ' + p.depot_git : '') + ')'
        + ' · chargé : ' + (route.charge || 'aucun') + (route.joignable ? '' : ' · distribution suspendue · secours : '+(route.revue || 'aucun')) + '\nVision : ' + (p.vision || '(pas encore écrite)'));
    };
    if (sous === 'ajouter') montrer(P.ajouter({ cle: pos[0], nom: o.nom, nom_jeu: o['nom-jeu'], evenement: o.evenement, nom_confirme: !!o['nom-confirme'], dossier: o.dossier, depot_git: o['depot-git'], alias: o.alias, vision: o.vision, qui: o.qui }));
    else if (sous === 'vision' && pos.length > 1) montrer(P.definirVision(pos[0], pos.slice(1).join(' '), o.qui));
    else if (sous === 'depot' && pos.length === 2) montrer(P.definirDepot(pos[0], pos[1], o.qui, { nom_confirme: !!o['nom-confirme'] }));
    else if ((sous === 'voir' || sous === 'vision') && pos[0]) { const p = P.lire(ouvrir(), pos[0]); if (!p) throw introuvable('projet inconnu : ' + pos[0] + ' (taches.js projets)'); montrer(p); }
    else throw usage('projet ajouter <clé> --nom "..." --dossier <chemin> --qui <qui> | projet voir <clé> | projet vision <clé> "texte" --qui <qui> | projet depot <clé> <chemin> --qui <qui>');
  } else if (cmd === 'projets') {
    const L = require('./projets.js').tous(ouvrir()), n = new Map(projets().map(p => [p.projet, p.n]));
    console.log(o.json ? JSON.stringify(L) : L.map(p => p.cle + ' : ' + p.nom + ' (' + (p.dossier || 'sans dossier') + ', ' + (n.get(p.cle) || 0) + ' tâche(s))' + (p.alias.length ? ' ; alias ' + p.alias.join(', ') : '')).join('\n'));
  } else if (cmd === 'export') {
    const r = exporter();
    console.log(o.json ? JSON.stringify(r) : r.taches + ' tâche(s) -> ' + r.fichier + (r.change ? '' : ' (inchangé)'));
  }
  return 0;
}

// Clore une question du Classeur (type bot, ancien « classeur:… ») sans appliquer un des trois choix :
// la réponse (raison) est notée, la question ne remonte plus au mur ; aucune tâche n'est avancée.
function cloreQuestionClasseur(id, c) {
  c = c || {};
  const qui = nom(c.qui);
  if (!qui) throw usage('--qui requis');
  const note = String(c.note || c.raison || '').replace(/\r\n/g, '\n').trim();
  if (!note) throw usage('cloreQuestionClasseur : une raison est requise');
  if (note.length > 4000) throw usage('raison trop longue (' + note.length + ' caractères, max 4000)');
  return enLot(() => {
    const db = ouvrir(), cle = String(id || '').trim();
    const row = db.prepare('SELECT * FROM questions WHERE id = ? OR ancien = ?').get(cle.toUpperCase(), cle);
    if (!row) throw introuvable('question introuvable : ' + (id || '(sans id)'));
    const q = vueQuestion(row);
    if (q.type !== 'bot' || !String(q.ancien || '').startsWith('classeur:')) {
      throw refus(q.id + ' n\'est pas une question du Classeur : rien n\'est fermé');
    }
    if (q.etat === ET.QUESTION.REPONDUE) {
      if (String(q.reponse || '') === note && q.qui === qui) return { resultat: 'deja', id: q.id, etat: q.etat, qui };
      throw refus(q.id + ' est déjà répondue (' + q.reponse + ', ' + q.qui + ') : rien n\'est écrasé');
    }
    ET.transition(ET.QUESTION, q.etat, ET.QUESTION.REPONDUE, qui, { action: 'clore-classeur' });
    const quand = maintenant();
    db.prepare("UPDATE questions SET etat = 'repondue', reponse = ?, qui = ?, repondue = ?, resultat = ? WHERE id = ?")
      .run(note, qui, quand, JSON.stringify({ resultat: 'sans-objet', classeur: true }), q.id);
    db.prepare('INSERT INTO historique_questions (question, quand, qui, action, note) VALUES (?,?,?,?,?)')
      .run(q.id, quand, qui, 'clore-classeur', note);
    return { resultat: 'repondue', id: q.id, reponse: note, qui };
  });
}
module.exports = { peutRecevoir, etatExport, prendreExterne, grouperExports, ASSEMBLAGE, fermerQuestionsTacheFermee, chargesDeProjet, aAnnoncer, reserverRevue, commencerRevue, noterAnnonce, JUGER, etapesOuvertes, etapesFermees, noterEtapes, lirePreuve, preuveDe, definirPreuve, corrigerDemandeur, prioriserTache, PALIERS, passes, passe, passesVivantes, renouvelerBail, declarerPrise, voirPrise, processusDeclare, PRISE_SILENCE_MIN, noterReservation, noterReception, phasePasse, phasesVivantes, MOTIF_PRISE_MANQUANTE, PRISE_MANQUANTE_MIN, editeurActif, reprendre, parallele, ramasser, interrompre, MOTIF_COUPURE, MAX_COUPURES, lignePasse, BAIL_MIN_DEFAUT, PARALLELE_DEFAUT, noterContact, contacts,lierCible, retirerCible, ciblesOuvertes, enLot, validations, demanderValidation, fermerValidation, feuVert, feuxVerts, decisionUnique, questionBot, reponses, souhait, questions, repondre, cloreQuestionClasseur, phraseSouhait, reparerTextes, formeTitre, titreCourt, TITRE_COURT, trier, gestesTri, tachesBots, tableau, projets, GESTES_TRI, VERSION, ETATS, OUVERTS, VIVANTS, SOURCES, ACTIONS, PROPRIETAIRE, assigner, noter, corriger, fusionner, reprendreTexte, importer, generer, RACINE, _schemaV1: schemaV1, fichierBase, fichierExport, ouvrir, fermer, ajouter, changer, mes, liste, voir, exporter, cli, compteRendu, bulleCompteRendu, bullesScene, CODES_COMPTE_RENDU, SATISFAITES, DEPENDANCES_SATISFAITES, assurerAttentes, attenteDe, enAttente, idsEnAttente, liberees, verifierDeps, declarer, besoinsDe: id => besoinsDe(ouvrir(), id), definirBesoins, CHAMPS_BESOINS, _interne: { superviser, assistant, chargeDe, ecrireBesoinsSql, prisPar, botInscrit, adresseDuNom, texteAdresse, ouvrir, ouverte, enTransaction, trouver, voir, refus, usage, introuvable, hist, maintenant, botCle, nom, paralleleDe, PROPRIETAIRE, PROGRAMMES } };

if (require.main === module) {
  let code = 0;
  try { code = cli(process.argv.slice(2)); }
  catch (e) { console.error('taches : ' + e.message); code = e.code_sortie || 1; }
  fermer();
  process.exitCode = code;
}
