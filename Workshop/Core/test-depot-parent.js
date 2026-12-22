// Shift left (Fabrication) : un sous-projet inscrit sans depot_git (ex. Jeux/PICO-Space-Program) se prouve dans le dépôt qui
// englobe son dossier, pour tous les ouvriers (pas seulement Codex) ; sans aucun dépôt vérifiable, la Fabrication est refusée à la création.
// Base, semence et dépôt git TEMPORAIRES : aucun vrai dépôt n'est touché.
//   node Workshop/Core/test-depot-parent.js
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const { execFileSync } = require('child_process');
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'depot-parent-'));
const DEPOT = path.join(DIR, 'depot'), SEED = path.join(DIR, 'projets.json');
fs.mkdirSync(path.join(DEPOT, 'Jeux', 'Sous'), { recursive: true });
fs.writeFileSync(SEED, JSON.stringify({ format: 1, projets: [
  { cle: 'grok-engine', nom: 'Moteur', dossier: '.', depot_git: '.' },
  { cle: 'sous', nom: 'Sous-projet', dossier: 'Jeux/Sous' },
] }));
const DEPOTS = JSON.stringify({ 'grok-engine': DEPOT });
Object.assign(process.env, { GROK_TACHES_DB: path.join(DIR, 'taches.db'), GROK_TACHES_EXPORT: path.join(DIR, 'export.json'), GROK_TACHES_SANS_MD: '1',
  GROK_TACHES_SANS_EXPORT: '1', GROK_DONNEES: DIR, GROK_PROJETS: SEED, GROK_TACHES_GIT: '1', GROK_DEPOTS: DEPOTS });
const git = (...a) => execFileSync('git', ['-C', DEPOT, '-c', 'user.name=Essai', '-c', 'user.email=essai@example.com', ...a], { encoding: 'utf8', windowsHide: true });
git('init', '-q'); fs.writeFileSync(path.join(DEPOT, 'a.txt'), '0'); git('add', '.'); git('commit', '-q', '-m', 'avant');
const T = require('./taches.js'), V = require('./verif-commit.js');
require('./genie.js').ecrireBot('sony', { role: 'specialiste:sony' });
let ok = 0; const cas = (n, f) => { f(); ok++; console.log('ok   ' + n); };
const nouvelle = (titre, o) => T.ajouter(Object.assign({ projet: 'sous', titre, demandeur: 'steve', destinataire: 'sony', source: 'chat' }, o || {}));
const dodo = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
try {
  cas('depotEnglobant : le premier .git en remontant, jamais hors de la racine', () => {
    assert.strictEqual(V.depotEnglobant(path.join(DEPOT, 'Jeux', 'Sous'), DEPOT), DEPOT);
    assert.strictEqual(V.depotEnglobant(path.join(DEPOT, 'Jeux', 'Pas-encore-cree'), DEPOT), DEPOT, 'le dossier peut ne pas exister encore');
    assert.strictEqual(V.depotEnglobant(DIR, DEPOT), null, 'hors de la racine');
    assert.strictEqual(V.depotEnglobant(path.join(DIR, 'ailleurs'), path.join(DIR, 'ailleurs')), null, 'aucun .git');
  });
  cas('depotParent : sous-projet sans depot_git -> le dépôt qui l\'englobe ; depotDe reste null', () => {
    assert.strictEqual(V.depotDe('sous'), null);
    assert.strictEqual(V.depotParent('sous'), DEPOT);
    assert.strictEqual(V.depotParent('grok-engine'), null, 'un projet qui a son depot_git ne passe pas par le repli');
  });
  cas('Fabrication d\'un ouvrier non-Codex sur le sous-projet : le dépôt parent est vérifié (plus de « Fabrication exige un dépôt Git vérifiable »)', () => {
    const t = nouvelle('Modèle 3D de caisse', { livrable: 'fabrication' });
    T.changer(t.id, 'prendre', 'sony');
    let e; try { T.changer(t.id, 'finir', 'sony', 'livré'); } catch (x) { e = x; }
    assert.ok(e, 'sans commit, finir est refusé');
    assert.doesNotMatch(e.message, /Fabrication exige un dépôt Git vérifiable/);
    assert.match(e.message, /ne cite/);
    dodo(1100);
    fs.writeFileSync(path.join(DEPOT, 'Jeux', 'Sous', 'recette.txt'), 'pas une recette'); git('add', '.'); git('commit', '-q', '-m', t.id + ' caisse');
    assert.strictEqual(T.changer(t.id, 'finir', 'sony', 'livré').etat, 'finie', 'modèle propre au jeu : le commit qui cite la tâche suffit, sans Tools/Props');
  });
  cas('Catalogue : une Fabrication qui vise Catalog/ exige toujours Tools/Props/<nom>/parts.json, même hors de grok-engine', () => {
    const t = nouvelle('Modèle 3D de banc', { livrable: 'fabrication', details: 'Publier dans Catalog/Props' });
    T.changer(t.id, 'prendre', 'sony'); dodo(1100);
    fs.writeFileSync(path.join(DEPOT, 'Jeux', 'Sous', 'banc.txt'), 'x'); git('add', '.'); git('commit', '-q', '-m', t.id + ' banc');
    let f; try { T.changer(t.id, 'finir', 'sony', 'livré'); } catch (x) { f = x; }
    assert.ok(f); assert.match(f.message, /parts\.json/);
    assert.strictEqual(T.voir(t.id).tache.etat, 'en-cours');
    T.changer(t.id, 'liberer', 'sony');
  });
  cas('une tâche standard du sous-projet ne change pas : rien à vérifier sans depot_git', () => {
    const s = nouvelle('Écrire la fiche'); T.changer(s.id, 'prendre', 'sony');
    assert.strictEqual(T.changer(s.id, 'finir', 'sony', 'ok').etat, 'finie');
  });
  cas('shift left : sans aucun dépôt vérifiable, la Fabrication est refusée à la création (code 4), pas au « finir »', () => {
    process.env.GROK_DEPOTS = JSON.stringify({});
    let e; try { nouvelle('Modèle 3D de plante', { livrable: 'fabrication' }); } catch (x) { e = x; }
    process.env.GROK_DEPOTS = DEPOTS;
    assert.ok(e, 'refus attendu'); assert.strictEqual(e.code_sortie, 4); assert.match(e.message, /aucun dépôt Git vérifiable/);
    assert.ok(nouvelle('Modèle 3D de plante', { livrable: 'fabrication' }).id, 'avec le dépôt parent, la création passe');
  });
  console.log(ok + ' cas OK');
} finally { T.fermer(); fs.rmSync(DIR, { recursive: true, force: true }); }

