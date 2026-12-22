// Voice Forge, les moteurs de voix (12 déc. 2026) : la liste des moteurs, chacun VÉRIFIÉ sur la machine (environnement Python, paquet,
// poids du modèle), et la déduction du moteur qui a fait une voix, lue dans sa fiche. Rien n'est écrit ; aucun réseau ; aucune clé lue.
// Les identifiants (id) sont ceux que les fiches écrivent dans « moteurs » (explorateur.js, moteur.js garder, recette/fiche.py).
//
//   liste()              -> [{ id, nom, editeur, lieu, gratuit, cout, licence, sert, installe, verifications:[{ quoi, chemin, ok, requis }] }]
//   deFiche(fiche)       -> [id, ...]  (vide = inconnu)
//   nom(id)              -> nom lisible
//   partenaires()        -> { avertissement, partenaires:[{ nom, lien, description }] }   (partenaires.json, suggestions seulement)
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const N = require('../../../Workshop/Core/noyau.js');

const ICI = __dirname;
const MOTEUR = path.join(ICI, 'moteur');
const QWEN = () => path.join(N.ENGINE, 'Outils', 'Qwen3-TTS');
const HF = () => process.env.HF_HUB_CACHE || (process.env.HF_HOME ? path.join(process.env.HF_HOME, 'hub') : path.join(os.homedir(), '.cache', 'huggingface', 'hub'));
const rel = p => { const r = path.relative(N.ENGINE, p); return r && !r.startsWith('..') && !path.isAbsolute(r) ? r.split(path.sep).join('/') : p; };
const existe = p => { try { fs.accessSync(p); return true; } catch (e) { return false; } };

// ---- les vérifications : un fichier ou un dossier qui doit exister
const py = venv => process.platform === 'win32' ? path.join(venv, 'Scripts', 'python.exe') : path.join(venv, 'bin', 'python');
const sitePackages = venv => {
  const w = path.join(venv, 'Lib', 'site-packages'); if (existe(w)) return w;
  try { const l = path.join(venv, 'lib'); const v = fs.readdirSync(l).find(n => n.startsWith('python')); if (v) return path.join(l, v, 'site-packages'); } catch (e) { /* */ }
  return w;
};
const v = (quoi, chemin, requis) => ({ quoi, chemin: rel(chemin), ok: existe(chemin), requis: requis !== false });
const venv = (quoi, dir, requis) => v('Python : ' + quoi, py(dir), requis);
const paquet = (nomPaquet, dir, requis) => v('paquet ' + nomPaquet, path.join(sitePackages(dir), nomPaquet), requis);
// Un modèle du cache Hugging Face : un des instantanés contient le fichier.
function hf(quoi, depot, fichier, requis) {
  const snap = path.join(HF(), 'models--' + depot.replace('/', '--'), 'snapshots');
  let trouve = path.join(snap, '*', fichier), ok = false;
  try { for (const s of fs.readdirSync(snap)) if (existe(path.join(snap, s, fichier))) { trouve = path.join(snap, s, fichier); ok = true; break; } } catch (e) { /* absent */ }
  return { quoi, chemin: trouve, ok, requis: requis !== false };
}
function piperModeles() {
  const d = path.join(N.dossierDonnees(), 'voiceforge', 'piper');
  let n = 0; try { n = fs.readdirSync(d).filter(x => x.endsWith('.onnx')).length; } catch (e) { /* */ }
  return { quoi: 'modèles Piper (.onnx) : ' + n, chemin: rel(d), ok: n > 0, requis: true };
}

