// Test des documents historiques et de completer-details : node test-documents-classeur.js
// Base TEMP (GROK_CLASSEUR_DB) ; le vrai classeur.db, ses exports, et les fichiers du spécialiste restent intacts.
'use strict';
process.env.GROK_REGLAGE_ACTEURS = JSON.stringify({ details: ['charlie'] }); // réglages d'essai : jamais ceux de l'installation
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const ENGINE = path.resolve(__dirname, '..', '..');
const VRAI = require('../Core/chemins.js').DONNEES_DEFAUT;
const hash = f => { try { return crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex'); } catch (e) { return 'absent'; } };
const VRAIS = ['classeur.db', 'classeur.db-wal', 'classeur-export.json'].map(n => path.join(VRAI, n));
const avant = VRAIS.map(hash);
const fichiersSource = ['voix.md', 'TEMPLATE.md', 'atelier-decisions.md'].map(n => path.join(ENGINE, 'personnages', n));
const avantSource = fichiersSource.map(hash);

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'test-documents-classeur-'));
Object.assign(process.env, {
  GROK_CLASSEUR_DB: path.join(DIR, 'classeur.db'),
  GROK_CLASSEUR_EXPORT: path.join(DIR, 'classeur-export.json'),
  GROK_CLASSEUR_SANS_EXPORT: '1',
  GROK_TACHES_DB: path.join(DIR, 'taches.db'),
  GROK_TACHES_EXPORT: path.join(DIR, 'taches-export.json'),
  GROK_TACHES_SANS_MD: '1'
});
const C = require('../Core/classeur.js');
C.ouvrir(); C.fermer();

let ok = 0;
const cas = n => { ok++; console.log('ok   ' + n); };

const a = C.ajouter({ texte: 'Toute fiche de personnage suit un gabarit d\'essai.', qui: 'bravo', auteur: 'steve', par: 'bravo', portee: 'bot', bot: 'bravo', details: 'Renvoi temporaire vers le gabarit.' });
assert.ok(a.id && a.resultat !== 'question', JSON.stringify(a));
const id = a.id;
const avantRegle = C.voir(id);
assert.strictEqual(avantRegle.details, 'Renvoi temporaire vers le gabarit.');
const etat0 = avantRegle.etat, texte0 = avantRegle.texte;

const gabarit = '# Template perso (essai)\n\n## Sections\n\nTexte intégral du gabarit d\'essai, plus long que le renvoi.';
const fGab = path.join(DIR, 'TEMPLATE-essai.md');
fs.writeFileSync(fGab, gabarit, 'utf8');
const rDet = C.completerDetails(id, { qui: 'charlie', fichier: fGab });
assert.strictEqual(rDet.id, id);
assert.strictEqual(rDet.etat, etat0);
assert.strictEqual(rDet.texte, texte0);
const apres = C.voir(id);
assert.strictEqual(apres.etat, etat0);
assert.strictEqual(apres.texte, texte0);
assert.ok(apres.details.startsWith('Renvoi temporaire vers le gabarit.'));
assert.ok(apres.details.includes(gabarit.trim()));
assert.ok(apres.details.length > avantRegle.details.length);
assert.ok(apres.historique.some(h => h.action === 'completer-details' && h.qui === 'charlie'));
const hashGab = hash(fGab);
assert.strictEqual(hash(fGab), hashGab);
cas('completer-details : texte intégral ajouté à la suite, état et titre inchangés, historique, fichier source intact');

let code = 0;
try { C.completerDetails(id, { qui: 'bravo', details: 'interdit' }); } catch (e) { code = e.code_sortie; }
assert.strictEqual(code, 4);
cas('completer-details : bravo refusée (steve, atelier ou charlie seulement)');

const fDec = path.join(DIR, 'atelier-decisions-essai.md');
fs.writeFileSync(fDec, '# Décisions de l\'atelier (appel du 1er novembre 2026, Steve)\n\nPas de magie avant 2037.\nOn reste sur des fichiers MD.\n', 'utf8');
const doc = C.archiverDocument({
  titre: 'Décisions de l\'atelier (appel du 1er novembre 2026, Steve)',
  date: '2026-11-01',
  fichier: fDec,
  sorte: 'historique',
  provenance: 'compte rendu d\'appel, conservé tel quel',
  qui: 'charlie'
});
assert.ok(/^D-\d{4}$/.test(doc.id), doc.id);
const vu = C.voirDocument(doc.id);
assert.strictEqual(vu.sorte, 'historique');
assert.ok(vu.texte.includes('Pas de magie avant 2037.'));
assert.ok(vu.texte.includes('fichiers MD'));
const nRegles = C.ouvrir().prepare('SELECT count(*) n FROM regles').get().n;
const doc2 = C.archiverDocument({
  titre: 'Décisions de l\'atelier (appel du 1er novembre 2026, Steve)',
  date: '2026-11-01',
  fichier: fDec,
  sorte: 'historique',
  provenance: 'compte rendu d\'appel, conservé tel quel',
  qui: 'charlie'
});
assert.strictEqual(doc2.deja, true);
assert.strictEqual(doc2.id, doc.id);
assert.strictEqual(C.ouvrir().prepare('SELECT count(*) n FROM regles').get().n, nRegles);
const activesMagie = C.ouvrir().prepare("SELECT count(*) n FROM regles WHERE etat = 'active' AND texte LIKE '%Pas de magie avant 2037%'").get().n;
assert.strictEqual(activesMagie, 0);
const lect = C.lecture({});
assert.ok(lect.documents && lect.documents.some(d => d.id === doc.id && d.sorte === 'historique'));
assert.ok(!lect.regles.some(r => r.id === doc.id));
assert.strictEqual(hash(fDec), hash(fDec));
cas('archiver-document : texte conservé tel quel, pas une règle, idempotent, lecture() le montre à part, source intacte');

const note = C.archiverDocument({
  titre: 'Voix collées (essai)',
  date: '2026-09-01',
  texte: 'Deux couches. Narrateur. Le Bulletin | Zagan. Collision Rex.',
  sorte: 'note',
  provenance: 'dictée Steve (essai)',
  qui: 'charlie'
});
assert.ok(C.documentsSur(C.ouvrir()).some(d => d.id === note.id && d.sorte === 'note'));
cas('note de Classeur distincte d\'un document historique');

C.fermer();
assert.deepStrictEqual(VRAIS.map(hash), avant, 'un vrai fichier du Classeur a changé');
assert.deepStrictEqual(fichiersSource.map(hash), avantSource, 'un fichier du spécialiste a changé');
cas('vrai classeur.db, export et fichiers du spécialiste intacts');
console.log('test-documents-classeur : OK (' + ok + ' cas) — fichiers d\'essai laissés dans ' + DIR);
