// Projets (T-000759) : un projet = un dossier + un filtre. Table projects de taches.db, semée à chaque ouverture depuis un fichier
// HORS du Workshop (clé « projets » de la config, chemins.js ; sinon <racine>/Database/projets.json ; GROK_PROJETS le remplace, essais seulement). Le code générique ne connaît
// aucun projet par son nom : il lit cette table (nom, dossier, dépôt git, port, fichier des jalons).
//   assurer(db, enTransaction) : crée la table, applique la semence, migre les alias vers la clé canonique (taches, documents),
//                                puis pose les déclencheurs qui refusent une tâche dont le projet n'est pas dans projects.
//                                Sans changer user_version (comme passes, contacts) ; idempotent, aucune ligne perdue.
//   resoudre(db, v)           -> clé canonique (clé ou alias connu), sinon null
//   lire(db, cle)             -> { cle, nom, dossier, depot_git, ..., chemin, depot, fichier_jalons } (chemins absolus) ou null
//   tous(db), duChemin(db, chemin relatif à Grok_Engine) -> le projet dont le dossier contient ce chemin (le plus précis)
//   Sans db : la base des tâches (taches.js ouvrir()).
'use strict';
const fs = require('fs');
const path = require('path');

const { ENGINE, CONFIG } = require('./chemins.js');
const SEED_DEFAUT = path.resolve(ENGINE, CONFIG.projets || path.join('Database', 'projets.json'));
const CLE = /^[a-z0-9][a-z0-9-]*$/;
const CHAMPS = ['cle', 'nom', 'dossier', 'depot_git', 'charge', 'commande_tests', 'commande_lancer', 'public', 'alias', 'port', 'jalons', 'vision'];

// Installation sans fichier de projets : un seul projet, la racine du dépôt. Un fichier donné explicitement (GROK_PROJETS) qui manque reste une erreur.
const PROJET_UNIQUE = { format: 1, projets: [{ cle: 'grok-engine', nom: 'Grok Engine', dossier: '.' }] };
function fichierSeed() { return path.resolve(process.env.GROK_PROJETS || SEED_DEFAUT); }
const texte = v => v === undefined || v === null || String(v).trim() === '' ? null : String(v).trim();

