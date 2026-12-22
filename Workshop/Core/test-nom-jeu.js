// T-000828 Shift Left : le vrai nom du jeu et game.manifest.json dès « projet ajouter ».
// Prouve : refus sans --nom-jeu ; refus d'un nom contenant jam ou space-program ; acceptation avec --nom-confirme --qui steve
// (tracée) ; clé, dossier et dépôt calculés depuis --nom-jeu, jamais depuis l'événement ; génération et vérification de
// game.manifest.json (appliquer / verifier) ; porte d'entrée Unity/GitHub ; changement de dépôt ; contrôle au « finir » ;
// projets déjà inscrits sans manifeste non touchés.
// Base, semence et dossiers TEMPORAIRES (GROK_TACHES_DB, GROK_PROJETS, GROK_DONNEES) : rien n'est écrit dans le vrai Grok_Engine.
//   node Workshop/Core/test-nom-jeu.js
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { execFileSync, spawnSync } = require('child_process');

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'nom-jeu-test-'));
const SEED = path.join(DIR, 'projets.json');
fs.writeFileSync(SEED, JSON.stringify({ format: 1, projets: [
  { cle: 'grok-engine', nom: 'Grok Engine', dossier: '.', depot_git: '.' },
  { cle: 'pico', nom: 'PICO Space Program', dossier: 'Jeux/PICO-Space-Program', depot_git: '.', alias: ['pico-space-program'] },
  { cle: 'mars-lfg', nom: 'Mars LFG', dossier: 'Productions/Games/Mars LFG', depot_git: '.', alias: ['megajam2026'] },
] }, null, 1));
Object.assign(process.env, { GROK_TACHES_DB: path.join(DIR, 'taches.db'), GROK_TACHES_EXPORT: path.join(DIR, 'export.json'), GROK_TACHES_SANS_MD: '1',
  GROK_DONNEES: DIR, GROK_PROJETS: SEED });
const T = require('./taches.js'), P = require('./projets.js'), NJ = require('./nom-jeu.js');
for (const b of ['alpha']) require('./genie.js').ecrireBot(b, { role: 'specialiste:' + b });
const cli = (f, ...a) => { const r = spawnSync(process.execPath, [path.join(__dirname, f), ...a], { env: process.env, encoding: 'utf8' }); return { code: r.status, out: r.stdout || '', err: r.stderr || '' }; };
const tcli = (...a) => cli('taches.js', ...a);
const ncli = (...a) => cli('nom-jeu.js', ...a);
const seed = () => JSON.parse(fs.readFileSync(SEED, 'utf8'));
const manifeste = d => JSON.parse(fs.readFileSync(path.join(DIR, d, 'game.manifest.json'), 'utf8'));
let ok = 0; const cas = (n, f) => { f(); ok++; console.log('ok   ' + n); };
const refusCli = (code, re, ...a) => { const r = tcli('projet', 'ajouter', ...a); assert.strictEqual(r.code, code, r.out + r.err); assert.match(r.err, re); return r; };

cas('calculs : slug, dossier Jeux/<Nom-Du-Jeu>, identifiant, dépôt, mots de concours', () => {
  assert.strictEqual(NJ.slugDe('Station Invaders'), 'station-invaders');
  assert.strictEqual(NJ.slugDe('Prophétie'), 'prophetie');
  assert.strictEqual(NJ.nomDossierDe('Station Invaders'), 'Station-Invaders');
  assert.strictEqual(NJ.identifiantDe('station-invaders'), 'com.prophetieproduction.stationinvaders');
  assert.strictEqual(NJ.depotDe('station-invaders'), 'ProphetieProduction/station-invaders');
  for (const v of ['Mega Jam', 'megajam2026', 'mega-jam', 'Game Jam', 'gamejam', 'Hackathon', 'Contest', 'Concours', 'Space Program', 'Programme', 'Event'])
    assert.ok(NJ.motsConcours({ x: v }).length, v);
  assert.strictEqual(NJ.motsConcours({ x: 'Station Invaders' }).length, 0);
  assert.strictEqual(path.resolve(NJ.racine()), path.resolve(DIR), 'essais : dossiers sous le dossier temporaire');
});

