// Tests de la visionneuse (noyau/visionneuse/visionneuse.js) : node test-visionneuse.js
// Racine d'essai dans %TEMP% (VISIONNEUSE_RACINE) : rien n'est lu ni écrit dans le vrai Grok_Engine.
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const zlib = require('zlib');

const T = fs.mkdtempSync(path.join(os.tmpdir(), 'test-visionneuse-'));
const RAC = path.join(T, 'Grok_Engine'), DEHORS = path.join(T, 'dehors');
process.env.VISIONNEUSE_RACINE = RAC;
process.env.VISIONNEUSE_SANS_EXPLORATEUR = '1';
const V = require('./visionneuse.js');

function ecrire(rel, contenu) { const f = path.join(RAC, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, contenu); return f; }
// Petit .zip fait main : une entrée « stockée », une « deflate ».
function zip(entrees) {
  const locaux = [], centraux = []; let pos = 0;
  for (const [nom, donnees, methode] of entrees) {
    const n = Buffer.from(nom, 'utf8'), comp = methode === 8 ? zlib.deflateRawSync(donnees) : donnees, crc = zlib.crc32(donnees);
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x800, 6); h.writeUInt16LE(methode, 8);
    h.writeUInt32LE(crc, 14); h.writeUInt32LE(comp.length, 18); h.writeUInt32LE(donnees.length, 22); h.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x800, 8); c.writeUInt16LE(methode, 10);
    c.writeUInt32LE(crc, 16); c.writeUInt32LE(comp.length, 20); c.writeUInt32LE(donnees.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(pos, 42);
    locaux.push(h, n, comp); centraux.push(c, n); pos += 30 + n.length + comp.length;
  }
  const rep = Buffer.concat(centraux), fin = Buffer.alloc(22);
  fin.writeUInt32LE(0x06054b50, 0); fin.writeUInt16LE(entrees.length, 8); fin.writeUInt16LE(entrees.length, 10); fin.writeUInt32LE(rep.length, 12); fin.writeUInt32LE(pos, 16);
  return Buffer.concat([...locaux, rep, fin]);
}

const TEXTE = 'Bonjour Steve, ça marche : é à ç\n';
ecrire('Assets/Tripo/LISEZ-MOI.txt', '\uFEFF' + TEXTE);
const GROS = Buffer.alloc(300000); for (let i = 0; i < GROS.length; i++) GROS[i] = i % 251;
ecrire('Assets/Tripo/modele.glb', GROS);
ecrire('Assets/Tripo/anim.fbx', 'Kaydara FBX Binary  \0');
ecrire('Assets/Tripo/image.png', Buffer.from('89504e470d0a1a0a', 'hex'));
ecrire('Assets/Tripo/son.wav', 'RIFF....WAVE');
ecrire('Assets/Tripo/page.html', '<script>alert(1)</script>');
ecrire('Assets/Tripo/inconnu.xyz', 'zz');
ecrire('Assets/Tripo/paquet.zip', zip([['dossier/note.txt', Buffer.from(TEXTE, 'utf8'), 0], ['modele.glb', GROS, 8], ['atelier-webhook.json', Buffer.from('{}'), 0]]));
ecrire('.keys/atelier-webhook.json', '{"url":"secret"}');
ecrire('.git/config', '[core]');
ecrire('Outils/Workshop/donnees/taches.db', 'SQLite format 3');
ecrire('Outils/Workshop/donnees/classeur.db-wal', 'x');
ecrire('Docs/cle-api.txt', 'sk-xxx');
ecrire('Docs/atelier-poke-webhook.json', '{}');
ecrire('Docs/Cercle.txt', 'un nom normal qui contient « cle »');
fs.mkdirSync(DEHORS, { recursive: true }); fs.writeFileSync(path.join(DEHORS, 'secret.txt'), 'dehors');
let jonction = false; try { fs.symlinkSync(DEHORS, path.join(RAC, 'Lien'), 'junction'); jonction = true; } catch (e) { /* pas de jonction possible : cas sauté */ }

let ok = 0; const cas = s => { ok++; console.log('ok   ' + s); };
const refus = (rel, opt, code) => { try { V.resoudre(rel, opt); } catch (e) { assert.strictEqual(e.statut, code || 403, rel + ' : ' + e.message); return e.message; } throw new Error('aurait dû être refusé : ' + rel); };

