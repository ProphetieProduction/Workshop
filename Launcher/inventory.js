'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {mainCheckout} = require(require('./layout').shared('Storage/worktree'));
const core = require(require('./layout').shared('Tools'));
const channels = require('./channels');
const root = process.env.WORKSHOP_DEPOT ? path.resolve(process.env.WORKSHOP_DEPOT) : path.resolve(__dirname,'..');
const sharedViews = new Set(['casting','auditions','library']);
const roster = 'Tools/SoulForge/Casting/Saved/index.json';

function plainFile(base,relative) {
  const file=path.resolve(base,relative);
  try {
    return fs.statSync(file).isFile() && !path.relative(file,fs.realpathSync(file));
  } catch { return false; }
}

function discover(base=root) {
  const ch = channels.activeChannel({ root: base });
  const allowed = ch === "public" ? channels.approvedToolIds("public", base) : null;
  const tools = core.discover(base).filter(t => !allowed || !allowed.size || !t.id || allowed.has(t.id));
  let main;
  for (const tool of tools) {
    const view=tool.offline;
    if (!view) continue;
    view.location='checkout';
    if (view.ready) continue;
    const html=sharedViews.has(tool.id) && view.missing===view.path && view.path.endsWith('.html');
    const data=tool.id==='story-room' && view.missing===roster;
    if (!html && !data) continue;
    // An existing non-file or broken link is a local problem, not a fallback request.
    if (fs.lstatSync(path.join(base,view.missing),{throwIfNoEntry:false})) continue;
    if (main===undefined) {
      try { main=mainCheckout(base); }
      catch { main=null; } // Keep local tools available without Git.
    }
    if (!main || !plainFile(main,view.missing)) continue;
    view.location=html?'main':'checkout-main-roster';
    view.ready=true;
    delete view.missing;
  }
  return tools;
}

// Only the local opener receives absolute paths. Never serve these files over HTTP.
function localTarget(tools,id,base=root) {
  const view=tools.find(t=>t.id===id)?.offline;
  if (!view) throw Error('Choose a local tool with node Launcher --local');
  if (!view.ready) throw Error('Missing '+view.missing+'. Refresh the local view from its tool first.');
  const main=view.location==='checkout' ? null : mainCheckout(base);
  const directory=view.location==='main' ? main : base;
  if (!directory || !plainFile(directory,view.path)) throw Error('Missing or linked entry. Refresh the launcher.');
  const file=path.join(directory,view.path);
  const args=[];
  if (view.location==='checkout-main-roster') {
    if (!main || !plainFile(main,roster)) throw Error('Missing or linked roster. Refresh the launcher.');
    args.push('-RosterPath',path.join(main,roster));
  }
  return {file,args};
}
module.exports={discover,localTarget};
