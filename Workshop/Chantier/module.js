// Chantier des personnages, module du Workshop (Steve, 10 déc. 2026) : tout ce qui ressemble à un personnage dans le Catalogue
// (un dossier de Catalog/Characters, une fiche du Classeur), ce qu'il a déjà, ce qui lui manque, et pour chaque morceau les deux
// gestes : CHOISIR dans le Catalogue, ou CRÉER dans l'outil du métier (SoulForge, Crazy Threads, Voice Forge, Perfect Motion).
// Aucun parcours forcé : le chantier montre et ouvre ; chaque outil reste indépendant et range son travail au Catalogue.
// Servi sous /m/chantier/ (aucun port à lui).
//
// Données (lues, une source par fait) : dossiers Catalog/Characters/Crowd/<Humans|Races|Robots>/<Nom>/ (fiche.json, images, Essais/) ;
// Classeur (noyau/personnages.js) et composition (noyau/composition.js : cheveux, voix, vêtements, animations).
// Écrit seulement fiche.json de l'article quand Steve valide (statut « retenu », version_retenue) ou remet au chantier.
// API (sous /m/chantier/api/) :
//   GET  personnages                  -> [{ cle, nom, groupe, article, perso, vignette, morceaux{}, valide, faits, total }]
//   GET  personnage?cle=              -> le même, plus refs[] (images de référence) et essais[] (MetaHuman)
//   POST valider { cle, oui }         -> oui : statut retenu (+ version_retenue = dernier essai MetaHuman) ; non : a-valider
'use strict';
const fs = require('fs');
const path = require('path');
const CAT = require('../Core/catalogue.js');
const LT = (k, v) => require('../Core/langue/serveur.js').t('chantier.srv.' + k, v);
const CO = () => require('../Core/composition.js');

const ENGINE = CAT.ENGINE;
const RACINE = path.join(ENGINE, 'Catalog', 'Characters');
// Groupes : nom affiché (et type « Personnages/<groupe> » des fiches) -> dossier sous Catalog/Characters (migration du 13 déc. 2026).
// « References-diverses » : des images, pas des personnages.
const GROUPES = [['Wannabe', 'Wannabe'], ['Humains', 'Crowd/Humans'], ['Races', 'Crowd/Races'], ['Robots', 'Crowd/Robots'], ['Animaux', 'Animaux']];
const GROUPE_DE = new Map(GROUPES.map(([nom, d]) => [path.join(RACINE, ...d.split('/')).toLowerCase(), nom]));
const IMAGES = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const rel = p => path.relative(ENGINE, p).split(path.sep).join('/');
const err = (m, s) => Object.assign(new Error(m), { statut: s || 400 });
const AUCUN = 'aucun';

function dossiers(d) { try { return fs.readdirSync(d, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name); } catch (e) { return []; } }
function images(dir, max, sauf) {
  const out = [];
  const fouiller = (d, prof) => {
    if (out.length >= max) return;
    let ents = []; try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
    for (const e of ents) {
      if (out.length >= max) return;
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (prof < 4 && !(sauf && sauf.has(e.name))) fouiller(p, prof + 1); }
      else if (IMAGES.has(path.extname(e.name).toLowerCase()) && e.name !== 'folder.jpg') out.push(rel(p));
    }
  };
  fouiller(dir, 0);
  return out;
}
function lireFiche(dir) { try { return JSON.parse(fs.readFileSync(path.join(dir, 'fiche.json'), 'utf8').replace(/^﻿/, '')); } catch (e) { return null; } }
const numeroEssai = n => { const m = /^v(\d+)/.exec(n); return m ? +m[1] : 0; };
// Les essais MetaHuman de l'article (un dossier d'Essais/ qui contient un MHC_*.uasset), le plus récent d'abord.
function essaisMetaHuman(dir) {
  const base = path.join(dir, 'Essais');
  const aMHC = d => { const pile = [d]; while (pile.length) { const x = pile.pop(); let ents = []; try { ents = fs.readdirSync(x, { withFileTypes: true }); } catch (e) { continue; }
    for (const e of ents) { if (e.isDirectory()) pile.push(path.join(x, e.name)); else if (/^MHC_.*\.uasset$/.test(e.name)) return true; } } return false; };
  return dossiers(base).filter(n => aMHC(path.join(base, n))).sort((a, b) => numeroEssai(b) - numeroEssai(a)).map(n => {
    const d = path.join(base, n), p = path.join(d, 'portrait.jpg');
    return { nom: n, portrait: fs.existsSync(p) ? rel(p) : (images(d, 1)[0] || null) };
  });
}
function valeur(v) { return v === AUCUN ? AUCUN : (Array.isArray(v) ? (v.length ? v : null) : (v || null)); }

