// Tests des questions des bots à Steve (base v4, table questions, type « bot ») : taches.js, liste.js, bot.js.
// Base TEMPORAIRE (GROK_TACHES_DB) et dossier Prophetie TEMPORAIRE (GROK_PALIERS) ; la migration est essayée sur une base d'essai au schéma v1
// construite par le test : aucune vraie donnée n'est lue ni écrite. La base seule fait foi : les anciennes copies JSON des questions et
// des réponses ont été retirées au ménage du 22 nov. 2026 (un vieux fichier posé à la main est ignoré).
//   node Workshop/Core/test-questions-bots.js
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { spawnSync } = require('child_process');
const { DatabaseSync } = require('node:sqlite');

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'qbots-test-'));
const PROPH = path.join(DIR, 'Prophetie'); fs.mkdirSync(PROPH);
const DB = path.join(DIR, 'taches.db');
Object.assign(process.env, { GROK_TACHES_DB: DB, GROK_TACHES_EXPORT: path.join(DIR, 'taches-export.json'), GROK_TACHES_SANS_MD: '1', GROK_PALIERS: PROPH, GROK_DONNEES: DIR });
const T = require('./taches.js');
// Une tâche ne porte plus un nom de bot (T-000760) : chaque bot nommé ici tient un rôle unique specialiste:<nom>,
// et « destinataire: '<nom>' » est traduit en ce rôle à l'ajout (base temporaire).
for (const b of ['india', 'bravo', 'rosalie', 'zoe']) require('./genie.js').ecrireBot(b, { role: 'specialiste:' + b });
require('./genie.js').ecrireBot('chef-ge', { role: 'charge:grok-engine' }); // le chargé du Grok Engine
const D = require('./liste.js');

let ok = 0;
function cas(nom, fn) { fn(); ok++; console.log('  ok  ' + nom); }
const code = (fn, c) => { try { fn(); } catch (e) { assert.strictEqual(e.code_sortie, c, e.message); return e; } assert.fail('aurait dû échouer'); };
const run = (f, ...a) => { const r = spawnSync(process.execPath, [f, ...a], { env: process.env, encoding: 'utf8' }); return { code: r.status, out: r.stdout.trim(), err: r.stderr.trim() }; };
const cli = (...a) => run(path.join(__dirname, 'taches.js'), ...a);
const lireF = n => { try { return JSON.parse(fs.readFileSync(path.join(PROPH, n), 'utf8')); } catch (e) { return []; } };

const A = T.ajouter({ projet: 'grok-engine', titre: 'Ranger les sons du Jukebox', demandeur: 'steve', destinataire: 'india', source: 'chat' });
const B = T.ajouter({ projet: 'grok-engine', titre: 'Fiches du Catalogue', demandeur: 'steve', destinataire: 'bravo', source: 'chat' });
T.changer(B.id, 'prendre', 'bravo');

cas('schéma v4 : colonnes de, bot, tache, contexte, ancien ; index unique sur ancien', () => {
  const db = new DatabaseSync(DB, { readOnly: true });
  assert.strictEqual(db.prepare('PRAGMA user_version').get().user_version, T.VERSION);
  const cols = db.prepare('PRAGMA table_info(questions)').all().map(c => c.name);
  for (const c of ['de', 'bot', 'tache', 'contexte', 'ancien']) assert.ok(cols.includes(c), c);
  db.close();
});

