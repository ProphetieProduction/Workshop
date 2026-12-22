// SoulForge, module du Workshop (servi sous /m/soulforge/ par accueil/serveur.js ; aucun port à lui).
// Lot 4 (BRIEF-LOT4-GABARIT.md, 12 déc. 2026) : « SoulForge est le gabarit ». Toute la logique d'un personnage vit dans UNE
// bibliothèque Python, soulforge_lib.py, appelée par sa ligne de commande soulforge.py. Ce module n'est qu'un tuyau : chaque
// route lance « python -B -X utf8 soulforge.py <geste> --json --origine page --entree - » avec le Python d'Unreal 5.9, lui
// passe la requête (paramètres GET ou corps JSON du POST) sur l'entrée standard, et renvoie la sortie JSON telle quelle avec
// son code HTTP. Les routes viennent de la table des gestes de la bibliothèque (soulforge.py gestes) : rien n'est recopié ici.
// Le bot appelle les mêmes gestes par la même ligne de commande (voir LISEZMOI.md).
//
// Ce module ne lit ni n'écrit aucun fichier d'un personnage. Il garde seulement, pour aller vite, les réponses des lectures
// (GET avec un prénom) tant que le dossier du personnage ne bouge pas ; tout geste qui écrit (POST) vide ce cache.
//
// Réglages (variables d'environnement, passées telles quelles à la bibliothèque) :
//   SOULFORGE_PERSONNAGES  dossier des personnages (défaut : Catalog/Characters/Cast du dépôt ; Orlando et Vivian : Catalog/Characters/BaseModels/Male et Female)
//   SOULFORGE_PYTHON       Python qui lance soulforge.py (défaut : celui d'Unreal 5.9 ; « python » seul est le faux Python du Store)
//   VISIONNEUSE_RACINE     racine servie par /api/visionneuse/fichier (les chemins d'images rendus lui sont relatifs)
//   SOULFORGE_TRACE, SOULFORGE_SANS_UNREAL, SOULFORGE_UNREAL_OUVERT, SOULFORGE_ESSAI_UNREAL : prises d'essai (voir soulforge_lib.py)
'use strict';
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const ENGINE = path.resolve(__dirname, '..', '..', '..');
const CLI = path.join(__dirname, 'soulforge.py');
const PYTHON = () => process.env.SOULFORGE_PYTHON || 'C:\\Program Files\\Epic Games\\UE_5.9\\Engine\\Binaries\\ThirdParty\\Python3\\Win64\\python.exe';
const dossierPersonnages = () => path.resolve(process.env.SOULFORGE_PERSONNAGES || path.join(ENGINE, 'Catalog', 'Characters', 'Cast'));
// Le dossier d'un personnage : comme soulforge_lib.chemin_perso (les modèles de base Orlando et Vivian vivent dans Catalog/Characters/BaseModels).
const BASES = { orlando: ['BaseModels', 'Male'], vivian: ['BaseModels', 'Female'] };
const dossierDe = prenom => (!process.env.SOULFORGE_PERSONNAGES && BASES[String(prenom).toLowerCase()]) ? path.join(ENGINE, 'Catalog', 'Characters', ...BASES[String(prenom).toLowerCase()]) : path.join(dossierPersonnages(), prenom);

// Lance soulforge.py ; rend { statut, texte, o } : texte = la sortie JSON telle quelle, o = son objet.
function lancer(args, entree, wannabe) {
  return new Promise(ok => {
    const p = execFile(PYTHON(), ['-B', '-X', 'utf8', CLI, ...args, '--json', '--origine', 'page', '--entree', '-'],
      { cwd: ENGINE, encoding: 'utf8', windowsHide: true, timeout: 300000, maxBuffer: 32e6, env: Object.assign({}, process.env, { PYTHONIOENCODING: 'utf-8' }, wannabe ? { SOULFORGE_PERSONNAGES: path.join(ENGINE, 'Catalog', 'Characters', 'Wannabe'), SOULFORGE_CIBLE: wannabe } : {}) },
      (e, stdout, stderr) => {
        const texte = String(stdout || '').trim().split(/\r?\n/).pop() || '';
        try { const o = JSON.parse(texte); return ok({ statut: o.ok ? 200 : (o.statut || 500), texte, o }); }
        catch (x) {
          const o = { ok: false, erreur: 'soulforge.py illisible : ' + String(stderr || (e && e.message) || x.message).slice(0, 300), code: null, vars: null, statut: 500 };
          ok({ statut: 500, texte: JSON.stringify(o), o });
        }
      });
    p.stdin.on('error', () => { /* processus déjà fini */ });
    p.stdin.end(JSON.stringify(entree || {}));
  });
}

