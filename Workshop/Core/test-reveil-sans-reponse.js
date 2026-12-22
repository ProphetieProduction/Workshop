// Tests du réveil sans réponse (shift left, 22 déc. 2026 ; genie.js surveillerReveils).
// (a) bot webhook muet 4 min -> une seule relance du même message, qui dit d'ignorer la relance si le bot travaille déjà ;
// (b) toujours muet ensuite -> la passe n'est JAMAIS retirée au bot avant la fin de son bail (un bot qui travaille peut rester
// muet dans la base jusqu'à « genie finir ») ; (c) bot qui a donné signe de vie -> jamais relancé ;
// (d) passe Codex -> jamais touchée ; (e) toute commande genie sous l'identité d'un bot note son contact. Base et webhooks temporaires, faux envoi : jamais la vraie base, jamais un vrai réveil.
//   node Workshop/Core/test-reveil-sans-reponse.js
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'genie-reveil-'));
const WH = path.join(DIR, 'webhooks'), SANS_GIT = path.join(DIR, 'sans-git');
for (const d of [WH, SANS_GIT]) fs.mkdirSync(d);
for (const k of ['GROK_TACHES_DB', 'GROK_TACHES_EXPORT', 'GROK_REVEILS', 'GROK_REVEILS_JOURNAL', 'GROK_RACINE', 'WORKSHOP_HORLOGE']) delete process.env[k];
Object.assign(process.env, { GROK_DONNEES: DIR, GROK_WEBHOOKS: WH, GROK_TACHES_SANS_MD: '1', GROK_TACHES_SANS_EXPORT: '1', GROK_TACHES_GIT: '1',
  GROK_DEPOTS: JSON.stringify({ utl: SANS_GIT, 'grok-engine': SANS_GIT }) });
process.env.GROK_REVEILS = path.join(DIR, 'reveils.json');
const SUIVI = path.join(DIR, 'reveils-passes.json');
const BOTS = ['alpha', 'hotel'];
for (const b of BOTS) fs.writeFileSync(path.join(WH, b + '.json'), JSON.stringify({ url: 'http://127.0.0.1:9/essai', cle: 'essai' }));

const T = require('./taches.js');
const G = require('./genie.js');
const recus = [];
G.definirEnvoi(async ({ bot, corps }) => { recus.push({ bot, tache: corps.tache, passe: corps.passe && corps.passe.id, raison: corps.raison, message: corps.message }); return 200; });
const contact = b => db().prepare('SELECT * FROM contacts WHERE bot = ?').get(b);
const { execFileSync } = require('child_process');

const DB = path.join(DIR, 'taches.db');
const dodo = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
let n = 0;
function neuve() {
  G.arreterHorloge(); T.fermer();
  for (const s of ['', '-wal', '-shm']) fs.rmSync(DB + s, { force: true });
  G.oublier(); recus.length = 0;
  fs.rmSync(SUIVI, { force: true }); // suivi des relances remis à zéro avec la base
  G.ecrireVitesse('normale', { par: 'essai' });
  for (const b of BOTS) G.ecrireBot(b, { actif: true });
}
const tache = () => { dodo(3); return T.ajouter({ projet: 'utl', titre: 'Tâche réveil ' + (++n), demandeur: 'steve', source: 'chat' }); };
const db = () => T.ouvrir();
const passe = id => db().prepare('SELECT * FROM passes WHERE id = ?').get(id);
const ouverte = t => db().prepare('SELECT * FROM passes WHERE tache = ? AND fin IS NULL').get(t);
// Recule la relance enregistrée de m minutes (le temps passe aussi pour elle).
function vieillirRelance(id, m) {
  const S = JSON.parse(fs.readFileSync(SUIVI, 'utf8'));
  if (S[id] && S[id].relance) S[id].relance = new Date(Date.parse(S[id].relance) - m * 60000).toISOString();
  fs.writeFileSync(SUIVI, JSON.stringify(S));
}
// Vieillit une passe de m minutes (début et bail reculés ensemble, comme si elle avait été ouverte plus tôt).
function vieillir(id, m) {
  const p = passe(id), d = x => new Date(Date.parse(x) - m * 60000).toISOString();
  db().prepare('UPDATE passes SET debut = ?, bail = ? WHERE id = ?').run(d(p.debut), d(p.bail), id);
}
const reveils = L => L.filter(x => String(x.etat).startsWith('reveil-')).map(x => x.etat + ' ' + x.bot + ' ' + x.tache);
let ok = 0;
const cas = async (nom, f) => { await f(); ok++; console.log('  ok  ' + nom); };

