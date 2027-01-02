'use strict';
// The desktop opens separate Chrome profiles. Share only the keyboard map,
// never volume, camera sensitivity, drafts, or the PC's bindings with a LAN client.
const fs=require('node:fs'),path=require('node:path');
const defaults=path.join(__dirname,'Workspace','keyboard.json');
function read(){
  try{return JSON.parse(fs.readFileSync(defaults,'utf8'));}catch{return {};}
}
async function keyboard(req,res,file=defaults){
  function reply(status,data={}){
    res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});
    res.end(JSON.stringify(data));
  }
  if(!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress))return reply(403);
  if(req.method==='GET'){
    try{return reply(200,JSON.parse(fs.readFileSync(file,'utf8')));}
    catch(e){return reply(e.code==='ENOENT'?200:500);}
  }
  if(req.method!=='POST'||req.headers.origin!=='http://'+req.headers.host||
    req.headers['x-grok-keyboard']!=='save'||req.headers['content-type']!=='application/json')return reply(403);
  let raw='';
  for await(const data of req){raw+=data;if(raw.length>8192)return reply(413);}
  let map;
  try{map=JSON.parse(raw);}catch{return reply(400);}
  if(!map||Array.isArray(map)||typeof map!=='object'||
     Object.entries(map).some(([k,v])=>typeof v!=='string'||![k,v].every(code=>/^[A-Za-z][A-Za-z0-9]{0,23}$/.test(code)))||
     new Set(Object.values(map)).size!==Object.keys(map).length)return reply(400);
  try{
    fs.mkdirSync(path.dirname(file),{recursive:true});
    const temp=file+'.'+process.pid;
    fs.writeFileSync(temp,JSON.stringify(map));
    fs.renameSync(temp,file);
    reply(200);
  }catch{reply(500);}
}
module.exports=keyboard;
module.exports.read=read;

// Only named keyboard inputs are passed to native children. No draft data.
function native(map){
  const names={Space:'SpaceBar',ShiftLeft:'LeftShift',ShiftRight:'RightShift',ArrowLeft:'Left',ArrowRight:'Right',
    ArrowUp:'Up',ArrowDown:'Down',Minus:'Hyphen',Equal:'Equals',BracketLeft:'LeftBracket',BracketRight:'RightBracket',
    Quote:'Apostrophe',Backquote:'Tilde'};
  const digits=['Zero','One','Two','Three','Four','Five','Six','Seven','Eight','Nine'];
  function game(code){
    if(/^Key[A-Z]$/.test(code))return code.slice(3);
    if(/^Digit[0-9]$/.test(code))return digits[Number(code.at(-1))];
    if(Object.hasOwn(names,code))return names[code];
    if(/^(Escape|Tab|Comma|Period|Slash|Backslash|Semicolon|F(?:[1-9]|1[0-2]))$/.test(code))return code;
  }
  const pairs=[];
  for(const [from,to] of Object.entries(map)){
    if(typeof to==='string'&&from!==to&&game(from)&&game(to))pairs.push(game(from)+'='+game(to));
  }
  return {GROK_GAME_KEYS:pairs.join(';'),GROK_UI_KEYS:JSON.stringify(map)};
}
module.exports.native=native;
