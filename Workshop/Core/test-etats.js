// Tests de noyau/etats.js (machines à états explicites, Steve 21 nov. 2026, 22 h 04). Bases TEMPORAIRES seulement (os.tmpdir(),
// fichiers à nom unique, aucun dossier créé) ; les vraies bases ne sont jamais ouvertes.
//   node Workshop/Core/test-etats.js
//
// Règle du balayage des littéraux (dernier cas) — fichiers du périmètre : noyau/{taches,genie,classeur,validation,noyau,
// wishlist-md}.js, bot.js, liste.js, accueil/serveur.js. Hors etats.js, ÉCHEC si :
//   A. un CHECK (col IN ('…')) écrit à la main (les CHECK sont générés : ET.check / ET.checkIn) ;
//   B. un tableau littéral ['a', 'b'] qui contient 2 codes ou plus d'une même entité (3 ou plus d'une dimension surveillée) ;
//   C. un SQL IN ('a','b') avec le même seuil (utiliser ET.sqlIn) ;
//   D. un objet sur une ligne { a: 'x', b: 0 } dont les clés à valeur littérale atteignent le même seuil (table recopiée) ;
//   E. une comparaison à un littéral (etat === 'x', etat = 'x' en SQL) dont le littéral n'est l'état d'AUCUNE entité (faute de frappe ;
//      '' et « tout » ne sont pas des états et sont permis).
// Toléré (documenté) : un littéral seul comparé à un état connu (t.etat === 'finie'), une valeur par défaut SQL (DEFAULT 'envoyee'),
// les déclencheurs historiques sur UN état (WHEN OLD.etat = 'repondue'). Dimensions surveillées : PRIORITE (codes et noms), GESTE_VALIDATION,
// GESTE_TRI, DECISION_EXAMEN, COLONNE_ACCUEIL, STATUT_TRI, TYPE_OUTBOX, LECTURE_REPONSE (les mots génériques bot, projet, question… non).
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { DatabaseSync } = require('node:sqlite');

const ID = 'test-etats-' + process.pid + '-' + Date.now();
const tmp = n => path.join(os.tmpdir(), ID + '-' + n);
Object.assign(process.env, { GROK_TACHES_DB: tmp('taches.db'), GROK_TACHES_EXPORT: tmp('taches-export.json'), GROK_TACHES_SANS_MD: '1',
  GROK_CLASSEUR_DB: tmp('classeur.db'), GROK_CLASSEUR_EXPORT: tmp('classeur-export.json') });
const ET = require('./etats.js');
const T = require('./taches.js');
const C = require('./classeur.js');

let n = 0;
const cas = (nom, fn) => { fn(); n++; console.log('ok   ' + nom); };
const code = (fn, c, re) => { try { fn(); } catch (e) { assert.strictEqual(e.code_sortie, c, e.message); if (re) assert.match(e.message, re); return e; } assert.fail('aurait dû échouer'); };
// Un acteur pour chaque rôle (le bot qui tient la tâche, de contexte, est « alpha » ; le chargé du projet, « chef »)
const ACTEURS = ['steve', 'atelier', 'chef', 'genie', 'classeur', 'import', 'alpha', 'bravo'];
const CTX = { responsable: 'alpha', charge: 'chef' };
// Une tâche ne porte plus un nom de bot (T-000760) : « la tâche d'Alpha » = une tâche de son rôle unique.
const tacheAlpha = (titre) => { require('./genie.js').ecrireBot('alpha', { role: 'specialiste:essai' }); return T.ajouter({ projet: 'utl', titre, demandeur: 'steve', role: 'specialiste:essai', source: 'chat' }); };

