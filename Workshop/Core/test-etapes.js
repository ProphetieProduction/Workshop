// Test des étapes d'un projet (plan béton P3.4) : une tâche de l'étape 2 n'est ni donnée ni prise tant qu'une tâche de l'étape 1 du
// même projet n'est pas fermée (validée, jetée ou fusionnée). Quand l'étape 1 se ferme, l'étape 2 part, et la base l'annonce une seule
// fois au chargé du projet. Une tâche sans étape n'est jamais retenue. Aucun feu vert du propriétaire n'est demandé.
// Base et webhooks TEMPORAIRES ; faux envoi (definirEnvoi) : jamais la vraie base, jamais un vrai envoi.
//   node Workshop/Core/test-etapes.js
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'etapes-'));
const SANS_GIT = path.join(DIR, 'sans-git'), WH = path.join(DIR, 'webhooks');
for (const d of [SANS_GIT, WH]) fs.mkdirSync(d);
for (const k of ['GROK_TACHES_EXPORT', 'GROK_REVEILS', 'GROK_REVEILS_JOURNAL', 'GROK_RACINE']) delete process.env[k];
Object.assign(process.env, { GROK_TACHES_DB: path.join(DIR, 'taches.db'), GROK_DONNEES: DIR, GROK_WEBHOOKS: WH, GROK_TACHES_SANS_MD: '1', GROK_TACHES_SANS_EXPORT: '1',
  GROK_TACHES_GIT: '1', GROK_DEPOTS: JSON.stringify({ utl: SANS_GIT, 'grok-engine': SANS_GIT }) });
for (const b of ['dev1', 'dev2', 'chef']) fs.writeFileSync(path.join(WH, b + '.json'), JSON.stringify({ url: 'http://127.0.0.1:9/essai', cle: 'cle-essai' }));

const T = require('./taches.js'), G = require('./genie.js');
assert.ok(path.resolve(T.fichierBase()).startsWith(path.resolve(DIR)), 'base d\'essai seulement');
const recus = [];
G.definirEnvoi(({ bot, corps }) => { recus.push({ bot, corps }); return 200; });
G.ecrireVitesse('normale', { par: 'essai' });
for (const b of ['dev1', 'dev2']) G.ecrireBot(b, {});
G.ecrireBot('chef', { role: 'charge:utl' });

const dodo = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const code = (fn, c, re) => { try { fn(); } catch (e) { assert.strictEqual(e.code_sortie, c, e.message); if (re) assert.match(e.message, re); return e; } assert.fail('aurait dû échouer'); };
const nouvelle = (titre, etape, projet) => { dodo(3); return T.ajouter({ projet: projet || 'utl', titre, demandeur: 'steve', source: 'chat', preuve: etape ? T.lirePreuve({ etape }) : null }); };
const etat = id => T.voir(id).tache.etat;
const envoyes = L => L.filter(x => x.etat === 'envoye').map(x => x.tache).sort();
const rappels = L => L.filter(x => x.etat === 'rappele');
const qui = (L, id) => (L.find(x => x.etat === 'envoye' && x.tache === id) || {}).bot;

let ok = 0;
const cas = async (nom, f) => { await f(); ok++; console.log('ok   ' + nom); };

