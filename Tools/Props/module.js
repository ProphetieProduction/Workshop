'use strict';
// Workshop transport for the same trial -> verify -> produce path as the CLI.
// No client-supplied recipe, filesystem path or executable is accepted.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {randomUUID} = require('node:crypto');
const {Worker, parentPort, workerData} = require('node:worker_threads');
const F = require('./index');
const catalog = require('../../Workshop/Core/catalogue');
const ROOT = path.resolve(__dirname, '../..');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
const write = (file,data) => fs.writeFileSync(file,JSON.stringify(data,null,2)+'\n',{flag:'wx'});
const jobs = new Map();
const cssColor = rgb => '#' + rgb.map(x=>Math.round(255*(x<=0.0031308 ? 12.92*x : 1.055*x**(1/2.4)-0.055)).toString(16).padStart(2,'0')).join('');
function requireThat(ok, message, status=400) {
  if(!ok) throw Object.assign(Error(message), {status});
}
function regular(root,file) {
  if(!fs.existsSync(file))return false;
  return fs.realpathSync(file).startsWith(fs.realpathSync(root)+path.sep) && fs.statSync(file).isFile();
}
function recipe(id) {
  requireThat(F.route().recipes.includes(id),'Unknown recipe.',404);
  const file=path.join(__dirname,id,'parts.json');
  requireThat(regular(__dirname,file),'Missing local recipe.',404);
  const parts=read(file);
  return {parts,target:F.placement(id,parts)};
}
function universes() {
  const root=path.join(ROOT,'Sources','Universes');
  return fs.readdirSync(root,{withFileTypes:true})
    .filter(d=>d.isDirectory() && /^[a-z0-9_-]+$/i.test(d.name))
    .flatMap(d=>{
      const file=path.join(root,d.name,'Lore','direction.json');
      if(!regular(root,file))return [];
      const {intent,linear_rgb}=read(file);
      const palette=Object.fromEntries(Object.entries(linear_rgb).map(([role,c])=>[role,cssColor(c)]));
      return [{id:d.name,intent,palette}];
    });
}
// Existing samples are only display models. They never substitute for a new trial.
function samples() {
  const files=new Map();
  for(const item of catalog.listerArticles({rayon:'Props',inclureTraitement:true})){
    const f=item.fabrication;
    if(!f?.qa?.passed || !f.parts || !/^[\w-]+\.glb$/i.test(f.file))continue;
    const file=path.join(item.chemin,f.file);
    if(regular(catalog.cheminRayon('Props'),file))files.set(JSON.stringify(f.parts),file);
  }
  return files;
}
function sample(id,parts,files) {
  const file=files.get(JSON.stringify(parts));
  if(file)return file;
  for(const base of ['Saved','Saved/Urban20/outputs']){
    const dir=path.join(__dirname,base,id);
    const local=n=>path.join(dir,n);
    if(!['parts.json','model.glb','qa.json','receipt.json'].every(n=>regular(__dirname,local(n))))continue;
    if(read(local('qa.json')).passed && JSON.stringify(read(local('parts.json')))===JSON.stringify(parts))return local('model.glb');
  }
}
function joints(id,parts){
  if(parts.recipe==='assembly')return parts.joints||[];
  const dir=path.join(__dirname,'Saved',id);
  if(!['joints.json','parts.json','qa.json'].every(n=>regular(__dirname,path.join(dir,n)))
    || !read(path.join(dir,'qa.json')).passed
    || JSON.stringify(read(path.join(dir,'parts.json')))!==JSON.stringify(parts))return [];
  return Object.entries(read(path.join(dir,'joints.json'))).map(([name,j])=>({name,...j}));
}
function occupied(category,name){
  return fs.existsSync(path.join(catalog.cheminRayon('Props'),category,catalog.slug(name)));
}
function suggestedName({category,name}){
  let result=name;
  for(let n=2;occupied(category,result);n++)result=name+' '+n;
  return result;
}
function inventory() {
  const files=samples(), {recipes,categories}=F.route();
  return {categories,universes:universes(),recipes:recipes.map(id=>{
    const {parts:p,target}=recipe(id);
    return {id, name:target.name,suggestedName:suggestedName(target),category:target.category,dims:p.target_cm,
      resolution:p.bake.resolution,scalable:p.recipe==='assembly',sample:!!sample(id,p,files),
      joints:joints(id,p).length};
  })};
}

