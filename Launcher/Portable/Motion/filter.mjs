// Metres, seconds and normalised amounts. A negative wall distance means no hit.
export const features=Object.freeze({slingLeft:1,slingRight:2,linked:4,soft:8,tread:16,
  hurtLeft:32,hurtRight:64,guarded:128,pack:256});
const keys=['fatigue','slip','friction','braking','acceleration','pace','rate','energy',
  'traction','hands','lean','tilt','left','right','step','wall','catch',
  'lower','upper','neck','head','lift','reach','wallRun','power','brace'];
export async function createFilter(bytes){
  const {instance:{exports:{memory,sample}}}=await WebAssembly.instantiate(bytes);
  return function update({flags=0,fatigue=0,ice=0,grounded=true,dt=0,rise=0,normalUp=1,
    stairs=false,wall=-1,verticalSpeed=0,armed=false,forward=0,speed=0,breath=0,stepBlend=1,performing=false,bump=0}={},previous={}){
    const ptr=sample(flags,fatigue,ice,+grounded,dt,previous.fatigue??0,previous.slip??0,
      rise,normalUp,+stairs,wall,verticalSpeed,+armed,forward,speed,breath,stepBlend,+performing,bump);
    const data=new Float32Array(memory.buffer,ptr,keys.length);
    return Object.fromEntries(keys.map((k,i)=>[k,data[i]]));
  };
}

// Presets keep lab values in percentages. A production supplies live obstacle
// measurements in place of the lab's fixed test geometry.
export function parameters(preset){
  const {body,fatigue,injury,pack,shoes,ice,obstacle,measure}=preset;
  const valid=(n,min=0,max=100)=>typeof n==='string'&&/^\d+$/.test(n)&&+n>=min&&+n<=max;
  if(!['0','1'].includes(body)||!valid(fatigue)||!valid(ice)||typeof pack!=='boolean'||
    !['','hurtLeft','hurtRight','both'].includes(injury)||!['','soft','tread'].includes(shoes)||
    !['clear','wall','step'].includes(obstacle)||!(obstacle==='step'?valid(measure,1,45):valid(measure,46,110)))
    throw Error('Invalid motion preset.');
  const flags=(features[shoes]||0)|(pack?features.pack:0)|
    (injury==='both'?features.hurtLeft|features.hurtRight:features[injury]||0);
  return {flags,fatigue:+fatigue/100,ice:+ice/100};
}