// La table des gestes, lue une fois dans la bibliothèque.
let TABLE = null;
function table() {
  if (!TABLE) TABLE = lancer(['gestes'], {}).then(r => { if (!r.o.ok) throw new Error(r.o.erreur); return r.o.gestes; });
  TABLE.catch(() => { TABLE = null; });
  return TABLE;
}

// ---- Cache des lectures : clé = geste + entrée, valable tant que le dossier du personnage ne bouge pas ----
function signature(dir) {
  const l = [];
  const fouiller = (d, prof) => {
    let ents = []; try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
    for (const e of ents) {
      const p = path.join(d, e.name);
      try { const s = fs.statSync(p); l.push(p + ':' + s.mtimeMs + ':' + s.size); } catch (x) { /* disparu */ }
      if (e.isDirectory() && prof < 6) fouiller(p, prof + 1);
    }
  };
  fouiller(dir, 0);
  return l.join('|');
}
const CACHE = new Map();
const SANS_CACHE = new Set(['suivi_corps']);   // Unreal ouvert ou non : toujours relu
async function appeler(g, entree) {
  if (g.ecrit || g.route.startsWith('POST')) {
    CACHE.clear();
    try { return await lancer(g.commande.split(' '), entree); } finally { CACHE.clear(); }
  }
  const prenom = entree && typeof entree.prenom === 'string' ? entree.prenom : '';
  if (!prenom || /[\\/]/.test(prenom) || SANS_CACHE.has(g.fonction)) return lancer(g.commande.split(' '), entree);
  const cle = g.fonction + ' ' + JSON.stringify(entree), sig = signature(dossierDe(prenom)), c = CACHE.get(cle);
  if (c && c.sig === sig) return c.promesse;
  const promesse = lancer(g.commande.split(' '), entree);
  CACHE.set(cle, { sig, promesse });
  promesse.then(r => { if (!r.o.ok && CACHE.get(cle) && CACHE.get(cle).promesse === promesse) CACHE.delete(cle); });
  return promesse;
}

// Un geste par le nom de sa fonction (pour les tests et les autres modules) : l'objet de la réponse, ou une erreur
// { statut, code, vars } comme l'API.
async function geste(fonction, entree) {
  const g = (await table()).find(x => x.fonction === fonction);
  if (!g) throw Object.assign(new Error('geste inconnu : ' + fonction), { statut: 400, code: 'gesteInconnu', vars: null });
  const r = await appeler(g, entree || {});
  if (!r.o.ok) throw Object.assign(new Error(r.o.erreur), { statut: r.statut, code: r.o.code || null, vars: r.o.vars || null });
  return r.o;
}

function corps(req) { return new Promise((ok, ko) => { let t = ''; req.setEncoding('utf8'); req.on('data', x => { t += x; if (t.length > 1e6) req.destroy(); }); req.on('end', () => { try { ok(t ? JSON.parse(t) : {}); } catch (e) { ko(Object.assign(new Error('JSON invalide'), { statut: 400 })); } }); req.on('error', ko); }); }
function envoyer(res, code, texte) { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(texte); }

async function api(req, res, sous, u) {
  try {
    const g = (await table()).find(x => x.route === req.method + ' ' + sous);
    if (!g) return false;
    const entree = req.method === 'POST' ? await corps(req) : Object.fromEntries(u ? u.searchParams : []);
    const cible = u?.searchParams.get('wannabe');
    if (cible) {
      const base = path.join(ENGINE, 'Catalog', 'Characters', 'Wannabe');
      if (!fs.readdirSync(base, {withFileTypes:true}).some(e => e.isDirectory() && e.name === cible && !e.name.startsWith('.')) ||
          (entree.prenom !== undefined && entree.prenom !== cible) || g.fonction === 'creer_personnage')
        throw Object.assign(new Error('Invalid Wannabe'), { statut: 400 });
    }
    const r = cible ? await lancer(g.commande.split(' '), entree, cible) : await appeler(g, entree);
    envoyer(res, r.statut, r.texte);
    return true;
  } catch (e) {
    envoyer(res, e.statut || 500, JSON.stringify({ ok: false, erreur: e.message, code: e.code || null, vars: e.vars || null, statut: e.statut || 500 }));
    return true;
  }
}

module.exports = { id: 'soulforge', nom: 'SoulForge', page: path.join(__dirname, 'page.html'), api, geste, table, PYTHON, CLI };
