'use strict';
// 30 dec. 2026 : un seul gestionnaire de mise a jour. En plus des versions enregistrees d'une tache validee
// (deploiement.js), il prend en compte le travail fait directement dans l'arbre, sans enregistrement :
// apres un temps calme, si rien n'est en cours, il verifie le nouveau code avant de basculer et garde
// une copie de la derniere version qui fonctionnait pour y revenir si la nouvelle ne demarre pas.
// Le lanceur passe par ce meme gestionnaire.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn, execFile } = require('node:child_process');
const releve = require('./releve');

const ZONES = ['Tools/Workshop', 'Launcher'];
const CODE = /\.(?:[cm]?js|json|html|css)$/i;
const TEST = /(?:^|\/)(?:test[-.]|tests?\/|.*\.test\.)/i;
const IGNORE = new Set(['workspace', 'node_modules', 'assets', 'data', 'saved', 'intermediate', 'binaries', 'deriveddatacache']);
const ECRITS_PAR_LE_SERVICE = new Set(['Tools/Workshop/Core/langue/choix.json']);
const FINIES = new Set(['validee', 'jetee', 'fusionnee']);

function depot() { return releve.depot(); }
function fichierEtat() { return path.join(path.dirname(releve.fichierEtat()), 'mise-a-jour-directe.json'); }
function dossierCopie() { return require('../../../Launcher/Storage/studio').resoudre(depot(), 'Databases/Workshop/copie-saine'); }
function baseChargee() { return require('../Core/installation').root; }
function estSurCopie() { return baseChargee().toLowerCase() === path.resolve(dossierCopie()).toLowerCase(); }
function calmeMs() { const n = Number(process.env.WORKSHOP_MAJ_CALME_MS); return Number.isFinite(n) && n >= 0 ? n : 45000; }
function lire() { try { return JSON.parse(fs.readFileSync(fichierEtat(), 'utf8').replace(/^\uFEFF/, '')); } catch { return {}; } }
function ecrire(e) {
  const f = fichierEtat();
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = f + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(e, null, 2));
  fs.renameSync(tmp, f);
  return e;
}
function journal(ligne) { try { fs.appendFileSync(releve.fichierEtat() + '.log', new Date().toISOString() + '  direct : ' + ligne + '\n'); } catch {} }

// Fichiers d'execution : code, pages et styles du Workshop, du noyau et du lanceur, hors essais.
function installedFolder(source,name) {
  const group=path.basename(source);
  const target=group==='Core'?'../Launcher':null;
  const from=path.join(source,name);
  return target && fs.lstatSync(from).isSymbolicLink() &&
      !path.relative(fs.realpathSync(from),path.resolve(source,target,name));
}
function fichiers(base = depot()) {
  const out = [];
  const voir = function (dir, rel, prof) {
    if (prof > 12) return;
    let l; try { l = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const d of l) {
      const r = rel + '/' + d.name;
      if (d.isDirectory() || (prof===0 && d.isSymbolicLink() && installedFolder(dir,d.name))) { if (!d.name.startsWith('.') && !IGNORE.has(d.name.toLowerCase())) voir(path.join(dir, d.name), r, prof + 1); }
      else if (d.isFile() && CODE.test(d.name) && !TEST.test(r) && !ECRITS_PAR_LE_SERVICE.has(r)) out.push(r);
    }
  };
  for (const z of ZONES) voir(path.join(base, z), z, 0);
  return out.sort();
}
// Empreinte = liste des fichiers + contenu : une suppression ou un renommage compte aussi.
function empreinte(base = depot(), filtre = null) {
  const h = crypto.createHash('sha1'), carte = {};
  for (const r of fichiers(base)) {
    if (filtre && !filtre(r)) continue;
    let c; try { c = fs.readFileSync(path.join(base, r)); } catch { continue; }
    const f = crypto.createHash('sha1').update(c).digest('hex');
    carte[r] = f; h.update(r + ':' + f + '\n');
  }
  return { hash: h.digest('hex'), carte };
}
const pourLanceur = r => r.startsWith('Launcher/') || r === 'Tools/Workshop/Interface/tools.js';

