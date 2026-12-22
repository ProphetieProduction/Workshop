// Voice Forge : la fabrique des voix modèles. La recette vit en Python (recette/, « python -m recette ») ; ce module la lance
// depuis l'interface : lectures rapides (standard, état des voix, essai sans GPU) et TRAVAUX en arrière-plan (une étape ou toute la
// voix), un à la fois, dans une file. Chaque travail a son journal (texte) et son résultat (dernière ligne « RESULTAT {json} »).
// Dossier de travail : <données>/voiceforge/recette (prises, analyses, choix ; hors git). Les voix finies vont au Catalogue
// (Characters/Voices/Base/<ID>/, état echantillon).
//
//   standard()                     -> le standard v02 (constantes)
//   voix()                         -> [{ id, definie, etat_catalogue, etapes:[{etape, faite}], nom_court, source }]
//   detail(id)                     -> tout ce que l'écran montre d'une voix (candidates, prises, sondage, fichiers)
//   definir({ id, description, description_fr, nom_court, accent, candidats, source, plage_f0 })
//   essai(etape, id)               -> ce que l'étape produirait, sans modèle ni GPU
//   choisir({ id, etape, seed | prises | segment | auto })   -> remplace un choix (« choisir une autre graine »)
//   lancer({ etape, id })          -> { travail } (mis en file ; etape = une étape, ou nouvelle_voix)
//   travaux() / journal(idTravail) / arreter(idTravail)
'use strict';
const fs = require('fs');
const path = require('path');
const { spawn, execFile } = require('child_process');
const N = require('../../../Workshop/Core/noyau.js');

const ICI = __dirname;
const PY = () => {
  const m = process.env.VOICEFORGE_PYTHON_MESURE || path.join(ICI, 'moteur', '.venv-mesure', 'Scripts', 'python.exe');
  if (fs.existsSync(m)) return m;
  const g = process.env.VOICEFORGE_PYTHON_GPU || path.join(N.ENGINE, 'Outils', 'Qwen3-TTS', '.venv', 'Scripts', 'python.exe');
  return g;
};
const TRAVAIL = () => path.join(N.dossierDonnees(), 'voiceforge', 'recette');
const DOSSIER_TRAVAUX = () => path.join(TRAVAIL(), '_travaux');
const ETAPES = ['graines', 'choisir_graine', 'segments', 'choisir_segments', 'maitre', 'choisir_invite', 'test_capacite', 'fiche', 'comparer'];
const ID_RE = /^VM-[HF]\d{1,3}-[A-Z0-9]+-\d{2}$/;
const erreur = (m, statut) => Object.assign(new Error(m), { statut: statut || 400 });

function env() {
  return Object.assign({}, process.env, { PYTHONIOENCODING: 'utf-8', PYTHONUNBUFFERED: '1', HF_HUB_OFFLINE: '1', VOICEFORGE_TRAVAIL: TRAVAIL(),
    GROK_CATALOGUE: require('../../../Workshop/Core/catalogue.js').racine() });
}
function resultat(texte) {
  const l = String(texte || '').split(/\r?\n/).filter(x => x.startsWith('RESULTAT ')).pop();
  if (!l) return null;
  try { return JSON.parse(l.slice(9)); } catch (e) { return null; }
}
// Une commande courte (lecture, essai, choix manuel) : rend le résultat ou lève l'erreur lisible de la recette.
function court(args, delai) {
  return new Promise((ok, ko) => {
    if (!fs.existsSync(PY())) return ko(erreur('Python de la recette absent (' + PY() + ')', 500));
    execFile(PY(), ['-m', 'recette', ...args], { cwd: ICI, env: env(), windowsHide: true, timeout: delai || 120000, maxBuffer: 32 * 1024 * 1024, encoding: 'utf8' },
      (e, so, se) => {
        const r = resultat(so);
        if (r && r.ok === false) return ko(erreur(r.erreur || 'erreur de la recette'));
        if (r) return ok(r);
        ko(erreur(((se || '') + (so || '') || (e && e.message) || 'pas de résultat').trim().slice(-600), 500));
      });
  });
}
const verifierId = id => { id = String(id || '').trim().toUpperCase(); if (!ID_RE.test(id)) throw erreur('ID invalide : VM-<H|F><âge>-<TIMBRE>-<NN>, ex. VM-F30-DOUCE-01'); return id; };

