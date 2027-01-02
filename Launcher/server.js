'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const registry = require('./Registry/modules');
const { discover } = require('./inventory');
const libraries = require(require('./layout').shared('Catalog/libraries'));
const codeRoot = path.resolve(__dirname, '..');
const root = process.env.WORKSHOP_DEPOT ? path.resolve(process.env.WORKSHOP_DEPOT) : codeRoot;
const layout=require('./layout');
const viewerDir=path.join(__dirname,'3D/model-viewer');
const viewer=fs.existsSync(path.join(viewerDir,'index.js'))?require(viewerDir):null;
const motion=require('./motion');
const product=require('./product');
const userSettings=require('./user-settings');
const workshopProxy=require('./workshop-proxy');
const updater=require('./updater');
const channels=require('./channels');
const assets = new Map([
  ['/', ['Launcher/index.html','text/html']],
  ['/ui.js',['Launcher/ui.js','text/javascript']],
  ['/langue-ui.js',['Launcher/langue-ui.js','text/javascript']],
  ['/studio-ui.js',['Launcher/studio-ui.js','text/javascript']],
  ['/studios.css',['Launcher/studios.css','text/css']],
  ['/ui.css',['Launcher/ui.css','text/css']],
  ['/mobile.js',['Launcher/Interface/mobile.js','text/javascript']],
  ['/manifest.webmanifest',['Launcher/Interface/manifest.webmanifest','application/manifest+json']],
  ['/apple-touch-icon.png',['Launcher/Interface/apple-touch-icon.png','image/png']],
  ['/icon-192.png',['Launcher/Interface/icon-192.png','image/png']],
  ['/icon-512.png',['Launcher/Interface/icon-512.png','image/png']],
  ['/favicon.ico',['Launcher/Interface/favicon.ico','image/x-icon']],
  ['/Launcher/Interface/experience.js',[path.relative(codeRoot,layout.shared('Interface/experience.js')),'text/javascript']],
  ['/Launcher/Interface/tool-dock.js',[path.relative(codeRoot,layout.shared('Interface/tool-dock.js')),'text/javascript']],
  ['/workshop.js',[path.relative(codeRoot,layout.shared('Interface/workshop.js')),'text/javascript']],
  ['/workshop.css',[path.relative(codeRoot,layout.shared('Interface/workshop.css')),'text/css']],
  ...(viewer?[['/model-viewer.min.js',[path.relative(codeRoot,viewer.file),'text/javascript']]]:[])
]);
const os = require('node:os');
// Home network access: the Launcher is the one door for the tablet and the phone.
// Only private-network clients are served, and only when they name this computer
// (its loopback names, its own private addresses or its Windows name), so a
// foreign website cannot drive it through DNS rebinding or a cross-site request.
const plainAddress = value => String(value || '').replace(/^::ffff:/i, '').toLowerCase();
function privateIPv4(ip) {
  const p = String(ip).split('.');
  if (p.length !== 4 || p.some(x => !/^\d{1,3}$/.test(x) || +x > 255)) return false;
  const a = +p[0], b = +p[1];
  return a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 169 && b === 254);
}
function loopbackClient(req) {
  const a = plainAddress(req.socket?.remoteAddress);
  return a === '::1' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(a);
}
function privateClient(req) {
  const a = plainAddress(req.socket?.remoteAddress);
  return loopbackClient(req) || privateIPv4(a) || /^(fc|fd)[0-9a-f]{2}:/.test(a) || /^fe[89ab][0-9a-f]:/.test(a);
}
function ownNames() {
  const names = new Set(['localhost', '127.0.0.1', '[::1]']);
  const host = os.hostname().toLowerCase();
  names.add(host); names.add(host + '.local');
  for (const list of Object.values(os.networkInterfaces()))
    for (const inf of list || [])
      if ((inf.family === 'IPv4' || inf.family === 4) && !inf.internal) names.add(inf.address);
  return names;
}
function knownHost(header, port) {
  const m = /^(\[[0-9a-f:]+\]|[^:\s]+)(?::(\d+))?$/i.exec(String(header || ''));
  if (!m || (m[2] !== undefined && Number(m[2]) !== port)) return false;
  return ownNames().has(m[1].toLowerCase());
}
function hostName(header) {
  return String(header || '').replace(/:\d+$/, '');
}
const catalogueOnline = services => services?.some(s=>s?.id==='catalogue' && s.en_ligne===true);
// Local storage and IndexedDB are tied to the origin. Keep one per checkout,
// including when Workshop starts or stops between editing sessions.
const installation=require('node:crypto').createHash('sha256').update(root).digest('hex');
const defaultPort=product.defaultPort;
function availability(tool, services, platform=process.platform) {
  const {id,offline,entry}=tool;
  if (offline) {
    if (!offline.ready) return 'Missing file · '+(offline.missing || offline.path);
    if (platform!=='win32') return 'Local opening requires Windows PowerShell.';
    return '';
  }
  if ((id==='crazy-threads' || id==='tri-catalogue') && !viewer?.ready())
    return 'Missing or damaged 3D viewer. Restore Launcher/3D/model-viewer and refresh.';
  if (!entry) return 'No interface found in '+tool.dir;
  if (id==='tri-catalogue') {
    if (!catalogueOnline(services) && !fs.existsSync(path.join(root,'Tools/TriCatalogue/standalone.js')))
      return 'Restore Tools/TriCatalogue/standalone.js and refresh.';
    return '';
  }
  if (id==='workshop') return services ? '' : 'Workshop is offline. Start Workshop separately, then refresh.';
  return registry.isMounted(id) ? '' : 'No local interface registered.';
}

