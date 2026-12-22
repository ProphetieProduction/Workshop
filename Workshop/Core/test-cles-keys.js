// Test des clés (T-000775) : le lieu unique des clés API est Grok_Engine\.keys\<NOM> (hors git, 16 nov. 2026). Échoue si :
//   (a) une valeur réellement présente dans .keys apparaît ailleurs : fichier suivi par git (dépôt et sous-modules), brief ou sortie de passe
//       sous %TEMP%\grok-passes, ou texte de taches.db / classeur.db (toutes les colonnes texte : historique, notes, details, questions…) ;
//   (b) un jeton de forme secrète apparaît dans ces mêmes lieux (détection de verif-gardes.js, réutilisée telle quelle, sans la modifier :
//       préfixe connu + 20 caractères ou plus, AKIA + 16, bloc de clé privée, URL complète de webhook Discord ou Slack, définition de la
//       variable du login Grok CLI avec une valeur). Une mention de nom, un gabarit (<…>, ..., xxxx) ou un avertissement ne compte pas.
// Valeurs de .keys comparées (en mémoire seulement) : fichiers d'une ligne nommés comme une variable (MESHY_API_KEY…) ; dans les JSON, les URL
// de webhook (et leur jeton) et les champs de clé ; dans les .ini, seulement les champs de clé et les valeurs de forme secrète (les réglages
// ordinaires peuvent exister dans un projet de jeu). Les README et autres textes d'explication de .keys sont ignorés.
// JAMAIS de valeur affichée : seulement l'emplacement (fichier:ligne, table.colonne#rowid) et le type.
//   node Workshop/Core/test-cles-keys.js        Code de sortie : 0 = vert ; 1 = au moins une fuite.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { ENGINE, DONNEES_DEFAUT } = require('./chemins.js');
const { secretsDansLigne } = require('./verif-gardes.js');

const KEYS = path.join(ENGINE, '.keys');
const PASSES = path.join(process.env.TEMP || os.tmpdir(), 'grok-passes');
const MIN = 12;           // une valeur plus courte n'est pas comparée (trop de faux positifs)
const TAILLE_MAX = 8 << 20;

