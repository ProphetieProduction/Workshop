// Tests de Genie, seul maître de la vitesse (noyau/genie.js) : la variable (cinq états, écriture sans verrou), le choix de la tâche,
// l'horloge (tic : message complet, jamais deux envois à un bot occupé), finir/bloquer avec leurs gardes (rien d'autre), les dépendances,
// tour (simulation du prochain tic), passe-permise.
// Dossier de données TEMPORAIRE (GROK_DONNEES), faux webhooks (GROK_WEBHOOKS) et faux envoi (definirEnvoi) : jamais la vraie base,
// jamais un vrai envoi. Le dépôt git des gardes est un dépôt temporaire.
//   node Workshop/Core/test-genie-vitesse.js
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const { execFileSync, spawnSync } = require('child_process');

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'genie-vitesse-'));
const WH = path.join(DIR, 'webhooks'), DEPOT = path.join(DIR, 'depot'), SANS_GIT = path.join(DIR, 'sans-git');
for (const d of [WH, DEPOT, SANS_GIT]) fs.mkdirSync(d);
for (const k of ['GROK_TACHES_DB', 'GROK_TACHES_EXPORT', 'GROK_REVEILS', 'GROK_REVEILS_JOURNAL', 'GROK_RACINE']) delete process.env[k];
Object.assign(process.env, { GROK_DONNEES: DIR, GROK_WEBHOOKS: WH, GROK_TACHES_SANS_MD: '1', GROK_TACHES_GIT: '1',
  GROK_DEPOTS: JSON.stringify({ 'grok-engine': DEPOT, utl: SANS_GIT }) });
for (const b of ['alpha', 'bravo', 'vision', 'india']) fs.writeFileSync(path.join(WH, b + '.json'), JSON.stringify({ url: 'http://127.0.0.1:9/essai', cle: 'essai' }));

const T = require('./taches.js');
const G = require('./genie.js');
const recus = [];
let codeEnvoi = 200;
G.definirEnvoi(({ bot, corps }) => { recus.push({ bot, corps }); return codeEnvoi; }); // faux envoi : rien ne sort de la machine

const DB = path.join(DIR, 'taches.db');
const git = (...a) => execFileSync('git', ['-C', DEPOT, '-c', 'core.autocrlf=false', '-c', 'user.name=Essai', '-c', 'user.email=essai@example.com', ...a], { encoding: 'utf8', windowsHide: true });
git('init', '-q'); fs.writeFileSync(path.join(DEPOT, 'a.txt'), '0'); git('add', '.'); git('commit', '-q', '-m', 'avant');
let nCommit = 0; const commit = (id) => { fs.writeFileSync(path.join(DEPOT, 'a.txt'), String(++nCommit)); git('add', '.'); git('commit', '-q', '-m', 'travail ' + nCommit + (id ? ' ' + id : '')); };
const dodo = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const ENV = Object.assign({}, process.env);
const node = (fichier, args, plus) => { const r = spawnSync(process.execPath, [path.join(__dirname, fichier), ...args], { encoding: 'utf8', env: Object.assign({}, ENV, plus || {}) }); return { code: r.status, out: r.stdout || '', err: r.stderr || '' }; };
const genie = (...a) => node('genie.js', a);
const taches = (...a) => node('taches.js', a);
const code = (fn, c) => { try { fn(); } catch (e) { assert.strictEqual(e.code_sortie, c, e.message); return e; } assert.fail('aurait dû échouer'); };
const codeAsync = async (fn, c) => { try { await fn(); } catch (e) { assert.strictEqual(e.code_sortie, c, e.message); return e; } assert.fail('aurait dû échouer'); };