// ---- les moteurs connus. installe = toutes les vérifications « requis » passent.
const CONNUS = [
  { id: 'qwen3-tts-voicedesign', nom: 'Qwen3-TTS 1.7B VoiceDesign', editeur: 'Alibaba (Qwen)', lieu: 'local', gratuit: true, cout: 'gratuit',
    licence: 'Apache 2.0 (usage commercial permis)',
    sert: 'Invente une voix à partir d\'une description : onglet Casting (4 auditions) et graine des voix modèles (Fabrique).',
    verifier: () => [venv('Tools/Integrations/Qwen3-TTS/.venv (Fabrique)', path.join(QWEN(), '.venv')), paquet('qwen_tts', path.join(QWEN(), '.venv')),
      v('poids locaux VoiceDesign', path.join(QWEN(), 'modeles', 'Qwen3-TTS-12Hz-1.7B-VoiceDesign', 'model.safetensors')),
      venv('moteur/.venv-qwen (Casting)', path.join(MOTEUR, '.venv-qwen'), false), hf('cache Hugging Face VoiceDesign (Casting)', 'Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign', 'model.safetensors', false)] },
  { id: 'qwen3-tts-base', nom: 'Qwen3-TTS 1.7B Base', editeur: 'Alibaba (Qwen)', lieu: 'local', gratuit: true, cout: 'gratuit',
    licence: 'Apache 2.0 (usage commercial permis)',
    sert: 'Clone une voix depuis un court extrait : segments et maître des voix modèles (Fabrique), voix des personnages (service modèle).',
    verifier: () => [venv('moteur/.venv-qwen (service modèle)', path.join(MOTEUR, '.venv-qwen')), paquet('qwen_tts', path.join(MOTEUR, '.venv-qwen')),
      v('poids locaux Base', path.join(QWEN(), 'modeles', 'Qwen3-TTS-12Hz-1.7B-Base', 'model.safetensors')),
      venv('Tools/Integrations/Qwen3-TTS/.venv (Fabrique)', path.join(QWEN(), '.venv'), false)] },
  { id: 'chatterbox', nom: 'Chatterbox', editeur: 'Resemble AI', lieu: 'local', gratuit: true, cout: 'gratuit', licence: 'MIT',
    sert: 'Fait dire une réplique avec le timbre d\'un extrait (Studio, « ▶ Dire ») ; anglais et 22 autres langues dont le français.',
    verifier: () => [venv('moteur/.venv', path.join(MOTEUR, '.venv')), paquet('chatterbox', path.join(MOTEUR, '.venv')),
      hf('cache Hugging Face (modèle anglais)', 'ResembleAI/chatterbox', 't3_cfg.safetensors'), hf('cache Hugging Face (modèle multilingue)', 'ResembleAI/chatterbox', 't3_mtl23ls_v2.safetensors', false)] },
  { id: 'chatterbox-vc', nom: 'ChatterboxVC (conversion de voix)', editeur: 'Resemble AI', lieu: 'local', gratuit: true, cout: 'gratuit', licence: 'MIT',
    sert: 'Parle-répète du Studio : ta phrase au micro, redite avec le timbre de la voix choisie.',
    verifier: () => [venv('moteur/.venv', path.join(MOTEUR, '.venv')), paquet('chatterbox/vc.py', path.join(MOTEUR, '.venv')),
      hf('cache Hugging Face (s3gen)', 'ResembleAI/chatterbox', 's3gen.safetensors')] },
  { id: 'kokoro', nom: 'Kokoro-82M', editeur: 'hexgrad', lieu: 'local', gratuit: true, cout: 'gratuit', licence: 'Apache 2.0 (modèle et voix)',
    sert: 'Voix toutes faites récoltées au Catalogue (moteur/recolte_kokoro.py) ; à trier dans le Catalogue.',
    verifier: () => [venv('moteur/.venv-recolte', path.join(MOTEUR, '.venv-recolte')), paquet('kokoro', path.join(MOTEUR, '.venv-recolte')),
      hf('cache Hugging Face Kokoro-82M', 'hexgrad/Kokoro-82M', 'kokoro-v1_0.pth')] },
  { id: 'piper', nom: 'Piper', editeur: 'rhasspy', lieu: 'local', gratuit: true, cout: 'gratuit',
    licence: 'moteur MIT/GPL selon version ; voix selon leur jeu de données (CC0, CC BY 4.0 : créditer)',
    sert: 'Voix toutes faites récoltées au Catalogue (moteur/recolte_piper.py) ; à trier dans le Catalogue.',
    verifier: () => [venv('moteur/.venv-recolte', path.join(MOTEUR, '.venv-recolte')), paquet('piper', path.join(MOTEUR, '.venv-recolte')), piperModeles()] },
  { id: 'windows', nom: 'Voix Windows (System.Speech / OneCore)', editeur: 'Microsoft', lieu: 'local', gratuit: true, cout: 'gratuit (inclus dans Windows)',
    licence: 'voix Microsoft intégrées à Windows : diffusion dans un jeu vendu NON vérifiée',
    sert: 'Ancien laboratoire (échantillons « voix Windows ») et voix de départ (moteur/departs.ps1).',
    verifier: () => process.platform === 'win32'
      ? [v('System.Speech', path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'assembly', 'GAC_MSIL', 'System.Speech'))]
      : [{ quoi: 'Windows seulement', chemin: '', ok: false, requis: true }] },
  { id: 'navigateur', nom: 'Voix du navigateur (speechSynthesis)', editeur: 'Chrome / Edge', lieu: 'local', gratuit: true, cout: 'gratuit',
    licence: 'selon le navigateur ; non capturable',
    sert: 'Ancienne page (ancien.html) seulement ; pas utilisée par les écrans actuels.', sansVerification: 'dans le navigateur : pas vérifiable par le serveur',
    verifier: () => [] },
  { id: 'microsoft-en-ligne', nom: 'Microsoft en ligne (Azure Speech, edge-tts)', editeur: 'Microsoft', lieu: 'en ligne', gratuit: false, cout: 'payant (Azure) ; edge-tts gratuit non officiel',
    licence: 'conditions de Microsoft',
    sert: 'Aucun écran de Voice Forge ; seulement des voix anciennes du Catalogue (ex. Characters/Voices/Grok).',
    verifier: () => [paquet('edge_tts', path.join(MOTEUR, '.venv-recolte')), { quoi: 'intégration dans Voice Forge', chemin: '', ok: false, requis: true }] },
  { id: 'xai', nom: 'xAI (voix)', editeur: 'xAI', lieu: 'en ligne', gratuit: false, cout: 'payant', licence: 'conditions de xAI (à lire avant usage)',
    sert: 'Pas branché : aucune intégration dans Voice Forge.',
    // Seule l'intégration est cherchée (un module de Voice Forge) ; aucune clé n'est lue ni cherchée.
    verifier: () => [v('intégration moteur/xai.js', path.join(MOTEUR, 'xai.js'))] },
];

