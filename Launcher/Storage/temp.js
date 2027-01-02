'use strict';
// Shared by pre-config bootstrap and chemins.js. No config reads or cleanup here.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');

function root(engine=path.resolve(__dirname,'../..')) {
  if(process.env.GROK_TEMP)return path.resolve(process.env.GROK_TEMP);
  const workshop=path.join(engine,'Tools','Workshop');
  const host=fs.existsSync(path.join(workshop,'RECIPE.md')) ? workshop :
    path.join(engine,'Launcher');
  return path.join(host,'Workspace','Temp');
}
function folder(base, task=process.env.GROK_TRIAL_ID) {
  if (task !== undefined && !/^T-[0-9]+$/.test(task)) throw Error('Invalid trial task id');
  fs.mkdirSync(base,{recursive:true});
  if (fs.lstatSync(base).isSymbolicLink()) throw Error('Linked scratch root');
  if (!task) return base;
  const target = path.join(base,task);
  fs.mkdirSync(target,{recursive:true});
  if (fs.lstatSync(target).isSymbolicLink()) throw Error('Linked task folder');
  return target;
}
function redirect(target) {
  const current = path.resolve(os.tmpdir());
  const local = process.env.LOCALAPPDATA || path.join(os.homedir(),'AppData','Local');
  const system = path.resolve(local,'Temp');
  const rel = path.relative(target,current);
  const inside = rel!=='..' && !rel.startsWith('..'+path.sep) && !path.isAbsolute(rel);
  // Leave a caller's private sandbox alone, unless Genie has assigned this trial.
  if (!inside && !process.env.GROK_TRIAL_ID && path.relative(current,system) && current!=='/tmp' && current!=='/var/tmp') return current;
  const chosen = inside ? current : target;
  Object.assign(process.env,{TEMP:chosen,TMP:chosen,TMPDIR:chosen});
  process.env.GIT_CEILING_DIRECTORIES ||= target;
  return chosen;
}
module.exports = {root,folder,redirect};
