// Licence de chaque fichier audio du Catalogue : audit des instructions JAP-53, lot 2 (complément), 4 déc. 2026.
// Source : le profil du spécialiste du son (« Aucune vraie marque ni musique sous droits : seulement des sons originaux ou sous licence libre, avec la licence notée
// pour chaque fichier »). La partie vérifiable : chaque fichier audio du catalogue appartient à un article dont la fiche.json porte une licence notée.
// Lecture seule : ne corrige aucune fiche.
// Fichiers lus : les fichiers audio SUIVIS PAR GIT (wav, mp3, ogg, flac, m4a, aif, aiff) sous Catalog/Sounds/, Catalog/Music/ et Catalog/Characters/Voices/, hors dossiers Pack/
// (ignorés par git). Pour chacun, la fiche.json la plus proche en remontant les dossiers, jusqu'à la racine de la catégorie (Catalog/Sounds/ comprise).
// Trois états :
//   problème       : pas de fiche.json, fiche illisible, ou champ « licence » absent ou vide (fait échouer : code 1) ;
//   non confirmée  : la licence commence par « à vérifier » ou contient « inconnue » (sans casse ni accents) : listée à part, ne fait pas échouer ;
//   ok             : une licence notée (le texte n'est pas jugé : qu'elle soit vraiment libre reste du jugement).
// Aussi utilisé par verif-gardes.js (règle « licence » : un fichier audio AJOUTÉ dont l'article n'a pas de licence notée).
//   node Tools/Workshop/Core/verif-licences.js [--racine <Grok_Engine>] [--json]
//   Code de sortie : 0 = aucun problème (des « non confirmées » possibles) ; 1 = au moins un problème ; 2 = usage (ou racine illisible).
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const RACINE = require('./chemins.js').ENGINE;
// Les voix (ex-Catalogue/Sons/Voix) vivent dans Catalog/Characters/Voices depuis la migration du 13 déc. 2026 : même règle.
const CATEGORIES = ['Catalog/Sounds', 'Catalog/Music', 'Catalog/Characters/Voices'];
const AUDIO = /\.(wav|mp3|ogg|flac|m4a|aif|aiff)$/i;
const MAX_LIGNES = 30;

const plat = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const categorieDe = p => CATEGORIES.find(c => p.startsWith(c + '/')) || null;
const dansPack = p => p.split('/').slice(0, -1).some(s => s.toLowerCase() === 'pack');
// Chemin relatif (séparateurs /) : un fichier audio du catalogue du son, hors Pack/ ?
const estAudioCatalogue = p => AUDIO.test(p) && !!categorieDe(p) && !dansPack(p);

