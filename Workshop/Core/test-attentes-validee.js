// Tests des dépendances entre tâches (table attentes) : une tâche aval ne se débloque que lorsque son prérequis est VALIDÉ
// (shift left, 22 déc. 2026 : T-000826 avait été lancée dès que T-000825 était « finie », puis T-000825 a été refusée par Arthur).
//   prérequis en-cours            -> aval bloquée
//   prérequis finie (en revue)    -> aval toujours bloquée
//   prérequis refusé (envoyee)    -> aval bloquée
//   prérequis validee             -> aval débloquée et attribuée
// Base et webhooks temporaires, faux envoi : jamais la vraie base, jamais un vrai réveil.
//   node Workshop/Core/test-attentes-validee.js
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'attentes-validee-'));
const WH = path.join(DIR, 'webhooks'), SANS_GIT = path.join(DIR, 'sans-git');
for (const d of [WH, SANS_GIT]) fs.mkdirSync(d);
for (const k of ['GROK_TACHES_DB', 'GROK_TACHES_EXPORT', 'GROK_REVEILS', 'GROK_REVEILS_JOURNAL', 'GROK_RACINE', 'WORKSHOP_HORLOGE']) delete process.env[k];
Object.assign(process.env, { GROK_DONNEES: DIR, GROK_WEBHOOKS: WH, GROK_TACHES_SANS_MD: '1', GROK_TACHES_SANS_EXPORT: '1', GROK_TACHES_GIT: '1',
  GROK_DEPOTS: JSON.stringify({ utl: SANS_GIT, 'grok-engine': SANS_GIT }) });
const BOTS = ['alpha', 'bravo'];
for (const b of BOTS) fs.writeFileSync(path.join(WH, b + '.json'), JSON.stringify({ url: 'http://127.0.0.1:9/essai', cle: 'essai' }));

const T = require('./taches.js');
const G = require('./genie.js');
const recus = [];
G.definirEnvoi(async ({ bot, corps }) => { recus.push({ bot, tache: corps.tache }); return 200; });

let n = 0;
for (const b of BOTS) G.ecrireBot(b, { actif: true, role: 'specialiste:' + b });
G.ecrireVitesse('normale', { par: 'essai' });
const tache = (pour, titre) => T.ajouter({ projet: 'utl', titre, demandeur: 'steve', role: 'specialiste:' + pour, source: 'chat' });
const etat = id => T.voir(id).tache.etat;
const envoyes = L => L.filter(x => x.etat === 'envoye').map(x => x.bot + ' ' + x.tache).sort();
const passeVivante = t => T.ouvrir().prepare('SELECT * FROM passes WHERE tache = ? AND fin IS NULL').get(t);
const refuse = (fn, motif) => { try { fn(); } catch (e) { assert.match(e.message, motif, 'refus attendu : ' + e.message); return; } assert.fail('aurait dû être refusée'); };

let ok = 0;
const cas = async (nom, f) => { await f(); ok++; console.log('  ok  ' + nom); };

(async () => {
  try {
    const a = tache('alpha', 'Assemblage de la scène ' + (++n));
    const b = tache('bravo', 'Build APK de la scène ' + (++n));
    T.declarer(b.id, [a.id], 'steve');

    await cas('prérequis en-cours : la tâche aval reste bloquée', async () => {
      const L = await G.tic();
      assert.deepStrictEqual(envoyes(L), ['alpha ' + a.id], 'alpha reçoit le prérequis, bravo rien');
      assert.strictEqual(etat(a.id), 'en-cours');
      assert.strictEqual(etat(b.id), 'envoyee');
      assert.ok(!passeVivante(b.id), 'aucune passe sur la tâche aval');
      assert.ok(T.enAttente(T.ouvrir(), [b.id]).has(b.id), 'la base voit la dépendance non satisfaite');
      refuse(() => T.changer(b.id, 'prendre', 'bravo'), /attend/);
    });

    await cas('prérequis finie (en attente de revue) : la tâche aval reste bloquée', async () => {
      const r = await G.finir(a.id, { qui: 'alpha', note: 'scène assemblée' });
      assert.strictEqual((r.tache || r).etat, 'finie');
      assert.strictEqual(etat(a.id), 'finie');
      assert.deepStrictEqual(envoyes(await G.tic()), [], 'finie ne débloque pas la tâche aval');
      assert.strictEqual(etat(b.id), 'envoyee');
      assert.ok(!passeVivante(b.id), 'aucune passe sur la tâche aval');
      assert.strictEqual(T.attenteDe(T.ouvrir(), b.id)[0].ok, false, 'finie ne compte pas comme satisfaite');
      refuse(() => T.changer(b.id, 'prendre', 'bravo'), /attend/);
    });

    await cas('prérequis refusé (retour à envoyee) : la tâche aval reste bloquée', async () => {
      T.changer(a.id, 'refuser', 'steve', 'la glue ne suit pas la direction retenue');
      assert.strictEqual(etat(a.id), 'envoyee');
      const L = await G.tic();
      assert.ok(!envoyes(L).some(x => x.endsWith(b.id)), 'la tâche aval n\'est pas donnée : ' + JSON.stringify(envoyes(L)));
      assert.strictEqual(etat(b.id), 'envoyee');
      assert.ok(!passeVivante(b.id), 'aucune passe sur la tâche aval');
      refuse(() => T.changer(b.id, 'prendre', 'bravo'), /attend/);
    });

    await cas('prérequis refinie puis validée : la tâche aval est débloquée et attribuée', async () => {
      if (etat(a.id) !== 'en-cours') T.changer(a.id, 'prendre', 'alpha');
      await G.finir(a.id, { qui: 'alpha', note: 'scène corrigée' });
      assert.strictEqual(etat(a.id), 'finie');
      assert.deepStrictEqual(envoyes(await G.tic()), [], 'refinie mais pas encore validée : toujours bloquée');
      T.changer(a.id, 'valider', 'steve', 'scène acceptée');
      assert.strictEqual(etat(a.id), 'validee');
      assert.ok(!T.enAttente(T.ouvrir(), [b.id]).has(b.id), 'la dépendance est satisfaite');
      const L = await G.tic();
      assert.deepStrictEqual(envoyes(L), ['bravo ' + b.id], 'validée : bravo reçoit la tâche aval');
      assert.strictEqual(etat(b.id), 'en-cours');
      assert.ok(passeVivante(b.id), 'une passe est ouverte sur la tâche aval');
    });

    await cas('prérequis jeté : ne libère toujours pas (comportement conservé)', async () => {
      const c = tache('alpha', 'Prérequis jeté ' + (++n));
      const d = tache('bravo', 'Aval du prérequis jeté ' + (++n));
      T.declarer(d.id, [c.id], 'steve');
      T.changer(c.id, 'jeter', 'steve', 'abandonné');
      assert.strictEqual(etat(c.id), 'jetee');
      assert.ok(T.enAttente(T.ouvrir(), [d.id]).has(d.id), 'jetée ne libère pas');
    });

    console.log('TOTAL ' + ok + '/5');
    G.arreterHorloge(); T.fermer();
    fs.rmSync(DIR, { recursive: true, force: true });
  } catch (e) { console.error(e); process.exit(1); }
})();
