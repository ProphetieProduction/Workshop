// Projets (T-000759) : un projet = un dossier + un filtre. Table projects de taches.db, semée à chaque ouverture depuis un fichier
// HORS du Workshop (clé « projets » de la config, chemins.js ; sinon <racine>/Databases/projets.json ; GROK_PROJETS le remplace, essais seulement). Le code générique ne connaît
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

const { ENGINE, SEED_DEFAUT, CLE, CHAMPS, texte, fichierSeed, lireSeed } = require(require('./installation').resolve('Launcher/Projects'));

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
  // T-000856 : nom visible résolu à la source, sans réécrire le nom du registre ni la clé.
  const id = require('./nom-jeu.js').identite(o);
  o.nom_visible = id.nom_visible;
  o.nom_jeu = id.nom_jeu;
  o.evenement = id.evenement;
  o.nom_registre = id.nom_registre;
  return o;
}
function lire(db, v) { const cle = resoudre(db, v); return cle ? vue(base(db).prepare('SELECT * FROM projects WHERE cle = ?').get(cle)) : null; }
function tous(db) { return base(db).prepare('SELECT * FROM projects ORDER BY cle').all().map(vue); }
// Chemin relatif à Grok_Engine (ou absolu) -> le projet dont le dossier le contient, le plus précis ; null si aucun.
// One Git root may contain several independently managed productions.
// Reuse the registry, never the last writer or the Git author.
function proprietaire(projets, chemin) {
  let mieux = null;
  for (const p of projets) {
    if (!p.chemin) continue;
    const rel = path.relative(p.chemin, chemin);
    if (rel === '..' || rel.startsWith('..'+path.sep) || path.isAbsolute(rel)) continue;
    if (!mieux || p.chemin.length > mieux.chemin.length) mieux = p;
  }
  return mieux;
}
function duChemin(db, chemin) {
  let p = path.resolve(ENGINE, String(chemin || '').replace(/\\/g, '/'));
  try { p = fs.realpathSync(p); } catch {}
  return proprietaire(tous(db), p);
}
const registrePour = (db,racine) => tous(db).map(p=>({...p,chemin:p.dossier && require('../../../Launcher/Storage/studio').resoudre(racine,p.dossier)}));
const zoneProduction = p => /^Productions[\\/]/i.test(p);
// Projet de la production inscrite qui contient ce dossier ; null ailleurs (racine, outils, Workshop).
function productionDuDossier(db, dossier) {
  const p = duChemin(db, dossier);
  return p && zoneProduction(path.relative(ENGINE, p.chemin)) ? p.cle : null;
}
function verifierProduction(db, projet, depot, fichiers, racine=ENGINE) {
  if (!depot || path.relative(racine,depot)) return;
  let registre;
  for (const f of fichiers) {
    const absolu = path.resolve(depot,f);
    if (!zoneProduction(path.relative(racine,absolu))) continue;
    registre ??= registrePour(db,racine);
    const p = proprietaire(registre,absolu);
    if (p && p.cle !== projet && zoneProduction(path.relative(racine,p.chemin))) {
      throw Error('Livraison de '+p.nom_visible+' ('+p.cle+') dans la tâche '+projet+' : '+f+'. Sépare les livraisons.');
    }
  }
}
// One scoped read per review or explicit inventory. No polling, no auto-add.
function bilan(db, cible=null, racine=ENGINE, inventaire=false, registre=registrePour(db,racine)) {
  const dossier = cible ? path.relative(racine,require('../../../Launcher/Storage/studio').resoudre(racine,cible.dossier || '.')) : 'Productions';
  if (cible && !zoneProduction(dossier)) return [];
  const lots = new Map();
  const status = require('child_process').execFileSync('git',
    ['--no-optional-locks','--literal-pathspecs','status','--porcelain','--no-renames','-zuall','--',dossier],
    {cwd:racine,encoding:'utf8',windowsHide:true,timeout:10000,maxBuffer:1<<24,stdio:['ignore','pipe','pipe']});
  for (const s of status.split('\0')) {
    if (!s) continue;
    const f = s.slice(3), chemin = path.resolve(racine,f);
    const p = proprietaire(registre,chemin);
    const inscrit = p && zoneProduction(path.relative(racine,p.chemin));
    const separe = f.endsWith('/') && fs.existsSync(path.join(chemin,'.git'));
    // A folder on disk does not commission production work.
    if (!inventaire && (!inscrit || separe)) continue;
    if (cible && (p?.cle !== cible.cle || separe)) continue;
    const zone = separe ? f : inscrit ? p.dossier : f.split('/').slice(0,3).join('/');
    if (!lots.has(zone)) lots.set(zone,{
      dossier:zone, projet:inscrit ? p.cle : null, nom:inscrit ? p.nom_visible : null,
      titulaire:inscrit && db.prepare("SELECT 1 FROM sqlite_schema WHERE name='charges_associees'").get() ? require('./responsabilites').titulaire(db,p.cle)?.nom || null : null,
      depotSepare:separe, total:0, nouveaux:0, suppressions:0, exemples:[]
    });
    const lot = lots.get(zone);
    lot.total++;
    if (s.startsWith('??')) lot.nouveaux++;
    if (s.slice(0,2).includes('D')) lot.suppressions++;
    if (lot.exemples.length < 3) lot.exemples.push(f);
  }
  return [...lots.values()];
}
function restes(db,p,registre) {
  if (!p || !zoneProduction(p.dossier || '')) return;
  try { return bilan(db,p,ENGINE,false,registre)[0]; }
  catch { return {indisponible:true}; }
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
const PROPRIETAIRE = () => require('./etats.js').ROLES.proprietaire.qui;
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
  // Shift left (T-000828) : le vrai nom du jeu (--nom-jeu) donne la clé, le dossier Productions/Games/<Nom-Du-Jeu> et le dépôt ;
  // un mot de concours est refusé, sauf dérogation --nom-confirme --qui proprietaire. Le manifeste game.manifest.json est écrit dans le dossier.
  const NJ = require('./nom-jeu.js');
  const jeu = NJ.preparerInscription(o);
  const cle = jeu.cle;
  if (!CLE.test(cle)) throw usage('clé du projet invalide : « ' + cle + ' » (minuscules, chiffres, tirets ; ex. mon-jeu)');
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
  // T-000828 (refus de l'assistant) : les alias sont contrôlés comme la clé ; un alias de concours est refusé, sauf dérogation de Proprietaire.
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
  const charge = require('./responsabilites').titulaire(db,cle);
  if (!PROPRIETAIRE().includes(qui) && !(charge?.actif && charge.nom === qui)) throw refus('le dépôt du projet ' + cle + ' : seuls le propriétaire et le chargé du projet (rôle charge:' + cle + ') le changent ; ' + qui + ' ne l\'est pas');
  const depot = relatif(depotGit, 'depot');
  // T-000828 : un changement de dépôt ne doit pas prendre le nom d'un concours (dérogation --nom-confirme --qui proprietaire).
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
  const charge = require('./responsabilites').titulaire(db,cle);
  if (!PROPRIETAIRE().includes(qui) && !(charge?.actif && charge.nom === qui)) throw refus('la vision du projet ' + cle + ' : seuls le propriétaire et le chargé du projet (rôle charge:' + cle + ') l\'écrivent ; ' + qui + ' ne l\'est pas');
  const vision = lireVision(txt);
  changerSeed(db, s => { const p = s.projets.find(x => String(x.cle).toLowerCase() === cle); if (!p) throw refus('le projet ' + cle + ' n\'est pas dans la semence ' + fichierSeed()); p.vision = vision; });
  return lire(db, cle);
}