// Copie autonome de la derniere version qui fonctionnait : code seulement (Workshop, Core, Launcher),
// aucune jonction ni lien vers le depot reel (chemins.js et WORKSHOP_DEPOT retrouvent la racine reelle).
function retirerLiens(dir) {
  let l; try { l = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const d of l) {
    const f = path.join(dir, d.name);
    let st; try { st = fs.lstatSync(f); } catch { continue; }
    if (st.isSymbolicLink()) { try { fs.rmdirSync(f); } catch { try { fs.unlinkSync(f); } catch {} } }
    else if (st.isDirectory()) retirerLiens(f);
  }
}
function effacerSansSuivre(dir) {
  let st; try { st = fs.lstatSync(dir); } catch { return; }
  if (st.isSymbolicLink()) { try { fs.rmdirSync(dir); } catch {} return; }
  retirerLiens(dir);
  fs.rmSync(dir, { recursive: true, force: true });
}
// Le dossier de destination d'un essai peut se trouver sous Tools/Workshop/Workspace/Temp.
function copierProgramme(source, dest, filter = () => true) {
  fs.mkdirSync(dest, {recursive:true});
  for (const name of fs.readdirSync(source)) {
    if (['workspace','data'].includes(name.toLowerCase())) continue;
    const from=path.join(source,name);
    // Compatibility links for shared Launcher modules must become ordinary
    // files in a recovery copy. Never follow arbitrary workspace links.
    const installed=installedFolder(source,name);
    fs.cpSync(installed?fs.realpathSync(from):from, path.join(dest,name), {recursive:true,
      filter:(file,out)=>!['workspace','data'].includes(path.basename(file).toLowerCase()) && filter(file,out)
    });
  }
}
function copier(base, dest) {
  const tmp = dest + '.tmp-' + process.pid;
  effacerSansSuivre(tmp);
  fs.mkdirSync(tmp, { recursive: true });
  for (const z of ZONES) copierProgramme(path.join(base, z), path.join(tmp, z));
  effacerSansSuivre(dest);
  fs.renameSync(tmp, dest);
}
function copiePrete() { return fs.existsSync(path.join(dossierCopie(), 'Tools', 'Workshop', 'Interface', 'serveur.js')); }
function garderCopie(hash) {
  copier(depot(), dossierCopie());
  const e = lire(); e.copie = hash; ecrire(e);
}

// Un changement appartient-il a une tache du Workshop encore en cours ou pas encore validee ?
// Oui si le fichier a ete modifie pendant une passe d'une telle tache.
function changementsDeTache(db, avant, apres) {
  const changes = [];
  for (const r of new Set([...Object.keys(avant || {}), ...Object.keys(apres || {})])) if ((avant || {})[r] !== (apres || {})[r]) changes.push(r);
  if (!changes.length) return [];
  let passes = [];
  try {
    let rows;
    try { rows = db.prepare("SELECT p.debut, p.fin, p.tache, t.etat FROM passes p JOIN taches t ON t.id = p.tache WHERE COALESCE(p.outil,'') <> 'externe'").all(); }
    catch { rows = db.prepare('SELECT p.debut, p.fin, p.tache, t.etat FROM passes p JOIN taches t ON t.id = p.tache').all(); }
    passes = rows.filter(p => !p.fin && !FINIES.has(p.etat));
  } catch { return []; }
  if (!passes.length) return [];
  const base = depot(), tenus = [];
  for (const r of changes) {
    let t; try { t = fs.statSync(path.join(base, r)).mtimeMs; } catch { t = Date.now(); }
    if (passes.some(p => { const d = Date.parse(p.debut) - 2000, f = p.fin ? Date.parse(p.fin) + 2000 : Infinity; return t >= d && t <= f; })) tenus.push(r);
  }
  return tenus;
}

