// Test : une tâche fermée (validée, jetée ou fusionnée) ferme aussi ses questions encore ouvertes, avec une ligne qui cite la tâche
// et son état final. Chemins : jeter et valider (taches.js changer), fusionner, tri du Workshop (trier), genie.js finir.
// Base TEMPORAIRE (GROK_TACHES_DB) : la vraie base n'est ni lue ni écrite.
//   node Workshop/Core/test-questions-tache-fermee.js
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'qtf-test-'));
Object.assign(process.env, { GROK_TACHES_DB: path.join(DIR, 'taches.db'), GROK_TACHES_EXPORT: path.join(DIR, 'taches-export.json'), GROK_TACHES_SANS_MD: '1', GROK_DONNEES: DIR });
const T = require('./taches.js');
const G = require('./genie.js');
for (const b of ['india', 'bravo']) G.ecrireBot(b, { role: 'specialiste:' + b });

let ok = 0;
function cas(nom, fn) { fn(); ok++; console.log('  ok  ' + nom); }
const tache = titre => T.ajouter({ projet: 'grok-engine', titre, demandeur: 'steve', destinataire: 'india', source: 'chat' });
const question = (t, texte) => T.questionBot({ de: 'India', question: texte || ('Question sur ' + t.id + ' ?'), tache: t.id });
const q = id => T.questions().find(x => x.id === id);
const fermer = id => { T.changer(id, 'finir', 'steve', 'fait'); if (T.voir(id).tache ? T.voir(id).tache.etat !== 'validee' : T.voir(id).etat !== 'validee') T.changer(id, 'valider', 'steve', 'ok'); };
const etatDe = id => { const v = T.voir(id); return (v.tache || v).etat; };

cas('jeter : la question ouverte se ferme et cite la tâche jetée', () => {
  const t = tache('Jeter avec question'), autre = tache('Tâche voisine');
  const a = question(t), b = question(autre);
  T.changer(t.id, 'jeter', 'steve', 'plus besoin');
  assert.strictEqual(etatDe(t.id), 'jetee');
  assert.strictEqual(q(a.id).etat, 'repondue');
  assert.strictEqual(q(a.id).reponse, t.id + ' est jetée : question fermée avec la tâche.');
  assert.strictEqual(q(b.id).etat, 'ouverte', 'la question d\'une autre tâche reste ouverte');
});

cas('valider : la question ouverte se ferme et cite la tâche validée ; « finie » seule ne ferme rien', () => {
  const t = tache('Valider avec question');
  const a = question(t);
  T.changer(t.id, 'finir', 'steve', 'fait');
  if (etatDe(t.id) === 'finie') {
    assert.strictEqual(q(a.id).etat, 'ouverte', 'finie = à valider : la question attend encore Steve');
    T.changer(t.id, 'valider', 'steve', 'ok');
  }
  assert.strictEqual(etatDe(t.id), 'validee');
  assert.strictEqual(q(a.id).etat, 'repondue');
  assert.strictEqual(q(a.id).reponse, t.id + ' est validée : question fermée avec la tâche.');
});

cas('fusionner : la question de la tâche absorbée se ferme et cite la tâche fusionnée', () => {
  const cible = tache('Tâche qui absorbe'), t = tache('Doublon absorbé');
  const a = question(t), c = question(cible);
  T.fusionner(t.id, cible.id, 'steve', 'doublon');
  assert.strictEqual(etatDe(t.id), 'fusionnee');
  assert.strictEqual(q(a.id).etat, 'repondue');
  assert.strictEqual(q(a.id).reponse, t.id + ' est fusionnée : question fermée avec la tâche.');
  assert.strictEqual(q(c.id).etat, 'ouverte', 'la question de la tâche qui absorbe reste ouverte');
});

cas('tri du Workshop : valider et jeter ferment aussi les questions', () => {
  const t = tache('Tri : jeter'), f = tache('Tri : valider');
  const a = question(t), b = question(f);
  T.trier({ action: 'jeter', id: t.id, qui: 'steve', appareil: 'essai' });
  assert.strictEqual(etatDe(t.id), 'jetee');
  assert.strictEqual(q(a.id).reponse, t.id + ' est jetée : question fermée avec la tâche.');
  T.changer(f.id, 'finir', 'steve', 'fait');
  if (etatDe(f.id) !== 'validee') T.trier({ action: 'valider', id: f.id, qui: 'steve', appareil: 'essai' });
  assert.strictEqual(etatDe(f.id), 'validee');
  assert.strictEqual(q(b.id).etat, 'repondue');
  assert.strictEqual(q(b.id).reponse, f.id + ' est validée : question fermée avec la tâche.');
});

cas('genie.js finir : même effet quand la tâche se ferme par Genie', () => {
  const t = tache('Genie finit');
  const a = question(t);
  T.changer(t.id, 'prendre', 'india');
  G.finir(t.id, { qui: 'steve', note: 'fait' });
  if (etatDe(t.id) === 'finie') { assert.strictEqual(q(a.id).etat, 'ouverte'); T.changer(t.id, 'valider', 'steve', 'ok'); }
  assert.strictEqual(etatDe(t.id), 'validee');
  assert.strictEqual(q(a.id).etat, 'repondue');
  assert.match(q(a.id).reponse, new RegExp('^' + t.id + ' est validée'));
});

cas('une question déjà répondue garde sa réponse', () => {
  const t = tache('Question déjà répondue'), a = question(t);
  T.repondre(a.id, 'Réponse de Steve', 'steve');
  T.changer(t.id, 'jeter', 'steve', 'plus besoin');
  assert.strictEqual(q(a.id).reponse, 'Réponse de Steve');
});

cas('rattrapage : fermerQuestionsTacheFermee ferme les questions restées ouvertes sur une tâche déjà fermée', () => {
  const t = tache('Déjà fermée avant le correctif'), a = question(t);
  const db = T.ouvrir();
  db.prepare("UPDATE taches SET etat = 'jetee' WHERE id = ?").run(t.id); // état d'avant le correctif, écrit sans passer par changer
  assert.strictEqual(q(a.id).etat, 'ouverte');
  const f = T.fermerQuestionsTacheFermee(db, t.id, 'jetee', 'atelier', new Date().toISOString());
  assert.deepStrictEqual(f, [a.id]);
  assert.strictEqual(q(a.id).reponse, t.id + ' est jetée : question fermée avec la tâche.');
});

console.log(ok + ' cas ok');
