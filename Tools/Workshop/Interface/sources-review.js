'use strict';
const http=require('node:http');
const path=require('node:path');
const fs=require('node:fs');
const root=require('../Core/installation').root;
const universesDir=require('../../../Launcher/Storage/studio').resoudre(root,'Sources/Universes');

function listUniverseDocs() {
  if (!fs.existsSync(universesDir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(universesDir, { withFileTypes: true }).sort((a,b)=>a.name.localeCompare(b.name))) {
    if (!entry.isDirectory()) continue;
    const docs = [];
    for (const sub of ['Premises', 'Lore', 'Rules', 'Catalogue']) {
      const sDir = path.join(universesDir, entry.name, sub);
      if (!fs.existsSync(sDir)) continue;
      for (const f of fs.readdirSync(sDir).filter(n => /\.md$/i.test(n)).sort()) {
        const full = path.join(sDir, f);
        const st = fs.statSync(full);
        docs.push({ section: sub, name: f, rel: path.relative(root, full).replace(/\\/g, '/'), bytes: st.size });
      }
    }
    if (docs.length) out.push({ universe: entry.name, docs });
  }
  return out;
}

function renderHtml(items) {
  const esc = s => String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  const body = items.map(u => '<section><h2>'+esc(u.universe)+'</h2><ul>' +
    u.docs.map(d => '<li><strong>'+esc(d.section)+'</strong> — <code>'+esc(d.rel)+'</code> ('+Math.round(d.bytes/1024)+' KB)</li>').join('') +
    '</ul></section>').join('');
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Sources Review</title>' +
    '<style>body{font:15px/1.5 system-ui,sans-serif;max-width:860px;margin:2rem auto;padding:0 1rem;color:#111}code{background:#f3f4f6;padding:2px 6px;border-radius:4px}</style>' +
    '</head><body><h1>Living Sources (read-only)</h1>' + (body || '<p>No markdown universe sources found.</p>') + '</body></html>';
}

function serve(req,res) {
  const send=(code,message,type='text/plain')=>{
    res.writeHead(code,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store',
      'X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"});
    res.end(req.method==='HEAD'?undefined:message);
  };
  if(!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress) ||
     !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host||''))return send(403,'Local Workshop only');
  if(!['GET','HEAD'].includes(req.method))return send(405,'Read only');
  const route=req.url.split('?')[0];
  if(route==='/api/ping')return send(200,JSON.stringify({ok:true,outil:'Sources'}),'application/json');
  if(route==='/api/sources')return send(200,JSON.stringify({universes:listUniverseDocs()}),'application/json');
  if(route==='/'){res.writeHead(302,{Location:'/sources-review'});return res.end()}
  if(route!=='/sources-review')return send(404,'Unknown source view');
  return send(200,renderHtml(listUniverseDocs()),'text/html');
}
function start(){
  const port=Number(process.env.WORKSHOP_PORT||48009);
  const server=http.createServer(serve);
  server.listen(port,'127.0.0.1',()=>console.log('Sources http://127.0.0.1:'+server.address().port+'/sources-review'));
  return server;
}
module.exports={serve,start,listUniverseDocs};
