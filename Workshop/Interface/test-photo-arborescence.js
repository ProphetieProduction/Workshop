// Test : la photo s'enrichit à la source (enregistrer / ajouter-nouveaux) ;
// les essais Outils/Workshop/tmp-* ne sont jamais inscrits (l'observateur doit les voir).
// Tout est dans %TEMP% (PHOTO_RACINE, PHOTO_SORTIE).
//   node Outils/Workshop/accueil/test-photo-arborescence.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const T = fs.mkdtempSync(path.join(os.tmpdir(), 'test-photo-'));
const RAC = path.join(T, 'racine');
const SORTIE = path.join(T, 'arborescence.json');
const cli = path.join(__dirname, 'photo-arborescence.js');
const env = Object.assign({}, process.env, { PHOTO_RACINE: RAC, PHOTO_SORTIE: SORTIE });

function run(args) {
  const r = spawnSync(process.execPath, [cli].concat(args), { env, encoding: 'utf8' });
  return r;
}
function photo() { return JSON.parse(fs.readFileSync(SORTIE, 'utf8')); }
function mkdir(r) { fs.mkdirSync(path.join(RAC, r), { recursive: true }); }

mkdir('Catalogue');
mkdir('Catalog/Sounds');
mkdir('Outils');
mkdir('Outils/Workshop');
mkdir('Outils/Workshop/tmp-essai-local');
fs.writeFileSync(path.join(RAC, 'Catalogue', 'keep.txt'), 'x');

let r = run([]);
assert.strictEqual(r.status, 0, 'première photo : ' + r.stderr);
let P = photo();
assert.ok(P.dossiers.includes('Catalogue') && P.dossiers.includes('Catalog/Sounds'), 'dossiers officiels photographiés');
assert.ok(P.dossiers.includes('Outils/Workshop'), 'Outils/Workshop photographié');
assert.ok(!P.dossiers.some(d => /tmp-essai-local/.test(d)), 'tmp-* absent de la photo : ' + JSON.stringify(P.dossiers));
const exclus = [].concat(...Object.values(P.exclus || {}));
assert.ok(!exclus.some(x => /tmp-\*/.test(x) || /tmp-essai/.test(x)), 'tmp-* ne doit pas passer dans exclus (l\'observateur doit le voir) : ' + JSON.stringify(exclus));

r = run([]);
assert.strictEqual(r.status, 2, 'sans --remplacer, refuse si la photo existe : ' + r.stderr);

mkdir('Catalog/Sounds/SFX');
mkdir('Catalog/Sounds/SFX/Armes');
mkdir('Outils/Workshop/tmp-autre');
mkdir('nouveau-sommet');
r = run(['--ajouter-nouveaux']);
assert.strictEqual(r.status, 0, 'ajouter-nouveaux : ' + r.stderr + r.stdout);
P = photo();
assert.ok(P.dossiers.includes('Catalog/Sounds/SFX'), 'Bruitages inscrit par le ménage');
assert.ok(P.dossiers.includes('Catalog/Sounds/SFX/Armes'), 'sous-dossier inscrit');
assert.ok(!P.dossiers.some(d => /tmp-autre|tmp-essai-local/.test(d)), 'essais toujours absents après ménage');
assert.ok(!P.dossiers.includes('nouveau-sommet'), 'un dossier à la racine, sans parent déjà photographié, n\'est pas ajouté tout seul : ' + JSON.stringify(P.dossiers.filter(d => d === 'nouveau-sommet')));

mkdir('Catalog/Characters/Cast/Jerk');
r = run(['--enregistrer', 'Catalog/Characters/Cast/Jerk']);
assert.strictEqual(r.status, 0, 'enregistrer : ' + r.stderr + r.stdout);
P = photo();
assert.ok(P.dossiers.includes('Catalog/Characters'), 'parents inscrits');
assert.ok(P.dossiers.includes('Catalog/Characters/Cast/Jerk'), 'article inscrit');

r = run(['--enregistrer', path.join(RAC, 'Outils', 'Workshop', 'tmp-essai-local')]);
assert.strictEqual(r.status, 0, 'enregistrer un essai ne doit pas échouer : ' + r.stderr);
P = photo();
assert.ok(!P.dossiers.some(d => /tmp-essai-local/.test(d)), 'enregistrer refuse d\'inscrire un essai tmp-*');

P.dossiers.push('Outils/Workshop/tmp-pollution');
fs.writeFileSync(SORTIE, JSON.stringify(P, null, 1) + '\n');
r = run(['--retirer-essais']);
assert.strictEqual(r.status, 0, r.stderr + r.stdout);
P = photo();
assert.ok(!P.dossiers.some(d => /tmp-pollution/.test(d)), 'retirer-essais enlève les essais déjà inscrits par erreur');

console.log('ok   photo : enregistrer et ajouter-nouveaux inscrivent les dossiers officiels ; tmp-* reste hors photo et hors exclus');
console.log('test-photo-arborescence : OK');
try { fs.rmSync(T, { recursive: true, force: true }); } catch (e) { /* tant pis */ }
