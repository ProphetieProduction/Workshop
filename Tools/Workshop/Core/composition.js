// Composition d'un personnage (Proprietaire, 25 nov. 2026) : un personnage est fait d'un MODÈLE (corps de base riggé UE5 du Catalogue :
// homme ou femme, race, chauve, en position A) rendu unique : cheveux, voix et vêtements par défaut, animations, réglages (yeux, peau…).
// Identité et bible : table personnages (noyau/personnages.js). Composition : table composition de classeur.db (ce module seul l'écrit).
// Le Catalogue garde l'article (Catalog/Characters/<groupe>/<Nom>/) ; sa fiche.json reçoit un bloc « personnage » : EXPORT de la base.
//
//   composition(cle)                 -> { personnage, modele, article, cheveux, voix, vetements[], animations, reglages{}, criteres[], niveau }
//   composer(cle, champs, qui)       -> champs : modele, cheveux, voix, vetements (liste ou « aucun »), animations, reglages (fusionnés), article
//   creer({ nom, modele, depuis, presentation, groupe }, qui)  -> Nouveau (depuis vide) ou Créer à partir de (depuis = un personnage : on copie)
//   lister()                         -> toutes les compositions avec leur niveau
//   parArticle(rel)                  -> la composition liée à un article du Catalogue (ou null)
//   relierArticles(qui)              -> lie chaque personnage du Classeur à son dossier du Catalogue s'il existe (Catalog/Characters/*/<Nom>)
// Niveau (etats.js NIVEAU_PERSONNAGE) : esquisse, puis « niveau Unreal » (✔ bleu) quand tous les CRITERES sont décidés.
// « aucun » est un choix (ex. chauve, sans vêtements) ; vide = pas encore décidé.
'use strict';
const fs = require('fs');
const path = require('path');
const C = require('./classeur.js');
const P = require('./personnages.js');
const ET = require('./etats.js');

const ENGINE = require('./chemins.js').ENGINE;
const AUCUN = 'aucun';
const maintenant = () => new Date().toISOString();
const erreur = (m, code, statut) => Object.assign(new Error(m), { code_sortie: code, statut });
const usage = m => erreur(m, 2, 400), introuvable = m => erreur(m, 4, 404);
const rel = p => String(p || '').replace(/\\/g, '/').replace(/^\/+/, '');
const absDe = r => path.join(ENGINE, ...rel(r).split('/'));
const VIS = () => require(require('./installation').resolve('Launcher/3D/assets'));
function quiDe(v) { const s = String(v || '').trim().toLowerCase(); if (!s) throw usage('--qui requis'); return s.slice(0, 40); }

// Ce qu'un personnage doit avoir pour le ✔ bleu (niveau Unreal). Une seule liste, lue par le Catalogue, SoulForge et la CLI.
const CRITERES = [
  { cle: 'modele', nom: 'Corps (modèle riggé UE5)', fait: c => !!c.modele && modeleValide(c.modele) },
  { cle: 'animations', nom: 'Animations', fait: c => !!c.animations && (c.animations === AUCUN || fs.existsSync(absDe(c.animations))) },
  { cle: 'cheveux', nom: 'Cheveux', fait: c => !!c.cheveux },
  { cle: 'voix', nom: 'Voix par défaut', fait: c => !!c.voix },
  { cle: 'vetements', nom: 'Vêtements par défaut', fait: c => c.vetements === AUCUN || (Array.isArray(c.vetements) && c.vetements.length > 0) },
];
function modeleValide(m) { try { const r = VIS().rigRetenu(absDe(m)); return !!(r && r.ue5); } catch (e) { return false; } }

