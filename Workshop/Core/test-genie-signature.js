// Test : signature Stripe-style des webhooks de Genie (21 déc. 2026). Un fichier { url, signatureHeader, secret } fait partir
// l'en-tête « <signatureHeader>: t=<unix>,v1=<hex HMAC-SHA256(secret, "<t>.<corps>")> » ; les anciens formats { url, cle } et
// { url, entetes } restent identiques. Secret FACTICE en mémoire, serveur HTTP local, dossier de données TEMPORAIRE :
// jamais la vraie base, jamais un vrai webhook.   node Workshop/Core/test-genie-signature.js
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), crypto = require('crypto'), assert = require('assert');

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'genie-signature-'));
const WH = path.join(DIR, 'webhooks');
fs.mkdirSync(WH);
for (const k of ['GROK_TACHES_DB', 'GROK_TACHES_EXPORT', 'GROK_REVEILS', 'GROK_REVEILS_JOURNAL', 'GROK_RACINE', 'WORKSHOP_HORLOGE']) delete process.env[k];
Object.assign(process.env, { GROK_DONNEES: DIR, GROK_WEBHOOKS: WH, GROK_TACHES_SANS_MD: '1', GROK_TACHES_SANS_EXPORT: '1' });

const G = require('./genie.js');
let ok = 0;
const cas = async (nom, f) => { await f(); ok++; console.log('  ok  ' + nom); };

(async () => {
  const recus = [];
  const srv = http.createServer((req, res) => {
    const bouts = [];
    req.on('data', c => bouts.push(c));
    req.on('end', () => { recus.push({ headers: req.headers, corps: Buffer.concat(bouts).toString('utf8') }); res.statusCode = 200; res.end('ok'); });
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + srv.address().port + '/automations/webhook/essai';
  const ecrire = (nom, o) => fs.writeFileSync(path.join(WH, nom + '.json'), JSON.stringify(o));
  const SECRET = 'factice-' + crypto.randomBytes(16).toString('hex'); // secret d'essai, en mémoire seulement

  try {
    await cas('fichier { url, signatureHeader, secret } : lu comme présent, avec sa signature', () => {
      ecrire('signe', { url: base, signatureHeader: 'X-Genie-Signature', secret: SECRET });
      const c = G.lireWebhook('signe', WH);
      assert.ok(c.url, 'webhook signé lu');
      assert.deepStrictEqual(c.signature, { secret: SECRET, entete: 'X-Genie-Signature' });
      assert.deepStrictEqual(c.entetes, {});
    });

    await cas('signatureHeader absent : X-Genie-Signature par défaut', () => {
      ecrire('defaut', { url: base, secret: SECRET });
      assert.strictEqual(G.lireWebhook('defaut', WH).signature.entete, 'X-Genie-Signature');
    });

    await cas('en-tête personnalisé respecté', () => {
      ecrire('autre', { url: base, signatureHeader: 'X-Autre-Signature', secret: SECRET });
      assert.strictEqual(G.lireWebhook('autre', WH).signature.entete, 'X-Autre-Signature');
    });

    await cas('secret vide ou nom d\'en-tête invalide : illisible', () => {
      ecrire('vide', { url: base, secret: '  ' });
      assert.deepStrictEqual(G.lireWebhook('vide', WH), { illisible: true });
      ecrire('mauvais', { url: base, signatureHeader: 'X Bad:Header', secret: SECRET });
      assert.deepStrictEqual(G.lireWebhook('mauvais', WH), { illisible: true });
    });

    await cas('POST signé : t=<unix>,v1=<HMAC-SHA256(t.corps)>, Content-Type application/json', async () => {
      const c = G.lireWebhook('signe', WH);
      const corps = { message: 'Lis AGENTS.md, puis fais la tâche.', tache: 'T-000001', titre: 'essai é à' };
      const avant = Math.floor(Date.now() / 1000);
      const code = await G.poster(c.url, corps, c.entetes, 5000, c.signature);
      const apres = Math.floor(Date.now() / 1000);
      assert.strictEqual(code, 200);
      const r = recus.pop();
      assert.strictEqual(r.headers['content-type'], 'application/json');
      assert.strictEqual(r.corps, JSON.stringify(corps), 'corps exact');
      const m = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(r.headers['x-genie-signature'] || '');
      assert.ok(m, 'format t=<unix>,v1=<hex> : ' + r.headers['x-genie-signature']);
      const t = Number(m[1]);
      assert.ok(t >= avant && t <= apres, 'horodatage courant');
      const attendu = crypto.createHmac('sha256', SECRET).update(m[1] + '.' + r.corps).digest('hex');
      assert.strictEqual(m[2], attendu, 'v1 = HMAC-SHA256(secret, t.corps)');
      assert.strictEqual(r.headers['x-genie-signature'], G.signerCorps(SECRET, r.corps, t));
      assert.strictEqual(r.headers.authorization, undefined, 'pas de Bearer ajouté');
    });

    await cas('rétrocompatibilité { url, cle } : Bearer + X-Automation-Key, aucune signature', async () => {
      ecrire('cle', { url: base, cle: 'cle-factice' });
      const c = G.lireWebhook('cle', WH);
      assert.deepStrictEqual(c.entetes, { Authorization: 'Bearer cle-factice', 'X-Automation-Key': 'cle-factice' });
      assert.strictEqual(c.signature, undefined);
      await G.poster(c.url, { a: 1 }, c.entetes, 5000, c.signature);
      const r = recus.pop();
      assert.strictEqual(r.headers.authorization, 'Bearer cle-factice');
      assert.strictEqual(r.headers['x-automation-key'], 'cle-factice');
      assert.strictEqual(r.headers['x-genie-signature'], undefined);
    });

    await cas('rétrocompatibilité { url, entetes } : en-têtes tels quels, aucune signature', async () => {
      ecrire('entetes', { url: base, entetes: { Authorization: 'Bearer jeton-factice', 'X-Automation-Key': 'jeton-factice' } });
      const c = G.lireWebhook('entetes', WH);
      assert.deepStrictEqual(c.entetes, { Authorization: 'Bearer jeton-factice', 'X-Automation-Key': 'jeton-factice' });
      assert.strictEqual(c.signature, undefined);
      await G.poster(c.url, { a: 1 }, c.entetes, 5000, c.signature);
      const r = recus.pop();
      assert.strictEqual(r.headers.authorization, 'Bearer jeton-factice');
      assert.strictEqual(r.headers['x-genie-signature'], undefined);
    });

    await cas('fichier sans cle, sans entetes ni secret : toujours illisible', () => {
      ecrire('rien', { url: base });
      assert.deepStrictEqual(G.lireWebhook('rien', WH), { illisible: true });
    });
  } finally {
    srv.close();
    try { require('./taches.js').fermer(); } catch (e) { /* rien */ }
    fs.rmSync(DIR, { recursive: true, force: true });
  }
  console.log('test-genie-signature : ' + ok + ' cas ok');
})().catch(e => { console.error(e); process.exit(1); });