(async () => {
  try {
    let a, b, deux, libre, autre;
    await cas('l\'étape 2 est retenue tant que l\'étape 1 est ouverte ; elle ne se prend pas à la main non plus', async () => {
      a = nouvelle('Étape 1, A', 1); b = nouvelle('Étape 1, B', 1); deux = nouvelle('Étape 2', 2);
      const P = G.planifier();
      assert.match(P.attend.get(deux.id), /attend la fin de l'étape 1 du projet utl/);
      const L = await G.tic();
      assert.deepStrictEqual(envoyes(L), [a.id, b.id].sort());
      code(() => T.changer(deux.id, 'prendre', 'chef', '', {}), 4); // pas à lui de toute façon
      G.ecrireBot('dev3', {}); // sans webhook : pas joignable, mais peut prendre à la main
      code(() => T.changer(deux.id, 'prendre', 'dev3', '', { attribuer: true }), 4, /étape 1/);
      G.ecrireBot('dev3', { actif: 'non' });
    });
    await cas('une tâche sans étape, ou d\'un autre projet, n\'est jamais retenue ; finies (pas encore jugées), l\'étape 1 reste ouverte', async () => {
      libre = nouvelle('Sans étape'); autre = nouvelle('Autre projet, étape 2', 2, 'grok-engine');
      for (const t of [a, b]) G.finir(t.id, { qui: T.voir(t.id).tache.pris_par, note: 'fait' });
      recus.length = 0;
      const L = await G.tic();
      assert.deepStrictEqual(envoyes(L), [autre.id, libre.id].sort());
      assert.ok(!envoyes(L).includes(deux.id));
      assert.deepStrictEqual(rappels(L).map(x => x.taches.sort()), [[a.id, b.id].sort()], 'le chargé reçoit les deux tâches à juger');
      assert.deepStrictEqual(recus.find(r => r.bot === 'chef').corps.rappel.etapes_fermees, []);
    });
    await cas('la dernière validation de l\'étape 1 ouvre l\'étape 2 : elle part au tic suivant, et le chargé reçoit le résumé une fois', async () => {
      for (const t of [libre, autre]) G.finir(t.id, { qui: T.voir(t.id).tache.pris_par, note: 'fait' });
      T.changer(a.id, 'valider', 'chef');
      assert.match(G.planifier().attend.get(deux.id), /étape 1/, 'B attend encore son jugement');
      T.changer(b.id, 'valider', 'chef');
      recus.length = 0;
      const L = await G.tic();
      assert.deepStrictEqual(envoyes(L), [deux.id]);
      const r = recus.find(x => x.bot === 'chef');
      assert.deepStrictEqual(r.corps.rappel.etapes_fermees, [1]);
      assert.match(r.corps.message, /Étape 1 fermée : 2 tâche\(s\), 2 validée\(s\), 0 jetée\(s\)\. L'étape 2 s'ouvre/);
      assert.match(r.corps.message, new RegExp(deux.id + ' : Étape 2'));
      assert.ok(!recus.some(x => x.bot === 'steve'));
      recus.length = 0;
      assert.deepStrictEqual(rappels(await G.tic()), [], 'pas deux fois');
    });
    await cas('l\'étape 2 fermée sans étape 3 : le chargé est invité à la découper', async () => {
      G.finir(deux.id, { qui: T.voir(deux.id).tache.pris_par, note: 'fait' });
      T.changer(deux.id, 'valider', 'chef');
      recus.length = 0;
      await G.tic();
      const m = recus.find(x => x.bot === 'chef').corps.message;
      assert.match(m, /Étape 2 fermée[\s\S]*L'étape 3 n'a aucune tâche[\s\S]*taches\.js ajouter "titre" --projet utl --de chef --etape 3/);
    });
    await cas('une étape jetée compte comme fermée ; un refus rouvre l\'étape et retient de nouveau la suivante', async () => {
      const x = nouvelle('Étape 4, X', 4), y = nouvelle('Étape 5, Y', 5);
      assert.match(G.planifier().attend.get(y.id), /étape 4/);
      await G.tic(); G.finir(x.id, { qui: T.voir(x.id).tache.pris_par, note: 'fait' });
      T.changer(x.id, 'refuser', 'chef', 'à refaire');
      assert.match(G.planifier().attend.get(y.id), /étape 4/);
      T.changer(x.id, 'jeter', 'steve', 'abandonnée');
      assert.strictEqual(etat(x.id), 'jetee');
      assert.strictEqual(G.planifier().attend.get(y.id), undefined);
    });
    console.log(ok + ' cas, tous passés.');
  } catch (e) {
    console.error('ÉCHEC : ' + (e && e.stack || e));
    process.exitCode = 1;
  } finally {
    try { T.fermer(); } catch (e) { /* rien */ }
    try { fs.rmSync(DIR, { recursive: true, force: true }); } catch (e) { /* Windows : un fichier encore tenu */ }
  }
})();
