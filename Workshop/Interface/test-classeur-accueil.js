// Test du tiroir « Règles et décisions » de l'Accueil : node test-classeur-accueil.js
// Instance d'essai sur un port libre, bases TEMPORAIRES (GROK_CLASSEUR_DB, GROK_TACHES_DB dans %TEMP%) ; le test vérifie que les vraies
// bases et les vrais exports sont intacts. Vérifie : GET /api/classeur/regles (filtres bot / projet / en question, listes de filtres
// depuis la base), écriture refusée (POST, PUT, DELETE), paramètres invalides, tiroirs existants, échappement HTML côté page.
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const net = require('net');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const VRAI = require('../Core/chemins.js').DONNEES_DEFAUT;
const hash = f => { try { return crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex'); } catch (e) { return 'absent'; } };
const VRAIS = ['classeur.db', 'classeur.db-wal', 'classeur-export.json', 'taches.db', 'taches-export.json'].map(n => path.join(VRAI, n));
const avant = VRAIS.map(hash);

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'test-classeur-accueil-'));
const ENV = { GROK_CLASSEUR_DB: path.join(DIR, 'classeur.db'), GROK_CLASSEUR_EXPORT: path.join(DIR, 'classeur-export.json'), GROK_TACHES_DB: path.join(DIR, 'taches.db'),
  GROK_TACHES_EXPORT: path.join(DIR, 'taches-export.json'), GROK_TACHES_SANS_MD: '1' };
Object.assign(process.env, ENV);
const C = require('../Core/classeur.js'), T = require('../Core/taches.js');

// ---------- Base d'essai ----------
const aj = (texte, o) => C.ajouter(Object.assign({ texte, qui: 'assistant', auteur: 'steve', portee: 'tous' }, o || {}));
const r1 = aj('Ne jamais dire à Steve d\'aller dormir <script>alert(1)</script>.', { details: 'Détail <b>gras</b> & « guillemets »', source: 'REGLES-GROK-ENGINE.md:19', extrait: '<img src=x onerror=alert(1)>' });
const r2 = aj('Alpha commite son propre travail.', { portee: 'bot', bot: 'alpha' });
const r3 = aj('Alpha lance les tests Unreal au premier plan.', { portee: 'bot', bot: 'alpha', projet: 'utl' });
const r4 = aj('Cible : 60 FPS stables à 1080p.', { portee: 'projet', projet: 'utl', auteur: 'document', par: 'alpha' });
const r5 = aj('Cible : 30 FPS stables à 1080p.', { portee: 'projet', projet: 'utl' }); // contradiction -> en question (question dans le taches.db TEMP)
assert.strictEqual(r5.resultat, 'question');
C.fermer(); T.fermer();
const hashBase = () => [hash(ENV.GROK_CLASSEUR_DB), hash(ENV.GROK_CLASSEUR_EXPORT)];