// Autres outils de voix téléchargés dans Outils/ (un dossier dont le nom parle de voix), hors de ceux déjà connus.
const DEJA = new Set(['qwen3-tts']);
function autres() {
  let l = []; try { l = fs.readdirSync(path.join(N.ENGINE, 'Outils'), { withFileTypes: true }); } catch (e) { return []; }
  return l.filter(d => d.isDirectory() && /tts|voice|voix|speech|piper|kokoro|bark|coqui|xtts|rvc|chatterbox|parler|styletts|openvoice|f5/i.test(d.name) && !DEJA.has(d.name.toLowerCase()))
    .map(d => { const dir = path.join(N.ENGINE, 'Outils', d.name);
      return { id: 'outil-' + d.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), nom: d.name, editeur: '', lieu: 'local', gratuit: null, cout: 'à vérifier', licence: 'à vérifier (voir le dossier)',
        sert: 'Téléchargé dans Outils/ ; pas branché dans Voice Forge.', verifications: [v('dossier', dir), v('environnement .venv', py(path.join(dir, '.venv')), false)] }; });
}

function liste() {
  const l = CONNUS.map(m => {
    const verifications = m.verifier(), requis = verifications.filter(x => x.requis);
    const installe = m.sansVerification ? null : requis.length > 0 && requis.every(x => x.ok);
    const o = { id: m.id, nom: m.nom, editeur: m.editeur, lieu: m.lieu, gratuit: m.gratuit, cout: m.cout, licence: m.licence, sert: m.sert, installe, verifications };
    if (m.sansVerification) o.note = m.sansVerification;
    return o;
  });
  for (const a of autres()) { const r = a.verifications.filter(x => x.requis); l.push(Object.assign(a, { installe: r.every(x => x.ok) })); }
  return l;
}
const IDS = new Set(CONNUS.map(m => m.id));
const nom = id => { const m = CONNUS.find(x => x.id === id); return m ? m.nom : id; };

