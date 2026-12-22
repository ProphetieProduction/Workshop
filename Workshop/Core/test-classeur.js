// Test du Classeur des règles (classeur.js) : node test-classeur.js
// Bases TEMPORAIRES (GROK_CLASSEUR_DB et GROK_TACHES_DB dans %TEMP%) : ni le vrai classeur.db ni le vrai taches.db ne sont ouverts,
// et le test le vérifie (empreintes avant / après). Les fichiers d'essai restent dans %TEMP%.
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const ENGINE = path.resolve(__dirname, '..', '..'), VRAI = require('./chemins.js').DONNEES_DEFAUT;
const hash = f => { try { return crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex'); } catch (e) { return 'absent'; } };
const VRAIS = ['classeur.db', 'classeur.db-wal', 'classeur-export.json', 'taches.db', 'taches-export.json'].map(n => path.join(VRAI, n));
const avant = VRAIS.map(hash);

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'test-classeur-'));
const ENV = { GROK_CLASSEUR_DB: path.join(DIR, 'classeur.db'), GROK_CLASSEUR_EXPORT: path.join(DIR, 'classeur-export.json'), GROK_TACHES_DB: path.join(DIR, 'taches.db'),
  GROK_TACHES_EXPORT: path.join(DIR, 'taches-export.json'), GROK_TACHES_SANS_MD: '1' };
Object.assign(process.env, ENV);
const C = require('./classeur.js'), T = require('./taches.js');
let ok = 0; const cas = n => { ok++; console.log('ok   ' + n); };
const code = (fn, c, re) => { try { fn(); } catch (e) { assert.strictEqual(e.code_sortie, c, e.message); if (re) assert.match(e.message, re); return e; } assert.fail('aurait dû échouer'); };
const src = (l, x) => ({ fichier: 'REGLES-GROK-ENGINE.md', ligne: l, extrait: x });
const aj = (texte, o) => C.ajouter(Object.assign({ texte, qui: 'assistant', auteur: 'steve', portee: 'tous' }, o || {}));
const ids = L => L.map(r => r.id);
const qClasseur = () => T.questions().filter(q => q.ancien && q.ancien.startsWith('classeur:'));

// ---------- Portées et filtres ----------
const r1 = aj('Ne jamais dire à Steve d\'aller dormir.', { sources: [src(19, 'Ne jamais dire à Steve d\'aller dormir')] });
const r2 = aj('Alpha commite son propre travail après chaque étape.', { portee: 'bot', bot: 'alpha', par: 'alpha' });
const r3 = aj('Alpha lance les tests Unreal au premier plan.', { portee: 'bot', bot: 'alpha', projet: 'utl' });
const r4 = aj('Cible : 60 FPS stables à 1080p.', { portee: 'projet', projet: 'utl', auteur: 'document', par: 'alpha' });
const r5 = aj('Garder « Inspired by SpaceX » dans les crédits.', { portee: 'projet', projet: 'mars-lfg' });
const r6 = aj('Vision écrit du contenu narratif, pas des mécaniques.', { portee: 'bot', bot: 'vision' });
const r7 = aj('Cible : 60 FPS stables à 1080p.', { portee: 'projet', projet: 'mars-lfg' }); // même texte, autre projet : pas un doublon, pas de question
for (const r of [r1, r2, r3, r4, r5, r6, r7]) assert.strictEqual(r.resultat, 'ajoutee', JSON.stringify(r));
assert.deepStrictEqual(ids(C.regles({ qui: 'alpha' }).regles), [r1.id, r2.id]);
assert.deepStrictEqual(C.regles({ qui: 'alpha' }).autresProjets, ['mars-lfg', 'utl']);
assert.deepStrictEqual(ids(C.regles({ qui: 'alpha', projet: 'utl' }).regles), [r1.id, r2.id, r3.id, r4.id]);
assert.deepStrictEqual(ids(C.regles({ qui: 'vision', projet: 'utl' }).regles), [r1.id, r4.id, r6.id]);
assert.deepStrictEqual(ids(C.regles({ qui: 'vision', projet: 'mars-lfg' }).regles), [r1.id, r5.id, r6.id, r7.id]);
assert.strictEqual(C.regles({}).regles.length, 7);
assert.strictEqual(qClasseur().length, 0, 'aucune question entre projets ou bots distincts');
cas('portées : générales + bot ; --projet ajoute le projet (jamais deviné) ; projets et bots distincts sans fausse contradiction');

