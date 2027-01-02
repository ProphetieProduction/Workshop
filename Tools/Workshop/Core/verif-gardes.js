// Gardes de « genie.js finir » (audit des instructions JAP-53, lot 1, 4 déc. 2026) : des consignes écrites que rien ne vérifiait deviennent un contrôle.
// Regarde ce qui a changé dans le dépôt depuis l'ouverture de la passe (même « depuis » que verif-commit.js : les commits de git log --all faits depuis
// cette heure, plus les fichiers modifiés ou nouveaux, non commités, dont l'heure de modification est postérieure). Ne lit que les lignes AJOUTÉES et
// les chemins touchés : ce qui existait avant n'est jamais signalé. Lecture seule. Appelée par taches.js (gardeCommit) quand verif-commit.js vérifie.
// Attribution (4 déc. 2026) : tous les commits sont signés du même auteur, donc un bot ne répond que des commits que son message lui attribue.
// git log --all sert seulement à DÉCOUVRIR les commits faits depuis la passe (les worktrees Grok Build vivent sur d'autres branches). taches.js donne
// l'id de la tâche, l'id de la passe et les AUTRES passes qui chevauchent la mienne (table passes). Chaque commit, dans cet ordre :
//   a) son message cite l'id de ma tâche ou de ma passe : à moi, vérifié ;
//   b) il cite l'id de la tâche ou de la passe d'une autre passe de la liste, ou le nom d'un autre bot entre parenthèses, « (nom-du-bot) » (noms lus
//      dans la table bots de taches.db, T-000760) : pas à moi, ignoré ;
//   c) il ne cite rien d'attribuable : à moi si aucune autre passe ne chevauche (le bot était seul) ; sinon NON ATTRIBUABLE : pas vérifié, pas
//      bloquant, compté (verifier() -> .nonAttribuables ; taches.js l'écrit dans la note de finir).
// Les fichiers non commités sont toujours vérifiés ; pendant des passes parallèles ils sont marqués non attribuables (attribue: false) et taches.js
// accepte alors --pas-a-moi, même pour un secret. Un secret dans un commit attribué reste sans issue. Limite connue : un commit sans id fait pendant
// des passes parallèles n'est pas vérifié ; d'où la consigne de citer l'id de la tâche dans chaque message de commit.
// Règles (et leurs sources) :
//   secret    : une ligne ajoutée porte une clé de forme connue (xai-, sk-, msy_, ghp_, github_pat_ + 20 caractères ou plus ; AKIA + 16 ;
//               un bloc de clé privée), une URL complète de webhook (Discord, Slack) ou une définition de la variable XAI_API_KEY avec une valeur.
//               Sources : le classeur (clé API seulement dans Grok_Engine\.keys, 16 nov.) ; Outils/Workshop/LISEZMOI.md (aucun secret dans les
//               données, les journaux ou le code) ; noyau/LISEZMOI.md (ne jamais copier une URL de webhook, une clé ou un jeton) ;
//               Outils/PERFORMANCE-OUTILS.md (ne pas définir XAI_API_KEY : elle facture des crédits API).
//               Une simple mention du nom, un gabarit (<…>, ..., xxxx) et les fichiers sous .keys/ ne comptent pas. Le secret n'est jamais affiché.
//               Aucune issue : il faut retirer la ligne (et du commit local) ; sauf un fichier non commité non attribuable (--pas-a-moi).
//   protege   : un fichier sous Tools/Workshop/Core/langue/ ou sous Tools/TriCatalogue/
//               ajouté, modifié, renommé ou supprimé : refusé sauf go de Proprietaire.
//               Sources : accueil/LISEZMOI.md (ne pas toucher à noyau/langue/, Tools/TriCatalogue/).
//   interdit  : un fichier ajouté (ou renommé) sous Tools/ ou Workshop/ à la racine (sans casse), sous Outils/<bot>/ (nom d'un bot de l'équipe, sans
//               casse ni accents ; liste lue dans la table bots de taches.db, le registre de Genie), ou un MD de règles (REGLES-GROK-ENGINE.md,
//               DECISIONS.md, LEXIQUE.md, REGLE-SOUHAIT.md, où qu'il soit). Sources : le classeur (jamais de dossier Tools ni Workshop à la racine ;
//               outils des bots dans Tools/Workshop/Core/ ; les règles et décisions vivent seulement dans le classeur, 11 déc. 2026).
//   licence   : un fichier audio (wav, mp3, ogg, flac, m4a, aif, aiff) AJOUTÉ (ou renommé depuis hors du catalogue du son) sous Catalog/Sounds/ ou
//               Catalog/Music/, hors Pack/, et toujours présent, dont l'article n'a pas de licence notée : pas de fiche.json en remontant jusqu'à la
//               racine de la catégorie, fiche illisible, ou champ « licence » absent ou vide. Une licence « à vérifier » (ou « inconnue ») ne bloque pas.
//               La fiche est lue telle qu'elle est maintenant dans le dossier de travail. Logique commune : verif-licences.js (qui fait aussi le
//               tour du catalogue). Source : le profil du spécialiste du son (seulement des sons originaux ou sous licence libre, la licence notée pour chaque fichier).
// Proprietaire et le Workshop ne sont pas concernés par protege et interdit. Limite connue (comme verif-commit.js) : une suppression non commitée n'a pas d'heure.
//   node Tools/Workshop/Core/verif-gardes.js [--depot <dir>] [--depuis <date ISO>] [--qui <bot>] [--tache <T-…>] [--passe <P-…>]
//        [--autres '<JSON [{bot, passe, tache, debut, fin}]>'] [--go-proprietaire "pourquoi"] [--json]
//   Code de sortie : 0 = rien à signaler ; 1 = au moins un problème ; 2 = usage.
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const ET = require('./etats.js');
const PROG = require('./chemins.js').PROGRAMME_REL; // « Outils/Workshop » : le dossier du programme, relatif au dépôt
const LIC = require('./verif-licences.js');