// ---------- Résolution des chemins ----------
assert.strictEqual(V.resoudre('Assets/Tripo/LISEZ-MOI.txt', { fichier: true }).rel, 'Assets/Tripo/LISEZ-MOI.txt');
assert.strictEqual(V.resoudre('Assets\\Tripo\\LISEZ-MOI.txt', { fichier: true }).rel, 'Assets/Tripo/LISEZ-MOI.txt');
assert.strictEqual(V.resoudre('/Assets/Tripo/', {}).rel, 'Assets/Tripo');
cas('chemins relatifs sous la racine (barres / ou \\)');
['../dehors/secret.txt', 'Assets/../../dehors/secret.txt', 'Assets/..\\..\\dehors', '..'].forEach(c => refus(c, { fichier: true }));
cas('.. refusé');
['C:/Windows/win.ini', 'C:\\Windows', 'Assets/Tripo/LISEZ-MOI.txt:flux', path.join(DEHORS, 'secret.txt')].forEach(c => refus(c, { fichier: true }));
cas('chemin absolu, lecteur et flux NTFS refusés');
['.keys', '.keys/atelier-webhook.json', 'Docs/../.keys/atelier-webhook.json', '.git/config', 'Assets/.env'].forEach(c => refus(c, { fichier: true }));
cas('.keys, .git, .env (tout segment caché) refusés');
assert.ok(/base/.test(refus('Outils/Workshop/donnees/taches.db', { fichier: true })));
refus('Outils/Workshop/donnees/classeur.db-wal', { fichier: true });
try { V.resoudre('Outils/Workshop/donnees/taches.db.', { fichier: true }); throw new Error('taches.db. servi'); } catch (e) { assert.ok(e.statut === 403 || e.statut === 404, e.message); } // point final : jamais servi (refus ou introuvable)
cas('bases .db (et -wal) refusées, même avec un point final');
refus('Docs/cle-api.txt', { fichier: true }); refus('Docs/atelier-poke-webhook.json', { fichier: true });
assert.strictEqual(V.resoudre('Docs/Cercle.txt', { fichier: true }).rel, 'Docs/Cercle.txt');
cas('fichiers de clé/webhook refusés ; un nom normal (« Cercle ») passe');
refus('Assets/absent.txt', { fichier: true }, 404);
cas('fichier absent -> 404');
if (jonction) { refus('Lien/secret.txt', { fichier: true }); refus('Lien', {}); cas('une jonction qui sort de la racine est refusée'); }

// ---------- Liste ----------
const L = V.liste('');
const noms = L.entrees.map(e => e.nom);
assert.ok(noms.includes('Assets') && noms.includes('Docs') && !noms.includes('.keys') && !noms.includes('.git'), noms.join(','));
const LB = V.liste('Outils/Workshop/donnees');
assert.strictEqual(LB.entrees.length, 0, 'bases cachées : ' + LB.entrees.map(e => e.nom));
const LD = V.liste('Docs').entrees.map(e => e.nom);
assert.deepStrictEqual(LD, ['Cercle.txt']);
const LT = V.liste('Assets/Tripo');
assert.strictEqual(LT.parent, 'Assets');
assert.deepStrictEqual(Object.fromEntries(LT.entrees.map(e => [e.nom, e.sorte])), { 'anim.fbx': 'fbx', 'image.png': 'image', 'inconnu.xyz': 'autre', 'LISEZ-MOI.txt': 'texte', 'modele.glb': 'modele', 'page.html': 'texte', 'paquet.zip': 'zip', 'son.wav': 'son' });
cas('liste : dossiers cachés, bases et clés absents ; sortes des fichiers');

// ---------- Zip ----------
const zf = V.resoudre('Assets/Tripo/paquet.zip', { fichier: true }).abs;
const Z = V.repertoireZip(zf);
assert.deepStrictEqual(Z.map(e => [e.nom, e.taille, e.methode]), [['dossier/note.txt', Buffer.byteLength(TEXTE), 0], ['modele.glb', GROS.length, 8], ['atelier-webhook.json', 2, 0]]);
assert.strictEqual(V.lireEntreeZip(zf, 'dossier/note.txt').toString('utf8'), TEXTE);
assert.ok(V.lireEntreeZip(zf, 'modele.glb').equals(GROS));
assert.throws(() => V.lireEntreeZip(zf, 'absent.txt'), e => e.statut === 404);
cas('zip : répertoire lu, entrée stockée et entrée deflate relues en mémoire');

