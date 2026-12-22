// Test de l'explorateur de voix de Voice Forge (Node + ffmpeg, aucun moteur, aucune carte graphique) :
//   node Tools/Characters/VoiceForge/test-explorateur.js
// Tout se passe dans un dossier temporaire (voix d'essai fabriquées ici, données du Workshop neuves), effacé à la fin.
// Vérifie : liste récursive (2 voix imbriquées + un audio seul), fichier principal, détail, aperçu (dans les données), enregistrer-sous
// (nouveau dossier, fiche, source intacte, refus si le dossier existe, refus dans Database/Classeur, refus d'un nom avec séparateur).
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vf-explorateur-'));
process.env.GROK_DONNEES = path.join(TMP, 'donnees');
fs.mkdirSync(process.env.GROK_DONNEES);
const X = require('./explorateur.js');
const N = require('../../../Workshop/Core/noyau.js');

let echecs = 0;
const ok = (c, m) => { console.log((c ? 'ok   ' : 'ECHEC') + ' ' + m); if (!c) echecs++; };
// Un WAV mono 16 bits (sinus), 24 kHz.
function wav(f, secondes, hz) {
  const sr = 24000, n = Math.round(sr * secondes), b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin(2 * Math.PI * hz * i / sr) * 12000), 44 + i * 2);
  fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, b);
}
const empreinte = d => { const h = crypto.createHash('sha256'); const marcher = x => { for (const n of fs.readdirSync(x).sort()) { const p = path.join(x, n);
  if (fs.statSync(p).isDirectory()) { h.update('d:' + n); marcher(p); } else { h.update('f:' + n); h.update(fs.readFileSync(p)); } } }; marcher(d); return h.digest('hex'); };

