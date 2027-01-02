'use strict';
// Only the local launcher handles native paths. Browser requests refer to saved
// profiles by id and to picker results by a single-use token.
const fs=require('node:fs'),path=require('node:path');
const {randomUUID}=require('node:crypto');
const product=require('./product');
const userSettings=require('./user-settings');
const keys=['Catalog','Sources','Productions','Databases'];
const fail=message=>{throw Object.assign(Error(message),{statut:409});};
const same=(a,b)=>path.relative(a,b)==='';
function nameOf(value){
  if(typeof value!=='string'||!value.trim()||/[\x00-\x1f\x7f]/.test(value))fail('Enter a studio name.');
  return value.trim();
}
function directory(folder){
  if(typeof folder!=='string'||!path.isAbsolute(folder))fail('Choose a local folder.');
  try{
    const dir=fs.realpathSync.native(folder);
    if(dir!==path.parse(dir).root&&fs.statSync(dir).isDirectory()){
      fs.accessSync(dir,fs.constants.R_OK);
      return dir;
    }
  }catch{}
  fail('Choose an accessible folder below the drive root.');
}
function status(folder){
  if(!folder)return 'unset';
  try { if(same(directory(folder),folder))return 'connected'; }catch{}
  return 'offline';
}
function detect(base){
  const folders={};
  for(const key of keys){
    const folder=path.join(base,key);
    if(fs.existsSync(folder))folders[key]=directory(folder);
  }
  return folders;
}
function describe(folders){
  return keys.map(key=>{
    const dir=folders[key];
    return {key,state:status(dir),label:dir?[path.basename(path.dirname(dir)),path.basename(dir)].filter(Boolean).join(path.sep):''};
  });
}
function store(root=path.resolve(__dirname,'..'),options={}){
  root=directory(root);
  const localFile=path.join(root,'Launcher','Workspace','studios.private.json');
  const useUserData=options.settingsFile?false:(!fs.existsSync(localFile)&&(product.isInstalled(root)||Boolean(process.env.PROPHECY_USER_DATA)));
  const file=options.settingsFile||(useUserData?path.join(product.userDataDir(),'studios.private.json'):localFile);
  const initial=()=>{
    const folders=detect(root);
    return {version:1,revision:0,active:'local',profiles:[{id:'local',name:'My Studio',folders}]};
  };
  let unsaved;
  function read(){
    let data;
    try{data=JSON.parse(fs.readFileSync(file,'utf8'));}
    catch(e){
      if(e.code==='ENOENT')return structuredClone(unsaved??=initial());
      fail('Could not read studio settings. Your saved file was left intact.');
    }
    if(data?.version!==1||!Number.isSafeInteger(data.revision)||!Array.isArray(data.profiles)||
      !data.profiles.every(p=>p&&typeof p.id==='string'&&typeof p.name==='string'&&p.name.trim()&&
        p.folders&&typeof p.folders==='object'&&!Array.isArray(p.folders)&&Object.entries(p.folders).every(([k,v])=>keys.includes(k)&&typeof v==='string'&&path.isAbsolute(v)))||
      new Set(data.profiles.map(p=>p.id)).size!==data.profiles.length||!data.profiles.some(p=>p.id===data.active))
      fail('Studio settings are damaged. Your saved file was left intact.');
    return data;
  }
  function save(data){
    const temp=file+'.'+randomUUID();
    try{
      fs.mkdirSync(path.dirname(file),{recursive:true});
      fs.writeFileSync(temp,JSON.stringify(data,null,2)+'\n',{mode:0o600,flag:'wx'});
      fs.renameSync(temp,file);
    }catch{
      try{fs.unlinkSync(temp);}catch{}
      fail('Could not save studio settings. Check your Launcher workspace.');
    }
  }
  function current(data=read()){return data.profiles.find(p=>p.id===data.active);}
  function view(data=read()){
    return {active:data.active,revision:data.revision,profiles:data.profiles.map(({id,name})=>({id,name})),locations:describe(current(data).folders)};
  }
  // All mutations are synchronous. Picking a folder can take minutes, so
  // validate the revision again when the user actually confirms the change.
  let pending;
  function change(action,body,selection){
    const data=read(),studio=current(data);
    if(data.revision!==body?.revision)fail('These settings changed in another window. Refresh and try again.');
    const {key,id}=body;
    const checkKey=()=>{if(!keys.includes(key))fail('Unknown studio location.');};
    const validName=()=>{
      const name=nameOf(body.name);
      if(data.profiles.some(p=>(action!=='rename'||p.id!==studio.id)&&p.name.toLowerCase()===name.toLowerCase()))fail('Choose a different studio name.');
      return name;
    };
    if(action==='choose'){
      if(key!=='studio'&&key!=='parent')checkKey();
      if(!selection)return {cancelled:true};
      const base=directory(selection);
      if(key==='parent'){
        const suggested=path.join(base,product.defaultStudioName);
        pending={token:randomUUID(),key:'parent',folders:{parent:suggested},revision:data.revision};
        return {token:pending.token,name:product.defaultStudioName,folder:suggested};
      }
      const folders=key==='studio'?detect(base):{[key]:base};
      if(!Object.keys(folders).length)fail('No studio folders found. Choose a folder containing Catalog, Sources, Productions or Databases.');
      pending={token:randomUUID(),key,folders,revision:data.revision};
      return {token:pending.token,name:path.basename(base).replaceAll('_',' '),locations:describe(folders).filter(l=>l.state!=='unset')};
    }
    function picked(k){
      if(!pending||pending.key!==k||pending.token!==body.token||pending.revision!==data.revision)fail('Choose the folder again.');
      if(Object.values(pending.folders).some(dir=>status(dir)!=='connected'))fail('The selected folder is unavailable.');
      return pending.folders;
    }
    switch(action){
      case 'create':{
        const name=validName(),folders=body.token?picked('studio'):{};
        data.active=randomUUID();
        data.profiles.push({id:data.active,name,folders});break;
      }
      case 'rename':studio.name=validName();break;
      case 'switch':
        if(!data.profiles.some(p=>p.id===id))fail('Unknown studio.');
        data.active=id;break;
      case 'connect':
        if(key!=='studio')checkKey();
        Object.assign(studio.folders,picked(key));break;
      case 'disconnect':checkKey();delete studio.folders[key];break;
      case 'forget':
        if(id===data.active||!data.profiles.some(p=>p.id===id))fail('Switch studios before removing this profile.');
        data.profiles=data.profiles.filter(p=>p.id!==id);break;
      case 'setup':{
        const targetRaw=body.useDefault?product.defaultStudioPath():(body.token?picked('parent').parent:body.folder);
        if(typeof targetRaw!=='string'||!path.isAbsolute(targetRaw))fail('Choose a local folder for your studio.');
        const target=path.resolve(targetRaw);
        if(target===path.parse(target).root)fail('Choose a folder below the drive root.');
        fs.mkdirSync(target,{recursive:true});
        const created={};
        for(const k of keys){
          const sub=path.join(target,k);
          fs.mkdirSync(sub,{recursive:true});
          created[k]=directory(sub);
        }
        const desiredName=typeof body.name==='string'&&body.name.trim()?nameOf(body.name):path.basename(target).replaceAll('_',' ');
        if(Object.keys(studio.folders).length===0){
          studio.name=desiredName;
          studio.folders=created;
        }else{
          data.active=randomUUID();
          data.profiles.push({id:data.active,name:desiredName,folders:created});
        }
        try{userSettings.save({studioConfigured:true});}catch{}
        break;
      }
      default:fail('Unknown studio action.');
    }
    for(const entry of data.profiles){
      const dirs=Object.values(entry.folders);
      if(dirs.some((d,i)=>dirs.slice(i+1).some(other=>same(d,other))))
        fail('Choose distinct folders for each location.');
    }
    // A folder used as a reference library can never be a publication target.
    const references=data.profiles.map(p=>p.folders.Sources).filter(Boolean);
    const inside=(source,target)=>{
      const rel=path.relative(source,target);
      return !path.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+path.sep);
    };
    for(const {folders} of data.profiles) {
      for(const key of ['Catalog','Productions','Databases']){
        if(folders[key]&&references.some(dir=>inside(dir,folders[key])||inside(folders[key],dir)))
          fail('Keep Sources separate from writable studio folders.');
      }
    }
    data.revision++;
    save(data);
    pending=null;
    return view(data);
  }
  function location(key){
    if(!keys.includes(key))fail('Unknown studio location.');
    const folder=current().folders[key];
    if(!folder)return null;
    if(status(folder)!=='connected')fail(key+' is unavailable. Reconnect it in Studio settings.');
    return folder;
  }
  function revision(){return read().revision;}
  function context(){
    const data=read(),profile=current(data);
    const native=keys.filter(key=>{
      const value=profile.folders[key];
      try{return value?same(directory(path.join(root,key)),value):!fs.existsSync(path.join(root,key));}
      catch{return false;}
    });
    return {...profile,native,original:native.length===keys.length,revision:data.revision};
  }
  function initialize(){if(!fs.existsSync(file))save(read());}
  function needsFirstRunSetup(){
    if(userSettings.load().studioConfigured)return false;
    const prof=current();
    return !prof||Object.keys(prof.folders||{}).length===0;
  }
  return {view,change,current,location,file,context,revision,initialize,needsFirstRunSetup};
}
module.exports={store,keys};
