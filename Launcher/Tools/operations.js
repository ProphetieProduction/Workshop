'use strict';
// Local adapters over the original methods. A production requests only the operations it offers.
// No dynamic import from user input. Loading the list opens no catalogue or provider.
const vehicle=()=>require('../../Tools/Garage');
const atlas=()=>require('../../Tools/LevelDesign/atlas');
const arena=()=>require('../../Tools/LevelDesign/arena');
const review=()=>require('../../Tools/LevelDesign/inspection');
const dojo=()=>require('../../Tools/Logic/Rehearsal');
const cues=()=>require('../../Tools/Jukebox/cues');
const hair=()=>require('../../Tools/CrazyThreads/BarberShop/look');
const art=()=>require('../../Tools/ArtDirector');

function world(study){
 if(study?.schema!=='grok.atlas/1'||!study.settings)throw Error('Open an Atlas study first');
 return {...atlas().build(study.settings),studio:study.studio,trail:study.trail};
}
function snapshot(settings){
 const a=atlas().build(settings);
 return {schema:a.schema,settings:a.settings,k:a.normal.path.at(-1),variant:0,scene:a.scene,edition:null,vehicleSource:null};
}
function compare(config,tick){
 const {a,b,fork,before}=dojo().compare(config);
 const capture=p=>({frame:p.frame(tick),events:p.events,sheet:p.sheet,final:p.final});
 return {a:capture(a),b:capture(b),fork,before};
}
const actions=new Map();
function add(id,args,run,draft){
 const inputs=args ? args.split(' ') : [];
 const fields=inputs.map(x=>x.replace(/\?$/,''));
 const required=inputs.filter(x=>!x.endsWith('?'));
 actions.set(id,{args,run,fields,required,draft});
}
// Only operations with a private delivery adapter can be reserved by Genie.
for(const draft of [require('./apartment-draft'),require('./portrait-draft')])
 add(draft.operation,draft.inputs,draft.run,draft);
