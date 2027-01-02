// node Tools/Workshop/Core/bench-genie.js [number of deliveries, default 4000] [--delivery [--shared]]
// Explicit load experiment. Run separately from routine checks. No external sends.
'use strict';
require('./temp-studio-redir.js'); // T-000879 : temporaire du studio (Tools/Workshop/Workspace/Temp)
const fs=require('node:fs'), path=require('node:path'), os=require('node:os'), assert=require('node:assert/strict');
const n=4000, count=Number(process.argv[2]||n);
assert(Number.isInteger(count)&&count>0&&count<=n);
const root=fs.mkdtempSync(path.join(os.tmpdir(),'genie-scale-'));
const file=name=>path.join(root,name);
fs.mkdirSync(file('hooks'));
Object.assign(process.env,{GROK_DONNEES:root,GROK_TACHES_DB:file('test.db'),GROK_WEBHOOKS:file('hooks'),
 GROK_REVEILS:file('memory.json'),GROK_REVEILS_JOURNAL:file('log'),GROK_TACHES_SANS_MD:'1',GROK_TACHES_SANS_EXPORT:'1',
 GROK_PROJETS:path.join(__dirname,'projets-essai.json'),GROK_TACHES_GIT:'1',GROK_DEPOTS:JSON.stringify({'grok-engine':root}),WORKSHOP_HORLOGE:'0'});
process.env.WORKSHOP_CONFIG=file('workshop.json');
fs.writeFileSync(process.env.WORKSHOP_CONFIG,JSON.stringify({donnees:root,classeur:file('classeur.db'),scene:file('scene')}));
const delivery=process.argv.includes('--delivery') && require('./bench-delivery')(file,count);
const T=require('./taches'),G=require('./genie');
assert.equal(T.fichierBase(),file('test.db'));
let calls=0;
const seen=new Set(), jobs=new Set();
G.definirEnvoi(({bot,corps})=>{calls++;if(delivery)delivery.accept(bot,corps);assert(!seen.has(bot)&&!jobs.has(corps.tache)); seen.add(bot); jobs.add(corps.tache);return 200});
async function run(){
 const db=T.ouvrir(),now=new Date().toISOString();
 G.ecrireVitesse('normale',{par:'test'});
 const bot=db.prepare('INSERT INTO bots (nom,palier,cout,webhook,actif,cree,modifie) VALUES (?,\'ouvrier\',2,?,1,?,?)');
 const task=db.prepare("INSERT INTO taches (id,projet,titre,demandeur,palier,priorite,source,cree,maj) VALUES (?,'grok-engine',?,'proprietaire','ouvrier',2,'chat',?,?)");
 db.exec('BEGIN');
 for(let i=0;i<n;i++){
  const id='worker-'+String(i).padStart(4,'0');bot.run(id,id,now,now);
  fs.writeFileSync(file('hooks/'+id+'.json'),'{"url":"http://127.0.0.1:9/mock","cle":"test"}');
  task.run('T-'+(900000+i),'Scale '+i,now,now);
 }
 db.exec('COMMIT');
 assert.equal(G.lireBots(db).size,n);
 if(!delivery)require('./charge-essai')('grok-engine');
 let writes=0,bytes=0,reads=0,full=0;
 const write=fs.writeFileSync,read=fs.readFileSync,prepare=db.prepare;
 fs.writeFileSync=function(f,data,...rest){if(String(f).startsWith(file('memory.json.'))){writes++;bytes+=Buffer.byteLength(data)}return write.call(this,f,data,...rest)};
 fs.readFileSync=function(f,...rest){if(String(f).startsWith(file('hooks')+path.sep))reads++;return read.call(this,f,...rest)};
 db.prepare=function(q,...args){if(/FROM bots$/i.test(q))full++;return prepare.call(this,q,...args)};
 async function measure(name,fn,times=1){
  const ms=[];reads=full=writes=bytes=0;let result;
  for(let i=0;i<times;i++){const t=performance.now();result=await fn();ms.push(Math.round(performance.now()-t))}
  console.log(JSON.stringify({name,ms,reads,full,writes,bytes}));return result;
 }
 if(!delivery){
 await measure('cold dry',()=>G.tour());
 const plan=await measure('plan',()=>G.planifier(),5);
 assert.equal(plan.assigne.size,n);
 const dry=await measure('dry',()=>G.tour(),3);
 assert.equal(dry.filter(x=>x.etat==='a-sec'&&x.tache).length,n);
 assert.equal(new Set(dry.map(x=>x.tache)).size,n);
 assert.equal(calls,0);
 db.exec("UPDATE taches SET palier='charge',role='charge:missing' WHERE n%5<>0");
 const mixed=await measure('80% missing role',()=>G.tour(),3);
 assert.equal(mixed.filter(x=>x.etat==='a-sec'&&x.tache).length,n/5);
 }
 db.prepare("UPDATE taches SET palier='ouvrier',role=NULL WHERE n<=?").run(count);
 db.prepare("UPDATE taches SET palier='charge',role='charge:missing' WHERE n>?").run(count);
 if(delivery)delivery.setup(db);
 if(process.argv.includes('--shared')){
  assert(delivery,'Use --delivery --shared');
  if(count>=3){
   // Two workers want the same exclusive file. Independent work must still go out.
   db.exec("UPDATE taches SET morceau='game/loft.json',un_seul_ecrivain=1 WHERE n<=2");
   const probe=await measure('shared file dry plan',()=>G.planifier());
   assert.equal(probe.assigne.size,count-1);
   assert.equal([...probe.assigne.values()].filter(t=>t.morceau==='game/loft.json').length,1);
   db.exec("UPDATE taches SET morceau=NULL,un_seul_ecrivain=0 WHERE n<=2");
  }
 }
 G.ecrireVitesse('pause',{par:'test'});
 await measure('paused',()=>G.tic());
 assert.equal(calls,0);
 G.ecrireVitesse('normale',{par:'test'});
 const sent=await measure('mock dispatch '+count,()=>G.tic());
 console.log('acks',seen.size,'errors',sent.filter(x=>x.etat==='echec'||x.etat==='illisible').slice(0,1));
 assert.equal(seen.size,count);assert.equal(jobs.size,count);
 assert.equal(writes,1);assert.equal(full,1);
 assert.equal(sent.filter(x=>x.etat==='envoye').length,count);
 assert.equal(Object.keys(T.passesVivantes()).length,count);
 assert.equal(Object.keys(JSON.parse(read(file('memory.json'),'utf8'))).length,count);
 await measure('repeat',()=>G.tic());
 assert.equal(calls,count);assert.equal(seen.size,count);assert.equal(db.prepare('select count(*) n from passes').get().n,count);
 db.prepare=prepare;fs.writeFileSync=write;fs.readFileSync=read;
 if(delivery)await delivery.review(db,G,T,measure);
}
run().finally(()=>{T.fermer();fs.rmSync(root,{recursive:true,force:true})}).catch(e=>{console.error(e);process.exitCode=1});
