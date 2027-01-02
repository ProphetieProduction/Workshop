// Le Catalogue : UNE racine et des chemins codés pour tous les outils du Workshop (Proprietaire, 25-26 nov. 2026 : « tous les outils jouent
// dans le même catalogue »). Plus de petit catalogue par dossier de données : SoulForge, Crazy Threads, Voice Forge, le Jukebox, Perfect Motion et
// le tri lisent et écrivent ici. Règle « une seule copie » : un objet vit à UN endroit ; ce qui est remplacé va dans Archives/Catalogue.
//
//   racine()                         -> Catalog du studio (GROK_CATALOGUE pour un essai ; un dossier de données d'essai garde <GROK_DONNEES>/catalogue)
//   cheminRayon(rayon)               -> le dossier d'un rayon logique (RAYONS), ex. Voix -> Catalog/Characters/Voices
//   listerArticles({ rayon, type })  -> les articles (dossiers avec fiche JSON) du rayon, même imbriqués (Characters/Crowd/Humans/Grom)
//   creerArticle({ rayon, nom, sous, id, fiche, origine, glb }) -> nouvel article, jamais d'écrasement (-2, -3…) ; sous = sous-dossier (ex. Crowd/Humans)
// Un article = un dossier avec fiche JSON ; on ne fouille pas sous un article (ses Essais/, Sources/… sont à lui).
'use strict';
const fs = require('fs');
const path = require('path');

const studio = require('../Storage/studio');
const ENGINE = require('../Storage/chemins.js').ENGINE;
function resolveSharedCatalog(localCat) {
  if (fs.existsSync(path.join(localCat, 'Studio', 'ArtDirection')) || fs.existsSync(path.join(localCat, 'Characters', 'Body', 'Base'))) return localCat;
  try {
    const dotGit = path.join(ENGINE, '.git');
    if (fs.existsSync(dotGit) && fs.statSync(dotGit).isFile()) {
      const m = fs.readFileSync(dotGit, 'utf8').match(/^gitdir:\s*(.+)$/im);
      if (m) {
        const gitDir = path.resolve(ENGINE, m[1].trim());
        const mainRoot = path.resolve(gitDir, '..', '..', '..');
        const sharedCat = path.join(mainRoot, 'Catalog');
        if (fs.existsSync(path.join(sharedCat, 'Studio', 'ArtDirection')) || fs.existsSync(path.join(sharedCat, 'Characters', 'Body', 'Base'))) return sharedCat;
      }
    }
  } catch {}
  return localCat;
}
function racine() {
  if (process.env.GROK_CATALOGUE) return path.resolve(process.env.GROK_CATALOGUE);
  const essai = require('../Storage/chemins.js').donneesEssai(); if (essai) return path.join(path.resolve(essai), 'catalogue'); // essai : jamais le vrai Catalogue
  return studio.requireFolder('Catalog',resolveSharedCatalog(studio.emplacement('Catalog', ENGINE)));
}
// Rayon logique (ce que les outils demandent) -> dossier dans le Catalogue. Un rayon absent de la table = un dossier du même nom.
const RAYONS = Object.freeze({
  Personnages: 'Characters',
  Esquisses: 'Characters',          // une esquisse EST un personnage pas encore complet : même endroit, niveau « esquisse » (classeur.db)
  Voix: 'Characters/Voices',
  Sons: 'Sounds',
  Vetements: 'Characters/Wardrobe/Garments',
  Tenues: 'Characters/Wardrobe/Tenues',
  'Sous-tenue': 'Characters/Wardrobe/Underwear',
  Cheveux: 'Characters/Hair',
  Musique: 'Sounds/Music',
  'Musique-prompts': 'Sounds/Music/Prompts',
  Animations: 'Characters/Animations',
});
// Chemins des rayons avant la migration vers Catalog/ (13 déc. 2026) : les fiches gardent souvent leur ancien « type » (« Sons/Voix »).
const RAYONS_AVANT = Object.freeze({ Personnages: 'Personnages', Esquisses: 'Personnages', Voix: 'Sons/Voix', Sons: 'Sons', Vetements: 'Garde-robe/Vetements',
  Tenues: 'Garde-robe/Tenues', 'Sous-tenue': 'Garde-robe/Sous-tenue', Cheveux: 'Garde-robe/Cheveux', Musique: 'Musique', 'Musique-prompts': 'Musique/Prompts', Animations: 'Animations' });
