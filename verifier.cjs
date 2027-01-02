'use strict';
// Vérification hors ligne, sans charger le serveur ni ouvrir le profil.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const lire = nom => fs.readFileSync(path.join(__dirname, nom));
const exiger = (ok, message) => { if (!ok) throw new Error(message); };

function verifier(archive = false) {
  const manifeste = JSON.parse(lire('programme.json'));
  exiger(manifeste.produit === 'Workshop' && manifeste.version === JSON.parse(lire('Tools/Workshop/edition-publique.json')).version &&
      manifeste.version === require('./Tools/Workshop/Core/version.js'), 'Version du manifeste incorrecte.');
  const vus = new Set();
  const runtime = fs.existsSync(path.join(__dirname, 'runtime'));
  const installe = fs.existsSync(path.join(__dirname, '.workshop-installation.json'));
  for (const { chemin, sha256 } of manifeste.fichiers) {
    exiger(typeof chemin === 'string' && /^[\w./-]+$/.test(chemin) &&
      !/(^|\/)(?:\.{0,2}|data|databases?|workspace|local|node_modules|choix\.json|workshop\.json)(\/|$)|\.db\b/i.test(chemin) &&
      !vus.has(chemin.toLowerCase()), 'Chemin interdit ou en double : ' + chemin);
    vus.add(chemin.toLowerCase());
    if (installe && !archive && chemin === '.github/workflows/paquet.yml') continue;
    if (!runtime && !archive && chemin.startsWith('runtime/')) continue;
    exiger(crypto.createHash('sha256').update(lire(chemin)).digest('hex') === sha256, 'Empreinte incorrecte : ' + chemin);
  }
  const requis = [
    'Workshop.ps1', 'Installer.bat', 'Desinstaller.bat', 'Lancer.bat', 'demarrer.cjs', 'verifier.cjs',
    'LICENSE', 'NOTICES.md', 'README.md', 'AGENTS.md', '.gitattributes', '.gitignore',
    'Tools/Workshop/edition-publique.json', 'Tools/Workshop/Core/preuve-catalogue.js',
    'Tools/Workshop/Core/taches.js', 'Tools/Workshop/Core/genie.js', 'Tools/Workshop/Core/installation.js',
    'Tools/Workshop/Core/langue/en.json', 'Tools/Workshop/Core/langue/fr.json',
    'Tools/Workshop/Interface/serveur.js', 'Tools/Workshop/Interface/index.html',
    'Tools/Workshop/Interface/accueil.js',
    'Launcher/3D/model-viewer/index.js', 'Launcher/3D/model-viewer/model-viewer.min.js',
    'Launcher/3D/model-viewer/LICENSE', 'Launcher/Storage/chemins.js', 'Launcher/Runtime/noyau.js'
  ];
  if (runtime || archive) requis.push('runtime/LICENSE', 'runtime/node.exe');
  for (const nom of requis) exiger(vus.has(nom.toLowerCase()), 'Composant manquant : ' + nom);
  // Une livraison du Workshop n'emporte pas les extensions de studio du
  // Launcher. Vérifier les imports relatifs littéraux des modules Workshop.
  for (const { chemin } of manifeste.fichiers) {
    if (!chemin.startsWith('Tools/Workshop/') || !chemin.endsWith('.js')) continue;
    for (const [, ref] of lire(chemin).toString('utf8').matchAll(/\brequire\(\s*['"](\.{1,2}\/[\w./-]+)['"]\s*\)/g)) {
      const base = path.posix.join(path.posix.dirname(chemin), ref).toLowerCase();
      exiger(['', '.js', '.json', '/index.js'].some(s => vus.has(base + s)), 'Dépendance manquante : ' + ref + ' dans ' + chemin);
    }
  }
  exiger(JSON.parse(lire('Tools/Workshop/edition-publique.json')).version === manifeste.version, 'Édition incohérente.');
  exiger(require('./Launcher/3D/model-viewer').ready(), 'Empreinte model-viewer invalide. Vérifier les octets de la source (LF).');
  console.log('Workshop ' + manifeste.version + ' vérifié · model-viewer ready=true · Node ' + (runtime ? 'embarqué' : 'externe'));
}

module.exports = { verifier };
if (require.main === module) verifier(process.argv.includes('--archive'));
