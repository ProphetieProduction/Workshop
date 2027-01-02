'use strict';
const fs=require('node:fs'),path=require('node:path');
module.exports=function entranceAsset(res,url){
  const file=/^\/Launcher\/Interface\/entrance\/(home\.js|home\.css|[a-z]+\.webp)$/.exec(url)?.[1];
  if(!file)return false;
  const source=path.join(__dirname,'entrance',file);
  if(!fs.existsSync(source))return false;
  const types={'.js':'text/javascript; charset=utf-8','.css':'text/css','.webp':'image/webp'};
  res.writeHead(200,{'Content-Type':types[path.extname(file)],'Cache-Control':'no-cache'});
  fs.createReadStream(source).on('error',()=>res.destroy()).pipe(res);
  return true;
};
