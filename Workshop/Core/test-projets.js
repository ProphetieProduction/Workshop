// Table projects (T-000759) : semence, migration des alias, refus d'un projet inconnu, plus de projet par défaut, lecteur.
// Base et semences TEMPORAIRES (GROK_TACHES_DB, GROK_PROJETS) : la vraie taches.db n'est jamais ouverte.
//   node Workshop/Core/test-projets.js
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'projets-test-'));
const SEED0 = path.join(DIR, 'projets-ancien.json'), SEED = path.join(DIR, 'projets.json');
const ecrire = (f, L) => fs.writeFileSync(f, JSON.stringify({ format: 1, projets: L }, null, 1));
// Avant : chaque ancienne clé est un projet à part (comme les vieilles tâches de la base).
ecrire(SEED0, ['grok-engine', 'atelier', 'jeu-a', 'ancien-jeu-a', 'spacejunker'].map(cle => ({ cle, nom: cle, dossier: '.' })));
// Après : clés canoniques et alias (la semence réelle vit hors du Workshop).
ecrire(SEED, [
  { cle: 'grok-engine', nom: 'Moteur', dossier: '.', depot_git: '.', alias: ['atelier'] },
  { cle: 'jeu-a', nom: 'Jeu A', dossier: 'Jeux/Jeu-A', depot_git: 'Jeux/Jeu-A', alias: ['ancien-jeu-a'], port: 4999, jalons: 'Docs/paliers.json' },
  { cle: 'space-junker', nom: 'Space Junker', dossier: 'Jeux/Space Junker', depot_git: '.', alias: ['spacejunker'] },
  { cle: 'lore', nom: 'Lore', dossier: 'Jeux/Lore' },
]);
Object.assign(process.env, { GROK_TACHES_DB: path.join(DIR, 'taches.db'), GROK_TACHES_EXPORT: path.join(DIR, 'taches-export.json'),
  GROK_TACHES_SANS_MD: '1', GROK_DONNEES: DIR, GROK_PROJETS: SEED0 });
const T = require('./taches.js'), P = require('./projets.js');
const VRAIE = path.join(require('./chemins.js').DONNEES_DEFAUT, 'taches.db');
let ok = 0; const cas = (n, f) => { f(); ok++; console.log('ok   ' + n); };
const code = (fn, c, re) => { try { fn(); } catch (e) { if (c !== undefined) assert.strictEqual(e.code_sortie, c, e.message); if (re) assert.match(e.message, re); return e; } assert.fail('aurait dû échouer'); };
const nouvelle = (projet, titre) => T.ajouter({ projet, titre: titre || 'Tâche ' + projet, demandeur: 'steve', destinataire: 'alpha', source: 'chat' });
const parProjet = db => Object.fromEntries(db.prepare('SELECT projet, COUNT(*) AS n FROM taches GROUP BY projet').all().map(r => [r.projet, r.n]));

cas('base d\'essai seulement (jamais la vraie taches.db)', () => {
  assert.strictEqual(T.fichierBase(), path.join(DIR, 'taches.db'));
  assert.notStrictEqual(path.resolve(T.fichierBase()).toLowerCase(), VRAIE.toLowerCase());
});

// Base « d'avant » : tâches sous les anciennes clés, plus une clé que la semence ne connaît pas (déclencheurs retirés le temps de l'écrire).
let db = T.ouvrir();
for (const p of ['grok-engine', 'atelier', 'atelier', 'jeu-a', 'ancien-jeu-a', 'spacejunker']) nouvelle(p);
db.exec('DROP TRIGGER taches_projet_connu');
db.prepare("INSERT INTO taches (id, projet, titre, demandeur, source, cree, maj) VALUES ('T-ORPH', 'orphelin', 'Projet hors semence', 'steve', 'chat', 'x', 'x')").run();
db.prepare("INSERT INTO documents (doc, chemin, projets, gabarit, empreinte, maj) VALUES ('d1', 'Jeux/Jeu-A/Docs/W.md', '[\"ancien-jeu-a\",\"atelier\"]', '# W\n', 'x', 'x')").run();
const avant = db.prepare('SELECT COUNT(*) AS n FROM taches').get().n;
T.fermer();