let q1, q2;
cas('question avec --tache : dans la base, attachée, ligne d\'historique sur la tâche', () => {
  q1 = T.questionBot({ de: 'India', question: 'Quel volume pour la batte ?', contexte: 'deux versions\nprêtes', options: ['Fort', 'Doux'], tache: A.id });
  assert.match(q1.id, /^Q-\d{4}$/); assert.strictEqual(q1.type, 'bot'); assert.strictEqual(q1.bot, 'india'); assert.strictEqual(q1.tache, A.id);
  assert.deepStrictEqual(q1.choix.map(c => c.cle), ['choix:1', 'choix:2']); assert.strictEqual(q1.contexte, 'deux versions\nprêtes');
  assert.ok(T.voir(A.id).historique.some(h => h.action === 'question' && h.note.startsWith(q1.id + ' posée')));
});
cas('sans --tache : la seule tâche en cours du bot ; aucune si zéro', () => {
  q2 = T.questionBot({ de: 'Bravo (via Assistant)', question: 'Fond transparent ou blanc ?' });
  assert.strictEqual(q2.tache, B.id); assert.strictEqual(q2.bot, 'bravo'); assert.strictEqual(q2.de, 'Bravo (via Assistant)');
  assert.strictEqual(T.questionBot({ de: 'Alpha', question: 'Une question libre ?' }).tache, null);
  code(() => T.questionBot({ de: 'India', question: 'x', tache: 'T-999999' }), 4);
  code(() => T.questionBot({ de: 'India', question: '  ' }), 2);
});
cas('réponse d\'un clic (choix:N) : texte de l\'option, noté sur la tâche, historique lié', () => {
  code(() => T.repondre(q1.id, 'choix:1', 'india'), 4); // seul Steve (ou le Workshop) répond
  code(() => T.repondre(q1.id, 'choix:9', 'atelier'), 2);
  const r = T.repondre(q1.id, 'choix:2', 'atelier');
  assert.strictEqual(r.resultat, 'repondue'); assert.strictEqual(r.reponse, 'Doux'); assert.strictEqual(r.tache, A.id);
  assert.match(T.phraseSouhait(r), /réponse notée sur/);
  const t = T.voir(A.id);
  assert.match(t.tache.sous, new RegExp('Réponse de Steve à ' + q1.id + ' .* : Doux'));
  assert.ok(t.historique.some(h => h.action === 'repondre' && h.note.includes(q1.id)));
  code(() => T.repondre(q1.id, 'choix:1', 'steve'), 4); // déjà répondue : ne change plus
});
cas('réponse libre (sans options ou en plus) ; multi-ligne gardée dans la question, une ligne dans la note', () => {
  const r = T.repondre(q2.id, 'Transparent.\nEt en PNG.', 'steve');
  assert.strictEqual(r.reponse, 'Transparent.\nEt en PNG.');
  assert.match(T.voir(B.id).tache.sous, /Transparent\. Et en PNG\./);
});
cas('reponses --qui : les nouvelles, puis marquées lues ; --toutes ; mes les rappelle', () => {
  const m = cli('mes', '--qui', 'india'); assert.strictEqual(m.code, 0, m.err); assert.match(m.out, /Réponses de Steve à lire \(1\)/); assert.match(m.out, /Doux/);
  const L = T.reponses('india'); assert.deepStrictEqual(L.map(q => q.id), [q1.id]);
  assert.deepStrictEqual(T.reponses('india'), []);
  assert.strictEqual(T.reponses('india', { toutes: true }).length, 1);
  assert.doesNotMatch(cli('mes', '--qui', 'india').out, /Réponses de Steve/);
  const c = cli('reponses', '--qui', 'bravo'); assert.strictEqual(c.code, 0, c.err); assert.match(c.out, /Transparent/);
  assert.match(cli('reponses', '--qui', 'bravo').out, /aucune réponse nouvelle/);
});
cas('CLI question --de --tache --option', () => {
  const r = cli('question', 'Garder', 'les', 'deux ?', '--de', 'india', '--tache', A.id, '--option', 'Oui|Non', '--json');
  assert.strictEqual(r.code, 0, r.err); const q = JSON.parse(r.out);
  assert.strictEqual(q.texte, 'Garder les deux ?'); assert.strictEqual(q.tache, A.id); assert.deepStrictEqual(q.choix.map(c => c.libelle), ['Oui', 'Non']);
  assert.strictEqual(cli('repondre', q.id, 'choix:1', '--qui', 'steve').code, 0);
});

