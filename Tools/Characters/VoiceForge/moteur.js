// Voice Forge, les moteurs (tout local, sur la carte graphique ; aucun compte, aucune clé, aucun crédit) :
//   - le STUDIO (Chatterbox, moteur/serveur_voix.py, port 47866) : faire dire une réplique à une voix, et « parle-répète »
//     (ta phrase enregistrée, redite avec le timbre de la voix) ; s'éteint seul après 20 min sans travail ;
//   - le CASTING (Qwen3-TTS VoiceDesign, moteur/serveur_design.py, port 47867) : une voix NEUVE à partir d'une description ;
//     s'éteint seul après 5 min sans travail (la mémoire vidéo revient au studio et à Unreal) ;
//   - les VOIX MODÈLES (Qwen3-TTS Base, moteur/serveur_modele.py, port 47868) : une réplique dite par une voix modèle du Catalogue
//     (Characters/Voices/Base), clonée depuis son invite retenue comme dans la recette ; repli sur le CPU si la carte est pleine.
// Chaque service démarre au premier besoin. Les effets (vitesse, hauteur, radio, robot…) passent par ffmpeg.
//
//   etat()                                            -> { studio, casting, modele }
//   dire({ texte, langue, reference, emotion, rythme, prises, vitesse, hauteur, effet }) -> { prises: [{ fichier, duree, graine }] }
//   convertir({ source, cible, vitesse, hauteur, effet })                       -> { prises: [{ fichier, duree }] }
//   direModele({ modele, texte, langue, hauteur, vitesse, effet, graine })        -> { prises: [{ fichier, duree, graine }], appareil, graine, langue }
//   auditionner({ description, langue, texte, graine })                          -> { fichier, duree, graine }
//   garder({ nom, genre, age, langue, description, tags, reference, prise, reglages, texte, parle, voix }) -> { chemin }
//   moteursGarder(o) -> identifiants de moteurs.js (timbre lu dans la fiche, prise = Chatterbox ou ChatterboxVC)
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawn, execFile } = require('child_process');
const N = require('../../../Workshop/Core/noyau.js');
const { voixModele } = require('./galerie.js');
const MOTEURS = require('./moteurs.js');

const DOSSIER_MOTEUR = path.join(__dirname, 'moteur');
const SERVICES = {
  studio: { port: parseInt(process.env.VOICEFORGE_MOTEUR_PORT || '47866', 10), python: path.join(DOSSIER_MOTEUR, '.venv', 'Scripts', 'python.exe'), script: 'serveur_voix.py' },
  casting: { port: parseInt(process.env.VOICEFORGE_CASTING_PORT || '47867', 10), python: path.join(DOSSIER_MOTEUR, '.venv-qwen', 'Scripts', 'python.exe'), script: 'serveur_design.py' },
  modele: { port: parseInt(process.env.VOICEFORGE_MODELE_PORT || '47868', 10), python: path.join(DOSSIER_MOTEUR, '.venv-qwen', 'Scripts', 'python.exe'), script: 'serveur_modele.py' },
};
// ffmpeg : celui qui vient avec imageio (TripoSR) sur ce PC ; sinon celui du PATH
const FFMPEG = (() => {
  const d = path.join(N.ENGINE, 'Tools', 'Integrations', 'TripoSR', '.venv', 'Lib', 'site-packages', 'imageio_ffmpeg', 'binaries');
  try { const f = fs.readdirSync(d).find(x => /^ffmpeg.*\.exe$/i.test(x)); if (f) return path.join(d, f); } catch (e) { /* PATH */ }
  return 'ffmpeg';
})();
const TRAVAIL = () => path.join(N.dossierDonnees(), 'voiceforge');

// Les effets : une chaîne de filtres ffmpeg, appliquée après la vitesse et la hauteur.
const EFFETS = {
  aucun: '',
  radio: 'highpass=f=320,lowpass=f=3400,acompressor=threshold=0.1:ratio=6,volume=1.6',
  robot: "afftfilt=real='hypot(re,im)*sin(0)':imag='hypot(re,im)*cos(0)':win_size=512:overlap=0.75,volume=1.4",
  echo: 'aecho=0.8:0.75:55|110:0.35|0.2',
  geant: 'lowpass=f=6000,aecho=0.8:0.85:40:0.3',
  ville: 'aecho=0.8:0.8:70|140|900:0.35|0.25|0.18,lowpass=f=9000',
};

