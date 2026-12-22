// Paliers et rôles uniques (T-000760, plan béton U3) : une tâche porte un palier (ouvrier par défaut) ou un rôle unique, jamais un nom
// de bot. Une tâche de palier ouvrier va à n'importe quel ouvrier libre, jamais à un chargé ni à un spécialiste ; une tâche charge:utl va
// seulement au chargé UTL. L'horloge ne sert jamais un chargé ni un spécialiste comme un ouvrier. Le rôle « echo » n'existe plus.
// Base TEMPORAIRE (GROK_TACHES_DB dans %TEMP%), faux webhooks (GROK_WEBHOOKS) et faux envoi : jamais la vraie taches.db.
//   node Workshop/Core/test-paliers.js
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'paliers-'));
const WH = path.join(DIR, 'webhooks'), SANS_GIT = path.join(DIR, 'sans-git');
for (const d of [WH, SANS_GIT]) fs.mkdirSync(d);
for (const k of ['GROK_TACHES_EXPORT', 'GROK_REVEILS', 'GROK_REVEILS_JOURNAL', 'GROK_RACINE']) delete process.env[k];
const DB = path.join(DIR, 'taches.db');
Object.assign(process.env, { GROK_TACHES_DB: DB, GROK_DONNEES: DIR, GROK_WEBHOOKS: WH, GROK_TACHES_SANS_MD: '1', GROK_TACHES_SANS_EXPORT: '1', GROK_TACHES_GIT: '1',
  GROK_DEPOTS: JSON.stringify({ utl: SANS_GIT, 'grok-engine': SANS_GIT }) });
const OUVRIERS = ['ouv-a', 'ouv-b'], CHARGES = { 'chef-utl': 'charge:utl', 'chef-mars': 'charge:mars-lfg' };
for (const b of OUVRIERS.concat(Object.keys(CHARGES), ['spec'])) fs.writeFileSync(path.join(WH, b + '.json'), JSON.stringify({ url: 'http://127.0.0.1:9/essai', cle: 'essai' }));

const T = require('./taches.js');
const G = require('./genie.js');
assert.strictEqual(path.resolve(T.fichierBase()), path.resolve(DB), 'base d\'essai seulement');
G.definirEnvoi(() => 200); // faux envoi

let n = 0;
const dodo = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const tache = adr => { dodo(3); return T.ajouter(Object.assign({ projet: 'utl', titre: 'Tâche ' + (++n), demandeur: 'steve', source: 'chat' }, adr || {})); };
const envoyes = L => L.filter(x => x.etat === 'envoye').map(x => x.bot + ' ' + x.tache).sort();
const donnees = () => [...G.planifier().assigne].map(([b, t]) => b + ' ' + t.id).sort();
function neuve() {
  T.fermer();
  for (const s of ['', '-wal', '-shm']) fs.rmSync(DB + s, { force: true });
  G.oublier();
  G.ecrireVitesse('normale', { par: 'essai' });
  for (const b of OUVRIERS) G.ecrireBot(b, {});
  for (const [b, r] of Object.entries(CHARGES)) G.ecrireBot(b, { role: r });
  G.ecrireBot('spec', { role: 'specialiste:son' });
}
const actifs = noms => { for (const b of OUVRIERS) G.ecrireBot(b, { actif: noms.includes(b) ? 'oui' : 'non' }); };

let ok = 0;
const cas = async (nom, f) => { await f(); ok++; console.log('  ok  ' + nom); };