cas('bot.js question -> la base seule, aucun fichier JSON écrit à côté', () => {
  const r = run(path.join(__dirname, 'bot.js'), 'question', 'India', 'Quelle boucle ?', 'contexte', 'A', 'B', '--tache', A.id);
  assert.strictEqual(r.code, 0, r.err); const id = r.out.split(' ')[0];
  assert.match(r.out, new RegExp('^Q-\\d{4} \\(tâche ' + A.id + '\\)$'));
  assert.ok(!fs.existsSync(path.join(PROPH, 'a-repondre.json')), 'plus de copie JSON des questions');
  const v = D.aRepondre(); assert.ok(v.ok, v.erreur);
  const q = v.questions.find(x => x.id === id); assert.deepStrictEqual(q.options, ['A', 'B']); assert.strictEqual(q.de, 'India'); assert.strictEqual(q.contexte, 'contexte');
  assert.ok(!v.reponses.some(x => x.id === id));
  // pas de doublon
  assert.strictEqual(T.questions().filter(x => x.texte === 'Quelle boucle ?').length, 1);
  const rep = D.repondre(id, 'B'); assert.strictEqual(rep.tache, A.id);
  assert.ok(!fs.existsSync(path.join(PROPH, 'reponses.json')), 'plus de copie JSON des réponses');
  assert.ok(D.aRepondre().reponses.some(x => x.id === id && x.reponse === 'B'));
  assert.throws(() => D.repondre(id, 'A'), e => e.statut === 409);
  assert.throws(() => D.repondre('Q-9999', 'A'), e => e.statut === 404);
  assert.strictEqual(T.questions().filter(x => x.texte === 'Quelle boucle ?').length, 1);
});
cas('vieux fichiers JSON posés à la main : ignorés, la base seule fait foi ; plus de commande importer-questions', () => {
  const avant = T.questions().length;
  fs.writeFileSync(path.join(PROPH, 'a-repondre.json'), JSON.stringify([{ id: 'Q-20261119-124000-v11', question: 'Vieille question ?', de: 'Vision', le: '2026-11-19T12:40:00-05:00' }]));
  fs.writeFileSync(path.join(PROPH, 'reponses.json'), JSON.stringify([{ id: 'Q-20261119-124000-v11', reponse: 'Oui', le: '2026-11-19T15:00:00-05:00' }]));
  const v = D.aRepondre(); assert.ok(v.ok, v.erreur); assert.strictEqual(T.questions().length, avant);
  assert.ok(!v.questions.some(x => x.ancien === 'Q-20261119-124000-v11'));
  fs.writeFileSync(path.join(PROPH, 'a-repondre.json'), '{pas du json'); const w = D.aRepondre(); assert.ok(w.ok, w.erreur);
  const e = cli('importer-questions', '--dossier', PROPH); assert.strictEqual(e.code, 2); assert.match(e.err, /commande inconnue/);
});
cas('une question de Genie n\'est jamais répondue par un ancien fichier', () => {
  const g = T.souhait({ idee: 'Ranger les sons du Jukebox par arme', de: 'steve', par: 'assistant', projet: 'grok-engine' });
  if (g.resultat === 'question') {
    fs.writeFileSync(path.join(PROPH, 'reponses.json'), JSON.stringify(lireF('reponses.json').concat([{ id: g.id, reponse: 'separer' }])));
    D.aRepondre(); assert.strictEqual(T.questions().find(x => x.id === g.id).etat, 'ouverte');
  }
  assert.ok(!D.aRepondre().questions.some(x => x.id === g.id)); // la page de la liste de tâches ne montre que les questions des bots
});
cas('base d\'ESSAI au schéma v1 (construite par le test, jamais la vraie base) : ouverture et migration au schéma courant, questions des bots lisibles', () => {
  const C = path.join(DIR, 'ancienne'); fs.mkdirSync(C); const f = path.join(C, 'taches.db');
  const d = new DatabaseSync(f); d.exec('BEGIN'); T._schemaV1(d); d.exec('COMMIT');
  d.prepare("INSERT INTO taches (id, projet, titre, demandeur, destinataire, etat, priorite, source, cree, maj, fin) VALUES ('T-000001', 'grok-engine', 'Ancienne tâche', 'steve', 'india', 'envoyee', 2, 'import', '2026-11-01', '2026-11-01', NULL)").run();
  assert.ok(d.prepare('PRAGMA user_version').get().user_version < T.VERSION, 'la base d\'essai est bien ancienne'); d.close();
  const env = Object.assign({}, process.env, { GROK_TACHES_DB: f, GROK_TACHES_EXPORT: path.join(C, 'export.json') });
  const r1 = spawnSync(process.execPath, [path.join(__dirname, 'taches.js'), 'questions', '--json'], { env, encoding: 'utf8' }); assert.strictEqual(r1.status, 0, r1.stderr);
  const db = new DatabaseSync(f, { readOnly: true });
  assert.strictEqual(db.prepare('PRAGMA user_version').get().user_version, T.VERSION);
  assert.strictEqual(db.prepare('SELECT COUNT(*) n FROM taches').get().n, 1, 'aucune tâche perdue à la migration');
  assert.strictEqual(db.prepare("SELECT COUNT(*) n FROM questions WHERE type = 'bot'").get().n, 0);
  db.close();
});

