// Personnages de Grok Engine (Proprietaire, 22 nov. 2026) : fiches, sections et chemins d'assets dans classeur.db.
// Une seule base (pas une deuxième). Les fichiers du spécialiste des personnages (personnages.txt, fiches .md, refs, voix.md) ne sont
// ni modifiés ni déplacés : l'import les lit seulement. Après le oui de Proprietaire, le spécialiste des personnages archivera.
//
// Module : const P = require('./personnages.js'); P.lister(), P.voir(id), P.ajouter({...}), P.ajouterSection(...),
//          P.modifierSection(...), P.ajouterAsset(...), P.modifierAsset(...), P.retirerAsset(...), P.importerVoix(opt), P.importer(opt), P.lireListe(), P.lireFiche(id), P.lireSection(id, sid), P.portrait(id)
// CLI    : node Tools/Workshop/Core/personnages.js --aide
//
// Base    : la même que le Classeur des règles (GROK_CLASSEUR_DB pour les essais), hors git.
// Écriture : uniquement par ce module (le spécialiste des personnages). L'Accueil est en lecture seule.
// Cadenas  : à l'import, motifs dans MOTIFS_CADENAS (insensible à la casse et aux accents). Le spécialiste des personnages peut ensuite
//            changer le drapeau d'une section avec modifier-section --cadenas 0|1.
// Codes    : 0 ok, 2 usage, 4 introuvable, 1 autre erreur.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const C = require('./classeur.js');

const ENGINE = require('./chemins.js').ENGINE;
const DOSSIER_DEFAUT = path.join(ENGINE, 'personnages');
const TXT_DEFAUT = path.join(DOSSIER_DEFAUT, 'personnages.txt');
const TYPES_ASSET = ['portrait', 'ref', 'voix', 'autre'];
// Réglages de l'installation : <config>/personnages.json (Database/Taches/, hors git), défaut vide (GROK_REGLAGE_PERSONNAGES = le même JSON, pour les essais).
//   motifsCadenas    : titres de section mis sous cadenas à l'import (comparés en minuscules et sans accents)
//   fichiersParNumero: { "14": "fiche.md" } fiches Markdown lues en plus de la liste texte
//   voix             : { alias: { nom normalisé: id }, noms: { id: nom affiché }, passages: [{ id, re }] } pour importer-voix
const REGL = (() => { const r = require('./chemins.js').reglage('personnages', {}); return r && typeof r === 'object' ? r : {}; })();
const MD_PAR_NUMERO = Object.assign({}, REGL.fichiersParNumero);
const MOTIFS_CADENAS = (Array.isArray(REGL.motifsCadenas) ? REGL.motifsCadenas : []).map(m => normaliser(m));
const MAX = { nom: 120, titre: 200, texte: 100000, presentation: 100000, chemin: 500, note: 400, qui: 40 };

const maintenant = () => new Date().toISOString();
const erreur = (m, code, statut) => Object.assign(new Error(m), { code_sortie: code, statut });
const usage = m => erreur(m, 2, 400);
const introuvable = m => erreur(m, 4, 404);
const empreinteDe = t => crypto.createHash('sha1').update(String(t || ''), 'utf8').digest('hex');

function normaliser(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}
function sectionCadenasse(titre) {
  const n = normaliser(titre);
  return MOTIFS_CADENAS.some(m => n.includes(m));
}
function slugNom(nom) {
  const s = normaliser(nom).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  if (!s) throw usage('nom sans lettres : ' + nom);
  return s;
}
function initiales(nom) {
  const mots = String(nom || '').trim().split(/\s+/).filter(Boolean);
  if (!mots.length) return '?';
  if (mots.length === 1) return mots[0].slice(0, 2).toUpperCase();
  return (mots[0][0] + mots[mots.length - 1][0]).toUpperCase();
}
function txt(v, max, quoi, obligatoire) {
  if (v !== undefined && v !== null && typeof v !== 'string') throw usage((quoi || 'texte') + ' : une chaîne de caractères');
  const s = String(v || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!s && obligatoire) throw usage((quoi || 'texte') + ' vide : rien n\'est écrit');
  if (s.length > max) throw usage((quoi || 'texte') + ' trop long (' + s.length + ' caractères, max ' + max + ')');
  return s;
}
function quiDe(v) {
  const s = String(v || '').trim().toLowerCase();
  if (!s) throw usage('--qui requis');
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(s)) throw usage('qui invalide : ' + v);
  return s;
}
function typeAsset(v) {
  const t = String(v || '').trim().toLowerCase();
  if (!TYPES_ASSET.includes(t)) throw usage('type d\'asset inconnu : ' + (v || '(vide)') + ' (' + TYPES_ASSET.join(', ') + ')');
  return t;
}
function cadenasDe(v, defaut) {
  if (v === undefined || v === null || v === '') return defaut ? 1 : 0;
  if (v === true || v === 1 || v === '1' || v === 'oui' || v === 'true') return 1;
  if (v === false || v === 0 || v === '0' || v === 'non' || v === 'false') return 0;
  throw usage('--cadenas : 0 ou 1');
}

// ---------- Découpage des sources (aucune écriture) ----------
function titreSectionAffiche(brut, nom) {
  let t = String(brut || '').trim();
  t = t.replace(/^section\s+/i, '');
  t = t.replace(/\s*\[[^\]]*\]\s*$/, '').trim();
  if (nom) {
    const n = nom.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp('\\s+(?:de|pour)\\s+' + n + '\\s*$', 'i');
    if (re.test(t)) t = t.replace(re, '').trim();
    else {
      const prenom = nom.split(/\s+/)[0];
      if (prenom && prenom.length > 2) {
        const rp = new RegExp('\\s+(?:de|pour)\\s+' + prenom.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*$', 'i');
        if (rp.test(t)) t = t.replace(rp, '').trim();
      }
    }
  }
  return t;
}