// Base neuve pour chaque cas : la liste vidée, l'heure des derniers envois et les échecs oubliés, la vitesse posée.
let n = 0;
function neuve(vitesse) {
  T.fermer();
  for (const s of ['', '-wal', '-shm']) fs.rmSync(DB + s, { force: true });
  G.oublier(); G.arreterHorloge(); recus.length = 0; codeEnvoi = 200;
  if (vitesse) G.ecrireVitesse(vitesse, { par: 'essai' });
}
// Une tâche ne porte plus un nom de bot (T-000760) : « la tâche de Bravo » = une tâche de son rôle unique (specialiste:bravo).
const roleDe = b => { require('./genie.js').ecrireBot(b, { role: 'specialiste:' + b }); return 'specialiste:' + b; };
const tache = (pour, titre, o) => T.ajouter(Object.assign({ projet: 'utl', titre: titre || ('Tâche ' + (++n)), demandeur: 'steve', role: roleDe(pour), source: 'chat' }, o || {}));
const etat = id => T.voir(id).tache.etat;
const vivantes = () => T.passesVivantes();
const envoyes = L => L.filter(x => x.etat === 'envoye').map(x => x.bot + ' ' + x.tache).sort();
const MOTS_VITESSE = /(?<!\p{L})(?:vitesse|rythme|pause|veille|normale|marathon|ironman|prochaine)(?!\p{L})/iu; // mots entiers (« réveille » n'en est pas)

let ok = 0;
const cas = async (nom, f) => { await f(); ok++; console.log('  ok  ' + nom); };

