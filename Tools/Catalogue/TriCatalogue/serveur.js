// TriCatalogue : serveur local (127.0.0.1 uniquement), Node.js seul, zéro dépendance.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { execFile, execFileSync } = require('child_process');

const PORT = parseInt(process.env.WORKSHOP_PORT || process.env.TRI_PORT || '47831', 10);
// Messages affichés par la page (erreurs, messages d'annulation) : langue de l'interface (noyau/langue, clés catalogue.srv.*).
const LT = (k, v) => require('../../../Workshop/Core/langue/serveur.js').t('catalogue.srv.' + k, v);
const HOST = '127.0.0.1';
const DIR = __dirname;
const CH = require('../../../Workshop/Core/chemins.js');
const ENGINE = CH.ENGINE;
const JOURNAL = process.env.TRI_JOURNAL || path.join(CH.DONNEES_DEFAUT, 'journal-tricatalogue.txt');
const IDLE_MS = 120000;  // arrêt après 2 min sans page ouverte
const GRACE_MS = 90000;  // délai de grâce au démarrage

// Racines autorisées (modifiables par TRI_ROOTS pour les tests, séparées par ';')
let roots = process.env.TRI_ROOTS
  ? process.env.TRI_ROOTS.split(';').filter(Boolean).map(p => path.resolve(p))
  : [path.join(ENGINE, 'Catalog')]; // un seul Catalogue (28 nov. 2026) : validé ou non = fiche JSON (statut), jamais le dossier
const defaultRoots = roots.slice();
// Les catalogues choisis par l'utilisateur sont retenus d'une fois à l'autre (racines.json, à côté du serveur ; pas en mode test)
const FICHIER_RACINES = process.env.TRI_ROOTS ? null : path.join(CH.DONNEES_DEFAUT, 'racines-tricatalogue.json');
// Types cochés (modèles, sons, images, animations). types.json à côté du serveur, comme racines.json ;
// en test (TRI_ROOTS) on n'écrit pas le fichier du dépôt, sauf si TRI_TYPES donne un chemin.
const CLES_TYPES = ['modeles', 'sons', 'images', 'animations'];
const FICHIER_TYPES = process.env.TRI_TYPES
  ? path.resolve(process.env.TRI_TYPES)
  : (process.env.TRI_ROOTS ? null : path.join(CH.DONNEES_DEFAUT, 'types-tricatalogue.json'));
function typesDefaut() { const o = {}; for (const k of CLES_TYPES) o[k] = true; return o; }
function lireTypes() {
  const o = typesDefaut();
  if (!FICHIER_TYPES) return o;
  try {
    const j = JSON.parse(fs.readFileSync(FICHIER_TYPES, 'utf8'));
    for (const k of CLES_TYPES) if (typeof j[k] === 'boolean') o[k] = j[k];
  } catch (e) { /* pas de fichier : tout activé */ }
  return o;
}
function ecrireTypes(src) {
  const o = typesDefaut();
  if (src && typeof src === 'object') for (const k of CLES_TYPES) if (typeof src[k] === 'boolean') o[k] = src[k];
  if (FICHIER_TYPES) { try { fs.writeFileSync(FICHIER_TYPES, JSON.stringify(o), 'utf8'); } catch (e) { /* ignore */ } }
  return o;
}
// &types=modeles,sons,… = ces types-là seulement. Sans paramètre : le fichier, ou tout coché.
function actifsDe(params) {
  if (!params.has('types')) return new Set(CLES_TYPES.filter(k => lireTypes()[k]));
  const set = new Set();
  for (const p of String(params.get('types') || '').split(/[,;\s]+/)) {
    const k = p.trim().toLowerCase();
    if (CLES_TYPES.includes(k)) set.add(k);
  }
  return set;
}
function sauverRacines() {
  if (!FICHIER_RACINES) return;
  try { fs.writeFileSync(FICHIER_RACINES, JSON.stringify(roots.filter(r => !defaultRoots.includes(r))), 'utf8'); } catch (e) { /* ignore */ }
}
if (FICHIER_RACINES) {
  try {
    const sup = JSON.parse(fs.readFileSync(FICHIER_RACINES, 'utf8'));
    for (const r of sup) { const n = path.resolve(String(r)); if (fs.existsSync(n) && !roots.some(x => x.toLowerCase() === n.toLowerCase())) roots.push(n); }
  } catch (e) { /* pas de fichier : normal */ }
}

const undoStack = [];
// Un dossier renommé (ou remis à son nom par l'annulation) : les gestes encore annulables qui le visent suivent son nouveau chemin
// (chemin, copie ; le dossier lui-même ou un chemin dedans). Sans ça, « annuler » viserait un dossier qui n'existe plus (tc158dd9277).
function suivreRenommage(ancien, nouveau) {
  const a = lc(ancien), sep = path.sep;
  for (const g of undoStack) for (const k of ['chemin', 'copie']) {
    const v = g[k]; if (typeof v !== 'string') continue;
    if (lc(v) === a) g[k] = nouveau; else if (lc(v).startsWith(a + sep)) g[k] = nouveau + v.slice(ancien.length);
  }
}
let lastPing = Date.now();
let seenPing = false;
const started = Date.now();

const MIME = {
  '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.fbx': 'application/octet-stream',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.json': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
};
const SERVABLE = new Set(['.glb', '.gltf', '.png', '.jpg', '.jpeg', '.webp']);

function norm(p) { return path.resolve(String(p || '')); }
function lc(p) { return p.toLowerCase(); }
function isUnder(child, root) {
  const rel = path.relative(root, child);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}
function rootOf(p) {
  const n = norm(p);
  for (const r of roots) if (lc(n) === lc(r) || isUnder(lc(n), lc(r))) return r;
  return null;
}
function log(action, p, extra) {
  const line = `${new Date().toISOString()}\t${action}\t${p}${extra ? '\t' + extra : ''}\n`;
  try { fs.appendFileSync(JOURNAL, line, 'utf8'); } catch (e) { /* ignore */ }
}
const CAT = require('../../../Workshop/Core/catalogue.js');
const readJsonSafe = CAT.lireFiche;
function isArticle(d) { try { return fs.statSync(CAT.fichePath(d)).isFile(); } catch (e) { return false; } }
function subdirs(d) {
  try { return fs.readdirSync(d, { withFileTypes: true }).filter(e => e.isDirectory() && !e.name.startsWith('.')).map(e => e.name).sort((a, b) => a.localeCompare(b, 'fr')); }
  catch (e) { return []; }
}

// Liste récursive des articles (fiche JSON) sous un dossier ; un article n'est pas fouillé plus bas.
// Depuis le 23 nov. 2026 (Steve) : le Catalogue lit TOUT ce qui est rangé au catalogue, pas seulement les modèles 3D.
function findArticles(dir, out) {
  if (isArticle(dir)) { out.push(dir); return out; }
  for (const n of subdirs(dir)) findArticles(path.join(dir, n), out);
  return out;
}
function countArticles(dir) { return findArticles(dir, []).length; }
// Un article avec un index de clips (animations) compte pour chacun de ses clips : on les trie un par un.
// actifs : types cochés. Un article d'un type décoché ne compte pas (le dossier disparaît si son compte tombe à 0).
function buildTree(dir, depth, actifs) {
  const node = { nom: path.basename(dir) || dir, chemin: dir, n: 0, enfants: [] };
  if (isArticle(dir)) { node.n = compteArticle(dir, actifs); return node; }
  if (depth > 8) return node;
  for (const n of subdirs(dir)) {
    const c = path.join(dir, n);
    if (isArticle(c)) { node.n += compteArticle(c, actifs); continue; }
    const ch = buildTree(c, depth + 1, actifs);
    if (ch.n > 0) { node.enfants.push(ch); node.n += ch.n; }
  }
  return node;
}

function listFiles(dir) {
  const out = [];
  (function walk(d, depth) {
    let ents; try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
    for (const e of ents) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (depth < 4) walk(p, depth + 1); }
      else { try { out.push({ chemin: p, rel: path.relative(dir, p), taille: fs.statSync(p).size }); } catch (e2) { /* */ } }
    }
  })(dir, 0);
  return out;
}

