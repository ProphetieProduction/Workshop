// Test du rappel au chargé de projet (plan béton P3.3) : quand des tâches de son projet finissent, la base l'annonce au chargé au
// tic suivant, en un seul message, une seule fois, jamais au propriétaire. Deux listes : prouvées (déjà validées) et à juger.
// Le chargé valide ou refuse avec la raison ; refusée, la tâche redevient à faire et la base la redonne.
// Base, dépôt git et webhooks TEMPORAIRES ; faux envoi (definirEnvoi) : jamais la vraie base, jamais un vrai envoi.
//   node Workshop/Core/test-rappel-charge.js
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const { execFileSync } = require('child_process');

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rappel-charge-'));
const DEPOT = path.join(DIR, 'depot'), SANS_GIT = path.join(DIR, 'sans-git'), WH = path.join(DIR, 'webhooks');
for (const d of [DEPOT, SANS_GIT, WH]) fs.mkdirSync(d);
for (const k of ['GROK_TACHES_EXPORT', 'GROK_REVEILS', 'GROK_REVEILS_JOURNAL', 'GROK_RACINE']) delete process.env[k];
Object.assign(process.env, { GROK_TACHES_DB: path.join(DIR, 'taches.db'), GROK_DONNEES: DIR, GROK_WEBHOOKS: WH, GROK_TACHES_SANS_MD: '1', GROK_TACHES_SANS_EXPORT: '1',
  GROK_TACHES_GIT: '1', GROK_DEPOTS: JSON.stringify({ 'grok-engine': DEPOT, utl: SANS_GIT }) });
for (const b of ['dev', 'chef', 'chef-utl']) fs.writeFileSync(path.join(WH, b + '.json'), JSON.stringify({ url: 'http://127.0.0.1:9/essai', cle: 'cle-essai' }));

const T = require('./taches.js'), G = require('./genie.js');
assert.ok(path.resolve(T.fichierBase()).startsWith(path.resolve(DIR)), 'base d\'essai seulement');
const recus = [];
G.definirEnvoi(({ bot, corps }) => { recus.push({ bot, corps }); return 200; });
G.ecrireVitesse('normale', { par: 'essai' });
G.ecrireBot('dev', {});
G.ecrireBot('chef', { role: 'charge:grok-engine' });
G.ecrireBot('chef-utl', { role: 'charge:utl' });

const git = (...a) => execFileSync('git', ['-C', DEPOT, '-c', 'user.name=Essai', '-c', 'user.email=essai@example.com', ...a], { encoding: 'utf8', windowsHide: true });
git('init', '-q'); fs.writeFileSync(path.join(DEPOT, 'a.txt'), '0'); git('add', '.'); git('commit', '-q', '-m', 'avant');
let k = 0; const commit = id => { fs.writeFileSync(path.join(DEPOT, 'a.txt'), String(++k)); git('add', '.'); git('commit', '-q', '-m', 'travail ' + id); };
const dodo = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const code = (fn, c) => { try { fn(); } catch (e) { assert.strictEqual(e.code_sortie, c, e.message); return e; } assert.fail('aurait dû échouer'); };
const nouvelle = (titre, o) => T.ajouter(Object.assign({ projet: 'grok-engine', titre, demandeur: 'steve', source: 'chat' }, o || {}));
const etat = id => T.voir(id).tache.etat;
const rappels = L => L.filter(x => x.etat === 'rappele');
const annonces = id => T.voir(id).historique.filter(h => h.action === 'annoncer').length;
// Le développeur reçoit la tâche par l'horloge, commite en citant l'id, puis finit.
async function faire(id) {
  const L = await G.tic();
  assert.ok(L.some(x => x.etat === 'envoye' && x.bot === 'dev' && x.tache === id), 'dev reçoit ' + id + ' : ' + JSON.stringify(L.map(x => x.etat + ' ' + x.bot + ' ' + (x.tache || ''))));
  dodo(1100); commit(id);
  return G.finir(id, { qui: 'dev', note: 'fait : ' + id });
}

let ok = 0;
const cas = async (nom, f) => { await f(); ok++; console.log('ok   ' + nom); };

