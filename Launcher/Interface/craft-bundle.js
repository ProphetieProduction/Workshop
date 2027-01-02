'use strict';
const fs=require('node:fs'),path=require('node:path');
// Only public code and blank source templates. Never serve private Saved pages or user files.
const read=rel=>fs.readFileSync(path.resolve(__dirname,'../../Tools',rel),'utf8');
function bundle(product){
  const templates={};
  if(product==='VoiceForge'){
    templates.Auditions=read('VoiceForge/Auditions/Studio.html')
      .replace('// __BLIND__',()=>read('VoiceForge/Auditions/index.js'))
      .replace('const data=__DATA__;','const data=window.frameElement.session;');
  }else if(product==='TriCatalogue'){
    const nonce=require('node:crypto').randomBytes(18).toString('base64');
    const hosted=html=>html.replace(/script-src [^;]+;/,"script-src 'self' 'nonce-"+nonce+"' 'wasm-unsafe-eval'; connect-src 'self' blob: data:; worker-src blob:;")
      .replaceAll('<script>','<script nonce="'+nonce+'">');
    templates.Library=read('TriCatalogue/Library/Review.html')
      .replace('/*GARAGE*/',()=>read('Garage/profile.js'))
      .replace('/*SELECTION*/',()=>read('TriCatalogue/Library/selection.js'))
      .replace('/*DATA*/null','window.frameElement.session')
      .replace('<script>','<script type="module" src="/model-viewer.min.js"></script><script>');
    templates['Living Catalogue']=read('TriCatalogue/LivingCatalogue/index.html')
      .replace('<a href="../../../Tools/Workshop/Review/index.html">Workshop ↗</a>','')
      .replace(/<script src="([^"]+)"><\/script>/g,(_,src)=>{
        const file={'../Library/selection.js':'TriCatalogue/Library/selection.js','../../Garage/profile.js':'Garage/profile.js',
          'model.js':'TriCatalogue/LivingCatalogue/model.js','app.js':'TriCatalogue/LivingCatalogue/app.js'}[src];
        if(!file)throw Error('Unknown dependency');
        return '<script>'+read(file)+'</script>';
      }).replace('</body>','<script type="module" src="/model-viewer.min.js"></script></body>');
    for(const key of Object.keys(templates))templates[key]=hosted(templates[key]);
  }else throw Error('Unknown host');
  for(const [name,html] of Object.entries(templates)){
    const id=name.toLowerCase().replaceAll(' ','');
    const menu='<script defer src="/Launcher/Interface/experience.js" data-experience="'+id+'" data-title="'+name+'"></script>';
    templates[name]=html.replace("script-src 'unsafe-inline';","script-src 'self' 'unsafe-inline'; connect-src 'self';")
      .replace('</title>','</title>'+menu);
  }
  return fs.readFileSync(path.join(__dirname,'craft-host.js'),'utf8')+
    '\n;(()=>{const templates='+JSON.stringify(templates)+';\n'+read(product+'/workspaces.js')+'\n})();';
}
function serve(req,res,product){
  const body=req.method==='HEAD'?undefined:bundle(product);
  res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
  res.end(body);
  return true;
}
module.exports={bundle,serve};