const draftFor=id=>actions.get(id)?.draft;
add('garage.create','preset',p=>vehicle().create(p.preset));
add('garage.reshape','vehicle patch',p=>vehicle().reshape(p.vehicle,p.patch));
add('garage.attach','vehicle type parent settings?',p=>vehicle().attach(p.vehicle,p.type,p.parent,p.settings));
add('garage.detach','vehicle part',p=>vehicle().detach(p.vehicle,p.part));
add('garage.steering','vehicle',p=>vehicle().steering(p.vehicle));
add('garage.cockpit','vehicle pilot?',p=>vehicle().cockpit(p.vehicle,p.pilot));
add('garage.boarding','vehicle pilot? options?',p=>vehicle().boarding(p.vehicle,p.pilot,p.options));
add('garage.findBoarding','vehicle pilot? options?',p=>vehicle().findBoarding(p.vehicle,p.pilot,p.options));
add('garage.entry','vehicle options?',p=>vehicle().entry(p.vehicle,p.options));
add('garage.travel','vehicle range?',p=>vehicle().travel(p.vehicle,p.range));
add('garage.articulate','vehicle options?',p=>vehicle().articulate(p.vehicle,p.options));
add('garage.axleClearance','vehicle options?',p=>vehicle().axleClearance(p.vehicle,p.options));
add('garage.findTrack','vehicle options?',p=>vehicle().findTrack(p.vehicle,p.options));
add('garage.inspect','vehicle',p=>vehicle().compile(p.vehicle));
add('garage.parts','vehicle',p=>vehicle().build(p.vehicle));
add('level-design.brief','brief',p=>atlas().readBrief(p.brief));
add('level-design.build','settings',p=>snapshot(p.settings));
add('level-design.revise','study sector patch',p=>{
 const a=atlas().revise(world(p.study),p.sector,p.patch);
 return {...p.study,settings:a.settings,k:p.sector};
});
add('level-design.fit','study vehicle',p=>atlas().fitVehicle(p.study,p.vehicle,vehicle()));
add('level-design.traverse','study route',p=>atlas().traverse(world(p.study),p.route));
add('level-design.journey','study from to scene?',p=>review().journey(atlas(),world(p.study),p.from,p.to,p.scene??p.study.scene));
add('level-design.detour','study from to sector scene?',p=>review().detour(atlas(),world(p.study),p.from,p.to,p.scene??p.study.scene,p.sector));
add('level-design.bookmark','study from to metres scene? look?',p=>{
 const s=p.study,scene=p.scene??s.scene;
 const visit=review().bookmark(atlas(),world(s),p.from,p.to,scene,p.metres,p.look);
 return {...s,k:visit.k,scene,visit};
});
add('level-design.replay','study',p=>{
 if(!p.study?.visit)throw Error('Open an Atlas stop');
 return review().replay(atlas(),world(p.study),p.study.visit);
});
add('level-design.sector','study sector? generated?',p=>{
 const s=p.study,k=p.sector??s.k;
 if(p.generated===true)return atlas().place(world(s),k);
 if(s?.schema!=='grok.atlas/1'||!s.settings)throw Error('Open an Atlas study first');
 return atlas().openStudy(s,k);
});
add('level-design.keepStudy','study place',p=>atlas().keepStudy(p.study,p.place));
add('level-design.dxf','study',p=>atlas().drawing(world(p.study)));
add('level-design.terrain','study',p=>atlas().terrainOBJ(world(p.study)));
add('level-design.arena','study',p=>arena().plan(world(p.study)));
add('level-design.review','study',p=>{
 const {study:s}=p;
 return review().html(atlas(),world(s),s.edition,s.scene,s.k,s.vehicleSource,s.trail,undefined,s.visit);
});
// These fitting operations resolve existing local catalogue IDs. They cannot publish or approve.
add('soulforge.mark','target previous?',p=>require('../../Tools/SoulForge/marker').mark(p.target,p.previous));
add('soulforge.contact','marker adjustment?',async p=>require('../../Tools/SoulForge/contact').inspect(p.marker,p.adjustment));
add('soulforge.hairContact','draft cut?',async p=>require('../../Tools/SoulForge/contact').hairContact(fittingDraft(p)));
add('soulforge.hairScan','draft cut? options?',async p=>require('../../Tools/SoulForge/contact').hairScan(fittingDraft(p),p.options));
add('soulforge.resume','draft',p=>require('../../Tools/SoulForge/contact').resume(p.draft));
add('soulforge.loop','marker options?',p=>require('../../Tools/SoulForge/marker').loop(p.marker,p.options));
function fittingDraft(p){
 const draft=p.draft;
 if(p.cut){
   if(Object.hasOwn(draft,'hair'))throw Error('Choose one hair source');
   const {label,...hairData}=hair().reopen(p.cut).style;
   draft.hair=hairData;
 }
 return draft;
}
add('soulforge.fit','draft cut?',p=>require('../../Tools/SoulForge/studio').resolve(fittingDraft(p)));
add('crazy-threads.wardrobe','body',p=>require('../../Tools/CrazyThreads/look').options().filter(o=>o.body===p.body));
// Private rehearsal access is separate from listing Catalogue takes.
add('perfect-motion.repertoire','',async()=>require('../../Tools/PerfectMotion/module').repertoire());
add('perfect-motion.stage','name revision? source? outfit? cast? intent? pickup? partner? energy?',async p=>
 require('../../Tools/PerfectMotion/module').stage(p));
