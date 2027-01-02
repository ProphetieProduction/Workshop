'use strict';
// Keep the host document and each editor alive across tab changes.
// Inputs and drafts are passed by reference only to known, same-origin editors.
function craftHost(product,panels){
  const dialog=document.createElement('dialog');
  dialog.style.cssText='padding:0;border:0;margin:0;max-width:none;max-height:none;width:100dvw;height:100dvh';
  const mount=document.createElement('div');
  dialog.append(mount);
  const root=mount.attachShadow({mode:'open'});
  root.innerHTML=`<style>
    :host{padding:0!important;border:0!important;max-width:none!important;max-height:none!important;width:100dvw!important;height:100dvh!important;background:#101720!important;color:#fcf4e7!important}
    :host{display:flex;flex-direction:column}
    nav{display:flex;align-items:center;flex-wrap:wrap;gap:8px;background:#15212c;padding:12px 18px;border-bottom:1px solid #314454}
    button,label{font:600 14px/1.35 system-ui;cursor:pointer;border:1px solid #465562;border-radius:7px;background:#1c2a36;padding:9px 14px;color:inherit}
    button:hover,label:hover,button[aria-pressed=true]{background:#ffcb85;color:#19212a;border-color:#ffcb85}
    strong{margin-right:12px;font:600 18px system-ui}output{font:14px system-ui;color:#ecc08c;overflow-wrap:anywhere}
    iframe{display:block;width:100%;border:0;flex:1;min-height:0}
    [hidden]{display:none!important}
    section{display:flex;align-items:center;gap:8px;flex-wrap:wrap}button:first-child{margin-right:10px}
    @media(max-width:700px){nav{padding:6px}strong{display:none}button,label{padding:6px}}
  </style><nav><button>‹ Back</button><strong></strong><section></section><section></section><output role="status"></output></nav>`;
  root.querySelector('strong').textContent=product;
  const [tabs,actions]=root.querySelectorAll('section');
  const panes=new Map();
  function button(text,onclick,container=actions){
    const b=document.createElement('button');b.textContent=text;b.onclick=onclick;container.append(b);return b;
  }
  function status(message){root.querySelector('output').textContent=message;}
  function pause(){
    for(const {frame} of panes.values())if(!frame.hidden){
      frame.contentWindow?.pauseCraft?.();
      frame.contentDocument?.querySelectorAll('audio,video').forEach(node=>node.pause());
    }
  }
  function open(name){
    pause();
    if(!dialog.open)dialog.showModal();
    for(const [label,pane] of panes){
      const {frame,tab,html}=pane;
      frame.hidden=name!==label;
      tab.setAttribute('aria-pressed',String(!frame.hidden));
      if(!frame.hidden){
        if(html.url){if(!frame.hasAttribute('src'))frame.src=html.url;}
        else if(!frame.hasAttribute('srcdoc'))frame.srcdoc=html;
      }
    }
    return panes.get(name).frame;
  }
  for(const [name,html] of Object.entries(panels)){
    const frame=document.createElement('iframe');
    frame.title=name;frame.hidden=true;
    frame.addEventListener('load',()=>{
      if(html.url){
        frame.contentWindow.GrokExperience?.configure({quit:()=>dialog.close()});
        return;
      }
      if(!frame.hasAttribute('srcdoc'))return;
      frame.contentWindow.GrokExperience?.configure({
        quit:()=>dialog.close(),onSettings:pause,
        context:name,
        actions:()=>[...root.querySelectorAll('nav button')].filter(b=>!b.disabled)
          .map(b=>({label:b.textContent,run:()=>b.click()}))
      });
    });
    const tab=button(name,()=>open(name),tabs);
    panes.set(name,{frame,tab,html});root.append(frame);
  }
  root.querySelector('button').onclick=()=>dialog.close();
  dialog.onclose=pause;
  document.body.append(dialog);
  return {open,button,status,dialog,frame:name=>panes.get(name).frame};
}

// HTTP on a trusted LAN may offer random bytes without the UUID helper.
function craftSessionId(){
  if(globalThis.crypto.randomUUID)return globalThis.crypto.randomUUID();
  const bytes=globalThis.crypto.getRandomValues(new Uint8Array(16));
  bytes[6]=(bytes[6]&15)|64;
  bytes[8]=(bytes[8]&63)|128;
  return Array.from(bytes,(v,i)=>([4,6,8,10].includes(i)?'-':'')+v.toString(16).padStart(2,'0')).join('');
}
