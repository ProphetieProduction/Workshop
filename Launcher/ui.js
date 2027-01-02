'use strict';
const $ = id=>document.getElementById(id);
const groups = {
  'All tools':['M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z','#147568'],
  'World building':['M2 19 9 5l5 9 3-5 5 10z M7 9l3 2 2-1','#157966'],
  'Characters':['M8 7a4 4 0 1 0 8 0 4 4 0 1 0-8 0 M4 21a8 7 0 0 1 16 0','#7255bb'],
  'Gameplay':['M4 6h16l2 12h-4l-3-3H9l-3 3H2z M6 11h4m-2-2v4m7-3h.1m2 2h.1','#b75626'],
  'Audio':['M4 10v4m4-8v12m4-16v20m4-15v10m4-7v4','#ad4474'],
  'Production':['M3 6h7l2 3h9v11H3z','#3569ae']
};
// Editorial hints only. Discovery and launch permissions come from the server.
const hints = {
  'project-manager':[5,'Project Manager','Plan a project, brief one step and review its evidence.','M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14 M5 9h4 M5 12h4 M15 10l1 1 3-3'],
  armory:[3,'Armory','Design equipment and test weapon concepts.','M4 20l5-5m-4-3 7 7M8 12 17 3h4v4l-9 9'],
  'art-director':[1,'Art Director','Explore visual direction, colors and references.','M12 3a9 9 0 1 0 0 18c4 0-1-6 4-6h2c6 0 4-12-6-12 M7 12h.1M10 8h.1m5 0h.1m3 3h.1'],
  auditions:[4,'Auditions','Listen to two takes of the same line and record a preference.','M3 15v-4a9 9 0 0 1 18 0v4 M3 12h4v8H3z M17 12h4v8h-4z'],
  barbershop:[2,'BarberShop','Build and compare hairstyles for a character.','M9 7a3 3 0 1 1-6 0 3 3 0 1 1 6 0 M9 17a3 3 0 1 1-6 0 3 3 0 1 1 6 0 M8 9l13 11M8 15 21 4'],
  casting:[2,'Casting','Match performers to a role and explain your recommendation.','M3 4h18v16H3z M6 16q3-6 6 0 M7 9a2 2 0 1 0 4 0 2 2 0 1 0-4 0 M15 9h3m-3 4h3'],
  'crazy-threads':[2,'Crazy Threads','Create and fit clothes, hair, wigs and accessories.','M9 4q3 5 6 0l7 4-3 5-2-1v9H7v-9l-2 1-3-5z'],
  effects:[3,'Effects','Prototype visual effects for gameplay.','M10 4l2 7 7 2-7 2-2 7-2-7-6-2 6-2z M19 2v6m-3-3h6'],
  fabrication:[1,'Fabrication','Build props and inspect mechanical parts.','M12 2 3 7v10l9 5 9-5V7z M3 7l9 5 9-5m-9 5v10 M8 5l9 5'],
  garage:[1,'Garage','Configure vehicles and inspect their fit.','M3 12l3-7h12l3 7v6H3z M3 12h18M5 18v2m14-2v2M6 15h2m8 0h2'],
  jukebox:[4,'Jukebox','Organize music and work with audio cues.','M9 17V5l11-2v12M9 17a3 3 0 1 1-6 0 3 3 0 1 1 6 0m11-2a3 3 0 1 1-6 0 3 3 0 1 1 6 0M9 9l11-2'],
  'level-design':[1,'Level Design','Plan spaces and preview playable layouts.','M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3z M9 3v15m6-12v15'],
  library:[5,'Library','Shortlist references for a project and keep private notes.','M4 3v18M8 3v18M12 6v15m3-17 6 16'],
  'living-catalogue':[5,'Living Catalogue','Compare outfit fit across poses and record clipping.','M2 7l10-5 10 5-10 5z M2 12l10 5 10-5M2 17l10 5 10-5'],
  logic:[3,'Logic','Test who knows a secret and how a choice changes a quest.','M3 3h6v6H3z M15 15h6v6h-6z M6 9v9h9M9 6h9v5'],
  'perfect-motion':[2,'Perfect Motion','Practise combat in the Dojo, test movement and repair animations.','M14 4a2 2 0 1 0 4 0 2 2 0 1 0-4 0 M4 10l6-3 4 2 3 4h4M14 9l-4 5 5 2v5M10 14l-3 5H3'],
  soulforge:[2,'SoulForge','Build a character and define their identity for the cast.'],
  'story-room':[5,'Story Room','Rehearse a scene beat by beat from a chosen viewpoint.','M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14'],
  'tri-catalogue':[5,'TriCatalogue','Classify studio assets and review revisions for production.','M3 5h18M3 12h11M3 19h6m10-10v11m-3-3 3 3 3-3'],
  voiceforge:[4,'Voice Forge','Direct voices, dialogue and retakes for a scene.','M9 6a3 3 0 1 1 6 0v6a3 3 0 1 1-6 0z M5 11a7 7 0 0 0 14 0M12 18v4M9 22h6'],
  workshop:[5,'Workshop','Coordinate projects, tasks and reviews.','M3 5h18v14H3z M9 5v14m6-14v14']
};
const names=Object.keys(groups);
const locations={
  main:'Main installation',
  'checkout-main-roster':'Local notes · Main roster',
  service:'Workshop service'
};
let tools=[],selected=0;
// Same rule as the Workshop home: a page opened from this computer uses a loopback name.
const HOTE=location.hostname;
const SUR_PC=HOTE==='127.0.0.1'||HOTE==='localhost'||HOTE==='[::1]';
if(!SUR_PC)document.documentElement.classList.add('hors-pc');
function icon(d) {
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 24 24');
  svg.setAttribute('aria-hidden','true');
  const p=document.createElementNS(svg.namespaceURI,'path');
  p.setAttribute('d',d);svg.append(p);return svg;
}
function el(tag,text,cls) {
  const node=document.createElement(tag);
  if (text) node.textContent=text;
  if (cls) node.className=cls;
  return node;
}
function render() {
  const query=$('search').value.toLowerCase().trim(), status=$('filter').value;
  $('nav').replaceChildren();
  names.forEach((name,i)=>{
    if(i===1) $('nav').append(el('small','Categories'));
    const btn=el('button');
    btn.append(icon(groups[name][0]),name,el('span',String(tools.filter(t=>!i||t.group===i).length)));
    btn.setAttribute('aria-pressed',i===selected);
    btn.onclick=()=>{selected=i;render();};
    $('nav').append(btn);
  });
  const matches=tools.filter(t=>(!selected||selected===t.group) &&
    (status==='all'||(status==='missing')===!!t.reason) &&
    [t.title,t.id,t.desc,t.name,names[t.group],locations[t.location]||''].join(' ').toLowerCase().includes(query));
  $('group').textContent=names[selected];
  $('count').textContent=matches.length+' of '+tools.length;
  $('grid').replaceChildren();
  for (const t of matches) {
    const btn=el('button',null,'card'+(t.reason?' missing':''));
    const [glyph,color]=groups[names[t.group]];
    const tile=el('span',null,'tile');
    tile.style.setProperty('--color',color);
    tile.append(icon(t.glyph||glyph));
    const top=el('span',null,'top');
    top.append(tile,icon(t.reason?'M5 12a7 7 0 1 0 14 0 7 7 0 1 0-14 0M12 11v4m0-7h.1':'M6 18 18 6M6 6h12v12'));
    btn.append(top,el('strong',t.title),el('span',t.desc,'desc'));
    const foot=el('span',null,'foot');
    foot.append(el('i'),t.reason?'Unavailable':t.pcOnly?'PC only':t.browserOnly?'Open in browser':t.local?'Open locally':'Open',el('span',t.state));
    btn.append(foot);
    if(t.pcOnly)btn.classList.add('pc-only');
    if(!t.reason&&locations[t.location]) btn.append(el('span',locations[t.location],'location'));
    btn.dataset.grokAction=t.title;
    btn.onclick=()=>launch(t,btn);
    if(t.desk&&!t.browserOnly){
      const group=el('div',null,'desk-choice');
      const link=el('a','Open browser workspace');
      link.href=t.desk;
      link.setAttribute('aria-label',t.title+' · Open browser workspace');
      group.append(btn,link);$('grid').append(group);
    }else $('grid').append(btn);
  }
  $('reset').hidden=!!matches.length;
  if(!matches.length) $('grid').append(el('p','No tools match these filters.'));
}
function details(t,reason) {
  const dialog=document.querySelector('dialog');
  dialog.querySelector('h2').textContent=t.title;
  dialog.querySelector('p').textContent=reason;
  dialog.querySelector('code').textContent=t.source;
  dialog.showModal();
}
async function launch(t,btn) {
  if(t.browserOnly)return location.assign(t.desk);
  if(t.pcOnly) return details(t,'This tool runs on the studio PC. Open it from the Launcher on that computer.');
  if(t.reason) return details(t,t.reason);
  btn.disabled=true;
  $('message').textContent=t.location==='standalone'?'Opening TriCatalogue…':'';
  try {
    const r=await fetch('/open/'+t.id,{method:'POST',headers:{'X-Launcher':'open'}});
    if(!r.ok) throw Error(await r.text());
    const result=await r.json();
    if(result.url) location.assign(result.url);
    else $('message').textContent=t.title+' opened locally.';
  } catch(err) { details(t,/studio PC/.test(err.message)?'This tool runs on the studio PC. Open it from the Launcher on that computer.':err.message); }
  finally {btn.disabled=false;}
}
async function showCapabilities(){
  if(!$('capabilities').open) return;
  const panel=$('services');
  panel.textContent='Checking capabilities…';
  try {
    const r=await fetch('/api/capabilities');
    if(!r.ok) throw Error();
    const {operations,providers,workshop}=await r.json();
    const ready=operations.filter(o=>o.available);
    panel.replaceChildren(el('p',ready.length+' of '+operations.length+' local operations installed.'),el('p',workshop.reason));
    for(const p of providers){
      panel.append(el('p',p.id+' · '+(p.enabled?'Enabled':'Disabled')+' · '+p.reason));
    }
    for(const o of operations.filter(o=>!o.available)) panel.append(el('p',o.id+' · '+o.reason));
  } catch {panel.textContent='Could not check capabilities.';}
}
$('capabilities').ontoggle=showCapabilities;
async function studioKits(action=''){
  const panel=$('kits'),status=$('kitStatus'),list=$('kitList');
  if(!panel.open||panel.getAttribute('aria-busy')==='true')return;
  panel.setAttribute('aria-busy','true');
  for(const btn of panel.querySelectorAll('button'))btn.disabled=true;
  try{
    status.textContent='';
    if(action){
      status.textContent='Choose a folder. Files will be verified before installation…';
      const reply=await fetch('/api/kits/'+action,{method:'POST',headers:{'X-Launcher':'kits'}});
      if(!reply.ok)throw Error(await reply.text());
      const data=await reply.json();
      status.textContent=data.cancelled?'Cancelled.':data.imported?'Kits imported.':
        'Verified '+data.count+' files in '+data.folder+'. '+data.note;
    }
    const response=await fetch('/api/kits');
    if(!response.ok)throw Error(await response.text());
    const items=await response.json();
    list.replaceChildren();
    for(const item of items){
      const row=el('article'),info=el('div'),download=el('a','Download'),install=el('button','Install…');
      info.append(el('strong',item.name),el('p',item.summary+'. '+item.note),
        el('small','Revision '+item.id.slice(0,12)+' · '+(item.size/1048576).toFixed(1)+' MB'));
      download.href='/api/kits/'+item.id+'/download';
      download.download=item.file;
      install.onclick=()=>studioKits(item.id+'/install');
      row.append(info,download,install);
      list.append(row);
    }
    if(!items.length)list.append(el('p','Select the folder containing Handoff.json to add studio kits.'));
  }catch(e){status.textContent=e.message;}
  finally{
    panel.setAttribute('aria-busy','false');
    for(const btn of panel.querySelectorAll('button'))btn.disabled=false;
  }
}
$('kits').ontoggle=()=>studioKits();
$('importKit').onclick=()=>studioKits('import');
async function libraries(method='GET',suffix=''){
  const panel=$('libraries'),status=$('libraryStatus'),list=$('libraryList');
  if(!panel.open||panel.getAttribute('aria-busy')==='true')return;
  panel.setAttribute('aria-busy','true');
  for(const button of panel.querySelectorAll('button'))button.disabled=true;
  status.textContent=method==='POST'?'Choose a folder on this computer…':'';
  try{
    const response=await fetch('/api/libraries'+suffix,{method,headers:{'X-Launcher':'libraries'}});
    if(!response.ok)throw Error(await response.text());
    const items=await response.json();
    list.replaceChildren();
    for(const {id,name} of items){
      const row=el('div'),disconnect=el('button','Disconnect');
      disconnect.setAttribute('aria-label','Disconnect '+name);
      disconnect.onclick=()=>libraries('DELETE','/'+id);
      row.append(el('span',name),disconnect);
      list.append(row);
    }
    status.textContent=items.length?'':'No folders connected.';
  }catch(e){status.textContent=e.message;}
  finally{
    panel.setAttribute('aria-busy','false');
    for(const button of panel.querySelectorAll('button'))button.disabled=false;
  }
}
$('libraries').ontoggle=()=>libraries();
$('connectLibrary').onclick=()=>libraries('POST','/choose');
async function refresh(){
  $('refresh').disabled=true;
  $('message').textContent='Checking local tools…';
  try {
    const r=await fetch('/inventory');
    if(!r.ok) throw Error(await r.text());
    tools=(await r.json()).filter(t=>SUR_PC||!t.pcOnly).map(t=>{
      const [group=5,baseTitle=t.name,desc=t.source,glyph]=hints[t.id]||[];
      const title=(t.id==='workshop'&&t.version)?baseTitle+' '+t.version:baseTitle;
      return {...t,group,title,desc,glyph};
    });
    $('message').textContent='';
    render();
  } catch(err){$('message').textContent='Could not refresh tools. '+err.message;}
  finally {$('refresh').disabled=false;showCapabilities();libraries();}
}
window.GrokExperience?.configure({
  context:'Open a tool',
  actions:()=>[...document.querySelectorAll('#grid .card')].map(card=>({
    label:card.dataset.grokAction,run:()=>card.click()
  })).concat(tools.filter(t=>t.desk).map(t=>({
    label:t.title+' · Browser workspace',run:()=>location.assign(t.desk)
  })))
});
$('refresh').onclick=refresh;
$('search').oninput=render;
$('filter').onchange=render;
$('reset').onclick=()=>{selected=0;$('search').value='';$('filter').value='all';render();};
document.onkeydown=e=>{
  if(!$('toolPage').hidden && e.key==='/' && !document.querySelector('dialog[open]') && document.activeElement!==$('search')){
    e.preventDefault();$('search').focus();
  }
};
for(let i=0;i<34;i++){
  let d='M';
  for(let x=0;x<=270;x+=3){
    const y=110+i*2.5-65*Math.exp(-(((x-90-i*3)/52)**2))-22*Math.sin(x/42+i*.08);
    d+=x+' '+y.toFixed(1)+' ';
  }
  const line=icon(d).firstChild;
  $('terrain').append(line);
}
if(!SUR_PC){$('toolPage').querySelector('header').after($('nav'));}
refresh();

// Mise a jour : la fenetre ouverte se recharge seule quand les pages du lanceur changent ou quand le lanceur a redemarre,
// sauf si une saisie, un panneau ouvert ou une fenetre de details est en cours.
(function () {
  let code = null, depart = null, attente = false;
  const occupe = () => {
    const a = document.activeElement;
    if (a && /INPUT|TEXTAREA|SELECT/.test(a.tagName)) return true;
    if (document.querySelector('dialog[open]')) return true;
    return [...document.querySelectorAll('details')].some(d => d.open);
  };
  async function verifier() {
    try {
      const r = await fetch('/api/version', { cache: 'no-store' });
      if (!r.ok) return;
      const d = await r.json();
      if (code === null) { code = d.code; return; }
      if (d.code !== code) attente = true;
    } catch { attente = true; return; } // redemarrage en cours
    if (attente && !occupe()) location.reload();
  }
  setInterval(verifier, 5000);
  verifier();
})();
