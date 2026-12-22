'use strict';
// postes.js de l'Accueil : dispositions des postes et de la scène (positions, visuel, bots placés).
// Un seul endroit décide quel fichier est servi (serveur.js) et lu (observateur.js) :
//   1. WORKSHOP_POSTES (essais) ; 2. la disposition de l'installation : clé « postes » de workshop.json, sinon Database/Taches/postes.js (hors git) ;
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
module.exports = { fichierPostes, NEUTRE };
