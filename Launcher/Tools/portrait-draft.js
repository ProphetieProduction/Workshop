'use strict';
const fs=require('node:fs'), path=require('node:path');
const {createHash}=require('node:crypto');
const operation='soulforge.portraitDraft';
const api=()=>require('../../Tools/SoulForge/api');
const hash=data=>createHash('sha256').update(data).digest('hex');
const base=()=>path.resolve(process.env.SOULFORGE_REVIEWS||path.join(__dirname,'../../Tools/SoulForge/review.private/exports'));
const folder=job=>path.join(base(),'genie',job.identity);
function env(job){
  return {
    GROK_CATALOGUE:require('../Catalog/catalogue').racine(),
    SOULFORGE_PORTRAITS:path.join(folder(job),'portraits.private.sqlite'),
    SOULFORGE_REVIEWS:folder(job)
  };
}
function normalize(input){
  if(!input||Object.getPrototypeOf(input)!==Object.prototype||Object.keys(input).length!==1||
     !Object.hasOwn(input,'settings')||!input.settings||Object.hasOwn(input.settings,'notes'))
    throw Error('Expected only portrait settings. Keep private notes out of orders.');
  api().validateCreate(input.settings);
  return {settings:{...input.settings,name:input.settings.name.trim()}};
}
function controls(){
  const {name,age,face,hair}=api().listOperations().find(x=>x.name==='create').inputSchema.properties;
  return {name,age,face,hair};
}
function checkRevision(previous,next,proof){
  if(previous.settings.body!==next.settings.body||previous.settings.sha256!==next.settings.sha256)
    throw Error('Keep the same pinned model during correction.');
  const zeros=Object.fromEntries(Object.keys(controls().face.properties).map(key=>[key,0]));
  if(matches({...previous.settings,...proof.view,face:{...zeros,...proof.view.face},source:previous.settings},next.settings))
    throw Error('Change at least one portrait setting.');
}
function matches(record,settings){
  const same=(values,expected)=>Object.entries(expected||{}).every(([key,value])=>values?.[key]===value);
  return record.source.body===settings.body&&record.source.sha256===settings.sha256&&
    record.name===settings.name&&record.age===settings.age&&same(record.face,settings.face)&&same(record.hair,settings.hair);
}
async function run({settings,previous}){
  ({settings}=normalize({settings}));
  const studio=api().connect();
  try{
    let draft;
    if(previous){
      const current=studio.run('open',previous);
      const {body,sha256,...changes}=settings;
      if(current.source.body!==body||current.source.sha256!==sha256)throw Error('This revision requires the same model.');
      draft=studio.run('save',{...previous,changes});
      if(draft.revision===previous.revision)throw Error('Change at least one portrait setting.');
    }else draft=studio.run('create',settings);
    return await studio.run('export',{id:draft.id,revision:draft.revision});
  }finally{studio.close();}
}
// One isolated identity per order. A replay can recover a saved draft even if
// the worker stopped between saving the revision and returning its receipt.
async function deliver(job,invoke){
  const dir=base();
  fs.mkdirSync(dir,{recursive:true});
  if(!fs.lstatSync(dir).isDirectory())throw Error('Unexpected portrait workspace.');
  const studio=api().connect();
  let result;
  const previous=job.previous&&{id:job.previous.id,revision:job.previous.revision};
  try{
    const drafts=studio.run('library').drafts;
    const [saved]=drafts;
    if(drafts.length>1||(previous&&saved?.id!==previous.id))throw Error('Unexpected portrait identity.');
    if(saved&&saved.revision===job.revision){
      if(!matches(saved,job.input.settings))throw Error('Interrupted portrait does not match this order.');
      result=await studio.run('export',{id:saved.id,revision:saved.revision});
    }else if((saved?.revision||0)!==job.revision-1)throw Error('Unexpected portrait revision.');
  }finally{studio.close();}
  result??=await invoke({...job.input,...(previous?{previous}:{})});
  if(result.revision!==job.revision||previous&&result.id!==previous.id)throw Error('Portrait revision mismatch.');
  const proof={operation,id:result.id,revision:result.revision,directory:result.directory,
    glb:result.glb.name,companion:result.json.name,glbBytes:result.glb.bytes,glbSha256:result.glb.sha256,
    sha256:result.json.sha256,bytes:result.glb.bytes+result.json.bytes};
  const {json}=inspect(dir,proof,job.input);
  const {provenance,face,hair}=JSON.parse(json);
  return {...proof,recipe:provenance.recipe,view:{face,hair}};
}
function inspect(dir,proof,input){
  const stem='portrait-r'+proof.revision+'-'+proof.glbSha256.slice(0,32);
  if(!/^portrait-r[1-9]\d*-[a-f0-9]{32}$/.test(stem)||proof.directory!==stem||
     proof.glb!==stem+'.glb'||proof.companion!==stem+'.json')throw Error('Invalid portrait receipt.');
  const file=name=>{
    const f=path.join(dir,stem,name);
    if(!fs.lstatSync(f).isFile()||fs.realpathSync(f)!==path.join(fs.realpathSync(dir),stem,name))
      throw Error('Unexpected portrait path.');
    return fs.readFileSync(f);
  };
  const glb=file(proof.glb),json=file(proof.companion);
  const doc=JSON.parse(json);
  if(hash(glb)!==proof.glbSha256||hash(json)!==proof.sha256||doc.sha256!==proof.glbSha256||
    doc.id!==proof.id||doc.revision!==proof.revision||doc.status!=='draft'||doc.glb!==proof.glb||
    doc.bones!==80||doc.bytes!==glb.length||!matches({...doc,source:{body:doc.provenance.body,
      sha256:doc.provenance.sourceSha256}},input.settings))throw Error('Portrait does not match the delivery.');
  return {glb,json};
}
module.exports={operation,title:'Soul Forge · Portrait',inputs:'settings previous?',controls,normalize,run,env,deliver,checkRevision,
  pair:(job,proof)=>inspect(folder(job),proof,job.input)};
