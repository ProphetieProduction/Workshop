// Test pur : Wannabe dossier + étapes qui figent (sans navigateur / sans noyau clips).
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);

const ENGINE = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'pm-actor-'));
const WB = require('../personnages-wannabe.js').creerApi(ENGINE);
const NOM = 'PmTestWannabe';
const dir = path.join(ENGINE, 'Catalog', 'Characters', 'Wannabe', NOM);

function cleanup() {
  if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
}

cleanup();
const cree = WB.creerWannabe({ nom: NOM });
assert.strictEqual(cree.ok, true);
assert.strictEqual(cree.personnage.nom, NOM);
assert.ok(fs.existsSync(path.join(dir, 'statut.json')));
assert.ok(fs.existsSync(path.join(dir, 'LISEZMOI.md')));
assert.strictEqual(cree.personnage.etapes.filter(e => e.valide).length, 0);
assert.equal(cree.personnage.corps_jouable,null);
assert.equal(cree.personnage.previewFit,null);
fs.writeFileSync(path.join(dir,'fiche.json'),JSON.stringify({personnage:{modele:'BaseModels/Female/Legacy.uasset'}}));
assert.equal(WB.lireWannabe(NOM).previewFit,'female');
assert.equal(WB.lireWannabe(NOM).corps_jouable,null);
assert.equal(WB.creerWannabe({nom:'Other',previewFit:'male'}).personnage.previewFit,'male');
fs.writeFileSync(path.join(dir,'fiche.json'),JSON.stringify({personnage:{modele:'Catalog/Characters/Crowd/Humans/Femme-base'}}));
assert.equal(WB.lireWannabe(NOM).corps_jouable,'Femme-base');
assert.throws(()=>WB.choisirCorps(NOM,'bad',['Atlas']));
WB.choisirCorps(NOM,'Atlas',['Atlas']);
assert.equal(WB.lireWannabe(NOM).corps_jouable,'Atlas');

const fig = WB.figerEtape({ nom: NOM, etape: 'animations', figer: true, par: 'test' });
assert.ok(fig.personnage.etapes.find(e => e.id === 'animations').valide);
assert.strictEqual(fig.personnage.etapes.find(e => e.id === 'animations').par, 'test');

const liste = WB.listerWannabes();
assert.ok(liste.personnages.some(p => p.nom === NOM));

const def = WB.figerEtape({ nom: NOM, etape: 'animations', figer: false });
assert.ok(!def.personnage.etapes.find(e => e.id === 'animations').valide);

fs.rmSync(ENGINE,{recursive:true,force:true});
console.log('ok test-wannabe');
