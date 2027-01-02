'use strict';
// postes.js de l'Accueil : dispositions des postes et de la scène (positions, visuel, bots placés).
// Un seul endroit décide quel fichier est servi (serveur.js) et lu (observateur.js) :
//   1. WORKSHOP_POSTES (essais) ; 2. la disposition de l'installation : clé « postes » de workshop.json, sinon Databases/Taches/postes.js (hors git) ;
//   3. la disposition neutre du programme : accueil/postes.js (exemple générique, des rôles, aucun nom de bot).
const fs = require('fs');
const path = require('path');
const NEUTRE = path.join(__dirname, 'postes.js');
function fichierPostes() {
  if (process.env.WORKSHOP_POSTES) return path.resolve(process.env.WORKSHOP_POSTES);
  const base = require('../Core/chemins.js').fichierReglage('postes', 'postes.js');
  try { if (base && fs.statSync(base).isFile()) return base; } catch (e) { /* pas de disposition d'installation */ }
  return NEUTRE;
}
function fichierPourBase(f) {
  if (process.env.WORKSHOP_POSTES) return path.resolve(process.env.WORKSHOP_POSTES);
  const C = require('../Core/chemins.js');
  const norme = p => process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p);
  if (norme(f) === norme(path.join(C.DONNEES_DEFAUT, 'taches.db')) && !C.donneesEssai()) return fichierPostes();
  const voisin = path.join(path.dirname(f), 'postes.js');
  if (fs.existsSync(voisin)) return voisin;
  return process.env.WORKSHOP_CONFIG ? fichierPostes() : NEUTRE;
}
let cache = null;
function disposition(f) {
  const st = fs.statSync(f), cle = f + ':' + st.mtimeMs + ':' + st.size;
  if (cache && cache.cle === cle) return cache.P;
  const ctx = { window: {} };
  require('vm').runInNewContext(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''), ctx, { timeout: 1000 });
  const P = ctx.window.POSTES || {};
  cache = { cle, P };
  return P;
}
function catalogue() {
  const T = require('../Core/taches.js');
  const P = disposition(fichierPourBase(T.fichierBase()));
  const elements = ((P.scene && P.scene.elements) || []).filter(e => e.bot);
  return {
    bureaux: elements.map(e => e.id),
  };
}
module.exports = { fichierPostes, fichierPourBase, disposition, catalogue, NEUTRE };