cas('chaque transition hors table est refusée, chaque transition de la table est permise à au moins un acteur (toutes les entités)', () => {
  let interdites = 0, permises = 0;
  for (const X of Object.values(ET.ENTITES)) {
    for (const de of X.codes) for (const vers of X.codes) {
      const dansTable = X.transitions.some(r => r.de.includes(de) && r.vers === vers);
      const ok = ACTEURS.filter(q => ET.permis(X, de, vers, q, CTX));
      if (dansTable) { assert.ok(ok.length, X.cle + ' ' + de + ' -> ' + vers + ' : personne ne peut'); permises++; }
      else { assert.deepStrictEqual(ok, [], X.cle + ' ' + de + ' -> ' + vers + ' permis à ' + ok.join(',')); for (const q of ACTEURS) code(() => ET.transition(X, de, vers, q, CTX), 4, /transition interdite/); interdites++; }
    }
  }
  assert.ok(interdites > 50 && permises > 20, interdites + ' / ' + permises);
});

cas('acteurs : un bot n\'avance que SES tâches, Steve et le chargé valident, Steve seul jette/rouvre, Genie fusionne, le chargé assigne', () => {
  const TA = ET.TACHE;
  assert.ok(ET.transition(TA, 'envoyee', 'en-cours', 'alpha', { responsable: 'alpha', action: 'prendre' }));
  code(() => ET.transition(TA, 'envoyee', 'en-cours', 'bravo', { responsable: 'alpha' }), 4, /ne peut pas/);
  code(() => ET.transition(TA, 'finie', 'validee', 'alpha', { responsable: 'alpha' }), 4, /permis : le propriétaire/);
  assert.ok(ET.transition(TA, 'finie', 'validee', 'atelier'));
  assert.ok(ET.transition(TA, 'envoyee', 'fusionnee', 'genie', { action: 'fusionner' }));
  code(() => ET.transition(TA, 'en-cours', 'envoyee', 'genie', { action: 'assigner' }), 4);
  assert.ok(ET.transition(TA, 'en-cours', 'envoyee', 'chef', { action: 'assigner', charge: 'chef' }));
  code(() => ET.transition(TA, 'en-cours', 'envoyee', 'chef', { action: 'assigner', charge: 'autre' }), 4); // le chargé d'un autre projet
  code(() => ET.transition(TA, 'en-cours', 'envoyee', 'echo', { action: 'assigner' }), 4); // plus de coordonnateur
  code(() => ET.transition(TA, 'finie', 'validee', 'steve', { action: 'jeter' }), 4, /par « jeter »/); // action donnée : la règle doit être celle-là
  code(() => ET.transition(ET.REGLE, 'active', 'remplacee', 'alpha'), 4);
  code(() => ET.transition(ET.OUTBOX, 'a-examiner', 'resolue', 'classeur'), 4); // examiner : Steve seulement
});

cas('état inconnu refusé (code 2) avec la liste des états', () => {
  code(() => ET.transition(ET.TACHE, 'perdue', 'finie', 'steve'), 2, /envoyee/);
  code(() => ET.verifierCode('question', 'fermee'), 2, /ouverte, repondue/);
  code(() => ET.entite('licorne'), 2, /tache/);
});