const standard = () => court(['standard']);
const voix = () => court(['etat']);
const detail = id => court(['etat', '--voix', verifierId(id)]);
function definir(o) {
  o = o || {};
  const id = verifierId(o.id), a = ['definir', '--voix', id];
  const txt = (v, m) => String(v == null ? '' : v).trim().slice(0, m || 600);
  if (o.source) a.push('--source', verifierId(o.source));
  else { if (!txt(o.description)) throw erreur('la description physique (anglais) est exigée'); a.push('--description', txt(o.description)); }
  if (txt(o.description_fr)) a.push('--description-fr', txt(o.description_fr));
  if (txt(o.nom_court, 120)) a.push('--nom-court', txt(o.nom_court, 120));
  if (txt(o.accent, 60)) a.push('--accent', txt(o.accent, 60));
  if (o.candidats) { const n = Math.round(Number(o.candidats)); if (n >= 1 && n <= 12) a.push('--candidats', String(n)); }
  if (Array.isArray(o.plage_f0) && o.plage_f0.length === 2 && o.plage_f0.every(x => isFinite(Number(x)))) a.push('--plage-f0', o.plage_f0.map(Number).join(','));
  return court(a);
}
function essai(etape, id) {
  if (etape !== 'nouvelle_voix' && !ETAPES.includes(etape)) throw erreur('étape inconnue : ' + etape);
  return court([etape, '--voix', verifierId(id), '--essai']);
}
function choisir(o) {
  o = o || {};
  const id = verifierId(o.id), e = String(o.etape || '');
  if (e === 'choisir_graine' && o.seed != null) return court([e, '--voix', id, '--seed', String(Math.floor(Number(o.seed)))]);
  if (e === 'choisir_segments' && o.prises && typeof o.prises === 'object') {
    const p = Object.entries(o.prises).filter(([n, k]) => /^[1-6]$/.test(String(n)) && /^[1-9]$/.test(String(k))).map(([n, k]) => n + '=' + k);
    if (!p.length) throw erreur('aucune prise valable');
    return court([e, '--voix', id, '--prise', ...p]);
  }
  if (e === 'choisir_invite' && o.segment != null) return court([e, '--voix', id, '--segment', String(Math.floor(Number(o.segment)))]);
  throw erreur('choix manuel : choisir_graine + seed, choisir_segments + prises, ou choisir_invite + segment');
}

