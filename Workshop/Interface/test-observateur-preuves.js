// Un dossier ou une photo qui change ne doit plus créer de conflit.
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const net = require('net');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');

const T = fs.mkdtempSync(path.join(os.tmpdir(), 'test-preuves-'));
const portLibre = () => new Promise(ok => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const dodo = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const RAC = path.join(T, 'racine'), BAB = path.join(T, 'donnees');
  const preuves = ['jeu/test-kit-reports/20261128-142146_captures', 'jeu/test-kit-reports/etats-p112b', 'racine-tkr/test-kit-reports', '.cap-tmp', 'Outils/Workshop/donnees/_w014'];
  for (const d of ['connu', 'intrus', 'jeu', 'racine-tkr', 'Outils/Workshop/donnees', ...preuves]) fs.mkdirSync(path.join(RAC, d), { recursive: true });
  fs.writeFileSync(path.join(RAC, 'jeu/test-kit-reports/etats-p112b/rapport.txt'), 'preuve');
  fs.mkdirSync(BAB, { recursive: true });
  const photo = path.join(T, 'arborescence.json');
  fs.writeFileSync(photo, JSON.stringify({ format: 1, titre: 'photo d\'essai', racine: RAC, exclus: [], regle: 'Structure figée.', dossiers: ['connu', 'jeu', 'racine-tkr', 'Outils', 'Outils/Workshop'] }));
  const port = await portLibre();
  const env = Object.assign({}, process.env, { WORKSHOP_PORT: String(port), ACCUEIL_ESSAI: '1', ACCUEIL_ARBORESCENCE: photo, ACCUEIL_CONFLITS: path.join(T, 'conflits.json'), ACCUEIL_PUBLIES: path.join(T, 'publies.json'),
    ACCUEIL_WEBHOOK: path.join(T, 'absent.json'), ACCUEIL_PASSES: '', ACCUEIL_POKES: path.join(T, 'pokes.jsonl'), ACCUEIL_POKE_WEBHOOK: path.join(T, 'absent2.json'), ACCUEIL_SANS_GARDIEN: '1', GROK_DONNEES: BAB,
    GROK_TACHES_DB: path.join(T, 'taches.db'), GROK_TACHES_EXPORT: path.join(T, 'export.json'), GROK_CLASSEUR_DB: path.join(T, 'classeur.db'), GROK_CLASSEUR_EXPORT: path.join(T, 'classeur-export.json'), GROK_TACHES_SANS_MD: '1' });
  const srv = spawn(process.execPath, ['serveur.js'], { cwd: __dirname, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let sortie = ''; srv.stdout.on('data', x => sortie += x); srv.stderr.on('data', x => sortie += x);
  try {
    let pret = false;
    for (let i = 0; i < 60 && !pret; i++) { await dodo(500); pret = await new Promise(r => http.get({ host: '127.0.0.1', port, path: '/api/ping' }, x => { x.resume(); r(x.statusCode === 200); }).on('error', () => r(false))); }
    assert.ok(pret, "l'instance ne répond pas : " + sortie);
    const read = () => JSON.parse(fs.readFileSync(env.ACCUEIL_CONFLITS, 'utf8'));
    const C = read();
    assert.equal(C.reference.etat, 'retiree');
    assert.deepEqual(C.reference.essayes, []);
    assert.ok(!C.conflits.some(c => ['arborescence','reference'].includes(c.source)));
    for (const p of preuves) assert.ok(fs.existsSync(path.join(RAC, p)), 'observateur pur : ' + p + ' doit rester intact');
    assert.strictEqual(fs.readFileSync(path.join(RAC, 'jeu/test-kit-reports/etats-p112b/rapport.txt'), 'utf8'), 'preuve');
    console.log('ok   observateur pur : rien n\'est déplacé, renommé ni effacé');
    fs.mkdirSync(path.join(RAC, 'nouveau-intrus'));
    fs.writeFileSync(photo,'invalide');
    await dodo(2200); // ancien contrôle de signature toutes les deux secondes
    assert.deepEqual(read(), C, 'aucune réécriture du rapport après un changement hors registres');
    assert.equal(fs.readFileSync(photo,'utf8'),'invalide');
    console.log('OK · les fichiers de travail et le rapport restent intacts');
  } finally { try { srv.kill(); } catch (e) { /* fermé */ } try { fs.rmSync(T, { recursive: true, force: true }); } catch (e) { /* tant pis */ } }
})().catch(e => { console.error('ÉCHEC :', e); process.exit(1); });