// Une cible doit exister sous Grok_Engine (un article ou un fichier du Catalogue), ou être « aucun » quand c'est permis.
function cible(v, quoi, aucunPermis) {
  const s = rel(v).trim();
  if (!s) return null;
  if (s.toLowerCase() === AUCUN) { if (!aucunPermis) throw usage(quoi + ' : « aucun » n’est pas permis'); return AUCUN; }
  if (s.split('/').includes('..') || path.isAbsolute(s)) throw usage(quoi + ' : un chemin sous Grok_Engine (ex. Catalog/…)');
  if (!fs.existsSync(absDe(s))) throw introuvable(quoi + ' introuvable : ' + s);
  return s;
}
const CHAMPS = {
  modele: v => { const m = cible(v, 'modèle', false); if (m && !modeleValide(m)) throw usage('modèle sans corps riggé UE5 : ' + m); return m; },
  cheveux: v => cible(v, 'cheveux', true),
  voix: v => cible(v, 'voix', false),
  vetements: v => { if (rel(v).toLowerCase() === AUCUN) return AUCUN; const l = (Array.isArray(v) ? v : String(v || '').split(',')).map(x => cible(x, 'vêtement', false)).filter(Boolean); return l.length ? l : null; },
  animations: v => cible(v, 'animations', true),
  article: v => cible(v, 'article', false),
};
const enTexte = v => v === null || v === undefined ? null : Array.isArray(v) ? JSON.stringify(v) : String(v);
function lireLigne(r) {
  if (!r) return null;
  let vet = r.vetements; if (vet && vet !== AUCUN) { try { vet = JSON.parse(vet); } catch (e) { vet = [vet]; } }
  let reg = {}; try { reg = JSON.parse(r.reglages || '{}'); } catch (e) { reg = {}; }
  return { modele: r.modele, article: r.article, cheveux: r.cheveux, voix: r.voix, vetements: vet, animations: r.animations, reglages: reg, derive_de: r.derive_de, qui: r.qui, cree_le: r.cree_le, maj: r.maj };
}
function avecNiveau(p, c) {
  c = c || lireLigne({ reglages: '{}' });
  const criteres = CRITERES.map(k => ({ cle: k.cle, nom: k.nom, fait: !!k.fait(c), valeur: c[k.cle] === undefined ? null : c[k.cle] }));
  return Object.assign({ personnage: { id: p.id, numero: p.numero, nom: p.nom } }, c, { criteres, niveau: ET.NIVEAU_PERSONNAGE.depuis(criteres, false) });
}
function trouverP(db, cle) {
  try { const v = P.voir(cle); return { id: v.id, numero: v.numero, nom: v.nom }; }
  catch (e) { throw e; }
}

function composition(cle) {
  const db = C.ouvrir(), p = trouverP(db, cle);
  return avecNiveau(p, lireLigne(db.prepare('SELECT * FROM composition WHERE personnage_id = ?').get(p.id)));
}
function lister() {
  const db = C.ouvrir();
  return P.lister().map(p => avecNiveau(p, lireLigne(db.prepare('SELECT * FROM composition WHERE personnage_id = ?').get(p.id))));
}
function parArticle(r) {
  const a = rel(r); if (!a) return null;
  const db = C.ouvrir(), l = db.prepare('SELECT personnage_id FROM composition WHERE article = ?').get(a);
  return l ? composition(l.personnage_id) : null;
}

// Moving a catalogue folder breaks only references to that folder and its children.
// Read the existing bindings directly, without opening rigs or exporting character sheets.
function usages(folder) {
  const prefix = rel(folder).replace(/\/+$/, '');
  const file = C.fichierBase();
  if (!prefix.startsWith('Catalog/') || !fs.existsSync(file)) return [];
  const db = new (require('node:sqlite').DatabaseSync)(file, {readOnly:true});
  try {
    const out = [];
    for (const row of db.prepare('SELECT personnage_id, modele, article, animations, cheveux, voix, vetements FROM composition').iterate()) {
      const slots = lireLigne(row);
      for (const check of Object.keys(CHAMPS)) {
        if ([].concat(slots[check] || []).some(v => v === prefix || v.startsWith(prefix + '/')))
          out.push({id:row.personnage_id, check});
      }
    }
    return out;
  } finally { db.close(); }
}