// ---------- Recherche ----------
const r8 = aj('le Workshop agit au nom de Steve.', { details: 'taux 100% garanti' });
assert.deepStrictEqual(ids(C.chercher('le workshop')), [r8.id]);
assert.deepStrictEqual(ids(C.chercher('« Inspired by')), [r5.id]);
assert.deepStrictEqual(ids(C.chercher('100%')), [r8.id]);
assert.deepStrictEqual(ids(C.chercher('1_0')), []);
assert.deepStrictEqual(ids(C.chercher("dormir' OR 1=1 --")), []);
code(() => C.chercher('%'), 2);
cas('chercher : apostrophes typographiques, guillemets, % et _ littéraux (paramètres SQL, pas de joker injecté)');

// ---------- Doublons : chiffres, négations ----------
let d = aj('ne jamais dire a STEVE d’aller dormir', { qui: 'alpha', par: 'alpha', source: 'Docs/chat.md:4', extrait: 'jamais dormir' });
assert.deepStrictEqual([d.resultat, d.id, d.sources_ajoutees], ['doublon', r1.id, 1]);
assert.strictEqual(C.voir(r1.id).sources.length, 2);
assert.strictEqual(aj('Ne jamais dire à Steve d\'aller dormir.', { portee: 'bot', bot: 'alpha' }).resultat, 'question', 'même texte, portée qui recoupe : question, pas fusion');
const nTous = C.regles({}).regles.length;
const neg = aj('Toujours dire à Steve d\'aller dormir.');
assert.strictEqual(neg.resultat, 'question'); assert.strictEqual(neg.cible, r1.id); assert.strictEqual(neg.type, 'contradiction');
const fps = aj('Cible : 30 FPS stables à 1080p.', { portee: 'projet', projet: 'utl' });
assert.deepStrictEqual([fps.resultat, fps.cible], ['question', r4.id]); assert.match(fps.raisons.join(), /fps/);
assert.strictEqual(C.regles({}).regles.length, nTous, 'les propositions en question ne sont pas actives');
assert.strictEqual(C.voir(r1.id).etat, 'active'); assert.strictEqual(C.voir(r4.id).etat, 'active');
cas('doublon exact (casse, accents, ponctuation) = sources fusionnées ; négation et chiffre différents = proposition en question, ancienne gardée');

// ---------- Question dans taches.db (TEMP) ----------
let Q = qClasseur(); assert.strictEqual(Q.length, 3);
const qNeg = Q.find(q => q.ancien === C.voir(neg.id).question_ancien);
assert.ok(qNeg && qNeg.etat === 'ouverte' && qNeg.de === 'Classeur' && qNeg.type === 'bot');
assert.deepStrictEqual(qNeg.choix.map(c => c.libelle), ['Garder ' + r1.id + ' et laisser la proposition en question', 'Remplacer ' + r1.id + ' par ' + neg.id, 'Garder les deux règles actives', 'Ce n\'est pas une règle : retirer la proposition']);
assert.ok(qNeg.contexte.includes('Toujours dire à Steve') && qNeg.contexte.includes('Ne jamais dire à Steve') && qNeg.contexte.includes('REGLES-GROK-ENGINE.md:19') && /steve > wiki > wishlist > chat/.test(qNeg.contexte));
assert.strictEqual(C.voir(neg.id).question, qNeg.id);
cas('contradiction -> question « Classeur » au panneau (taches.db TEMP) : 4 choix exacts, deux textes + sources + ids + ordre d\'autorité');

