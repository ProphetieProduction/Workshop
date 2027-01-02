'use strict';
require('../Core/temp-studio-redir.js'); // T-000879 : temporaire du studio (Tools/Workshop/Workspace/Temp)
// Only the guarded production server may relinquish its port. No checkout,
// provider start, deployment queue or second production clock.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFile, execFileSync, fork } = require('node:child_process');
const run = require('node:util').promisify(execFile);
const root = path.resolve(process.env.WORKSHOP_DEPOT || require('../Core/installation').root);
const releve = require('./releve');
const direct = require('./mise-a-jour-directe');
const options = { windowsHide:true, timeout:10000, encoding:'utf8' };
const paths = ['Tools/Workshop/Core','Tools/Workshop/Interface','Core'];
const runtime = f => /\.(?:[cm]?js|json)$/i.test(f) && !/(?:^|\/)(?:test[-.]|tests?\/|.*\.test\.)/i.test(f);
function head(cwd=root) {
  return execFileSync('git',['rev-parse','HEAD'],{...options,cwd}).trim();
}
// Read the usual loose branch pointer without launching Git on every idle poll.
// Packed refs and linked worktrees fall back to Git.
async function current(cwd) {
  try {
    const read=async name=>(await fs.promises.readFile(path.join(cwd,'.git',name),'utf8')).trim();
    const ref=await read('HEAD');
    const hash=/^ref: refs\/heads\/[a-zA-Z0-9_./-]+$/.test(ref) && !ref.includes('..') ? await read(ref.slice(5)) : ref;
    if(/^[0-9a-f]{40}$/.test(hash)) return hash;
  } catch {}
  return git(cwd,'rev-parse','HEAD');
}
async function git(cwd,...args) {
  return (await run('git',args,{...options,cwd})).stdout.trimEnd();
}
async function clean(cwd) {
  const status=await git(cwd,'status','--porcelain','-z','--untracked-files=all','--',...paths);
  return !status.split('\0').some(line=>runtime(line.slice(3)) || /^[RC]/.test(line));
}
async function inspect(cwd,from,to) {
  await git(cwd,'merge-base','--is-ancestor',from,to);
  const changes=await git(cwd,'log','--no-renames','--format=%x1e%B%x1f','--name-only',from+'..'+to,'--',...paths);
  const tasks=new Set();
  for(const entry of changes.split('\x1e').slice(1)) {
    const [message,files='']=entry.split('\x1f');
    if(!files.split('\n').some(runtime)) continue;
    const ids=message.match(/\bT-\d{6,}\b/g);
    if(!ids) return null; // Manual work needs an explicit deployment.
    for(const id of ids) tasks.add(id);
  }
  return [...tasks];
}
function ready(db,tasks) {
  let activePass;
  try { activePass = db.prepare("SELECT 1 FROM passes WHERE fin IS NULL AND COALESCE(outil,'') <> 'externe' LIMIT 1").get(); }
  catch { activePass = db.prepare('SELECT 1 FROM passes WHERE fin IS NULL LIMIT 1').get(); }
  if(activePass || db.prepare('SELECT 1 FROM pending_delivery LIMIT 1').get()) return false;
  const read=db.prepare('SELECT etat FROM taches WHERE id=?');
  return tasks.every(id=>read.get(id)?.etat==='validee');
}
const MUTEX_PRODUCTION = 'Local\\WorkshopGardeAccueil';
// T-000874 : la garde transmet son nom de mutex par WORKSHOP_GARDE_MUTEX.
// En copie isolee, un nom absent ou egal au mutex de production echoue ferme :
// on ne consulte jamais le mutex de production pour un essai.
function nomMutexGarde() {
  const nom = process.env.WORKSHOP_GARDE_MUTEX;
  const isole = process.env.WORKSHOP_RELEVE_ISOLE === '1' ||
    (process.env.WORKSHOP_PORT && process.env.WORKSHOP_PORT !== '48000');
  if (nom) {
    if (isole && nom === MUTEX_PRODUCTION) return null;
    return nom;
  }
  if (isole) return null;
  return MUTEX_PRODUCTION;
}
async function guarded() {
  const nom = nomMutexGarde();
  if (!nom) return false;
  const check = "try { $n = $env:WORKSHOP_GARDE_MUTEX_CHECK; if ([string]::IsNullOrEmpty($n)) { exit 1 }; $m = [System.Threading.Mutex]::OpenExisting($n); $m.Dispose(); 'ok' } catch { exit 1 }";
  try {
    const r = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', check], {
      ...options,
      env: { ...process.env, WORKSHOP_GARDE_MUTEX_CHECK: nom },
    });
    return r.stdout.trim() === 'ok';
  } catch {
    return false;
  }
}
// T-000874 : apres un retour sur l'instantane A, __dirname est celui de A.
// Le candidat a precontroler est le serveur.js du depot de travail WORKSHOP_DEPOT.
function serveurCandidat() {
  return path.join(root, 'Tools', 'Workshop', 'Interface', 'serveur.js');
}
async function probe(file=serveurCandidat()) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'workshop-probe-'));
  const data=path.join(dir,'data');
  const env={...process.env, WORKSHOP_PORT:'0', WORKSHOP_LOCAL_ONLY:'1', ACCUEIL_ESSAI:'1',
    WORKSHOP_HORLOGE:'0', GROK_DONNEES:data, GROK_TACHES_DB:path.join(dir,'db'),
    GROK_TACHES_EXPORT:path.join(dir,'export.json'), GROK_TACHES_SANS_MD:'1',
    GROK_PROJETS:path.join(root,'Tools/Workshop/Core/projets-essai.json'), GROK_WEBHOOKS:path.join(dir,'none'),
    ACCUEIL_PASSES:'', ACCUEIL_CONFLITS:path.join(dir,'conflicts.json'), ACCUEIL_WEBHOOK:path.join(dir,'none.json'),
    GROK_REGLAGE_OBSERVATEUR:'{}', ACCUEIL_PUBLIES:path.join(dir,'published.json'), GROKBOT_STATUS:'aucun'};
  let child, closed, timer;
  try {
    child=fork(file,[],{cwd:path.dirname(file),windowsHide:true,silent:true,env});
    child.stdout.resume(); child.stderr.resume();
    closed=new Promise(resolve=>child.once('close',resolve));
    const port=await new Promise((resolve,reject)=>{
      timer=setTimeout(()=>reject(Error('startup timeout')),20000);
      child.once('error',reject);
      child.once('exit',code=>reject(Error('startup failed '+code)));
      child.once('message',msg=>resolve(msg?.port));
    });
    if(!Number.isInteger(port)||port<=0) throw Error('invalid probe port');
    for(const route of ['sante','ping']) {
      const r=await fetch('http://127.0.0.1:'+port+'/api/'+route,{signal:AbortSignal.timeout(5000)});
      const body=await r.json();
      if(!r.ok||!body.ok||(route==='sante'?body.pid!==child.pid:body.outil!=='Accueil'))
        throw Error('probe failed '+route);
    }
  } finally {
    clearTimeout(timer);
    if(child){child.kill();await closed;}
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:3});
  }
}
function monitor({cwd=root,loaded,db,idle,release,check=probe,guard=guarded,lanceur=true}) {
  let seen=loaded, tasks=[], busy=false, retry=0;
  const status={revision:loaded,state:'current'};
  async function poll() {
    if(busy||Date.now()<retry) return;
    busy=true;
    try {
      const next=await current(cwd);
      if(next!==seen) {
        tasks=next===loaded?[]:await inspect(cwd,loaded,next);
        seen=next;
      }
      if(!tasks) return status.state='manual';
      if(releve.refusee(next)) return status.state='refused';
      if(releve.enEssai()) return status.state='trial';
      if(!tasks.length) {
        // Travail fait directement dans l'arbre (sans enregistrement) : meme gestionnaire, memes protections.
        // inspect() found no runtime commits. A new report or image must not
        // prevent reloading an edited tool. Still check that HEAD hasn't moved since inspection.
        const d=await direct.surveillerWorkshop({cwd,loaded:next,db,idle,release,check,guard});
        if(d==='direct-bascule') return status.state='restarting';
        if(lanceur) direct.surveillerLanceur({cwd,db,idle}).catch(e=>console.warn('Launcher update deferred:',e.message));
        return status.state=d||'current';
      }
      if(!idle()||!ready(db(),tasks)) return status.state='waiting';
      if(!await clean(cwd)) return status.state='dirty';
      if(!await guard()) return status.state='unguarded';
      status.state='checking';
      await check();
      if(!await guard()) return status.state='unguarded';
      if(!await clean(cwd)||head(cwd)!==next) return status.state='changed';
      // No await between the last check and stopping the dispatcher.
      if(!idle()||!ready(db(),tasks)) return status.state='waiting';
      status.state='restarting';
      release(next);
    } catch(e) {
      if(e.incompatible){ status.state='incompatible'; retry=Date.now()+300000; console.warn('Workshop deployment refused:',e.message); return; }
      status.state='deferred';
      retry=Date.now()+300000;
      console.warn('Workshop deployment deferred:',e.message.split('\n')[0]);
    } finally {busy=status.state==='restarting';}
  }
  return {poll,status};
}
module.exports={monitor,head,probe,guarded,clean,ready,root,serveurCandidat,nomMutexGarde};
