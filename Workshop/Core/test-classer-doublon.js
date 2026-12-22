// Test de retirer (doublon classé « remplacée par ») et fermer-question (sans objet).
// Bases TEMPORAIRES : ni le vrai classeur.db ni le vrai taches.db ne sont ouverts.
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const ENGINE = path.resolve(__dirname, '..', '..'), VRAI = require('./chemins.js').DONNEES_DEFAUT;
const hash = f => { try { return crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex'); } catch (e) { return 'absent'; } };
const VRAIS = ['classeur.db', 'classeur.db-wal', 'classeur-export.json', 'taches.db', 'taches-export.json'].map(n => path.join(VRAI, n));
const avant = VRAIS.map(hash);

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'test-classer-doublon-'));
const ENV = {
  GROK_CLASSEUR_DB: path.join(DIR, 'classeur.db'),
  GROK_CLASSEUR_EXPORT: path.join(DIR, 'classeur-export.json'),
  GROK_TACHES_DB: path.join(DIR, 'taches.db'),
  GROK_TACHES_EXPORT: path.join(DIR, 'taches-export.json'),
  GROK_TACHES_SANS_MD: '1'
};
delete process.env.GROK_CLASSEUR_SANS_EXPORT;
delete process.env.GROK_TACHES_SANS_EXPORT;
Object.assign(process.env, ENV);
const C = require('./classeur.js'), T = require('./taches.js');
let ok = 0; const cas = n => { ok++; console.log('ok   ' + n); };
const code = (fn, c, re) => { try { fn(); } catch (e) { assert.strictEqual(e.code_sortie, c, e.message); if (re) assert.match(e.message, re); return e; } assert.fail('aurait dû échouer : ' + (re || c)); };
const src = (l, x) => ({ fichier: 'Docs/essai.md', ligne: l, extrait: x });
const aj = (texte, o) => C.ajouter(Object.assign({ texte, qui: 'assistant', auteur: 'steve', portee: 'tous', sources: [src(1, texte)] }, o || {}));
const RAISON = 'doublon créé par erreur par Bravo, retiré sur le oui de Steve (22 nov. 2026, 21 h 35)';

const a = aj('Rien n\'entre sur la liste officielle des personnages sans confirmation de Steve.');
assert.strictEqual(a.resultat, 'ajoutee');
const b = aj('Rien n\'entre sur la liste officielle des personnages sans la confirmation de Steve.');
assert.strictEqual(b.resultat, 'question');
C.publier();
const qB = C.voir(b.id).question;
assert.ok(qB, 'question publiée');
assert.strictEqual(T.questions().find(q => q.id === qB).etat, 'ouverte');
const nRegles0 = C.ouvrir().prepare('SELECT count(*) n FROM regles').get().n;
const nQ0 = T.questions().length;

code(() => C.retirer(b.id, { par: a.id, qui: 'bravo', raison: RAISON }), 4, /atelier/);
code(() => C.retirer(b.id, { qui: 'atelier', raison: RAISON }), 2, /--par/);
code(() => C.retirer(b.id, { par: a.id, qui: 'vision', raison: RAISON }), 4, /atelier/);

const r1 = C.retirer(b.id, { par: a.id, qui: 'atelier', raison: RAISON });
assert.strictEqual(r1.resultat, 'retiree');
assert.strictEqual(r1.remplacee_par, a.id);
assert.strictEqual(C.voir(b.id).etat, 'remplacee');
assert.strictEqual(C.voir(b.id).remplacee_par, a.id);
assert.strictEqual(C.voir(b.id).texte, 'Rien n\'entre sur la liste officielle des personnages sans la confirmation de Steve.');
assert.strictEqual(C.voir(a.id).etat, 'active');
assert.ok(!C.voir(a.id).remplacee_par);
assert.ok(C.voir(b.id).historique.some(h => h.action === 'retirer' && h.qui === 'atelier' && h.a_etat === 'remplacee' && h.note.includes(RAISON)));
const outB = C.ouvrir().prepare('SELECT * FROM outbox WHERE question = ?').get(qB);
assert.strictEqual(outB.etat, 'resolue');
assert.strictEqual(outB.qui, 'atelier');
assert.match(outB.resultat, /sans objet/);
assert.strictEqual(T.questions().find(q => q.id === qB).etat, 'repondue');
assert.strictEqual(T.questions().find(q => q.id === qB).qui, 'atelier');
assert.strictEqual(C.ouvrir().prepare('SELECT count(*) n FROM regles').get().n, nRegles0, 'aucune règle créée');
cas('retirer : doublon en question classé remplacé par l\'originale, question fermée (outbox + liste de tâches), originale intacte, pas de nouvelle règle');

const r1b = C.retirer(b.id, { par: a.id, qui: 'atelier', raison: RAISON });
assert.strictEqual(r1b.resultat, 'deja');
assert.strictEqual(C.voir(b.id).etat, 'remplacee');
cas('retirer : relance idempotente (déjà classé)');

