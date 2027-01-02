'use strict';
// Consume the studio inventory without adding rendering fields to worn.
// Rank ties follow the wearer's order (a tie can sit over a middle shirt).
// Wire values of inventory v2. A blank installation has no private studio schema.
const schema='grok.studio.contracts/inventory/2';
const layers=Object.freeze(['under','base','middle','outer']);
const zones=Object.freeze(['head','torso','legs','feet','waist','wrists']);
const origins=Object.freeze(['found','bought','given','loaned','stolen','recovered','repaired','starting']);
function check(ok){
  if(!ok)throw Object.assign(Error('Incompatible worn inventory'),{status:400});
}
const label=x=>typeof x==='string'&&!!x.trim();
function renderOrder(inventory){
  check(inventory?.schema===schema&&label(inventory.ownerId)&&Array.isArray(inventory.definitions)&&
    Array.isArray(inventory.instances)&&Array.isArray(inventory.worn??[]));
  const seen=new Set(),items=new Map();
  for(const item of inventory.instances){
    check(label(item?.instanceId)&&label(item.catalogId)&&!items.has(item.instanceId)&&
      typeof item.condition==='number'&&item.condition>=0&&item.condition<=1&&
      (item.equippedSlot===null||typeof item.equippedSlot==='string')&&label(item.ownerId)&&
      origins.includes(item.origin));
    items.set(item.instanceId,item);
  }
  return (inventory.worn||[]).map(entry=>{
    const item=items.get(entry?.instanceId);
    check(item&&!seen.has(entry.instanceId)&&zones.includes(entry.zone)&&layers.includes(entry.layer)&&
      Object.keys(entry).length===3);
    seen.add(entry.instanceId);
    return {entry,item};
  }).sort((a,b)=>layers.indexOf(a.entry.layer)-layers.indexOf(b.entry.layer));
}
function create(ownerId){
  check(label(ownerId));
  return {schema:schema,ownerId,definitions:[],instances:[],worn:[]};
}
function wear(inventory,instanceId,zone,layer){
  const item=inventory.instances.find(i=>i.instanceId===instanceId);
  check(item&&zones.includes(zone)&&layers.includes(layer));
  inventory.worn??=[];
  const at=inventory.worn.findIndex(e=>e.instanceId===instanceId);
  const place={instanceId,zone,layer};
  if(at===-1)inventory.worn.push(place);
  else inventory.worn[at]=place;
  Object.assign(item,{equippedSlot:zone,placement:'worn',location:'worn',zone,layer});
  for(const c of inventory.carriers||[])if(c.instanceId===instanceId){c.worn=true;c.zone=zone;}
}
function remove(inventory,instanceId){
  const item=inventory.instances.find(i=>i.instanceId===instanceId);
  check(item);
  inventory.worn=(inventory.worn||[]).filter(e=>e.instanceId!==instanceId);
  Object.assign(item,{equippedSlot:null,location:'stored',placement:'set-down'});
  delete item.zone;delete item.layer;
  for(const c of inventory.carriers||[])if(c.instanceId===instanceId)c.worn=false;
}
function add(inventory,catalogId,instanceId=catalogId){
  check(label(catalogId)&&label(instanceId)&&!inventory.instances.some(i=>i.instanceId===instanceId));
  const item={instanceId,catalogId,condition:1,equippedSlot:null,ownerId:inventory.ownerId,origin:'starting',location:'stored'};
  inventory.instances.push(item);
  return item;
}
function fromPieces(ownerId,pieces){
  const inv=create(ownerId);
  for(const p of pieces){
    const slot=String(p.slot||p.emplacement||'').toLowerCase();
    const zone=p.zone||({haut:'torso',bas:'legs',robe:'torso',manteau:'torso',veste:'torso',chapeau:'head',
      'sous-vetement-de-base':'torso',souliers:'feet',accessoire:'waist',poignets:'wrists'})[slot];
    const rank=layers.includes(p.layer)?p.layer:layers[p.layer]||({couche:'middle',bas:'base',dessus:'outer',dessous:'under'})[p.layer]||
      ({manteau:'outer','sous-vetement-de-base':'under'})[slot]||'base';
    const item=add(inv,p.id,p.instanceId||p.id);
    wear(inv,item.instanceId,zone,rank);
  }
  return inv;
}
module.exports={renderOrder,layers,zones,create,add,wear,remove,fromPieces};