// ---- Workshop ----
let charge = null; // empreinte du code charge par ce processus
function noterDemarrage() {
  try {
    charge = empreinte(baseChargee());
    const e = lire();
    if (estSurCopie()) return; // on sert la copie : ne jamais l'ecraser
    if (e.essai && e.essaiLance) return; // essai en cours : la garde et la sonde decident
    if (e.servir === 'copie') return;
    if (e.copie !== charge.hash || !copiePrete()) garderCopie(charge.hash);
    if (e.empreinte !== charge.hash) { e.empreinte = charge.hash; ecrire(e); }
  } catch (err) { journal('demarrage : ' + err.message); }
}
function servirCopie() { const e = lire(); return e.servir === 'copie' && !e.essai; }

// Appele par releve.choisir (donc par la garde) quand rien n'ecoute.
function choisir() {
  const e = lire();
  if (e.essai) {
    if (!e.essaiLance) { e.essaiLance = true; e.essaiTentatives = 1; e.essaiDepuis = Date.now(); ecrire(e); journal('lancement de la version directe en essai ' + String(e.essai).slice(0, 12)); return null; }
    if ((e.essaiTentatives || 1) < 2) { e.essaiTentatives = 2; e.essaiDepuis = Date.now(); ecrire(e); journal('nouvelle tentative de la version directe en essai ' + String(e.essai).slice(0, 12)); return null; }
    e.refusees = e.refusees || [];
    if (!e.refusees.includes(e.essai)) e.refusees.push(e.essai);
    journal('version directe en essai ' + String(e.essai).slice(0, 12) + ' tombee : retour a la derniere version qui fonctionnait');
    e.essai = null; e.essaiLance = false; e.essaiTentatives = 0; e.essaiOkDepuis = null;
    if (copiePrete()) { e.servir = 'copie'; ecrire(e); return copie(); }
    e.servir = 'arbre'; ecrire(e); return null;
  }
  if (e.servir === 'copie' && copiePrete()) return copie();
  return null;
}
function copie() { return { mode: 'saine', script: path.join(dossierCopie(), 'Tools', 'Workshop', 'Interface', 'serveur.js'), revision: '' }; }
function sondeOk(maintenant = Date.now()) {
  const e = lire();
  if (!e.essai || !e.essaiLance) return;
  if (!e.essaiOkDepuis) { e.essaiOkDepuis = maintenant; ecrire(e); return; }
  const stable = Number(process.env.WORKSHOP_RELEVE_STABLE_MS);
  if (maintenant - e.essaiOkDepuis < (Number.isFinite(stable) && stable >= 0 ? stable : 60000)) return;
  e.essai = null; e.essaiLance = false; e.essaiTentatives = 0; e.essaiOkDepuis = null; e.servir = 'arbre'; e.empreinte = charge ? charge.hash : e.empreinte; ecrire(e);
  try { if (charge) garderCopie(charge.hash); } catch (err) { journal('copie impossible : ' + err.message); }
  journal('version directe en essai confirmee');
}
function gele() {
  const e = lire();
  if (!e.essai || !e.essaiLance) return;
  e.refusees = e.refusees || [];
  if (!e.refusees.includes(e.essai)) e.refusees.push(e.essai);
  e.essai = null; e.essaiLance = false; e.essaiTentatives = 0; e.essaiOkDepuis = null; e.servir = copiePrete() ? 'copie' : 'arbre'; ecrire(e);
  journal('version directe en essai gelee : retour a la derniere version qui fonctionnait');
}