(async () => {
  try {
    await cas('(a) bot muet : rien avant 4 min ; à 4 min une seule relance du même message ; pas de seconde relance', async () => {
      neuve();
      const t = tache();
      let L = await G.tic();
      const p = ouverte(t.id);
      assert.ok(p, 'passe ouverte');
      assert.strictEqual(recus.length, 1);
      vieillir(p.id, 3);
      L = await G.tic(); assert.deepStrictEqual(reveils(L), []); assert.strictEqual(recus.length, 1, 'avant 4 min : rien');
      vieillir(p.id, 1.5);
      L = await G.tic(); assert.deepStrictEqual(reveils(L), ['reveil-relance ' + p.bot + ' ' + t.id], JSON.stringify(L));
      assert.strictEqual(recus.length, 2);
      assert.strictEqual(recus[1].bot, p.bot); assert.strictEqual(recus[1].passe, p.id, 'la relance porte la même passe');
      assert.match(recus[1].raison, /relance de Genie/);
      assert.ok(recus[1].message.includes('Genie te confie une tâche : ' + t.id) && recus[1].message.includes('Finie : '), 'la relance reprend le même message');
      assert.match(recus[1].message, /si tu travailles déjà sur cette passe/);
      L = await G.tic(); L = await G.tic();
      assert.deepStrictEqual(reveils(L), []); assert.strictEqual(recus.length, 2, 'une seule relance');
      assert.strictEqual(passe(p.id).fin, null, 'la passe reste ouverte après la relance');
    });

    await cas('(b) toujours muet après la relance : la passe reste au bot (aucune libération courte), même après 30 min', async () => {
      neuve();
      const t = tache();
      await G.tic();
      const p = ouverte(t.id);
      vieillir(p.id, 4.5);
      let L = await G.tic(); assert.deepStrictEqual(reveils(L), ['reveil-relance ' + p.bot + ' ' + t.id]);
      for (const m of [4.5, 10, 15]) {
        vieillir(p.id, m); vieillirRelance(p.id, m);
        L = await G.tic();
        assert.deepStrictEqual(reveils(L), [], JSON.stringify(L));
        assert.strictEqual(passe(p.id).fin, null, 'passe toujours ouverte');
        assert.strictEqual(ouverte(t.id).bot, p.bot, 'la tâche reste au même bot');
      }
      assert.strictEqual(recus.length, 2, 'une seule relance');
      assert.strictEqual(T.voir(t.id).tache.etat, 'en-cours');
    });

    await cas('(b2) toujours muet : le bail de 2 h reste le seul délai, la passe échue est ramassée comme avant', async () => {
      neuve();
      const t = tache();
      await G.tic();
      const p = ouverte(t.id);
      vieillir(p.id, 4.5); await G.tic();
      vieillir(p.id, 116);
      await G.tic();
      const f = passe(p.id);
      assert.ok(f.fin, 'passe échue ramassée'); assert.notStrictEqual(f.motif, 'reveil-sans-reponse');
    });

    await cas('(c) bot qui a donné signe de vie (contact) : jamais relancé, même après 20 min', async () => {
      neuve();
      const t = tache();
      await G.tic();
      const p = ouverte(t.id);
      assert.ok(p, 'passe ouverte');
      T.noterContact(p.bot, 'taches passe');
      vieillir(p.id, 20);
      let L = await G.tic(); L = L.concat(await G.tic());
      assert.deepStrictEqual(reveils(L), []);
      assert.strictEqual(passe(p.id).fin, null);
      assert.strictEqual(recus.length, 1);
    });

    await cas('(c2) signe de vie par une action du bot dans l historique, ou par un bail renouvelé', async () => {
      neuve();
      const t = tache();
      await G.tic();
      const p = ouverte(t.id);
      T.noter(t.id, p.bot, 'je commence');
      vieillir(p.id, 20);
      let L = await G.tic();
      assert.deepStrictEqual(reveils(L), []); assert.strictEqual(passe(p.id).fin, null);

      neuve();
      const t2 = tache();
      await G.tic();
      const p2 = ouverte(t2.id);
      vieillir(p2.id, 20);
      T.renouvelerBail(p2.id, p2.bot);
      L = await G.tic();
      assert.deepStrictEqual(reveils(L), []); assert.strictEqual(passe(p2.id).fin, null);
      assert.strictEqual(recus.length, 1);
    });

    await cas('(c3) le bot donne signe de vie entre le réveil et la relance : pas de relance', async () => {
      neuve();
      const t = tache();
      await G.tic();
      const p = ouverte(t.id);
      vieillir(p.id, 3.5); await G.tic();
      T.noterContact(p.bot, 'taches voir');
      vieillir(p.id, 1.5);
      const L = await G.tic();
      assert.deepStrictEqual(reveils(L), []); assert.strictEqual(passe(p.id).fin, null);
      assert.strictEqual(recus.length, 1);
    });

    await cas('(d) passe Codex sans signe de vie : jamais touchée par ce garde-fou', async () => {
      neuve();
      const t = tache();
      await G.tic();
      const p = ouverte(t.id);
      db().prepare("UPDATE passes SET outil = 'codex' WHERE id = ?").run(p.id);
      vieillir(p.id, 30);
      let L = await G.tic(); L = L.concat(await G.tic());
      assert.deepStrictEqual(reveils(L), []);
      assert.strictEqual(passe(p.id).fin, null);
      assert.strictEqual(recus.length, 1);
    });

    await cas('(e) toute commande genie sous l identité d un bot note son contact (lecture comme écriture, finir sans --qui compris)', async () => {
      neuve();
      const env = Object.assign({}, process.env);
      const g = (...a) => { try { return execFileSync(process.execPath, [require('path').join(__dirname, 'genie.js'), ...a], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { return ''; } };
      db().prepare("DELETE FROM contacts WHERE bot = 'alpha'").run();
      g('bots', '--qui', 'alpha');
      let c = contact('alpha'); assert.ok(c && c.commande === 'genie bots', 'lecture genie bots --qui : ' + JSON.stringify(c));
      db().prepare("DELETE FROM contacts WHERE bot = 'alpha'").run();
      g('plan', '--qui', 'alpha');
      c = contact('alpha'); assert.ok(c && c.commande === 'genie plan', 'lecture genie plan --qui : ' + JSON.stringify(c));
      const t = tache();
      await G.tic();
      const p = ouverte(t.id);
      db().prepare('DELETE FROM contacts WHERE bot = ?').run(p.bot);
      g('bloquer', t.id, '--raison', 'essai sans --qui');
      c = contact(p.bot);
      assert.ok(c && c.commande === 'genie bloquer', 'genie bloquer sans --qui note le bot qui tient la tâche : ' + JSON.stringify(c));
      assert.ok(passe(p.id).fin, 'passe close par bloquer');
    });

    console.log('TOTAL ' + ok + '/8');
    T.fermer();
    fs.rmSync(DIR, { recursive: true, force: true });
  } catch (e) { console.error(e); process.exit(1); }
})();

