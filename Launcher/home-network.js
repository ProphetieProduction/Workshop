'use strict';
const os=require('node:os');
const net=require('node:net');

function addresses(port,interfaces=os.networkInterfaces()){
 const result=[];
 for(const [name,list] of Object.entries(interfaces||{})){
  for(const inf of list||[]){
   if(!inf||inf.internal||!(inf.family==='IPv4'||inf.family===4)||!net.isIPv4(inf.address))continue;
   const [a,b]=inf.address.split('.').map(Number);
   const local=a===10||(a===172&&b>=16&&b<=31)||(a===192&&b===168);
   const linkLocal=a===169&&b===254;
   if(!local&&!linkLocal)continue;
   if(result.some(r=>r.address===inf.address))continue;
   result.push({address:inf.address,interface:name,url:'http://'+inf.address+':'+port+'/'});
  }
 }
 // Prefer normal home-network addresses over self-assigned and virtual ones.
 const rank=r=>(r.address.startsWith('169.254.')?2:0)+
   (/vEthernet|virtual|vmware|vbox|hyper-v|wsl|docker|loopback/i.test(r.interface)?1:0);
 return result.sort((a,b)=>rank(a)-rank(b));
}
function panel(port,interfaces){
 const qrcode=require('./vendor/qrcode-generator/qrcode.js');
 return {addresses:addresses(port,interfaces).map(item=>{
  const qr=qrcode(0,'M');
  qr.addData(item.url);
  qr.make();
  const svg=qr.createSvgTag({cellSize:8,margin:32,scalable:true});
  return {...item,qr:'data:image/svg+xml;base64,'+Buffer.from(svg).toString('base64')};
 })};
}

// ---- User-controlled home network access and Windows startup ----
const fs=require('node:fs');
const path=require('node:path');
const {execFile}=require('node:child_process');
const product=require('./product');
const userSettings=require('./user-settings');
const codeRoot=path.resolve(__dirname,'..');

function initializeAccess(){
 const saved=userSettings.load();
 if(typeof saved.homeNetwork==='boolean')return saved.homeNetwork;
 // Earlier versions always opened the home network. Preserve access for
 // existing installations and for the Launcher running from a development repo.
 // An installed copy always starts with home network access off, even when settings
 // kept from an earlier install are still in AppData: listening on the network would
 // make Windows ask for firewall permission on first launch.
 const installed=product.isInstalled(codeRoot);
 let existing=!installed;
 if(!installed){try{existing=existing||fs.readdirSync(product.userDataDir()).length>0;}catch{}}
 userSettings.save({homeNetwork:existing});
 return existing;
}
function accessEnabled(){
 const saved=userSettings.load();
 if(typeof saved.homeNetwork==='boolean')return saved.homeNetwork;
 return !product.isInstalled(codeRoot);
}

function quote(s){return "'"+String(s).replace(/'/g,"''")+"'";}
function encode(s){return Buffer.from(s,'utf16le').toString('base64');}
function runPowerShell(script){
 return new Promise((resolve,reject)=>{
  execFile('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-EncodedCommand',encode(script)],
   {windowsHide:true,maxBuffer:1024*1024},(err,stdout,stderr)=>{
    if(err){const e=new Error((String(stderr||'')||err.message||'').trim());e.code=err.code;reject(e);}
    else resolve(String(stdout||'').trim());
   });
 });
}
function elevatedCommand(script){
 const inner=encode("$ErrorActionPreference='Stop'; try { "+script+"; exit 0 } catch { exit 1 }");
 return "$ErrorActionPreference='Stop'; try { "+
  "$p=Start-Process -FilePath (Join-Path $PSHOME 'powershell.exe') -Verb RunAs -WindowStyle Hidden -Wait -PassThru "+
  "-ArgumentList @('-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-EncodedCommand','"+inner+"'); "+
  "exit $p.ExitCode } catch { exit 1223 }";
}
async function changeFirewall(enabled,{run=runPowerShell,program=process.execPath}={}){
 if(process.platform!=='win32'&&run===runPowerShell)return;
 const name=quote(product.name);
 if(!enabled){
  const found=await run("if(@(Get-NetFirewallRule -DisplayName "+name+" -ErrorAction SilentlyContinue).Count -gt 0){'yes'}else{'no'}");
  if(found!=='yes')return;
 }
 const remove="Get-NetFirewallRule -DisplayName "+name+" -ErrorAction SilentlyContinue | Remove-NetFirewallRule";
 const script=enabled?
   remove+"; New-NetFirewallRule -DisplayName "+name+" -Direction Inbound -Action Allow -Protocol TCP -Program "+quote(program)+
   " -Profile Private -RemoteAddress LocalSubnet | Out-Null":
   remove;
 try{await run(elevatedCommand(script));}
 catch(e){
  if(Number(e.code)===1223)throw new Error('Windows permission was not granted.');
  throw new Error('Windows could not change the firewall rule.');
 }
}

function autostartAvailable(){return process.platform==='win32'&&product.isInstalled(codeRoot);}
async function autostart(change){
 if(!autostartAvailable())return false;
 const vbs=path.join(product.installRoot(codeRoot),'ProphecyEngine.vbs');
 const command='wscript.exe "'+vbs+'" --no-open';
 let script="$ErrorActionPreference='Stop'; $k='HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'; $n="+quote(product.name)+"; "+
   "$current=[string](Get-ItemProperty -Path $k -Name $n -ErrorAction SilentlyContinue).$n; "+
   "$mine=$current.IndexOf("+quote(vbs)+",[StringComparison]::OrdinalIgnoreCase) -ge 0; ";
 if(change===true)
   script+="if(-not (Test-Path $k)){New-Item -Path $k -Force | Out-Null}; Set-ItemProperty -Path $k -Name $n -Value "+quote(command)+" -Type String; "+
     "$approved='HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run'; if(Test-Path $approved){Remove-ItemProperty -Path $approved -Name $n -ErrorAction SilentlyContinue}; 'on'";
 else if(change===false)
   script+="if($mine){Remove-ItemProperty -Path $k -Name $n}; 'off'";
 else
   script+="if($mine){'on'}else{'off'}";
 const result=await runPowerShell(script);
 if(typeof change==='boolean')userSettings.save({autostart:change});
 return result==='on';
}

module.exports={addresses,panel,initializeAccess,accessEnabled,changeFirewall,autostart,autostartAvailable};

