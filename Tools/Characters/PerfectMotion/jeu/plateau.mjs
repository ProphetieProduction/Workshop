import { capture } from './performance.mjs';
import { creerDuo } from './duo.mjs';
import { creerVisage } from './visage.mjs';
import { creerTissu } from './tissu.mjs';
import { creerAppui } from './couches.mjs';
import { creerPrise, creerVoix, composerClip } from './prises.mjs';

// One session per body. The partner, garment, voice and draft all belong to this session.
export function creerPlateau(opts) {
  const { ctx, scene, perso, salle, panneau, T, rafraichir, retour, toast, charger, lire, libre, liberer } = opts;
  const { THREE } = ctx;
  const tr=(k,d)=>T('scene.'+k,null,d);
  // Lights and surface adjustments are confined to the preview.
  const lumiere = new THREE.PointLight(0xffead5, 3, 4, 2);
  const reflet = new THREE.PointLight(0xb9dbff, 2, 4, 2);
  scene.add(lumiere,reflet);
  const eclairage = (point,angle,h)=>{
    const cap = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),angle);
    lumiere.position.set(-0.65,0.5,0.84).multiplyScalar(h).applyQuaternion(cap).add(point);
    reflet.position.set(0.78,0.15,0.68).multiplyScalar(h).applyQuaternion(cap).add(point);
    lumiere.intensity=3.9*h*h;
    reflet.intensity=2.3*h*h;
  };
  const visage = creerVisage(THREE,perso), voix = creerVoix();
  let tissu, partenaire, duo, prise, enregistre=false, ferme=false, portrait=false;
  const say=(en,fr)=>globalThis.Langue?.code==='fr'?fr:en;
  let full,name='',saved=null,items=null;
  const refresh=async()=>{items=(await ctx.api('takes')).takes;};
  function openRecord(){
    section='record';
    refresh().then(()=>{if(!ferme&&section==='record'&&!travail)rafraichir();})
      .catch(e=>{resultat=e.message;if(!ferme)rafraichir();});
  }
  let expression='neutral', section='motions', travail=false, projet, prompt='', resultat='';
  let choisi = ctx.modeles.find(m=>m.article!==perso.article && m.article.endsWith('-base')) || ctx.modeles[0];
  const indicateur=document.createElement('div');
  indicateur.style.cssText='position:absolute;right:16px;top:16px;color:#ff967b;font-weight:bold;letter-spacing:.1em';
  panneau.parentNode.appendChild(indicateur);
  function arreter() { if(enregistre)full.sample(0,true);enregistre=false; indicateur.textContent=''; }
  function separer() {
    if (!duo) return;
    arreter(); duo.detruire(); duo=null;
    partenaire.mixer.stopAllAction();
    scene.remove(partenaire.racine); liberer(partenaire.modele); partenaire=null;
  }
  async function inviter() {
    if (!libre()) throw Error(tr('idle','Stand still first.'));
    const a = await charger(choisi);
    if (!a || ferme || !libre()) { if (a) liberer(a.modele); return; }
    const d = 0.26*(a.hauteur+perso.hauteur);
    const p = perso.racine.position, cap = perso.racine.rotation.y;
    const x=p.x+Math.sin(cap)*d, z=p.z+Math.cos(cap)*d, l=salle.limites;
    if (x<l.x0||x>l.x1||z<l.z0||z>l.z1||Math.abs(salle.hauteurSol(x,z)-p.y)>0.06||
        salle.colliders.some(c=>Math.hypot(x-c.x,z-c.z)<c.r+0.32)){
      liberer(a.modele); throw Error(tr('room','Face an open, level space.'));
    }
    a.racine.position.set(x,p.y,z); a.racine.rotation.y = cap + Math.PI;
    scene.add(a.racine); a.appui = creerAppui(THREE,a);
    a.mixer.clipAction(a.clips.idle).play();a.mixer.update(0);a.appui.appliquer('idle',0);
    a.racine.updateMatrixWorld(true);
    partenaire=a; duo=creerDuo(THREE,scene,perso,a); portrait=false;
  }
  function retirer() { duo?.retirer(); partenaire?.appui.retirer(); visage.retirer(); }
  function appliquer(dt, siegeY) {
    if (partenaire) {
      partenaire.mixer.update(dt); partenaire.appui.appliquer('idle',0); duo.appliquer(dt);
    }
    visage.appliquer(dt,expression,voix.amplitude(dt)); tissu?.appliquer(dt,siegeY);
    if (enregistre) {
      prise.ajouter(dt);full.sample(dt);
      indicateur.textContent='● REC  '+((prise.images-1)/30).toFixed(1)+' s';
      if (prise.images>=1801) arreter();
    }
  }
  function cadrer(cam){
    if (portrait && visage.disponible) {
      const point=visage.centre();
      eclairage(point,perso.racine.rotation.y,0.60);
      cam.position.copy(point).addScaledVector(visage.avant(),0.23*perso.hauteur);
      cam.lookAt(point); return true;
    }
    if (!partenaire) {
      const cible=perso.racine.position.clone();cible.y+=perso.hauteur*0.7;
      eclairage(cible,perso.racine.rotation.y,1.24);return false;
    }
    const h=Math.max(perso.hauteur,partenaire.hauteur);
    const cible=perso.racine.position.clone().lerp(partenaire.racine.position,0.5);
    cible.y+=0.56*h;
    eclairage(cible,perso.racine.rotation.y+Math.PI/2,1.5);
    cam.position.set(1.28*h,0.1*h,0.25*h).applyQuaternion(perso.racine.quaternion).add(cible);
    cam.lookAt(cible); return true;
  }
  function detruire(){
    scene.remove(lumiere,reflet); lumiere.dispose(); reflet.dispose();
    ferme=true; arreter(); separer(); voix.detruire(); visage.detruire(); tissu?.detruire(); indicateur.remove();
  }
  async function action(fn) {
    if (travail) return;
    travail=true; resultat=''; rafraichir();
    try { await fn(); } catch(e){ if (!ferme) resultat='⚠ '+e.message; }
    finally { travail=false; if (!ferme) rafraichir(); }
  }
  function menu({ajouter,bouton,ligne}) {
    const onglets=ligne();
    const btn=(parent,id,lib,fn,actif)=>{
      const b=bouton(parent,lib,fn,actif); b.dataset.motion=id; return b;
    };
    for (const [id,nom] of [['motions','Motions'],['scene','Partner & wardrobe'],['face','Face & voice'],['ai','Compose'],['record','Genesis']]){
      btn(onglets,id,id==='record'?say('Takes','Prises'):tr(id,nom),()=>{
        if(id==='record')openRecord();else section=id;rafraichir();
      },section===id);
    }
    const texte=t=>ajouter(panneau,'p',t,'max-width:720px;color:#c9d4e7;line-height:1.5');
    const champ='background:#151b25;color:white;border:1px solid #58657c;padding:9px;border-radius:8px;font:inherit;max-width:96%';
    if (resultat) texte(resultat);
    if (travail) texte(tr('working','Preparing…'));
    if (section==='motions') return false;
    if (section==='scene') {
      const rang=ligne();
      btn(rang,'cape',tr('cape','Short cape'),()=>{
        if(tissu){tissu.detruire();tissu=null;}else tissu=creerTissu(THREE,perso);
        rafraichir();
      },!!tissu).disabled=enregistre;
      texte(tr('duoHelp','Stand still on open ground. Move to leave the pair. You can interrupt the handoff on either side of the exchange.'));
      const l=ligne();
      if(!duo){
        const select=ajouter(l,'select','',champ);select.setAttribute('aria-label',tr('partner','Partner'));
        for(const m of ctx.modeles)select.add(new Option(m.nom||m.article,m.article,false,m===choisi));
        select.onchange=()=>{choisi=ctx.modeles.find(m=>m.article===select.value);select.blur();};
        btn(l,'invite',tr('invite','Invite partner'),()=>action(inviter)).disabled=travail||enregistre;
      } else {
        ajouter(l,'strong',partenaire.article,'padding:10px');
        if(duo.etat==='idle'){
          for(const [type,nom] of [['handshake','Shake hands'],['pass','Pass the baton']]){
            btn(l,type,tr(type,nom),()=>{
              if(!duo.demarrer(type))return toast(tr('reach','Hands cannot reach.'));
              portrait=false;retour();
            });
          }
        }else btn(l,'interrupt',tr('interrupt','Interrupt'),()=>{duo.interrompre();rafraichir();});
        btn(l,'leave',tr('leave','Dismiss partner'),()=>{separer();rafraichir();});
        if(duo.proprietaire)texte(tr('owner','Holding the baton')+' · '+(duo.proprietaire==='perso'?perso:partenaire).article);
      }
    }else if(section==='face'){
      if(!visage.disponible){texte(tr('noFace','No facial landmarks for this body.'));return true;}
      const l=ligne();
      for(const [id,nom] of [['neutral','Neutral'],['smile','Smile'],['angry','Frown']]){
        btn(l,id,tr(id,nom),()=>{expression=id;rafraichir();},expression===id);
      }
      btn(l,'portrait',tr('portrait','Close-up'),()=>{portrait=!portrait;rafraichir();},portrait);
      texte(tr('voiceHelp','Choose a local voice file. Playback drives jaw opening by volume. The recording stays on this device.'));
      const audio=ajouter(panneau,'input','',champ);audio.type='file';audio.accept='audio/*';
      audio.onchange=()=>{if(audio.files[0]){voix.lire(audio.files[0]).catch(e=>toast(e.message));portrait=true;retour();}};
      if(voix.active)btn(ligne(),'mute',tr('mute','Stop audio'),()=>{voix.stopper();rafraichir();});
    }else if(section==='ai'){
      texte(tr('help','Describe one to five actions. The local model selects and times catalogue motions. Preview the blend before saving.'));
      const saisie=ajouter(panneau,'textarea','',champ+';display:block;width:660px;resize:vertical');
      saisie.maxLength=480;saisie.rows=3;saisie.placeholder=tr('sample','Greet the crowd, clap and bow.');saisie.value=prompt;
      saisie.oninput=()=>{prompt=saisie.value;};
      const l=ligne();
      btn(l,'generate',tr('generate','Compose locally'),()=>action(async()=>{
        const {plan}=await ctx.api('composer',{corps:perso.article,prompt:prompt.trim()||saisie.placeholder});
        if(ferme)return;
        const clips=[];
        for(const partie of plan){const clip=await opts.clip(partie.nom);if(!clip||ferme)return;clips.push(clip);}
        projet={plan,clip:composerClip(THREE,plan,clips)};
      })).disabled=travail;
      if(projet){
        texte(projet.plan.map(p=>p.nom+' ×'+p.vitesse).join('  →  ')+' · '+projet.clip.duration.toFixed(1)+' s');
        btn(l,'play',tr('play','Play draft'),()=>{separer();lire(projet.clip.clone(),projet.plan[0].nom);});
        const sauver=ligne();
        const nom=ajouter(sauver,'input','',champ);nom.value='sequence_'+projet.plan[0].nom;nom.maxLength=48;
        btn(sauver,'save',tr('save','Save as new clip'),()=>{
          const name=nom.value.trim();
          if(!name)return;
          action(async()=>{
            const m=perso.modele, modele=perso.chemin, clip=projet.clip.clone();
            clip.name=name;visage.retirer();
            const source=ctx.sourceClip(perso.article,projet.plan[0].nom).id;
            const base64=await ctx.exporterClip(m,clip); if(ferme)return;
            const r=await ctx.api('enregistrer',{source,nom:name,mode:'sous',modele,base64,duree:clip.duration,images:clip.tracks[0].times.length});
            await ctx.actualiserClips(); resultat=r.chemin;
          });
        }).disabled=travail;
      }
    }else{
      texte(say('Record up to 60 seconds. Invite a partner or add a cape first. Press G to return.','Jusqu’à 60 secondes. Invite un partenaire ou ajoute la cape avant de commencer. G pour revenir.'));
      texte(say('Save final poses, fingers, face, cloth and handoff. Audio stays on this device. Genesis receives a reduced preview.','La prise conserve les poses finales, les doigts, le visage, la cape et le passage d’objet. Le son reste sur cet appareil. Genesis reçoit un aperçu simplifié.'));
      const l=ligne();
      if(!enregistre)btn(l,'start',tr('start','Record new take'),()=>{
        if(full&&!saved&&full.frames>1&&!confirm(say('Discard this unsaved take?','Remplacer cette prise non sauvegardée ?')))return;
        saved=null;name=(perso.wannabe||perso.article)+' · '+new Date().toLocaleTimeString();
        full=capture(partenaire?[perso,partenaire]:[perso],()=>({
          face:visage.canaux,contact:duo?.contact,
          owner:duo?.proprietaire==='perso'?1:duo?.proprietaire==='partenaire'?2:0,
          baton:duo?.baton,cape:tissu?.vertices
        }),{style:opts.style()});
        prise=creerPrise(THREE,partenaire?[perso,partenaire]:[perso],()=>[
          duo?.contact || 0, duo?.proprietaire === 'perso' ? 1 : duo?.proprietaire === 'partenaire' ? 2 : 0,
          ...(visage.canaux || [0,0,0,0])
        ]);
        enregistre=true;resultat='';retour();
      });
      if(prise) {
        texte(((prise.images-1)/30).toFixed(1)+' s · 30 fps');
        if(enregistre)btn(l,'stop',tr('stop','Stop recording'),()=>{arreter();rafraichir();});
        if(!enregistre&&!saved){
          const row=ligne(),field=ajouter(row,'input','',champ);
          field.value=name;field.maxLength=80;field.setAttribute('aria-label',say('Take name','Nom de la prise'));
          field.oninput=()=>{name=field.value;};
          btn(row,'save-take',say('Save full take','Sauvegarder la prise complète'),()=>action(async()=>{
            saved=(await ctx.api('takes',full.pack(name))).take;
            resultat=saved.name+' · '+say('Saved','Sauvegardée');
            await refresh();
          })).disabled=travail||full.frames<2;
        }
        btn(l,'send',tr('send','Send to Genesis'),()=>action(async()=>{
          arreter(); await ctx.api('prise',prise.exporter());resultat=tr('sent','Ready. Press I in Motion Vault.');
        })).disabled=travail||prise.images<2;
      }
      const row=ligne();
      btn(row,'refresh',say('Saved takes ↻','Prises sauvegardées ↻'),()=>action(refresh));
      for(const item of items||[]){
        const line=ligne();
        const play=btn(line,'replay',say('▶ Replay','▶ Rejouer'),()=>action(()=>opts.replay(item.id)));
        play.disabled=travail||enregistre;play.dataset.take=item.id;
        ajouter(line,'span',item.name+' · '+item.actors.map(a=>a.wannabe||a.body).join(' + ')+' · '+item.duration.toFixed(2)+' s · '+new Date(item.created).toLocaleString(),'align-self:center');
      }
    }
    return true;
  }
  return {openRecord,get unsaved(){return !!full&&!saved&&full.frames>1;},menu,appliquer,retirer,cadrer,separer,detruire,
    suspendre:voix.pause,reprendre:voix.reprendre,
    get duo(){return duo;},get partenaire(){return partenaire;},get visage(){return visage;},
    get enregistre(){return enregistre;},get projet(){return projet;}};
}
