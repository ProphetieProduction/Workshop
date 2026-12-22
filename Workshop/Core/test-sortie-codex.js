// Shift left (Codex) : Codex fermé proprement sans « finir » -> le motif dit ce qui est déjà sur le disque
// (commits qui citent la tâche, fichiers non commités du dossier du projet), sans jamais valider. Dépôt git TEMPORAIRE.
//   node Workshop/Core/test-sortie-codex.js
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const { execFileSync } = require('child_process');
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sortie-codex-'));
const git = (...a) => execFileSync('git', ['-C', DIR, '-c', 'user.name=Essai', '-c', 'user.email=essai@example.com', ...a], { encoding: 'utf8', windowsHide: true });
const dodo = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const CLI = require('./execution-cli.js');
try {
  fs.mkdirSync(path.join(DIR, 'Jeux', 'Nef'), { recursive: true }); fs.mkdirSync(path.join(DIR, 'Autre'));
  git('init', '-q'); fs.writeFileSync(path.join(DIR, 'Jeux', 'Nef', 'a.txt'), '0'); git('add', '.'); git('commit', '-q', '-m', 'avant');
  dodo(1100);
  const depuis = new Date().toISOString();
  dodo(1100);
  fs.writeFileSync(path.join(DIR, 'Jeux', 'Nef', 'a.txt'), '1'); git('add', '.'); git('commit', '-q', '-m', 'T-000999 nef : blockout');
  fs.writeFileSync(path.join(DIR, 'Jeux', 'Nef', 'nef.blend'), 'x'); fs.writeFileSync(path.join(DIR, 'Autre', 'c.txt'), 'x');
  const cwd = path.join(DIR, 'Jeux', 'Nef');
  const b = CLI.bilan({ top: DIR, cwd, depuis, tache: 'T-000999' });
  assert.match(b, /^Sur le disque : 1 commit\(s\) citant T-000999 \([0-9a-f]{7} « T-000999 nef : blockout »\)/);
  assert.match(b, /1 fichier\(s\) non commité\(s\) dans Jeux\/Nef \(nef\.blend\)/);
  assert.doesNotMatch(b, /c\.txt/, 'un fichier hors du dossier du projet ne compte pas (souvent un autre bot)');
  assert.match(CLI.bilan({ top: DIR, cwd, depuis, tache: 'T-000123' }), /aucun commit citant T-000123/);
  assert.doesNotMatch(CLI.bilan({ top: DIR, cwd, depuis, tache: 'T-00099' }), /1 commit/, 'un id voisin ne compte pas');
  assert.strictEqual(CLI.bilan({ top: path.join(DIR, 'inexistant'), cwd, depuis, tache: 'T-000999' }), '', 'illisible : motif d\'origine');
  console.log('OK · Codex sans remise : bilan du disque, sans validation');
} finally { fs.rmSync(DIR, { recursive: true, force: true }); }