// ---------- Valeurs de .keys (en mémoire) ----------
const CHAMP_CLE = /(key|token|secret|passw|pwd|webhook|bearer|auth)/i;
const WEBHOOK = /^https?:\/\/(?:[a-z0-9.-]*discord(?:app)?\.com\/api\/webhooks\/|hooks\.slack\.com\/services\/)/i;
const formeSecrete = v => secretsDansLigne(v).length > 0;
function valeursDe(f) {
  const nom = path.basename(f), ext = path.extname(nom).toLowerCase(), out = [];
  if (/^readme/i.test(nom) || ['.md', '.txt', '.html'].includes(ext)) return out;   // texte d'explication
  let t; try { t = fs.readFileSync(f, 'utf8').replace(/^﻿/, ''); } catch (e) { return out; }
  if (!ext && /^[A-Z][A-Z0-9_]*$/.test(nom)) { const lignes = t.split(/\r?\n/).map(s => s.trim()).filter(Boolean); if (lignes.length === 1) out.push(lignes[0]); return out; }
  if (ext === '.json') {
    let j; try { j = JSON.parse(t); } catch (e) { return out; }
    (function marcher(o, cle) {
      if (typeof o === 'string') {
        if (WEBHOOK.test(o)) { out.push(o); const jeton = o.split(/[?#]/)[0].replace(/\/+$/, '').split('/').pop(); if (jeton) out.push(jeton); }
        else if (CHAMP_CLE.test(cle || '') || formeSecrete(o)) out.push(o);
      } else if (o && typeof o === 'object') for (const k of Object.keys(o)) marcher(o[k], Array.isArray(o) ? cle : k);
    })(j, '');
    return out;
  }
  if (ext === '.ini' || ext === '.cfg' || ext === '.env') {
    for (const l of t.split(/\r?\n/)) {
      const m = /^\s*([^;#=\s][^=]*?)\s*=\s*(.*?)\s*$/.exec(l); if (!m) continue;
      const v = m[2].replace(/^["']|["']$/g, '');
      if (CHAMP_CLE.test(m[1]) || formeSecrete(v)) out.push(v);
    }
    return out;
  }
  if (!ext) { const lignes = t.split(/\r?\n/).map(s => s.trim()).filter(Boolean); if (lignes.length === 1 && formeSecrete(lignes[0])) out.push(lignes[0]); }
  return out;
}
function fichiersSous(d, garder) {
  const out = [];
  let e; try { e = fs.readdirSync(d, { withFileTypes: true }); } catch (er) { return out; }
  for (const x of e) { const p = path.join(d, x.name); if (x.isDirectory()) out.push(...fichiersSous(p, garder)); else if (x.isFile() && (!garder || garder(p))) out.push(p); }
  return out;
}
const secrets = [];   // { v, source } ; source = chemin relatif du fichier de .keys (jamais la valeur)
for (const f of fichiersSous(KEYS)) for (const v of valeursDe(f)) if (v && v.length >= MIN && !secrets.some(s => s.v === v)) secrets.push({ v, source: path.relative(ENGINE, f) });

// ---------- Analyse d'un texte ----------
const fuites = [];
const dansKeys = p => { const r = path.relative(KEYS, p); return !!r && !r.startsWith('..') && !path.isAbsolute(r); };
function analyser(texte, lieu) {
  for (const s of secrets) if (texte.includes(s.v)) {
    const i = texte.indexOf(s.v), ligne = texte.slice(0, i).split('\n').length;
    fuites.push(lieu(ligne) + ' : valeur de ' + s.source);
  }
  if (!/[A-Za-z0-9_-]{16}|-----|hooks|_API_KEY/.test(texte)) return;   // raccourci : rien qui puisse ressembler à un secret
  texte.split('\n').forEach((l, i) => { for (const lib of secretsDansLigne(l.replace(/\r$/, ''))) fuites.push(lieu(i + 1) + ' : ' + lib); });
}
function lireTexte(f) {
  try { const st = fs.statSync(f); if (!st.isFile() || st.size > TAILLE_MAX) return null; const b = fs.readFileSync(f); return b.subarray(0, 8000).includes(0) ? null : b.toString('utf8'); } catch (e) { return null; }
}
let nFichiers = 0;
function analyserFichier(abs, affiche) {
  if (dansKeys(abs)) return;
  const t = lireTexte(abs); if (t === null) return;
  nFichiers++; analyser(t, n => affiche + ':' + n);
}

// (1) Fichiers suivis par git (dépôt et sous-modules), lus dans le dossier de travail.
const suivis = execFileSync('git', ['-C', ENGINE, '-c', 'core.quotePath=false', 'ls-files', '-z', '--recurse-submodules'],
  { encoding: 'utf8', windowsHide: true, maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] }).split('\0').filter(Boolean);
for (const p of suivis) analyserFichier(path.join(ENGINE, p), p);

// (2) Briefs et sorties de passe.
for (const f of fichiersSous(PASSES)) analyserFichier(f, path.join('%TEMP%', 'grok-passes', path.relative(PASSES, f)));

// (3) Bases du Workshop (lecture seule).
let nLignes = 0;
for (const nom of ['taches.db', 'classeur.db']) {
  const f = path.join(DONNEES_DEFAUT, nom);
  if (!fs.existsSync(f)) continue;
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(f, { readOnly: true });
  try {
    for (const { name: table } of db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all()) {
      const q = '"' + table.replace(/"/g, '""') + '"';
      let rowid = true; try { db.prepare('SELECT rowid FROM ' + q + ' LIMIT 1').all(); } catch (e) { rowid = false; }
      for (const r of db.prepare('SELECT ' + (rowid ? 'rowid AS __r, ' : '') + '* FROM ' + q).all()) {
        nLignes++;
        for (const [col, v] of Object.entries(r)) if (col !== '__r' && typeof v === 'string' && v.length >= 8) analyser(v, n => nom + ' ' + table + '.' + col + (rowid ? '#' + r.__r : '') + (n > 1 ? ' (ligne ' + n + ')' : ''));
      }
    }
  } finally { db.close(); }
}

console.log('Clés de .keys comparées (en mémoire) : ' + secrets.length + ' ; fichiers lus : ' + nFichiers + ' ; lignes de base lues : ' + nLignes + '.');
if (fuites.length) {
  for (const l of [...new Set(fuites)]) console.log('FUITE  ' + l);
  console.log('ROUGE : ' + new Set(fuites).size + ' emplacement(s). Retire la valeur de cet endroit (la clé reste seulement dans Grok_Engine\\.keys\\<NOM>).');
  process.exit(1);
}
console.log('VERT : aucune valeur de .keys ni jeton de forme secrète hors de .keys.');