function composer(cle, champs, qui, opt) {
  qui = quiDe(qui); champs = champs || {}; opt = opt || {};
  const db = C.ouvrir(), p = trouverP(db, cle), q = maintenant();
  const nv = {};
  for (const k of Object.keys(champs)) {
    if (k === 'reglages') continue;
    if (!CHAMPS[k]) throw usage('champ inconnu : ' + k + ' (' + Object.keys(CHAMPS).concat('reglages').join(', ') + ')');
    nv[k] = CHAMPS[k](champs[k]);
  }
  db.exec('BEGIN IMMEDIATE');
  try {
    let r = db.prepare('SELECT * FROM composition WHERE personnage_id = ?').get(p.id);
    if (!r) { db.prepare('INSERT INTO composition (personnage_id, reglages, derive_de, qui, cree_le, maj) VALUES (?,?,?,?,?,?)').run(p.id, '{}', opt.deriveDe || null, qui, q, q); r = db.prepare('SELECT * FROM composition WHERE personnage_id = ?').get(p.id); }
    const histo = (champ, av, ap) => db.prepare('INSERT INTO historique_composition (personnage_id, quand, qui, champ, avant, apres) VALUES (?,?,?,?,?,?)').run(p.id, q, qui, champ, av, ap);
    for (const [k, v] of Object.entries(nv)) {
      const t = enTexte(v); if (t === r[k]) continue;
      db.prepare('UPDATE composition SET ' + k + ' = ?, qui = ?, maj = ? WHERE personnage_id = ?').run(t, qui, q, p.id); histo(k, r[k], t);
    }
    if (champs.reglages && typeof champs.reglages === 'object') {
      let reg = {}; try { reg = JSON.parse(r.reglages || '{}'); } catch (e) { reg = {}; }
      const fus = Object.assign({}, reg, champs.reglages); for (const k of Object.keys(fus)) if (fus[k] === null) delete fus[k];
      const t = JSON.stringify(fus); if (t !== r.reglages) { db.prepare('UPDATE composition SET reglages = ?, qui = ?, maj = ? WHERE personnage_id = ?').run(t, qui, q, p.id); histo('reglages', r.reglages, t); }
    }
    db.exec('COMMIT');
  } catch (e) { try { db.exec('ROLLBACK'); } catch (x) { /* */ } throw e; }
  const c = composition(p.id);
  exporterFiche(c);
  return c;
}

// Les animations d'un modèle : son dossier propre dans Catalog/Characters/Animations/Library/<source>/<Modèle> s'il existe.
function animationsDuModele(m) {
  const art = rel(m).split('/').filter(Boolean).pop(), base = path.join(require('../../../Launcher/Storage/studio').emplacement('Catalog', ENGINE), 'Characters', 'Animations', 'Library');
  let sources = []; try { sources = fs.readdirSync(base, { withFileTypes: true }).filter(d => d.isDirectory()); } catch (e) { return null; }
  for (const s of sources) if (art && fs.existsSync(path.join(base, s.name, art))) return 'Catalog/Characters/Animations/Library/' + s.name + '/' + art;
  return null;
}
// Les groupes (Humains, Races…) et leur dossier sous Catalog/Characters (migration du 13 déc. 2026 : Personnages/Humains -> Characters/Crowd/Humans).
const GROUPES = { Humains: 'Crowd/Humans', Races: 'Crowd/Races', Robots: 'Crowd/Robots', Animaux: 'Animaux' };
const dossierGroupe = g => GROUPES[g] || String(g);
// Le groupe d'un modèle : là où le nouveau personnage est rangé au Catalogue (un dossier sous Catalog/Characters, ex. Crowd/Humans).
const groupeDe = m => {
  const s = rel(m).split('/'), i = s.indexOf('Characters'), j = s.indexOf('Personnages');
  if (i >= 0 && s[i + 1] === 'Crowd' && s[i + 2] && s[i + 3]) return 'Crowd/' + s[i + 2];
  if (j >= 0 && GROUPES[s[j + 1]]) return GROUPES[s[j + 1]];
  return GROUPES.Humains;
};
const dossierNom = n => String(n).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9 -]+/g, '').trim().replace(/\s+/g, '-');