// Instantané pour une conversation neuve. Ne charge ni secrets ni historique clos.
// Resolve production capabilities by the resource being made, regardless of who
// requested it. This lookup is available offline, before project registration.
function production(depart = process.cwd()) {
  const profiles = require('../../../Launcher/Storage/studio').resoudre(ENGINE,'Sources/Universes');
  const universeSources = {};
  if (fs.existsSync(profiles)) {
    for (const entry of fs.readdirSync(profiles, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const uDir = path.join(profiles, entry.name);
      const docs = [];
      for (const sub of ['Premises', 'Lore', 'Rules', 'Catalogue']) {
        const sDir = path.join(uDir, sub);
        if (!fs.existsSync(sDir)) continue;
        for (const f of fs.readdirSync(sDir).filter(n => /\.md$/i.test(n)).sort()) {
          docs.push(path.relative(ENGINE, path.join(sDir, f)).replace(/\\/g, '/'));
        }
      }
      if (docs.length || fs.existsSync(path.join(uDir, 'Lore', 'direction.json'))) {
        universeSources[entry.name] = docs;
      }
    }
  }
  const localDir = fs.existsSync(path.join(depart, 'direction.json')) ? path.join(depart, 'direction.json') : null;
  let tools = [];
  try {
    tools = require(require('./installation').resolve('Launcher/Tools')).discover(ENGINE)
      .filter(t => t.id && t.id !== 'workshop')
      .map(t => ({ id: t.id, name: t.name, state: t.state, dir: t.dir }));
  } catch {}
  return {
    art: localDir || Object.keys(universeSources),
    sources: universeSources,
    recipeReviews: 'node Tools/Workshop/Core/recettes.js liste',
    tools
  };
}

// Orientation hors ligne. Suivre les dossiers du produit, sans charger les
// modules des outils, leurs brouillons, la base ou des profils de bots.
function guides(depart) {
  const rel = path.relative(ENGINE, depart);
  const files = ['AGENTS.md', 'README.md'];
  const parts = rel.split(path.sep);
  if (path.isAbsolute(rel) || parts[0] === '..') throw Error('Chemin hors de Grok Engine');
  if (!rel || parts[0] === 'Tools') files.push('Tools/CRAFTS.md');
  if (!rel) files.push('Tools/Workshop/README.md');
  if (parts[0] === 'Catalog') files.push('Catalog/Studio/Contracts/index.json');
  // Only product-level documents. Never follow a README inside an imported asset.
  const depth = {Tools:2, Workshop:1, Core:2, Productions:3, Integrations:2}[parts[0]] || 0;
  for (let n = 1; n <= Math.min(parts.length, depth); n++) {
    const folder = parts.slice(0,n).join('/');
    files.push(folder+'/README.md', folder+'/RECIPE.md');
    if (parts[0] === 'Productions') files.push(folder+'/CatalogueSelection.json');
  }
  return files.filter(file => fs.statSync(require('../../../Launcher/Storage/studio').resoudre(ENGINE,file), {throwIfNoEntry:false})?.isFile());
}

// Instantané pour une conversation neuve. Ne charge ni secrets ni historique clos.
function contexte(db, projet, depart, registre) {
  const etats = require('./etats.js').TACHE.VIVANTS;
  const taches = db.prepare(`SELECT id,titre,etat,priorite,pris_par,palier,role,morceau FROM taches
    WHERE projet=? AND etat IN (${etats.map(() => '?').join(',')}) ORDER BY n`).all(projet.cle, ...etats);
  // L'instantané sait aussi lire une installation avant la première migration.
  const associe = db.prepare("SELECT 1 FROM sqlite_schema WHERE name='charges_associees'").get()
    && db.prepare('SELECT bot FROM charges_associees WHERE projet=?').get(projet.cle)?.bot;
  const bots = db.prepare('SELECT nom,palier,role FROM bots WHERE actif=1 ORDER BY nom').all()
    .filter(b => b.nom===associe || !b.role || !b.role.startsWith('charge:') || b.role === 'charge:' + projet.cle);
  const rythme = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='rythme'").get()
    ? db.prepare('SELECT mode FROM rythme WHERE id=1').get() : null;
  return { projet: projet.cle, cle: projet.cle, nom: projet.nom_visible || projet.nom, nom_visible: projet.nom_visible || projet.nom,
    nom_jeu: projet.nom_jeu || null, evenement: projet.evenement || null, nom_registre: projet.nom,
    dossier: projet.dossier, depart: path.relative(ENGINE, depart) || '.',
    guides: guides(proprietaire(registre || [projet], depart)?.cle === projet.cle ? depart : projet.chemin || ENGINE),
    charge: bots.find(b => b.nom===associe || b.role === 'charge:' + projet.cle)?.nom || null,
    rythme: rythme?.mode || null, bots, taches, fichiers:restes(db,projet,registre), production: production(depart) };
}

// A linked checkout can have newer folder metadata than the installed registry.
// Keep installed keys and assignments authoritative and fill only missing folders.
function registreLecture(db, partage) {
  const projets = tous(db);
  if (!partage) return projets;
  const seed = lireSeed();
  return projets.map(p => {
    if (p.dossier) return p;
    const dossier = seed.find(s => s.cle === p.cle)?.dossier;
    return dossier && fs.existsSync(absolu(dossier)) ? {...p,dossier,chemin:absolu(dossier)} : p;
  });
}

function projetDuNom(registre, nom) {
  const cle = String(nom || '').toLowerCase();
  const candidats = registre.filter(p => p.cle.toLowerCase() === cle || p.alias.some(a => String(a).toLowerCase() === cle) ||
    (p.dossier && path.basename(p.dossier).toLowerCase() === cle));
  return candidats.length === 1 ? candidats[0] : (candidats.length ? undefined : null);
}

// Worktree lié (dossier .git = fichier) qui contient ce chemin : racine du worktree, dépôt principal, branche.
function worktreeDe(chemin) {
  let cur = chemin;
  try { if (!fs.statSync(cur).isDirectory()) cur = path.dirname(cur); } catch { return null; }
  for (let i = 0; i < 40; i++) {
    const g = path.join(cur, '.git');
    if (fs.existsSync(g)) {
      if (!fs.statSync(g).isFile()) return null;
      const m = /^gitdir:\s*(.+)$/im.exec(fs.readFileSync(g, 'utf8'));
      if (!m) return null;
      const gitDir = path.resolve(cur, m[1].trim());
      let commun = path.resolve(gitDir, '..', '..');
      try { const c = fs.readFileSync(path.join(gitDir, 'commondir'), 'utf8').trim(); if (c) commun = path.resolve(gitDir, c); } catch {}
      if (path.basename(commun) !== '.git') return null;
      let branche = '';
      try { const h = fs.readFileSync(path.join(gitDir, 'HEAD'), 'utf8').trim(); branche = /^ref:\s*refs\/heads\/(.+)$/.exec(h)?.[1] || ''; } catch {}
      return { racine: cur, principal: path.dirname(commun), branche };
    }
    const p = path.dirname(cur); if (p === cur) return null; cur = p;
  }
  return null;
}

function projetDepart(registre, depart, implicite, contexte = false) {
  const ici = !path.relative(ENGINE, depart) && fs.statSync(path.join(ENGINE, '.git'), { throwIfNoEntry: false })?.isFile();
  if (implicite && ici) {
    const branche = require('node:child_process').execFileSync('git', ['branch', '--show-current'],
      { cwd: ENGINE, encoding: 'utf8', windowsHide: true }).trim();
    const cle = /^marathon\/([^/]+)$/.exec(branche)?.[1];
    if (cle) {
      const p = projetDuNom(registre, cle);
      if (!p) throw Error('Projet marathon inconnu ou ambigu : ' + cle);
      return p;
    }
  }
  const direct = proprietaire(registre, depart);
  // contexte seulement : un chemin dans un autre worktree lié du même dépôt (ex. Worktrees\\mars-lfg) désigne ce worktree.
  // chemin garde la résolution par dossier (chemin . = grok-engine).
  if (contexte) {
    const w = worktreeDe(depart);
    const principal = worktreeDe(ENGINE);
    if (w && principal && !path.relative(w.principal, principal.principal) && path.relative(ENGINE, w.racine)) {
      if (!path.relative(w.racine, depart)) {
        const nom = /^marathon\/([^/]+)$/.exec(w.branche)?.[1] || path.basename(w.racine);
        const p = projetDuNom(registre, nom) || projetDuNom(registre, path.basename(w.racine));
        if (p) return p;
      }
      const traduit = proprietaire(registre, path.resolve(ENGINE, path.relative(w.racine, depart)));
      if (traduit) return traduit;
    }
  }
  return direct;
}

module.exports = { bilan, restes, verifierProduction, production, assurer, lireSeed, fichierSeed, SEED_DEFAUT, resoudre, lire, tous, duChemin, productionDuDossier, avecJalons, avecPort, docs, contexte, ajouter, definirVision, definirDepot, VISION_MAX, CHAMPS, ENGINE };

// node projets.js [liste] | guides [dossier] | chemin [dossier] | contexte [dossier] | lire <cle> | docs <cle> | docs --passe <P-…>
if (require.main === module) {
  const a = process.argv.slice(2), cmd = a[0] || 'liste';
  try {
    if (cmd === 'guides') {
      const depart = fs.realpathSync(a[1] || '.');
      console.log(JSON.stringify(guides(depart), null, 2));
    } else if (cmd === 'production') {
      console.log(JSON.stringify(production(),null,2));
    } else if (cmd === 'liste') console.log(JSON.stringify(tous(), null, 1));
    else if (cmd === 'chemin' || cmd === 'contexte' || cmd === 'bilan') {
      // Lire le registre installé sans lancer les migrations ni initialiser la base.
      const { DatabaseSync } = require('node:sqlite');
      const locale = require('./taches.js').fichierBase();
      const fichier = require('./chemins.js').baseLectureProjets(locale);
      if (!fs.existsSync(fichier)) throw Error('Base Workshop introuvable : '+fichier);
      const db = new DatabaseSync(fichier, { readOnly: true });
      try {
        const registre = registreLecture(db, fichier !== locale);
        if (cmd === 'bilan') {
          if (a.length > 2 || (a.length === 2 && a[1] !== '--all')) throw usage('bilan [--all]');
          console.log(JSON.stringify(bilan(db,null,ENGINE,a[1]==='--all',registre), null, 2));
          return;
        }
        const depart = path.resolve(a[1] || '.');
        const p = projetDepart(registre, cmd === 'contexte' ? fs.realpathSync(depart) : depart, !a[1], cmd === 'contexte');
        if (p) console.log(cmd === 'chemin' ? p.cle : JSON.stringify(contexte(db, p, fs.realpathSync(depart), registre), null, 2));
        else { console.error('aucun projet pour ce chemin'); process.exitCode = 4; }
      } finally { db.close(); }
    }
    else if (cmd === 'lire') { const p = lire(null, a[1]); if (!p) { console.error('projet inconnu : ' + a[1]); process.exitCode = 4; } else console.log(JSON.stringify(p, null, 1)); }
    else if (cmd === 'docs') { const i = a.indexOf('--passe'); const d = docs(null, i >= 0 ? { passe: a[i + 1] } : { projet: a[1] }); if (d) console.log(d); }
    else { console.error('usage : projets.js guides [dossier] | production | produire | verifier | bilan [--all] | [liste] | chemin [dossier] | contexte [dossier] | lire <cle> | docs <cle> | docs --passe <P-…>'); process.exitCode = 2; }
  } catch (e) { console.error(e.message); process.exitCode = e.code_sortie || 1; }
}