const slug = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'sans-nom';
function cheminRayon(rayon) { return path.join(racine(), ...String(RAYONS[rayon] || slug(rayon)).split('/')); }
// Use the same nested shelves for discovery and edits, without scanning every article.
function dansRayon(dir, rayon) {
  const base = cheminRayon(rayon);
  const target = path.resolve(dir);
  const below = (root, file) => {
    const rel = path.relative(root, file);
    return rel !== '' && rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel);
  };
  if (!below(base, target)) return false;
  const real = fs.realpathSync(target), origin=fs.realpathSync(racine());
  if (path.relative(real,path.resolve(origin,path.relative(racine(),target))) || !below(origin,real)) return false;
  return !Object.keys(RAYONS).map(cheminRayon).some(child =>
    below(base,child) && (!path.relative(child,target) || below(child,target)));
}
// Le type d'un article : les outils disent « voix », « vetement » ; les fiches du Catalogue disent souvent leur chemin (« Sons/Voix »,
// « Personnages/Humains »). Un type correspond s'il est absent, égal, ou si c'est le chemin de son rayon (ou un chemin qui le contient).
const sansAcc = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
function typeOk(t, voulu, rayon) {
  if (!t) return true;
  const a = sansAcc(t), v = sansAcc(voulu).replace(/s$/, '');
  if (a === sansAcc(voulu) || a === v) return true;
  if (rayon && (a === sansAcc(RAYONS[rayon] || rayon) || a === sansAcc(RAYONS_AVANT[rayon] || rayon))) return true;
  return a.includes('/') && a.split('/').some(seg => seg.replace(/s$/, '') === v);
}
function lireJson(f) { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')); }


// Never select an arbitrary JSON (QA, rig, recipe, etc.). Keep the actual
// filename, even after TriCatalogue moves or renames the directory.
function fichePath(dir) {
  const legacy = path.join(dir, 'fiche.json');
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); }
  catch (e) { if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return legacy; throw e; }
  const candidates = [];
  const stems = new Set(entries.filter(e => e.isFile() && /\.glb$/i.test(e.name)).map(e => e.name.slice(0,-4).toLowerCase()));
  for (const e of entries) {
    if (!/\.json$/i.test(e.name) || !e.isFile()) continue;
    const file = path.join(dir, e.name);
    if (/^fiche\.json$/i.test(e.name)) { candidates.push(file); continue; }
    const paired = stems.has(e.name.slice(0,-5).toLowerCase());
    let v;
    try { v = lireJson(file); } catch { continue; }
    if (!v || typeof (v.name ?? v.nom) !== 'string') continue;
    if (paired || v.fabrication?.method === 'Fabrication' ||
        (v.origin && (v.category || (v.type && v.type !== 'Studio' && v.versions)))) candidates.push(file);
  }
  if (candidates.length > 1) throw Object.assign(new Error('Ambiguous catalogue records: ' + dir), {code:'AMBIGUOUS_RECORD'});
  if (!candidates.length && entries.some(e => e.isSymbolicLink() && /^fiche\.json$/i.test(e.name))) throw new Error('Linked catalogue record: ' + dir);
  return candidates[0] || legacy;
}

const fields = {name:'nom', section:'rayon', status:'statut', origin:'origine', license:'licence', contexts:'contextes',
  forbidden_contexts:'contextes_interdits', history:'historique', rodin_page:'page_rodin',
  promoted_from:'promu_depuis', promoted_on:'promu_le', promoted_to:'promu_vers'};
const states = {kept:'retenu', 'to-fix':'a-corriger', 'to-validate':'a-valider', rejected:'elimine'};
const reverseStates = Object.fromEntries(Object.entries(states).map(([a,b]) => [b,a]));
function lireFiche(file, raw) {
  const o = raw ? JSON.parse(raw.toString("utf8").replace(/^\uFEFF/,"")) : lireJson(file);
  if (Object.hasOwn(o, 'name')) {
    for (const [en,fr] of Object.entries(fields)) if (Object.hasOwn(o,en)) {
      o[fr] = o[en]; delete o[en];
    }
    if (Object.hasOwn(states,o.statut)) o.statut = states[o.statut];
  }
  return o;
}
function ecrireFiche(file, value) {
  const o = {...value};
  if (Object.hasOwn(lireJson(file),'name')) {
    if (Object.hasOwn(reverseStates,o.statut)) o.statut = reverseStates[o.statut];
    for (const [en,fr] of Object.entries(fields)) if (Object.hasOwn(o,fr)) {
      o[en] = o[fr]; delete o[fr];
    }
  }
  fs.writeFileSync(file, JSON.stringify(o,null,2) + '\n', 'utf8');
}

