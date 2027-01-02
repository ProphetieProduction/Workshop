// Lint d'un texte PUBLIC avant de le soumettre (post, README, page).
// Le programme ne connaît que des motifs génériques (montants, offres, clés et jetons). Les termes propres à une installation
// (lieux, langues, noms) sont dans sa config : Database/Taches/verif-public.json (hors git), réglage « verif-public » lu par chemins.js.
// Sans config : aucune liste. Lecture seule : ne modifie rien.
// Règles (ligne par ligne ; numéro de ligne, règle, extrait court ; une clé n'est jamais recopiée) :
//   montant : un nombre suivi ou précédé de $, €, USD, CAD, EUR, « dollars », « euros », k$, M$.
//   offre   : « code promo », « promo code », « coupon », « rabais », « % off », « discount », « offre spéciale ».
//   secret  : clé, jeton, URL de webhook : les motifs de verif-gardes.js (secretsDansLigne), un seul endroit.
//   lieu    : les termes « lieux » de la config (sans casse ni accents) : trouvaille à relire, pas une faute (le code de sortie la compte quand même).
//   nom     : les termes « noms » de la config, et chaque ligne de .keys/interdits-public.txt (racine du dépôt, hors git ; une expression par
//             ligne, # = commentaire), sans casse ni accents. Aucune liste : dit « liste locale absente : noms de personnes non vérifiés »,
//             sans échouer. Les listes ne sont jamais affichées.
// Pas vérifié (reste du jugement) : vraies marques ou noms de missions dans la fiction, tout ce qui n'est pas un motif.
'use strict';
const fs = require('fs');
const path = require('path');
const { secretsDansLigne } = require('./verif-gardes.js');

const RACINE = require('./chemins.js').ENGINE;
const LISTE = path.join('.keys', 'interdits-public.txt');
const NON_VERIFIE = 'vraies marques ou noms de missions dans la fiction, tout ce qui n\'est pas un motif';
// Termes de l'installation : { lieux: [...], noms: [...] } ; programme seul : listes vides.
const TERMES = (() => { const t = require('./chemins.js').reglage('verif-public', {}); return { lieux: Array.isArray(t.lieux) ? t.lieux : [], noms: Array.isArray(t.noms) ? t.noms : [] }; })();

// Minuscules sans accents, MÊME LONGUEUR que l'original (un caractère pour un) : les positions trouvées servent à l'extrait.
const plat = s => Array.from(String(s), c => { const p = c.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); return p.length === 1 ? p : c; }).join('');
const echapper = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const mot = src => new RegExp('(?<![a-z0-9])(?:' + src + ')(?![a-z0-9])', 'g');

const NUM = '\\d+(?:[ \\u00a0\\u202f.,]\\d{3})*(?:[.,]\\d+)?';
// Montants : lus sur le texte aplati (minuscules) ; le nombre ne doit pas être collé à une lettre ou un chiffre avant.
const MONTANTS = [
  new RegExp('(?:\\$|€|(?<![a-z0-9])(?:usd|cad|eur)) ?' + NUM, 'g'),
  new RegExp('(?<![a-z0-9.,])' + NUM + ' ?(?:[km]\\$|\\$|€|(?:usd|cad|eur|dollars?|euros?)(?![a-z0-9]))', 'g'),
];
const OFFRES = [mot('codes? promo|promo ?codes?|coupons?|rabais|discounts?|offres? speciales?'), /%\s*off(?![a-z0-9])/g];
// Un terme de config est pris tel quel (regex, sans casse ni accents, mot entier) ; les drapeaux ne sont pas permis dans la chaîne.
const termeRe = t => { const e = plat(String(t).trim()); return e ? mot(e) : null; };
const LIEUX = TERMES.lieux.map(termeRe).filter(Boolean);
const NOMS_CONFIG = TERMES.noms.map((t, i) => ({ n: 'config ' + (i + 1), re: termeRe(t) })).filter(x => x.re);
const REGLES = { montant: 'montant', offre: 'offre ou code', secret: 'clé ou jeton', lieu: 'lieu ou langue (sauf demande explicite : à relire)', nom: 'nom de la liste locale' };

function extrait(l, i, n) {
  const a = Math.max(0, i - 25), b = Math.min(l.length, i + n + 25);
  return (a ? '…' : '') + l.slice(a, b).trim() + (b < l.length ? '…' : '');
}

