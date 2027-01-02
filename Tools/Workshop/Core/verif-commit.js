// Vérification git à la fin d'une tâche de code. Appelée par taches.js (preparerFin).
//   - Le dépôt est celui du projet de la tâche : colonne depot_git de la table projects (noyau/projets.js)
//     (lecture seule : seulement « git log » et « git status »). Projet inconnu ou dossier sans .git : rien à vérifier.
//   - La preuve est un commit de n'importe quelle branche, fait depuis l'ouverture de la passe, dont le message cite l'id de la tâche.
//     Pas de push demandé : commit local seulement. Les fichiers non commités ne comptent pas : ce sont souvent ceux d'un autre bot.
//   - Une tâche sans code se finit sans commit seulement si le chargé du projet l'a marquée (taches.sans_code). Proprietaire et le Workshop ne sont pas concernés.
//   - Base d'essai (GROK_TACHES_DB) : pas de vérification, sauf GROK_TACHES_GIT=1 ; GROK_DEPOTS = {"projet": "dossier"} remplace les dépôts (essais).
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

// Dépôt d'un projet : la table projects (clé ou alias) ; GROK_DEPOTS = {"projet": "dossier"} la remplace (essais).
function depotDe(projet) {
  let d = null;
  if (process.env.GROK_DEPOTS) { let D = {}; try { D = JSON.parse(process.env.GROK_DEPOTS); } catch (e) { D = {}; } d = D[String(projet || '').toLowerCase()]; }
  else { const p = require('./projets.js').lire(null, projet); d = p && (p.depot || (p.cle === 'grok-engine' && p.dossier === '.' ? p.chemin : null)); }
  return d && fs.existsSync(path.join(d, '.git')) ? d : null;
}
// Sous-projet inscrit sans depot_git (ex. Jeux/X dans Grok_Engine) : le dépôt qui l'englobe, c'est-à-dire le premier dossier
// qui a un .git en remontant de son dossier jusqu'à la racine (Grok_Engine ; en essai, le dépôt de grok-engine dans GROK_DEPOTS).
// Le dossier peut ne pas exister encore. Hors de la racine, ou aucun .git : null.
function depotEnglobant(chemin, racine) {
  if (!chemin || !racine) return null;
  const R = path.resolve(racine);
  let d = path.resolve(chemin);
  const rel = path.relative(R, d);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
  for (;;) {
    if (fs.existsSync(path.join(d, '.git'))) return d;
    if (path.relative(R, d) === '') return null;
    const haut = path.dirname(d);
    if (haut === d) return null;
    d = haut;
  }
}
function depotParent(projet) {
  const p = require('./projets.js').lire(null, projet);
  if (!p || p.depot_git || !p.dossier) return null;
  if (process.env.GROK_DEPOTS) {
    let D = {}; try { D = JSON.parse(process.env.GROK_DEPOTS); } catch (e) { D = {}; }
    const r = D['grok-engine'];
    return r ? depotEnglobant(path.resolve(r, p.dossier), r) : null;
  }
  return depotEnglobant(p.chemin, require('./chemins.js').ENGINE);
}
// Faut-il vérifier ? Non pour une base d'essai (sauf GROK_TACHES_GIT=1).
const actif = () => !process.env.GROK_TACHES_DB || process.env.GROK_TACHES_GIT === '1';