const PROPRIETAIRE = ET.ROLES.proprietaire.qui;
const GIT = { encoding: 'utf8', windowsHide: true, timeout: 30000, maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'pipe'] };
const git = (depot, ...a) => execFileSync('git', ['-C', depot, '--no-optional-locks', '-c', 'core.quotePath=false', ...a], GIT);

// ---------- Secrets ----------
// Motifs écrits en morceaux pour que ce fichier ne se reconnaisse pas lui-même (il passe son propre contrôle).
const J = '[A-Za-z0-9_-]';
const CLES = [
  ['xai-', new RegExp('\\b' + 'xa' + 'i-' + '(' + J + '{20,})')],
  ['sk-', new RegExp('\\b' + 's' + 'k-' + '(' + J + '{20,})')],
  ['msy_', new RegExp('\\b' + 'ms' + 'y_' + '(' + J + '{20,})')],
  ['ghp_', new RegExp('\\b' + 'gh' + 'p_' + '(' + J + '{20,})')],
  ['github_pat_', new RegExp('\\b' + 'github' + '_pat_' + '(' + J + '{20,})')],
  ['AKIA', new RegExp('\\b' + 'AK' + 'IA' + '([0-9A-Z]{16})\\b')],
];
const CLE_PRIVEE = new RegExp('-----' + 'BEG' + 'IN (?:[A-Z0-9]+ )*' + 'PRIVATE' + ' KEY-----');
const WEBHOOKS = [
  ['webhook Discord', new RegExp('discord(?:app)?\\.com/api/' + 'web' + 'hooks/' + '\\d+/(' + J + '+)', 'i')],
  ['webhook Slack', new RegExp('hooks\\.slack\\.com/' + 'serv' + 'ices/' + '([A-Za-z0-9]+/[A-Za-z0-9]+/[A-Za-z0-9]+)', 'i')],
];
const NOM_XAI = 'XAI' + '_API_KEY';
const DEF_XAI = [
  new RegExp('\\b' + NOM_XAI + '["\']?\\s*=(?!=)\\s*(.*)$'),                 // XAI…=v, set XAI…=v, $env:XAI… = v, process.env.XAI… = v, .env
  new RegExp('\\bsetx\\s+' + NOM_XAI + '\\s+(.+)$', 'i'),                    // setx XAI… v
  new RegExp('["\']' + NOM_XAI + '["\']\\s*:\\s*(.+)$'),                     // "XAI…": "v" (JSON)
];
// Gabarit visible : <…>, ..., …, xxxx ; ou valeur vide / nulle (on retire la variable, on ne la définit pas).
const gabarit = s => /<[^>]*>|\.\.\.|…|x{4,}|X{4,}/.test(s);
const VIDES = /^(?:''|""|``|\$?null|undefined|none)?[;,]?$/i;
// Une vraie clé est aléatoire : au moins un chiffre ou une majuscule (évite les noms en kebab-case comme « sk-… » de mots).
const aleatoire = s => /[0-9A-Z]/.test(s);