// Un personnage du chantier : ses morceaux, chacun { fait, valeur, outil (où le créer) }. « choisir » se fait dans SoulForge (son dossier).
function decrire(dir, comp, perso) {
  const fiche = dir ? lireFiche(dir) : null;
  const essais = dir ? essaisMetaHuman(dir) : [];
  const refs = dir ? images(dir, 200, new Set(['Essais', 'Final', 'Unreal'])) : [];
  const c = {...comp};
  let jouable;
  if (dir) try { jouable = JSON.parse(fs.readFileSync(path.join(dir, 'statut.json'), 'utf8')).corps_jouable; } catch {}
  if (dir && path.basename(path.dirname(dir)) === 'Wannabe') {
    try { const draft = JSON.parse(fs.readFileSync(path.join(dir,'voix','voix.json'),'utf8'));
      if (!c.voix && draft.format === 'voix-personnage/1') c.voix = draft.modele;
    } catch {}
  }
  const retenue = fiche && fiche.version_retenue && essais.some(e => e.nom === fiche.version_retenue) ? fiche.version_retenue : '';
  const morceaux = {
    references: { fait: refs.length > 0, valeur: refs.length, outil: 'catalogue' },
    corps: { fait: essais.length > 0, valeur: retenue || (essais[0] && essais[0].nom) || null, outil: 'soulforge' },
    cheveux: { fait: !!valeur(c.cheveux) || essais.length > 0, valeur: valeur(c.cheveux) || (essais.length ? 'MetaHuman' : null), outil: 'soulforge' },
    vetements: { fait: !!valeur(c.vetements), valeur: valeur(c.vetements), outil: 'crazythreads' },
    voix: { fait: !!valeur(c.voix), valeur: valeur(c.voix), outil: 'voiceforge' },
    animations: { fait: !!valeur(c.animations), valeur: valeur(c.animations), outil: 'perfectmotion' },
  };
  const valide = !!fiche && (fiche.statut === 'retenu' || !!retenue);
  const folder = dir && fs.existsSync(path.join(dir, 'folder.jpg')) ? rel(path.join(dir, 'folder.jpg')) : null;
  const vignette = (essais[0] && essais[0].portrait) || folder || refs[0] || null;
  const noms = Object.values(morceaux);
  return {
    cle: dir ? rel(dir) : 'perso:' + perso.id, nom: (perso && perso.nom) || (fiche && fiche.nom) || path.basename(dir || ''),
    groupe: dir ? (GROUPE_DE.get(path.dirname(dir).toLowerCase()) || path.basename(path.dirname(dir))) : '', article: dir ? rel(dir) : null, perso: perso ? perso.id : null,
    jouable, modele: c.modele || null, statut: (fiche && fiche.statut) || '', retenue, vignette, morceaux, valide,
    faits: noms.filter(m => m.fait).length, total: noms.length, _refs: refs, _essais: essais,
  };
}

