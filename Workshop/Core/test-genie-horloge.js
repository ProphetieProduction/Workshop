// Tests de l'horloge de Genie (décision de Steve, 5 déc. 2026 ; noyau/genie.js tic) : chaque seconde, Genie lit la vitesse et la base
// et décide. Aucun bot ne reçoit deux fois la même tâche à une seconde d'intervalle ; Normale = une tâche par bot joignable ;
// Veille = une seule pour l'équipe, sauf urgente ; Pause = rien sauf urgente du propriétaire ; bots interchangeables (une tâche libre
// nommée pour alpha va à un autre ouvrier libre si alpha est occupé) ; POST refusé = réservation rendue et bot laissé tranquille 60 s.
// Dossier de données TEMPORAIRE (GROK_DONNEES), faux webhooks (GROK_WEBHOOKS) et faux envoi (definirEnvoi) : jamais la vraie base,
// jamais un vrai réveil.   node Workshop/Core/test-genie-horloge.js
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'genie-horloge-'));
const WH = path.join(DIR, 'webhooks'), SANS_GIT = path.join(DIR, 'sans-git');
for (const d of [WH, SANS_GIT]) fs.mkdirSync(d);
for (const k of ['GROK_TACHES_DB', 'GROK_TACHES_EXPORT', 'GROK_REVEILS', 'GROK_REVEILS_JOURNAL', 'GROK_RACINE', 'WORKSHOP_HORLOGE']) delete process.env[k];
Object.assign(process.env, { GROK_DONNEES: DIR, GROK_WEBHOOKS: WH, GROK_TACHES_SANS_MD: '1', GROK_TACHES_SANS_EXPORT: '1', GROK_TACHES_GIT: '1',
  GROK_DEPOTS: JSON.stringify({ utl: SANS_GIT, 'grok-engine': SANS_GIT }) });
const BOTS = ['alpha', 'hotel', 'india'];
for (const b of BOTS) fs.writeFileSync(path.join(WH, b + '.json'), JSON.stringify({ url: 'http://127.0.0.1:9/essai', cle: 'essai' }));

const T = require('./taches.js');
const G = require('./genie.js');
const recus = [];
let codeEnvoi = () => 200, attente = 0;
G.definirEnvoi(async ({ bot, corps }) => { recus.push({ bot, corps }); if (attente) await new Promise(r => setTimeout(r, attente)); return codeEnvoi(bot); }); // faux envoi

const DB = path.join(DIR, 'taches.db');
const dodo = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
function neuve(vitesse) {
  G.arreterHorloge(); // remet aussi à zéro la mémoire des échecs
  T.fermer();
  for (const s of ['', '-wal', '-shm']) fs.rmSync(DB + s, { force: true });
  G.oublier(); recus.length = 0; codeEnvoi = () => 200; attente = 0;
  G.ecrireVitesse(vitesse || 'normale', { par: 'essai' });
  for (const b of BOTS) G.ecrireBot(b, {});
}
let n = 0;
// pour : ancien nom de bot (traduit à l'ajout, T-000760 : bot sans rôle -> palier ouvrier ; steve -> le chargé du projet s'il y en a un).
const tache = (pour, o) => { dodo(3); return T.ajouter(Object.assign({ projet: 'utl', titre: 'Tâche ' + (++n), demandeur: 'steve', destinataire: pour || undefined, source: 'chat' }, o || {})); };
const envoyes = L => L.filter(x => x.etat === 'envoye').map(x => x.bot + ' ' + x.tache).sort();
const vivantes = () => T.passesVivantes();
const voir = id => T.voir(id).tache;

let ok = 0;
const cas = async (nom, f) => { await f(); ok++; console.log('  ok  ' + nom); };

