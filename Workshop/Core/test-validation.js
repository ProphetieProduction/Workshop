// Test de validation.js sur une base temporaire (jamais la vraie). La base seule fait foi : l'ancienne copie JSONL des demandes a été retirée au ménage du 22 nov. 2026.
//   node Workshop/Core/test-validation.js
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const assert = require('assert');

const T = fs.mkdtempSync(path.join(os.tmpdir(), 'validation-'));
process.env.GROK_TACHES_DB = path.join(T, 'taches.db'); process.env.GROK_TACHES_EXPORT = path.join(T, 'taches-export.json'); process.env.GROK_TACHES_SANS_MD = '1';
const V = require('./validation.js');
const B = require('./taches.js');
// Une tâche ne porte plus un nom de bot (T-000760) : chaque bot nommé ici tient un rôle unique specialiste:<nom>,
// et « destinataire: '<nom>' » est traduit en ce rôle à l'ajout (base temporaire).
for (const b of ['bravo', 'india']) require('./genie.js').ecrireBot(b, { role: 'specialiste:' + b });
const VRAI = require('./chemins.js').DONNEES_DEFAUT;
const empreinte = f => { try { return crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex'); } catch (e) { return 'absent'; } };
const vrais = ['taches.db'].map(n => [n, empreinte(path.join(VRAI, n))]);

// Cibles d'essai : si une cible n'existe pas dans le dépôt (copie publique sans les jeux), le test la crée, vide, et la retire à la fin.
const CIBLES_CREEES = [];
for (const c of ["Jeux/Underground-Trash-Life/Docs/style/retouches/creatures/cameleon/v4/Cameleon_v4.glb", "Jeux/Underground-Trash-Life/Docs/style/retouches/creatures/capybara/Capybara.glb"]) {
  const p = path.join(require('./chemins.js').ENGINE, c);
  if (!fs.existsSync(p)) { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, ''); CIBLES_CREEES.push(p); }
}
process.on('exit', () => { for (const p of CIBLES_CREEES) { try { fs.unlinkSync(p); } catch (e) { /* déjà retiré */ } } });
const o = {};
// Deux livraisons de Bravo qui attendent Steve (dans la vraie base : CAM-22, CAPY-02…)
const tCam = B.ajouter({ projet: 'utl', titre: 'Greta : modèle 3D réaliste', demandeur: 'steve', destinataire: 'bravo', source: 'chat' });
B.changer(tCam.id, 'finir', 'bravo');
const tCapy = B.ajouter({ projet: 'utl', titre: 'Capybara : modèle 3D réaliste', demandeur: 'steve', destinataire: 'bravo', source: 'chat' });
B.changer(tCapy.id, 'finir', 'bravo');
const CAM = 'Jeux/Underground-Trash-Life/Docs/style/retouches/creatures/cameleon/v4/Cameleon_v4.glb';
const CAPY = 'Jeux/Underground-Trash-Life/Docs/style/retouches/creatures/capybara/Capybara.glb';
let ok = 0; const t = (nom, f) => { f(); ok++; console.log('ok  ' + nom); };
const refus = (f, re) => { try { f(); } catch (e) { assert.match(e.message, re); return e; } assert.fail('aurait dû refuser'); };

let d1, d2;
t('demander', () => { d1 = V.demander({ qui: 'bravo', souhait: tCam.id, outil: 'catalogue', cible: CAM, texte: 'Greta v4' }, o); assert.match(d1.id, /^VAL-\d{8}-001$/); assert.strictEqual(d1.tache, tCam.id); });
t('la demande est une étape de la tâche dans la base : « À valider par Steve » (sous-ligne + historique), liée à l\'élément ; mes la montre', () => {
  const v = B.voir(tCam.id); assert.match(v.tache.sous, new RegExp('À valider par Steve : « Greta v4 » \\(catalogue, ' + d1.id + '\\)'));
  assert.ok(v.historique.some(h => h.action === 'a-valider' && h.qui === 'bravo' && h.note.includes(CAM)));
  const [x] = B.validations({ id: d1.id }); assert.deepStrictEqual([x.etat, x.tache, x.outil, x.cible, x.geste], ['a-valider', tCam.id, 'catalogue', CAM, null]);
  B.changer(tCam.id, 'rouvrir', 'steve', 'test : la tâche revient au bot'); // finie -> ouverte : visible dans mes
  const r = require('child_process').spawnSync(process.execPath, [path.join(__dirname, 'taches.js'), 'mes', '--qui', 'bravo'], { env: process.env, encoding: 'utf8' });
  assert.match(r.stdout, new RegExp('À valider par Steve \\(1[,)][\\s\\S]*' + d1.id + ' \\[' + tCam.id + '\\] « Greta v4 »'));
  B.changer(tCam.id, 'finir', 'bravo');
});
t('doublon ouvert refusé', () => refus(() => V.demander({ qui: 'Bravo', souhait: tCam.id, outil: 'catalogue', cible: CAM.replace(/\//g, '\\'), texte: 'x' }, o), /déjà ouverte/));
t('cible absente refusée', () => refus(() => V.demander({ qui: 'bravo', souhait: 'CAM-22', outil: 'catalogue', cible: 'Jeux/nulle-part.glb', texte: 'x' }, o), /introuvable/));
t('outil inconnu refusé', () => refus(() => V.demander({ qui: 'bravo', souhait: 'CAM-22', outil: 'photoshop', cible: CAM, texte: 'x' }, o), /outil inconnu/));
t('deuxième demande', () => { d2 = V.demander({ qui: 'bravo', souhait: tCapy.id, outil: 'catalogue', cible: CAPY, texte: 'Capybara' }, o); assert.match(d2.id, /-002$/); });
t('lister', () => assert.deepStrictEqual(V.ouvertes(o).map(d => d.id), [d1.id, d2.id]));
t('modifier sans note refusé', () => refus(() => V.geste({ id: d2.id, geste: 'modifier' }, o), /note/));
t('route GET /api/validation', () => { const r = V.gerer('GET', '/api/validation', new URLSearchParams('id=' + d1.id), null, o); assert.strictEqual(r.code, 200); assert.strictEqual(r.json.demande.type_cible, 'modele'); assert.ok(r.json.demande.ouverte); });
t('route GET fichier : seulement la cible', () => { const r = V.gerer('GET', '/api/validation/fichier', new URLSearchParams('id=' + d1.id), null, o); assert.ok(r.fichier.endsWith('Cameleon_v4.glb')); assert.strictEqual(V.gerer('GET', '/api/validation/fichier', new URLSearchParams('id=VAL-0'), null, o).code, 404); });
t('mauvais outil refusé', () => { const r = V.gerer('POST', '/api/validation/geste', null, { id: d1.id, geste: 'valider' }, Object.assign({ outil: 'jukebox' }, o)); assert.strictEqual(r.code, 409); });
t('geste valider ferme la demande (route POST)', () => {
  const r = V.gerer('POST', '/api/validation/geste', null, { id: d1.id, geste: 'valider' }, Object.assign({ outil: 'catalogue' }, o));
  assert.strictEqual(r.code, 200, JSON.stringify(r.json)); assert.deepStrictEqual(r.json.geste.base, { action: 'valider', tache: tCam.id });
  assert.deepStrictEqual(V.ouvertes(o).map(d => d.id), [d2.id]);
  const v = B.voir(tCam.id); assert.strictEqual(v.tache.etat, 'validee');
  assert.ok(v.historique.some(h => h.qui === 'atelier' && h.action === 'valider' && /Validation en un clic \(Catalogue\)/.test(h.note)), JSON.stringify(v.historique));
});
t('demande déjà fermée refusée', () => { const r = V.gerer('POST', '/api/validation/geste', null, { id: d1.id, geste: 'annuler' }, Object.assign({ outil: 'catalogue' }, o)); assert.strictEqual(r.code, 409); });
let noteVue = null;
t('modifier : nouvelle tâche de Steve pour Bravo (parent = tâche liée), sous-ligne de renvoi, notes de l\'élément', () => {
  const r = V.geste({ id: d2.id, geste: 'modifier', note: 'Pelage plus foncé' }, o, (c, n) => { noteVue = [c, n]; return { ok: false, raison: 'pas de fiche (test)' }; });
  const b = r.geste.base; assert.strictEqual(b.action, 'nouvelle'); assert.strictEqual(b.liee, tCapy.id); assert.strictEqual(b.pour, 'bravo'); assert.strictEqual(b.projet, 'utl');
  const n = B.voir(b.tache).tache;
  assert.deepStrictEqual([n.projet, n.demandeur, n.role, n.source, n.parent, n.etat], ['utl', 'steve', 'specialiste:bravo', 'atelier', tCapy.id, 'envoyee']);
  assert.match(n.titre, /Modifier « Capybara » : Pelage plus foncé/); assert.match(n.details, new RegExp(d2.id)); assert.match(n.details, /Note de Steve : Pelage plus foncé/);
  const vieux = B.voir(tCapy.id); assert.strictEqual(vieux.tache.etat, 'finie');
  assert.ok(vieux.historique.some(h => h.action === 'noter' && h.note.includes(b.tache) && h.note.includes('Pelage plus foncé')));
  assert.ok(noteVue[0].endsWith('Capybara.glb')); assert.strictEqual(r.geste.notes_element.ecrit, false);
  assert.strictEqual(V.ouvertes(o).length, 0);
});
t('la base seule : demandes fermées par leur geste, aucun fichier JSONL écrit à côté', () => {
  assert.deepStrictEqual(B.validations().map(x => [x.id, x.etat, x.geste && x.geste.geste]), [[d1.id, 'fermee', 'valider'], [d2.id, 'fermee', 'modifier']]);
  assert.deepStrictEqual(fs.readdirSync(T).filter(n => /\.jsonl$/.test(n)), []);
});
t('souhait sans tâche connue : tâche de livraison au bot (finie, à valider par Steve), liée à la demande ; ses décisions visent cette tâche', () => {
  const a = V.demander({ qui: 'india', souhait: 'MUS-404', outil: 'jukebox', cible: CAM, texte: 'Toune de la cafétéria' }, o);
  const r = V.geste({ id: a.id, geste: 'valider', outil: 'jukebox' }, o);
  assert.strictEqual(r.geste.base.tache, a.tache); const t1 = B.voir(r.geste.base.tache).tache;
  assert.deepStrictEqual([t1.etat, t1.demandeur, t1.role, t1.source, t1.projet], ['validee', 'india', 'specialiste:india', 'babillard', 'utl']); assert.match(t1.titre, /^À valider par Steve : « Toune de la cafétéria »/);
  const a2 = V.demander({ qui: 'india', outil: 'jukebox', souhait: 'MUS-405', cible: CAPY, texte: 'Autre toune' }, o);
  assert.strictEqual(B.voir(V.geste({ id: a2.id, geste: 'annuler' }, o).geste.base.tache).tache.etat, 'jetee');
  const a3 = V.demander({ qui: 'india', outil: 'jukebox', souhait: 'MUS-406', cible: CAPY, texte: 'Troisième toune' }, o);
  const m = V.geste({ id: a3.id, geste: 'modifier', note: 'Plus lente' }, o).geste.base; const t3 = B.voir(m.tache).tache;
  assert.deepStrictEqual([t3.etat, t3.role, t3.parent, m.liee], ['envoyee', 'specialiste:india', a3.tache, a3.tache]);
});
t('tâche liée encore ouverte (le bot ne l\'a pas marquée finie) : valider la finit puis la valide', () => {
  const t0 = B.ajouter({ projet: 'utl', titre: 'The Kiln : modèle 3D', demandeur: 'steve', destinataire: 'bravo', source: 'chat' });
  const a = V.demander({ qui: 'bravo', souhait: t0.id, outil: 'catalogue', cible: CAM, texte: 'The Kiln' }, o);
  assert.strictEqual(V.geste({ id: a.id, geste: 'valider' }, o).geste.base.action, 'valider');
  const v = B.voir(t0.id); assert.strictEqual(v.tache.etat, 'validee'); assert.deepStrictEqual(v.historique.map(h => h.action), ['ajouter', 'a-valider', 'finir', 'valider', 'validation-outil']);
});
t('livrable en attente de validation en un clic : le tri en lot ne le valide pas (W-326)', () => {
  const t0 = B.ajouter({ projet: 'utl', titre: 'Clips Tripo : retarget', demandeur: 'steve', destinataire: 'bravo', source: 'chat' });
  B.changer(t0.id, 'finir', 'bravo');
  const a = V.demander({ qui: 'bravo', souhait: t0.id, outil: 'catalogue', cible: CAM, texte: 'Clips Tripo' }, o);
  refus(() => B.trier({ id: t0.id, action: 'valider', qui: 'atelier', appareil: 'iPad' }), /attend sa validation en un clic/);
  assert.strictEqual(B.voir(t0.id).tache.etat, 'finie');
  assert.strictEqual(V.geste({ id: a.id, geste: 'valider' }, o).geste.base.action, 'valider'); // la carte, elle, valide
  assert.strictEqual(B.voir(t0.id).tache.etat, 'validee');
});
t('tâche liée déjà validée : le geste est noté, sans re-trier', () => {
  const a = V.demander({ qui: 'bravo', souhait: tCam.id, outil: 'catalogue', cible: CAM, texte: 'Greta v4 bis' }, o);
  const r = V.geste({ id: a.id, geste: 'valider' }, o);
  assert.deepStrictEqual([r.geste.base.action, r.geste.base.deja], ['noter', 'validee']);
  assert.ok(B.voir(tCam.id).historique.some(h => h.action === 'noter' && /Validé par Steve/.test(h.note)));
});
t('base en panne au milieu : geste refusé (503), rien écrit (même pas la tâche déjà ajoutée), la demande reste ouverte', () => {
  const a = V.demander({ qui: 'bravo', souhait: tCapy.id, outil: 'catalogue', cible: CAPY, texte: 'Capybara v2' }, o);
  const nb = B.liste({ etat: 'tout' }).length;
  const noter = B.noter; B.noter = () => { throw new Error('disque plein (test)'); }; // la tâche est ajoutée, puis la sous-ligne échoue
  try { const r = V.gerer('POST', '/api/validation/geste', null, { id: a.id, geste: 'modifier', note: 'Oreilles' }, Object.assign({ outil: 'catalogue' }, o)); assert.strictEqual(r.code, 503, JSON.stringify(r.json)); assert.match(r.json.erreur, /demande reste ouverte/); }
  finally { B.noter = noter; }
  assert.strictEqual(B.liste({ etat: 'tout' }).length, nb, 'une seule transaction');
  assert.ok(V.ouvertes(o).some(d => d.id === a.id));
});
t('plus de commande « importer » de l\'ancien registre', () => {
  const r = require('child_process').spawnSync(process.execPath, [path.join(__dirname, 'validation.js'), 'importer', '--json'], { env: process.env, encoding: 'utf8' });
  assert.notStrictEqual(r.status, 0, r.stdout);
});
t('Un correctif est une tâche même en pause, indisponible jusqu’au verdict', () => {
  const G = require('./genie.js'), O = require('./objets.js'), CAT = require('./catalogue.js');
  const dir = path.join(T,'cat','mon_objet');
  const ancien=process.env.GROK_CATALOGUE;
  process.env.GROK_CATALOGUE=path.dirname(dir);
  try {
    fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(path.join(dir,'fiche.json'), JSON.stringify({nom:'Néons',statut:'retenu'}));
    G.ecrireVitesse('pause',{par:'essai'});
    const c={outil:'Jukebox',nom:'Néons',chemin:dir,note:'Moins de basse',pour:'india',projet:'utl'};
    assert.strictEqual(CAT.listerArticles().length,1);
    const r=V.correctionVersBase(c);
    assert.strictEqual(r.resultat,'nouvelle');
    assert.strictEqual(V.correctionVersBase(c).id,r.id);
    assert.strictEqual(O.correctifs(dir)[O.cibleDe(dir)].length,1);
    const t=B.voir(r.id).tache;
    assert.deepStrictEqual([t.projet,t.role,t.demandeur,t.source],['utl','specialiste:india','steve','atelier']);
    assert.strictEqual(CAT.listerArticles().length,0);
    assert.strictEqual(CAT.listerArticles({inclureTraitement:true}).length,1);
    const autre=B.ajouter({titre:'Autre objet',source:'atelier',demandeur:'steve',projet:'utl'});
    assert.throws(()=>B.fusionner(r.id,autre.id,'steve','fusion'),/correction liée/);
    assert.throws(()=>O.annulerCorrectif({...r,outil:'Jukebox',cible:path.join(dir,'autre')}),/sans lien/);
    B.changer(r.id,'finir','steve','corrigé');
    assert.strictEqual(CAT.listerArticles().length,0);
    B.changer(r.id,'refuser','steve','encore trop fort');
    assert.strictEqual(CAT.listerArticles().length,0);
    B.changer(r.id,'finir','steve','corrigé');
    B.changer(r.id,'valider','steve');
    assert.strictEqual(CAT.listerArticles().length,1);
    refus(()=>V.correctionVersBase({...c,note:'  '}),/note/);
    fs.writeFileSync(path.join(dir,'fiche.json'),JSON.stringify({name:'Lamp',origin:'Fabrication'}));
    const demande=O.correctif({outil:'catalogue',cible:dir,note:'Jaune trop foncé'});
    const cible=B.voir(demande.id).tache;
    assert.strictEqual(cible.livrable,'fabrication');
    assert.strictEqual(cible.palier,'ouvrier');
    assert.strictEqual(cible.projet,'grok-engine');
    O.annulerCorrectif({...demande,outil:'catalogue'});
    assert.strictEqual(CAT.listerArticles().length,1);
  } finally {
    if (ancien===undefined) delete process.env.GROK_CATALOGUE; else process.env.GROK_CATALOGUE=ancien;
  }
});
t('aucun journal JSON de la wishlist écrit ; vraie base intacte', () => {
  assert.ok(!fs.existsSync(path.join(T, 'decisions-wishlist.json')));
  assert.deepStrictEqual(vrais.map(([n]) => [n, empreinte(path.join(VRAI, n))]), vrais);
});
t('cible hors de Jeux et du catalogue refusée, et non servie', () => {
  const hors = path.join(T, 'secret.png');
  fs.writeFileSync(hors, 'x');
  assert.strictEqual(V.resoudreCible(hors), null);
  assert.strictEqual(V.resoudreCible('Jeux/../' + path.basename(hors)), null);
  assert.strictEqual(V.resoudreCible(path.join('Outils', 'Workshop', 'noyau', 'validation.js')), null);
  refus(() => V.demander({ qui: 'bravo', souhait: 'HORS', outil: 'catalogue', cible: hors, texte: 'x' }, o), /introuvable/);
  assert.strictEqual(V.gerer('GET', '/api/validation/fichier', new URLSearchParams('id=VAL-HORS'), null, o).code, 404);
  const abs = V.resoudreCible(CAM);
  assert.ok(abs && abs.toLowerCase().endsWith('cameleon_v4.glb'));
  assert.strictEqual(V.resoudreCible(abs), abs);
  const bab = path.join(T, 'bab');
  const fichier = path.join(bab, 'catalogue', 'note.png');
  fs.mkdirSync(path.dirname(fichier), { recursive: true });
  fs.writeFileSync(fichier, 'x');
  const avant = process.env.GROK_DONNEES;
  process.env.GROK_DONNEES = bab;
  try { assert.strictEqual(V.resoudreCible(fichier), fs.realpathSync(fichier)); }
  finally { if (avant === undefined) delete process.env.GROK_DONNEES; else process.env.GROK_DONNEES = avant; }
});
console.log(ok + ' tests réussis · fichiers temporaires : ' + T);
B.fermer(); fs.rmSync(T, { recursive: true, force: true });