function creer(c, qui) {
  qui = quiDe(qui); c = c || {};
  const nom = String(c.nom || '').trim(); if (!nom) throw usage('--nom requis');
  let base = null;
  if (c.depuis) base = composition(c.depuis); // Créer à partir de : un personnage existant
  const modele = c.modele ? CHAMPS.modele(c.modele) : (base && base.modele) || null;
  if (!modele) throw usage('un modèle est requis (--modele Catalog/Characters/…) ou --depuis <personnage>');
  const db = C.ouvrir(), numero = ((db.prepare('SELECT max(numero) m FROM personnages').get() || {}).m || 0) + 1;
  const p = P.ajouter({ nom, numero, presentation: c.presentation || '', qui });
  // L'article du Catalogue : Catalog/Characters/<dossier du groupe>/<Nom>/fiche.json (rien n'est écrasé s'il existe déjà)
  const article = rel(process.env.GROK_PERSONNAGES_ARTICLES || 'Catalog/Characters') + '/' + (c.groupe ? dossierGroupe(c.groupe) : groupeDe(modele)) + '/' + dossierNom(nom); // GROK_PERSONNAGES_ARTICLES : essais
  const dir = absDe(article); fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(path.join(dir, 'fiche.json'))) fs.writeFileSync(path.join(dir, 'fiche.json'), JSON.stringify({ nom, type: 'personnage', description: c.presentation || '', fait_pour: 'tous les jeux', versions: {}, jeux: {} }, null, 2) + '\n');
  const champs = { modele, article };
  if (base) { for (const k of ['cheveux', 'voix', 'animations']) if (base[k]) champs[k] = base[k]; if (base.vetements) champs.vetements = base.vetements; champs.reglages = base.reglages || {}; }
  else { const a = animationsDuModele(modele); if (a) champs.animations = a; }
  return composer(p.id, champs, qui, { deriveDe: base ? base.personnage.id : null });
}

// Lie chaque personnage du Classeur à son dossier du Catalogue (Catalog/Characters/Cast/<Nom>, Crowd/Humans/<Nom>…) quand il existe et n'est pas déjà lié.
function relierArticles(qui) {
  qui = quiDe(qui);
  const R = path.join(require('../../../Launcher/Storage/studio').emplacement('Catalog', ENGINE), 'Characters'), res = [];
  const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  let dossiers = [];
  // Les dossiers de personnages : Cast/<Nom> et les groupes (Crowd/Humans/<Nom>…), plus les autres dossiers directs de Characters/<g>/<Nom>.
  const sous = new Set(['Cast'].concat(Object.values(GROUPES)));
  try {
    for (const g of fs.readdirSync(R, { withFileTypes: true }).filter(d => d.isDirectory() && d.name !== 'Crowd')) sous.add(g.name);
    for (const g of sous) {
      let ents = []; try { ents = fs.readdirSync(path.join(R, ...g.split('/')), { withFileTypes: true }); } catch (e) { continue; }
      for (const a of ents.filter(d => d.isDirectory())) dossiers.push({ rel: 'Catalog/Characters/' + g + '/' + a.name, cle: norm(a.name) });
    }
  } catch (e) { return res; }
  for (const c of lister()) {
    if (c.article) continue;
    const d = dossiers.find(x => x.cle === norm(c.personnage.nom) || x.cle === norm(c.personnage.id));
    if (d) { composer(c.personnage.id, { article: d.rel }, qui); res.push({ personnage: c.personnage.id, article: d.rel }); }
  }
  return res;
}