const portLibre = () => new Promise(ok => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const dodo = ms => new Promise(r => setTimeout(r, ms));
let port;
function req(methode, chemin, corps) {
  return new Promise((ok, ko) => {
    const d = corps === undefined ? null : Buffer.from(JSON.stringify(corps));
    const h = Object.assign({ Host: '127.0.0.1:' + port }, d ? { 'Content-Type': 'application/json', 'Content-Length': d.length } : {});
    const r = http.request({ host: '127.0.0.1', port, method: methode, path: chemin, headers: h }, res => {
      let t = ''; res.setEncoding('utf8'); res.on('data', x => t += x); res.on('end', () => { let j = {}; try { j = JSON.parse(t); } catch (e) { j = { brut: t }; } ok({ code: res.statusCode, j, t }); });
    });
    r.on('error', ko); r.end(d || undefined);
  });
}
const get = c => req('GET', c);
const ids = r => r.j.regles.map(x => x.id);

(async () => {
  port = await portLibre();
  const env = Object.assign({}, process.env, ENV, {
    WORKSHOP_PORT: String(port), ACCUEIL_ESSAI: '1', ACCUEIL_POKES: path.join(DIR, 'pokes.jsonl'), ACCUEIL_POKE_WEBHOOK: path.join(DIR, 'absent.json'),
    ACCUEIL_PUBLIES: path.join(DIR, 'conflits-publies.json'), ACCUEIL_WEBHOOK: path.join(DIR, 'atelier-webhook-absent.json'),
    ACCUEIL_FENETRE_MS: '600000', ACCUEIL_PASSES: '',
    ACCUEIL_CONFLITS: path.join(DIR, 'conflits.json'), GROK_DONNEES: path.join(DIR, 'donnees'), GROK_PALIERS: path.join(DIR, 'prophetie'),
  });
  fs.mkdirSync(env.GROK_DONNEES); fs.mkdirSync(env.GROK_PALIERS);
  const srv = spawn(process.execPath, ['serveur.js'], { cwd: __dirname, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let sortie = ''; srv.stdout.on('data', x => sortie += x); srv.stderr.on('data', x => sortie += x);
  let ok = 0; const cas = n => { ok++; console.log('ok   ' + n); };
  try {
    let pret = false;
    for (let i = 0; i < 60 && !pret; i++) { await dodo(400); pret = await new Promise(r => http.get({ host: '127.0.0.1', port, path: '/api/ping' }, x => { x.resume(); r(x.statusCode === 200); }).on('error', () => r(false))); }
    assert.ok(pret, "l'instance d'essai ne répond pas : " + sortie);
    const h0 = hashBase();

    let r = await get('/api/classeur/regles'); assert.strictEqual(r.code, 200, r.t);
    assert.deepStrictEqual(ids(r), [r1.id, r2.id, r3.id, r4.id]);
    assert.deepStrictEqual([r.j.bots, r.j.projets], [['alpha'], ['utl']]);
    const x1 = r.j.regles[0];
    assert.strictEqual(x1.texte, 'Ne jamais dire à Steve d\'aller dormir <script>alert(1)</script>.'); // brut en JSON : la page échappe
    assert.strictEqual(x1.sources[0].fichier, 'REGLES-GROK-ENGINE.md'); assert.strictEqual(x1.sources[0].ligne, 19); assert.ok(x1.details.includes('<b>gras</b>'));
    r = await get('/api/classeur/regles?bot=alpha'); assert.deepStrictEqual(ids(r), [r1.id, r2.id]);
    r = await get('/api/classeur/regles?bot=alpha&projet=utl'); assert.deepStrictEqual(ids(r), [r1.id, r2.id, r3.id, r4.id]);
    r = await get('/api/classeur/regles?projet=utl'); assert.deepStrictEqual(ids(r), [r1.id, r3.id, r4.id]);
    r = await get('/api/classeur/regles?projet=utl&etat=en-question'); assert.deepStrictEqual(ids(r), [r1.id, r3.id, r4.id, r5.id]);
    assert.strictEqual(r.j.regles[3].etat, 'en-question'); assert.ok(r.j.regles[3].question);
    cas('GET /api/classeur/regles : actives par défaut, filtres bot / projet / en question, listes de filtres depuis la base, sources et détails');

    for (const m of ['POST', 'PUT', 'DELETE', 'PATCH']) { r = await req(m, '/api/classeur/regles', { texte: 'pirate', portee: 'tous' }); assert.strictEqual(r.code, 405, m + ' ' + r.t); }
    r = await get('/api/classeur/regles?bot=..%2F..%2Fx'); assert.strictEqual(r.code, 400);
    r = await get('/api/classeur/regles?projet=' + encodeURIComponent("utl' OR 1=1")); assert.strictEqual(r.code, 400);
    assert.deepStrictEqual(hashBase(), h0, 'la base d\'essai n\'a pas bougé');
    cas('lecture seule : POST, PUT, DELETE, PATCH -> 405, filtres invalides -> 400, base inchangée');

    r = await get('/api/classeur'); assert.deepStrictEqual(r.j.tiroirs.map(t => t.id), ['archives', 'references', 'sources']);
    r = await get('/api/classeur/archives'); assert.strictEqual(r.code, 200); assert.strictEqual(r.j.tiroir, 'archives');
    r = await get('/api/classeur/inconnu'); assert.strictEqual(r.code, 404);
    r = await get('/api/classeur/archives?sous=..'); assert.strictEqual(r.code, 403);
    r = await get('/'); assert.ok(['archives', 'references', 'sources', 'regles'].every(t => r.t.includes('data-tiroir="' + t + '"')));
    cas('tiroirs existants intacts (Archives, Références, Sources, chemins refusés) ; le meuble montre « Règles et décisions »');

    r = await get('/accueil.js'); const js = r.t, f = js.slice(js.indexOf('async function ouvrirRegles'), js.indexOf('function icone('));
    assert.ok(f.length > 500);
    for (const s of ['esc(x.texte)', 'esc(x.details)', 'esc(sourceRegle(s))', 'esc(porteeRegle(x))', 'esc(x.id)', 'esc(x.auteur)', 'esc(x.par)', 'escV(x)']) assert.ok(f.includes(s), 'échappé : ' + s);
    assert.ok(!/fetch\([^)]*method|POST|PUT/.test(f), 'aucune écriture depuis le tiroir');
    cas('page : texte, détails, sources, bot, auteur échappés ; aucun bouton d\'écriture');
  } catch (e) { console.error(sortie.slice(-3000)); throw e; }
  finally { srv.kill(); C.fermer(); T.fermer(); await dodo(300); }
  assert.deepStrictEqual(VRAIS.map(hash), avant, 'un vrai fichier a changé');
  console.log('ok   vrais classeur.db, taches.db et exports intacts');
  console.log('test-classeur-accueil : OK (' + (ok + 1) + ' cas) — fichiers d\'essai laissés dans ' + DIR);
})().catch(e => { console.error(e); process.exit(1); });
