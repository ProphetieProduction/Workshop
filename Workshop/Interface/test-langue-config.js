// Test de la superposition de langue (noyau/langue/serveur.js) : le dictionnaire de l'installation (<dossier de la config>/langue/<code>.json,
// ou la clé « langue » de workshop.json) se charge PAR-DESSUS le dictionnaire public. Sans config, texte neutre du programme.
// Configs d'ESSAI dans un dossier temporaire.   node Outils/Workshop/accueil/test-langue-config.js
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
const t = fs.mkdtempSync(path.join(os.tmpdir(), 'langue-config-'));
const LANGUE = path.resolve(__dirname, '..', 'Core', 'langue', 'serveur.js');
const CLE = 'accueil.poste.assistant';
const pub = c => JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', 'Core', 'langue', c + '.json'), 'utf8'))[CLE];
function lire(env) {
  const e = Object.assign({}, process.env); delete e.WORKSHOP_CONFIG; Object.assign(e, env || {});
  const code = "const S=require(" + JSON.stringify(LANGUE) + ");const s=S.script();const m=/window\\.LANGUE_DICTS=(\\{.*?\\});window\\.LANGUE_SERVEUR=/s.exec(s);const d=JSON.parse(m[1]);console.log(JSON.stringify({fr:S.dictionnaire('fr')[" + JSON.stringify(CLE) + "],en:S.dictionnaire('en')[" + JSON.stringify(CLE) + "],clientFr:d.fr[" + JSON.stringify(CLE) + "]}));";
  const r = cp.spawnSync(process.execPath, ['-e', code], { env: e, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr);
  return JSON.parse(r.stdout.trim());
}
function config(avecLangue, cles) {
  const dir = fs.mkdtempSync(path.join(t, 'cfg-')); const f = path.join(dir, 'workshop.json'); fs.writeFileSync(f, JSON.stringify(cles || {}));
  if (avecLangue) { fs.mkdirSync(path.join(dir, 'langue')); fs.writeFileSync(path.join(dir, 'langue', 'fr.json'), JSON.stringify({ [CLE]: 'Assistant · essai' })); fs.writeFileSync(path.join(dir, 'langue', 'en.json'), JSON.stringify({ [CLE]: 'Assistant · test' })); }
  return f;
}
let ok = 0; const cas = (n, f) => { f(); ok++; console.log('ok   ' + n); };
cas('config vide (sans dossier langue) : le texte neutre du dictionnaire public', () => {
  const r = lire({ WORKSHOP_CONFIG: config(false) });
  assert.strictEqual(r.fr, pub('fr')); assert.strictEqual(r.en, pub('en')); assert.strictEqual(r.clientFr, pub('fr'));
});
cas('config avec langue/fr.json et en.json à côté : le texte de la config gagne (serveur et page)', () => {
  const r = lire({ WORKSHOP_CONFIG: config(true) });
  assert.strictEqual(r.fr, 'Assistant · essai'); assert.strictEqual(r.en, 'Assistant · test'); assert.strictEqual(r.clientFr, 'Assistant · essai');
});
cas('clé « langue »: false : aucun dictionnaire d\'installation, texte neutre', () => {
  const r = lire({ WORKSHOP_CONFIG: config(true, { langue: false }) });
  assert.strictEqual(r.fr, pub('fr'));
});
cas('sans WORKSHOP_CONFIG : la config de Steve (Database/Taches) si elle existe, sinon le texte neutre', () => {
  const steve = path.resolve(__dirname, '..', '..', 'Database', 'Taches');
  const lf = path.join(steve, 'langue', 'fr.json');
  const r = lire({});
  if (fs.existsSync(path.join(steve, 'workshop.json')) && fs.existsSync(lf)) assert.strictEqual(r.fr, JSON.parse(fs.readFileSync(lf, 'utf8').replace(/^\uFEFF/, ''))[CLE]);
  else assert.strictEqual(r.fr, pub('fr'));
});
fs.rmSync(t, { recursive: true, force: true });
console.log('\n' + ok + ' cas, tous passés.');