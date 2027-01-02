'use strict';
const fs=require('node:fs'),path=require('node:path');
const {spawn}=require('node:child_process');
const layout=require('./layout');
const pending=new Map();

// Coalesce double clicks before either the app or the Windows helper starts.
// The helper also serialises independent Workshop, CLI and Launcher processes.
function once(id,start){
  if(!pending.has(id))pending.set(id,Promise.resolve().then(start).finally(()=>pending.delete(id)));
  return pending.get(id);
}
function localPage(file,id){
  const html=fs.readFileSync(file,'utf8');
  if(html.includes('data-experience='))return file;
  // Offline reviews have relative media URLs. Keep their generated source
  // and its CSP intact. Only the generated companion has the shared menu.
  const script=layout.shared('Interface/experience.js');
  const preset=encodeURIComponent(JSON.stringify(require('./keyboard').read()));
  const tag=/script-src 'unsafe-inline'/.test(html)?
    '<script data-keyboard="'+preset+'" data-experience="'+id+'">'+fs.readFileSync(script,'utf8')+'</script>':
    '<script defer data-keyboard="'+preset+'" data-experience="'+id+'" src="'+require('node:url').pathToFileURL(script).href+'"></script>';
  const output=file+'.grok.local.html';
  const text=html.includes('</body>')?html.replace('</body>',()=>tag+'</body>'):html+tag;
  if(fs.existsSync(output)&&fs.readFileSync(output,'utf8')===text)return output;
  const tmp=output+'.'+process.pid;
  fs.writeFileSync(tmp,text,{flag:'wx'});
  fs.renameSync(tmp,output);
  return output;
}
function launch(tool,file,args=[],reference=false){
  const id=reference?tool.id+'-reference':tool.id;
  if(!/^[a-z0-9_-]+$/.test(id))throw Error('Invalid tool identifier');
  return once(id,()=>{
    const root=path.resolve(__dirname,'..',tool.dir);
    const profile=path.join(root,'Workspace','Desktop');
    const script=/\.ps1$/i.test(file);
    if(/\.html?$/i.test(file)&&path.isAbsolute(file))file=localPage(file,id);
    const app=script?{exe:'powershell.exe',args:['-NoProfile','-WindowStyle','Hidden','-File',file,...args]}:require('./index').appWindow(file);
    if(!app)throw Error('Install Chrome or Edge to open this tool.');
    if(!script&&!app.args.some(s=>s.startsWith('--user-data-dir='))){
      app.args.push('--user-data-dir='+profile,'--no-first-run','--no-default-browser-check','--disable-background-mode');
    }
    const key=require('node:crypto').createHash('sha256').update(root.toLowerCase()+'/'+id).digest('hex');
    const request={...app,root,key,script:script?file:'',profile};
    return new Promise((resolve,reject)=>{
      const child=spawn('powershell.exe',['-NoProfile','-NonInteractive','-WindowStyle','Hidden','-File',path.join(__dirname,'Window.ps1')],{
        windowsHide:true,stdio:'ignore',env:{...process.env,...(script?require('./keyboard').native(require('./keyboard').read()):{}),GROK_WINDOW_REQUEST:JSON.stringify(request)}
      });
      child.once('error',reject);
      child.once('exit',code=>code===0?resolve():reject(Error('Cannot activate this window. Check the tool in the Windows taskbar.')));
    });
  });
}
module.exports={once,launch,localPage};

if(require.main===module&&process.argv[2]==='--workshop'){
  const url=new URL(process.argv[3]);
  if(url.hostname==='localhost')url.hostname='127.0.0.1';
  if(url.origin!=='http://127.0.0.1:48000')throw Error('Expected local Workshop address');
  const tool=require('./inventory').discover().find(t=>t.id==='workshop');
  launch(tool,url.href).catch(error=>{console.error(error.message);process.exitCode=1;});
}