function describe(dir) {
  let fiche = {};
  try { fiche = readJsonSafe(CAT.fichePath(dir)); } catch (e) { fiche = { nom: path.basename(dir), erreur: 'fiche JSON illisible' }; }
  const files = listFiles(dir);
  const fbx = files.filter(f => /\.fbx$/i.test(f.rel));
  const modele = modeleDe(files);
  return {
    chemin: dir,
    id: fiche.id || '',
    nom: fiche.nom || path.basename(dir),
    rayon: fiche.rayon || '',
    statut: fiche.statut || '',
    tags: Array.isArray(fiche.tags) ? fiche.tags : [],
    corrections: Array.isArray(fiche.corrections) ? fiche.corrections : [],
    finitions: Array.isArray(fiche.finitions) ? fiche.finitions : [],
    promu_vers: fiche.promu_vers || '',
    stats: (fiche.stats && typeof fiche.stats === 'object' && !Array.isArray(fiche.stats)) ? fiche.stats : {},
    contextes: Array.isArray(fiche.contextes) ? fiche.contextes : [],
    contextes_interdits: Array.isArray(fiche.contextes_interdits) ? fiche.contextes_interdits : [],
    prompt: typeof fiche.prompt === 'string' ? fiche.prompt : '',
    note: fiche.note || '',
    entree_catalogue: fiche.entree_catalogue === true,
    page_rodin: fiche.page_rodin || '',
    modele: modele ? modele.chemin : null,
    fbx: !modele && fbx.length > 0,
    fichiers: files.map(f => ({ rel: f.rel, taille: f.taille })),
    taille_totale: files.reduce((s, f) => s + f.taille, 0),
    cible: OB.cibleDe(dir),
    apercu: apercuDe(dir, files, modele),
    atelier: atelierDe(dir, files, fiche),
    personnage: personnageDe(OB.cibleDe(dir)),
  };
}
// Aperçu selon ce que contient l'article : modèle .glb (model-viewer, comme avant) ; sinon le premier fichier lisible par la
// visionneuse du Workshop (animation .fbx sur le mannequin, son, image, vidéo). « rel » : chemin sous Grok_Engine (la visionneuse
// ne lit rien ailleurs) ; un catalogue libre hors de Grok_Engine garde seulement l'aperçu .glb.
const SORTES = [['fbx', ['.fbx']], ['son', ['.wav', '.mp3', '.ogg', '.m4a', '.flac']], ['video', ['.mp4', '.webm']], ['image', ['.png', '.jpg', '.jpeg', '.webp', '.gif']]];
const extDe = f => path.extname(String(f)).toLowerCase();
const horsMoteur = rel => path.isAbsolute(rel) || /^[A-Za-z]:/.test(rel); // OB.cibleDe rend un chemin complet hors de Grok_Engine
function apercuDe(dir, files, modele) {
  // Un MODÈLE (corps riggé UE5, ex. Catalog/Characters/Crowd/Humans/Homme-base) : on l'essaie (marcher, courir, sauter), version retenue.
  if (files.some(f => /rig_UE5\.glb$/i.test(f.rel))) { const r = VIS.rigRetenu(dir); if (r && r.ue5 && !horsMoteur(r.chemin)) return { sorte: 'rigge', rel: r.chemin, version: r.version }; }
  if (modele) return { sorte: 'modele' };
  for (const [sorte, exts] of SORTES) {
    const ok = x => exts.includes(extDe(x.rel));
    const f = files.find(x => ok(x) && path.basename(x.rel).toLowerCase() !== 'folder.jpg') || (sorte === 'image' ? files.find(ok) : null);
    if (f) { const rel = OB.cibleDe(f.chemin); return horsMoteur(rel) ? { sorte, horsMoteur: true } : { sorte, rel }; }
  }
  return { sorte: 'aucun' };
}
// Le modèle montré : un .glb (le _pbr s'il existe), jamais la copie « original/ » des finitions.
function modeleDe(files) {
  const glbs = files.filter(f => /\.glb$/i.test(f.rel) && !/^original[\\/]/i.test(f.rel));
  return glbs.find(f => /_pbr\.glb$/i.test(f.rel)) || glbs[0] || null;
}
// Classe d'un élément déjà décrit, d'après son aperçu. null = d'aucun des quatre types (vidéo, rien…) : toujours visible.
function typeElement(a) {
  if (a && a.clip) return 'animations';
  const s = a && a.apercu && a.apercu.sorte;
  if (s === 'modele' || s === 'rigge') return 'modeles';
  if (s === 'son') return 'sons';
  if (s === 'image') return 'images';
  if (s === 'fbx') return 'animations';
  return null;
}
function gardeType(a, actifs) { const t = typeElement(a); return !t || actifs.has(t); }
function apercuSeul(dir) { const files = listFiles(dir); return apercuDe(dir, files, modeleDe(files)); }
function compteArticle(dir, actifs) {
  const c = CL.clipsDe(dir);
  if (c) return actifs.has('animations') ? c.length : 0;
  return gardeType({ apercu: apercuSeul(dir) }, actifs) ? 1 : 0;
}
// L'atelier qui travaille ce genre d'objet plus loin qu'un tri (lien « Ouvrir dans … ») ; null = le tri suffit.
function atelierDe(dir, files, fiche) {
  const p = '/' + OB.cibleDe(dir).toLowerCase() + '/', t = String((fiche && fiche.type) || '').toLowerCase(), dans = m => p.includes('/' + m + '/');
  if (t === 'voix' || dans('voix')) return 'voiceforge';
  if (t === 'personnage' || dans('personnages')) return 'soulforge';
  if (t === 'vetement' || dans('garde-robe')) return 'crazythreads';
  if (t === 'animation' || dans('animations') || files.some(f => extDe(f.rel) === '.fbx')) return 'perfectmotion';
  if (t === 'musique' || dans('musique')) return 'jukebox';
  return null;
}
// Un clip (animation d'un article à index) : un élément à trier à lui seul. chemin = le dossier de l'article ; clip = son fichier.
function describeClip(dir, c, statuts, fiche) {
  const v = statuts[c.fichier] || {}, abs = path.join(dir, c.fichier);
  let taille = 0; try { taille = fs.statSync(abs).size; } catch (e) { /* */ }
  const rel = OB.cibleDe(abs);
  return { chemin: dir, clip: c.fichier, id: '', nom: c.nom, rayon: (fiche.nom || path.basename(dir)) + (c.source ? ' · ' + c.source : ''),
    statut: v.statut || '', tags: [], corrections: [], finitions: [], promu_vers: '', stats: {}, contextes: [], contextes_interdits: [],
    prompt: '', note: c.images ? c.images + ' images' : '', page_rodin: '', modele: null, fbx: true,
    fichiers: [{ rel: c.fichier, taille }], taille_totale: taille, cible: rel,
    apercu: horsMoteur(rel) ? { sorte: 'fbx', horsMoteur: true } : { sorte: 'fbx', rel }, atelier: 'perfectmotion' };
}
// Les éléments d'un dossier d'article : l'article lui-même, ou chacun de ses clips s'il a un index.
function elementsDe(dir) {
  const c = CL.clipsDe(dir);
  if (!c) return [describe(dir)];
  let fiche = {}; try { fiche = readJsonSafe(CAT.fichePath(dir)); } catch (e) { /* */ }
  const st = CL.statutsClips(dir);
  return c.map(x => describeClip(dir, x, st, fiche));
}
function sansAccentsTexte(a) { return sansAccents([a.nom, a.id, a.rayon, (a.tags || []).join(' '), (a.contextes || []).join(' '), a.note, a.clip || ''].join(' ')); }

function checkArticle(p) {
  if (typeof p !== 'string' || !p) return 'chemin manquant';
  if (p.split(/[\\/]/).includes('..')) return LT('pointpoint');
  const n = norm(p);
  const r = rootOf(n);
  if (!r) return LT('horsRacines');
  if (lc(n) === lc(r)) return LT('racineElle');
  if (!isArticle(n)) return LT('pasFiche');
  return null;
}

// Les corrections passent toutes par le Workshop, y compris les articles du tronc.
function duTronc(n) {
  try { return readJsonSafe(CAT.fichePath(n)).entree_catalogue === true; } catch (e) { return false; }
}
function appelTronc(geste, entree) {
  const py = process.env.CT_PYTHON || 'C:\\Program Files\\Epic Games\\UE_5.9\\Engine\\Binaries\\ThirdParty\\Python3\\Win64\\python.exe';
  const cli = path.join(__dirname, '..', 'CrazyThreads', 'crazythreads.py');
  let stdout = '';
  try {
    stdout = execFileSync(py, ['-B', '-X', 'utf8', cli, geste, '--json', '--origine', 'tri', '--entree', '-'], {
      input: JSON.stringify(entree || {}), encoding: 'utf8', cwd: ENGINE, timeout: 180000, windowsHide: true, maxBuffer: 32 * 1024 * 1024,
      env: Object.assign({}, process.env, { PYTHONIOENCODING: 'utf-8' }),
    });
  } catch (e) {
    stdout = String(e.stdout || '');
    if (!stdout.trim()) throw e;
  }
  return JSON.parse(String(stdout).trim().split(/\r?\n/).pop());
}

function setStatut(dir, statut) {
  const f = CAT.fichePath(dir);
  const obj = readJsonSafe(f);
  const ancien = obj.statut === undefined ? null : obj.statut;
  obj.statut = statut;
  CAT.ecrireFiche(f, obj); // UTF-8 sans BOM
  idxCache.t = 0;
  return ancien;
}

// Recherche : index léger (nom, id, rayon, tags, contextes, note), gardé 15 s
let idxCache = { racine: null, t: 0, items: [] };
function sansAccents(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }
function indexRoot(r) {
  const now = Date.now();
  if (idxCache.racine === r && now - idxCache.t < 15000) return idxCache.items;
  const items = findArticles(r, []).map(d => {
    let f = {};
    try { f = readJsonSafe(CAT.fichePath(d)); } catch (e) { /* fiche illisible */ }
    const texte = sansAccents([f.nom, f.id, f.rayon, (f.tags || []).join(' '), (f.contextes || []).join(' '), f.note, path.basename(d)].join(' '));
    const lst = a => (Array.isArray(a) ? a : []).map(sansAccents);
    return { chemin: d, texte, tags: lst(f.tags), ctx: lst(f.contextes), nonctx: lst(f.contextes_interdits), brut: { tags: f.tags, contextes: f.contextes, contextes_interdits: f.contextes_interdits } };
  });
  idxCache = { racine: r, t: now, items };
  return items;
}

