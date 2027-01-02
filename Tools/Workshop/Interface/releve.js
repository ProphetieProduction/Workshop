'use strict';
// T-000872 : retour automatique a la derniere version saine apres un echec de releve.
// L'etat (version saine, version en essai, versions refusees) vit dans un fichier hors du serveur,
// lisible par la garde Windows quand le serveur n'existe plus. Le code sain est garde par
// "git archive" (lecture seule) sous Databases/Workshop/versions/<revision> : ni git reset,
// ni git checkout, ni restauration de base. Les donnees restent celles du depot reel, parce que
// Launcher/Storage/chemins.js retrouve la racine en remontant jusqu'au dossier Catalog/.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const depotDefaut = require('../Core/installation').root;
const HASH = /^[0-9a-f]{40}$/;
const options = { windowsHide: true, timeout: 60000, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 };

function depot() { return path.resolve(process.env.WORKSHOP_DEPOT || depotDefaut); }
function fichierEtat() {
  if (process.env.WORKSHOP_RELEVE_ETAT) return path.resolve(process.env.WORKSHOP_RELEVE_ETAT);
  const base = process.env.LOCALAPPDATA || path.join(require('node:os').homedir(), 'AppData', 'Local');
  return path.join(base, 'Workshop', 'releve-deploiement.json');
}
function dossierVersions() { return require('../../../Launcher/Storage/studio').resoudre(depot(), 'Databases/Workshop/versions'); }
function stableMs() { const n = Number(process.env.WORKSHOP_RELEVE_STABLE_MS); return Number.isFinite(n) && n >= 0 ? n : 60000; }
function git(...args) { return execFileSync('git', args, { ...options, cwd: depot() }).toString().trim(); }

function lire() {
  try { return JSON.parse(fs.readFileSync(fichierEtat(), 'utf8').replace(/^\uFEFF/, '')); } catch { return null; }
}
function ecrire(etat) {
  const f = fichierEtat();
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = f + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(etat, null, 2));
  fs.renameSync(tmp, f);
  return etat;
}
function journal(ligne) {
  try { fs.appendFileSync(fichierEtat() + '.log', new Date().toISOString() + '  ' + ligne + '\n'); } catch {}
}

function instantane(rev) { return path.join(dossierVersions(), rev); }
function scriptInstantane(rev) { return path.join(instantane(rev), 'Tools', 'Workshop', 'Interface', 'serveur.js'); }
function scriptArbre() { return path.join(depot(), 'Tools', 'Workshop', 'Interface', 'serveur.js'); }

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

// Copie en lecture seule d'une revision commitee. Le depot de travail n'est pas touche.
function archiver(rev) {
  if (!HASH.test(rev)) throw Error('revision invalide ' + rev);
  if (fs.existsSync(scriptInstantane(rev))) return instantane(rev);
  const dest = instantane(rev);
  fs.mkdirSync(dossierVersions(), { recursive: true });
  const tmp = dest + '.tmp-' + process.pid;
  effacerSansSuivre(tmp);
  fs.mkdirSync(tmp, { recursive: true });
  const tar = path.join(dossierVersions(), rev + '.' + process.pid + '.tar');
  try {
    execFileSync('git', ['archive', '--format=tar', '-o', tar, rev], { ...options, cwd: depot() });
    execFileSync('tar', ['-xf', tar, '-C', tmp], options);
  } finally { fs.rmSync(tar, { force: true }); }
  if (!fs.existsSync(path.join(tmp, 'Tools', 'Workshop', 'Interface', 'serveur.js'))) { effacerSansSuivre(tmp); throw Error('instantane incomplet ' + rev); }
  effacerSansSuivre(dest);
  fs.renameSync(tmp, dest);
  return dest;
}