// T-000647 : la réponse de Steve débloque la tâche que la question bloquait (cas réel : W-226 / Q-0117, restée bloquée 5 jours)
cas('réponse à la question d\'une tâche bloquée : la tâche repart (envoyee), historique lié, passe fermée ; une 2e question ouverte la garde bloquée', () => {
  const D1 = T.ajouter({ projet: 'grok-engine', titre: 'Voix de la ville', demandeur: 'steve', destinataire: 'rosalie', source: 'chat' });
  T.changer(D1.id, 'prendre', 'rosalie');
  const qa = T.questionBot({ de: 'Rosalie', question: 'Quelle voix ?', tache: D1.id }), qb = T.questionBot({ de: 'Rosalie', question: 'Quel format ?', tache: D1.id });
  T.changer(D1.id, 'bloquer', 'rosalie', 'j\'attends Steve');
  assert.strictEqual(T.voir(D1.id).tache.etat, 'bloquee');
  T.repondre(qa.id, 'Linda', 'atelier');
  assert.strictEqual(T.voir(D1.id).tache.etat, 'bloquee', 'une autre question attend encore Steve : reste bloquée');
  T.repondre(qb.id, 'wav', 'atelier');
  const v = T.voir(D1.id);
  assert.strictEqual(v.tache.etat, 'envoyee'); assert.strictEqual(v.tache.role, 'specialiste:rosalie');
  const h = v.historique.find(x => x.action === 'debloquer');
  assert.ok(h && h.de_etat === 'bloquee' && h.a_etat === 'envoyee' && h.note.includes(qb.id), 'historique debloquer lié à la question');
  // une tâche non bloquée (en cours) ne bouge pas
  const D2 = T.ajouter({ projet: 'grok-engine', titre: 'Autre', demandeur: 'steve', destinataire: 'rosalie', source: 'chat' });
  T.changer(D2.id, 'prendre', 'rosalie'); const qc = T.questionBot({ de: 'Rosalie', question: 'Ok ?', tache: D2.id }); T.repondre(qc.id, 'oui', 'steve');
  assert.strictEqual(T.voir(D2.id).tache.etat, 'en-cours');
});
cas('debloquer à la main : le chargé du projet ou Steve seulement, depuis bloquee seulement', () => {
  const D3 = T.ajouter({ projet: 'grok-engine', titre: 'Bloquée sans question', demandeur: 'steve', destinataire: 'zoe', source: 'chat' });
  T.changer(D3.id, 'prendre', 'zoe'); T.changer(D3.id, 'bloquer', 'zoe', 'attend un outil');
  code(() => T.changer(D3.id, 'debloquer', 'zoe'), 4);
  const r = cli('debloquer', D3.id, '--qui', 'chef-ge', 'l\'outil est là'); assert.strictEqual(r.code, 0, r.err);
  assert.strictEqual(T.voir(D3.id).tache.etat, 'envoyee');
  code(() => T.changer(D3.id, 'debloquer', 'chef-ge'), 4);
});

console.log(ok + ' cas ok');
