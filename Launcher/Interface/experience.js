'use strict';
// One keyboard policy for browser experiences. A tool supplies only the actions
// it can perform, its accent colour and, when available, its own audio mixer.
(()=>{
  const script=document.currentScript;
  const tool=script.dataset.experience;
  if(!tool||window.GrokExperience)return;
  const title=script.dataset.title||document.title;
  const key='grok.experience.'+tool;
  let settings={};
  try{
    const saved=JSON.parse(localStorage.getItem(key));
    if(saved&&typeof saved==='object'&&!Array.isArray(saved))settings=saved;
  }catch{}
  const francais={
    "Settings": "Réglages",
    "Quick actions": "Actions rapides",
    "Tools": "Outils",
    "Home": "Accueil",
    "Exit full screen": "Quitter le plein écran",
    "Enter full screen": "Passer en plein écran",
    "Full screen is unavailable in this window.": "Le plein écran n’est pas disponible dans cette fenêtre.",
    "Music volume": "Volume de la musique",
    "Mouse sensitivity": "Sensibilité de la souris",
    "Stick sensitivity": "Sensibilité du joystick",
    "Invert vertical look": "Inverser le regard vertical",
    "Reduce interface motion": "Réduire les animations de l’interface",
    "High contrast keyboard focus": "Focus clavier à contraste élevé",
    "Identity · Appearance · Voice · Check readiness": "Identité · Apparence · Voix · Vérifier la préparation",
    "Offline changes stay in this window profile.": "Les modifications hors ligne restent dans le profil de cette fenêtre.",
    "Keyboard bindings follow your Launcher profile. Other settings stay with this tool.": "Les raccourcis clavier suivent votre profil Launcher. Les autres réglages restent propres à cet outil.",
    "Keyboard bindings are shared in this browser. Other settings stay with this tool.": "Les raccourcis clavier sont partagés dans ce navigateur. Les autres réglages restent propres à cet outil.",
    "Quit": "Quitter",
    "Close": "Fermer",
    "Resume": "Reprendre",
    "Tool menu": "Menu des outils",
    "Interact": "Interagir",
    "Forward": "Avancer",
    "Back": "Reculer",
    "Left": "Gauche",
    "Right": "Droite",
    "Run": "Courir",
    "Run (alternate)": "Courir (autre touche)",
    "Jump / Play": "Sauter / Jouer",
    "Restart": "Redémarrer",
    "Up": "Haut",
    "Down": "Bas",
    "Previous": "Précédent",
    "Next": "Suivant",
    "Camera": "Caméra",
    "Guide": "Guide",
    "Focus / Mark issue": "Centrer / Signaler un problème",
    "Mark spawn": "Marquer le point de départ",
    "Journal": "Journal",
    "Change mode / Cycle trade": "Changer de mode / Changer de métier",
    "Quick save": "Sauvegarde rapide",
    "Quick load": "Chargement rapide",
    "Only available until this window closes.": "Disponible seulement jusqu’à la fermeture de cette fenêtre.",
    "Saved in this window only. Check the Launcher connection.": "Enregistré dans cette fenêtre seulement. Vérifiez la connexion du Launcher.",
    "Keyboard controls": "Commandes clavier",
    "Select an action, then press a key. Used keys swap actions. Each tool uses only the actions it supports.": "Sélectionnez une action, puis appuyez sur une touche. Une touche déjà utilisée échange les actions. Chaque outil utilise uniquement les actions qu’il prend en charge.",
    "Press a key": "Appuyez sur une touche",
    "Choose a letter, number, arrow, function key or standard game key.": "Choisissez une lettre, un chiffre, une flèche, une touche de fonction ou une touche de jeu standard.",
    "Swapped with ": "Échangé avec ",
    "Key assigned.": "Touche attribuée.",
    "Restore default keys": "Rétablir les touches par défaut",
    "Defaults restored.": "Valeurs par défaut rétablies."
};
  const enFrancais=()=>tool==='workshop'&&window.Langue?.code==='fr';
  const tr=text=>enFrancais()&&Object.hasOwn(francais,text)?francais[text]:text;
  const element=(tag,text,root)=>{
    const node=document.createElement(tag);
    if(text!=null)node.textContent=text;
    if(root)root.append(node);
    return node;
  };
  const prefs=element('style',null,document.head);
  function apply(save=false){
    prefs.textContent=(settings.motion?'*,*::before,*::after{animation-duration:.01ms!important;animation-iteration-count:1!important;transition-duration:.01ms!important;scroll-behavior:auto!important}':'')+
      (settings.focus?':focus-visible{outline:3px solid #ffd985!important;outline-offset:3px!important}':'');
    if(save)try{localStorage.setItem(key,JSON.stringify(settings));}catch{}
  }
  apply();
  const host=element('div',null,document.body);
  if(tool==='workshop')element('style','body.en-outil > [data-grok-host]{display:none}',document.head);
  host.setAttribute('data-grok-host','');
  host.style.cssText='position:fixed;width:0;height:0;z-index:2147483646';
  const shadow=host.attachShadow({mode:'open'});
  element('style',`
    dialog{max-height:92dvh;overflow:auto;box-sizing:border-box;width:min(440px,94vw);padding:26px;border:1px solid #435052;border-top:3px solid var(--accent);
      background:#131c20;color:#eff5ef;border-radius:10px;font:15px/1.4 system-ui;box-shadow:0 22px 85px #0008;text-align:left;color-scheme:dark}
    :host([data-welcome]) .touch{display:none}
    .actions button.next{border-color:var(--accent)}
    .actions button.next::after{content:var(--next,"Next");float:right;color:var(--accent);margin-left:8px;font-size:.85em}
    dialog::backdrop{background:#051218a8}
    .folders-box{margin:12px 0;border:1px solid #2b3a3d;border-radius:8px;padding:10px 12px;background:#0d1519}
    .folders-box summary{cursor:pointer;font-weight:600;color:#eff5ef;list-style:none}
    .folders-box summary::before{content:'▸ ';color:var(--accent)}
    .folders-box[open] summary::before{content:'▾ '}
    .folder-note{margin:6px 0 10px;font-size:12.5px;color:#9eb3b8}
    .folder-row{padding:8px 0;border-top:1px solid #202e31}
    .folder-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px}
    .folder-head strong{font-size:13.5px;color:#eff5ef}
    .folder-badge{font-size:11px;padding:2px 7px;border-radius:999px;background:#1f3034;color:#cde4dc}
    .folder-badge.custom{background:#3a2f18;color:#f5d08a}
    .folder-input{width:100%;box-sizing:border-box;background:#091013;color:#e5f0eb;border:1px solid #2e4044;border-radius:6px;padding:5px 8px;font:12px/1.3 ui-monospace,monospace}
    .folder-btns{display:flex;gap:6px;margin-top:5px}
    .folder-btns button{width:auto;margin:0;padding:4px 9px;font-size:12px}
    .folder-msg{margin:6px 0 0;font-size:12px;color:#f5b48a;min-height:1em}
    dialog.library{width:min(780px,94vw)}
    .library .actions{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr));gap:8px}
    .library .actions button{margin:0}
    .tool{font:600 12px system-ui;text-transform:uppercase;letter-spacing:.15em;color:var(--accent)}
    h2{font-size:26px;line-height:1.2;margin:8px 0 22px}
    label,button{display:flex;align-items:center;justify-content:space-between;min-height:44px;gap:12px}
    label{border-bottom:1px solid #344146;padding:4px 0}
    input{accent-color:var(--accent);max-width:40%}
    input[type=checkbox]{width:19px;height:19px}
    button{font:inherit;cursor:pointer;color:inherit;background:#233035;border:0;border-radius:5px;width:100%;padding:10px 14px;margin:5px 0}
    button:hover,button:focus-visible{background:#304347;outline:2px solid var(--accent)}
    p{font-size:13px;color:#b8c9cb}
    [hidden]{display:none!important}
    .raccourci{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:42px;text-align:left;font-size:14px}
    div.raccourci{padding:6px 14px;margin:5px 0;border-bottom:1px solid #344146}
    kbd{font:600 13px system-ui;white-space:nowrap;border:1px solid #71817e;border-radius:5px;padding:3px 7px;color:#fff}
    .resume{background:var(--accent);color:#102124;font-weight:bold;justify-content:center;margin:20px 0 0}
    summary{cursor:pointer;min-height:44px;line-height:44px;color:var(--accent)}
    .touch{position:fixed;right:max(10px,env(safe-area-inset-right));bottom:max(10px,env(safe-area-inset-bottom));display:flex;gap:5px}
    .touch button{background:#14212bea;width:auto;font-size:13px;min-height:44px;padding:8px 12px}
    @media(max-width:540px){dialog{padding:16px}.library .actions{grid-template-columns:1fr}}
    .resume:hover,.resume:focus-visible{background:#fff}
  `,shadow);
  const panel=element('dialog',null,shadow);
  panel.style.setProperty('--accent',script.dataset.accent||'#92e4ce');
  panel.setAttribute('aria-labelledby','heading');
  const available=button=>button && !button.matches(':disabled,[aria-disabled="true"]') &&
    !button.closest('[inert],[hidden],[aria-hidden="true"]') && button.getClientRects().length &&
    getComputedStyle(button).visibility==='visible';
  // Resolve each time. Some tool panels are generated after a project is opened.
  function defaults(){
    const actions=[];
    for(const button of document.querySelectorAll('[data-grok-action]')){
      if(!available(button))continue;
      const action={id:button.id,label:button.dataset.grokAction,run:()=>button.click()};
      if(button.hasAttribute('data-grok-primary'))actions.unshift(action);
      else actions.push(action);
    }
    return actions;
  }
  function volumeControl(){
    const volume=document.querySelector('input[type="range"][data-grok-volume]');
    if(!volume)return;
    return {
      get:()=>Number(volume.value)/100,
      set:v=>{
        volume.value=String(Math.round(v*100));
        volume.dispatchEvent(new Event('input',{bubbles:true}));
      }
    };
  }
  let recipes=[];
  const options={actions:defaults};
  const close=()=>panel.close();
  panel.addEventListener('close',()=>{listening=null;options.onClose?.();});
  function button(label,action,parent=panel){
    const b=element('button',label,parent);
    b.type='button';
    b.onclick=action;
    return b;
  }
  function toggle(text,name){
    const label=element('label',tr(text),panel),box=element('input',null,label);
    box.type='checkbox';box.checked=!!settings[name];
    box.onchange=()=>{settings[name]=box.checked;apply(true);};
    return box;
  }
  // Only show inputs supported by the scene. Preferences belong to this
  // experience even when several tools share the same browser origin.
  const camera={mouse:1,stick:1,invertY:false};
  function configure(config){
    Object.assign(options,config);
    if(!config.camera)return;
    for(const id of ['mouse','stick']){
      const source=config.camera[id];
      if(!source)continue;
      const pref=id+'Sensitivity';
      let value=settings[pref];
      if(value==null&&typeof source==='string'){
        try{value=Number(localStorage.getItem(source));}catch{}
      }
      camera[id]=Number.isFinite(value)&&value>=.1&&value<=3?value:1;
      settings[pref]=camera[id];
    }
    camera.invertY=!!settings.invertY;
    apply(true);
  }
  function cameraControls(){
    for(const id of ['mouse','stick']){
      if(!options.camera[id])continue;
      const label=element('label',tr(id==='mouse'?'Mouse sensitivity':'Stick sensitivity'),panel);
      const slider=element('input',null,label);
      slider.type='range';slider.min=10;slider.max=300;slider.value=Math.round(camera[id]*100);
      const output=element('output',slider.value+'%',label);
      slider.oninput=()=>{
        output.textContent=slider.value+'%';
        settings[id+'Sensitivity']=camera[id]=Number(slider.value)/100;
        apply(true);
      };
    }
    if(options.camera.vertical){
      toggle('Invert vertical look','invertY').addEventListener('change',()=>camera.invertY=settings.invertY);
    }
  }
  // The host owns the window or frame. Never terminate the studio server
  // just because one user is leaving a tool.
  function quit(){
    if(options.quit)return options.quit();
    if(window.parent!==window){
      window.parent.postMessage({type:'grok:quit'},location.origin);
      return;
    }
    window.close();
    // Ordinary browser tabs may refuse close(). Return to the owning library.
    if(location.protocol!=='file:'){
      if(location.pathname!=='/')location.replace('/');
      else if(history.length>1)history.back();
      else location.replace('about:blank');
    }
  }
  window.addEventListener('message',event=>{
    if(event.origin!==location.origin||event.data?.type!=='grok:quit')return;
    const frame=Array.from(document.querySelectorAll('iframe')).find(f=>f.contentWindow===event.source);
    if(!frame)return;
    if(options.quitFrame)return options.quitFrame(frame);
    const modal=frame.closest('dialog');
    if(modal?.open)modal.close();
    else quit();
  });
  let currentContext, refreshing=false;
  function open(context){
    if(panel.open&&!refreshing)return false;
    const actions=context?[...options.actions()]:[];
    if(context&&!actions.length){
      for(const control of document.querySelectorAll('button:not([disabled]),a[href]')){
        const label=control.getAttribute('aria-label')||control.textContent.trim();
        if(label&&available(control))actions.push({label,run:()=>control.click()});
      }
      if(!actions.length)actions.push({label:tr('Settings'),run:()=>open(false)});
    }
    if(context){
      for(const control of document.querySelectorAll('[data-grok-recipe]:not(:disabled)')){
        actions.push({label:control.dataset.grokRecipe,run:()=>control.click()});
      }
      actions.push(...recipes);
    }
    if(!context){window.dispatchEvent(new Event('grok:before-settings'));options.onSettings?.();}
    currentContext=context;
    panel.classList.toggle('library',actions.length>8);
    panel.replaceChildren();
    if(tool==='workshop'){panel.lang=enFrancais()?'fr':'en';panel.style.setProperty('--next',JSON.stringify(tr('Next')));}
    element('div',title,panel).className='tool';
    element('h2',context?(tr(options.context)||tr('Quick actions')):tr('Settings'),panel).id='heading';
    if(context){
      const guide=window.GrokExperience?.welcome;
      const suggested=guide?.suggest(actions);
      if(guide)element('p',guide.steps,panel);
      else if(tool==='soulforge'&&actions.some(a=>a.id==='identity'))element('p',tr('Identity · Appearance · Voice · Check readiness'),panel);
      const list=element('div',null,panel);
      list.className='actions';
      for(const {id,label,run} of actions){
        const action=button(label,()=>{close();run();},list);
        if(id&&id===suggested){
          action.classList.add('next');
          action.setAttribute('aria-current','step');
        }
      }
      if(afficherRaccourcis())element('p',nomTouche(assigned('KeyE'))+'   '+(enFrancais()?'Sélectionner':'Select')+'   /   '+nomTouche(assigned('Escape'))+'   '+tr('Close'),panel);
    }else{
      const welcome=window.GrokExperience?.welcome;
      if(welcome&&!welcome.dialog.open)button(tr('Home'),()=>{close();welcome.show(true);});
      if(document.fullscreenEnabled)button(tr(document.fullscreenElement?'Exit full screen':'Enter full screen'),async()=>{
        try{
          if(document.fullscreenElement)await document.exitFullscreen();
          else await document.documentElement.requestFullscreen();
          close();
        }catch{element('p',tr('Full screen is unavailable in this window.'),panel);}
      });
      const music=options.music||volumeControl();
      if(music){
        const label=element('label',tr('Music volume'),panel);
        const slider=element('input',null,label);
        slider.type='range';slider.min=0;slider.max=100;slider.value=Math.round(music.get()*100);
        const value=element('output',slider.value+'%',label);
        slider.oninput=()=>{value.textContent=slider.value+'%';music.set(Number(slider.value)/100);};
      }
      if(options.camera)cameraControls();
      options.controls?.(panel);
      toggle('Reduce interface motion','motion');
      toggle('High contrast keyboard focus','focus');
      keyboard();
      if(tool==='workshop'){
        const version=element('p',null,panel);
        version.className='workshop-version';version.hidden=true;
        fetch('/api/ping',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(d=>{
          if(d&&d.outil==='Accueil'&&typeof d.version==='string'){
            version.textContent='Workshop '+d.version+(enFrancais()?' · Aperçu précoce':' · Early preview');
            version.hidden=false;
          }
        }).catch(()=>{});
      }
      if(tool!=='workshop')element('p',tr(location.protocol==='file:'?'Offline changes stay in this window profile.':shared?'Keyboard bindings follow your Launcher profile. Other settings stay with this tool.':'Keyboard bindings are shared in this browser. Other settings stay with this tool.'),panel);
    }
    if(!context)button(tool==='workshop'&&window.Langue?tr('Quit'):document.documentElement.lang.startsWith('fr')?'Quitter':'Quit',quit).className='quit';
    button(tr(context?'Close':'Resume'),close).className='resume';
    if(!panel.open)panel.showModal();
    return true;
  }
  if(tool==='workshop')window.addEventListener('langue',()=>{
    if(!panel.open)return;
    const focused=shadow.activeElement;
    const buttons=Array.from(panel.querySelectorAll('button,input,select,summary'));
    const index=buttons.indexOf(focused);
    const expanded=!!panel.querySelector('details[open]');
    refreshing=true;
    try{open(currentContext);}finally{refreshing=false;}
    const details=panel.querySelector('details');
    if(details)details.open=expanded;
    const next=panel.querySelectorAll('button,input,select,summary')[index];
    if(next)next.focus({preventScroll:true});
  });
  function moveFocus(direction){
    const items=Array.from(panel.querySelectorAll('button:enabled,input:enabled,select:enabled'));
    const i=items.indexOf(shadow.activeElement);
    items[(i+direction+items.length)%items.length]?.focus();
  }
  function navigate(pad){
    if(!panel.open)return;
    const item=shadow.activeElement;
    if(pad.back||pad.options)return close();
    if(pad.up||pad.down)return moveFocus(pad.up?-1:1);
    if((pad.interact||pad.jump)&&item?.matches('button,input[type=checkbox]'))item.click();
    if((pad.left||pad.right)&&item?.matches('input[type=range]')){
      item.stepUp(pad.left?-5:5);
      item.dispatchEvent(new Event('input',{bubbles:true}));
    }
  }
  // Translate a physical key once, before the room or an editor sees it.
  // The action vocabulary is shared. Only keyboard bindings cross tools.
  const commands=tool==='workshop'?{
    Escape:'Settings',Tab:'Next control',KeyE:'Activate selection',
    ArrowUp:'Up',ArrowDown:'Down',ArrowLeft:'Left',ArrowRight:'Right'
  }:{
    Escape:'Settings',Tab:'Tool menu',KeyE:'Interact',KeyW:'Forward',KeyS:'Back',
    KeyA:'Left',KeyD:'Right',ShiftLeft:'Run',ShiftRight:'Run (alternate)',Space:'Jump / Play',
    KeyR:'Restart',ArrowUp:'Up',ArrowDown:'Down',ArrowLeft:'Previous',ArrowRight:'Next',
    KeyC:'Camera',KeyH:'Guide',KeyF:'Focus / Mark issue',KeyP:'Mark spawn',KeyJ:'Journal',KeyQ:'Change mode / Cycle trade',
    F5:'Quick save',F9:'Quick load'
  };
  let autresTouches={};
  const storage='grok.keyboard.v1';
  const origin=location.href==='about:srcdoc'?window.parent.location:location;
  const shared=['127.0.0.1','localhost','[::1]'].includes(origin.hostname)&&origin.protocol==='http:';
  const valid=code=>/^(Key[A-Z]|Digit[0-9]|F(?:[1-9]|1[0-2])|Arrow(?:Up|Down|Left|Right)|Tab|Escape|Space|ShiftLeft|ShiftRight|Minus|Equal|Comma|Period|BracketLeft|BracketRight|Slash|Backslash|Semicolon|Quote|Backquote)$/.test(code);
  const label=code=>code.replace(/^(Key|Digit)/,'');
  let bindings={},listening,revision=0,pending=Promise.resolve();
  const assigned=code=>bindings[code]||code;
  function readKeys(data){
    if(!data||typeof data!=='object')return;
    const keys=Object.keys(commands).map(k=>data[k]??k);
    if(keys.every(valid)&&new Set(keys).size===keys.length){
      bindings=Object.fromEntries(Object.keys(commands).map((k,i)=>[k,keys[i]]));
      if(tool==='workshop')autresTouches=Object.fromEntries(Object.entries(data).filter(([k,v])=>!Object.hasOwn(commands,k)&&typeof v==='string'));
    }
  }
  try{
    const preset=script.dataset.keyboard;
    readKeys(JSON.parse(localStorage.getItem(storage)||(preset?decodeURIComponent(preset):'{}')));
  }catch{}
  window.addEventListener('storage',e=>{
    if(e.key===storage&&!shared)try{readKeys(JSON.parse(e.newValue));}catch{}
  });
  const endpoint='/api/grok-keyboard';
  async function refreshKeys(){
    if(!shared)return;
    const version=revision;
    try{
      await pending;
      const response=await fetch(endpoint,{cache:'no-store'});
      if(!response.ok)return;
      const data=await response.json();
      if(version===revision&&!listening)readKeys(data);
    }catch{}
  }
  refreshKeys();
  window.addEventListener('focus',refreshKeys);
  function saveKeys(status){
    revision++;
    const data=JSON.stringify(tool==='workshop'?{...autresTouches,...bindings}:bindings);
    try{localStorage.setItem(storage,data);}catch{status.textContent=tr('Only available until this window closes.');}
    if(shared)pending=pending.then(async()=>{
      const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json','X-Grok-Keyboard':'save'},body:data});
      if(!response.ok)throw Error();
    }).catch(()=>{status.textContent=tr('Saved in this window only. Check the Launcher connection.');});
  }
  function nomTouche(code){
    if(tool!=='workshop')return label(code);
    const fr=enFrancais();
    const noms={Escape:fr?'Échap':'Esc',Tab:'Tab',Enter:fr?'Entrée':'Enter',Space:fr?'Espace':'Space',
      ShiftLeft:fr?'Maj gauche':'Left Shift',ShiftRight:fr?'Maj droite':'Right Shift',
      ArrowUp:'↑',ArrowDown:'↓',ArrowLeft:'←',ArrowRight:'→',Minus:'−',Equal:'=',Comma:',',Period:'.',
      Slash:'/',Semicolon:';',Quote:"'",BracketLeft:'[',BracketRight:']',
      Backquote:String.fromCharCode(96),Backslash:String.fromCharCode(92)};
    return noms[code]||label(code);
  }
  const tactile=window.matchMedia?.('(hover: none) and (pointer: coarse)');
  let clavierDetecte=false;
  const afficherRaccourcis=()=>tool!=='workshop'||!tactile?.matches||clavierDetecte;
  if(tool==='workshop')window.addEventListener('keydown',e=>{
    if(tactile?.matches&&e.isTrusted&&!e.isComposing&&['Tab','Escape','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key))clavierDetecte=true;
  },true);

  function raccourcisWorkshop(){
    if(!afficherRaccourcis())return;
    const fr=enFrancais(),t=(f,e)=>fr?f:e;
    const group=element('details',null,panel);
    element('summary',t('Raccourcis clavier','Keyboard shortcuts'),group);
    const status=element('p',t('Sélectionne un raccourci modifiable pour changer sa touche.','Select an editable shortcut to change its key.'),group);
    const descriptions={
      Escape:['Fermer le panneau ou ouvrir les réglages','Close the panel or open settings'],
      Tab:['Passer à la commande suivante','Move to the next control'],
      KeyE:['Activer l’objet ou la commande sélectionnée','Activate the selected object or control'],
      ArrowUp:['Déplacer le bureau vers le haut ou la commande précédente','Move up in the office or to the previous control'],
      ArrowDown:['Déplacer le bureau vers le bas ou la commande suivante','Move down in the office or to the next control'],
      ArrowLeft:['Déplacer le bureau vers la gauche','Move left in the office'],
      ArrowRight:['Déplacer le bureau vers la droite','Move right in the office']
    };
    const description=k=>descriptions[k][fr?0:1];
    const rows=new Map();
    const list=element('div',null,group);
    function row(b,text,key){
      b.replaceChildren();
      b.classList.add('raccourci');
      element('span',text,b);
      element('kbd',key,b);
    }
    function fixed(text,key){
      const r=element('div',null,list);
      row(r,text,key);
      return r;
    }
    let previous;
    for(const k of Object.keys(commands)){
      const b=button('',()=>{
        redraw();row(b,description(k),t('Appuie sur une touche','Press a key'));
        listening=code=>{
          if(!valid(code)){status.textContent=t('Choisis une lettre, un chiffre, une flèche, une touche de fonction ou une touche standard.','Choose a letter, number, arrow, function key or standard key.');return;}
          const other=Object.keys(commands).find(id=>assigned(id)===code);
          const external=Object.keys(autresTouches).find(id=>autresTouches[id]===code);
          if(other&&other!==k)bindings[other]=assigned(k);
          else if(!other&&external)autresTouches[external]=assigned(k);
          bindings[k]=code;
          status.textContent=other&&other!==k?t('Échangé avec : ','Swapped with: ')+description(other)+'.':t('Touche attribuée.','Key assigned.');
          redraw();saveKeys(status);
        };
      },list);
      rows.set(k,b);
      if(k==='Tab')previous=fixed(t('Passer à la commande précédente','Move to the previous control'),t('Maj + Tab','Shift + Tab'));
    }
    function redraw(){
      listening=null;
      for(const [k,b] of rows)row(b,description(k),nomTouche(assigned(k)));
      if(previous)previous.hidden=assigned('Tab')!=='Tab';
    }
    fixed(t('Activer l’objet ou le bouton sélectionné','Activate the selected object or button'),t('Entrée / Espace','Enter / Space'));
    fixed(t('Agrandir le bureau','Zoom in on the office'),'+ / =');
    fixed(t('Réduire le bureau','Zoom out of the office'),'−');
    fixed(t('Rétablir la vue d’ensemble','Reset to the overview'),'0');
    if(window.SpeechRecognition||window.webkitSpeechRecognition)
      fixed(t('Dicter dans un champ de texte (maintenir)','Dictate into a text field (hold)'),t('Ctrl + Espace','Ctrl + Space'));
    button(t('Rétablir les touches par défaut','Restore default keys'),()=>{
      const universe=[...Object.keys(commands),...Object.keys(autresTouches)];
      const old=Object.fromEntries(universe.map(k=>[k,Object.hasOwn(commands,k)?assigned(k):autresTouches[k]]));
      const next=Object.fromEntries(Object.keys(commands).map(k=>[k,k]));
      const used=new Set(Object.values(next)),displaced=[];
      for(const k of Object.keys(autresTouches)){
        const value=autresTouches[k];
        if(!used.has(value)){next[k]=value;used.add(value);}else displaced.push(k);
      }
      const free=[...new Set([...Object.values(old),...universe])].filter(k=>!used.has(k));
      for(const k of displaced)next[k]=free.shift();
      bindings=Object.fromEntries(Object.keys(commands).map(k=>[k,next[k]]));
      autresTouches=Object.fromEntries(Object.keys(autresTouches).map(k=>[k,next[k]]));
      redraw();status.textContent=t('Raccourcis par défaut rétablis.','Default shortcuts restored.');saveKeys(status);
    },group);
    group.ontoggle=()=>{if(!group.open)redraw();};
    redraw();
  }
  function keyboard(){
    if(tool==='workshop')return raccourcisWorkshop();
    const group=element('details',null,panel);
    element('summary',tr('Keyboard controls'),group);
    const status=element('p',tr('Select an action, then press a key. Used keys swap actions. Each tool uses only the actions it supports.'),group);
    const rows=new Map();
    function redraw(){
      listening=null;
      for(const [k,b] of rows)b.textContent=tr(commands[k])+'   ·   '+label(assigned(k));
    }
    for(const k of Object.keys(commands)){
      const b=button('',()=>{
        redraw();b.textContent=tr(commands[k])+'   ·   '+tr('Press a key');
        listening=code=>{
          if(!valid(code)){status.textContent=tr('Choose a letter, number, arrow, function key or standard game key.');return;}
          const other=Object.keys(commands).find(id=>assigned(id)===code);
          if(other&&other!==k)bindings[other]=assigned(k);
          bindings[k]=code;
          status.textContent=other&&other!==k?tr('Swapped with ')+tr(commands[other])+'.':tr('Key assigned.');
          redraw();saveKeys(status);
        };
      },group);
      rows.set(k,b);
    }
    button(tr('Restore default keys'),()=>{bindings={};redraw();status.textContent=tr('Defaults restored.');saveKeys(status);},group);
    group.ontoggle=()=>{if(!group.open)redraw();};
    redraw();
  }
  const editable=t=>t?.isContentEditable||t?.closest?.('input,textarea,select,[role="textbox"]');
  const held=new Map();
  function translate(e){
    const code=e.code||e.key,up=e.type==='keyup';
    if(listening&&!up){
      e.preventDefault();e.stopImmediatePropagation();
      if(!e.repeat&&!e.ctrlKey&&!e.metaKey&&!e.altKey)listening(code);
      return;
    }
    let logical=held.get(code);
    if(up)held.delete(code);
    if(!logical){
      if(e.isComposing||e.ctrlKey||e.altKey||e.metaKey)return;
      logical=Object.keys(commands).find(k=>assigned(k)===code);
      if(!logical&&!Object.hasOwn(commands,code))return;
      if(editable(e.composedPath()[0])&&logical!=='Escape'&&code!=='Escape')return;
      logical??='Unbound';
      if(!up)held.set(code,logical);
    }
    if(logical===code)return;
    if(logical==='Unbound'){
      e.stopImmediatePropagation();
      if(code==='Escape')e.preventDefault();
      return;
    }
    const key=logical.startsWith('Key')?logical.slice(3).toLowerCase():logical==='Space'?' ':logical;
    Object.defineProperties(e,{key:{value:key},code:{value:logical}});
    if(!up)e.preventDefault();
  }
  window.addEventListener('blur',()=>held.clear());
  window.addEventListener('keyup',translate,true);
  const context=()=>options.onContext?options.onContext():open(true);
  const remoteLauncher=tool==='launcher'&&!['127.0.0.1','localhost','[::1]'].includes(location.hostname);
  if(tool!=='workshop'&&!remoteLauncher&&window.matchMedia?.('(pointer: coarse)').matches){
    const dock=element('div',null,shadow);dock.className='touch';
    button('Tools',context,dock);
    button('Settings',()=>open(false),dock);
  }
  window.GrokExperience={reduced:()=>settings.motion,menuOpen:()=>panel.open,configure,camera,navigate,settings:()=>open(false),context,assigned,
    addRecipes:items=>{recipes=items;}};
  const path=location.pathname;
  const entry=/^\/(?:m\/[a-z-]+|desk\/storyroom|outil\/[a-z-]+)\/$/.test(path)||
    (path==='/'&&['workshop','tricatalogue'].includes(tool));
  if(tool==='workshop')window.workshopAccueil?.register();
  else if(entry&&!location.search&&!location.hash&&!['soulforge','projectmanager'].includes(tool)){
    const welcome=document.createElement('script');
    welcome.src='/Launcher/Interface/entrance/home.js';
    welcome.dataset.tool=tool;
    document.head.append(welcome);
  }
  if(location.pathname==='/m/'+tool+'/'){
    const menu=document.createElement('script');
    menu.src='/api/craft-menu/'+tool+'.js';
    document.head.append(menu);
  }
  window.addEventListener('keydown',event=>{
    if(event.defaultPrevented||event.isComposing||event.altKey||event.ctrlKey||event.metaKey)return;
    translate(event);
    if(event.cancelBubble)return;
    const k=event.key;
    if(panel.open){
      if(k==='Escape'){event.preventDefault();if(!event.repeat)close();}
      else if(k.startsWith('Arrow')&&panel.querySelector('.actions')){
        const buttons=Array.from(panel.querySelectorAll('.actions button'));
        const columns=buttons.filter(b=>b.offsetTop===buttons[0].offsetTop).length;
        const step={ArrowRight:1,ArrowLeft:-1,ArrowDown:columns,ArrowUp:-columns}[k];
        const index=buttons.indexOf(shadow.activeElement);
        if(step)buttons[index<0?0:(index+step+buttons.length)%buttons.length].focus();
        event.preventDefault();
      }
      else if((k==='ArrowUp'||k==='ArrowDown')&&!panel.querySelector('.actions')){
        moveFocus(k==='ArrowUp'?-1:1);
        event.preventDefault();
      }
      else if(k.toLowerCase()==='e'&&shadow.activeElement?.matches('button,input[type=checkbox]')){
        event.preventDefault();if(!event.repeat)shadow.activeElement.click();
      }
      event.stopImmediatePropagation();
      return;
    }
    if(k==='Escape'){
      event.preventDefault();event.stopImmediatePropagation();
      if(!event.repeat)open(false);
      return;
    }
    const welcome=window.GrokExperience.welcome;
    if(welcome?.dialog.open){
      event.stopImmediatePropagation();
      if(tool==='workshop'&&k==='Tab'){
        // Keep normal keyboard navigation inside the initial welcome.
        return;
      }
      else if(k==='Tab'&&!event.shiftKey){
        event.preventDefault();
        if(!event.repeat){welcome.leave();context();}
      }else if(k.toLowerCase()==='e'&&!event.repeat){
        event.preventDefault();welcome.dialog.getRootNode().activeElement?.click();
      }else if(k.startsWith('Arrow')){
        event.preventDefault();
        welcome.move(/Up|Left/.test(k)?-1:1);
      }
      return;
    }
    if(event.repeat||(event.shiftKey&&!(event.code==='Tab'&&assigned('Tab').startsWith('Shift'))))return;
    if(k==='Tab'&&options.onContext&&!editable(event.composedPath()[0])){
      event.preventDefault();event.stopImmediatePropagation();context();return;
    }
    if(document.querySelector('dialog[open]')||options.blocked?.())return;
    const target=event.composedPath()[0];
    if(target.isContentEditable||target.closest?.('input,textarea,select,[role="textbox"]'))return;
    if(k==='Tab'){
      if(!open(true))return;
    }else if((k==='F5'&&options.quickSave)||(k==='F9'&&options.quickLoad)){
      (k==='F5'?options.quickSave:options.quickLoad)();
    }else if(k.toLowerCase()==='e'&&target.matches?.('button:enabled,[data-action],[data-outil],[data-local],[data-bot]')&&available(target))target.click();
    else return;
    event.preventDefault();
    event.stopImmediatePropagation();
  },true);
})();
