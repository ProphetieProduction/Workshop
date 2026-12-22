// Photo de référence de l'arborescence de Grok_Engine (lecture seule du disque) -> <données du Workshop>/arborescence.json.
// Usage : node photo-arborescence.js                 (refuse si la photo existe déjà)
//         node photo-arborescence.js --remplacer     (nouvelle photo ; l'ancienne est GARDÉE sous arborescence-AAAAMMJJ-HHMMSS.json)
//         node photo-arborescence.js --enregistrer <chemin> [<chemin>...]
//             ajoute ces dossiers (et leurs parents) à la photo, sans rescan complet
//         node photo-arborescence.js --ajouter-nouveaux
//             ménage : ajoute les dossiers nouveaux dont le parent est déjà dans la photo
// Les essais Outils/Workshop/tmp-* ne sont jamais inscrits (l'observateur doit les voir).
// Le brouillon va dans os.tmpdir() / %TEMP%, pas dans le dépôt.
// Ne déplace, ne renomme et n'efface rien dans le dépôt. Variables de test : PHOTO_RACINE, PHOTO_SORTIE.
'use strict';
const FUSEAU = process.env.WORKSHOP_TIMEZONE || require('../Core/chemins.js').reglage('fuseau', undefined) || undefined; // fuseau de la machine, ou WORKSHOP_TIMEZONE (nom IANA)
const fs = require('fs'), path = require('path');
const RACINE = path.resolve(process.env.PHOTO_RACINE || path.join(__dirname, '..', '..'));
const SORTIE = path.resolve(process.env.PHOTO_SORTIE || path.join(require('../Core/chemins.js').DONNEES_DEFAUT, 'arborescence.json'));
// Exclusions demandées par Steve : techniques (dépôt, dépendances, compilations, caches) et sécurité (dossiers cachés de secrets).
const EXCLUS = {
  techniques: ['.git', 'node_modules', '.venv', 'venv', '__pycache__', 'dist', 'build', '.cache', '.grok', 'Intermediate', 'DerivedDataCache'],
  securite: ['.keys', '.ssh', '.gnupg', '.env*'],
};
const motif = new RegExp('^(' + [].concat(EXCLUS.techniques, EXCLUS.securite).map(x => x.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')).join('|') + ')$', 'i');
// Essais locaux dans le dépôt : pas dans la photo, pas dans exclus (l'observateur doit encore les signaler).
function estEssai(r) {
  return new RegExp('(^|/)' + require('../Core/chemins.js').PROGRAMME_REL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '/tmp-[^/]+').test(String(r || '').split(path.sep).join('/'));
}
const iso = d => { const p = Object.fromEntries(new Intl.DateTimeFormat('sv-SE', { timeZone: FUSEAU, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(d).map(x => [x.type, x.value]));
  const off = -Math.round((new Date(d.toLocaleString('en-US', { timeZone: 'UTC' })) - new Date(d.toLocaleString('en-US', { timeZone: FUSEAU }))) / 60000);
  const s = off < 0 ? '-' : '+', a = Math.abs(off);
  return p.year + '-' + p.month + '-' + p.day + 'T' + p.hour + ':' + p.minute + ':' + p.second + s + String(Math.floor(a / 60)).padStart(2, '0') + ':' + String(a % 60).padStart(2, '0'); };

function scanner(racine) {
  const dossiers = [], exclusTrouves = []; let fichiers = 0;
  (function marcher(abs, rel) {
    let l; try { l = fs.readdirSync(abs, { withFileTypes: true }); } catch (e) { return; }
    for (const e of l) {
      const r = rel ? rel + '/' + e.name : e.name;
      if (motif.test(e.name)) { if (e.isDirectory()) exclusTrouves.push(r); continue; }
      if (estEssai(r)) continue;
      if (e.isDirectory()) { dossiers.push(r); marcher(path.join(abs, e.name), r); } else if (e.isFile()) fichiers++;
    }
  })(racine, '');
  dossiers.sort((a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base' }));
  return { dossiers, fichiers, exclusTrouves };
}

function ecrire(photo, opt) {
  opt = opt || {};
  if (opt.garderAncienne && fs.existsSync(SORTIE)) {
    const garde = SORTIE.replace(/\.json$/, '-' + iso(fs.statSync(SORTIE).mtime).slice(0, 19).replace(/[-:]/g, '').replace('T', '-') + '.json');
    fs.copyFileSync(SORTIE, garde, fs.constants.COPYFILE_EXCL);
    console.log('Ancienne photo gardée : ' + garde);
  }
  const tmp = SORTIE + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(photo, null, 1) + '\n', 'utf8'); fs.renameSync(tmp, SORTIE);
}

function photoVide(dossiers, fichiers, exclusTrouves, quand) {
  return {
    format: 1,
    titre: 'Photo de référence de Grok_Engine (structure figée des dossiers)',
    prise_le: iso(quand || new Date()),
    racine: path.relative(require('../Core/chemins.js').ENGINE, RACINE).split(path.sep).join('/') || '.', // relative au dépôt, comme la lit l'observateur
    regle: "Structure figée : tout dossier absent de cette photo est un conflit (signalé à son plus haut niveau). Un fichier nouveau dans un dossier de la photo est permis. Aucune règle de nom n'est imposée par la photo.",
    exclus: EXCLUS,
    note_exclus: "Ignorés à toute profondeur, jamais validés. Sécurité : jamais listés dans l'arbre de l'accueil.",
    compte: { dossiers: dossiers.length, fichiers, dossiers_exclus: exclusTrouves.length },
    dossiers,
  };
}

function prendre(opt) {
  opt = opt || {};
  if (fs.existsSync(SORTIE) && !opt.remplacer) {
    const err = new Error('La photo existe déjà : ' + SORTIE + ' (--remplacer pour en prendre une nouvelle ; l\'ancienne sera gardée).');
    err.code = 'PHOTO_EXISTE';
    throw err;
  }
  const { dossiers, fichiers, exclusTrouves } = scanner(RACINE);
  const photo = photoVide(dossiers, fichiers, exclusTrouves);
  ecrire(photo, { garderAncienne: !!opt.remplacer && fs.existsSync(SORTIE) });
  return photo;
}

function lire() {
  if (!fs.existsSync(SORTIE)) {
    const err = new Error('Aucune photo à mettre à jour : ' + SORTIE);
    err.code = 'PHOTO_ABSENTE';
    throw err;
  }
  return JSON.parse(fs.readFileSync(SORTIE, 'utf8').replace(/^\uFEFF/, ''));
}

function normaliser(p) {
  const abs = path.isAbsolute(p) ? path.resolve(p) : path.resolve(RACINE, p);
  const r = path.relative(RACINE, abs).split(path.sep).join('/').replace(/^\/+|\/+$/g, '');
  if (!r || r === '..' || r.startsWith('../') || path.isAbsolute(r)) {
    const err = new Error('chemin hors de la racine photographiée : ' + p);
    err.code = 'HORS_RACINE';
    throw err;
  }
  return r;
}

function chaineParents(r) {
  const p = r.split('/').filter(Boolean), out = [];
  for (let i = 1; i <= p.length; i++) out.push(p.slice(0, i).join('/'));
  return out;
}

function sauverAjouts(photo, ajoutes) {
  if (!ajoutes.length) return { ajoutes: [], photo };
  const set = new Set(photo.dossiers || []);
  for (const a of ajoutes) set.add(a);
  photo.dossiers = [...set].sort((a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base' }));
  photo.compte = Object.assign({}, photo.compte || {}, { dossiers: photo.dossiers.length });
  ecrire(photo, { garderAncienne: false });
  return { ajoutes, photo };
}

function enregistrer(chemins) {
  const photo = lire();
  const connus = new Set((photo.dossiers || []).map(d => String(d).toLowerCase()));
  const ajoutes = [];
  for (const c of [].concat(chemins || []).filter(Boolean)) {
    const r = normaliser(c);
    if (estEssai(r)) continue;
    for (const x of chaineParents(r)) {
      if (estEssai(x) || connus.has(x.toLowerCase())) continue;
      connus.add(x.toLowerCase());
      ajoutes.push(x);
    }
  }
  return sauverAjouts(photo, ajoutes);
}

function ajouterNouveaux() {
  const photo = lire();
  const connus = new Set((photo.dossiers || []).map(d => String(d).toLowerCase()));
  const ajoutes = [];
  (function marcher(abs, rel) {
    let l; try { l = fs.readdirSync(abs, { withFileTypes: true }); } catch (e) { return; }
    for (const e of l) {
      if (!e.isDirectory()) continue;
      const r = rel ? rel + '/' + e.name : e.name;
      if (motif.test(e.name) || estEssai(r)) continue;
      const parentOk = !!rel && connus.has(rel.toLowerCase());
      if (parentOk && !connus.has(r.toLowerCase())) { connus.add(r.toLowerCase()); ajoutes.push(r); }
      if (parentOk || connus.has(r.toLowerCase())) marcher(path.join(abs, e.name), r);
    }
  })(RACINE, '');
  return sauverAjouts(photo, ajoutes);
}

function retirerEssais() {
  const photo = lire();
  const avant = (photo.dossiers || []).length;
  photo.dossiers = (photo.dossiers || []).filter(d => !estEssai(d));
  const retires = avant - photo.dossiers.length;
  if (retires) {
    photo.compte = Object.assign({}, photo.compte || {}, { dossiers: photo.dossiers.length });
    ecrire(photo, { garderAncienne: false });
  }
  return { retires, photo };
}

module.exports = { prendre, enregistrer, ajouterNouveaux, retirerEssais, estEssai, scanner, RACINE, SORTIE, EXCLUS };

if (require.main === module) {
  const argv = process.argv.slice(2);
  try {
    if (argv[0] === '--enregistrer') {
      const chemins = argv.slice(1).filter(a => a && !a.startsWith('--'));
      if (!chemins.length) { console.error('Usage : node photo-arborescence.js --enregistrer <chemin> [<chemin>...]'); process.exit(2); }
      const r = enregistrer(chemins);
      console.log(r.ajoutes.length ? ('Inscrits : ' + r.ajoutes.join(', ')) : 'Déjà dans la photo (rien à ajouter).');
    } else if (argv[0] === '--ajouter-nouveaux') {
      const r = ajouterNouveaux();
      console.log(r.ajoutes.length ? (r.ajoutes.length + ' dossier(s) ajouté(s) : ' + r.ajoutes.join(', ')) : 'Aucun dossier officiel nouveau.');
    } else if (argv[0] === '--retirer-essais') {
      const r = retirerEssais();
      console.log(r.retires ? (r.retires + ' dossier(s) d\'essai retirés de la photo.') : 'Aucun essai dans la photo.');
    } else if (!argv.length || (argv.length === 1 && argv[0] === '--remplacer')) {
      const photo = prendre({ remplacer: argv[0] === '--remplacer' });
      console.log('Photo écrite : ' + SORTIE + ' · ' + photo.compte.dossiers + ' dossiers, ' + photo.compte.fichiers + ' fichiers couverts, ' + photo.compte.dossiers_exclus + ' dossiers exclus.');
    } else {
      console.error('Option inconnue. Usage : --remplacer | --enregistrer <chemin> | --ajouter-nouveaux');
      process.exit(2);
    }
  } catch (e) {
    console.error(e.message);
    process.exit(e.code === 'PHOTO_EXISTE' || e.code === 'PHOTO_ABSENTE' ? 2 : 1);
  }
}
