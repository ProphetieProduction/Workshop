// Tests de Genie : une tâche porte une ADRESSE (rôle unique ou palier, ouvrier par défaut ; jamais un nom de bot, T-000760) et ses
// besoins (morceau, un seul écrivain, vérification) ; Genie la donne au bot du rôle ou au premier bot libre du palier qui les remplit
// (noyau/genie.js planifier, choisir). Bots inscrits (genie.js bot / bots), migration d'une base à l'ancien schéma (destinataire,
// zones), règles de vitesse inchangées, et 1 000 bots + 2 400 tâches ouvertes : tour à sec en 1 s au plus.
// Base TEMPORAIRE (GROK_TACHES_DB et GROK_DONNEES dans %TEMP%), faux webhooks (GROK_WEBHOOKS, adresses 127.0.0.1) et faux envoi
// (definirEnvoi) : jamais la vraie base, jamais un vrai envoi.
//   node Workshop/Core/test-genie-besoins.js
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const { spawnSync } = require('child_process');

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'genie-besoins-'));
const WH = path.join(DIR, 'webhooks'), SANS_GIT = path.join(DIR, 'sans-git');
for (const d of [WH, SANS_GIT]) fs.mkdirSync(d);
for (const k of ['GROK_TACHES_EXPORT', 'GROK_REVEILS', 'GROK_REVEILS_JOURNAL', 'GROK_RACINE']) delete process.env[k];
const DB = path.join(DIR, 'taches.db');
Object.assign(process.env, { GROK_TACHES_DB: DB, GROK_DONNEES: DIR, GROK_WEBHOOKS: WH, GROK_TACHES_SANS_MD: '1', GROK_TACHES_SANS_EXPORT: '1', GROK_TACHES_GIT: '1',
  GROK_DEPOTS: JSON.stringify({ utl: SANS_GIT, 'grok-engine': SANS_GIT }) });
const ADRESSE = 'http://127.0.0.1:9/essai-secret-adresse', CLE = 'cle-tres-secrete-essai';
const webhook = (fichier, plus) => fs.writeFileSync(path.join(WH, fichier + '.json'), JSON.stringify(Object.assign({ url: ADRESSE, cle: CLE }, plus || {})));
const BOTS = ['alpha', 'bravo', 'charlie', 'delta'];
for (const b of BOTS) webhook(b);

const T = require('./taches.js');
const G = require('./genie.js');
assert.strictEqual(path.resolve(T.fichierBase()), path.resolve(DB), 'base d\'essai seulement');
const recus = [];
G.definirEnvoi(({ bot, corps }) => { recus.push({ bot, corps }); return 200; }); // faux envoi : rien ne sort de la machine

const dodo = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const ENV = Object.assign({}, process.env);
const genie = (...a) => { const r = spawnSync(process.execPath, [path.join(__dirname, 'genie.js'), ...a], { encoding: 'utf8', env: ENV }); return { code: r.status, out: r.stdout || '', err: r.stderr || '' }; };
const taches = (...a) => { const r = spawnSync(process.execPath, [path.join(__dirname, 'taches.js'), ...a], { encoding: 'utf8', env: ENV }); return { code: r.status, out: r.stdout || '', err: r.stderr || '' }; };

// Base neuve pour chaque cas ; les bots alpha..delta inscrits ouvriers (coût 2).
let n = 0;
function neuve(vitesse) {
  T.fermer();
  for (const s of ['', '-wal', '-shm']) fs.rmSync(DB + s, { force: true });
  for (const f of fs.readdirSync(WH)) if (!BOTS.includes(f.replace(/\.json$/, ''))) fs.rmSync(path.join(WH, f));
  G.oublier(); recus.length = 0;
  G.ecrireVitesse(vitesse || 'normale', { par: 'essai' });
  for (const b of BOTS) G.ecrireBot(b, {});
}
// Tâche : adr = { role } | { palier } | { pour: nom } (ancien appelant : traduit) | null (palier ouvrier) ; besoins = options CLI.
const tache = (adr, besoins, o) => { dodo(3); return T.ajouter(Object.assign({ projet: 'utl', titre: 'Tâche ' + (++n), demandeur: 'steve', source: 'chat', besoins: G.lireBesoins(besoins || {}) }, adr || {}, o || {})); };
const etat = id => T.voir(id).tache.etat;
const envoyes = L => L.filter(x => x.etat === 'envoye').map(x => x.bot + ' ' + x.tache).sort();
const donnees = () => [...G.planifier().assigne].map(([b, t]) => b + ' ' + t.id).sort();
const finir = (id, qui) => G.finir(id, { qui, note: 'fait' });

