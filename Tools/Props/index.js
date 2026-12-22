'use strict';
// Fabrication publishes verified models through the shared catalogue.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '../..');
const read = p => JSON.parse(fs.readFileSync(p,'utf8').replace(/^\uFEFF/,''));
const write = (p,obj) => fs.writeFileSync(p, JSON.stringify(obj,null,2)+'\n');
const hash = data => crypto.createHash('sha256').update(data).digest('hex');
const check = (condition, message) => { if (!condition) throw Error(message); };
const id = /^[a-z0-9][a-z0-9_-]*$/i;
const program = 'node Workshop/Core/projets.js';
const scripts = ['build.py','asset_qa.py','render_board.py'];
const views = ['1_face','2_profil','3_dos','4_dessus','5_trois_quarts','6_fil_de_fer'];

function recipes() {
  return fs.readdirSync(__dirname).filter(n => id.test(n) && fs.existsSync(path.join(__dirname,n,'parts.json')));
}

function route() {
  return {
    method: 'Fabrication · parts.json → Blender → GLB → contact and motion checks → visual review',
    recipes: recipes(), custom: 'Tools/Props/toaster/parts.json (assembly, centimetres)',
    art: 'Sources/Universes/<universe>/Lore/direction.json or production direction.json with universe and local overrides',
    preview: program+' production <universe|direction.json>',
    build: program+' produire <universe|direction.json> <recipe|parts.json|record.json>',
    delivery:'Catalog/Props/<category>/<name> · GLB + <name>.json · TriCatalogue',
    catalog:{name:'Display name',category:'One existing Props category',sourceId:'Optional world catalogue reference'},
    categories,
    trial: program+' produire <universe> <recipe> --trial <temporary-folder>',
    auditNewProps: program+' verifier <universe|direction.json> <new-hard-surfaces-folder>',
    verify: program+' verifier <universe|direction.json> <catalogue-article-folder>'
  };
}

function localDirection(folder) {
  for (let d=path.resolve(folder); d!==path.dirname(d); d=path.dirname(d)) {
    const candidate = path.join(d,'direction.json');
    if (fs.existsSync(candidate) && !fs.existsSync(path.join(d,'receipt.json'))) return candidate;
    if (d===root) break;
  }
  return null;
}

function resolveSource(source,destination) {
  const local = localDirection(path.dirname(path.resolve(destination))) || localDirection(process.cwd());
  if (!local) return source;
  if (source==='.' || path.resolve(source)===local || source===read(local).universe) return local;
  throw Error('Conflicting production direction: '+local);
}

function direction(source) {
  check(source, 'Choose the production universe or its direction.json');
  const override = id.test(source) ? {} : read(source);
  const universe = override.universe || source;
  check(id.test(universe),'Missing universe');
  const lore = path.join(root,'Sources','Universes',universe,'Lore');
  const base = read(path.join(lore,'direction.json'));
  const style = {...base,...override,universe,book:base.book,
    linear_rgb:{...base.linear_rgb,...override.linear_rgb}};
  check(/^[\w.-]+\.html$/.test(style.book) && style.plates?.length && style.intent,'Incomplete art direction');
  check(style.edge_scale > 0 && style.edge_scale <= 2 && Object.values(style.linear_rgb).every(
    a => Array.isArray(a) && a.length===3 && a.every(v=>Number.isFinite(v) && v>=0 && v<=1)), 'Invalid finish');
  const book = fs.readFileSync(path.join(lore,style.book),'utf8');
  const images = style.plates.map(key=>{
    check(id.test(key),'Invalid plate');
    const match = book.match(new RegExp('\\.img-'+key+'\\{--img:url\\((data:image/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+)\\)'));
    check(match,'Missing illustration in '+style.book+': '+key);
    return match[1];
  });
  style.plateHashes = images.map(hash);
  return {style,images};
}

