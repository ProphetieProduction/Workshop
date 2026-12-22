'use strict';
// Remises CLI concurrentes dans une base isolée, sans horloge ni fournisseur.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const exec = require('node:util').promisify(require('node:child_process').execFile);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-unique-'));
const env = { ...process.env, GROK_DONNEES: dir, GROK_TACHES_DB: path.join(dir, 'taches.db'),
  GROK_TACHES_SANS_EXPORT: '1', GROK_PROJETS: path.join(__dirname, 'projets-essai.json') };
async function cli(...args) {
  const r = await exec(process.execPath, [path.join(__dirname, 'taches.js'), ...args, '--json'], { env });
  return JSON.parse(r.stdout);
}
const ajouter = (projet, ...args) => cli('ajouter', 'Vérifier le menu', '--de', 'steve', '--projet', projet, ...args);
async function test() {
  const base = await ajouter('utl');
  const unique = (...args) => ajouter('grok-engine', '--unique', ...args);
  const [a, b] = await Promise.all([unique(), ajouter('atelier', '--unique')]);
  assert.equal(a.id, b.id);
  assert.equal((await unique()).id, a.id);
  assert.equal((await ajouter('utl', '--unique')).id, base.id);
  assert.notEqual(a.id, base.id);
  for (const opts of [['--details', 'Clavier'], ['--verifier', 'node check.js'], ['--role', 'specialiste:tests'],
    ['--morceau', 'jeu:menu'], ['--attend', base.id], ['--priorite', 'haute']]) {
    const autre = await unique(...opts);
    assert.notEqual(autre.id, a.id);
    assert.equal((await unique(...opts)).id, autre.id);
  }
  await cli('jeter', a.id, '--qui', 'steve');
  assert.notEqual((await unique()).id, a.id);
  assert.notEqual((await ajouter('utl')).id, base.id);
  console.log('OK ajouter --unique');
}
test().finally(() => fs.rmSync(dir, { recursive: true, force: true }));