function requete(port, methode, chemin, corps, delai) {
  return new Promise((ok, ko) => {
    const b = corps ? Buffer.from(JSON.stringify(corps), 'utf8') : null;
    const r = http.request({ host: '127.0.0.1', port, path: chemin, method: methode, timeout: delai || 5000,
      headers: b ? { 'Content-Type': 'application/json', 'Content-Length': b.length } : {} }, res => {
      let t = ''; res.setEncoding('utf8'); res.on('data', x => { t += x; });
      res.on('end', () => { try { const o = JSON.parse(t); if (res.statusCode >= 400 || o.ok === false) ko(new Error(o.erreur || 'moteur : HTTP ' + res.statusCode)); else ok(o); } catch (e) { ko(e); } });
    });
    r.on('timeout', () => r.destroy(new Error('moteur : délai dépassé')));
    r.on('error', ko);
    if (b) r.write(b);
    r.end();
  });
}
async function vivant(s) { try { await requete(SERVICES[s].port, 'GET', '/etat', null, 1500); return true; } catch (e) { return false; } }
const demarrages = {};
// Démarre le service s'il ne répond pas ; une seule fois même si plusieurs demandes arrivent ensemble.
function demarrer(s) {
  if (demarrages[s]) return demarrages[s];
  const S = SERVICES[s];
  demarrages[s] = (async () => {
    if (await vivant(s)) return true;
    if (!fs.existsSync(S.python)) throw new Error('moteur « ' + s + ' » pas installé (' + S.python + ')');
    const p = spawn(S.python, [path.join(DOSSIER_MOTEUR, S.script), String(S.port)], { cwd: DOSSIER_MOTEUR, stdio: 'ignore', windowsHide: true,
      env: Object.assign({}, process.env, { PYTHONIOENCODING: 'utf-8', HF_HUB_DISABLE_SYMLINKS_WARNING: '1' }) });
    p.unref();
    for (let i = 0; i < 160; i++) { await new Promise(r => setTimeout(r, 500)); if (await vivant(s)) return true; }
    throw new Error('le moteur « ' + s + ' » ne démarre pas');
  })().finally(() => { setTimeout(() => { delete demarrages[s]; }, 0); });
  return demarrages[s];
}
async function etat() { return { studio: await vivant('studio'), casting: await vivant('casting'), modele: await vivant('modele') }; }

function ffmpeg(args) {
  return new Promise((ok, ko) => execFile(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { windowsHide: true, timeout: 60000 },
    (e, so, se) => e ? ko(new Error('ffmpeg : ' + (se || e.message).slice(0, 300))) : ok()));
}
// Vitesse (0.6..1.6) et hauteur (demi-tons, -8..+8) indépendantes, puis l'effet. Sortie : WAV 48 kHz mono.
// bornes() : les réglages tels qu'ils seront appliqués (un effet inconnu devient « aucun »).
function bornes(o) {
  o = o || {};
  return { vitesse: Math.min(1.6, Math.max(0.6, Number(o.vitesse) || 1)), hauteur: Math.min(8, Math.max(-8, Number(o.hauteur) || 0)),
    effet: Object.prototype.hasOwnProperty.call(EFFETS, o.effet) ? o.effet : 'aucun' };
}
// Filtres simples (explorateur de voix, 12 déc. 2026), appliqués après l'effet : passe-haut et passe-bas (Hz, 0 = coupé), égaliseur
// 3 bandes (graves 200 Hz, médiums 1 kHz, aigus 4 kHz ; ±12 dB), gain (dB, ±20). bornesFiltres() : les valeurs telles qu'appliquées.
function bornesFiltres(o) {
  o = o || {};
  const n = (v, a, b) => { v = Number(v); return isFinite(v) ? Math.round(Math.min(b, Math.max(a, v)) * 10) / 10 : 0; };
  const hz = (v, a, b) => { v = Math.round(Number(v)); return isFinite(v) && v > 0 ? Math.min(b, Math.max(a, v)) : 0; };
  return { gain_db: n(o.gain_db, -20, 20), passe_haut_hz: hz(o.passe_haut_hz, 20, 4000), passe_bas_hz: hz(o.passe_bas_hz, 500, 20000),
    graves_db: n(o.graves_db, -12, 12), mediums_db: n(o.mediums_db, -12, 12), aigus_db: n(o.aigus_db, -12, 12) };
}
function chaineFiltres(o) {
  const b = bornesFiltres(o), f = [];
  if (b.passe_haut_hz) f.push('highpass=f=' + b.passe_haut_hz);
  if (b.passe_bas_hz) f.push('lowpass=f=' + b.passe_bas_hz);
  if (b.graves_db) f.push('lowshelf=f=200:g=' + b.graves_db);
  if (b.mediums_db) f.push('equalizer=f=1000:t=o:w=1.5:g=' + b.mediums_db);
  if (b.aigus_db) f.push('highshelf=f=4000:g=' + b.aigus_db);
  if (b.gain_db) f.push('volume=' + b.gain_db + 'dB');
  return f;
}
// o.filtres (facultatif) : les filtres simples ci-dessus. Quand la hauteur bouge, l'entrée est d'abord ramenée à 24 kHz (asetrate suppose
// 24 kHz : les prises des moteurs le sont déjà, sans changement ; un fichier du Catalogue peut être en 44,1 ou 48 kHz).
async function traiter(entree, sortie, o) {
  const { vitesse: v, hauteur: h, effet } = bornes(o);
  const f = [];
  if (h) { const k = Math.pow(2, h / 12); f.push('aresample=24000', 'asetrate=24000*' + k.toFixed(5), 'aresample=24000', 'atempo=' + (1 / k).toFixed(5)); }
  if (v !== 1) f.push('atempo=' + v.toFixed(3));
  if (EFFETS[effet]) f.push(EFFETS[effet]);
  if (o && o.filtres) f.push(...chaineFiltres(o.filtres));
  f.push('aresample=48000', 'alimiter=limit=0.95');
  fs.mkdirSync(path.dirname(sortie), { recursive: true }); // dossier de données neuf : prises/ n'existe pas encore
  await ffmpeg(['-i', entree, '-af', f.join(','), '-ac', '1', sortie]);
}
async function finir(r, o) {
  const out = [];
  for (const p of r.prises) {
    const f = path.join(TRAVAIL(), 'prises', path.basename(p.fichier));
    await traiter(p.fichier, f, o);
    try { fs.unlinkSync(p.fichier); } catch (e) { /* brut gardé */ }
    out.push({ fichier: f, duree: p.duree, graine: p.graine });
  }
  return { prises: out, secondes: r.secondes };
}