cas('alias en français : en attente, fini, annulé, urgent… (accents et majuscules indifférents) ; inconnu et ambigu refusés avec la liste', () => {
  const r = (e, t) => ET.resoudre(e, t).etat;
  assert.strictEqual(r('tache', 'en attente'), 'envoyee');
  assert.strictEqual(r('tâches', 'EN ATTENTE'), 'envoyee');
  assert.strictEqual(r('tache', 'fini'), 'finie');
  assert.strictEqual(r('tache', 'Terminé'), 'finie');
  assert.strictEqual(r('tache', 'annulé'), 'jetee');
  assert.strictEqual(r('tache', 'En-Cours'), 'en-cours');
  assert.strictEqual(r('tache', 'bloqué'), 'bloquee');
  assert.strictEqual(r('tache', 'à valider'), 'finie');
  assert.strictEqual(r('question', 'en attente'), 'ouverte');
  assert.strictEqual(r('question', 'fini'), 'repondue');
  assert.strictEqual(r('validation', 'en attente'), 'a-valider');
  assert.strictEqual(r('validation', 'annulée'), 'fermee');
  assert.strictEqual(r('regle', 'en attente'), 'en-question');
  assert.strictEqual(r('outbox', 'à examiner'), 'a-examiner');
  assert.strictEqual(r('commande', 'terminé'), 'fini');
  assert.strictEqual(r('babillard', 'terminé'), 'fini'); // ancien nom de l'entité, encore compris
  assert.deepStrictEqual(ET.resoudre('tache', 'fini'), { entite: 'TACHE', etat: 'finie', nom: 'finie (à valider par Steve)', via: 'alias' });
  assert.strictEqual(ET.resoudre('tache', 'finie').via, 'code');
  assert.strictEqual(ET.PRIORITE.resoudre('urgent'), 1);
  assert.strictEqual(ET.PRIORITE.resoudre('⚡'), 1);
  assert.strictEqual(ET.PRIORITE.resoudre('plus tard'), 3);
  assert.ok(ET.resoudreTout('urgent').some(x => x.dimension === 'PRIORITE' && x.valeur === 1));
  code(() => ET.resoudre('tache', 'zorglub'), 2, /état inconnu « zorglub ».*envoyee = envoyée.*fusionnee/);
  code(() => ET.resoudre('tache', 'fait'), 2, /ambigu.*finie.*validee/);
  code(() => ET.resoudre('outbox', 'en attente'), 2, /ambigu/);
  code(() => ET.resoudreTout('zorglub'), 2, /aucun état[\s\S]*tache :[\s\S]*regle :/);
  code(() => ET.PRIORITE.resoudre('mollo'), 2, /haute/);
  // aucun mot ne désigne deux états d'une même entité (vérifié au chargement) ; chaque nom affiché résout son état
  for (const X of Object.values(ET.ENTITES)) for (const e of X.etats) { assert.strictEqual(r(X, e.nom), e.code); for (const a of e.alias) assert.strictEqual(r(X, a), e.code, X.cle + ' ' + a); }
});

cas('comportement inchangé : table des actions de taches.js = celle d\'avant (instantané) ; groupes = anciennes listes', () => {
  const AVANT = {
    recue: { a: 'recue', depuis: ['envoyee'], steve: false, note: false },
    prendre: { a: 'en-cours', depuis: ['envoyee', 'recue', 'bloquee'], steve: false, note: false },
    bloquer: { a: 'bloquee', depuis: ['envoyee', 'recue', 'en-cours'], steve: false, note: true },
    finir: { a: 'finie', depuis: ['envoyee', 'recue', 'en-cours', 'bloquee'], steve: false, note: false },
    valider: { a: 'validee', depuis: ['finie'], steve: false, note: false }, // plan béton P3.3 : le chargé du projet valide aussi
    refuser: { a: 'envoyee', depuis: ['finie'], steve: false, note: true },
    jeter: { a: 'jetee', depuis: ['envoyee', 'recue', 'en-cours', 'bloquee', 'finie'], steve: true, note: false },
    rouvrir: { a: 'envoyee', depuis: ['finie', 'validee', 'jetee', 'fusionnee'], steve: true, note: true },
    liberer: { a: 'envoyee', depuis: ['recue', 'en-cours'], steve: false, note: false },
    debloquer: { a: 'envoyee', depuis: ['bloquee'], steve: false, note: false } }; // T-000647 : ajoutée après l'instantané
  assert.deepStrictEqual(JSON.parse(JSON.stringify(T.ACTIONS)), AVANT);
  assert.deepStrictEqual(T.ETATS.slice(), ['envoyee', 'recue', 'en-cours', 'bloquee', 'finie', 'validee', 'jetee', 'fusionnee']);
  assert.deepStrictEqual(T.OUVERTS.slice(), ['envoyee', 'recue', 'en-cours', 'bloquee']);
  assert.deepStrictEqual(require('./genie.js').OUVERTS.slice(), ['envoyee', 'recue', 'en-cours', 'bloquee', 'finie']);
  assert.deepStrictEqual(C.ETATS.slice().sort(), ['active', 'en-question', 'remplacee']);
  assert.deepStrictEqual(ET.FICHE.codes.slice(), ['a-valider', 'retenu', 'a-corriger', 'elimine']); // noyau.js STATUTS_FICHE
  assert.deepStrictEqual(Object.assign({}, ET.TACHE_COMMANDE.depuisTache), { recue: 'en-cours', 'en-cours': 'en-cours', bloquee: 'bloque', finie: 'fini' });
  assert.deepStrictEqual(Object.assign({}, ET.COLONNE_ACCUEIL.depuisTache), { envoyee: 'afaire', recue: 'encours', 'en-cours': 'encours', bloquee: 'bloquees', finie: 'avalider', validee: 'avalider' });
  assert.deepStrictEqual(ET.TACHE.codes.map(require('./wishlist-md.js').marqueDe).join(''), '  ~~xx  ');
  assert.deepStrictEqual(ET.TACHE.codes.map(ET.STATUT_TRI.depuis), ['afaire', 'encours', 'encours', 'encours', 'fait', 'fait', 'encours', 'encours']);
});

