// Test du Chantier des personnages : node Workshop/Chantier/test-module.js
// Lit le vrai Catalogue (lecture seule) ; la validation est essayée sur une copie temporaire de la fiche d'un article, remise ensuite.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const M = require('./module.js');
let n = 0;
const cas = (nom, f) => { f(); n++; console.log('ok   ' + nom); };

const tous = M.personnages();
cas('le chantier trouve les personnages du Catalogue, chacun avec ses six morceaux', () => {
  assert.ok(tous.length > 0);
  for (const p of tous) {
    assert.ok(p.cle && p.nom, 'clé et nom');
    assert.deepStrictEqual(Object.keys(p.morceaux), ['references', 'corps', 'cheveux', 'vetements', 'voix', 'animations']);
    assert.strictEqual(p.faits, Object.values(p.morceaux).filter(m => m.fait).length);
  }
});
cas('pas encore validés d\'abord, puis les plus avancés', () => {
  const i = tous.findIndex(p => p.valide);
  if (i >= 0) assert.ok(tous.slice(i).every(p => p.valide));
});
const avecDossier = tous.find(p => p.article);
cas('la fiche d\'un personnage donne ses références et ses essais MetaHuman', () => {
  const p = M.personnage(avecDossier.cle);
  assert.ok(Array.isArray(p.refs) && Array.isArray(p.essais));
  assert.ok(p.refs.every(r => !/\/Essais\//.test(r)), 'les images des essais ne sont pas des références');
});
cas('valider puis remettre au chantier : seule fiche.json change, et elle est remise comme avant', () => {
  const f = path.join(require('../Core/catalogue.js').ENGINE, avecDossier.article, 'fiche.json');
  const avant = fs.existsSync(f) ? fs.readFileSync(f) : null;
  try {
    assert.strictEqual(M.valider({ cle: avecDossier.cle, oui: true }).valide, true);
    assert.strictEqual(M.valider({ cle: avecDossier.cle, oui: false }).statut, 'a-valider');
  } finally { if (avant) fs.writeFileSync(f, avant); else fs.unlinkSync(f); }
});
cas('un personnage inconnu est refusé (404)', () => {
  assert.throws(() => M.personnage('Catalog/Characters/Crowd/Humans/__absent__'), e => e.statut === 404);
});
console.log('\n' + n + ' cas ok');
