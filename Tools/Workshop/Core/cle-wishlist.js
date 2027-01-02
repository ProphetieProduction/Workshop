// Clé stable d'un souhait de WISHLIST.md et résolution de l'ancien journal des gestes de Proprietaire (import unique, importer-taches.js).
// UNE seule formule, partagée par l'Accueil du Workshop (accueil/serveur.js, TRI.cle), la liste de tâches et importer-taches.js.
// Lecture seule : ce module n'écrit rien.
//
// Clé v2 (20 nov. 2026, après le lot 2 du spécialiste des archives qui a déplacé les souhaits entre sections) :
//   1. l'id propre du souhait, en tête du texte : P1.2a, W-123, CAM-32, CAPY-18 (toute forme « LETTRES-chiffres »)
//   2. sinon « t » + 10 hex de sha1(texte normalisé), SANS la section : un déplacement de section ne change plus la clé.
//   Texte normalisé : NFC, minuscules, blancs réduits à une espace, sans espace au bout.
// Clé v1 (7f57dae, gardée pour lire les anciennes entrées) : id P…, sinon « h » + 10 hex de sha1(section | texte).
//
// Résolution d'une entrée du journal (jamais réécrit) vers un souhait ACTUEL, dans l'ordre :
//   cle_v2 de l'entrée → id de l'entrée s'il est propre → id propre lu en tête du titre
//   → ancien hash recalculé (section de l'entrée + texte actuel) → titre normalisé (égal, ou début si le titre était coupé « … »).
//   Une seule correspondance : résolue. Plusieurs : ambiguë. Aucune : archivée si le marqueur du spécialiste des archives dit que
//   le geste (valider, jeter) a déjà sorti le souhait de la wishlist, sinon introuvable (rapportée comme ambiguë).
//   Une entrée ambiguë ou introuvable ne s'applique JAMAIS à une carte.
'use strict';
const crypto = require('crypto');

const RE_ID_PROPRE = /^(P\d+(?:\.[0-9A-Za-z]+)?|[A-Z]{1,8}-\d+[a-z]?)(?=[\s:,;.)]|$)/;
const RE_H_V1 = /^h[0-9a-f]{10}$/;
const sha10 = s => crypto.createHash('sha1').update(s).digest('hex').slice(0, 10);
const norm = s => String(s == null ? '' : s).normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
const sansCoupe = s => { const t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); const c = /(…|\.\.\.)$/.test(t); return { t: norm(t.replace(/(…|\.\.\.)$/, '')), coupe: c }; };

function idPropre(texte) { const m = RE_ID_PROPRE.exec(String(texte || '').trim()); return m ? m[1] : ''; }
// Clé v2 : id propre, sinon hash du texte seul.
function cle(item) { const id = (item && item.id) || idPropre(item && item.texte); return id ? String(id) : 't' + sha10(norm(item && item.texte)); }
// Clé v1 (ancienne) : celle des entrées écrites avant ce correctif.
function cleV1(item, section) {
  if (item && item.id) return String(item.id);
  return 'h' + sha10(String(section || '').trim().toLowerCase() + '|' + String((item && item.texte) || '').replace(/\s+/g, ' ').trim().toLowerCase());
}
// Section « À valider par Proprietaire » (numérotée ou non, ## ou ###).
const estAValider = titre => /^(\d+\.\s*)?à valider par proprietaire\b/i.test(String(titre || '').trim());
const titreSansNumero = titre => norm(String(titre || '').replace(/^\d+(\.\d+)*\.?\s+/, ''));