function listerArticles(filtre) {
  if (studio.current() && !process.env.GROK_CATALOGUE && !studio.folder('Catalog')) return [];
  filtre = filtre || {};
  const out = [], base = filtre.rayon ? cheminRayon(filtre.rayon) : racine();
  // Un rayon ne liste pas un AUTRE rayon rangé dedans (ex. Musique ne liste pas Musique/Prompts ; Personnages = Esquisses : même rayon).
  const autres = new Set(filtre.rayon ? Object.keys(RAYONS).map(cheminRayon).filter(c => c !== base && c.startsWith(base + path.sep)).map(c => c.toLowerCase()) : []);
  const fouiller = (dir, prof) => {
    if (autres.has(dir.toLowerCase())) return;
    let f;
    try { f = fichePath(dir); } catch (e) {
      if (e.code !== 'AMBIGUOUS_RECORD') throw e;
      console.warn(e.message); return;
    }
    if (fs.existsSync(f)) {
      let fiche; try { fiche = lireFiche(f); } catch (e) { return; }
      if (filtre.type && !typeOk(fiche.type, filtre.type, filtre.rayon)) return;
      out.push(Object.assign({}, fiche, { chemin: dir, rayon: fiche.rayon || filtre.rayon || path.basename(path.dirname(dir)) }));
      return;
    }
    if (prof >= 8) return;
    let ents = []; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    for (const e of ents) if (e.isDirectory() && !e.name.startsWith('.')) fouiller(path.join(dir, e.name), prof + 1);
  };
  fouiller(base, 0);
  if (filtre.inclureTraitement || !out.length) return out;
  const retraits = retraitsEnCours(base);
  return out.filter(a=>!retraits.has(path.resolve(a.chemin)));
}
function retraitsEnCours(base) {
  const profile=studio.current();
  const nativeCatalog=profile?.native?.includes('Catalog');
  if(profile && !profile.original && !process.env.GROK_TACHES_DB && !nativeCatalog){
    const databases=studio.folder('Databases');
    if(!databases||!fs.existsSync(path.join(databases,'Taches','taches.db')))return new Set();
    throw Object.assign(Error('Open this studio in Workshop to check its pending corrections.'),{statut:409});
  }
  if (!fs.existsSync(require('../../Tools/Workshop/Core/taches.js').fichierBase())) return new Set();
  const O = require('../../Tools/Workshop/Core/objets.js');
  const retraits = new Set();
  // Old task keys use Catalog/... even when the studio now lives above the product.
  const prefix=nativeCatalog?path.join(ENGINE,'Catalog',path.relative(profile.folders.Catalog,base)):base;
  const pending=O.correctifs(prefix);
  if(path.relative(prefix,base))Object.assign(pending,O.correctifs(base));
  for (const cible of Object.keys(pending)) {
    let dir = path.resolve(ENGINE,cible);
    if(nativeCatalog && !path.isAbsolute(cible))dir=path.resolve(profile.folders.Catalog,path.relative(path.join(ENGINE,'Catalog'),dir));
    while (dir !== path.dirname(dir)) { retraits.add(dir); dir=path.dirname(dir); }
  }
  return retraits;
}

function creerArticle(opt) {
  opt = opt || {};
  if (!String(opt.nom || '').trim()) throw Object.assign(new Error('nom requis'), { statut: 400 });
  const parent = path.join(cheminRayon(opt.rayon || 'Divers'), ...(opt.sous ? String(opt.sous).split('/').map(slug) : []));
  const base = slug(opt.nom);
  let dir = path.join(parent, base), n = 2;
  fs.mkdirSync(parent,{recursive:true});
  for (;;) {
    try { fs.mkdirSync(dir); break; }
    catch (e) {
      if (e.code !== 'EEXIST') throw e;
      dir = path.join(parent, base + '-' + n++);
    }
  }
  const fiche = Object.assign({
    id: opt.id || (slug(opt.rayon || 'Divers').slice(0, 2).toUpperCase() + require('node:crypto').randomUUID().replaceAll('-', '').toUpperCase()),
    nom: opt.nom, rayon: opt.rayon || 'Divers', statut: 'a-valider',
    origine: opt.origine || 'créé dans le Workshop',
    tags: [], contextes: [], corrections: [], historique: [{ date: new Date().toISOString().slice(0, 10), action: 'creation' }],
  }, opt.fiche || {});
  if (opt.glb) {
    // Only publish the record once the entire model is on disk.
    const created=[];
    function write(name,bytes) {
      const file=path.join(dir,name);
      const fd=fs.openSync(file,'wx');
      created.push(file);
      try { fs.writeFileSync(fd,bytes); } finally { fs.closeSync(fd); }
    }
    try {
      write('model.glb',opt.glb);
      write('fiche.json',JSON.stringify(fiche,null,1));
    } catch (err) {
      for (const file of created.reverse()) {
        try { fs.unlinkSync(file); } catch {}
      }
      try { fs.rmdirSync(dir); } catch {}
      throw err;
    }
  } else fs.writeFileSync(fichePath(dir), JSON.stringify(fiche, null, 1), 'utf8');
  return { chemin: dir, fiche };
}
// Un chemin est-il dans le Catalogue (sécurité : les outils n'écrivent que là) ?
function dedans(p) { const r = path.relative(racine(), path.resolve(String(p || ''))); return r !== '' && !r.startsWith('..') && !path.isAbsolute(r); }

module.exports = { dansRayon, retraitsEnCours, fichePath, lireFiche, ecrireFiche, ENGINE, RAYONS, racine, cheminRayon, listerArticles, creerArticle, dedans, slug, typeOk };
module.exports.dependencies = require('./catalogue-dependencies');