// ---------- Boîte d'envoi : taches.db indisponible, reprise idempotente ----------
process.env.GROK_TACHES_DB = DIR; // un dossier : la base des tâches ne s'ouvre pas
const base = aj('Afficher la carte du quartier dans le menu.', { portee: 'projet', projet: 'utl' });
const pend = aj('Cacher la carte du quartier dans le menu.', { portee: 'projet', projet: 'utl' });
assert.strictEqual(pend.resultat, 'question'); assert.ok(pend.publication.erreur, 'erreur de publication signalée');
const vp = C.voir(pend.id); assert.strictEqual(vp.etat, 'en-question'); assert.strictEqual(vp.question, null); assert.ok(vp.question_ancien);
process.env.GROK_TACHES_DB = ENV.GROK_TACHES_DB;
const pre = JSON.parse(C.ouvrir().prepare('SELECT * FROM outbox WHERE ancien = ?').get(vp.question_ancien).options);
T.questionBot({ de: 'Classeur', question: 'posée avant la panne', options: pre, ancien: vp.question_ancien }); // plantage simulé : posée, pas notée
let s = C.synchroniser(); assert.deepStrictEqual([s.publication.publiees, s.publication.retrouvees, s.publication.en_attente], [0, 1, 0]);
s = C.synchroniser(); assert.deepStrictEqual([s.publication.publiees, s.publication.retrouvees], [0, 0]);
assert.strictEqual(qClasseur().filter(q => q.ancien === vp.question_ancien).length, 1);
assert.ok(C.voir(pend.id).question);
cas('taches.db indisponible : proposition gardée, question en boîte d\'envoi ; reprise après plantage = question retrouvée, jamais deux');

// ---------- Réponses de Steve ----------
const photo = aj('Le mode photo est gratuit.', { portee: 'projet', projet: 'utl' }), photo2 = aj('Le mode photo est payant.', { portee: 'projet', projet: 'utl' });
assert.strictEqual(photo2.resultat, 'question');
const qDe = id => qClasseur().find(q => q.ancien === C.voir(id).question_ancien).id;
T.repondre(qDe(neg.id), 'choix:1', 'steve');
T.repondre(qDe(fps.id), 'choix:2', 'steve');
T.repondre(qDe(pend.id), 'choix:3', 'atelier');
T.repondre(qDe(photo2.id), 'Hmm, gratuit au début puis on verra', 'steve');
s = C.synchroniser(); assert.deepStrictEqual([s.appliquees, s.a_examiner], [3, 1]);
assert.strictEqual(C.voir(neg.id).etat, 'en-question'); assert.strictEqual(C.voir(r1.id).etat, 'active');
const v4 = C.voir(r4.id), vf = C.voir(fps.id);
assert.deepStrictEqual([v4.etat, v4.remplacee_par, vf.etat, vf.remplace], ['remplacee', fps.id, 'active', r4.id]);
assert.strictEqual(v4.texte, 'Cible : 60 FPS stables à 1080p.'); assert.ok(v4.historique.some(h => h.action === 'remplacee'));
assert.deepStrictEqual([C.voir(pend.id).etat, C.voir(base.id).etat], ['active', 'active']);
assert.strictEqual(C.voir(photo2.id).etat, 'en-question'); assert.ok(C.voir(photo2.id).questions[0].etat === 'a-examiner');
s = C.synchroniser(); assert.deepStrictEqual([s.appliquees, s.a_examiner], [0, 0]);
assert.deepStrictEqual(ids(C.regles({ qui: 'alpha', projet: 'utl' }).regles).filter(i => [r4.id, fps.id].includes(i)), [fps.id]);
cas('réponses : garder / remplacer (ancienne gardée, liée) / garder les deux ; texte libre = à examiner ; deuxième synchronisation sans effet');

// ---------- T-000615 : « pas une règle, on la retire » (4e choix) : la proposition refusée passe à « remplacée », la règle en place ne bouge pas ----------
{
  const base4 = aj('Toujours afficher le compteur d\'images dans le menu.', { portee: 'projet', projet: 'utl' });
  const prop4 = aj('Ne jamais afficher le compteur d\'images dans le menu.', { portee: 'projet', projet: 'utl' });
  assert.strictEqual(prop4.resultat, 'question'); assert.strictEqual(prop4.cible, base4.id);
  const q4 = qDe(prop4.id); assert.strictEqual(qClasseur().find(q => q.id === q4).choix.length, 4);
  T.repondre(q4, 'choix:4', 'steve');
  s = C.synchroniser(); assert.deepStrictEqual([s.appliquees, s.a_examiner], [1, 0]);
  const vp4 = C.voir(prop4.id), vb4 = C.voir(base4.id);
  assert.deepStrictEqual([vp4.etat, vp4.remplacee_par, vb4.etat], ['remplacee', base4.id, 'active'], 'proposition retirée, règle en place intacte');
  assert.ok(vp4.historique.some(h => h.action === 'remplacee'));
  assert.ok(!ids(C.regles({ qui: 'alpha', projet: 'utl' }).regles).includes(prop4.id), 'la proposition retirée n\'est plus servie');
  s = C.synchroniser(); assert.deepStrictEqual([s.appliquees, s.a_examiner], [0, 0], 'idempotent');
  cas('quatrième choix « pas une règle, on la retire » : la proposition passe à remplacée (liée à la règle en place), la règle en place ne change pas, deuxième synchronisation sans effet');
}

