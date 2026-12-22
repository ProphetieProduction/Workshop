// Test du panneau Moteurs et du widget Partenaires (Node + un serveur d'essai, aucun GPU, aucun appel vers un service payant) :
//   node Tools/Characters/VoiceForge/test-moteurs.js
// Vérifie : la liste détectée sur la machine (champs, installé = les vérifications, xAI en ligne et pas installé, aucune clé lue),
// la lecture des partenaires, les mêmes identifiants dans les fiches (déduction, « Ranger », recette), puis la page et les routes HTTP.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const net = require('net');
const { spawn, spawnSync } = require('child_process');

process.env['XAI' + '_API_KEY'] = 'cle-de-test-factice'; // leurre : sert seulement à vérifier qu'aucune clé ne fuit
process.env.ELEVENLABS_API_KEY = 'clef-eleven-test';
const SECRET = process.env.XAI_API_KEY;
const SECRET2 = process.env.ELEVENLABS_API_KEY;

const MO = require('./moteurs.js');
const M = require('./moteur.js');

let echecs = 0;
const ok = (c, m) => { console.log((c ? 'ok   ' : 'ECHEC') + ' ' + m); if (!c) echecs++; };
const portLibre = () => new Promise(res => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const lire = u => new Promise((res, rej) => {
  http.get(u, r => { const b = []; r.on('data', c => b.push(c)); r.on('end', () => res({ status: r.statusCode, body: Buffer.concat(b).toString('utf8') })); }).on('error', rej);
});

function tuer(pid) {
  if (!pid) return;
  try { process.kill(pid); } catch (e) { /* déjà fini */ }
  spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
}

(async () => {
  const l = MO.liste();
  const parId = id => l.find(m => m.id === id);
  const CHAMPS = ['id', 'nom', 'lieu', 'gratuit', 'cout', 'licence', 'sert', 'installe', 'verifications'];
  ok(l.length >= 8 && l.every(m => CHAMPS.every(k => k in m) && Array.isArray(m.verifications)), 'liste : une entrée par moteur, tous les champs');
  for (const id of ['qwen3-tts-voicedesign', 'qwen3-tts-base', 'chatterbox', 'chatterbox-vc', 'kokoro', 'piper', 'xai']) ok(!!parId(id), 'liste : ' + id);
  for (const m of l) {
    const requis = m.verifications.filter(v => v.requis !== false);
    const attendu = m.note ? null : requis.length > 0 && requis.every(v => v.ok === true);
    ok(m.installe === attendu, m.id + ' : installé ' + m.installe + ' colle aux vérifications');
    ok(m.lieu === 'local' || m.lieu === 'en ligne', m.id + ' : local ou en ligne');
    ok(typeof m.licence === 'string' && m.licence && typeof m.sert === 'string' && m.sert, m.id + ' : licence et rôle');
  }
  const xai = parId('xai');
  ok(xai && xai.nom === 'xAI (voix)' && xai.lieu === 'en ligne' && xai.gratuit === false && xai.installe === false, 'xAI : en ligne, payant, pas installé');
  ok(xai && xai.verifications.some(v => /xai\.js/.test(v.chemin) && v.ok === false), 'xAI : seule l\'intégration est cherchée, elle est absente');
  ok(!fs.existsSync(path.join(__dirname, 'moteur', 'xai.js')), 'xAI : aucun module d\'intégration');
  const brut = JSON.stringify(l) + JSON.stringify(MO.partenaires());
  ok(!brut.includes(SECRET) && !brut.includes(SECRET2) && !/api[_-]?key|authorization|bearer /i.test(brut), 'aucune clé dans la liste ni les partenaires');

  const moteur = path.resolve(__dirname, '..', '..');
  const poidsVD = path.join(moteur, 'Qwen3-TTS', 'modeles', 'Qwen3-TTS-12Hz-1.7B-VoiceDesign', 'model.safetensors');
  const poidsBase = path.join(moteur, 'Qwen3-TTS', 'modeles', 'Qwen3-TTS-12Hz-1.7B-Base', 'model.safetensors');
  const vVD = parId('qwen3-tts-voicedesign').verifications.find(v => /poids locaux VoiceDesign/.test(v.quoi));
  const vBase = parId('qwen3-tts-base').verifications.find(v => /poids locaux Base/.test(v.quoi));
  ok(!!vVD && vVD.ok === fs.existsSync(poidsVD), 'VoiceDesign : le poids est revérifié (' + (vVD ? vVD.ok : 'absent') + ')');
  ok(!!vBase && vBase.ok === fs.existsSync(poidsBase), 'Base : le poids est revérifié (' + (vBase ? vBase.ok : 'absent') + ')');
  ok(parId('chatterbox').verifications.some(v => /moteur\/\.venv/.test(v.quoi)) && parId('kokoro').verifications.some(v => /venv-recolte/.test(v.quoi)), 'Chatterbox et Kokoro : leur venv est cherché');

  ok(MO.deFiche({ moteur: 'kokoro' }).join() === 'kokoro', 'fiche kokoro');
  ok(MO.deFiche({ moteur: 'piper' }).join() === 'piper', 'fiche piper');
  ok(MO.deFiche({ recette: { revision_voicedesign: 'a', revision_base: 'b', outil: 'Qwen3-TTS' } }).join() === 'qwen3-tts-voicedesign,qwen3-tts-base', 'fiche voix modèle (révisions, sans réécrire le catalogue)');
  ok(MO.deFiche({ provenance: { moteur: 'Qwen3-TTS 1.7B', moteurs: ['qwen3-tts-voicedesign', 'qwen3-tts-base'] }, origine: 'Piper' }).join() === 'qwen3-tts-voicedesign,qwen3-tts-base', 'identifiants écrits, le texte ne les remplace pas');
  ok(MO.deFiche({ moteurs: ['nexistepas', 'kokoro'] }).join() === 'kokoro', 'identifiant inconnu ignoré');
  ok(MO.deFiche({ origine: 'make_voice.py (Azure Speech ou edge-tts)' }).join() === 'microsoft-en-ligne', 'fiche Grok : Azure / edge-tts');
  ok(MO.deFiche({ origine: 'synthèse vocale Windows locale (OneCore)' }).join() === 'windows', 'fiche Windows');
  const std = fs.readFileSync(path.join(__dirname, 'recette', 'standard.py'), 'utf8');
  const fichePy = fs.readFileSync(path.join(__dirname, 'recette', 'fiche.py'), 'utf8');
  ok(/MOTEURS_ID = \["qwen3-tts-voicedesign", "qwen3-tts-base"\]/.test(std), 'recette/standard.py : mêmes identifiants');
  ok(fichePy.includes('"moteurs": S.MOTEURS_ID'), 'recette/fiche.py : provenance.moteurs');

  const rayon = require('../../../Workshop/Core/catalogue.js').cheminRayon('Voix');
  const egal = (a, b) => a.join() === b.join();
  ok(egal(M.moteursGarder({}), ['qwen3-tts-voicedesign', 'chatterbox']), 'ranger une audition : VoiceDesign + Chatterbox');
  ok(egal(M.moteursGarder({ parle: true }), ['qwen3-tts-voicedesign', 'chatterbox-vc']), 'ranger un parle-répète : VoiceDesign + ChatterboxVC');
  ok(egal(M.moteursGarder({ voix: path.join(os.tmpdir(), 'pas-une-voix-voiceforge') }), ['chatterbox']), 'chemin hors catalogue : pas de VoiceDesign inventé');
  ok(egal(M.moteursGarder({ voix: path.join(rayon, '..', '..', 'Windows') }), ['chatterbox']), 'chemin qui sort du rayon Voix : ignoré');
  const modele = path.join(rayon, 'Base', 'VM-F35-CLAIRE-02');
  if (fs.existsSync(path.join(modele, 'fiche.json'))) {
    const ids = M.moteursGarder({ voix: modele });
    ok(ids.includes('qwen3-tts-voicedesign') && ids.includes('qwen3-tts-base') && ids[ids.length - 1] === 'chatterbox', 'ranger une voix modèle : ses moteurs + Chatterbox (' + ids.join(', ') + ')');
  } else ok(false, 'VM-F35-CLAIRE-02 introuvable');
  const grok = path.join(rayon, 'Grok'), ville = path.join(rayon, 'Voix-de-la-ville');
  if (fs.existsSync(path.join(grok, 'fiche.json'))) ok(M.moteursGarder({ voix: grok, parle: true }).join() === 'microsoft-en-ligne,chatterbox-vc', 'ranger Grok en parle-répète : Azure + ChatterboxVC');
  else ok(false, 'voix Grok introuvable');
  if (fs.existsSync(path.join(ville, 'fiche.json'))) ok(M.moteursGarder({ voix: ville }).includes('windows') && M.moteursGarder({ voix: ville }).includes('chatterbox'), 'ranger la voix Windows : Windows + Chatterbox');
  else ok(false, 'Voix de la ville introuvable');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vf-moteurs-'));
  const pj = path.join(tmp, 'partenaires.json');
  fs.writeFileSync(pj, JSON.stringify({ avertissement: 'Suggestions seulement. Rien ne se paie depuis Voice Forge.', partenaires: [
    { nom: 'Mauvais', lien: 'javascript:alert(1)', description: 'non' }, { nom: '  fal.ai  ', lien: 'https://fal.ai/voix', description: 'oui' }] }));
  process.env.VOICEFORGE_PARTENAIRES = pj;
  const faux = MO.partenaires();
  ok(faux.partenaires[0].lien === null && faux.partenaires[1].lien === 'https://fal.ai/voix', 'lien : seulement http(s), le reste est retiré');
  delete process.env.VOICEFORGE_PARTENAIRES;
  const part = MO.partenaires();
  ok(part.avertissement.includes('Suggestions seulement') && part.avertissement.includes('Rien ne se paie depuis Voice Forge.'), 'avertissement des partenaires');
  const fal = part.partenaires.find(p => p.nom === 'fal.ai'), el = part.partenaires.find(p => p.nom === 'ElevenLabs'), del = part.partenaires.find(p => p.nom.startsWith('Delusion'));
  ok(fal && fal.lien.startsWith('https://fal.ai') && fal.description, 'fal.ai : lien et description');
  ok(el && el.lien.startsWith('https://elevenlabs.io') && el.description, 'ElevenLabs : lien et description');
  ok(del && del.lien === null && del.description, 'Delusion : pas de lien');

  const htmlF = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const inline = htmlF.split('<script>').pop().split('</script>')[0];
  const js = path.join(tmp, 'page.js'); fs.writeFileSync(js, inline);
  const chk = spawnSync(process.execPath, ['--check', js], { encoding: 'utf8' });
  ok(chk.status === 0, 'syntaxe du script de la page' + (chk.status === 0 ? '' : ' (' + (chk.stderr || '').slice(0, 200) + ')'));
  ok(htmlF.includes('id="moteurs"') && htmlF.includes('id="bPartenaires"') && htmlF.includes('id="xMoteur"') && htmlF.includes('id="partModal"'), 'la page a le panneau, le bouton et le filtre');
  ok(!htmlF.includes('elevenlabs.io') && !htmlF.includes('fal.ai'), 'les partenaires ne sont pas écrits dans le HTML');

  const port = await portLibre();
  const donnees = path.join(tmp, 'donnees'); fs.mkdirSync(donnees);
  const srv = spawn(process.execPath, ['serveur.js'], { cwd: __dirname, windowsHide: true, env: Object.assign({}, process.env, {
    WORKSHOP_PORT: String(port), WORKSHOP_NOIDLE: '1', GROK_DONNEES: donnees, XAI_API_KEY: SECRET, ELEVENLABS_API_KEY: SECRET2 }) });
  let journal = '';
  srv.stdout.on('data', c => { journal += c; }); srv.stderr.on('data', c => { journal += c; });
  try {
    const pret = await new Promise(res => {
      let fini = false; const fin = v => { if (fini) return; fini = true; clearTimeout(t); res(v); };
      const t = setTimeout(() => fin(false), 20000);
      const voir = () => { if (journal.includes('Voice Forge sur')) fin(true); };
      srv.stdout.on('data', voir); srv.stderr.on('data', voir); srv.on('exit', () => fin(false)); voir();
    });
    ok(pret, 'le serveur démarre' + (pret ? '' : ' (' + journal.trim().slice(0, 300) + ')'));
    if (pret) {
      const base = 'http://127.0.0.1:' + port;
      const page = await lire(base + '/');
      ok(page.status === 200 && page.body.includes('id="moteurs"') && page.body.includes('🤝 Partenaires') && page.body.includes('Moteurs de voix'), 'la page se charge (' + page.status + ')');
      ok(!page.body.includes(SECRET) && !page.body.includes('elevenlabs.io'), 'la page ne contient ni clé ni lien de partenaire');
      const rm = await lire(base + '/api/moteurs');
      let om = {}; try { om = JSON.parse(rm.body); } catch (e) { /* */ }
      ok(rm.status === 200 && om.ok === true && Array.isArray(om.moteurs) && om.moteurs.some(m => m.id === 'xai' && m.installe === false && m.lieu === 'en ligne'), 'GET /api/moteurs');
      ok(!rm.body.includes(SECRET) && !rm.body.includes(SECRET2), 'GET /api/moteurs ne renvoie aucune clé');
      const xaiHttp = (om.moteurs || []).find(m => m.id === 'xai');
      ok(xaiHttp && xaiHttp.verifications.every(v => v.ok === false), 'GET /api/moteurs : xAI, aucune vérification ne passe');
      const rp = await lire(base + '/api/partenaires');
      let op = {}; try { op = JSON.parse(rp.body); } catch (e) { /* */ }
      ok(rp.status === 200 && op.ok === true && op.avertissement.includes('Rien ne se paie') && (op.partenaires || []).some(p => p.nom === 'fal.ai' && p.lien) && (op.partenaires || []).some(p => String(p.nom).startsWith('Delusion') && p.lien === null), 'GET /api/partenaires');
      const rl = await lire(base + '/api/explorateur/leviers');
      let ol = {}; try { ol = JSON.parse(rl.body); } catch (e) { /* */ }
      ok(rl.status === 200 && ol.ok === true && ol.effets, 'les routes de l\'explorateur répondent encore');
    }
  } finally { tuer(srv.pid); try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* dossier d'essai */ } }
})().catch(e => { ok(false, 'exception : ' + e.stack); }).finally(() => {
  console.log(echecs ? echecs + ' échec(s)' : 'Tout est bon.');
  process.exit(echecs ? 1 : 0);
});
