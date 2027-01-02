'use strict';
// Only called from bench-genie in its temporary environment.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const {execFileSync}=require('node:child_process');
module.exports=function(file,count){
 const projects=Array.from({length:process.argv.includes('--shared')?1:Math.ceil(count/100)},(_,i)=>'scale'+i);
 const repos=Object.fromEntries(projects.map(k=>[k,file(k)]));
 const lead=k=>'lead-'+k, records=new Map();
 const config=file('projects.json');
 fs.writeFileSync(config,JSON.stringify({format:1,projets:[{cle:'grok-engine',nom:'Engine',dossier:'.'},
  ...projects.map(k=>({cle:k,nom:k,dossier:k,depot_git:k,charge:lead(k)}))]}));
 Object.assign(process.env,{GROK_PROJETS:config,GROK_DEPOTS:JSON.stringify(repos),GROK_TACHES_EXPORT:file('export.json')});
 function setup(db){
  for(const k of projects){
   db.prepare("INSERT OR IGNORE INTO projects(cle,nom) VALUES (?,?)").run(k,k);
   const b=lead(k), now=new Date().toISOString();
   db.prepare("INSERT INTO bots(nom,role,palier,webhook,cree,modifie,actif,cout) VALUES (?,?,'charge',?,?,?,1,2)").run(b,'charge:'+k,b,now,now);
   fs.writeFileSync(file('hooks/'+b+'.json'),'{"url":"http://127.0.0.1:9/mock","cle":"test"}');
   fs.mkdirSync(repos[k]);git(k,['init','-q','-b','main']);
  }
  db.prepare("UPDATE taches SET projet='scale'||CAST((n-1)%? AS INTEGER) WHERE n<=?").run(projects.length,count);
  process.env.GROK_TACHES_SANS_EXPORT='0';
 }
 function git(k,args,input){
  assert(Object.hasOwn(repos,k));
  return execFileSync('git',['-C',repos[k],...args],{input,encoding:'utf8',windowsHide:true,stdio:['pipe','pipe','pipe']});
 }
 const accept=(bot,{tache:id,projet:k,passe})=>records.set(id,{bot,id,k,passe:passe.id});
 const bad='T-900000',value=id=>Number(id.slice(2))*2;
 const data=s=>'data '+Buffer.byteLength(s)+'\n'+s+'\n';
 function build(k,list,retry){
  let input='';
  for(const {bot,id} of list){
   const result=JSON.stringify({id,result:id===bad&&!retry?-1:value(id)})+'\n';
   input+='commit refs/heads/main\ncommitter '+bot+' <test@example.invalid> '+Math.floor(Date.now()/1000)+' +0000\n'+
    data('Built '+id)+(retry?'from refs/heads/main^0\n':'')+'M 100644 inline '+id+'.json\n'+data(result)+'\n';
  }
  git(k,['fast-import','--quiet','--done'],input+'done\n');
  git(k,['read-tree','-u','--reset','HEAD']);
  assert.equal(git(k,['status','--porcelain']),'');
  const log=git(k,['log','--format=%H%x09%s']).trim().split('\n');
  const messages=new Set(log.slice(0,list.length).map(line=>line.split('\t')[1]));
  for(const {id} of list)assert(messages.has('Built '+id));
  return log.map(line=>line.split('\t')[0]);
 }
 async function review(db,G,T,measure){
  const guards=require('./verif-gardes'), batches=new Map(), notices=[], hashes=new Set();
  assert.equal(records.size,count);
  G.definirEnvoi(({bot,corps})=>{
   if(corps.rappel){
    const bytes=Buffer.byteLength(JSON.stringify(corps)), ids=corps.rappel.a_juger;
    console.log('review bytes',bytes);
    if(ids.length===4000){
     assert(bytes<100000);
     assert.deepEqual(corps.message.match(/T-[0-9]+/g),ids);
    }
    notices.push({bot,ids});
   }
   else {assert.equal(corps.tache,bad);accept(bot,corps)}
   return 200;
  });
  for(const retry of [false,true]){
   const total=retry?1:count;
   assert.equal(records.size,total);
   batches.clear();
   for(const r of records.values()){
    if(!batches.has(r.k))batches.set(r.k,[]);
    batches.get(r.k).push(r);
   }
   const since=Date.parse(db.prepare('SELECT min(debut) d FROM passes WHERE fin IS NULL').get().d);
   await measure('git '+total,()=>{
    for(const [k,list] of batches)for(const sha of build(k,list,retry))hashes.add(sha);
    assert.equal(hashes.size,count+Number(retry));
   });
   await measure('finish '+total,()=>T.grouperExports(()=>{
    for(const [k,list] of batches)guards.avecLot(repos[k],since,()=>{
     for(const r of list)G.finir(r.id,{qui:r.bot,passe:r.passe,note:'Built '+r.id});
    });
   }));
   await measure('callback '+total,()=>G.tic());
   assert.equal(notices.length,batches.size);
   assert.equal(notices.flatMap(n=>n.ids).length,total);
   await measure('judge '+total,()=>T.grouperExports(()=>{
    for(const {bot,ids} of notices.splice(0))for(const id of ids){
     const {k}=records.get(id);
     assert.equal(bot,lead(k));
     const obj=JSON.parse(fs.readFileSync(path.join(repos[k],id+'.json'),'utf8'));
     assert.equal(obj.id,id);
     const ok=obj.result===value(id);
     assert.equal(ok,retry||id!==bad);
     T.changer(id,ok?'valider':'refuser',bot,ok?'Correct':'Expected '+value(id));
     records.delete(id);
    }
   }));
   assert.equal(records.size,0);
   await G.tic();
   assert.equal(notices.length,0);
  }
  assert.equal(records.size,0);
  assert.equal(Object.keys(T.passesVivantes()).length,0);
  assert.equal(db.prepare('SELECT count(*) n FROM passes').get().n,count+1);
  assert.equal(db.prepare("SELECT count(*) n FROM historique WHERE action='valider'").get().n,count);
  assert.equal(db.prepare("SELECT count(*) n FROM comptes_rendus WHERE code='pris'").get().n,count+1);
  assert.equal(db.prepare("SELECT count(*) n FROM taches WHERE etat='validee'").get().n,count);
  assert.equal(db.prepare("SELECT count(*) n FROM historique WHERE action='refuser'").get().n,1);
  assert.equal(JSON.parse(fs.readFileSync(T.fichierExport(),'utf8')).taches.filter(t=>t.etat==='validee').length,count);
  assert.equal(db.prepare('PRAGMA quick_check').get().quick_check,'ok');
  console.log({approved:count,leads:projects.length,commits:hashes.size,rejected:1,exportBytes:fs.statSync(T.fichierExport()).size});
 }
 return {setup,accept,review};
};