// ---------- Réponse libre : examiner (Steve ou le Workshop seulement) ----------
const qPhoto = qDe(photo2.id);
code(() => C.examinerReponse(qPhoto, 'garder-les-deux', { qui: 'alpha' }), 4, /Steve/);
code(() => C.examinerReponse(qPhoto, 'peut-etre', { qui: 'steve' }), 2, /décision/);
code(() => C.examinerReponse(qDe(fps.id), 'garder', { qui: 'steve' }), 4, /pas à examiner/);
code(() => C.examinerReponse('Q-999999', 'garder', { qui: 'steve' }), 4, /aucune question/);
let ex1 = C.examinerReponse(qPhoto, 'garder-les-deux', { qui: 'steve', note: 'gratuit au lancement', details: 'Gratuit au début ; payant à revoir plus tard.' });
assert.deepStrictEqual([ex1.resultat, ex1.etat_regle, ex1.etat_cible], ['examinee', 'active', 'active']);
const vph = C.voir(photo2.id), hph = vph.historique[vph.historique.length - 1];
assert.strictEqual(vph.details, 'Gratuit au début ; payant à revoir plus tard.');
assert.ok(hph.note.includes(qPhoto) && hph.note.includes('Hmm, gratuit au début puis on verra') && hph.note.includes('gratuit au lancement') && hph.note.includes('précision ajoutée'), hph.note);
assert.ok(C.voir(photo.id).historique.some(h => h.action === 'examiner' && h.note.includes(qPhoto) && h.note.includes('Hmm, gratuit au début')));
assert.deepStrictEqual([vph.questions[0].etat, vph.questions[0].resultat, vph.questions[0].reponse], ['resolue', 'examen : garder-les-deux', 'Hmm, gratuit au début puis on verra']);
ex1 = C.examinerReponse(qPhoto, 'garder-les-deux', { qui: 'atelier', details: 'encore' }); assert.strictEqual(ex1.resultat, 'deja');
assert.deepStrictEqual([C.voir(photo2.id).historique.length, C.voir(photo2.id).details], [vph.historique.length, vph.details], 'relance : rien ne change');
code(() => C.examinerReponse(qPhoto, 'garder', { qui: 'steve' }), 4, /pas à examiner/);
const libre = (a, b) => { const x = aj(a, { portee: 'projet', projet: 'lib' }), y = aj(b, { portee: 'projet', projet: 'lib' }); assert.strictEqual(y.resultat, 'question', b); T.repondre(qDe(y.id), 'Réponse libre : ' + b, 'steve'); return [x, y]; };
const [g1, g2] = libre('Le mode photo du garage est gratuit.', 'Le mode photo du garage est payant.'), [m1, m2] = libre('Le mode nuit du garage est gratuit.', 'Le mode nuit du garage est payant.');
s = C.synchroniser(); assert.strictEqual(s.a_examiner, 2);
const db0 = C.ouvrir();
assert.throws(() => db0.prepare("UPDATE outbox SET reponse = 'x', etat = 'resolue', resultat = 'r', resolue = 'q' WHERE question = ?").run(qDe(g2.id)), /fermée/);
assert.throws(() => db0.prepare("UPDATE outbox SET etat = 'publiee' WHERE question = ?").run(qDe(g2.id)), /fermée/);
assert.throws(() => db0.prepare("UPDATE outbox SET resultat = 'x' WHERE question = ?").run(qPhoto), /fermée/);
assert.throws(() => db0.prepare("UPDATE regles SET details = 'réécrit' WHERE id = ?").run(photo2.id), /ne changent pas/);
let e2 = C.examinerReponse(qDe(g2.id), 'garder', { qui: 'atelier' });
assert.deepStrictEqual([e2.etat_regle, e2.etat_cible], ['en-question', 'active']);
assert.ok(C.voir(g1.id).historique.some(h => h.note && h.note.includes('Réponse libre : Le mode photo du garage est payant.')));
code(() => C.examinerReponse(qDe(m2.id), 'garder', { qui: 'steve', details: 'x'.repeat(20001) }), 2, /trop long/);
e2 = C.examinerReponse(qDe(m2.id), 'remplacer', { qui: 'steve', note: 'Steve préfère payant' });
const vm1 = C.voir(e2.cible), vm2 = C.voir(m2.id); assert.ok([m1.id, g1.id].includes(e2.cible), e2.cible);
assert.deepStrictEqual([vm1.etat, vm1.remplacee_par, vm2.etat, vm2.remplace], ['remplacee', m2.id, 'active', e2.cible]);
assert.ok(vm1.historique.some(h => h.action === 'remplacee' && h.note.includes(qDe(m2.id)) && h.note.includes('Steve préfère payant')));
C.fermer(); const trig = () => C.ouvrir().prepare("SELECT name, sql FROM sqlite_master WHERE type = 'trigger' ORDER BY name").all().map(t => t.name + t.sql).join('\n');
const t1 = trig(); C.fermer(); assert.strictEqual(trig(), t1, 'migration des déclencheurs idempotente'); assert.match(t1, /OLD\.etat = 'a-examiner' AND NOT/);
cas('examiner : réponse libre -> garder-les-deux / garder / remplacer ; historique cite Q + réponse + note ; --details ajouté à la suite ; relance = deja ; refus alpha / pas à examiner ; déclencheurs migrés');

