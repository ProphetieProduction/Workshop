'use strict';
// One immutable, self-contained motion stream per take. Body meshes stay in the catalogue.
const path=require('node:path'), fs=require('node:fs'), crypto=require('node:crypto'), zlib=require('node:zlib');
const codec=require('./jeu/performance.mjs');
const core='../../../Workshop/Core/';
const ENGINE=require(core+'chemins').ENGINE;
const idPattern=/^[a-f0-9-]{36}$/;
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
function demand(ok,msg,status=400){if(!ok)throw Object.assign(Error(msg),{statut:status});}
function route(){
  const cmd='node Tools/Characters/PerfectMotion/module.js ';
  return {
    tool:'Perfect Motion',workshop:'/m/perfectmotion/',inventory:cmd+'list',
    inspect:cmd+'actor <Wannabe>',motions:cmd+'clips <body>',
    record:cmd+'record <recipe.json>',example:{name:'Salute',wannabe:'Nelly',actions:['greet_01','bow'],style:'neutral'},
    layers:{expression:['neutral','smile','angry'],style:['neutral','angry','old','drunk'],cape:true,upper:'greet_01'},
    duet:{name:'Relay',body:'Femme-base',partner:{body:'Homme-base'},interaction:'pass',cape:true,expression:'smile'},
    interactions:'pass or handshake on idle. Optional interruptAt in seconds (0.2 to 2.6).',
    options:'Use a named Wannabe or a body from list. An unbound Wannabe needs a confirmed preview body. Supply 1–5 actions (name or {name,speed,seconds}) or a prompt. Use the Workshop for live interactions.',
    task:{livrable:'motion',addToRecipe:{task:'T-000123'},record:cmd+'record <recipe.json> <output.motion.json>',
      finish:'Commit the generated .motion.json in the project and cite the task id. Workshop checks the receipt before review.'},
    verify:cmd+'verify <id>',replay:'/m/perfectmotion/?take=<id>',track:'Return the take id, SHA256, recipe and replay link for review. A take is not creative approval.'
  };
}
function library({root,clips,WB,composer}){
  const dir=()=>process.env.PERFECTMOTION_TAKES||path.join(root(),'Performances');
  const models=()=>require(core+'visionneuse/visionneuse').modeles().filter(m=>m.ue5);
  function bodies(){
    const usable=new Set(clips().clips.filter(c=>c.corps&&c.statut!=='elimine').map(c=>c.corps));
    return models().map(m=>m.article).filter(id=>usable.has(id));
  }
  function actor(nom){
    const w=WB.lireWannabe(nom);
    demand(nom===w.nom,'Invalid Wannabe');
    const body=w.corps_jouable;
    return {wannabe:nom,body,source:w.source_corps,available:bodies().includes(body)};
  }
  function rig(body){
    const m=models().find(x=>x.article===body);
    demand(m,'Missing body · '+body,409);
    const buf=fs.readFileSync(path.resolve(ENGINE,m.chemin));
    const gltf=JSON.parse(buf.subarray(20,20+buf.readUInt32LE(12)));
    return {buf,hash:sha(buf),bones:gltf.skins[0].joints.map(i=>gltf.nodes[i].name)};
  }
  function validate(data,initial){
    const decoded=codec.decode(data);
    for(const a of data.actors){
      const r=rig(a.body);
      demand(JSON.stringify(r.bones)===JSON.stringify(a.bones),'Skeleton mismatch · '+a.body,409);
      if(initial){
        if(a.wannabe!=null){
          const w=actor(a.wannabe);
          demand(w.available&&w.body===a.body,'Confirm this preview body in Perfect Motion first',409);
        }
        a.hash=r.hash;
      }else demand(a.hash===r.hash,'Body revision changed · '+a.body,409);
    }
    return decoded;
  }
  function save(t){
    const {duration}=validate(t,true);
    const id=crypto.randomUUID(),payload=zlib.deflateSync(Buffer.from(t.data,'base64'),{level:3});
    const meta={id,format:t.format,name:t.name.trim(),actors:t.actors.map(({body,wannabe,bones,hash})=>({body,wannabe,bones,hash})),
      frames:t.frames,duration,cape:t.cape,recipe:t.recipe||null,created:new Date().toISOString()};
    const json=Buffer.from(JSON.stringify(meta));
    demand(json.length<32768,'Description too large');
    const length=Buffer.alloc(4);length.writeUInt32LE(json.length);
    const digest=sha(Buffer.concat([json,payload]));
    fs.mkdirSync(dir(),{recursive:true});
    const dest=path.join(dir(),id+'.pmt'),tmp=dest+'.tmp';
    try{
      fs.writeFileSync(tmp,Buffer.concat([length,Buffer.from(digest,'hex'),json,payload]),{flag:'wx'});
      fs.renameSync(tmp,dest);
    }catch(e){fs.rmSync(tmp,{force:true});throw e;}
    return summary(read(id));
  }
  function read(id,onlyHeader=false){
    demand(typeof id==='string'&&idPattern.test(id),'Invalid take id');
    const file=path.join(dir(),id+'.pmt');
    demand(fs.existsSync(file),'Missing take',404);
    const fd=fs.openSync(file,'r');
    try{
      const head=Buffer.alloc(36);
      demand(fs.readSync(fd,head)===36&&head.readUInt32LE()<32768,'Invalid header');
      const json=Buffer.alloc(head.readUInt32LE()),hash=head.subarray(4).toString('hex');
      demand(fs.readSync(fd,json)===json.length,'Incomplete header');
      const t={...JSON.parse(json),sha256:hash};
      demand(id===t.id,'Mismatched take');
      if(onlyHeader)return t;
      const payload=fs.readFileSync(fd);
      demand(sha(Buffer.concat([json,payload]))===hash,'Damaged take',409);
      t.data=zlib.inflateSync(payload,{maxOutputLength:24*1024*1024}).toString('base64');
      validate(t,false);
      return t;
    }finally{fs.closeSync(fd);}
  }
  function summary({id,name,actors,frames,duration,created,sha256,recipe,cape}){
    return {id,name,actors:actors.map(({body,wannabe})=>({body,wannabe})),frames,duration,created,sha256,cape,recipe,replay:route().replay.replace('<id>',id)};
  }
  function list(){
    const out=[];
    for(const f of fs.existsSync(dir())?fs.readdirSync(dir()):[]){
      if(!f.endsWith('.pmt'))continue;
      try{out.push(summary(read(f.slice(0,-4),true)));}catch(e){console.warn(f,e.message);}
    }
    return out.sort((a,b)=>b.created.localeCompare(a.created));
  }
  function sources(body){
    const map=new Map();
    for(const c of clips().clips){
      if(c.corps===body&&c.statut!=='elimine'&&(!map.has(c.nom)||c.article==='Retouches'))map.set(c.nom,c);
    }
    demand(map.size,'No playable clips · '+body);return map;
  }
  async function preview(input){
    const w=input.wannabe?actor(input.wannabe):null;
    if(w)demand(w.available&&(!input.body||input.body===w.body),'Select the Wannabe preview body first');
    const body=w?w.body:input.body;
    const map=sources(body);
    const source=c=>{
      demand(c,'Missing motion');
      const p=path.resolve(ENGINE,c.chemin);
      return {glb:p.endsWith('.glb'),buf:fs.readFileSync(p)};
    };
    demand(['neutral','smile','angry'].includes(input.expression??'neutral')&&(input.cape==null||typeof input.cape==='boolean'),'Invalid layers');
    let other,partner;
    if(input.partner){
      demand(['pass','handshake'].includes(input.interaction)&&!input.upper&&!input.prompt&&
        (!input.actions||input.actions.length===1&&(input.actions[0]?.name||input.actions[0])==='idle'),'Duo requires idle and a supported interaction');
      const b=input.partner.wannabe?actor(input.partner.wannabe):null;
      if(b)demand(b.available&&(!input.partner.body||b.body===input.partner.body),'Confirm the partner body');
      partner={body:b?b.body:input.partner.body,wannabe:b?.wannabe||null};
      if(input.interruptAt!=null)demand(Number.isFinite(input.interruptAt)&&input.interruptAt>=.2&&input.interruptAt<=2.6,'Invalid interruption time');
      other={buf:rig(partner.body).buf,idle:source(sources(partner.body).get('idle'))};
      input={...input,actions:['idle']};
    }else demand(!input.interaction&&input.interruptAt==null,'Partner required');
    demand(!!input.actions!==!!input.prompt,'Provide actions or prompt');
    const plan=input.prompt?await composer({corps:body,prompt:input.prompt}):
      input.actions.map(a=>typeof a==='string'?{nom:a,vitesse:1,duree:5}:{nom:a.name,vitesse:a.speed??1,duree:a.seconds??5});
    demand(plan.length>=1&&plan.length<=5&&plan.every(a=>map.has(a.nom)&&
      Number.isFinite(a.vitesse)&&a.vitesse>=.65&&a.vitesse<=1.5&&Number.isFinite(a.duree)&&a.duree>=.8&&a.duree<=8),'Invalid motion plan');
    if(input.task!=null)demand(/^T-\d+$/.test(input.task),'Invalid task id');
    const recipe={name:input.name,...(input.task?{task:input.task}:{}),body,wannabe:w?.wannabe||null,style:input.style||'neutral',
      expression:input.expression||'neutral',cape:input.cape||false,upper:input.upper||null,
      ...(partner?{partner,interaction:input.interaction,interruptAt:input.interruptAt??null}:{}),
      actions:plan.map(a=>({name:a.nom,speed:a.vitesse,seconds:a.duree}))};
    const {render}=await import('./render.mjs');
    const files=plan.map(a=>source(map.get(a.nom)));
    if(recipe.upper)files.push(source(map.get(recipe.upper)));
    return render(rig(body).buf,recipe,plan,files,other);
  }
  async function record(input){
    const frames=await preview(input);
    const saved=save(frames);
    return verify(saved.id);
  }
  async function verify(id){
    const t=read(id);
    const {replay}=await import('./render.mjs');
    const proof=await replay(t,t.actors.map(a=>rig(a.body).buf));
    return {...summary(t),...proof};
  }
  async function cli([op,arg,receipt]){
    switch(op){
      case undefined:return route();
      case 'list':return {bodies:bodies(),wannabes:WB.listerWannabes().personnages.map(w=>({wannabe:w.nom,body:w.corps_jouable})),takes:list()};
      case 'actor':return actor(arg);
      case 'clips':return [...sources(arg).keys()];
      case 'record':{
        const input=JSON.parse(fs.readFileSync(arg,'utf8').replace(/^\uFEFF/,''));
        if(input.task||receipt)demand(input.task&&receipt?.endsWith('.motion.json')&&!fs.existsSync(receipt),'Provide a task id and a new .motion.json receipt path');
        const result=await record(input);
        if(receipt){
          const {id,sha256,recipe}=result;
          fs.writeFileSync(receipt,JSON.stringify({task:input.task,id,sha256,recipe},null,2)+'\n',{flag:'wx'});
        }
        return result;
      }
      case 'verify':return verify(arg);
      default:throw Error('Unknown Perfect Motion command');
    }
  }
  return {bodies,actor,save,read,list,preview,record,verify,cli,route};
}

