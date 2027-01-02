'use strict';
const path=require('node:path');

// Only local creation folders. Catalogue entries, published outputs and caches
// follow their own storage rules. Discovery must never scan a user's projects.
const hosts=Object.freeze({
  Armory:'Fabrication',
  Auditions:'VoiceForge',
  BarberShop:'CrazyThreads',
  Casting:'SoulForge',
  Library:'TriCatalogue',
  LivingCatalogue:'TriCatalogue'
});
const folders=Object.freeze({
  Armory:'Prototypes',
  ArtDirector:'Studies',
  Auditions:'Sessions',
  BarberShop:'Styles',
  Casting:'Sessions',
  CrazyThreads:'Patterns',
  Effects:'Studies',
  Fabrication:'Prototypes',
  Garage:'Prototypes',
  Jukebox:'Playlists',
  LevelDesign:'Projects',
  Library:'Collections',
  LivingCatalogue:'Drafts',
  Logic:'Projects',
  PerfectMotion:'Motions',
  ProjectManager:'Books',
  SoulForge:'Wannabe',
  StoryRoom:'Stories',
  TriCatalogue:'Reviews',
  VoiceForge:'Voices',
});

function projectRoot(tool,depot=process.env.WORKSHOP_DEPOT||path.resolve(__dirname,'../..')){
  if(!Object.hasOwn(folders,tool))throw Error('Unknown tool folder');
  return path.join(workspaceRoot(tool,depot),folders[tool]);
}
function workspaceRoot(tool,depot=process.env.WORKSHOP_DEPOT||path.resolve(__dirname,'../..')){
  if(tool==='Workshop')
    return path.resolve(depot,'Tools','Workshop','Workspace');
  if(tool==='Launcher')return path.resolve(depot,tool,'Workspace');
  if(!Object.hasOwn(folders,tool))throw Error('Unknown tool folder');
  return path.resolve(depot,'Tools',hosts[tool]||'',tool,'Workspace');
}
module.exports={hosts,folders,projectRoot,workspaceRoot};