cas('migration : alias -> clé canonique, aucune ligne perdue, projet inconnu gardé, user_version inchangé', () => {
  process.env.GROK_PROJETS = SEED;
  db = T.ouvrir();
  assert.strictEqual(db.prepare('SELECT COUNT(*) AS n FROM taches').get().n, avant);
  assert.deepStrictEqual(parProjet(db), { 'grok-engine': 3, 'jeu-a': 2, 'space-junker': 1, orphelin: 1 });
  assert.deepStrictEqual(db.prepare('SELECT cle FROM projects ORDER BY cle').all().map(r => r.cle), ['grok-engine', 'jeu-a', 'lore', 'orphelin', 'space-junker']);
  assert.strictEqual(db.prepare('SELECT nom FROM projects WHERE cle = ?').get('orphelin').nom, 'orphelin');
  assert.strictEqual(db.prepare("SELECT projets FROM documents WHERE doc = 'd1'").get().projets, '["jeu-a","grok-engine"]');
  assert.strictEqual(db.prepare('PRAGMA user_version').get().user_version, T.VERSION);
  assert.strictEqual(db.prepare('SELECT COUNT(*) AS n FROM taches WHERE projet NOT IN (SELECT cle FROM projects)').get().n, 0);
});

cas('idempotent : rouvrir ne change rien et n\'écrit rien', () => {
  assert.deepStrictEqual(P.assurer(db), { ajoutes: 0, changes: 0, migrees: 0, inconnus: [] });
  T.fermer(); db = T.ouvrir();
  assert.deepStrictEqual(parProjet(db), { 'grok-engine': 3, 'jeu-a': 2, 'space-junker': 1, orphelin: 1 });
});

