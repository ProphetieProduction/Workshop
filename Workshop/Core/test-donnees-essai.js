// Garde d'essai (audit des instructions JAP-53, lot 2) : avec GROK_DONNEES seul (dossier d'essai), taches.js et classeur.js prennent leur base
// dans ce dossier, jamais la vraie ; l'export des perks (ressources.js) ne réécrit pas le vrai fichier ; sans variable, rien ne change.
// Les chemins sont vérifiés AVANT toute écriture : si la garde manque, le test s'arrête sans ouvrir la vraie base.
//   node Workshop/Core/test-donnees-essai.js
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { spawnSync } = require('child_process');

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'donnees-essai-'));
const VARS = ['GROK_DONNEES', 'BABILLARD', 'GROK_TACHES_DB', 'GROK_TACHES_EXPORT', 'GROK_TACHES_SANS_EXPORT', 'GROK_CLASSEUR_DB', 'GROK_CLASSEUR_EXPORT',
  'GROK_CLASSEUR_SANS_EXPORT', 'GROK_PERKS', 'GROK_WEBHOOKS', 'GROK_REVEILS', 'GROK_REVEILS_JOURNAL'];
const envAvec = plus => { const e = Object.assign({}, process.env); for (const k of VARS) delete e[k]; return Object.assign(e, plus || {}); };
// Évalue un bout de code dans un processus neuf (les modules lisent l'environnement à l'appel) et rend son JSON.
const enfant = (code, env) => {
  const r = spawnSync(process.execPath, ['-e', code], { cwd: __dirname, env, encoding: 'utf8', windowsHide: true });
  assert.strictEqual(r.status, 0, r.stdout + r.stderr); return JSON.parse(r.stdout.trim().split('\n').pop());
};
const CHEMINS = "const C=require('./chemins.js');console.log(JSON.stringify({defaut:C.DONNEES_DEFAUT,classeurDefaut:C.CLASSEUR,taches:require('./taches.js').fichierBase(),"
  + "export:require('./taches.js').fichierExport(),classeur:require('./classeur.js').fichierBase()}))";
const meme = (a, b) => assert.strictEqual(path.resolve(a).toLowerCase(), path.resolve(b).toLowerCase());
let ok = 0; const cas = (n, f) => { f(); ok++; console.log('ok   ' + n); };

const ESSAI = path.join(DIR, 'donnees');
cas('GROK_DONNEES seul : taches.db, son export et classeur.db sont dans le dossier d\'essai (chemins vérifiés sans rien ouvrir)', () => {
  const c = enfant(CHEMINS, envAvec({ GROK_DONNEES: ESSAI }));
  meme(c.taches, path.join(ESSAI, 'taches.db')); meme(c.export, path.join(ESSAI, 'taches-export.json')); meme(c.classeur, path.join(ESSAI, 'classeur.db'));
});
cas('GROK_DONNEES seul : aucun dossier de webhooks (aucun vrai réveil) ; sans variable, le vrai dossier .keys/webhooks', () => {
  const code = "console.log(JSON.stringify({w:require('./genie.js').dossierWebhooks()}))";
  assert.strictEqual(enfant(code, envAvec({ GROK_DONNEES: ESSAI })).w, null);
  assert.match(enfant(code, envAvec()).w, /[\\/]\.keys[\\/]webhooks$/);
});
cas('sans variable : les vraies bases, comme avant (chemins seulement ; classeur.db a son propre chemin dans la config, chemins.js CLASSEUR)', () => {
  const c = enfant(CHEMINS, envAvec());
  meme(c.taches, path.join(c.defaut, 'taches.db')); meme(c.export, path.join(c.defaut, 'taches-export.json')); meme(c.classeur, c.classeurDefaut);
});
cas('GROK_TACHES_DB et GROK_CLASSEUR_DB gardent la priorité sur GROK_DONNEES', () => {
  const c = enfant(CHEMINS, envAvec({ GROK_DONNEES: ESSAI, GROK_TACHES_DB: path.join(DIR, 'a', 't.db'), GROK_CLASSEUR_DB: path.join(DIR, 'b', 'c.db') }));
  meme(c.taches, path.join(DIR, 'a', 't.db')); meme(c.classeur, path.join(DIR, 'b', 'c.db'));
});
cas('GROK_DONNEES seul : une tâche ajoutée par la CLI va dans la base et l\'export d\'essai ; un réglage du classeur aussi ; l\'export des perks est refusé', () => {
  const env = envAvec({ GROK_DONNEES: ESSAI });
  const r = spawnSync(process.execPath, [path.join(__dirname, 'taches.js'), 'ajouter', 'Essai de garde', '--projet', 'grok-engine', '--palier', 'ouvrier', '--de', 'steve', '--json'],
    { env, encoding: 'utf8', windowsHide: true });
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.ok(fs.existsSync(path.join(ESSAI, 'taches.db')) && fs.existsSync(path.join(ESSAI, 'taches-export.json')));
  assert.match(fs.readFileSync(path.join(ESSAI, 'taches-export.json'), 'utf8'), /Essai de garde/);
  const x = enfant("const R=require('./ressources.js');R.regler('essai.garde',{a:1},'test');console.log(JSON.stringify({exporte:R.exporter(),"
    + "base:require('./classeur.js').fichierBase()}))", env);
  assert.strictEqual(x.exporte, false); meme(x.base, path.join(ESSAI, 'classeur.db')); assert.ok(fs.existsSync(path.join(ESSAI, 'classeur.db')));
});

fs.rmSync(DIR, { recursive: true, force: true });
console.log('\n' + ok + ' cas, tous passés.');
