'use strict';
const fs=require('node:fs'),path=require('node:path');
const runtime=path.resolve(__dirname,'../../Launcher/Runtime/Local');
function python(override,windowed=false){
  const selected=override||process.env.GROK_PYTHON;
  if(process.platform!=='win32')return selected||'python3';
  if(selected)return windowed?selected.replace(/(^|[\\/])python(?:\.exe)?$/i,'$1pythonw.exe'):selected;
  const name=windowed?'pythonw.exe':'python.exe';
  const candidates=[path.join(runtime,'python'),...(process.env.PATH||'').split(';')];
  const dir=candidates.find(d=>path.isAbsolute(d)&&!/[\\/]WindowsApps[\\/]?$/i.test(d)&&
    fs.statSync(path.join(d,name),{throwIfNoEntry:false})?.isFile());
  if(!dir)throw Error('Python is unavailable. Install the Launcher runtime or set GROK_PYTHON to a Python executable.');
  return path.join(dir,name);
}
module.exports={python};
if(require.main===module)console.log(python(undefined,process.argv.includes('--windowed')));