// ---------- Suggestion : catégorie, tags, contexte et statistiques à partir du nom, des tags et du rayon ----------
// Règles simples et modifiables : [mots (sans accents, au singulier), catégorie, famille (tag), contextes, contextes interdits, clés de stats]
const STATS_DEFAUT = ['pv', 'poids_kg', 'valeur'];
const REGLES = [
  [['lit', 'canape', 'fauteuil', 'matelas', 'banquette'], 'Props/Furniture', 'mobilier', ['interieur'], [], ['confort', 'places']],
  [['chaise', 'table', 'bureau', 'etagere', 'armoire', 'commode', 'tabouret', 'banc', 'comptoir', 'etabli', 'casier', 'rideau', 'luminaire', 'lampe'], 'Props/Furniture', 'mobilier', ['interieur'], [], ['solidite']],
  [['toilette', 'lavabo', 'douche', 'baignoire'], 'Props/Furniture', 'salle de bain', ['salle de bain'], ['exterieur'], ['solidite']],
  [['refrigerateur', 'frigo', 'four', 'cuisiniere', 'lave-vaisselle', 'machine', 'distributeur'], 'Props/Furniture', 'electromenager', ['cuisine'], ['exterieur'], ['consommation']],
  [['fourchette', 'couteau', 'cuillere', 'louche', 'spatule', 'fouet', 'ecumoire', 'rape', 'eplucheur', 'ouvre-boite', 'tire-bouchon', 'baguettes', 'baguette-chinoise'], 'Props/Ustensiles', 'ustensile', ['cuisine', 'restaurant', 'maison'], [], ['materiau', 'tranchant']],
  [['assiette', 'bol', 'tasse', 'verre', 'carafe', 'theiere', 'cafetiere', 'casserole', 'poele', 'chaudron', 'passoire', 'saliere', 'poivriere', 'planche'], 'Props/Vaisselle', 'vaisselle', ['cuisine', 'restaurant', 'maison'], [], ['materiau', 'contenance_ml']],
  [['hamburger', 'cheeseburger', 'pizza', 'poutine', 'sandwich', 'sushi', 'tarte', 'gateau', 'beigne', 'donut', 'sundae', 'cornet', 'burrito', 'taco', 'frites', 'crepe', 'gaufre', 'omelette', 'bagel', 'croissant', 'muffin', 'cupcake', 'biscuit', 'brownie', 'lasagne', 'ramen', 'salade', 'soupe'], 'Props/Plats', 'plat', ['restaurant', 'cuisine'], [], ['soin', 'calories', 'peremption_jours']],
  [['conserve', 'bouteille', 'carton', 'sac', 'pot', 'pain', 'miche', 'fromage', 'saucisson', 'yogourt', 'beurre', 'cereales', 'farine', 'sucre', 'pates', 'riz', 'biere', 'vin', 'lait', 'jus', 'cafe', 'the', 'canette', 'oeufs', 'chocolat', 'chips'], 'Props/Epicerie', 'epicerie', ['epicerie', 'cuisine'], [], ['calories', 'peremption_jours']],
  [['pomme', 'poire', 'banane', 'orange', 'citron', 'lime', 'pamplemousse', 'fraise', 'framboise', 'bleuet', 'raisin', 'cerise', 'peche', 'prune', 'abricot', 'mangue', 'ananas', 'kiwi', 'melon', 'avocat', 'noix', 'grenade', 'figue', 'datte', 'tomate', 'concombre', 'carotte', 'brocoli', 'chou', 'chou-fleur', 'laitue', 'mais', 'patate', 'oignon', 'ail', 'poireau', 'celeri', 'asperge', 'poivron', 'aubergine', 'courgette', 'citrouille', 'courge', 'betterave', 'radis', 'navet', 'champignon', 'piment', 'gingembre', 'haricot', 'pois', 'canneberge', 'tire'], 'Props/Aliments', 'fruit ou legume', ['epicerie', 'cuisine', 'marche'], [], ['soin', 'calories', 'peremption_jours']],
  [['vis', 'clou', 'boulon', 'ecrou', 'rondelle', 'agrafe', 'charniere', 'poignee', 'cadenas', 'serrure', 'chaine', 'crochet', 'equerre', 'marteau', 'maillet', 'tournevis', 'cle', 'pince', 'scie', 'perceuse', 'visseuse', 'ruban', 'niveau', 'ciseau', 'rabot', 'lime', 'serre-joint', 'etau', 'echelle', 'brouette', 'pelle', 'rateau', 'rallonge', 'ampoule', 'interrupteur', 'prise', 'seau', 'pinceau', 'rouleau'], 'Props/Tools', 'outil', ['atelier', 'garage', 'chantier'], [], ['durabilite', 'usage']],
  [['ballon', 'balle', 'raquette', 'volant', 'haltere', 'kettlebell', 'surf', 'bodyboard', 'wakeboard', 'kitesurf', 'skimboard', 'sup', 'yoga', 'rameur', 'sifflet', 'gant', 'casque', 'patin', 'rondelle-hockey', 'trophee', 'medaille', 'baton', 'velo'], 'Props/Sport', 'sport', ['gymnase', 'terrain', 'plage'], [], ['durabilite']],
  [['solaire', 'batterie', 'electrolyseur', 'reacteur', 'generateur', 'eolienne'], 'Props/Energie', 'energie', ['mars', 'exterieur'], [], ['puissance_kw', 'capacite']],
  [['panneau', 'feu', 'borne', 'parcometre', 'cone', 'barriere', 'hydrant', 'incendie'], 'Props/Signalisation', 'signalisation', ['rue', 'exterieur'], [], ['visibilite']],
  [['arbre', 'chene', 'pin', 'palmier', 'arbuste', 'fleur', 'massif', 'plante'], 'Props/Plantes', 'plante', ['parc', 'exterieur'], [], ['croissance']],
  [['voiture', 'camion', 'autobus', 'bus', 'moto', 'bateau', 'voilier', 'catamaran', 'paquebot', 'cotre', 'tracteur', 'rover', 'vehicule', 'cybertruck', 'cybercab', 'semi', 'fourgonnette', 'ambulance', 'starship', 'hors-bord', 'petrolier', 'conteneur'], 'Vehicles', 'vehicule', ['rue', 'route'], [], ['vitesse', 'places', 'autonomie_km']],
  [['habitat', 'serre', 'ecole', 'commissariat', 'caserne', 'centre', 'tour', 'bloc', 'silo', 'usine', 'station', 'quai', 'poste', 'abri', 'kiosque', 'memorial', 'ferme', 'spatioport', 'dome', 'maison', 'chapelle', 'stade', 'hopital', 'garage', 'entrepot'], 'Buildings', 'batiment', ['ville'], [], ['capacite', 'solidite', 'surface_m2']],
];
const RAYON_DEF = { 'Decor-Atelier': 'Props/Decor', 'Fruits-Legumes': 'Props/Aliments', 'Epicerie': 'Props/Epicerie', 'Plats-Menu': 'Props/Plats', 'Vaisselle-Couverts': 'Props/Vaisselle', 'Quincaillerie': 'Props/Tools', 'Sport-Gym': 'Props/Sport', 'Signalisation-Rue': 'Props/Signalisation', 'Vehicules': 'Vehicles', 'Bateaux': 'Vehicles', 'SpaceX': 'Vehicles', 'Maison': 'Props/Furniture', 'Bar-Diner': 'Props/Furniture', 'Superstore': 'Props/Furniture', 'Atelier-Pret': 'Props/Furniture', 'Poste-Police': 'Props/Furniture', 'Hopital': 'Props/Equipement', 'Agriculture': 'Props/Farming', 'Parcs-Nature': 'Props/Plantes', 'Foret': 'Props/Plantes', 'Chapelle-Club': 'Buildings', 'Ville': 'Buildings', 'Stade-Pods': 'Buildings', 'Mars': 'Buildings', 'Rues-Tunnels': 'Places', 'Optimus': 'Characters' };
const RAYON_CTX = { 'Maison': ['maison'], 'Bar-Diner': ['bar', 'restaurant'], 'Superstore': ['magasin'], 'Atelier-Pret': ['atelier', 'prêteur'], 'Hopital': ['hopital'], 'Poste-Police': ['poste de police'], 'Agriculture': ['ferme'], 'Mars': ['mars'], 'Stade-Pods': ['stade'], 'Rues-Tunnels': ['rue', 'tunnel'], 'Foret': ['foret'], 'Bateaux': ['mer', 'port'], 'Chapelle-Club': ['ville'] };
const CLES_PAR_CAT = { 'Props/Furniture': ['confort', 'places', 'solidite'], 'Vehicles': ['vitesse', 'places', 'autonomie_km', 'blindage'], 'Buildings': ['capacite', 'solidite', 'surface_m2'] };
const CTX_MOT = { lit: ['chambre'], matelas: ['chambre'], canape: ['salon'], fauteuil: ['salon'], table: ['salle a manger', 'cuisine'], chaise: ['salle a manger'], toilette: ['salle de bain'], lavabo: ['salle de bain'], douche: ['salle de bain'], refrigerateur: ['cuisine'], etabli: ['atelier'], echelle: ['chantier'], brouette: ['chantier', 'ferme'], surf: ['plage', 'mer'] };
const INTERDIT_MOT = { lit: ['exterieur', 'patio'], matelas: ['exterieur', 'patio'], toilette: ['salon', 'cuisine'], lavabo: ['salon'], refrigerateur: ['exterieur', 'patio'], douche: ['cuisine', 'salon'] };