// All linear quantities are in centimetres. Never scale angles or segment counts.
function resize(parts,scale){
  const mul=n=>Number((n*scale).toFixed(7));
  parts.target_cm=parts.target_cm.map(mul);
  for(const j of parts.joints||[]){
    j.pivot_cm=j.pivot_cm.map(mul);
    if(j.slide_cm!=null)j.slide_cm=mul(j.slide_cm);
  }
  for(const piece of parts.pieces){
    for(const k of ['r','length','bevel'])if(piece[k]!=null)piece[k]=mul(piece[k]);
    for(const k of ['bounds','center','half'])if(piece[k])piece[k]=piece[k].map(mul);
    for(const k of ['points','pockets'])if(piece[k])piece[k]=piece[k].map(pt=>pt.map(mul));
  }
}
function prepare(input){
  const {recipe:id,universe,scale=1,tint=null}=input;
  const {parts,target}=recipe(id);
  const name=(typeof input.name==='string'?input.name:suggestedName(target)).trim();
  const resolution=input.resolution??parts.bake.resolution;
  const u=universes().find(x=>x.id===universe);
  requireThat(u,'Unknown universe.');
  requireThat(name.length<=80 && /^[\p{L}\p{N}][\p{L}\p{N}\p{M} .,_'’()-]*$/u.test(name)
    && catalog.slug(name)!=='sans-nom' && !/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(catalog.slug(name)),'Choose a valid catalogue name.');
  requireThat([512,1024,2048].includes(resolution),'Unsupported resolution.');
  requireThat(Number.isFinite(scale) && scale>=0.5 && scale<=2 && (scale===1 || parts.recipe==='assembly'),'Unsupported scale.');
  requireThat(!occupied(target.category,name),'Name already taken. Choose another catalogue name.',409);
  if(scale!==1)resize(parts,scale);
  parts.bake.resolution=resolution;
  parts.catalog={...parts.catalog,name,category:target.category};
  const custom=path.join(__dirname,id,'direction.json');
  const art=regular(__dirname,custom)?read(custom):{universe};
  requireThat(art.universe===universe,'This recipe requires its own universe.');
  if(tint!=null){
    const color=Object.keys(u.palette).find(k=>u.palette[k]===String(tint).toLowerCase());
    requireThat(typeof tint==='string' && color && u.palette.enamel,'Use a colour from the selected art direction.');
    parts.enamelRole=color;
  }
  return {parts,art,job:{id:randomUUID(),state:'queued',recipe:id,name,category:target.category,
    universe,tint,dims:parts.target_cm,scale,resolution,views:[]}};
}

function trial({folder,parts,art,job}){
  process.env.WORKSHOP_JOB=job.id;
  process.env.WORKSHOP_WORKER='fabrication';
  const source=path.join(folder,'direction.json'),recipe=path.join(folder,'parts.json');
  write(source,art);
  write(recipe,parts);
  const {dir}=F.trial(source,recipe,path.join(folder,'output'));
  const q=read(path.join(dir,'qa.json'));
  const views=fs.readdirSync(path.join(dir,'views')).filter(n=>/^[1-7]_\w+\.png$/.test(n)).sort().map(n=>n.slice(0,-4));
  const {L,P,H}=q.dims_cm;
  return {views,qa:{triangles:q.triangles,joints:q.joints.length,dims:[L,P,H],passed:q.passed}};
}
// Blender already reserves the Workshop GPU/CPU in work.py. Keep its synchronous
// calls off the server thread so the tablet can poll and Genie can dispatch.
if(workerData?.fabricationTrial) {
  parentPort.postMessage(trial(workerData.fabricationTrial));
}
function start(input){
  requireThat(!Object.keys(input).some(k=>!['recipe','universe','name','tint','resolution','scale'].includes(k)),'Unknown setting.');
  const prepared=prepare(input), {job}=prepared;
  for(const [id,r] of jobs) {
    if(r.job.state==='building'||r.job.state==='queued'){
      if(JSON.stringify({...r.job,id:null,state:null})===JSON.stringify({...job,id:null,state:null}))return r.job;
      requireThat(false,'The printer is busy.',409);
    }
    if(Date.now()-r.created>24*60*60*1000){
      fs.rmSync(r.folder,{recursive:true,force:true});
      jobs.delete(id);
    }
  }
  requireThat(jobs.size<100,'Too many previews. Try again later.',429);
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'workshop-prop-'));
  const worker=new Worker(__filename,{workerData:{fabricationTrial:{...prepared,folder}}});
  jobs.set(job.id,{job,folder,created:Date.now()});
  worker.once('online',()=>{job.state='building';});
  worker.once('message',result=>Object.assign(job,result,{state:'ready'}));
  worker.once('error',error=>{
    console.error('Fabrication '+job.id,error.message);
    const cause=String(error.message).match(/build\.py|asset_qa\.py|render_board\.py/)?.[0];
    job.state='failed';
    job.error=({'asset_qa.py':'Geometry did not pass inspection. Check the scale and recipe.',
      'build.py':'Blender could not build the model.','render_board.py':'Rendering failed.'})[cause] || 'Fabrication failed. Check the Workshop log.';
  });
  worker.once('exit',()=>{if(job.state==='building'||job.state==='queued')Object.assign(job,{state:'failed',error:'Printer stopped.'});});
  return job;
}
function lookup(id) {
  const entry=jobs.get(id);
  requireThat(entry,'Preview not found or expired.',404);
  return entry;
}
function publish(id){
  const {job,folder}=lookup(id);
  if(job.state==='published')return job;
  requireThat(job.state==='ready','The preview is not ready.',409);
  const output=path.join(folder,'output');
  requireThat(regular(folder,path.join(output,'receipt.json')),'Missing trial.',409);
  // Existing destination means verify the receipt and publish this exact model.
  try{
    const a=F.produce(path.join(folder,'direction.json'),path.join(folder,'parts.json'),output);
    const relative=f=>path.relative(catalog.racine(),f).replaceAll('\\','/');
    job.article={id:a.id,path:'Catalog/'+relative(a.dir),model:'Catalog/'+relative(a.model)};
    job.state='published';
    return job;
  }catch(error){
    console.error('Fabrication '+id,error.message);
    requireThat(false,/Existing article|changed|preserved/.test(error.message)?
      'Name already taken or inputs changed. Print a new variant.':'Publication failed. Check the Workshop log.',409);
  }
}