function constanteVersion(rev, fichier) {
  try {
    const src = execFileSync('git', ['show', rev + ':' + fichier], { ...options, cwd: depot() }).toString();
    const m = src.match(/^const VERSION\s*=\s*(\d+)/m);
    return m ? Number(m[1]) : null;
  } catch { return null; }
}
function versionBase(fichier) {
  if (!fs.existsSync(fichier)) return null;
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(fichier, { readOnly: true });
  try { return db.prepare('PRAGMA user_version').get().user_version; } finally { db.close(); }
}
// Une releve est refusee si l'ancienne version ne pourrait plus ouvrir la base apres coup :
// le candidat declare un schema plus recent que la version saine (il pourrait migrer la base),
// ou un schema plus ancien que la base actuelle.
function compatibilite(saine, candidat) {
  const CH = require(require('../Core/installation').resolve('Launcher/Storage/chemins.js'));
  const bases = [
    ['Tools/Workshop/Core/taches.js', process.env.GROK_TACHES_DB || path.join(CH.donnees(), 'taches.db')],
    ['Tools/Workshop/Core/classeur.js', process.env.GROK_CLASSEUR_DB || CH.CLASSEUR],
  ];
  for (const [fichier, base] of bases) {
    const a = constanteVersion(saine, fichier), b = constanteVersion(candidat, fichier);
    if (a === null || b === null) continue;
    if (b > a) return { ok: false, raison: fichier + ' : schema ' + b + ' du candidat > schema ' + a + ' de la version saine' };
    let v = null; try { v = versionBase(base); } catch { v = null; }
    if (v !== null && b < v) return { ok: false, raison: fichier + ' : schema ' + b + ' du candidat < base actuelle ' + v };
  }
  return { ok: true };
}

function refusee(rev) { const e = lire(); return !!(e && Array.isArray(e.refusees) && e.refusees.includes(rev)); }
function enEssai() { const e = lire(); return !!(e && e.essai); }

// Appele par le serveur en place juste avant de ceder le port. Leve si la releve est refusee.
function preparer(saine, candidat) {
  const e = lire() || {};
  if (e.essai) throw Error('une version est encore en essai (' + e.essai.slice(0, 12) + ')');
  if ((e.refusees || []).includes(candidat)) throw Error('version refusee ' + candidat.slice(0, 12));
  const c = compatibilite(saine, candidat);
  if (!c.ok) { const err = Error('releve incompatible avec la conservation des donnees : ' + c.raison); err.incompatible = true; throw err; }
  archiver(saine);
  const etat = { depot: depot(), saine, essai: candidat, essaiLance: false, essaiOkDepuis: null, refusees: e.refusees || [], servir: 'arbre', maj: new Date().toISOString() };
  ecrire(etat);
  journal('releve preparee : saine ' + saine.slice(0, 12) + ' -> essai ' + candidat.slice(0, 12));
  return etat;
}

function revisionArbre() { try { return git('rev-parse', 'HEAD'); } catch { return null; } }

// Revision reellement chargee par ce processus.
function revisionChargee() {
  const r = process.env.WORKSHOP_REVISION;
  if (r && HASH.test(r)) return r;
  return revisionArbre();
}

function refuser(e, rev, motif) {
  e.refusees = e.refusees || [];
  if (!e.refusees.includes(rev)) e.refusees.push(rev);
  e.essai = null; e.essaiLance = false; e.essaiOkDepuis = null; e.servir = 'saine';
  journal('version en essai ' + rev.slice(0, 12) + ' jugee fautive (' + motif + ') : retour a la version saine ' + String(e.saine).slice(0, 12));
}

// La garde appelle ceci quand rien n'ecoute : rend le script serveur.js a lancer.
function choisir() {
  // Travail direct : une version directe en essai tombee, ou un retour en cours, sert la derniere copie qui fonctionnait.
  try { const d = require('./mise-a-jour-directe').choisir(); if (d) return d; } catch (err) { journal('mise a jour directe : ' + err.message); }
  const e = lire();
  if (!e || !e.saine) return { mode: 'arbre', script: scriptArbre(), revision: null };
  if (e.essai) {
    if (!e.essaiLance) {
      e.essaiLance = true; e.essaiOkDepuis = null; e.servir = 'arbre'; e.maj = new Date().toISOString();
      ecrire(e); journal('lancement de la version en essai ' + e.essai.slice(0, 12));
      return { mode: 'essai', script: scriptArbre(), revision: e.essai };
    }
    refuser(e, e.essai, 'tombee apres la releve');
  }
  if (e.servir === 'saine' && fs.existsSync(scriptInstantane(e.saine))) {
    e.maj = new Date().toISOString(); ecrire(e);
    return { mode: 'saine', script: scriptInstantane(e.saine), revision: e.saine };
  }
  if (e.servir === 'saine') journal('instantane de la version saine absent : lancement depuis l arbre de travail');
  return { mode: 'arbre', script: scriptArbre(), revision: revisionArbre() };
}

