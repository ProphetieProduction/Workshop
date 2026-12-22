// Test : la vraie instance de l'Accueil (WORKSHOP_PORT fourni par la tâche planifiée, SANS ACCUEIL_ESSAI) inscrit les conflits rouges dans la liste de tâches (taches.js) ;
// une instance d'essai (ACCUEIL_ESSAI=1) ne publie rien. Cause du bug du 23 nov. 2026 : le mode essai était déduit de WORKSHOP_PORT.
// Tout est dans %TEMP% : base de tâches d'essai, photo d'arborescence, registres. Un faux serveur HTTP (témoin) sert à prouver que RIEN ne part plus vers l'ancien serveur 47840 (ACCUEIL_BABILLARD_URL est ignoré).
// Lancer : node test-publication-conflits.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const net = require('net');
const http = require('http');
const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const { spawn } = require('child_process');

const T = fs.mkdtempSync(path.join(os.tmpdir(), 'test-publication-'));
const portLibre = () => new Promise(ok => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const dodo = ms => new Promise(r => setTimeout(r, ms));
const enfants = [];

async function essai(nom, essaiFlag) {
  const D = path.join(T, nom), RAC = path.join(D, 'racine'), BAB = path.join(D, 'donnees');
  for (const d of [D, RAC, path.join(RAC, 'connu'), path.join(RAC, 'intrus'), BAB]) fs.mkdirSync(d, { recursive: true });
  const photo = path.join(D, 'arborescence.json');
  fs.writeFileSync(photo, JSON.stringify({ format: 1, titre: 'photo d\'essai', racine: RAC, exclus: [], regle: 'Structure figée : tout dossier absent de cette photo est un conflit.', dossiers: ['connu'] }));
  const recus = [];
  const faux = http.createServer((req, res) => {
    let b = ''; req.on('data', x => b += x); req.on('end', () => {
      if (req.method === 'POST' && req.url === '/api/question') { try { recus.push(JSON.parse(b)); } catch (e) { /* ignoré */ } res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ ok: true, question: { id: 'Q-ESSAI' } })); }
      else { res.statusCode = 404; res.end('{}'); }
    });
  });
  await new Promise(ok => faux.listen(0, '127.0.0.1', ok));
  const portFaux = faux.address().port, port = await portLibre();
  const env = Object.assign({}, process.env, {
    WORKSHOP_PORT: String(port), // comme la tâche planifiée : un port fourni ne dit PAS « essai »
    ACCUEIL_ARBORESCENCE: photo, ACCUEIL_CONFLITS: path.join(D, 'conflits.json'), ACCUEIL_PUBLIES: path.join(D, 'conflits-publies.json'),
    ACCUEIL_WEBHOOK: path.join(D, 'atelier-webhook-absent.json'), ACCUEIL_BABILLARD_URL: 'http://127.0.0.1:' + portFaux, ACCUEIL_FENETRE_MS: '700', ACCUEIL_PASSES: '',
    ACCUEIL_POKES: path.join(D, 'pokes.jsonl'), ACCUEIL_POKE_WEBHOOK: path.join(D, 'absent.json'), ACCUEIL_SANS_GARDIEN: '1', GROK_DONNEES: BAB,
    GROK_TACHES_DB: path.join(D, 'taches.db'), GROK_TACHES_EXPORT: path.join(D, 'taches-export.json'), GROK_CLASSEUR_DB: path.join(D, 'classeur.db'), GROK_CLASSEUR_EXPORT: path.join(D, 'classeur-export.json'), GROK_TACHES_SANS_MD: '1',
  });
  delete env.ACCUEIL_ESSAI; if (essaiFlag) env.ACCUEIL_ESSAI = '1';
  const srv = spawn(process.execPath, ['serveur.js'], { cwd: __dirname, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  enfants.push(srv);
  let sortie = ''; srv.stdout.on('data', x => sortie += x); srv.stderr.on('data', x => sortie += x);
  try {
    let pret = false;
    for (let i = 0; i < 60 && !pret; i++) { await dodo(500); pret = await new Promise(r => http.get({ host: '127.0.0.1', port, path: '/api/ping' }, x => { x.resume(); r(x.statusCode === 200); }).on('error', () => r(false))); }
    assert.ok(pret, "l'instance ne répond pas : " + sortie);
    const lireQ = () => { try { const db = new DatabaseSync(env.GROK_TACHES_DB, { readOnly: true }); try { return db.prepare('SELECT de, texte, contexte FROM questions').all(); } finally { db.close(); } } catch (e) { return []; } };
    let questions = []; for (let i = 0; i < 16 && !questions.length; i++) { await dodo(500); questions = lireQ(); } // fenêtre 0,7 s + marge
    await dodo(500);
    const publies = fs.existsSync(env.ACCUEIL_PUBLIES) ? JSON.parse(fs.readFileSync(env.ACCUEIL_PUBLIES, 'utf8')).ids : {};
    return { recus, questions: lireQ(), publies, sortie, conflits: JSON.parse(fs.readFileSync(env.ACCUEIL_CONFLITS, 'utf8')) };
  } finally { srv.kill(); faux.close(); }
}

(async () => {
  try {
    const A = await essai('vraie', false);
    assert.ok(A.conflits.n >= 1, 'le dossier « intrus » doit être un conflit : ' + JSON.stringify(A.conflits).slice(0, 300));
    assert.strictEqual(A.questions.length, 1, 'WORKSHOP_PORT fourni sans ACCUEIL_ESSAI : une question doit être inscrite dans la liste de tâches. Sortie : ' + A.sortie);
    assert.strictEqual(A.recus.length, 0, "rien ne doit partir vers l'ancien serveur (47840)");
    assert.ok(/intrus/.test(A.questions[0].texte + A.questions[0].contexte), 'la question cite le chemin du conflit');
    assert.strictEqual(A.questions[0].de, 'Atelier', "la question est signée « Atelier » : " + A.questions[0].de);
    assert.strictEqual(Object.keys(A.publies).length, A.conflits.n, 'le conflit est mémorisé comme publié');
    console.log('ok   vraie instance (WORKSHOP_PORT sans ACCUEIL_ESSAI) : ' + A.conflits.n + ' conflit(s) -> 1 question inscrite dans la liste de tâches par l\'Accueil lui-même, rien vers 47840, mémorisée');

    const B = await essai('essai', true);
    assert.ok(B.conflits.n >= 1);
    assert.strictEqual(B.questions.length, 0, 'ACCUEIL_ESSAI=1 : rien n\'est inscrit. Sortie : ' + B.sortie);
    assert.strictEqual(B.recus.length, 0);
    assert.strictEqual(Object.keys(B.publies).length, 0);
    console.log('ok   instance d\'essai (ACCUEIL_ESSAI=1) : aucune publication');
    console.log('test-publication-conflits : OK (2 cas)');
  } finally { for (const s of enfants) try { s.kill(); } catch (e) { /* déjà fermé */ } try { fs.rmSync(T, { recursive: true, force: true }); } catch (e) { /* tant pis */ } }
})().catch(e => { console.error(e); process.exit(1); });