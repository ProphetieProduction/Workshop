'use strict';
const path=require('node:path');
// Stable recipe IDs are independent of folder names and historic URLs.
// Discovery alone must never launch a server or grant code access to the Workshop.
// Keep recipe IDs and saved work addressable even when a host owns the entrance.
const recipes = new Map([
  ['barbershop', ['crazy-threads','Hair & wigs','/m/barbershop/']],
  ['armory', ['fabrication','Weapons & attachments','/m/armory/']],
  ['casting', ['soulforge','Compare for a role','/desk/casting/']],
  ['auditions', ['voiceforge']],
  ['library', ['tri-catalogue']],
  ['living-catalogue', ['tri-catalogue']]
]);
function entrances(rows, id = row=>row.id) {
  const present = new Set(rows.map(id));
  return rows.filter(row=>{
    const recipe=recipes.get(id(row));
    return !recipe || !present.has(recipe[0]);
  });
}
function workshopEntrances({catalog,links}){
  const ids=new Map(links.map(link=>[link.outil,link.tool]));
  ids.set('catalogue','tri-catalogue');
  return entrances(catalog,row=>row.local||ids.get(row.outil)||row.outil);
}
function menu(req,res,p,available){
  const host=/^\/api\/craft-menu\/([a-z]+)\.js$/.exec(p)?.[1];
  if(!host || req.method!=='GET')return false;
  const panels={};
  for(const [id,[owner,label,url]] of recipes){
    if(url && owner.replaceAll('-','')===host && available(id))panels[label]={url};
  }
  res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store'});
  if(!Object.keys(panels).length){res.end('');return true;}
  const source=require('node:fs').readFileSync(require('../layout').shared('Interface/craft-host.js'),'utf8');
  res.end('(()=>{'+source+'\nconst panels='+JSON.stringify(panels)+';let host;'+
    'GrokExperience.addRecipes(Object.keys(panels).map(label=>({label,run(){'+
    'host??=craftHost(label,panels);host.open(label).focus()}})));})();');
  return true;
}
const mounted = new Map([
  ['project-manager','📘'],
  ['logic', '⏱️'],
  ['effects', '✨'],
  ['armory', '🧰'],
  ['garage', '🏎️'],
  ['barbershop', '✂️'],
  ['art-director', '🎨'], ['level-design', '🗺️'], ['fabrication', '🖨️'],
  ['perfect-motion','🎬'], ['soulforge','🔥'], ['voiceforge','🎙️'],
  ['crazy-threads','🧵'], ['jukebox','🎵']
]);

function loadModule(root, tool) {
  if (!mounted.has(tool.id) || !tool.entry) throw Error('Unavailable tool module');
  const exported = require(path.join(root, tool.entry));
  const mod = tool.entry.endsWith('/serveur.js') ? exported.module() : exported;
  if (!mod || !/^[a-z0-9-]+$/.test(mod.id) || (typeof mod.api !== 'function' && typeof mod.route !== 'function'))
    throw new Error('Invalid tool module ' + tool.id);
  return mod;
}

// Rooms and subpages share the same menu as the tool that serves them.
// Keep non-HTML assets, downloadable exports and existing entry tags intact.
function roomMenu(res,id){
  const head=res.writeHead;
  if(!head||!/^[a-z0-9_-]+$/i.test(id))return;
  res.writeHead=function(status,...args){
    const headers=args.at(-1);
    const type=headers?.['Content-Type']||headers?.['content-type']||res.getHeader?.('content-type');
    if(status===200&&/^text\/html/i.test(type)&&!headers?.['Content-Disposition']&&!res.getHeader?.('content-disposition')){
      const tag='<script defer src="/Launcher/Interface/experience.js" data-experience="'+id+'"></script>';
      if(headers&&typeof headers==='object'){
        args[args.length-1]={...headers};
        delete args.at(-1)['Content-Length'];delete args.at(-1)['content-length'];
      }
      res.removeHeader?.('Content-Length');
      const {write,end}=res;
      function decorate(chunk){
        if(!chunk)return chunk;
        res.write=write;res.end=end;
        const html=chunk.toString();
        if(/<script\b[^>]*\bdata-experience=/.test(html))return chunk;
        const start=html.match(/<head\b[^>]*>|<!doctype[^>]*>/i)?.[0]||'';
        if(Buffer.isBuffer(chunk)){
            const index=start?chunk.indexOf(start)+Buffer.byteLength(start):0;
            return Buffer.concat([chunk.subarray(0,index),Buffer.from(tag),chunk.subarray(index)]);
          }
          return html.replace(start,start+tag);
      }
      res.write=function(chunk,...rest){return write.call(this,decorate(chunk),...rest);};
      res.end=function(chunk,...rest){return end.call(this,decorate(chunk),...rest);};
    }
    return head.call(this,status,...args);
  };
}
async function serveModule(mod, req, res, sub, url, servePage) {
  if(req.method==='GET'&&!sub.startsWith('/api/'))roomMenu(res,mod.id);
  if (mod.route) return mod.route(req, res, sub, url);
  if (['GET','HEAD'].includes(req.method) && sub === '/') {
    servePage(mod.page);
    return true;
  }
  return sub.startsWith('/api/') && mod.api(req, res, sub.slice(5), url);
}

module.exports={recipes,entrances,workshopEntrances,menu,mounted,loadModule,serveModule,isMounted:id=>mounted.has(id)};