function inputs(source,recipe) {
  const art = direction(source);
  const file = recipes().includes(recipe) ? path.join(__dirname,recipe,'parts.json') : recipe;
  check(file && /\.json$/i.test(file),'Select a recipe, parts.json or <name>.json');
  const data = read(file);
  const parts = data.fabrication?.parts ?? (path.basename(file)==='parts.json' ? data : null);
  check(parts,'Missing source recipe');
  check(['assembly','toolbox','compressor'].includes(parts.recipe),'Unknown recipe');
  check(parts.target_cm?.length===3 && parts.target_cm.every(n=>Number.isFinite(n)&&n>0),'Three positive target dimensions required');
  check([512,1024,2048,4096].includes(parts.bake?.resolution),'Invalid texture resolution');
  // Keep variants reproducible from the article. A finish may use another
  // role of this universe; changing a source swatch still invalidates the stamp.
  const palette=art.style.linear_rgb;
  if(parts.enamelRole!=null){
    check(typeof parts.enamelRole==='string' && Object.hasOwn(palette,parts.enamelRole),'Unknown enamel role');
    palette.enamel=palette[parts.enamelRole];
  }
  // Preserve supplemental finishes (e.g. safety yellow) from a local production
  // when replaying an article outside its original directory.
  const stored=data.fabrication?.direction;
  if(stored?.universe===art.style.universe){
    for(const {finish} of parts.pieces||[]){
      const rgb=stored.linear_rgb?.[finish];
      if(finish && !Object.hasOwn(palette,finish) && Array.isArray(rgb) && rgb.length===3 &&
        rgb.every(v=>Number.isFinite(v)&&v>=0&&v<=1))palette[finish]=rgb;
    }
  }
  return {...art,parts,stamp:inputsFromParts(art,parts)};
}

function inputsFromParts(art,parts) {
  const dependencies=scripts.map(n=>hash(fs.readFileSync(path.join(__dirname,n))));
  return hash(JSON.stringify([art.style,parts,dependencies]));
}

function blender(file,args) {
  try {
    execFileSync(require('../../Workshop/Core/finitions.js').blender(),
      ['-b','--factory-startup','--disable-autoexec','--python-exit-code','1','-P',path.join(__dirname,'work.py'),'--',file,...args],
      {timeout:900000,windowsHide:true,maxBuffer:32<<20,encoding:'utf8',stdio:'pipe'});
  } catch(e) {
    throw Error(file+' failed: '+[e.stdout,e.stderr,e.message].filter(Boolean).map(x=>x.slice(-1300)).join('\n'));
  }
}

function review(dir,art) {
  const esc = s => String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const qa = read(path.join(dir,'qa.json'));
  const shots = qa.joints.length ? [...views,'7_motion'] : views;
  const names = ['Front','Profile','Back','Top','Three-quarter','Wireframe','Articulation'];
  const figure = (url,title)=>'<figure><img src="'+url+'"><figcaption>'+esc(title)+'</figcaption></figure>';
  return '<!doctype html><meta charset="utf-8"><title>Fabrication · '+esc(art.parts.recipe)+'</title>'+
    '<style>body{max-width:1100px;margin:auto;padding:32px;background:#171819;color:#faf4e8;font:18px/1.5 system-ui}section{display:grid;grid-template-columns:1fr 1fr;gap:16px}figure{margin:0}img{width:100%}figcaption{color:#ebbb88}</style>'+
    '<h1>'+esc(art.style.universe)+' / '+esc(art.parts.recipe)+'</h1><p>'+esc(art.style.intent)+'</p><section>'+
    art.images.map((img,i)=>figure(img,art.style.book+' · '+art.style.plates[i])).join('')+
    '</section><h2>Visual review pending</h2><p>'+qa.triangles+' triangles · '+Object.values(qa.dims_cm).join(' × ')+
    ' cm · '+qa.joints.length+' joints</p><section>'+shots.map((v,i)=>figure('views/'+v+'.png',names[i])).join('')+'</section>';
}