// Tag de famille au singulier, toujours le même pour une catégorie (pas de « batiment » et « batiments »)
const CAT_FAMILLE = { 'Props/Decor': 'decor', 'Props/Furniture': 'mobilier', 'Props/Ustensiles': 'ustensile', 'Props/Vaisselle': 'vaisselle', 'Props/Plats': 'plat', 'Props/Epicerie': 'epicerie', 'Props/Aliments': 'fruit ou legume', 'Props/Tools': 'outil', 'Props/Sport': 'sport', 'Props/Signalisation': 'signalisation', 'Props/Plantes': 'plante', 'Props/Energie': 'energie', 'Props/Farming': 'agriculture', 'Props/Equipement': 'equipement', 'Vehicles': 'vehicule', 'Buildings': 'batiment', 'Places': 'lieu', 'Characters': 'personnage' };
const SPECIALES = new Set(['Props/Aliments', 'Props/Epicerie', 'Props/Plats', 'Props/Tools', 'Props/Sport']);
function motsDe(texte) {
  const bruts = sansAccents(texte).split(/[^a-z0-9-]+/).filter(Boolean);
  const s = new Set();
  for (const w of bruts) { s.add(w); s.add(w.replace(/[sx]$/, '')); }
  return s;
}
function suggerer(dir) {
  let f = {}; try { f = readJsonSafe(CAT.fichePath(dir)); } catch (e) { /* illisible */ }
  const texte = [f.nom, path.basename(dir), (f.tags || []).join(' ')].join(' ');
  const mots = motsDe(texte);
  const rayon = f.rayon || path.basename(path.dirname(dir));
  let categorie = RAYON_DEF[rayon] || 'Props/Divers';
  let famille = '', contextes = [], cles = [], interdits = [];
  // Rayon spécialisé : la catégorie du rayon ne change pas ; rayon mélangé (Maison, Mars…) : les mots-clés tranchent.
  const FIXES = new Set(['Decor-Atelier', 'Fruits-Legumes', 'Epicerie', 'Plats-Menu', 'Quincaillerie', 'Sport-Gym', 'Signalisation-Rue', 'Parcs-Nature', 'Foret']);
  const LIEUX = new Set(['Mars', 'Ville', 'Chapelle-Club', 'Stade-Pods']);
  for (const r of REGLES) {
    if (!r[0].some(m => mots.has(m))) continue;
    if (r[1] === 'Buildings' && !LIEUX.has(rayon)) continue; // les mots de bâtiment ne comptent que dans les rayons de lieux
    if (SPECIALES.has(r[1]) && RAYON_DEF[rayon] !== r[1]) continue; // aliments, outils, sport : seulement dans leur propre rayon
    if (FIXES.has(rayon) && r[1] !== RAYON_DEF[rayon]) continue;
    if (rayon === 'Vaisselle-Couverts' && r[1] !== 'Props/Ustensiles' && r[1] !== 'Props/Vaisselle') continue;
    categorie = r[1]; famille = r[2]; contextes = r[3].slice(); interdits = r[4].slice(); cles = r[5].slice();
    break;
  }
  if (!famille) famille = CAT_FAMILLE[categorie] || categorie.split('/').pop().toLowerCase();
  for (const m of mots) { if (CTX_MOT[m]) contextes = contextes.concat(CTX_MOT[m]); if (INTERDIT_MOT[m]) interdits = interdits.concat(INTERDIT_MOT[m]); }
  contextes = contextes.concat(RAYON_CTX[rayon] || []);
  const uniq = a => [...new Set(a)];
  const clesCat = CLES_PAR_CAT[categorie] || [];
  return { categorie, famille, tags: uniq([famille]), contextes: uniq(contextes), contextes_interdits: uniq(interdits), cles_stats: uniq(STATS_DEFAUT.concat(clesCat.length ? clesCat : cles)) };
}

// Perks : classeur.db (Workshop/Core/ressources.js), la même source que les autres outils ; INVENTAIRE-PERKS.json n'est qu'un export.
function lirePerks() { try { return require('../../../Workshop/Core/ressources.js').perks(); } catch (e) { return { ok: false, erreur: e.message, fournisseurs: [] }; } }

function ps(script, envExtra, cb) {
  execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
    { env: Object.assign({}, process.env, envExtra), windowsHide: true, timeout: 120000, maxBuffer: 1 << 20 }, cb);
}

const PS_TRASH = "Add-Type -AssemblyName Microsoft.VisualBasic; " +
  "[Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($env:TRI_PATH,'OnlyErrorDialogs','SendToRecycleBin')";

const PS_TRASH_FICHIER = "Add-Type -AssemblyName Microsoft.VisualBasic; " +
  "[Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($env:TRI_PATH,'OnlyErrorDialogs','SendToRecycleBin')";
// Un clip demandé par la page : seulement un fichier listé par l'index de cet article (jamais un chemin libre).
function clipValide(dir, clip) { if (!clip) return null; const c = String(clip).replace(/\\/g, '/'); const l = CL.clipsDe(dir); return l && l.some(x => x.fichier === c) ? c : null; }

// Restauration : cherche dans la Corbeille un élément dont l'emplacement d'origine = chemin
const PS_RESTORE = "$ErrorActionPreference='Stop'; $sh=New-Object -ComObject Shell.Application; $bin=$sh.NameSpace(10); " +
  "$target=$env:TRI_PATH.TrimEnd('\\'); $found=$null; " +
  "foreach($it in $bin.Items()){ $orig=$bin.GetDetailsOf($it,1); $nm=$bin.GetDetailsOf($it,0); " +
  "$full=(Join-Path $orig $nm); if($full -ieq $target -or ($it.Path -and ($orig.TrimEnd('\\') + '\\' + $it.Name) -ieq $target)){ $found=$it; break } } " +
  "if(-not $found){ Write-Output 'INTROUVABLE'; exit 3 } " +
  "if(Test-Path -LiteralPath $target){ Write-Output 'EXISTE'; exit 4 } " +
  "$found.InvokeVerb('undelete'); Start-Sleep -Milliseconds 1500; " +
  "if(Test-Path -LiteralPath $target){ Write-Output 'OK' } else { Write-Output 'ECHEC'; exit 5 }";

function send(res, code, obj) {
  const b = Buffer.from(JSON.stringify(obj), 'utf8');
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': b.length, 'Cache-Control': 'no-store' });
  res.end(b);
}
function body(req, cb) {
  let s = ''; let tooBig = false;
  req.on('data', c => { s += c; if (s.length > 100000) { tooBig = true; req.destroy(); } });
  req.on('end', () => { if (tooBig) return cb(null); try { cb(JSON.parse(s || '{}')); } catch (e) { cb(null); } });
}

function serveStatic(req, res, file, type) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); return res.end(LT('introuvable')); }
    const size = st.size;
    const range = req.headers.range;
    const base = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
    if (range) {
      const m = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (m) {
        let start = m[1] === '' ? size - parseInt(m[2], 10) : parseInt(m[1], 10);
        let end = m[1] === '' || m[2] === '' ? size - 1 : parseInt(m[2], 10);
        if (end >= size) end = size - 1;
        if (isNaN(start) || start < 0 || start > end) {
          res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return res.end();
        }
        res.writeHead(206, Object.assign({ 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 }, base));
        return fs.createReadStream(file, { start, end }).pipe(res);
      }
    }
    res.writeHead(200, Object.assign({ 'Content-Length': size }, base));
    fs.createReadStream(file).pipe(res);
  });
}

// Validation en un clic (Workshop/Core/validation.js) : lien profond #element/<cible>&validation=<id>, barre ✔ ✖ ✎ (ajout seulement).
// Modifier : la note va dans la fiche de l'article (corrections + « à corriger », comme /api/corriger) si la cible est dans un article
// des racines ; sinon (ex. .glb d'un dossier de jeu, sans fiche JSON) elle reste dans la base (taches.db) et la wishlist.
const V = require(path.join(CH.PROGRAMME, 'Core', 'validation.js'));
// Pièces partagées du Workshop : clips (animations d'un index), objets (correctif = tâche liée à l'objet), visionneuse (aperçus).
const CL = require(path.join(CH.PROGRAMME, 'Core', 'clips.js'));
const FIN = require(path.join(CH.PROGRAMME, 'Core', 'finitions.js'));
const OB = require(path.join(CH.PROGRAMME, 'Core', 'objets.js'));
const VIS = require(path.join(CH.PROGRAMME, 'Core', 'visionneuse', 'visionneuse.js'));
const LANGUE = require(path.join(CH.PROGRAMME, 'Core', 'langue', 'serveur.js'));
// Composition des personnages (classeur.db) : niveau (esquisse / ✔ niveau Unreal) et liste à cocher, lus dans la base.
const CO = require(path.join(CH.PROGRAMME, 'Core', 'composition.js'));
function personnageDe(rel) { try { const c = CO.parArticle(rel); return c ? { id: c.personnage.id, nom: c.personnage.nom, niveau: c.niveau, criteres: c.criteres.map(x => ({ cle: x.cle, nom: x.nom, fait: x.fait })), modele: c.modele } : null; } catch (e) { return null; } }
// Depuis le 23 nov. 2026 (Steve) : une demande ne pollue plus l'objet. La note du geste « Modifier » reste dans la base (la tâche) ;
// la fiche n'est plus écrite (ancien code gardé ci-dessous, inactif, pour mémoire).
const VOPT = { outil: 'catalogue', noter() { return { ok: false, raison: 'la demande vit dans la tâche (base), jamais dans la fiche de l’objet' }; }, noterAncien(cible, note) {
  const dir = V.articleDe(cible, d => { const r = rootOf(d); return !!r && lc(norm(d)) !== lc(r); });
  if (!dir) return { ok: false, raison: 'pas de fiche d\'article du Catalogue pour ce fichier : la note reste dans la base (taches.db) et la wishlist' };
  const f = CAT.fichePath(dir); const obj = readJsonSafe(f);
  const ancien = obj.statut === undefined ? null : obj.statut;
  obj.statut = 'a-corriger';
  obj.corrections = Array.isArray(obj.corrections) ? obj.corrections : [];
  obj.corrections.push({ date: new Date().toISOString().slice(0, 10), note: String(note).slice(0, 500) });
  CAT.ecrireFiche(f, obj);
  idxCache.t = 0; undoStack.push({ type: 'corriger', chemin: dir, ancien }); log('A-CORRIGER (validation)', dir, note);
  return { ok: true, ou: f };
} };

