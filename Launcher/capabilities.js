'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {operations,draftFor}=require(require('./layout').shared('Tools'));
const {declarations}=require(require('./layout').shared('Providers/fournisseurs'));

// Direct module dependencies of the lazy handlers in Launcher/Tools/operations.
// A method can work without the editor (including offline HTML exports).
// Never load a tool, run a sample, or probe a provider to populate this list.
const chair='look portable rig Heads/Femme-base.json Heads/Femme-base.glb Heads/Homme-base.json Heads/Homme-base.glb Heads/fibres.png Heads/scalps.json';
const rehearsal=chair+' motion wear.mjs bow ../../../Launcher/Portable/contact';
const vocalReaders='api readers moteurs staging ../../Launcher/Runtime/noyau ../../Launcher/Catalog/catalogue ../../Launcher/Storage/chemins ../../Tools/Workshop/Core/etats';
const vocalScene=vocalReaders+' line scenes delivery performance theatre ../../Launcher/Tools/projects';
const vocalRender=vocalScene+' moteur/booth.py moteur/articulation.py moteur/palette.py';
const modules={
  'project-manager':'api store engine planning import git',
  'barbershop.takes':rehearsal,'barbershop.inspect':rehearsal+' follow',
  'barbershop.check':chair+' check drape.mjs ../../../Launcher/Portable/contact','barbershop.heads':chair,'barbershop.glb':chair,
  armory:'index', 'art-director':'index', auditions:'index', barbershop:'look',
  casting:'index', 'crazy-threads':'look', effects:'index',
  fabrication:'form-study', garage:'index', jukebox:'cues', 'level-design':'atlas',
  library:'selection', 'living-catalogue':'model', logic:'index',
  'perfect-motion':'module', soulforge:'contact', 'story-room':'debrief',
  'tri-catalogue':'slots', voiceforge:'delivery', workshop:'Core/floor',
  'voiceforge.readers':vocalReaders,'voiceforge.dialogue':vocalRender,'voiceforge.retake':vocalRender,
  'voiceforge.resume':vocalScene,'voiceforge.mix':vocalScene+' ../../Launcher/3D/three/addons/libs/fflate.module.js',
  'art-director.derive':'api','art-director.glb':'subject look','art-director.finishes':'index look',
  'level-design.apartmentDraft':'api apartment workspace','level-design.arena':'atlas arena',
  'level-design.journey':'atlas inspection','level-design.detour':'atlas inspection',
  'level-design.bookmark':'atlas inspection','level-design.review':'atlas inspection',
  'logic.serviceWindow':'service-window','logic.delegate':'delegation',
  'soulforge.mark':'marker','soulforge.loop':'marker','soulforge.fit':'studio',
  'soulforge.portraitDraft':'api'
};
const dependencies={
  'barbershop.takes':['perfect-motion','module jeu/performance.mjs'],
  'barbershop.inspect':['perfect-motion','module jeu/performance.mjs'],
  'level-design.fit':['garage','index'],
  'dojo.save':['jukebox','cues'],
  'soulforge.hairContact':['barbershop','look'],
  'soulforge.hairScan':['barbershop','look']
};

function describe(root,tools,inventory,online) {
  const byId=new Map(tools.filter(t=>t.id).map(t=>[t.id,t]));
  const found=new Map();
  function present(owner,files) {
    const dir=byId.get(owner)?.dir;
    if (!dir || !files) return false;
    return files.split(' ').every(name=>{
      const file=path.join(root,dir,path.extname(name)?name:name+'.js');
      if (!found.has(file)) {
        try {
          fs.accessSync(file,fs.constants.R_OK);
          found.set(file,fs.lstatSync(file).isFile());
        } catch { found.set(file,false); }
      }
      return found.get(file);
    });
  }
  const local=operations().map(operation=>{
    const {id,owner}=operation;
    const dep=dependencies[id];
    const reason=!byId.has(owner)?'Tool is not installed.':
      !present(owner,id.startsWith('dojo.')?'Rehearsal/index index ../Fabrication/Armory/index ../Effects/index ../Jukebox/cues':modules[id]||modules[owner])?'Local implementation missing or unreadable.':
      dep&&!present(...dep)?'Missing dependency: '+dep[0]+'.':'';
    return {...operation,available:!reason,reason,draftAdapter:!!draftFor(id)};
  });
  const providers=declarations().map(({id,outils,formats,actif,simule,branche})=>{
    // A toggle cannot prove that credentials exist, a quota is available or
    // an operator has authorised a billable call. Never read the key store.
    const reason=simule?'Simulation only.':!branche?'Adapter not connected.':
      !actif?'Provider disabled.':'Credentials and authorization not checked.';
    return {id,services:outils,formats,enabled:actif,simulated:simule,connected:branche,
      available:simule||!branche||!actif?false:null,reason};
  });
  return {
    tools:inventory.filter(t=>t.id).map(({id,state,reason,location})=>{
      const tool=byId.get(id);
      const installed=!!(tool?.entry || tool?.offline?.ready || local.some(o=>o.owner===id&&o.available));
      return {id,state,installed,location,canOpen:!reason,reason};
    }),
    operations:local,providers,
    workshop:{online,agentAvailable:online?null:false,
      reason:online?'Workshop reachable. Agent availability is not verified.':'Workshop is offline.'}
  };
}
module.exports={describe};
