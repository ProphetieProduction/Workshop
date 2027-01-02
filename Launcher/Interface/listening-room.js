'use strict';
const $=id=>document.getElementById(id),voice=window.VoiceDelivery,music=window.JukeboxCues;
document.body.dataset.tool=voice?'voice':'music';
$('title').textContent=(voice?'VOICE FORGE':'JUKEBOX')+'   /   LISTENING ROOM';
const status=text=>$('status').textContent=text;
const safe=f=>async()=>{try{await f();}catch(e){status(e.message);}};
let ctx,source,buffer,label,markers,reference,voices=[],request=0;
function stop(){
  voice?.stop();
  if(source){source.stop();source.disconnect();source=null;}
  ++request;
}
function download(name,content){
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([content]));
  a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1200);
}
const phrase=()=>music.region({rate:buffer.sampleRate,bpm:+$('bpm').value,beats:+$('meter').value,bars:+$('bars').value,
  start:Math.round(+$('start').value*buffer.sampleRate),available:buffer.length});
function draw(){
  const canvas=$('wave'),g=canvas.getContext('2d'),{width:w,height:h}=canvas;
  g.clearRect(0,0,w,h);
  if(!buffer){g.fillStyle='#98cfc7';g.fillRect(0,h/2,w,1);return;}
  const samples=buffer.getChannelData(0),stride=samples.length/w;
  g.fillStyle='#83bfb5';
  for(let i=0;i<w;i++){
    let peak=0;
    for(let j=Math.floor(i*stride);j<(i+1)*stride;j+=Math.max(1,Math.floor(stride/96)))peak=Math.max(peak,Math.abs(samples[j]));
    g.fillRect(i,h*(1-peak)/2,1,Math.max(1,h*peak));
  }
  if(markers)for(const e of markers.cues){g.fillStyle='#ffc459';g.fillRect(w*e.seconds/buffer.duration,0,2,h);}
  $('meta').textContent=label+' · '+buffer.duration.toFixed(2)+' s · '+buffer.sampleRate+' Hz';
  if(music){
    const p=phrase();g.fillStyle='#efa56152';g.fillRect(p.start/stride,0,p.frames/stride,h);
    $('meta').textContent+=' · '+p.frames+' frames · '+p.seconds.toFixed(3)+' s per loop';
  }
}
function context(){
  ctx??=new AudioContext();
  return ctx.resume();
}
async function decode(bytes,name,ticket){
  const result=await ctx.decodeAudioData(bytes);
  if(ticket!==request)return false;
  buffer=result;label=name;draw();return true;
}
function play(room){
  if(!buffer)throw Error('Load a recording first');
  const span=music?phrase():null;
  stop();
  const s=source=ctx.createBufferSource();s.buffer=buffer;
  const master=ctx.createGain();master.gain.value=.73;master.connect(ctx.destination);s.connect(master);
  if(room){
    const echo=ctx.createDelay(),level=ctx.createGain(),filter=ctx.createBiquadFilter();
    echo.delayTime.value=room==='hall'?.174:.046;filter.frequency.value=room==='hall'?1400:3400;
    level.gain.value=room==='hall'?.28:.19;
    s.connect(echo).connect(filter).connect(level).connect(master);
  }
  if(span){s.loop=true;s.loopStart=span.start/span.rate;s.loopEnd=span.end/span.rate;}
  s.onended=()=>{master.disconnect();if(source===s)source=null;};
  s.start(0,s.loopStart||0);
  status(music?'Listening · '+(room||'dry'):'Playing original catalogue recording');
}
function choose(){
  stop();buffer=null;draw();$('meta').textContent='';
  reference=voices[$('voices').selectedIndex];
  $('bio').textContent=reference.description+' · '+reference.status;
}
function beats(data=[]){
  const base=voice.score($('line').value);
  $('beats').replaceChildren(...base.beats.map((b,i)=>{
    const row=document.createElement('div'),name=document.createElement('span'),select=document.createElement('select'),input=document.createElement('input');
    name.textContent=b.text;
    for(const intent of Object.keys(voice.directions))select.add(new Option(intent,intent));
    select.value=data[i]?.intent||'neutral';
    input.type='number';input.step=10;input.title='Base pause · milliseconds';input.min=0;input.max=3000;input.value=data[i]?.pauseMs??200;
    row.append(name,select,input);return row;
  }));
}
const profile=()=>({id:reference.id,rate:+$('rate').value,pitch:+$('pitch').value,beats:Array.from($('beats').children,row=>({
  intent:row.children[1].value,pauseMs:Math.max(0,Math.min(3000,+row.children[2].value))
}))});
function read(neutral){
  stop();
  const ok=voice.speak($('line').value,neutral?{}:profile(),$('lang').value);
  status(ok?'Local system voice · '+(neutral?'neutral':'directed'):'No matching local voice available. Choose another language or save the score.');
}
async function json(file){
  if(!file||file.size>1000000)throw Error('Choose a smaller JSON file');
  return JSON.parse(await file.text());
}
function scales(){$('speed').value=$('rate').value+'×';$('tone').value=$('pitch').value+'×';}
if(voice){
  safe(async()=>{
    const res=await fetch('voices');voices=await res.json();
    if(!voices.length)throw Error('No catalogue voices available');
    for(const v of voices)$('voices').add(new Option(v.label+' · '+v.id,v.id));
    choose();beats();scales();
  })();
  $('voices').onchange=choose;$('rate').oninput=$('pitch').oninput=scales;
  $('sample').onclick=safe(async()=>{
    if(!reference?.sampleUrl)throw Error('No preview available');
    stop();const ticket=request,v=reference;
    await context();
    const r=await fetch('listen/'+encodeURIComponent(v.id));
    if(!r.ok)throw Error('Recording unavailable');
    if(await decode(await r.arrayBuffer(),v.id,ticket))play();
  });
  $('cut').onclick=$('end').onclick=()=>{stop();status('Stopped');};
  $('line').oninput=()=>beats();
  $('act').onclick=safe(()=>read(false));$('plain').onclick=safe(()=>read(true));
  $('save').onclick=safe(()=>{
    const p=profile();
    download('direction.json',JSON.stringify({schema:'grok.read/1',lang:$('lang').value,text:$('line').value,
      profile:p,score:voice.score($('line').value,p)},null,2));
  });
  $('load').onclick=()=>$('from').click();
  $('from').onchange=safe(async()=>{
    const data=await json($('from').files[0]),p=data.profile;
    if(data.schema!=='grok.read/1'||!voices.some(v=>v.id===p?.id)||typeof data.text!=='string'||data.text.length>300||
      !['fr-FR','fr-CA','en-US'].includes(data.lang)||!Number.isFinite(p.rate)||!Number.isFinite(p.pitch)||
      !Array.isArray(p.beats)||p.beats.some(b=>!Object.hasOwn(voice.directions,b.intent)||!Number.isFinite(b.pauseMs)))throw Error('Invalid score or missing voice');
    $('voices').value=p.id;choose();$('line').value=data.text;$('lang').value=data.lang;
    $('rate').value=p.rate;$('pitch').value=p.pitch;beats(p.beats);scales();status('Direction restored');
  });
}else{
  $('file').onchange=safe(async()=>{
    stop();const ticket=request,f=$('file').files[0];buffer=null;draw();
    if(!f||f.size>48000000)throw Error('Choose a recording up to 48 MB');
    await context();
    if(await decode(await f.arrayBuffer(),f.name,ticket))status('Loaded locally');
  });
  for(const k of ['bpm','bars','start','meter'])$(k).oninput=safe(()=>{stop();status('Edit phrase');draw();});
  for(const b of ['hall','room','dry'])$(b).onclick=safe(async()=>{await context();play(b==='dry'?null:b);});
  $('stop').onclick=()=>{stop();status('Stopped');};
  $('cue').onclick=safe(()=>{if(!buffer)throw Error('Load a recording first');
    download('loop.json',JSON.stringify({schema:'grok.loop/1',source:label,...phrase()},null,2));});
  const clips=new Map(),tickets=new Map();
  let duration=0,takes=null;
  function setSheet(s){
    if(s.schema!=='grok.cues/1'||!Array.isArray(s.cues))throw Error('Choose a Jukebox cue sheet');
    const next=music.sheet(s.cues,{hz:s.hz,listener:s.listener});
    const kinds=[...new Set(next.cues.filter(c=>c.action!=='stop').map(c=>c.kind))];
    if(kinds.length>24)throw Error('Select a smaller cue sheet');
    stop();tickets.clear();markers=next;
    $('marks').textContent=markers.cues.map(c=>c.seconds.toFixed(3)+' s · '+c.kind).join(' / ')||'No audible events';
    $('sounds').replaceChildren(...kinds.map(kind=>{
      const row=document.createElement('div'),file=document.createElement('input'),title=document.createElement('label');
      const level=document.createElement('input'),amount=document.createElement('output');
      row.className='grid';file.type='file';file.accept='audio/*';
      const info=()=>{title.textContent=kind+' · '+(clips.get(kind)?.name||'preview')};
      info();file.setAttribute('aria-label',kind);level.type='range';level.min=0;level.max=200;level.step=1;
      level.value=Math.round((clips.get(kind)?.gain??1)*100);amount.value=level.value+'%';level.setAttribute('aria-label',kind+' gain');
      level.oninput=()=>{stop();amount.value=level.value+'%';if(clips.has(kind))clips.get(kind).gain=+level.value/100};
      file.onchange=safe(async()=>{
        const f=file.files[0];if(!f)return;
        if(f.size>8000000)throw Error('Use a sound smaller than 8 MB');
        const ticket={};tickets.set(kind,ticket);stop();await context();
        const b=await ctx.decodeAudioData(await f.arrayBuffer());
        if(tickets.get(kind)!==ticket)return;
        if(!b.length||b.duration>15||b.numberOfChannels>2)throw Error('Choose a mono or stereo effect up to 15 seconds');
        clips.set(kind,{gain:+level.value/100,name:f.name,rate:b.sampleRate,
          channels:Array.from({length:b.numberOfChannels},(_,i)=>b.getChannelData(i))});
        surface.value='';info();status('Ready · '+kind);
      });
      const surface=document.createElement('select');
      surface.setAttribute('aria-label',kind+' texture');
      const selected=clips.get(kind);
      surface.add(new Option('Recording',''));surface.options[0].disabled=true;
      for(const key of Object.keys(music.surfaces))surface.add(new Option(key,key));
      surface.value=selected?.surface||(selected?'':'snap');
      if(!selected)clips.set(kind,{surface:'snap',gain:1});
      surface.onchange=()=>{
        stop();tickets.delete(kind);file.value='';
        clips.set(kind,{surface:surface.value,gain:+level.value/100});info();
      };
      info();row.append(title,surface,file,level,amount);return row;
    }));
    $('useMix').disabled=$('mix').disabled=$('render').disabled=!kinds.length;
    $('csv').disabled=false;draw();
  }
  $('sheet').onchange=safe(async()=>{
    const sheet=await json($('sheet').files[0]);
    setSheet(sheet);takes=null;duration=0;$('branch').hidden=true;
  });
  window.ToolDock?.receive('music',(draft,send)=>{
    document.body.classList.add('rehearsal');
    document.querySelector('h1.music').textContent='Score the action';
    for(const [kind,clip] of draft.sounds||[])clips.set(kind,clip);
    $('useMix').hidden=false;
    $('useMix').onclick=()=>{stop();send({sounds:clips,take:$('take').value})};
    if(!draft.a||!draft.b)throw Error('Missing rehearsal');
    takes=draft;duration=draft.seconds;
    $('branch').hidden=false;$('take').value=draft.take==='a'?'a':'b';setSheet(takes[$('take').value]);
    status('Dojo · compare the same sounds on both takes');
  });
  $('take').onchange=safe(()=>setSheet(takes[$('take').value]));
  async function render(save){
    stop();await context();const output=music.rehearse(markers,clips,ctx.sampleRate,duration);
    if(save)download('events-'+(takes?$('take').value:'local')+'.wav',new Blob([music.wav(output)],{type:'audio/wav'}));
    else{
      const b=ctx.createBuffer(2,output.frames,output.rate);
      output.pcm.forEach((p,i)=>b.copyToChannel(p,i));
      const s=source=ctx.createBufferSource();s.buffer=b;s.connect(ctx.destination);
      s.onended=()=>{s.disconnect();if(source===s)source=null};s.start();
    }
    status((save?'Saved':'Playing')+' · '+output.frames+' frames · '+output.rate+' Hz · peak gain '+Math.round(output.gain*100)+'%');
  }
  $('mix').onclick=safe(()=>render(false));$('render').onclick=safe(()=>render(true));
  $('stopMix').onclick=()=>{stop();status('Stopped')};
  $('csv').onclick=()=>download('events.csv',music.markers(markers,buffer?.sampleRate||48000));
}
window.addEventListener('pagehide',stop);draw();
