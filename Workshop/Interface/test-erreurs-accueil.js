// Test du journal des erreurs de l'Accueil (T-000648) : 500 notés avec leur cause, exception qui arrête le serveur notée (arrêt gardé),
// aucune clé ni adresse dans le fichier, rotation. Tout en dossier temporaire : jamais le vrai donnees/erreurs-accueil.txt.
//   node Outils/Workshop/accueil/test-erreurs-accueil.js
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const assert = require('assert');
const { spawn, spawnSync } = require('child_process');

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'erreurs-accueil-'));
const F = path.join(DIR, 'erreurs.txt');
process.env.ACCUEIL_ERREURS = F;
const ER = require('./erreurs.js');
let ok = 0; const cas = n => { ok++; console.log('ok   ' + n); };
const lignes = () => fs.existsSync(F) ? fs.readFileSync(F, 'utf8').split('\n').filter(Boolean).map(l => l.split('\t')) : [];

// 1. format, masques, sans requête
ER.journaliser('reponse-500', { method: 'POST', url: '/api/x?cle=SECRET123&a=1' }, 500, new Error('échec https://hooks.example.com/abc?k=ZZZ clé=SECRET456 token: TOP\nsuite'));
let L = lignes(); assert.strictEqual(L.length, 1);
assert.ok(/^\d{4}-\d\d-\d\dT/.test(L[0][0]) && L[0][1] === 'reponse-500' && L[0][2] === 'POST /api/x' && L[0][3] === '500', JSON.stringify(L[0]));
const brut = fs.readFileSync(F, 'utf8');
for (const mot of ['SECRET123', 'SECRET456', 'TOP', 'hooks.example.com', 'ZZZ']) assert.ok(!brut.includes(mot), 'le journal contient « ' + mot + ' »');
assert.ok(L[0][4].includes('[url]') && L[0][4].includes('[masqué]'));
cas('une ligne par erreur : heure, origine, méthode + chemin sans requête, code, message ; URL et clés masquées');

// 2. rotation
for (let i = 0; i < 2500; i++) ER.journaliser('reponse-500', { method: 'GET', url: '/api/' + 'x'.repeat(100) }, 500, new Error('m'.repeat(190)));
assert.ok(fs.statSync(F).size < 320000 && lignes().length <= 600, 'rotation : ' + lignes().length + ' lignes, ' + fs.statSync(F).size + ' octets');
cas('le fichier reste court (au-delà de 300 Ko : les 500 dernières lignes)');
fs.unlinkSync(F);

// 3. exception qui arrête un processus : cause gardée, arrêt gardé (code 1)
const r = spawnSync(process.execPath, ['-e', "require(" + JSON.stringify(path.join(__dirname, 'erreurs.js')) + ").installer(process); setTimeout(() => { throw new Error('boum secret=ABC'); }, 10); setInterval(() => {}, 1000);"], { env: process.env, encoding: 'utf8' });
assert.strictEqual(r.status, 1, 'le processus doit encore s\'arrêter (la garde le relance) : ' + r.status);
L = lignes(); assert.strictEqual(L.length, 1); assert.strictEqual(L[0][1], 'exception'); assert.ok(L[0][4].includes('boum') && !fs.readFileSync(F, 'utf8').includes('ABC'));
fs.unlinkSync(F);
const r2 = spawnSync(process.execPath, ['-e', "require(" + JSON.stringify(path.join(__dirname, 'erreurs.js')) + ").installer(process); Promise.reject(new Error('promesse perdue'));"], { env: process.env, encoding: 'utf8' });
assert.strictEqual(r2.status, 1); L = lignes(); assert.strictEqual(L.length, 1); assert.strictEqual(L[0][1], 'promesse'); assert.ok(L[0][4].includes('promesse perdue'));
fs.unlinkSync(F);
cas('exception et promesse rejetée : la cause est écrite, le processus s\'arrête toujours (code 1)');

// 4. vrai serveur : une base illisible fait répondre 500 / 503 : chaque réponse est notée avec la cause ; un 200 et un 404 ne le sont pas
(async () => {
  const net = require('net');
  const port = await new Promise(res => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
  fs.writeFileSync(path.join(DIR, 'taches.db'), 'ceci n\'est pas une base');
  for (const d of ['d', 'p']) fs.mkdirSync(path.join(DIR, d));
  const env = Object.assign({}, process.env, { WORKSHOP_PORT: String(port), ACCUEIL_ESSAI: '1', GROK_TACHES_DB: path.join(DIR, 'taches.db'), GROK_DONNEES: path.join(DIR, 'd'), GROK_PALIERS: path.join(DIR, 'p'),
    ACCUEIL_PASSES: '', ACCUEIL_WEBHOOK: path.join(DIR, 'x.json'), ACCUEIL_POKE_WEBHOOK: path.join(DIR, 'y.json'), ACCUEIL_POKES: path.join(DIR, 'pk.jsonl'), ACCUEIL_PUBLIES: path.join(DIR, 'pub.json'), ACCUEIL_CONFLITS: path.join(DIR, 'c.json') });
  const srv = spawn(process.execPath, ['serveur.js'], { cwd: __dirname, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let sortie = ''; srv.stdout.on('data', x => sortie += x); srv.stderr.on('data', x => sortie += x);
  const get = p => new Promise(res => http.get({ host: '127.0.0.1', port, path: p, headers: { Host: '127.0.0.1:' + port } }, x => { x.resume(); x.on('end', () => res(x.statusCode)); }).on('error', () => res(0)));
  try {
    let pret = false; for (let i = 0; i < 60 && !pret; i++) { await new Promise(r => setTimeout(r, 400)); pret = (await get('/api/ping')) === 200; }
    assert.ok(pret, 'serveur d\'essai muet : ' + sortie);
    assert.strictEqual(await get('/api/questions?cle=SECRET789'), 500);
    assert.strictEqual(await get('/api/ping'), 200); assert.strictEqual(await get('/api/introuvable-du-tout'), 404);
    await new Promise(r => setTimeout(r, 400));
    const E = lignes(); assert.ok(E.length >= 1 && E.every(x => Number(x[3]) >= 500), JSON.stringify(E));
    const q = E.find(x => x[2] === 'GET /api/questions'); assert.ok(q && q[3] === '500' && /not a database|base/i.test(q[4]), JSON.stringify(E));
    assert.ok(!fs.readFileSync(F, 'utf8').includes('SECRET789'), 'la requête (clé) ne doit pas être gardée');
    cas('serveur réel : une réponse 500 est notée avec sa cause (« GET /api/questions »), sans la requête ; 200 et 404 ne sont pas notés');
  } finally { srv.kill(); }
  assert.ok(!fs.existsSync(path.join(__dirname, '..', 'donnees', 'erreurs-accueil.txt')) || fs.statSync(path.join(__dirname, '..', 'donnees', 'erreurs-accueil.txt')).mtimeMs < Date.now() - 60000, 'le vrai journal ne doit pas être touché par le test');
  cas('le vrai donnees/erreurs-accueil.txt n\'est pas touché par ce test');
  console.log('\n' + ok + ' cas, tous passés.');
})().catch(e => { console.error('ÉCHEC :', e); process.exit(1); });