// ---------- Bases temporaires neuves ----------
cas('verifierSchema / verifierBase : bases temporaires NEUVES conformes (CHECK générés, déclencheurs posés)', () => {
  tacheAlpha('Essai états');
  const db = T.ouvrir(), v = ET.verifierBase(db, 'taches');
  assert.ok(v.ok, JSON.stringify(v));
  for (const s of ET.SCHEMA.filter(x => x.base === 'taches')) assert.ok(ET.verifierSchema(db, s.table, s.colonne).ok, s.table + '.' + s.colonne);
  assert.strictEqual(db.prepare('PRAGMA user_version').get().user_version, T.VERSION); // aucune version montée
  C.regles({ qui: 'alpha' }); const dc = C.ouvrir(), vc = ET.verifierBase(dc, 'classeur');
  assert.ok(vc.ok, JSON.stringify(vc));
  assert.strictEqual(dc.prepare('PRAGMA user_version').get().user_version, C.VERSION);
  const faux = ET.verifierSchema({ prepare: () => ({ get: () => ({ sql: "CREATE TABLE taches (etat TEXT CHECK (etat IN ('envoyee','finie')))" }) }) }, 'taches', 'etat');
  assert.ok(!faux.ok && /différent/.test(faux.message));
  code(() => ET.verifierSchema(db, 'taches', 'titre'), 2);
});