(async () => {
  // Les voix d'essai : A (voix-a, avec démo et maître dans des sous-dossiers) contient une autre voix (variante), plus loin une voix B, un audio seul.
  const R = path.join(TMP, 'voix');
  const A = path.join(R, 'groupe', 'voix-a'), V = path.join(A, 'variante'), Bv = path.join(R, 'autre', 'profond', 'voix-b');
  fs.mkdirSync(A, { recursive: true });
  fs.writeFileSync(path.join(A, 'fiche.json'), JSON.stringify({ nom: 'Voix A', etat: 'approuvee', genre: 'femme', age: '35', moteur: 'qwen3-tts', provenance: 'essai', reference: { fichier: 'reference/A__reference.wav' } }));
  wav(path.join(A, 'reference', 'A__reference.wav'), 1.5, 220); wav(path.join(A, 'demo.wav'), 1, 330); wav(path.join(A, 'tests', 'essai1.wav'), 0.5, 440);
  fs.mkdirSync(V, { recursive: true }); fs.writeFileSync(path.join(V, 'fiche.json'), JSON.stringify({ nom: 'Voix A variante', statut: 'a-valider' })); wav(path.join(V, 'demo.wav'), 0.8, 300);
  fs.mkdirSync(Bv, { recursive: true }); fs.writeFileSync(path.join(Bv, 'fiche.json'), JSON.stringify({ id: 'VM-H55-ESSAI-01', etat: 'essai' })); wav(path.join(Bv, 'recette', 'graine.wav'), 1.2, 180);
  wav(path.join(R, 'autre', 'seul.wav'), 0.7, 500);
  fs.mkdirSync(path.join(R, 'vide-avec-fiche')); fs.writeFileSync(path.join(R, 'vide-avec-fiche', 'fiche.json'), '{}'); // pas d'audio : pas une voix

  // Liste récursive
  const l = X.lister(R);
  const par = rel => l.voix.find(v => v.rel === rel);
  ok(l.total === 4, 'liste récursive : 4 voix (' + l.voix.map(v => v.rel).join(', ') + ')');
  const a = par('groupe/voix-a'), v = par('groupe/voix-a/variante'), b = par('autre/profond/voix-b'), s = par('autre/seul.wav');
  ok(a && a.nom === 'Voix A' && a.etat === 'approuvee' && a.genre === 'femme' && a.age === '35', 'voix A : nom, état, genre, âge');
  ok(a && a.principal.role === 'maitre' && a.principal.rel === 'reference/A__reference.wav' && Math.abs(a.duree - 1.5) < 0.02, 'voix A : principal = maître, durée 1,5 s');
  ok(a && a.nb_audio === 3, 'voix A : 3 audios (la variante n\'est pas comptée)');
  ok(v && v.etat === 'a-valider' && v.principal.role === 'demo', 'voix imbriquée (variante) listée, état lu dans statut, principal = démo');
  ok(b && b.nom === 'VM-H55-ESSAI-01' && b.genre === 'homme' && b.age === '55' && b.principal.role === 'audio', 'voix B (3 niveaux plus bas) : id, genre et âge lus dans l\'id');
  ok(s && s.type === 'fichier' && Math.abs(s.duree - 0.7) < 0.02, 'audio seul listé avec sa durée');
  ok(!l.voix.some(x => x.rel === 'vide-avec-fiche'), 'dossier avec fiche mais sans audio : pas une voix');
  ok(X.lister(path.join(R, 'autre')).total === 2, 'clic sur un sous-dossier : seulement les voix en dessous');
  ok(X.lister(R, { q: 'variante' }).voix.length === 1 && X.lister(R, { etat: 'essai' }).voix.length === 1 && X.lister(R, { etat: 'sans' }).voix.length === 1, 'recherche et filtre par état');
  ok(a.moteurs.join('+') === 'qwen3-tts-voicedesign+qwen3-tts-base', 'voix A : moteurs déduits (qwen3-tts → VoiceDesign et Base)');
  ok(!v.moteurs.length && !b.moteurs.length && !s.moteurs.length, 'sans moteur dans la fiche : aucun');
  ok(X.lister(R, { moteur: 'qwen3-tts-base' }).voix.map(x => x.rel).join() === 'groupe/voix-a', 'filtre par moteur');
  ok(X.lister(R, { moteur: 'inconnu' }).voix.length === 3, 'filtre moteur inconnu');
  const opts = X.lister(R).moteurs.map(m => m.id + ':' + m.n).sort().join(',');
  ok(opts.includes('qwen3-tts-base:1') && opts.includes('inconnu:3'), 'compte des moteurs (' + opts + ')');
  const dd = X.dossiers(R); ok(dd.dossiers.map(x => x.nom).join(',') === 'autre,groupe,vide-avec-fiche' && dd.dossiers.every(x => x.nom === 'vide-avec-fiche' ? !x.enfants : x.enfants), 'arbre : sous-dossiers et enfants');

  // Détail
  const d = X.detail(A);
  ok(d.fichiers.length === 3 && d.fiche && d.fiche.nom === 'Voix A', 'détail : 3 audios et la fiche');
  let refus = null; try { X.detail(path.join(R, 'vide-avec-fiche')); } catch (e) { refus = e; } ok(refus && refus.statut === 400, 'détail refusé pour un dossier qui n\'est pas une voix');

  const avant = empreinte(R);
  // Aperçu : dans les données, pas à côté de la source
  const ap = await X.apercu({ source: A, reglages: { hauteur: 3, vitesse: 1.2, effet: 'radio', gain_db: -3, passe_haut_hz: 120, passe_bas_hz: 8000, graves_db: 2, mediums_db: -1, aigus_db: 4 } });
  ok(N.sousLesDonnees(ap.fichier) && fs.existsSync(ap.fichier) && ap.duree > 0.9 && ap.duree < 1.6, 'aperçu dans les données (' + ap.duree + ' s)');
  ok(ap.reglages.hauteur === 3 && ap.reglages.effet === 'radio' && ap.reglages.passe_bas_hz === 8000 && ap.reglages.aigus_db === 4, 'aperçu : réglages bornés renvoyés');
  ok(X.reglages({ hauteur: 99, vitesse: 9, effet: 'nope', gain_db: 99, graves_db: -99, passe_haut_hz: 5 }).hauteur === 8 && X.reglages({ vitesse: 9 }).vitesse === 1.6 &&
    X.reglages({ effet: 'nope' }).effet === 'aucun' && X.reglages({ gain_db: 99 }).gain_db === 20 && X.reglages({ graves_db: -99 }).graves_db === -12 && X.reglages({ passe_haut_hz: 5 }).passe_haut_hz === 20, 'leviers bornés');

  // Enregistrer sous
  const dest = path.join(R, 'groupe');
  const r = await X.enregistrerSous({ source: A, fichier: 'tests/essai1.wav', reglages: { hauteur: -2, gain_db: 2 }, destination: dest, nom: 'voix-a-grave' });
  const nf = path.join(dest, 'voix-a-grave');
  ok(r.chemin === nf && fs.existsSync(path.join(nf, 'maitre.wav')) && fs.existsSync(path.join(nf, 'fiche.json')), 'enregistrer-sous : nouveau dossier avec maitre.wav et fiche.json');
  const f = JSON.parse(fs.readFileSync(path.join(nf, 'fiche.json'), 'utf8'));
  ok(f.nom === 'voix-a-grave' && f.etat === 'idee' && f.derive_de === path.resolve(A).split(path.sep).join('/'), 'fiche : nom, état idee, derive_de (' + f.derive_de + ')'); // hors de Grok_Engine : chemin complet
  ok(/tests\/essai1\.wav$/.test(f.derive_de_fichier) && f.reglages.hauteur === -2 && f.reglages.gain_db === 2 && f.reglages.vitesse === 1 && f.reglages.effet === 'aucun' && 'aigus_db' in f.reglages, 'fiche : fichier source et tous les leviers');
  ok(f.moteur === 'qwen3-tts' && f.provenance === 'essai' && f.genre === 'femme', 'fiche : moteur et provenance hérités');
  ok(JSON.stringify(f.moteurs) === '["qwen3-tts-voicedesign","qwen3-tts-base"]', 'fiche : mêmes identifiants que le panneau Moteurs');
  ok(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(f.date) && f.fuseau === (process.env.WORKSHOP_TIMEZONE || Intl.DateTimeFormat().resolvedOptions().timeZone), 'fiche : date (heure de la machine) ' + f.date);
  ok(Math.abs(X.dureeAudio(path.join(nf, 'maitre.wav')) - 0.5) < 0.05, 'audio traité : durée gardée (hauteur sans changer la vitesse)');
  ok(X.lister(R).total === 5, 'la nouvelle voix est listée');
  // La source n'a pas bougé (on retire la nouvelle voix du calcul)
  fs.renameSync(nf, path.join(TMP, 'sorti')); ok(empreinte(R) === avant, 'source intacte (aucun fichier modifié ni ajouté ailleurs)'); fs.renameSync(path.join(TMP, 'sorti'), nf);

  const refuse = async (o, m, statut) => { let e = null; try { await X.enregistrerSous(o); } catch (x) { e = x; } ok(e && (!statut || e.statut === statut), m + (e ? ' (' + e.message + ')' : '')); };
  const h = empreinte(nf);
  await refuse({ source: A, destination: dest, nom: 'voix-a-grave' }, 'refus : le dossier existe déjà', 409);
  ok(empreinte(nf) === h, 'le dossier existant n\'est pas touché');
  await refuse({ source: A, destination: path.join(N.ENGINE, 'Database', 'Classeur'), nom: 'interdit-test' }, 'refus : Database/Classeur', 403);
  ok(!fs.existsSync(path.join(N.ENGINE, 'Database', 'Classeur', 'interdit-test')), 'rien créé dans Database/Classeur');
  await refuse({ source: A, destination: dest, nom: '../evasion' }, 'refus : nom avec séparateur', 400);
  await refuse({ source: A, destination: dest, nom: '' }, 'refus : nom vide', 400);
  await refuse({ source: A, destination: path.join(TMP, 'nexiste-pas'), nom: 'x' }, 'refus : destination absente', 404);
  await refuse({ source: A, fichier: path.join(Bv, 'recette', 'graine.wav'), destination: dest, nom: 'melange' }, 'refus : fichier qui n\'appartient pas à la voix', 400);
  ok(!fs.existsSync(path.join(TMP, 'evasion')) && !fs.existsSync(path.join(dest, 'melange')), 'aucun dossier créé par un refus');
  const r2 = await X.enregistrerSous({ source: path.join(R, 'autre', 'seul.wav'), reglages: {}, destination: path.join(R, 'autre'), nom: 'seul-copie' });
  ok(fs.existsSync(path.join(r2.chemin, 'maitre.wav')) && r2.fiche.derive_de.endsWith('autre/seul.wav') && !r2.fiche.moteurs, 'enregistrer-sous depuis un audio seul (pas de moteur inventé)');
})().catch(e => { ok(false, 'exception : ' + e.stack); }).finally(() => {
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* dossier d'essai : tant pis */ }
  ok(!fs.existsSync(TMP), 'dossier temporaire effacé');
  console.log(echecs ? echecs + ' échec(s)' : 'Tout est bon.');
  process.exit(echecs ? 1 : 0);
});
