'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {projectRoot,workspaceRoot}=require('./projects');

// These offline views are opened only by a local user request. Never mount them on HTTP.
const localPages = new Map([
  ['perfect-motion','Tools/PerfectMotion/PerfectMotion.ps1'],
  ['casting','Tools/SoulForge/Casting/Saved/Actors/index.html'],
  ['auditions','Tools/VoiceForge/Auditions/Saved/Auditions.html'],
  ['library','Tools/TriCatalogue/Library/Saved/Library.html'],
  ['living-catalogue','Tools/TriCatalogue/LivingCatalogue/index.html'],
  ['story-room','Tools/StoryRoom/StoryRoom.ps1']
]);

const localDependencies = new Map([
  ['perfect-motion',['Tools/PerfectMotion/PerfectMotion.cmd','Tools/PerfectMotion/PerfectMotion.uproject','Tools/PerfectMotion/Binaries/Win64/UnrealEditor-PerfectMotion.dll','Tools/PerfectMotion/Plugins/StudioRoom/Binaries/Win64/UnrealEditor-StudioRoom.dll']],
  ['story-room',['Tools/SoulForge/Casting/Saved/index.json']],
  ['living-catalogue',['Tools/TriCatalogue/Library/selection.js','Tools/Garage/profile.js','Tools/TriCatalogue/LivingCatalogue/model.js','Tools/TriCatalogue/LivingCatalogue/app.js']]
]);

const packaged = new Map([
  ['perfect-motion',['Tools/PerfectMotion/Windows/PerfectMotion.exe','Tools/PerfectMotion/Windows/PerfectMotion/Binaries/Win64/PerfectMotion.exe']]
]);
function localView(root,dir,id) {
  const file=localPages.get(id);
  if (!file?.startsWith(dir+'/')) return null;
  const present=rel=>fs.statSync(path.join(root,rel),{throwIfNoEntry:false})?.isFile();
  const required=packaged.get(id)?.every(present)?[]:localDependencies.get(id)||[];
  const missing=[file,...required].find(rel=>!present(rel));
  return missing ? {path:file,ready:false,missing} : {path:file,ready:true};
}

// Read only. Never execute tool code, open a database or probe providers on discovery.
function discover(root = path.resolve(__dirname, '../..')) {
  const rows = [], seen = new Set();
  function visit(dir, depth, owned = false) {
    const here = path.join(root, dir);
    const entries = fs.readdirSync(here, { withFileTypes: true });
    const files = new Set(entries.filter(e => e.isFile()).map(e => e.name));
    const recipe = files.has('RECIPE.md');
    const doc = recipe ? 'RECIPE.md' : [...files].find(name => /^(README|LISEZMOI)\.md$/i.test(name));
    if (doc && (recipe || (!owned && !files.has('Proposal.json')))) {
      const source = dir + '/' + doc;
      const text = recipe && fs.readFileSync(path.join(root, source), 'utf8').replace(/\r\n/g, '\n');
      if (text && /^## Recipe · [a-z0-9_-]+ · archived$/m.test(text)) return;
      const header = text && text.match(/^## Recipe · ([a-z0-9][a-z0-9_-]{0,63}) · (active|trial|planned)$/m);
      if (!header) rows.push({ dir, source, state: 'missing' });
      else {
        const [,id,state] = header;
        if (seen.has(id)) throw new Error('Duplicate method ' + id);
        seen.add(id);
        const stages = text.match(/^\*\*Stages\*\* · (.+)$/m)?.[1];
        const name = text.match(/^# (.+)$/m)?.[1].trim() || id;
        const entry = ['Interface/module.js','module.js','Interface/serveur.js','serveur.js']
          .find(rel => fs.statSync(path.join(here, rel), {throwIfNoEntry:false})?.isFile());
        const offline = localView(root,dir,id);
        rows.push({ id, name, state, dir, source, stages, entry: entry ? dir + '/' + entry : null, offline });
      }
    }
    if (depth && dir!=='Tools/Workshop') for (const e of entries) {
      if (!e.isDirectory() || ['Integrations','Reinstall','Saved','node_modules','Functions','Interface','Plugin'].includes(e.name)) continue;
      if (e.name.toLowerCase() === 'workspace') continue;
      if (dir==='Tools/SoulForge' && ['Models','Groups'].includes(e.name)) continue;
      visit(dir + '/' + e.name, depth-1, owned || recipe);
    }
  }
  if (fs.existsSync(path.join(root,'Tools'))) visit('Tools',2);
  return rows.sort((a,b) => (a.id || a.dir).localeCompare(b.id || b.dir, 'en'));
}
module.exports = { discover, projectRoot, workspaceRoot, ...require('./operations') };
