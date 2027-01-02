// WISHLIST.md <-> base de tâches (fondation BD, étape 3, 21 nov. 2026). Fonctions pures : rien n'est lu ni écrit ici.
//   decouper(md)   : sépare le texte hors tâches (gabarit, gardé tel quel) des blocs de tâches (ligne « - [ ] » + sous-lignes indentées).
//   rendre(g, tl)  : remet chaque tâche à sa place dans le gabarit. Juste après l'import, le résultat est identique octet pour octet.
// Mêmes règles de lecture que le parseur de la liste de tâches (liste.js, parserWishlist) : une tâche est une ligne
// « - [ ] / [~] / [x] » en colonne 0 ; les lignes indentées qui la suivent lui appartiennent (sous-notes) ; « ## » = groupe,
// « ### » = section (sans « ### », la section est le groupe). « #### Atelier… » marque le projet opt.atelier jusqu'au prochain titre ;
// ailleurs, le projet du bloc est opt.projet (le projet du document). Aucun projet n'est connu ici par son nom (T-000759).
'use strict';

const RE_TACHE = /^-\s*\[([ xX~])\]\s*(.*)/;
const RE_SOUS = /^\s+\S/;
const MARQUE = '\u0001'; // ligne du gabarit « \u0001<id> » = emplacement d'une tâche (jamais dans un vrai texte)
const SECTION_NOUVELLES = 'Nouvelles demandes (taches.db)';
const SECTION_JETES = 'Jetés par Proprietaire (taches.db)';
const ENTETE = '> Fichier généré depuis taches.db : ne pas éditer à la main (' + require('./chemins.js').commande('Core/taches.js') + ' ajouter ...). Texte hors tâches : taches.js md --reprendre-texte --projet <projet> --qui ' + (require('./chemins.js').reglage('acteurs', {}).importeur || '<bot>') + '.';
const estEntete = l => l.startsWith('> Fichier généré depuis taches.db : ne pas éditer à la main'); // aussi l'ancienne ligne (avant T-000759)
function avecEntete(md) { if (md.split('\n').includes(ENTETE)) return md; if (md.split('\n').some(estEntete)) md = sansEntete(md); const i = md.indexOf('\n'); return i >= 0 ? md.slice(0, i + 1) + ENTETE + '\n' + md.slice(i + 1) : md + '\n' + ENTETE; }
function sansEntete(md) { return md.split('\n').filter(l => !estEntete(l)).join('\n'); }