// ---------- HTTP ----------
const srv = http.createServer((req, res) => { const u = new URL(req.url, 'http://127.0.0.1'); if (!V.route(req, res, u)) { res.writeHead(404); res.end('pas visionneuse'); } });
function req(chemin, opt) {
  opt = opt || {};
  return new Promise((ok, ko) => {
    const corps = opt.corps ? Buffer.from(JSON.stringify(opt.corps)) : null;
    const r = http.request({ host: '127.0.0.1', port: srv.address().port, method: opt.methode || 'GET', path: chemin, headers: Object.assign({}, opt.entetes || {}, corps ? { 'Content-Type': 'application/json', 'Content-Length': corps.length } : {}) }, res => {
      const b = []; res.on('data', x => b.push(x)); res.on('end', () => { const buf = Buffer.concat(b); let j = null; try { j = JSON.parse(buf.toString('utf8')); } catch (e) { /* binaire */ } ok({ code: res.statusCode, h: res.headers, buf, j }); });
    });
    r.on('error', ko); r.end(corps || undefined);
  });
}
const q = (a, p) => '/api/visionneuse/' + a + '?' + new URLSearchParams(p);
(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  try {
    let r = await req(q('fichier', { chemin: 'Assets/Tripo/LISEZ-MOI.txt' }));
    assert.strictEqual(r.code, 200); assert.strictEqual(r.h['content-type'], 'text/plain; charset=utf-8'); assert.ok(r.buf.toString('utf8').includes('ça marche'));
    assert.strictEqual(r.h['x-content-type-options'], 'nosniff'); assert.ok(/sandbox/.test(r.h['content-security-policy']));
    r = await req(q('fichier', { chemin: 'Assets/Tripo/page.html' }));
    assert.strictEqual(r.h['content-type'], 'text/plain; charset=utf-8', 'un .html est montré en texte, jamais exécuté');
    for (const [f, m] of [['modele.glb', 'model/gltf-binary'], ['image.png', 'image/png'], ['son.wav', 'audio/wav'], ['anim.fbx', 'application/octet-stream'], ['paquet.zip', 'application/zip']]) {
      r = await req(q('fichier', { chemin: 'Assets/Tripo/' + f })); assert.strictEqual(r.code, 200, f); assert.strictEqual(r.h['content-type'], m, f);
    }
    cas('HTTP : types MIME (texte UTF-8, glb, png, wav, fbx, zip) ; html servi en texte');
    r = await req(q('fichier', { chemin: 'Assets/Tripo/modele.glb' }), { entetes: { Range: 'bytes=1000-1999' } });
    assert.strictEqual(r.code, 206); assert.strictEqual(r.h['content-range'], 'bytes 1000-1999/' + GROS.length); assert.strictEqual(r.buf.length, 1000); assert.ok(r.buf.equals(GROS.slice(1000, 2000)));
    r = await req(q('fichier', { chemin: 'Assets/Tripo/modele.glb' }), { entetes: { Range: 'bytes=-500' } });
    assert.strictEqual(r.code, 206); assert.ok(r.buf.equals(GROS.slice(-500)));
    r = await req(q('fichier', { chemin: 'Assets/Tripo/modele.glb' }), { entetes: { Range: 'bytes=999999999-' } });
    assert.strictEqual(r.code, 416);
    r = await req(q('fichier', { chemin: 'Assets/Tripo/modele.glb' }));
    assert.strictEqual(r.h['accept-ranges'], 'bytes'); assert.strictEqual(+r.h['content-length'], GROS.length);
    cas('HTTP : Range (206, suffixe, 416) et Accept-Ranges');
    for (const c of ['.keys/atelier-webhook.json', '../dehors/secret.txt', 'Outils/Workshop/donnees/taches.db', 'Docs/cle-api.txt']) {
      r = await req(q('fichier', { chemin: c })); assert.strictEqual(r.code, 403, c); assert.ok(!r.buf.toString().includes('secret"'), c);
    }
    r = await req(q('liste', { chemin: '.keys' })); assert.strictEqual(r.code, 403);
    r = await req(q('info', { chemin: '.keys/atelier-webhook.json' })); assert.strictEqual(r.code, 403);
    cas('HTTP : .keys, .., .db et clés -> 403 (fichier, liste, info)');
    r = await req(q('zip', { chemin: 'Assets/Tripo/paquet.zip' }));
    assert.strictEqual(r.code, 200); assert.deepStrictEqual(r.j.entrees.map(e => e.nom), ['dossier/note.txt', 'modele.glb'], 'le webhook du zip est caché');
    r = await req(q('zip-fichier', { chemin: 'Assets/Tripo/paquet.zip', entree: 'dossier/note.txt' }));
    assert.strictEqual(r.code, 200); assert.strictEqual(r.h['content-type'], 'text/plain; charset=utf-8'); assert.strictEqual(r.buf.toString('utf8'), TEXTE);
    r = await req(q('zip-fichier', { chemin: 'Assets/Tripo/paquet.zip', entree: 'modele.glb' }));
    assert.strictEqual(r.h['content-type'], 'model/gltf-binary'); assert.ok(r.buf.equals(GROS));
    r = await req(q('zip-fichier', { chemin: 'Assets/Tripo/paquet.zip', entree: 'atelier-webhook.json' })); assert.strictEqual(r.code, 403);
    r = await req(q('zip', { chemin: 'Assets/Tripo/modele.glb' })); assert.strictEqual(r.code, 400);
    assert.deepStrictEqual(fs.readdirSync(path.join(RAC, 'Assets', 'Tripo')).sort(), ['LISEZ-MOI.txt', 'anim.fbx', 'image.png', 'inconnu.xyz', 'modele.glb', 'page.html', 'paquet.zip', 'son.wav'].sort(), 'rien d\'extrait sur disque');
    cas('HTTP : liste d\'un zip, entrées lues en mémoire (texte, glb), clé du zip refusée, rien d\'extrait');
    r = await req('/visionneuse/visionneuse-client.js'); assert.strictEqual(r.code, 200); assert.ok(r.buf.toString().includes('VISIONNEUSE'));
    r = await req('/visionneuse/visionneuse.css'); assert.strictEqual(r.code, 200);
    r = await req('/visionneuse/three/lib/three.module.min.js'); assert.strictEqual(r.code, 200); assert.strictEqual(r.h['content-type'], 'text/javascript; charset=utf-8');
    r = await req('/visionneuse/three/addons/loaders/FBXLoader.js'); assert.strictEqual(r.code, 200); assert.ok(!/from 'three'/.test(r.buf.toString()), 'imports réécrits en relatif (aucun CDN, aucune import map)');
    r = await req('/visionneuse/three/../visionneuse.js'); assert.strictEqual(r.code, 404);
    r = await req('/visionneuse/model-viewer.min.js'); assert.ok(r.code === 200 || r.code === 404);
    cas('HTTP : fichiers de la page (client, css, three.js local) ; pas de .. dans /visionneuse/three/');
    r = await req('/api/visionneuse/explorer', { methode: 'POST', corps: { chemin: 'Assets/Tripo/modele.glb' } }); assert.strictEqual(r.code, 200); assert.ok(r.j.essai);
    r = await req('/api/visionneuse/explorer', { methode: 'POST', corps: { chemin: '.keys/atelier-webhook.json' } }); assert.strictEqual(r.code, 403);
    r = await req(q('fichier', { chemin: 'Assets/Tripo/LISEZ-MOI.txt' }), { methode: 'DELETE' }); assert.strictEqual(r.code, 405);
    cas('HTTP : « Montrer dans l\'explorateur » (sans ouvrir en test), refusé pour .keys ; DELETE -> 405');
    // Réseau privé seulement : adresse réelle de la connexion
    const faux = adr => { const o = { code: 0, corps: '' }; const res = { headersSent: false, writeHead(c) { o.code = c; this.headersSent = true; }, end(b) { o.corps = String(b || ''); } }; V.route({ method: 'GET', headers: {}, socket: { remoteAddress: adr } }, res, new URL('http://x' + q('liste', { chemin: '' }))); return o; };
    assert.strictEqual(faux('8.8.8.8').code, 403); assert.strictEqual(faux('::ffff:203.0.113.5').code, 403);
    cas('réseau public refusé (403) ; réseau privé seulement');
    assert.strictEqual(V.route({ method: 'GET', headers: {}, socket: { remoteAddress: '127.0.0.1' } }, {}, new URL('http://x/api/autre')), false);
    cas('une autre route n\'est pas prise par la visionneuse');
    console.log(ok + ' cas ok');
  } finally { srv.close(); try { fs.rmSync(T, { recursive: true, force: true }); } catch (e) { /* */ } }
})().catch(e => { console.error('ÉCHEC : ' + (e.stack || e)); srv.close(); process.exit(1); });