function fingerprint(dir) {
  const qa = read(path.join(dir,'qa.json'));
  check(qa.passed === true,'Geometry rejected');
  const files = ['model.glb','parts.json','joints.json','direction.json','qa.json','review.html',
    ...views.map(n=>'views/'+n+'.png')];
  if(qa.joints.length) files.push('views/7_motion.png');
  if(qa.file_size_kb.fbx) files.push('model.fbx');
  return hash(JSON.stringify(files.map(n=>hash(fs.readFileSync(path.join(dir,n))))));
}

const catalog = require('../../Workshop/Core/catalogue.js');
const categories = ['Architecture','Farming','Food','Furniture','Industrial','Kitchen','Nature','Sport','Tech','Tools','Urban','Vehicles','Weapons'];
const typical = {
  Kitchen: /toaster|grille pain|frigo|refrigerateur|glaciere|cooler|cuisiniere|microwave|micro ondes/,
  Tech: /scanner|lecteur|imprimante|printer|reader|borne de lecture|charging|recharge|display|barcode/,
  Sport: /podium|starting|finish|turn board|^0?8 start|^11 turn/,
  Tools: /toolbox|compressor|compresseur|vise|etau|jack|cric|work light|ruban|tape dispenser|cable/,
  Industrial: /conveyor|convoyeur|palette|pallet|scale|balance|trolley|socle|bac isotherme|chariot|service cart|support roulant|dolly|support.*bacs|rouleaux|livraison isotherme|insulated|stackable|retour de colis|passe plat|barriere pivotante|barriere.*service|trappe|passe colis|hatch/,
  Urban: /auvent|awning|canopy|enseigne|\bsign\b|quai|rambarde|railing|garde corps|casier|locker|seuil|rampe|plateforme|access ramp|platform|retour|return|bus shelter|planter|bollard|litter bin|bike rack|barrier|cone|barriere|\bbench(?! vise)/,
  Furniture: /table|workbench|etabli|shelf|rack|presentoir|sacs|bag holder|dispenser|cabinet|chair/
};

function placement(recipe,parts) {
  const key = recipes().includes(recipe) ? recipe : path.basename(path.dirname(path.resolve(recipe)));
  const info = parts.catalog || {};
  const name = info.name || parts.title || key.replace(/^\d+-/,'').replace(/[-_]/g,' ').replace(/^./,c=>c.toUpperCase());
  check(typeof name==='string' && name.trim() && catalog.slug(name)!=='sans-nom','Supply catalog.name');
  const words = catalog.slug(key+' '+name).toLowerCase().replaceAll('-',' ');
  const category = info.category || categories.find(c=>c.toLowerCase()===String(parts.category).toLowerCase())
    || Object.keys(typical).find(c=>typical[c].test(words));
  check(categories.includes(category),'Set catalog.category in the recipe: '+categories.join(', '));
  return {category, name:name.trim(), slug:catalog.slug(name)};
}

function inspectArticle(dir, expected) {
  const fiche=catalog.lireFiche(catalog.fichePath(dir));
  const f=fiche.fabrication;
  check(f?.method==='Fabrication' && f.qa?.passed===true,'Missing Fabrication controls');
  check(hash(JSON.stringify(f))===fiche.fabricationHash,'Fabrication record changed');
  if(expected) check(f.inputs===expected,'Recipe, art direction or production scripts changed');
  const files=fs.readdirSync(dir).filter(n=>/\.(glb|gltf|fbx)$/i.test(n));
  check(files.length===1 && files[0]===f.file,'Unexpected catalogue models');
  const model=path.join(dir,f.file);
  check(!fs.lstatSync(model).isSymbolicLink() && hash(fs.readFileSync(model))===f.glb,'Catalogue model changed');
  return {dir,model,id:fiche.id,geometry:'passed',visual:fiche.statut};
}