// ---- Le moteur d'une voix, lu dans sa fiche (rien n'est réécrit). Ordre : identifiants écrits (moteurs, provenance.moteurs), puis
// le champ moteur (texte), puis ce que la recette écrit (recette.outil + révisions, licence.modele), puis l'origine (texte libre).
function depuisTexte(s) {
  s = String(s || '').toLowerCase(); const o = [];
  if (!s) return o;
  if (IDS.has(s.trim())) return [s.trim()];
  const vd = /voice\s*design/.test(s), base = /\bbase\b|clonage/.test(s) && /qwen/.test(s);
  if (vd) o.push('qwen3-tts-voicedesign');
  if (base) o.push('qwen3-tts-base');
  if (!vd && !base && /qwen/.test(s)) o.push('qwen3-tts-voicedesign', 'qwen3-tts-base');
  if (/chatterbox\s*-?\s*vc|conversion de voix/.test(s)) o.push('chatterbox-vc');
  else if (/chatterbox/.test(s)) o.push('chatterbox');
  if (/kokoro/.test(s)) o.push('kokoro');
  if (/piper/.test(s)) o.push('piper');
  if (/azure|edge-?tts/.test(s)) o.push('microsoft-en-ligne');
  else if (/onecore|system\.speech|sapi|voix windows|synth[eè]se vocale windows/.test(s)) o.push('windows');
  if (/navigateur|speechsynthesis/.test(s)) o.push('navigateur');
  if (/\bxai\b|x\.ai/.test(s)) o.push('xai');
  return o;
}
const uniques = l => [...new Set(l.filter(Boolean))];
function deFiche(f) {
  if (!f || typeof f !== 'object') return [];
  const pv = f.provenance && typeof f.provenance === 'object' ? f.provenance : {};
  const ecrits = [].concat(Array.isArray(f.moteurs) ? f.moteurs : [], Array.isArray(pv.moteurs) ? pv.moteurs : []).map(x => String(x).trim().toLowerCase()).filter(x => IDS.has(x) || x.startsWith('outil-'));
  if (ecrits.length) return uniques(ecrits);
  const champ = uniques([].concat(depuisTexte(f.moteur), depuisTexte(pv.moteur)));
  if (champ.length) return champ;
  const r = f.recette && typeof f.recette === 'object' ? f.recette : {}, lic = f.licence && typeof f.licence === 'object' ? f.licence : {};
  const recette = r.revision_voicedesign || r.revision_base ? uniques([r.revision_voicedesign && 'qwen3-tts-voicedesign', r.revision_base && 'qwen3-tts-base'])
    : uniques([].concat(depuisTexte(r.outil), depuisTexte(lic.modele)));
  if (recette.length) return recette;
  return uniques([].concat(depuisTexte(f.origine), depuisTexte(typeof f.provenance === 'string' ? f.provenance : ''), depuisTexte(typeof f.licence === 'string' ? f.licence : '')));
}

// ---- Partenaires : des suggestions de services payants, lues dans partenaires.json (facile à modifier). Aucun appel réseau.
const PARTENAIRES = () => process.env.VOICEFORGE_PARTENAIRES || path.join(ICI, 'partenaires.json');
function partenaires() {
  let o; try { o = JSON.parse(fs.readFileSync(PARTENAIRES(), 'utf8').replace(/^\uFEFF/, '')); } catch (e) { throw Object.assign(new Error('partenaires.json illisible : ' + e.message), { statut: 500 }); }
  const lien = s => { const t = String(s || '').trim(); return /^https?:\/\/[^\s"'<>]+$/i.test(t) ? t : null; };
  const l = (Array.isArray(o.partenaires) ? o.partenaires : []).slice(0, 50).filter(p => p && typeof p === 'object' && String(p.nom || '').trim())
    .map(p => ({ nom: String(p.nom).trim().slice(0, 80), lien: lien(p.lien), description: String(p.description || '').trim().slice(0, 300) }));
  return { avertissement: String(o.avertissement || 'Suggestions seulement. Rien ne se paie depuis Voice Forge.').slice(0, 300), partenaires: l };
}

module.exports = { liste, deFiche, nom, partenaires, IDS };