// ---------- Esquisses (Proprietaire, 26 nov. 2026) ----------
// Tout personnage du Classeur, même une simple description, est une ESQUISSE au Catalogue : un dossier
// Catalog/Characters/<dossier du groupe>/<Nom>/ (fiche.json, Sources/References/ pour ses photos) et une composition (niveau esquisse).
// Les photos encore hors du Catalogue (ex. personnages/refs/…) y sont DÉPLACÉES (une seule copie) et le Classeur suit le nouveau chemin.
// Idempotent : relancer ne refait rien. opt.essai : rapport seulement, rien n'est écrit ni déplacé.
const GROUPE_PAR_MOT = [[/\b(chien|dog|chat|cat|loup|cheval)\b/i, 'Animaux'], [/\b(robot|bras soudeur|androide|drone)\b/i, 'Robots']];
function esquisses(qui, opt) {
  qui = quiDe(qui); opt = opt || {};
  const R = path.join(require('../../../Launcher/Storage/studio').emplacement('Catalog', ENGINE), 'Characters'), rapport = [];
  relierArticlesSi(qui, opt.essai, rapport);
  const db = C.ouvrir();
  for (const c of lister()) {
    const p = P.voir(c.personnage.id), ligne = { personnage: p.id, nom: p.nom, article: c.article, cree: false, photos: [] };
    if (!c.article) {
      const premiere = String(p.presentation || '').split(/[.!?\n]/)[0]; // la première phrase dit ce qu’il est (un chien, un bras robot…)
      const humain = /\b(homme|femme|man|woman|born|née?|docteure?|ingénieure?)\b/i.test(premiere); // un humain d'abord (« tatouage de loup » ne fait pas un loup)
      const groupe = humain ? 'Humains' : (GROUPE_PAR_MOT.find(([re]) => re.test(premiere)) || [null, 'Humains'])[1];
      ligne.article = 'Catalog/Characters/' + dossierGroupe(groupe) + '/' + dossierNom(p.nom); ligne.cree = true;
      if (!opt.essai) {
        const dir = absDe(ligne.article); fs.mkdirSync(path.join(dir, 'Sources', 'References'), { recursive: true });
        if (!fs.existsSync(path.join(dir, 'fiche.json'))) fs.writeFileSync(path.join(dir, 'fiche.json'), JSON.stringify({ nom: p.nom, type: 'personnage', description: String(p.presentation || '').slice(0, 600), origine: 'Classeur (bible du personnage)', fait_pour: 'tous les jeux', versions: {}, jeux: {} }, null, 2) + '\n');
        composer(p.id, { article: ligne.article }, qui);
      }
    }
    // Photos hors du Catalogue : déplacées dans <article>/Sources/References/ (jamais copiées)
    for (const a of p.assets || []) {
      const src = absDe(a.chemin);
      if (rel(a.chemin).startsWith('Catalog/') || !fs.existsSync(src)) continue;
      const dest = ligne.article + '/Sources/References/' + path.basename(src);
      ligne.photos.push({ de: rel(a.chemin), vers: dest });
      if (opt.essai) continue;
      fs.mkdirSync(path.dirname(absDe(dest)), { recursive: true });
      if (fs.existsSync(absDe(dest))) throw usage('déjà présent, rien n’est écrasé : ' + dest);
      fs.renameSync(src, absDe(dest));
      P.modifierAsset(a.id, { chemin: dest, qui });
    }
    if (ligne.cree || ligne.photos.length) rapport.push(ligne);
  }
  void db;
  return rapport;
}
function relierArticlesSi(qui, essai, rapport) { if (essai) return; for (const r of relierArticles(qui)) rapport.push({ personnage: r.personnage, article: r.article, relie: true, photos: [] }); }

