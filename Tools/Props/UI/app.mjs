if(window.parent!==window)document.body.classList.add('embedded');
const $=id=>document.getElementById(id);
const all=q=>[...document.querySelectorAll(q)];
const fr=()=>window.Langue?.code==='fr';
const say=(en,french)=>fr()?french:en;
const words={
 library:['Models','Modèles'],reset:['Reset view','Recentrer'],prev:['Previous','Précédent'],next:['Next','Suivant'],
 spin:['Turntable','Rotation'],wire:['Wireframe','Maillage'],move:['Test parts','Actionner'],
 settings:['Print settings','Réglages'],universe:['Art direction','Direction artistique'],finish:['Enamel preview','Aperçu de l’émail'],
 scale:['Scale','Échelle'],texture:['Texture (px)','Texture (px)'],name:['Catalogue name','Nom au catalogue'],
 proof:['Print inspection','Contrôle du tirage'],edit:['Make a variant','Créer une variante'],minus:['Smaller','Réduire'],plus:['Larger','Agrandir'],
 close:['Close','Fermer'],search:['Find a model or category','Modèle ou catégorie'],
 draft:['Preview','Aperçu'],queued:['Queued','En attente'],building:['Printing','Impression'],ready:['Printed','Imprimé'],
 published:['Delivered','Livré'],failed:['Print failed','Essai échoué'],sending:['Sending','Envoi'],
 enamel:['Enamel','Émail'],graphite:['Graphite','Graphite'],steel:['Steel','Acier'],ivory:['Ivory','Ivoire'],rubber:['Rubber','Caoutchouc'],signal:['Signal','Signal'],
};
const t=k=>words[k]?say(...words[k]):k;
const icons={
 grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
 left:'m15 5-7 7 7 7',right:'m9 5 7 7-7 7',minus:'M5 12h14',plus:'M5 12h14M12 5v14',close:'m5 5 14 14M5 19 19 5',
 home:'M3 9V4h5m8 0h5v5m0 6v5h-5m-8 0H3v-5M8 12a4 4 0 1 1 8 0 4 4 0 1 1-8 0',
 box:'m12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5m-9 5v10',
 rotate:'M8 6C-3 8-1 18 12 18s15-10 4-12m-7 8 4 4-4 4M12 3v8',
 play:'M6 3v18l14-9z',edit:'m3 21 5-1 13-13-4-4L4 16zM14 6l4 4',
};
for(const el of all('[data-icon]'))el.insertAdjacentHTML('afterbegin','<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+icons[el.dataset.icon]+'"/></svg>');
const storage='fabrication.lastTrial';
const remember=id=>{try{if(id)localStorage.setItem(storage,id);else localStorage.removeItem(storage);}catch{}};
let room,recipes=[],universes=[],recipe,job,parts,scale=1,tint=null,resolution=1024,version=0,sending=false,timer;
const pressed=(el,val)=>el.setAttribute('aria-pressed',String(val));
const issue=(msg='')=>{$('issue').textContent=msg;$('issue').hidden=!msg;};
const notice=(msg='')=>{$('notice').textContent=msg;$('notice').hidden=!msg;};
const format=n=>Number(n.toFixed(2)).toLocaleString(fr()?'fr':'en');
const dims=arr=>arr.map(format).join(' × ')+' cm';
const joints=n=>n+' '+say('joint','pivot')+(n===1?'':'s');
async function api(url,data){
  const response=await fetch('api/'+url,data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{cache:'no-store'});
  const result=await response.json();
  if(!result.ok)throw Object.assign(new Error(result.error),{status:response.status});
  return result;
}
function palette(){
  const u=universes.find(x=>x.id===$('universe').value);
  $('palette').replaceChildren();
  $('tone').hidden=!u?.palette?.enamel||!!(parts?.pieces&&!parts.pieces.some(p=>p.finish==='enamel'));
  if($('tone').hidden)tint=null;
  $('universe').title=u?.intent||'';
  for(const [key,hex] of Object.entries(u?.palette||{})){
    const btn=document.createElement('button');
    btn.title=t(key);btn.setAttribute('aria-label',btn.title);
    btn.append(document.createElement('i'));btn.style.setProperty('--t',hex);
    pressed(btn,(tint||u.palette.enamel)===hex);
    btn.onclick=()=>{tint=key==='enamel'?null:hex;room?.finish(tint);palette();};
    $('palette').append(btn);
  }
  room?.finish(tint);
}
function measure(){
  scale=+$('scale').value/100;
  $('pct').textContent=$('scale').value+' %';
  $('measure').textContent=dims(recipe.dims.map(n=>n*scale));
  $('minus').disabled=scale<=.5||!recipe.scalable;
  $('plus').disabled=scale>=2||!recipe.scalable;
  $('scale').disabled=!recipe.scalable;
  room?.size(scale);
}
function quality(px){
  resolution=px;
  for(const el of all('.segments button'))pressed(el,+el.textContent===px);
}
function result(){
  $('resultName').textContent=job.name;
  const q=job.qa;
  $('qa').textContent=dims(q.dims)+'\n'+format(q.triangles)+' triangles · '+joints(q.joints);
  $('path').textContent=job.article?.model||'';
  $('shots').replaceChildren();
  for(const view of job.views){
    const labels=fr()?['Face','Profil','Dos','Dessus','Trois quarts','Maillage','Mouvement']:['Front','Side','Back','Top','Perspective','Wireframe','Motion'];
    const label=labels[parseInt(view)-1]||view;
    const button=document.createElement('button'),img=new Image(),caption=document.createElement('span');
    img.src='api/view/'+job.id+'/'+view;img.alt='';caption.textContent=label;
    button.append(img,caption);
    button.onclick=()=>{$('shot').textContent=label;$('viewShot').src=img.src;$('viewShot').alt=label;$('zoom').showModal();};
    $('shots').append(button);
  }
}
function state(){
  const status=job?.state||'draft';
  const running=['queued','building'].includes(status),done=['ready','published'].includes(status);
  const busy=running||sending;
  $('state').textContent=t(sending?'sending':status);
  $('bar').hidden=!busy;room?.printing(running);
  $('result').hidden=!done;$('settings').hidden=done;
  $('settings').inert=busy;
  $('stage').classList.toggle('printing',running);
  for(const id of ['prev','next','library','edit'])$(id).disabled=busy||!recipe;
  $('action').disabled=busy||!recipe||!universes.length;
  $('actionText').textContent=busy?t(sending?'sending':status)+'…':status==='published'?say('Open TriCatalogue','Ouvrir TriCatalogue'):
    done?say('Send to TriCatalogue','Envoyer à TriCatalogue'):say('Print a trial','Imprimer un essai');
  $('explain').textContent=running?say('You can return to this tab later.','Tu peux revenir dans cet onglet plus tard.'):
    status==='published'?say('Waiting for review.','En attente de tri.'):
    done?say('Temporary trial. Check the views before sending.','Essai temporaire. Vérifie les vues avant l’envoi.'):
    say('Nothing is added to the catalogue yet.','Le catalogue reste intact pendant l’essai.');
  if(done)result();
}
function translate(){
  for(const el of all('[data-l]'))el.textContent=t(el.dataset.l);
  for(const el of all('[data-label]')){
    el.title=t(el.dataset.label);el.setAttribute('aria-label',el.title);
  }
  $('find').placeholder=t('search');
  if(recipe){$('count').textContent=joints(recipe.joints);palette();measure();}
  state();
}
async function display(){
  const v=++version;
  room?.clear();$('move').disabled=true;
  for(const k of ['move','wire','spin']){pressed($(k),false);room?.toggle(k,false);}
  room?.reset();
  notice(say('Loading…','Chargement…'));
  try{
    const data=await api('recipe/'+recipe.id);
    if(v!==version)return;
    parts=data.parts;palette();
    if(!room)return notice(say('3D unavailable. Print to see the views.','3D indisponible. Imprime pour voir les vues.'));
    const printed=job?.qa;
    if(!printed&&!recipe.sample)return notice(say('Print to see this model.','Imprime pour voir ce modèle.'));
    const n=await room.show(printed?'api/model/'+job.id:'api/sample/'+recipe.id,parts,printed?scale:1);
    if(v!==version)return;
    $('move').disabled=!n;notice();
  }catch(e){if(v===version)notice(say('Preview unavailable','Aperçu indisponible')+' · '+e.message);}
}
function choose(r,restore=null){
  clearTimeout(timer);job=restore;recipe=r;parts=null;issue();
  if(!job)remember(null);
  $('category').textContent=r.category;$('model').textContent=r.name;
  $('count').textContent=joints(r.joints);
  $('name').value=job?.name||r.suggestedName||r.name;
  if(job)$('universe').value=job.universe;
  tint=job?.tint||null;palette();quality(job?.resolution||r.resolution);
  $('scale').value=100*(job?.scale||1);measure();state();display();
  if(job?.state==='failed')issue(job.error);
  if(['building','queued'].includes(job?.state))poll(job.id);
}
function update(data){
  const hadModel=!!job?.qa;
  job=data;remember(job.id);issue();state();
  if(!hadModel&&job.qa){display();$('result').parentElement.scrollTop=0;}
  if(job.state==='failed')issue(job.error);
  if(['building','queued'].includes(job.state))poll(job.id);
}
function poll(id){
  timer=setTimeout(async()=>{
    try{update((await api('job/'+id)).job);}
    catch(e){
      if(e.status===404){job=null;remember(null);state();issue(e.message);}
      else{issue(say('Reconnecting…','Reconnexion…'));poll(id);}
    }
  },1600);
}
async function action(){
  if(job?.state==='published'){
    if(window.parent.ouvrirOutil)window.parent.ouvrirOutil('catalogue');
    else window.top.location.href='/#outil/catalogue';
    return;
  }
  const publish=job?.state==='ready';
  if(!publish&&!$('name').reportValidity())return;
  sending=true;state();issue();
  try{
    const data=publish?await api('publish',{id:job.id}):await api('trial',{
      recipe:recipe.id,universe:$('universe').value,name:$('name').value.trim(),scale,tint,resolution
    });
    sending=false;update(data.job);
    if(publish)await inventory();
  }catch(e){sending=false;state();issue(e.message);}
}
function choices(){
  const search=$('find').value.trim().toLowerCase();
  $('choices').replaceChildren();
  for(const r of recipes.filter(r=>(r.name+' '+r.category+' '+r.id).toLowerCase().includes(search))){
    const el=document.createElement('button'),sub=document.createElement('small');
    el.textContent=r.name;sub.textContent=r.category;el.append(sub);pressed(el,r.id===recipe.id);
    el.onclick=()=>{$('drawer').close();choose(r);};
    $('choices').append(el);
  }
}
async function inventory(){
  const data=await api('recipes');
  recipes=data.recipes;universes=data.universes;
  $('num').textContent=recipes.length;
  if(!recipes.length||!universes.length)throw Error(say('Missing models or art direction.','Modèles ou direction artistique introuvables.'));
}
$('action').onclick=action;
$('edit').onclick=()=>{
  const draft=job;
  choose(recipes.find(r=>r.id===recipe.id));
  $('scale').value=draft.scale*100;measure();quality(draft.resolution);tint=draft.tint;palette();
};
$('library').onclick=()=>{$('find').value='';choices();$('drawer').showModal();};
$('find').oninput=choices;
for(const el of all('[data-close]'))el.onclick=()=>el.closest('dialog').close();
$('prev').onclick=()=>choose(recipes.at(recipes.findIndex(r=>r.id===recipe.id)-1));
$('next').onclick=()=>choose(recipes[(recipes.findIndex(r=>r.id===recipe.id)+1)%recipes.length]);
$('home').onclick=()=>room?.reset();
for(const k of ['move','wire','spin'])$(k).onclick=()=>{
  const on=$(k).getAttribute('aria-pressed')!=='true';pressed($(k),on);room?.toggle(k,on);
};
$('scale').oninput=measure;
$('minus').onclick=()=>{$('scale').stepDown();measure();};
$('plus').onclick=()=>{$('scale').stepUp();measure();};
$('universe').onchange=()=>{tint=null;palette();};
for(const el of all('.segments button'))el.onclick=()=>quality(+el.textContent);
translate();window.Langue?.surChangement(translate);
try{
  await inventory();
  for(const u of universes)$('universe').add(new Option(u.id,u.id));
  try{room=(await import('./printer.mjs')).printer($('view'));}catch(e){console.warn(e);}
  let last;
  try{
    const id=localStorage.getItem(storage);
    if(id)last=(await api('job/'+id)).job;
  }catch(e){if(e.status!==404)throw e;}
  const active=recipes.find(r=>r.id===last?.recipe);
  choose(active||recipes.find(r=>r.id==='toaster')||recipes[0],active?last:null);
}catch(e){issue(e.message);}