async function dire(o) {
  await demarrer('studio');
  const r = await requete(SERVICES.studio.port, 'POST', '/dire', { texte: o.texte, langue: o.langue || 'en', reference: o.reference || '', emotion: o.emotion, rythme: o.rythme,
    prises: o.prises || 1, graine: o.graine, dossier: path.join(TRAVAIL(), 'brut'), nom: Date.now().toString(36) }, 300000);
  return finir(r, o);
}
async function convertir(o) {
  await demarrer('studio');
  const r = await requete(SERVICES.studio.port, 'POST', '/convertir', { source: o.source, cible: o.cible, dossier: path.join(TRAVAIL(), 'brut'), nom: Date.now().toString(36) }, 300000);
  return finir(r, o);
}
// Une réplique dite par une voix modèle du Catalogue (son id, ex. VM-F35-CLAIRE-02), puis les réglages du personnage (hauteur,
// vitesse, effet), exactement comme au studio (traiter/finir). Langue par défaut : celle de la fiche de la voix, sinon l'anglais.
// Le service peut attendre la carte graphique (3 x 15 s) puis passer au CPU : le délai de la requête est donc long.
// Erreurs : message anglais + clé de langue (voiceforge.srv.<cle>) que le serveur traduit.
const erreur = (m, statut, cle, vars) => Object.assign(new Error(m), { statut, cle, vars });
async function direModele(o) {
  const id = String((o && o.modele) || '').trim(), texte = String((o && o.texte) || '').trim();
  if (!id) throw erreur('choose a model voice', 400, 'modeleRequis');
  if (!texte) throw erreur('text required', 400, 'texteRequis');
  const v = voixModele(id);
  if (!v) throw erreur('unknown model voice: ' + id.slice(0, 80), 404, 'modeleInconnu', { id: id.slice(0, 80) });
  if (!v.prompt || !v.prompt.fichier || !v.prompt.texte) throw erreur('model voice ' + id + ' has no retained prompt', 400, 'modeleSansInvite', { id });
  const langue = String(o.langue || v.langue || 'en').toLowerCase().slice(0, 5);
  await demarrer('modele');
  const r = await requete(SERVICES.modele.port, 'POST', '/cloner', { prompt_wav: v.prompt.fichier, prompt_texte: v.prompt.texte, texte, langue,
    graine: o.graine, dossier: path.join(TRAVAIL(), 'brut'), nom: 'modele-' + Date.now().toString(36) }, 30 * 60000);
  const f = await finir({ prises: [{ fichier: r.fichier, duree: r.duree, graine: r.graine }], secondes: r.secondes }, o);
  return Object.assign(f, { modele: id, langue, appareil: r.appareil, graine: r.graine, reglages: bornes(o) });
}
async function auditionner(o) {
  await demarrer('casting');
  return requete(SERVICES.casting.port, 'POST', '/dessiner', { description: o.description, langue: o.langue || 'en', texte: o.texte, graine: o.graine,
    dossier: path.join(TRAVAIL(), 'casting'), nom: 'casting-' + Date.now().toString(36) }, 300000);
}