cas('refus sans --nom-jeu, rien d\'écrit', () => {
  const avant = fs.readFileSync(SEED, 'utf8');
  refusCli(2, /--nom-jeu requis/, 'station-invaders', '--nom', 'Station Invaders', '--dossier', 'Jeux/Station-Invaders', '--qui', 'alpha');
  refusCli(2, /--nom-jeu requis/, '--evenement', 'PICO Space Program', '--qui', 'alpha');
  assert.strictEqual(fs.readFileSync(SEED, 'utf8'), avant);
});

cas('refus d\'un nom contenant jam ou space-program (nom, clé, événement utilisé comme nom), message demandant le vrai nom', () => {
  const avant = fs.readFileSync(SEED, 'utf8');
  refusCli(4, /nom de concours refusé.*vrai nom du jeu/s, '--nom-jeu', 'Mega Jam 2026', '--qui', 'alpha');
  refusCli(4, /nom de concours refusé/, '--nom-jeu', 'PICO Space Program', '--evenement', 'PICO Space Program', '--qui', 'alpha');
  refusCli(4, /la clé se calcule.*mot de concours/s, 'pico-space-program', '--nom-jeu', 'Station Invaders', '--qui', 'alpha');
  refusCli(4, /le dossier se calcule/, '--nom-jeu', 'Station Invaders', '--dossier', 'Jeux/PICO-Space-Program', '--qui', 'alpha');
  refusCli(4, /--nom « MegaJam » diffère/, '--nom-jeu', 'Mars LFG', '--nom', 'MegaJam', '--qui', 'alpha');
  refusCli(4, /nom de concours refusé/, '--nom-jeu', 'Galaxy Hackathon', '--qui', 'alpha');
  assert.strictEqual(fs.readFileSync(SEED, 'utf8'), avant);
  assert.ok(!fs.existsSync(path.join(DIR, 'Jeux', 'Mega-Jam-2026')));
});

cas('dérogation : --nom-confirme seulement par Steve, tracée dans game.manifest.json et la semence', () => {
  refusCli(4, /seul Steve/, '--nom-jeu', 'Orbital Jam', '--nom-confirme', '--qui', 'alpha');
  const r = tcli('projet', 'ajouter', '--nom-jeu', 'Orbital Jam', '--nom-confirme', '--qui', 'steve');
  assert.strictEqual(r.code, 0, r.err);
  const m = manifeste('Jeux/Orbital-Jam');
  assert.strictEqual(m.derogation.qui, 'steve');
  assert.ok(m.historique.some(h => h.action === 'nom-confirme' && h.qui === 'steve'));
  assert.strictEqual(seed().projets.find(p => p.cle === 'orbital-jam').nom_confirme.qui, 'steve');
  // Retrait de ce projet d'essai pour la suite : il ne sert qu'à prouver la dérogation.
  const s = seed(); s.projets = s.projets.filter(p => p.cle !== 'orbital-jam'); fs.writeFileSync(SEED, JSON.stringify(s, null, 1));
  fs.rmSync(path.join(DIR, 'Jeux', 'Orbital-Jam'), { recursive: true, force: true });
  T.fermer();
});