// ---- Lanceur ----
function portLanceur() {
  if (process.env.GROK_LAUNCHER_PORT) return Number(process.env.GROK_LAUNCHER_PORT);
  return 20000 + parseInt(crypto.createHash('sha256').update(depot()).digest('hex').slice(0, 8), 16) % 20000;
}
async function lanceurRepond(port, delai = 3000) {
  try { const r = await fetch('http://127.0.0.1:' + port + '/installation', { signal: AbortSignal.timeout(delai) }); return r.ok; } catch { return false; }
}
function demarrerLanceur(script, port) {
  const child = spawn(process.execPath, [script, '--ui', '--no-open'], { cwd: depot(), detached: true, stdio: 'ignore', windowsHide: true,
    env: { ...process.env, GROK_LAUNCHER_PORT: String(port), WORKSHOP_DEPOT: depot() } });
  child.unref();
}
async function arreterLanceur(port) {
  try { await fetch('http://127.0.0.1:' + port + '/api/arreter', { method: 'POST', headers: { Origin: 'http://127.0.0.1:' + port, 'X-Launcher': 'arreter' }, signal: AbortSignal.timeout(3000) }); } catch {}
  for (let i = 0; i < 20 && await lanceurRepond(port, 500); i++) await new Promise(r => setTimeout(r, 250));
}
async function essayerLanceur(script) {
  const port = 20000 + Math.floor(Math.random() * 20000) + 20000; // port d'essai haut, hors du port reel
  const child = spawn(process.execPath, [script, '--ui', '--no-open'], { cwd: path.dirname(path.dirname(script)), stdio: 'ignore', windowsHide: true,
    env: { ...process.env, GROK_LAUNCHER_PORT: String(port) } });
  const sortie = new Promise(r => child.once('exit', r));
  try {
    for (let i = 0; i < 40; i++) {
      if (child.exitCode !== null) return false;
      if (await lanceurRepond(port, 500)) {
        try { const r = await fetch('http://127.0.0.1:' + port + '/inventory', { signal: AbortSignal.timeout(5000) }); if (!r.ok) return false; } catch { return false; }
        return true;
      }
      await new Promise(r => setTimeout(r, 250));
    }
    return false;
  } finally {
    try { await fetch('http://127.0.0.1:' + port + '/api/arreter', { method: 'POST', headers: { Origin: 'http://127.0.0.1:' + port, 'X-Launcher': 'arreter' }, signal: AbortSignal.timeout(2000) }); } catch {}
    await Promise.race([sortie, new Promise(r => setTimeout(r, 2000))]);
    if (child.exitCode === null) try { child.kill(); } catch {}
  }
}


// ---- Surveillance commune (appelee par deploiement.monitor) ----
const suivi = { w: { vu: null, depuis: 0, dit: '' }, l: { vu: null, depuis: 0, dit: '', charge: null, depart: null } };
function dire(s, cle, ligne) { if (s.dit !== cle) { s.dit = cle; if (ligne) journal(ligne); } }
async function tete(cwd) { try { return releve.revisionArbre(); } catch { return null; } }

// Rend l'etat du travail direct, ou null si rien a faire.
async function surveillerWorkshop({ cwd = depot(), loaded, db, idle, release, check, guard }) {
  if (path.resolve(cwd) !== depot()) return null; // essai dans une copie : le travail direct ne suit que le depot servi
  if (!charge) noterDemarrage();
  const s = suivi.w, maintenant = Date.now();
  const surCopie = estSurCopie();
  const actuel = empreinte(cwd);
  if (!surCopie && actuel.hash === charge.hash) { s.vu = actuel.hash; return null; }
  if (s.vu !== actuel.hash) { s.vu = actuel.hash; s.depuis = maintenant; return 'direct-calme'; }
  if (maintenant - s.depuis < calmeMs()) return 'direct-calme';
  const e = lire();
  if ((e.refusees || []).includes(actuel.hash)) { dire(s, 'refus' + actuel.hash, ''); return 'direct-refusee'; }
  if (e.essai) return 'direct-essai';
  // Une version enregistree depuis le demarrage suit le chemin des taches.
  if (loaded && (await tete(cwd)) !== loaded) return null;
  const tenus = changementsDeTache(db(), charge.carte, actuel.carte);
  if (tenus.length) { dire(s, 'tache' + actuel.hash, 'changement direct retenu : il vient d une tache en cours ou non validee (' + tenus.join(', ') + ')'); return 'direct-tache'; }
  if (!idle() || !require('./deploiement').ready(db(), [])) return 'direct-attente';
  if (guard && !await guard()) return 'direct-attente';
  try { await check(); }
  catch (err) {
    const f = lire(); f.refusees = f.refusees || []; if (!f.refusees.includes(actuel.hash)) f.refusees.push(actuel.hash); ecrire(f);
    journal('nouveau code direct ' + actuel.hash.slice(0, 12) + ' refuse avant bascule (' + String(err.message).split('\n')[0] + ') : la version en place continue');
    return 'direct-refusee';
  }
  // Le code a-t-il encore change pendant la verification ?
  if (empreinte(cwd).hash !== actuel.hash) { s.vu = null; return 'direct-calme'; }
  if (!idle() || !require('./deploiement').ready(db(), [])) return 'direct-attente';
  const f = lire();
  if (!surCopie && (f.servir !== 'copie' || !copiePrete())) { try { garderCopie(charge.hash); } catch (err) { journal('copie de secours impossible : ' + err.message); } }
  const g = lire();
  g.essai = actuel.hash; g.essaiLance = false; g.essaiTentatives = 0; g.essaiOkDepuis = null; g.servir = 'arbre'; ecrire(g);
  journal('changement direct ' + charge.hash.slice(0, 12) + ' -> ' + actuel.hash.slice(0, 12) + ' : bascule du Workshop');
  release(actuel.hash);
  return 'direct-bascule';
}

