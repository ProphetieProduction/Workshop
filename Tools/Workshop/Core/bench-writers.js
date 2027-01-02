// node Tools/Workshop/Core/bench-writers.js 24 — isolated real writers, compiler and Git.
'use strict';
require('./temp-studio-redir.js'); // T-000879 : temporaire du studio (Tools/Workshop/Workspace/Temp)
const fs=require('node:fs'), os=require('node:os'), path=require('node:path');
const {fork,execFileSync}=require('node:child_process'), assert=require('node:assert/strict');
const count=Number(process.argv[2]||12);
assert(Number.isInteger(count)&&count>=2&&count<=64);
const parent=!process.send;
const root=parent?fs.mkdtempSync(path.join(os.tmpdir(),'workshop-writers-')):process.env.GROK_DONNEES;
const at=f=>path.join(root,f), repo=at('game'), file=f=>path.join(repo,f);
const compiler=process.env.CSC|| (process.platform==='win32'?path.join(process.env.SystemRoot,'Microsoft.NET','Framework64','v4.0.30319','csc.exe'):'mcs');
function run(tool,args){
 return execFileSync(tool,args,{cwd:repo,windowsHide:true,timeout:60000,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
}
const git=(...args)=>run('git',args);
const compile=(out,sources)=>run(compiler,['-nologo','-out:'+out,...sources]);
const execute=exe=>process.platform==='win32'?run(exe,[]):run('mono',[exe]);
const sources=i=>['Unit'+i+'.cs','Part'+i+'.cs'];
const contents=i=>['class Unit'+i+' { public const int N='+i+'; }','class Part'+i+' { public const int N=Unit'+i+'.N+1; }'];
if(parent){
 for(const k of Object.keys(process.env))if(k.startsWith('GIT_'))delete process.env[k];
 process.env.GIT_CONFIG_NOSYSTEM='1';
 process.env.GIT_CONFIG_GLOBAL=at('no-gitconfig');
 fs.mkdirSync(repo);
 fs.writeFileSync(at('config.json'),'{}');
 Object.assign(process.env,{GROK_DONNEES:root,GROK_TACHES_DB:at('tasks.db'),GROK_WEBHOOKS:at('hooks'),
  GROK_TACHES_SANS_EXPORT:'1',GROK_TACHES_SANS_MD:'1',GROK_TACHES_GIT:'1',WORKSHOP_HORLOGE:'0',
  WORKSHOP_CONFIG:at('config.json'),GROK_DEPOTS:JSON.stringify({utl:repo}),GROK_PROJETS:path.join(__dirname,'projets-essai.json')});
}
const T=require('./taches'),G=require('./genie');
function mainFile(name,expr){
 const f=at(name+'.cs');
 fs.writeFileSync(f,'class Entry { static void Main(){System.Console.WriteLine('+expr+');} }');
 return f;
}
function worker({i,id,who,lease}){
 const names=sources(i), exe=at('out'+i+'.exe');
 T.ouvrir();
 process.once('message',()=>{
  names.forEach((f,j)=>fs.writeFileSync(file(f),contents(i)[j]));
  const start=Date.now();
  compile(exe,[...names,mainFile('run'+i,'Part'+i+'.N')]);
  const end=Date.now();
  assert.equal(execute(exe),String(i+1));
  process.once('message',()=>{
   const t=Date.now();
   try {
    const result=G.finir(id,{qui:who,passe:lease,note:'compiled '+i,fichiers:names});
    assert.equal(result.tache.etat,'finie');
    process.send({ms:Date.now()-t});
   } catch(e){process.send({error:e.message,ms:Date.now()-t})}
   finally{T.fermer();process.disconnect()}
  });
  process.send({start,end});
 });
 process.send({ready:true});
}
async function bench(){
 git('init','-q','-b','main');
 for(const [key,v] of [['user.name','Workshop test'],['user.email','test@example.invalid'],['core.autocrlf','false'],['commit.gpgsign','false']])git('config',key,v);
 const jobs=[];
 G.ecrireBot('reviewer',{role:'charge:utl'});
 for(let i=0;i<count;i++){
  fs.writeFileSync(file(sources(i)[0]),'class Unit'+i+' {}');
  const who='worker'+i;
  G.ecrireBot(who,{role:'specialiste:'+who});
  const {id}=T.ajouter({titre:'Unit '+i,projet:'utl',demandeur:'proprietaire',source:'chat',destinataire:who});
  const lease=T.changer(id,'prendre',who).passe.id;
  jobs.push({i,who,id,lease});
 }
 git('add','.');git('commit','-qm','initial');
 fs.writeFileSync(file('human.txt'),'staged');git('add','human.txt');fs.writeFileSync(file('human.txt'),'working');
 const children=[],reports=[],times=[];
 let ready=0,started;
 const exits=jobs.map(job=>new Promise((resolve,reject)=>{
  const child=fork(__filename,[String(count)],{cwd:repo,windowsHide:true,timeout:120000});
  children.push(child);
  child.once('error',reject);
  child.on('exit',c=>c===0?resolve():reject(Error('worker exit '+c)));
  child.on('message',r=>{
   if(r.ready){if(++ready===count)for(const c of children)c.send('edit')}
   else if(r.start){
    times.push(r);
    if(times.length===count){started=Date.now();for(const c of children)c.send('commit')}
   }else reports.push({...r,...job});
  });
  child.send(job);
 }));
 try {await Promise.all(exits)}catch(e){for(const c of children)if(c.exitCode===null)c.kill();await Promise.allSettled(exits);throw e}
 const failed=reports.filter(r=>r.error);
 const peak=Math.max(...times.map(({start})=>times.filter(r=>r.start<=start&&start<r.end).length));
 console.log({workers:count,peakCompilers:peak,buildMs:Math.max(...times.map(r=>r.end))-Math.min(...times.map(r=>r.start)),
   finishMs:Date.now()-started,failed:failed.length,example:failed[0]?.error});
 assert.equal(reports.length,count);
 assert.equal(git('show',':human.txt'),'staged');
 assert.equal(fs.readFileSync(file('human.txt'),'utf8'),'working');
 const history=git('log','--format=%H %s','--name-only','--no-renames').split(/\r?\n/);
 const commits=new Map();
 let current;
 for(const line of history){
  if(/^[0-9a-f]{40,64} /.test(line)){
   current=line.split(' ')[1];assert(!commits.has(current));commits.set(current,[]);
  }else if(line)commits.get(current).push(line);
 }
 for(const {i,id} of jobs){
  if(commits.has(id))assert.deepEqual(commits.get(id).sort(),sources(i).sort());
  sources(i).forEach((name,j)=>assert.equal(fs.readFileSync(file(name),'utf8'),contents(i)[j]));
 }
 console.log('verified paths for',commits.size-1,'commits, pending changes preserved');
 assert.equal(failed.length,0);
 assert.equal(commits.size,count+1);
 assert.equal(git('status','--porcelain'),'AM human.txt');
 // Compile a fresh extraction of HEAD, never the workers' output or pending files.
 const build=at('final');
 git('clone','--quiet','--no-hardlinks',repo,build);
 assert(!fs.existsSync(path.join(build,'human.txt')));
 const exe=at('game.exe');
 compile(exe,[...jobs.flatMap(j=>sources(j.i).map(f=>path.join(build,f))),mainFile('all',jobs.map(j=>'Part'+j.i+'.N').join('+'))]);
 assert.equal(execute(exe),String(count*(count+1)/2));
 for(const {id} of jobs)assert.equal(T.changer(id,'valider','reviewer','compiled').etat,'validee');
 assert.equal(Object.keys(T.passesVivantes()).length,0);
 console.log('OK',count,'commits verified, assembled game compiled, pending edits intact, reviews complete');
}
if(parent)bench().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{T.fermer();fs.rmSync(root,{recursive:true,force:true})});
else process.once('message',worker);