// ---------- Remplacement : ACL et historique ----------
code(() => C.remplacer(r2.id, 'Alpha commite à la fin.', { qui: 'alpha' }), 4, /Steve/);
code(() => C.remplacer(r2.id, 'Alpha commite à la fin.', { qui: 'assistant' }), 4);
code(() => C.remplacer(r2.id, 'Alpha commite son propre travail après chaque étape !', { qui: 'steve' }), 4, /même texte/);
const rp = C.remplacer(r2.id, 'Chaque bot commite son propre travail.', { qui: 'steve', raison: 'Steve, 21 nov. 16 h 15' });
const v2 = C.voir(r2.id), vn = C.voir(rp.id);
assert.deepStrictEqual([v2.etat, v2.remplacee_par, vn.remplace, vn.portee, vn.bot, vn.auteur, vn.par], ['remplacee', rp.id, r2.id, 'bot', 'alpha', 'steve', 'steve']);
code(() => C.remplacer(r2.id, 'Encore autre chose.', { qui: 'steve' }), 4, /remplacee/);
const db = C.ouvrir();
assert.throws(() => db.prepare('UPDATE regles SET texte = ? WHERE id = ?').run('x', r1.id), /ne changent pas/);
assert.throws(() => db.prepare('DELETE FROM regles WHERE id = ?').run(r1.id), /efface/);
assert.throws(() => db.prepare("UPDATE regles SET etat = 'active' WHERE id = ?").run(r2.id), /remplacée/);
assert.throws(() => db.prepare('DELETE FROM historique').run(), /ajout seulement/);
assert.throws(() => db.prepare('DELETE FROM sources').run(), /efface/);
cas('remplacer : steve et atelier seulement ; ancienne version gardée (texte figé, liens, historique) ; déclencheurs anti-effacement');

