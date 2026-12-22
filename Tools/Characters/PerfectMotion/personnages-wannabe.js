// Wannabe dans Perfect Motion : dossier à son nom + étapes qui figent.
// A borrowed rehearsal body never approves the character's own body.
'use strict';
const fs = require('fs');
const path = require('path');

const ETAPES = Object.freeze(['fiche', 'stats', 'references', 'corps', 'visage', 'tenue', 'animations', 'voix']);
const ETAPE_LIB = Object.freeze({
  fiche: 'Fiche', stats: 'Stats', references: 'Références', corps: 'Corps',
  visage: 'Visage', tenue: 'Tenue', animations: 'Animations', voix: 'Voix',
});

function slug(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60);
}
function lireJson(f) { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '')); }
function ecrireJson(f, o) {
  const t = JSON.stringify(o, null, 2) + '\n';
  fs.writeFileSync(f + '.tmp', t, 'utf8');
  fs.renameSync(f + '.tmp', f);
}
function err(m, s) { return Object.assign(new Error(m), { statut: s || 400 }); }

function creerApi(ENGINE, compositions = () => []) {
  const posix = p => p.split(path.sep).join('/');
  const relEngine = abs => posix(path.relative(ENGINE, abs));
  const WANNABE = () => path.join(ENGINE, 'Catalog', 'Characters', 'Wannabe');

  function statutVierge(nom) {
    const sections = {};
    for (const id of ETAPES) {
      sections[id] = { valide: false, par: null, date: null, note: '' };
    }
    return {
      format: 'statut-personnage/1',
      personnage: nom,
      cast: false,
      wannabe_depuis: new Date().toISOString().slice(0, 10),
      note: 'Créé dans Perfect Motion. Wannabe = incomplet ; étapes figées une à une.',
      corps_jouable: null,
      sections,
    };
  }

  function lireWannabe(nom, links = compositions()) {
    const id = slug(nom);
    if (!id) throw err('nom invalide');
    const dir = path.join(WANNABE(), id);
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw err('Wannabe introuvable : ' + id, 404);
    const sf = path.join(dir, 'statut.json');
    let statut = null;
    if (fs.existsSync(sf)) statut = lireJson(sf);
    if (!statut) statut = statutVierge(id);
    const fiche = path.join(dir,'fiche.json');
    let profile = {};
    if (fs.existsSync(fiche)) {
      try { profile = lireJson(fiche) || {}; }
      catch (e) { console.warn('Unreadable character profile', id, e.message); }
    }
    const recorded = profile.personnage;
    const link = links.find(x=>x.article===relEngine(dir));
    const model = link?.perso ? link.modele : recorded?.modele;
    // A legacy editor export is not a playable rig. Keep an explicit preview separate.
    const ref = typeof model==='string' && model.split(/[\\/]/).pop();
    const body = statut.corps_jouable || (ref && !ref.includes('.') ? ref : null);
    // Only explicit model metadata may suggest a fallback. Never infer it from a name.
    const hint = statut.previewFit ?? recorded?.previewFit ?? profile.previewFit ??
      (typeof model === 'string' && model.split(/[\\/]/).find(part => /^(female|male)$/i.test(part)));
    const previewFit = /^(male|female)$/i.test(hint) ? hint.toLowerCase() : null;
    const mh = [];
    for (const rel of ['corps/Unreal', 'corps/MetaHuman']) {
      if (fs.existsSync(path.join(dir, ...rel.split('/')))) mh.push(relEngine(path.join(dir, ...rel.split('/'))));
    }
    try {
      for (const f of fs.readdirSync(dir)) {
        if (/\.(fbx|uasset)$/i.test(f) && /body|face|outfit|mhc_/i.test(f)) mh.push(relEngine(path.join(dir, f)));
      }
    } catch (e) { /* */ }
    return {
      nom: id,
      chemin: relEngine(dir),
      cast: !!statut.cast,
      statut,
      etapes: ETAPES.map(e => ({
        id: e,
        nom: ETAPE_LIB[e] || e,
        valide: !!(statut.sections && statut.sections[e] && statut.sections[e].valide),
        par: (statut.sections && statut.sections[e] && statut.sections[e].par) || null,
        date: (statut.sections && statut.sections[e] && statut.sections[e].date) || null,
        note: (statut.sections && statut.sections[e] && statut.sections[e].note) || '',
      })),
      metahuman_export: mh, previewFit, profileId: link?.perso || recorded?.id || null,
      corps_jouable: body, source_corps: statut.corps_jouable ? 'preview' : body ? 'composition' : null,
    };
  }

  function listerWannabes() {
    const racine = WANNABE();
    let dirs = [];
    try { dirs = fs.readdirSync(racine, { withFileTypes: true }).filter(d => d.isDirectory() && !d.name.startsWith('.')); }
    catch (e) { return { personnages: [], erreur: String(e.message || e) }; }
    const personnages = [], links = compositions();
    for (const d of dirs) {
      try { personnages.push(lireWannabe(d.name,links)); } catch (e) { /* */ }
    }
    personnages.sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
    return { personnages, etapes: ETAPES.map(e => ({ id: e, nom: ETAPE_LIB[e] || e })) };
  }

  function creerWannabe(b) {
    const id = slug(String(b.nom || '').trim());
    if (!id || id.length < 2) throw err('donne un nom (au moins 2 caractères)');
    const dir = path.join(WANNABE(), id);
    if (fs.existsSync(dir)) throw err('Wannabe « ' + id + ' » existe déjà', 409);
    fs.mkdirSync(dir, { recursive: true });
    const statut = statutVierge(id);
    if (['male','female'].includes(b.previewFit)) statut.previewFit = b.previewFit;
    ecrireJson(path.join(dir, 'statut.json'), statut);
    fs.writeFileSync(path.join(dir, 'LISEZMOI.md'),
      '# ' + id + ' — Wannabe\n\nCréé dans Perfect Motion. Dossier à son nom ; étapes dans `statut.json` (figer une à une).\n\n'
      + 'Rehearse immediately on a stand-in. Choose a compatible body in SoulForge or Perfect Motion to record a personal take.\n',
      'utf8');
    fs.writeFileSync(path.join(dir, 'fiche.md'), '# ' + id + '\n\nWannabe. À remplir.\n', 'utf8');
    return { ok: true, personnage: lireWannabe(id) };
  }

  function figerEtape(b) {
    const id = slug(String(b.nom || b.personnage || '').trim());
    const etape = String(b.etape || b.section || '').trim();
    if (!ETAPES.includes(etape)) throw err('étape inconnue : ' + etape);
    const w = lireWannabe(id);
    const sf = path.join(WANNABE(), id, 'statut.json');
    const statut = w.statut;
    if (!statut.sections) statut.sections = {};
    if (!statut.sections[etape]) statut.sections[etape] = { valide: false, par: null, date: null, note: '' };
    const figer = b.figer !== false;
    if (figer) {
      statut.sections[etape].valide = true;
      statut.sections[etape].par = String(b.par || 'perfect-motion').slice(0, 40);
      statut.sections[etape].date = new Date().toISOString().slice(0, 10);
      if (b.note) statut.sections[etape].note = String(b.note).slice(0, 240);
    } else {
      statut.sections[etape].valide = false;
      statut.sections[etape].par = null;
      statut.sections[etape].date = null;
    }
    ecrireJson(sf, statut);
    return { ok: true, personnage: lireWannabe(id) };
  }

  function choisirCorps(nom, article, disponibles) {
    if(!disponibles.includes(article)) throw err('Unknown playable body');
    const w=lireWannabe(nom);
    if(w.nom!==nom) throw err('Unknown Wannabe');
    const file=path.join(WANNABE(),w.nom,'statut.json');
    const current=fs.existsSync(file)?lireJson(file):w.statut;
    if(current.corps_jouable!==article)ecrireJson(file,{...current,corps_jouable:article});
    return lireWannabe(nom);
  }
  return { choisirCorps, ETAPES, ETAPE_LIB, listerWannabes, creerWannabe, figerEtape, lireWannabe };
}

module.exports = { creerApi, ETAPES, ETAPE_LIB, slug };
