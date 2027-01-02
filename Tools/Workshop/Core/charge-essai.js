// Responsable de production des scénarios isolés de distribution et de passes.
'use strict';
require('./temp-studio-redir.js'); // T-000879 : temporaire du studio (Tools/Workshop/Workspace/Temp)
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
module.exports = function chargeEssai(projet, bot='chef-'+projet) {
  const base = require('./taches').fichierBase();
  const dossier = process.env.GROK_WEBHOOKS || (base+'.webhooks');
  for (const f of [base,dossier]) {
    const rel = path.relative(os.tmpdir(),f);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) throw Error('Essai hors du dossier temporaire');
  }
  process.env.GROK_WEBHOOKS = dossier;
  fs.mkdirSync(dossier,{recursive:true});
  fs.writeFileSync(path.join(dossier,bot+'.json'), JSON.stringify({url:'http://127.0.0.1:9/essai',cle:'essai'}));
  require('./genie').ecrireBot(bot,{role:'charge:'+projet});
  return dossier;
};
