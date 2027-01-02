'use strict';
// Local mounts belong to the installation. Consumers read the current list on
// demand so a separate Workshop process sees Launcher changes immediately.
const fs=require('node:fs'),path=require('node:path');
const {randomUUID}=require('node:crypto');
const {fichierReglage}=require('../Storage/chemins');
function file(){
  return process.env.GROK_LIBRARIES_FILE ||
    (process.env.GROK_DONNEES?path.join(process.env.GROK_DONNEES,'libraries.private.json'):
      fichierReglage('libraries','libraries.private.json'));
}
function fail(message){
  throw Object.assign(Error(message),{statut:409});
}
function list(){
  const target=file();
  if(!target)return [];
  try{
    const items=JSON.parse(fs.readFileSync(target,'utf8'));
    if(Array.isArray(items)&&items.every(item=>item&&typeof item.name==='string'&&
      typeof item.id==='string'&&/^[a-f0-9-]{36}$/.test(item.id)&&
      typeof item.root==='string'&&path.isAbsolute(item.root)))return items;
  }catch(e){if(e.code==='ENOENT')return [];}
  fail('Could not read the local library settings.');
}
function save(items){
  const target=file();
  if(!target)fail('Library connections are disabled on this installation.');
  const tmp=target+'.'+randomUUID();
  try{
    fs.mkdirSync(path.dirname(target),{recursive:true});
    fs.writeFileSync(tmp,JSON.stringify(items,null,2)+'\n',{flag:'wx',mode:0o600});
    fs.renameSync(tmp,target);
  }catch{
    try{fs.unlinkSync(tmp);}catch{}
    fail('Could not save the local library settings.');
  }
}
function add(folder,name){
  if(typeof folder!=='string'||!path.isAbsolute(folder))fail('Choose a local asset folder.');
  let root;
  try{
    root=fs.realpathSync.native(folder);
    if(!fs.statSync(root).isDirectory()||root===path.parse(root).root)throw Error();
    fs.accessSync(root,fs.constants.R_OK);
  }catch{fail('Choose a readable asset folder below the drive root.');}
  const items=list();
  const existing=items.find(item=>path.relative(root,item.root)==='');
  if(existing)return existing;
  const label=name?.trim()||path.basename(root);
  const item={id:randomUUID(),name:label,root};
  for(let n=2;items.some(other=>other.name===item.name);n++)item.name=label+' ('+n+')';
  save([...items,item]);
  return item;
}
function remove(id){
  const items=list(),rest=items.filter(item=>item.id!==id);
  if(rest.length!==items.length)save(rest);
}
module.exports={list,add,remove};
