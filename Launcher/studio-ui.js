'use strict';
(()=>{
  const labels={
    Catalog:['Approved assets and revisions','M12 2 3 7v10l9 5 9-5V7z M3 7l9 5 9-5m-9 5v10 M8 5l9 5'],
    Sources:['References, rules and templates','M3 5q5-2 9 1 4-3 9-1v15q-5-2-9 1-4-3-9-1z M12 6v15'],
    Productions:['Games, episodes and publications','M3 10h18v10H3z M3 10 2 6l18-4 1 4z M7 5l4 3m2-4 4 3'],
    Databases:['Project registry, tasks and studio history','M4 6C4 1 20 1 20 6S4 11 4 6V18C4 23 20 23 20 18V6M4 12C4 17 20 17 20 12']
  };
  const panel=$('studioPanel'), dialog=$('studioDialog'), menu=$('studioList');
  const button=(text,run,cls='')=>{
    const b=el('button',text,cls);
    b.type='button'; b.onclick=run; return b;
  };
  let state,busy=false;
  const active=()=>state.profiles.find(p=>p.id===state.active);
  const close=()=>dialog.close();
  function error(message){
    const output=dialog.open?$('modalError'):$('studioError');
    output.textContent=message;
  }
  async function call(action='',input={}){
    if(document.documentElement.classList.contains('hors-pc'))return;
    if(busy)return;
    busy=true;
    document.body.setAttribute('data-saving','');
    error('');
    try{
      const r=await fetch('/api/studios'+(action?'/'+action:''),{
        method:action?'POST':'GET',headers:{'X-Launcher':'studios','Content-Type':'application/json'},
        body:action?JSON.stringify({revision:state.revision,...input}):undefined
      });
      if(!r.ok)throw Error(await r.text());
      const result=await r.json();
      if(result.profiles){
        state=result;
        close();
        draw();
        if(action&&$('libraries').open)libraries();
      }
      return result;
    }catch(e){error(e.message);}
    finally{busy=false;document.body.removeAttribute('data-saving');}
  }
  function modal(title,info,children,action,run,danger=false){
    $('modalTitle').textContent=title;
    $('modalInfo').textContent=info;
    $('modalContent').replaceChildren(...children);
    $('modalError').textContent='';
    $('modalAction').textContent=action;
    $('modalAction').className=danger?'danger':'positive';
    $('studioForm').onsubmit=e=>{e.preventDefault();run();};
    if(!dialog.open)dialog.showModal();
    (dialog.querySelector('input')||$('modalCancel')).focus();
  }
  function studioName(rename=false,selection){
    const input=el('input');
    input.type='text'; input.required=true; input.autocomplete='off';
    input.placeholder='Studio name'; input.setAttribute('aria-label','Studio name');
    input.value=rename?active().name:selection?.name||'';
    const info=rename?'This changes the name in the Launcher. Your folders keep their names.':
      selection?'Review the folders found on this computer. You can connect the rest later.':
      'Start with four optional locations. You can connect them when you need them.';
    modal(rename?'Rename studio':selection?'Open studio':'New studio',info,
      [input,...preview(selection)],rename?'Rename':selection?'Open studio':'Create studio',
      ()=>call(rename?'rename':'create',{name:input.value,token:selection?.token}));
    input.select();
  }
  const preview=selection=>(selection?.locations||[]).map(l=>{
    const row=el('div',null,'previewRow');row.append(el('b',l.key),el('code',l.label));return row;
  });
  async function choose(key,open=false){
    const selection=await call('choose',{key});
    if(!selection||selection.cancelled)return;
    if(open)return studioName(false,selection);
    modal(key==='studio'?'Connect studio folders':'Connect '+key,
      'Only the locations shown here will change. Existing files stay where they are.',preview(selection),'Connect',
      ()=>call('connect',{key,token:selection.token}));
  }
  function detach(key){
    modal('Disconnect '+key+'?',active().name+' will forget this location. All files stay on disk.',[],
      'Disconnect',()=>call('disconnect',{key}),true);
  }
  function switchList(open){
    menu.hidden=!open;
    $('switchStudio').setAttribute('aria-expanded',String(open));
  }
  function draw(){
    const current=active(),loc=state.locations;
    $('studioName').textContent=current.name;
    $('studioName').title=current.name;
    $('studioTitle').textContent=current.name;
    $('monogram').textContent=current.name.split(/\s+/).slice(0,2).map(s=>Array.from(s)[0]).join('').toUpperCase();
    $('summaryState').textContent=loc.filter(l=>l.state==='connected').length+' of 4 locations connected';
    const missing=loc.filter(l=>l.state==='offline');
    $('warning').hidden=!missing.length;
    $('warning').textContent=missing.map(l=>l.key).join(', ')+' unavailable. Reconnect the drive and refresh, or choose another folder.';
    menu.replaceChildren();
    for(const item of state.profiles){
      const row=el('div',null,'profileRow');
      const select=button(item.name,()=>{switchList(false);if(item.id!==state.active)call('switch',{id:item.id});else page(true);});
      if(item.id===state.active)select.append(icon('M4 12l5 5L20 6'));
      row.append(select);
      if(item.id!==state.active){
        const forget=button('',()=>{
          switchList(false);
          modal('Remove '+item.name+'?','Only this Launcher profile will be removed. All files stay on disk.',[],
            'Remove profile',()=>call('forget',{id:item.id}),true);
        },'forget');
        forget.append(icon('M6 6l12 12M18 6 6 18'));
        forget.setAttribute('aria-label','Remove '+item.name);
        row.append(forget);
      }
      menu.append(row);
    }
    const manage=button('Studio settings',()=>{switchList(false);page(true);},'manage');
    manage.prepend(icon('M4 6h6m4 0h6M4 18h11m4 0h1M4 12h2m4 0h10M10 4h4v4h-4zM6 10h4v4H6zM15 16h4v4h-4z'));
    menu.append(manage);
    const rows=$('locationList'); rows.replaceChildren();
    for(const {key,state:status,label} of loc){
      const row=el('article',null,'studioRow '+key.toLowerCase());
      const tile=el('span',null,'roleIcon');tile.append(icon(labels[key][1]));
      const title=el('div',null,'roleTitle');title.append(el('b',key),el('small',labels[key][0]));
      const path=el('div',null,'rolePath');
      if(status==='connected'){
        const reveal=button(label,()=>call('reveal',{key}),'reveal');
        reveal.setAttribute('aria-label','Show '+key+' in Explorer');
        reveal.title='Show in Explorer';
        reveal.prepend(icon('M2 6a1 1 0 0 1 1-1h6l3 3h9a1 1 0 0 1 1 1v10H2z'));
        path.append(reveal);
      } else path.textContent=label||'Choose a folder when needed';
      const badge=el('span',({connected:'Connected',offline:'Unavailable',unset:'Not set'})[status],'badge '+status);
      badge.prepend(el('i'));
      const actions=el('div',null,'rowActions');
      const edit=button(status==='connected'?'Change':status==='offline'?'Reconnect':'Connect',()=>choose(key),'edit');
      edit.setAttribute('aria-label',edit.textContent+' '+key);
      actions.append(edit);
      if(status!=='unset'){
        const remove=button('',()=>detach(key),'detach');
        remove.title='Disconnect '+key;remove.setAttribute('aria-label',remove.title);
        remove.append(icon('M10 7V3m-3 7H3m11 7v4m3-7h4M8 14l-2 2a3 3 0 0 0 4 4l2-2M16 10l2-2a3 3 0 0 0-4-4l-2 2'));
        actions.append(remove);
      }
      row.append(tile,title,path,badge,actions);rows.append(row);
    }
    $('switchStudio').disabled=false;
  }
  function page(settings){
    if(settings===undefined)settings=location.hash==='#studios';
    if(document.documentElement.classList.contains('hors-pc'))settings=false;
    if(settings&&location.hash!=='#studios')location.hash='studios';
    if(!settings&&location.hash==='#studios')location.hash='tools';
    panel.hidden=!settings;
    $('toolPage').hidden=settings;
    $('studioNav').setAttribute('aria-pressed',String(settings));
    document.body.classList.toggle('configuring',settings);
    const brandName=document.querySelector('.brand')?.textContent?.trim()||'Prophecy Engine';
    document.title=brandName+' · '+(settings?'Studio settings':'Tool library');
    switchList(false);
    window.scrollTo(0,0);
  }
  $('switchStudio').onclick=()=>switchList(menu.hidden);
  $('studioNav').onclick=()=>{page(true);call();};
  $('nav').addEventListener('click',e=>{if(e.target.closest('button'))page(false);},true);
  addEventListener('hashchange',()=>page());
  document.addEventListener('click',e=>{if(!e.target.closest('#switcher'))switchList(false);});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!menu.hidden){switchList(false);$('switchStudio').focus();}});
  $('newStudio').onclick=()=>studioName();
  $('openStudio').onclick=()=>choose('studio',true);
  $('renameStudio').onclick=()=>studioName(true);
  $('connectRoot').onclick=()=>choose('studio');
  $('reloadStudio').onclick=()=>call();
  $('modalCancel').onclick=close;
  $('studioDialog').oncancel=e=>{if(busy)e.preventDefault();};
  window.addEventListener('focus',()=>{if(!document.documentElement.classList.contains('hors-pc')&&!busy&&!dialog.open)call();});
  for(let n=0;n<46;n++){
    const tree=document.createElementNS('http://www.w3.org/2000/svg','use');
    const x=655+n*4.7,y=146-(x-655)*.23,h=(.15+.68*(x-655)/210)*(.4+.75*Math.abs(Math.sin(n*12.3)));
    tree.setAttribute('href','#pine');
    tree.setAttribute('transform','translate('+x+' '+(y-h*55)+') scale('+h+')');
    $('trees').append(tree);
  }
  page();
  // Studio settings choose and reveal folders on the PC. Elsewhere, keep the tools only.
  if(document.documentElement.classList.contains('hors-pc')){
    $('switchStudio').disabled=true;
    $('studioName').textContent='Studio PC';
  }else call();

  // First-run studio creation & updates (PC only)
  if(!document.documentElement.classList.contains('hors-pc')){
    const frDialog=$('firstRunDialog'), frForm=$('firstRunForm'), frPath=$('firstRunPath'), frName=$('firstRunName'), frErr=$('firstRunError');
    let frToken=null, frUseDefault=true;
    if(frDialog&&frForm){
      fetch('/api/first-run',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(info=>{
        if(!info||!info.needsSetup)return;
        frPath.textContent=info.defaultPath||'';
        if(info.defaultStudioName)frName.value=info.defaultStudioName;
        frUseDefault=true; frToken=null;
        if(!frDialog.open)frDialog.showModal();
      }).catch(()=>{});
      $('firstRunChoose').onclick=async()=>{
        frErr.textContent='';
        try{
          const res=await fetch('/api/studios/choose',{method:'POST',headers:{'Content-Type':'application/json','X-Launcher':'studios'},body:JSON.stringify({key:'parent',revision:state?.revision??0})});
          const data=await res.json();
          if(!res.ok)throw Error(data.message||'Could not open folder picker.');
          if(!data.cancelled&&data.token){
            frToken=data.token; frUseDefault=false;
            frPath.textContent=data.folder||'';
          }
        }catch(e){frErr.textContent=e.message;}
      };
      $('firstRunSkip').onclick=async()=>{
        await fetch('/api/studios/skip-setup',{method:'POST',headers:{'Content-Type':'application/json','X-Launcher':'studios'},body:'{}'}).catch(()=>{});
        frDialog.close();
      };
      frForm.onsubmit=async e=>{
        e.preventDefault(); frErr.textContent='';
        try{
          const payload={revision:state?.revision??0,name:frName.value,useDefault:frUseDefault};
          if(frToken)payload.token=frToken;
          const res=await fetch('/api/studios/setup',{method:'POST',headers:{'Content-Type':'application/json','X-Launcher':'studios'},body:JSON.stringify(payload)});
          const text=await res.text();
          if(!res.ok)throw Error(text||'Could not create studio.');
          state=JSON.parse(text);
          draw();
          frDialog.close();
        }catch(err){frErr.textContent=err.message;}
      };
    }
    const verEl=$('appVersion'), upStatus=$('updateStatus'), btnCheck=$('checkUpdate'), btnInstall=$('installUpdate');
    if(verEl&&btnCheck){
      const updatesDetails=$('updates');
      const applyUpdateStatus=s=>{
        if(!s)return;
        verEl.textContent=s.version||'—';
        if(s.rollback){
          upStatus.textContent='Previous update to '+s.rollback.rolledBackFrom+' did not start and was rolled back to '+s.rollback.restoredVersion+'.';
          return;
        }
        const auto=s.autoCheck&&s.autoCheck.result;
        if(auto&&auto.updateAvailable){
          upStatus.textContent='Version '+auto.latestVersion+' is available (current: '+auto.currentVersion+'). '+(auto.notes||'');
          btnInstall.hidden=false;
          if(updatesDetails)updatesDetails.open=true;
        }
      };
      const pollUpdateStatus=()=>fetch('/api/update/status',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(s=>{
        applyUpdateStatus(s);
        return s;
      }).catch(()=>null);
      pollUpdateStatus().then(s=>{
        if(s&&s.installed&&(!s.autoCheck||!s.autoCheck.lastCheck)){
          setTimeout(()=>pollUpdateStatus(),6000);
        }
      });
      btnCheck.onclick=async()=>{
        upStatus.textContent='Checking for updates…';
        btnInstall.hidden=true;
        try{
          const r=await fetch('/api/update/check',{method:'POST',headers:{'Content-Type':'application/json','X-Launcher':'update'},body:'{}'});
          const d=await r.json();
          if(!r.ok)throw Error(d.error||'Update check failed.');
          if(d.updateAvailable){
            upStatus.textContent='Version '+d.latestVersion+' is available (current: '+d.currentVersion+'). '+(d.notes||'');
            btnInstall.hidden=false;
          }else{
            upStatus.textContent='You are up to date ('+d.currentVersion+').';
          }
        }catch(e){upStatus.textContent='Update check unavailable: '+e.message;}
      };
      btnInstall.onclick=async()=>{
        btnInstall.disabled=true;
        upStatus.textContent='Downloading, verifying and installing update… The Launcher will restart automatically.';
        try{
          const r=await fetch('/api/update/install',{method:'POST',headers:{'Content-Type':'application/json','X-Launcher':'update'},body:'{}'});
          const d=await r.json();
          if(!r.ok)throw Error(d.error||'Update failed.');
          upStatus.textContent='Restarting with version '+d.version+'…';
          setTimeout(()=>location.reload(),4000);
        }catch(e){btnInstall.disabled=false;upStatus.textContent='Update failed: '+e.message;}
      };
    }
  }
})();