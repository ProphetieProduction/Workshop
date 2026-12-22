// Test de la passe OUTIL-A-JOUR (fonctions pures de outil-a-jour.js) : node test-outil-a-jour.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const AJ = require('./outil-a-jour.js');

// codePlusRecent
assert.strictEqual(AJ.codePlusRecent(2000, 1000), true, 'code plus récent');
assert.strictEqual(AJ.codePlusRecent(1000, 2000), false, 'processus plus récent');
assert.strictEqual(AJ.codePlusRecent(1000, 1000), false, 'égalité = à jour');
assert.strictEqual(AJ.codePlusRecent(NaN, 1000), false, 'code inconnu');
assert.strictEqual(AJ.codePlusRecent(2000, NaN), false, 'processus inconnu');
assert.strictEqual(AJ.codePlusRecent(undefined, null), false, 'rien');

// ligneDeLOutil
const D = 'C:\\Grok\\Outils\\Workshop\\Jukebox';
assert.strictEqual(AJ.ligneDeLOutil('node', '"C:\\Program Files\\nodejs\\node.exe" serveur.js', D), true, 'spawn de l\'Accueil');
assert.strictEqual(AJ.ligneDeLOutil('node', 'node serveur.js', D), true, 'Lancer.bat');
assert.strictEqual(AJ.ligneDeLOutil('node', '"C:\\Program Files\\nodejs\\node.exe" "' + D + '\\serveur.js"', D), true, 'chemin absolu du bon dossier');
assert.strictEqual(AJ.ligneDeLOutil('node', 'node C:\\Grok\\Outils\\Workshop\\SoulForge\\serveur.js', D), false, 'autre outil');
assert.strictEqual(AJ.ligneDeLOutil('node', 'node babillard.js', D), false, 'autre script');
assert.strictEqual(AJ.ligneDeLOutil('node', 'node serveur.js --autre', D), false, 'arguments inattendus');
assert.strictEqual(AJ.ligneDeLOutil('vite', 'vite preview serveur.js', D), false, 'pas node');

// mtimeCode : code compté, données et dossiers exclus ignorés
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'outil-a-jour-'));
const ecrire = (rel, ms) => { const f = path.join(T, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, 'x'); fs.utimesSync(f, ms / 1000, ms / 1000); return f; };
const base = Date.parse('2026-11-20T21:00:00Z');
ecrire('serveur.js', base);
const page = ecrire('public/page.html', base + 60000);
ecrire('donnees.json', base + 600000);           // donnée : ignorée
ecrire('journal.jsonl', base + 600000);
ecrire('node_modules/x/index.js', base + 600000); // exclus
ecrire('assets/a.js', base + 600000);
ecrire('donnees/b.js', base + 600000);
ecrire('.git/c.js', base + 600000);
let m = AJ.mtimeCode(T, []);
assert.strictEqual(m.ms, base + 60000, 'le plus récent du code seulement');
assert.strictEqual(m.fichier, page);
const partage = ecrire('../' + path.basename(T) + '-noyau/validation-barre.js', base + 120000);
m = AJ.mtimeCode(T, [partage]);
assert.strictEqual(m.ms, base + 120000, 'fichier partagé du noyau compté');
assert.ok(Number.isNaN(AJ.mtimeCode(path.join(T, 'absent'), []).ms), 'dossier absent = inconnu');
fs.rmSync(T, { recursive: true, force: true }); fs.rmSync(path.dirname(partage), { recursive: true, force: true });

console.log('test-outil-a-jour : OK');