cas('déclencheurs : un UPDATE direct hors table est refusé par SQLite, une transition permise passe, un état inconnu tombe sur le CHECK', () => {
  const db = T.ouvrir(), t = tacheAlpha('Garde SQL');
  T.changer(t.id, 'finir', 'alpha'); T.changer(t.id, 'valider', 'steve');
  assert.throws(() => db.prepare("UPDATE taches SET etat = 'en-cours' WHERE id = ?").run(t.id), /transition d'état interdite pour une tâche/);
  assert.throws(() => db.prepare("UPDATE taches SET etat = 'perdue' WHERE id = ?").run(t.id), /CHECK/);
  db.prepare("UPDATE taches SET etat = 'envoyee' WHERE id = ?").run(t.id); // rouvrir : permis
  assert.throws(() => db.prepare("INSERT INTO questions (id, type, texte, choix, souhait, quand) VALUES ('Q-X', 'licorne', 't', '[]', '{}', 'x')").run(), /type de question inconnu/);
  assert.throws(() => db.prepare("INSERT INTO validations (id, bot, souhait, outil, cible, texte, quand, etat, geste) VALUES ('V-X','b','s','o','c','t','q','fermee',NULL)").run(), /fermée ⇔ geste/);
  assert.throws(() => db.prepare("INSERT INTO validations (id, bot, souhait, outil, cible, texte, quand, etat, geste) VALUES ('V-Y','b','s','o','c','t','q','fermee','bof')").run(), /fermée ⇔ geste/);
  const g = C.ajouter({ texte: 'Toujours committer par étape', qui: 'alpha', auteur: 'steve', portee: 'tous' }), dc = C.ouvrir();
  assert.strictEqual(C.voir(g.id).etat, 'active');
  assert.throws(() => dc.prepare("UPDATE regles SET etat = 'en-question' WHERE id = ?").run(g.id), /règle : transition d'état interdite/); // active -> en-question : jamais
});

// ---------- Copie migrée d'une base à l'ancien schéma ----------
cas('ancienne base (schéma v1 de taches.db, classeur.db sans déclencheurs générés) : migrée à l\'ouverture, données gardées, verifierSchema ok', () => {
  T.fermer(); C.fermer();
  const f = tmp('ancienne-taches.db'), d = new DatabaseSync(f);
  d.exec('BEGIN'); T._schemaV1(d); d.exec('COMMIT');
  const ins = d.prepare("INSERT INTO taches (id, projet, titre, demandeur, destinataire, etat, priorite, source, cree, maj, fin) VALUES (?,?,?,?,?,?,?,?,?,?,?)");
  const etats = ['envoyee', 'en-cours', 'finie', 'validee', 'jetee', 'bloquee', 'recue'];
  etats.forEach((e, i) => ins.run('T-00000' + i, 'utl', 'ancienne ' + i, 'steve', 'alpha', e, 1 + (i % 3), 'import', '2026-11-01', '2026-11-01', null));
  d.prepare("INSERT INTO historique (tache, quand, qui, action, de_etat, a_etat) VALUES ('T-000000','2026-11-01','import','importer',NULL,'envoyee')").run();
  assert.strictEqual(ET.verifierSchema(d, 'taches', 'etat').ok, false); // v1 : sans fusionnee
  d.close();
  process.env.GROK_TACHES_DB = f;
  const db = T.ouvrir();
  assert.strictEqual(db.prepare('PRAGMA user_version').get().user_version, T.VERSION);
  assert.strictEqual(db.prepare('SELECT COUNT(*) AS n FROM taches').get().n, etats.length);
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM historique WHERE action <> 'adresse'").get().n, 1);
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM historique WHERE action = 'adresse'").get().n, etats.length, 'T-000760 : une ligne « adresse » par tâche à destinataire');
  assert.deepStrictEqual(db.prepare('SELECT etat FROM taches ORDER BY n').all().map(x => x.etat), etats);
  assert.strictEqual(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  assert.ok(ET.verifierBase(db, 'taches').ok, JSON.stringify(ET.verifierBase(db, 'taches')));
  T.fermer(); T.ouvrir(); assert.ok(ET.verifierBase(T.ouvrir(), 'taches').ok); // rouverte : idempotent
  // classeur : déclencheurs générés retirés (comme une base d'avant), rouverte -> reposés, règles intactes
  const dc0 = C.ouvrir(), nr = dc0.prepare('SELECT COUNT(*) AS n FROM regles').get().n;
  dc0.exec('DROP TRIGGER regles_transition; DROP TRIGGER outbox_transition');
  assert.strictEqual(ET.verifierBase(dc0, 'classeur').ok, false);
  C.fermer(); const dc = C.ouvrir();
  assert.ok(ET.verifierBase(dc, 'classeur').ok);
  assert.strictEqual(dc.prepare('SELECT COUNT(*) AS n FROM regles').get().n, nr);
  // un CHECK écrit dans un autre ordre (ancien schéma du Classeur) reste conforme
  const ordre = ET.verifierSchema({ prepare: () => ({ get: () => ({ sql: "CREATE TABLE regles (etat TEXT NOT NULL CHECK (etat IN ('active','remplacee','en-question')))" }) }) }, 'regles', 'etat');
  assert.ok(ordre.ok, ordre.message);
});

cas('taches.js et classeur.js : flux réels passent par les gardes (cycle, assigner, fusionner, tri + annuler, questions, validations)', () => {
  T.fermer(); process.env.GROK_TACHES_DB = tmp('flux-taches.db');
  const a = tacheAlpha('Flux A');
  const b = tacheAlpha('Flux B');
  T.changer(a.id, 'prendre', 'alpha'); require('./genie.js').ecrireBot('chef', { role: 'charge:utl' }); T.assigner(a.id, { palier: 'ouvrier' }, 'chef');
  assert.strictEqual(T.voir(a.id).tache.etat, 'envoyee');
  code(() => T.changer(a.id, 'prendre', 'alpha'), 4); // plus à lui
  T.fusionner(b.id, a.id, 'genie'); assert.strictEqual(T.voir(b.id).tache.etat, 'fusionnee');
  const c = tacheAlpha('Flux C');
  T.trier({ id: c.id, action: 'jeter', qui: 'steve', appareil: 'test' }); assert.strictEqual(T.voir(c.id).tache.etat, 'jetee');
  T.trier({ action: 'annuler', qui: 'steve', appareil: 'test' }); assert.strictEqual(T.voir(c.id).tache.etat, 'envoyee');
  const q = T.questionBot({ de: 'alpha', question: 'On garde le bleu ?', tache: c.id });
  code(() => T.repondre(q.id, 'oui', 'alpha'), 4);
  T.repondre(q.id, 'oui', 'steve'); assert.strictEqual(T.questions().find(x => x.id === q.id).etat, 'repondue');
  assert.strictEqual(T.reponses('alpha').length, 1); assert.strictEqual(T.reponses('alpha').length, 0); // lue
  const v = T.demanderValidation({ bot: 'alpha', souhait: c.id, outil: 'catalogue', cible: 'Jeux/x.glb', texte: 'Essai' });
  code(() => T.fermerValidation(v.id, { geste: 'bof', quand: 'x' }), 2, /geste inconnu/);
  assert.strictEqual(T.fermerValidation(v.id, { geste: 'valider', quand: '2026-11-21' }).etat, 'fermee');
  assert.strictEqual(require('./validation.js').vue(T.validations({ id: v.id })[0]).ouverte, false);
  assert.ok(ET.verifierBase(T.ouvrir(), 'taches').ok);
});

cas('CLI : taches.js et classeur.js etats|etat (et etats.js) ; aide à jour', () => {
  const run = (f, ...a) => { const r = spawnSync(process.execPath, [path.join(__dirname, f)].concat(a), { encoding: 'utf8', env: process.env }); return { code: r.status, out: r.stdout, err: r.stderr }; };
  let r = run('taches.js', 'etat', 'en attente', '--entite', 'taches'); assert.strictEqual(r.code, 0, r.err); assert.match(r.out, /tache : envoyee/);
  r = run('taches.js', 'etat', 'en attente'); assert.strictEqual(r.code, 0); assert.match(r.out, /question : ouverte/); assert.match(r.out, /outbox : AMBIGU/);
  r = run('taches.js', 'etat', 'zorglub'); assert.strictEqual(r.code, 2); assert.match(r.err, /aucun état/);
  r = run('taches.js', 'etats', 'tache'); assert.strictEqual(r.code, 0); assert.match(r.out, /fusionner .*-> fusionnee/);
  r = run('taches.js', 'etats', '--json'); assert.strictEqual(r.code, 0); assert.ok(JSON.parse(r.out).entites.TACHE);
  r = run('classeur.js', 'etat', 'en attente', '--entite', 'regle'); assert.strictEqual(r.code, 0); assert.match(r.out, /regle : en-question/);
  r = run('classeur.js', 'etats'); assert.strictEqual(r.code, 0); assert.match(r.out, /outbox/);
  r = run('etats.js', 'etat', 'urgent'); assert.strictEqual(r.code, 0); assert.match(r.out, /priorite : 1/);
  r = run('taches.js', 'liste', '--etat', 'en attente', '--projet', 'utl'); assert.strictEqual(r.code, 0, r.err);
  r = run('taches.js', 'liste', '--etat', 'fait'); assert.strictEqual(r.code, 2); assert.match(r.err, /ambigu/);
  assert.match(run('taches.js', '--aide').out, /etat "en attente"/);
  assert.match(run('classeur.js', '--aide').out, /etats \[regle/);
});

cas('balayage : aucun état défini hors de etats.js (règles A à E en tête du fichier)', () => {
  const RACINE = path.join(__dirname, '..');
  const FICHIERS = ['Core/taches.js', 'Core/genie.js', 'Core/classeur.js', 'Core/validation.js', 'Core/noyau.js', 'Core/wishlist-md.js',
    'Core/bot.js', 'Core/liste.js', 'Interface/serveur.js'];
  const groupes = Object.values(ET.ENTITES).map(X => [X.cle, new Set(X.codes)]).concat(['PRIORITE', 'GESTE_VALIDATION', 'GESTE_TRI', 'DECISION_EXAMEN', 'COLONNE_ACCUEIL', 'STATUT_TRI', 'TYPE_OUTBOX', 'LECTURE_REPONSE']
    .map(k => [k, new Set(ET.DIMENSIONS[k].valeurs.flatMap(v => [String(v.code), v.cle]))]));
  const tousEtats = new Set(Object.values(ET.ENTITES).flatMap(X => X.codes));
  // seuil : 2 codes d'une entité ; 3 d'une dimension (ses codes sont des verbes courants : ['garder', 'jeter'] = antonymes de Genie)
  const pire = l => { let m = null; for (const [g, s] of groupes) { const k = new Set(l.filter(x => s.has(x))).size; if (k >= (ET.ENTITES[g] ? 2 : 3) && (!m || k > m.k)) m = { g, k }; } return m; };
  const METAMOTS = new Set(['', 'tout']); // '' (pas d'état) et « tout » (filtre de liste) ne sont pas des états
  const items = s => (s.match(/'[^'\n]*'/g) || []).map(x => x.slice(1, -1));
  const fautes = [];
  for (const f of FICHIERS) {
    const L = fs.readFileSync(path.join(RACINE, f), 'utf8').split(/\r?\n/);
    L.forEach((l, i) => {
      const ou = f + ':' + (i + 1), m0 = s => fautes.push(ou + ' ' + s + ' : ' + l.trim().slice(0, 140));
      if (/CHECK\s*\(\s*\w+\s+IN\s*\(\s*'/i.test(l)) m0('A. CHECK IN écrit à la main');
      for (const a of l.match(/\[\s*'[^'\n]*'(?:\s*,\s*'[^'\n]*')+\s*\]/g) || []) { const p = pire(items(a)); if (p) m0('B. liste de ' + p.k + ' codes ' + p.g); }
      for (const a of l.match(/\bIN\s*\(\s*'[^'\n]*'(?:\s*,\s*'[^'\n]*')+\s*\)/gi) || []) { const p = pire(items(a)); if (p) m0('C. SQL IN de ' + p.k + ' codes ' + p.g); }
      for (const o of l.match(/\{[^{}\n]*\}/g) || []) {
        const cles = []; const re = /(?:^\{|,)\s*(?:'([^']+)'|"([^"]+)"|([A-Za-z_$0-9][\w$-]*))\s*:\s*('[^']*'|"[^"]*"|-?\d+(?:\.\d+)?)\s*(?=[,}])/g; let x;
        while ((x = re.exec(o))) cles.push(x[1] || x[2] || x[3]);
        const p = pire(cles); if (p) m0('D. table de traduction de ' + p.k + ' codes ' + p.g);
      }
      for (const x of l.matchAll(/\betat\s*(?:[!=]==?|<>|=)\s*'([^'\n]*)'/g)) if (!tousEtats.has(x[1]) && !METAMOTS.has(x[1])) m0('E. état inconnu « ' + x[1] + ' »');
      for (const x of l.matchAll(/'([^'\n]*)'\s*[!=]==?\s*\w*\.?etat\b/g)) if (!tousEtats.has(x[1]) && !METAMOTS.has(x[1])) m0('E. état inconnu « ' + x[1] + ' »');
    });
  }
  assert.deepStrictEqual(fautes, [], '\n' + fautes.join('\n'));
});

T.fermer(); C.fermer();
console.log('\n' + n + ' cas, tous verts (bases temporaires : ' + path.join(os.tmpdir(), ID) + '-*)');
