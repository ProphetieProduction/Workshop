'use strict';
// Explicit installation from local distributions. Never run during tool discovery or launch.
const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const [py,sdk]=process.argv.slice(2);
if(!py||!sdk)throw Error('Supply a standalone Windows Python directory and a vcpkg prefix containing nlohmann-json.');
const base=path.resolve(__dirname,'../../Launcher/Runtime/Local');
const required=['python.exe','pythonw.exe','Lib','DLLs','LICENSE.txt'];
const headers='include/nlohmann',license='share/nlohmann-json/copyright';
for(const name of required)fs.accessSync(path.join(py,name));
for(const name of [headers+'/json.hpp',license])fs.accessSync(path.join(sdk,name));
fs.mkdirSync(path.dirname(base),{recursive:true});
if(fs.existsSync(base))throw Error('Local runtime already installed. Move it aside before replacing it.');
const tmp=fs.mkdtempSync(base+'-');
for(const name of fs.readdirSync(py).filter(n=>required.includes(n)||n==='tcl'||/\.dll$/i.test(n))){
  fs.cpSync(path.join(py,name),path.join(tmp,'python',name),{recursive:true,filter:f=>!['__pycache__','site-packages'].includes(path.basename(f))});
}
for(const name of [headers,license])fs.cpSync(path.join(sdk,name),path.join(tmp,name),{recursive:true});
execFileSync(path.join(tmp,'python/python.exe'),['-I','-B','-c','import sys, sqlite3, json, ssl, tkinter; assert sys.version_info >= (3,11)'],{windowsHide:true});
fs.renameSync(tmp,base);
console.log('Installed standalone CPython and nlohmann-json with their licences.');
