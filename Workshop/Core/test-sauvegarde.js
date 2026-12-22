// Test de sauvegarde.js : bases temporaires seulement (GROK_DONNEES), jamais celles de l'installation.
//   node Workshop/Core/test-sauvegarde.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const ESSAI = fs.mkdtempSync(path.join(os.tmpdir(), 'test-sauvegarde-'));
process.env.GROK_DONNEES = ESSAI;
delete process.env.GROK_TACHES_DB; delete process.env.GROK_CLASSEUR_DB;
const S = require('./sauvegarde.js');

const ouverts = [];
function creer(nom, lignes) {
  const db = new DatabaseSync(path.join(ESSAI, nom + '.db'));
  db.exec('PRAGMA journal_mode = WAL; PRAGMA user_version = 5; CREATE TABLE t (n INTEGER PRIMARY KEY, texte TEXT NOT NULL)');
  for (let i = 0; i < lignes; i++) db.prepare('INSERT INTO t (texte) VALUES (?)').run('ligne ' + i);
  ouverts.push(db);
  return db;
}
const lire = f => { const db = new DatabaseSync(f, { readOnly: true }); try { return db.prepare('SELECT count(*) AS n FROM t').get().n; } finally { db.close(); } };
const de = (r, nom) => r.bases.find(b => b.nom === nom);

