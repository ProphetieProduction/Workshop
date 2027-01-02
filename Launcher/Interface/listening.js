'use strict';
const path=require('node:path'),fs=require('node:fs');
// Mount only in the two owning sound tools, with their own modules and local audio.
function listening(req,res,p,service){
  if(!['GET','HEAD'].includes(req.method)||!['delivery','cues'].includes(service))return false;
  const js=p==='/api/listening.js';
  if(!js&&p!=='/api/listening.html')return false;
  const data=fs.readFileSync(path.join(__dirname,js?'listening-room.js':'listening.html'),'utf8')
    .replace('../../Tools/Jukebox/cues.js',service+'.js')
    .replace('src="tool-dock.js"','src="/Launcher/Interface/tool-dock.js"')
    .replace('src="listening-room.js"','src="listening.js"');
  res.writeHead(200,{'Content-Type':(js?'application/javascript':'text/html')+'; charset=utf-8',
    'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
  res.end(req.method==='HEAD'?undefined:data);
  return true;
}
module.exports=listening;