// -> [libellé] des secrets d'une ligne (jamais la valeur).
function secretsDansLigne(l) {
  const out = [];
  for (const [nom, re] of CLES) { const m = l.match(re); if (m && aleatoire(m[1]) && !gabarit(m[0])) out.push('clé ' + nom + '…'); }
  if (CLE_PRIVEE.test(l)) out.push('clé privée');
  for (const [nom, re] of WEBHOOKS) { const m = l.match(re); if (m && !gabarit(m[1])) out.push('URL de ' + nom); }
  for (const re of DEF_XAI) {
    const m = l.match(re); if (!m) continue;
    const v = m[1].trim().replace(/^["'`]|["'`;,]+$/g, '').replace(/\s*(\/\/|#).*$/, '').trim();
    if (!v || VIDES.test(m[1].trim()) || VIDES.test(v) || gabarit(v)) continue;
    out.push('définition de ' + NOM_XAI + ' avec une valeur'); break;
  }
  return out;
}

// ---------- Chemins ----------
const norm = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[\s_-]+/g, '-');
let BOTS = null, GROUPES = null, LU = 0;
const DUREE_NOMS_MS = 10000; // relus au plus toutes les 10 s (un bot inscrit pendant que le processus vit)
// Noms des bots de l'équipe (normalisés) : la table bots de taches.db (registre de Genie : nom ; nom affiché = nom, tirets en espaces),
// Pas Proprietaire, le Workshop ni les programmes. T-000760 : plus lus dans accueil/postes.js (positions et visuel seulement).
// GROUPES : un ensemble de noms (nom, nom affiché) par bot, pour savoir si un nom est celui d'un AUTRE bot.
// La base est celle de taches.js (GROK_TACHES_DB pour les tests) ; si cet appel l'a ouverte, il la referme.
function nomsBots() {
  if (BOTS && Date.now() - LU < DUREE_NOMS_MS) return BOTS;
  const Tb = require('./taches.js'), deja = Tb._interne.ouverte();
  let L = [];
  try { L = Tb.ouvrir().prepare('SELECT nom FROM bots').all().map(r => r.nom); } catch (e) { L = []; }
  finally { if (!deja) { try { Tb.fermer(); } catch (e) { /* rien */ } } }
  const affiche = n => String(n || '').split(/[-_\s]+/).filter(Boolean).map(m => m[0].toUpperCase() + m.slice(1)).join(' ');
  const g = [...new Set(L)].map(n => [n, affiche(n)]);
  GROUPES = g.map(l => new Set(l.filter(Boolean).map(norm)));
  BOTS = new Set(GROUPES.flatMap(s => [...s])); LU = Date.now();
  return BOTS;
}
// Le nom n (normalisé) est-il celui d'un bot de l'équipe autre que qui ?
function autreBot(n, qui) {
  nomsBots(); const q = norm(qui);
  return GROUPES.some(s => s.has(n)) && !GROUPES.some(s => s.has(n) && s.has(q));
}
const PROTEGES_PROPRIETAIRE = [
  [p => p.startsWith('Tools/Workshop/Core/langue/') || p.startsWith('Tools/Workshop/Core/langue/'), 'Tools/Workshop/Core/langue/'],
  [p => p.startsWith('Tools/Catalogue/TriCatalogue/'), 'Tools/Catalogue/TriCatalogue/'],
  [p => p.startsWith('Tools/TriCatalogue/'), 'Tools/TriCatalogue/'],
  [p => p.startsWith(PROG + '/noyau/langue/'), PROG + '/noyau/langue/'],
  [p => p.startsWith(PROG + '/TriCatalogue/'), PROG + '/TriCatalogue/'], // TriCatalogue vit dans Outils/Workshop/ depuis le 6 déc. 2026
];
function cheminProtege(p, qui, goProprietaire) {
  if (goProprietaire) return null;
  for (const [f, nom] of PROTEGES_PROPRIETAIRE) if (f(p)) return nom + ' : go de Proprietaire seulement';
  return null;
}
// Les règles ne vivent que dans le classeur (11 déc. 2026) : un MD de règles ne se recrée nulle part.
const MD_REGLES = /^(REGLES-GROK-ENGINE|DECISIONS|LEXIQUE|REGLE-SOUHAIT)\.md$/i;
function cheminInterdit(p) {
  const s = p.split('/');
  const canonical = s.length > 2 && ((s[0] === 'Tools' && /^[A-Za-z0-9_-]+$/.test(s[1]) &&
    fs.existsSync(require('./installation').resolve('Tools', s[1], 'RECIPE.md'))) ||
    (s[0] === 'Workshop' && /^(Agents|Core|Integrations|Interface|Jobs|Projects|Review|Scheduling)$/.test(s[1])));
  if (!canonical && s.length > 1 && /^(tools|workshop)$/i.test(s[0])) return 'dossier ' + s[0] + '/ hors des sections du dépôt';
  if (s.length > 2 && s[0] === 'Outils' && nomsBots().has(norm(s[1]))) return 'Outils/' + s[1] + '/ porte le nom d\'un bot (un script de bot vit dans ' + PROG + '/noyau/)';
  if (MD_REGLES.test(s[s.length - 1])) return s[s.length - 1] + ' : les règles et décisions vivent seulement dans le classeur (node ' + PROG + '/noyau/classeur.js)';
  return null;
}

// ---------- Ce qui a changé depuis la passe ----------
function unquote(p) {
  if (!p.startsWith('"')) return p;
  return p.slice(1, -1).replace(/\\(["\\tn])/g, (t, c) => c === 't' ? '\t' : c === 'n' ? '\n' : c);
}
// Lignes ajoutées d'un patch unifié (-U0) : Map chemin -> [lignes].
function ajoutsDuPatch(sortie, ajouts) {
  let cour = null, dansHunk = false;
  for (const brut of sortie.split('\n')) {
    const l = brut.replace(/\r$/, '');
    if (l.startsWith('diff --git ')) { cour = null; dansHunk = false; continue; }
    if (!dansHunk && l.startsWith('+++ ')) { const p = l.slice(4); cour = p === '/dev/null' ? null : unquote(p).replace(/^b\//, ''); continue; }
    if (l.startsWith('@@')) { dansHunk = true; continue; }
    if (dansHunk && cour && l.startsWith('+')) { if (!ajouts.has(cour)) ajouts.set(cour, []); ajouts.get(cour).push(l.slice(1)); }
  }
}
// name-status -z : [{ statut, chemin, ancien }].
function cheminsDuStatut(sortie) {
  const e = sortie.split('\0'), out = [];
  for (let i = 0; i < e.length; i++) {
    const st = e[i]; if (!st) continue;
    if (st[0] === 'R' || st[0] === 'C') { out.push({ statut: st[0], ancien: e[i + 1], chemin: e[i + 2] }); i += 2; }
    else { out.push({ statut: st[0], chemin: e[i + 1] }); i += 1; }
  }
  return out;
}
const texteLisible = f => { try { const s = fs.statSync(f); if (!s.isFile() || s.size > 4 << 20) return null; const b = fs.readFileSync(f); return b.subarray(0, 8000).includes(0) ? null : b.toString('utf8'); } catch (e) { return null; } };

// ---------- Attribution des commits (voir l'en-tête) ----------
// Commits de toutes les branches faits depuis depuisMs, avec leur message entier : [{ sha, ms, message }].
// A synchronous delivery batch reads a fixed Git snapshot. Only new text files
// on a clean worktree use the shortcut. Other cases keep the ordinary checks.
let lot;
function avecLot(depot, depuisMs, fn) {
  if (lot || !Number.isFinite(depuisMs)) throw Error('Invalid or nested delivery batch');
  const commits = commitsCandidats(depot, depuisMs);
  const seuil = Math.floor(depuisMs / 1000);
  if (!commits.length || git(depot,'status','--porcelain','-z','--untracked-files=all')) return fn();
  const input = commits.map(c=>c.sha + '\n').join('');
  const lire = (...args) => {
    const out = execFileSync('git',['-C',depot,'-c','core.quotePath=false','diff-tree','--stdin','-r','-M','--root','--format=%x00%H%x00',...args],
      {...GIT,input,stdio:['pipe','pipe','pipe']});
    const parts = out.split(/\0([a-f0-9]{40,64})\0/g);
    if (parts[0] || parts.length !== 1 + 2 * commits.length) return null;
    const result = new Map();
    for (let i=0; i<commits.length; i++) {
      if (parts[2*i+1] !== commits[i].sha) return null;
      result.set(commits[i].sha,parts[2*i+2].replace(/^\0?\n\n?/, ''));
    }
    return result;
  };
  let etats, patches;
  try {
    etats = lire('--name-status','-z');
    if (etats && [...etats.values()].every(s=>/^(?:A\0[^\0]+\0)+$/.test(s)))
      patches = lire('-p','-U0','--src-prefix=a/','--dst-prefix=b/','--no-color','--no-ext-diff','--no-textconv');
  } catch { /* Git versions without --stdin or excessive output use individual reads. */ }
  if (!patches || [...patches.values()].some(s=>!s.startsWith('diff --git ') || s.includes('\0') || s.includes('Binary files '))) return fn();
  lot = {depot,seuil,commits,etats,patches};
  try {
    const result = fn();
    if (result?.then) throw Error('Delivery batch must be synchronous');
    return result;
  } finally { lot = null; }
}
const instantane = (depot,ms) => lot && lot.depot===depot && Math.floor(ms/1000)>=lot.seuil ? lot : null;

// A clean batch has fixed commits. Narrow it only if every commit has one
// unambiguous task and all those tasks had open passes at the same instant.
// Later finishes cannot undo that overlap for a pass already open then.
function candidatsTache(depot, depuisMs, id, db) {
  const snap = instantane(depot, depuisMs);
  if (snap && /^T-[0-9]+$/.test(id)) {
    if (!snap.index) {
      const at = Date.now();
      const open = new Set(db.prepare('SELECT tache FROM passes WHERE fin IS NULL AND debut <= ?')
        .all(new Date(at).toISOString()).map(p=>p.tache));
      const byTask = new Map();
      for (const c of snap.commits) {
        const ids = c.message.match(/(?<![A-Za-z0-9])[TP]-[0-9]+(?![A-Za-z0-9])/g);
        if (ids?.length !== 1 || !ids[0].startsWith('T-') || !open.has(ids[0])) { byTask.clear(); break; }
        if (!byTask.has(ids[0])) byTask.set(ids[0], []);
        byTask.get(ids[0]).push(c);
      }
      snap.index = {db, at, byTask};
    }
    const index = snap.index;
    if (index.db === db && depuisMs < index.at && index.at <= Date.now() && index.byTask.has(id))
      return index.byTask.get(id).filter(c=>c.ms>=Math.floor(depuisMs/1000)*1000);
  }
  return commitsCandidats(depot, depuisMs);
}

function commitsCandidats(depot, depuisMs) {
  const snap = instantane(depot,depuisMs);
  if (snap) return snap.commits.filter(c=>c.ms>=Math.floor(depuisMs/1000)*1000);
  const seuil = Math.floor(depuisMs / 1000);
  return git(depot, 'log', '--all', '--since=@'+seuil, '--format=%x1e%H%x1f%ct%x1f%B').split('\x1e').filter(b => b.trim()).map(b => {
    const [sha, ct, ...m] = b.split('\x1f'); return { sha: sha.trim(), ms: Number(ct) * 1000, message: m.join('\x1f') };
  }).filter(c => c.sha && Math.floor(c.ms / 1000) >= seuil);
}
const echapper = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const citeId = (message, id) => !!id && new RegExp('(^|[^A-Za-z0-9])' + echapper(id) + '(?![A-Za-z0-9])').test(message);
// ctx = { qui, tache, passe, autres: [{ bot, passe, tache }] } -> 'moi' | 'autre' | 'inconnu'
function attribuer(message, ctx) {
  if (citeId(message, ctx.tache) || citeId(message, ctx.passe)) return 'moi';
  if (ctx.indexIds) {
    for (const [id] of message.matchAll(/(?<![A-Za-z0-9])[TP]-[0-9]+(?![A-Za-z0-9])/g)) if (ctx.indexIds.has(id)) return 'autre';
  } else for (const p of ctx.autres) if (citeId(message, p.tache) || citeId(message, p.passe)) return 'autre';
  for (const m of String(message).matchAll(/\(([^()\n]{1,40})\)/g)) if (autreBot(norm(m[1].trim()), ctx.qui)) return 'autre';
  return ctx.autres.length ? 'inconnu' : 'moi';
}

// Vérifier les dépendances dans la révision livrée, jamais dans le dossier partagé.
// Une production qui versionne les .meta conserve les identités Unity d'une machine à l'autre.
function verifierUnity(depot, revision, chemins, signaler) {
  const projets = new Map();
  for (const fichier of chemins) {
    const m = /^(.*\/)?(Assets\/.+|ProjectSettings\/EditorBuildSettings\.asset)$/.exec(fichier);
    if (!m) continue;
    const racine = m[1] || '';
    if (!projets.has(racine)) projets.set(racine, new Set());
    projets.get(racine).add(m[2]);
  }
  for (const [racine, touches] of projets) {
    const config = 'ProjectSettings/EditorBuildSettings.asset';
    const version = 'ProjectSettings/ProjectVersion.txt';
    const arbre = new Set(git(depot, '--literal-pathspecs', 'ls-tree', '-r', '-z', '--name-only', revision, '--',
      racine+'Assets/', racine+version, racine+config).split('\0').map(p=>p.slice(racine.length)));
    if (!arbre.has(version) || ![...arbre].some(p=>p.endsWith('.meta'))) continue;
    const lire = p => git(depot, 'show', revision+':'+racine+p);
    const manque = p => signaler('unity', racine+p, 'absent du commit, livrer la dépendance ou retirer sa référence');
    for (const p of touches) {
      if (!arbre.has(p) || p===config) continue;
      if (p.endsWith('.meta')) {
        const source = p.slice(0,-5);
        if (/\.(unity|prefab|mat|asset|cs|shader)$/i.test(source) && !arbre.has(source)) manque(source);
      } else if (!arbre.has(p+'.meta')) manque(p+'.meta');
    }
    if (!arbre.has(config) || ![...touches].some(p=>p===config || /\.unity(?:\.meta)?$/i.test(p))) continue;
    for (const match of lire(config).matchAll(/^\s*path: (Assets\/[^\r\n]+\.unity)\r?\n\s*guid: ([a-f0-9]{32})/gmi)) {
      const scene = match[1], meta = scene+'.meta';
      if (!touches.has(config) && !touches.has(scene) && !touches.has(meta)) continue;
      if (!arbre.has(scene)) manque(scene);
      if (!arbre.has(meta)) manque(meta);
      else if (lire(meta).match(/^guid:\s*([a-f0-9]{32})/mi)?.[1] !== match[2])
        signaler('unity', racine+meta, 'GUID différent de celui de '+config);
    }
  }
}

// -> { commits: { chemins, ajouts } (commits attribués à moi), travail: { chemins, ajouts } (non commités), nonAttribuables, ignores }
//    chemins : [{ statut, chemin, ancien }] ; ajouts : Map chemin -> [lignes]
function changements(depot, depuisMs, ctx, candidats) {
  ctx = ctx || { qui: '', tache: '', passe: '', autres: [] };
  let chemins = [], ajouts = new Map(), nonAttribuables = 0, ignores = 0;
  const snap = instantane(depot,depuisMs);
  const indexIds = new Set();
  const livraison = new Set();
  let revision;
  for (const p of ctx.autres) { if (p.tache) indexIds.add(p.tache); if (p.passe) indexIds.add(p.passe); }
  if ([...indexIds].every(id=>/^[TP]-[0-9]+$/.test(id))) ctx = {...ctx,indexIds};
  for (const c of candidats ?? commitsCandidats(depot, depuisMs)) {
    const a = attribuer(c.message, ctx);
    if (a === 'autre') { ignores++; continue; }
    if (a === 'inconnu') { nonAttribuables++; continue; }
    const touches = cheminsDuStatut(snap ? snap.etats.get(c.sha) : git(depot, 'diff-tree', '--no-commit-id', '-r', '-M', '--root', '-z', '--name-status', c.sha));
    chemins.push(...touches);
    if (ctx.livraison && citeId(c.message, ctx.tache)) {
      revision ||= c.sha; // git log, plus récent en premier
      for (const f of touches) {
        livraison.add(f.chemin);
        if (f.ancien) livraison.add(f.ancien);
      }
    }
    ajoutsDuPatch(snap ? snap.patches.get(c.sha) : git(depot, 'diff-tree', '--no-commit-id', '-r', '-M', '--root', '-p', '-U0', '--src-prefix=a/', '--dst-prefix=b/', '--no-color', '--no-ext-diff', '--no-textconv', c.sha), ajouts);
  }
  const commits = { chemins, ajouts };
  // À la remise seuls les commits comptent. Le diagnostic explicite garde la vue de travail.
  if (ctx.livraison) return { commits, travail: { chemins: [], ajouts: new Map() }, nonAttribuables, ignores, livraison, revision };
  chemins = []; ajouts = new Map();
  // Non commités, modifiés depuis la passe (même règle d'heure que verif-commit.js).
  const e = snap ? [] : git(depot, 'status', '--porcelain', '-z', '--untracked-files=all').split('\0'), suivis = [];
  for (let i = 0; i < e.length; i++) {
    const l = e[i]; if (!l) continue;
    const st = l.slice(0, 2), p = l.slice(3); let ancien;
    if (st[0] === 'R' || st[0] === 'C') ancien = e[++i];
    let ms; try { ms = fs.statSync(path.join(depot, p)).mtimeMs; } catch (er) { continue; }
    if (ms < depuisMs) continue;
    if (st === '??') {
      chemins.push({ statut: 'A', chemin: p });
      const t = texteLisible(path.join(depot, p));
      if (t !== null) { if (!ajouts.has(p)) ajouts.set(p, []); ajouts.get(p).push(...t.split(/\r?\n/)); }
    } else { chemins.push(ancien ? { statut: 'R', ancien, chemin: p } : { statut: st.includes('A') ? 'A' : 'M', chemin: p }); suivis.push(p); }
  }
  for (let i = 0; i < suivis.length; i += 100) {
    try { ajoutsDuPatch(git(depot, 'diff', 'HEAD', '-U0', '--src-prefix=a/', '--dst-prefix=b/', '--no-color', '--no-ext-diff', '--no-textconv', '--', ...suivis.slice(i, i + 100)), ajouts); }
    catch (er) { for (const p of suivis.slice(i, i + 100)) { const t = texteLisible(path.join(depot, p)); if (t !== null) ajouts.set(p, t.split(/\r?\n/)); } } // dépôt sans HEAD
  }
  return { commits, travail: { chemins, ajouts }, nonAttribuables, ignores };
}

// opt = { qui, goProprietaire, tache, passe, autres: [{ bot, passe, tache, debut, fin }] } (sans tache ni autres : le bot est seul, tout commit est à lui).
// -> [{ regle: 'secret'|'protege'|'interdit'|'licence', fichier, detail, origine: 'commit'|'travail', attribue }], avec .nonAttribuables (non énumérable).
//    attribue = false : fichier non commité pendant des passes parallèles (taches.js accepte --pas-a-moi).
function verifier(depot, depuisMs, opt, candidats) {
  opt = opt || {};
  const qui = String(opt.qui || '').toLowerCase(), goProprietaire = !!opt.goProprietaire, proprietaire = PROPRIETAIRE.includes(qui);
  const tache = String(opt.tache || ''), passe = String(opt.passe || '');
  const autres = (opt.autres || []).filter(p => p && !(tache && p.tache === tache) && !(passe && p.passe === passe));
  const C = changements(depot, depuisMs, { qui, tache, passe, autres, livraison:opt.livraison }, candidats);
  const out = [], vus = new Set(), ficheCache = new Map();
  // Les commits d'abord : un même problème vu dans un commit attribué et dans le dossier de travail reste attribué.
  for (const [{ chemins, ajouts }, origine, attribue] of [[C.commits, 'commit', true], [C.travail, 'travail', !autres.length]]) {
    const signaler = (regle, fichier, detail) => { const k = regle + '\0' + fichier + '\0' + detail; if (!vus.has(k)) { vus.add(k); out.push({ regle, fichier, detail, origine, attribue }); } };
    if (origine === 'commit' && C.revision) {
      opt.verifierFichiers?.(C.livraison);
      verifierUnity(depot, C.revision, C.livraison, signaler);
    }
    for (const [f, lignes] of ajouts) {
      if (/^\.keys\//.test(f)) continue;
      lignes.forEach(l => { for (const s of secretsDansLigne(l)) signaler('secret', f, s + ' dans une ligne ajoutée'); });
    }
    if (!proprietaire) for (const c of chemins) {
      for (const p of [c.chemin, c.ancien].filter(Boolean)) { const r = cheminProtege(p, qui, goProprietaire); if (r) signaler('protege', p, r); }
      if (c.statut === 'A' || c.statut === 'R' || c.statut === 'C') { const r = cheminInterdit(c.chemin); if (r) signaler('interdit', c.chemin, r); }
    }
    for (const c of chemins) {
      if (!(c.statut === 'A' || ((c.statut === 'R' || c.statut === 'C') && !(c.ancien && LIC.estAudioCatalogue(c.ancien))))) continue;
      if (!LIC.estAudioCatalogue(c.chemin) || !fs.existsSync(path.join(depot, c.chemin))) continue;
      const l = LIC.licenceDe(depot, c.chemin, ficheCache);
      if (LIC.estProbleme(l.etat)) signaler('licence', c.chemin, 'fichier audio ajouté sans licence notée : ' + LIC.RAISONS[l.etat]
        + ' ; note la licence dans ' + (l.fiche || l.article + '/fiche.json') + ' (« à vérifier » si elle n\'est pas confirmée)');
    }
  }
  Object.defineProperty(out, 'nonAttribuables', { value: C.nonAttribuables, enumerable: false });
  return out;
}
const NOMS = { unity: 'source Unity', secret: 'secret', protege: 'chemin protégé', interdit: 'chemin interdit', licence: 'licence du son' };
const ligneProbleme = p => NOMS[p.regle] + ' : ' + p.fichier + ' : ' + p.detail + (p.attribue === false ? ' (non commité, non attribuable : passes parallèles)' : '');

module.exports = { candidatsTache, avecLot, verifier, secretsDansLigne, cheminProtege, cheminInterdit, nomsBots, autreBot, attribuer, commitsCandidats, changements, ligneProbleme, NOMS };

if (require.main === module) {
  const a = process.argv.slice(2), o = {};
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '--json') o.json = true;
    else if (/^--(depot|depuis|qui|tache|passe|autres|go-proprietaire)$/.test(a[i]) && a[i + 1] !== undefined) o[a[i].slice(2)] = a[++i];
    else { console.error('usage : verif-gardes.js [--depot <dir>] [--depuis <date ISO>] [--qui <bot>] [--tache <T-…>] [--passe <P-…>] [--autres <JSON>] [--go-proprietaire "pourquoi"] [--json]'); process.exit(2); }
  }
  const depot = path.resolve(o.depot || process.cwd());
  const ms = o.depuis ? Date.parse(o.depuis) : Date.now() - 2 * 3600e3;
  if (!Number.isFinite(ms)) { console.error('--depuis : date illisible'); process.exit(2); }
  let autres = [];
  if (o.autres) { try { autres = JSON.parse(o.autres); if (!Array.isArray(autres)) throw new Error(); } catch (e) { console.error('--autres : liste JSON illisible'); process.exit(2); } }
  const r = verifier(depot, ms, { qui: o.qui, goProprietaire: o['go-proprietaire'], tache: o.tache, passe: o.passe, autres });
  if (o.json) console.log(JSON.stringify({ problemes: r, nonAttribuables: r.nonAttribuables }, null, 1));
  else { for (const p of r) console.log(ligneProbleme(p)); console.log(r.length + ' problème(s) depuis ' + new Date(ms).toISOString() + ' ; ' + r.nonAttribuables + ' commit(s) non attribuable(s), non vérifié(s).'); }
  process.exit(r.length ? 1 : 0);
}