function tous() {
  let comps = [];
  try { comps = CO().lister(); } catch (e) { comps = []; }   // pas de Classeur : les dossiers seuls
  const parArticle = new Map(comps.filter(c => c.article).map(c => [c.article, c]));
  const out = [], vus = new Set();
  const slug = s => String(s || '').normalize('NFD').replace(/[^a-z0-9]/gi, '').toLowerCase();
  const names = dossiers(path.join(RACINE, 'Wannabe'));
  const linked = new Set();
  for (const [, g] of GROUPES) {
    for (const n of dossiers(path.join(RACINE, ...g.split('/')))) {
      const dir = path.join(RACINE, ...g.split('/'), n), a = rel(dir);
      let c = parArticle.get(a);
      if (g === 'Wannabe' && !c) {
        const id = lireFiche(dir)?.personnage?.id;
        const matches = comps.filter(x => id ? x.personnage.id === id :
          slug(x.personnage.id) === slug(n) && names.filter(z => slug(z) === slug(n)).length === 1 &&
          (!x.article || !fs.existsSync(path.join(ENGINE, x.article))));
        if (matches.length === 1 && !linked.has(matches[0])) c = matches[0];
      }
      if (c) linked.add(c);
      vus.add(a);
      out.push(decrire(dir, c, c && c.personnage));
    }
  }
  // Une fiche du Classeur sans dossier au Catalogue : elle ressemble aussi à un personnage
  for (const c of comps) if (!linked.has(c) && (!c.article || !vus.has(c.article))) out.push(decrire(null, c, c.personnage));
  return out;
}
const public_ = p => { const o = Object.assign({}, p); delete o._refs; delete o._essais; return o; };
function personnages() {
  return tous().map(public_).sort((a, b) => (a.valide - b.valide) || (b.faits - a.faits) || a.nom.localeCompare(b.nom, 'fr'));
}
function personnage(cle) {
  const p = tous().find(x => x.cle === cle);
  if (!p) throw err(LT('introuvable', { cle }), 404);
  return Object.assign(public_(p), { refs: p._refs, essais: p._essais });
}
// Steve valide (ou remet au chantier) : fiche.json de l'article, rien d'autre.
function valider(b) {
  const p = personnage(String(b.cle || ''));
  if (!p.article) throw err(LT('sansDossier'));
  const f = path.join(ENGINE, p.article, 'fiche.json');
  const fiche = lireFiche(path.join(ENGINE, p.article)) || { nom: p.nom, type: 'Personnages/' + p.groupe, versions: {}, jeux: {} };
  if (b.oui) {
    fiche.statut = 'retenu';
    if (p.essais[0]) fiche.version_retenue = p.essais[0].nom;
  } else {
    fiche.statut = 'a-valider';
    fiche.version_retenue = '';
  }
  fs.writeFileSync(f, JSON.stringify(fiche, null, 2) + '\n', 'utf8');
  return personnage(p.cle);
}

function corps(req) { return new Promise((ok, ko) => { let t = ''; req.setEncoding('utf8'); req.on('data', x => { t += x; if (t.length > 2e4) req.destroy(); }); req.on('end', () => { try { ok(t ? JSON.parse(t) : {}); } catch (e) { ko(err('JSON invalide')); } }); req.on('error', ko); }); }
function envoyer(res, code, o) { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(o)); }

async function api(req, res, sous, u) {
  try {
    if (req.method === 'GET' && sous === 'personnages') return envoyer(res, 200, { ok: true, personnages: personnages() }), true;
    if (req.method === 'GET' && sous === 'personnage') return envoyer(res, 200, { ok: true, personnage: personnage(u.searchParams.get('cle') || '') }), true;
    if (req.method === 'POST' && sous === 'valider') return envoyer(res, 200, { ok: true, personnage: valider(await corps(req)) }), true;
    return false;
  } catch (e) { envoyer(res, e.statut || 500, { ok: false, erreur: e.message }); return true; }
}

module.exports = { id: 'chantier', nom: 'Chantier', page: path.join(__dirname, 'page.html'), api, personnages, personnage, valider };
