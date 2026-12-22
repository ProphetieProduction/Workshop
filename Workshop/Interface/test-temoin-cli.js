// Test de la lecture des CLI vivants (node test-temoin-cli.js, sans dépendance) : lireCli() de temoin-cli.js (marqueur CLI de la scène).
'use strict';
const assert = require('assert');
const T = require('./temoin-cli.js');

const t0 = Date.parse('2026-11-20T21:00:00-05:00');
const ligneHeadless = '"C:\\Users\\x\\.local\\bin\\claude.exe" -p "[Charlie] Lis le fichier C:\\Grok\\Briefs-prochains\\marqueur-cli\\brief.txt" --permission-mode bypassPermissions';
const resoudre = n => ({ charlie: 'Charlie', kilo: 'Testeur', astra: 'Astra' })[n.toLowerCase()] || '';

const lu = T.lireCli({ nom: 'claude.exe', ligne: ligneHeadless, depuis: t0 }, resoudre, () => '');
assert.ok(lu && lu.bot === 'Charlie' && lu.outil === 'Claude Code' && lu.passe === 'marqueur-cli' && lu.depuis === t0, JSON.stringify(lu));
assert.strictEqual(T.lireCli({ nom: 'grok.exe', ligne: 'grok.exe -p "[KILO] go"' }, resoudre).bot, 'Testeur');
assert.strictEqual(T.lireCli({ nom: 'grok.exe', ligne: 'grok.exe -p "[KILO] go"' }, resoudre).outil, 'Grok CLI');
assert.strictEqual(T.lireCli({ nom: 'claude.exe', ligne: '"C:\\b\\claude.exe"' }, resoudre), null);
assert.strictEqual(T.lireCli({ nom: 'claude.exe', ligne: 'claude.exe --model opus' }, resoudre), null);
assert.strictEqual(T.lireCli({ nom: 'claude.exe', ligne: 'claude.exe --chrome-native-host x' }, resoudre), null);
assert.strictEqual(T.lireCli({ nom: 'claude.exe', ligne: 'claude.exe -p "fais ceci"' }, resoudre).bot, '');

const codex = ligne => T.lireCli({ nom: 'codex.exe', ligne, depuis: t0 }, resoudre);
const commande = 'codex.exe exec --approve-for-me --ephemeral --json --cd "C:\\Un projet"';
const marqueur = '"[astra] P-000123 T-000803 — Genie Workshop"';
assert.deepStrictEqual(codex(commande + ' ' + marqueur),
  { bot: 'Astra', outil: 'Codex', depuis: t0, passe: 'P-000123', ligne: '' });
assert.strictEqual(codex('codex.exe app-server ' + marqueur), null);
assert.strictEqual(codex('codex.exe "[astra] conversation"'), null);
assert.strictEqual(codex(commande + ' "[astra] P-000123 T-000803 texte privé"'), null);
assert.strictEqual(codex(commande + ' "Explique [astra] P-000123 T-000803 — Genie Workshop"'), null);
console.log('ok   lireCli (12 cas)');