cas('refus : une tâche dont le projet n\'est pas dans projects (ajouter, SQL direct, changement de projet)', () => {
  code(() => nouvelle('pas-un-projet'), 2, /projet inconnu : pas-un-projet/);
  code(() => db.prepare("INSERT INTO taches (id, projet, titre, demandeur, source, cree, maj) VALUES ('T-X', 'pas-un-projet', 't', 'steve', 'chat', 'x', 'x')").run(), undefined, /absent de la table projects/);
  const t = nouvelle('lore');
  code(() => db.prepare("UPDATE taches SET projet = 'pas-un-projet' WHERE id = ?").run(t.id), undefined, /absent de la table projects/);
  code(() => T.corriger(t.id, 'steve', null, '', 'pas-un-projet'), 2, /projet inconnu/);
  code(() => db.prepare("DELETE FROM projects WHERE cle = 'lore'").run(), undefined, /ne s'efface pas/);
});

cas('accepte une clé ou un alias connu, rangé sous la clé canonique', () => {
  assert.strictEqual(nouvelle('jeu-a').projet, 'jeu-a');
  assert.strictEqual(nouvelle('ancien-jeu-a').projet, 'jeu-a');
  assert.strictEqual(nouvelle('ATELIER').projet, 'grok-engine');
  assert.strictEqual(nouvelle('spacejunker').projet, 'space-junker');
  const t = nouvelle('grok-engine'); assert.strictEqual(T.corriger(t.id, 'steve', null, '', 'ancien-jeu-a').projet, 'jeu-a');
  assert.ok(T.liste({ projet: 'ancien-jeu-a' }).every(x => x.projet === 'jeu-a'));
});

cas('plus de projet par défaut : refus si --projet manque (ajouter, feu vert qui crée sa tâche, CLI)', () => {
  code(() => T.ajouter({ titre: 'Sans projet', demandeur: 'steve', source: 'chat' }), 2, /--projet requis/);
  code(() => T.feuVert({ sujet: 'essai:sans-projet', texte: 'Feu vert sans projet', pour: 'alpha' }), 2, /projet requis/);
  const r = require('child_process').spawnSync(process.execPath, [path.join(__dirname, 'taches.js'), 'ajouter', 'Sans projet', '--de', 'steve'], { env: process.env, encoding: 'utf8' });
  assert.strictEqual(r.status, 2, r.stderr); assert.match(r.stderr + r.stdout, /--projet requis/);
});

cas('lecteur : nom, dossier, dépôt git, port et jalons depuis la table (clé ou alias), projet d\'un chemin', () => {
  const p = P.lire(null, 'ancien-jeu-a');
  assert.deepStrictEqual([p.cle, p.nom, p.dossier, p.depot_git, p.port, p.jalons], ['jeu-a', 'Jeu A', 'Jeux/Jeu-A', 'Jeux/Jeu-A', 4999, 'Docs/paliers.json']);
  assert.strictEqual(p.chemin, path.join(P.ENGINE, 'Jeux', 'Jeu-A')); assert.strictEqual(p.depot, p.chemin);
  assert.strictEqual(p.fichier_jalons, path.join(P.ENGINE, 'Jeux', 'Jeu-A', 'Docs', 'paliers.json'));
  assert.deepStrictEqual(p.alias, ['ancien-jeu-a']);
  assert.strictEqual(P.lire(null, 'inconnu'), null);
  assert.strictEqual(P.duChemin(null, 'Jeux/Jeu-A/Docs/x.md').cle, 'jeu-a');
  const chercher = (...args) => require('node:child_process').execFileSync(process.execPath,
    [require.resolve('./projets.js'), 'chemin', ...args], { cwd: __dirname, encoding: 'utf8' }).trim();
  assert.strictEqual(chercher(), 'grok-engine');
  const contexte = JSON.parse(require('node:child_process').execFileSync(process.execPath,
    [require.resolve('./projets.js'), 'contexte'], { cwd: __dirname, encoding: 'utf8' }));
  assert.strictEqual(contexte.projet, 'grok-engine');
  assert.strictEqual(contexte.depart, path.relative(P.ENGINE, __dirname));
  assert.ok(Array.isArray(contexte.taches) && Array.isArray(contexte.bots));
  assert.ok(contexte.bots.every(b => !('webhook' in b)));
  assert.ok(contexte.taches.every(t => require('./etats.js').TACHE.VIVANTS.includes(t.etat)));
  assert.strictEqual(chercher(path.relative(__dirname, path.join(P.ENGINE, 'Jeux/Space Junker/Source'))), 'space-junker');
  assert.strictEqual(chercher(path.join(P.ENGINE, 'Jeux/Jeu-A/Docs')), 'jeu-a');
  assert.strictEqual(chercher(path.join(P.ENGINE, 'Jeux/Jeu-A-2')), 'grok-engine');
  assert.strictEqual(P.duChemin(null, 'Outils/Workshop/x.js').cle, 'grok-engine');
  assert.deepStrictEqual(P.avecPort().map(x => x.cle), ['jeu-a']);
  assert.deepStrictEqual(P.avecJalons().map(x => x.cle), ['jeu-a']);
  const L = T.projets(); assert.ok(L.some(x => x.projet === 'lore'), 'un projet sans tâche est listé');
  process.env.GROK_DEPOTS = ''; delete process.env.GROK_DEPOTS;
  assert.strictEqual(require('./verif-commit.js').depotDe('ancien-jeu-a'), null, 'dossier sans .git : rien à vérifier');
  assert.strictEqual(require('./verif-commit.js').depotDe('atelier'), P.ENGINE, 'alias -> dépôt de la clé canonique');
});

cas('semence : les semences d\'ESSAI du test se lisent (jamais celle de l\'installation) ; une semence en double est refusée', () => {
  for (const s of [SEED0, SEED]) { const l = P.lireSeed(s); assert.ok(l.length >= 1, 'au moins un projet'); assert.ok(l.every(r => r.cle && r.dossier !== undefined), 'chaque projet a une clé et un dossier'); }
  const f = path.join(DIR, 'double.json'); ecrire(f, [{ cle: 'a', nom: 'A', alias: ['b'] }, { cle: 'b', nom: 'B' }]);
  assert.throws(() => P.lireSeed(f), /vient deux fois/);
});

// ---------- La porte : inscrire un projet, écrire sa vision (le même geste pour tout le monde) ----------
const { spawnSync } = require('child_process');
const tcli = (...a) => { const r = spawnSync(process.execPath, [path.join(__dirname, 'taches.js'), ...a], { env: process.env, encoding: 'utf8' }); return { code: r.status, out: r.stdout || '', err: r.stderr || '' }; };
const seed = () => JSON.parse(fs.readFileSync(process.env.GROK_PROJETS, 'utf8'));

cas('projet ajouter : un bot inscrit un projet en un geste (semence ET base), avec sa vision ; une tâche peut y aller tout de suite', () => {
  T.fermer();
  const r = tcli('projet', 'ajouter', 'prophetie', '--nom-jeu', 'Prophétie', '--nom', 'Prophétie', '--dossier', 'Jeux/Prophetie', '--alias', 'prophecy', '--vision', 'Simuler le monde de 2030 à 2050.', '--qui', 'alpha');
  assert.strictEqual(r.code, 0, r.err); assert.match(r.out, /prophetie : Prophétie \(Jeux\/Prophetie, dépôt \.\) · chargé : aucun/); assert.match(r.out, /Vision : Simuler le monde/);
  const s = seed().projets.find(p => p.cle === 'prophetie');
  assert.deepStrictEqual([s.nom, s.dossier, s.alias, s.vision, s.inscrit_par], ['Prophétie', 'Jeux/Prophetie', ['prophecy'], 'Simuler le monde de 2030 à 2050.', 'alpha']);
  assert.strictEqual(s.depot_git, '.', 'shift left : sans --depot-git, le dépôt qui englobe le dossier est écrit à l\'inscription');
  assert.ok(seed().projets.find(p => p.cle === 'jeu-a'), 'les autres projets sont gardés');
  assert.strictEqual(P.lire(T.ouvrir(), 'prophecy').cle, 'prophetie', 'dans la base tout de suite, alias compris');
  assert.strictEqual(nouvelle('prophetie', 'Première tâche').projet, 'prophetie');
  assert.match(tcli('projets').out, /prophetie : Prophétie/);
});
cas('projet ajouter : refus clairs (clé prise ou alias pris, --nom-jeu manquant, dossier qui ne vient pas de --nom-jeu, --qui manquant) ; la semence ne bouge pas', () => {
  T.fermer();
  const avant = fs.readFileSync(process.env.GROK_PROJETS, 'utf8');
  const essai = (code, re, ...a) => { const r = tcli('projet', 'ajouter', ...a); assert.strictEqual(r.code, code, r.out + r.err); assert.match(r.err, re); };
  // Depuis T-000828, --nom-jeu donne la clé et le dossier ; ces refus gardent leur sens avec lui.
  essai(4, /déjà le projet prophetie/, 'prophetie', '--nom-jeu', 'Prophétie', '--qui', 'alpha');
  essai(4, /déjà le projet prophetie/, 'autre', '--nom-jeu', 'Autre', '--alias', 'prophecy', '--qui', 'alpha');
  essai(4, /déjà le projet jeu-a/, '--nom-jeu', 'Ancien Jeu A', '--qui', 'alpha');
  essai(2, /--nom-jeu requis/, 'neuf', '--dossier', 'X', '--qui', 'alpha');
  essai(4, /le dossier se calcule/, 'neuf', '--nom-jeu', 'Neuf', '--dossier', '../ailleurs', '--qui', 'alpha');
  essai(4, /le dossier se calcule/, 'neuf', '--nom-jeu', 'Neuf', '--dossier', 'C:/ailleurs', '--qui', 'alpha');
  essai(2, /--qui requis/, 'neuf', '--nom-jeu', 'Neuf');
  essai(2, /caractères au plus/, '--nom-jeu', 'Neuf', '--vision', 'v'.repeat(P.VISION_MAX + 1), '--qui', 'alpha');
  assert.strictEqual(fs.readFileSync(process.env.GROK_PROJETS, 'utf8'), avant, 'rien d\'écrit');
});
cas('projet depot : le propriétaire ou le chargé donne le dépôt (semence ET base) ; un chemin sans .git est refusé', () => {
  T.fermer();
  let r = tcli('projet', 'depot', 'lore', '.', '--qui', 'alpha'); assert.strictEqual(r.code, 4, r.out + r.err); assert.match(r.err, /seuls le propriétaire et le chargé/);
  r = tcli('projet', 'depot', 'lore', 'Jeux/Lore', '--qui', 'steve'); assert.strictEqual(r.code, 4, r.out + r.err); assert.match(r.err, /pas un dépôt git/);
  assert.strictEqual(seed().projets.find(p => p.cle === 'lore').depot_git, undefined, 'rien d\'écrit après un refus');
  r = tcli('projet', 'depot', 'lore', '.', '--qui', 'steve'); assert.strictEqual(r.code, 0, r.err); assert.match(r.out, /lore : Lore \(Jeux\/Lore, dépôt \.\)/);
  assert.strictEqual(seed().projets.find(p => p.cle === 'lore').depot_git, '.');
  assert.strictEqual(P.lire(T.ouvrir(), 'lore').depot, P.ENGINE);
});
cas('vision : le propriétaire ou le chargé du projet seulement ; le chargé ne s\'inscrit que sur un projet inscrit, sous sa clé', () => {
  T.fermer();
  const G = require('./genie.js');
  assert.throws(() => G.ecrireBot('vision', { role: 'charge:inconnu' }), /aucun projet « inconnu »/);
  assert.throws(() => G.ecrireBot('vision', { role: 'charge:prophecy' }), /le projet s'appelle prophetie/);
  G.ecrireBot('vision', { role: 'charge:prophetie' });
  G.ecrireBot('alpha', {});
  assert.strictEqual(P.definirVision('prophetie', 'Le but ; ce qui doit être vrai à la fin.', 'vision').vision, 'Le but ; ce qui doit être vrai à la fin.');
  assert.throws(() => P.definirVision('prophetie', 'Autre chose', 'alpha'), /seuls le propriétaire et le chargé du projet/);
  T.fermer();
  let r = tcli('projet', 'vision', 'prophetie', 'Vision', 'du', 'propriétaire', '--qui', 'steve'); assert.strictEqual(r.code, 0, r.err);
  assert.match(r.out, /chargé : vision/); assert.match(r.out, /Vision : Vision du propriétaire/);
  r = tcli('projet', 'voir', 'prophecy'); assert.strictEqual(r.code, 0, r.err); assert.match(r.out, /Vision : Vision du propriétaire/);
  assert.strictEqual(seed().projets.find(p => p.cle === 'prophetie').vision, 'Vision du propriétaire');
  r = tcli('projet', 'voir', 'nulle-part'); assert.strictEqual(r.code, 4);
  r = tcli('projet'); assert.strictEqual(r.code, 2);
});

T.fermer();
console.log('\n' + ok + ' cas, tous OK');