cas('acceptation : clé, dossier et dépôt viennent de --nom-jeu, jamais de l\'événement ; manifeste écrit', () => {
  T.fermer();
  const r = tcli('projet', 'ajouter', '--nom-jeu', 'Station Invaders', '--evenement', 'PICO Space Program', '--qui', 'arthur');
  assert.strictEqual(r.code, 0, r.err);
  assert.match(r.out, /station-invaders : Station Invaders \(Jeux\/Station-Invaders, dépôt \.\)/);
  const s = seed().projets.find(p => p.cle === 'station-invaders');
  assert.deepStrictEqual([s.nom, s.dossier, s.nom_jeu, s.evenement], ['Station Invaders', 'Jeux/Station-Invaders', 'Station Invaders', 'PICO Space Program']);
  const m = manifeste('Jeux/Station-Invaders');
  assert.deepStrictEqual([m.nom_jeu, m.slug, m.societe, m.identifiant, m.depot, m.evenement, m.dossier, m.cle],
    ['Station Invaders', 'station-invaders', 'Prophetie Production', 'com.prophetieproduction.stationinvaders', 'ProphetieProduction/station-invaders', 'PICO Space Program', 'Jeux/Station-Invaders', 'station-invaders']);
  assert.strictEqual(m.derogation, null);
  assert.ok(!JSON.stringify(seed()).includes('"cle": "pico-space-program"'));
});

cas('projets déjà inscrits (pico, mars-lfg) : sans manifeste, rien ne change et verifier le dit sans rien casser', () => {
  assert.strictEqual(P.lire(T.ouvrir(), 'pico').nom, 'PICO Space Program');
  const r = ncli('verifier', 'pico'); assert.strictEqual(r.code, 4); assert.match(r.err, /aucun game\.manifest\.json/);
  assert.strictEqual(NJ.controleFinir('pico'), null);
  assert.strictEqual(NJ.controleFinir('mars-lfg'), null);
});