(async () => {
  try {
    let aJuger, prouvee;
    await cas('une tâche finie et une tâche prouvée : au tic suivant, UN message au chargé, deux listes, rien au propriétaire', async () => {
      aJuger = nouvelle('Écran des réglages');
      prouvee = nouvelle('Fonction testée', { preuve: T.lirePreuve({ verifier: 'node -e "process.exit(0)"' }) });
      for (const t of [aJuger, prouvee]) { T.changer(t.id, 'prendre', 'dev', '', { attribuer: true }); dodo(1100); commit(t.id); G.finir(t.id, { qui: 'dev', note: 'fait' }); }
      assert.strictEqual(etat(aJuger.id), 'finie');
      assert.strictEqual(etat(prouvee.id), 'validee', 'la vérification a passé : la base l\'a validée');
      recus.length = 0;
      const L = await G.tic();
      assert.deepStrictEqual(rappels(L).map(x => x.bot), ['chef']);
      assert.deepStrictEqual(recus.map(r => r.bot), ['chef'], 'un seul message, au chargé du projet');
      const c = recus[0].corps;
      assert.deepStrictEqual(c.rappel, { prouvees: [prouvee.id], a_juger: [aJuger.id], etapes_fermees: [] });
      assert.match(c.message, /Prouvées[\s\S]*Fonction testée[\s\S]*À juger[\s\S]*Écran des réglages/);
      assert.match(c.message, new RegExp('taches\\.js valider <id> --qui chef'));
      assert.match(c.message, /refuser <id> --qui chef "raison"/);
      assert.strictEqual(annonces(aJuger.id), 1); assert.strictEqual(annonces(prouvee.id), 1);
    });
    await cas('jamais deux fois : le tic suivant n\'envoie rien', async () => {
      recus.length = 0;
      assert.deepStrictEqual(rappels(await G.tic()), []); assert.deepStrictEqual(recus, []);
    });
    await cas('juger : ni le bot qui l\'a faite, ni le chargé d\'un autre projet ; refuser demande une raison', async () => {
      code(() => T.changer(aJuger.id, 'valider', 'dev'), 4);
      code(() => T.changer(aJuger.id, 'refuser', 'dev', 'non'), 4);
      code(() => T.changer(aJuger.id, 'valider', 'chef-utl'), 4);
      code(() => T.changer(aJuger.id, 'refuser', 'chef'), 2);
      assert.strictEqual(etat(aJuger.id), 'finie');
    });
    await cas('refusée : elle redevient à faire avec sa raison, la base la redonne au développeur ; refinie, elle est annoncée une fois de plus', async () => {
      const r = T.changer(aJuger.id, 'refuser', 'chef', 'Le bouton Retour manque');
      assert.strictEqual(r.etat, 'envoyee'); assert.strictEqual(r.note, 'Le bouton Retour manque');
      recus.length = 0;
      await faire(aJuger.id);
      assert.match(recus.find(x => x.bot === 'dev').corps.message, /Refusée la dernière fois, avec cette raison : Le bouton Retour manque/);
      recus.length = 0;
      const L = await G.tic();
      assert.deepStrictEqual(rappels(L).map(x => x.taches), [[aJuger.id]]);
      assert.deepStrictEqual(recus[0].corps.rappel, { prouvees: [], a_juger: [aJuger.id], etapes_fermees: [] });
      assert.strictEqual(annonces(aJuger.id), 2);
      assert.strictEqual(T.changer(aJuger.id, 'valider', 'chef').etat, 'validee');
    });
    await cas('le propriétaire juge aussi ; une tâche finie par le propriétaire n\'est pas annoncée', async () => {
      const s = nouvelle('Faite par Steve'); T.changer(s.id, 'finir', 'steve', 'ok');
      recus.length = 0;
      assert.deepStrictEqual(rappels(await G.tic()), []);
      assert.strictEqual(T.changer(s.id, 'valider', 'steve').etat, 'validee');
    });
    let retard;
    await cas('chaque chargé reçoit son projet seulement ; en pause, personne n\'est rappelé', async () => {
      const u = T.ajouter({ projet: 'utl', titre: 'Tâche UTL', demandeur: 'steve', source: 'chat' }); // utl : dossier sans git, rien à commiter
      T.changer(u.id, 'prendre', 'dev', '', { attribuer: true }); G.finir(u.id, { qui: 'dev', note: 'fait' });
      retard = u.id;
      const v = nouvelle('Finie avant la pause');
      T.changer(v.id, 'prendre', 'dev', '', { attribuer: true }); dodo(1100); commit(v.id); G.finir(v.id, { qui: 'dev', note: 'fait' });
      const w = T.ajouter({ projet: 'utl', titre: 'Finie par le Workshop', demandeur: 'steve', source: 'chat' });
      T.changer(w.id, 'finir', 'atelier', 'fini à la main'); // au nom du propriétaire : pas annoncée
      G.ecrireVitesse('pause', { par: 'essai' });
      recus.length = 0;
      assert.deepStrictEqual(rappels(await G.tic()), [], 'pause : aucun rappel');
      G.ecrireVitesse('normale', { par: 'essai' });
      const L = await G.tic();
      assert.deepStrictEqual(rappels(L).map(x => x.bot + ' ' + x.taches.join(',')).sort(), ['chef ' + v.id, 'chef-utl ' + u.id]);
      T.changer(v.id,'valider','chef');
    });
    await cas('genie.js tour : le rappel est simulé, rien n\'est écrit', async () => {
      const w = nouvelle('Vue en simulation');
      T.changer(w.id, 'prendre', 'dev', '', { attribuer: true }); dodo(1100); commit(w.id); G.finir(w.id, { qui: 'dev', note: 'fait' });
      const L = await G.tour();
      const x = L.find(r => r.rappel);
      assert.ok(x && x.etat === 'a-sec' && x.bot === 'chef' && x.taches.includes(w.id));
      assert.strictEqual(annonces(w.id), 0);
      recus.length = 0;
      await G.tic(); assert.strictEqual(annonces(w.id), 1);
      T.changer(w.id,'valider','chef');
    });
    await cas('inscription SQL incomplète refusée, retour du retard au chargé même pour une demande de Codex sans GLB', async () => {
      const db = T.ouvrir();
      assert.throws(() => db.prepare("UPDATE bots SET palier='charge',role=NULL WHERE nom='dev'").run(), /charge:<cle-du-projet>/);
      assert.throws(() => db.prepare("UPDATE bots SET palier='charge',role='charge:inexistant' WHERE nom='dev'").run(), /charge:<cle-du-projet>/);
      assert.throws(() => db.exec("INSERT INTO bots (nom,palier,cree,modifie) VALUES ('chef-vide','charge','x','x')"), /charge:<cle-du-projet>/);
      G.ecrireBot('chef-utl', {role:'', actif:false});
      const t = T.ajouter({ projet:'utl', titre:'Revoir la carte', demandeur:'codex', source:'chat' });
      T.changer(t.id,'prendre','dev','',{attribuer:true});
      G.finir(t.id,{qui:'dev',note:'Prête pour revue'});
      assert.strictEqual(annonces(t.id),0);
      fs.writeFileSync(path.join(WH,'nouveau.json'),JSON.stringify({url:'http://127.0.0.1:9/essai',cle:'cle-essai'}));
      dodo(30);
      G.ecrireBot('nouveau',{role:'charge:utl'});
      const file = T.aAnnoncer('utl','2099-01-01').a_juger;
      assert.deepStrictEqual(file.map(x => x.id),[retard,t.id]);
      assert.strictEqual(file[1].demandeur,'codex');
      recus.length=0;
      await G.tic();
      assert.deepStrictEqual(recus.map(x=>x.bot),['nouveau']);
      assert.deepStrictEqual(recus[0].corps.rappel.a_juger,[retard,t.id]);
      assert.strictEqual(etat(t.id),'finie');
      await G.tic();
      assert.strictEqual(annonces(t.id),1);
      assert.strictEqual(annonces(retard),2);
      for (const id of [retard,t.id]) T.changer(id,'valider','nouveau');
    });
    await cas('assistant personnel : le projet prime, Jarvis classe les demandes et reçoit les validations sans chargé', async () => {
      fs.writeFileSync(path.join(WH,'jarvis.json'),JSON.stringify({url:'http://127.0.0.1:9/essai',cle:'cle-essai'}));
      G.ecrireBot('chef',{role:'',actif:false});
      G.ecrireBot('jarvis',{role:'charge:grok-engine'});
      const x = T.ajouter({titre:'Ranger le hangar',demandeur:'nouveau',source:'chat'});
      assert.strictEqual(x.projet,'utl');
      const y = T.ajouter({titre:'Ranger les caisses',parent:x.id,demandeur:'jarvis',source:'chat'});
      assert.strictEqual(y.projet,'utl');
      for(const t of [x,y]){
        T.changer(t.id,'prendre','dev','',{attribuer:true});
        G.finir(t.id,{qui:'dev',note:'OK'});
      }
      const q=T.ajouter({titre:'Déterminer le site',demandeur:'codex',source:'chat',priorite:1});
      assert.strictEqual(q.resultat,'question');
      code(()=>T.repondre(q.id,'jeter','jarvis'),4);
      code(()=>T.repondre(q.id,'projet:utl','dev'),4);
      recus.length=0;
      await G.tic();
      assert.deepStrictEqual(recus.find(r=>r.bot==='jarvis').corps.questions,[q.id]);
      assert.deepStrictEqual(recus.find(r=>r.bot==='nouveau').corps.rappel.a_juger,[x.id,y.id]);
      code(()=>T.changer(x.id,'valider','jarvis'),4);
      const db=T.ouvrir();
      const remise=()=>db.prepare('SELECT r.* FROM remises_revue r JOIN historique h ON h.id=r.fin_id WHERE h.tache=?').get(x.id);
      assert.strictEqual(remise().etat,'recu');
      T.commencerRevue(x.id,'jarvis');
      assert.strictEqual(remise().etat,'recu');
      T.commencerRevue(x.id,'nouveau');
      assert.strictEqual(remise().etat,'en-revue');
      assert.throws(()=>db.prepare("UPDATE remises_revue SET etat='recu' WHERE fin_id=?").run(remise().fin_id),/transition/);
      db.prepare('UPDATE remises_revue SET echeance=0 WHERE fin_id=?').run(remise().fin_id);
      recus.length=0;
      await G.tic();
      assert.deepStrictEqual(recus.map(r=>r.corps.rappel.a_juger),[[x.id]]);
      assert.strictEqual(remise().etat,'recu');
      recus.length=0;
      await G.tic(); assert.strictEqual(recus.length,0);
      G.ecrireBot('nouveau',{actif:false});
      const z=T.repondre(q.id,'projet:utl','jarvis');
      const t=T.voir(z.id).tache;
      assert.strictEqual(t.demandeur,'codex'); assert.strictEqual(t.priorite,1);
      T.changer(z.id,'prendre','dev','',{attribuer:true});
      G.finir(z.id,{qui:'dev',note:'OK'});
      await G.tic();
      assert.deepStrictEqual(recus.find(r=>r.bot==='jarvis').corps.rappel.a_juger,[x.id,y.id,z.id]);
      recus.length=0;
      await G.tic(); assert.strictEqual(recus.length,0);
      assert.strictEqual(T.changer(z.id,'valider','jarvis').etat,'validee');
      const u = T.ajouter({projet:'utl',titre:'Consulter le responsable',demandeur:'codex',source:'chat',role:'charge:utl'});
      const simulation = await G.tour();
      assert.ok(simulation.some(r=>r.bot==='jarvis' && r.tache===u.id));
    });
    await cas('trois refus cumulés, alerte durable à Jarvis, reprise explicite',async()=>{
      G.ecrireBot('nouveau',{actif:true});
      const t=T.ajouter({projet:'utl',titre:'Trois refus',demandeur:'steve',source:'chat'});
      for(let i=1;i<=3;i++){
        T.changer(t.id,'finir','steve','livré');
        assert.strictEqual(T.changer(t.id,'refuser','nouveau','motif '+i).etat,i===3?'bloquee':'envoyee');
      }
      code(()=>T.changer(t.id,'prendre','dev','',{attribuer:true}),4);
      const alerts=async()=> (await G.tic()).filter(x=>x.escalades);
      G.definirEnvoi(({corps})=>corps.escalades?503:200);
      assert.strictEqual((await alerts())[0].code,503);
      G.arreterHorloge(); T.fermer(); // redémarrage après indisponibilité du webhook
      G.definirEnvoi(({bot,corps})=>{recus.push({bot,corps});return 200;});
      assert.strictEqual((await alerts())[0].bot,'jarvis');
      assert.match(recus.find(x=>x.corps.escalades).corps.message,/motif 1[\s\S]*motif 3/);
      assert.strictEqual((await alerts()).length,0);
      T.changer(t.id,'debloquer','nouveau','diagnostic avec Steve');
      T.changer(t.id,'finir','steve','reprise');
      assert.strictEqual(T.changer(t.id,'refuser','nouveau','nouvel essai').etat,'envoyee');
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
