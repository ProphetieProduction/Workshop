// Open an existing editor in place. Only the requested editor receives the working copy.
// No shared database, task, polling, or URL containing project data.
(function(){
'use strict';
const file=location.protocol==='file:';
const places={
 art:[null,'/m/artdirection/'],
 garage:['../Garage/index.html','/m/garage/'],
 atlas:['../LevelDesign/atlas.html','/m/leveldesign/atlas.html'],
 music:['./listening.html','/m/jukebox/api/listening.html']
};
function inside(name){return parent!==window&&location.hash==='#edit-'+name}
function receive(name,init){
 if(!inside(name))return;
 const accept=event=>{
  if(event.source!==parent||event.origin!==location.origin&&!(file&&event.origin==='null')||event.data?.tool!==name||!event.ports[0])return;
  window.removeEventListener('message',accept);
  const port=event.ports[0];
  Promise.resolve().then(()=>init(event.data.draft,result=>port.postMessage({result})))
    .then(()=>port.postMessage({ready:true}),e=>port.postMessage({error:e.message||'Cannot open this draft.'}));
 };
 window.addEventListener('message',accept);
}
function show({title,tool,html,draft,apply,download}){
 const modal=document.createElement('dialog'),bar=document.createElement('div'),caption=document.createElement('span');
 const frame=document.createElement('iframe'),back=document.createElement('button');
 modal.style.cssText='padding:0;margin:auto;background:#121a20;color:#ffdfae;border:1px solid #52606a;border-radius:12px;width:97vw;max-width:97vw;height:95dvh;max-height:95dvh;overflow:hidden;box-shadow:0 0 0 110vw #070b10ce';
 bar.style.cssText='display:flex;height:48px;align-items:center;gap:12px;padding:0 14px;font:600 14px system-ui';
 caption.style.cssText='flex:1;overflow:auto;max-height:44px';
 caption.textContent=title;
 back.type='button';back.textContent='← Back';back.onclick=()=>modal.close();
 frame.title=title;frame.style.cssText='width:100%;height:calc(100% - 48px);border:0;display:block';
 let channel,timer,exportURL,applying=false;
 if(html){
  frame.setAttribute('sandbox','allow-scripts');frame.srcdoc=html;
  if(download){
   const save=document.createElement('a');
   save.textContent='Save HTML ↓';save.style.cssText='flex:none;color:#ffdfae';
   save.download=download;
   exportURL=URL.createObjectURL(new Blob([html],{type:'text/html;charset=utf-8'}));
   save.href=exportURL;
   bar.append(save);
  }
 }else{
  if(!Object.hasOwn(places,tool)||file&&!places[tool][0])throw Error('Unknown editor');
  frame.src=places[tool][file?0:1]+'#edit-'+tool;
  frame.onload=()=>{
   if(!modal.open)return;
   if(channel){modal.close();return}
   channel=new MessageChannel();
   timer=setTimeout(()=>{caption.textContent='Editor unavailable. Go back to keep your current work.'},12000);
   channel.port1.onmessage=async({data})=>{
    if(!modal.open)return;
    clearTimeout(timer);
    if(data.error){caption.textContent=data.error;return}
    if(data.ready){caption.textContent=title;return}
    if(!apply||applying||!Object.hasOwn(data,'result'))return;
    applying=true;back.disabled=true;
    try{await apply(data.result);modal.close()}
    catch(e){caption.textContent=e.message}
    finally{applying=false;back.disabled=false}
   };
   frame.contentWindow.postMessage({tool,draft},file?'*':location.origin,[channel.port2]);
  };
 }
 modal.oncancel=e=>{if(applying)e.preventDefault()};
 modal.onclose=()=>{clearTimeout(timer);channel?.port1.close();if(exportURL)URL.revokeObjectURL(exportURL);modal.remove()};
 bar.prepend(back,caption);modal.append(bar,frame);document.body.append(modal);modal.showModal();
}
// Only a reference crosses the frame boundary. The printer remains the model owner.
function finishTrial(job,pose){
 if(!job?.qa?.passed||!['ready','published'].includes(job.state))throw Error('Open a checked trial first.');
 show({title:'Art Director · '+job.name,tool:'art',draft:{id:job.id,pose}});
}
window.ToolDock={inside,receive,show,finishTrial};
})();