// ---------- Entrées invalides ----------
code(() => aj(''), 2, /vide/);
code(() => aj('   '), 2);
code(() => aj('Une ligne\net une autre'), 2, /une seule phrase/);
code(() => aj('x'.repeat(1001)), 2, /trop long/);
code(() => aj('Règle.', { portee: 'tout' }), 2, /portee/);
code(() => aj('Règle.', { portee: 'bot' }), 2, /--bot/);
code(() => aj('Règle.', { portee: 'tous', projet: 'utl' }), 2);
code(() => aj('Règle.', { portee: 'projet', projet: 'utl', bot: 'alpha' }), 2);
code(() => aj('Règle.', { auteur: '' }), 2, /jamais attribué à Steve/);
code(() => aj('Règle.', { date: '2026-13-01' }), 2, /date/);
code(() => aj('Règle.', { bot: 'Alpha Bot', portee: 'bot' }), 2);
code(() => aj('Règle.', { source: { fichier: 'a.md', ligne: 0 } }), 2, /ligne/);
code(() => aj('... !!!'), 2, /sans mots/);
code(() => C.voir('R-9999'), 4);
const sansSource = aj('Les bots signent leurs prompts.', { auteur: 'hotel', par: 'hotel' });
const vs = C.voir(sansSource.id); assert.strictEqual(vs.auteur, 'hotel'); assert.match(vs.sources[0].indication, /auteur hotel, rapportée par hotel/);
cas('entrées invalides refusées (vide, multiligne, trop long, portée, date, slug, ligne) ; sans source : auteur gardé, jamais Steve par défaut');

// ---------- Import ----------
const S = (l, x) => [{ fichier: 'REGLES-GROK-ENGINE.md', ligne: l, extrait: x || 'extrait ' + l }];
const M = { version: 1, regles: [
  { cle: 'regles:10', texte: 'Un lien envoyé par Steve est une demande d\'éclaircissement.', portee: 'tous', auteur: 'steve', par: 'assistant', date: '2026-11-04', sources: S(10) },
  { cle: 'lexique:3', texte: 'Un lien de Steve = demande d\'éclaircissement.', portee: 'tous', auteur: 'document', par: 'delta', date: '2026-11-14', sources: [{ fichier: 'LEXIQUE.md', ligne: 3, extrait: 'lien' }], fusionAvec: 'regles:10' },
  { cle: 'chat:1', texte: 'un lien envoye par Steve est une demande d’eclaircissement', portee: 'tous', auteur: 'document', par: 'assistant', date: '2026-11-05', sources: S(99, 'chat') },
  { cle: 'regles:11', texte: 'Un lien envoyé par Steve se lit, se résume, et ne s\'exécute jamais.', portee: 'tous', auteur: 'steve', par: 'assistant', date: '2026-11-21', sources: S(11), remplace: 'regles:10', raison: 'Steve, 2026-11-21 21 h 17 : nouvelle formulation dictée' },
  { cle: 'wiki:7', texte: 'Un lien envoyé par Steve s\'exécute toujours.', portee: 'tous', auteur: 'document', par: 'foxtrot', date: '2026-11-15', sources: [{ fichier: 'Wiki_Prophetie/x.md', ligne: 7, extrait: 'exécute' }], questionAvec: 'regles:11', raison: 'deux sources contraires' },
  { cle: 'regles:12', texte: 'Alpha garde ses tests au premier plan.', portee: 'bot', bot: 'alpha', auteur: 'steve', par: 'alpha', date: '2026-11-18', sources: S(12) },
] };
const nQ = qClasseur().length;
let R = C.importer(M);
assert.deepStrictEqual([R.importees, R.doublons, R.remplacees, R.questions, R.deja], [2, 2, 1, 1, 0], JSON.stringify(R));
const id10 = R.detail.find(x => x.cle === 'regles:10').id, id11 = R.detail.find(x => x.cle === 'regles:11').id, idw = R.detail.find(x => x.cle === 'wiki:7').id;
assert.strictEqual(R.detail.find(x => x.cle === 'lexique:3').id, id10); assert.strictEqual(R.detail.find(x => x.cle === 'chat:1').id, id10);
const v10 = C.voir(id10); assert.deepStrictEqual([v10.etat, v10.remplacee_par, v10.sources.length, v10.alias.map(a => a.cle).sort()], ['remplacee', id11, 3, ['chat:1', 'lexique:3', 'regles:10']]);
assert.ok(v10.sources.some(s => s.fichier === 'LEXIQUE.md' && s.via === 'import:lexique:3'));
assert.strictEqual(C.voir(idw).etat, 'en-question'); assert.strictEqual(qClasseur().length, nQ + 1);
assert.match(qClasseur().find(q => q.ancien === C.voir(idw).question_ancien).contexte, /Wiki_Prophetie\/x\.md:7/);
R = C.importer(M);
assert.deepStrictEqual([R.importees, R.doublons, R.remplacees, R.questions, R.deja], [0, 0, 0, 0, 6]); assert.strictEqual(qClasseur().length, nQ + 1);
const M2 = JSON.parse(JSON.stringify(M)); M2.regles[0].sources.push({ fichier: 'Docs/autre.md', ligne: 2, extrait: 'même règle ailleurs' });
R = C.importer(M2); assert.strictEqual(R.deja, 6); assert.strictEqual(C.voir(id10).sources.length, 4);
cas('import : nouvelle, fusionAvec (alias + source, pas de copie), doublon exact, remplace (preuve datée, ancienne gardée), questionAvec (panneau) ; relance = 0 nouveau, sources en plus');

