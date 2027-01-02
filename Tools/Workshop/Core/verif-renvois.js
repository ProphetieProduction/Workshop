// Vérifie les renvois des textes pour agents (audit poteto, 4 déc. 2026) : un chemin cité dans un texte (profils, skills, LISEZMOI, gabarits)
// doit exister ; un identifiant de règle (R-0001) doit exister dans le classeur, et un renvoi « ligne du <jour> <mois> » doit tomber
// sur la date d'une règle active du classeur (Database/Classeur/classeur.db : les règles ne vivent que là, 11 déc. 2026).
// Remplace la prose « vérifie que le fichier existe » par un contrôle. Lecture seule : ne modifie rien.
//   node Tools/Workshop/Core/verif-renvois.js [--racine <Grok_Engine>] [--json] <fichier.md|dossier> ...
//   Code de sortie : 0 = tout résout ; 1 = au moins un renvoi mort ; 2 = usage.
'use strict';
const fs = require('fs');
const path = require('path');

const RACINES = ['Sources', 'Workshop', 'Productions', 'Tools', 'Core', 'Integrations', 'Launcher', 'Archives', 'Plugins', '.keys', 'Regles', 'Outils', 'Catalog', 'Catalogue', 'Jeux', 'personnages'];
const MOIS = { janv: 1, 'févr': 2, fevr: 2, mars: 3, avr: 4, mai: 5, juin: 6, juil: 7, 'août': 8, aout: 8, sept: 9, oct: 10, nov: 11, 'déc': 12, dec: 12 };
const RE_CHEMIN = new RegExp('(?:^|[\\s`(«"\'])((?:' + RACINES.map(r => r.replace('.', '\\.')).join('|') + ')(?:[\\\\/][^\\s`)»"\',;:]+)+)', 'g');
const RE_LIGNE = /ligne du (\d{1,2})(?:er)? (janv|févr|fevr|mars|avr|mai|juin|juil|août|aout|sept|oct|nov|déc|dec)\.?/g;
const RE_REGLE = /\bR-\d{4}\b/g;

function fichiersDe(cibles) {
  const out = [];
  const voir = p => {
    const s = fs.statSync(p);
    if (s.isDirectory()) for (const f of fs.readdirSync(p)) voir(path.join(p, f));
    else if (/\.(md|txt|json)$/i.test(p)) out.push(p);
  };
  for (const c of cibles) voir(c);
  return out;
}
function nettoyer(c) { return c.replace(/[.\]]+$/, '').replace(/\\/g, '/').replace(/\/+$/, ''); }
const gabarit = c => /[<>*{}…]|\.\.\.|\bX\b|<bot>/.test(c);

// Règles du classeur, en lecture seule : ids connus et dates (M-J) des règles actives. null si la base est absente.
function reglesClasseur(racine) {
  const current=require('../../../Launcher/Storage/studio').resoudre(racine, 'Databases/Classeur/classeur.db');
  const f = process.env.GROK_CLASSEUR_DB || (fs.existsSync(current)?current:path.join(racine, 'Database', 'Classeur', 'classeur.db'));
  if (!fs.existsSync(f)) return null;
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(f, { readOnly: true });
  try {
    const ids = new Map(), dates = new Set();
    for (const r of db.prepare('SELECT id, date, etat FROM regles').all()) {
      ids.set(r.id, r.etat);
      if (r.etat === 'active') for (const m of String(r.date || '').matchAll(/\d{4}-(\d\d)-(\d\d)/g)) dates.add(Number(m[1]) + '-' + Number(m[2]));
    }
    return { ids, dates };
  } finally { db.close(); }
}

function verifier(racine, cibles) {
  const classeur = reglesClasseur(racine);
  const morts = [];
  let vus = 0;
  for (const f of fichiersDe(cibles)) {
    const lignes = fs.readFileSync(f, 'utf8').split('\n');
    lignes.forEach((l, i) => {
      if (/~~/.test(l)) return; // texte barré : déjà retiré
      const candidats = [];
      // Les liens Markdown sont relatifs à leur document. Traiter la cible
      // avant le texte libre, sinon (Core/...) devient un chemin à la racine.
      const texte = /\.md$/i.test(f) ? l.replace(/\]\((?:<([^>]+)>|([^\s()]+))\)/g, (_, angle, url) => {
        const lien = (angle || url).split(/[?#]/, 1)[0];
        if (!lien || /^[a-z][a-z0-9+.-]*:|^[\\/]/i.test(lien)) return ']';
        let cible;
        try { cible = decodeURIComponent(lien); }
        catch { cible = lien; }
        const rel = path.relative(racine, path.resolve(path.dirname(f), cible));
        if (rel && rel !== '..' && !rel.startsWith('..'+path.sep) && !path.isAbsolute(rel)) candidats.push(rel);
        return ']';
      }) : l;
      // Entre backticks, un chemin peut contenir des espaces (`Jeux/Sample Game/OUTILS.md`) ; hors backticks, il s'arrête à l'espace.
      const horsCode = texte.replace(/`([^`]+)`/g, (t, c) => { if (RACINES.some(r => c.startsWith(r + '/') || c.startsWith(r + '\\'))) candidats.push(c.split(' (')[0]); return ' '; })
        .replace(/"([^"]+)"/g, (t, c) => {
          if (!RACINES.some(r => c.startsWith(r + '/') || c.startsWith(r + '\\'))) return t;
          candidats.push(c);
          return ' ';
        });
      for (const m of horsCode.matchAll(RE_CHEMIN)) candidats.push(m[1]);
      for (const brut of candidats) {
        const c = nettoyer(brut);
        if (gabarit(c)) continue;
        vus++;
        if (!fs.existsSync(path.join(racine, c))) morts.push({ fichier: f, ligne: i + 1, type: 'chemin', renvoi: c });
      }
      if (!classeur) return;
      for (const m of l.matchAll(RE_REGLE)) {
        if (m[0] === 'R-0000') continue; // exemple d'usage
        vus++;
        if (!classeur.ids.has(m[0])) morts.push({ fichier: f, ligne: i + 1, type: 'regle', renvoi: m[0] });
        else if (classeur.ids.get(m[0]) === 'remplacee') morts.push({ fichier: f, ligne: i + 1, type: 'regle-remplacee', renvoi: m[0] });
      }
      for (const m of l.matchAll(RE_LIGNE)) {
        vus++;
        if (!classeur.dates.has(MOIS[m[2]] + '-' + Number(m[1]))) morts.push({ fichier: f, ligne: i + 1, type: 'ligne-regles', renvoi: m[0] });
      }
    });
  }
  return { vus, morts };
}

if (require.main === module) {
  const a = process.argv.slice(2);
  let racine = process.cwd(), json = false; const cibles = [];
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '--racine') racine = a[++i];
    else if (a[i] === '--json') json = true;
    else cibles.push(a[i]);
  }
  if (!cibles.length) { console.error('usage : verif-renvois.js [--racine <dir>] [--json] <fichier|dossier> ...'); process.exit(2); }
  const r = verifier(racine, cibles);
  if (json) console.log(JSON.stringify(r, null, 1));
  else {
    for (const m of r.morts) console.log(m.fichier + ':' + m.ligne + '  ' + m.type + '  ' + m.renvoi);
    console.log(r.vus + ' renvois lus, ' + r.morts.length + ' morts.');
  }
  process.exit(r.morts.length ? 1 : 0);
}
module.exports = { verifier, reglesClasseur };
