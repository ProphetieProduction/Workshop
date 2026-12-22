// Test : collecterNomsBots reconnait le slug de poste (bot-tests), pas seulement « Bot Tests ».
//   node Outils/Workshop/accueil/test-observateur-bots.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { collecterNomsBots } = require('./observateur.js');

const ctx = { window: {} };
// Disposition d'ESSAI propre au test : deux postes (dont un slug à tiret), un itinérant, une scène ; jamais celle de l'installation.
const ESSAI = path.join(fs.mkdtempSync(path.join(require('os').tmpdir(), 'observateur-bots-')), 'postes.js');
fs.writeFileSync(ESSAI, [
  'window.POSTES = {',
  "  scene: { toile: [1920, 1080], elements: [ { id: 'coordonnateur', x: 0, y: 0, l: 10, h: 10, bot: {} }, { id: 'accueil', x: 0, y: 0, l: 10, h: 10 } ] },",
  "  postes: [ { id: 'tests', bot: { cle: 'bot-tests' } }, { id: 'vision', bot: { cle: 'vision' } }, { id: 'plateau', objets: [] } ],",
  "  itinerants: [ { cle: 'charge' } ],",
  '};',
].join('\n'));
vm.runInNewContext(fs.readFileSync(ESSAI, 'utf8'), ctx, { timeout: 500 });
// Comme observateur.js (lirePostes) : postes.js ne porte plus les noms (T-000760) ; noms-bots.js les ajoute (ici sans base : noms tirés des clés).
const POSTES = require('./noms-bots.js').completer(ctx.window.POSTES, {});
assert.ok(POSTES && POSTES.postes, 'postes.js doit exposer window.POSTES');

const noms = collecterNomsBots(POSTES);
const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const N = new Set(noms.map(norm));

assert.ok(N.has('bot-tests'), 'le slug bot-tests (clé du bot dans la table bots) doit etre un bot connu : ' + JSON.stringify(noms));
assert.ok(N.has('bot tests'), 'le nom affiche « Bot Tests » (tiret en espace) reste connu');
assert.ok(N.has('coordonnateur') && N.has('vision') && N.has('charge'), 'les slugs simples (scène, poste, itinérant) restent connus');
assert.ok(!N.has('accueil') && !N.has('outils') && !N.has('plateau'), 'les id de meubles de la scene ne sont pas des bots : ' + JSON.stringify([...N].filter(n => /accueil|outils|plateau/.test(n))));
console.log('ok   collecterNomsBots : bot-tests connu ; meubles de la scene exclus');
console.log('test-observateur-bots : OK');