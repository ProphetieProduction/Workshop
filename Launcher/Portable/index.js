'use strict';

const {createHash}=require('node:crypto');
const {isDeepStrictEqual}=require('node:util');
const {inspect}=require('./model');

const fallback={destructible:false,materialClass:'unspecified',hp:0,fractureProfile:null,debrisAssetId:null};
const record=v=>v!==null && typeof v==='object' && !Array.isArray(v);
function label(value,key) {
  if(typeof value!=='string' || !value.trim() || /[\x00-\x1f]/.test(value))
    throw Error('Expected a non-empty '+key+'.');
  return value;
}

function destructionBlock(d=fallback) {
  if(!record(d) || !isDeepStrictEqual(Object.keys(d).sort(),Object.keys(fallback).sort()) ||
      typeof d.destructible!=='boolean') throw Error('Invalid destruction fields.');
  label(d.materialClass,'materialClass');
  if(d.destructible) {
    if(!Number.isFinite(d.hp) || d.hp<=0) throw Error('Destructible assets need positive hp.');
    label(d.fractureProfile,'fractureProfile');
    if(d.debrisAssetId!==null) label(d.debrisAssetId,'debrisAssetId');
  } else if(d.hp!==0 || d.fractureProfile!==null || d.debrisAssetId!==null) {
    throw Error('Inert assets require zero hp and null fractureProfile and debrisAssetId.');
  }
  return {...d};
}

// Dimensions and positions in the sidecar always use the studio frame.
// Values describe output components in terms of input components.
const targets={
  unreal:{units:'cm',xyz:['+X','-Y','+Z'],scale:1},
  unity:{units:'m',xyz:['-Y','+Z','+X'],scale:0.01}
};
function enginePoint(point,target) {
  const adapter=Object.hasOwn(targets,target) && targets[target];
  if(!adapter || !Array.isArray(point) || point.length!==3 || !Array.from(point).every(Number.isFinite))
    throw Error('Provide a finite XYZ point and a unity or unreal target.');
  return adapter.xyz.map(axis=>{
    const n=point['XYZ'.indexOf(axis[1])]*adapter.scale;
    return axis[0]==='-' && n!==0 ? -n : n;
  });
}

function companion({id,bytes,format='glb',tool,version,recipe,parameters,sources,artDirectionRef,catalogId,destruction}) {
  if(!/^[a-z0-9_-][a-z0-9_.-]*$/i.test(label(id,'id')) || id.endsWith('.') ||
      /^(con|nul|aux|prn|com\d|lpt\d)(\.|$)/i.test(id)) throw Error('Choose a safe file id.');
  if(!record(parameters) || !Array.isArray(sources)) throw Error('Provide parameters and a sources array.');
  const provenance={tool:label(tool,'tool'),version:label(version,'version'),recipe:label(recipe,'recipe'),
    parameters,sources:sources.map(s=>label(s,'source reference'))};
  const snapshot=JSON.parse(JSON.stringify(provenance));
  if(!isDeepStrictEqual(snapshot,provenance)) throw Error('Use lossless JSON provenance.');
  const model=inspect(bytes,format);
  return {
    schema:'grok.portable/1',id,format,file:id+'.glb',byteLength:bytes.length,
    sha256:createHash('sha256').update(bytes).digest('hex'),
    units:'cm',axes:{forward:'+X',left:'+Y',up:'+Z'},model,targets:structuredClone(targets),
    catalogId:catalogId===null ? null : label(catalogId,'catalogId'),
    artDirectionRef:label(artDirectionRef,'artDirectionRef'),provenance:snapshot,
    destruction:destructionBlock(destruction)
  };
}

function verify(bytes,manifest) {
  if(!record(manifest) || !record(manifest.provenance)) throw Error('Missing portable provenance.');
  const {id,format,artDirectionRef,catalogId,destruction}=manifest;
  const expected=companion({...manifest.provenance,id,format,bytes,artDirectionRef,catalogId,destruction});
  if(!isDeepStrictEqual(manifest,expected)) throw Error('Model hash or portable manifest fields do not match.');
  return true;
}

module.exports={companion,verify,enginePoint,destructionBlock};
