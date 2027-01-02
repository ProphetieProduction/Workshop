// Sauvegarde des bases présentes du Workshop (taches.db, classeur.db) et du registre de projets effectif.
// Pourquoi pas une copie de fichier : les bases sont en WAL. Les dernières écritures vivent dans <base>-wal, et copier <base> seul
// les perd. VACUUM INTO écrit la base entière (WAL compris) dans un nouveau fichier, sans bloquer les bots. La source est ouverte
// en lecture seule ; chaque copie est rouverte et vérifiée avant de prendre son nom définitif.
//   node Tools/Workshop/Core/sauvegarde.js [--vers <dossier>] [--toujours] [--json]
//   node Tools/Workshop/Core/sauvegarde.js --restaurer <reprise-…json> --vers <dossier neuf>
//   Sans --vers : le dossier du réglage « sauvegardes » (clé de Database/Taches/workshop.json, ou Database/Taches/sauvegardes.json) ;
//   sans réglage : Sauvegardes/ à côté de la racine du dépôt, hors du dépôt. En essai (GROK_DONNEES, GROK_TACHES_DB…) : <dossier de la base>/sauvegardes.
//   Sans --toujours : une base qui n'a pas changé depuis sa dernière copie n'est pas recopiée.
//   Rien ne s'efface : ce programme ne supprime aucune ancienne copie.
//   Code de sortie : 0 = tout va bien ; 1 = au moins une base n'a pas pu être copiée ; 2 = usage.
'use strict';
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const CH = require('./chemins.js');

const ATTENTE_MS = 8000; // même attente que taches.js : une écriture en cours finit avant la lecture
const RE_COPIE = nom => new RegExp('^' + nom + '_\\d{4}-\\d{2}-\\d{2}_\\d{6}(-\\d+)?\\.db$');

// Mêmes règles que taches.js et classeur.js : la variable d'essai d'abord, sinon l'installation.
function bases() {
  const essai = CH.donneesEssai();
  return [
    { nom: 'taches', fichier: path.resolve(process.env.GROK_TACHES_DB || path.join(CH.donnees(), 'taches.db')) },
    { nom: 'classeur', fichier: path.resolve(process.env.GROK_CLASSEUR_DB || (essai ? path.join(path.resolve(essai), 'classeur.db') : CH.CLASSEUR)) },
  ];
}
// Un essai n'écrit jamais dans les sauvegardes de l'installation.
// Une sauvegarde n'est pas une archive : elle vit hors du dépôt, jamais dans Archives/ (11 déc. 2026).
function dossierDefaut() {
  const essai = CH.donneesEssai() || process.env.GROK_TACHES_DB || process.env.GROK_CLASSEUR_DB;
  if (essai) return path.join(path.dirname(bases()[0].fichier), 'sauvegardes');
  const r = CH.reglage('sauvegardes', null);
  return typeof r === 'string' && r ? path.resolve(CH.ENGINE, r) : path.resolve(CH.ENGINE, '..', 'Sauvegardes');
}
function horodatage(d) {
  const p = n => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + '_' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
}
const mtime = f => { try { return fs.statSync(f).mtimeMs; } catch (e) { return 0; } };
// Dernière écriture connue : le fichier de la base ou son journal WAL, le plus récent des deux.
function dernierChangement(f) { return Math.max(mtime(f), mtime(f + '-wal')); }
function derniereCopie(dossier, nom) {
  let L = []; try { L = fs.readdirSync(dossier).filter(x => RE_COPIE(nom).test(x)); } catch (e) { return null; }
  const c = L.map(x => path.join(dossier, x)).sort((a, b) => mtime(a) - mtime(b)).pop();
  return c ? { fichier: c, mtime: mtime(c) } : null;
}
// Ouvre une base en lecture seule et rend { version, tables, lignes } ; lève si elle est abîmée.
function examiner(f) {
  const db = new DatabaseSync(f, { readOnly: true });
  try {
    db.exec('PRAGMA busy_timeout = ' + ATTENTE_MS);
    const etat = db.prepare('PRAGMA quick_check').all().map(r => Object.values(r)[0]).join(', ');
    if (etat !== 'ok') throw new Error('base abîmée (' + etat + ')');
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(r => r.name);
    let lignes = 0; for (const t of tables) lignes += db.prepare('SELECT count(*) AS n FROM "' + t + '"').get().n;
    return { version: db.prepare('PRAGMA user_version').get().user_version, tables: tables.length, lignes };
  } finally { db.close(); }
}

