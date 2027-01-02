'use strict';
// T-000872 : lance la derniere version saine depuis son instantane (git archive) tout en gardant
// le depot reel comme arbre de travail Git, pour que cette version puisse encore relever une
// version reparee. La premiere lecture de HEAD rend la revision de l'instantane : le serveur
// sait ainsi quel code il execute, meme si HEAD a avance.
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');

const cible = process.env.WORKSHOP_SERVEUR;
if (!cible) { require('./serveur.js'); }
else {
  const revision = process.env.WORKSHOP_REVISION || '';
  const depot = path.resolve(process.env.WORKSHOP_DEPOT || require('../Core/installation').root);
  process.env.GIT_DIR = path.join(depot, '.git');
  process.env.GIT_WORK_TREE = depot;
  process.env.WORKSHOP_DEPOT = depot;
  const cfg = require('../../../Launcher/Storage/studio').resoudre(depot, 'Databases/Taches/workshop.json');
  if (!process.env.WORKSHOP_CONFIG && fs.existsSync(cfg)) process.env.WORKSHOP_CONFIG = cfg;
  // Sans jonction dans la copie de secours : un require relatif visant un dossier hors copie (ex. Tools/)
  // est resolu dans le depot reel.
  const Module = require('node:module');
  const racineCopie = path.resolve(path.dirname(cible), '../..');
  const origResolve = Module._resolveFilename;
  Module._resolveFilename = function (request, parent, isMain, options) {
    try { return origResolve.call(this, request, parent, isMain, options); }
    catch (err) {
      if (err && err.code === 'MODULE_NOT_FOUND' && parent && parent.filename && (request.startsWith('.') || path.isAbsolute(request))) {
        const cibleAbs = path.resolve(path.dirname(parent.filename), request);
        const rel = path.relative(racineCopie, cibleAbs);
        if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
          return origResolve.call(this, path.join(depot, rel), parent, isMain, options);
        }
      }
      throw err;
    }
  };
  try { process.chdir(path.dirname(cible)); } catch {}
  if (/^[0-9a-f]{40}$/.test(revision)) {
    const orig = cp.execFileSync;
    let premiere = true;
    cp.execFileSync = function (file, args) {
      if (premiere && file === 'git' && Array.isArray(args) && args[0] === 'rev-parse' && args[1] === 'HEAD' && args.length === 2) {
        premiere = false;
        return revision + '\n';
      }
      return orig.apply(this, arguments);
    };
  }
  require(path.resolve(cible));
}
