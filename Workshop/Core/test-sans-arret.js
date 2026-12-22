// Un outil sans arrêt refuse /api/quitter. Le noyau n'a plus de route de vitesse.
// Un outil ouvert sur le réseau refuse l'explorateur et la sonde de dossiers. Les autres les gardent.
// Serveurs jetables, Dossier de données temporaire : jamais la vraie liste de tâches.
//   node Workshop/Core/test-sans-arret.js
'use strict';
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { spawn } = require('child_process');

if (process.env.WORKSHOP_TEST_SERVEUR === '1') {
  require('./noyau.js').creerServeur({
    nom: 'Essai', port: parseInt(process.env.WORKSHOP_PORT, 10), dossierOutil: __dirname,
    sansArret: process.env.WORKSHOP_TEST_SANS_ARRET === '1', reseau: process.env.WORKSHOP_TEST_RESEAU === '1',
    api() { return false; },
  });
} else {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'sans-arret-'));
  const enfants = [];
  function portLibre() {
    return new Promise((ok, ko) => {
      const s = http.createServer();
      s.on('error', ko);
      s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(e => e ? ko(e) : ok(p)); });
    });
  }
  function lancer(port, sansArret, reseau) {
    const p = spawn(process.execPath, [__filename], {
      env: Object.assign({}, process.env, {
        WORKSHOP_TEST_SERVEUR: '1', WORKSHOP_TEST_SANS_ARRET: sansArret ? '1' : '0', WORKSHOP_TEST_RESEAU: reseau ? '1' : '0',
        WORKSHOP_PORT: String(port), WORKSHOP_NOIDLE: '1', GROK_DONNEES: T, WORKSHOP_CHOISIR_FAUX: 'NE-PAS-OUVRIR',
      }),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    enfants.push(p);
    return p;
  }
  function appel(port, methode, chemin, corps) {
    return new Promise((ok, ko) => {
      const b = corps === undefined ? null : Buffer.from(JSON.stringify(corps));
      const req = http.request({
        host: '127.0.0.1', port, method: methode, path: chemin, timeout: 3000,
        headers: b ? { 'Content-Type': 'application/json', 'Content-Length': b.length, Host: '127.0.0.1:' + port } : { Host: '127.0.0.1:' + port },
      }, res => {
        const m = []; res.on('data', d => m.push(d));
        res.on('end', () => { const t = Buffer.concat(m).toString('utf8'); let json = null; try { json = JSON.parse(t); } catch (e) { /* texte */ } ok({ code: res.statusCode, json }); });
      });
      req.on('error', ko);
      req.on('timeout', () => { req.destroy(); ko(new Error('timeout ' + chemin)); });
      if (b) req.end(b); else req.end();
    });
  }
  async function attendre(port) {
    for (let i = 0; i < 50; i++) {
      try { if ((await appel(port, 'GET', '/api/ping')).code === 200) return; } catch (e) { /* pas encore */ }
      await new Promise(r => setTimeout(r, 40));
    }
    throw new Error('serveur muet sur ' + port);
  }
  (async () => {
    const p1 = await portLibre();
    lancer(p1, true);
    await attendre(p1);
    const espace = await appel(p1, 'GET', '/api/espace');
    assert.strictEqual(espace.code, 200);
    assert.strictEqual(espace.json.sansArret, true);
    const refus = await appel(p1, 'POST', '/api/quitter', {});
    assert.strictEqual(refus.code, 403);
    assert.match(refus.json.erreur, /reste allumé|stays on/); // message dans la langue de l'interface
    assert.strictEqual((await appel(p1, 'GET', '/api/ping')).code, 200);
    // Plus aucune route de vitesse dans le noyau : seul Genie l'écrit (le cadran de l'Accueil l'appelle).
    for (const r of ['/api/noyau/rythme', '/api/noyau/rythme/exception', '/api/noyau/rythme/retirer'])
      assert.strictEqual((await appel(p1, 'POST', r, { mode: 'pause', qui: 'Bravo', confirme: true })).code, 404, r);
    const p2 = await portLibre();
    const enfant = lancer(p2, false);
    await attendre(p2);
    assert.strictEqual((await appel(p2, 'GET', '/api/espace')).json.sansArret, false);
    const existe = await appel(p2, 'POST', '/api/noyau/dossier-existe', { chemin: T });
    assert.strictEqual(existe.code, 200);
    assert.strictEqual(existe.json.ok, true);
    const choix = await appel(p2, 'POST', '/api/noyau/choisir-dossier', { titre: 'test' });
    assert.strictEqual(choix.code, 200);
    assert.strictEqual(choix.json.chemin, 'NE-PAS-OUVRIR');
    const p3 = await portLibre();
    lancer(p3, true, true);
    await attendre(p3);
    const sonde = await appel(p3, 'POST', '/api/noyau/dossier-existe', { chemin: T });
    assert.strictEqual(sonde.code, 403);
    assert.match(sonde.json.erreur, /ne sonde pas|does not probe/);
    const explorateur = await appel(p3, 'POST', '/api/noyau/choisir-dossier', { titre: 'test' });
    assert.strictEqual(explorateur.code, 403);
    assert.match(explorateur.json.erreur, /n'ouvre pas l'explorateur|does not open Explorer/);
    assert.notStrictEqual(explorateur.json.chemin, 'NE-PAS-OUVRIR');
    const parti = new Promise(r => enfant.on('exit', r));
    assert.strictEqual((await appel(p2, 'POST', '/api/quitter', {})).code, 200);
    const code = await Promise.race([parti, new Promise(r => setTimeout(() => r('vivant'), 3000))]);
    assert.notStrictEqual(code, 'vivant');
    console.log('test-sans-arret : OK');
  })().catch(e => { console.error(e); process.exitCode = 1; }).finally(() => {
    for (const p of enfants) { try { p.kill(); } catch (e) { /* déjà parti */ } }
    fs.rmSync(T, { recursive: true, force: true });
  });
}
