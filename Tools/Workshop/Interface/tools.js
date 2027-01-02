'use strict';
const path = require('node:path');
const { discover } = require(require('../Core/installation').resolve('Launcher/Tools'));

const {mounted,loadModule,serveModule}=require(require('../Core/installation').resolve('Launcher/Registry/modules'));

function installed(root = process.env.WORKSHOP_DEPOT ? path.resolve(process.env.WORKSHOP_DEPOT) : require('../Core/installation').root) {
  const tools = new Map(discover(root).filter(t => t.id).map(t => [t.id, t]));
  const modules = Object.create(null), links = [];
  for (const [id, icon] of mounted) {
    const entry = tools.get(id)?.entry;
    if (!entry) continue;
    const mod = loadModule(root, tools.get(id));
    if (modules[mod.id]) throw new Error('Duplicate Workshop module ' + id);
    modules[mod.id] = mod;
    links.push({outil: mod.id, etiquette: mod.nom, icone: icon, tool: id});
  }
  // The tool list shown in the Workshop is the launcher inventory, in its order and with its names.
  const local = {casting:'🎭', auditions:'🎤', library:'📚', 'living-catalogue':'🌱', 'story-room':'📖'};
  const catalog = [];
  for (const tool of tools.values()) {
    if (tool.id === 'workshop') continue;
    const mounted = links.find(l => l.tool === tool.id);
    // Preserve targeted archive/validation links, but Tools opens the local lab.
    if (tool.offline && tool.id === 'perfect-motion') catalog.push({local: tool.id, etiquette: 'Perfect Motion', icone: '🎬'});
    else if (mounted) catalog.push({outil: mounted.outil, etiquette: tool.name, icone: mounted.icone});
    else if (tool.id === 'tri-catalogue' && tool.entry) catalog.push({outil: 'catalogue', etiquette: tool.name, icone: '🗂️'});
    else if (tool.offline) catalog.push({local: tool.id, etiquette: tool.name, icone: local[tool.id] || '🧰'});
  }
  const viewer = tools.get('tri-catalogue')?.entry;
  const level = tools.get('level-design')?.dir;
  return {
    modules, links, catalog,
    catalogue: viewer && path.dirname(path.join(root, viewer)),
    level: level && path.join(root, level)
  };
}
module.exports = { installed, loadModule, serveModule, isMounted: id => mounted.has(id) };