const compte = () => C.ouvrir().prepare('SELECT (SELECT COUNT(*) FROM regles) AS r, (SELECT COUNT(*) FROM alias) AS a, (SELECT COUNT(*) FROM sources) AS s').get();
const c0 = compte();
code(() => C.importer({ version: 1, regles: [{ cle: 'neuve:1', texte: 'Règle neuve valide.', portee: 'tous', auteur: 'steve', par: 'assistant', date: '2026-11-21', sources: S(50) },
  Object.assign({}, M.regles[0], { texte: 'Texte changé sous la même clé.' })] }), 4, /texte changé/);
assert.deepStrictEqual(compte(), c0, 'tout ou rien : rien écrit');
code(() => C.importer({ version: 1, regles: [Object.assign({}, M.regles[5], { cle: 'x:1', remplace: 'regles:12', raison: 'parce que' })] }), 2, /raison datée/);
code(() => C.importer({ version: 1, regles: [Object.assign({}, M.regles[5], { cle: 'x:2', auteur: 'document', remplace: 'regles:12', raison: '2026-11-21' })] }), 2, /Steve/);
code(() => C.importer({ version: 1, regles: [Object.assign({}, M.regles[5], { cle: 'x:3', fusionAvec: 'inconnue' })] }), 2, /clé inconnue/);
code(() => C.importer({ version: 1, regles: [Object.assign({}, M.regles[0], { cle: 'x:4', portee: 'bot', bot: 'vision', fusionAvec: 'regles:12' })] }), 4, /portée différente/);
code(() => C.importer({ version: 1, regles: [Object.assign({}, M.regles[5], { cle: 'a b' })] }), 2, /sans espace/);
code(() => C.importer({ version: 1, regles: [M.regles[5], M.regles[5]] }), 2, /double/);
code(() => C.importer({ version: 1, regles: [Object.assign({}, M.regles[5], { cle: 'x:5', sources: [{ fichier: 'a.md', ligne: 1 }] })] }), 2, /extrait/);
code(() => C.importer({ version: 2, regles: [] }), 2);
assert.deepStrictEqual(compte(), c0);
cas('import refusé et annulé en entier : texte changé sous la même clé, remplace sans preuve datée ou pas de Steve, clé inconnue, portée différente, syntaxe');

const expAvant = hash(ENV.GROK_CLASSEUR_EXPORT), nQ2 = qClasseur().length;
R = C.importer({ version: 1, regles: [{ cle: 'essai:1', texte: 'Règle d\'essai seulement.', portee: 'tous', auteur: 'document', par: 'charlie', date: '2026-11-21', sources: S(60) },
  { cle: 'essai:2', texte: 'Autre essai.', portee: 'tous', auteur: 'document', par: 'charlie', date: '2026-11-21', sources: S(61), questionAvec: 'regles:11' }, M.regles[0]] }, { essai: true });