// Commits de HEAD faits à partir de depuisMs (toutes les branches) : [{ sha, ms, sujet }]. Lève une erreur si git échoue.
function commitsDepuis(depot, depuisMs) {
  const sortie = execFileSync('git', ['-C', depot, 'log', '--all', '--since=@'+Math.floor(depuisMs/1000), '--format=%H%x09%ct%x09%s'], { encoding: 'utf8', windowsHide: true, timeout: 20000, maxBuffer: 1 << 22, stdio: ['ignore', 'pipe', 'pipe'] });
  const seuil = Math.floor(depuisMs / 1000);
  return sortie.split('\n').filter(Boolean).map(l => { const [sha, ct, ...s] = l.split('\t'); return { sha, ms: Number(ct) * 1000, sujet: s.join('\t') }; }).filter(c => Math.floor(c.ms / 1000) >= seuil);
}
// Fichiers modifiés ou nouveaux (non ignorés) dont l'heure de modification est postérieure à depuisMs et qui ne sont pas commités : [chemin].
// Une suppression n'a pas d'heure : elle n'est pas comptée (limite connue).
function nonCommitesDepuis(depot, depuisMs) {
  const sortie = execFileSync('git', ['-C', depot, '--no-optional-locks', 'status', '--porcelain', '-z', '--untracked-files=all'], { encoding: 'utf8', windowsHide: true, timeout: 20000, maxBuffer: 1 << 24, stdio: ['ignore', 'pipe', 'pipe'] });
  const e = sortie.split('\0'); const out = [];
  for (let i = 0; i < e.length; i++) {
    const l = e[i]; if (!l) continue;
    const st = l.slice(0, 2), p = l.slice(3);
    if (st[0] === 'R' || st[0] === 'C') i++; // -z : l'ancien nom suit
    let ms; try { ms = fs.statSync(path.join(depot, p)).mtimeMs; } catch (er) { continue; }
    if (ms >= depuisMs) out.push(p);
  }
  return out;
}
// -> { verifie: false, raison } | { verifie: true, depot, commits } ; { verifie: true, depot, commits: [] } = refus
function verifier(projet, depuisIso, dossierCli) {
  if (!actif()) return { verifie: false, raison: 'base d\'essai' };
  const depot = dossierCli || depotDe(projet);
  if (!depot) return { verifie: false, raison: 'aucun dépôt git connu pour le projet « ' + projet + ' »' };
  const ms = Date.parse(depuisIso);
  const depuis = Number.isFinite(ms) ? ms : 0;
  // Les gardes lisent déjà les messages complets. Éviter deux parcours inutiles par livraison.
  return { verifie: true, depot, get commits(){return commitsDepuis(depot, depuis);}, get sales(){return nonCommitesDepuis(depot, depuis);}, depuis: depuisIso };
}
// Git status has no --pathspec-from-file. Bound Windows argv without scanning
// the whole repository. Keep add and commit atomic even for large scenes.
function statutCible(git, chemins) {
  const resultat = [];
  let lot = [], taille = 0;
  function lire() {
    if (lot.length) resultat.push(...git('--no-optional-locks','status','--porcelain','--no-renames','--untracked-files=all','-z','--',...lot).split('\0').filter(Boolean));
    lot = []; taille = 0;
  }
  for (const p of chemins) {
    if (taille + p.length + 3 > 20000) lire();
    lot.push(p); taille += p.length + 3;
  }
  lire();
  return resultat;
}
// Chemins exacts depuis la racine du dépôt. --only laisse intact le travail préparé ailleurs.
// Pour un nouveau fichier, seule l'intention est inscrite avant le commit.
function livrer(depot, id, note, fichiers, verifierPasse) {
  if (!depot || !fichiers.length) throw Error('Indique les fichiers après -- depuis la racine du dépôt.');
  const git = (...args) => {
    const liste = Array.isArray(args.at(-1)) ? args.pop() : null;
    const input = liste ? Buffer.from(liste.join('\0')+'\0') : undefined;
    if (liste) args.push('--pathspec-from-file=-','--pathspec-file-nul');
    for (let n=0;;n++) try {
      return execFileSync('git', ['-C',depot,'--literal-pathspecs',...args],
        {encoding:'utf8',windowsHide:true,timeout:30000,stdio:['pipe','pipe','pipe'],input,maxBuffer:1<<24});
    } catch (e) {
      const msg=String(e.stderr||e.message).trim();
      if (n>=5 || !/index\.lock.+(?:exists|existe)/i.test(msg)) throw Error(msg);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,40*2**n);
    }
  };
  const chemins=[...new Set(fichiers.map(f=>{
    const p=path.relative(depot,path.resolve(depot,f));
    if (!f || !p || p==='..' || p.startsWith('..'+path.sep) || path.isAbsolute(p) || fs.lstatSync(path.join(depot,p),{throwIfNoEntry:false})?.isDirectory())
      throw Error('Fichier individuel requis dans le dépôt : '+f);
    return p;
  }))];
  // Git locks individual commands. Keep the intent-to-add and targeted commit
  // together across Workshop processes, without blocking the task database.
  const empreinte=()=>chemins.map(f=>{
    const st=fs.lstatSync(path.join(depot,f),{bigint:true,throwIfNoEntry:false});
    return st ? [st.ino,st.size,st.mtimeNs,st.ctimeNs].join(':') : '-';
  }).join('|');
  const avant=empreinte();
  const dir=git('rev-parse','--absolute-git-dir').trim();
  // A SQLite reservation is released by the OS even on process termination.
  const lock=new (require('node:sqlite').DatabaseSync)(path.join(dir,'workshop-writer.sqlite'));
  try {
    lock.exec('PRAGMA busy_timeout=30000; BEGIN IMMEDIATE');
    const statut=statutCible(git,chemins);
    const nouveaux=[];
    const relatif = p=>process.platform==='win32'?path.normalize(p).toLowerCase():p;
    const demandes=new Set(chemins.map(relatif));
    for (const ligne of statut) {
      if (!demandes.has(relatif(ligne.slice(3)))) throw Error('Un dossier ne peut pas être livré en bloc.');
      if (ligne.startsWith('??')) nouveaux.push(ligne.slice(3));
      else if (ligne[0]!==' ' && ligne[1]!==' ') throw Error('Modifications concurrentes ou partielles : '+ligne.slice(3));
    }
    if (!statut.length) throw Error('Aucun changement. Si déjà committé, relance finir sans -- fichiers.');
    verifierPasse?.();
    if (empreinte()!==avant) throw Error('Fichiers modifiés pendant la livraison. Vérifie les changements puis relance.');
    if (nouveaux.length) {
      git('add','--intent-to-add',nouveaux);
      if (empreinte()!==avant) throw Error('Fichiers modifiés après préparation. Vérifie les changements puis relance.');
    }
    git('commit','--only','-m',id+' '+note,chemins);
  } catch(e) {
    if (e.errcode===5) throw Error('Dépôt occupé depuis 30 s. Fichiers conservés, relance la livraison.');
    throw e;
  } finally { lock.close(); }
}
function messageRefus(id, v) {
  return id + ' : « finir » refusé : aucun commit local dans ' + path.basename(v.depot) + ' depuis l\'ouverture de ta passe (' + v.depuis + ') ne cite ' + id + ' dans son message. '
    + 'Relance finir avec -- fichier1 fichier2 pour le commit local ciblé (jamais de push). '
    + 'Si la vérification est faite sans changement de code (ou déjà en place), relance finir avec --sans-changement et la preuve vérifiée dans le résumé.'
    + ' Une tâche sans code peut aussi être marquée sans code par le chargé du projet.';
}
module.exports = { statutCible, livrer, verifier, messageRefus, nonCommitesDepuis, depotDe, depotParent, depotEnglobant, commitsDepuis, actif };