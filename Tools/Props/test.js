'use strict';
// node Tools/Props/test.js [verified-output-parent]  (no shared writes)
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const {spawnSync} = require('node:child_process');
const assert = require('node:assert/strict');
const temp = fs.mkdtempSync(path.join(os.tmpdir(),'fabrication-test-'));
Object.assign(process.env,{GROK_TACHES_DB:path.join(temp,'tasks.db'),GROK_DONNEES:temp,GROK_TACHES_SANS_EXPORT:'1',
  GROK_TACHES_SANS_MD:'1',GROK_TACHES_GIT:'1',GROK_DEPOTS:JSON.stringify({'grok-engine':path.join(temp,'depot')}),
  GROK_PROJETS:path.resolve(__dirname,'../../Workshop/Core/projets-essai.json')});
const P = require('../../Workshop/Core/projets.js');
const props = require('./index.js');
const blender = require('../../Workshop/Core/finitions.js').blender();

// The real close path against an isolated Workshop database and Git repository.
function testDelivery(article) {
  const repo=path.join(temp,'depot');
  const folder=path.join(repo,'Tools','Props','toaster');
  fs.mkdirSync(folder,{recursive:true});
  const git=(...args)=>require('node:child_process').execFileSync('git',['-C',repo,'-c','user.name=Test','-c','user.email=test@example.org',...args],{windowsHide:true});
  git('init','-q');
  git('commit','--allow-empty','-qm','Initial');
  const T=require('../../Workshop/Core/taches.js');
  assert.ok(path.resolve(T.fichierBase()).startsWith(temp+path.sep));
  try {
    const t=T.ajouter({projet:'grok-engine',titre:'Fabriquer un grille-pain',details:'Livrer un modèle 3D en GLB pour Prophétie',demandeur:'codex',source:'chat'});
    T.changer(t.id,'prendre','dev','',{attribuer:true});
    const finish=()=>T.changer(t.id,'finir','dev','OK');
    assert.throws(finish,/commit/);
    fs.copyFileSync(path.join(__dirname,'toaster','parts.json'),path.join(folder,'parts.json'));
    git('add','Tools/Props/toaster/parts.json');
    git('commit','-qm','Toaster '+t.id);
    const moved=path.join(temp,'outside');
    fs.renameSync(article.dir,moved);
    assert.throws(finish,/published article/);
    const wrong=path.join(process.env.GROK_CATALOGUE,'Props','Tools','wrong');
    fs.mkdirSync(path.dirname(wrong),{recursive:true});
    fs.renameSync(moved,wrong);
    assert.throws(finish,/Incorrect category/);
    fs.renameSync(wrong,article.dir);
    const original=fs.readFileSync(article.model);
    fs.appendFileSync(article.model,'bad');
    assert.throws(finish,/model changed/);
    fs.writeFileSync(article.model,original);
    assert.equal(finish().etat,'finie');
    const pending=T.aAnnoncer('grok-engine','2099-01-01').a_juger;
    assert.equal(pending.length,1);
    assert.equal(pending[0].demandeur,'codex');
    assert.match(pending[0].note,/Catalog\/Props\/Kitchen\/.*\.glb/);
    console.log('PASS Workshop delivery, commit, category, integrity and pending review');
  } finally { T.fermer(); }
}

const load = p => JSON.parse(fs.readFileSync(p,'utf8'));

// Move only vertex data. The declared node, pivot, materials, UVs and joints stay intact.
function detach(file, name, axis, metres) {
  const buf = fs.readFileSync(file);
  const end = 20+buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.toString('utf8',20,end));
  const obj = gltf.nodes.find(n=>n.name===name);
  const prim = gltf.meshes[obj.mesh].primitives[0];
  const accessor = gltf.accessors[prim.attributes.POSITION];
  const view = gltf.bufferViews[accessor.bufferView];
  assert.equal(accessor.componentType,5126);
  let offset = end+8+(view.byteOffset||0)+(accessor.byteOffset||0)+4*axis;
  for(let i=0;i<accessor.count;i++,offset+=view.byteStride||12)
    buf.writeFloatLE(buf.readFloatLE(offset)+metres,offset);
  fs.writeFileSync(file,buf);
}

