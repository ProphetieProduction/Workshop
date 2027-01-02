'use strict';
// Chemins du Workshop : le seul endroit qui sait où sont le programme, le dépôt et les données (7 déc. 2026).
// Le Workshop est le programme exportable du Grok Engine : il ne garde aucune donnée dans son dossier.
// Config réelle : <racine>/Databases/Taches/workshop.json (hors git), ou le fichier donné par WORKSHOP_CONFIG.
// Clés lues : racine, donnees, classeur, projets, catalogue, cles, scene, port, outils. Chemins relatifs = relatifs à la racine.
// Sans config : racine = un dossier au-dessus du programme, données dans <programme>/data (dossier neuf, vide).
//   PROGRAMME / PROGRAMME_REL : le dossier du Workshop (absolu / relatif à la racine, avec des « / »).
//   DONNEES_DEFAUT : le dossier réel des données (taches.db, journal.txt, pokes.jsonl, reveils.json, exports...).
//   donnees()      : idem, mais la variable GROK_DONNEES peut le remplacer (essais seulement).
//   donneesEssai() : le dossier d'essai demandé (GROK_DONNEES), ou '' pour le vrai dossier.
//   CLASSEUR       : la base des règles d'équipe (classeur.db).
//   commande(rel)  : « node <PROGRAMME_REL>/<rel> », la ligne que les bots tapent depuis la racine.
// Espace temporaire du studio (T-000878, 24 déc. 2026) : <racine>/Tools/Workshop/Workspace/Temp, ou GROK_TEMP pour les essais isolés.
//   tempStudio()                 : le chemin absolu de l'espace temporaire ; le crée s'il manque ; lance le ménage périodique.
//   tempStudioUnique(prefixe)    : un sous-dossier unique préfixé (comme mkdtemp), créé dans l'espace temporaire.
//   redirigerTempStudio()        : TEMP, TMP et TMPDIR de ce processus deviennent l'espace temporaire, si le temporaire actuel est celui de Windows.
//   menageTempStudio(options)    : supprime les entrées plus vieilles que l'âge fixé (2 heures par défaut), au plus une fois par heure
//                                  sauf { force: true }. Ne sort jamais de l'espace, ne suit pas les jonctions ni les liens.
const fs = require('fs');
const path = require('path');
const outilAtelier = path.resolve(__dirname, '../../Tools/Workshop');
const PROGRAMME = outilAtelier;
// Le Catalogue peut appartenir au studio parent. La relève fournit WORKSHOP_DEPOT.
const RACINE_DEDUITE = path.resolve(process.env.WORKSHOP_DEPOT || path.join(__dirname,'../..'));
function lireConfig(racine = RACINE_DEDUITE, programme = PROGRAMME) {
  const studio = require('./studio');
  const candidats = [process.env.WORKSHOP_CONFIG, studio.resoudre(racine, 'Databases/Taches/workshop.json'), path.join(racine, 'Database', 'Taches', 'workshop.json'), path.join(programme, 'workshop.json')].filter(Boolean);
  for (const f of candidats) {
    try { return Object.assign(JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '')), { _fichier: path.resolve(f) }); } catch (e) { if (e.code !== 'ENOENT') throw new Error('config du Workshop illisible (' + f + ') : ' + e.message); }
  }
  return { _fichier: '' };
}
const CONFIG = lireConfig();
const ENGINE = path.resolve(RACINE_DEDUITE, CONFIG.racine || '.');
const RACINE = ENGINE;
const depuisRacine = (v, defaut) => require('./studio').resoudre(ENGINE, v || defaut);
const PROGRAMME_REL = path.relative(ENGINE, PROGRAMME).split(path.sep).join('/');
const DONNEES_DEFAUT = CONFIG._fichier ? depuisRacine(CONFIG.donnees, 'Databases/Taches') : path.join(PROGRAMME, 'data');
const CLASSEUR = CONFIG._fichier ? depuisRacine(CONFIG.classeur, 'Databases/Classeur/classeur.db') : path.join(DONNEES_DEFAUT, 'classeur.db');
const SCENE = CONFIG._fichier ? depuisRacine(CONFIG.scene, path.join(DONNEES_DEFAUT, 'scene')) : path.join(DONNEES_DEFAUT, 'scene');
function donneesEssai() { return process.env.GROK_DONNEES || ''; }
function donnees() { return path.resolve(donneesEssai() || DONNEES_DEFAUT); }
// Only for read-only project discovery. Never redirect migrations or writers.
function baseLectureProjets(locale) {
  // Un worktree lié lit le registre partagé du dépôt principal, même si une base locale vide (Tools/Workshop/data) existe.
  // Les essais isolés (config, GROK_DONNEES, GROK_TACHES_DB, GROK_PROJETS) gardent toujours leur propre base.
  if (process.env.WORKSHOP_CONFIG || donneesEssai() || process.env.GROK_TACHES_DB || process.env.GROK_PROJETS) return locale;
  const racine = require('./worktree').mainCheckout(ENGINE);
  if (!racine) return locale;
  if (CONFIG._fichier && !fs.existsSync(require('./studio').resoudre(racine,'Databases/Taches/taches.db'))) return locale;
  const config = lireConfig(racine, path.join(racine,'Tools','Workshop'));
  const dossier = config._fichier ? path.resolve(racine, config.racine || '.', config.donnees || 'Databases/Taches')
    : path.join(racine,'Tools/Workshop/data');
  return path.join(dossier,'taches.db');
}
const programme = (...p) => path.join(PROGRAMME, ...p);
// Réglage propre à l'installation (clé de workshop.json, ou de son fichier <nom>.json à côté) : la config gagne ; sinon le fichier
// Database/Taches/<nom>.json (hors git) ; sinon le défaut neutre du programme. Le programme exporté n'en contient aucun.
const dossierConfig = () => CONFIG._fichier ? path.dirname(CONFIG._fichier) : require('./studio').emplacement('Databases', ENGINE) + path.sep + 'Taches';
function reglage(nom, defaut) {
  // Essais : GROK_REGLAGE_<NOM> = le réglage en JSON, prioritaire (aucun fichier de l'installation n'est lu).
  const essai = process.env['GROK_REGLAGE_' + String(nom).toUpperCase().replace(/[^A-Z0-9]/g, '_')];
  if (essai) return JSON.parse(essai);
  if (CONFIG[nom] !== undefined) return CONFIG[nom];
  try { return JSON.parse(fs.readFileSync(path.join(dossierConfig(), nom + '.json'), 'utf8').replace(/^\uFEFF/, '')); } catch (e) { if (e.code !== 'ENOENT') throw new Error('réglage ' + nom + ' illisible : ' + e.message); }
  return defaut;
}
// Chemin d'un fichier propre à l'installation (clé de la config, sinon Database/Taches/<defaut>) ; '' si la clé vaut false (aucun fichier).
function fichierReglage(nom, defaut) { const v = CONFIG[nom]; if (v === false || v === '') return ''; return v ? path.resolve(ENGINE, v) : path.join(dossierConfig(), defaut); }
const commande = rel => 'node ' + PROGRAMME_REL + '/' + rel;