(async () => {
  try {
    await cas('la variable : une seule, cinq états, Normale par défaut ; n\'importe qui l\'écrit, sans verrou ; historique gardé ; alias ; inconnu refusé', async () => {
      neuve();
      assert.deepStrictEqual(G.CODES_VITESSE.slice(), ['pause', 'veille', 'normale', 'marathon', 'ironman']);
      assert.strictEqual(G.lireVitesse({ sansEcrire: true }).mode, 'normale');
      assert.strictEqual(G.lireVitesse().mode, 'normale');
      for (const [qui, e] of [['un bot', 'veille'], ['un script', 'marathon'], ['quelqu\'un d\'autre', 'iron man'], ['n\'importe qui', 'normal']]) {
        const r = G.ecrireVitesse(e, { par: qui }); assert.ok(r.ok);
      }
      const v = G.lireVitesse();
      assert.strictEqual(v.mode, 'normale');
      assert.deepStrictEqual(v.historique.map(h => h.mode), ['normale', 'veille', 'marathon', 'ironman']);
      code(() => G.ecrireVitesse('turbo', { par: 'x' }), 2);
      // Un autre programme écrit la colonne directement (aucun verrou) : Genie le lit tel quel.
      const { DatabaseSync } = require('node:sqlite');
      const d = new DatabaseSync(DB); d.exec("UPDATE rythme SET mode = 'pause', par = 'un autre programme' WHERE id = 1"); d.close();
      assert.strictEqual(G.lireVitesse().mode, 'pause');
      let r = genie('vitesse', 'veille', '--par', 'ligne de commande'); assert.strictEqual(r.code, 0, r.err);
      r = genie('vitesse'); assert.strictEqual(r.code, 0, r.err); assert.match(r.out, /Veille/);
      assert.strictEqual(G.lireVitesse().mode, 'veille');
      r = genie('vitesse', 'turbo'); assert.strictEqual(r.code, 2);
    });

    await cas('pause : personne n\'est réveillé, aucune passe permise ; seule une tâche urgente du propriétaire part encore', async () => {
      neuve('pause');
      const a = tache('alpha'), c = tache('bravo');
      let L = await G.tic();
      assert.deepStrictEqual(recus, []); assert.deepStrictEqual(envoyes(L), []);
      assert.strictEqual(G.choisir('alpha', { reserver: true }).motif, 'pause');
      assert.deepStrictEqual(vivantes(), {});
      code(() => T.changer(a.id, 'prendre', 'alpha'), 4); // le bot ne prend rien lui-même (garde de Genie dans taches.js)
      const p = T.changer(a.id, 'prendre', 'steve').passe; // une passe ouverte à la main par le propriétaire
      assert.strictEqual(G.passePermise('alpha', p.id).ok, false, 'pause : aucune passe ne part');
      assert.strictEqual(genie('passe-permise', 'alpha', p.id).code, 3);
      const u = tache('bravo', 'Urgence du propriétaire', { priorite: 'haute' });
      tache('vision', 'Urgente mais d\'un bot', { priorite: 'haute', demandeur: 'assistant' });
      L = await G.tic();
      assert.deepStrictEqual(envoyes(L), ['bravo ' + u.id]);
      assert.strictEqual(recus.length, 1); assert.strictEqual(etat(c.id), 'envoyee');
      const pu = vivantes().bravo[0];
      assert.strictEqual(G.passePermise('bravo', pu.id).ok, true, 'la tâche urgente du propriétaire passe');
    });

    await cas('veille : une seule tâche pour toute l\'équipe, la plus ancienne, au bot à qui elle est ; finie, Genie donne la suivante', async () => {
      neuve('veille');
      const a = tache('alpha', 'Première de l\'équipe'); dodo(20);
      const c = tache('bravo', 'Deuxième'); dodo(20);
      const v = tache('vision', 'Troisième');
      let L = await G.tic();
      assert.deepStrictEqual(envoyes(L), ['alpha ' + a.id]);
      assert.strictEqual(recus.length, 1);
      L = await G.tic();
      assert.deepStrictEqual(envoyes(L), [], 'une passe d\'équipe vit : personne d\'autre');
      assert.strictEqual(G.choisir('bravo', { reserver: true }).motif, 'equipe-occupee');
      code(() => T.changer(c.id, 'prendre', 'bravo'), 4); // la garde de Genie dans la transaction de taches.js
      const r = await G.finir(a.id, { qui: 'alpha', note: 'fait' });
      assert.strictEqual(r.tache.etat, 'finie'); assert.strictEqual(r.reveils, undefined, 'finir ne fait que changer l\'état');
      L = await G.tic();
      assert.deepStrictEqual(envoyes(L), ['bravo ' + c.id], 'le tic suivant donne la suivante');
      assert.strictEqual(etat(v.id), 'envoyee');
      assert.strictEqual(Object.keys(vivantes()).join(), 'bravo');
    });

    await cas('normale : une tâche à la fois par bot ; le travail commencé d\'abord, puis l\'urgent, puis le plus ancien ; finie, le bot reçoit la suivante', async () => {
      neuve('normale');
      const a1 = tache('alpha', 'Ancienne'); dodo(20);
      const a2 = tache('alpha', 'Urgente', { priorite: 'haute' }); dodo(20);
      const c1 = tache('bravo', 'Pour Bravo');
      const enCours = tache('vision', 'Commencée'); dodo(20);
      tache('vision', 'Urgente de Vision', { priorite: 'haute' });
      T.changer(enCours.id, 'prendre', 'vision'); T.changer(enCours.id, 'liberer', 'vision'); // rendue : à refaire, et envoyée
      const ec = T.ajouter({ projet: 'utl', titre: 'Déjà en cours', demandeur: 'steve', role: roleDe('india'), source: 'chat' });
      const us = tache('india', 'Urgente de India', { priorite: 'haute' });
      T.changer(ec.id, 'prendre', 'india'); const ps = vivantes().india[0];
      T._interne.ouvrir().prepare('UPDATE passes SET fin = ?, motif = ? WHERE id = ?').run(new Date().toISOString(), 'essai', ps.id); // en cours, sans passe
      const L = await G.tic();
      const parBot = Object.fromEntries(L.filter(x => x.etat === 'envoye').map(x => [x.bot, x.tache]));
      assert.strictEqual(parBot.alpha, a2.id, 'l\'urgente avant l\'ancienne');
      // Rôle unique (T-000760) : india reprend son travail commencé ; son urgente (rôle specialiste:india) attend india, jamais un autre bot
      assert.strictEqual(parBot.bravo, c1.id, 'bravo reçoit la tâche de son rôle');
      assert.strictEqual(etat(us.id), 'envoyee', 'l\'urgente de india attend india');
      assert.strictEqual(parBot.india, ec.id, 'le travail déjà commencé d\'abord');
      assert.strictEqual(recus.filter(x => x.bot === 'alpha').length, 1, 'une seule tâche par bot');
      assert.strictEqual(etat(a1.id), 'envoyee');
      G.finir(a2.id, { qui: 'alpha', note: 'fait' });
      assert.deepStrictEqual(envoyes(await G.tic()), ['alpha ' + a1.id]);
    });

    await cas('marathon : chaque bot qui a du travail est réveillé (comme Normale), passes permises, rien ne bloque', async () => {
      neuve('marathon');
      const a = tache('alpha'), c = tache('bravo');
      const L = await G.tic();
      assert.deepStrictEqual(envoyes(L), ['alpha ' + a.id, 'bravo ' + c.id].sort());
      assert.strictEqual(G.passePermise('alpha', vivantes().alpha[0].id).ok, true);
      assert.strictEqual(G.vitesseDe('alpha').nouvellesPasses, true);
      assert.strictEqual(G.ETATS_VITESSE.marathon.reveil, 'chacun');
    });

    await cas('ironman : réserves de jetons notées avec l\'état (gardées tant qu\'on y reste, vidées en le quittant) ; chacun est réveillé', async () => {
      neuve('normale');
      let r = G.ecrireVitesse('ironman', { par: 'essai', jetons: ['promo', 'inconnu', 'semaine-grok'] });
      assert.deepStrictEqual(r.vitesse.tokens, ['promo', 'semaine-grok']);
      r = G.ecrireVitesse('ironman', { par: 'essai', note: 'toujours' });
      assert.deepStrictEqual(r.vitesse.tokens, ['promo', 'semaine-grok'], 'on reste en Ironman : réserves gardées');
      assert.deepStrictEqual(G.lireVitesse().historique.slice(-1)[0].tokens, ['promo', 'semaine-grok']);
      const a = tache('alpha'), c = tache('bravo');
      const L = await G.tic();
      assert.deepStrictEqual(envoyes(L), ['alpha ' + a.id, 'bravo ' + c.id].sort());
      r = G.ecrireVitesse('normale', { par: 'essai', jetons: ['promo'] });
      assert.deepStrictEqual(r.vitesse.tokens, [], 'hors Ironman : aucune réserve brûlée');
      const g = genie('vitesse', 'ironman', '--jetons', 'points-tripo'); assert.strictEqual(g.code, 0, g.err);
      assert.deepStrictEqual(G.lireVitesse().tokens, ['points-tripo']);
    });

    await cas('exception d\'un bot jusqu\'à une date : elle s\'applique à lui seul ; échue, elle ne compte plus ; retirée, plus rien', async () => {
      neuve('pause');
      const a = tache('alpha'), c = tache('bravo');
      G.ecrireException('bravo', 'normale', { par: 'essai', jusqua: new Date(Date.now() + 3600e3).toISOString() });
      assert.strictEqual(G.vitesseDe('bravo').id, 'normale'); assert.strictEqual(G.vitesseDe('alpha').id, 'pause');
      let L = await G.tic();
      assert.deepStrictEqual(envoyes(L), ['bravo ' + c.id]);
      assert.strictEqual(etat(a.id), 'envoyee');
      assert.strictEqual(G.passePermise('bravo', vivantes().bravo[0].id).ok, true);
      G.ecrireException('alpha', 'normale', { par: 'essai', jusqua: new Date(Date.now() - 1000).toISOString() });
      assert.strictEqual(G.vitesseDe('alpha').id, 'pause', 'échue : ne compte plus');
      L = await G.tic(); assert.ok(!envoyes(L).some(x => x.startsWith('alpha')));
      G.retirerException('bravo');
      assert.strictEqual(G.vitesseDe('bravo').id, 'pause');
      let r = genie('exception', 'alpha', 'veille', '--jusqua', new Date(Date.now() + 3600e3).toISOString(), '--par', 'essai'); assert.strictEqual(r.code, 0, r.out + r.err);
      assert.strictEqual(G.vitesseDe('alpha').id, 'veille');
      r = genie('retirer', 'alpha'); assert.strictEqual(r.code, 0, r.out + r.err);
      assert.strictEqual(G.vitesseDe('alpha').id, 'pause');
    });

    await cas('le message de réveil : la tâche complète (id, titre, détails entiers, passe) et la seule commande de fin ; aucun mot de vitesse', async () => {
      neuve('normale');
      const details = 'Ligne un du détail.\nLigne deux : ' + 'x'.repeat(3000) + '\nDernière ligne du détail.';
      const t = tache('alpha', 'Brancher le bouton du menu', { details });
      await G.tic();
      assert.strictEqual(recus.length, 1);
      const { corps } = recus[0], m = corps.message, p = vivantes().alpha[0];
      assert.ok(m.includes(t.id) && m.includes('Brancher le bouton du menu'), m.slice(0, 200));
      assert.ok(m.includes(details), 'détails entiers dans le message');
      assert.ok(m.includes(p.id), 'la passe est dans le message');
      assert.ok(m.includes('node Workshop/Core/genie.js finir ' + t.id));
      assert.ok(m.includes('node Workshop/Core/genie.js bloquer ' + t.id + ' --raison "..."'));
      assert.ok(!/taches\.js (?:finir|bloquer|prendre)/.test(m), 'une seule commande de fin');
      assert.ok(!MOTS_VITESSE.test(m), 'aucun mot de vitesse : ' + (m.match(MOTS_VITESSE) || [])[0]);
      assert.deepStrictEqual([corps.tache, corps.titre, corps.details, corps.passe.id, corps.reservee], [t.id, 'Brancher le bouton du menu', details, p.id, true]);
      for (const e of G.CODES_VITESSE) {
        neuve(e); const u = tache('alpha', 'Urgente', { priorite: 'haute', details: 'Rien d\'autre.' }); await G.tic();
        assert.strictEqual(recus.length, 1, e); assert.ok(!MOTS_VITESSE.test(recus[0].corps.message), e + ' : ' + recus[0].corps.message);
        assert.ok(recus[0].corps.message.includes(u.id));
      }
    });

    await cas('horloge : jamais deux envois à un bot occupé ; une tâche rendue repart au tic suivant ; un envoi refusé rend la passe et le bot attend', async () => {
      neuve('normale');
      for (const b of ['bravo', 'vision', 'india']) G.ecrireBot(b, { actif: 'non' }); // alpha seul ouvrier : les bots sont interchangeables
      const t = tache('alpha');
      let L = await G.tic(); assert.deepStrictEqual(envoyes(L), ['alpha ' + t.id]);
      L = await G.tic();
      assert.strictEqual(L.find(x => x.bot === 'alpha').etat, 'passe-en-cours'); assert.strictEqual(recus.length, 1, 'passe ouverte : rien de plus');
      T.changer(t.id, 'liberer', 'alpha'); // la passe est rendue : la tâche est de nouveau à faire
      L = await G.tic(); assert.deepStrictEqual(envoyes(L), ['alpha ' + t.id], 'aucune mémoire « déjà réveillé » : le tic la redonne'); assert.strictEqual(recus.length, 2);
      T.changer(t.id, 'liberer', 'alpha');
      codeEnvoi = 500;
      L = await G.tic(); assert.strictEqual(L.find(x => x.bot === 'alpha').etat, 'echec');
      assert.deepStrictEqual(vivantes(), {}, 'envoi refusé : la passe est rendue'); assert.strictEqual(etat(t.id), 'envoyee');
      codeEnvoi = 200;
      L = await G.tic(); assert.ok(!L.some(x => x.bot === 'alpha'), 'après un échec, le bot attend ' + G.ATTENTE_ECHEC_MS + ' ms'); assert.strictEqual(recus.length, 3);
      G.arreterHorloge(); // oublie les échecs (comme un redémarrage du serveur)
      L = await G.tic(); assert.deepStrictEqual(envoyes(L), ['alpha ' + t.id]);
    });

    await cas('dépendances : une tâche qui attend n\'est pas donnée ; quand l\'autre finit, elle attend encore la revue ; validée, Genie réveille son bot avec elle', async () => {
      neuve('normale');
      const a = tache('alpha', 'Le modèle'), b = tache('bravo', 'La texture du modèle');
      T.declarer(b.id, [a.id], 'steve');
      let L = await G.tic();
      assert.deepStrictEqual(envoyes(L), ['alpha ' + a.id]);
      assert.ok(!L.some(x => x.bot === 'bravo'), 'rien pour bravo : sa tâche attend');
      assert.strictEqual(G.choisir('bravo', { reserver: true }).statut, 'rien');
      code(() => T.changer(b.id, 'prendre', 'bravo'), 4);
      G.finir(a.id, { qui: 'alpha', note: 'modèle livré' });
      assert.strictEqual(etat(a.id), 'finie');
      assert.deepStrictEqual(envoyes(await G.tic()), [], 'finie = en attente de revue : bravo ne reçoit pas encore sa tâche');
      T.changer(a.id, 'valider', 'steve', 'modèle accepté');
      assert.deepStrictEqual(envoyes(await G.tic()), ['bravo ' + b.id]);
      assert.match(recus.slice(-1)[0].corps.message, new RegExp('Elle attendait : ' + a.id + ' \\[validee\\]'));
    });

    await cas('pas de double réservation : une tâche donnée n\'est plus donnée ; deux choix simultanés ne prennent pas la même', async () => {
      neuve('normale');
      const a = tache('alpha');
      const r1 = G.choisir('alpha', { reserver: true }), r2 = G.choisir('alpha', { reserver: true });
      assert.deepStrictEqual([r1.statut, r2.statut], ['donnee', 'deja']);
      assert.strictEqual(r2.tache.id, a.id);
      code(() => T.changer(a.id, 'prendre', 'bravo'), 4);
      T.parallele('alpha', 2, 'steve');
      const b = tache('alpha');
      const r3 = G.choisir('alpha', { reserver: true });
      assert.strictEqual(r3.statut, 'donnee'); assert.strictEqual(r3.tache.id, b.id, 'la suivante, pas celle déjà donnée');
      // Deux processus choisissent en même temps pour le même bot : une seule passe par tâche.
      neuve('normale'); tache('vision');
      const prog = "const G=require(" + JSON.stringify(path.join(__dirname, 'genie.js')) + ");const r=G.choisir('vision',{reserver:true});console.log(r.statut+' '+(r.tache?r.tache.id:''));require(" + JSON.stringify(path.join(__dirname, 'taches.js')) + ").fermer();";
      const { spawn } = require('child_process');
      const lancer = () => new Promise(okp => { const p = spawn(process.execPath, ['-e', prog], { env: ENV }); let o = ''; p.stdout.on('data', d => { o += d; }); p.on('close', () => okp(o.trim())); });
      const res = await Promise.all([lancer(), lancer()]);
      assert.deepStrictEqual(res.map(x => x.split(' ')[0]).sort(), ['deja', 'donnee'], JSON.stringify(res));
      assert.strictEqual(vivantes().vision.length, 1);
    });

    await cas('tour (avec ou sans --a-sec) : simulation du prochain tic ; rien n\'est envoyé, réservé ni écrit (ni mémoire, ni vitesse)', async () => {
      neuve();
      const t = tache('alpha', 'À simuler', { details: 'Le détail simulé.' });
      const reveils = path.join(DIR, 'reveils-essai.json');
      for (const args of [['tour', '--a-sec'], ['tour']]) {
        const r = node('genie.js', args, { GROK_REVEILS: reveils });
        assert.strictEqual(r.code, 0, r.err);
        assert.match(r.out, /simulation du prochain tic : rien n'est envoyé, rien n'est réservé/);
        assert.match(r.out, new RegExp('alpha recevrait cette tâche \\(simulation\\)'));
        assert.ok(r.out.includes('Le détail simulé.') && r.out.includes('genie.js finir ' + t.id), r.out);
      }
      assert.ok(!fs.existsSync(reveils), 'mémoire non écrite');
      assert.strictEqual(etat(t.id), 'envoyee'); assert.deepStrictEqual(vivantes(), {});
      const { DatabaseSync } = require('node:sqlite');
      T.fermer(); const d = new DatabaseSync(DB);
      assert.strictEqual(d.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'rythme'").get().n, 0, 'base neuve : la vitesse n\'est pas écrite');
      d.close();
      const L = await G.tour();
      assert.deepStrictEqual(recus, []); assert.strictEqual(L.find(x => x.bot === 'alpha').etat, 'a-sec');
      assert.deepStrictEqual(vivantes(), {});
      const L2 = await G.tic();
      assert.deepStrictEqual(envoyes(L2), ['alpha ' + t.id], 'la simulation n\'a rien réservé : le vrai tic envoie');
    });

    await cas('finir et bloquer par Genie : gardes git (commit qui cite l\'id, drapeaux refusés, sans code, --go-steve, secret)', async () => {
      neuve('normale');
      const t = tache('alpha', 'Code A', { projet: 'grok-engine' }); dodo(1200);
      G.choisir('alpha', { reserver: true });
      await codeAsync(() => G.finir(t.id, { qui: 'alpha', note: 'fait' }), 4); // aucun commit depuis la passe
      let r = genie('finir', t.id, '--qui', 'alpha', '--sans-commit', 'x'); assert.strictEqual(r.code, 2, r.out + r.err);
      r = genie('finir', t.id, '--qui', 'alpha', '--sans-reveil', 'fait'); assert.strictEqual(r.code, 2, r.out + r.err); assert.match(r.err, /option inconnue/); // retirée : plus de réveil à couper
      assert.strictEqual(etat(t.id), 'en-cours');
      commit(t.id);
      const suite = tache('alpha', 'Suivante', { projet: 'utl' });
      r = genie('finir', t.id, '--qui', 'alpha', 'branché', 'et', 'testé'); assert.strictEqual(r.code, 0, r.out + r.err);
      assert.match(r.out, /— branché et testé/); assert.match(r.out, /Tâche finie : arrête-toi/); assert.ok(!MOTS_VITESSE.test(r.out), r.out);
      assert.strictEqual(etat(t.id), 'finie'); assert.ok(!/\bréveil\b/.test(r.out), 'finir n\'envoie rien : ' + r.out); assert.strictEqual(etat(suite.id), 'envoyee'); assert.ok(!vivantes().alpha, 'aucune passe ouverte par finir');
      // sans code : marquée par le propriétaire, elle finit sans commit ; un fichier laissé ne bloque plus
      const t2 = tache('vision', 'Pas du code', { projet: 'grok-engine', preuve: T.lirePreuve({ 'sans-code': 'oui' }) }); dodo(1200); G.choisir('vision', { reserver: true });
      r = genie('finir', t2.id, '--qui', 'vision', 'réglage', 'seulement'); assert.strictEqual(r.code, 0, r.out + r.err);
      assert.strictEqual(etat(t2.id), 'finie');
      const t3 = tache('india', 'Laisse un fichier', { projet: 'grok-engine' }); dodo(1200); G.choisir('india', { reserver: true });
      commit(t3.id); fs.writeFileSync(path.join(DEPOT, 'laisse.glb'), 'x');
      const f3 = await G.finir(t3.id, { qui: 'india', note: 'fait' }); assert.strictEqual(f3.tache.etat, 'finie');
      git('add', '.'); git('commit', '-q', '-m', 'laisse');
      // secret : aucune issue ; noyau/langue/ : --go-steve avec une raison
      const t4 = tache('bravo', 'Code avec clé', { projet: 'grok-engine' }); dodo(1200); G.choisir('bravo', { reserver: true });
      const secret = 'xa' + 'i-' + 'Ab3k9Z'.repeat(5);
      fs.writeFileSync(path.join(DEPOT, 'outil.js'), 'const cle = "' + secret + '";\n'); git('add', '.'); git('commit', '-q', '-m', 'outil ' + t4.id);
      r = genie('finir', t4.id, '--qui', 'bravo', 'fait'); assert.strictEqual(r.code, 4, r.out + r.err); assert.ok(!(r.out + r.err).includes(secret.slice(4)));
      r = genie('finir', t4.id, '--qui', 'bravo', '--pas-a-moi', 'fait'); assert.strictEqual(r.code, 2, r.out + r.err);
      git('reset', '-q', '--hard', 'HEAD~1'); fs.mkdirSync(path.join(DEPOT, 'Workshop', 'Core', 'langue'), { recursive: true });
      fs.writeFileSync(path.join(DEPOT, 'Workshop', 'Core', 'langue', 'fr.json'), '{}\n'); git('add', '.'); git('commit', '-q', '-m', 'langue ' + t4.id);
      r = genie('finir', t4.id, '--qui', 'bravo', 'fait'); assert.strictEqual(r.code, 4, r.out + r.err); assert.match(r.err, /--go-steve/);
      r = genie('finir', t4.id, '--qui', 'bravo', '--go-steve', 'le propriétaire a validé', 'fait'); assert.strictEqual(r.code, 0, r.out + r.err);
      // bloquer : la raison est requise ; bloquée, le tic suivant donne au bot sa suivante
      neuve('normale');
      for (const b of ['bravo', 'vision', 'india']) G.ecrireBot(b, { actif: 'non' }); // alpha seul ouvrier : sinon un autre prend b2 (interchangeables)
      const b1 = tache('alpha', 'Bloquera'), b2 = tache('alpha', 'Après le blocage');
      await G.tic(); recus.length = 0;
      r = genie('bloquer', b1.id, '--qui', 'alpha'); assert.strictEqual(r.code, 2, r.out + r.err);
      const bl = await G.bloquer(b1.id, { qui: 'alpha', raison: 'il manque le son' });
      assert.strictEqual(bl.tache.etat, 'bloquee'); assert.strictEqual(recus.length, 0, 'bloquer n\'envoie rien');
      assert.deepStrictEqual(envoyes(await G.tic()), ['alpha ' + b2.id]);
      assert.match(recus[0].corps.message, new RegExp(b2.id));
    });

    await cas('passe-permise : 0 = oui (passe vivante), 3 = non (inconnue, fermée, échue, ou rien ne part) ; aucun mot de vitesse dans les lanceurs', async () => {
      neuve('normale');
      const t = tache('alpha'); const P = G.choisir('alpha', { reserver: true }).passe.id;
      assert.strictEqual(genie('passe-permise', 'alpha', P).code, 0);
      assert.strictEqual(genie('passe-permise', 'alpha', t.id).code, 0, 'par l\'id de la tâche aussi');
      assert.strictEqual(genie('passe-permise', 'alpha', 'P-999999').code, 3);
      assert.strictEqual(genie('passe-permise', 'alpha', tache('alpha').id).code, 3, 'tâche sans passe');
      G.ecrireVitesse('pause', { par: 'essai' });
      const r = genie('passe-permise', 'alpha', P); assert.strictEqual(r.code, 3); assert.match(r.out, /^NON /);
      G.ecrireVitesse('normale', { par: 'essai' });
      T._interne.ouvrir().prepare("UPDATE passes SET bail = '2000-01-01T00:00:00.000Z' WHERE id = ?").run(P);
      assert.strictEqual(genie('passe-permise', 'alpha', P).code, 3, 'bail échu');
      const racine = path.join(__dirname, '..', '..');
      for (const f of ['Workshop/Core/lancer-grok.ps1', 'Tools/Characters/CrazyThreads/lancer-une.ps1', 'Tools/Audio/Jukebox/lancer-une.ps1',
        'Tools/Characters/VoiceForge/lancer-une.ps1']) {
        const s = fs.readFileSync(path.join(racine, f), 'utf8');
        const code = s.split(/\r?\n/).filter(l => !/^\s*#/.test(l)).join('\n'); // hors commentaires
        assert.strictEqual((code.match(/passe-permise/g) || []).length, 1, f + ' : un seul appel à passe-permise');
        assert.ok(!/vitesse|rythme|prochaine/i.test(s), f + ' : aucun mot de vitesse');
      }
    });

    await cas('« prochaine » n\'existe plus, et taches.js n\'a plus finir/bloquer : refus (liste des commandes, erreur)', async () => {
      neuve('normale'); tache('alpha');
      let r = taches('prochaine', 'alpha'); assert.strictEqual(r.code, 2); assert.match(r.err, /commande inconnue/); assert.match(r.out, /ajouter/);
      r = taches('finir', 'T-000001', '--qui', 'alpha'); assert.strictEqual(r.code, 2); assert.match(r.err, /commande inconnue/);
      r = taches('bloquer', 'T-000001', '--qui', 'alpha', '--raison', 'x'); assert.strictEqual(r.code, 2); assert.match(r.err, /commande inconnue/);
      r = genie('prochaine', 'alpha'); assert.strictEqual(r.code, 2);
      assert.deepStrictEqual(vivantes(), {});
    });

    console.log('test-genie-vitesse : OK (' + ok + ' cas)');
  } catch (e) {
    console.error(e && e.stack || e); process.exitCode = 1;
  } finally {
    G.definirEnvoi(null); T.fermer();
    try { fs.rmSync(DIR, { recursive: true, force: true }); } catch (e) { /* Windows : un fichier encore ouvert */ }
  }
})();
