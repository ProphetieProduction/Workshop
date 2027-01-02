'use strict';
// Installed in Tools/Workshop. A Workshop recovery snapshot can still have
// Workshop, Launcher and Core side by side. Never load code from the live tree
// when starting a recovery snapshot.
const path=require('node:path');
const parent=path.resolve(__dirname,"../..");
const root=path.basename(parent).toLowerCase()==='tools'?path.dirname(parent):parent;
const resolve=(...parts)=>path.join(root,...parts);
// L'édition autonome ne doit jamais choisir le studio voisin par découverte
// implicite. Le résolveur commun donne priorité aux dossiers locaux réels.
// Faire ceci avant le premier chargement de chemins.js, y compris en CLI.
const fs = require('node:fs');
const publique = fs.existsSync(path.join(__dirname, '..', 'edition-publique.json'));
if (publique) {
  for (const nom of ['Databases','Catalog','Productions','Sources']) {
    const dossier = resolve(nom);
    let st = fs.lstatSync(dossier, { throwIfNoEntry: false });
    if (!st) {
      try { fs.mkdirSync(dossier); } catch (e) { if (e.code !== 'EEXIST') throw e; }
      st = fs.lstatSync(dossier);
    }
    if (!st.isDirectory() || st.isSymbolicLink()) throw Error('Dossier local requis pour ' + nom);
  }
}
module.exports={root,resolve,publique};
