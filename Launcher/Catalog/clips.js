// Les « clips » d'un article du catalogue : un article qui a un index.json avec clips[] (ex. Catalog/Characters/Animations/Library, 184 animations,
// construit par Outils/Animations/construire_catalogue.sh) se trie clip par clip. Pièce partagée : le Catalogue (tri) et Perfect Motion
// (atelier) lisent les mêmes clips ; le Catalogue est le SEUL à écrire leur statut (Proprietaire, 23 nov. 2026 : trier = le Catalogue).
//
//   clipsDe(dir)            -> null (pas d'index : l'article se trie comme un tout) ou [{ fichier, nom, source, images }] (fichiers présents seulement)
//   statutsClips(dir)       -> { <fichier>: { statut, quand, qui, historique[] } }  (fiche.json, champ « clips »)
//   poserStatutClip(dir, fichier, statut, qui)  -> { de, a } ; écrit fiche.json (historique gardé, 50 derniers) ; états : FICHE de etats.js
// Une demande de correction ne s'écrit jamais ici : c'est une tâche liée au fichier (noyau/objets.js).
'use strict';
const fs = require('fs');
const path = require('path');
const ET = require('../../Tools/Workshop/Core/etats.js');
const FI = ET.FICHE;

const posix = p => String(p).split(path.sep).join('/');
const joli = s => String(s || '').replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
function lireJson(f) { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')); }
function ecrireJson(f, o) { const t = JSON.stringify(o, null, 2) + '\n'; fs.writeFileSync(f + '.tmp', t, 'utf8'); fs.renameSync(f + '.tmp', f); }

function clipsDe(dir) {
  let ix; try { ix = lireJson(path.join(dir, 'index.json')); } catch (e) { return null; }
  if (!ix || !Array.isArray(ix.clips)) return null;
  return ix.clips.map(c => ({ fichier: posix(String(c.fichier || '')), nom: c.clip || joli(path.basename(String(c.fichier || ''))), source: c.source || '', images: c.images || null }))
    .filter(c => c.fichier && !c.fichier.split('/').includes('..') && fs.existsSync(path.join(dir, c.fichier)));
}
function statutsClips(dir) {
  try { const f = lireJson(require('./catalogue.js').fichePath(dir)); return (f.clips && typeof f.clips === 'object') ? f.clips : {}; } catch (e) { return {}; }
}
function poserStatutClip(dir, fichier, statut, qui) {
  if (!FI.connu(statut)) throw Object.assign(new Error('statut inconnu : ' + statut + ' (' + FI.codes.join(', ') + ')'), { statut: 400 });
  const ff = require('./catalogue.js').fichePath(dir), fiche = lireJson(ff);
  fiche.clips = (fiche.clips && typeof fiche.clips === 'object') ? fiche.clips : {};
  const avant = fiche.clips[fichier] || {}, de = FI.connu(avant.statut) ? avant.statut : FI.A_VALIDER, quand = new Date().toISOString();
  const h = Array.isArray(avant.historique) ? avant.historique.slice(-49) : [];
  h.push({ quand, qui: qui || 'proprietaire', de, a: statut });
  fiche.clips[fichier] = { statut, quand, qui: qui || 'proprietaire', historique: h };
  ecrireJson(ff, fiche);
  return { de, a: statut };
}

module.exports = { clipsDe, statutsClips, poserStatutClip, joli };