// ---- les travaux : une file, un à la fois (la carte graphique et le processeur ne se partagent pas bien), journal sur disque
let TRAVAUX = null, enCours = null;
const FICHIER = () => path.join(DOSSIER_TRAVAUX(), 'travaux.json');
function charger() {
  if (TRAVAUX) return TRAVAUX;
  try { TRAVAUX = JSON.parse(fs.readFileSync(FICHIER(), 'utf8')); } catch (e) { TRAVAUX = []; }
  // Ceux qui tournaient quand le serveur s'est arrêté : leur processus a pu finir seul ; on lit leur journal.
  for (const t of TRAVAUX) if (t.statut === 'en cours' || t.statut === 'en attente') {
    const r = (() => { try { return resultat(fs.readFileSync(t.journal, 'utf8')); } catch (e) { return null; } })();
    t.statut = r ? (r.ok === false ? 'echec' : 'fini') : 'interrompu'; t.resultat = r; t.fin = t.fin || new Date().toISOString();
  }
  return TRAVAUX;
}
function garder() {
  fs.mkdirSync(DOSSIER_TRAVAUX(), { recursive: true });
  const l = charger().slice(-200); TRAVAUX = l;
  fs.writeFileSync(FICHIER(), JSON.stringify(l, null, 1));
}
function lancer(o) {
  o = o || {};
  const etape = String(o.etape || ''), id = verifierId(o.id);
  if (etape !== 'nouvelle_voix' && !ETAPES.includes(etape)) throw erreur('étape inconnue : ' + etape);
  const deja = charger().find(t => t.voix === id && t.etape === etape && (t.statut === 'en attente' || t.statut === 'en cours'));
  if (deja) return deja;
  const n = Date.now().toString(36);
  const t = { id: n, etape, voix: id, statut: 'en attente', demande: new Date().toISOString(), journal: path.join(DOSSIER_TRAVAUX(), id + '-' + etape + '-' + n + '.log') };
  charger().push(t); garder(); suivant();
  N.journal('voiceforge', 'recette', etape + ' ' + id);
  return t;
}
function suivant() {
  if (enCours) return;
  const t = charger().find(x => x.statut === 'en attente');
  if (!t) return;
  fs.mkdirSync(DOSSIER_TRAVAUX(), { recursive: true });
  const out = fs.openSync(t.journal, 'a');
  let p;
  try {
    p = spawn(PY(), ['-m', 'recette', t.etape, '--voix', t.voix], { cwd: ICI, env: env(), windowsHide: true, stdio: ['ignore', out, out] });
  } catch (e) { fs.closeSync(out); t.statut = 'echec'; t.erreur = e.message; garder(); return setImmediate(suivant); }
  enCours = { t, p };
  t.statut = 'en cours'; t.debut = new Date().toISOString(); t.pid = p.pid; garder();
  const fin = code => {
    try { fs.closeSync(out); } catch (e) { /* déjà fermé */ }
    if (!enCours || enCours.t !== t) return;
    enCours = null;
    const r = (() => { try { return resultat(fs.readFileSync(t.journal, 'utf8')); } catch (e) { return null; } })();
    t.code = code; t.fin = new Date().toISOString(); t.resultat = r;
    t.statut = t.statut === 'arrete' ? 'arrete' : (code === 0 && !(r && r.ok === false) ? 'fini' : 'echec');
    if (t.statut === 'echec') t.erreur = (r && r.erreur) || ('code ' + code);
    garder(); setImmediate(suivant);
  };
  p.on('exit', fin); p.on('error', e => { t.erreur = e.message; fin(-1); });
}
function travaux() { return charger().slice().reverse().map(t => Object.assign({}, t, { journal: undefined })); }
function journal(idT, max) {
  const t = charger().find(x => x.id === idT); if (!t) throw erreur('travail inconnu', 404);
  let s = ''; try { s = fs.readFileSync(t.journal, 'utf8'); } catch (e) { /* pas encore écrit */ }
  return { travail: Object.assign({}, t, { journal: undefined }), texte: s.split(/\r?\n/).filter(l => !l.startsWith('RESULTAT ')).join('\n').slice(-(max || 20000)) };
}
// Arrêter : seulement un travail de cette file (son propre processus et ses enfants), jamais un autre processus.
function arreter(idT) {
  const t = charger().find(x => x.id === idT); if (!t) throw erreur('travail inconnu', 404);
  if (t.statut === 'en attente') { t.statut = 'arrete'; t.fin = new Date().toISOString(); garder(); return t; }
  if (t.statut !== 'en cours' || !enCours || enCours.t !== t) throw erreur('ce travail ne tourne pas');
  t.statut = 'arrete';
  if (process.platform === 'win32') execFile('taskkill', ['/PID', String(enCours.p.pid), '/T', '/F'], { windowsHide: true }, () => {});
  else enCours.p.kill();
  garder(); return t;
}

module.exports = { standard, voix, detail, definir, essai, choisir, lancer, travaux, journal, arreter, ETAPES, TRAVAIL, _resultat: resultat };