try {
  process.env.GROK_CATALOGUE=path.join(temp,'Catalog');
  const route = P.production(temp);
  assert.ok(route.mechanicalProps.recipes.includes('toaster') && route.voice && route.motion && route.actors);
  assert.throws(()=>props.direction('NoSuchUniverse'));
  for(const [name,joints] of [['toolbox',4],['compressor',7],['toaster',2]]) {
    const dir = path.join(temp,name);
    if(process.argv[2]) fs.cpSync(path.join(process.argv[2],name),dir,{recursive:true});
    else props.trial('Prophetie',name,dir);
    assert.equal(props.verify('Prophetie',name,dir).visual,'pending');
    assert.equal(props.verifyBatch('Prophetie',dir).checked.length,1);
    const article=props.produce('Prophetie',name,dir);
    if(name==='toaster') testDelivery(article);
    const fiche=article.model.replace(/\.glb$/,'.json');
    assert.equal(path.basename(path.dirname(article.dir)),name==='toaster'?'Kitchen':'Tools');
    assert.equal(article.visual,'a-valider');
    assert.equal(fs.readdirSync(article.dir).length,2);
    assert.deepEqual(load(fiche).fabrication.parts,load(path.join(dir,'parts.json')));
    assert.equal(props.verifyBatch('Prophetie',article.dir).checked.length,1);
    const renamed=article.dir+'-renamed';
    fs.renameSync(article.dir,renamed);
    const record=path.join(renamed,path.basename(fiche));
    const accepted=load(record);
    accepted.status='kept';
    fs.writeFileSync(record,JSON.stringify(accepted));
    assert.equal(props.produce('Prophetie',name).dir,renamed);
    assert.equal(props.produce('Prophetie',record).visual,'retenu');
    fs.appendFileSync(path.join(renamed,accepted.fabrication.file),'modified');
    assert.throws(()=>props.verifyBatch('Prophetie',renamed),/model changed/);
    const orphan = path.join(dir,'untracked.glb');
    fs.writeFileSync(orphan,'');
    assert.throws(()=>props.verifyBatch('Prophetie',dir),/Unverified export/);
    fs.unlinkSync(orphan);
    assert.equal(fs.existsSync(path.join(dir,'model.fbx')),false);
    const qa = load(path.join(dir,'qa.json'));
    assert.equal(qa.joints.length,joints);
    assert.deepEqual(qa.floating,[]);
    assert.throws(()=>props.trial('Prophetie',name,dir),/new destination/);
    const profile = path.join(temp,'direction.json');
    fs.writeFileSync(profile,JSON.stringify({universe:'Prophetie',linear_rgb:{enamel:[0,0,0.7]}}));
    assert.equal(P.production(dir).art,profile);
    assert.equal(props.direction(profile).style.linear_rgb.enamel[2],0.7);
    assert.throws(()=>props.verify('Prophetie',name,dir),/Art direction/);
    fs.unlinkSync(profile);
    if(name==='toaster') continue;
    if(name==='compressor') detach(path.join(dir,'model.glb'),'Needle0',1,0.12);
    else detach(path.join(dir,'model.glb'),'Handle',1,0.10);
    assert.throws(()=>props.verify('Prophetie',name,dir),/changed/);
    const result = spawnSync(blender,['-b','--factory-startup','--disable-autoexec','--python-exit-code','1',
      '-P',path.join(__dirname,'asset_qa.py'),'--',dir],{encoding:'utf8',timeout:120000});
    assert.equal(result.status,1);
    const failed = load(path.join(dir,'qa.json'));
    assert.equal(failed.passed,false);
    assert.ok(failed.errors.includes('Disconnected geometry'));
    assert.equal(failed.triangles,qa.triangles);
    if(name==='compressor') assert.deepEqual(failed.dims_cm,qa.dims_cm);
    console.log(name,'detached geometry rejected',failed.errors[0]);
  }
  console.log('PASS routes, profiles, provenance, three articulated GLBs and both injected faults');
} finally {
  fs.rmSync(temp,{recursive:true,force:true});
}