add('perfect-motion.takes','body',p=>{
 const motion=require('../../Tools/PerfectMotion/module');
 const available=motion.library.list();
 const actors=new Set(motion.listerWannabes().personnages.filter(w=>w.corps_jouable===p.body).map(w=>w.nom));
 return available.filter(t=>t.actors.length===1&&t.actors[0].body===p.body)
   .map(({id,name,frames,duration,sha256,replay,actors:[actor],cape})=>({
     id,name,frames,duration,sha256,replay,wannabe:actor.wannabe,cape,
     actorAvailable:actors.has(actor.wannabe)
   }));
});
add('fabrication.form','parts form',p=>require('../../Tools/Fabrication/form-study')(p.parts,p.form));
add('art-director.derive','references name intent',p=>require('../../Tools/ArtDirector/api').derive(p));
add('art-director.finishes','base changes slots bindings',p=>{
 if(typeof p.base!=='string'||!/^[a-z0-9_-]+$/i.test(p.base))throw Error('Choose an edition ID');
 const {candidate}=art().preview(p);
 return require('../../Tools/ArtDirector/look').assignments(candidate,p.slots,p.bindings);
});
add('art-director.glb','glb revision? scope? finishes? joints?',p=>{
 if(typeof p.glb!=='string'||p.glb.length>34952536)throw Error('Use an embedded GLB encoded as base64.');
 const bytes=Buffer.from(p.glb,'base64');
 const study=require('../../Tools/ArtDirector/subject')(bytes,require('../../Tools/ArtDirector/look'),p.joints);
 const revision=require('node:crypto').createHash('sha256').update(bytes).digest('hex');
 const scope=p.scope??(study.byPart?'part':'material');
 if(scope!=='material'&&(scope!=='part'||!study.parts.length))throw Error('Unavailable GLB selection.');
 const info={revision,scope,motion:study.motion,slots:scope==='part'?study.parts:study.materials};
 if(p.finishes===undefined)return info;
 if(revision!==p.revision)throw Error('Inspect this GLB revision before applying finishes.');
 const copy=study.copy(p.finishes,scope==='part');
 return {source:revision,glb:Buffer.from(copy).toString('base64')};
});
add('art-director.capture','glb base b label? a? view? joints? pose?',p=>art().capture(p));
add('art-director.study','study',p=>art().reopen(p.study));
add('art-director.transfer','study glb joints? label? view? mapping?',p=>art().transfer(p));
add('art-director.pair','base changes pinned?',p=>art().palettePair(p));
add('art-director.scene','base? changes? pinned? study?',p=>art().scene(p));
add('art-director.compare','before after',p=>art().compare(p.before,p.after));
add('barbershop.cut','style changes? head? name?',p=>hair().save(hair().customize(p.style,p.changes),p.head,p.name));
function editCut(cut,edit){
 const salon=hair(),{head,style}=salon.reopen(cut);
 return salon.save(edit(salon,style),head,cut.name);
}
add('barbershop.trim','cut zone patch',p=>editCut(p.cut,(b,s)=>b.trim(s,p.zone,p.patch)));
add('barbershop.sculpt','cut lock width patch',p=>editCut(p.cut,(b,s)=>b.sculpt(s,p.lock,p.width,p.patch)));
add('barbershop.reflect','cut zone',p=>editCut(p.cut,(b,s)=>b.reflect(s,p.zone)));
add('barbershop.mesh','cut',p=>hair().mesh(p.cut));
add('barbershop.heads','',()=>require('../../Tools/CrazyThreads/BarberShop/portable').profiles.map(p=>p.head));
add('barbershop.check','cut',async p=>require('../../Tools/CrazyThreads/BarberShop/check').check(p.cut));
// Keep actor indices for paired takes. The salon verifies the pinned recording
// and body again at playback, including after a host has reopened a study.
add('barbershop.takes','body',async p=>{
 const options=await require('../../Tools/CrazyThreads/BarberShop/motion').options();
 return options.filter(row=>row.body===p.body);
});
add('barbershop.inspect','cut ref softness?',async p=>{
 const result=await require('../../Tools/CrazyThreads/BarberShop/motion').inspect(p);
 // Renderer frame buffers aren't part of a contact report.
 if(result.flow)delete result.flow.rows;
 return result;
});
add('barbershop.glb','cut',p=>require('../../Tools/CrazyThreads/BarberShop/portable').deliver(p.cut));
add('dojo.create','scene',p=>dojo().create(p.scene));
add('dojo.effect','config source side?',p=>dojo().effect(p.config,p.source,p.side));
add('dojo.compare','config tick',p=>compare(p.config,p.tick));
add('armory.fit','giver receiver grip?',p=>require('../../Tools/Fabrication/Armory').fit(p.giver,p.receiver,p.grip));
add('logic.serviceWindow','request state unit job',p=>require('../../Tools/Logic/service-window')(p));
add('logic.delegate','request state',p=>require('../../Tools/Logic/delegation')(p));
add('logic.defense','state',p=>require('../../Tools/Logic').defense(p.state));
add('effects.style','options?',p=>require('../../Tools/Effects').style(p.options));
add('effects.sample','events tick options?',p=>require('../../Tools/Effects').sample(p.events,p.tick,p.options));
add('library.fitting','review',p=>require('../../Tools/TriCatalogue/Library/selection').fitting(p.review));
add('living-catalogue.fitting','review saved?',p=>{
 const room=require('../../Tools/TriCatalogue/LivingCatalogue/model');
 return room.planFitting(p.saved?room.restore(p.saved):new Map(),p.review);
});
add('workshop.floor','snapshot',p=>require('../../Tools/Workshop/Core/floor').preview(p.snapshot));
add('story-room.debrief','scene actor draft?',p=>require('../../Tools/StoryRoom/debrief').debrief(p.scene,p.actor,p.draft));
add('auditions.compare','pair brief votes?',p=>require('../../Tools/VoiceForge/Auditions').compare(p.pair,p.brief,p.votes));
add('casting.assess','card evidence?',p=>require('../../Tools/SoulForge/Casting').assess(p.card,p.evidence));
add('tri-catalogue.slots','items options previous?',p=>require('../../Tools/TriCatalogue/slots').select(p.items,p.options,p.previous));
add('voiceforge.score','text profile?',p=>require('../../Tools/VoiceForge/delivery').score(p.text,p.profile));
function voice(name,p){
 let api;
 try{api=require('../../Tools/VoiceForge/api')}catch{throw Error('VoiceForge implementation unavailable.')}
 return api.run(name,p);
}
add('voiceforge.readers','',p=>voice('readers',p));
add('voiceforge.dialogue','story cast authorised directions?',async p=>voice('dialogue',p));
add('voiceforge.resume','ticket',p=>voice('resume',p));
add('voiceforge.retake','ticket version index text? direction?',async p=>voice('retake',p));
add('voiceforge.mix','ticket version variant?',p=>voice('mix',p));
add('jukebox.region','phrase',p=>cues().region(p.phrase));
add('jukebox.sheet','events options?',p=>cues().sheet(p.events,p.options));
add('jukebox.markers','sheet rate?',p=>cues().markers(p.sheet,p.rate));
function bindings(clips){
 return new Map(Object.entries(clips).map(([kind,clip])=>[kind,{
   ...clip,channels:clip.channels?.map(samples=>Float32Array.from(samples))
 }]));
}
function render(sheet,clips,rate,seconds){
 const result=cues().rehearse(sheet,clips,rate,seconds);
 return {frames:result.frames,rate:result.rate,gain:result.gain,wav:Buffer.from(cues().wav(result)).toString('base64')};
}
add('jukebox.mix','sheet clips rate? seconds?',p=>render(p.sheet,bindings(p.clips),p.rate,p.seconds));
add('dojo.save','config tick take? clips?',p=>{
 const sounds=dojo().defaults();
 for(const [key,value] of bindings(p.clips??{}))sounds.set(key,value);
 return dojo().save(p.config,p.tick,{take:p.take??'',sounds});
});
add('dojo.replay','source rate?',p=>{
 const {config,tick,take,sounds,branches}=dojo().open(p.source);
 const sheet=branches[take]?.sheet;
 const mix=sheet?.cues.length?render(sheet,sounds,p.rate,dojo().length/dojo().hz):null;
 return {config,tick,take,mix};
});