function decouperTexte(texte) {
  const lignes = String(texte || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const fiches = [];
  let courant = null;
  const commencer = (numero, nom, presentation, ligneNo) => {
    courant = { numero, nom: nom.trim(), presentation: String(presentation || '').trim(), sections: [], ligne: ligneNo };
    fiches.push(courant);
  };
  for (let i = 0; i < lignes.length; i++) {
    const brute = lignes[i];
    const mFiche = /^\s*(\d+)\.\s*Personnages?\s+([^:]+?)\s*:\s*(.*)$/i.exec(brute);
    if (mFiche) { commencer(parseInt(mFiche[1], 10), mFiche[2], mFiche[3], i + 1); continue; }
    const mMd = /^\s*#\s+Fiche\s+(\d+)\s+[—–-]\s+(.+)$/i.exec(brute);
    if (mMd) {
      let nom = mMd[2].trim().replace(/\s+[—–-]\s+.*$/, '');
      nom = nom.replace(/^Dr\s+/i, '').trim();
      commencer(parseInt(mMd[1], 10), nom, '', i + 1);
      continue;
    }
    if (!courant) continue;
    const mSec = /^\s*[•*\-]\s*Section\s+(.+?)\s*:\s*(.*)$/i.exec(brute);
    if (mSec) {
      const brut = ('Section ' + mSec[1]).trim();
      courant.sections.push({
        titreBrut: brut,
        titre: titreSectionAffiche(brut, courant.nom),
        texte: String(mSec[2] || '').trim(),
        cadenas: sectionCadenasse(brut) ? 1 : 0,
        ligne: i + 1
      });
      continue;
    }
    const mTitre = /^\s*##\s+(.+)$/.exec(brute);
    if (mTitre) {
      const brut = mTitre[1].trim();
      const corps = [];
      while (i + 1 < lignes.length && !/^\s*#/.test(lignes[i + 1]) && !/^\s*\d+\.\s*Personnages?\s+/i.test(lignes[i + 1])) {
        i++;
        corps.push(lignes[i]);
      }
      courant.sections.push({
        titreBrut: brut,
        titre: titreSectionAffiche(brut, courant.nom),
        texte: corps.join('\n').trim(),
        cadenas: sectionCadenasse(brut) ? 1 : 0,
        ligne: i + 1 - corps.length
      });
    }
  }
  return fiches;
}

function decouperMarkdown(texte, nomHint) {
  const lignes = String(texte || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  let nom = nomHint || '';
  let numero = null;
  const mH = /^\s*#\s+Fiche\s+(\d+)\s+[—–-]\s+(.+)$/i.exec(lignes[0] || '');
  if (mH) {
    numero = parseInt(mH[1], 10);
    nom = nom || mH[2].trim().replace(/\s+[—–-]\s+.*$/, '').replace(/^Dr\s+/i, '').trim();
  }
  const sections = [];
  for (let i = 0; i < lignes.length; i++) {
    const mTitre = /^\s*##\s+(.+)$/.exec(lignes[i]);
    if (!mTitre) continue;
    const brut = mTitre[1].trim();
    const corps = [];
    while (i + 1 < lignes.length && !/^\s*#/.test(lignes[i + 1])) { i++; corps.push(lignes[i]); }
    sections.push({
      titreBrut: brut,
      titre: titreSectionAffiche(brut, nom),
      texte: corps.join('\n').trim(),
      cadenas: sectionCadenasse(brut) ? 1 : 0,
      ligne: i + 1 - corps.length
    });
  }
  return { numero, nom, presentation: '', sections };
}

function lireTableVoix(texte) {
  const lignes = String(texte || '').replace(/\r\n/g, '\n').split('\n');
  const rows = [];
  for (const l of lignes) {
    const m = /^\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|?\s*$/.exec(l.trim());
    if (!m) continue;
    const a = m[1].trim(), b = m[2].trim();
    if (!a || !b || /^-+$/.test(a.replace(/\s/g, '')) || /personnage/i.test(a) && /voix/i.test(b)) continue;
    rows.push({ personnage: a, voix: b });
  }
  return rows;
}

// ---------- Accès base (même ouvrir() que le Classeur ; pas d'export des secrets) ----------
function dbEcrire(fn) {
  const db = C.ouvrir();
  if (db.isTransaction) return fn(db);
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(db); db.exec('COMMIT'); return r; }
  catch (e) { try { db.exec('ROLLBACK'); } catch (x) { /* déjà annulée */ } throw e; }
}

function trouver(db, cle) {
  if (cle === undefined || cle === null || cle === '') throw usage('personnage requis (id, numéro ou nom)');
  const s = String(cle).trim();
  if (/^\d+$/.test(s)) {
    const r = db.prepare('SELECT * FROM personnages WHERE numero = ?').get(parseInt(s, 10));
    if (r) return r;
  }
  const r2 = db.prepare('SELECT * FROM personnages WHERE id = ?').get(s);
  if (r2) return r2;
  const r3 = db.prepare('SELECT * FROM personnages WHERE id = ?').get(slugNom(s));
  if (r3) return r3;
  const tous = db.prepare('SELECT * FROM personnages').all();
  const n = normaliser(s);
  const hits = tous.filter(p => normaliser(p.nom) === n || normaliser(p.nom).includes(n) || n.includes(normaliser(p.nom)));
  if (hits.length === 1) return hits[0];
  if (hits.length > 1) throw usage('plusieurs personnages pour « ' + s + ' » : ' + hits.map(p => p.id).join(', '));
  throw introuvable('personnage introuvable : ' + s);
}

function sectionsDe(db, id, opt) {
  opt = opt || {};
  const rows = db.prepare('SELECT id, personnage_id, ordre, titre, texte, cadenas, provenance, cree_le, modifie_le FROM sections WHERE personnage_id = ? ORDER BY ordre, id').all(id);
  return rows.map(s => {
    const o = { id: s.id, ordre: s.ordre, titre: s.titre, cadenas: s.cadenas ? 1 : 0, provenance: s.provenance };
    if (opt.avecTexte && (!s.cadenas || opt.avecCadenas)) o.texte = s.texte;
    else if (opt.avecTexte) o.texte = undefined;
    if (opt.complet) { o.texte = s.texte; o.cree_le = s.cree_le; o.modifie_le = s.modifie_le; }
    return o;
  });
}
function assetsDe(db, id) {
  return db.prepare('SELECT id, type, chemin, note, cree_le FROM assets WHERE personnage_id = ? ORDER BY CASE type WHEN \'portrait\' THEN 0 WHEN \'ref\' THEN 1 WHEN \'voix\' THEN 2 ELSE 3 END, id').all(id)
    .map(a => Object.assign({}, a));
}
function meilleurPortrait(assets) {
  const portraits = (assets || []).filter(a => a.type === 'portrait');
  if (portraits.length) {
    const face = portraits.find(a => /_0*1_face|_face\b/i.test(path.basename(a.chemin)));
    return face || portraits[0];
  }
  return (assets || []).find(a => a.type === 'ref' && /_0*1_face|_face\b/i.test(path.basename(a.chemin))) || null;
}

function lister() {
  const db = C.ouvrir();
  const persos = db.prepare('SELECT id, numero, nom, presentation, cree_le, modifie_le FROM personnages ORDER BY numero').all();
  return persos.map(p => {
    const nSec = db.prepare('SELECT count(*) n FROM sections WHERE personnage_id = ?').get(p.id).n;
    const nCad = db.prepare('SELECT count(*) n FROM sections WHERE personnage_id = ? AND cadenas = 1').get(p.id).n;
    const nAss = db.prepare('SELECT count(*) n FROM assets WHERE personnage_id = ?').get(p.id).n;
    return { id: p.id, numero: p.numero, nom: p.nom, sections: nSec, cadenassees: nCad, assets: nAss, initiales: initiales(p.nom) };
  });
}
function voir(cle) {
  const db = C.ouvrir();
  const p = trouver(db, cle);
  return {
    id: p.id, numero: p.numero, nom: p.nom, presentation: p.presentation,
    cree_le: p.cree_le, modifie_le: p.modifie_le,
    sections: sectionsDe(db, p.id, { complet: true }),
    assets: assetsDe(db, p.id)
  };
}

function ajouter(c) {
  const qui = quiDe(c && c.qui);
  const nom = txt(c && c.nom, MAX.nom, 'nom', true);
  const presentation = txt((c && c.presentation) || '', MAX.presentation, 'présentation', false);
  const numero = parseInt(c && c.numero, 10);
  if (!Number.isInteger(numero) || numero < 1) throw usage('--numero entier requis (≥ 1)');
  const id = (c && c.id) ? slugNom(c.id) : slugNom(nom);
  const maintenantIso = maintenant();
  return dbEcrire(db => {
    const existe = db.prepare('SELECT id FROM personnages WHERE id = ? OR numero = ?').get(id, numero);
    if (existe) throw usage('déjà un personnage ' + existe.id + (existe.id !== id ? ' (numéro ' + numero + ')' : ''));
    db.prepare('INSERT INTO personnages (id, numero, nom, presentation, cree_le, modifie_le) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, numero, nom, presentation, maintenantIso, maintenantIso);
    return { id, numero, nom, qui };
  });
}

function modifier(cle, c) {
  const qui = quiDe(c && c.qui);
  return dbEcrire(db => {
    const p = trouver(db, cle);
    const nom = c.nom !== undefined ? txt(c.nom, MAX.nom, 'nom', true) : p.nom;
    const presentation = c.presentation !== undefined ? txt(c.presentation, MAX.presentation, 'présentation', false) : p.presentation;
    let numero = p.numero;
    if (c.numero !== undefined) {
      numero = parseInt(c.numero, 10);
      if (!Number.isInteger(numero) || numero < 1) throw usage('--numero entier requis (≥ 1)');
      const autre = db.prepare('SELECT id FROM personnages WHERE numero = ? AND id != ?').get(numero, p.id);
      if (autre) throw usage('le numéro ' + numero + ' est déjà pris par ' + autre.id);
    }
    db.prepare('UPDATE personnages SET nom = ?, presentation = ?, numero = ?, modifie_le = ? WHERE id = ?')
      .run(nom, presentation, numero, maintenant(), p.id);
    return { id: p.id, numero, nom, qui };
  });
}

function ajouterSection(cle, c) {
  const qui = quiDe(c && c.qui);
  const titre = txt(c && c.titre, MAX.titre, 'titre', true);
  const texte = txt((c && c.texte) || '', MAX.texte, 'texte', false);
  const provenance = txt((c && c.provenance) || 'cli', MAX.chemin, 'provenance', false) || 'cli';
  const cadenas = c.cadenas !== undefined && c.cadenas !== null && c.cadenas !== '' ? cadenasDe(c.cadenas) : (sectionCadenasse(titre) ? 1 : 0);
  return dbEcrire(db => {
    const p = trouver(db, cle);
    const existe = db.prepare('SELECT id FROM sections WHERE personnage_id = ? AND titre = ? AND provenance = ?').get(p.id, titre, provenance);
    if (existe) throw usage('section déjà là : « ' + titre + ' » (' + provenance + ')');
    const maxOrd = db.prepare('SELECT coalesce(max(ordre), 0) n FROM sections WHERE personnage_id = ?').get(p.id).n;
    const ordre = c.ordre !== undefined ? parseInt(c.ordre, 10) : maxOrd + 1;
    const t = maintenant();
    const info = db.prepare('INSERT INTO sections (personnage_id, ordre, titre, texte, cadenas, provenance, empreinte, cree_le, modifie_le) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(p.id, ordre, titre, texte, cadenas, provenance, null, t, t);
    db.prepare('UPDATE personnages SET modifie_le = ? WHERE id = ?').run(t, p.id);
    return { id: Number(info.lastInsertRowid), personnage_id: p.id, titre, cadenas, qui };
  });
}

function modifierSection(cle, c) {
  const qui = quiDe(c && c.qui);
  return dbEcrire(db => {
    const p = trouver(db, cle);
    let s = null;
    if (c.id !== undefined && c.id !== '') {
      s = db.prepare('SELECT * FROM sections WHERE id = ? AND personnage_id = ?').get(parseInt(c.id, 10), p.id);
    } else {
      const titre = txt(c && c.titre, MAX.titre, 'titre', true);
      const candid = db.prepare('SELECT * FROM sections WHERE personnage_id = ? AND titre = ? ORDER BY id').all(p.id, titre);
      if (c.provenance) candid.splice(0, candid.length, ...db.prepare('SELECT * FROM sections WHERE personnage_id = ? AND titre = ? AND provenance = ?').all(p.id, titre, c.provenance));
      if (candid.length === 1) s = candid[0];
      else if (candid.length > 1) throw usage('plusieurs sections « ' + titre + ' » : précise --id ou --provenance');
    }
    if (!s) throw introuvable('section introuvable');
    const titre = c.titre !== undefined && c.id ? txt(c.titre, MAX.titre, 'titre', true) : s.titre;
    const texte = c.texte !== undefined ? txt(c.texte, MAX.texte, 'texte', false) : s.texte;
    const cadenas = c.cadenas !== undefined && c.cadenas !== null && c.cadenas !== '' ? cadenasDe(c.cadenas) : s.cadenas;
    const t = maintenant();
    db.prepare('UPDATE sections SET titre = ?, texte = ?, cadenas = ?, modifie_le = ? WHERE id = ?')
      .run(titre, texte, cadenas, t, s.id);
    db.prepare('UPDATE personnages SET modifie_le = ? WHERE id = ?').run(t, p.id);
    return { id: s.id, personnage_id: p.id, titre, cadenas, qui };
  });
}

function ajouterAsset(cle, c) {
  const qui = quiDe(c && c.qui);
  const typ = typeAsset(c && c.type);
  const chemin = txt(c && c.chemin, MAX.chemin, 'chemin', true).replace(/\\/g, '/');
  if (chemin.split('/').includes('..')) throw usage('chemin refusé');
  const note = txt((c && c.note) || '', MAX.note, 'note', false);
  return dbEcrire(db => {
    const p = trouver(db, cle);
    const existe = db.prepare('SELECT id FROM assets WHERE personnage_id = ? AND type = ? AND chemin = ?').get(p.id, typ, chemin);
    if (existe) return { id: existe.id, personnage_id: p.id, type: typ, chemin, deja: true, qui };
    const t = maintenant();
    const info = db.prepare('INSERT INTO assets (personnage_id, type, chemin, note, cree_le) VALUES (?, ?, ?, ?, ?)')
      .run(p.id, typ, chemin, note, t);
    db.prepare('UPDATE personnages SET modifie_le = ? WHERE id = ?').run(t, p.id);
    return { id: Number(info.lastInsertRowid), personnage_id: p.id, type: typ, chemin, qui };
  });
}

// ---------- Import idempotent (lit les sources, n'y touche jamais) ----------
function relChemin(f, dossier) {
  const r = path.relative(ENGINE, f);
  if (r && !r.startsWith('..') && !path.isAbsolute(r)) return r.split(path.sep).join('/');
  return path.resolve(f).split(path.sep).join('/');
}

function upsertPersonnage(db, fiche, rapport) {
  const id = slugNom(fiche.nom);
  const t = maintenant();
  const deja = db.prepare('SELECT * FROM personnages WHERE numero = ? OR id = ?').get(fiche.numero, id);
  if (!deja) {
    db.prepare('INSERT INTO personnages (id, numero, nom, presentation, cree_le, modifie_le) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, fiche.numero, fiche.nom, fiche.presentation || '', t, t);
    rapport.personnages.crees++;
    return id;
  }
  if (deja.numero !== fiche.numero && db.prepare('SELECT id FROM personnages WHERE numero = ? AND id != ?').get(fiche.numero, deja.id)) {
    rapport.avertissements.push('numéro ' + fiche.numero + ' déjà pris, fiche « ' + fiche.nom + ' » ignorée pour le personnage');
    return deja.id;
  }
  const change = deja.nom !== fiche.nom || deja.presentation !== (fiche.presentation || '') || deja.numero !== fiche.numero;
  if (change) {
    db.prepare('UPDATE personnages SET numero = ?, nom = ?, presentation = ?, modifie_le = ? WHERE id = ?')
      .run(fiche.numero, fiche.nom, fiche.presentation || '', t, deja.id);
    rapport.personnages.misAJour++;
  } else rapport.personnages.inchanges++;
  return deja.id;
}

function upsertSection(db, personnageId, sec, provenance, ordre, rapport) {
  const t = maintenant();
  const deja = db.prepare('SELECT * FROM sections WHERE personnage_id = ? AND titre = ? AND provenance = ?').get(personnageId, sec.titre, provenance);
  const cad = sec.cadenas ? 1 : 0;
  const hash = empreinteDe(sec.texte);
  if (!deja) {
    db.prepare('INSERT INTO sections (personnage_id, ordre, titre, texte, cadenas, provenance, empreinte, cree_le, modifie_le) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(personnageId, ordre, sec.titre, sec.texte || '', cad, provenance, hash, t, t);
    rapport.sections.creees++;
    if (cad) rapport.cadenassees++;
    return;
  }
  // L'ordre déjà en base est conservé : un réimport ne décale pas les sections d'une autre provenance.
  const inchange = deja.texte === (sec.texte || '') && deja.cadenas === cad;
  if (inchange) { rapport.sections.inchangees++; if (deja.cadenas) rapport.cadenassees++; return; }
  if (deja.empreinte && empreinteDe(deja.texte) !== deja.empreinte) {
    rapport.sections.sautees++;
    rapport.avertissements.push('section « ' + sec.titre + ' » de ' + personnageId + ' (' + provenance + ') modifiée localement : non écrasée');
    if (deja.cadenas) rapport.cadenassees++;
    return;
  }
  db.prepare('UPDATE sections SET texte = ?, cadenas = ?, empreinte = ?, modifie_le = ? WHERE id = ?')
    .run(sec.texte || '', cad, hash, t, deja.id);
  rapport.sections.misesAJour++;
  if (cad) rapport.cadenassees++;
}

function upsertAsset(db, personnageId, typ, chemin, note, rapport) {
  const deja = db.prepare('SELECT id FROM assets WHERE personnage_id = ? AND type = ? AND chemin = ?').get(personnageId, typ, chemin);
  if (deja) { rapport.assets.inchanges++; return; }
  db.prepare('INSERT INTO assets (personnage_id, type, chemin, note, cree_le) VALUES (?, ?, ?, ?, ?)')
    .run(personnageId, typ, chemin, note || '', maintenant());
  rapport.assets.crees++;
}

function importer(opt) {
  opt = opt || {};
  const dossier = path.resolve(opt.dossier || DOSSIER_DEFAUT);
  const txtPath = path.resolve(opt.txt || path.join(dossier, 'personnages.txt'));
  const rapport = {
    ok: true,
    essai: !!opt.essai,
    source: path.relative(ENGINE, txtPath).split(path.sep).join('/'),
    personnages: { crees: 0, misAJour: 0, inchanges: 0 },
    sections: { creees: 0, misesAJour: 0, inchangees: 0, sautees: 0 },
    assets: { crees: 0, inchanges: 0 },
    cadenassees: 0,
    avertissements: []
  };
  if (!fs.existsSync(txtPath)) throw introuvable('liste introuvable : ' + txtPath);
  const fiches = decouperTexte(fs.readFileSync(txtPath, 'utf8'));
  if (!fiches.length) throw usage('aucune fiche trouvée dans ' + txtPath);
  const provenanceTxt = relChemin(txtPath, dossier);
  const travail = db => {
    const parNumero = new Map();
    for (const f of fiches) {
      const id = upsertPersonnage(db, f, rapport);
      parNumero.set(f.numero, { id, nom: f.nom });
      let ordre = 1;
      for (const s of f.sections) { upsertSection(db, id, s, provenanceTxt, ordre++, rapport); }
    }
    for (const [num, fichier] of Object.entries(MD_PAR_NUMERO)) {
      const n = parseInt(num, 10);
      const fMd = path.join(dossier, fichier);
      if (!fs.existsSync(fMd)) { rapport.avertissements.push('fiche Markdown absente : ' + relChemin(fMd, dossier) + ' (numéro ' + n + ')'); continue; }
      const cible = parNumero.get(n);
      const lu = decouperMarkdown(fs.readFileSync(fMd, 'utf8'), cible && cible.nom);
      if (!cible) {
        if (!lu.nom) { rapport.avertissements.push(fichier + ' : pas de personnage n° ' + n + ' dans la liste, et pas de nom dans le Markdown'); continue; }
        const id = upsertPersonnage(db, { numero: n, nom: lu.nom, presentation: '' }, rapport);
        parNumero.set(n, { id, nom: lu.nom });
      }
      const id = parNumero.get(n).id;
      const prov = relChemin(fMd, dossier);
      const maxOrd = db.prepare('SELECT coalesce(max(ordre), 0) n FROM sections WHERE personnage_id = ?').get(id).n;
      let ordre = maxOrd + 1;
      for (const s of lu.sections) { upsertSection(db, id, s, prov, ordre++, rapport); }
    }
    recenserAssets(db, dossier, parNumero, rapport);
    return rapport;
  };
  if (opt.essai) {
    // Mémoire autonome : le schéma v2 seulement, sans ouvrir ni migrer la vraie base.
    const { DatabaseSync } = require('node:sqlite');
    const mem = new DatabaseSync(':memory:');
    mem.exec('PRAGMA foreign_keys = ON');
    C._schemaV2(mem);
    return travail(mem);
  }
  return dbEcrire(travail);
}

function recenserAssets(db, dossier, parNumero, rapport) {
  const refs = path.join(dossier, 'refs');
  const tous = db.prepare('SELECT id, numero, nom FROM personnages').all();
  const parSlug = new Map(tous.map(p => [p.id, p]));
  if (fs.existsSync(refs)) {
    let dossiers = [];
    try { dossiers = fs.readdirSync(refs, { withFileTypes: true }).filter(d => d.isDirectory()); } catch (e) { rapport.avertissements.push('refs illisible : ' + e.message); }
    for (const d of dossiers) {
      const slug = slugNom(d.name.replace(/_/g, ' '));
      const p = parSlug.get(slug) || tous.find(x => slugNom(x.nom) === slug);
      if (!p) { rapport.avertissements.push('dossier refs sans personnage : refs/' + d.name); continue; }
      let fichiers = [];
      try { fichiers = fs.readdirSync(path.join(refs, d.name)); } catch (e) { continue; }
      for (const nom of fichiers) {
        if (!/\.(jpe?g|png|webp|gif)$/i.test(nom)) continue;
        const rel = relChemin(path.join(refs, d.name, nom), dossier);
        const typ = /_0*1_face|_face\b/i.test(nom) ? 'portrait' : 'ref';
        upsertAsset(db, p.id, typ, rel, '', rapport);
      }
    }
  }
  const voixPath = path.join(dossier, 'voix.md');
  if (fs.existsSync(voixPath)) {
    const relVoix = relChemin(voixPath, dossier);
    const rows = lireTableVoix(fs.readFileSync(voixPath, 'utf8'));
    for (const row of rows) {
      const slug = slugNom(row.personnage.replace(/^le\s+/i, ''));
      const p = parSlug.get(slug) || tous.find(x => slugNom(x.nom) === slug || normaliser(x.nom) === normaliser(row.personnage));
      if (!p) { rapport.avertissements.push('voix sans personnage : « ' + row.personnage + ' » → ' + row.voix); continue; }
      upsertAsset(db, p.id, 'voix', relVoix, row.voix, rapport);
    }
  }
}

// ---------- Lecture seule pour l'Accueil (aucun texte cadenassé dans la liste) ----------
function ouvrirLecture() {
  const f = C.fichierBase();
  if (!fs.existsSync(f)) return { db: null, absente: true };
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(f, { readOnly: true });
  try { db.exec('PRAGMA busy_timeout = 8000'); } catch (e) { /* ok */ }
  const v = db.prepare('PRAGMA user_version').get().user_version;
  const aTable = db.prepare("SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = 'personnages'").get();
  if (!aTable) { db.close(); return { db: null, absente: true, version: v }; }
  return { db, absente: false, version: v };
}

function cartePublique(db, p) {
  const assets = assetsDe(db, p.id);
  const port = meilleurPortrait(assets);
  const secs = db.prepare('SELECT id, ordre, titre, texte, cadenas, provenance FROM sections WHERE personnage_id = ? ORDER BY ordre, id').all(p.id)
    .map(s => {
      const o = { id: s.id, ordre: s.ordre, titre: s.titre, cadenas: s.cadenas ? 1 : 0 };
      if (!s.cadenas) o.texte = s.texte;
      return o;
    });
  return {
    id: p.id, numero: p.numero, nom: p.nom, presentation: p.presentation || '',
    initiales: initiales(p.nom),
    portrait: port ? { id: port.id, chemin: port.chemin, url: '/api/classeur/personnages/' + encodeURIComponent(p.id) + '/portrait' } : null,
    sections: secs
  };
}

function lireListe() {
  const L = ouvrirLecture();
  if (L.absente) return { ok: true, absente: true, titre: 'Personnages', personnages: [] };
  try {
    const rows = L.db.prepare('SELECT id, numero, nom, presentation FROM personnages ORDER BY numero').all();
    return { ok: true, titre: 'Personnages', personnages: rows.map(p => cartePublique(L.db, p)) };
  } finally { L.db.close(); }
}
function lireFiche(cle) {
  const L = ouvrirLecture();
  if (L.absente) throw introuvable('aucun personnage (base absente ou pas encore migrée)');
  try {
    const p = trouver(L.db, cle);
    return Object.assign({ ok: true }, cartePublique(L.db, p), { assets: assetsDe(L.db, p.id).map(a => ({ id: a.id, type: a.type, chemin: a.chemin, note: a.note })) });
  } finally { L.db.close(); }
}
function lireSection(cle, sid) {
  const L = ouvrirLecture();
  if (L.absente) throw introuvable('aucun personnage (base absente ou pas encore migrée)');
  try {
    const p = trouver(L.db, cle);
    const s = L.db.prepare('SELECT id, ordre, titre, texte, cadenas, provenance FROM sections WHERE id = ? AND personnage_id = ?').get(parseInt(sid, 10), p.id);
    if (!s) throw introuvable('section introuvable');
    return { ok: true, id: s.id, personnage_id: p.id, ordre: s.ordre, titre: s.titre, cadenas: s.cadenas ? 1 : 0, texte: s.texte };
  } finally { L.db.close(); }
}
function portrait(cle) {
  const L = ouvrirLecture();
  if (L.absente) throw introuvable('aucun personnage (base absente ou pas encore migrée)');
  try {
    const p = trouver(L.db, cle);
    const port = meilleurPortrait(assetsDe(L.db, p.id));
    if (!port) return null;
    if (port.chemin.split(/[/\\]/).includes('..')) throw erreur('chemin refusé', 4, 403);
    const brut = port.chemin.split('/').join(path.sep);
    const abs = (path.isAbsolute(brut) || /^[A-Za-z]:/.test(port.chemin)) ? path.resolve(brut) : path.resolve(ENGINE, brut);
    const racine = path.resolve(ENGINE);
    const sousMoteur = abs === racine || abs.startsWith(racine + path.sep);
    const hors = path.isAbsolute(brut) || /^[A-Za-z]:/.test(port.chemin);
    if (!sousMoteur && !hors) throw erreur('chemin refusé', 4, 403);
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) throw introuvable('portrait introuvable');
    const ext = path.extname(abs).toLowerCase();
    const types = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif' };
    return { cheminAbsolu: abs, type: types[ext] || 'application/octet-stream', chemin: port.chemin };
  } finally { L.db.close(); }
}

function trouverAsset(db, id) {
  const n = parseInt(id, 10);
  if (!Number.isInteger(n) || n < 1) throw usage('id d\'asset invalide : ' + id);
  const a = db.prepare('SELECT * FROM assets WHERE id = ?').get(n);
  if (!a) throw introuvable('asset introuvable : ' + id);
  return a;
}
function modifierAsset(id, c) {
  const qui = quiDe(c && c.qui);
  const aDesChamps = (c && c.type !== undefined && c.type !== '') || (c && c.chemin !== undefined) || (c && c.note !== undefined);
  if (!aDesChamps) throw usage('modifier-asset : au moins --type, --chemin ou --note');
  return dbEcrire(db => {
    const a = trouverAsset(db, id);
    const typ = (c.type !== undefined && c.type !== '') ? typeAsset(c.type) : a.type;
    const chemin = c.chemin !== undefined ? txt(c.chemin, MAX.chemin, 'chemin', true).replace(/\\/g, '/') : a.chemin;
    if (chemin.split('/').includes('..')) throw usage('chemin refusé');
    const note = c.note !== undefined ? txt(c.note, MAX.note, 'note', false) : a.note;
    const autre = db.prepare('SELECT id FROM assets WHERE personnage_id = ? AND type = ? AND chemin = ? AND id != ?').get(a.personnage_id, typ, chemin, a.id);
    if (autre) throw usage('un asset identique existe déjà (id ' + autre.id + ')');
    db.prepare('UPDATE assets SET type = ?, chemin = ?, note = ? WHERE id = ?').run(typ, chemin, note, a.id);
    db.prepare('UPDATE personnages SET modifie_le = ? WHERE id = ?').run(maintenant(), a.personnage_id);
    return { id: a.id, personnage_id: a.personnage_id, type: typ, chemin, note, qui };
  });
}
function retirerAsset(id, c) {
  const qui = quiDe(c && c.qui);
  return dbEcrire(db => {
    const a = trouverAsset(db, id);
    db.prepare('DELETE FROM assets WHERE id = ?').run(a.id);
    db.prepare('UPDATE personnages SET modifie_le = ? WHERE id = ?').run(maintenant(), a.personnage_id);
    return { id: a.id, personnage_id: a.personnage_id, type: a.type, chemin: a.chemin, note: a.note, retire: true, qui };
  });
}

// Extraire de voix.md les passages par fiche, sans rien inventer. Le document général garde le texte intégral.
const REGL_VOIX = REGL.voix || {};
const FICHES_VOIX = {};
for (const [k, v] of Object.entries(REGL_VOIX.alias || {})) FICHES_VOIX[normaliser(k)] = v;
const NOMS_VOIX = Object.assign({}, REGL_VOIX.noms);
const PASSAGES_VOIX = (REGL_VOIX.passages || []).map(p => ({ id: p.id, re: new RegExp(p.re, p.flags || '') }));
function idFicheVoix(nom) {
  return FICHES_VOIX[normaliser(nom)] || null;
}
function extraireVoix(texte) {
  const brut = String(texte || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rows = lireTableVoix(brut);
  const parFiche = {};
  const avertissements = [];
  const ajouter = (id, ligne) => {
    const s = String(ligne || '').trim();
    if (!s) return;
    parFiche[id] = parFiche[id] || [];
    if (!parFiche[id].includes(s)) parFiche[id].push(s);
  };
  for (const row of rows) {
    const id = idFicheVoix(row.personnage);
    if (id) ajouter(id, 'Collé : ' + row.personnage + ' | ' + row.voix);
    else avertissements.push('voix collée sans fiche : « ' + row.personnage + ' » → ' + row.voix);
  }
  const lignes = brut.split('\n');
  for (const ligne of lignes) {
    const l = ligne.trim();
    if (!l || l === 'Collé:') continue;
    const mBullet = /^-\s*([^:]+):\s*(.+)$/.exec(l);
    if (mBullet) {
      const id = idFicheVoix(mBullet[1]);
      if (id) ajouter(id, l);
    }
  }
  for (const ligne of lignes) {
    const l = ligne.trim();
    if (!l || l.startsWith('|') || l.startsWith('- ')) continue;
    for (const p of PASSAGES_VOIX) {
      if (p.re.test(l)) ajouter(p.id, l);
    }
  }
  const collision = lignes.map(x => x.trim()).find(l => /collision de nom/i.test(l));
  if (collision) {
    const cible = REGL_VOIX.collision || {};
    if (cible.id) ajouter(cible.id, collision.replace(/^-\s*/, ''));
    avertissements.push('collision de nom : ' + (cible.message || collision.replace(/^-\s*/, '')));
  }
  const fiches = {};
  for (const id of Object.keys(NOMS_VOIX)) {
    if (parFiche[id] && parFiche[id].length) fiches[id] = parFiche[id].join('\n');
  }
  return { fiches, integral: brut.trim(), avertissements, rows };
}

function importerVoix(opt) {
  opt = opt || {};
  const qui = quiDe(opt.qui);
  const fichier = path.resolve(opt.fichier || path.join(DOSSIER_DEFAUT, 'voix.md'));
  if (!fs.existsSync(fichier)) throw introuvable('voix.md introuvable : ' + fichier);
  const lu = extraireVoix(fs.readFileSync(fichier, 'utf8'));
  const rapport = {
    ok: true, essai: !!opt.essai, qui,
    sections: { creees: 0, inchangees: 0, sautees: 0 },
    assets: { retires: 0 },
    document: null,
    avertissements: lu.avertissements.slice()
  };
  const travail = db => {
    for (const id of Object.keys(lu.fiches)) {
      const p = db.prepare('SELECT * FROM personnages WHERE id = ?').get(id);
      if (!p) { rapport.avertissements.push('fiche attendue absente de la base : ' + id); continue; }
      const maxOrd = db.prepare('SELECT coalesce(max(ordre), 0) n FROM sections WHERE personnage_id = ?').get(p.id).n;
      upsertSection(db, p.id, { titre: 'Voix', texte: lu.fiches[id], cadenas: 0 }, 'voix.md', maxOrd + 1, rapport);
    }
    if (typeof C.archiverDocument === 'function') {
      const doc = C.archiverDocument({
        titre: 'Voix collées (Proprietaire 1er sept 2026)',
        date: '2026-09-01',
        texte: lu.integral,
        sorte: 'note',
        provenance: 'capture SuperGrok, dictée Proprietaire 1er sept 2026 (voix collées)',
        qui
      }, { db });
      rapport.document = { id: doc.id, titre: doc.titre, deja: !!doc.deja };
    } else {
      rapport.avertissements.push('classeur.js sans archiverDocument : le texte général de voix.md n\'a pas été déposé en note');
    }
    const cibles = db.prepare("SELECT id, personnage_id, type, chemin, note FROM assets WHERE chemin LIKE '%voix.md%'").all();
    for (const a of cibles) {
      db.prepare('DELETE FROM assets WHERE id = ?').run(a.id);
      db.prepare('UPDATE personnages SET modifie_le = ? WHERE id = ?').run(maintenant(), a.personnage_id);
      rapport.assets.retires++;
    }
    return rapport;
  };
  if (opt.essai) {
    const mem = C.copieMemoire();
    try { return travail(mem); } finally { mem.close(); }
  }
  return dbEcrire(travail);
}

// ---------- CLI ----------
const AIDE = `personnages.js : fiches de l'univers (base classeur.db). Seule voie d'écriture. --json pour du JSON.
  lister                                              tous les personnages (id, numéro, nom, comptes)
  voir <id|numéro|nom>                                fiche complète, sections et assets (y compris les cadenas)
  ajouter "Nom" --numero N --qui <bot> [--presentation "..."]
  modifier <id> --qui <bot> [--nom "..."] [--presentation "..."] [--numero N]
  ajouter-section <id> "Titre" --qui <bot> [--texte "..."] [--cadenas 0|1] [--provenance cli]
  modifier-section <id> --qui <bot> --titre "Titre" [--id N] [--texte "..."] [--cadenas 0|1] [--provenance ...]
  ajouter-asset <id> --type portrait|ref|voix|autre --chemin "personnages/refs/..." --qui <bot> [--note "..."]
  modifier-asset <assetId> --qui <bot> [--type ...] [--chemin ...] [--note "..."]
  retirer-asset <assetId> --qui <bot>
  importer-voix [--fichier personnages/voix.md] --qui <bot> [--essai]  sections Voix (provenance voix.md) + retire les assets qui pointent vers voix.md ; ne touche pas au fichier
  importer [--dossier personnages] [--txt chemin] [--essai]   lit les sources, n'y touche pas ; --essai : rien n'est écrit
  Codes : 0 ok, 2 usage, 4 introuvable, 1 autre erreur.`;

function lireArgs(argv) {
  const pos = [], o = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json' || a === '--essai' || a === '--aide' || a === '-h' || a === '--help') { o[a.replace(/^-+/, '')] = true; continue; }
    if (a.startsWith('--')) {
      const k = a.slice(2), v = argv[i + 1];
      if (v === undefined || v.startsWith('--')) throw usage('--' + k + ' attend une valeur');
      o[k] = v; i++; continue;
    }
    pos.push(a);
  }
  return { pos, o };
}

function cli(argv) {
  const { pos, o } = lireArgs(argv);
  const cmd = pos.shift();
  const out = v => console.log(o.json ? JSON.stringify(v, null, 1) : v);
  if (!cmd || o.aide || o.h || o.help) { console.log(AIDE); return cmd || o.aide || o.h || o.help ? 0 : 2; }
  const CONNUS = {
    lister: [], voir: [], ajouter: ['numero', 'qui', 'presentation', 'id'],
    modifier: ['qui', 'nom', 'presentation', 'numero'],
    'ajouter-section': ['qui', 'texte', 'cadenas', 'provenance', 'ordre'],
    'modifier-section': ['qui', 'titre', 'texte', 'cadenas', 'provenance', 'id'],
    'ajouter-asset': ['qui', 'type', 'chemin', 'note'],
    'modifier-asset': ['qui', 'type', 'chemin', 'note'],
    'retirer-asset': ['qui'],
    'importer-voix': ['qui', 'fichier'],
    importer: ['dossier', 'txt']
  };
  if (!CONNUS[cmd]) throw usage('commande inconnue : ' + cmd + ' (--aide)');
  for (const k of Object.keys(o)) if (k !== 'json' && k !== 'essai' && k !== 'aide' && k !== 'h' && k !== 'help' && !CONNUS[cmd].includes(k)) throw usage('option inconnue pour ' + cmd + ' : --' + k);

  if (cmd === 'lister') {
    const L = lister();
    if (o.json) out(L);
    else console.log(L.length ? L.map(p => p.numero + '  ' + p.id + '  ' + p.nom + '  (' + p.sections + ' sections, ' + p.cadenassees + ' sous cadenas, ' + p.assets + ' assets)').join('\n') : '(aucun)');
    return 0;
  }
  if (cmd === 'voir') {
    if (!pos[0]) throw usage('voir <id|numéro|nom>');
    const v = voir(pos[0]);
    if (o.json) out(v);
    else {
      let t = v.numero + '  ' + v.id + '  ' + v.nom + '\n' + (v.presentation ? v.presentation + '\n' : '');
      for (const s of v.sections) t += '\n  [' + (s.cadenas ? '🔒 ' : '') + s.ordre + '] ' + s.titre + '  (' + s.provenance + ')\n    ' + (s.texte || '').replace(/\n/g, '\n    ') + '\n';
      for (const a of v.assets) t += '\n  asset ' + a.id + '  ' + a.type + '  ' + a.chemin + (a.note ? '  — ' + a.note : '');
      console.log(t);
    }
    return 0;
  }
  if (cmd === 'ajouter') {
    const r = ajouter({ nom: pos.join(' '), numero: o.numero, qui: o.qui, presentation: o.presentation, id: o.id });
    out(o.json ? r : 'ajouté ' + r.numero + '  ' + r.id + '  ' + r.nom);
    return 0;
  }
  if (cmd === 'modifier') {
    if (!pos[0]) throw usage('modifier <id> --qui <bot>');
    const r = modifier(pos[0], { qui: o.qui, nom: o.nom, presentation: o.presentation, numero: o.numero });
    out(o.json ? r : 'modifié ' + r.numero + '  ' + r.id + '  ' + r.nom);
    return 0;
  }
  if (cmd === 'ajouter-section') {
    if (!pos[0] || !pos[1]) throw usage('ajouter-section <id> "Titre" --qui <bot>');
    const r = ajouterSection(pos[0], { titre: pos.slice(1).join(' '), qui: o.qui, texte: o.texte, cadenas: o.cadenas, provenance: o.provenance, ordre: o.ordre });
    out(o.json ? r : 'section ' + r.id + ' « ' + r.titre + ' »' + (r.cadenas ? ' (cadenas)' : ''));
    return 0;
  }
  if (cmd === 'modifier-section') {
    if (!pos[0]) throw usage('modifier-section <id> --qui <bot> --titre "Titre"');
    const r = modifierSection(pos[0], { qui: o.qui, titre: o.titre, texte: o.texte, cadenas: o.cadenas, provenance: o.provenance, id: o.id });
    out(o.json ? r : 'section ' + r.id + ' « ' + r.titre + ' »' + (r.cadenas ? ' (cadenas)' : ''));
    return 0;
  }
  if (cmd === 'ajouter-asset') {
    if (!pos[0]) throw usage('ajouter-asset <id> --type portrait|ref|voix|autre --chemin "..." --qui <bot>');
    const r = ajouterAsset(pos[0], { qui: o.qui, type: o.type, chemin: o.chemin, note: o.note });
    out(o.json ? r : (r.deja ? 'déjà là ' : 'ajouté ') + r.type + '  ' + r.chemin);
    return 0;
  }
  if (cmd === 'modifier-asset') {
    if (!pos[0]) throw usage('modifier-asset <assetId> --qui <bot> [--type] [--chemin] [--note]');
    const r = modifierAsset(pos[0], { qui: o.qui, type: o.type, chemin: o.chemin, note: o.note });
    out(o.json ? r : 'modifié asset ' + r.id + '  ' + r.type + '  ' + r.chemin + (r.note ? '  — ' + r.note : ''));
    return 0;
  }
  if (cmd === 'retirer-asset') {
    if (!pos[0]) throw usage('retirer-asset <assetId> --qui <bot>');
    const r = retirerAsset(pos[0], { qui: o.qui });
    out(o.json ? r : 'retiré asset ' + r.id + '  ' + r.personnage_id + '  ' + r.type + '  ' + r.chemin);
    return 0;
  }
  if (cmd === 'importer-voix') {
    const r = importerVoix({ qui: o.qui, fichier: o.fichier, essai: !!o.essai });
    if (o.json) out(r);
    else {
      console.log((r.essai ? 'ESSAI (rien écrit) : ' : '') + 'sections Voix +' + r.sections.creees + ' =' + r.sections.inchangees + ' !' + r.sections.sautees + ' ; assets retirés ' + r.assets.retires + ' ; document ' + (r.document ? r.document.id : '(aucun)'));
      for (const av of r.avertissements) console.log('  note : ' + av);
    }
    return 0;
  }
  if (cmd === 'importer') {
    const r = importer({ dossier: o.dossier, txt: o.txt, essai: !!o.essai });
    if (o.json) out(r);
    else {
      const p = r.personnages, s = r.sections, a = r.assets;
      console.log((r.essai ? 'ESSAI (rien écrit) : ' : '') + 'personnages +' + p.crees + ' ~' + p.misAJour + ' =' + p.inchanges
        + ' ; sections +' + s.creees + ' ~' + s.misesAJour + ' =' + s.inchangees + ' !' + s.sautees
        + ' ; sous cadenas ' + r.cadenassees
        + ' ; assets +' + a.crees + ' =' + a.inchanges);
      for (const av of r.avertissements) console.log('  note : ' + av);
    }
    return 0;
  }
  throw usage('commande inconnue : ' + cmd);
}

module.exports = {
  MOTIFS_CADENAS, MD_PAR_NUMERO, TYPES_ASSET, DOSSIER_DEFAUT, TXT_DEFAUT,
  normaliser, sectionCadenasse, slugNom, initiales, decouperTexte, decouperMarkdown, lireTableVoix,
  lister, voir, ajouter, modifier, ajouterSection, modifierSection, ajouterAsset, modifierAsset, retirerAsset, extraireVoix, importerVoix, importer,
  lireListe, lireFiche, lireSection, portrait, cli
};

if (require.main === module) {
  let code = 0;
  try { code = cli(process.argv.slice(2)); }
  catch (e) { process.stderr.write('personnages : ' + e.message + '\n'); code = e.code_sortie || 1; }
  finally { try { C.fermer(); } catch (e) { /* déjà fermée */ } }
  process.exitCode = code;
}
