// Lanceur de tests du Workshop : lance chaque test-*.js du programme, un processus par test, et résume.
//   node Tools/Workshop/Core/lancer-tests.js [--sortie <dossier des journaux>] [filtre ...]
// La racine est celle de Grok Engine. chaque test tourne avec la racine pour dossier courant.
// Les journaux (un par test) vont dans Tools/Workshop/Workspace/Temp (sous-dossier workshop-tests-), ou celui de --sortie. Code de sortie : 0 = tout vert, 1 = au moins un rouge.
// Les variables WORKSHOP_* et GROK_* de l'environnement ne sont jamais transmises aux tests (ils se donnent leurs propres réglages) ;
// seule exception : GROK_PROJETS pointe sur noyau/projets-essai.json (les projets que les tests supposent connus).
'use strict';
const { spawnSync } = require('child_process');
const fs = require('fs'), path = require('path');
const { tempStudio, tempStudioUnique } = require('./chemins.js'); // T-000879 : journaux et tests sous Tools/Workshop/Workspace/Temp

const PROGRAMME = path.resolve(__dirname, '..');
const RACINE = require('./installation').root;

function trouver(dossier, acc) {
  for (const e of fs.readdirSync(dossier, { withFileTypes: true })) {
    if (e.name.toLowerCase() === 'workspace' || e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const p = path.join(dossier, e.name);
    if (e.isDirectory()) trouver(p, acc); else if (/^test-.*\.js$/.test(e.name)) acc.push(p);
  }
  return acc;
}

function lancer(argv) {
  let sortie = '';
  const filtres = [];
  for (let i = 0; i < argv.length; i++) { if (argv[i] === '--sortie') sortie = argv[++i] || ''; else filtres.push(argv[i]); }
  sortie = sortie || tempStudioUnique('workshop-tests-');
  fs.mkdirSync(sortie, { recursive: true });
  let fichiers = trouver(PROGRAMME, []).sort();
  if (filtres.length) fichiers = fichiers.filter(f => filtres.some(x => f.includes(x)));
  const env = {};
  for (const [k, v] of Object.entries(process.env)) if (!/^(WORKSHOP_|GROK_|ACCUEIL_)/.test(k)) env[k] = v;
  env.GROK_PROJETS = path.join(__dirname, 'projets-essai.json'); // projets d'essai : les tests ne lisent jamais la semence d'une installation
  const espaceTemp = tempStudio();
  env.TEMP = espaceTemp; env.TMP = espaceTemp; env.TMPDIR = espaceTemp;
  if (!env.GIT_CEILING_DIRECTORIES) env.GIT_CEILING_DIRECTORIES = espaceTemp; // un depot factice sous Tools/Workshop/Workspace/Temp ne remonte pas au depot du studio
  let verts = 0; const rouges = [];
  for (const f of fichiers) {
    const t0 = Date.now();
    const r = spawnSync(process.execPath, [f], { cwd: RACINE, encoding: 'utf8', timeout: 300000, env });
    const rel = path.relative(PROGRAMME, f);
    const vert = r.status === 0;
    fs.writeFileSync(path.join(sortie, rel.replace(/[\\/]/g, '__') + '.log'), (r.stdout || '') + '\n--- STDERR ---\n' + (r.stderr || '') + '\nstatus=' + r.status + ' signal=' + r.signal);
    console.log((vert ? 'OK  ' : 'KO  ') + rel + ' (' + ((Date.now() - t0) / 1000).toFixed(1) + 's)');
    if (vert) verts++; else rouges.push(rel);
  }
  console.log('TOTAL ' + verts + '/' + fichiers.length + ' ; KO: ' + rouges.join(', '));
  console.log('journaux : ' + sortie);
  return rouges.length ? 1 : 0;
}

if (require.main === module) process.exit(lancer(process.argv.slice(2)));
module.exports = { lancer, trouver };