(async () => {
  try {
    await cas('Normale : deux tics de suite -> un seul envoi par bot ; le second tic ne réserve rien', async () => {
      neuve('normale');
      const a1 = tache('alpha'), a2 = tache('alpha'), a3 = tache('alpha'), s1 = tache('india');
      let L = await G.tic();
      assert.deepStrictEqual(envoyes(L), ['alpha ' + a1.id, 'hotel ' + a2.id, 'india ' + a3.id], JSON.stringify(L)); // palier ouvrier : la plus ancienne au premier ouvrier libre
      assert.strictEqual(recus.length, 3);
      for (const b of BOTS) assert.strictEqual((vivantes()[b] || []).length, 1, b + ' a sa passe');
      L = await G.tic();
      assert.deepStrictEqual(envoyes(L), [], 'second tic : personne n\'est réveillé de nouveau');
      assert.strictEqual(recus.length, 3, 'aucun second envoi');
      assert.deepStrictEqual(L.filter(x => x.etat === 'passe-en-cours').map(x => x.bot).sort(), BOTS);
      assert.strictEqual(voir(s1.id).etat, 'envoyee', 'la quatrième attend un ouvrier libre');
      // Le message reste celui d'aujourd'hui : « Lis …AGENTS.md », puis la tâche complète
      const m = recus.find(r => r.bot === 'alpha').corps.message;
      assert.ok(m.startsWith('Lis ') && m.includes('AGENTS.md') && m.includes('genie.js finir ' + a1.id), m);
      // alpha finit : le tic suivant lui donne la troisième (une seule fois)
      G.finir(a1.id, { qui: 'alpha', note: 'fait' }); // finir ne fait que changer l'état (dépôt sans .git : rien à prouver)
      assert.strictEqual(recus.length, 3, 'finir n\'envoie rien');
      L = await G.tic(); assert.deepStrictEqual(envoyes(L), ['alpha ' + s1.id]);
      L = await G.tic(); assert.deepStrictEqual(envoyes(L), []);
    });

    await cas('palier ouvrier : une tâche demandée « pour alpha » (nom traduit : ouvrier) va à hotel si alpha est occupé ; hotel la tient', async () => {
      neuve('normale');
      const x = tache('alpha'), y = tache('alpha');
      assert.strictEqual(G.choisir('alpha', { reserver: true }).tache.id, x.id); // alpha occupé
      const L = await G.tic();
      const pour = envoyes(L);
      assert.strictEqual(pour.length, 1, JSON.stringify(L));
      assert.ok(pour[0].endsWith(' ' + y.id) && !pour[0].startsWith('alpha '), pour[0]);
      const b = pour[0].split(' ')[0];
      const t = voir(y.id);
      assert.deepStrictEqual([t.etat, t.pris_par, t.palier, t.role], ['en-cours', b, 'ouvrier', null], 'en cours, tenue par le bot qui la reçoit ; aucun nom dans l\'adresse');
      // il peut la finir sans --qui (la commande du message)
      G.finir(y.id, { note: 'fait' });
      assert.strictEqual(voir(y.id).etat, 'finie');
      // une tâche commencée reste à son bot ; une tâche de Steve va au chargé de son projet, jamais à un ouvrier
      neuve('normale'); G.ecrireBot('chef', { role: 'charge:utl' }); const WC = path.join(WH, 'chef.json'); fs.writeFileSync(WC, JSON.stringify({ url: 'http://127.0.0.1:9/essai', cle: 'essai' }));
      const c = tache('alpha'); G.choisir('alpha', { reserver: true });
      T.fermer(); const { DatabaseSync } = require('node:sqlite'); const d = new DatabaseSync(DB);
      d.prepare("UPDATE passes SET bail = '2000-01-01T00:00:00.000Z' WHERE tache = ?").run(c.id); d.close(); // passe morte, tâche commencée
      const q = tache('steve');
      const P = G.planifier();
      assert.strictEqual(voir(q.id).role, 'charge:utl', 'adressée à Steve : le chargé de son projet');
      assert.ok(![...P.assigne].some(([b2, t2]) => b2 !== 'chef' && t2.id === q.id), 'jamais à un ouvrier, au chargé seul');
      assert.ok([...P.assigne].some(([b2, t2]) => b2 === 'alpha' && t2.id === c.id), 'commencée : reste à alpha');
      const L2 = await G.tic(); // le tic ramasse la passe morte : la tâche redevient libre et repart (une seule fois)
      assert.strictEqual(envoyes(L2).filter(x2 => x2.endsWith(' ' + c.id)).length, 1, JSON.stringify(L2));
      assert.ok(envoyes(L2).includes('chef ' + q.id), 'le chargé reçoit la tâche de son rôle');
      fs.rmSync(WC);
    });

    await cas('Veille : une seule tâche pour l\'équipe (deux tics de suite) ; une urgente part quand même', async () => {
      neuve('veille');
      tache('alpha'); tache('hotel'); tache('india');
      let L = await G.tic();
      assert.strictEqual(envoyes(L).length, 1, JSON.stringify(L));
      L = await G.tic();
      assert.deepStrictEqual(envoyes(L), [], 'une passe de l\'équipe vit : on la laisse finir');
      assert.strictEqual(recus.length, 1);
      const u = tache('india', { priorite: 'haute', demandeur: 'vision' });
      L = await G.tic();
      assert.strictEqual(envoyes(L).length, 1, JSON.stringify(L));
      assert.ok(envoyes(L)[0].endsWith(' ' + u.id), 'l\'urgente part même si une autre roule');
      L = await G.tic(); assert.deepStrictEqual(envoyes(L), []);
      assert.strictEqual(recus.length, 2);
    });

    await cas('Pause : rien ne part, sauf une tâche urgente demandée par le propriétaire', async () => {
      neuve('pause');
      tache('alpha'); tache('hotel'); tache('india', { priorite: 'haute', demandeur: 'vision' });
      let L = await G.tic();
      assert.deepStrictEqual(envoyes(L), []); assert.strictEqual(recus.length, 0);
      const u = tache('alpha', { priorite: 'haute', demandeur: 'steve' });
      L = await G.tic();
      assert.deepStrictEqual(envoyes(L), ['alpha ' + u.id]);
      L = await G.tic(); assert.deepStrictEqual(envoyes(L), []);
      assert.strictEqual(recus.length, 1);
    });

    await cas('POST refusé : réservation rendue tout de suite, le bot n\'est pas re-tenté à chaque seconde', async () => {
      neuve('normale');
      G.ecrireBot('hotel', { actif: 'non' }); G.ecrireBot('india', { actif: 'non' });
      const t = tache('alpha');
      codeEnvoi = () => 500;
      let L = await G.tic();
      assert.strictEqual(L.find(x => x.bot === 'alpha').etat, 'echec');
      assert.deepStrictEqual(vivantes(), {}, 'passe rendue');
      assert.strictEqual(voir(t.id).etat, 'envoyee');
      codeEnvoi = () => 200;
      for (let i = 0; i < 3; i++) { L = await G.tic(); assert.deepStrictEqual(envoyes(L), [], 'alpha attend avant un nouvel essai'); }
      assert.strictEqual(recus.length, 1, 'un seul POST vers alpha');
      G.arreterHorloge(); // oublie les échecs (comme 60 s plus tard)
      L = await G.tic(); assert.deepStrictEqual(envoyes(L), ['alpha ' + t.id]);
    });

    await cas('un tic ne chevauche jamais le précédent ; tour --a-sec = ce que le tic ferait, sans rien réserver', async () => {
      neuve('normale');
      const a = tache('alpha'), p = tache('hotel');
      const sim = await G.tour();
      assert.deepStrictEqual(sim.filter(x => x.etat === 'a-sec').map(x => x.bot + ' ' + x.tache).sort(), ['alpha ' + a.id, 'hotel ' + p.id]);
      assert.deepStrictEqual(vivantes(), {}); assert.strictEqual(recus.length, 0);
      attente = 150;
      const [L1, L2] = await Promise.all([G.tic(), G.tic()]);
      assert.deepStrictEqual(envoyes(L1), ['alpha ' + a.id, 'hotel ' + p.id]);
      assert.deepStrictEqual(L2.map(x => x.etat), ['saute']);
      assert.strictEqual(recus.length, 2);
    });

    await cas('seul chemin d\'envoi : ajouter, souhait, vitesse, bloquer, finir et bail échu n\'envoient rien ; le tic suivant décide', async () => {
      neuve('pause');
      const a = tache('alpha'); T.souhait({ idee: 'Une idée toute neuve pour la carte du monde', de: 'steve', par: 'atelier', projet: 'utl', pour: 'hotel' });
      G.ecrireVitesse('normale', { par: 'essai' });
      assert.strictEqual(recus.length, 0, 'rien avant le tic');
      const L = await G.tic();
      assert.ok(envoyes(L).includes('alpha ' + a.id), JSON.stringify(L));
      const n1 = recus.length;
      G.bloquer(a.id, { qui: 'alpha', raison: 'essai' }); assert.strictEqual(recus.length, n1, 'bloquer n\'envoie rien');
      T.fermer(); const { DatabaseSync } = require('node:sqlite'); const d = new DatabaseSync(DB);
      d.exec("UPDATE passes SET bail = '2000-01-01T00:00:00.000Z' WHERE fin IS NULL"); d.close(); // bail échu
      T.ramasser(); assert.strictEqual(recus.length, n1, 'un bail échu n\'envoie rien ; la tâche redevient libre pour le tic');
      assert.ok((await G.tic()).some(x => x.etat === 'envoye'), 'le tic suivant redonne');
    });

    await cas('l\'horloge ne démarre jamais sur une base d\'essai ni avec WORKSHOP_HORLOGE=0', async () => {
      assert.strictEqual(G.demarrerHorloge(), null);
      process.env.WORKSHOP_HORLOGE = '0'; assert.strictEqual(G.demarrerHorloge(), null); delete process.env.WORKSHOP_HORLOGE;
    });

    G.arreterHorloge(); T.fermer();
    console.log('test-genie-horloge : OK (' + ok + ' cas) — données d\'essai dans ' + DIR);
  } catch (e) {
    console.error(e); process.exitCode = 1;
  } finally { G.definirEnvoi(null); try { T.fermer(); } catch (e) { /* rien */ } }
})();
