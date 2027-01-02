'use strict';
// Read the existing entrances only on request, never on each dispatch.
function inventaire(){
  const fs=require('node:fs'),path=require('node:path');
  const root=path.resolve(__dirname,'../..'),rows=[];
  for(const item of require('../Tools').discover(root)){
    const {id,state,source}=item;
    if(state==='missing'){rows.push({source,state});continue;}
    // Installed Workshop still ships its original, source-relative recipe links.
    const dir=path.resolve(root,item.dir);
    const body=fs.readFileSync(path.resolve(root,source),'utf8').replaceAll('\r\n','\n');
    const field=k=>body.split('\n').find(l=>l.startsWith('**'+k+'** · '))?.split(' · ').slice(1).join(' · ').trim();
    const [revision,credit,bot,discovered,review,reference,evidence,cost,stages,next]=
      ['Version','Credit','Bot ID','Discovered','Review','Reference','Evidence','Cost','Stages','Next'].map(field);
    const method=body.split('\n## Method\n')[1]?.split('\n## Check\n')[0].trim();
    const links=[...body.matchAll(/\]\(([^)]+)\)/g)]
      .filter(m=>!/^https?:\/\//i.test(m[1])).map(m=>path.resolve(dir,decodeURIComponent(m[1].split('#')[0])));
    if(![revision,credit,bot,discovered,review,reference,evidence,cost,stages,next].every(Boolean)||
       !/^## Result and inputs\n[\s\S]+?\n## Method\n[\s\S]+?\n## Check\n[\s\S]+?\n## Industrialization$/m.test(body)||
       !method?.startsWith('1. ')||!method.includes('\n2. ')||!stages.startsWith('Recipe '+state+' / Functions ')||
       !stages.includes(' / Interface ')||!stages.includes(' / Plugin ')||!links.length||
       links.some(f=>!f.startsWith(root+path.sep)||!fs.existsSync(f)))
      throw Error('Incomplete recipe or missing link in '+source);
    const version=require('node:crypto').createHash('sha256').update(revision+'\n'+body.split('## Result and inputs\n')[1].split('**Evidence**')[0]).digest('hex').slice(0,16);
    const author=credit==='unknown'?'':credit;
    const studies=body.split('\n').filter(l=>l.startsWith('**Study** · ')).map(l=>l.slice('**Study** · '.length));
    rows.push({id,state,source,version,revision,reference,method,stages,next,author,bot,discovered,review,evidence,studies});
  }
  return rows;
}

module.exports = { inventaire };
