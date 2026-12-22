// Ids de la wishlist de la liste de tâches : P1.2a, W-123, CAM-32, CAPY-18. Jamais le vrai WISHLIST.md.
//   node Workshop/Core/test-wishlist-id.js
'use strict';
const assert = require('assert');
const { parserWishlist } = require('./liste.js');

const md = [
  '## Jeu',
  '### Palier',
  '- [ ] P1.2a Un palier',
  '- [ ] W-123 Une tâche',
  '- [~] CAM-32 En cours',
  '- [x] CAPY-18 Déjà fait',
  '- [ ] Une ligne sans id',
  '  - sous-note qui ne compte pas',
].join('\n');

const r = parserWishlist(md);
assert.strictEqual(r.ok, true);
const items = r.sections.flatMap(s => s.items);
assert.deepStrictEqual(items.map(i => i.id), ['P1.2a', 'W-123', 'CAM-32', 'CAPY-18', '']);
assert.strictEqual(items[1].texte, 'W-123 Une tâche'); // le texte entier reste : cleV1 le hache
assert.strictEqual(items[2].statut, 'cours');
assert.strictEqual(items[3].fait, true);
assert.strictEqual(items[4].notes.length, 1);
assert.strictEqual(r.total, 5);
assert.strictEqual(r.fait, 1);
console.log('test-wishlist-id : OK');