const server = http.createServer((req, res) => {
  // Protection contre les requêtes venues d'autres sites (DNS rebinding / CSRF)
  const hostOk = /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host || '');
  if (!hostOk) { res.writeHead(403); return res.end('interdit'); }
  if (req.method === 'POST') {
    const o = req.headers.origin;
    if (o && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(o)) { res.writeHead(403); return res.end('interdit'); }
  }
  const u = new URL(req.url, `http://${HOST}`);
  const p = u.pathname;
  if (LANGUE.route(req, res, u)) return; // langue de l'interface du Workshop (/langue/langue.js, /langue/choix : choix commun à tous les ports)

  if (req.method === 'GET') {
    if (p === '/' || p === '/index.html') return serveStatic(req, res, path.join(DIR, 'index.html'), 'text/html; charset=utf-8');
    if (p === '/model-viewer.min.js') return serveStatic(req, res, path.join(DIR, 'model-viewer.min.js'), 'text/javascript; charset=utf-8');
    if (p.startsWith('/icone/')) { // icônes du Workshop (Outils/Workshop/icones/<Nom>.ico)
      const nom = p.slice(7);
      if (!/^[A-Za-z]+\.ico$/.test(nom)) { res.writeHead(404); return res.end(LT('introuvable')); }
      return serveStatic(req, res, path.join(CH.PROGRAMME, 'icones', nom), 'image/x-icon');
    }
    if (p === '/api/finitions-commandes') return send(res, 200, require(path.join(CH.PROGRAMME, 'Core', 'finitions.js')).COMMANDES.map(c => ({ cle: c.cle, libelle: c.libelle }))); // LA liste (noyau/finitions.js) : le menu du Catalogue la lit ici
    if (p === '/api/ping') { lastPing = Date.now(); seenPing = true; return send(res, 200, { ok: true }); }
    { const rv = V.gerer('GET', p, u.searchParams, null, VOPT); if (rv) return V.repondre(req, res, rv); }
    if (VIS.route(req, res, u)) return; // aperçus de tout type (animation sur le mannequin, son, image…) : visionneuse partagée, lecture seule
    if (p === '/api/racines') {
      return send(res, 200, roots.map(r => ({ nom: path.basename(r), chemin: r, existe: fs.existsSync(r), defaut: defaultRoots.includes(r) })));
    }
    if (p === '/api/arbre') {
      const r = u.searchParams.get('racine');
      const rr = rootOf(r);
      if (!rr || lc(norm(r)) !== lc(rr)) return send(res, 400, { erreur: LT('racineNon') });
      return send(res, 200, buildTree(rr, 0, actifsDe(u.searchParams)));
    }
    if (p === '/api/types') return send(res, 200, lireTypes());
    if (p === '/api/articles') {
      const d = u.searchParams.get('dossier');
      if (!rootOf(d)) return send(res, 400, { erreur: LT('horsRacines') });
      const tous = u.searchParams.get('tous') === '1';
      const st = u.searchParams.get('statut') || '';
      const termes = sansAccents(u.searchParams.get('q') || '').split(/\s+/).filter(Boolean);
      const base = norm(d);
      const fTag = sansAccents(u.searchParams.get('tag') || '').trim();
      const fCtx = sansAccents(u.searchParams.get('contexte') || '').trim();
      let dirs;
      if (termes.length || fTag || fCtx) {
        dirs = indexRoot(rootOf(base)).filter(i => (lc(i.chemin) === lc(base) || isUnder(lc(i.chemin), lc(base))) && termes.every(t => i.texte.includes(t))
          && (!fTag || i.tags.includes(fTag)) && (!fCtx || i.ctx.includes(fCtx))).map(i => i.chemin);
      } else dirs = findArticles(base, []);
      let liste = [];
      for (const d of dirs.slice(0, 5000)) liste.push(...elementsDe(d));
      // Un article à index trouvé par la recherche garde tous ses clips : on refiltre clip par clip (nom du clip compris).
      if (termes.length) { const tous = new Set(dirs.map(lc)); const enPlus = findArticles(base, []).filter(d2 => !tous.has(lc(d2)) && CL.clipsDe(d2));
        for (const d2 of enPlus) liste.push(...elementsDe(d2)); liste = liste.filter(a => termes.every(t => sansAccentsTexte(a).includes(t))); }
      // Correctifs en cours : lus dans la base (tâches liées à l'objet), jamais dans la fiche.
      let cor = {}; try { cor = OB.correctifs(OB.cibleDe(rootOf(base))); } catch (e) { return send(res,503,{erreur:e.message}); }
      for (const a of liste) { const l = cor[a.cible] || []; a.disponible = !l.length; a.correctifs = l.map(x => ({ tache: x.tache, sorte: x.sorte, etat: x.etat, titre: x.titre, pour: x.pour })); }
      const actifs = actifsDe(u.searchParams);
      liste = liste.filter(a => gardeType(a, actifs));
      if (st === 'tous') { /* tout */ }
      else if (st === 'finition') liste = liste.filter(a => a.finitions.some(FIN.demandee));
      else if (st === 'a-corriger') liste = liste.filter(a => a.statut === 'a-corriger' || a.correctifs.length); // ancienne marque de fiche, ou tâche en cours
      else if (st) liste = liste.filter(a => a.statut === st && a.disponible);
      else liste = liste.filter(a => tous || (!['retenu', 'a-corriger', 'elimine'].includes(a.statut) && !a.correctifs.length)); // « à trier » = pas encore traité
      return send(res, 200, liste);
    }
    if (p === '/api/perks') return send(res, 200, lirePerks());
    if (p === '/api/facettes') { // tags et contextes utilisés sous un dossier, avec leur nombre (pour les filtres)
      const d = u.searchParams.get('dossier');
      if (!rootOf(d)) return send(res, 400, { erreur: LT('horsRacines') });
      const base = norm(d);
      const t = new Map(), c = new Map(), ci = new Map();
      const add = (m, arr) => { for (const v of (Array.isArray(arr) ? arr : [])) { const s = String(v).trim(); if (!s) continue; const k = sansAccents(s); const e = m.get(k) || { valeur: s, n: 0 }; e.n++; m.set(k, e); } };
      for (const i of indexRoot(rootOf(base))) {
        if (!(lc(i.chemin) === lc(base) || isUnder(lc(i.chemin), lc(base)))) continue;
        add(t, i.brut.tags); add(c, i.brut.contextes); add(ci, i.brut.contextes_interdits);
      }
      const tri = m => [...m.values()].sort((a, b) => b.n - a.n || a.valeur.localeCompare(b.valeur, 'fr'));
      return send(res, 200, { tags: tri(t), contextes: tri(c), contextes_interdits: tri(ci) });
    }
    if (p === '/api/categories') { // catégories d'une racine : dossiers qui ne sont pas des articles, sur deux niveaux (ex. Props, Props/Furniture)
      const r = u.searchParams.get('racine');
      const rr = rootOf(r);
      if (!rr || lc(norm(r)) !== lc(rr)) return send(res, 400, { erreur: LT('racineNon') });
      const out = [];
      for (const n of subdirs(rr)) {
        if (isArticle(path.join(rr, n))) continue;
        out.push(n);
        for (const m of subdirs(path.join(rr, n))) if (!isArticle(path.join(rr, n, m))) out.push(n + '/' + m);
      }
      return send(res, 200, out);
    }
    if (p === '/api/suggestion') {
      const c = u.searchParams.get('chemin');
      const err = checkArticle(c);
      if (err) return send(res, 400, { erreur: err });
      return send(res, 200, suggerer(norm(c)));
    }
    if (p === '/fichier') {
      const f = u.searchParams.get('chemin');
      if (!f || f.split(/[\\/]/).includes('..')) { res.writeHead(403); return res.end(LT('refuse')); }
      const n = norm(f);
      const ext = path.extname(n).toLowerCase();
      if (!rootOf(n) || !SERVABLE.has(ext)) { res.writeHead(403); return res.end(LT('refuse')); }
      return serveStatic(req, res, n, MIME[ext] || 'application/octet-stream');
    }
    res.writeHead(404); return res.end(LT('introuvable'));
  }

  if (req.method === 'POST') {
    return body(req, (b) => {
      if (b === null) return send(res, 400, { erreur: 'corps invalide' });
      { const rv = V.gerer('POST', p, u.searchParams, b, VOPT); if (rv) return V.repondre(req, res, rv); }

      if (p === '/api/choisir') { // ouvre l'explorateur Windows (fenêtre « choisir un dossier ») et renvoie le dossier choisi
        const titre = String(b.titre || LT('choisirDossier')).slice(0, 120);
        const script = "Add-Type -AssemblyName System.Windows.Forms; " +
          "$f = New-Object System.Windows.Forms.FolderBrowserDialog; $f.Description = $env:TRI_TITRE; $f.ShowNewFolderButton = $true; " +
          "$o = New-Object System.Windows.Forms.Form; $o.TopMost = $true; $o.StartPosition = 'CenterScreen'; $o.Size = New-Object System.Drawing.Size(1,1); $o.ShowInTaskbar = $false; $o.Opacity = 0; $o.Show(); " +
          "$r = $f.ShowDialog($o); $o.Dispose(); if ($r -eq 'OK') { [Console]::Out.Write($f.SelectedPath) }";
        execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Sta', '-ExecutionPolicy', 'Bypass', '-Command', script],
          { env: Object.assign({}, process.env, { TRI_TITRE: titre }), timeout: 600000, maxBuffer: 1 << 20 }, (e, so) => {
            if (e) return send(res, 500, { erreur: 'explorateur impossible : ' + e.message });
            const c = String(so || '').trim();
            log('CHOISIR-DOSSIER', c || '(annulé)');
            send(res, 200, c ? { chemin: c } : { annule: true });
          });
        return;
      }
      if (p === '/api/types') return send(res, 200, ecrireTypes(b));
      if (p === '/api/racine') { // ajouter un chemin libre comme racine
        const n = norm(b.chemin);
        try { if (!fs.statSync(n).isDirectory()) throw 0; } catch (e) { return send(res, 400, { erreur: LT('dossierIntrouvable') }); }
        if (n.length <= 3) return send(res, 400, { erreur: LT('racineDisque') });
        if (!roots.some(r => lc(r) === lc(n))) { roots.push(n); sauverRacines(); }
        return send(res, 200, { ok: true, chemin: n });
      }
      if (['/api/garder','/api/eliminer','/api/renommer','/api/promouvoir'].includes(p) && b.chemin && rootOf(b.chemin)) {
        const dir = norm(b.chemin), cible = OB.cibleDe(b.clip ? path.join(dir,b.clip) : dir);
        if (Object.keys(OB.correctifs(cible)).length) return send(res,409,{erreur:'Correction en cours'});
      }
      if (p === '/api/garder') {
        const err = checkArticle(b.chemin);
        if (err) return send(res, 400, { erreur: err });
        if (b.clip) { // un clip (animation d'un article à index) : statut dans la fiche de l'article, champ clips
          const n = norm(b.chemin), clip = clipValide(n, b.clip);
          if (!clip) return send(res, 400, { erreur: LT('clipIntrouvable') });
          try { const r = CL.poserStatutClip(n, clip, 'retenu', 'steve'); undoStack.push({ type: 'garder-clip', chemin: n, clip, de: r.de }); log('GARDER', path.join(n, clip), 'ancien=' + r.de); return send(res, 200, { ok: true }); }
          catch (e) { return send(res, e.statut || 500, { erreur: LT('ecriture', { e: e.message }) }); }
        }
        try {
          const n = norm(b.chemin);
          let duTronc = false;
          try { duTronc = readJsonSafe(CAT.fichePath(n)).entree_catalogue === true; } catch (e2) { duTronc = false; }
          if (duTronc) {
            const r = appelTronc('valider', { ref: n, version: '' });
            if (!r.ok) return send(res, r.statut || 400, { erreur: r.erreur || 'validation refusée' });
            undoStack.push({ type: 'garder-tronc', chemin: n });
            log('GARDER', n, 'tronc');
            return send(res, 200, { ok: true });
          }
          const ancien = setStatut(n, 'retenu');
          undoStack.push({ type: 'garder', chemin: n, ancien });
          log('GARDER', n, 'ancien=' + ancien);
          return send(res, 200, { ok: true });
        } catch (e) { return send(res, 500, { erreur: LT('ecriture', { e: e.message }) }); }
      }
      if (p === '/api/eliminer') {
        const err = checkArticle(b.chemin);
        if (err) { log('REFUSE', String(b.chemin), err); return send(res, 400, { erreur: err }); }
        const n = norm(b.chemin);
        if (b.clip) { // un clip : SON fichier va à la Corbeille Windows (jamais l'article entier), puis le statut « éliminé » dans la fiche
          const clip = clipValide(n, b.clip); if (!clip) return send(res, 400, { erreur: LT('clipIntrouvable') });
          const f = path.join(n, clip);
          return ps(PS_TRASH_FICHIER, { TRI_PATH: f }, (e, so, se) => {
            if (e || fs.existsSync(f)) { log('ECHEC-ELIMINER', f, String(se || (e && e.message))); return send(res, 500, { erreur: 'envoi à la Corbeille impossible : ' + (se || (e && e.message)) }); }
            let de = 'a-valider'; try { de = CL.poserStatutClip(n, clip, 'elimine', 'steve').de; } catch (e2) { /* le fichier est parti : il ne sera plus listé */ }
            undoStack.push({ type: 'eliminer-clip', chemin: n, clip, de });
            log('ELIMINER (Corbeille)', f);
            send(res, 200, { ok: true });
          });
        }
        if (duTronc(n)) {
          let ancien = 'a-valider';
          try { const s = readJsonSafe(CAT.fichePath(n)).statut; if (s) ancien = s; } catch (e2) { /* */ }
          try {
            const r = appelTronc('noter', { ref: n, statut: 'elimine', note: 'éliminé depuis le tri' });
            if (!r.ok) return send(res, r.statut || 400, { erreur: r.erreur || 'statut refusé' });
            undoStack.push({ type: 'eliminer-tronc', chemin: n, ancien });
            log('ELIMINER', n, 'tronc');
            return send(res, 200, { ok: true, tronc: true });
          } catch (e) { return send(res, 500, { erreur: e.message }); }
        }
        const nom = (() => { try { return readJsonSafe(CAT.fichePath(n)).nom; } catch (e) { return path.basename(n); } })();
        ps(PS_TRASH, { TRI_PATH: n }, (e, so, se) => {
          if (e || fs.existsSync(n)) { log('ECHEC-ELIMINER', n, String(se || (e && e.message))); return send(res, 500, { erreur: 'envoi à la Corbeille impossible : ' + (se || (e && e.message)) }); }
          undoStack.push({ type: 'eliminer', chemin: n, nom });
          log('ELIMINER (Corbeille)', n);
          send(res, 200, { ok: true });
        });
        return;
      }
      if (p === '/api/promouvoir') { // garder = copier dans le catalogue choisi (jamais déplacer ni effacer l'original)
        const err = checkArticle(b.chemin);
        if (err) return send(res, 400, { erreur: err });
        const src = norm(b.chemin);
        try {
          const f = CAT.fichePath(src);
          const obj = readJsonSafe(f);
          const ancien = obj.statut === undefined ? null : obj.statut;
          const date = new Date().toISOString().slice(0, 10);
          let copie = null, vers = '', deplace = false;
          if (b.racine) {
            const rr = rootOf(b.racine);
            if (!rr || lc(norm(b.racine)) !== lc(rr)) return send(res, 400, { erreur: LT('destNon') });
            const segs = String(b.categorie || '').split('/').map(s => s.trim()).filter(Boolean); // « Props/Furniture » : deux niveaux
            if ((!segs.length && !b.sansCategorie) || segs.length > 3 || segs.some(s => s === '..' || s === '.' || /[\\:*?"<>|]/.test(s))) return send(res, 400, { erreur: LT('categorie') });
            const cat = segs.join('/') || '(directement dans le dossier)';
            const base = path.join(rr, ...segs);
            const memeRacine = lc(rootOf(src) || '') === lc(rr); // un seul Catalogue : garder = statut retenu ; ranger ailleurs = déplacer, jamais copier (pas de doublon « -2 »)
            if (!(lc(src).startsWith(lc(base) + path.sep))) { // pas déjà dedans
              fs.mkdirSync(base, { recursive: true });
              let dest = path.join(base, path.basename(src)), n = 2;
              while (fs.existsSync(dest)) dest = path.join(base, path.basename(src) + '-' + (n++));
              if (b.deplacer || memeRacine) { // déplacer : l'original part avec ; jamais de suppression
                try { fs.renameSync(src, dest); }
                catch (e2) { return send(res, 500, { erreur: LT('deplacement', { e: e2.code || e2.message }) }); }
                deplace = true;
              } else fs.cpSync(src, dest, { recursive: true });
              const o2 = readJsonSafe(CAT.fichePath(dest));
              o2.statut = 'retenu';
              o2.promu_depuis = path.basename(path.dirname(src)) + '/' + path.basename(src);
              o2.promu_le = date;
              o2.historique = Array.isArray(o2.historique) ? o2.historique : [];
              o2.historique.push({ date, action: (deplace ? 'déplacé vers ' : 'copié vers ') + path.basename(rr) + '/' + cat });
              CAT.ecrireFiche(CAT.fichePath(dest), o2);
              copie = dest; vers = path.basename(rr) + '/' + (segs.length ? segs.join('/') + '/' : '') + path.basename(dest);
              obj.promu_vers = vers;
            }
          }
          if (!deplace) { // l'original reste : il est marqué gardé
            obj.statut = 'retenu';
            CAT.ecrireFiche(f, obj);
          }
          idxCache.t = 0;
          undoStack.push({ type: 'promouvoir', chemin: src, ancien, copie, deplace });
          log(deplace ? 'DEPLACER' : 'PROMOUVOIR', src, copie ? 'vers=' + copie : 'sans copie');
          return send(res, 200, { ok: true, copie, vers, deplace });
        } catch (e) { return send(res, 500, { erreur: 'promotion impossible : ' + e.message }); }
      }
      if (p === '/api/stats') { // statistiques, contexte (où l'objet va / où ce serait bizarre) et tags d'un article
        const err = checkArticle(b.chemin);
        if (err) return send(res, 400, { erreur: err });
        try {
          const n = norm(b.chemin);
          const f = CAT.fichePath(n);
          const obj = readJsonSafe(f);
          const liste = a => [...new Set((Array.isArray(a) ? a : []).map(t => String(t).trim().slice(0, 40)).filter(Boolean))].slice(0, 40);
          if (b.stats !== undefined) {
            const st = {};
            if (b.stats && typeof b.stats === 'object' && !Array.isArray(b.stats)) {
              for (const k of Object.keys(b.stats).slice(0, 60)) {
                const nom = String(k).trim().slice(0, 40); if (!nom) continue;
                const v = b.stats[k];
                const val = (typeof v === 'number' && isFinite(v)) ? v : String(v).trim().slice(0, 80);
                if (val === '') continue; // une stat sans valeur n'est pas gardée
                st[nom] = val;
              }
            }
            obj.stats = st;
          }
          if (b.contextes !== undefined) obj.contextes = liste(b.contextes);
          if (b.contextes_interdits !== undefined) obj.contextes_interdits = liste(b.contextes_interdits);
          if (b.tags !== undefined) obj.tags = liste(b.tags);
          CAT.ecrireFiche(f, obj);
          idxCache.t = 0;
          log('STATS', n, JSON.stringify(obj.stats || {}));
          return send(res, 200, { ok: true, stats: obj.stats || {}, contextes: obj.contextes || [], contextes_interdits: obj.contextes_interdits || [], tags: obj.tags || [] });
        } catch (e) { return send(res, 500, { erreur: LT('ecriture', { e: e.message }) }); }
      }
      if (p === '/api/renommer') { // change le nom dans la fiche ET le nom du dossier (sans accents)
        const err = checkArticle(b.chemin);
        if (err) return send(res, 400, { erreur: err });
        const nom = String(b.nom || '').trim().slice(0, 80);
        if (!nom) return send(res, 400, { erreur: 'nom vide' });
        try {
          const n = norm(b.chemin);
          const f = CAT.fichePath(n);
          const obj = readJsonSafe(f);
          const ancienNom = obj.nom || path.basename(n);
          obj.nom = nom;
          obj.historique = Array.isArray(obj.historique) ? obj.historique : [];
          obj.historique.push({ date: new Date().toISOString().slice(0, 10), action: 'renommé', ancien: ancienNom });
          CAT.ecrireFiche(f, obj);
          const slug = nom.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || path.basename(n);
          let nouveau = n;
          if (slug !== path.basename(n)) {
            const cible = path.join(path.dirname(n), slug);
            if (!fs.existsSync(cible)) { fs.renameSync(n, cible); nouveau = cible; }
          }
          if (nouveau !== n) suivreRenommage(n, nouveau);
          undoStack.push({ type: 'renommer', chemin: nouveau, ancienChemin: n, ancienNom, nom });
          idxCache.t = 0;
          log('RENOMMER', n, ancienNom + ' -> ' + nom + (nouveau !== n ? ' (dossier : ' + path.basename(nouveau) + ')' : ' (dossier inchangé)'));
          return send(res, 200, { ok: true, chemin: nouveau, nom });
        } catch (e) { return send(res, 500, { erreur: 'renommage impossible : ' + e.message }); }
      }
      if (p === '/api/finition') { // demande de finition (upscale, allègement, style) : enregistrée ; traitée par le CLI noyau/finitions.js (un bot ; Blender)
        const err = checkArticle(b.chemin);
        if (err) return send(res, 400, { erreur: err });
        const action = String(b.action || '').trim().slice(0, 80);
        if (!action) return send(res, 400, { erreur: 'action vide' });
        const precision = String(b.precision || '').trim().slice(0, 500); // même plafond que la note de correction
        const cmd = require(path.join(CH.PROGRAMME, 'Core', 'finitions.js')).commande(action);
        if (cmd && cmd.cle === 'retexturer' && !precision) return send(res, 400, { erreur: 'précision requise : indique la couleur ou la matière' });
        const note = precision ? action + ' — ' + precision : action;
        if (!cmd) return send(res,400,{erreur:'Finition inconnue'});
        try {
          const n = norm(b.chemin), base = FIN.demander(n,action,precision);
          idxCache.t=0;
          undoStack.push({type:base.finition?'finition':'correctif',chemin:n,base});
          log('FINITION',n,note+' -> '+base.phrase);
          return send(res,200,{ok:true,base});
        } catch(e) {return send(res,e.statut||500,{erreur:e.message});}
      }
      if (p === '/api/corriger') { // « je n'aime pas » : rien n'est effacé, l'article va en file « à corriger » avec une note
        const err = checkArticle(b.chemin);
        if (err) return send(res, 400, { erreur: err });
        const note = String(b.note || '').trim().slice(0, 500);
        if (!note) return send(res, 400, { erreur: LT('noteVide') });
        // Depuis le 23 nov. 2026 (Steve) : la demande est une TÂCHE (souhait de Steve via Genie, pour le rôle de l'outil) liée à l'objet
        // (noyau/objets.js) ; la fiche n'est plus écrite. Le Catalogue voit « correctif en cours » en lisant la base. Refus = rien écrit.
        const n = norm(b.chemin), clip = clipValide(n, b.clip);
        if (b.clip && !clip) return send(res, 400, { erreur: LT('clipIntrouvable') });
        let base;
        try {
          const o0 = readJsonSafe(CAT.fichePath(n));
          base = OB.correctif({ outil: 'catalogue', cible: clip ? path.join(n, clip) : n, nom: (o0.nom || path.basename(n)) + (clip ? ' / ' + CL.joli(path.basename(clip)) : ''), note, projet: 'grok-engine', livrable: FIN.fabrication(o0) ? 'fabrication' : undefined });
        } catch (e) { return send(res, e.statut || 503, { erreur: e.message }); }
        undoStack.push({ type: 'correctif', chemin: n, clip, base });
        log('CORRECTIF', clip ? path.join(n, clip) : n, note + ' -> ' + base.phrase);
        return send(res, 200, { ok: true, base: { resultat: base.resultat, id: base.id, tache: base.tache, phrase: base.phrase, pour: base.pour } });
      }
      if (p === '/api/etiqueter') {
        const err = checkArticle(b.chemin);
        if (err) return send(res, 400, { erreur: err });
        if (!Array.isArray(b.tags)) return send(res, 400, { erreur: 'tags invalides' });
        const tags = [...new Set(b.tags.map(t => String(t).trim().slice(0, 40)).filter(Boolean))].slice(0, 30);
        try {
          const n = norm(b.chemin);
          const f = CAT.fichePath(n);
          const obj = readJsonSafe(f);
          obj.tags = tags;
          CAT.ecrireFiche(f, obj);
          idxCache.t = 0;
          log('ETIQUETER', n, tags.join(','));
          return send(res, 200, { ok: true, tags });
        } catch (e) { return send(res, 500, { erreur: LT('ecriture', { e: e.message }) }); }
      }
      if (p === '/api/annuler') {
        if (b.tache && undoStack.at(-1)?.base?.id !== b.tache)
          return send(res,409,{erreur:'La dernière action a changé. Actualiser le catalogue.'});
        const a = undoStack.pop();
        if (!a) return send(res, 200, { ok: false, message: LT('rienAnnuler') });
        if (a.type === 'correctif') { // la tâche neuve est jetée ; une tâche existante reçoit une note ; le lien vers l'objet est retiré
          try { OB.annulerCorrectif({ tache: a.base.tache, resultat: a.base.resultat, cible: a.base.cible, outil: 'catalogue' }); }
          catch (e) { undoStack.push(a); return send(res, 500, { erreur: e.message }); }
          log('ANNULER-CORRECTIF', a.base.cible, a.base.tache);
          return send(res, 200, { ok: true, type: 'correctif', chemin: a.chemin, clip: a.clip, tache: a.base.tache, message: LT('correctifAnnule', { x: a.base.tache }) });
        }
        if (a.type === 'garder-clip') {
          try { CL.poserStatutClip(a.chemin, a.clip, a.de, 'steve'); } catch (e) { undoStack.push(a); return send(res, 500, { erreur: e.message }); }
          log('ANNULER-GARDER', path.join(a.chemin, a.clip), 'statut=' + a.de);
          return send(res, 200, { ok: true, type: 'garder', chemin: a.chemin, clip: a.clip, message: LT('statutRemis', { x: a.de }) });
        }
        if (a.type === 'eliminer-clip') { // le fichier revient de la Corbeille, puis son statut d'avant
          const f = path.join(a.chemin, a.clip);
          ps(PS_RESTORE, { TRI_PATH: f }, (e, so) => {
            const out = String(so || '').trim();
            if (out !== 'OK') { log('ANNULER-ELIMINER (manuel)', f, out); return send(res, 200, { ok: false, type: 'eliminer', chemin: a.chemin, clip: a.clip, message: LT('restaurationFichier', { e: out || LT('erreur'), x: path.basename(f) }) }); }
            try { CL.poserStatutClip(a.chemin, a.clip, a.de, 'steve'); } catch (e2) { /* le fichier est revenu : le statut suivra au prochain geste */ }
            log('ANNULER-ELIMINER (restauré)', f);
            send(res, 200, { ok: true, type: 'eliminer', chemin: a.chemin, clip: a.clip, message: LT('animRestauree') });
          });
          return;
        }
        if (a.type === 'renommer') { // remet l'ancien nom dans la fiche et, si le dossier avait changé de nom, l'ancien nom du dossier
          try {
            if (a.chemin !== a.ancienChemin) {
              if (!fs.existsSync(a.chemin)) throw new Error(LT('renommeIntrouvable', { x: a.chemin }));
              if (fs.existsSync(a.ancienChemin)) throw new Error(LT('ancienPris', { x: a.ancienChemin }));
              fs.renameSync(a.chemin, a.ancienChemin);
              suivreRenommage(a.chemin, a.ancienChemin);
            }
            const f = CAT.fichePath(a.ancienChemin); const o = readJsonSafe(f);
            o.nom = a.ancienNom;
            const h = Array.isArray(o.historique) ? o.historique : [];
            if (h.length && h[h.length - 1].action === 'renommé' && h[h.length - 1].ancien === a.ancienNom) h.pop();
            CAT.ecrireFiche(f, o);
            idxCache.t = 0;
            log('ANNULER-RENOMMER', a.ancienChemin, a.nom + ' -> ' + a.ancienNom);
            return send(res, 200, { ok: true, type: 'renommer', chemin: a.ancienChemin, nom: a.ancienNom, depuis: a.chemin, message: LT('renommageAnnule', { x: a.ancienNom }) });
          } catch (e) { undoStack.push(a); return send(res, 500, { erreur: e.message }); }
        }
        if (a.type === 'finition') {
          try {
            FIN.annuler(a.chemin,a.base.finition);
            idxCache.t = 0;
            log('ANNULER-FINITION', a.chemin);
            return send(res, 200, { ok: true, type: 'finition', tache:a.base.id, chemin: a.chemin, message: LT('finitionAnnulee') });
          } catch (e) { undoStack.push(a); return send(res, 500, { erreur: e.message }); }
        }
        if (a.type === 'promouvoir' && a.deplace) { // annuler un déplacement : on remet le dossier à sa place
          try {
            if (!fs.existsSync(a.copie)) throw new Error(LT('deplaceIntrouvable', { x: a.copie }));
            if (fs.existsSync(a.chemin)) throw new Error(LT('placeOccupee', { x: a.chemin }));
            fs.renameSync(a.copie, a.chemin);
            const f = CAT.fichePath(a.chemin); const o = readJsonSafe(f);
            if (a.ancien === null) delete o.statut; else o.statut = a.ancien;
            delete o.promu_depuis; delete o.promu_le; delete o.promu_vers;
            if (Array.isArray(o.historique)) o.historique.pop();
            CAT.ecrireFiche(f, o);
            idxCache.t = 0;
            log('ANNULER-DEPLACER', a.chemin);
            return send(res, 200, { ok: true, type: 'promouvoir', chemin: a.chemin, statut: a.ancien, message: LT('deplacementAnnule') });
          } catch (e) { undoStack.push(a); return send(res, 500, { erreur: e.message }); }
        }
        if (a.type === 'promouvoir') {
          const rest = () => {
            try {
              const f = CAT.fichePath(a.chemin); const o = readJsonSafe(f);
              if (a.ancien === null) delete o.statut; else o.statut = a.ancien;
              delete o.promu_vers;
              CAT.ecrireFiche(f, o);
              idxCache.t = 0;
              log('ANNULER-PROMOUVOIR', a.chemin, 'statut=' + a.ancien);
              send(res, 200, { ok: true, type: 'promouvoir', chemin: a.chemin, statut: a.ancien, message: a.copie ? LT('gardeAnnuleCopie') : LT('gardeAnnule') });
            } catch (e) { undoStack.push(a); send(res, 500, { erreur: e.message }); }
          };
          if (a.copie && fs.existsSync(a.copie)) {
            ps(PS_TRASH, { TRI_PATH: a.copie }, (e) => {
              if (e || fs.existsSync(a.copie)) { undoStack.push(a); return send(res, 500, { erreur: LT('copieRetrait', { e: e && e.message }) }); }
              rest();
            });
          } else rest();
          return;
        }
        if (a.type === 'corriger') {
          try {
            const f = CAT.fichePath(a.chemin); const o = readJsonSafe(f);
            if (a.ancien === null) delete o.statut; else o.statut = a.ancien;
            if (Array.isArray(o.corrections)) o.corrections.pop();
            CAT.ecrireFiche(f, o);
            idxCache.t = 0;
            log('ANNULER-CORRIGER', a.chemin, 'statut=' + a.ancien);
            return send(res, 200, { ok: true, type: 'corriger', chemin: a.chemin, statut: a.ancien, message: LT('correctionAnnulee') });
          } catch (e) { undoStack.push(a); return send(res, 500, { erreur: e.message }); }
        }
        if (a.type === 'eliminer-tronc') {
          try {
            const r = appelTronc('noter', { ref: a.chemin, statut: a.ancien, note: 'annulé depuis le tri' });
            if (!r.ok) throw new Error(r.erreur || 'annulation refusée');
            log(a.type === 'eliminer-tronc' ? 'ANNULER-ELIMINER' : 'ANNULER-CORRIGER', a.chemin, 'tronc');
            const type = a.type === 'eliminer-tronc' ? 'eliminer' : 'corriger';
            return send(res, 200, { ok: true, type, chemin: a.chemin, statut: a.ancien, message: LT('statutRemis', { x: a.ancien }) });
          } catch (e) { undoStack.push(a); return send(res, 500, { erreur: e.message }); }
        }
        if (a.type === 'garder-tronc') {
          try {
            const r = appelTronc('retirer', { ref: a.chemin });
            if (!r.ok) throw new Error(r.erreur || 'retrait refusé');
            log('ANNULER-GARDER', a.chemin, 'tronc');
            return send(res, 200, { ok: true, type: 'garder', chemin: a.chemin, message: LT('statutRemis', { x: 'a-valider' }) });
          } catch (e) { undoStack.push(a); return send(res, 500, { erreur: e.message }); }
        }
        if (a.type === 'garder') {
          try {
            if (a.ancien === null) {
              const f = CAT.fichePath(a.chemin); const o = readJsonSafe(f); delete o.statut; CAT.ecrireFiche(f, o);
            } else setStatut(a.chemin, a.ancien);
            log('ANNULER-GARDER', a.chemin, 'statut=' + a.ancien);
            return send(res, 200, { ok: true, type: 'garder', chemin: a.chemin, message: LT('statutRemis', { x: a.ancien }) });
          } catch (e) { undoStack.push(a); return send(res, 500, { erreur: e.message }); }
        }
        // éliminer : restauration automatique depuis la Corbeille
        ps(PS_RESTORE, { TRI_PATH: a.chemin }, (e, so) => {
          const out = String(so || '').trim();
          if (out === 'OK') { log('ANNULER-ELIMINER (restauré)', a.chemin); return send(res, 200, { ok: true, type: 'eliminer', chemin: a.chemin, message: 'Article restauré depuis la Corbeille.' }); }
          log('ANNULER-ELIMINER (manuel)', a.chemin, out);
          send(res, 200, { ok: false, type: 'eliminer', chemin: a.chemin,
            message: LT('restaurationArticle', { e: out || LT('erreur'), x: a.nom, d: path.basename(a.chemin) }) });
        });
        return;
      }
      if (p === '/api/quitter') {
        send(res, 200, { ok: true });
        setTimeout(() => process.exit(0), 200);
        return;
      }
      res.writeHead(404); res.end(LT('introuvable'));
    });
  }
  res.writeHead(405); res.end();
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') { console.log('Le serveur tourne déjà sur le port ' + PORT + '.'); process.exit(0); }
  console.error(e); process.exit(1);
});
server.listen(PORT, HOST, () => {
  console.log(`TriCatalogue sur http://${HOST}:${PORT}  (racines : ${roots.join(' | ')})`);
});

if (!process.env.TRI_NOIDLE && !process.env.WORKSHOP_NOIDLE) {
  setInterval(() => {
    const now = Date.now();
    const idle = seenPing ? now - lastPing > IDLE_MS : now - started > GRACE_MS;
    if (idle) { console.log('Plus aucune page ouverte : arrêt.'); process.exit(0); }
  }, 3000);
}
