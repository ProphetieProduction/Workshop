// Questions de l'observateur : fermées quand les conflits cités ont disparu, jamais une vraie question de bot,
// jamais quand le papier de référence n'est pas « ok ». Base temporaire (GROK_TACHES_DB). Aucun serveur.
// Lancer : node test-questions-observateur.js
'use strict';
process.env.GROK_REGLAGE_OBSERVATEUR = JSON.stringify({ anciensAuteurs: ['Atelier (Ancien)'] }); // réglages d'essai : jamais ceux de l'installation
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const VRAI = path.resolve(__dirname, '..', 'donnees');
const empreinte = f => { try { return crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex'); } catch (e) { return 'absent'; } };
const vrais = ['taches.db', 'taches-export.json'].map(n => [n, empreinte(path.join(VRAI, n))]);

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'test-questions-observateur-'));
Object.assign(process.env, {
  GROK_TACHES_DB: path.join(DIR, 'taches.db'), GROK_TACHES_EXPORT: path.join(DIR, 'taches-export.json'),
  GROK_TACHES_SANS_MD: '1', GROK_DONNEES: path.join(DIR, 'donnees'),
});
fs.mkdirSync(process.env.GROK_DONNEES, { recursive: true });
const T = require('../Core/taches.js');
const QO = require('./questions-observateur.js');

const MORT = 'aaaaaaaaaaaa', VIF = 'bbbbbbbbbbbb', AUTRE = 'cccccccccccc';
const contexte = ids => ids.map((id, k) => (k + 1) + '. id ' + id + ' · hors-arborescence\n   Chemin : intrus\n').join('');
const ouvertes = () => { const l = T.questions({ ouvertes: true }); T.fermer(); return l; };
const etat = id => { const q = T.questions().find(x => x.id === id); T.fermer(); return q; };
const repondre = (id, texte, qui) => T.repondre(id, texte, qui);

try {
  const qa = T.questionBot({ de: 'Atelier (Ancien)', question: 'Observateur : 2 nouveaux conflits vus', contexte: contexte([MORT, AUTRE]) });
  const qb = T.questionBot({ de: 'Atelier (Ancien)', question: 'Observateur : nouveau conflit vu', contexte: contexte([VIF, MORT]) });
  const qc = T.questionBot({ de: 'alpha', question: 'Je pousse maintenant ou après le test ?', contexte: contexte([MORT]) });
  const qd = T.questionBot({ de: 'Atelier', question: 'Observateur : conflit sans id lisible', contexte: 'Observateur. Aucun identifiant dans ce contexte.' });
  const qe = T.questionBot({ de: 'Atelier', question: 'Observateur : conflit encore là', contexte: contexte([VIF]) });
  T.fermer();
  assert.strictEqual(qa.bot, 'atelier', 'nomBot(« Atelier (Ancien) ») -> atelier');
  assert.strictEqual(qa.tache, null);
  assert.strictEqual(qe.bot, 'atelier', 'nomBot(« Atelier ») -> atelier');
  assert.strictEqual(qe.de, 'Atelier');

  // Une tâche liée (même auteur, mêmes ids morts) ne se ferme pas.
  const tache = T.ajouter({ projet: 'grok-engine', titre: 'Tâche d\'essai', demandeur: 'steve', destinataire: 'assistant', source: 'atelier' });
  const qg = T.questionBot({ de: 'Atelier (Ancien)', question: 'Observateur : conflit avec tâche', contexte: contexte([MORT]), tache: tache.id });
  T.fermer();
  assert.strictEqual(qg.tache, tache.id);

  const conflits = [{ id: VIF, type: 'hors-arborescence' }];
  const avant = ouvertes().length;

  let n = QO.fermerDisparus({ questions: ouvertes(), conflits, referenceEtat: 'absente', repondre: () => { throw new Error('ne doit pas répondre'); } });
  assert.deepStrictEqual(n, []);
  n = QO.fermerDisparus({ questions: ouvertes(), conflits: [], referenceEtat: 'illisible', repondre: () => { throw new Error('ne doit pas répondre'); } });
  assert.deepStrictEqual(n, []);
  assert.ok(ouvertes().some(q => q.id === qa.id), 'papier pas ok : la question morte reste ouverte');
  console.log('ok   (d) rien fermé quand la référence n\'est pas « ok »');

  n = QO.fermerDisparus({ questions: ouvertes(), conflits, referenceEtat: 'ok', repondre });
  assert.deepStrictEqual(n, [qa.id]);
  assert.strictEqual(etat(qa.id).etat, 'repondue');
  assert.strictEqual(etat(qa.id).reponse, QO.REPONSE_DISPARU);
  assert.strictEqual(etat(qa.id).qui, 'atelier');
  assert.strictEqual(etat(qb.id).etat, 'ouverte', 'cite encore un conflit présent');
  assert.strictEqual(etat(qc.id).etat, 'ouverte', 'question d\'alpha');
  assert.strictEqual(etat(qd.id).etat, 'ouverte', 'aucun id lisible');
  assert.strictEqual(etat(qe.id).etat, 'ouverte', 'nouvel auteur, conflit encore présent');
  assert.strictEqual(etat(qg.id).etat, 'ouverte', 'question avec tâche');
  assert.strictEqual(ouvertes().length, avant - 1, 'le balayage ne publie rien');
  console.log('ok   (a) ancienne question dont les ids ne sont plus des conflits : fermée');
  console.log('ok   (b) une qui cite un conflit encore présent : ouverte');
  console.log('ok   (c) question d\'alpha : ouverte');

  n = QO.fermerDisparus({ questions: ouvertes(), conflits, referenceEtat: 'ok', repondre });
  assert.deepStrictEqual(n, []);
  n = QO.fermerDisparus({ questions: [qa], conflits, referenceEtat: 'ok', repondre });
  assert.deepStrictEqual(n, [], 'déjà répondue : le second passage ne jette pas');
  assert.strictEqual(etat(qa.id).reponse, QO.REPONSE_DISPARU);
  console.log('ok   balayage idempotent');

  const qh = T.questionBot({ de: QO.AUTEUR_ATELIER, question: 'Observateur : nouveau conflit vu par l\'observateur', contexte: contexte([MORT]) });
  T.fermer();
  assert.strictEqual(QO.AUTEUR_ATELIER, 'Atelier');
  assert.strictEqual(qh.de, 'Atelier');
  assert.strictEqual(qh.bot, 'atelier');
  const src = fs.readFileSync(path.join(__dirname, 'serveur.js'), 'utf8');
  assert.match(src, /de:\s*QO\.AUTEUR_ATELIER/);
  assert.ok(!/=\s*'Atelier \(Ancien\)'/.test(src), 'serveur.js ne publie plus sous l\'ancien nom');
  n = QO.fermerDisparus({ questions: ouvertes(), conflits, referenceEtat: 'ok', repondre });
  assert.deepStrictEqual(n, [qh.id], 'nouvel auteur, ids morts : se ferme aussi');
  console.log('ok   (e) une question publiée par l\'observateur porte l\'auteur « Atelier »');

  assert.deepStrictEqual(vrais.map(([nom]) => [nom, empreinte(path.join(VRAI, nom))]), vrais, 'vrais taches.db et taches-export.json intacts');
  console.log('test-questions-observateur : OK');
} finally {
  try { T.fermer(); } catch (e) { /* rien */ }
  try { fs.rmSync(DIR, { recursive: true, force: true }); } catch (e) { /* Windows : fichier encore ouvert */ }
}
