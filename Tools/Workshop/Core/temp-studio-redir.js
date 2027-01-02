'use strict';
// Redirection commune (T-000879, 24 dec. 2026) : le temporaire de ce processus devient Tools/Workshop/Workspace/Temp.
// Ce fichier ne charge pas chemins.js : ce module lit workshop.json une seule fois, et les tests posent
// WORKSHOP_CONFIG apres leur premiere ligne. Le chemin suit la meme regle que le helper : GROK_TEMP, sinon <racine>/Workshop/Workspace/Temp.
const scratch = require(require('./installation').resolve('Launcher/Storage/temp'));
function rediriger() {
  return scratch.redirect(scratch.folder(scratch.root()));
}

rediriger();
module.exports = { rediriger };
