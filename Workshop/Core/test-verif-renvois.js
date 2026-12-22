// Test de verif-renvois.js : dossier TEMPORAIRE (avec un petit classeur.db d'essai), aucun vrai fichier lu.  node Workshop/Core/test-verif-renvois.js
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
delete process.env.GROK_CLASSEUR_DB;
const { verifier } = require('./verif-renvois.js');
const { DatabaseSync } = require('node:sqlite');
const R = fs.mkdtempSync(path.join(os.tmpdir(), 'renvois-'));
const ecrire = (p, t) => { fs.mkdirSync(path.dirname(path.join(R, p)), { recursive: true }); fs.writeFileSync(path.join(R, p), t); };
fs.mkdirSync(path.join(R, 'Database', 'Classeur'), { recursive: true });
const db = new DatabaseSync(path.join(R, 'Database', 'Classeur', 'classeur.db'));
db.exec('CREATE TABLE regles (id TEXT, date TEXT, etat TEXT)');
for (const [id, date, etat] of [['R-0001', '2026-11-20', 'active'], ['R-0002', '2026-12-03', 'active'], ['R-0003', '2026-11-28', 'remplacee']]) db.prepare('INSERT INTO regles VALUES (?, ?, ?)').run(id, date, etat);
db.close();
ecrire('Workshop/Core/taches.js', ''); ecrire('Jeux/Space Junker/OUTILS.md', '');
ecrire('doc.md', [
  'Voir `Workshop/Core/taches.js` et Workshop\\Core\\taches.js.',
  'Recette : `Workshop/Core/absent.ps1`.',
  'Notes : `Jeux/Space Junker/OUTILS.md` et `Jeux/Space Junker/ABSENT.md`.',
  'Gabarit : `Jeux/<jeu>/Docs/MECANISMES.md` (ignoré).',
  '~~Ancien : `Plugins/X`~~',
  'Règle, ligne du 20 nov. ; ligne du 3 déc. ; ligne du 28 nov.',
  'Classeur : R-0001, R-0003 et R-0099 (usage : R-0000).',
].join('\n'));
let ok = 0; const cas = (n, f) => { f(); ok++; console.log('ok   ' + n); };
const r = verifier(R, [path.join(R, 'doc.md')]);
cas('un chemin qui existe passe, en / ou en \\', () => assert.ok(!r.morts.some(m => /taches\.js/.test(m.renvoi))));
cas('un chemin absent est signalé avec sa ligne', () => assert.deepStrictEqual(r.morts.filter(m => m.type === 'chemin').map(m => [m.ligne, m.renvoi]), [[2, 'Workshop/Core/absent.ps1'], [3, 'Jeux/Space Junker/ABSENT.md']]));
cas('chemin avec espace entre backticks : résolu en entier', () => assert.ok(!r.morts.some(m => m.renvoi === 'Jeux/Space' || m.renvoi.endsWith('OUTILS.md'))));
cas('gabarit (<jeu>) et texte barré ignorés', () => assert.ok(!r.morts.some(m => /Jeux\/<|Plugins/.test(m.renvoi))));
cas('« ligne du » : dates des règles actives du classeur ; 28 nov. (règle remplacée) est signalé', () => assert.deepStrictEqual(r.morts.filter(m => m.type === 'ligne-regles').map(m => m.renvoi), ['ligne du 28 nov.']));
cas('R-0001 existe ; R-0003 remplacée et R-0099 absente sont signalées ; R-0000 ignoré', () => assert.deepStrictEqual(r.morts.filter(m => /^regle/.test(m.type)).map(m => m.type + ' ' + m.renvoi), ['regle-remplacee R-0003', 'regle R-0099']));
fs.rmSync(R, { recursive: true, force: true });
console.log('\n' + ok + ' cas, tous passés.');