const c = aj('Pas de magie avant 2037.');
assert.strictEqual(c.resultat, 'ajoutee');
assert.strictEqual(c.id && C.voir(c.id).etat, 'active');
const d = aj('La référence sur la magie, c\'est le wiki, pas une date figée : si le wiki change, la règle change.');
assert.ok(d.resultat === 'ajoutee' || d.resultat === 'question');
// Si d est en question, on l'active? Non : on remplace c par d via le mécanisme existant seulement si on veut.
// Pour le cas « R-0122 active, pointe vers R-0117 » : on classe c (active, même idée que l'ancienne) vers une règle active wiki.
// Ici on s'assure qu'une règle ACTIVE se classe aussi, sans question.
let cibleWiki = d;
if (d.resultat === 'question') {
  // d est en question contre c ou une autre ; on ajoute une règle clairement nouvelle comme cible
  cibleWiki = aj('On se fie au wiki pour la magie, jamais à une date gravée dans une règle.');
  assert.strictEqual(cibleWiki.resultat, 'ajoutee');
}
const r2 = C.retirer(c.id, { par: cibleWiki.id, qui: 'atelier', raison: RAISON });
assert.strictEqual(r2.resultat, 'retiree');
assert.strictEqual(C.voir(c.id).etat, 'remplacee');
assert.strictEqual(C.voir(c.id).remplacee_par, cibleWiki.id);
assert.strictEqual(C.voir(cibleWiki.id).etat, 'active');
cas('retirer : une règle encore active (erreur) n\'est plus active et pointe vers la version en place');

code(() => C.retirer(c.id, { par: a.id, qui: 'atelier', raison: RAISON }), 4, /déjà remplacée/);
code(() => C.retirer(a.id, { par: c.id, qui: 'atelier', raison: RAISON }), 4, /déjà remplacée/);

const autre = aj('Un conflit, un souhait hors vision ou une idée loufoque de Steve devient une question avec une proposition par défaut, jamais un oubli.');
assert.strictEqual(autre.resultat, 'ajoutee');
const guest = aj('Un personnage guest (Steve dit guest) est un perso vanille fait vite et bien pour la scene, hors liste et hors INDEX.');
assert.ok(guest.resultat === 'question' || guest.resultat === 'ajoutee');
let qGuest = C.voir(guest.id).question;
if (!qGuest) {
  // Forcer une question : republier s'il y en a une en boîte
  C.publier();
  qGuest = C.voir(guest.id).question;
}
if (!qGuest && guest.resultat === 'ajoutee') {
  // Pas de question auto : on ne peut pas tester fermer-question sans outbox. On en crée une via une ressemblance plus forte.
  const g2 = aj('Un personnage guest (Steve dit guest) est un perso vanille fait vite et bien pour la scene, hors liste.');
  C.publier();
  qGuest = C.voir(g2.id).question || C.voir(guest.id).question;
  if (qGuest) guest.id = C.ouvrir().prepare('SELECT regle FROM outbox WHERE question = ?').get(qGuest).regle;
}
assert.ok(qGuest, 'question à fermer sans retirer la règle');
C.publier();
const etatAvantGuest = C.voir(guest.id).etat;
const etatAvantAutre = C.voir(autre.id).etat;
const nRegles1 = C.ouvrir().prepare('SELECT count(*) n FROM regles').get().n;
const r3 = C.fermerQuestion(qGuest, { qui: 'atelier', raison: 'sans objet : faux conflit, question fermée sur le oui de Steve (22 nov. 2026, 21 h 35)' });
assert.ok(r3.resultat === 'fermee' || r3.resultat === 'deja');
assert.strictEqual(C.voir(guest.id).etat, etatAvantGuest, 'la proposition reste dans le même état');
assert.strictEqual(C.voir(autre.id).etat, etatAvantAutre);
assert.strictEqual(C.ouvrir().prepare('SELECT etat FROM outbox WHERE question = ?').get(qGuest).etat, 'resolue');
assert.strictEqual(T.questions().find(q => q.id === qGuest).etat, 'repondue');
assert.strictEqual(C.ouvrir().prepare('SELECT count(*) n FROM regles').get().n, nRegles1);
code(() => C.fermerQuestion(qGuest, { qui: 'atelier', raison: 'une autre raison' }), 4, /déjà résolue/);
cas('fermer-question : sans objet, règles inchangées, question close dans la liste de tâches');

code(() => C.fermerQuestion('Q-9999', { qui: 'atelier', raison: 'x' }), 4);
cas('entrées invalides refusées (bravo, sans --par, originale déjà remplacée, question inconnue)');

assert.deepStrictEqual(VRAIS.map(hash), avant, 'un vrai fichier a changé');
cas('vrais classeur.db, taches.db et exports intacts');
console.log('test-classer-doublon : OK (' + ok + ' cas) — fichiers d\'essai laissés dans ' + DIR);