async function services(port) {
  if (!Number.isInteger(port) || port<1 || port>65535) return null;
  const base='http://127.0.0.1:'+port;
  try {
    const response=await fetch(base+'/api/outils',{signal:AbortSignal.timeout(1200),redirect:'error'});
    const data=await response.json();
    if (response.ok && data.ok && Array.isArray(data.outils)) return data.outils;
  } catch { /* Standalone use without Workshop is normal. */ }
  return null;
}
async function snapshot({port=Number(process.env.WORKSHOP_PORT || 48000),catalogue}={}) {
  const online=await services(port);
  const tools=discover();
  const inventory=await Promise.all(tools.map(async t=>{
    const standalone=t.id==='tri-catalogue' && !catalogueOnline(online);
    const service=t.id==='workshop' || (t.id==='tri-catalogue' && !standalone);
    if(t.id==='perfect-motion' && motion.installed(root))
      return {id:t.id,name:t.name||t.dir,source:t.source,state:t.state,local:false,
        location:'checkout',reason:'',preview:motion.url};
    let reason=availability(t,online);
    if (standalone && !reason) reason=(await (catalogue||require(path.join(root,'Tools/TriCatalogue/standalone')).standalone()).status()).reason || '';
    let version;
    if (t.id === 'workshop') {
      try { version = require(layout.workshop('Core/version.js')); } catch { version = channels.loadConfig(root).tools?.Workshop?.version; }
    }
    return {id:t.id,name:t.name || t.dir,source:t.source,state:t.state,version,
      local:!!t.offline,location:t.offline?.location || (service?'service':standalone?'standalone':'checkout'),
      reason};
  }));
  return {tools,inventory,online:online!==null};
}
async function capabilities(options) {
  const {tools,inventory,online}=await snapshot(options);
  return require('./capabilities').describe(root,tools,inventory,online);
}

