'use strict';
// Offline production trial. Genie owns assignments. Only its transport is replaced.
const fs=require('node:fs'), path=require('node:path'), {spawn}=require('node:child_process');
// node Tools/Props/pilot.js <isolated-run-folder> [number-of-recipes]
const max=Number(process.argv[3]||20);
if(!process.argv[2]?.trim() || !Number.isInteger(max) || max<1)
  throw Error('Usage: node Tools/Props/pilot.js <isolated-run-folder> [count]');
const root=path.resolve(__dirname,'../..'), dir=path.resolve(process.argv[2]);
const db=path.join(dir,'state'), wh=path.join(db,'webhooks');
const workers=['amber','jade','ruby'], project='grok-engine';
const marker=path.join(db,'local-props-trial');
const recipes=path.join(dir,'recipes');
if(fs.existsSync(db) && (!fs.existsSync(marker) || fs.lstatSync(db).isSymbolicLink()))
  throw Error('Choose a fresh trial directory. Existing Workshop state is protected.');
if(!fs.existsSync(recipes)){
  const builtins=require('./index.js').route().recipes.filter(n=>/^\d\d-/.test(n)).sort();
  if(builtins.length<max)throw Error('Insufficient built-in recipes for this trial.');
  for(const n of builtins.slice(0,max)){
    fs.mkdirSync(path.join(recipes,n),{recursive:true});
    fs.copyFileSync(path.join(__dirname,n,'parts.json'),path.join(recipes,n,'parts.json'),fs.constants.COPYFILE_EXCL);
  }
}
const batch=fs.readdirSync(recipes).sort().filter(n=>/^\d\d-[a-z0-9-]+$/.test(n)&&fs.existsSync(path.join(recipes,n,'parts.json'))).slice(0,max);
if(batch.length!==max)throw Error('Not enough complete recipes.');
const signature=JSON.stringify(batch);
if(fs.existsSync(marker) && fs.readFileSync(marker,'utf8')!==signature)
  throw Error('A resumed trial needs the same batch.');
fs.mkdirSync(wh,{recursive:true});
if(!fs.existsSync(marker)) fs.writeFileSync(marker,signature,{flag:'wx'});
for(const k of ['GROK_TACHES_EXPORT','GROK_REVEILS','GROK_REVEILS_JOURNAL','GROK_RACINE','WORKSHOP_HORLOGE']) delete process.env[k];
Object.assign(process.env,{GROK_TACHES_DB:path.join(db,'taches.db'),GROK_DONNEES:db,GROK_WEBHOOKS:wh,
 GROK_TACHES_SANS_MD:'1',GROK_TACHES_SANS_EXPORT:'1',GROK_TACHES_GIT:'1',GROK_DEPOTS:JSON.stringify({[project]:db})});
for(const name of [...workers,'lead']) fs.writeFileSync(path.join(wh,name+'.json'),JSON.stringify({url:'http://127.0.0.1:9/local',cle:'local'}));
const T=require('../../Workshop/Core/taches.js'), G=require('../../Workshop/Core/genie.js'), props=require('./index.js');
const log=(event,data)=>{const row=JSON.stringify({time:Date.now(),event,...data});fs.appendFileSync(path.join(db,'events.jsonl'),row+'\n');console.log(row)};
const live=new Set(), names=new Map(), announced=new Set();
G.ecrireVitesse('normale',{par:'essai'});
for(const bot of workers)G.ecrireBot(bot,{});
G.ecrireBot('lead',{role:'charge:'+project});
const out=path.join(dir,'outputs');
const recipe=name=>path.join(dir,'recipes',name,'parts.json');
G.definirEnvoi(async({bot,corps})=>{
 if(corps.rappel){
   log('review',{bot,ids:corps.rappel.a_juger});
   for(const id of corps.rappel.a_juger)announced.add(id);
   return 200;
 }
 const id=corps.tache, name=names.get(id);
 if(!name || live.has(bot) || !workers.includes(bot))return 409;
 live.add(bot);
 const started=Date.now(), dest=path.join(out,name);
 log('start',{bot,id,name});
 if(fs.existsSync(dest)){
   try {
     props.verify('Prophetie',recipe(name),dest);
     G.finir(id,{qui:bot,note:name+' / review.html · resumed existing render'});
     log('reused',{bot,id,name});
   } catch(e) {
     G.bloquer(id,{qui:bot,raison:name+' '+e.message});
     log('blocked',{bot,id,name,error:e.message});
   } finally { live.delete(bot) }
   return 200;
 }
 const child=spawn(process.execPath,[path.join(root,'Workshop/Core/projets.js'),'produire','Prophetie',recipe(name),'--trial',dest],
   {windowsHide:true,env:{...process.env,WORKSHOP_JOB:path.basename(dir)+'/'+name,WORKSHOP_WORKER:bot}});
 const file=fs.createWriteStream(path.join(db,name+'.log'),{flags:'a'});
 child.stdout.pipe(file,{end:false});child.stderr.pipe(file,{end:false});
 child.on('error',e=>file.write(e.message));
 child.once('close',code=>{
   file.end();
   const ms=Date.now()-started;
   try{
     if(code!==0)throw Error('Blender exit '+code);
     props.verify('Prophetie',recipe(name),dest);
     G.finir(id,{qui:bot,note:name+' / review.html · geometry passed, visual review pending'});
     log('finished',{bot,id,name,ms});
   } catch(e) {
     G.bloquer(id,{qui:bot,raison:name+' '+e.message});
     log('blocked',{bot,id,name,ms,error:e.message});
   } finally {live.delete(bot)}
 });
 return 200;
});
async function main(){
 const seen=new Set();
 let lastActivity=Date.now();
 const history=path.join(db,'events.jsonl');
 if(fs.existsSync(history))for(const line of fs.readFileSync(history,'utf8').trim().split('\n')){
   const r=JSON.parse(line);
   if(r.event==='added'){names.set(r.id,r.name);seen.add(r.name)}
   if(r.event==='review')for(const id of r.ids)announced.add(id);
 }
 while(true){
   for(const name of batch){
     if(seen.has(name))continue;
     const t=T.ajouter({projet:project,titre:'Build prop '+name,demandeur:'lead',palier:'ouvrier',source:'chat',unique:true,details:'Fabrication '+name});
     names.set(t.id,name);seen.add(name); log('added',{name,id:t.id});
   }
   if(fs.existsSync(path.join(dir,'resume.json'))){
     const resume=JSON.parse(fs.readFileSync(path.join(dir,'resume.json')));
     for(const [id,name] of names)if(resume.includes(name)&&T.voir(id).tache.etat==='bloquee'){
       T.changer(id,'debloquer','lead','Recipe corrected');log('resume',{name,id});
     }
     fs.unlinkSync(path.join(dir,'resume.json'));
   }
   if(!fs.existsSync(path.join(dir,'stop')))await G.tic();
   if(live.size)lastActivity=Date.now();
   if(!live.size){
     if(announced.size===max)break;
     // Report a blocked item immediately after draining its peers. To retry,
     // fix the recipe, put its name in the resume.json array and rerun.
     if([...names.keys()].every(id=>announced.has(id)||T.voir(id).tache.etat==='bloquee'))break;
     if(Date.now()-lastActivity>60000)break;
   }
   if(fs.existsSync(path.join(dir,'stop'))&&!live.size)break;
   await new Promise(resolve=>setTimeout(resolve,1000));
 }
 log('end',{count:names.size,announced:announced.size});
 if(announced.size!==max)process.exitCode=1;
 T.fermer();
}
main().catch(e=>{console.error(e);process.exitCode=1});
