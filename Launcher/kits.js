'use strict';
// Local, explicitly imported handoffs. Revisions are addressed by archive hash.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
function unzipSync(bytes){
  const zip=require('node:path').join(__dirname,'3D/three/addons/libs/fflate.module.js');
  check(fs.existsSync(zip),'ZIP support is unavailable in this installation.');
  return require(zip).unzipSync(bytes);
}
const {workspaceRoot}=require(require('./layout').shared('Tools/projects'));
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const systems='Social memory, interactions, greenhouses, craft and injuries';
const types={
  'Unreal59-Win64.zip':['Unreal 5.9 · Windows',systems,'Select a C++ project to wire its runtime module automatically. An empty folder only stages files.'],
  'Unity6-Win64-Android.zip':['Unity 6 · Windows and Android',systems,'Editor x64 and ARM64 IL2CPP. Headset execution unverified.'],
  'Unity6-Cast.zip':['Unity 6 · Characters','Playable cast and shared controller','Built-in pipeline. Open Assets/GrokCast/Cast.unity.']
};
function check(ok,message){if(!ok)throw Object.assign(Error(message),{statut:409});}
function parse(b){return JSON.parse(Buffer.from(b).toString('utf8'));}
function unrealBinding(base,entries){
  const projects=entries.filter(f=>f.endsWith('.uproject'));
  check(projects.length===1,'Select the root of one Unreal C++ project.');
  const file=projects[0],name=path.basename(file,'.uproject');
  const modules=JSON.parse(fs.readFileSync(path.join(base,file),'utf8').replace(/^\uFEFF/,'')).Modules||[];
  const candidates=modules.filter(m=>m.Type==='Runtime');
  const module=candidates.find(m=>m.Name===name)||(candidates.length===1&&candidates[0]);
  check(module&&/^[A-Za-z_]\w*$/.test(module.Name),'Could not identify the primary runtime module. No changes made.');
  const id=module.Name,build=path.join(base,'Source',id,id+'.Build.cs');
  check(fs.existsSync(build)&&fs.realpathSync(build)===build,'Expected a local Source/'+id+'/'+id+'.Build.cs.');
  const original=fs.readFileSync(build),text=original.toString('utf8');
  check(Buffer.from(text).equals(original),'Expected a UTF-8 Build.cs.');
  const code=text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\])*"/g,s=>' '.repeat(s.length));
  const constructor=new RegExp('\\bpublic\\s+'+id+'\\s*\\(\\s*ReadOnlyTargetRules\\s+\\w+\\s*\\)\\s*:\\s*base\\s*\\(\\s*\\w+\\s*\\)\\s*\\{','g');
  const matches=[...code.matchAll(constructor)];
  check(matches.length===1 && !/\bbEnableExceptions\s*=\s*false/.test(code),'Unsupported module rules or exceptions disabled. No changes made.');
  const offset=matches[0].index+matches[0][0].length;
  const nl=text.includes('\r\n')?'\r\n':'\n';
  const body=['','        // Prophecy Engine studio kit',
    '        PrivateDependencyModuleNames.Add("GrokSocial");',
    '        PrivateDependencyModuleNames.Add("PhysicsCore");',
    '        PrivateIncludePaths.Add(System.IO.Path.Combine(ModuleDirectory, "..", "GrokPortable", "Include"));',
    '        bEnableExceptions = true;', ''].join(nl);
  return {build,original,updated:Buffer.from(text.slice(0,offset)+body+text.slice(offset))};
}
function store(root=path.join(workspaceRoot('Launcher'),'Kits')){
  const dir=id=>{
    check(/^[a-f0-9]{64}$/.test(id),'Invalid kit revision.');
    return path.join(root,id);
  };
  function read(id){
    const info=parse(fs.readFileSync(path.join(dir(id),'index.json')));
    check(Object.hasOwn(types,info.file)&&info.id===id,'Unknown kit.');
    const [name,summary,note]=types[info.file];
    return {...info,name,summary:[info.features,summary].filter(Boolean).join(', '),note};
  }
  function list(){
    return fs.existsSync(root)?fs.readdirSync(root).filter(id=>/^[a-f0-9]{64}$/.test(id)).map(read):[];
  }
  function archive(id){
    const info=read(id),bytes=fs.readFileSync(path.join(dir(id),info.file));
    check(hash(bytes)===id,'Archive changed. Restore the selected revision.');
    return {info,bytes};
  }
  function unpack(file,bytes){
    const files=unzipSync(bytes),cast=file==='Unity6-Cast.zip';
    const receipt=parse(files[cast?'Cast.json':'Portable.json']);
    const expected=cast?Object.fromEntries(receipt.assets.map(a=>['Assets/GrokCast/'+a.file,a.sha256])):receipt.sha256;
    const names=Object.keys(files);
    check(Object.keys(expected).length>0,'Empty kit.');
    const seen=new Set();
    for(const key of names){
      check(key.split('/').every(s=>/^[a-z0-9_.-]+$/i.test(s)&&!s.endsWith('.')&&!/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(s))&&!seen.has(key.toLowerCase()),'Unsafe kit path.');
      seen.add(key.toLowerCase());
      if(/^(Assets|Source|Include)\//.test(key)){
        check(file.startsWith('Unity')?/^Assets\/Grok[^/]+\//.test(key):/^(Source\/GrokSocial|Include)\//.test(key),'Unexpected module.');
        check(hash(files[key])===expected[key],'Asset mismatch '+key);
      }else check(/^(Portable.json|Cast.json|Receipts\/Role\d+\.json|nlohmann-json-LICENSE.txt)$/.test(key),'Unexpected attachment.');
    }
    for(const key in expected)check(files[key]&&hash(files[key])===expected[key],'Missing asset '+key);
    return files;
  }
  function ingest(folder){
    const meta=parse(fs.readFileSync(path.join(folder,'Handoff.json')));
    fs.mkdirSync(root,{recursive:true});
    for(const {file,sha256:id} of meta.sources){
      check(Object.hasOwn(types,file),'Unsupported handoff.');
      const bytes=fs.readFileSync(path.join(folder,file));
      check(hash(bytes)===id,'Wrong revision '+file);
      const files=unpack(file,bytes);
      const binding=Buffer.from(files['Assets/GrokSocial/Social.cs']||[]).toString();
      const features=[
        (files['Source/GrokSocial/Simulation/Perception.h']||binding.includes('gs1_Perceive'))&&'Perception',
        (files['Source/GrokSocial/Simulation/Pay.h']||binding.includes('gs1_Payroll'))&&'civilian pay'
      ].filter(Boolean).join(', ');
      const target=dir(id);
      if(fs.existsSync(target)){archive(id);continue;}
      const temp=fs.mkdtempSync(path.join(root,'import-'));
      try{
        fs.writeFileSync(path.join(temp,file),bytes);
        fs.writeFileSync(path.join(temp,'index.json'),JSON.stringify({file,id,size:bytes.length,features}));
        fs.renameSync(temp,target);
      }finally{if(fs.existsSync(temp))fs.rmSync(temp,{recursive:true});}
    }
    return list();
  }
  function install(id,folder){
    const {info,bytes}=archive(id),files=unpack(info.file,bytes);
    const base=fs.realpathSync(folder),unity=info.file.startsWith('Unity');
    const entries=fs.readdirSync(base);
    const empty=!entries.length;
    check(empty||(unity?fs.existsSync(path.join(base,'ProjectSettings/ProjectVersion.txt')):entries.some(f=>f.endsWith('.uproject'))),
      'Choose an empty folder or a matching project root.');
    const output=new Map(),prefix='GrokReceipts/'+id;
    const binding=!unity&&!empty?unrealBinding(base,entries):null;
    if(binding)output.set(prefix+'/Build.cs.original',binding.original);
    for(const [key,data] of Object.entries(files)){
      const dest=/^(Assets|Source)\//.test(key)?key:key.startsWith('Include/')?'Source/GrokPortable/'+key:prefix+'/'+key;
      output.set(dest,data);
    }
    for(const key of output.keys()){
      const parts=key.split('/');
      let at=base;
      for(const part of parts){
        at=path.join(at,part);
        const stat=fs.lstatSync(at,{throwIfNoEntry:false});
        if(!stat)break;
        check(stat.isDirectory()&&!stat.isSymbolicLink()&&at!==path.join(base,key),'Destination occupied or linked. No files replaced.');
      }
      if(/^(Assets|Source)\//.test(key)){
        const slot=path.join(base,parts[0],parts[1]);
        check(!fs.existsSync(slot)&&!fs.existsSync(slot+'.meta'),'Module already installed. Choose an empty slot.');
      }
    }
    const written=[],created=[];
    let staged;
    try{
      for(const [key,data] of output){
        const dest=path.join(base,key);
        const first=fs.mkdirSync(path.dirname(dest),{recursive:true});
        if(first)for(let p=path.dirname(dest);p.length>=first.length;p=path.dirname(p))created.push(p);
        fs.writeFileSync(dest,data,{flag:'wx'});written.push(dest);
        check(hash(fs.readFileSync(dest))===hash(data),'Copy verification failed.');
      }
      if(binding){
        const temp=binding.build+'.'+crypto.randomUUID()+'.tmp';
        fs.writeFileSync(temp,binding.updated,{flag:'wx'});
        staged=temp;
        check(fs.readFileSync(binding.build).equals(binding.original),'Build.cs changed while installing. Try again.');
        fs.renameSync(temp,binding.build);
      }
    }catch(e){
      if(staged)fs.rmSync(staged,{force:true});
      for(const f of written.reverse())fs.unlinkSync(f);
      for(const p of created.sort((a,b)=>b.length-a.length))try{fs.rmdirSync(p);}catch{}
      throw e;
    }
    return {count:written.length,folder:path.basename(base),note:binding?
      'Connected '+path.basename(binding.build)+'. Original saved under '+prefix+'. Rebuild the editor target.':info.note};
  }
  return {list,archive,ingest,install};
}
module.exports={store};
if(require.main===module){
  const [action,arg,folder]=process.argv.slice(2);
  const api=store();
  if(!['list','ingest','install'].includes(action))throw Error('Use list, ingest <handoff folder> or install <revision> <folder>');
  console.log(JSON.stringify(api[action](arg,folder),null,2));
}