// Export : le bloc « personnage » de la fiche.json de l'article (jamais relu comme source ; la base fait foi).
function exporterFiche(c) {
  if (!c || !c.article) return false;
  const f = path.join(absDe(c.article), 'fiche.json');
  let o = {}; try { o = JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch (e) { if (fs.existsSync(f)) return false; }
  o.personnage = { _export: 'classeur.db (table composition) : ne pas modifier ici', id: c.personnage.id, modele: c.modele, cheveux: c.cheveux, voix: c.voix,
    vetements: c.vetements, animations: c.animations, reglages: c.reglages, niveau: c.niveau, derive_de: c.derive_de || null };
  fs.writeFileSync(f + '.tmp', JSON.stringify(o, null, 2) + '\n', 'utf8'); fs.renameSync(f + '.tmp', f);
  return true;
}

module.exports = { CRITERES, AUCUN, composition, composer, creer, lister, parArticle, usages, relierArticles, esquisses, animationsDuModele, exporterFiche };

// ---------- Ligne de commande ----------
const AIDE = `composition.js : de quoi un personnage est fait (classeur.db). --json pour du JSON.
  liste                                          chaque personnage : niveau (esquisse / niveau Unreal ✔) et ce qui manque
  voir <personnage>                              sa composition et sa liste à cocher
  creer --nom "Nom" --modele Catalog/Characters/Crowd/Humans/Homme-base --qui <toi> [--groupe Humains] [--presentation "…"]
  creer --nom "Nom" --depuis <personnage> --qui <toi>        (Créer à partir de : copie cheveux, voix, vêtements, animations, réglages)
  composer <personnage> --qui <toi> [--modele …] [--cheveux …|aucun] [--voix …] [--vetements a,b|aucun] [--animations …] [--reglages '{"yeux":"vert"}']
  esquisses --qui <toi> [--essai]                chaque personnage du Classeur devient une esquisse au Catalogue (dossier, composition, photos rangées)
  relier --qui <toi>                             lie les personnages du Classeur à leur dossier du Catalogue (Catalog/Characters/*/<Nom>)`;
function cli(argv) {
  const pos = [], o = {};
  for (let i = 0; i < argv.length; i++) { const a = argv[i]; if (a === '--json' || a === '--aide' || a === '--essai') { o[a.slice(2)] = true; continue; } if (a.startsWith('--')) { const v = argv[i + 1]; if (v === undefined) throw usage(a + ' attend une valeur'); o[a.slice(2)] = v; i++; continue; } pos.push(a); }
  const cmd = pos.shift(), J = !!o.json, out = x => process.stdout.write(x + '\n');
  if (!cmd || o.aide) { out(AIDE); return cmd ? 0 : 2; }
  if (o.qui) { try { require('./taches.js').noterContact(o.qui, 'composition ' + cmd); } catch (e) { /* */ } }
  const ligne = c => (c.niveau === 'unreal' ? '✔ ' : '· ') + c.personnage.nom + ' (' + c.personnage.id + ') : ' + ET.NIVEAU_PERSONNAGE.nomDe(c.niveau) + (c.niveau === 'esquisse' ? ' — manque : ' + c.criteres.filter(x => !x.fait).map(x => x.nom).join(', ') : '');
  if (cmd === 'liste') { const l = lister(); out(J ? JSON.stringify(l) : l.map(ligne).join('\n')); return 0; }
  if (cmd === 'voir') { const c = composition(pos.join(' ')); out(J ? JSON.stringify(c, null, 1) : ligne(c) + '\n' + c.criteres.map(x => '  ' + (x.fait ? '✓' : '✗') + ' ' + x.nom + (x.valeur ? ' : ' + (Array.isArray(x.valeur) ? x.valeur.join(', ') : x.valeur) : '')).join('\n')); return 0; }
  if (cmd === 'creer') { const c = creer({ nom: o.nom, modele: o.modele, depuis: o.depuis, groupe: o.groupe, presentation: o.presentation }, o.qui); out(J ? JSON.stringify(c) : 'créé : ' + ligne(c) + ' · article ' + c.article); return 0; }
  if (cmd === 'composer') { const ch = {}; for (const k of ['modele', 'cheveux', 'voix', 'vetements', 'animations', 'article']) if (o[k] !== undefined) ch[k] = o[k]; if (o.reglages) { try { ch.reglages = JSON.parse(o.reglages); } catch (e) { throw usage('--reglages : JSON invalide'); } } const c = composer(pos.join(' '), ch, o.qui); out(J ? JSON.stringify(c) : ligne(c)); return 0; }
  if (cmd === 'esquisses') { const r = esquisses(o.qui, { essai: !!o.essai }); out(J ? JSON.stringify(r, null, 1) : r.length ? r.map(x => (x.cree ? 'nouvelle esquisse ' : x.relie ? 'relié ' : '') + x.personnage + ' -> ' + x.article + (x.photos.length ? ' · ' + x.photos.length + ' photo(s) rangée(s)' : '')).join('\n') : '(rien à faire)'); return 0; }
  if (cmd === 'relier') { const r = relierArticles(o.qui); out(J ? JSON.stringify(r) : r.length ? r.map(x => x.personnage + ' -> ' + x.article).join('\n') : '(rien à relier)'); return 0; }
  throw usage('commande inconnue : ' + cmd + ' (--aide)');
}
if (require.main === module) {
  try { process.exitCode = cli(process.argv.slice(2)); }
  catch (e) { console.error('composition : ' + e.message); process.exitCode = e.code_sortie || 1; }
}
