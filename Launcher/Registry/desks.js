'use strict';
const product=require('../product');
// Browser workspaces for tools whose full desktop hosts depend on Windows
// or on private local files. The server never enumerates or uploads user media.
const desks={
  auditions:['Auditions','Compare two readings of the same line. Listen before revealing the performers.','#ffa684','Record a listening decision'],
  casting:['Casting','Choose a performer for a role. Keep the evidence behind your recommendation.','#f0c77b','Compare candidates'],
  library:['Library','Make a private shortlist of references for one production.','#a5bcff','Save selection'],
  livingcatalogue:['Living Catalogue','Compare the fit of one outfit across two poses or wearers.','#99dbbf','Record fitting notes'],
  storyroom:['Story Room','Arrange the beats of a scene and rehearse them in order.','#d7afff','Rehearse scene'],
};

function page(id){
  const [name,description,accent,action]=desks[id];
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${name} · ${product.name}</title>
<script defer src="/Launcher/Interface/experience.js" data-experience="${id}" data-title="${name}" data-accent="${accent}"></script>
<style>
*{box-sizing:border-box}body{margin:0;color:#f5f3ed;background:#101418;font:16px/1.45 system-ui;color-scheme:dark;--ink:${accent}}
main{max-width:850px;margin:auto;padding:clamp(20px,6vw,68px) 6vw 110px}
small{color:var(--ink);font-weight:650;letter-spacing:.12em}h1{font-size:clamp(32px,6vw,62px);margin:14px 0 0;line-height:1.05;letter-spacing:-.04em}
p{color:#c5cdd5;margin:12px 0 24px}section{display:grid;gap:14px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(230px,100%),1fr));gap:12px}
article{background:#1c2229;padding:16px;border-radius:12px;min-width:0}
label{display:block;color:var(--ink);margin-bottom:6px}
input,textarea,select,button,audio{display:block;width:100%;min-height:48px;border:1px solid #39434b;background:#151a20;color:white;padding:10px;border-radius:8px;font:inherit;margin:6px 0}
button{background:#28323b;cursor:pointer;touch-action:manipulation}
button:hover,:focus-visible{outline:2px solid var(--ink)}
#go{background:var(--ink);color:#101418;font-weight:700;margin-top:22px}img{max-width:100%;max-height:45vh;object-fit:contain}output,li{white-space:pre-wrap;overflow-wrap:anywhere}output{display:block;margin-top:16px;color:var(--ink)}input[type=checkbox]{display:inline;width:24px;min-height:auto;height:24px;vertical-align:middle;margin-right:12px}
</style></head><body><main><small>${product.name.toUpperCase()} / PRIVATE DRAFT</small><h1>${name}</h1>
<p>${description}</p><section></section><button id="go" data-grok-action="${action}">${action}</button>
<output aria-live="polite"></output><p>Notes stay in this browser. Selected media stays on this device and must be reselected after closing.</p></main>
<script src="/desk/${id}/work.js" defer></script></body></html>`;
}
function work(){
  const id=document.currentScript.src.split('/').at(-2),key='grok.desk.'+id;
  const section=document.querySelector('section'),go=document.querySelector('#go'),status=document.querySelector('output');
  let state={};
  try{state=JSON.parse(localStorage.getItem(key))||{};}catch{}
  function node(tag,text='',parent=section){
    const el=document.createElement(tag);el.textContent=text;parent.append(el);return el;
  }
  function save(message){
    try{localStorage.setItem(key,JSON.stringify(state));status.textContent=message;}
    catch{status.textContent='Storage unavailable. Keep this page open to retain your notes.';}
  }
  function field(name,parent=section,tag='input'){
    const el=node(tag,'',node('label',name,parent));
    el.value=state[name]||'';
    el.oninput=()=>{state[name]=el.value;save('Draft saved');};
    return el;
  }
  function grid(){const g=node('div');g.className='grid';return g;}
  function action(name,run,parent=section){
    const b=node('button',name,parent);b.dataset.grokAction=name;b.onclick=run;return b;
  }
  function pick(parent,name,kind,change){
    const input=node('input','',node('label',name,parent));input.type='file';input.accept=kind;
    input.onchange=()=>{if(input.files.length)change(input.files);};return input;
  }
  if(id==='storyroom'){
    field('Scene');
    const text=field('Beats · one per line',section,'textarea');text.rows=6;
    let current=0;
    text.addEventListener('input',()=>{current=0;});
    go.onclick=()=>{
      const beats=text.value.split('\n').map(x=>x.trim()).filter(Boolean);
      if(!beats.length){text.focus();return;}
      current%=beats.length;
      status.textContent=(current+1)+' / '+beats.length+'   '+beats[current++];
      go.textContent=current===beats.length?'Start again':'Next beat';
    };
  }else if(id==='casting'){
    field('Role');field('Required performance');
    const g=grid();
    const candidates=['A','B'].map(letter=>{
      const card=node('article','',g),name=field('Performer '+letter,card);
      field('Evidence '+letter,card,'textarea');return name;
    });
    const choice=node('select','',node('label','Recommendation'));
    for(const text of ['Pending','A','B'])node('option',text,choice);
    choice.value=state.choice||'Pending';
    field('Reason');
    go.onclick=()=>{
      if(candidates.some(x=>!x.value.trim())){status.textContent='Enter both performers.';return;}
      state.choice=choice.value;
      save('Recommendation · '+(candidates[choice.selectedIndex-1]?.value||'Pending'));
    };
  }else if(id==='library'){
    field('Selection name');
    const list=node('div');state.selected||=[];
    function draw(files=[]){
      list.replaceChildren();
      for(const name of new Set([...state.selected,...files])){
        const label=node('label','',list),check=node('input','',label);check.type='checkbox';
        label.append(name);check.checked=state.selected.includes(name);
        check.onchange=()=>{state.selected=check.checked?[...state.selected,name]:state.selected.filter(n=>n!==name);save('Selection updated');};
      }
    }
    pick(section,'Choose references','image/*,audio/*,video/*,.glb',files=>draw([...files].map(f=>f.name+' · '+f.size+' B'))).multiple=true;
    draw();field('Notes',section,'textarea');go.onclick=()=>save(state.selected.length+' references selected');
  }else{
    const audio=id==='auditions';
    field(audio?'Line':'Outfit and pose');
    const g=grid(),pair=[];
    let orders,round=0;
    function arrange(order){
      pair.forEach(({media,input},i)=>{
        media.pause();
        media.src=order[i].source();
        input.hidden=true;
      });
    }
    for(const letter of ['A','B']){
      const card=node('article','',g);
      let fileName='',source='';
      const input=pick(card,'Source '+letter,audio?'audio/*':'image/*',files=>{
        if(source)URL.revokeObjectURL(source);
        fileName=files[0].name;source=URL.createObjectURL(files[0]);media.src=source;
        orders=null;
        status.textContent='';
      });
      const media=node(audio?'audio':'img','',card);
      pair.push({input,media,name:()=>fileName,source:()=>source});
      if(audio){
        media.controls=true;
        media.onplay=()=>pair.forEach(x=>{if(x.media!==media)x.media.pause();});
        action('Listen '+letter,()=>{media.currentTime=0;media.play().catch(()=>{status.textContent='Select a playable recording first.';});},card);
      }else field('Fit notes '+letter,card,'textarea');
    }
    if(audio){
      action('Compare blind',()=>{
        if(!pair.every(x=>x.source())){status.textContent='Choose both takes first.';return;}
        orders=AuditionPair.orders(pair,Math.random()<.5);round=0;arrange(orders[round]);
        status.textContent='Blind pass · Listen to A and B';
      });
      action('Reverse order',()=>{
        if(!orders){status.textContent='Start a blind comparison first.';return;}
        round=1-round;arrange(orders[round]);status.textContent='Order reversed';
      });
      action('Reveal takes',()=>{
        if(!orders)return;
        status.textContent=orders[round].map((x,i)=>(i?'B':'A')+' · '+x.name()).join('\n');
        arrange(pair);pair.forEach(x=>x.input.hidden=false);orders=null;
      });
    }
    field(audio?'Preferred take and reason':'Contact or clipping to correct',section,'textarea');
    go.onclick=()=>{
      if(!pair.every(x=>x.name())){status.textContent='Choose both files first.';return;}
      state.sources=(orders?orders[round]:pair).map(x=>x.name());save(orders?'Decision saved. Reveal takes when ready.':'Notes saved for '+state.sources.join(' / '));
    };
    if(state.sources)status.textContent='Previous pair · '+state.sources.join(' / ');
  }
}
function route(req,res,pathname,available){
  const match=/^\/desk\/([a-z]+)\/(work\.js)?$/.exec(pathname);
  if(!match||!Object.hasOwn(desks,match[1])||!available(match[1])||!['GET','HEAD'].includes(req.method))return false;
  res.writeHead(200,{'Content-Type':(match[2]?'text/javascript':'text/html')+'; charset=utf-8','Cache-Control':'no-store'});
  const pair=match[1]==='auditions'&&match[2]?require('node:fs').readFileSync(require.resolve('../../Tools/VoiceForge/Auditions/index.js'),'utf8')+'\n':'';
  res.end(req.method==='HEAD'?'':match[2]?pair+'('+work.toString()+')();':page(match[1]));
  return true;
}
module.exports={route,desks};
