// Test de la fabrique des voix modèles côté Node (recette.js), sans modèle ni carte graphique :
//   node Tools/Characters/VoiceForge/test-recette.js
// Données du Workshop neuves (dossier temporaire, effacé à la fin) ; le vrai Catalogue est seulement LU.
// Vérifie : standard, liste des voix, définir (et refus d'un ID mauvais ou déjà pris), essai sans GPU, un travail en arrière-plan
// qui échoue proprement (entrées absentes : aucun modèle chargé), son journal, l'arrêt d'un travail en attente, le refus d'une voix approuvée.
// La recette Python a son propre test : moteur\.venv-mesure\Scripts\python.exe -m recette.test_recette (depuis ce dossier).
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vf-recette-'));
process.env.GROK_DONNEES = path.join(TMP, 'donnees');
process.env.GROK_CATALOGUE = path.resolve(__dirname, '..', '..', '..', 'Catalog'); // lu seulement
fs.mkdirSync(process.env.GROK_DONNEES);
const R = require('./recette.js');

let echecs = 0;
const ok = (c, m) => { console.log((c ? 'ok   ' : 'ECHEC') + ' ' + m); if (!c) echecs++; };
const attendre = async (f, ms) => { const t = Date.now(); while (Date.now() - t < ms) { const r = f(); if (r) return r; await new Promise(r_ => setTimeout(r_, 300)); } return null; };
const ID = 'VM-F30-ESSAI-99';

(async () => {
  try {
    ok(R.TRAVAIL().startsWith(process.env.GROK_DONNEES), 'travail dans les données d\'essai');
    const s = await R.standard();
    ok(s.annexe_a.length === 6 && s.annexe_a_mots === 207 && s.segments_maitre === 7 && s.cible_lufs === -23, 'standard : annexe A, 7 segments, -23 LUFS');
    ok(Array.isArray(s.moteurs) && s.moteurs.join() === 'qwen3-tts-voicedesign,qwen3-tts-base', 'standard : identifiants de moteur (panneau Moteurs)');
    ok(s.travail === R.TRAVAIL(), 'standard : même dossier de travail que Node');
    const l = (await R.voix());
    ok(Array.isArray(l) && l.some(v => v.id === 'VM-H55-GRAVE-02' && v.etat_catalogue === 'approuvee'), 'voix : le catalogue est lu (VM-H55-GRAVE-02 approuvée)');
    let refus = null; try { R.definir({ id: 'pas-un-id', description: 'x' }); } catch (e) { refus = e; }
    ok(refus && refus.statut === 400, 'définir : ID invalide refusé');
    const d = await R.definir({ id: ID, description: 'Female voice, around 30 years old. Clear mezzo-soprano, clean texture. Neutral North American English accent.', description_fr: 'Femme, vers 30 ans.', nom_court: 'essai' });
    ok(d.id === ID && d.candidats.length === 5, 'définir : voix.json, 5 graines candidates');
    refus = null; try { await R.definir({ id: ID, description: 'x' }); } catch (e) { refus = e; }
    ok(refus && /deja definie/.test(refus.message), 'définir deux fois : refusé');
    refus = null; try { await R.definir({ id: 'VM-H55-GRAVE-02', description: 'x' }); } catch (e) { refus = e; }
    ok(refus && /catalogue/.test(refus.message), 'définir un ID déjà au catalogue : refusé');
    const det = await R.detail(ID);
    ok(det.definie && det.etapes.length === 8 && det.etapes.every(e => !e.faite) && det.plage_f0.join() === '180,240', 'détail : 8 étapes à faire, hauteur visée');
    const e1 = await R.essai('graines', ID);
    ok(e1.essai && !e1.pret === false && e1.plan.sorties.length === 5 && /-m recette graines/.test(e1.commande), 'essai graines : 5 fichiers, commande');
    const e2 = await R.essai('nouvelle_voix', ID);
    ok(e2.etapes.length === 8 && e2.etapes.every(x => x.statut === 'a faire'), 'essai nouvelle_voix : 8 étapes à faire, rien lancé');
    // Un vrai travail en arrière-plan, qui doit échouer vite et proprement (graines candidates absentes) : aucun modèle n'est chargé.
    const t = R.lancer({ etape: 'choisir_graine', id: ID });
    ok(t.statut === 'en cours' || t.statut === 'en attente', 'lancer : travail en file (' + t.statut + ')');
    const t2 = R.lancer({ etape: 'choisir_graine', id: ID });
    ok(t2.id === t.id, 'lancer deux fois la même étape : un seul travail');
    const t3 = R.lancer({ etape: 'choisir_segments', id: ID });
    ok(t3.statut === 'en attente', 'deuxième travail : en attente derrière le premier');
    ok(R.arreter(t3.id).statut === 'arrete', 'arrêter un travail en attente');
    const fini = await attendre(() => { const x = R.travaux().find(y => y.id === t.id); return x && x.statut !== 'en cours' && x.statut !== 'en attente' ? x : null; }, 60000);
    ok(fini && fini.statut === 'echec' && /candidate absente/.test(fini.erreur || ''), 'travail fini en échec lisible : ' + (fini && fini.erreur || '').slice(0, 90));
    const j = R.journal(t.id);
    ok(/ERREUR/.test(j.texte) && !/RESULTAT/.test(j.texte), 'journal du travail lisible');
    refus = null; try { await R.choisir({ id: ID, etape: 'choisir_graine', seed: 1 }); } catch (e) { refus = e; }
    ok(refus && /candidate/.test(refus.message), 'choix manuel d\'une graine inexistante : refusé');
    refus = null; try { await R.essai('maitre', 'VM-H55-GRAVE-02'); } catch (e) { refus = e; }
    const em = refus ? null : await R.essai('maitre', 'VM-H55-GRAVE-02');
    ok(refus || (em && em.essai), 'essai sur une voix approuvée : lisible, rien écrit');
    const t4 = R.lancer({ etape: 'maitre', id: 'VM-H55-GRAVE-02' });
    const f4 = await attendre(() => { const x = R.travaux().find(y => y.id === t4.id); return x && x.statut !== 'en cours' && x.statut !== 'en attente' ? x : null; }, 60000);
    ok(f4 && f4.statut === 'echec' && /approuvee|inconnue/.test(f4.erreur || ''), 'voix approuvée : la recette refuse (' + (f4 && f4.erreur || '').slice(0, 80) + ')');
    require('./serveur.js');
    ok(true, 'serveur.js se charge avec les routes /api/recette/*');
  } catch (e) { ok(false, 'exception : ' + e.stack); }
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* dossier d'essai : tant pis */ }
  console.log(echecs ? echecs + ' échec(s)' : 'Tout est bon.');
  process.exit(echecs ? 1 : 0);
})();