// Sonde HTTP reussie : la version en essai est confirmee saine apres la duree de stabilite.
function sondeOk(maintenant = Date.now()) {
  try { require('./mise-a-jour-directe').sondeOk(maintenant); } catch {}
  const e = lire();
  if (!e || !e.essai || !e.essaiLance) return { etat: e ? (e.essai ? 'essai-non-lance' : 'stable') : 'sans-etat' };
  if (!e.essaiOkDepuis) { e.essaiOkDepuis = maintenant; ecrire(e); return { etat: 'essai' }; }
  if (maintenant - e.essaiOkDepuis < stableMs()) return { etat: 'essai' };
  const rev = e.essai;
  try { archiver(rev); } catch (err) { journal('instantane de ' + rev.slice(0, 12) + ' impossible : ' + err.message); }
  e.saine = rev; e.essai = null; e.essaiLance = false; e.essaiOkDepuis = null; e.servir = 'arbre'; e.maj = new Date().toISOString();
  ecrire(e); journal('version en essai ' + rev.slice(0, 12) + ' confirmee saine');
  return { etat: 'confirmee' };
}
function sondeEchec() {
  const e = lire();
  if (e && e.essai && e.essaiOkDepuis) { e.essaiOkDepuis = null; ecrire(e); }
}

// La garde a arrete un serveur gele. Si c'etait la version en essai, elle est refusee.
function gele() {
  try { require('./mise-a-jour-directe').gele(); } catch {}
  const e = lire();
  if (e && e.essai && e.essaiLance) { refuser(e, e.essai, 'gelee apres la releve'); ecrire(e); return { etat: 'refusee' }; }
  return { etat: 'inchange' };
}


// Serveur disparu avec ce code de sortie. Une version saine anterieure a T-000872, relancee depuis
// son instantane, cede le port (code 0) pour deployer sans noter l'essai : si HEAD a change vers une
// version non refusee, ce depart est traite comme une releve.
function sortie(code) {
  const e = lire();
  if (!e || !e.saine || e.essai || e.servir !== 'saine') return { etat: 'inchange' };
  if (String(code) !== '0') return { etat: 'inchange' };
  const head = revisionArbre();
  if (!head || head === e.saine || (e.refusees || []).includes(head)) return { etat: 'inchange' };
  e.essai = head; e.essaiLance = false; e.essaiOkDepuis = null; e.servir = 'arbre'; e.maj = new Date().toISOString();
  ecrire(e); journal('depart normal de la version saine ' + e.saine.slice(0, 12) + ' : essai de ' + head.slice(0, 12));
  return { etat: 'essai' };
}

module.exports = { sortie, lire, ecrire, preparer, choisir, sondeOk, sondeEchec, gele, refusee, enEssai, compatibilite, archiver,
  fichierEtat, depot, revisionChargee, revisionArbre, scriptArbre, scriptInstantane };

if (require.main === module) {
  const cmd = process.argv[2];
  try {
    if (cmd === 'choisir') { const c = choisir(); process.stdout.write(c.mode + '\t' + (c.revision || '') + '\t' + c.script + '\n'); }
    else if (cmd === 'sonde-ok') console.log(JSON.stringify(sondeOk()));
    else if (cmd === 'sonde-echec') { sondeEchec(); }
    else if (cmd === 'gele') console.log(JSON.stringify(gele()));
    else if (cmd === 'sortie') console.log(JSON.stringify(sortie(process.argv[3])));
    else if (cmd === 'etat') console.log(JSON.stringify(lire(), null, 2));
    else { console.error('usage : node releve.js choisir|sonde-ok|sonde-echec|gele|etat'); process.exitCode = 2; }
  } catch (err) { console.error('releve : ' + err.message); process.exitCode = 1; }
}