let ok = 0;
const cas = async (nom, f) => { await f(); ok++; console.log('  ok  ' + nom); };

(async () => {
  try {
    await cas('adresse : un rôle va au seul bot qui le tient ; rôle sans bot = elle attend ; palier ouvrier jamais à un spécialiste', async () => {
      neuve();
      G.ecrireBot('delta', { role: 'specialiste:assets' });
      const sans = tache({ role: 'specialiste:son' });
      const t = tache({ role: 'specialiste:assets' });
      let L = await G.tic();
      assert.ok(envoyes(L).includes('delta ' + t.id), JSON.stringify(envoyes(L)));
      assert.strictEqual(T.besoinsDe(t.id).pris_par, 'delta', 'qui a reçu la tâche est noté');
      assert.strictEqual(etat(sans.id), 'envoyee');
      assert.match(G.planifier().attend.get(sans.id), /aucun bot ne remplit ses besoins \(rôle specialiste:son\)/);
      // delta (spécialiste) ne prend jamais une tâche d'ouvrier, même seul libre
      neuve();
      G.ecrireBot('delta', { role: 'specialiste:assets' });
      for (const b of ['alpha', 'bravo', 'charlie']) G.ecrireBot(b, { actif: 'non' });
      const o = tache(null);
      assert.strictEqual(T.voir(o.id).tache.palier, 'ouvrier'); assert.strictEqual(T.voir(o.id).tache.role, null);
      assert.deepStrictEqual(donnees(), [], 'aucun ouvrier actif : elle attend');
      assert.strictEqual(G.choisir('delta', { reserver: true }).statut, 'rien');
    });

    await cas('ancien appelant qui nomme un bot : traduit à l\'ajout (rôle du bot, sinon ouvrier ; Steve / Atelier -> le chargé du projet, sinon ouvrier), aucun nom stocké', async () => {
      neuve();
      G.ecrireBot('delta', { role: 'specialiste:assets' });
      const a = tache({ pour: 'charlie' }), b = tache({ pour: 'delta' }), c = tache({ destinataire: 'steve' }), d = tache({ pour: 'atelier' }), e = tache({ pour: 'inconnu' });
      G.ecrireBot('chef', { role: 'charge:utl' }); const f = tache({ pour: 'steve' }), g = tache({ pour: 'steve' }, null, { projet: 'grok-engine' });
      const adr = id => { const x = T.voir(id).tache; return [x.palier, x.role]; };
      assert.deepStrictEqual(adr(a.id), ['ouvrier', null]);
      assert.deepStrictEqual(adr(b.id), ['specialiste', 'specialiste:assets']);
      assert.deepStrictEqual(adr(c.id), ['ouvrier', null], 'pas de chargé : un développeur');
      assert.deepStrictEqual(adr(d.id), ['ouvrier', null]);
      assert.deepStrictEqual(adr(f.id), ['charge', 'charge:utl'], 'le projet a un chargé : à lui');
      assert.deepStrictEqual(adr(g.id), ['ouvrier', null], 'autre projet, sans chargé');
      assert.deepStrictEqual(adr(e.id), ['ouvrier', null]);
      const cols = T.ouvrir().prepare('PRAGMA table_info(taches)').all().map(x => x.name);
      assert.ok(!cols.includes('destinataire'), 'plus de colonne destinataire');
      const brut = JSON.stringify(T.ouvrir().prepare('SELECT * FROM taches').all());
      assert.ok(!/charlie|inconnu/.test(brut), 'aucun nom de bot stocké dans la tâche : ' + brut.slice(0, 200));
      assert.strictEqual(taches('ajouter', 'X', '--projet', 'utl', '--de', 'steve', '--role', 'Pas Bon').code, 2, 'rôle mal formé : refus clair');
      assert.strictEqual(taches('ajouter', 'X', '--projet', 'utl', '--de', 'steve', '--role', 'charge:utl', '--palier', 'ouvrier').code, 2, 'le rôle impose son palier');
    });

    await cas('vérification : la tâche qui vérifie T-x ne va jamais au bot qui a fait T-x, va à un autre', async () => {
      neuve();
      const x = tache(null);
      assert.strictEqual(G.choisir('alpha', { reserver: true }).tache.id, x.id, 'alpha (premier dans l\'ordre) fait T-x');
      await finir(x.id); // sans --qui : le bot qui l'a reçue (pris_par)
      assert.strictEqual(etat(x.id), 'finie');
      assert.strictEqual(T.voir(x.id).historique.slice(-1)[0].qui, 'alpha', 'finie par le bot qui l\'a reçue');
      G.oublier(); recus.length = 0;
      const v = tache(null, { verifie: x.id });
      assert.strictEqual(T.besoinsDe(v.id).verifie, x.id);
      const L = await G.tic();
      assert.deepStrictEqual(envoyes(L), ['bravo ' + v.id], 'alpha est exclu : bravo vérifie');
      neuve();
      for (const b of ['bravo', 'charlie', 'delta']) G.ecrireBot(b, { actif: 'non' });
      const x2 = tache(null); G.choisir('alpha', { reserver: true }); await finir(x2.id, 'alpha');
      const v2 = tache(null, { verifie: x2.id });
      assert.deepStrictEqual(donnees(), [], 'personne d\'autre qu\'alpha : elle attend');
      assert.match(G.planifier().attend.get(v2.id), /besoins/);
    });

    await cas('un seul écrivain : morceau en cours chez A, la seconde tâche du morceau attend (B ne la prend pas) ; A fini, elle part', async () => {
      neuve();
      const x = tache(null, { morceau:'part:x', 'un-seul-ecrivain':'oui' });
      const y = tache(null, { morceau:'part:x' });
      const z = tache(null, { morceau:'part:y' });
      assert.deepStrictEqual(donnees(), ['alpha '+x.id, 'bravo '+z.id]);
      G.choisir('alpha', {reserver:true});
      assert.throws(()=>T.changer(y.id,'prendre','bravo','',{attribuer:true}),/Morceau réservé/);
      assert.strictEqual(etat(y.id),'envoyee');
      neuve();
      const t1 = tache(null, { morceau: 'perso:lisa', 'un-seul-ecrivain': 'oui' });
      assert.strictEqual(G.choisir('alpha', { reserver: true }).tache.id, t1.id);
      const t2 = tache(null, { morceau: 'perso:lisa', 'un-seul-ecrivain': 'oui' });
      const autre = tache(null, { morceau: 'jeu:mars-lfg' });
      let L = await G.tic();
      assert.ok(!envoyes(L).some(x => x.endsWith(t2.id)), 'personne d\'autre ne prend le morceau tenu');
      assert.strictEqual(etat(t2.id), 'envoyee');
      assert.ok(envoyes(L).some(x => x.endsWith(autre.id)), 'un autre morceau part normalement');
      assert.strictEqual(G.choisir('charlie', { reserver: true }).statut, 'rien');
      finir(t1.id, 'alpha');
      assert.deepStrictEqual(envoyes(await G.tic()), ['alpha ' + t2.id], 'A fini : au tic suivant, la tâche part (au bot du morceau, continuité)');
      neuve();
      tache(null, { morceau: 'jeu:x', 'un-seul-ecrivain': 'oui' }); G.choisir('alpha', { reserver: true });
      const s2 = tache(null, { morceau: 'jeu:x' });
      assert.ok(!donnees().some(x => x.endsWith(s2.id)), 'morceau marqué un seul écrivain par la tâche en cours');
    });

    await cas('continuité : le bot qui a déjà fait perso:lisa est préféré s\'il est libre ; occupé, un autre ouvrier la prend', async () => {
      neuve();
      const t1 = tache(null, { morceau: 'perso:lisa' });
      T.changer(t1.id, 'prendre', 'charlie', '', { attribuer: true }); await finir(t1.id, 'charlie');
      const t2 = tache(null, { morceau: 'perso:lisa' });
      assert.ok(donnees().includes('charlie ' + t2.id), 'charlie a fini perso:lisa : préféré à alpha (premier dans l\'ordre)');
      assert.strictEqual(G.choisir('charlie', { reserver: true }).tache.id, t2.id);
      const t3 = tache(null, { morceau: 'perso:lisa' });
      assert.deepStrictEqual(envoyes(await G.tic()), ['alpha ' + t3.id], 'charlie occupé : alpha la prend');
    });

    await cas('besoins --role / --palier : l\'adresse change tant que la tâche n\'est pas en cours ; --pour refusé', async () => {
      neuve();
      const u = tache(null);
      let r = genie('besoins', u.id, '--role', 'specialiste:assets'); assert.strictEqual(r.code, 0, r.err);
      assert.match(r.out, /pour le rôle specialiste:assets/);
      T.fermer();
      assert.deepStrictEqual(donnees(), [], 'personne ne tient le rôle');
      G.ecrireBot('bravo', { role: 'specialiste:assets' });
      assert.deepStrictEqual(donnees(), ['bravo ' + u.id]);
      r = genie('besoins', u.id, '--palier', 'ouvrier', '--role', ''); assert.strictEqual(r.code, 0, r.err);
      assert.match(r.out, /pour le palier ouvrier/);
      T.fermer();
      assert.deepStrictEqual(donnees(), ['alpha ' + u.id], 'redevenue d\'ouvrier : alpha (bravo est spécialiste)');
      assert.strictEqual(genie('besoins', u.id, '--pour', 'delta').code, 2, '--pour : plus de nom de bot');
      assert.deepStrictEqual(envoyes(await G.tic()), ['alpha ' + u.id]);
      assert.strictEqual(genie('besoins', u.id, '--role', 'specialiste:son').code, 4, 'en cours : l\'adresse ne change pas');
    });

    await cas('jamais deux tâches à la fois en normale ; pause : personne ; veille : une seule pour toute l\'équipe', async () => {
      neuve('normale');
      for (let i = 0; i < 7; i++) tache(null);
      let L = await G.tic();
      assert.strictEqual(envoyes(L).length, 4, 'quatre bots, quatre tâches');
      assert.strictEqual(new Set(envoyes(L).map(x => x.split(' ')[0])).size, 4, 'jamais deux au même bot');
      L = await G.tic();
      assert.deepStrictEqual(envoyes(L), [], 'chacun a sa passe : personne d\'autre');
      for (const [b, ps] of Object.entries(T.passesVivantes())) assert.strictEqual(ps.length, 1, b);
      neuve('pause');
      tache(null); tache(null);
      L = await G.tic();
      assert.deepStrictEqual(envoyes(L), []); assert.deepStrictEqual(recus, []);
      const u = tache(null, {}, { priorite: 'haute' }); // urgente du propriétaire : part encore
      L = await G.tic();
      assert.strictEqual(envoyes(L).length, 1); assert.ok(envoyes(L)[0].endsWith(u.id));
      neuve('veille');
      const a = tache(null), b = tache(null), c = tache(null);
      L = await G.tic();
      assert.deepStrictEqual(envoyes(L), ['alpha ' + a.id], 'une seule tâche pour l\'équipe, la plus ancienne');
      assert.deepStrictEqual(envoyes(await G.tic()), []);
      finir(a.id, 'alpha');
      L = await G.tic();
      assert.strictEqual(envoyes(L).length, 1, 'finie : le tic suivant donne la suivante, une seule');
      assert.ok(envoyes(L)[0].endsWith(b.id));
      assert.strictEqual(etat(c.id), 'envoyee');
    });

    await cas('migration : destinataire -> rôle/palier + pris_par, zones -> spécialistes, colonnes retirées, sans perte, idempotente', async () => {
      neuve('normale');
      const t = [tache(null), tache(null), tache(null), tache(null), tache(null), tache(null)];
      T.changer(t[1].id, 'prendre', 'bravo', '', { attribuer: true }); T.changer(t[1].id, 'bloquer', 'bravo', 'essai');
      // Retour à l'ancien schéma (destinataire, accès, zones ; bots sans palier ni rôle)
      T.fermer();
      const { DatabaseSync } = require('node:sqlite');
      let d = new DatabaseSync(DB);
      d.exec(`DROP INDEX IF EXISTS taches_adresse; DROP INDEX IF EXISTS bots_role;
        ALTER TABLE taches DROP COLUMN palier; ALTER TABLE taches DROP COLUMN role; UPDATE taches SET pris_par = NULL;
        ALTER TABLE taches ADD COLUMN destinataire TEXT; ALTER TABLE taches ADD COLUMN acces_requis TEXT; ALTER TABLE taches ADD COLUMN cout_min INTEGER; ALTER TABLE taches ADD COLUMN zone TEXT;
        CREATE INDEX taches_dest_etat ON taches(destinataire, etat);
        DROP TRIGGER IF EXISTS bots_charge_creation; DROP TRIGGER IF EXISTS bots_charge_modification;
        ALTER TABLE bots DROP COLUMN execution; ALTER TABLE bots DROP COLUMN palier; ALTER TABLE bots DROP COLUMN role;
        CREATE TABLE bots_acces (bot TEXT NOT NULL, acces TEXT NOT NULL, PRIMARY KEY (bot, acces));
        CREATE TABLE bots_zones (bot TEXT NOT NULL, zone TEXT NOT NULL, PRIMARY KEY (bot, zone));
        INSERT INTO bots_zones VALUES ('delta', 'test'); INSERT INTO bots_acces VALUES ('alpha', 'x-publier');`);
      const set = (i, col, v) => d.prepare('UPDATE taches SET ' + col + ' = ? WHERE id = ?').run(v, t[i].id);
      set(0, 'destinataire', 'alpha'); set(1, 'destinataire', 'bravo'); set(2, 'destinataire', 'steve'); set(3, 'zone', 'assets'); set(4, 'destinataire', 'delta'); set(5, 'destinataire', 'charlie');
      const avant = d.prepare('SELECT id, etat, priorite, titre, projet FROM taches ORDER BY n').all().map(r => Object.assign({}, r));
      const nHist = d.prepare('SELECT COUNT(*) AS n FROM historique').get().n;
      d.close();
      // Ouverture : migration automatique
      const db = T.ouvrir();
      const cols = db.prepare('PRAGMA table_info(taches)').all().map(c => c.name);
      for (const c of ['palier', 'role', 'pris_par', 'morceau']) assert.ok(cols.includes(c), c);
      for (const c of ['destinataire', 'acces_requis', 'cout_min', 'zone']) assert.ok(!cols.includes(c), 'retirée : ' + c);
      assert.ok(!db.prepare("SELECT 1 FROM sqlite_master WHERE name IN ('bots_acces', 'bots_zones', 'taches_dest_etat')").get());
      assert.deepStrictEqual(db.prepare('SELECT id, etat, priorite, titre, projet FROM taches ORDER BY n').all().map(r => Object.assign({}, r)), avant, 'aucune perte');
      const adr = i => { const r = db.prepare('SELECT palier, role, pris_par FROM taches WHERE id = ?').get(t[i].id); return [r.palier, r.role, r.pris_par]; };
      assert.deepStrictEqual(adr(0), ['ouvrier', null, null], 'jamais commencée : n\'importe quel ouvrier');
      assert.deepStrictEqual(adr(1), ['ouvrier', null, 'bravo'], 'bloquée chez bravo : il la tient toujours');
      assert.deepStrictEqual(adr(2), ['ouvrier', null, null], 'adressée à Steve : un développeur (l\'ancien rôle de coordonnateur n\'existe plus)');
      assert.deepStrictEqual(adr(3), ['specialiste', 'specialiste:assets', null], 'zone assets');
      assert.deepStrictEqual(adr(4), ['specialiste', 'specialiste:tests', null], 'delta (zone test) devient specialiste:tests');
      assert.deepStrictEqual(adr(5), ['ouvrier', null, null], 'ancien nom sans rôle : ouvrier');
      assert.deepStrictEqual(Object.assign({}, db.prepare('SELECT palier, role FROM bots WHERE nom = ?').get('delta')), { palier: 'specialiste', role: 'specialiste:tests' });
      const nMig = db.prepare("SELECT COUNT(*) AS n FROM historique WHERE action = 'adresse'").get().n;
      assert.strictEqual(nMig, 5, 'une ligne « adresse » par tâche à destinataire');
      assert.strictEqual(db.prepare('SELECT COUNT(*) AS n FROM historique').get().n, nHist + 5);
      T.fermer(); T.ouvrir(); T.fermer(); T.ouvrir();
      assert.strictEqual(T.ouvrir().prepare('SELECT COUNT(*) AS n FROM historique').get().n, nHist + 5, 'idempotente');
      assert.strictEqual(T.ouvrir().prepare('SELECT COUNT(*) AS n FROM sqlite_master WHERE name = ?').get('taches_adresse').n, 1);
      assert.ok(G.planifier());
    });

    await cas('inscription : genie.js bot crée puis modifie (idempotent), rôle unique ; bots n\'affiche jamais une adresse de webhook', async () => {
      neuve();
      let r = genie('bot', 'echo', '--role', 'charge:utl', '--cout', '3');
      assert.strictEqual(r.code, 0, r.err); assert.match(r.out, /^Inscrit : echo \(Echo\) · palier charge · rôle charge:utl · coût 3 · webhook absent/);
      assert.match(genie('bot', 'echo', '--role', 'charge:utl', '--cout', '3').out, /^Inchangé : /);
      r = genie('bot', 'foxtrot', '--role', 'charge:utl'); assert.strictEqual(r.code, 4, 'rôle déjà tenu : ' + r.out + r.err);
      assert.strictEqual(genie('bot', 'foxtrot', '--palier', 'charge').code, 2, 'palier charge sans rôle');
      assert.strictEqual(genie('bot', 'foxtrot', '--role', 'chef').code, 2, 'rôle mal formé');
      assert.strictEqual(genie('bot', 'foxtrot', '--acces', 'git').code, 2, 'option retirée');
      r = genie('bot', 'echo', '--role', '', '--actif', 'non');
      assert.match(r.out, /^Modifié : echo \(Echo\) · palier ouvrier · rôle - · coût 3 .* inactif/);
      webhook('echo-fichier');
      r = genie('bot', 'echo', '--webhook', 'echo-fichier.json', '--actif', 'oui', '--role', 'charge:utl', '--json'); assert.strictEqual(r.code, 0, r.err);
      const j = JSON.parse(r.out); assert.strictEqual(j.bot.webhook, 'present'); assert.strictEqual(j.bot.fichier, 'echo-fichier.json'); assert.strictEqual(j.bot.palier, 'charge');
      for (const mauvais of ['https://exemple.invalid/x', '../.keys/autre', 'a b']) assert.strictEqual(genie('bot', 'echo', '--webhook', mauvais).code, 2, mauvais);
      assert.strictEqual(genie('bot', 'steve').code, 2); assert.strictEqual(genie('bot', 'echo', '--cout', '0').code, 2);
      for (const args of [['bots'], ['bots', '--json'], ['bot', 'echo'], ['bot', 'echo', '--json']]) {
        r = genie(...args); assert.strictEqual(r.code, 0, r.err);
        assert.ok(!r.out.includes('127.0.0.1') && !r.out.includes('http') && !r.out.includes(CLE), 'jamais l\'adresse ni la clé : ' + args.join(' '));
      }
      r = genie('bots'); assert.match(r.out, /alpha \(Alpha\) · palier ouvrier · rôle - · coût 2 · webhook present/); assert.match(r.out, /echo .*rôle charge:utl.*webhook present/);
      T.fermer();
      const brut = JSON.stringify(T.ouvrir().prepare('SELECT * FROM bots').all());
      assert.ok(!brut.includes('127.0.0.1') && !brut.includes(CLE));
      // le réveil passe par la référence : echo (chargé UTL) réveillé par echo-fichier.json pour une tâche charge:utl
      const t = tache({ role: 'charge:utl' }); recus.length = 0;
      const L = await G.tic();
      assert.ok(envoyes(L).includes('echo ' + t.id), JSON.stringify(L.filter(x => x.bot === 'echo')));
      // taches.js ajouter --role / --palier + besoins
      r = taches('ajouter', 'Publier le site', '--projet', 'utl', '--de', 'steve', '--role', 'specialiste:web', '--morceau', 'site:prophetie', '--json');
      assert.strictEqual(r.code, 0, r.err);
      const id = JSON.parse(r.out).id;
      T.fermer();
      assert.deepStrictEqual(T.besoinsDe(id), { palier: 'specialiste', role: 'specialiste:web', morceau: 'site:prophetie', un_seul_ecrivain: false, verifie: null, pris_par: null });
      r = genie('besoins', id); assert.strictEqual(r.code, 0, r.err); assert.match(r.out, /pour le rôle specialiste:web · morceau site:prophetie/);
      assert.strictEqual(taches('ajouter', 'X', '--projet', 'utl', '--de', 'steve', '--zone', 'nsfw').code, 2, 'option retirée : --zone');
    });

    await cas('1 000 bots (ouvriers, chargés, spécialistes) + 2 400 tâches ouvertes : tour à sec en 1 s au plus, adresses respectées', async () => {
      neuve('normale');
      const db = T.ouvrir(), quand = new Date().toISOString();
      db.exec('BEGIN');
      const insB = db.prepare('INSERT INTO bots (nom, palier, role, cout, webhook, actif, cree, modifie) VALUES (?, ?, ?, 2, ?, 1, ?, ?)');
      const insP=db.prepare('INSERT INTO projects(cle,nom) VALUES(?,?)');
      for(let i=0;i<50;i++)insP.run('p'+i,'Project '+i);
      const roleDe = i => i < 900 ? null : i < 950 ? 'charge:p' + (i - 900) : 'specialiste:s' + (i - 950);
      for (let i = 0; i < 1000; i++) {
        const b = 'ouvrier-' + String(i).padStart(4, '0'), r = roleDe(i);
        insB.run(b, r ? r.split(':')[0] : 'ouvrier', r, b, quand, quand); webhook(b); // l'horloge (tour à sec) ne donne qu'aux bots joignables
      }
      const insT = db.prepare('INSERT INTO taches (id, projet, titre, demandeur, palier, role, priorite, source, cree, maj, morceau, un_seul_ecrivain) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)');
      for (let i = 0; i < 2400; i++) {
        const r = i % 10 === 0 ? 'charge:p' + (i % 60) : i % 10 === 5 ? 'specialiste:s' + (i % 55) : null; // p50..p59 et s50..s54 : personne
        insT.run('T-9' + String(i).padStart(5, '0'), 'utl', 'Tâche massive ' + i, 'steve', r ? r.split(':')[0] : 'ouvrier', r, 1 + (i % 3),
          'chat', new Date(Date.parse(quand) - (3000 - i) * 1000).toISOString(), quand, i % 5 === 0 ? 'perso:p' + (i % 40) : null, i % 15 === 0 ? 1 : 0);
      }
      db.exec('COMMIT');
      assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM taches WHERE etat = 'envoyee'").get().n, 2400);
      await G.tour(); // chauffe (modules, requêtes préparées)
      let t0 = Date.now();
      const P = G.planifier();
      const msPlan = Date.now() - t0;
      t0 = Date.now();
      const L = await G.tour(); // simulation du prochain tic = genie.js tour --a-sec
      const msTour = Date.now() - t0;
      const aSec = L.filter(x => x.etat === 'a-sec' && x.tache);
      console.log('       plan seul : ' + msPlan + ' ms ; tour --a-sec : ' + msTour + ' ms ; ' + L.length + ' bots, ' + aSec.length + ' recevraient une tâche, ' + P.attend.size + ' tâches attendent');
      assert.ok(msTour <= 1000, 'tour à sec trop lent : ' + msTour + ' ms (max 1 000)');
      assert.ok(aSec.length >= 900, 'presque tous les bots reçoivent une tâche : ' + aSec.length);
      assert.strictEqual(new Set(aSec.map(x => x.bot)).size, aSec.length, 'jamais deux tâches au même bot');
      assert.strictEqual(new Set(aSec.map(x => x.tache)).size, aSec.length, 'jamais la même tâche à deux bots');
      assert.deepStrictEqual(recus, [], 'à sec : rien envoyé');
      assert.deepStrictEqual(T.passesVivantes(), {}, 'à sec : rien réservé');
      const B = G.lireBots(db);
      for (const [b, t] of P.assigne) {
        const bot = B.get(b);
        if (t.role) assert.strictEqual(bot.role, t.role, t.id + ' (rôle ' + t.role + ') à ' + b);
        else { assert.strictEqual(bot.palier, t.palier, t.id + ' palier ' + t.palier + ' à ' + b + ' (' + bot.palier + ')'); assert.strictEqual(bot.palier, 'ouvrier'); }
      }
      assert.ok([...P.attend.entries()].some(([, r]) => /rôle charge:p5\d/.test(r)), 'rôle sans bot : la tâche attend');
      // pire cas : 2 000 tâches de rôles que personne ne tient devant 400 tâches possibles
      db.exec("UPDATE taches SET palier = 'charge', role = 'charge:personne' WHERE n % 6 <> 0");
      t0 = Date.now();
      const L2 = await G.tour();
      const msPire = Date.now() - t0;
      console.log('       pire cas (2 000 tâches sans bot possible) : tour --a-sec ' + msPire + ' ms');
      assert.ok(msPire <= 1000, 'pire cas trop lent : ' + msPire + ' ms');
      const a2 = L2.filter(x => x.etat === 'a-sec' && x.tache);
      assert.strictEqual(new Set(a2.map(x => x.bot)).size, a2.length);
      const r = genie('bot', 'ouvrier-1000', '--cout', '2'); assert.strictEqual(r.code, 0, r.err); assert.match(r.out, /^Inscrit : ouvrier-1000/);
      T.fermer();
      assert.strictEqual(T.ouvrir().prepare('SELECT COUNT(*) AS n FROM bots').get().n, 1005);
    });

    console.log('test-genie-besoins : ' + ok + ' cas OK');
  } catch (e) {
    console.error('ÉCHEC : ' + (e && e.stack || e));
    process.exitCode = 1;
  } finally {
    T.fermer();
    try { fs.rmSync(DIR, { recursive: true, force: true }); } catch (e) { /* Windows : fichier encore ouvert, laissé dans le dossier temporaire */ }
  }
})();