async function pidLanceur(port) {
  try {
    const r = await require('node:util').promisify(execFile)('netstat', ['-ano', '-p', 'tcp'], { windowsHide: true, encoding: 'utf8', timeout: 10000 });
    for (const ligne of r.stdout.split(/\r?\n/)) {
      const m = ligne.trim().split(/\s+/);
      if (m.length >= 5 && m[0] === 'TCP' && m[1].endsWith(':' + port) && m[3] === 'LISTENING') return Number(m[4]);
    }
  } catch {}
  return null;
}
function departProcessus(pid) {
  try { return require('node:util').promisify(execFile)('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '(Get-Process -Id ' + Number(pid) + ').StartTime.ToUniversalTime().Ticks'], { windowsHide: true, encoding: 'utf8', timeout: 10000 }).then(r => Number(r.stdout.trim())).catch(() => null); } catch { return null; }
}
function plusRecent(cwd, filtre) {
  let max = 0;
  for (const r of fichiers(cwd)) { if (!filtre(r)) continue; try { max = Math.max(max, fs.statSync(path.join(cwd, r)).mtimeMs); } catch {} }
  return max;
}

async function surveillerLanceur({ cwd = depot(), db, idle }) {
  if (path.resolve(cwd) !== depot() || (process.env.WORKSHOP_RELEVE_ISOLE === '1' && process.env.WORKSHOP_MAJ_LANCEUR_ESSAI !== '1')) return null;
  const s = suivi.l, port = portLanceur(), maintenant = Date.now();
  const actuel = empreinte(cwd, pourLanceur);
  const enLigne = await lanceurRepond(port);
  const e = lire(); e.lanceur = e.lanceur || {};
  if (!enLigne) {
    // Lanceur tombe pendant son essai : revenir a la copie.
    if (e.lanceur.essai) {
      e.lanceur.refusees = e.lanceur.refusees || [];
      if (!e.lanceur.refusees.includes(e.lanceur.essai)) e.lanceur.refusees.push(e.lanceur.essai);
      e.lanceur.essai = null; ecrire(e);
      const secours = path.join(dossierCopie(), 'Launcher', 'index.js');
      if (fs.existsSync(secours)) { demarrerLanceur(secours, port); journal('lanceur en essai tombe : relance de la derniere version qui fonctionnait'); }
      return 'lanceur-retour';
    }
    return null; // lanceur ferme : on ne le demarre pas de force
  }
  if (e.lanceur.essai) {
    if (!e.lanceur.essaiDepuis) { e.lanceur.essaiDepuis = maintenant; ecrire(e); }
    if (maintenant - e.lanceur.essaiDepuis > 60000) { e.lanceur.essai = null; e.lanceur.essaiDepuis = null; e.lanceur.charge = actuel.hash; ecrire(e); if (!estSurCopie()) { try { garderCopie(charge ? charge.hash : empreinte(cwd).hash); } catch {} } journal('lanceur en essai confirme'); }
    return 'lanceur-essai';
  }
  if (!s.charge) {
    // Au demarrage : le lanceur est a jour si son processus est parti apres la derniere modification de son code.
    const pid = await pidLanceur(port);
    const ticks = pid ? await departProcessus(pid) : null;
    const departMs = ticks ? ticks / 1e4 - 62135596800000 : null;
    s.charge = (departMs === null || departMs >= plusRecent(cwd, pourLanceur)) ? actuel.hash : (e.lanceur.charge || 'inconnu'); s.carte = s.charge === actuel.hash ? actuel.carte : {};
  }
  if (actuel.hash === s.charge) { s.vu = actuel.hash; return null; }
  if (s.vu !== actuel.hash) { s.vu = actuel.hash; s.depuis = maintenant; return 'lanceur-calme'; }
  if (maintenant - s.depuis < calmeMs()) return 'lanceur-calme';
  if ((e.lanceur.refusees || []).includes(actuel.hash)) return 'lanceur-refuse';
  const avant = empreinte(cwd, pourLanceur); // attribution : comparer au contenu charge est impossible, utiliser les fichiers modifies depuis le depart
  const tenus = changementsDeTache(db(), s.carte || {}, actuel.carte);
  if (tenus.length) { dire(s, 'tache' + actuel.hash, 'lanceur : changement direct retenu, tache en cours ou non validee'); return 'lanceur-tache'; }
  if (!idle() || !require('./deploiement').ready(db(), [])) return 'lanceur-attente';
  const script = path.join(cwd, 'Launcher', 'index.js');
  if (!await essayerLanceur(script)) {
    const f = lire(); f.lanceur = f.lanceur || {}; f.lanceur.refusees = f.lanceur.refusees || [];
    if (!f.lanceur.refusees.includes(actuel.hash)) f.lanceur.refusees.push(actuel.hash);
    ecrire(f); journal('nouveau code du lanceur ' + actuel.hash.slice(0, 12) + ' refuse avant bascule : le lanceur en place continue');
    return 'lanceur-refuse';
  }
  if (empreinte(cwd, pourLanceur).hash !== actuel.hash) { s.vu = null; return 'lanceur-calme'; }
  const f = lire(); f.lanceur = f.lanceur || {};
  f.lanceur.essai = actuel.hash; f.lanceur.essaiDepuis = null; ecrire(f);
  await arreterLanceur(port);
  if (await lanceurRepond(port, 500)) {
    const g = lire(); g.lanceur = g.lanceur || {}; g.lanceur.essai = null; ecrire(g);
    journal('le lanceur en place ne s est pas arrete : pas de bascule, il continue');
    return 'lanceur-attente';
  }
  demarrerLanceur(script, port);
  let ok = false;
  for (let i = 0; i < 30 && !ok; i++) { ok = await lanceurRepond(port, 500); if (!ok) await new Promise(r => setTimeout(r, 300)); }
  if (!ok) {
    const g = lire(); g.lanceur.refusees = g.lanceur.refusees || []; if (!g.lanceur.refusees.includes(actuel.hash)) g.lanceur.refusees.push(actuel.hash); g.lanceur.essai = null; ecrire(g);
    const secours = path.join(dossierCopie(), 'Launcher', 'index.js');
    if (fs.existsSync(secours)) demarrerLanceur(secours, port);
    journal('nouveau lanceur non demarre : retour a la derniere version qui fonctionnait');
    return 'lanceur-retour';
  }
  s.charge = actuel.hash; s.carte = s.charge === actuel.hash ? actuel.carte : {};
  journal('lanceur mis a jour (' + actuel.hash.slice(0, 12) + ')');
  return 'lanceur-bascule';
}
function fichiersModifiesDepuis(cwd, chargeHash, actuel) { return actuel.carte; }

module.exports = { copierProgramme, empreinte, fichiers, lire, ecrire, fichierEtat, dossierCopie, noterDemarrage, choisir, sondeOk, gele, servirCopie,
  changementsDeTache, calmeMs, portLanceur, lanceurRepond, demarrerLanceur, arreterLanceur, essayerLanceur, pourLanceur, copiePrete, garderCopie, journal,
  surveillerWorkshop, surveillerLanceur, chargee: () => charge };
