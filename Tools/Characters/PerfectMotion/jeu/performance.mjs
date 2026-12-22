// Each row is the final pose in the room, after the mixer, IK and secondary layers.
// Layout: time, root/model/bones (position, quaternion, scale), face, contact,
// owner, baton transform, cape vertices. Discrete fields change on frame boundaries.
const capeSize=17*19*3;
const check=(ok,message)=>{if(!ok)throw Object.assign(Error(message),{statut:400});};
const nodes=a=>[a.racine,a.modele,...a.peau.skeleton.bones];
const stride=t=>1+t.actors.reduce((n,a)=>n+10*(2+a.bones.length),0)+4+2+10+(t.cape?capeSize:0);
function pose(row,k,node){
  node.position.toArray(row,k);node.quaternion.toArray(row,k+3);node.scale.toArray(row,k+7);
  return k+10;
}
function apply(row,k,node){
  node.position.fromArray(row,k);node.quaternion.fromArray(row,k+3);node.scale.fromArray(row,k+7);
  return k+10;
}
function encode(bytes){
  let s='';
  for(let i=0;i<bytes.length;i+=16384)s+=String.fromCharCode(...bytes.subarray(i,i+16384));
  return btoa(s);
}
export function capture(actors,channels=()=>({}),recipe=null){
  const meta={format:'perfect-motion/1',actors:actors.map(a=>({
    body:a.article,wannabe:a.wannabe||null,bones:a.peau.skeleton.bones.map(b=>b.name)
  })),cape:!!channels().cape,recipe};
  const width=stride(meta),objects=actors.flatMap(nodes);
  let time=0,frames=0;
  const data=new Float32Array(1801*width);
  function sample(dt,final=false){
    if(frames>=1801)return;
    time=Math.min(60,time+dt);
    if(frames&&time<60&&!final&&time+1e-7<frames/30)return;
    if(frames&&time<=data[(frames-1)*width]+1e-6)return;
    const c=channels();
    let k=frames*width;
    data[k++]=time;
    for(const obj of objects)k=pose(data,k,obj);
    if(c.face)data.set(c.face,k);
    k+=4;
    data[k++]=c.contact||0;data[k++]=c.owner||0;
    if(c.baton)pose(data,k,c.baton);
    else data.set([0,0,0,0,0,0,1,1,1,1],k);
    k+=10;
    if(meta.cape){
      check(c.cape?.length===capeSize,'Cape changed during the take');
      data.set(c.cape,k);
    }
    frames++;
  }
  sample(0);
  return {sample,get frames(){return frames;},get duration(){return time;},
    pack(name){
      sample(0,true);
      check(frames>=2,'Record a movement first');
      return {...meta,name,frames,data:encode(new Uint8Array(data.buffer,0,frames*width*4))};
    }};
}
export function decode(t){
  check(t?.format==='perfect-motion/1' && typeof t.name==='string' && t.name.trim().length>0 && t.name.length<=80,'Invalid take');
  check(Array.isArray(t.actors)&&[1,2].includes(t.actors.length)&&typeof t.cape==='boolean','Invalid cast');
  for(const a of t.actors){
    check(a&&typeof a.body==='string'&&Array.isArray(a.bones)&&a.bones.length>0&&a.bones.length<=128&&
      new Set(a.bones).size===a.bones.length&&a.bones.every(n=>typeof n==='string'&&n.length<=90),'Invalid skeleton');
  }
  const width=stride(t);
  check(Number.isInteger(t.frames)&&t.frames>=2&&t.frames<=1801&&typeof t.data==='string'&&
    t.data.length===4*Math.ceil(t.frames*width*4/3),'Invalid frame count');
  let buf;
  try{buf=Uint8Array.from(atob(t.data),c=>c.charCodeAt(0));}catch{check(false,'Invalid recording');}
  check(buf.length===width*t.frames*4,'Incomplete data');
  const data=new Float32Array(buf.buffer);
  const offset=width-(t.cape?capeSize:0)-16;
  const validTransform=k=>{
    const q=data[k+3]**2+data[k+4]**2+data[k+5]**2+data[k+6]**2;
    check(Math.abs(1-q)<.005 && data[k+7]>0&&data[k+8]>0&&data[k+9]>0,'Invalid transform');
  };
  for(let j=0;j<data.length;j+=width){
    check(j===0?data[j]===0:data[j]>data[j-width]&&data[j]<=60,'Invalid timeline');
    for(let k=j+1;k<j+width;k++)check(Math.abs(data[k])<=10000,'Invalid sample');
    for(let k=j+1;k<j+offset;k+=10)validTransform(k);
    const i=j+offset;
    for(let k=i;k<i+4;k++)check(data[k]>=0&&data[k]<=1,'Invalid facial channel');
    check(Math.abs(data[i+4])<=1 && [0,1,2].includes(data[i+5]) &&
      (t.actors.length===2||(!data[i+4]&&!data[i+5])),'Invalid contact or owner');
    validTransform(i+6);
  }
  return {data,width,offset,duration:data[data.length-width]};
}
export function player(t,actors,extras={},decoded=decode(t)){
  const {data,width,offset,duration}=decoded;
  check(actors.length===t.actors.length,'Incomplete cast');
  for(const [i,a] of actors.entries()){
    const expected=t.actors[i];
    check(a.article===expected.body && (a.wannabe||null)===(expected.wannabe||null) &&
      JSON.stringify(a.peau.skeleton.bones.map(b=>b.name))===JSON.stringify(expected.bones),'Wrong actor or skeleton');
  }
  const objects=actors.flatMap(nodes);
  let frame=0;
  function seek(seconds){
    while(frame>0&&data[frame*width]>seconds)frame--;
    while(frame<t.frames-1&&data[(frame+1)*width]<=seconds)frame++;
    let k=frame*width+1;
    for(const node of objects)k=apply(data,k,node);
    for(const actor of actors)actor.racine.updateMatrixWorld(true);
    const face=data.subarray(k,k+4),contact=data[k+4],owner=data[k+5];
    extras.face?.(face);
    if(extras.baton){
      extras.baton.visible=owner!==0;
      apply(data,k+6,extras.baton);
    }
    if(t.cape&&extras.cape)extras.cape(data.subarray(k+16,(frame+1)*width));
    return {frame,contact,owner,face};
  }
  return {seek,duration,offset,timeAt:i=>data[i*width]};
}
