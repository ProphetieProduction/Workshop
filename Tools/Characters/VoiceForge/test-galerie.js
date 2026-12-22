// Test de la galerie « Mes voix » de Voice Forge (Node seul, aucune dépendance) : node Tools/Characters/VoiceForge/test-galerie.js
// Lit le VRAI Catalogue en lecture seule (GROK_CATALOGUE) ; les données du Workshop vont dans un dossier d'essai neuf (GROK_DONNEES).
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const ENGINE = path.resolve(__dirname, '..', '..', '..');
process.env.GROK_CATALOGUE = path.join(ENGINE, 'Catalog');
process.env.GROK_DONNEES = fs.mkdtempSync(path.join(os.tmpdir(), 'vf-galerie-'));

let echecs = 0;
const ok = (c, m) => { console.log((c ? 'ok   ' : 'ECHEC') + ' ' + m); if (!c) echecs++; };

let voix = [];
try { voix = require('./serveur.js').galerie(); ok(Array.isArray(voix), 'galerie() ne plante pas (' + voix.length + ' voix)'); }
catch (e) { ok(false, 'galerie() a planté : ' + e.stack); }

const pos = id => voix.findIndex(v => v.id === id);
const essais = voix.map((v, i) => v.etat === 'essai' ? i : -1).filter(i => i >= 0);
ok(essais.length > 0, 'des essais sont listés (' + essais.length + ')');
for (const id of ['VM-H55-GRAVE-02', 'VM-F35-CLAIRE-02', 'VM-H35-RAUQUE-02', 'VM-F25-LEGERE-02']) {
  const i = pos(id), v = voix[i];
  ok(i >= 0, id + ' listée');
  if (!v) continue;
  ok(v.etat === 'approuvee', id + ' : etat approuvee (' + v.etat + ')');
  ok(v.modele === true && v.nom === id, id + ' : modele, nom = id');
  ok(essais.every(j => i < j), id + ' : avant tout essai');
  ok(typeof v.reference === 'string' && fs.existsSync(v.reference) && /__prompt_retenu\.wav$/i.test(v.reference), id + ' : reference = prompt_retenu existant');
  ok(v.maitre && fs.existsSync(v.maitre), id + ' : maître existant');
  ok(v.prompt && v.prompt.texte.length > 10, id + ' : texte de l\'invite');
  ok(v.demo && fs.existsSync(v.demo), id + ' : démo existante');
  ok(v.description && v.genre && v.age, id + ' : description, genre, âge');
}
const v01 = voix.find(v => v.id === 'VM-H55-GRAVE-01');
ok(v01 && v01.etat === 'essai' && v01.reference && fs.existsSync(v01.reference), 'VM-H55-GRAVE-01 : essai avec son maître');
ok(voix.some(v => v.nom === 'Voix de Grok'), 'Voix de Grok toujours listée');
ok(voix.some(v => /^Voix de la ville/.test(v.nom)), 'Voix de la ville toujours listée');

try { fs.rmSync(process.env.GROK_DONNEES, { recursive: true, force: true }); } catch (e) { /* dossier d'essai : tant pis */ }
console.log(echecs ? echecs + ' échec(s)' : 'Tout est bon.');
process.exit(echecs ? 1 : 0);