// Keep tool loading lazy. Agent changes remain proposals until the owner decides.
const books=()=>require('../../Tools/ProjectManager/api');
for(const [name,args] of Object.entries({
 list:'',templates:'',outline:'templateId title? productionId? vision? meta?',
 draft:'templateId title? productionId? vision? meta? parts? templateRevision?',
 import:'templateId repository vision? meta?',status:'projectId',vision:'projectId ids',
 prompt:'projectId',proof:'projectId revision stepId proof',
 impact:'projectId revision idea',propose:'projectId revision idea'
})){
 const invoke=p=>books().run(name,p);
 add('project-manager.'+name,args,name==='import'?async p=>invoke(p):invoke);
}

function operations(){
 return [...actions].map(([id,a])=>({id,inputs:a.args,owner:id.startsWith('dojo.')?'logic':id.split('.')[0],...(a.run.constructor.name==='AsyncFunction'?{async:true}:{})}));
}
// The host owns the save, visibility, role, era and stock. This is a selection API for
// trusted callers, not an authorization boundary for network endpoints.
function connect({allow,accept=()=>true}={}){
 if(!Array.isArray(allow)||typeof accept!=='function')throw Error('Choose the operations for this host');
 const allowed=new Set(allow);
 for(const id of allowed)if(!actions.has(id))throw Error('Unknown operation '+id);
 function run(id,input){
   if(!allowed.has(id))throw Error('Unavailable here: '+id);
   const {fields,required,run}=actions.get(id);
   if(!input||typeof input!=='object'||Array.isArray(input))throw Error('Expected named inputs');
   for(const key of required)if(!Object.hasOwn(input,key)||input[key]===undefined)throw Error(id+' needs '+key);
   for(const key of Object.keys(input))if(!fields.includes(key))throw Error('Unexpected input: '+key);
   const draft=structuredClone(input);
   if(accept(id,draft)!==true)throw Error('Outside the current selection: '+id);
   const result=run(draft);
   return result instanceof Promise?result.then(value=>structuredClone(value)):structuredClone(result);
 }
 return Object.freeze({list:()=>operations().filter(row=>allowed.has(row.id)),run});
}
module.exports={operations,connect,draftFor};
if(require.main===module)(async()=>{
 try{
   const id=process.argv[2];
   if(!id||id==='list')console.log(JSON.stringify(operations(),null,2));
   else{
     const host=connect({allow:[id]});
     const input=JSON.parse(require('node:fs').readFileSync(0,'utf8').replace(/^\uFEFF/,''));
     const output=await host.run(id,input);
     process.stdout.write(typeof output==='string'?output:JSON.stringify(output));
   }
 }catch(e){console.error(e.message);process.exitCode=1}
})();