// Semence -> lignes de la table (valeurs SQL). Une semence illisible est une erreur claire : la base ne s'ouvre pas en silence sans projets.
function lireSeed(f) {
  f = f || fichierSeed();
  let o;
  try { o = JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')); }
  catch (e) {
    if (e.code === 'ENOENT' && !process.env.GROK_PROJETS) o = PROJET_UNIQUE;
    else throw Object.assign(new Error('projets : semence illisible (' + f + ') : ' + e.message), { code_sortie: 1, statut: 500 });
  }
  const L = Array.isArray(o && o.projets) ? o.projets : [];
  const vus = new Map();
  return L.map(p => {
    const cle = String(p && p.cle || '').trim().toLowerCase();
    if (!CLE.test(cle)) throw Object.assign(new Error('projets : clé invalide dans ' + f + ' : « ' + cle + ' »'), { code_sortie: 1, statut: 500 });
    const alias = [...new Set((Array.isArray(p.alias) ? p.alias : []).map(a => String(a).trim().toLowerCase()).filter(a => CLE.test(a) && a !== cle))];
    for (const k of [cle, ...alias]) {
      if (vus.has(k)) throw Object.assign(new Error('projets : « ' + k + ' » vient deux fois dans ' + f), { code_sortie: 1, statut: 500 });
      vus.set(k, cle);
    }
    return { cle, nom: texte(p.nom) || cle, dossier: texte(p.dossier), depot_git: texte(p.depot_git), charge: texte(p.charge),
      commande_tests: texte(p.commande_tests), commande_lancer: texte(p.commande_lancer), public: p.public ? 1 : 0,
      alias: JSON.stringify(alias), port: Number.isInteger(p.port) ? p.port : null, jalons: texte(p.jalons), vision: texte(p.vision) };
  });
}

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS projects (
    cle             TEXT PRIMARY KEY,
    nom             TEXT NOT NULL,
    dossier         TEXT,
    depot_git       TEXT,
    charge          TEXT,
    commande_tests  TEXT,
    commande_lancer TEXT,
    public          INTEGER NOT NULL DEFAULT 0,
    alias           TEXT NOT NULL DEFAULT '[]',
    port            INTEGER,
    jalons          TEXT,
    vision          TEXT
  );`;
const DECLENCHEURS = `
  CREATE TRIGGER IF NOT EXISTS taches_projet_connu BEFORE INSERT ON taches
    WHEN NOT EXISTS (SELECT 1 FROM projects WHERE cle = NEW.projet)
    BEGIN SELECT RAISE(ABORT, 'projet inconnu : absent de la table projects'); END;
  CREATE TRIGGER IF NOT EXISTS taches_projet_connu_maj BEFORE UPDATE OF projet ON taches
    WHEN NOT EXISTS (SELECT 1 FROM projects WHERE cle = NEW.projet)
    BEGIN SELECT RAISE(ABORT, 'projet inconnu : absent de la table projects'); END;
  CREATE TRIGGER IF NOT EXISTS projects_garde_effacement BEFORE DELETE ON projects
    WHEN EXISTS (SELECT 1 FROM taches WHERE projet = OLD.cle)
    BEGIN SELECT RAISE(ABORT, 'un projet qui a des tâches ne s''efface pas'); END;`;

const tx = (db, fn) => { if (db.isTransaction) return fn(); db.exec('BEGIN IMMEDIATE'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { try { db.exec('ROLLBACK'); } catch (x) { /* annulée */ } throw e; } };
const memes = (a, b) => CHAMPS.every(k => (a[k] === undefined ? null : a[k]) === (b[k] === undefined ? null : b[k]));

// -> { ajoutes, changes, migrees, inconnus } ; n'écrit rien si tout est déjà en place (plusieurs bots ouvrent la base en même temps).
function assurer(db, enTransaction) {
  const T = enTransaction || tx;
  const graine = lireSeed();
  const aFaire = () => {
    const existe = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'projects'").get();
    if (!existe) return true;
    if (!db.prepare('PRAGMA table_info(projects)').all().some(c => c.name === 'vision')) return true; // colonne ajoutée le 9 déc. 2026
    const ici =new Map(db.prepare('SELECT * FROM projects').all().map(r => [r.cle, r]));
    if (graine.some(g => !ici.has(g.cle) || !memes(ici.get(g.cle), g))) return true;
    if (db.prepare('SELECT 1 FROM taches WHERE projet NOT IN (SELECT cle FROM projects) LIMIT 1').get()) return true;
    const alias = graine.flatMap(g => JSON.parse(g.alias));
    if (alias.length && db.prepare('SELECT 1 FROM taches WHERE projet IN (' + alias.map(() => '?').join(',') + ') LIMIT 1').get(...alias)) return true;
    const trig = db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'trigger' AND name IN ('taches_projet_connu','taches_projet_connu_maj','projects_garde_effacement')").get().n;
    return trig !== 3;
  };
  if (!aFaire()) return { ajoutes: 0, changes: 0, migrees: 0, inconnus: [] };
  return T(db, () => {
    db.exec(SCHEMA);
    if (!db.prepare('PRAGMA table_info(projects)').all().some(c => c.name === 'vision')) db.exec('ALTER TABLE projects ADD COLUMN vision TEXT');
    const R ={ ajoutes: 0, changes: 0, migrees: 0, inconnus: [] };
    const ins = db.prepare('INSERT INTO projects (' + CHAMPS.join(', ') + ') VALUES (' + CHAMPS.map(() => '?').join(',') + ')');
    const maj = db.prepare('UPDATE projects SET ' + CHAMPS.slice(1).map(k => k + ' = ?').join(', ') + ' WHERE cle = ?');
    for (const g of graine) {
      const r = db.prepare('SELECT * FROM projects WHERE cle = ?').get(g.cle);
      if (!r) { ins.run(...CHAMPS.map(k => g[k])); R.ajoutes++; }
      else if (!memes(r, g)) { maj.run(...CHAMPS.slice(1).map(k => g[k]), g.cle); R.changes++; }
    }
    // Alias -> clé canonique (une ancienne clé encore présente comme projet à part, sans tâche, est retirée : son nom vit dans alias).
    const vers = new Map();
    for (const r of db.prepare('SELECT cle, alias FROM projects').all()) for (const a of JSON.parse(r.alias || '[]')) vers.set(a, r.cle);
    const majT = db.prepare('UPDATE taches SET projet = ? WHERE projet = ?');
    for (const [a, cle] of vers) {
      if (a === cle) continue;
      R.migrees += Number(majT.run(cle, a).changes);
      db.prepare('DELETE FROM projects WHERE cle = ? AND NOT EXISTS (SELECT 1 FROM taches WHERE projet = ?)').run(a, a);
    }
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'documents'").get()) {
      for (const d of db.prepare('SELECT doc, projets FROM documents').all()) {
        let L; try { L = JSON.parse(d.projets); } catch (e) { continue; }
        const N = [...new Set((Array.isArray(L) ? L : []).map(p => vers.get(p) || p))];
        if (JSON.stringify(N) !== d.projets) db.prepare('UPDATE documents SET projets = ? WHERE doc = ?').run(JSON.stringify(N), d.doc);
      }
    }
    // Projet encore inconnu (ni clé ni alias) : gardé tel quel, sans dossier, pour ne perdre aucune tâche ; à ranger dans la semence.
    for (const r of db.prepare('SELECT DISTINCT projet FROM taches WHERE projet NOT IN (SELECT cle FROM projects)').all()) {
      db.prepare('INSERT INTO projects (cle, nom) VALUES (?, ?)').run(r.projet, r.projet); R.inconnus.push(r.projet);
    }
    db.exec(DECLENCHEURS);
    return R;
  });
}

const base = db => db || require('./taches.js').ouvrir();
function resoudre(db, v) {
  const k = String(v === undefined || v === null ? '' : v).trim().toLowerCase();
  if (!k) return null;
  const L = base(db).prepare('SELECT cle, alias FROM projects').all();
  const r = L.find(p => p.cle === k) || L.find(p => JSON.parse(p.alias || '[]').includes(k));
  return r ? r.cle : null;
}
const absolu = rel => rel ? path.resolve(ENGINE, rel) : null;
function vue(r) {
  if (!r) return null;
  const o = Object.assign({}, r, { alias: JSON.parse(r.alias || '[]'), public: !!r.public });
  o.chemin = absolu(r.dossier);
  o.depot = absolu(r.depot_git);
  o.fichier_jalons = r.jalons && o.chemin ? path.resolve(o.chemin, r.jalons) : null;
  return o;
}
function lire(db, v) { const cle = resoudre(db, v); return cle ? vue(base(db).prepare('SELECT * FROM projects WHERE cle = ?').get(cle)) : null; }
function tous(db) { return base(db).prepare('SELECT * FROM projects ORDER BY cle').all().map(vue); }
// Chemin relatif à Grok_Engine (ou absolu) -> le projet dont le dossier le contient, le plus précis ; null si aucun.
function duChemin(db, chemin) {
  const c = path.resolve(ENGINE, String(chemin || '').replace(/\\/g, '/'));
  let mieux = null;
  for (const p of tous(db)) {
    if (!p.chemin) continue;
    const rel = path.relative(p.chemin, c);
    if (rel.startsWith('..') || path.isAbsolute(rel)) continue;
    if (!mieux || p.chemin.length > mieux.chemin.length) mieux = p;
  }
  return mieux;
}
const avecJalons = db => tous(db).filter(p => p.fichier_jalons);
const avecPort = db => tous(db).filter(p => p.port);

// Dossier Docs d'un projet (clé, alias, ou projet de la tâche d'une passe), s'il existe ; sinon ''. Pour les lanceurs (lancer-une.ps1).
function docs(db, o) {
  let cle = o.projet;
  if (!cle && o.passe) {
    const r = base(db).prepare('SELECT t.projet FROM passes p JOIN taches t ON t.id = p.tache WHERE p.id = ?').get(String(o.passe));
    cle = r && r.projet;
  }
  const p = cle ? lire(db, cle) : null;
  const d = p && p.chemin ? path.join(p.chemin, 'Docs') : '';
  return d && fs.existsSync(d) ? d : '';
}

// ---------- La porte : inscrire un projet, écrire sa vision ----------
// Le même geste pour tout le monde (le propriétaire, son assistant, un chargé, n'importe quel bot) : jamais d'édition à la main.
// Le projet entre dans la semence (le seul endroit, suivie par git : celui qui l'ajoute commite le fichier) puis dans la table,
// tout de suite. Si la table refuse, la semence revient comme avant. La vision (le but, et ce qui doit être vrai à la fin, en
// quelques phrases) s'écrit à l'inscription ou après ; après, seuls le propriétaire et le chargé du projet la changent.
const STEVE = () => require('./etats.js').ROLES.steve.qui;
const VISION_MAX = 2000;
const usage = m => Object.assign(new Error(m), { code_sortie: 2, statut: 400 });
const refus = m => Object.assign(new Error(m), { code_sortie: 4, statut: 409 });
const nomQui = v => String(v === undefined || v === null ? '' : v).trim().toLowerCase().slice(0, 40);
function relatif(v, quoi) {
  const s = texte(v);
  if (!s) return null;
  if (path.isAbsolute(s) || /^[a-zA-Z]:/.test(s)) throw usage(quoi + ' : un chemin relatif au dossier Grok_Engine (reçu « ' + s + ' »)');
  const r = path.relative(ENGINE, path.resolve(ENGINE, s));
  if (r.startsWith('..') || path.isAbsolute(r)) throw usage(quoi + ' : le chemin sort du dossier Grok_Engine (« ' + s + ' »)');
  return (r || '.').split(path.sep).join('/');
}
function lireVision(v) {
  const s = texte(v);
  if (s && s.length > VISION_MAX) throw usage('--vision : ' + VISION_MAX + ' caractères au plus (reçu ' + s.length + ') ; quelques phrases suffisent');
  return s ? s.replace(/\r/g, '') : null;
}
// Change la semence (fn reçoit son objet), applique à la table ; en cas d'échec, la semence d'avant revient.
function changerSeed(db, fn) {
  const f = fichierSeed(), avant = fs.readFileSync(f, 'utf8');
  const o = JSON.parse(avant.replace(/^﻿/, ''));
  if (!Array.isArray(o.projets)) o.projets = [];
  fn(o);
  const ecrire = s => { const tmp = f + '.' + process.pid + '.tmp'; fs.writeFileSync(tmp, s, 'utf8'); fs.renameSync(tmp, f); };
  ecrire(JSON.stringify(o, null, 2) + '\n');
  try { assurer(db, require('./taches.js')._interne.enTransaction); }
  catch (e) { ecrire(avant); throw e; }
}
// o : { cle, nom, dossier, depot_git, alias (liste ou « a,b »), vision, qui } -> le projet lu dans la table.
function ajouter(o) {
  o = o || {};
  const qui = nomQui(o.qui);
  if (!qui) throw usage('--qui requis (qui inscrit le projet)');
  // Shift left (T-000828) : le vrai nom du jeu (--nom-jeu) donne la clé, le dossier Jeux/<Nom-Du-Jeu> et le dépôt ;
  // un mot de concours est refusé, sauf dérogation --nom-confirme --qui steve. Le manifeste game.manifest.json est écrit dans le dossier.
  const NJ = require('./nom-jeu.js');
  const jeu = NJ.preparerInscription(o);
  const cle = jeu.cle;
  if (!CLE.test(cle)) throw usage('clé du projet invalide : « ' + cle + ' » (minuscules, chiffres, tirets ; ex. prophetie)');
  const dossier = relatif(jeu.dossier, '--dossier');
  // Shift left : sans --depot-git, le dépôt qui englobe le dossier (souvent « . », Grok_Engine) est écrit tout de suite ;
  // aucun dépôt du tout : refus à l'inscription, jamais après des heures de travail au « finir ».
  let depot = relatif(o.depot_git, '--depot-git');
  if (!depot) {
    const englobant = require('./verif-commit.js').depotEnglobant(path.resolve(ENGINE, dossier), ENGINE);
    if (!englobant) throw refus('--depot-git requis : aucun dépôt git n\'englobe « ' + dossier + ' » dans Grok_Engine');
    depot = (path.relative(ENGINE, englobant) || '.').split(path.sep).join('/');
  }
  const alias = [...new Set((Array.isArray(o.alias) ? o.alias : String(o.alias || '').split(',')).map(a => String(a).trim().toLowerCase()).filter(Boolean))];
  for (const a of alias) if (!CLE.test(a) || a === cle) throw usage('--alias : « ' + a + ' » n\'est pas une autre clé valide');
  // T-000828 (refus de Jarvis) : les alias sont contrôlés comme la clé ; un alias de concours est refusé, sauf dérogation de Steve.
  const derogAlias = NJ.verifierAlias(alias, { nom_confirme: o.nom_confirme, qui });
  if (derogAlias && !jeu.derogation) jeu.derogation = derogAlias;
  else if (derogAlias) jeu.derogation = Object.assign({}, jeu.derogation, { mots: [...jeu.derogation.mots, ...derogAlias.mots] });
  const vision = lireVision(o.vision);
  const db = base();
  for (const k of [cle, ...alias]) { const x = resoudre(db, k); if (x) throw refus('« ' + k + ' » est déjà le projet ' + x + ' (taches.js projets)'); }
  const manifesteAvant = fs.existsSync(NJ.cheminManifeste(dossier));
  if (manifesteAvant) throw refus('« ' + dossier + ' » a déjà un ' + NJ.FICHIER + ' : ce dossier appartient déjà à un jeu inscrit');
  changerSeed(db, s => s.projets.push({ cle, nom: jeu.nom, dossier, depot_git: depot, charge: null, commande_tests: null, commande_lancer: null,
    public: false, alias, port: null, jalons: null, vision, inscrit: new Date().toISOString(), inscrit_par: qui,
    nom_jeu: jeu.nom, evenement: jeu.evenement, ...(jeu.derogation ? { nom_confirme: jeu.derogation } : {}) }));
  try { NJ.inscrire(jeu, Object.assign({}, o, { qui }), depot); }
  catch (e) {
    changerSeed(db, s => { s.projets = s.projets.filter(x => String(x.cle).toLowerCase() !== cle); });
    throw e;
  }
  return Object.assign(lire(db, cle), { manifeste: dossier + '/' + NJ.FICHIER, evenement: jeu.evenement, derogation: jeu.derogation });
}
// Donne (ou corrige) le dépôt git d'un projet déjà inscrit : semence et table ensemble. Le propriétaire, ou le chargé du projet.
function definirDepot(v, depotGit, qui, o) {
  qui = nomQui(qui);
  if (!qui) throw usage('--qui requis');
  const db = base(), cle = resoudre(db, v);
  if (!cle) throw refus('projet inconnu : « ' + (v || '') + ' » (taches.js projets)');
  const charge = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'bots'").get()
    ? db.prepare('SELECT nom FROM bots WHERE role = ? AND actif = 1').get('charge:' + cle) : null;
  if (!STEVE().includes(qui) && !(charge && charge.nom === qui)) throw refus('le dépôt du projet ' + cle + ' : seuls le propriétaire et le chargé du projet (rôle charge:' + cle + ') le changent ; ' + qui + ' ne l\'est pas');
  const depot = relatif(depotGit, 'depot');
  // T-000828 : un changement de dépôt ne doit pas prendre le nom d'un concours (dérogation --nom-confirme --qui steve).
  const derog = require('./nom-jeu.js').verifierChangement(lire(db, cle), 'dépôt', depot, { nom_confirme: o && o.nom_confirme, qui });
  if (!depot) throw usage('projet depot <clé> <chemin> : le chemin du dépôt, relatif à Grok_Engine (« . » = la racine)');
  if (!fs.existsSync(path.join(ENGINE, depot, '.git'))) throw refus('« ' + depot + ' » n\'est pas un dépôt git (pas de .git)');
  changerSeed(db, s => { const p = s.projets.find(x => String(x.cle).toLowerCase() === cle); if (!p) throw refus('le projet ' + cle + ' n\'est pas dans la semence ' + fichierSeed()); p.depot_git = depot;
    if (derog) p.nom_confirme = derog; });
  return lire(db, cle);
}
// Écrit (ou efface : texte vide) la vision d'un projet. Le propriétaire, ou le chargé du projet (rôle charge:<cle>).
function definirVision(v, txt, qui) {
  qui = nomQui(qui);
  if (!qui) throw usage('--qui requis');
  const db = base(), cle = resoudre(db, v);
  if (!cle) throw refus('projet inconnu : « ' + (v || '') + ' » (taches.js projets)');
  const charge = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'bots'").get()
    ? db.prepare('SELECT nom FROM bots WHERE role = ? AND actif = 1').get('charge:' + cle) : null;
  if (!STEVE().includes(qui) && !(charge && charge.nom === qui)) throw refus('la vision du projet ' + cle + ' : seuls le propriétaire et le chargé du projet (rôle charge:' + cle + ') l\'écrivent ; ' + qui + ' ne l\'est pas');
  const vision = lireVision(txt);
  changerSeed(db, s => { const p = s.projets.find(x => String(x.cle).toLowerCase() === cle); if (!p) throw refus('le projet ' + cle + ' n\'est pas dans la semence ' + fichierSeed()); p.vision = vision; });
  return lire(db, cle);
}

// Instantané pour une conversation neuve. Ne charge ni secrets ni historique clos.
// Resolve production capabilities by the resource being made, regardless of who
// requested it. This lookup is available offline, before project registration.
function production(depart = process.cwd()) {
  const props = require('../../Tools/Props');
  const resources = {
    hardwareQueue:'Workshop/Core/materiel.py',
    actors:'Tools/Characters/SoulForge/soulforge.py',
    motion:'Tools/Characters/PerfectMotion/module.js',
    voice:'Tools/Characters/VoiceForge/recette.js',
    clothing:'Tools/Characters/CrazyThreads/crazythreads.py',
    music:'Tools/Audio/Jukebox/serveur.js',
    review:'Tools/Catalogue/TriCatalogue/serveur.js'
  };
  const profiles = path.join(ENGINE,'Sources','Universes');
  return {
    art: props.localDirection(depart) || (fs.existsSync(profiles) ? fs.readdirSync(profiles)
      .filter(name=>fs.existsSync(path.join(profiles,name,'Lore','direction.json'))) : []),
    mechanicalProps: props.route(),
    ...(fs.existsSync(path.join(ENGINE,'Tools/Characters/PerfectMotion/takes.js')) ?
      {perfectMotion:require('../../Tools/Characters/PerfectMotion/takes.js').route()} : {}),
    ...Object.fromEntries(Object.entries(resources).filter(([,file])=>fs.existsSync(path.join(ENGINE,file))))
  };
}

// Instantané pour une conversation neuve. Ne charge ni secrets ni historique clos.
function contexte(db, projet, depart) {
  const etats = require('./etats.js').TACHE.VIVANTS;
  const taches = db.prepare(`SELECT id,titre,etat,priorite,pris_par,palier,role,morceau FROM taches
    WHERE projet=? AND etat IN (${etats.map(() => '?').join(',')}) ORDER BY n`).all(projet.cle, ...etats);
  const bots = db.prepare('SELECT nom,palier,role FROM bots WHERE actif=1 ORDER BY nom').all()
    .filter(b => !b.role || !b.role.startsWith('charge:') || b.role === 'charge:' + projet.cle);
  const rythme = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='rythme'").get()
    ? db.prepare('SELECT mode FROM rythme WHERE id=1').get() : null;
  return { projet: projet.cle, dossier: projet.dossier, depart: path.relative(ENGINE, depart) || '.',
    charge: bots.find(b => b.role === 'charge:' + projet.cle)?.nom || null,
    rythme: rythme?.mode || null, bots, taches, production: production(depart) };
}

module.exports = { production, assurer, lireSeed, fichierSeed, SEED_DEFAUT, resoudre, lire, tous, duChemin, avecJalons, avecPort, docs, ajouter, definirVision, definirDepot, VISION_MAX, CHAMPS, ENGINE };

// node projets.js [liste] | chemin [dossier] | contexte [dossier] | lire <cle> | docs <cle> | docs --passe <P-…>
if (require.main === module) {
  const a = process.argv.slice(2), cmd = a[0] || 'liste';
  try {
    if (cmd === 'production') {
      const result = production();
      if (a[1] || typeof result.art === 'string') {
        const props = require('../../Tools/Props');
        result.direction = props.direction(typeof result.art === 'string' ? result.art : a[1]).style;
      }
      console.log(JSON.stringify(result,null,2));
    } else if (cmd === 'produire' || cmd === 'verifier') {
      const props = require('../../Tools/Props');
      if (cmd === 'verifier' && a[2] && !a[3]) {
        console.log(JSON.stringify(props.verifyBatch(a[1],a[2]),null,2));
        return;
      }
      if (!a[2]) throw usage(cmd+' <universe|direction.json|.> <recipe|parts.json|record.json>');
      console.log(JSON.stringify((cmd==='produire' ? props.produce : props.verify)(...a.slice(1)),null,2));
    } else if (cmd === 'liste') console.log(JSON.stringify(tous(), null, 1));
    else if (cmd === 'chemin' || cmd === 'contexte') {
      // Lire le registre installé sans lancer les migrations ni initialiser la base.
      const { DatabaseSync } = require('node:sqlite');
      const db = new DatabaseSync(require('./taches.js').fichierBase(), { readOnly: true });
      try {
        const depart = path.resolve(a[1] || '.');
        const p = duChemin(db, cmd === 'contexte' ? fs.realpathSync(depart) : depart);
        if (p) console.log(cmd === 'chemin' ? p.cle : JSON.stringify(contexte(db, p, fs.realpathSync(depart)), null, 2));
        else { console.error('aucun projet pour ce chemin'); process.exitCode = 4; }
      } finally { db.close(); }
    }
    else if (cmd === 'lire') { const p = lire(null, a[1]); if (!p) { console.error('projet inconnu : ' + a[1]); process.exitCode = 4; } else console.log(JSON.stringify(p, null, 1)); }
    else if (cmd === 'docs') { const i = a.indexOf('--passe'); const d = docs(null, i >= 0 ? { passe: a[i + 1] } : { projet: a[1] }); if (d) console.log(d); }
    else { console.error('usage : projets.js production | produire | verifier | [liste] | chemin [dossier] | contexte [dossier] | lire <cle> | docs <cle> | docs --passe <P-…>'); process.exitCode = 2; }
  } catch (e) { console.error(e.message); process.exitCode = e.code_sortie || 1; }
}