// Index des souhaits actuels. items : [{ cle, texte, section, ... }] (cle = clé v2).
function indexer(items) {
  const parCle = new Map(), v1 = new Map();
  for (const i of items) { const k = i.cle || cle(i); (parCle.get(k) || parCle.set(k, []).get(k)).push(i); }
  const normes = items.map(i => [norm(i.texte), i]);
  const absorbes = new Map(); // id absorbé (sous-note « Absorbe W-267 … » du lot 2) -> clé du souhait qui l'absorbe
  for (const i of items) for (const l of (i.notes || i.lignes || i.lines || [])) { const m = /^\s*(?:-\s*)?Absorbe\s+([A-Z]{1,8}-\d+[a-z]?|P\d+(?:\.[0-9A-Za-z]+)?)/.exec(String(l)); if (m && !absorbes.has(m[1])) absorbes.set(m[1], i.cle || cle(i)); }
  return {
    items, parCle, absorbes, doublons: [...parCle].filter(([, l]) => l.length > 1).map(([k]) => k),
    ancien(section, h) { // ancien hash recalculé avec la section notée dans l'entrée
      const s = String(section || '').trim().toLowerCase(); let m = v1.get(s);
      if (!m) { m = new Map(); for (const i of items) { const k = cleV1({ texte: i.texte }, section); (m.get(k) || m.set(k, []).get(k)).push(i); } v1.set(s, m); }
      return m.get(h) || [];
    },
    parTitre(titre) {
      const { t, coupe } = sansCoupe(titre); if (t.length < 12) return [];
      return normes.filter(([n]) => n === t || (coupe && n.startsWith(t))).map(([, i]) => i);
    },
  };
}
// Une entrée → { statut: 'resolue'|'ambigue'|'introuvable', item, via, raison }
function resoudreEntree(X, e) {
  const essais = [];
  if (e.cle_v2) essais.push(['cle_v2', () => X.parCle.get(String(e.cle_v2)) || []]);
  if (e.id && !RE_H_V1.test(e.id)) essais.push(['id', () => X.parCle.get(String(e.id)) || []]);
  const idT = idPropre(e.titre); if (idT && idT !== e.id) essais.push(['id du titre', () => X.parCle.get(idT) || []]);
  if (e.id && RE_H_V1.test(e.id) && e.section) essais.push(['ancien hash', () => X.ancien(e.section, e.id)]);
  essais.push(['titre', () => X.parTitre(e.titre)]);
  for (const [via, f] of essais) {
    const l = f(); if (!l.length) continue;
    if (l.length === 1) return { statut: 'resolue', item: l[0], via };
    return { statut: 'ambigue', via, raison: l.length + ' souhaits correspondent (' + via + ') : ' + l.slice(0, 3).map(i => i.cle).join(', ') };
  }
  const ab = X.absorbes.get(idT) || X.absorbes.get(e.id);
  if (ab) return { statut: 'introuvable', absorbe_par: ab, raison: 'fusionné dans ' + ab + ' (sous-note « Absorbe ») : la décision ne passe pas seule au souhait qui l\'absorbe, à revoir par Proprietaire' };
  return { statut: 'introuvable', raison: 'aucun souhait actuel ne correspond (id ' + (e.cle_v2 || e.id || '?') + ')' };
}
// n des gestes valider/jeter déjà reportés par le responsable des archives (souhait sorti de la wishlist) et pas défaits.
function sortisParMarqueur(marqueur) {
  const A = (marqueur && Array.isArray(marqueur.appliquees)) ? marqueur.appliquees : [];
  const defaits = new Set(A.filter(a => a.action === 'annuler' && a.cible).map(a => +a.cible));
  return new Set(A.filter(a => (a.action === 'valider' || a.action === 'jeter') && !a.annulee_par && !defaits.has(+a.n)).map(a => +a.n));
}
// Journal complet → état. entrees : journal ; items : souhaits actuels (avec cle v2) ; marqueur : facultatif.
function resoudreJournal(entrees, items, marqueur) {
  const X = indexer(items), sortis = sortisParMarqueur(marqueur);
  const annulees = new Map(), decisions = new Map(), parN = new Map(), ambigues = [], comptes = { resolues: 0, archivees: 0, ambigues: 0, annulees: 0 }, via = {};
  for (const e of entrees) if (e && e.action === 'annuler' && e.annule) annulees.set(+e.annule, e.n);
  for (const e of entrees) {
    if (!e || e.action === 'annuler' || !e.n) continue;
    if (annulees.has(+e.n)) { comptes.annulees++; parN.set(+e.n, { statut: 'annulee' }); continue; }
    let r = resoudreEntree(X, e);
    if (r.statut === 'resolue' && X.doublons.includes(r.item.cle)) r = { statut: 'ambigue', via: r.via, raison: 'id ' + r.item.cle + ' en double dans la wishlist' };
    if (r.statut === 'introuvable' && sortis.has(+e.n)) r = { statut: 'archivee', raison: 'déjà sorti de la wishlist (marqueur)' };
    parN.set(+e.n, { statut: r.statut, cle: r.item ? r.item.cle : null, via: r.via || '', raison: r.raison || '' });
    if (r.statut === 'resolue') { decisions.set(r.item.cle, e); comptes.resolues++; via[r.via] = (via[r.via] || 0) + 1; }
    else if (r.statut === 'archivee') comptes.archivees++;
    else { comptes.ambigues++; ambigues.push({ n: e.n, action: e.action, id: e.id, titre: e.titre, section: e.section, statut: r.statut, raison: r.raison, absorbe_par: r.absorbe_par || '' }); }
  }
  return { annulees, decisions, parN, ambigues, comptes, via, doublons: X.doublons };
}
// Section actuelle sûre pour remettre un souhait dont la section d'origine n'existe plus.
//   sections : titres actuels ; voisinsTrouves : sections actuelles des voisins d'origine retrouvés.
//   → { section, via } ou null
function sectionDeRepli(origineSection, sections, voisinsTrouves) {
  if (sections.includes(origineSection)) return { section: origineSection, via: 'section d\'origine' };
  const memeNom = sections.filter(s => titreSansNumero(s) === titreSansNumero(origineSection));
  if (memeNom.length === 1) return { section: memeNom[0], via: 'même titre, numéro changé' };
  const v = [...new Set(voisinsTrouves.filter(Boolean))];
  if (v.length === 1) return { section: v[0], via: 'section actuelle de ses voisins d\'origine' };
  const av = sections.filter(estAValider);
  if (av.length >= 1) return { section: av[0], via: 'repli : « ' + av[0] + ' »' };
  return null;
}
module.exports = { cle, cleV1, idPropre, norm, estAValider, titreSansNumero, indexer, resoudreEntree, resoudreJournal, sortisParMarqueur, sectionDeRepli, RE_ID_PROPRE };