function publish(dir,art,target) {
  const receipt=read(path.join(dir,'receipt.json'));
  check(receipt.inputs===inputsFromParts(art,art.parts),'Production scripts changed during fabrication');
  check(receipt.inputs===art.stamp && receipt.output===fingerprint(dir),'Unverified production');
  const {category,name,slug}=target;
  const rootDir=catalog.cheminRayon('Props');
  const parent=path.join(rootDir,category);
  const dest=path.join(parent,slug);
  const key='FAB-'+hash(art.style.universe+'/'+slug.toLowerCase()).slice(0,24);
  const existing=catalog.listerArticles({rayon:'Props',inclureTraitement:true}).find(entry=>entry.id===key || entry.fabrication?.inputs===art.stamp);
  if(existing) return inspectArticle(existing.chemin,art.stamp);
  check(!fs.existsSync(dest),'Existing article preserved: '+dest);
  for(const folder of [rootDir,parent]){
    if(fs.existsSync(folder)) check(!fs.lstatSync(folder).isSymbolicLink() && !fs.existsSync(catalog.fichePath(folder)),'Invalid catalogue category');
  }
  fs.mkdirSync(parent,{recursive:true});
  const temp=fs.mkdtempSync(path.join(parent,'.fabrication-'));
  try {
    const file=slug+'.glb';
    fs.copyFileSync(path.join(dir,'model.glb'),path.join(temp,file));
    const qa=read(path.join(dir,'qa.json'));
    const fabrication={method:'Fabrication',inputs:art.stamp,file,glb:hash(fs.readFileSync(path.join(temp,file))),
      parts:art.parts,direction:art.style,joints:read(path.join(dir,'joints.json')),qa,
      views:views.concat(qa.joints.length?['7_motion']:[]).map(view=>({
        view,sha256:hash(fs.readFileSync(path.join(dir,'views',view+'.png')))
      }))};
    const fiche={id:key,name,section:'Props/'+category,status:'to-validate',origin:'Fabrication',
      tags:[],contexts:[art.style.universe],corrections:[],history:[{date:new Date().toISOString(),action:'creation'}],
      fabrication,fabricationHash:hash(JSON.stringify(fabrication))};
    write(path.join(temp,slug+'.json'),fiche);
    inspectArticle(temp,art.stamp);
    try { fs.renameSync(temp,dest); }
    catch(error){
      if(!fs.existsSync(catalog.fichePath(dest)) || read(catalog.fichePath(dest)).id!==key) throw error;
    }
    return inspectArticle(dest,art.stamp);
  } finally {
    if(fs.existsSync(temp)) fs.rmSync(temp,{recursive:true,force:true});
  }
}

function produce(source,recipe,destination,option) {
  if(destination==='--trial') return trial(source,recipe,option);
  const art=inputs(resolveSource(source,destination || path.join(process.cwd(),'output')),recipe);
  const previous=catalog.listerArticles({rayon:'Props',inclureTraitement:true}).find(entry=>entry.fabrication?.inputs===art.stamp);
  if(previous && !destination) return inspectArticle(previous.chemin,art.stamp);
  const target=placement(recipe,art.parts);
  const candidate=path.join(catalog.cheminRayon('Props'),target.category,target.slug);
  if(!previous && fs.existsSync(candidate)) throw Error('Existing article preserved: '+candidate);
  if(destination) {
    check(!catalog.dedans(destination) && path.resolve(destination)!==catalog.racine(),'Omit the folder for catalogue delivery');
    if(fs.existsSync(destination)){
      verify(source,recipe,destination);
      return publish(destination,art,target);
    }
    const result=trial(source,recipe,destination,option,art);
    return {...result,catalog:publish(result.dir,art,target)};
  }
  const work=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'fabrication-'));
  try {
    const result=trial(source,recipe,path.join(work,'output'),undefined,art);
    return publish(result.dir,art,target);
  } finally { fs.rmSync(work,{recursive:true,force:true}); }
}


