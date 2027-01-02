'use strict';
(()=>{
  const serveur=typeof document==='undefined';
  const tool=serveur?'workshop':document.currentScript.dataset.tool;
  // The first choice enters the real editor. Never start a new document over a draft.
  const crafts={
    workshop:['Workshop','Enter the workshop','Plan · Assign · Follow progress','#ffbf80','studio'],
    garage:['Garage','Choose a vehicle','Chassis · Bodywork · Pilot fit','#ff7350','race','#switchVehicle','chassisTab shapeTab pilotTab kitTab'],
    crazythreads:['Crazy Threads','Enter the fitting room','Fit · Tailor · Try on','#ffb6c8','silk','#t_mann','t_mann t_couture t_garde'],
    voiceforge:['Voice Forge','Enter the studio','Shape a voice · Record · Listen','#ffcd88','studio',null,'vfDesign vfLive vfAuditions'],
    fabrication:['Fabrication','Open the workbench','Select an object · Inspect · Refine','#ffc371','precision',null,'library wire spin'],
    effects:['Effects','Preview an effect','Play · Compare · Fine-tune','#d6a6ff','arcane',null,'play compare'],
    jukebox:['Jukebox','Browse music','Choose · Listen · Loop','#ffa9bd','vinyl','[data-s="biblio"]','bPlay bBoucle'],
    artdirector:['Art Director','Describe a look','Brief · Light · Compare','#ffb193','silk','#idea','explore lighting tonal openLooks'],
    leveldesign:['Level Design','Open the map','Plan · Walk · Refine','#9be6d2','land','#plan','startBrief plan tour orbit'],
    logic:['Logic','Open the studio','Define rules · Rehearse · Inspect','#70ebf3','precision',null,'production sources jump technical'],
    storyroom:['Story Room','Name the scene','Scene · Beats · Rehearsal','#ffd494','land','section input','go'],
    tricatalogue:['Tri Catalogue','Browse assets','Inspect · Tag · Review','#a4e5c5','land',null,'openGLB openReviews'],
    perfectmotion:['Perfect Motion','Enter the room','Move · Adjust · Replay','#ffb260','race']
  };
  if(!Object.hasOwn(crafts,tool))return;
  const [name,start,steps,color,style,target,route='']=crafts[tool];
  function controllerInitial(resoudre, configLangue) {
    const host = document.querySelector('[data-grok-welcome="workshop"]');
    if (!host) return;
    if (location.search || location.hash) { host.remove(); return; }
    const root = host.shadowRoot, dialog = root.querySelector('dialog');
    const welcomeImage = new Image();
    welcomeImage.src = root.querySelector('.art').style.backgroundImage.slice(5,-2);
    const revealWelcome = () => dialog.classList.add('image-prete');
    welcomeImage.decode().then(revealWelcome, revealWelcome);
    const find = s => root.querySelector(s), indicator = find('.waiting');
    let waiting = false, closing = false, locked = [], settingsPending = false;
    const french = () => {
      if (window.Langue) return window.Langue.code === 'fr';
      let local = null;
      try { local = localStorage.getItem('atelier_langue'); } catch {}
      return resoudre(Object.assign({}, configLangue, {
        local,
        navigateur: (navigator.languages && navigator.languages[0]) || navigator.language || ''
      })) === 'fr';
    };
    function traduireAccueil() {
      const fr = french();
      dialog.lang = fr ? 'fr' : 'en';
      root.querySelector('.start span').textContent = fr ? 'Entrer dans le Workshop' : 'Enter the workshop';
      root.querySelector('main > p').textContent = fr ? 'Planifier · Assigner · Suivre la progression' : 'Plan · Assign · Follow progress';
      root.querySelector('.resume').textContent = fr ? 'Reprendre' : 'Resume';
    const version = root.querySelector('.version');
    if (version) {
      const numero = version.textContent.split(' ')[1];
      version.textContent = 'Workshop ' + numero + (fr ? ' · Aperçu précoce' : ' · Early preview');
    }
      const settings = root.querySelector('.settings');
      settings.setAttribute('aria-label', fr ? 'Réglages' : 'Settings');
      settings.title = fr ? 'Réglages' : 'Settings';
    }
    traduireAccueil();
    function lock(on) {
      if (on) {
        for (const el of document.body.children) {
          if (el === host || el.matches('[data-grok-host],script,style,link')) continue;
          if (!el.inert) { el.inert = true; locked.push(el); }
        }
      } else {
        for (const el of locked) el.inert = false;
        locked = [];
      }
    }
    function mark(on) {
      const h = document.querySelector('[data-grok-host]');
      if (h) h.toggleAttribute('data-welcome', on);
    }
    function finish() {
      waiting = false; closing = false;
      if (root.activeElement) root.activeElement.blur();
      dialog.close();
      host.hidden = true;
      host.style.opacity = '';
      indicator.hidden = true;
      find('.start').removeAttribute('aria-busy');
      lock(false); mark(false);
    }
    function cross() {
      if (!dialog.open || !waiting || closing || !window.workshopSceneEstPrete) return;
      closing = true;
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches || window.GrokExperience?.reduced();
      if (reduced) { finish(); return; }
      host.style.opacity = '0';
      setTimeout(() => {
        if (window.workshopSceneEstPrete) finish();
        else { closing = false; host.style.opacity = ''; indicator.hidden = false; }
      }, 220);
    }
    function enter() {
      if (!dialog.open || closing) return;
      waiting = true;
      if (window.workshopSceneEstPrete) { cross(); return; }
      indicator.hidden = false;
      indicator.textContent = french() ? 'Préparation du Workshop…' : 'Preparing the Workshop…';
      find('.start').setAttribute('aria-busy', 'true');
      window.reessayerSceneWorkshop?.();
    }
    function show(returning) {
      closing = false; waiting = false;
      traduireAccueil();
      host.style.opacity = ''; host.hidden = false;
      indicator.hidden = true;
      find('.resume').hidden = !returning;
      if (!dialog.open) dialog.setAttribute('open', '');
      lock(true); mark(true);
      find('.start').focus({preventScroll:true});
      majTuto();
    }
    const tuto = find('.tuto');
    function promptTexte() {
      const url = location.origin + '/agents';
      return french()
        ? 'Lis ' + url + ' (ou AGENTS.md), inscris-toi au Workshop en choisissant une apparence libre, puis prends les tâches ouvertes.'
        : 'Read ' + url + ' (or AGENTS.md), register in the Workshop with an available appearance, then pick up open tasks.';
    }
    function majTuto() {
      if (!tuto) return;
      fetch('/api/agents', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(d => {
        if (!d || !d.ok || (Array.isArray(d.employes) && d.employes.length > 0)) { tuto.hidden = true; return; }
        const fr = french();
        const phrase = promptTexte();
        find('.tuto-titre').textContent = fr ? "C'est installé. Dis à ton modèle d'IA :" : "It's installed. Tell your AI model:";
        find('.tuto-phrase').textContent = phrase;
        const btn = find('.tuto-copier');
        btn.textContent = fr ? 'Copier' : 'Copy';
        const libres = Array.isArray(d.apparencesLibres) ? d.apparencesLibres : [];
        find('.tuto-libres-lbl').textContent = fr
          ? 'Apparences libres (' + libres.length + '/12) :'
          : 'Available appearances (' + libres.length + '/12):';
        const grille = find('.tuto-grille');
        grille.innerHTML = libres.map(a => '<span class="tuto-puce" title="' + a + '"><img src="/assets/scene_' + a + '.webp" alt="' + a + '" loading="lazy"><span class="tuto-id">' + a + '</span></span>').join('');
        tuto.hidden = false;
        if (manualCopy) selectCopyText();
      }).catch(() => {});
    }
    let copyTimer, copySequence = 0, manualCopy = false;
    const copyMessage = document.createElement('div');
    copyMessage.className = 'tuto-repli';
    copyMessage.setAttribute('role', 'status');
    copyMessage.hidden = true;
    if (tuto) find('.tuto-boite').after(copyMessage);
    function selectCopyText() {
      copyMessage.hidden = false;
      copyMessage.textContent = french()
        ? 'Copie automatique impossible : sélectionne et copie ce texte avec Ctrl+C (⌘C sur Mac).'
        : 'Automatic copying is unavailable: select and copy this text with Ctrl+C (⌘C on Mac).';
      const range = document.createRange();
      range.selectNodeContents(find('.tuto-phrase'));
      const selection = typeof root.getSelection === 'function' ? root.getSelection() : window.getSelection();
      if (selection) { selection.removeAllRanges(); selection.addRange(range); }
    }
    if (tuto) {
      find('.tuto-copier').addEventListener('click', async e => {
        e.stopPropagation();
        const phrase = promptTexte(), btn = find('.tuto-copier');
        const sequence = ++copySequence;
        clearTimeout(copyTimer);
        let copied = false;
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(phrase);
            copied = true;
          } else {
            const previous = root.activeElement;
            const ta = document.createElement('textarea');
            ta.value = phrase;
            ta.setAttribute('readonly', '');
            ta.tabIndex = -1;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            dialog.appendChild(ta);
            try { ta.select(); copied = document.execCommand('copy') === true; }
            finally {
              ta.remove();
              if (previous && previous.isConnected) previous.focus({preventScroll:true});
            }
          }
        } catch { copied = false; }
        if (sequence !== copySequence) return;
        manualCopy = !copied;
        if (!copied) {
          find('.tuto-phrase').textContent = phrase;
          btn.textContent = french() ? 'Copier' : 'Copy';
          selectCopyText();
          return;
        }
        copyMessage.hidden = true;
        copyMessage.textContent = '';
        btn.textContent = french() ? 'Copié !' : 'Copied!';
        copyTimer = setTimeout(() => { btn.textContent = french() ? 'Copier' : 'Copy'; }, 1800);
      });
      majTuto();
      window.addEventListener('workshop:agents-maj', majTuto);
    }
    window.workshopTutoPrompt = promptTexte;
    function changerLangue() {
      clearTimeout(copyTimer);
      traduireAccueil();
      if (waiting && !indicator.hidden) indicator.textContent = french() ? 'Préparation du Workshop…' : 'Preparing the Workshop…';
      majTuto();
    }
    window.addEventListener('langue', changerLangue);
    window.addEventListener('storage', e => {
      if (!window.Langue && (e.key === 'atelier_langue' || e.key === null)) changerLangue();
    });
    window.addEventListener('languagechange', () => { if (!window.Langue) changerLangue(); });
    dialog.addEventListener('click', e => {
      if (e.target.closest('.settings, .tuto')) return;
      e.stopPropagation();
      enter();
    });
    find('.settings').addEventListener('click', e => {
      e.stopPropagation();
      if (window.GrokExperience) GrokExperience.settings();
      else settingsPending = true;
    });
    window.addEventListener('workshop:scene-prete', cross);
    window.addEventListener('workshop:scene-erreur', () => {
      indicator.hidden = false;
      indicator.textContent = french() ? 'Chargement interrompu. Touchez pour réessayer.' : 'Loading interrupted. Tap to try again.';
      find('.start').removeAttribute('aria-busy');
      waiting = false;
    });
    window.addEventListener('keydown', e => {
      if (!dialog.open) return;
      if (window.GrokExperience) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault(); e.stopImmediatePropagation(); enter();
      }
    }, true);
    function register() {
      if (!window.GrokExperience) return;
      GrokExperience.welcome = {dialog, leave:enter, show,
        get steps(){return find('main > p').textContent;},
        move(direction) {
          const buttons=Array.from(dialog.querySelectorAll('button:not([hidden])'));
          const i=buttons.indexOf(root.activeElement);
          buttons[(i+direction+buttons.length)%buttons.length].focus();
        },
        suggest(){return undefined;},
        navigate(pad) {
          if(pad.options||pad.back)GrokExperience.settings();
          else if(pad.jump||pad.interact)enter();
        }
      };
      mark(dialog.open);
      if(settingsPending){settingsPending=false;GrokExperience.settings();}
    }
    window.workshopAccueil = {register};
    document.addEventListener('DOMContentLoaded', () => {
      if (dialog.open) lock(true);
      register();
    }, {once:true});
  }
  if (serveur) {
    module.exports = function renderInitial() {
      const fs=require('node:fs'),path=require('node:path');
      const workshop=path.resolve(__dirname,'../../../Tools/Workshop');
      const LG=require(path.join(workshop,'Core','langue','serveur.js'));
      const {resoudre}=require(path.join(workshop,'Core','langue','langue.js'));
      const publique=fs.existsSync(path.join(workshop,'edition-publique.json'));
      const version=require(path.join(workshop,'Core','version.js'));
      const configLangue={publique,serveur:publique?LG.lireEnregistre():LG.lire(),langues:LG.codes()};
      const fr=LG.lire()==='fr';
      const css=fs.readFileSync(path.join(__dirname,'home.css'),'utf8');
      const image='data:image/webp;base64,'+fs.readFileSync(path.join(__dirname,'workshop.webp')).toString('base64');
      return '<div data-grok-welcome="workshop"><template shadowrootmode="open"><style>' + css +
        ':host{position:fixed;inset:0;z-index:2147483645;display:block;background:#080c13;transition:opacity .22s ease}' +
        ':host([hidden]){display:none}dialog{box-sizing:border-box;cursor:pointer;transition:none;visibility:hidden}dialog.image-prete{visibility:visible}dialog:not(.reduced) main{animation:none}' +
        '.waiting{position:absolute;left:0;right:0;margin-top:14px;font:13px system-ui;color:#fff8ed;}' +
        '.waiting:before{content:"";display:inline-block;width:11px;height:11px;margin-right:8px;vertical-align:-1px;border:1.5px solid #ffffff40;border-top-color:#ffbf80;border-radius:50%;animation:waiting .8s linear infinite}' +
        '.version{position:absolute;left:0;right:0;bottom:16px;text-align:center;font:12px system-ui;color:#fff8ed;text-shadow:0 1px 3px #080c13;pointer-events:none;margin:0}' +
        '[hidden]{display:none!important}@keyframes waiting{to{transform:rotate(360deg)}}' +
        '@media(prefers-reduced-motion:reduce){.waiting:before{animation:none!important}}' +
        '.tuto{margin:18px auto 0;max-width:640px;padding:14px 16px;border-radius:14px;background:rgba(10,14,22,.82);backdrop-filter:blur(8px);border:1px solid rgba(255,191,128,.28);text-align:left;cursor:default;color:#fff4e2;font:13.5px/1.45 system-ui}' +
        '.tuto-titre{font-weight:600;margin:0 0 8px;font-size:14px;color:#ffbf80}' +
        '.tuto-boite{display:flex;gap:8px;align-items:center;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);border-radius:10px;padding:8px 10px}' +
        '.tuto-phrase{flex:1;font-family:ui-monospace,Consolas,monospace;font-size:12px;color:#fff;user-select:all;word-break:break-word}' +
        '.tuto-copier{flex:0 0 auto;padding:6px 12px;border-radius:8px;border:1px solid rgba(255,191,128,.55);background:rgba(255,191,128,.16);color:#ffdfba;font:600 12px system-ui;cursor:pointer}' +
        '.tuto-copier:hover{background:rgba(255,191,128,.28)}' +
        '.tuto-libres-lbl{margin:10px 0 6px;font-size:12px;color:rgba(255,244,226,.78)}' +
        '.tuto-grille{display:flex;flex-wrap:wrap;gap:6px}' +
        '.tuto-puce{display:inline-flex;align-items:center;gap:4px;padding:2px 6px 2px 3px;border-radius:999px;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.12);font-size:11px;color:#ffe6c8}' +
        '.tuto-puce img{width:22px;height:22px;object-fit:contain;border-radius:50%;background:rgba(0,0,0,.25)}' +
        '.tuto-id{font-family:ui-monospace,Consolas,monospace;font-size:11px;color:#ffe6c8}' +
        '</style><dialog open class="' + style + '" style="--ink:' + color + '" aria-labelledby="craft">' +
        '<div class="art" style="background-image:url(' + image + ')"></div>' +
        '<main><div class="mark" aria-hidden="true"><i></i></div><h1 id="craft">' + name + '</h1><p>' + (fr?'Planifier · Assigner · Suivre la progression':steps) + '</p>' +
        '<button class="start" autofocus><span>' + (fr?'Entrer dans le Workshop':start) + '</span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M2 12h19m-7-7 7 7-7 7"/></svg></button>' +
        '<button class="resume" hidden>' + (fr?'Reprendre':'Resume') + '</button><div class="waiting" role="status" aria-live="polite" hidden></div>' +
        '<section class="tuto" hidden aria-live="polite"><div class="tuto-titre"></div><div class="tuto-boite"><code class="tuto-phrase"></code><button type="button" class="tuto-copier"></button></div><div class="tuto-libres-lbl"></div><div class="tuto-grille"></div></section>' +
        '</main><div class="version">Workshop ' + version + (fr?' · Aperçu précoce':' · Early preview') + '</div>' +
        '<button class="settings" aria-label="' + (fr?'Réglages':'Settings') + '" title="' + (fr?'Réglages':'Settings') + '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M3 7h4m4 0h10M3 17h10m4 0h4"/><circle cx="9" cy="7" r="2.3"/><circle cx="15" cy="17" r="2.3"/></svg></button>' +
        '</dialog></template></div><script>(' + controllerInitial.toString() + ')(' + resoudre.toString() + ',' + JSON.stringify(configLangue) + ');<\/script>';
    };
    return;
  }
  const base=new URL('.',document.currentScript.src);
  if(tool==='workshop'){window.workshopAccueil?.register();return;}
  const host=document.createElement('div');
  host.dataset.grokWelcome=tool;
  const root=host.attachShadow({mode:'open'});
  root.innerHTML=`<link rel="stylesheet"><dialog aria-labelledby="craft">
    <div class="art"></div>
    <main><div class="mark" aria-hidden="true"><i></i></div>
    <h1 id="craft"></h1><p></p>
    <button class="start" autofocus><span></span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M2 12h19m-7-7 7 7-7 7"/></svg></button>
    <button class="resume" hidden>Resume</button></main>
    <button class="settings" aria-label="Settings" title="Settings"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M3 7h4m4 0h10M3 17h10m4 0h4"/><circle cx="9" cy="7" r="2.3"/><circle cx="15" cy="17" r="2.3"/></svg></button>
  </dialog>`;
  const find=s=>root.querySelector(s),dialog=find('dialog');
  dialog.className=style;
  dialog.style.setProperty('--ink',color);
  if(tool==='perfectmotion')dialog.classList.add('live');
  else find('.art').style.backgroundImage='url('+new URL(tool+'.webp',base)+')';
  find('h1').textContent=name;
  find('p').textContent=steps;
  find('.start span').textContent=start;
  find('.settings').onclick=()=>GrokExperience.settings();
  function leave(){
    dialog.close();
    document.querySelector('[data-grok-host]').removeAttribute('data-welcome');
  }
  function enter(){
    leave();
    const control=target&&document.querySelector(target);
    if(control?.matches('input,textarea'))control.focus();
    else if(control&&!control.disabled)control.click();
    else if(tool==='perfectmotion')document.querySelector('canvas')?.focus();
  }
  find('.start').onclick=enter;
  find('.resume').onclick=leave;
  dialog.oncancel=e=>{e.preventDefault();GrokExperience.settings();};
  const order=route.split(' ').filter(Boolean);
  let next=0;
  document.addEventListener('click',event=>{
    const index=order.indexOf(event.target.closest?.('button')?.id);
    if(index>=0)next=index+1;
  },true);
  function show(returning){
    let draft=false;
    try{
      const key={garage:'garage.vehicle.1',effects:'effects.studio.v1',storyroom:'grok.desk.storyroom'}[tool];
      if(key)draft=!!Object.keys(JSON.parse(localStorage.getItem(key))||{}).length;
    }catch{}
    find('.resume').hidden=!(returning||draft);
    if(tool==='storyroom'&&draft)find('.start span').textContent='Edit the scene';
    document.querySelector('[data-grok-host]').setAttribute('data-welcome','');
    dialog.classList.toggle('reduced',GrokExperience.reduced());
    dialog.showModal();
  }
  function move(direction){
    const buttons=Array.from(dialog.querySelectorAll('button:not([hidden])'));
    const i=buttons.indexOf(root.activeElement);
    buttons[(i+direction+buttons.length)%buttons.length].focus();
  }
  const sheet=find('link');
  sheet.onload=()=>{
    if(document.querySelector('dialog[open]')||document.body.classList.contains('en-outil'))return;
    GrokExperience.welcome={dialog,leave,show,steps,move,
      suggest(actions){return order.slice(next).find(id=>actions.some(a=>a.id===id));},
      navigate(pad){
        if(pad.options||pad.back)GrokExperience.settings();
        else if(pad.up||pad.down)move(pad.up?-1:1);
        else if(pad.jump||pad.interact)root.activeElement?.click();
      }
    };
    if(!GrokExperience.menuOpen())show(false);
  };
  sheet.href=new URL('home.css',base);
  document.body.append(host);
})();