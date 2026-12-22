import { DIM } from './salle.mjs';
import { player } from './performance.mjs';
import { creerVisage } from './visage.mjs';
import { creerTissu } from './tissu.mjs';
import { temoin } from './duo.mjs';

// Replay on independent actors. The editor and its mixer keep their original state.
export async function watch({ctx,take,scene,load,release,hidden,host,done}){
  const {THREE}=ctx, cast=[];
  // Offline clips use a flat local floor. Live takes already contain world heights.
  const stage=new THREE.Group();
  if(Array.isArray(take.recipe?.actions))stage.position.y=DIM.arene.haut;
  stage.updateMatrixWorld(true);
  const say=(en,fr)=>globalThis.Langue?.code==='fr'?fr:en;
  const bar=document.createElement('div');
  bar.id='pm-replay';
  bar.style.cssText='position:absolute;bottom:4%;left:50%;transform:translateX(-50%);width:min(680px,90%);z-index:4;background:#0d1725ef;border:1px solid #60728a;padding:14px;border-radius:16px;color:white;font:15px system-ui;display:flex;flex-wrap:wrap;gap:10px;align-items:center';
  let face,cloth,relay,clock=0,running=true,speed=1,orbit=0,closed=false;
  function dispose(){
    if(closed)return;
    closed=true;bar.remove();stage.removeFromParent();relay?.liberer();face?.detruire();cloth?.detruire();
    for(const a of cast){a.racine.removeFromParent();release(a.modele);}
    for(const [o,visible] of originals)o.visible=visible;
  }
  const originals=hidden.filter(Boolean).map(o=>[o,o.visible]);
  try{
    for(const {body,wannabe} of take.actors){
      const model=ctx.modeles.find(m=>m.article===body);
      if(!model)throw Error('Missing body · '+body);
      const a=await load(model,true);
      if(!a)throw Error('Actor changed');
      a.wannabe=wannabe;cast.push(a);
    }
    const actor=cast[0];
    face=creerVisage(THREE,actor);
    if(take.cape)cloth=creerTissu(THREE,actor);
    if(cast.length===2)relay=temoin(THREE);
    const reader=player(take,cast,{
      face:values=>face.restore?.(values),baton:relay?.objet,cape:v=>cloth.restore(v)
    });
    for(const [o] of originals)o.visible=false;
    scene.add(stage);
    for(const a of cast)stage.add(a.racine);
    if(relay)stage.add(relay.objet);
    const add=(tag,text='')=>{const el=document.createElement(tag);el.textContent=text;bar.append(el);return el;};
    const title=add('strong',take.name+'  ·  '+cast.map(a=>a.wannabe||a.article).join(' + '));
    title.style.cssText='width:100%;overflow-wrap:anywhere';
    function button(name,fn){
      const b=add('button',name);b.onclick=fn;
      b.style.cssText='background:#29435b;border:1px solid #5d8199;border-radius:9px;color:white;padding:11px;cursor:pointer;min-width:48px';
      return b;
    }
    const slider=add('input');slider.type='range';slider.min=0;slider.max=take.frames-1;slider.step='1';
    slider.style.cssText='width:100%;accent-color:#60e3c2';slider.setAttribute('aria-label',say('Timeline','Position'));
    slider.oninput=()=>{clock=reader.timeAt(+slider.value);running=false;};
    const pause=button('Ⅱ',()=>{running=!running;if(clock>=reader.duration)clock=0;});
    button('↺',()=>{clock=0;running=true;});
    const pace=button('1×',()=>{speed=speed===1 ? .5 : speed===.5 ? .25 : 1;pace.textContent=speed+'×';});
    button('↻ 90°',()=>orbit+=Math.PI/2);
    const label=add('span');label.style.flex='1';
    button(say('Close','Fermer'),done);
    host.append(bar);
    const centre=new THREE.Vector3(), pos=new THREE.Vector3();
    const height=Math.max(...cast.map(a=>a.hauteur));
    reader.seek(0);
    const facing=actor.racine.rotation.y+(cast.length===2?Math.PI*.43:0);
    function tick(dt,cam){
      if(running)clock=Math.min(clock+dt*speed,reader.duration);
      if(clock>=reader.duration)running=false;
      const info=reader.seek(clock);
      bar.dataset.frame=info.frame;bar.dataset.owner=info.owner;bar.dataset.contact=info.contact;
      slider.value=info.frame;pause.textContent=running?'Ⅱ':'▶';
      const holder=cast[info.owner-1];
      label.textContent=clock.toFixed(2)+' / '+reader.duration.toFixed(2)+' s'+(holder?' · '+say('Baton','Témoin')+' → '+(holder.wannabe||holder.article):'');
      centre.copy(actor.racine.position);
      if(cast[1])centre.lerp(cast[1].racine.position,.5);
      centre.y+=stage.position.y+height*.38;
      const dist=height*1.65*Math.max(1,.82/cam.aspect);
      pos.set(Math.sin(facing+orbit)*dist,height*.19,Math.cos(facing+orbit)*dist);
      cam.position.copy(centre).add(pos);cam.lookAt(centre);
    }
    return {tick,dispose};
  }catch(e){dispose();throw e;}
}