function trial(source,recipe,destination,option,prepared) {
  check(!option || option==='--fbx','Only --fbx is supported');
  check(destination && !catalog.dedans(destination) && path.resolve(destination)!==catalog.racine(),'Trial requires a folder outside Catalog');
  const art = prepared || inputs(resolveSource(source,destination),recipe);
  const dir = path.resolve(destination);
  check(!fs.existsSync(dir),'Use a new destination to preserve the previous version');
  const parent = path.dirname(dir);
  fs.mkdirSync(parent,{recursive:true});
  const temp = fs.mkdtempSync(path.join(parent,'.archi-'));
  try {
    write(path.join(temp,'parts.json'),art.parts);
    write(path.join(temp,'direction.json'),art.style);
    blender('build.py',[temp,art.parts.recipe,...(option?[option]:[])]);
    blender('asset_qa.py',[temp]);
    blender('render_board.py',[path.join(temp,'model.glb'),path.join(temp,'views')]);
    fs.writeFileSync(path.join(temp,'review.html'),review(temp,art));
    // PBR maps are already embedded in the GLB.
    fs.rmSync(path.join(temp,'code_textures'),{recursive:true,force:true});
    const receipt = {method:'Fabrication',inputs:art.stamp,output:fingerprint(temp),visual:'pending'};
    write(path.join(temp,'receipt.json'),receipt);
    check(!fs.existsSync(dir),'Destination appeared during generation');
    fs.renameSync(temp,dir);
    return {dir,review:path.join(dir,'review.html'),...receipt};
  } finally {
    if(fs.existsSync(temp)) fs.rmSync(temp,{recursive:true,force:true});
  }
}

function verify(source,recipe,dir) {
  const art = inputs(resolveSource(source,dir),recipe);
  if(fs.existsSync(catalog.fichePath(dir))) return inspectArticle(dir,art.stamp);
  const receipt = read(path.join(dir,'receipt.json'));
  check(receipt.inputs===art.stamp,'Art direction, dependencies or recipe changed');
  check(receipt.output===fingerprint(dir),'Export, QA or views changed');
  return {geometry:'passed', visual:'pending',review:path.join(dir,'review.html')};
}

// Restrict the audit to the project's newly fabricated hard surfaces. Reused
// assets, characters and animation clips have different provenance.
function verifyBatch(source,dir) {
  const found = new Set(), problems = [];
  function scan(folder) {
    const fiche=catalog.fichePath(folder);
    if(fs.existsSync(fiche) && read(fiche).fabrication){
      found.add(folder);
      return;
    }
    for (const file of fs.readdirSync(folder,{withFileTypes:true})) {
      const item = path.join(folder,file.name);
      if (file.isSymbolicLink()) problems.push('Unverified link: '+item);
      else if (file.isDirectory()) scan(item);
      else if (/^(receipt|parts)\.json$/i.test(file.name) || /\.(fbx|glb|gltf)$/i.test(file.name)) {
        found.add(folder);
        if (/\.(fbx|glb|gltf)$/i.test(file.name) && !['model.glb','model.fbx'].includes(file.name))
          problems.push('Unverified export: '+item);
      }
    }
  }
  scan(dir);
  check(found.size,'No hard surfaces found');
  for(const folder of found) {
    try {
      const fiche=catalog.fichePath(folder);
      if(fs.existsSync(fiche) && read(fiche).fabrication){
        verify(source,fiche,folder);
        continue;
      }
      verify(source,path.join(folder,'parts.json'),folder);
      const qa = read(path.join(folder,'qa.json'));
      check(Boolean(qa.file_size_kb.fbx)===fs.existsSync(path.join(folder,'model.fbx')), 'Unverified FBX');
    } catch(e) { problems.push(folder+': '+e.message); }
  }
  check(!problems.length,problems.join('\n'));
  return {geometry:'passed', visual:'pending',checked:[...found]};
}


