'use strict';
(()=>{
 if(!['127.0.0.1','localhost','[::1]'].includes(location.hostname))return;
 const button=document.getElementById('openMobile'),dialog=document.getElementById('mobileDialog');
 const list=document.getElementById('mobileAddresses');
 button.hidden=false;

 function el(tag,text,cls){const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;}
 function makeSwitch(id,title,description){
  const row=el('div',null,'deviceSetting');
  const text=el('div');
  const label=el('label',title);label.htmlFor=id;
  const p=el('p',description);p.id=id+'Help';
  text.append(label,p);
  const input=el('input');input.type='checkbox';input.id=id;
  input.setAttribute('role','switch');input.setAttribute('aria-describedby',p.id);input.disabled=true;
  row.append(text,input);return {row,input,p};
 }
 const panel=document.getElementById('studioPanel');
 const section=el('section',null,'deviceSettings');
 section.id='deviceSettings';section.setAttribute('aria-labelledby','deviceSettingsTitle');
 const h=el('h2','This computer');h.id='deviceSettingsTitle';
 const home=makeSwitch('homeNetworkSwitch','Home network','Allow your tablet and phone to open the Launcher on your home network. Windows will ask for firewall permission.');
 const auto=makeSwitch('autostartSwitch','Start with Windows','Open Prophecy Engine in the background when you sign in to Windows.');
 const status=el('p',null,'studioNote');status.setAttribute('role','status');
 section.append(h,home.row,auto.row,status);
 const updates=document.getElementById('updates');
 if(updates&&panel.contains(updates))updates.before(section);else panel.append(section);

 let busy=false,state=null;
 async function request(change){
  const r=await fetch('/api/device-settings',change?{
   method:'POST',headers:{'Content-Type':'application/json','X-Launcher':'device-settings'},body:JSON.stringify(change)
  }:{cache:'no-store'});
  const d=await r.json().catch(()=>({error:'Could not read the settings.'}));
  if(!r.ok)throw Error(d.error||'Could not change the settings.');
  return d;
 }
 function render(d){
  if(!d)return;
  state=d;
  home.input.checked=!!d.homeNetwork;auto.input.checked=!!d.autostart;
  home.input.disabled=busy;
  auto.input.disabled=busy||!d.autostartAvailable;
  if(!d.autostartAvailable)auto.p.textContent='Available when Prophecy Engine is installed on Windows.';
 }
 async function refresh(){
  if(busy)return;
  try{render(await request());}catch(e){status.textContent=e.message;}
 }
 let dialogStatus=null;
 async function change(setting,enabled){
  if(busy)return;
  busy=true;home.input.disabled=true;auto.input.disabled=true;
  const message=setting==='homeNetwork'&&enabled?'Allow the Windows request to turn on home network access…':'';
  status.textContent=message;
  const controls=[...dialog.querySelectorAll('[data-home-toggle]')];
  for(const c of controls){c.disabled=true;}
  if(dialogStatus)dialogStatus.textContent=message;
  let failure='';
  try{
   await request({setting,enabled});
   if(setting==='homeNetwork'){
    for(let i=0;i<30;i++){
     await new Promise(r=>setTimeout(r,150));
     try{const now=await request();if(!now.switching){if(now.networkError)failure=now.networkError;state=now;break;}}catch{}
    }
   }else state=await request();
  }catch(e){
   failure=e.message;
   try{state=await request();}catch{}
  }finally{
   busy=false;render(state);
   status.textContent=failure;
  }
  if(dialog.open&&setting==='homeNetwork')await showPanel(failure);
 }
 home.input.onchange=()=>change('homeNetwork',home.input.checked);
 auto.input.onchange=()=>change('autostart',auto.input.checked);

 async function showPanel(failure=''){
  list.textContent='Looking for this computer on your home network…';
  try{
   const response=await fetch('/api/home-network',{cache:'no-store'});
   if(!response.ok)throw Error('Unavailable');
   const data=await response.json();
   list.replaceChildren();
   const control=document.createElement('div');
   const toggle=makeSwitch('mobileHomeNetworkSwitch','Home network',
     data.enabled?'Your tablet and phone can open the Launcher on your home network.':
     'Home network access is off. Turn it on to show the QR code and open the Launcher on your tablet or phone. Windows will ask for firewall permission.');
   toggle.input.checked=!!data.enabled;toggle.input.disabled=false;
   toggle.input.setAttribute('data-home-toggle','');
   toggle.input.onchange=()=>change('homeNetwork',toggle.input.checked);
   dialogStatus=el('p',failure||data.networkError||'','studioNote');dialogStatus.setAttribute('role','status');
   control.append(toggle.row,dialogStatus);list.append(control);
   if(!data.enabled)return;
   if(!data.addresses.length){
    list.append(el('p','No home-network address found. Connect this computer to your Wi-Fi or Ethernet network, then open this panel again.'));
    return;
   }
   for(const item of data.addresses){
    const block=el('div',null,'mobile-address');
    const img=el('img');img.src=item.qr;img.alt='QR code for '+item.url;img.width=224;img.height=224;
    const link=el('a',item.url);link.href=item.url;
    block.append(img,link);
    if(data.addresses.length>1)block.append(el('small',item.interface));
    list.append(block);
   }
   const fw=el('details',null,'mobile-firewall');fw.style.marginTop='12px';
   const tip=el('p','Make sure your Windows Wi-Fi or Ethernet network is set to Private (Settings → Network & Internet → Properties → Private), and allow Prophecy Engine through Windows Defender Firewall on Private networks.');
   tip.style.margin='8px 0 0';
   fw.append(el('summary','Page will not load on your tablet or phone?'),tip);
   list.append(fw);
  }catch{
   list.textContent='Could not get the home-network address. Close this panel and try again.';
  }
 }
 button.addEventListener('click',()=>{dialog.showModal();showPanel();});
 dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close();});

 let wasHidden=panel.hidden;
 new MutationObserver(()=>{
  if(wasHidden&&!panel.hidden)refresh();
  wasHidden=panel.hidden;
 }).observe(panel,{attributes:true,attributeFilter:['hidden']});
 refresh();
})();