// Identifiants de moteurs.js pour une voix rangée depuis le studio. La prise vient de Chatterbox (réplique écrite) ou de
// ChatterboxVC (parle-répète). Le timbre : moteurs lus dans la fiche de la voix du Catalogue (o.voix) ; sans voix (audition du
// casting) : VoiceDesign. Un chemin hors du rayon Voix n'est pas lu.
function moteursGarder(o) {
  o = o || {};
  const pris = o.parle === true ? 'chatterbox-vc' : 'chatterbox';
  const voix = String(o.voix || '').trim();
  let source = [];
  if (voix) {
    let rayon = '';
    try { rayon = path.resolve(require('../../../Workshop/Core/catalogue.js').cheminRayon('Voix')); } catch (e) { rayon = ''; }
    const abs = path.resolve(voix), rel = rayon ? path.relative(rayon, abs) : '..';
    if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
      try {
        const ficheP = path.join(abs, 'fiche.json');
        if (fs.statSync(ficheP).isFile()) {
          const f = JSON.parse(fs.readFileSync(ficheP, 'utf8').replace(/^\uFEFF/, ''));
          if (f && typeof f === 'object' && !Array.isArray(f)) source = MOTEURS.deFiche(f);
        }
      } catch (e) { /* fiche absente ou illisible : on n'invente pas le timbre */ }
    }
  } else source = ['qwen3-tts-voicedesign'];
  return [...new Set(source.concat(pris))];
}
// Garder une voix : un article du Catalogue (Characters/Voices/<nom>) avec son timbre (reference), sa réplique de démonstration et ses
// réglages ; de quoi lui faire dire n'importe quelle réplique plus tard, à l'identique.
function garder(o) {
  const nom = String(o.nom || '').trim().slice(0, 60);
  if (!nom) throw Object.assign(new Error('donne un nom à la voix'), { statut: 400 });
  if (!o.prise || !N.sousLesDonnees(o.prise) || !fs.existsSync(o.prise)) throw Object.assign(new Error('choisis la prise à garder'), { statut: 400 });
  const r = o.reglages || {}, ids = moteursGarder(o);
  const art = N.creerArticle({ nom, rayon: 'Voix', origine: 'Voice Forge (studio : ' + ids.join(', ') + ')', fiche: {
    type: 'voix', moteur: ids[ids.length - 1], moteurs: ids, langue: String(o.langue || r.langue || 'en'),
    genre: String(o.genre || ''), age: String(o.age || ''), description: String(o.description || '').slice(0, 1000),
    tags: (Array.isArray(o.tags) ? o.tags : String(o.tags || '').split(',')).map(x => String(x).trim().toLowerCase()).filter(Boolean).slice(0, 20),
    reglages: { emotion: Number(r.emotion) || 0.5, rythme: Number(r.rythme) || 0.5, vitesse: Number(r.vitesse) || 1, hauteur: Number(r.hauteur) || 0, effet: EFFETS[r.effet] !== undefined ? r.effet : 'aucun' },
    texte_demo: String(o.texte || '').slice(0, 600), reference: '', demo: 'demo.wav',
  } });
  fs.copyFileSync(o.prise, path.join(art.chemin, 'demo.wav'));
  if (o.reference && fs.existsSync(o.reference)) {
    const ext = path.extname(o.reference).toLowerCase();
    fs.copyFileSync(o.reference, path.join(art.chemin, 'reference' + ext));
    N.majFiche(art.chemin, f => { f.reference = 'reference' + ext; });
  }
  N.journal('voiceforge', 'garder', nom);
  return { chemin: art.chemin };
}

module.exports = { etat, demarrer, dire, direModele, bornes, bornesFiltres, traiter, convertir, auditionner, garder, moteursGarder, EFFETS: Object.keys(EFFETS), FFMPEG };