assert.deepStrictEqual([R.essai, R.importees, R.questions, R.deja], [true, 1, 1, 1]);
assert.deepStrictEqual(compte(), c0); assert.strictEqual(hash(ENV.GROK_CLASSEUR_EXPORT), expAvant); assert.strictEqual(qClasseur().length, nQ2);
C.fermer(); const absente = path.join(DIR, 'jamais-cree.db'); process.env.GROK_CLASSEUR_DB = absente;
R = C.importer(M, { essai: true }); assert.strictEqual(R.importees, 2); assert.ok(!fs.existsSync(absente), 'essai : aucune base créée');
assert.deepStrictEqual(C.lecture({}).absente, true); assert.ok(!fs.existsSync(absente), 'lecture : aucune base créée');
process.env.GROK_CLASSEUR_DB = ENV.GROK_CLASSEUR_DB;
cas('import --essai pur : copie en mémoire, aucune écriture, aucune question, aucune base créée ; lecture() ne crée pas la base');

assert.ok(!('md' in C), 'pas de vue MD : les règles ne vivent que dans le classeur');

// ---------- Export et CLI ----------
const e1 = C.exporter(); assert.strictEqual(e1.change, false, 'export déjà à jour après chaque écriture');
const ex = JSON.parse(fs.readFileSync(ENV.GROK_CLASSEUR_EXPORT, 'utf8')); assert.strictEqual(ex.regles.length, compte().r); assert.ok(ex.regles[0].sources.length && ex.regles[0].historique.length);
C.fermer(); T.fermer();
const cli = (...a) => spawnSync(process.execPath, [path.join(__dirname, 'classeur.js'), ...a], { env: Object.assign({}, process.env, ENV), encoding: 'utf8' });
let x = cli('regles', '--qui', 'alpha');
assert.strictEqual(x.status, 0, x.stderr); const lignes = x.stdout.trim().split('\n');
assert.ok(lignes.some(l => l.startsWith(r1.id + ' Ne jamais dire'))); assert.ok(lignes.some(l => l.startsWith(rp.id) && l.endsWith('[bot alpha]')));
assert.match(lignes[lignes.length - 1], /^# --projet <slug> ajoute.*utl/); assert.ok(!x.stdout.includes('REGLES-GROK-ENGINE.md'), 'sortie compacte : sans sources');
x = cli('regles', '--qui', 'alpha', '--projet', 'utl', '--json'); const j = JSON.parse(x.stdout);
assert.deepStrictEqual(Object.keys(j.regles[0]), ['id', 'texte', 'portee', 'bot', 'projet', 'etat']); assert.ok(j.regles.some(r => r.id === r3.id && r.projet === 'utl'));
x = cli('voir', r1.id); assert.strictEqual(x.status, 0); assert.match(x.stdout, /source : REGLES-GROK-ENGINE\.md:19/); assert.match(x.stdout, /doublon/);
assert.strictEqual(cli('ajouter', 'Règle', '--qui', 'alpha', '--portee', 'tous').status, 2);
assert.strictEqual(cli('remplacer', r1.id, 'Autre', '--qui', 'alpha').status, 4);
assert.strictEqual(cli('voir', 'R-9999').status, 4);
x = cli('ajouter', 'Les rapports finissent par le coût réel.', '--qui', 'charlie', '--auteur', 'steve', '--portee', 'bot', '--bot', 'charlie', '--source', 'Docs/x.md:3', '--extrait', 'coût réel');
assert.strictEqual(x.status, 0, x.stderr); assert.match(x.stdout, /ajoutée/);
assert.match(cli('--aide').stdout, /--projet ajoute/); assert.match(cli('--aide').stdout, /examiner <Q-0001>/);
assert.strictEqual(cli('examiner', qPhoto, 'garder-les-deux', '--qui', 'alpha').status, 4);
assert.strictEqual(cli('examiner', qPhoto, '--qui', 'steve').status, 2);
x = cli('examiner', qPhoto, 'garder-les-deux', '--qui', 'steve'); assert.strictEqual(x.status, 0, x.stderr); assert.match(x.stdout, /déjà examinée/);
cas('export stable ; CLI : regles compacte (id texte [restriction]) + rappel --projet, --json stable, voir détaillé, codes 2 / 4');

assert.deepStrictEqual(VRAIS.map(hash), avant, 'un vrai fichier a changé');
cas('vrais classeur.db, taches.db et exports : intacts');
console.log('test-classeur : OK (' + ok + ' cas) — fichiers d\'essai laissés dans ' + DIR);