// Valeur du champ licence -> 'ok' | 'non-confirmee' | 'vide'.
function etatLicence(v) {
  if (v === undefined || v === null) return 'vide';
  const t = typeof v === 'string' ? v : JSON.stringify(v);
  const p = plat(t.replace(/^["'\s]+|["'\s]+$/g, ''));
  if (!p || p === '{}' || p === '[]') return 'vide';
  if (p.startsWith('a verifier') || p.includes('inconnue')) return 'non-confirmee';
  return 'ok';
}

// Fiche la plus proche d'un fichier audio (chemin relatif à racine). cache : Map dossier -> résultat de lecture.
// -> { etat: 'ok'|'non-confirmee'|'vide'|'sans-fiche'|'illisible', fiche (chemin relatif ou null), article (dossier), licence }
function licenceDe(racine, p, cache) {
  cache = cache || new Map();
  const cat = categorieDe(p);
  let d = path.posix.dirname(p);
  while (cat && (d === cat || d.startsWith(cat + '/'))) {
    if (!cache.has(d)) {
      const f = path.join(racine, d, 'fiche.json');
      let r = null;
      if (fs.existsSync(f)) {
        try { const j = JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')); r = { etat: etatLicence(j && j.licence), licence: j && j.licence }; }
        catch (e) { r = { etat: 'illisible', licence: undefined }; }
      }
      cache.set(d, r);
    }
    const r = cache.get(d);
    if (r) return { etat: r.etat, fiche: d + '/fiche.json', article: d, licence: r.licence };
    d = path.posix.dirname(d);
  }
  return { etat: 'sans-fiche', fiche: null, article: path.posix.dirname(p), licence: undefined };
}
const estProbleme = etat => etat === 'vide' || etat === 'sans-fiche' || etat === 'illisible';
const RAISONS = { 'sans-fiche': 'aucune fiche.json dans le dossier ni au-dessus', illisible: 'fiche.json illisible (JSON)', vide: 'champ « licence » absent ou vide' };

// -> { racine, fichiers, ok, nonConfirmees, problemes, articles: [{ article, fiche, etat, licence, fichiers: [chemins] }] }
function verifier(racine) {
  racine = path.resolve(racine || RACINE);
  const sortie = execFileSync('git', ['-C', racine, '-c', 'core.quotePath=false', 'ls-files', '-z', '--', ...CATEGORIES],
    { encoding: 'utf8', windowsHide: true, timeout: 30000, maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'pipe'] });
  const cache = new Map(), parArticle = new Map();
  const r = { racine, fichiers: 0, ok: 0, nonConfirmees: 0, problemes: 0, articles: [] };
  for (const p of sortie.split('\0').filter(Boolean).filter(estAudioCatalogue).sort()) {
    const l = licenceDe(racine, p, cache);
    r.fichiers++;
    if (l.etat === 'ok') r.ok++; else if (l.etat === 'non-confirmee') r.nonConfirmees++; else r.problemes++;
    const k = l.etat + '\0' + l.article;
    if (!parArticle.has(k)) { parArticle.set(k, { article: l.article, fiche: l.fiche, etat: l.etat, licence: l.licence, fichiers: [] }); r.articles.push(parArticle.get(k)); }
    parArticle.get(k).fichiers.push(p);
  }
  return r;
}

// Rapport texte, jamais plus de MAX_LIGNES lignes : totaux, problèmes par article, puis les non confirmées.
function rapport(r) {
  const L = ['Licences du son (' + CATEGORIES.join(', ') + ') : ' + r.fichiers + ' fichier(s) audio suivi(s) ; ' + r.ok + ' ok ; '
    + r.nonConfirmees + ' non confirmée(s) (« à vérifier ») ; ' + r.problemes + ' problème(s).'];
  const pb = r.articles.filter(a => estProbleme(a.etat)), nc = r.articles.filter(a => a.etat === 'non-confirmee');
  const court = s => { const t = typeof s === 'string' ? s : JSON.stringify(s); return t.length > 70 ? t.slice(0, 69) + '…' : t; };
  const blocs = [];
  if (pb.length) blocs.push(['Problèmes (licence à noter dans la fiche de l\'article) :', pb.map(a => '  ' + a.article + ' : ' + a.fichiers.length + ' fichier(s) ; ' + RAISONS[a.etat])]);
  if (nc.length) blocs.push(['Non confirmées (ne font pas échouer) :', nc.map(a => '  ' + a.article + ' : ' + a.fichiers.length + ' fichier(s) ; « ' + court(a.licence) + ' »')]);
  // Place : les problèmes d'abord ; les non confirmées prennent ce qui reste (au moins 3 lignes si elles existent).
  let reste = MAX_LIGNES - L.length;
  blocs.forEach(([titre, lignes], i) => {
    const garde = i === 0 && blocs.length > 1 ? Math.min(blocs[1][1].length, 3) + 1 : 0;
    const place = reste - 1 - garde; if (place < 1) return;
    L.push(titre);
    if (lignes.length <= place) L.push(...lignes);
    else { L.push(...lignes.slice(0, place - 1)); L.push('  … et ' + (lignes.length - place + 1) + ' autre(s) article(s) (--json pour tout).'); }
    reste = MAX_LIGNES - L.length;
  });
  return L;
}

module.exports = { verifier, rapport, licenceDe, etatLicence, estAudioCatalogue, estProbleme, RAISONS, CATEGORIES };

if (require.main === module) {
  const a = process.argv.slice(2);
  let racine = RACINE, json = false;
  const usage = m => { console.error((m ? m + '\n' : '') + 'usage : verif-licences.js [--racine <Grok_Engine>] [--json]'); process.exit(2); };
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '--racine') { if (a[i + 1] === undefined) usage(); racine = a[++i]; }
    else if (a[i] === '--json') json = true;
    else usage('option inconnue : ' + a[i]);
  }
  if (!fs.existsSync(racine)) usage('introuvable : ' + racine);
  let r;
  try { r = verifier(racine); } catch (e) { usage('lecture git impossible dans ' + racine + ' (' + String(e.message).split('\n')[0].slice(0, 120) + ')'); }
  if (json) console.log(JSON.stringify(r, null, 1));
  else for (const l of rapport(r)) console.log(l);
  process.exit(r.problemes ? 1 : 0);
}
