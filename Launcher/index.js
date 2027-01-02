#!/usr/bin/env node
'use strict';
// The launcher and Workshop read the same inventory. A discovered entry is not authorization to run it.
const { discover, localTarget } = require('./inventory');
if (require.main === module && process.argv.includes('--ui')) {
  require('./server').start(!process.argv.includes('--no-open'),undefined,process.argv.includes('--motion'));
} else if (require.main === module) {
  const tools = discover();
  const slot = process.argv.indexOf('--local');
  if (slot >= 0) {
    const id = process.argv[slot+1];
    if (!id) console.table(tools.filter(t=>t.offline).map(t=>({tool:t.id,...t.offline})));
    else openLocal(tools,id);
  } else if (process.argv.includes('--json')) console.log(JSON.stringify(tools, null, 2));
  else console.table(tools.map(({id,state,source,entry,offline}) => ({tool:id || '—',recipe:state,source,entry:entry || offline?.path || '—'})));
  if (tools.some(t => t.state === 'missing')) process.exitCode = 1;
}
function openLocal(tools,id,reference=false) {
  if(id==='perfect-motion'&&!reference&&tools.some(t=>t.id===id)){
    // The Workshop and --local use the same room as the Launcher's card.
    return new Promise((resolve,reject)=>{
      const child=require('node:child_process').spawn(process.execPath,[__filename,'--ui','--motion'],{
        detached:true,windowsHide:true,stdio:'ignore'
      });
      child.once('error',reject);
      child.once('spawn',()=>{child.unref();resolve();});
    });
  }
  const {file,args}=localTarget(tools,id);
  return require('./instances').launch(tools.find(t=>t.id===id),file,args,reference);
}
// Same app window as Ouvrir-Workshop.ps1, including when the launcher
// navigates to an editor. Keep Windows file associations as a fallback.
function appWindow(file,env=process.env,exists=require('node:fs').existsSync) {
  const path=require('node:path');
  const url=path.isAbsolute(file) ? require('node:url').pathToFileURL(file) : new URL(file);
  if (!(url.protocol==='http:' && url.hostname==='127.0.0.1' && !url.username && !url.password) &&
      !(url.protocol==='file:' && !url.host && /\.html?$/i.test(url.pathname))) return null;
  for(const app of ['Google/Chrome/Application/chrome.exe','Microsoft/Edge/Application/msedge.exe']){
    for(const dir of [env.ProgramFiles,env['ProgramFiles(x86)'],env.LOCALAPPDATA]){
      if(!dir)continue;
      const exe=path.join(dir,app);
      if(exists(exe)){
        const args=['--app='+url.href];
        if(url.protocol==='http:'&&url.pathname===require('./motion').url){
          const profile=path.resolve(__dirname,'../Tools/PerfectMotion/Workspace/Desktop');
          args.push('--user-data-dir='+profile,'--start-fullscreen','--no-first-run','--no-default-browser-check','--disable-background-mode');
        }
        return {exe,args};
      }
    }
  }
  return null;
}
function openTarget(file,scriptArgs=[]) {
  const app=process.platform==='win32' && !file.endsWith('.ps1') && appWindow(file);
  if(app)return new Promise((resolve,reject)=>{
    const child=require('node:child_process').spawn(app.exe,app.args,{stdio:'ignore',detached:true});
    child.once('error',reject);
    child.once('spawn',()=>{child.unref();resolve();});
  });
  const args = file.endsWith('.ps1') ? ['-File',file,...scriptArgs] : ['-Command','Start-Process -FilePath $env:GROK_LOCAL_PAGE -ErrorAction Stop'];
  return new Promise((resolve,reject) => {
    const child = require('node:child_process').spawn('powershell.exe',['-NoProfile',...args],{
      stdio:'ignore',
      windowsHide:true,env:{...process.env,GROK_LOCAL_PAGE:file}
    });
    child.once('error',reject);
    if (file.endsWith('.ps1')) child.once('spawn',resolve);
    else child.once('exit',code=>code===0 ? resolve() : reject(Error('Could not open the default browser.')));
  });
}
const capabilities = options => require('./server').capabilities(options);
module.exports = { discover, openLocal, openTarget, appWindow, capabilities };
