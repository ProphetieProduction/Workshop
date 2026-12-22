// Test : chaque message de Genie (horloge) commence par « Lis <chemin complet de AGENTS.md> », puis donne la tâche,
// et la section promise existe dans ce fichier avec les commandes de fin existantes. Dossier de données TEMPORAIRE, faux webhook, faux envoi :
// jamais la vraie base, jamais un vrai réveil.
//   node Workshop/Core/test-genie-lis.js
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'genie-lis-'));
const WH = path.join(DIR, 'webhooks'); fs.mkdirSync(WH);
for (const k of ['GROK_TACHES_DB', 'GROK_TACHES_EXPORT', 'GROK_REVEILS', 'GROK_REVEILS_JOURNAL', 'GROK_RACINE']) delete process.env[k];
Object.assign(process.env, { GROK_DONNEES: DIR, GROK_WEBHOOKS: WH, GROK_TACHES_SANS_MD: '1', GROK_TACHES_SANS_EXPORT: '1', GROK_TACHES_GIT: '1' });
fs.writeFileSync(path.join(WH, 'alpha.json'), JSON.stringify({ url: 'http://127.0.0.1:9/essai-secret-adresse', cle: 'cle-tres-secrete-essai' }));

const T = require('./taches.js');
const G = require('./genie.js');
const recus = [];
G.definirEnvoi(({ bot, corps }) => { recus.push({ bot, corps }); return 200; }); // faux envoi : rien ne sort de la machine

const FICHIER = G.FICHIER_INSTRUCTIONS();
// Copie publique sans AGENTS.md à la racine : le test écrit un fichier d'essai avec les deux sections attendues, et le retire à la fin.
if (!fs.existsSync(FICHIER)) {
  fs.writeFileSync(FICHIER, ['# AGENTS.md (essai)', '', '## When Genie wakes you with a task', 'Execute the task directly yourself. Do not shell out to an external coding CLI. only the files you changed. Test only what you touched. Commit locally.', 'genie.js finir <id> / genie.js bloquer <id> --raison. node Workshop/Core/classeur.js regles --qui <bot>', '', '## When the base calls you back as project lead', 'taches.js valider <id> / taches.js refuser <id>. step closed', ''].join('\n'));
  process.on('exit', () => { try { fs.unlinkSync(FICHIER); } catch (e) { /* déjà retiré */ } });
}
const DEBUT = 'Lis ' + FICHIER;
let ok = 0;
const cas = async (nom, f) => { await f(); ok++; console.log('  ok  ' + nom); };

(async () => {
  try {
    await cas('le fichier choisi est AGENTS.md à la racine du dépôt, en chemin complet, et il existe', () => {
      assert.ok(path.isAbsolute(FICHIER), FICHIER);
      assert.strictEqual(path.basename(FICHIER), 'AGENTS.md');
      assert.strictEqual(path.dirname(FICHIER), require('./chemins.js').ENGINE);
      assert.ok(fs.existsSync(FICHIER), 'absent : ' + FICHIER);
    });

    await cas('le fichier a la section du bot : outils, pas de copie, test, commit, et seulement finir / bloquer (états existants)', () => {
      const c = fs.readFileSync(FICHIER, 'utf8'), i = c.indexOf('## When Genie wakes you with a task');
      assert.ok(i >= 0, 'section absente');
      const fin = c.indexOf('\n## ', i + 1), s = c.slice(i, fin < 0 ? undefined : fin); // jusqu'à la section suivante
      for (const m of [/Execute the task directly yourself/, /Do not shell out to an external coding CLI/, /only the files you changed/, /Test only what you touched/, /Commit locally/, /genie\.js finir <id>/, /genie\.js bloquer <id> --raison/]) assert.match(s, m);
      assert.ok(s.split('\n').length < 20, 'la section doit rester courte');
      // La section du chargé rappelé par la base (plan béton P3.3, P3.4) : les deux gestes et l'étape qui se ferme.
      const k = c.indexOf('## When the base calls you back as project lead');
      assert.ok(k >= 0, 'section du chargé absente');
      const r = c.slice(k);
      for (const m of [/taches\.js valider <id>/, /taches\.js refuser <id>/, /step closed/]) assert.match(r, m);
      assert.ok(r.split('\n').length < 15, 'la section du chargé doit rester courte');
    });

    await cas('messageTache : commence par « Lis <chemin> », puis la tâche, puis la seule commande de fin', () => {
      const m = G.messageTache({ id: 'T-000001', projet: 'utl', titre: 'Un titre', details: 'Des détails' }, null);
      assert.ok(m.startsWith(DEBUT), m.slice(0, 200));
      assert.ok(m.indexOf('Genie te confie une tâche : T-000001') > DEBUT.length, 'la tâche vient après la consigne de lecture');
      assert.match(m, /genie\.js finir T-000001/); assert.match(m, /genie\.js bloquer T-000001 --raison/);
    });

    await cas('tic réel (faux envoi) : le message reçu par le bot commence par « Lis <chemin> » et contient la tâche', async () => {
      G.ecrireBot('alpha', {});
      const t = T.ajouter({ projet: 'utl', titre: 'Tâche de lecture', demandeur: 'steve', destinataire: 'alpha', source: 'chat' });
      G.ecrireVitesse('normale', { par: 'essai' });
      const L = await G.tic();
      assert.ok(L.some(x => x.etat === 'envoye' && x.bot === 'alpha' && x.tache === t.id), JSON.stringify(L));
      assert.strictEqual(recus.length, 1);
      const m = recus[0].corps.message;
      assert.ok(m.startsWith(DEBUT), m.slice(0, 200));
      assert.ok(m.includes(t.id) && m.includes('Tâche de lecture'));
      assert.ok(!m.includes('essai-secret-adresse') && !m.includes('cle-tres-secrete-essai'), 'jamais l\'adresse ni la clé');
    });

    await cas('plus de réveil « des réponses t\'attendent » : l\'horloge ne donne que des tâches', async () => {
      assert.strictEqual(G.messageReponses, undefined);
    });

    console.log('test-genie-lis : ' + ok + ' cas OK');
  } catch (e) {
    console.error('ÉCHEC : ' + (e && e.stack || e));
    process.exitCode = 1;
  } finally {
    T.fermer();
    try { fs.rmSync(DIR, { recursive: true, force: true }); } catch (e) { /* Windows : fichier encore ouvert */ }
  }
})();