async function bootWorkshop(port){
  return require('./instances').once('service-workshop',async()=>{
    if(await services(port))return;
    const child=require('node:child_process').spawn(process.execPath,['serveur.js'],{
      cwd:layout.workshop('Interface'),windowsHide:true,stdio:'ignore',detached:true,
      env:{...process.env,WORKSHOP_PORT:String(port)}
    });
    let failed=false;
    child.once('error',()=>{failed=true;});child.unref();
    for(let attempt=0;attempt<50&&!failed;attempt++){
      await new Promise(done=>setTimeout(done,200));
      if(await services(port))return;
    }
    throw Error('Workshop could not start. Check the Workshop shortcut and refresh.');
  });
}
function create({startWorkshop,port, openLocal, openMotion, openDesktop, catalogue,
  studios=require('./studios').store(root),chooseStudioFolder,
  kits=require('./kits').store(),chooseKitFolder,workshopManager,managed=false,firewallChange=require('./home-network').changeFirewall}={}) {
  const fixedPort=port!==undefined?port:(process.env.WORKSHOP_PORT?Number(process.env.WORKSHOP_PORT):undefined);
  const wsManager=workshopManager||workshopProxy.createManager({
    root,
    workshopDir:layout.workshop(''),
    fixedPort,
    studios
  });
  const resolveWorkshopPort=()=>wsManager.currentPort()??fixedPort??48000;
  const checkWorkshopServices=async()=>fixedPort!==undefined?services(fixedPort):wsManager.services();
  const injectedCatalogue=Boolean(catalogue);
  let catalogueStarting=null;
  // The Catalogue stops itself when unused. Whenever a page needs it, let the
  // Workshop start it again so it uses the same studio folders as the Workshop.
  async function prepareCatalogue(start=true) {
    let wp=wsManager.currentPort()||fixedPort;
    let list=await services(wp);
    if (!list) {
      const canStart=fixedPort!==0 && (managed || startWorkshop || fixedPort===undefined);
      if (!canStart || (!managed && catalogue)) return null;
      try {
        if (startWorkshop) { await startWorkshop(resolveWorkshopPort()); wp=resolveWorkshopPort(); }
        else wp=await wsManager.ensureStarted();
      } catch(e) {
        if(catalogue && catalogue.url)return null;
        throw e;
      }
      list=await services(wp);
      if (!list) {
        if(catalogue && catalogue.url)return null;
        throw Object.assign(Error('Workshop is offline. Open it from the Launcher.'),{statut:502});
      }
    }
    const entry=list.find(s=>s?.id==='catalogue');
    if (start && entry && entry.en_ligne!==true) {
      if (!catalogueStarting) {
        const target=wp;
        catalogueStarting=(async()=>{
          const response=await fetch('http://127.0.0.1:'+target+'/api/ouvrir/catalogue',{
            method:'POST',redirect:'error',signal:AbortSignal.timeout(60000)
          });
          const data=await response.json().catch(()=>({}));
          if (!response.ok || !data.ok)
            throw Object.assign(Error(data.erreur||data.error||'Catalogue could not start.'),{statut:502});
        })().finally(()=>{catalogueStarting=null;});
      }
      await catalogueStarting;
    } else if (start && catalogueStarting) {
      await catalogueStarting;
    }
    return wp;
  }
  function localCatalogue() {
    if (!catalogue) catalogue=require(path.join(root,'Tools/TriCatalogue/standalone')).standalone();
    return catalogue;
  }
  const studioContext = require(require('./layout').shared('Storage/studio'));
  const modules = new Map(), mountedStudio = new Map();
  let picking=false,motionOpen=false;
  // Match ToolDock editor documents exactly. API and asset routes keep DENY.
  const editors = new Map([
    ['/m/barbershop/', {tool:'barbershop', hosts:['soulforge'], fitting:true}],
    ['/m/artdirection/', {tool:'art-director', hosts:['fabrication','garage','leveldesign']}],
    ['/m/garage/', {tool:'garage', hosts:['leveldesign']}],
    ['/m/leveldesign/atlas.html', {tool:'level-design', hosts:['garage']}]
  ]);
  // SoulForge loads these browser helpers before the user opens any editor.
  // Serving a helper must not start the other application's private API.
  const fittingScripts = new Map([
    ['/m/barbershop/api/look.js','Tools/CrazyThreads/BarberShop/look.js'],
    ['/m/voiceforge/api/delivery.js','Tools/VoiceForge/delivery.js'],
    ['/m/crazythreads/api/cabine.js','Tools/CrazyThreads/cabine.js']
  ]);
  function mount(tool,tools) {
    const mod=registry.loadModule(root,tool);
    if (mod.page && !fs.existsSync(mod.page))
      throw Object.assign(Error('Missing interface · '+path.relative(root,mod.page)),{statut:409});
    modules.set(mod.id,mod);
    mountedStudio.set(mod.id,studioContext.current());
    // Level Design also reads the Art Director API before opening the editor.
    if (tool.id==='level-design' && mountedStudio.get('artdirection')?.revision!==studioContext.current()?.revision) {
      const art=tools.find(t=>t.id==='art-director' && t.entry);
      if (art) mount(art,tools);
    }
    return mod;
  }
  function mountRequested(id) {
    const tools=discover(),tool=tools.find(t=>t.id===id);
    if (tool && !availability(tool)) mount(tool,tools);
  }
  const base = 'http://127.0.0.1:'+port;
  const server=http.createServer(async (req,res)=>{
    const host='127.0.0.1:'+server.address().port, origin='http://'+host;
    const read=['GET','HEAD'].includes(req.method);
    const here=loopbackClient(req);
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Frame-Options','DENY');
    res.setHeader('X-Content-Type-Options','nosniff');
    function send(status,body,type='text/plain') {
      res.writeHead(status,{'Content-Type':['application/wasm','image/png','image/x-icon'].includes(type)?type:type+'; charset=utf-8'});
      res.end(body);
    }
    const json=data=>send(200,JSON.stringify(data),'application/json');
    const file=(name,type)=>send(200,fs.readFileSync(name),type);
    try {
      if (!privateClient(req) || !knownHost(req.headers.host, server.address().port) ||
          (!read && req.headers.origin!=='http://'+req.headers.host) ||
          (req.headers['sec-fetch-site'] && !['same-origin','none'].includes(req.headers['sec-fetch-site'])))
        return send(403,'Open the launcher from its local address.');
      const url=new URL(req.url,origin), p=url.pathname;
      if(!here&&!require('./home-network').accessEnabled())return send(403,'Home network access is off.');
      if(p.startsWith('/api/craft-menu/')){
        const tools=discover();
        if(registry.menu(req,res,p,id=>tools.some(t=>t.id===id&&(t.entry||t.offline))))return;
      }
      if(p.startsWith('/Launcher/Interface/entrance/')&&require(layout.shared('Interface/entrance-assets'))(res,p))return;
      if(p==='/api/grok-keyboard')return await require('./keyboard')(req,res);
      if(p.startsWith('/desk/')&&require('./Registry/desks').route(req,res,p,
        id=>{
          if(id==='casting' && p==='/desk/casting/' && modules.has('soulforge')){
            res.setHeader('X-Frame-Options','SAMEORIGIN');
            res.setHeader('Content-Security-Policy',"frame-ancestors 'self'");
          }
          return discover().some(t=>t.offline&&t.id.replaceAll('-','')===id);
        }))return;
      // The fitting room uses the shared viewer for local models.
      // Keep browsing, arbitrary files and Explorer actions outside the launcher.
      const asset=url.searchParams.get('chemin')||'';
      const rehearsal=read && p==='/grok-3d/fichier' &&
        !asset.split('/').some(part=>!part||part.startsWith('.')||/[\\:]/.test(part)) &&
        modules.has('crazythreads') && /^(Catalog\/Characters|Tools\/SoulForge\/Models)\/.+\.glb$/i.test(asset);
      if (read && viewer && (p.startsWith('/grok-3d/three/')||p==='/grok-3d/rig.js'||rehearsal) &&
          require(path.join(__dirname,'3D/assets')).route(req,res,url)) return;
      if(motionOpen && req.method==='POST' && p===motion.url+'copy')return await motion.save(root,req,send);
      if(read && p.startsWith(motion.url))return motionOpen?studioContext.run(studios.context(),()=>motion.serve(root,p,send)):send(404,'Open Perfect Motion first.');
      if (read && assets.has(p)) {
        if (p==='/') res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
        const [name,type]=assets.get(p);
        if (p==='/') {
          const html=fs.readFileSync(path.join(codeRoot,name),'utf8').replaceAll('Prophecy Engine',product.name)
            .replace('<html lang="en">','<html lang="en" data-langue="'+require('./langue-app').langueInterface()+'">');
          return send(200,html,type);
        }
        if (p==='/manifest.webmanifest') {
          const mf=JSON.parse(fs.readFileSync(path.join(codeRoot,name),'utf8'));
          mf.name=product.name; mf.short_name=product.shortName;
          return send(200,JSON.stringify(mf,null,2)+'\n',type);
        }
        return file(path.join(codeRoot,name),type);
      }
      if(p==='/api/device-settings'){
        if(!here)return send(403,'Local launcher only.');
        const hn=require('./home-network');
        const state=async()=>({
          homeNetwork:hn.accessEnabled(),
          autostart:await hn.autostart(),
          autostartAvailable:hn.autostartAvailable(),
          windows:process.platform==='win32',
          switching,
          networkError
        });
        if(read)return json(await state());
        if(req.method!=='POST'||req.headers['x-launcher']!=='device-settings')return send(403,'Local launcher only.');
        let raw='';
        for await(const chunk of req){raw+=chunk;if(raw.length>2048)return send(413,'Request too large.');}
        let input;
        try{input=JSON.parse(raw);}catch{return send(400,JSON.stringify({error:'Invalid request.'}),'application/json');}
        if(!input||!['homeNetwork','autostart'].includes(input.setting)||typeof input.enabled!=='boolean')
          return send(400,JSON.stringify({error:'Invalid request.'}),'application/json');
        if(changingDevice||switching)return send(409,JSON.stringify({error:'Another change is still in progress.'}),'application/json');
        changingDevice=true;
        let error='',rebindAfter=false;
        try{
          if(input.setting==='autostart'){
            if(!hn.autostartAvailable())throw new Error('Start with Windows is available in the installed app.');
            await hn.autostart(input.enabled);
          }else if(input.enabled){
            if(!hn.accessEnabled()){
              await firewallChange(true);
              try{userSettings.save({homeNetwork:true});}
              catch(e){await firewallChange(false).catch(()=>{});throw e;}
            }
            rebindAfter=true;
          }else{
            // Stop serving the network before asking Windows to remove the rule.
            userSettings.save({homeNetwork:false});
            dropRemoteConnections();
            rebindAfter=true;
            try{await firewallChange(false);}
            catch(e){error='Home network access is off, but the Windows Firewall rule could not be removed. '+e.message; }
          }
        }catch(e){error=e.message;}
        changingDevice=false;
        const body=await state();
        if(error)body.error=error;
        if(rebindAfter){
          body.switching=true;
          switching=true;
          res.once('finish',()=>{setTimeout(()=>{rebind().catch(()=>{switching=false;});},100);});
          res.once('close',()=>{if(!res.writableFinished)setImmediate(()=>{if(switching)rebind().catch(()=>{switching=false;});});});
        }
        return send(error?400:200,JSON.stringify(body),'application/json');
      }
      if(p==='/api/home-network'){
        if(!here)return send(403,'Open this panel from the Launcher on the PC.');
        if(!read)return send(405,'Read only.');
        const enabled=require('./home-network').accessEnabled();
        return json({enabled,addresses:enabled?require('./home-network').panel(server.address().port).addresses:[],networkError});
      }
      if (read && p==='/installation') return json({installation,version:product.version,epoch:product.epoch,channel:channels.activeChannel({root}),product:product.name});
      if (read && p==='/api/product') return json({name:product.name,shortName:product.shortName,publisher:product.publisher,version:product.version,defaultStudioName:product.defaultStudioName});
      if (read && p==='/api/first-run') {
        if (!here) return send(403,'Local launcher only.');
        return json({needsSetup:typeof studios.needsFirstRunSetup==='function'?studios.needsFirstRunSetup():false,defaultPath:product.defaultStudioPath(),productName:product.name,defaultStudioName:product.defaultStudioName});
      }
      if (p==='/api/update/status' && read) {
        if (!here) return send(403,'Local launcher only.');
        const ch=channels.activeChannel({root});
        return json({
          version:product.version,epoch:product.epoch,channel:ch,
          updateUrl:updater.manifestUrl(process.env,ch),installed:product.isInstalled(root),
          rollback:updater.readRollbackNotice(),autoCheck:autoUpdateState
        });
      }
      if (p==='/api/update/check' && req.method==='POST') {
        if (!here || req.headers['x-launcher']!=='update') return send(403,'Local launcher only.');
        try {
          const result=await updater.checkForUpdates();
          autoUpdateState={checking:false,lastCheck:new Date().toISOString(),result,error:null};
          return json(result);
        }
        catch(err) {
          autoUpdateState={checking:false,lastCheck:new Date().toISOString(),result:null,error:err.message};
          return send(502,JSON.stringify({error:err.message}),'application/json');
        }
      }
      if (p==='/api/update/install' && req.method==='POST') {
        if (!here || req.headers['x-launcher']!=='update') return send(403,'Local launcher only.');
        try {
          const check=await updater.checkForUpdates();
          if (!check.updateAvailable) return json({ok:true,upToDate:true,version:check.currentVersion});
          const uDir=product.userDataDir();
          const dl=await updater.downloadAndVerify(check.manifest,path.join(uDir,'updates'));
          const instDir=product.installRoot(root);
          const stagingRoot=path.join(instDir,'staging-'+check.latestVersion.replace(/[^a-z0-9.-]/gi,'_'));
          const stagedAppDir=updater.extractZip(dl.zipPath,stagingRoot);
          updater.clearRollbackNotice();
          updater.spawnSwapWorker({
            installDir:instDir,
            stagedAppDir,
            stagingRoot,
            targetVersion:check.latestVersion,
            previousVersion:product.version,
            oldPid:process.pid,
            port:server.address().port,
            userDataDir:uDir,
            noOpen:process.argv.includes('--no-open')
          });
          json({ok:true,version:check.latestVersion,restarting:true});
          setTimeout(()=>{ wsManager.stop(); server.close(()=>process.exit(0)); if (server.closeAllConnections) server.closeAllConnections(); setTimeout(()=>process.exit(0),1500).unref(); },100);
          return;
        } catch(err) {
          return send(500,JSON.stringify({error:err.message}),'application/json');
        }
      }
      // Mise a jour : empreinte des pages du lanceur, pour que la fenetre ouverte se recharge seule.
      if (read && p==='/api/version' && workshopProxy.refererPrefix(req)==='/workshop') {
        const wp=wsManager.currentPort()||fixedPort;
        if (wp && await workshopProxy.pingWorkshop(wp)) {
          return workshopProxy.proxyRequest(req,res,wp,p+url.search,'/workshop');
        }
      }
      if (read && p==='/api/version') {
        const h=require('node:crypto').createHash('sha1');
        for (const [name] of assets.values()) { try { const st=fs.statSync(path.join(codeRoot,name)); h.update(name+':'+st.mtimeMs+':'+st.size); } catch { h.update(name+':0'); } }
        return json({code:h.digest('hex').slice(0,12)});
      }
      // Mise a jour : le gestionnaire du Workshop demande au lanceur de s'arreter proprement avant de le relancer.
      if (req.method==='POST' && p==='/api/arreter') {
        if (req.socket.remoteAddress!=='127.0.0.1' || req.headers['x-launcher']!=='arreter') return send(403,'Local launcher only.');
        json({arret:true});
        setTimeout(()=>{ wsManager.stop(); server.close(()=>process.exit(0)); if (server.closeAllConnections) server.closeAllConnections(); setTimeout(()=>process.exit(0),1500).unref(); },50);
        return;
      }
      if (read && p==='/inventory') {
        const {inventory}=await snapshot({port:resolveWorkshopPort(),catalogue});
        for(const item of inventory){
          if(item.id==='workshop'&&startWorkshop&&item.reason.startsWith('Workshop is offline'))item.reason='';
          const slug=item.id.replaceAll('-','');
          if(item.local&&Object.hasOwn(require('./Registry/desks').desks,slug)){
            item.desk='/desk/'+slug+'/';
            if(item.reason){item.reason='';item.browserOnly=true;}
          }
          // Tablet and phone: a desktop-only tool opens its browser workspace when it has one.
          if(!here&&item.local){
            if(item.desk)item.browserOnly=true;
            else if(!item.reason)item.pcOnly=true;
          }
        }
        return json(registry.entrances(inventory));
      }
      if(p==='/api/studios'||p.startsWith('/api/studios/')){
        if(req.socket.remoteAddress!=='127.0.0.1'||req.headers['x-launcher']!=='studios')
          return send(403,'Use Studio settings in the local launcher.');
        if(read&&p==='/api/studios')return json(studios.view());
        if(req.method!=='POST'||req.headers['content-type']!=='application/json')return send(405,'Use the studio controls.');
        let raw='';
        req.setEncoding('utf8');
        for await(const part of req){
          raw+=part;
          if(raw.length>65536)return send(413,'Studio request too large.');
        }
        let body;
        try{body=JSON.parse(raw);}catch{return send(400,'Invalid studio request.');}
        if(!body||typeof body!=='object'||Array.isArray(body))return send(400,'Invalid studio request.');
        const action=p.slice('/api/studios/'.length);
        if(action==='choose'){
          if(picking)return send(409,'A folder picker is already open.');
          if(!['studio','parent',...require('./studios').keys].includes(body.key))return send(400,'Unknown location.');
          picking=true;
          try{
            const choose=chooseStudioFolder||require('node:util').promisify(require(require('./layout').shared('Runtime/noyau')).choisirDossier);
            let selected;
            try{selected=await choose(body.key==='parent'?'Choose where to create your studio':body.key==='studio'?'Choose the folder containing your studio folders':'Choose your '+body.key+' folder');}
            catch{return send(409,'Could not open the folder picker.');}
            return json(studios.change(action,body,selected));
          }finally{picking=false;}
        }
        if(action==='skip-setup'){
          try{userSettings.save({studioConfigured:true});}catch{}
          return json({skipped:true});
        }
        if(action==='reveal'){
          if(body.revision!==studios.view().revision)return send(409,'Refresh your studio settings.');
          const folder=studios.location(body.key);
          if(!folder||process.platform!=='win32')return send(409,'Choose a local Windows folder first.');
          require('node:child_process').execFile('explorer.exe',[folder],{windowsHide:true},()=>{});
          return json({opened:true});
        }
        return json(studios.change(action,body));
      }
      if (read && p==='/api/capabilities') return json(await capabilities({port:resolveWorkshopPort(),catalogue}));
      if(p==='/api/kits'||p.startsWith('/api/kits/')){
        if(req.socket.remoteAddress!=='127.0.0.1')return send(403,'Local launcher only.');
        if(read&&p==='/api/kits')return json(kits.list());
        const match=p.match(/^\/api\/kits\/([a-f0-9]{64})\/(download|install)$/);
        if(read&&match?.[2]==='download'){
          const {info,bytes}=kits.archive(match[1]);
          res.writeHead(200,{'Content-Type':'application/zip','Content-Disposition':'attachment; filename="'+info.file+'"'});
          return res.end(bytes);
        }
        if(req.method!=='POST'||req.headers['x-launcher']!=='kits'||
            !(match?.[2]==='install'||p==='/api/kits/import'))return send(403,'Use the kit controls.');
        if(picking)return send(409,'A folder picker is already open.');
        picking=true;
        try{
          const choose=chooseKitFolder||require('node:util').promisify(require(require('./layout').shared('Runtime/noyau')).choisirDossier);
          const folder=await choose(match?'Choose an empty folder or a closed project root':'Select the folder containing Handoff.json');
          if(!folder)return json({cancelled:true});
          if(match)return json(kits.install(match[1],folder));
          kits.ingest(folder);
          return json({imported:true});
        }finally{picking=false;}
      }
      if (p==='/api/libraries'||p.startsWith('/api/libraries/')) {
        if (req.socket.remoteAddress!=='127.0.0.1'||req.headers['x-launcher']!=='libraries')
          return send(403,'Manage libraries from the local launcher.');
        if (req.method==='POST'&&p==='/api/libraries/choose') {
          if(picking)return send(409,'A folder picker is already open.');
          picking=true;
          try {
            const choose=require('node:util').promisify(require(require('./layout').shared('Runtime/noyau')).choisirDossier);
            const folder=await choose('Connect an asset folder to '+product.name).catch(()=>{
              throw Object.assign(Error('Could not open the folder picker on this computer.'),{statut:409});
            });
            if(folder)libraries.add(folder);
          } finally {picking=false;}
        } else if(req.method==='DELETE'&&/^\/api\/libraries\/[a-f0-9-]{36}$/.test(p)) {
          libraries.remove(p.split('/').pop());
        } else if(!read||p!=='/api/libraries')return send(404,'Unknown library action.');
        return json(libraries.list().map(({id,name})=>({id,name})));
      }
      const reference=p==='/reference/perfect-motion';
      const action=/^\/open\/([a-z0-9_-]+)$/.exec(reference?'/open/perfect-motion':p);
      if (action && req.method==='POST' && req.headers['x-launcher']==='open') {
        const tools=discover(), tool=tools.find(t=>t.id===action[1]);
        if (!tool) return send(404,'Unknown tool');
        const {id}=tool;
        // From the tablet, a tool opens in the same browser, on this same address.
        // Native windows, folder pickers and Explorer stay on the PC.
        const pcOnly=()=>send(403,'This tool runs on the studio PC. Open it from the Launcher on that computer.');
        const desk='/desk/'+id.replaceAll('-','')+'/';
        const hasDesk=Object.hasOwn(require('./Registry/desks').desks,id.replaceAll('-',''));
        const service=(suffix,servicePort)=>'http://'+hostName(req.headers.host)+':'+servicePort+suffix;
        async function present(url){
          if(!here)return json({url});
          if(!openDesktop)return json({url});
          await openDesktop(tool,new URL(url,origin).href);
          return json({local:true});
        }
        if(id==='perfect-motion'&&!reference){
          if(!motion.installed(root))return send(409,'Install the Perfect Motion room.');
          motionOpen=true;
          if(openMotion&&here){
            await openMotion(origin+motion.url);
            return json({local:true});
          }
          return await present(motion.url);
        }
        if(id==='workshop'&&!await checkWorkshopServices()&&fixedPort!==0){
          if(startWorkshop)await startWorkshop(resolveWorkshopPort());
          else if(fixedPort===undefined)await wsManager.ensureStarted();
        }
        const online=['workshop','tri-catalogue'].includes(id) ? await checkWorkshopServices() : null;
        const reason=availability(tool,online);
        if (reason && tool.offline && !reference) {
          if(hasDesk)return present(desk);
        }
        if (reason) return send(409,reason);
        if (tool.offline) {
          if(!here)return hasDesk&&!reference?json({url:desk}):pcOnly();
          await (openLocal || require('./index').openLocal)(tools,id,reference);
          return json({local:true});
        }
        if (id==='tri-catalogue' && !catalogueOnline(online)) {
          if (managed && !injectedCatalogue) {
            try {
              const wp=await prepareCatalogue();
              if(!wp)return send(409,'Catalogue could not start. Open Workshop and try again.');
            } catch(e) { return send(409,e.message); }
            return await present('/outil/catalogue/');
          }
          const catalogue=localCatalogue();
          const result=await catalogue.open();
          if (result.reason) return send(409,result.reason);
          // One door: proxy standalone catalogue through the Launcher's own address
          if(!here){
            if(!await checkWorkshopServices()){
              if(startWorkshop)await startWorkshop(resolveWorkshopPort()).catch(()=>{});
              else await wsManager.ensureStarted().catch(()=>{});
            }
            if(await checkWorkshopServices())return json({url:'/outil/catalogue/'});
            return json({url:'/outil/catalogue/'});
          }
          return await present(catalogue.url);
        }
        if (id==='workshop' || id==='tri-catalogue') {
          const rel=id==='workshop'?'/workshop/':'/outil/catalogue/';
          if(!here)return json({url:rel});
          return await present(rel);
        }
        const mod=studioContext.run(studios.context(),()=>mount(tool,tools));
        return await present('/m/'+mod.id+'/');
      }
      // No shared Workshop event stream here. 204 stops EventSource reconnects.
      if (read && p==='/api/flux') return send(204,'');
      const route=/^\/m\/([a-z0-9-]+)(\/.*)$/.exec(p);
      // A downloaded book can link back after a Launcher restart.
      if(read&&p==='/m/projectmanager/'&&url.searchParams.has('project')&&!modules.has('projectmanager')){
        studioContext.run(studios.context(),()=>mountRequested('project-manager'));
      }
      // An explicit trial link is also a request to open the printer on a fresh launcher.
      if (read && p==='/m/fabrication/' && url.searchParams.has('trial') && !modules.has('fabrication')) {
        studioContext.run(studios.context(),()=>mountRequested('fabrication'));
      }
      if(read && modules.has('soulforge') && fittingScripts.has(p)){
        const script=path.join(root,fittingScripts.get(p));
        return fs.existsSync(script)?file(script,'text/javascript'):send(404,'Preview unavailable.');
      }
      const recipe=read && [...registry.recipes].find(([,r])=>r[2]===p);
      const owner=recipe && recipe[1][0].replaceAll('-','');
      const editor=recipe && !url.searchParams.has('fitting') && modules.has(owner) ? {tool:recipe[0],hosts:[owner]} : read && editors.get(p);
      if (editor && (!editor.fitting || url.searchParams.get('fitting')==='1') &&
          editor.hosts.some(id=>modules.has(id))) {
        const revision=studios.revision();
        const host=editor.hosts.map(id=>mountedStudio.get(id)).find(profile=>profile?.revision===revision);
        if (host && mountedStudio.get(route[1])?.revision!==revision)
          studioContext.run(host,()=>mountRequested(editor.tool));
        if (modules.has(route[1])) {
          res.setHeader('X-Frame-Options','SAMEORIGIN');
          res.setHeader('Content-Security-Policy',"frame-ancestors 'self'");
        }
      }
      if(route&&modules.has(route[1])){
        const mod=modules.get(route[1]), studio=mountedStudio.get(route[1]);
        if(studio&&studio.revision!==studios.revision())
          return send(409,'Studio settings changed. Reopen the tool from the Launcher.');
        if(await studioContext.run(studio,()=>registry.serveModule(mod,req,res,route[2],url,
          page=>file(page,'text/html'))))return;
      }
      if (modules.size && (p.startsWith('/langue/') || p==='/api/langue') && fs.existsSync(layout.workshop('Core/langue/serveur.js')) && require(layout.workshop('Core/langue/serveur')).route(req,res,url)) return;
      // One-door proxy for Workshop and Catalogue through the Launcher's own address.
      if (p==='/workshop') {
        res.writeHead(302,{Location:'/workshop/'});
        return res.end();
      }
      if (p.startsWith('/workshop/')) {
        let wp=wsManager.currentPort()||fixedPort;
        if (!wp || !await workshopProxy.pingWorkshop(wp)) {
          if (startWorkshop) { await startWorkshop(resolveWorkshopPort()); wp=resolveWorkshopPort(); }
          else wp=await wsManager.ensureStarted();
        }
        const upstreamPath=(p.slice('/workshop'.length)||'/')+url.search;
        return workshopProxy.proxyRequest(req,res,wp,upstreamPath,'/workshop');
      }
      if (p==='/outil/catalogue') {
        res.writeHead(302,{Location:'/outil/catalogue/'});
        return res.end();
      }
      if (p.startsWith('/outil/catalogue/')) {
        const wp=await prepareCatalogue(p!=='/outil/catalogue/api/quitter');
        if (wp) {
          return workshopProxy.proxyRequest(req,res,wp,p+url.search,'');
        }
        if (catalogue && catalogue.url) {
          const catPort=Number(new URL(catalogue.url).port);
          const upstreamPath=(p.slice('/outil/catalogue'.length)||'/')+url.search;
          return workshopProxy.proxyRequest(req,res,catPort,upstreamPath,'/outil/catalogue');
        }
        return send(502,'Catalogue is offline. Open it from the Launcher.');
      }
      const refMount=workshopProxy.refererPrefix(req);
      if (refMount==='/outil/catalogue' && !workshopProxy.isLauncherOnlyPath(p)) {
        const wp=await prepareCatalogue(p!=='/api/quitter');
        // Keep the Catalogue referer: Workshop uses it to route data and assets.
        if (wp) return workshopProxy.proxyRequest(req,res,wp,p+url.search,'');
        if (catalogue && catalogue.url) {
          const catPort=Number(new URL(catalogue.url).port);
          return workshopProxy.proxyRequest(req,res,catPort,p+url.search,'/outil/catalogue');
        }
      } else if (refMount && !workshopProxy.isLauncherOnlyPath(p)) {
        const wp=wsManager.currentPort()||fixedPort;
        if (wp && await workshopProxy.pingWorkshop(wp)) {
          return workshopProxy.proxyRequest(req,res,wp,p+url.search,refMount);
        }
      }
      send(404,'Interface unavailable. Open it from the launcher first.');
    } catch (e) {
      if (!res.headersSent) send(e.statut || 500,e.message);
      else res.end();
    }
  });

  // Device settings are controlled only from this PC.
  const network=require('./home-network');
  const connections=new Set();
  let switching=false, changingDevice=false, networkError='';
  const isLoopbackSocket=socket=>{
    const a=plainAddress(socket.remoteAddress);
    return a==='::1'||/^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(a);
  };
  server.on('connection',socket=>{
    connections.add(socket);
    socket.once('close',()=>connections.delete(socket));
    if(!isLoopbackSocket(socket)&&!network.accessEnabled())socket.destroy();
  });
  function dropRemoteConnections(){
    for(const socket of connections)if(!isLoopbackSocket(socket))socket.destroy();
  }
  function listenOn(port,host){
    return new Promise((resolve,reject)=>{
      const fail=err=>{server.removeListener('listening',done);reject(err);};
      const done=()=>{server.removeListener('error',fail);resolve();};
      server.once('error',fail);server.once('listening',done);
      server.listen(port,host);
    });
  }
  async function rebind(){
    try{await applyBinding();}
    finally{switching=false;}
  }
  async function applyBinding(){
    if(!managed)return;
    const addr=server.address();
    const port=addr?addr.port:lastPort;
    if(!port)return;
    const enabled=network.accessEnabled();
    const want=enabled?'0.0.0.0':'127.0.0.1';
    if(!enabled)dropRemoteConnections();
    if(addr&&addr.address===want)return;
    switching=true;
    try{
      if(server.listening){
        await new Promise(resolve=>{
          server.close(()=>resolve());
          for(const socket of connections)socket.destroy();
          server.closeAllConnections?.();
        });
      }
      await listenOn(port,want);
      networkError='';
    }catch(err){
      networkError='Could not change network access: '+err.message;
      try{if(!server.listening)await listenOn(port,'127.0.0.1');}catch{}
      // Never leave the saved setting claiming that LAN access is active if it is not.
      if(enabled&&server.address()?.address!=='0.0.0.0'){
        try{userSettings.save({homeNetwork:false});}catch{}
      }
    }finally{switching=false;}
  }
  let autoUpdateState={checking:false,lastCheck:null,result:null,error:null};
  async function runAutoUpdateCheck(){
    if(autoUpdateState.checking)return;
    autoUpdateState={...autoUpdateState,checking:true};
    try{
      const result=await updater.checkForUpdates();
      autoUpdateState={checking:false,lastCheck:new Date().toISOString(),result,error:null};
    }catch(err){
      autoUpdateState={checking:false,lastCheck:new Date().toISOString(),result:null,error:err.message};
    }
  }
  let autoTimers=[];
  let lastPort=0;
  server.on('listening',()=>{
    const a=server.address();if(a&&typeof a==='object')lastPort=a.port;
    if(managed&&(product.isInstalled(root)||process.env.PROPHECY_AUTO_UPDATE==='1')){
      const delay=Number(process.env.PROPHECY_AUTO_UPDATE_DELAY_MS||4000);
      const interval=Number(process.env.PROPHECY_AUTO_UPDATE_INTERVAL_MS||4*3600*1000);
      const t1=setTimeout(()=>{runAutoUpdateCheck();},delay); t1.unref();
      const t2=setInterval(()=>{runAutoUpdateCheck();},interval); t2.unref();
      autoTimers.push(t1,t2);
    }
  });
  server.on('close',()=>{for(const t of autoTimers){clearTimeout(t);clearInterval(t);} autoTimers=[];});

  return server;
}
function start(open,explicitPort,motionRoom=false) {
  // Decide before the first start writes any settings, so a fresh install stays off.
  const homeNetwork=require('./home-network').initializeAccess();
  const studios=require('./studios').store(root);
  studios.initialize();
  const wsManager=workshopProxy.createManager({
    root,
    workshopDir:layout.workshop(''),
    fixedPort:process.env.WORKSHOP_PORT?Number(process.env.WORKSHOP_PORT):undefined,
    studios
  });
  const server=create({
    managed:true,
    studios,
    workshopManager:wsManager,
    startWorkshop:async()=>await wsManager.ensureStarted(),
    openDesktop:process.platform==='win32'?require('./instances').launch:null
  });
  const cleanup=()=>{ wsManager.stop(); };
  process.once('SIGINT',()=>{ cleanup(); process.exit(0); });
  process.once('SIGTERM',()=>{ cleanup(); process.exit(0); });
  async function show(url){
    if(open&&motionRoom){
      try{
        const reply=await fetch(url+'open/perfect-motion',{method:'POST',redirect:'error',
          headers:{Origin:new URL(url).origin,'X-Launcher':'open'}});
        const opened=await reply.json();
        if(reply.ok&&opened.local)return;
        if(!reply.ok||opened.url!==motion.url)throw Error('Motion room unavailable.');
        url=new URL(motion.url,url).href;
      }catch(e){console.error(e.message);return;}
    }
    if (open && process.platform==='win32') require('./index').openTarget(url).catch(e=>console.error(e.message));
  }
  userSettings.resolvePort({explicitPort,installation}).then(chosen=>{
    if(chosen.alreadyRunning){
      show('http://127.0.0.1:'+chosen.port+'/');
      return;
    }
    server.once('error',error=>{
      console.error('Launcher unavailable. Check PROPHECY_LAUNCHER_PORT.',error.message);
      process.exitCode=1;
    });
    server.listen(chosen.port,homeNetwork?'0.0.0.0':'127.0.0.1',()=>{
      const actualPort=server.address().port;
      if(chosen.remember){
        try{userSettings.save({port:actualPort});}catch{}
      }
      const url='http://127.0.0.1:'+actualPort+'/';
      console.log(product.name+'  '+url+'   (Ctrl+C to stop)');
      show(url);
    });
  }).catch(err=>{
    console.error('Launcher failed to select port:',err.message);
    process.exitCode=1;
  });
  return server;
}
module.exports={create,start,availability,capabilities,privateClient,knownHost};