try {
  // 1. Un essai ne vise jamais les sauvegardes de l'installation.
  assert.strictEqual(S.dossierDefaut(), path.join(ESSAI, 'sauvegardes'));
  assert.deepStrictEqual(S.bases().map(b => b.fichier), [path.join(ESSAI, 'taches.db'), path.join(ESSAI, 'classeur.db')]);

  // 2. Aucune base : rien n'est copié, et ce n'est pas une erreur.
  let r = S.sauvegarder();
  assert.ok(r.ok); assert.deepStrictEqual(r.bases.map(b => b.etat), ['absente', 'absente']);

  // 3. La base reste ouverte par un « bot » : ses lignes ne sont que dans le journal WAL. La copie doit les contenir.
  const taches = creer('taches', 3);
  creer('classeur', 2);
  assert.ok(fs.statSync(path.join(ESSAI, 'taches.db-wal')).size > 0, 'le test doit laisser des écritures dans le WAL');
  r = S.sauvegarder();
  assert.ok(r.ok); assert.deepStrictEqual(r.bases.map(b => b.etat), ['copiee', 'copiee']);
  const c1 = de(r, 'taches');
  assert.strictEqual(lire(c1.copie), 3, 'les lignes du WAL sont dans la copie');
  assert.strictEqual(c1.lignes, 3); assert.strictEqual(c1.tables, 1);
  assert.strictEqual(S.examiner(c1.copie).version, 5, 'la version du schéma suit');
  assert.ok(/^taches_\d{4}-\d{2}-\d{2}_\d{6}\.db$/.test(path.basename(c1.copie)));
  assert.ok(!fs.existsSync(c1.copie + '-wal'), 'la copie est un seul fichier');
  assert.strictEqual(lire(de(r, 'classeur').copie), 2);

  // 4. Rien n'a changé : pas de nouvelle copie.
  r = S.sauvegarder();
  assert.deepStrictEqual(r.bases.map(b => b.etat), ['inchangee', 'inchangee']);
  assert.strictEqual(de(r, 'taches').copie, c1.copie);

  // 5. Une écriture dans une seule base : elle seule est recopiée, l'ancienne copie reste.
  taches.prepare('INSERT INTO t (texte) VALUES (?)').run('après la copie');
  r = S.sauvegarder();
  assert.strictEqual(de(r, 'taches').etat, 'copiee'); assert.strictEqual(de(r, 'classeur').etat, 'inchangee');
  assert.strictEqual(lire(de(r, 'taches').copie), 4);
  assert.ok(fs.existsSync(c1.copie) && lire(c1.copie) === 3, 'rien ne s\'efface');

  // 6. --toujours force une copie, même dans la même seconde, sans écraser.
  const avant = fs.readdirSync(r.dossier).length;
  r = S.sauvegarder({ toujours: true });
  assert.deepStrictEqual(r.bases.map(b => b.etat), ['copiee', 'copiee']);
  assert.strictEqual(fs.readdirSync(r.dossier).length, avant + 2);
  assert.ok(!fs.readdirSync(r.dossier).some(f => /\.tmp$/.test(f)), 'aucun brouillon ne reste');

  // 7. --vers : un autre dossier (un autre disque, dans la vraie vie).
  const ailleurs = path.join(ESSAI, 'autre-disque');
  r = S.sauvegarder({ vers: ailleurs });
  assert.strictEqual(r.dossier, ailleurs); assert.deepStrictEqual(r.bases.map(b => b.etat), ['copiee', 'copiee']);

  // The registry can change independently of both SQLite files.
  const seed = path.join(ESSAI,'projets.json');
  process.env.GROK_PROJETS = seed;
  const saveSeed = cle => fs.writeFileSync(seed,JSON.stringify({format:1,projets:[{cle,dossier:'.'}]}));
  saveSeed('first');
  const a = S.sauvegarder().reprise;
  assert.ok(a);
  assert.strictEqual(S.sauvegarder().reprise,a);
  saveSeed('second');
  const b = S.sauvegarder().reprise;
  assert.notStrictEqual(a,b);
  const target = path.join(ESSAI,'restored');
  S.restaurer(a,target);
  assert.strictEqual(lire(path.join(target,'Databases/Taches/taches.db')),4);
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(target,'Database/projets.json'))).projets[0].cle,'first');
  assert.throws(()=>S.restaurer(a,target),/new recovery/);
  fs.appendFileSync(b,' ');
  assert.throws(()=>S.restaurer(b,target+'2'),/Invalid recovery/);
  assert.ok(!fs.existsSync(target+'2'));
  delete process.env.GROK_PROJETS;

  // 8. Un fichier qui n'est pas une base : une erreur dite, pas de copie, l'autre base passe quand même.
  for (const db of ouverts.splice(0)) db.close();
  fs.writeFileSync(path.join(ESSAI, 'classeur.db'), 'ceci n\'est pas une base');
  r = S.sauvegarder({ toujours: true });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(de(r, 'classeur').etat, 'erreur'); assert.strictEqual(de(r, 'taches').etat, 'copiee');
  assert.ok(!fs.readdirSync(r.dossier).some(f => /\.tmp$/.test(f)));

  // 9. Hors essai, le dossier par défaut est configurable (réglage « sauvegardes ») et ne vise jamais Archives/ du dépôt.
  const CH = require('./chemins.js');
  const lance = env => { const e = Object.assign({}, process.env, env); delete e.GROK_DONNEES; delete e.GROK_TACHES_DB; delete e.GROK_CLASSEUR_DB; delete e.GROK_REGLAGE_SAUVEGARDES; Object.assign(e, env); return require('child_process').spawnSync(process.execPath, ['-e', "process.stdout.write(require('./sauvegarde.js').dossierDefaut())"], { cwd: __dirname, env: e, encoding: 'utf8' }).stdout.trim(); };
  const neutre = path.resolve(CH.ENGINE, '..', 'Sauvegardes');
  if (CH.CONFIG.sauvegardes === undefined) assert.strictEqual(lance({}), neutre, 'sans réglage : Sauvegardes à côté de la racine du dépôt');
  const ailleursCfg = path.join(ESSAI, 'sauvegardes-reglees');
  assert.strictEqual(lance({ GROK_REGLAGE_SAUVEGARDES: JSON.stringify(ailleursCfg) }), ailleursCfg, 'le réglage « sauvegardes » choisit le dossier');
  assert.ok(!lance({}).startsWith(path.join(CH.ENGINE, 'Archives')), 'jamais dans Archives/');
  console.log('test-sauvegarde : ok');
} finally {
  for (const db of ouverts) { try { db.close(); } catch (e) { /* déjà fermée */ } }
  fs.rmSync(ESSAI, { recursive: true, force: true });
}