(async () => {
  try {
    await cas('registre : plus de rôle echo ; chargés = palier charge, rôle unique ; ouvriers sans rôle', async () => {
      neuve();
      const B = G.lireBots(T.ouvrir());
      assert.throws(() => G.ecrireBot('autre', { role: 'echo' }), /rôle invalide/);
      assert.throws(() => G.ecrireBot('autre', { palier: 'echo' }), /palier/);
      assert.deepStrictEqual([B.get('spec').palier, B.get('spec').role], ['specialiste', 'specialiste:son']);
      assert.deepStrictEqual([B.get('chef-utl').palier, B.get('chef-utl').role], ['charge', 'charge:utl']);
      for (const b of OUVRIERS) assert.deepStrictEqual([B.get(b).palier, B.get(b).role], ['ouvrier', null], b);
    });

    await cas('palier ouvrier : va à n\'importe quel ouvrier libre, jamais à un chargé ni à un spécialiste', async () => {
      neuve();
      const L0 = [tache(null), tache(null), tache(null), tache(null)];
      let L = await G.tic();
      const e = envoyes(L);
      assert.strictEqual(e.length, 2, 'deux ouvriers, deux tâches : ' + JSON.stringify(e));
      assert.ok(e.every(x => OUVRIERS.includes(x.split(' ')[0])), 'seulement des ouvriers : ' + JSON.stringify(e));
      assert.ok(!L.some(x => x.etat === 'envoye' && (CHARGES[x.bot] || x.bot === 'spec')));
      // l'un ou l'autre ouvrier : tous deux sont servis, quel que soit son nom
      assert.deepStrictEqual(e.map(x => x.split(' ')[0]).sort(), OUVRIERS.slice().sort());
      // aucun ouvrier libre : les tâches d'ouvrier attendent, chargés et spécialiste restent libres
      L = await G.tic();
      assert.deepStrictEqual(envoyes(L), []);
      for (const t of L0.slice(2)) assert.strictEqual(T.voir(t.id).tache.etat, 'envoyee');
      assert.deepStrictEqual(Object.keys(T.passesVivantes()).sort(), OUVRIERS.slice().sort());
      // aucun ouvrier actif : la tâche attend (« aucun bot ne remplit ») au lieu d'aller à un chargé
      neuve(); actifs([]);
      const t = tache(null);
      assert.deepStrictEqual(donnees(), []);
      assert.match(G.planifier().attend.get(t.id), /palier ouvrier/);
      for (const b of Object.keys(CHARGES).concat('spec')) assert.strictEqual(G.choisir(b, { reserver: true }).statut, 'rien', b);
      assert.deepStrictEqual(envoyes(await G.tic()), [], 'l\'horloge ne sert jamais un chargé ni un spécialiste comme un ouvrier');
      // taches.js refuse aussi qu'un chargé reçoive une tâche d'ouvrier par Genie
      assert.throws(() => T.changer(t.id, 'prendre', 'chef-utl', '', { attribuer: true }), /ne la reçoit pas/);
      assert.throws(() => T.changer(t.id, 'prendre', 'spec', '', { attribuer: true }), /ne la reçoit pas/);
    });

    await cas('rôle charge:utl : seulement le chargé UTL (ni un ouvrier, ni l\'autre chargé, ni un spécialiste)', async () => {
      neuve();
      const t = tache({ role: 'charge:utl' });
      assert.deepStrictEqual([T.voir(t.id).tache.palier, T.voir(t.id).tache.role], ['charge', 'charge:utl']);
      assert.deepStrictEqual(donnees(), ['chef-utl ' + t.id]);
      for (const b of OUVRIERS.concat('chef-mars', 'spec')) assert.strictEqual(G.choisir(b, { reserver: true }).statut, 'rien', b);
      assert.throws(() => T.changer(t.id, 'prendre', 'ouv-a', '', { attribuer: true }), /ne la reçoit pas/);
      assert.throws(() => T.changer(t.id, 'prendre', 'chef-mars', '', { attribuer: true }), /ne la reçoit pas/);
      // chargé UTL occupé (sa passe vit) : la seconde tâche charge:utl attend, personne d'autre ne la prend
      const L = await G.tic();
      assert.deepStrictEqual(envoyes(L), ['chef-utl ' + t.id]);
      const t2 = tache({ role: 'charge:utl' });
      assert.deepStrictEqual(envoyes(await G.tic()), []);
      assert.strictEqual(T.voir(t2.id).tache.etat, 'envoyee');
      // chargé UTL inactif : elle attend (aucun bot ne remplit), jamais donnée à un ouvrier
      neuve();
      G.ecrireBot('chef-utl', { actif: 'non' });
      const t3 = tache({ role: 'charge:utl' });
      assert.deepStrictEqual(donnees(), []);
      assert.match(G.planifier().attend.get(t3.id), /rôle charge:utl/);
    });

    await cas('palier charge sans rôle : un chargé libre ; tâche adressée à Steve : le chargé de son projet', async () => {
      neuve(); actifs([]);
      const c = tache({ palier: 'charge' });
      const d = donnees();
      assert.strictEqual(d.length, 1); assert.ok(Object.keys(CHARGES).includes(d[0].split(' ')[0]), JSON.stringify(d));
      neuve();
      const j = tache({ pour: 'steve' });
      assert.deepStrictEqual([T.voir(j.id).tache.palier, T.voir(j.id).tache.role], ['charge', 'charge:utl']);
      assert.deepStrictEqual(donnees().filter(x => x.endsWith(j.id)), ['chef-utl ' + j.id]);
      assert.ok(c);
    });

    neuve();
    const a={url:'https://example.invalid/automations/webhook/test',cle:'test'};
    const b=G.configurerBot('rover',{},a);
    assert.ok(b.cree && b.bot.webhook==='present');
    assert.strictEqual(G.configurerBot('rover',{},a).change,false);
    assert.throws(()=>G.configurerBot('rover',{role:'charge:mars-lfg'},{...a,cle:'autre'}),/déjà tenu/);
    assert.strictEqual(JSON.parse(fs.readFileSync(path.join(WH,'rover.json'))).cle,'test');
    G.ecrireBot('chef-mars',{role:''});
    assert.strictEqual(G.configurerBot('rover',{role:'charge:mars-lfg'},{...a,cle:'autre'}).bot.palier,'charge');
    assert.strictEqual(G.configurerBot('rover',{palier:'ouvrier'}).bot.role,null);
    assert.strictEqual(fs.readdirSync(WH).filter(x=>x.startsWith('rover.json.ancien-')).length,1);
    ok++;
    console.log('test-paliers : ' + ok + ' cas OK');
  } catch (e) {
    console.error('ÉCHEC : ' + (e && e.stack || e));
    process.exitCode = 1;
  } finally {
    T.fermer();
    try { fs.rmSync(DIR, { recursive: true, force: true }); } catch (e) { /* Windows : fichier encore ouvert */ }
  }
})();
