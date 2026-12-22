'use strict';
// Reprise après coupure (shift left, 21 déc. 2026) : une passe Codex dont le processus a disparu (redémarrage de Windows ou du serveur)
// est close aussitôt (processus-interrompu), sa tâche est redonnée avec la liste des fichiers restés sur le disque, et bloquée à la
// 2e coupure d'affilée. Vraie horloge, base isolée, sonde de processus simulée. Aucun appel au fournisseur.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),cp=require('node:child_process');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-reprise-'));
delete process.env.GROK_TACHES_DB;
Object.assign(process.env,{GROK_DONNEES:dir,GROK_TACHES_SANS_EXPORT:'1',GROK_TACHES_SANS_MD:'1',GROK_TACHES_GIT:'1',GROK_DEPOTS:JSON.stringify({'grok-engine':dir})});
const G=require('./genie'),T=require('./taches'),CLI=require('./execution-cli'),V=require('./verif-commit.js');
const MORT=2147480000; // aucun processus ne porte ce PID
async function verifier(){
  const role='developpeur:frontier';
  G.ecrireVitesse('normale',{par:'essai'});
  G.ecrireBot('testeur',{role,execution:'codex',modele:'test-codex'});
  let db=T.ouvrir();
  assert.ok(db.prepare('PRAGMA table_info(executions_cli)').all().some(c=>c.name==='pid_cree'),'colonne pid_cree');
  // Migration idempotente : une base d'avant (sans pid_cree) la reçoit à l'ouverture.
  db.exec('ALTER TABLE executions_cli DROP COLUMN pid_cree');
  T.fermer(); db=T.ouvrir();
  assert.ok(db.prepare('PRAGMA table_info(executions_cli)').all().some(c=>c.name==='pid_cree'),'migration pid_cree');
  T.fermer(); db=T.ouvrir();
  db.prepare("UPDATE projects SET dossier='.',depot_git=NULL,vision='Vision reprise' WHERE cle='grok-engine'").run();
  const t=T.ajouter({projet:'grok-engine',titre:'Module repris',demandeur:'steve',source:'chat',role});
  let job;
  CLI.lancer=async j=>{job=j;return {pid:MORT}};
  G.definirEnvoi(()=>assert.fail('Webhook inattendu'));
  let sondes=0, reponse=()=>null;
  const sonder=f=>{reponse=f;CLI.definirSonde(pid=>{sondes++;return reponse(pid);});}; // nouvelle sonde : identités oubliées
  CLI.definirSonde(pid=>{sondes++;return reponse(pid);});
  // Fichiers non commités simulés dans le projet (la consigne de reprise les liste).
  const nonCommites=V.nonCommitesDepuis;
  V.nonCommitesDepuis=()=>['Workshop/Core/module-repris.js','Docs/plan-repris.md'];
  const etat=()=>T.voir(t.id).tache.etat;
  const passeDe=id=>db.prepare('SELECT * FROM passes WHERE id=?').get(id);
  const execution=(id,pid,cree)=>db.prepare('UPDATE executions_cli SET pid=?,pid_cree=? WHERE passe=?').run(pid,cree,id);

  // 1. Lancement : la passe est suivie par ce processus ; la réconciliation la laisse à son « close » même si le PID est mort.
  assert.equal((await G.tic())[0].etat,'envoye');
  const p1=job.passe.id;
  assert.equal(job.reprise,null);
  assert.ok(!job.commande.instruction.includes('Reprise après coupure'));
  execution(p1,MORT,'2026-12-22T01:00:00.000Z');
  assert.deepEqual(await CLI.reconcilier(),[]);
  assert.equal(passeDe(p1).fin,null);

  // 2. Redémarrage du serveur (mémoire perdue) avec un PID mort : la passe est close tout de suite, sans attendre le bail de 2 h.
  CLI.lacher(p1);
  assert.ok(Date.parse(passeDe(p1).bail)>Date.now()+60*60000,'bail encore long');
  const r1=await CLI.reconcilier();
  assert.deepEqual(r1.map(r=>[r.passe,r.tache,r.etat,r.coupures]),[[p1,t.id,'envoyee',1]]);
  assert.equal(passeDe(p1).motif,'processus-interrompu');
  assert.ok(passeDe(p1).fin);
  assert.equal(etat(),'envoyee');
  const h1=db.prepare("SELECT * FROM historique WHERE tache=? AND action='processus-interrompu'").all(t.id);
  assert.equal(h1.length,1);
  assert.equal(h1[0].de_etat,'en-cours'); assert.equal(h1[0].a_etat,'envoyee');
  assert.match(h1[0].note,new RegExp(p1));
  assert.deepEqual(await CLI.reconcilier(),[],'rien à refaire');

  // 3. Le tic suivant redonne la tâche ; la consigne dit que la passe d'avant a été coupée et liste les fichiers restés sur le disque.
  const r=(await G.tic())[0];
  assert.equal(r.etat,'envoye'); assert.equal(r.tache,t.id);
  const p2=job.passe.id;
  assert.notEqual(p2,p1);
  assert.equal(job.reprise.passe,p1);
  const consigne=job.commande.instruction;
  assert.ok(consigne.includes('Reprise après coupure · la passe '+p1),consigne);
  assert.ok(consigne.includes('Ne jette rien'));
  assert.ok(consigne.includes('2 fichier(s) non commité(s)'));
  assert.ok(consigne.includes('Workshop/Core/module-repris.js') && consigne.includes('Docs/plan-repris.md'));
  V.nonCommitesDepuis=nonCommites;

  // 4. Identité réelle : PID vivant + heure de création + ligne de commande qui cite la passe. Un PID recyclé est mort.
  const cree='2026-12-22T01:34:00.984Z', vivant=process.pid;
  const ligne=p=>'codex.exe exec --json -- [testeur] '+p+' '+t.id+' — Genie Workshop';
  const x={passe:p2,pid:vivant,pid_cree:cree};
  sonder(()=>({cree,ligne:ligne(p2)}));
  CLI.definirSonde(pid=>{sondes++;return reponse(pid);});
  assert.equal(await CLI.etatProcessus(x),'vivant');
  const avant=sondes;
  assert.equal(await CLI.etatProcessus(x),'vivant');
  assert.equal(sondes,avant,'identité confirmée récemment : pas de seconde sonde');
  CLI.definirSonde(pid=>{sondes++;return reponse(pid);});
  sonder(()=>({cree:'2026-12-22T02:10:00.000Z',ligne:ligne(p2)}));
  assert.equal(await CLI.etatProcessus(x),'mort','même PID, autre heure de création');
  sonder(()=>({cree,ligne:'C:\\Windows\\System32\\svchost.exe -k netsvcs'}));
  assert.equal(await CLI.etatProcessus(x),'mort','même PID, autre programme');
  sonder(()=>({cree,ligne:ligne(p2+'1')}));
  assert.equal(await CLI.etatProcessus(x),'mort','une autre passe qui commence pareil');
  sonder(()=>({cree:'2030-01-01T00:00:00.000Z',ligne:ligne(p2)}));
  assert.equal(await CLI.etatProcessus({passe:p2,pid:vivant,pid_cree:null}),'vivant','sans pid_cree : la ligne de commande suffit');
  sonder(()=>null);
  assert.equal(await CLI.etatProcessus(x),'mort','processus absent');
  assert.equal(await CLI.etatProcessus({passe:p2,pid:null,pid_cree:null}),'mort','aucun PID noté');
  sonder(()=>{throw new Error('WMI indisponible');});
  assert.equal(await CLI.etatProcessus(x),'inconnu');

  // Sonde illisible : rien n'est fermé.
  execution(p2,vivant,cree);
  CLI.lacher(p2);
  assert.deepEqual(await CLI.reconcilier(),[]);
  assert.equal(passeDe(p2).fin,null);
  // Vrai processus de Codex : la passe reste ouverte.
  sonder(()=>({cree,ligne:ligne(p2)}));
  CLI.definirSonde(pid=>{sondes++;return reponse(pid);});
  assert.deepEqual(await CLI.reconcilier(),[]);
  assert.equal(passeDe(p2).fin,null);
  assert.equal(etat(),'en-cours');

  // 5. Après le redémarrage de Windows, le PID est repris par un autre programme : la passe est morte ; 2e coupure d'affilée -> bloquée.
  sonder(()=>({cree:'2026-12-22T03:00:00.000Z',ligne:'C:\\Windows\\explorer.exe'}));
  CLI.definirSonde(pid=>{sondes++;return reponse(pid);});
  const r2=await G.tic();
  assert.equal(passeDe(p2).motif,'processus-interrompu');
  assert.equal(etat(),'bloquee');
  assert.equal(T.voir(t.id).tache.note.startsWith('coupée 2 fois'),true,T.voir(t.id).tache.note);
  assert.ok(!r2.some(x=>x.etat==='envoye'),'une tâche bloquée ne repart pas toute seule');
  const h2=db.prepare("SELECT * FROM historique WHERE tache=? AND action='processus-interrompu' ORDER BY id").all(t.id);
  assert.deepEqual(h2.map(h=>h.a_etat),['envoyee','bloquee']);
  assert.equal((await G.tour()).filter(x=>x.tache===t.id).length,0);

  // 6. Après un « finir », le compte repart de zéro : une nouvelle coupure rend la tâche au lieu de la bloquer.
  const t2=T.ajouter({projet:'grok-engine',titre:'Second module',demandeur:'steve',source:'chat',role});
  assert.equal((await G.tic()).find(x=>x.tache===t2.id)?.etat,'envoye');
  const q1=job.passe.id;
  execution(q1,MORT,null); CLI.lacher(q1);
  assert.equal((await CLI.reconcilier())[0].coupures,1);
  assert.equal(T.voir(t2.id).tache.etat,'envoyee');
  db.prepare("INSERT INTO historique (tache, quand, qui, action, de_etat, a_etat, note) VALUES (?,?,?,?,?,?,?)").run(t2.id,new Date(Date.now()+1000).toISOString(),'testeur','finir','en-cours','finie','essai');
  await new Promise(ok=>setTimeout(ok,1100));
  assert.equal((await G.tic()).find(x=>x.tache===t2.id)?.etat,'envoye');
  const q2=job.passe.id;
  execution(q2,MORT,null); CLI.lacher(q2);
  const r3=await CLI.reconcilier();
  assert.equal(r3[0].coupures,1,'le finir remet le compte à zéro');
  assert.equal(T.voir(t2.id).tache.etat,'envoyee');

  // Une expiration et une coupure partagent le même budget de reprise.
  const expire = async () => {
    assert.equal((await G.tic()).find(x=>x.tache===t2.id)?.etat,'envoye');
    const id=job.passe.id;
    execution(id,MORT,null); CLI.lacher(id);
    db.prepare("UPDATE passes SET bail='2000-01-01T00:00:00.000Z' WHERE id=?").run(id);
    T.ramasser();
    assert.equal(T.passe(id).motif,'bail-expire');
    return T.voir(t2.id).tache.etat;
  };
  assert.equal(await expire(),'bloquee');
  assert.equal((await G.tour()).filter(x=>x.tache===t2.id).length,0);
  T.changer(t2.id,'debloquer','steve','reprise accompagnée');
  assert.equal(await expire(),'envoyee');
  assert.equal(await expire(),'bloquee');

  // 7. La liste des fichiers (bilan) sur un vrai dépôt : non commités du projet, jusqu'à max.
  const depot=path.join(dir,'depot'); fs.mkdirSync(depot);
  const g=(...a)=>cp.execFileSync('git',['-C',depot,'-c','user.name=Test','-c','user.email=test@example.org',...a],{encoding:'utf8',windowsHide:true});
  g('init','-q'); fs.writeFileSync(path.join(depot,'a.txt'),'a'); g('add','a.txt'); g('commit','-qm','base');
  for(let i=0;i<7;i++)fs.writeFileSync(path.join(depot,'f'+i+'.txt'),String(i));
  const b5=CLI.bilan({top:depot,cwd:depot,depuis:'2000-01-01T00:00:00.000Z',tache:t.id});
  const b40=CLI.bilan({top:depot,cwd:depot,depuis:'2000-01-01T00:00:00.000Z',tache:t.id,max:40});
  assert.match(b5,/7 fichier\(s\) non commité\(s\)/); assert.ok(b5.includes('…'));
  assert.ok(!b40.includes('…') && b40.includes('f6.txt'),b40);

  // 8. La sonde réelle de ce système : le processus du test ne cite aucune passe (mort pour elle) ; un PID absent est mort.
  CLI.definirSonde();
  assert.equal(await CLI.etatProcessus({passe:'P-999998',pid:process.pid,pid_cree:null}),'mort');
  assert.equal(await CLI.etatProcessus({passe:'P-999998',pid:MORT,pid_cree:null}),'mort');
  console.log('OK · reprise après coupure : PID mort au démarrage, PID recyclé, consigne avec fichiers non commités, bloquée à la 2e coupure');
}
verifier().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{T.fermer();fs.rmSync(dir,{recursive:true,force:true})});
