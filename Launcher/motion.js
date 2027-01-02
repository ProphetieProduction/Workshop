'use strict';
const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
const layout=require('./layout');
const url='/m/motion-lab/';
const three=['lib/three.module.min.js','lib/three.core.min.js','addons/controls/OrbitControls.js',
  'addons/loaders/GLTFLoader.js','addons/utils/BufferGeometryUtils.js'];
function resources(root){
  const pm=path.join(root,'Tools/PerfectMotion'),scripts=path.join(pm,'Scripts');
  const vendor=fs.existsSync(path.join(scripts,'three',three[0]))?
    path.join(scripts,'three'):path.join(__dirname,'3D/three');
  const terrain=['ground-view.mjs','build-mode.mjs','hall-layout.mjs','hall-blueprint.mjs','hall-structure.mjs','hall-camera.mjs']
    .map(name=>[name,path.join(root,'Tools/LevelDesign',name)]);
  return new Map([
    ...(terrain.every(([,file])=>fs.existsSync(file))?terrain:[]),
    ['',path.join(pm,'Lab/room.html')],['study.html',path.join(pm,'Lab/index.html')],
    ...['effort.mjs','practice.mjs','balance.mjs','range.mjs','vertical.mjs','wind.mjs','basket.mjs','hose.mjs','dressing.mjs','billiards.mjs','floorplan.mjs','swim.mjs','hall.mjs','dojo.mjs','controls.mjs','course.mjs','room.css','room.mjs','actor.mjs','motion-desk.mjs','quality.mjs'].map(file=>[file,path.join(pm,'Lab',file)]),['scene.mjs',path.join(pm,'Lab/scene.mjs')],
    ['lab.css',path.join(pm,'Lab/lab.css')],['RigTransfer.mjs',path.join(scripts,'RigTransfer.mjs')],
    ['ik.mjs',path.join(pm,'jeu/ik.mjs')],
    ['stage.mjs',layout.shared('Interface/stage.mjs')],
    ['filter.wasm',layout.shared('Portable/Motion/filter.wasm')],
    ['filter.mjs',layout.shared('Portable/Motion/filter.mjs')],
    ['zip.mjs',path.join(__dirname,'3D/three/addons/libs/fflate.module.js')],
    ...['Filter.h','build.js','web.cpp','verify.mjs','README.md'].map(file=>[file,layout.shared('Portable/Motion/'+file)]),
    ['rig.json',path.join(root,'Tools/SoulForge/reference-rig.json')],
    ...three.map(file=>['three/'+file,path.join(vendor,file)])
  ]);
}
const installed=root=>fs.existsSync(resources(root).get(''));
function validateBody(bytes,rig){
  const doc=JSON.parse(bytes.toString('utf8',20,20+bytes.readUInt32LE(12)));
  const ids=doc.skins[0].joints;
  if(ids.length!==rig.joints.length||rig.joints.some(([name,parent],i)=>
    doc.nodes[ids[i]].name!==name||ids.findIndex(id=>doc.nodes[id].children?.includes(ids[i]))!==parent))
    throw Error('Incompatible reference skeleton');
}
function library(root){return require(path.join(root,'Tools/PerfectMotion/Lab/library')).library(root);}
async function save(root,req,send){
  if(req.headers['x-launcher']==='motion-review')
    return require(path.join(root,'Tools/PerfectMotion/Lab/media')).review(root,req,send);
  if(req.headers['x-launcher']==='motion-reference')
    return require(path.join(root,'Tools/PerfectMotion/Lab/media')).reference(req,send);
  if(req.headers['x-launcher']!=='motion-copy'||req.headers['content-type']!=='application/octet-stream')return send(403,'Invalid request.');
  const chunks=[];
  for await(const chunk of req)chunks.push(chunk);
  try{
    const copy=library(root).copy(Buffer.concat(chunks),req.headers['x-body'],req.headers['x-motion']);
    return send(201,JSON.stringify(copy),'application/json');
  }catch{return send(422,'Cannot save this motion. Check the body and sampled pose.');}
}
function serve(root,p,send){
  const key=p.slice(url.length),files=resources(root);
  try{
    if(key.startsWith('media/')||key.startsWith('vision/')||key==='capture.mjs'||key==='sound.mjs'){
      const storage=require(layout.shared('Storage/studio'));
      const catalog=key.startsWith('media/')?(storage.current()||require('./studios').store(root).context()).folders.Catalog:null;
      return require(path.join(root,'Tools/PerfectMotion/Lab/media')).serve(key,catalog,send);
    }
    if(key==='ground-view.mjs'&&!files.has(key))return send(200,'export {};','text/javascript');
    if(files.has(key)){
      const type={html:'text/html',css:'text/css',json:'application/json',h:'text/plain',cpp:'text/plain',md:'text/plain',wasm:'application/wasm'};
      const file=files.get(key);
      return send(200,fs.readFileSync(file),type[path.extname(file).slice(1)]||'text/javascript');
    }
    if(['reference/Manny','reference/Quinn'].includes(key))
      return send(200,library(root).mannequin(key.split('/')[1]),'model/gltf-binary');
    if(key.startsWith('props/')){
      const folder=require(layout.shared('Storage/studio')).folder('Catalog',null);
      const item=new Map([['props/glass','Kitchen/Water Glass'],['props/plate','Kitchen/Dinner Plate'],['props/apple','Food/Red Apple']]).get(key);
      if(!folder||!item)return send(404,'Unknown prop.');
      const base=path.join(folder,'Props',item,path.basename(item).replaceAll(' ','_'));
      for(const ext of ['.json','.glb']){
        const file=base+ext;
        if(!fs.existsSync(file)||path.relative(file,fs.realpathSync.native(file)))return send(404,'Prop unavailable.');
      }
      return send(200,fs.readFileSync(base+'.glb'),'model/gltf-binary');
    }
    if(key==='motions')return send(200,JSON.stringify(library(root).list()),'application/json');
    if(key.startsWith('clip/')){
      const b=library(root).clip(key.slice(5));
      return b?send(200,b,'model/gltf-binary'):send(404,'Unknown animation.');
    }
    if(key==='body/0'||key==='body/1'){
      const rig=require(files.get('rig.json'));
      const models=require(path.join(root,'Tools/SoulForge/models'));
      const bytes=fs.readFileSync(models.resolve(rig.models[Number(key.at(-1))]).file);
      validateBody(bytes,rig);
      return send(200,bytes,'model/gltf-binary');
    }
    if(key==='walk.glb'){
      const base=path.join(root,'Tools/PerfectMotion/Workspace/Motions/Shared/walk');
      const meta=JSON.parse(fs.readFileSync(base+'.json','utf8')),bytes=fs.readFileSync(base+'.glb');
      if(!meta.valid||meta.type!=='animation'||meta.glb!=='walk.glb'||
         meta.sha256!==createHash('sha256').update(bytes).digest('hex'))
        return send(409,'Walk and companion do not match.');
      return send(200,bytes,'model/gltf-binary');
    }
  }catch{return send(409,'Local rehearsal resource missing or incompatible.');}
  return send(404,'Unknown rehearsal resource.');
}
module.exports={save,url,installed,serve,validateBody,resources};
