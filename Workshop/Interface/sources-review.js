'use strict';
const http=require('node:http');
const path=require('node:path');
const fs=require('node:fs');
const base=path.resolve(__dirname,'../../Tools/Story/Prophetie/Foundations');
function serve(req,res) {
  const send=(code,message,type='text/plain')=>{
    res.writeHead(code,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store',
      'X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"});
    res.end(req.method==='HEAD'?undefined:message);
  };
  if(!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress) ||
     !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host||''))return send(403,'Local Workshop only');
  if(!['GET','HEAD'].includes(req.method))return send(405,'Read only');
  const route=req.url.split('?')[0];
  if(route==='/api/ping')return send(200,JSON.stringify({ok:true,outil:'Sources'}),'application/json');
  if(route==='/'){res.writeHead(302,{Location:'/sources-review'});return res.end()}
  if(route!=='/sources-review')return send(404,'Unknown source view');
  try {
    const snapshot=JSON.parse(fs.readFileSync(path.join(base,'Saved','Desk.json'),'utf8'));
    const template=fs.readFileSync(path.join(base,'desk.html'),'utf8');
    return send(200,template.replace('__WORLD__',()=>JSON.stringify(snapshot).replaceAll('<','\\u003c')),'text/html');
  } catch {return send(503,'Refresh Tools/Story/Prophetie/Foundations/desk.py first.')}
}
function start(){
  const port=Number(process.env.WORKSHOP_PORT||48009);
  const server=http.createServer(serve);
  server.listen(port,'127.0.0.1',()=>console.log('Sources http://127.0.0.1:'+server.address().port+'/sources-review'));
  return server;
}
module.exports={serve,start};
