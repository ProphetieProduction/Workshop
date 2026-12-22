// Tests de la sonde de vie et du refus de glissement de port (JAP-134, 22 dec. 2026).
// (a) GET /api/sante sur un serveur.js d'essai (port libre, WORKSHOP_HORLOGE=0, donnees temporaires) -> 200 { ok: true, pid, uptime } ;
// (b) un 2e serveur.js lance SANS WORKSHOP_PORT alors que le port par defaut est tenu (ici par un faux serveur TCP muet, comme un
//     Accueil gele) sort avec un message clair et ne prend pas le port +1. Le vrai 48000 n'est jamais touche : le test copie
//     l'arborescence du programme dans un dossier temporaire en remplacant PORT_DEFAUT par un port libre.
//   node Workshop/Interface/test-sante-garde.js
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), net = require('net'), http = require('http');
const { spawn } = require('child_process');

let echecs = 0, total = 0;
const ok = (cond, nom, detail) => { total++; if (cond) console.log('OK    ' + nom); else { echecs++; console.log('ECHEC ' + nom + (detail ? ' : ' + detail : '')); } };
const dodo = ms => new Promise(r => setTimeout(r, ms));

function portLibre() {
  return new Promise((res, rej) => { const s = net.createServer(); s.on('error', rej); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
}
function libre(port) {
  return new Promise(res => { const s = net.createServer(); s.once('error', () => res(false)); s.listen(port, '0.0.0.0', () => s.close(() => res(true))); });
}
function get(port, chemin) {
  return new Promise(res => {
    const req = http.get({ host: '127.0.0.1', port, path: chemin, timeout: 5000 }, r => { let b = ''; r.on('data', d => b += d); r.on('end', () => res({ code: r.statusCode, corps: b })); });
    req.on('timeout', () => { req.destroy(); res({ code: 0, corps: 'timeout' }); });
    req.on('error', e => res({ code: 0, corps: e.message }));
  });
}
function lancer(dossier, env) {
  const e = Object.assign({}, process.env, { WORKSHOP_HORLOGE: '0', ACCUEIL_ESSAI: '1', WORKSHOP_LOCAL_ONLY: '1' }, env);
  if (!('WORKSHOP_PORT' in env)) delete e.WORKSHOP_PORT;
  const p = spawn(process.execPath, ['serveur.js'], { cwd: dossier, env: e, stdio: ['ignore', 'pipe', 'pipe'] });
  p.sortie = '';
  p.stdout.on('data', d => p.sortie += d); p.stderr.on('data', d => p.sortie += d);
  p.fin = new Promise(r => p.on('exit', c => r(c)));
  return p;
}
async function attendre(port, chemin, ms) { const fin = Date.now() + ms; let r; do { r = await get(port, chemin); if (r.code) return r; await dodo(250); } while (Date.now() < fin); return r; }
async function avecDelai(promesse, ms) { return Promise.race([promesse, dodo(ms).then(() => 'delai')]); }

(async () => {
  const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'sante-garde-'));
  const COPIE = path.join(TMP, 'Workshop');
  const RACINE = path.join(__dirname, '..', '..');
  fs.cpSync(path.join(__dirname, '..'), COPIE, { recursive: true, filter: s => !/[\\/](node_modules|\.git)([\\/]|$)/.test(s) });
  fs.symlinkSync(path.join(RACINE, 'Tools'), path.join(TMP, 'Tools'), 'junction'); // modules requis par serveur.js (../../Tools/...)
  const DONNEES = path.join(TMP, 'donnees'); fs.mkdirSync(DONNEES);
  const BASE = { GROK_DONNEES: DONNEES };
  const enfants = [];
  const faux = [];
  try {
    // Copie pour le port par defaut : PORT_DEFAUT remplace par un port libre.
    const defaut = await portLibre();
    const COPIE2 = path.join(TMP, 'defaut', 'Workshop');
    fs.cpSync(COPIE, COPIE2, { recursive: true });
    fs.symlinkSync(path.join(RACINE, 'Tools'), path.join(TMP, 'defaut', 'Tools'), 'junction');
    const f = path.join(COPIE2, 'Interface', 'serveur.js');
    const avant = fs.readFileSync(f, 'utf8');
    const apres = avant.replace(/const PORT_DEFAUT = 48000;/, 'const PORT_DEFAUT = ' + defaut + ';');
    fs.writeFileSync(f, apres);
    ok(apres !== avant && fs.readFileSync(f, 'utf8').includes('const PORT_DEFAUT = ' + defaut + ';'), 'copie de test : PORT_DEFAUT remplace par ' + defaut);

    // (a) sonde de vie
    const portA = await portLibre();
    const a = lancer(path.join(COPIE, 'Interface'), Object.assign({ WORKSHOP_PORT: String(portA) }, BASE)); enfants.push(a);
    a.fin.then(c => { if (c !== null && c !== 0) console.log('serveur (a) sorti, code ' + c + ' : ' + a.sortie.trim().slice(-600)); });
    const s = await attendre(portA, '/api/sante', 20000);
    let j = null; try { j = JSON.parse(s.corps); } catch (e) { }
    ok(s.code === 200, '(a) GET /api/sante -> HTTP 200', s.code + ' ' + s.corps);
    ok(j && j.ok === true && j.pid === a.pid && typeof j.uptime === 'number' && j.uptime >= 0, '(a) corps { ok: true, pid, uptime }', s.corps);
    const h = await get(portA, '/api/sante?x=1');
    ok(h.code === 200, '(a) /api/sante?x=1 -> HTTP 200', String(h.code));

    // (b1) 2e serveur sur le meme WORKSHOP_PORT explicite : sort, pas de port +1
    const b1 = lancer(path.join(COPIE, 'Interface'), Object.assign({ WORKSHOP_PORT: String(portA) }, BASE)); enfants.push(b1);
    const c1 = await avecDelai(b1.fin, 15000);
    ok(c1 !== 'delai' && c1 !== null, '(b1) 2e serveur (WORKSHOP_PORT pris) sort de lui-meme', 'code ' + c1);
    ok(await libre(portA + 1), '(b1) port +1 non pris');

    // (b2) port par defaut tenu par un faux serveur muet (ne repond pas a /api/ping), lancement SANS WORKSHOP_PORT
    const muet = http.createServer((q, r) => { r.writeHead(404); r.end('autre programme'); }); // un net.Server brut ne bloque pas le bind de http sous Windows faux.push(muet);
    await new Promise(r => muet.listen(defaut, '127.0.0.1', r));
    const b2 = lancer(path.join(COPIE2, 'Interface'), Object.assign({}, BASE)); enfants.push(b2);
    const c2 = await avecDelai(b2.fin, 15000);
    ok(c2 === 1, '(b2) 2e serveur sans WORKSHOP_PORT sort avec le code 1', 'code ' + c2 + ' sortie: ' + b2.sortie.trim());
    ok(/Sortie sans glisser/.test(b2.sortie), '(b2) message clair de refus de glissement', b2.sortie.trim());
    await dodo(500);
    ok(await libre(defaut + 1), '(b2) port par defaut +1 non pris');
    ok(await libre(defaut + 2), '(b2) port par defaut +2 non pris');

    // (b3) port par defaut tenu par un Accueil qui repond : sortie 0 "tourne deja", toujours sans glisser
    await new Promise(r => muet.close(r));
    const b3a = lancer(path.join(COPIE2, 'Interface'), Object.assign({}, BASE)); enfants.push(b3a);
    const s3 = await attendre(defaut, '/api/sante', 20000);
    ok(s3.code === 200, '(b3) serveur sans WORKSHOP_PORT demarre sur le port par defaut libre', String(s3.code));
    const b3 = lancer(path.join(COPIE2, 'Interface'), Object.assign({}, BASE)); enfants.push(b3);
    const c3 = await avecDelai(b3.fin, 15000);
    ok(c3 === 0 && /tourne d/.test(b3.sortie), '(b3) 2e serveur sans WORKSHOP_PORT : Accueil deja la, sortie 0', 'code ' + c3 + ' sortie: ' + b3.sortie.trim());
    ok(await libre(defaut + 1), '(b3) port par defaut +1 non pris');
  } catch (e) {
    echecs++; console.log('ECHEC exception : ' + (e && e.stack || e));
  } finally {
    for (const p of enfants) { try { if (p.exitCode === null) p.kill(); } catch (e) { } }
    for (const s of faux) { try { s.close(); } catch (e) { } }
    await dodo(500);
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { }
  }
  console.log((total - echecs) + '/' + total + ' verifications OK, ' + echecs + ' echec(s)');
  process.exit(echecs ? 1 : 0);
})();
