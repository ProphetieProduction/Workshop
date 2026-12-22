// Test du chargeur de postes.js (accueil/postes-fichier.js) : WORKSHOP_POSTES, puis la disposition de l'installation (Database/Taches/postes.js
// ou la clé « postes »), puis la disposition neutre du programme. Configs et dispositions d'ESSAI dans un dossier temporaire.
//   node Outils/Workshop/accueil/test-postes-fichier.js
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
const t = fs.mkdtempSync(path.join(os.tmpdir(), 'postes-fichier-'));
const NEUTRE = path.join(__dirname, 'postes.js');
const run = (cfg, extra) => {
  const env = Object.assign({}, process.env); delete env.WORKSHOP_POSTES; Object.assign(env, extra || {});
  const f = path.join(t, 'w-' + Math.random().toString(36).slice(2) + '.json'); fs.writeFileSync(f, JSON.stringify(cfg)); env.WORKSHOP_CONFIG = f;
  return cp.spawnSync(process.execPath, ['-e', "console.log(require('./postes-fichier.js').fichierPostes())"], { cwd: __dirname, env, encoding: 'utf8' }).stdout.trim();
};
let ok = 0; const cas = (n, f) => { f(); ok++; console.log('ok   ' + n); };
cas('config vide : la disposition neutre du programme (accueil/postes.js), qui n\'a ni scène ni nom de bot', () => {
  assert.strictEqual(run({}), NEUTRE);
  const vm = require('vm'), c = { window: {} }; vm.runInNewContext(fs.readFileSync(NEUTRE, 'utf8'), c);
  assert.ok(!c.window.POSTES.scene, 'la disposition neutre n\'a pas de scène');
  assert.ok(!/\b(echo|alpha|bravo|delta|foxtrot|mark)\b/i.test(fs.readFileSync(NEUTRE, 'utf8')), 'aucun nom de bot dans la disposition neutre');
});
cas('clé « postes » de la config : ce fichier gagne ; « postes »: false = aucun fichier d\'installation', () => {
  const a = path.join(t, 'autre.js'); fs.writeFileSync(a, 'window.POSTES = {};');
  assert.strictEqual(run({ postes: a }), a); assert.strictEqual(run({ postes: false }), NEUTRE);
});
cas('postes.js à côté de la config (Database/Taches/postes.js) : pris avant la disposition neutre', () => {
  const dir = fs.mkdtempSync(path.join(t, 'base-')); const f = path.join(dir, 'workshop.json'); fs.writeFileSync(f, '{}');
  const p = path.join(dir, 'postes.js'); fs.writeFileSync(p, 'window.POSTES = {};');
  const env = Object.assign({}, process.env, { WORKSHOP_CONFIG: f }); delete env.WORKSHOP_POSTES;
  assert.strictEqual(cp.spawnSync(process.execPath, ['-e', "console.log(require('./postes-fichier.js').fichierPostes())"], { cwd: __dirname, env, encoding: 'utf8' }).stdout.trim(), p);
});
cas('WORKSHOP_POSTES (essais) passe avant tout', () => { assert.strictEqual(run({ postes: path.join(t, 'autre.js') }, { WORKSHOP_POSTES: NEUTRE }), NEUTRE); });
fs.rmSync(t, { recursive: true, force: true });
console.log('\n' + ok + ' cas, tous passés.');
