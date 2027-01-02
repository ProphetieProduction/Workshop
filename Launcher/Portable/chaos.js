#!/usr/bin/env node
'use strict';
// Resolve a verified pair against the consuming project's Unreal asset registry
// snapshot. The game supplies real object paths and a per-source collection.
const {verifyPair}=require('./verify');
const {destructionBlock}=require('.');
const fs=require('node:fs');

function lookup(table,key,kind){
  if(!table||!Object.hasOwn(table,key))throw Error('Unresolved '+kind+': '+key);
  return table[key];
}
function objectPath(value,kind){
  if(typeof value!=='string'||!/^\/[A-Za-z0-9_]+(?:\/[A-Za-z0-9_]+)+\.[A-Za-z0-9_]+$/.test(value))
    throw Error('Invalid Unreal object path for '+kind);
  return value;
}
function resolveChaos(manifest,registry) {
  if(manifest?.format!=='glb'||manifest.file!==manifest.id+'.glb'||!manifest.destruction)
    throw Error('Expected a verified GLB companion with destruction settings.');
  const d=destructionBlock(manifest.destruction);
  const base={schema:'grok.chaos-binding/1',id:manifest.id,sha256:manifest.sha256,destructible:d.destructible};
  if(manifest.provenance?.recipe==='rigid-assembly'){
    const {damagePolicy,layout,dependencies}=manifest.provenance.parameters;
    if(d.destructible||damagePolicy!=='per-instance'||!layout?.instances?.length||!Array.isArray(dependencies))
      throw Error('Expected per-instance damage on a rigid assembly.');
    const parts=new Map(dependencies.map(dep=>[dep.id,dep]));
    if(parts.size!==dependencies.length)throw Error('Duplicate assembly dependency.');
    base.instances=layout.instances.map(({id,asset,role,destruction})=>{
      const dep=parts.get(asset);
      if(!dep?.destruction||!/^[a-f0-9]{64}$/.test(dep.sha256))throw Error('Missing dependency: '+asset);
      if(role==='structure'&&(destruction??dep.destruction).destructible)throw Error('Protected structure: '+id);
      const binding=resolveChaos({id:asset,file:asset+'.glb',format:'glb',
        sha256:dep.sha256,destruction:destruction??dep.destruction},registry);
      return {instance:id,...binding};
    });
    return base;
  }
  if(!d.destructible)return base;
  if(registry?.schema!=='grok.chaos-registry/1')throw Error('Select a project Chaos registry.');
  const profile=lookup(registry.profiles,d.fractureProfile,'fracture profile');
  if(!Array.isArray(profile?.materialClasses)||!profile.materialClasses.includes(d.materialClass))
    throw Error('Profile does not support material: '+d.materialClass);
  const collection=lookup(profile.collections,manifest.sha256,'Geometry Collection for model hash');
  const debris=d.debrisAssetId===null?null:objectPath(lookup(registry.debris,d.debrisAssetId,'debris'),'debris');
  return {...base,...d,geometryCollection:objectPath(collection,'Geometry Collection'),debris};
}
if(require.main===module){
  try{
    const [file,registry]=process.argv.slice(2);
    if(!file)throw Error('Usage: node Launcher/Portable/chaos.js <id>.json [registry.json]');
    const m=verifyPair(file);
    console.log(JSON.stringify(resolveChaos(m,registry&&JSON.parse(fs.readFileSync(registry,'utf8'))),null,2));
  }catch(err){console.error(err.message);process.exitCode=1;}
}
module.exports={resolveChaos};