cas('porte d\'entrée : pas de projet Unity ni de dépôt GitHub sans manifeste validé', () => {
  let r = ncli('porte', 'pico', '--pour', 'unity'); assert.strictEqual(r.code, 4); assert.match(r.err, /projet Unity refusé|n'a pas de game\.manifest\.json/);
  r = ncli('porte', 'pico', '--pour', 'github'); assert.strictEqual(r.code, 4); assert.match(r.err, /dépôt GitHub/);
  r = ncli('porte', 'station-invaders', '--pour', 'github'); assert.strictEqual(r.code, 0, r.err); assert.match(r.out, /ProphetieProduction\/station-invaders/);
});

cas('appliquer / verifier : ProjectSettings.asset (Unity), README.md et dépôt suivent le manifeste', () => {
  const d = path.join(DIR, 'Jeux', 'Station-Invaders');
  fs.mkdirSync(path.join(d, 'Unity', 'ProjectSettings'), { recursive: true });
  fs.writeFileSync(path.join(d, 'Unity', 'ProjectSettings', 'ProjectSettings.asset'), 'PlayerSettings:\n  companyName: DefaultCompany\n  productName: PICO Space Program\n  applicationIdentifier:\n    Android: com.DefaultCompany.x\n    Standalone: x\n');
  fs.writeFileSync(path.join(d, 'README.md'), '# PICO Space Program\n\nTexte.\n');
  let r = ncli('verifier', 'station-invaders'); assert.strictEqual(r.code, 4); assert.match(r.err, /productName = « PICO Space Program »/); assert.match(r.err, /README\.md : titre/);
  r = ncli('porte', 'station-invaders', '--pour', 'unity'); assert.strictEqual(r.code, 4, 'porte fermée tant que Unity ne suit pas le manifeste');
  r = ncli('appliquer', 'station-invaders'); assert.strictEqual(r.code, 0, r.out + r.err);
  const u = fs.readFileSync(path.join(d, 'Unity', 'ProjectSettings', 'ProjectSettings.asset'), 'utf8');
  assert.match(u, /companyName: Prophetie Production/); assert.match(u, /productName: Station Invaders/); assert.match(u, /Android: com\.prophetieproduction\.stationinvaders/);
  assert.match(fs.readFileSync(path.join(d, 'README.md'), 'utf8'), /^# Station Invaders\n\nTexte\.\n$/);
  // dépôt propre au projet dont origin porte un nom de concours
  const g = (...a) => execFileSync('git', ['-C', d, '-c', 'user.name=Essai', '-c', 'user.email=essai@example.com', ...a], { encoding: 'utf8', windowsHide: true });
  g('init', '-q'); g('remote', 'add', 'origin', 'https://github.com/ProphetieProduction/pico-space-program.git');
  r = ncli('verifier', 'station-invaders'); assert.strictEqual(r.code, 4); assert.match(r.err, /dépôt origin/);
  r = ncli('appliquer', 'station-invaders'); assert.strictEqual(r.code, 0, r.out + r.err);
  assert.match(g('remote', 'get-url', 'origin'), /ProphetieProduction\/station-invaders\.git/);
  r = ncli('verifier', 'station-invaders'); assert.strictEqual(r.code, 0, r.err); assert.match(r.out, /Station Invaders/);
});

cas('manifeste altéré : nom de concours sans dérogation détecté', () => {
  const f = path.join(DIR, 'Jeux', 'Station-Invaders', 'game.manifest.json');
  const avant = fs.readFileSync(f, 'utf8');
  const m = JSON.parse(avant); m.nom_jeu = 'PICO Space Program'; fs.writeFileSync(f, JSON.stringify(m));
  const r = ncli('verifier', 'station-invaders'); assert.strictEqual(r.code, 4); assert.match(r.err, /nom de concours refusé/);
  fs.writeFileSync(f, avant);
  assert.strictEqual(ncli('verifier', 'station-invaders').code, 0);
});

cas('changement ultérieur de dépôt : nom de concours refusé (même pour un projet déjà inscrit), dérogation Steve tracée', () => {
  T.fermer();
  let r = tcli('projet', 'depot', 'pico', 'Jeux/PICO-Space-Program', '--qui', 'steve'); assert.strictEqual(r.code, 4, r.out + r.err); assert.match(r.err, /nom de concours refusé/);
  assert.strictEqual(seed().projets.find(p => p.cle === 'pico').depot_git, '.', 'rien d\'écrit après un refus');
  r = tcli('projet', 'depot', 'pico', 'Jeux/MegaJam2026', '--qui', 'arthur', '--nom-confirme'); assert.strictEqual(r.code, 4, r.out + r.err);
  r = tcli('projet', 'depot', 'station-invaders', 'Jeux/Station-Invaders-jam', '--qui', 'steve', '--nom-confirme'); assert.strictEqual(r.code, 4, r.out + r.err); assert.match(r.err, /pas un dépôt git/, 'dérogation acceptée, le chemin est ensuite vérifié');
  assert.ok(manifeste('Jeux/Station-Invaders').historique.some(h => h.action === 'nom-confirme' && h.qui === 'steve' && /dépôt/.test(h.note)), 'dérogation tracée dans le manifeste');
  r = tcli('projet', 'depot', 'pico', '.', '--qui', 'steve'); assert.strictEqual(r.code, 0, r.err);
});
cas('contrôle au « finir » : refusé si le projet à manifeste ne vérifie plus, accepté sinon', () => {
  T.fermer();
  const t = T.ajouter({ projet: 'station-invaders', titre: 'Tâche du jeu', demandeur: 'steve', destinataire: 'alpha', source: 'chat', preuve: T.lirePreuve({ 'sans-code': 'oui' }) });
  T.changer(t.id, 'prendre', 'alpha');
  const rd = path.join(DIR, 'Jeux', 'Station-Invaders', 'README.md');
  fs.writeFileSync(rd, '# PICO Space Program\n');
  const r = cli('genie.js', 'finir', t.id, '--qui', 'alpha', 'fait');
  assert.strictEqual(r.code, 4, r.out + r.err); assert.match(r.err, /nom du jeu du projet station-invaders n'est pas vérifié/);
  assert.strictEqual(T.voir(t.id).tache.etat, 'en-cours');
  assert.strictEqual(ncli('appliquer', 'station-invaders').code, 0);
  assert.strictEqual(T.changer(t.id, 'finir', 'alpha', 'fait').etat, 'finie');
  // un projet sans manifeste (pico) finit comme avant
  const u = T.ajouter({ projet: 'pico', titre: 'Tâche pico', demandeur: 'steve', destinataire: 'alpha', source: 'chat', preuve: T.lirePreuve({ 'sans-code': 'oui' }) });
  T.changer(u.id, 'prendre', 'alpha');
  assert.strictEqual(T.changer(u.id, 'finir', 'alpha', 'ok').etat, 'finie');
});

cas('alias : un alias de concours est refusé comme la clé (pico-space-program, megajam2026), rien d\'écrit', () => {
  T.fermer();
  const avant = fs.readFileSync(SEED, 'utf8');
  refusCli(4, /nom de concours refusé[\s\S]*alias « pico-space-program »/, '--nom-jeu', 'Station Invaders Deux', '--alias', 'pico-space-program,megajam2026', '--qui', 'alpha');
  refusCli(4, /nom de concours refusé/, '--nom-jeu', 'Station Invaders Deux', '--alias', 'megajam2026', '--qui', 'alpha');
  refusCli(4, /seul Steve/, '--nom-jeu', 'Station Invaders Deux', '--alias', 'megajam2026', '--nom-confirme', '--qui', 'alpha');
  assert.strictEqual(fs.readFileSync(SEED, 'utf8'), avant);
  assert.ok(!fs.existsSync(path.join(DIR, 'Jeux', 'Station-Invaders-Deux')));
  // alias sans mot de concours : toujours accepté
  let r = tcli('projet', 'ajouter', '--nom-jeu', 'Station Invaders Deux', '--alias', 'station-invaders-2', '--qui', 'alpha');
  assert.strictEqual(r.code, 0, r.err);
  const s = seed(); s.projets = s.projets.filter(p => p.cle !== 'station-invaders-deux'); fs.writeFileSync(SEED, JSON.stringify(s, null, 1));
  fs.rmSync(path.join(DIR, 'Jeux', 'Station-Invaders-Deux'), { recursive: true, force: true });
  T.fermer();
});

cas('alias de concours : dérogation de Steve acceptée et tracée dans game.manifest.json', () => {
  T.fermer();
  const r = tcli('projet', 'ajouter', '--nom-jeu', 'Station Invaders Trois', '--alias', 'megajam2026-bis', '--nom-confirme', '--qui', 'steve');
  assert.strictEqual(r.code, 0, r.err);
  const m = manifeste('Jeux/Station-Invaders-Trois');
  assert.strictEqual(m.derogation.qui, 'steve');
  assert.ok(m.derogation.mots.some(x => /megajam2026-bis/.test(x)), JSON.stringify(m.derogation));
  const s = seed(); s.projets = s.projets.filter(p => p.cle !== 'station-invaders-trois'); fs.writeFileSync(SEED, JSON.stringify(s, null, 1));
  fs.rmSync(path.join(DIR, 'Jeux', 'Station-Invaders-Trois'), { recursive: true, force: true });
  T.fermer();
});

cas('projet déjà inscrit (pico) : manifeste créé sans renommer le dossier, puis porte et verifier passent', () => {
  T.fermer();
  const d = path.join(DIR, 'Jeux', 'PICO-Space-Program');
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'README.md'), '# Station Invaders\n\n*PICO Space Program*\n');
  let r = ncli('depot-github', 'pico', '--qui', 'alpha');
  assert.strictEqual(r.code, 4, r.out + r.err); assert.match(r.err, /dépôt GitHub refusé/);
  assert.ok(!fs.existsSync(path.join(d, '.git')), 'aucun dépôt créé quand la porte refuse');
  r = ncli('manifeste', 'pico', '--qui', 'alpha'); assert.strictEqual(r.code, 2); assert.match(r.err, /--nom-jeu requis/);
  r = ncli('manifeste', 'pico', '--nom-jeu', 'PICO Space Program', '--qui', 'alpha'); assert.strictEqual(r.code, 4); assert.match(r.err, /nom de concours refusé/);
  assert.ok(!fs.existsSync(path.join(d, 'game.manifest.json')));
  r = ncli('manifeste', 'pico', '--nom-jeu', 'Station Invaders', '--evenement', 'PICO Space Program', '--qui', 'arthur');
  assert.strictEqual(r.code, 0, r.out + r.err);
  const m = manifeste('Jeux/PICO-Space-Program');
  assert.deepStrictEqual([m.cle, m.nom_jeu, m.slug, m.depot, m.identifiant, m.dossier, m.adopte, m.evenement],
    ['pico', 'Station Invaders', 'station-invaders', 'ProphetieProduction/station-invaders', 'com.prophetieproduction.stationinvaders', 'Jeux/PICO-Space-Program', true, 'PICO Space Program']);
  assert.ok(fs.existsSync(d), 'dossier hérité conservé');
  assert.strictEqual(seed().projets.find(p => p.cle === 'pico').dossier, 'Jeux/PICO-Space-Program');
  r = ncli('verifier', 'pico'); assert.strictEqual(r.code, 0, r.out + r.err);
  r = ncli('porte', 'pico', '--pour', 'github'); assert.strictEqual(r.code, 0, r.out + r.err); assert.match(r.out, /ProphetieProduction\/station-invaders/);
  r = ncli('manifeste', 'pico', '--nom-jeu', 'Station Invaders', '--qui', 'arthur'); assert.strictEqual(r.code, 4); assert.match(r.err, /existe déjà/);
});

cas('dépôt GitHub : depot-github passe la porte et crée ProphetieProduction/<slug du manifeste>, jamais un nom choisi', () => {
  T.fermer();
  const journal = path.join(DIR, 'gh-args.txt');
  const faux = path.join(DIR, 'faux-gh.js');
  fs.writeFileSync(faux, 'require("fs").appendFileSync(' + JSON.stringify(journal) + ', process.argv.slice(2).join(" ") + String.fromCharCode(10));\n');
  const env = Object.assign({}, process.env, { GROK_GH: faux });
  const lancer = (...a) => { const x = spawnSync(process.execPath, [path.join(__dirname, 'nom-jeu.js'), ...a], { env, encoding: 'utf8' }); return { code: x.status, out: x.stdout || '', err: x.stderr || '' }; };
  let r = lancer('depot-github', 'pico', 'pico-space-program', '--qui', 'steve');
  assert.strictEqual(r.code, 4, r.out + r.err); assert.match(r.err, /nom du dépôt vient du game\.manifest\.json/);
  assert.ok(!fs.existsSync(journal), 'gh jamais appelé avec un nom choisi');
  r = lancer('depot-github', 'mars-lfg', '--qui', 'steve');
  assert.strictEqual(r.code, 4, r.out + r.err); assert.match(r.err, /n'a pas de game\.manifest\.json/);
  assert.ok(!fs.existsSync(journal), 'gh jamais appelé sans manifeste');
  r = lancer('depot-github', 'pico', '--qui', 'steve');
  assert.strictEqual(r.code, 0, r.out + r.err);
  const appels = fs.readFileSync(journal, 'utf8');
  assert.match(appels, /repo create ProphetieProduction\/station-invaders --public --source \. --remote origin/);
  assert.doesNotMatch(appels, /pico-space-program|chosen-name/);
  const d = path.join(DIR, 'Jeux', 'PICO-Space-Program');
  assert.ok(fs.existsSync(path.join(d, '.git')), 'dépôt propre au projet initialisé');
  assert.ok(manifeste('Jeux/PICO-Space-Program').historique.some(h => h.action === 'depot-github' && /station-invaders/.test(h.note)));
});

cas('procédure du dépôt de Station Invaders : passe par depot-github, plus de nom choisi', () => {
  const doc = fs.readFileSync(path.join(__dirname, '..', '..', 'Jeux', 'PICO-Space-Program', 'Docs', 'REPOSITORY.md'), 'utf8');
  assert.match(doc, /node Workshop\/Core\/nom-jeu\.js depot-github pico/);
  assert.doesNotMatch(doc, /<chosen-name>/);
  assert.doesNotMatch(doc, /^gh repo create/m);
});

console.log(ok + ' cas, tous OK');
