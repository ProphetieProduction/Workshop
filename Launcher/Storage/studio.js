'use strict';
const {AsyncLocalStorage}=require('node:async_hooks');
const path=require('node:path');
const fs=require('node:fs');

// A hosted operation keeps the same profile for all of its asynchronous work.
// Direct CLI and isolated tests continue to use their own configured roots.
const requests=new AsyncLocalStorage();
function run(profile,callback){return requests.run(profile,callback);}
function folder(key,fallback){
  const profile=requests.getStore();
  if(!profile)return fallback;
  const dir=profile.folders[key];
  if(!dir)return null;
  try{
    if(fs.statSync(dir).isDirectory()&&!path.relative(dir,fs.realpathSync.native(dir)))return dir;
  }catch{}
  throw Object.assign(Error(key+' is unavailable. Reconnect it in Studio settings.'),{statut:409});
}
function requireFolder(key,fallback){
  const dir=folder(key,fallback);
  if(!dir)throw Object.assign(Error('Connect '+key+' in Studio settings first.'),{statut:409});
  return dir;
}
function universes(root){
  const base=folder('Sources',emplacement('Sources',root));
  return base&&path.join(base,'Universes');
}
// Studio content (Catalog, Sources, Productions, Databases) lives where the
// Launcher studio settings say. A real folder inside the engine still wins, so
// isolated checkouts and tests keep their own content. A junction never counts.
const CLES_STUDIO=['Catalog','Sources','Productions','Databases'];
const ENV_PAR_CLE={Catalog:'GROK_CATALOGUE',Sources:'GROK_SOURCES',Productions:'GROK_PRODUCTIONS',Databases:'GROK_DATABASES'};
const INSTALLATION=path.resolve(__dirname,'../..');
const memeChemin=(a,b)=>path.resolve(a).toLowerCase()===path.resolve(b).toLowerCase();
function dossierReel(p){
  try{const st=fs.lstatSync(p);return st.isDirectory()&&!st.isSymbolicLink();}catch{return false;}
}
function produitModule(){
  try{return require('../product');}catch{return null;}
}
function profilEnregistre(engine=INSTALLATION){
  const candidates=[path.join(engine,'Launcher','Workspace','studios.private.json')];
  const prod=produitModule();
  if(prod&&(prod.isInstalled(engine)||process.env.PROPHECY_USER_DATA)){
    candidates.push(path.join(prod.userDataDir(),'studios.private.json'));
  }
  for(const f of candidates){
    try{
      const data=JSON.parse(fs.readFileSync(f,'utf8').replace(/^\uFEFF/,''));
      const found=data&&Array.isArray(data.profiles)&&data.profiles.find(p=>p.id===data.active);
      if(found)return found;
    }catch{}
  }
  return null;
}
function fichierDossiersWorkshop(engine=INSTALLATION){
  const prod=produitModule();
  if(prod&&(prod.isInstalled(engine)||process.env.PROPHECY_USER_DATA)){
    return path.join(prod.userDataDir(),'workshop-dossiers.json');
  }
  return path.join(engine,'Tools','Workshop','data','dossiers.json');
}
function lireDossiersWorkshop(engine=INSTALLATION){
  try{
    const data=JSON.parse(fs.readFileSync(fichierDossiersWorkshop(engine),'utf8').replace(/^\uFEFF/,''));
    if(!data||typeof data!=='object'||Array.isArray(data))return {};
    const out={};
    for(const k of CLES_STUDIO){
      if(typeof data[k]==='string'&&path.isAbsolute(data[k].trim()))out[k]=path.resolve(data[k].trim());
    }
    return out;
  }catch{return {};}
}
function ecrireDossiersWorkshop(patch,engine=INSTALLATION){
  const current=lireDossiersWorkshop(engine);
  const next={...current};
  for(const k of CLES_STUDIO){
    if(!Object.prototype.hasOwnProperty.call(patch,k))continue;
    const v=patch[k];
    if(v===null||v===''){delete next[k];continue;}
    if(typeof v!=='string'||!path.isAbsolute(v.trim()))throw Error('Absolute local folder required for '+k);
    const resolved=path.resolve(v.trim());
    if(resolved===path.parse(resolved).root)throw Error('Choose a folder below the drive root.');
    if(!dossierReel(resolved))throw Error('Folder does not exist or is a link: '+resolved);
    next[k]=resolved;
  }
  const file=fichierDossiersWorkshop(engine);
  fs.mkdirSync(path.dirname(file),{recursive:true});
  const tmp=file+'.tmp.'+process.pid+'.'+Date.now();
  fs.writeFileSync(tmp,JSON.stringify(next,null,2)+'\n','utf8');
  fs.renameSync(tmp,file);
  return next;
}
function estInstallation(engine){
  if(memeChemin(engine,INSTALLATION))return true;
  try{const main=require('./worktree').mainCheckout(engine);return !!main&&memeChemin(main,INSTALLATION);}catch{return false;}
}
function defautEmplacement(key,engine=INSTALLATION){
  engine=path.resolve(engine||INSTALLATION);
  const local=path.join(engine,key);
  if(!CLES_STUDIO.includes(key))return {path:local,source:'defaut'};
  const envKey=ENV_PAR_CLE[key];
  if(envKey&&process.env[envKey]&&dossierReel(process.env[envKey])){
    return {path:path.resolve(process.env[envKey]),source:'launcher'};
  }
  const profile=requests.getStore();
  if(profile){
    const dir=profile.folders&&profile.folders[key];
    if(dir&&dossierReel(dir))return {path:dir,source:'launcher'};
  }
  if(estInstallation(engine)){
    const saved=profilEnregistre(engine);
    const dir=saved&&saved.folders&&saved.folders[key];
    if(dir&&dossierReel(dir))return {path:dir,source:'launcher'};
  }
  if(dossierReel(local))return {path:local,source:'defaut'};
  if(estInstallation(engine)){
    const parent=path.join(path.dirname(INSTALLATION),key);
    if(dossierReel(parent))return {path:parent,source:'defaut'};
  }
  return {path:local,source:'defaut'};
}
function emplacement(key,engine=INSTALLATION){
  engine=path.resolve(engine||INSTALLATION);
  const local=path.join(engine,key);
  if(!CLES_STUDIO.includes(key))return local;
  if(estInstallation(engine)){
    const perso=lireDossiersWorkshop(engine)[key];
    if(perso&&dossierReel(perso))return perso;
  }
  if(dossierReel(local))return local;
  return defautEmplacement(key,engine).path;
}
function etatDossiersWorkshop(engine=INSTALLATION){
  engine=path.resolve(engine||INSTALLATION);
  const perso=lireDossiersWorkshop(engine);
  const prod=produitModule();
  const mode=(prod&&(prod.isInstalled(engine)||process.env.PROPHECY_USER_DATA))||CLES_STUDIO.some(k=>process.env[ENV_PAR_CLE[k]])?'launcher':'autonome';
  return {
    mode,
    fichier:fichierDossiersWorkshop(engine),
    dossiers:CLES_STUDIO.map(key=>{
      const def=defautEmplacement(key,engine);
      const custom=perso[key]&&dossierReel(perso[key])?perso[key]:null;
      const effective=custom||def.path;
      return {
        key,
        path:effective,
        defaultPath:def.path,
        source:custom?'personnalise':def.source,
        exists:dossierReel(effective)
      };
    })
  };
}
// Resolves a path written relative to the engine root; studio folders are redirected.
function resoudre(engine,rel){
  if(rel===undefined||rel===null||rel==='')return path.resolve(engine);
  if(path.isAbsolute(rel))return path.resolve(rel);
  const parts=String(rel).split(/[\\/]+/).filter(p=>p&&p!=='.');
  if(CLES_STUDIO.includes(parts[0]))return path.join(emplacement(parts[0],engine),...parts.slice(1));
  return path.resolve(engine,rel);
}
module.exports={
  run,folder,requireFolder,universes,current:()=>requests.getStore(),
  emplacement,resoudre,CLES_STUDIO,
  fichierDossiersWorkshop,lireDossiersWorkshop,ecrireDossiersWorkshop,etatDossiersWorkshop
};
