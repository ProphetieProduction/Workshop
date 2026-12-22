'use strict';
// node test-module.js [--blender] — isolated HTTP handoff, no real publication.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {Readable,Writable}=require('node:stream');
const {finished}=require('node:stream/promises');
const {setTimeout:wait}=require('node:timers/promises');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'workshop-print-test-'));
Object.assign(process.env,{TMP:tmp,TEMP:tmp,TMPDIR:tmp,GROK_DONNEES:tmp,GROK_CATALOGUE:path.join(tmp,'Catalog'),
  GROK_TACHES_DB:path.join(tmp,'test.db'),GROK_HARDWARE_DIR:path.join(tmp,'Hardware'),
  GROK_TACHES_SANS_EXPORT:'1',GROK_TACHES_SANS_MD:'1',PYTHONDONTWRITEBYTECODE:'1'});
const mod=require('./module');
const catalog=require('../../Workshop/Core/catalogue');
assert.equal(catalog.racine(),path.join(tmp,'Catalog'));
assert.equal(os.tmpdir(),tmp);
async function call(route,input,status=200,origin='http://192.168.1.11:8000'){
  const req=Readable.from(input?[Buffer.from(JSON.stringify(input))]:[]);
  req.method=input?'POST':'GET';
  req.headers={'content-type':'application/json',origin,host:'192.168.1.11:8000'};
  const chunks=[];
  const res=new Writable({write(chunk,encoding,cb){chunks.push(chunk);cb();}});
  res.writeHead=(code,headers)=>{res.status=code;res.type=headers['Content-Type'];};
  assert.equal(await mod.api(req,res,route),true,route);
  await finished(res);
  const data=Buffer.concat(chunks);
  assert.equal(res.status,status,route+' '+data.toString('utf8',0,150));
  return res.type.includes('json')?JSON.parse(data):data;
}
async function triCatalogue(article){
  const {once}=require('node:events');
  const probe=require('node:net').createServer();
  probe.listen(0,'127.0.0.1');
  await once(probe,'listening');
  const port=probe.address().port;
  await new Promise(resolve=>probe.close(resolve));
  const server=require('node:child_process').spawn(process.execPath,[require.resolve('../Catalogue/TriCatalogue/serveur')],{
    windowsHide:true,env:{...process.env,WORKSHOP_PORT:String(port),TRI_ROOTS:catalog.racine(),TRI_JOURNAL:path.join(tmp,'journal.txt')}
  });
  try{
    const [message]=await once(server.stdout,'data',{signal:AbortSignal.timeout(10000)});
    assert.match(message.toString(),/TriCatalogue sur/);
    const res=await fetch('http://127.0.0.1:'+port+'/api/articles?dossier='+encodeURIComponent(catalog.racine()),{signal:AbortSignal.timeout(10000)});
    const list=await res.json();
    assert.equal(res.status,200,JSON.stringify(list));
    assert.equal(list.length,1);
    const [entry]=list;
    assert.equal(entry.id,article.id);
    assert.equal(entry.statut,'a-valider');
    assert.equal(entry.apercu.sorte,'modele');
    console.log('TriCatalogue OK',entry.nom,entry.statut,entry.apercu.sorte);
  }finally{
    if(server.exitCode==null){server.kill();await once(server,'exit');}
  }
}
async function main(){
  const {recipes,universes}=await call('recipes');
  const palette=universes.find(u=>u.id==='Prophetie').palette;
  const input={recipe:'toaster',name:'Temporary toaster',universe:'Prophetie',scale:1.2,resolution:512,tint:palette.ivory};
  for(const item of recipes){
    const {parts}=await call('recipe/'+item.id);
    assert.equal(parts.joints?.length||0,item.joints,item.id);
    assert.deepEqual(parts.target_cm,item.dims);
  }
  await call('recipe/..',null,404);
  await call('trial',input,403,'http://foreign.invalid');
  for(const bad of [{scale:3},{name:'../bad'},{recipe:'../bad'},{tint:'#123456'},{destination:'output'}]){
    await call('trial',{...input,...bad},bad.recipe?404:400);
  }
  await call('publish',{id:'unknown'},404);
  console.log('Recipes, pivots, validation and origin OK:',recipes.length);
  if(!process.argv.includes('--blender'))return;
  console.log(tmp);
  let {job}=await call('trial',input);
  const id=job.id;
  await call('publish',{id},409);
  assert.equal((await call('trial',input)).job.id,id);
  while(['queued','building'].includes(job.state)){
    await wait(500);
    job=(await call('job/'+id)).job;
  }
  console.log(job);
  assert.equal(job.state,'ready');
  assert.equal(job.qa.passed,true);
  assert.equal(job.views.length,7);
  for(const view of job.views)assert.equal((await call('view/'+id+'/'+view)).toString('ascii',1,4),'PNG');
  const model=await call('model/'+id);
  assert.equal(model.toString('ascii',0,4),'glTF');
  assert.equal(catalog.listerArticles({rayon:'Props'}).length,0);
  const printed=(await call('publish',{id})).job;
  assert.equal(printed.state,'published');
  assert.deepEqual((await call('publish',{id})).job,printed);
  const articles=catalog.listerArticles({rayon:'Props'});
  assert.equal(articles.length,1);
  const [article]=articles;
  const f=article.fabrication;
  assert.equal(article.id,printed.article.id);
  assert.deepEqual(fs.readFileSync(path.join(article.chemin,f.file)),model);
  assert.equal(fs.readdirSync(article.chemin).length,2);
  assert.deepEqual(f.parts.target_cm,[36,21.6,22.8]);
  assert.deepEqual(f.direction.linear_rgb.enamel,f.direction.linear_rgb.ivory);
  assert.equal(require('./index').verifyBatch('Prophetie',article.chemin).checked.length,1);
  await call('trial',input,409);
  console.log('Delivery OK',printed.article,article.statut);
  await triCatalogue(article);
}
main().catch(err=>{console.error(err);process.exitCode=1;}).finally(()=>fs.rmSync(tmp,{recursive:true,force:true}));
