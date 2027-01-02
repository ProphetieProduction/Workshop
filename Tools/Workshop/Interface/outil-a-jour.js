// Passe OUTIL-A-JOUR : un outil déjà démarré dont le code est plus récent que son processus est redémarré par l'Accueil.
// Ce module ne fait que lire : heure du code (fs.stat), processus qui écoute un port (une requête PowerShell courte).
// L'arrêt et le redémarrage restent dans serveur.js (même spawn que le lanceur). Testé par test-outil-a-jour.js.
'use strict';
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

// Le code est-il plus récent que le processus ? Valeurs en ms depuis l'époque ; une valeur inconnue = non (on ne redémarre pas à l'aveugle).
function codePlusRecent(mtimeCode, debutProcessus) {
  if (!Number.isFinite(mtimeCode) || !Number.isFinite(debutProcessus)) return false;
  return mtimeCode > debutProcessus;
}

const EXT_CODE = new Set(['.js', '.mjs', '.html', '.css']);
const DOSSIERS_EXCLUS = new Set(['node_modules', '.git', 'assets', 'donnees']);
// Heure de modification la plus récente du code : .js .mjs .html .css du dossier de l'outil (récursif, hors node_modules, .git,
// assets, donnees, dossiers cachés ; les .json/.jsonl de données ne comptent jamais), plus les fichiers partagés donnés.
function mtimeCode(dossier, partages) {
  let max = 0, fichier = '', vus = 0;
  const voir = f => { let st; try { st = fs.statSync(f); } catch (e) { return; } if (st.isFile() && st.mtimeMs > max) { max = st.mtimeMs; fichier = f; } };
  (function parcourir(dir, prof) {
    if (prof > 6 || vus > 5000) return;
    let l; try { l = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    for (const d of l) {
      if (++vus > 5000) return;
      const f = path.join(dir, d.name);
      if (d.isDirectory()) { if (!DOSSIERS_EXCLUS.has(d.name.toLowerCase()) && !d.name.startsWith('.')) parcourir(f, prof + 1); }
      else if (d.isFile() && EXT_CODE.has(path.extname(d.name).toLowerCase())) voir(f);
    }
  })(dossier, 0);
  for (const f of partages || []) if (EXT_CODE.has(path.extname(f).toLowerCase())) voir(f);
  return { ms: max || NaN, fichier };
}

// Fichiers partagés du noyau qu'un outil sert ou charge : noyau/public (workshop.js, workshop.css, validation-barre.js…)
// et les modules du noyau requis par les serveurs d'outils (noyau.js, validation.js, fournisseurs.js).
function partagesNoyau(dossierNoyau) {
  const l = [];
  const parent=path.resolve(dossierNoyau,'../..');
  const sharedCore=path.resolve(parent,path.basename(parent).toLowerCase()==='tools'?'../Launcher':'Launcher');
  const ui = path.join(sharedCore,'Interface');
  try { for (const n of fs.readdirSync(ui)) l.push(path.join(ui, n)); } catch (e) { /* rien */ }
  for (const n of ['noyau.js', 'validation.js', 'fournisseurs.js']) l.push(path.join(dossierNoyau, n));
  for (const shared of ['Runtime/noyau.js','Providers/fournisseurs.js','Catalog/catalogue.js','Storage/chemins.js'])
    l.push(path.resolve(sharedCore, shared));
  return l;
}

// La ligne de commande est-elle celle du serveur de cet outil ? node.exe + serveur.js, relatif (spawn de l'Accueil, Lancer.bat :
// cwd = dossier de l'outil) ou absolu dans le dossier de l'outil. Le port, propre à chaque outil, fait le reste.
function ligneDeLOutil(nom, ligne, dossier) {
  if (!/^node(\.exe)?$/i.test(String(nom || ''))) return false;
  const m = /^\s*(?:"[^"]*node(?:\.exe)?"|\S*node(?:\.exe)?)\s+(?:"([^"]+)"|(\S+))\s*$/i.exec(String(ligne || ''));
  if (!m) return false;
  const script = m[1] || m[2];
  if (/^(\.[\\/])?serveur\.js$/i.test(script)) return true;
  return path.isAbsolute(script) && path.resolve(script).toLowerCase() === path.join(dossier, 'serveur.js').toLowerCase();
}

// Processus qui écoute un port (127.0.0.1) : { pid, nom, ligne, debutMs } ou null. Une requête PowerShell, 3 s max, cache 5 s.
const cache = new Map(); // port -> { t, v, p }
function processusPort(port) {
  if (process.platform !== 'win32') return Promise.resolve(null);
  const c = cache.get(port);
  if (c && c.p) return c.p;
  if (c && Date.now() - c.t < 5000) return Promise.resolve(c.v);
  const ps = "$c = Get-NetTCPConnection -LocalPort " + (+port) + " -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1; " +
    "if ($c) { $p = Get-CimInstance Win32_Process -Filter ('ProcessId=' + $c.OwningProcess); " +
    "if ($p) { [pscustomobject]@{ pid = [int]$p.ProcessId; nom = [string]$p.Name; ligne = [string]$p.CommandLine; debut = $p.CreationDate.ToUniversalTime().ToString('o') } | ConvertTo-Json -Compress } }";
  const p = new Promise(ok => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { timeout: 3000, encoding: 'utf8', windowsHide: true }, (err, out) => {
    let v = null, erreur = '';
    if (err) erreur = err.killed ? 'délai de 3 s dépassé' : err.message;
    else { try { const o = JSON.parse(String(out || '').trim() || 'null'); if (o) v = { pid: o.pid, nom: String(o.nom || '').replace(/\.exe$/i, ''), ligne: o.ligne, debutMs: Date.parse(o.debut) }; } catch (e) { erreur = 'réponse illisible'; } }
    const r = erreur ? { erreur } : v;
    cache.set(port, { t: Date.now(), v: r, p: null }); ok(r);
  }));
  cache.set(port, { t: 0, v: null, p });
  return p;
}
const oublier = port => cache.delete(port);

module.exports = { codePlusRecent, mtimeCode, partagesNoyau, ligneDeLOutil, processusPort, oublier };
