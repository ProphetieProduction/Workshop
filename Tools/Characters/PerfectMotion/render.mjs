// Offline agent path. Same rig adaptation, composition, layers and replay codec as the Workshop.
import * as T from '../../../Workshop/Core/visionneuse/three/lib/three.module.min.js';
import {GLTFLoader} from '../../../Workshop/Core/visionneuse/three/addons/loaders/GLTFLoader.js';
import {FBXLoader} from '../../../Workshop/Core/visionneuse/three/addons/loaders/FBXLoader.js';
import {composerClip} from './jeu/prises.mjs';
import {creerStyles,STYLES} from './jeu/styles.mjs';
import {creerDuo} from './jeu/duo.mjs';
import {creerVisage} from './jeu/visage.mjs';
import {creerTissu} from './jeu/tissu.mjs';
import {creerCouches,creerAppui} from './jeu/couches.mjs';
import {capture,decode,player} from './jeu/performance.mjs';
import {HAUTEURS} from './jeu/jeu.mjs';
const raw=b=>new Uint8Array(b).buffer;
function glb(b){
  return new GLTFLoader().register(()=>({name:'motionOnly',loadTexture:()=>Promise.resolve(null)})).parseAsync(raw(b),'');
}
async function actor(buffer,{body,wannabe}){
  const {scene:modele}=await glb(buffer);
  let peau;
  modele.traverse(m=>{if(!peau&&m.isSkinnedMesh)peau=m;});
  if(!peau)throw Error('Missing skeleton');
  peau.skeleton.pose();modele.updateMatrixWorld(true);
  const racine=new T.Group();
  return {article:body,wannabe,modele,peau,racine,hauteur:HAUTEURS[body]||1.8};
}
export async function render(buffer,recipe,plan,sources,other){
  globalThis.self=globalThis.window=globalThis;
  await import('../../../Workshop/Core/visionneuse/visionneuse-client.js');
  const V=globalThis.VISIONNEUSE;
  if(!STYLES.some(s=>s.id===recipe.style))throw Error('Unknown motion style');
  async function prepare(data,identity,files){
    const a=await actor(data,identity),m=a.modele;
    const clips=[];
    for(const {glb:isGLB,buf} of files){
      if(isGLB){clips.push((await glb(buf)).animations[0]);continue;}
      const f=new FBXLoader().parse(raw(buf),'');
      V.garderRepos(f);
      clips.push(V.adapterClip(T,f,f.animations[0],m,true));
    }
    m.updateMatrixWorld(true);
    const box=new T.Box3().setFromObject(m);
    m.scale.setScalar(a.hauteur/(box.max.y-box.min.y));m.position.y=-box.min.y*m.scale.y;
    a.racine.add(m);
    return {a,m,clips};
  }
  const {a,m,clips}=await prepare(buffer,recipe,sources);
  const upper=creerCouches(T,a.peau);
  if(recipe.upper&&!upper.jouer(clips.pop()))throw Error('No upper body motion');
  const clip=composerClip(T,plan,clips);
  if(clip.duration>60)throw Error('Take longer than 60s');
  const mixer=new T.AnimationMixer(m),action=mixer.clipAction(clip);
  action.setLoop(T.LoopOnce,1);action.clampWhenFinished=true;action.play();
  const style=creerStyles(T,m),appui=creerAppui(T,a);
  const face=creerVisage(T,a);
  if(recipe.expression!=='neutral'&&!face.disponible)throw Error('Facial landmarks unavailable');
  const cloth=recipe.cape?creerTissu(T,a):null;
  const cast=[a];
  let duo,partnerMixer,partnerSupport,started=false,interrupted=false;
  if(other){
    const partner=await prepare(other.buf,recipe.partner,[other.idle]);
    const b=partner.a;
    b.racine.position.z=.26*(a.hauteur+b.hauteur);b.racine.rotation.y=Math.PI;
    partnerMixer=new T.AnimationMixer(b.modele);
    partnerMixer.clipAction(partner.clips[0]).play();
    partnerSupport=creerAppui(T,b);
    cast.push(b);duo=creerDuo(T,new T.Scene(),a,b);
    action.setLoop(T.LoopRepeat,Infinity);
  }
  const duration=duo?3:clip.duration;
  let t=0,take,previous=0;
  const ends=clips.map((c,i)=>{
    const total=c.duration/plan[i].vitesse;
    const d=total<=6?total:Math.min(total,plan[i].duree);
    t+=d-Math.min(.28,d/2,previous/2);previous=d;return t;
  });
  for(let i=0;i<=Math.ceil(duration*30);i++){
    const now=Math.min(i/30,duration),dt=i?now-(i-1)/30:0;
    duo?.retirer();partnerSupport?.retirer();face.retirer();upper.retirer();
    style.retirer();appui.retirer();mixer.update(dt);
    const current=plan[ends.findIndex(end=>now<=end)]||plan.at(-1);
    const key=/^walk/.test(current.nom)?'walk':/^run/.test(current.nom)?'run':current.nom;
    appui.appliquer(key,0);style.appliquer(key,recipe.style,action,dt);
    upper.appliquer(dt,a.racine,0);
    if(duo){
      partnerMixer.update(dt);partnerSupport.appliquer('idle',0);
      if(!started&&now>=.2){
        if(!duo.demarrer(recipe.interaction))throw Error('Partners cannot reach');
        started=true;
      }
      if(started&&!interrupted&&recipe.interruptAt!=null&&now>=recipe.interruptAt){
        duo.interrompre();interrupted=true;
      }
      duo.appliquer(dt);
    }
    face.appliquer(dt,recipe.expression,0);cloth?.appliquer(dt);
    if(!take)take=capture(cast,()=>({
      face:face.canaux,cape:cloth?.vertices,contact:duo?.contact,baton:duo?.baton,
      owner:duo?.proprietaire==='perso'?1:duo?.proprietaire==='partenaire'?2:0
    }),recipe);else take.sample(dt);
  }
  return take.pack(recipe.name);
}
export async function replay(t,buffers){
  globalThis.self=globalThis;
  const actors=await Promise.all(t.actors.map((x,i)=>actor(buffers[i],x)));
  for(const a of actors)a.racine.add(a.modele);
  const decoded=decode(t),baton=new T.Group();
  let vertices,face;
  const reader=player(t,actors,{baton,cape:v=>vertices=v,face:v=>face=v},decoded);
  const {data,width}=decoded,owners=new Set();
  let maxError=0;
  const scratch=new Float32Array(10);
  for(let i=0;i<t.frames;i++){
    const state=reader.seek(data[i*width]);
    if(state.frame!==i)throw Error('Frame not reached');
    owners.add(state.owner);
    const index=i*width+decoded.offset;
    if(state.owner!==data[index+5]||state.contact!==data[index+4]||
      face.some((value,n)=>value!==data[index+n])||
      (t.cape&&(!vertices||vertices.some((value,n)=>value!==data[index+16+n]))))throw Error('Lost channels');
    baton.position.toArray(scratch);baton.quaternion.toArray(scratch,3);baton.scale.toArray(scratch,7);
    if(scratch.some((x,n)=>data[index+6+n]!==x))throw Error('Lost baton');
    let k=i*width+1;
    for(const a of actors)for(const o of [a.racine,a.modele,...a.peau.skeleton.bones]){
      o.position.toArray(scratch);o.quaternion.toArray(scratch,3);o.scale.toArray(scratch,7);
      for(const value of scratch)maxError=Math.max(maxError,Math.abs(data[k++]-value));
    }
  }
  if(maxError!==0)throw Error('Pose changed on replay');
  return {verifiedFrames:t.frames,maxError,owners:[...owners]};
}