async function body(req) {
  const {origin,host}=req.headers;
  requireThat(/^application\/json\b/i.test(req.headers['content-type']||'') &&
    req.headers['sec-fetch-site']!=='cross-site' && (!origin || origin==='http://'+host || origin==='https://'+host),'Invalid origin or content type.',403);
  let raw='';
  req.setEncoding('utf8');
  for await(const chunk of req){
    raw+=chunk;
    requireThat(raw.length<=4096,'Request too large.',413);
  }
  let input;
  try{input=JSON.parse(raw);}catch{requireThat(false,'Invalid JSON.');}
  requireThat(input && typeof input==='object' && !Array.isArray(input),'Invalid request.');
  return input;
}
function send(res,status,value) {
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
  res.end(JSON.stringify(value));
  return true;
}
function serve(res,root,file,type){
  requireThat(regular(root,file),'File unavailable.',404);
  const stream=fs.createReadStream(file);
  stream.on('error',()=>res.destroy());
  res.writeHead(200,{'Content-Type':type,'Content-Length':fs.statSync(file).size,
    'X-Content-Type-Options':'nosniff','Cache-Control':'no-store'});
  stream.pipe(res);
  return true;
}
async function api(req,res,route) {
  try{
    const ok=value=>send(res,200,{ok:true,...value});
    if(req.method==='POST' && (route==='trial'||route==='publish')){
      const input=await body(req);
      return ok({job:route==='trial'?start(input):publish(input.id)});
    }
    if(req.method!=='GET')return false;
    if(route==='recipes')return ok(inventory());
    const [op,id,view,...extra]=route.split('/');
    if(!id||extra.length||((view!==undefined)!==(op==='view')))return false;
    if(op==='ui'&&['style.css','printer.mjs','app.mjs'].includes(id))
      return serve(res,__dirname,path.join(__dirname,'UI',id),id==='style.css'?'text/css; charset=utf-8':'text/javascript; charset=utf-8');
    if(op==='recipe'){
      const {parts}=recipe(id);
      parts.joints=joints(id,parts);
      return ok({parts});
    }
    if(op==='sample'){
      const file=sample(id,recipe(id).parts,samples());
      requireThat(file,'No sample.',404);
      return serve(res,file.startsWith(__dirname+path.sep)?__dirname:catalog.cheminRayon('Props'),file,'model/gltf-binary');
    }
    if(!['job','view','model'].includes(op))return false;
    const {job,folder}=lookup(id);
    if(op==='job')return ok({job});
    requireThat(['ready','published'].includes(job.state),'Preview unavailable.',409);
    const dir=path.join(folder,'output');
    if(op==='model')return serve(res,dir,path.join(dir,'model.glb'),'model/gltf-binary');
    requireThat(job.views.includes(view),'Unknown view.',404);
    return serve(res,dir,path.join(dir,'views',view+'.png'),'image/png');
  }catch(e){
    if(!e.status)console.error('Fabrication',e.message);
    return send(res,e.status||500,{ok:false,error:e.status?e.message:'Unexpected printer error.'});
  }
}
module.exports={id:'fabrication',nom:'Fabrication',page:path.join(__dirname,'UI','page.html'),api};