function decouper(md, opt) {
  opt = opt || {};
  const lignes = String(md).split('\n');
  const gabarit = [], blocs = [];
  let groupe = '', section = '', atelier = false;
  for (let k = 0; k < lignes.length; k++) {
    const l = lignes[k]; let m;
    if (/^#{1,3}\s/.test(l)) {
      atelier = false;
      if ((m = /^##\s+(.*)/.exec(l)) && !l.startsWith('###')) { groupe = m[1].trim(); section = ''; }
      else if ((m = /^###\s+(.*)/.exec(l))) section = m[1].trim();
    } else if (/^####\s/.test(l)) atelier = /^####\s+Atelier\b/.test(l);
    if ((m = RE_TACHE.exec(l))) {
      const debut = l.length - m[2].length; // « - [ ] » + espaces
      const b = { rang: blocs.length, ligneNo: k + 1, marque: m[1], prefixe: l.slice(0, debut), ligne: l.slice(debut), sous: [],
        section: section || groupe || 'Général', groupe, projet: (atelier ? opt.atelier : opt.projet) || null };
      while (k + 1 < lignes.length && RE_SOUS.test(lignes[k + 1])) b.sous.push(lignes[++k]);
      blocs.push(b);
      gabarit.push(MARQUE + b.rang);
      continue;
    }
    gabarit.push(l);
  }
  return { gabarit: gabarit.join('\n'), blocs };
}
// Le gabarit stocké remplace « \u0001<rang> » par « \u0001<id> » (fait par l'import).
function gabaritAvecIds(gabarit, ids) { return gabarit.split('\n').map(l => (l[0] === MARQUE ? MARQUE + ids[+l.slice(1)] : l)).join('\n'); }

// ---------- Dates (America/Toronto) ----------
const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
function parties(d) {
  const p = {};
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(d).forEach(x => { p[x.type] = x.value; });
  return p;
}
function dateCourte(iso) { // « 2026-11-21 15:02 » (même forme que l'ancien « jeté par Proprietaire le » de la wishlist)
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}).*[+-]\d{2}:\d{2}$/.exec(String(iso || '')); // une heure déjà locale reste telle quelle
  if (m) return m[1] + ' ' + m[2] + ':' + m[3];
  const p = parties(iso ? new Date(iso) : new Date());
  return p.year + '-' + p.month + '-' + p.day + ' ' + p.hour + ':' + p.minute;
}
function dateLongue(iso) { // « 21 nov. 2026, 15 h 02 »
  const p = parties(iso ? new Date(iso) : new Date());
  return (+p.day) + ' ' + MOIS[+p.month - 1] + ' ' + p.year + ', ' + (+p.hour) + ' h ' + p.minute;
}
const Cap = s => String(s || '').split('-').map(x => x.charAt(0).toUpperCase() + x.slice(1)).join(' ');

// ---------- Rendu ----------
const ET = require('./etats.js');
const marqueDe = ET.MARQUE_WISHLIST.depuis; // en-cours, bloquee -> [~] ; finie, validee -> [x] ; sinon [ ] (etats.js)
// Ligne d'une tâche créée après l'import (pas de ligne d'origine) : « T-000123 titre [Nom du bot] ← Proprietaire, 21 nov. 2026, 15 h 02 »
function ligneConstruite(t) {
  return t.id + ' ' + t.titre + (t.destinataire ? ' [' + Cap(t.destinataire) + ']' : '') + ' ← ' + Cap(t.demandeur) + ', ' + dateLongue(t.cree);
}
function sousLignes(t) { return t.sous ? String(t.sous).split('\n') : []; }
function bloc(t) {
  const texte = t.ligne != null ? t.ligne : ligneConstruite(t);
  if (t.etat === 'jetee') return ['- ~~' + texte + '~~ — jeté par Proprietaire le ' + dateCourte(t.fin) + (t.note ? ' (' + t.note + ')' : '')].concat(sousLignes(t));
  if (t.etat === 'fusionnee') return ['- ~~' + texte + '~~ — fusionné dans ' + (t.parent || '?') + ' le ' + dateCourte(t.fin)].concat(sousLignes(t));
  // marque d'origine gardée si elle dit la même chose (ex. « X » majuscule)
  const m = t.marque && marqueDe(t.etat) === (t.marque === 'X' ? 'x' : t.marque) ? t.marque : marqueDe(t.etat);
  return [(t.prefixe ? t.prefixe.replace(/\[[ xX~]\]/, '[' + m + ']') : '- [' + m + '] ') + texte].concat(sousLignes(t));
}
// Fermées hors du flux : rendues barrées en bas du fichier, chacune dans sa section.
const FERMEES_BAS = { [ET.TACHE.JETEE]: SECTION_JETES, [ET.TACHE.FUSIONNEE]: 'Fusionnés (taches.db)' }; // ET.TACHE.MORTES, dans cet ordre
// Lignes générées en bas du fichier (jetées puis fusionnées). Même ordre stable : date de fin, puis rang d'arrivée.
function lignesFin(taches) {
  const out = [];
  for (const [etat, titre] of Object.entries(FERMEES_BAS)) {
    const l = taches.filter(t => t.etat === etat).sort((a, b) => (a.fin || '').localeCompare(b.fin || '') || a.n - b.n);
    if (l.length) out.push('', '### ' + titre, '', ...l.flatMap(bloc));
  }
  return out;
}
// taches : celles du document (champs de taches.js). Placées à leur emplacement du gabarit ; les autres (nouvelles, ou dont
// l'emplacement a disparu) après la dernière tâche placée de leur section, sinon dans « ### <section> » avant « ## Historique » ;
// jetées et fusionnées en bas. -> { lignes, ordre (ids des blocs rendus, dans l'ordre), fin (lignes du bas), nl (fin de fichier) }
function composer(gabarit, taches) {
  const parId = new Map(taches.map(t => [t.id, t]));
  const lignes = gabarit.split('\n');
  const places = new Set(lignes.filter(l => l[0] === MARQUE).map(l => l.slice(1)));
  const ouverte = t => !FERMEES_BAS[t.etat];
  const nouvelles = taches.filter(t => ouverte(t) && !places.has(t.id)).sort((a, b) => a.n - b.n);
  const derniere = new Map(); // section -> index de la dernière ligne-emplacement rendue
  lignes.forEach((l, i) => { if (l[0] === MARQUE) { const t = parId.get(l.slice(1)); if (t && ouverte(t)) derniere.set(t.section, i); } });
  const apres = new Map(), orphelines = new Map();
  for (const t of nouvelles) {
    const sec = t.section || SECTION_NOUVELLES;
    if (derniere.has(sec)) { const i = derniere.get(sec); (apres.get(i) || apres.set(i, []).get(i)).push(t); }
    else (orphelines.get(sec) || orphelines.set(sec, []).get(sec)).push(t);
  }
  const out = [], ordre = [];
  const poser = t => { out.push(...bloc(t)); ordre.push(t.id); };
  lignes.forEach((l, i) => {
    if (l[0] === MARQUE) { const t = parId.get(l.slice(1)); if (t && ouverte(t)) poser(t); }
    else out.push(l);
    for (const t of apres.get(i) || []) poser(t);
  });
  const nl = out.length > 0 && out[out.length - 1] === '';
  if (nl) out.pop();
  if (orphelines.size) {
    let h = out.findIndex(l => /^##\s+Historique\b/.test(l)); if (h < 0) h = out.length;
    const ajout = [], ids = [];
    for (const [sec, l] of orphelines) { ajout.push('### ' + sec, ''); for (const t of l) { ajout.push(...bloc(t)); ids.push(t.id); } ajout.push(''); }
    out.splice(h, 0, ...ajout);
    // ordre des blocs dans le fichier : ceux d'avant h, puis les orphelines, puis le reste
    const avant = out.slice(0, h).filter(x => RE_TACHE.test(x)).length;
    ordre.splice(avant, 0, ...ids);
  }
  return { lignes: out, ordre, fin: lignesFin(taches), nl };
}
function rendre(gabarit, taches) {
  const c = composer(gabarit, taches);
  return c.lignes.concat(c.fin, c.nl ? [''] : []).join('\n');
}

// Responsable : premier [Nom] de la ligne (hors passages barrés) -> « nom-du-bot » (minuscules, tirets) ; null si aucun.
function responsable(ligne) {
  const t = String(ligne || '').replace(/~~[^~]*~~/g, '');
  const m = /\[\s*([A-ZÀ-Ý][^\[\]]{0,80})\]/.exec(t); if (!m) return null;
  const premier = m[1].split(/\s*(?:\+|,|·|\(|\/|;|\bet\b)\s*/)[0].trim();
  if (!premier || /^à assigner/i.test(premier)) return null;
  return premier.toLowerCase().replace(/\s+/g, '-').slice(0, 40);
}
// Demandeur d'une ligne importée : proprietaire s'il est cité, sinon l'importeur de l'installation (<config>/acteurs.json : { "importeur": "<bot>" }, défaut « import »).
const demandeur = ligne => (/\bProprietaire\b/.test(String(ligne || '').replace(/~~[^~]*~~/g, '')) ? 'proprietaire' : (require('./chemins.js').reglage('acteurs', {}).importeur || 'import'));
const liensTaches = texte => [...new Set(String(texte || '').match(/\bTm[a-z0-9]{8,12}\b/g) || [])];

module.exports = { ENTETE, avecEntete, sansEntete, RE_TACHE, MARQUE, SECTION_NOUVELLES, SECTION_JETES, FERMEES_BAS, decouper, gabaritAvecIds, composer, rendre, lignesFin, bloc, marqueDe, ligneConstruite,
  dateCourte, dateLongue, Cap, responsable, demandeur, liensTaches };
