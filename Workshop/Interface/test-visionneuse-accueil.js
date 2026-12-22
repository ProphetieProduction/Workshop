// L'Accueil sert la visionneuse (Steve, 23 nov. 2026) : node test-visionneuse-accueil.js
// Instance d'essai sur un port libre (registres et base dans %TEMP%, rien dans les vraies données), puis fermée.
// Lit de vrais fichiers de Grok_Engine en lecture seule (Workshop/README.md ; Assets/Tripo s'il est là).
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const net = require('net');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');

const T = fs.mkdtempSync(path.join(os.tmpdir(), 'test-vis-accueil-'));
const ENGINE = path.resolve(__dirname, '..', '..');
const portLibre = () => new Promise(ok => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const dodo = ms => new Promise(r => setTimeout(r, ms));
function get(port, chemin, entetes) {
  return new Promise((ok, ko) => http.get({ host: '127.0.0.1', port, path: chemin, headers: Object.assign({ Host: '127.0.0.1:' + port }, entetes || {}) }, res => {
    const b = []; res.on('data', x => b.push(x)); res.on('end', () => { const buf = Buffer.concat(b); let j = null; try { j = JSON.parse(buf.toString('utf8')); } catch (e) { /* */ } ok({ code: res.statusCode, h: res.headers, buf, j }); });
  }).on('error', ko));
}
const q = (a, p) => '/api/visionneuse/' + a + '?' + new URLSearchParams(p);

(async () => {
  const port = await portLibre();
  const env = Object.assign({}, process.env, {
    WORKSHOP_PORT: String(port), ACCUEIL_ESSAI: '1', ACCUEIL_POKES: path.join(T, 'pokes.jsonl'), ACCUEIL_WEBHOOKS: path.join(T, 'webhooks'), GROK_WEBHOOKS: path.join(T, 'webhooks'),
    ACCUEIL_PUBLIES: path.join(T, 'conflits-publies.json'), ACCUEIL_WEBHOOK: path.join(T, 'atelier-webhook-absent.json'),
    ACCUEIL_FENETRE_MS: '600000', ACCUEIL_PASSES: '', ACCUEIL_CONFLITS: path.join(T, 'conflits.json'),
    GROK_TACHES_DB: path.join(T, 'taches.db'), GROK_TACHES_EXPORT: path.join(T, 'taches-export.json'), GROK_TACHES_SANS_MD: '1', VISIONNEUSE_SANS_EXPLORATEUR: '1',
  });
  fs.mkdirSync(path.join(T, 'webhooks'));
  const srv = spawn(process.execPath, ['serveur.js'], { cwd: __dirname, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let sortie = ''; srv.stdout.on('data', x => sortie += x); srv.stderr.on('data', x => sortie += x);
  let ok = 0; const cas = s => { ok++; console.log('ok   ' + s); };
  try {
    let pret = false;
    for (let i = 0; i < 60 && !pret; i++) { await dodo(500); pret = await get(port, '/api/ping').then(r => r.code === 200, () => false); }
    assert.ok(pret, "l'instance d'essai ne répond pas : " + sortie);

    let r = await get(port, '/');
    const page = r.buf.toString('utf8');
    assert.ok(page.includes('/visionneuse/visionneuse-client.js') && page.includes('/visionneuse/visionneuse.css') && page.includes('id="visionneuse"'), 'page sans visionneuse');
    r = await get(port, '/visionneuse/visionneuse-client.js'); assert.strictEqual(r.code, 200); assert.ok(r.buf.toString().includes('window.VISIONNEUSE') || r.buf.toString().includes('racine.VISIONNEUSE'));
    r = await get(port, '/visionneuse/model-viewer.min.js'); assert.strictEqual(r.code, 200, 'model-viewer local');
    r = await get(port, '/visionneuse/three/lib/three.core.min.js'); assert.strictEqual(r.code, 200, 'three.js local');
    const js = fs.readFileSync(path.join(__dirname, 'accueil.js'), 'utf8');
    assert.ok(/li\.fichier\[data-chemin\]/.test(js) && js.includes('ouvrirVisionneuse('), "l'arborescence n'ouvre pas les fichiers");
    cas("la page de l'Accueil charge la visionneuse (client, css, model-viewer, three.js locaux) et l'arborescence ouvre les fichiers");

    r = await get(port, q('info', { chemin: 'Workshop/README.md' }));
    assert.strictEqual(r.code, 200); assert.strictEqual(r.j.sorte, 'texte');
    r = await get(port, q('fichier', { chemin: 'Workshop/README.md' }), { Range: 'bytes=0-99' });
    assert.strictEqual(r.code, 206); assert.strictEqual(r.buf.length, 100); assert.strictEqual(r.h['content-type'], 'text/plain; charset=utf-8');
    cas('un vrai texte de Grok_Engine : info, puis lecture avec Range');

    const body = 'Catalog/Characters/Body/Base/Humans/Femme-base/Body/Master 4K/Femme-base_maitre_4k.glb';
    if (fs.existsSync(path.join(ENGINE, body))) {
      r = await get(port, q('fichier', { chemin: body }), { Range: 'bytes=0-11' });
      assert.strictEqual(r.code, 206);
      assert.strictEqual(r.buf.slice(0, 4).toString('latin1'), 'glTF');
      cas('Catalogue : lecture partielle GLB');
    }

    const tripo = path.join(ENGINE, 'Assets', 'Tripo');
    if (fs.existsSync(path.join(tripo, 'Mannequin_homme_retopo_20k.glb'))) {
      r = await get(port, q('fichier', { chemin: 'Assets/Tripo/Mannequin_homme_retopo_20k.glb' }), { Range: 'bytes=0-11' });
      assert.strictEqual(r.code, 206); assert.strictEqual(r.buf.slice(0, 4).toString('latin1'), 'glTF'); assert.strictEqual(r.h['content-type'], 'model/gltf-binary');
      r = await get(port, q('liste', { chemin: 'Catalog/Characters/Animations/Library/Tripo' })); // rangées au Catalogue par Bravo le 23 nov. (index.json)
      assert.strictEqual(r.code, 200); assert.ok(r.j.entrees.some(e => e.sorte === 'fbx'));
      const zips = fs.readdirSync(tripo).filter(f => f.endsWith('.zip'));
      if (zips.length) { r = await get(port, q('zip', { chemin: 'Assets/Tripo/' + zips[0] })); assert.strictEqual(r.code, 200); assert.ok(r.j.entrees.length > 0); }
      cas('Assets/Tripo : mannequin .glb (en-tête glTF, Range), liste des fbx, liste d\'un zip');
    } else console.log('(Assets/Tripo absent : cas sauté)');

    for (const c of ['.keys/atelier-webhook.json', '.keys', '../Grok_Engine/.keys/atelier-webhook.json', 'Databases/Taches/taches.db', 'Databases/Classeur/classeur.db', 'Outils/Workshop/donnees/taches.db', 'Outils/Workshop/donnees/classeur.db']) {
      r = await get(port, q('fichier', { chemin: c })); assert.strictEqual(r.code, 403, c + ' -> ' + r.code);
    }
    r = await get(port, q('liste', { chemin: '.keys' })); assert.strictEqual(r.code, 403);
    cas('.keys, .. et les bases actuelles et anciennes : 403');
    console.log(ok + ' cas ok');
  } finally { srv.kill(); await dodo(200); try { fs.rmSync(T, { recursive: true, force: true }); } catch (e) { /* */ } }
})().catch(e => { console.error('ÉCHEC : ' + (e.stack || e)); process.exitCode = 1; });