// Only accept a delivery tied to the task's committed recipe on the active branch.
// No rendering, publication or Git writes in the close path.
// Compatibility for older callers. New orders record the deliverable at intake.
function inferDelivery(task) {
  const title = (task.titre || '').trim();
  if (/^(?:fabriquer|modéliser|modeliser|fabricate|3d model)\s+/i.test(title)) return true;
  if (/(?:modéliser|modeliser|model|produce|make|concevoir|construire)[^\n]*(?:\bGLB\b|modèle 3D|3D (?:model|asset))/i.test(title+'\n'+task.details)) return true;
  return /(?:fabriquer|fabricate|produire|livrer|create|build|deliver|créer)[^\n]*(?:\bGLB\b|modèle 3D|3D (?:model|asset))/i.test(task.titre+'\n'+task.details)
    || /^(?:fabrication|fabricate|fabriquer)\b/i.test(task.titre) && /\b(?:GLB|asset|Fabrication)\b/i.test(task.details);
}

function requiresDelivery(task) {
  return task.livrable == null ? inferDelivery(task) : task.livrable === 'fabrication';
}

function deliveryProof(task,depot,commits) {
  const git = (...args) => execFileSync('git',['-C',depot,...args],{
    encoding:'utf8',windowsHide:true,timeout:15000,stdio:['ignore','pipe','pipe']
  });
  const files = new Map();
  for(const {sha} of commits) {
    const changed = git('diff-tree','--root','--no-commit-id','--name-only','-r','-z',sha).split('\0');
    for(const file of changed) {
      if(!/^Tools\/Props\/[a-z0-9_-]+\/parts\.json$/i.test(file) || files.has(file)) continue;
      if(!git('branch','--contains',sha,'--format=%(HEAD)').includes('*')) continue;
      files.set(file,sha);
    }
  }
  const brief = task.titre+'\n'+task.details;
  const expected = requiresDelivery(task);
  if (!expected && !files.size) return [];
  check(files.size,'Fabrication: commit Tools/Props/<name>/parts.json with '+task.id+' before finishing');
  const articles = catalog.listerArticles({rayon:'Props',inclureTraitement:true}).filter(a=>a.fabrication);
  const dims = brief.match(/(\d+(?:[.,]\d+)?)\s*×\s*(\d+(?:[.,]\d+)?)\s*×\s*(\d+(?:[.,]\d+)?)\s*cm/i);
  return Array.from(files,([file,sha])=>{
    const bytes = git('show',sha+':'+file);
    check(git('show','HEAD:'+file)===bytes,'Recipe changed since '+sha);
    const parts = JSON.parse(bytes.replace(/^\uFEFF/,''));
    if(dims && files.size===1) check(dims.slice(1).every((v,i)=>Number(v.replace(',','.'))===parts.target_cm[i]),'Dimensions differ from '+task.id);
    const key = file.split('/')[2];
    const target = placement(key,parts);
    const matches = articles.filter(a=>JSON.stringify(a.fabrication.parts)===JSON.stringify(parts));
    check(matches.length===1,'Fabrication: expected one published article for '+key+' in Catalog/Props/'+target.category+' (Saved is not a delivery)');
    const a = matches[0], dir = a.chemin;
    const parent = path.join(catalog.cheminRayon('Props'),target.category);
    check(path.dirname(dir)===parent && ![catalog.cheminRayon('Props'),parent,dir].some(d=>fs.lstatSync(d).isSymbolicLink()),'Incorrect category: expected '+parent);
    const f = a.fabrication;
    check(f.file===target.slug+'.glb' && a.statut!=='elimine' && a.statut!=='a-corriger','Invalid or rejected article: '+dir);
    const universe = f.direction.universe;
    if (/proph[ée]tie/i.test(brief)) check(universe==='Prophetie','Wrong universe');
    check(views.every(view=>f.views.some(v=>v.view===view && /^[a-f0-9]{64}$/.test(v.sha256))),'Missing review views');
    const result = inspectArticle(dir,inputsFromParts({style:f.direction},parts));
    return {article:result.id,model:path.relative(catalog.racine(),result.model).split(path.sep).join('/'),commit:sha,glb:f.glb};
  });
}

module.exports = {placement,requiresDelivery,deliveryProof,verifyBatch,route,localDirection,direction,produce,trial,verify};