// Only explicit take deliveries carry this gate. Editing the engine, fixing a
// source clip or using a motion in a game is not a request to record a take.
function requiresDelivery(task){
  if(task.livrable!=null)return task.livrable==='motion';
  // Old labelled orders and clear requests. Explicit metadata works in any language.
  const brief=[task.titre,task.details].filter(Boolean).join('\n');
  if(/^(?:crée(?:r|z)?|produi(?:s|re|sez)|enregistre[rz]?|livre[rz]?|create|record|deliver|make)\s+(?:une?|la|l['’]|an?|the)\s*(?:animation (?:de |du |pour |of |for )|motion take\b|prise (?:animée|de mouvement)\b)/im.test(brief.trim()))return true;
  return /^\s*(?:\[Perfect Motion\]|Perfect Motion\s*[·:–—-])\s*(?:take|prise|record|enregistrer)\b/i.test(task.titre||'');
}
function deliveryProof(task,depot,commits,lib){
  demand(/^T-\d+$/.test(task.id),'Invalid task');
  const git=(...args)=>require('node:child_process').execFileSync('git',['-C',depot,...args],
    {encoding:'utf8',windowsHide:true,timeout:12000,stdio:['ignore','pipe','pipe']});
  const matches=[];
  for(const {sha:commit} of commits){
    const files=git('diff-tree','--root','--no-commit-id','--name-only','-r','-z',commit).split('\0');
    for(const file of files){
      if(!file.endsWith('.motion.json')||matches.some(x=>x.file===file))continue;
      if(!git('branch','--contains',commit,'--format=%(HEAD)').includes('*'))continue;
      const contents=git('show',commit+':'+file);
      if(git('show','HEAD:'+file)!==contents)continue;
      const r=JSON.parse(contents);
      if(r.task!==task.id)continue;
      const data=(lib||require('./module').library).read(r.id);
      demand(data.sha256===r.sha256&&data.recipe?.task===task.id &&
        require('node:util').isDeepStrictEqual(r.recipe,data.recipe),'Wrong motion receipt');
      matches.push({file,commit,id:r.id,sha256:r.sha256});
    }
  }
  demand(matches.length,'Record with task '+task.id+' and commit the resulting .motion.json receipt');
  return matches;
}
module.exports={library,route,requiresDelivery,deliveryProof};