// Liste locale : -> null (absente) ou [{ n (numéro de ligne), re }]. Le texte des entrées ne sort jamais d'ici.
function lireInterdits(racine) {
  const f = path.join(racine || RACINE, LISTE);
  let t = null, absente = false; try { t = fs.readFileSync(f, 'utf8'); } catch (e) { absente = true; }
  const out = [];
  String(t || '').replace(/^﻿/, '').split(/\r?\n/).forEach((l, i) => { const e = plat(l.trim()); if (e && !e.startsWith('#')) out.push({ n: i + 1, re: mot(echapper(e).replace(/\s+/g, '\\s+')) }); });
  if (absente && !NOMS_CONFIG.length) return null;
  return NOMS_CONFIG.concat(out);
}

// -> [{ ligne, regle, detail, extrait }] pour un texte. interdits : sortie de lireInterdits (null = liste absente).
function verifierTexte(texte, interdits) {
  const out = [];
  String(texte).replace(/^﻿/, '').split(/\r?\n/).forEach((l, i) => {
    const p = plat(l), ligne = i + 1;
    const chercher = (regle, liste, detail) => { for (const re of liste) for (const m of p.matchAll(re)) out.push({ ligne, regle, detail: detail || REGLES[regle], extrait: extrait(l, m.index, m[0].length) }); };
    chercher('montant', MONTANTS);
    chercher('offre', OFFRES);
    for (const s of secretsDansLigne(l)) out.push({ ligne, regle: 'secret', detail: s, extrait: '(masqué)' });
    chercher('lieu', LIEUX);
    for (const e of interdits || []) chercher('nom', [e.re], REGLES.nom + ' (entrée ' + e.n + ')');
  });
  return out;
}

function fichiersDe(cibles) {
  const out = [];
  const voir = (p, explicite) => {
    const s = fs.statSync(p);
    if (s.isDirectory()) { for (const f of fs.readdirSync(p).sort()) if (!/^(\.|node_modules$)/.test(f)) voir(path.join(p, f), false); }
    else if (explicite || /\.(md|txt)$/i.test(p)) out.push(p);
  };
  for (const c of cibles) voir(c, true);
  return out;
}

// cibles : chemins (fichier ou dossier) ; '-' = opt.stdin (texte). -> { fichiers, trouvailles: [{ fichier, ligne, regle, detail, extrait }], listeLocale, nonVerifie }
function verifier(cibles, opt) {
  opt = opt || {};
  const interdits = lireInterdits(opt.racine);
  const trouvailles = []; let fichiers = 0;
  const lire = (nom, texte) => { fichiers++; for (const t of verifierTexte(texte, interdits)) trouvailles.push(Object.assign({ fichier: nom }, t)); };
  for (const c of cibles) {
    if (c === '-') lire('(entrée standard)', opt.stdin || '');
    else for (const f of fichiersDe([c])) lire(f, fs.readFileSync(f, 'utf8'));
  }
  const listeLocale = interdits ? { etat: 'lue', entrees: interdits.length } : { etat: 'absente', message: 'liste locale absente : noms de personnes non vérifiés' };
  return { fichiers, trouvailles, listeLocale, nonVerifie: NON_VERIFIE };
}

module.exports = { verifier, verifierTexte, lireInterdits, plat, REGLES, TERMES };

if (require.main === module) {
  const a = process.argv.slice(2);
  let racine = RACINE, json = false; const cibles = [];
  const usage = m => { console.error((m ? m + '\n' : '') + 'usage : verif-public.js [--racine <dir>] [--json] <fichier.md|.txt|dossier|-> ...'); process.exit(2); };
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '--racine') { if (a[i + 1] === undefined) usage(); racine = a[++i]; }
    else if (a[i] === '--json') json = true;
    else if (a[i].startsWith('--')) usage('option inconnue : ' + a[i]);
    else cibles.push(a[i]);
  }
  if (!cibles.length) usage();
  for (const c of cibles) if (c !== '-' && !fs.existsSync(c)) usage('introuvable : ' + c);
  const r = verifier(cibles, { racine, stdin: cibles.includes('-') ? fs.readFileSync(0, 'utf8') : '' });
  if (json) console.log(JSON.stringify(r, null, 1));
  else {
    for (const t of r.trouvailles) console.log(t.fichier + ':' + t.ligne + '  ' + t.detail + '  ' + t.extrait);
    if (r.listeLocale.etat === 'absente') console.log(r.listeLocale.message + ' (' + LISTE.replace(/\\/g, '/') + ').');
    console.log(r.trouvailles.length + ' trouvaille(s) dans ' + r.fichiers + ' texte(s). Non vérifié, à juger : ' + r.nonVerifie + '.');
  }
  process.exit(r.trouvailles.length ? 1 : 0);
}
