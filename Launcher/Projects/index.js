'use strict';
const fs = require('node:fs'), path = require('node:path');
const { ENGINE, CONFIG } = require('../Storage/chemins.js');
const currentSeed=require('../Storage/studio').resoudre(ENGINE,'Databases/projets.json');
const formerSeed=path.join(ENGINE,'Database','projets.json');
const configuredSeed=CONFIG.projets&&require('../Storage/studio').resoudre(ENGINE,CONFIG.projets);
const SEED_DEFAUT=configuredSeed&&configuredSeed!==formerSeed ? configuredSeed :
  fs.existsSync(currentSeed)||!fs.existsSync(formerSeed) ? currentSeed : formerSeed;
const CLE = /^[a-z0-9][a-z0-9-]*$/;
const CHAMPS = ['cle', 'nom', 'dossier', 'depot_git', 'charge', 'commande_tests', 'commande_lancer', 'public', 'alias', 'port', 'jalons', 'vision'];

// Installation sans fichier de projets : un seul projet, la racine du dépôt. Un fichier donné explicitement (GROK_PROJETS) qui manque reste une erreur.
const PROJET_UNIQUE = { format: 1, projets: [{ cle: 'workshop', nom: 'Workshop', dossier: '.' }] };
function fichierSeed() { return path.resolve(process.env.GROK_PROJETS || SEED_DEFAUT); }
const texte = v => v === undefined || v === null || String(v).trim() === '' ? null : String(v).trim();

// Semence -> lignes de la table (valeurs SQL). Une semence illisible est une erreur claire : la base ne s'ouvre pas en silence sans projets.
function lireSeed(f) {
  f = f || fichierSeed();
  let o;
  try { o = JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')); }
  catch (e) {
    if (e.code === 'ENOENT' && !process.env.GROK_PROJETS) o = PROJET_UNIQUE;
    else throw Object.assign(new Error('projets : semence illisible (' + f + ') : ' + e.message), { code_sortie: 1, statut: 500 });
  }
  const L = Array.isArray(o && o.projets) ? o.projets : [];
  const vus = new Map();
  return L.map(p => {
    const cle = String(p && p.cle || '').trim().toLowerCase();
    if (!CLE.test(cle)) throw Object.assign(new Error('projets : clé invalide dans ' + f + ' : « ' + cle + ' »'), { code_sortie: 1, statut: 500 });
    const alias = [...new Set((Array.isArray(p.alias) ? p.alias : []).map(a => String(a).trim().toLowerCase()).filter(a => CLE.test(a) && a !== cle))];
    for (const k of [cle, ...alias]) {
      if (vus.has(k)) throw Object.assign(new Error('projets : « ' + k + ' » vient deux fois dans ' + f), { code_sortie: 1, statut: 500 });
      vus.set(k, cle);
    }
    return { cle, nom: texte(p.nom) || cle, dossier: texte(p.dossier), depot_git: texte(p.depot_git), charge: texte(p.charge),
      commande_tests: texte(p.commande_tests), commande_lancer: texte(p.commande_lancer), public: p.public ? 1 : 0,
      alias: JSON.stringify(alias), port: Number.isInteger(p.port) ? p.port : null, jalons: texte(p.jalons), vision: texte(p.vision) };
  });
}

module.exports = { ENGINE, SEED_DEFAUT, CLE, CHAMPS, texte, fichierSeed, lireSeed };