function copier(b, dossier, toujours) {
  if (!fs.statSync(b.fichier, { throwIfNoEntry: false })) return { nom: b.nom, source: b.fichier, etat: 'absente' };
  const avant = derniereCopie(dossier, b.nom);
  if (!toujours && avant && avant.mtime >= dernierChangement(b.fichier)) {
    // Ne pas faire d'une copie tronquée la référence d'un nouveau reçu.
    try {
      if (examiner(avant.fichier).tables) return { nom: b.nom, source: b.fichier, etat: 'inchangee', copie: avant.fichier };
    } catch { /* refaire une copie sans écraser la précédente */ }
  }
  fs.mkdirSync(dossier, { recursive: true });
  const base = path.join(dossier, b.nom + '_' + horodatage(new Date()));
  let final = base + '.db'; for (let k = 2; fs.existsSync(final); k++) final = base + '-' + k + '.db'; // deux copies dans la même seconde
  const tmp = final + '.' + process.pid + '.tmp';
  const src = new DatabaseSync(b.fichier, { readOnly: true });
  let version;
  try {
    src.exec('PRAGMA busy_timeout = ' + ATTENTE_MS);
    version = src.prepare('PRAGMA user_version').get().user_version;
    src.exec("VACUUM INTO '" + tmp.replace(/'/g, "''") + "'");
  } finally { src.close(); }
  let vu;
  try {
    vu = examiner(tmp);
    if (vu.version !== version) throw new Error('version ' + vu.version + ' dans la copie, ' + version + ' dans la source');
    if (!vu.tables) throw new Error('copie sans table');
  } catch (e) { try { fs.unlinkSync(tmp); } catch (x) { /* brouillon déjà parti */ } throw e; }
  fs.renameSync(tmp, final);
  return { nom: b.nom, source: b.fichier, etat: 'copiee', copie: final, octets: fs.statSync(final).size, tables: vu.tables, lignes: vu.lignes };
}

// Le Launcher fournit aussi le projet unique d'une installation sans projets.json.
// Conserver le fichier explicite tel quel (y compris les champs hors schéma).
// Un essai sans GROK_PROJETS ne doit pas embarquer le registre privé du studio.
function registre(essai) {
  const P = require('./projets');
  const source = P.fichierSeed();
  if (fs.statSync(source, { throwIfNoEntry: false })) {
    if (essai && !process.env.GROK_PROJETS && !process.env.WORKSHOP_CONFIG && !require('./installation').publique) return null;
    const seed = fs.readFileSync(source, 'utf8');
    P.lireSeed(source);
    return seed;
  }
  // lireSeed refuse notamment un GROK_PROJETS manquant. Ses lignes sont au
  // format SQLite : remettre public et alias au format du registre JSON.
  const projets = P.lireSeed(source).map(p => ({ ...p, public: !!p.public, alias: JSON.parse(p.alias) }));
  return JSON.stringify({ format: 1, projets });
}

// Un reçu privé par ensemble distinct, même si seul le registre a changé.
const sha = bytes => require('node:crypto').createHash('sha256').update(bytes).digest('hex');
function reprise(dossier, copies, seed) {
  const files = {};
  for (const b of copies) files[b.nom] = { file:path.basename(b.copie), hash:sha(fs.readFileSync(b.copie)) };
  const config = CH.donneesEssai() || process.env.GROK_TACHES_DB || process.env.GROK_CLASSEUR_DB
    ? {} : { ...CH.CONFIG };
  delete config._fichier;
  const bytes = JSON.stringify({ files, seed, config });
  const receipt = path.join(dossier, 'reprise-' + sha(bytes) + '.json');
  if (!fs.existsSync(receipt)) fs.writeFileSync(receipt, bytes, { flag:'wx', mode:0o600 });
  else if (fs.readFileSync(receipt,'utf8') !== bytes) throw Error('Invalid recovery receipt');
  return receipt;
}

function restaurer(receipt, vers) {
  if (!vers || fs.existsSync(vers)) throw Error('Choose a new recovery directory with --vers');
  const bytes = fs.readFileSync(receipt);
  if (path.basename(receipt) !== 'reprise-' + sha(bytes) + '.json') throw Error('Invalid recovery receipt');
  const { files, seed, config } = JSON.parse(bytes) || {};
  const layout = { taches:'Databases/Taches', classeur:'Databases/Classeur' };
  // Même format que les reçus à deux bases. Seules les clés connues sont
  // admises et la destination ne dépend jamais d'un chemin fourni par le reçu.
  if (!files || typeof files !== 'object' || !Object.keys(files).length || !config || typeof config !== 'object' ||
      Array.isArray(config) || typeof seed !== 'string') throw Error('Invalid recovery receipt');
  JSON.parse(seed.replace(/^\uFEFF/, ''));
  const copies = Object.entries(files).map(([name,entry]) => {
    const {file,hash} = entry || {};
    if (!Object.hasOwn(layout,name) || typeof file !== 'string' || !RE_COPIE(name).test(file)) throw Error('Invalid database path');
    const src = path.join(path.dirname(receipt),file);
    if (sha(fs.readFileSync(src)) !== hash) throw Error('Damaged backup: ' + name);
    return {src, hash, dest:path.join(vers,layout[name],name+'.db')};
  });
  fs.mkdirSync(vers);
  for (const {src,hash,dest} of copies) {
    fs.mkdirSync(path.dirname(dest), {recursive:true});
    fs.copyFileSync(src,dest,fs.constants.COPYFILE_EXCL);
    if (sha(fs.readFileSync(dest)) !== hash) throw Error('Incomplete restore');
    examiner(dest);
  }
  fs.writeFileSync(path.join(vers,'Databases/projets.json'),seed,{flag:'wx',mode:0o600});
  // Le réglage vit dans Taches, même avec le seul classeur. Tous les chemins
  // de données restent relatifs à la restauration, y compris après déplacement.
  fs.mkdirSync(path.join(vers,layout.taches), {recursive:true});
  Object.assign(config,{racine:'.',donnees:layout.taches,classeur:layout.classeur+'/classeur.db',projets:'Databases/projets.json'});
  fs.writeFileSync(path.join(vers,layout.taches,'workshop.json'),JSON.stringify(config,null,2),{flag:'wx',mode:0o600});
  return {ok:true,dossier:path.resolve(vers)};
}

function sauvegarder(opt) {
  opt = opt || {};
  const dossier = path.resolve(opt.vers || dossierDefaut());
  const essai = CH.donneesEssai() || process.env.GROK_TACHES_DB || process.env.GROK_CLASSEUR_DB;
  const seed = registre(essai);
  const L = bases().map(b => { try { return copier(b, dossier, !!opt.toujours); } catch (e) { return { nom: b.nom, source: b.fichier, etat: 'erreur', erreur: e.message }; } });
  const r = { dossier, bases:L, ok:L.every(x=>x.etat!=='erreur') };
  const copies = L.filter(x => x.copie);
  if (r.ok && copies.length && seed) {
    if (seed !== registre(essai)) throw Error('Project registry changed during backup. Retry.');
    r.reprise = reprise(dossier,copies,seed);
  } else if (r.ok && copies.length) {
    r.avertissement = 'Copies seules. Indiquez GROK_PROJETS pour inclure un registre explicite dans cet essai isolé.';
  }
  return r;
}

function cli(argv) {
  const opt = {}; let json = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--vers' && argv[i + 1]) opt.vers = argv[++i];
    else if (a === '--restaurer' && argv[i+1]) opt.restaurer=argv[++i];
    else if (a === '--toujours') opt.toujours = true;
    else if (a === '--json') json = true;
    else { console.error('usage : node sauvegarde.js [--restaurer <reprise.json>] [--vers <dossier>] [--toujours] [--json]'); return 2; }
  }
  if (opt.restaurer) {
    const result=restaurer(opt.restaurer,opt.vers);
    console.log(json ? JSON.stringify(result) : 'Workshop restored: '+result.dossier);
    return 0;
  }
  const r = sauvegarder(opt);
  if (json) console.log(JSON.stringify(r, null, 1));
  else {
    console.log('Sauvegardes : ' + r.dossier);
    if(r.reprise) console.log('Reprise : '+r.reprise);
    if(r.avertissement) console.warn(r.avertissement);
    for (const b of r.bases) {
      if (b.etat === 'copiee') console.log('  ' + b.nom + ' : copiée, ' + b.tables + ' tables, ' + b.lignes + ' lignes, ' + Math.round(b.octets / 1024) + ' Ko -> ' + path.basename(b.copie));
      else if (b.etat === 'inchangee') console.log('  ' + b.nom + ' : inchangée depuis ' + path.basename(b.copie));
      else if (b.etat === 'absente') console.log('  ' + b.nom + ' : base absente (' + b.source + ')');
      else console.log('  ' + b.nom + ' : ERREUR, ' + b.erreur);
    }
  }
  return r.ok ? 0 : 1;
}

module.exports = { sauvegarder, restaurer, bases, dossierDefaut, examiner };
if (require.main === module) process.exitCode = cli(process.argv.slice(2));