// --- Espace temporaire du studio ---
const TEMP_JOURS_DEFAUT = 2 / 24;
const TEMP_INTERVALLE_MS = 60 * 60 * 1000;
const MARQUE_MENAGE = '.dernier-menage';
const JOUR_MS = 24 * 60 * 60 * 1000;

// Chemin de l'espace temporaire, sans le créer. GROK_TEMP (essais isolés) remplace <racine>/Tools/Workshop/Workspace/Temp.
const scratch = require('./temp');
function cheminTempStudio() { return scratch.root(ENGINE); }

function tempStudio(options) {
  const dossier = cheminTempStudio();
  if (options?.menage !== false) { try { menageTempStudio({ quotidien:true }); } catch { /* cleanup is optional */ } }
  return scratch.folder(dossier,options?.tache);
}

function tempStudioUnique(prefixe, options) {
  const base = tempStudio(options);
  let propre = String(prefixe == null || prefixe === '' ? 'tmp-' : prefixe).replace(/[\\/:*?"<>|]/g, '-');
  // « . » et « .. » sont des segments de chemin : path.join les résout hors du dossier, et mkdtemp crée alors à côté.
  if (!memeChemin(path.dirname(path.resolve(base, propre)), path.resolve(base))) propre = 'tmp-';
  const cree = fs.mkdtempSync(path.join(base, propre));
  if (!memeChemin(path.dirname(path.resolve(cree)), path.resolve(base))) {
    throw new Error('tempStudioUnique : le sous-dossier sortirait de l\'espace temporaire');
  }
  return cree;
}

// A caller naming its own trial folder cannot cross into another task or follow links.
function trialPath(destination,task=process.env.GROK_TRIAL_ID) {
  if (process.env.GROK_TRIAL_ID && task!==process.env.GROK_TRIAL_ID) throw Error('Use the assigned trial folder');
  const base = tempStudio({tache:task}), rel = path.relative(base,destination);
  if (!rel || path.isAbsolute(rel) || rel==='..' || rel.startsWith('..'+path.sep) ||
      (!task && /^T-[0-9]+$/i.test(rel.split(path.sep)[0]))) throw Error('Use a fresh temporary folder under '+base);
  let current = base;
  for (const part of rel.split(path.sep)) {
    current = path.join(current,part);
    if (fs.lstatSync(current,{throwIfNoEntry:false})?.isSymbolicLink()) throw Error('Linked trial path');
  }
  return current;
}

function memeChemin(a, b) { return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b; }
function sousDossier(racine, cible) {
  const r = path.resolve(racine), c = path.resolve(cible);
  const rel = path.relative(r, c);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

// Date la plus récente de l'entrée et de son contenu, sans suivre les jonctions ni les liens.
function plusRecent(p, st) {
  let t = st.mtimeMs;
  if (st.isSymbolicLink() || !st.isDirectory()) return t;
  let noms;
  try { noms = fs.readdirSync(p); } catch (e) { return Infinity; } // illisible : on ne le juge pas vieux
  for (const n of noms) {
    const c = path.join(p, n);
    let s; try { s = fs.lstatSync(c); } catch (e) { return Infinity; }
    t = Math.max(t, plusRecent(c, s));
  }
  return t;
}

// Supprime une entrée sans suivre les jonctions ni les liens ; une erreur (fichier en cours d'utilisation...) est ignorée.
function supprimerSansSuivre(p, racine) {
  if (!sousDossier(racine, p)) return false;
  let st; try { st = fs.lstatSync(p); } catch (e) { return e.code === 'ENOENT'; }
  try {
    if (st.isSymbolicLink()) {
      try { fs.unlinkSync(p); } catch (e) { fs.rmdirSync(p); } // jonction de dossier : rmdir retire le lien seul
      return true;
    }
    if (st.isDirectory()) {
      let noms = []; try { noms = fs.readdirSync(p); } catch (e) { return false; }
      for (const n of noms) supprimerSansSuivre(path.join(p, n), racine);
      fs.rmdirSync(p);
      return true;
    }
    fs.unlinkSync(p);
    return true;
  } catch (e) { return false; }
}

// Keep temporary entries used by this process or referenced by another running process.
function usageTempStudio() {
  let commandes;
  const normaliser = s => process.platform === 'win32' ? String(s).replace(/\\/g,'/').toLowerCase() : String(s);
  return function (p) {
    const absolu=path.resolve(p);
    for(const a of [process.cwd(),process.env.TEMP,process.env.TMP,process.env.TMPDIR]) {
      if(!a)continue;
      const x=path.resolve(a);
      if(memeChemin(x,absolu)||sousDossier(absolu,x))return true;
    }
    if(!commandes) {
      commandes=[];
      try {
        const cp=require('child_process');
        if(process.platform==='win32') {
          const script="[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-CimInstance Win32_Process -ErrorAction Stop | ForEach-Object { $_.ExecutablePath; $_.CommandLine }";
          const out=cp.execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,timeout:15000,maxBuffer:16*1024*1024,stdio:['ignore','pipe','ignore']});
          commandes=out.split(/\r?\n/).filter(Boolean).map(normaliser);
        } else if(fs.existsSync('/proc')) {
          for(const pid of fs.readdirSync('/proc').filter(x=>/^\d+$/.test(x))) {
            try {
              commandes.push(normaliser(fs.readFileSync('/proc/'+pid+'/cmdline','utf8')));
              commandes.push(normaliser(fs.readlinkSync('/proc/'+pid+'/cwd')));
            } catch {}
          }
        }
      } catch { commandes=null; }
    }
    if(commandes===null) { commandes=[null]; }
    if(commandes.length===1 && commandes[0]===null) return 'unknown';
    const cible=normaliser(absolu);
    return commandes.some(c=> {
      let i=c.indexOf(cible);
      while(i>=0) {
        const fin=c[i+cible.length];
        if(fin===undefined || /[\s"'=;,/)]/.test(fin))return true;
        i=c.indexOf(cible,i+1);
      }
      return false;
    });
  };
}

// options : { jours, force, maintenant }. Sans force, ne refait rien si le dernier passage date de moins d'une heure.
function menageTempStudio(options) {
  const o = options || {};
  const dossier = cheminTempStudio();
  const bilan = { dossier, fait: false, supprimes: [], gardes: [], erreurs: [] };
  let stRacine;
  try { stRacine = fs.lstatSync(dossier); } catch (e) { bilan.raison = 'absent'; return bilan; }
  if (stRacine.isSymbolicLink() || !stRacine.isDirectory()) { bilan.raison = 'pas-un-dossier-reel'; return bilan; }
  const maintenant = o.maintenant != null ? Number(o.maintenant) : Date.now();
  const marque = path.join(dossier, MARQUE_MENAGE);
  if (!o.force) {
    try {
      const dernier = Number(String(fs.readFileSync(marque, 'utf8')).trim());
      if (Number.isFinite(dernier) && dernier <= maintenant && maintenant - dernier < TEMP_INTERVALLE_MS) { bilan.raison = 'deja-fait-aujourdhui'; return bilan; }
    } catch (e) { /* pas de marque : premier passage */ }
  }
  let jours = o.jours != null ? Number(o.jours) : (process.env.GROK_TEMP_JOURS ? Number(process.env.GROK_TEMP_JOURS) : TEMP_JOURS_DEFAUT);
  if (!Number.isFinite(jours) || jours < 0) jours = TEMP_JOURS_DEFAUT;
  const limite = maintenant - jours * JOUR_MS;
  // La marque est écrite avant le passage : deux appels rapprochés ne refont pas le ménage.
  try { fs.writeFileSync(marque, String(maintenant)); } catch (e) { bilan.erreurs.push(marque); }
  let noms = [];
  try { noms = fs.readdirSync(dossier); } catch (e) { bilan.raison = 'illisible'; return bilan; }
  // Only expired task folders need a status lookup. Unknown ownership stays intact.
  let closed;
  function released(id) {
    if (!/^T-[0-9]+$/i.test(id)) return true;
    if (!closed) {
      let db;
      closed=new Set();
      try {
        const task=require('../../Tools/Workshop/Core/etats').TACHE;
        const file=process.env.GROK_TACHES_DB || path.join(donnees(),'taches.db');
        db=new (require('node:sqlite').DatabaseSync)(file,{readOnly:true});
        const statuses=[task.VALIDEE,...task.MORTES];
        const rows=db.prepare('SELECT id FROM taches WHERE etat IN ('+statuses.map(()=>'?').join(',')+')').all(...statuses);
        closed=new Set(rows.map(r=>r.id));
      } catch { bilan.erreurs.push('task status unavailable'); }
      finally { db?.close(); }
    }
    return closed.has(id);
  }
  const utilise = usageTempStudio();
  for (const n of noms) {
    if (n === MARQUE_MENAGE) continue;
    const p = path.join(dossier, n);
    if (!sousDossier(dossier, p) || !memeChemin(path.dirname(path.resolve(p)), path.resolve(dossier))) continue;
    if (/^(playtime)$/i.test(n) || /p14c|p112i|pieces-lg/i.test(n) || /^ASK$/i.test(n)) { bilan.gardes.push(n); continue; }
    let st; try { st = fs.lstatSync(p); } catch (e) { continue; }
    // A validated, discarded or merged task no longer needs its scratch space.
    const termine = /^T-[0-9]+$/i.test(n) && o.jours == null && !process.env.GROK_TEMP_JOURS;
    const recent = plusRecent(p, st);
    const expire = recent < limite || (termine && Number.isFinite(recent) && released(n));
    if (expire && released(n)) {
      const actif=utilise(p);
      if(actif) { bilan.gardes.push(n); if(actif==='unknown' && !bilan.erreurs.includes('running processes unavailable')) bilan.erreurs.push('running processes unavailable'); continue; }
      if (supprimerSansSuivre(p, dossier) && !fs.existsSync(p)) bilan.supprimes.push(n); else bilan.erreurs.push(n);
    } else bilan.gardes.push(n);
  }
  bilan.fait = true;
  return bilan;
}


function redirigerTempStudio() { return scratch.redirect(tempStudio()); }
module.exports = { redirigerTempStudio, ENGINE, RACINE, PROGRAMME, PROGRAMME_REL, CONFIG, DONNEES_DEFAUT, CLASSEUR, SCENE, donnees, donneesEssai, programme, commande, reglage, fichierReglage, cheminTempStudio, tempStudio, tempStudioUnique, trialPath, menageTempStudio };
// Ligne de commande (scripts PowerShell et Python) : node chemins.js donnees|programme|classeur|racine|scene|temp -> le chemin absolu, seul sur sa ligne.
//   node chemins.js menage-temp [--jours N] [--quotidien]   ménage de l'espace temporaire, lancé à la demande (--quotidien : respecte la limite d'un passage par jour).
function runCli() {
  const cmd = process.argv[2];
  if (cmd === 'menage-temp') {
    const args = process.argv.slice(3);
    const o = { force: !args.includes('--quotidien') };
    const i = args.indexOf('--jours');
    if (i >= 0) o.jours = Number(args[i + 1]);
    const b = menageTempStudio(o);
    console.log(JSON.stringify(b));
    return;
  }
  if (cmd === 'temp') { console.log(tempStudio()); return; }
  const v = { donnees: donnees(), programme: PROGRAMME, classeur: CLASSEUR, racine: ENGINE, scene: SCENE }[cmd];
  if (!v) { console.error('usage : node chemins.js donnees|programme|classeur|racine|scene|temp|menage-temp'); process.exitCode = 2; } else console.log(v);
}
module.exports.runCli = runCli;
module.exports.baseLectureProjets = baseLectureProjets;
if (require.main === module) runCli();
// T-000879 : un fichier protege ne peut pas charger la redirection lui-meme.
// Tools/TriCatalogue/test-catalogue-tout.js charge ce helper avant son premier os.tmpdir().
// La redirection ne s'applique qu'au chargement comme module, pas a la commande en ligne, et pas quand GROK_TEMP designe un essai isole.
if (require.main !== module && !process.env.GROK_TEMP) {
  try { redirigerTempStudio(); } catch (e) { /* le chemin du studio ne doit pas empecher de lire les chemins */ }
}
