'use strict';
const CatalogueTravel = (() => {
// Only keep travel explicitly associated with a unique pivot and parent.
// The finish copy stores limits, never the inspection pose.
function travelLimits(doc,raw=doc.asset?.extras?.grokTravel){
 if(!raw||typeof raw!=='object')return [];
 const items=Array.isArray(raw)?raw:Object.entries(raw).map(([name,j])=>({...j,name}));
 const byName=new Map(),used=new Set(),limits=[];
 for(const [index,n] of (doc.nodes||[]).entries()){
   if(n.name)byName.set(n.name,byName.has(n.name)?-1:index);
 }
 for(const j of items){
   if(!j||typeof j.name!=='string'||!byName.has(j.name)||used.has(j.name))continue;
   const index=byName.get(j.name),node=doc.nodes[index],axis=j.axis;
   const parent=j.parent??'Body',angle=j.angle??0,slide_cm=j.slide_cm??0;
   if(!node||!['X','Y','Z'].includes(axis)||node.extras?.axis_blender!==axis||
      !doc.nodes[byName.get(parent)]?.children?.includes(index)||
      !Number.isFinite(angle)||!Number.isFinite(slide_cm)||Math.abs(angle)>3600||
      Math.abs(slide_cm)>100000||!(angle||slide_cm))continue;
   used.add(j.name);limits.push({index,name:j.name,parent,axis,angle,slide_cm});
 }
 return limits;
}

// Local object axes in Fabrication are Blender axes. Use the GLB node as the
// pivot, even when it is nested under another moving part. Always re-pose
// from the exported rest transform so repeated scrub cycles never drift.
function bindTravel(root,joints,scale=1){
  const axes={X:[1,0,0],Y:[0,0,-1],Z:[0,1,0]};
  const bindings=[];
  for(const j of joints){
    const node=typeof root==='function'?root(j.index):root.getObjectByName(j.name);
    if(!node||!Object.hasOwn(axes,j.axis))continue;
    const p=node.position.clone(),q=node.quaternion.clone(),rot=q.clone();
    const axis=p.clone().set(...axes[j.axis]);
    const slide=(j.slide_cm||0)*.01*scale,angle=(j.angle||0)*Math.PI/180;
    bindings.push({name:j.name,set(progress){
      node.position.copy(p).addScaledVector(axis,slide*progress);
      node.quaternion.copy(q).premultiply(rot.setFromAxisAngle(axis,angle*progress));
    }});
  }
  return bindings;
}

// The exported node origin is the pivot, in glTF metres relative to its parent.
// Recipe coordinates may predate scaling or be in a different reference frame.
function joints(doc,raw){
  const list=travelLimits(doc,raw);
  if(!list.length||list.length!==Object.keys(raw).length)
    throw Error('Joint limits do not match the model hierarchy.');
  return list.map(j=>{
    const node=doc.nodes[j.index];
    const pivot=node.translation??[0,0,0];
    if(node.matrix||!Array.isArray(pivot)||pivot.length!==3||!pivot.every(Number.isFinite))
      throw Error('Invalid joint pivot.');
    return {...j,pivot};
  });
}
function receipt(sha256,list){
  return JSON.stringify([sha256,list.map(j=>[j.index,j.name,j.parent,j.axis,j.angle,j.slide_cm,j.pivot])]);
}
return {travelLimits,bindTravel,joints,receipt};
})();
if(typeof module!=='undefined')module.exports=CatalogueTravel;
else globalThis.CatalogueTravel=CatalogueTravel;
