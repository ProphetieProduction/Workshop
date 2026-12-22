// Finitions du Catalogue : file, copie de l'original, alléger / low poly / upscale (VRAI Blender sur un petit GLB généré), refus, rien hors du temp.
// Catalogue, dossiers et base TEMPORAIRES : le vrai Catalogue et la vraie taches.db ne sont jamais touchés.
//   node Workshop/Core/test-finitions.js
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { spawnSync } = require('child_process');

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'finitions-test-'));
const CATALOGUE = path.join(DIR, 'Catalog');
Object.assign(process.env, { GROK_CATALOGUE: CATALOGUE, GROK_HARDWARE_DIR: path.join(DIR, 'hardware'), GROK_DONNEES: path.join(DIR, 'donnees'), GROK_TACHES_DB: path.join(DIR, 'taches.db'), GROK_TACHES_EXPORT: path.join(DIR, 'taches-export.json'), GROK_TACHES_SANS_MD: '1' });
const F = require('./finitions.js');
const ET = require('./etats.js');

let ok = 0;
const cas = nom => { ok++; console.log('  ok  ' + nom); };
const fiche = d => JSON.parse(fs.readFileSync(path.join(d, 'fiche.json'), 'utf8'));
const article = (rel, id, finitions) => { const d = path.join(CATALOGUE, rel); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'fiche.json'), JSON.stringify({ id, nom: path.basename(rel), statut: 'a-valider', finitions })); return d; };
const dem = action => ({ date: '2026-11-28', action, etat: 'demandee' });

// GLB de test : sphère 5120 triangles, UV, matériau avec une texture 64x64 (générée par Blender, rien d'externe)
const GEN = path.join(DIR, 'generer.py');
fs.writeFileSync(GEN, `import bpy, sys
dst = sys.argv[sys.argv.index('--') + 1]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=5)
o = bpy.context.active_object
img = bpy.data.images.new('tex', 64, 64)
img.pixels = [0.8, 0.3, 0.1, 1.0] * (64 * 64)
img.pack()
m = bpy.data.materials.new('mat'); m.use_nodes = True
n = m.node_tree.nodes.new('ShaderNodeTexImage'); n.image = img
m.node_tree.links.new(n.outputs['Color'], m.node_tree.nodes['Principled BSDF'].inputs['Base Color'])
o.data.materials.append(m)
bpy.ops.export_scene.gltf(filepath=dst, export_format='GLB')
`);
const modeleTest = dst => { const r = spawnSync(F.blender(), ['-b', '--factory-startup', '--python', GEN, '--', dst], { encoding: 'utf8' }); assert.ok(fs.existsSync(dst), 'GLB de test non généré : ' + r.stdout.slice(-300) + r.stderr.slice(-300)); };
// lit un GLB : { triangles, uv, images: [[largeur, hauteur]] } (JSON du glTF + en-tête PNG des images intégrées)
function lireGlb(f) {
  const b = fs.readFileSync(f); const lj = b.readUInt32LE(12); const j = JSON.parse(b.slice(20, 20 + lj).toString('utf8'));
  const bin = b.slice(20 + lj + 8);
  let tri = 0, uv = true;
  for (const m of j.meshes) for (const p of m.primitives) { tri += j.accessors[p.indices].count / 3; if (p.attributes.TEXCOORD_0 === undefined) uv = false; }
  const images = (j.images || []).map(im => { const v = j.bufferViews[im.bufferView]; const d = bin.slice(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength); return [d.readUInt32BE(16), d.readUInt32BE(20)]; });
  const pbr = ((j.materials || [])[0] || {}).pbrMetallicRoughness || {};
  return { triangles: tri, uv, images, materiaux: (j.materials || []).length, metal: pbr.metallicFactor === undefined ? 1 : pbr.metallicFactor, rugosite: pbr.roughnessFactor === undefined ? 1 : pbr.roughnessFactor } /* glTF : valeur absente = 1 */;
}

const A1 = article('Objets/Lampadaire', 'OB-LAMP', [dem('Réduire la taille (alléger)')]);
const A2 = article('Objets/Benne', 'OB-BENNE', [dem('Low poly'), { date: '2026-11-27', action: 'Photoréaliste', etat: 'faite' }]);
const A3 = article('Objets/Chaise', 'OB-CHAISE', [dem('Monter la qualité (upscale)')]);
const A4 = article('Objets/Vase', 'OB-VASE', [dem('Photoréaliste')]);
const A5 = article('Objets/Fantome', 'OB-FANT', [dem('Low poly')]); // aucun modèle
const A6 = article('Objets/Bizarre', 'OB-BIZ', [dem('Frotter avec un chiffon')]);
const A7 = article('Objets/Calme', 'OB-CALME', []);
const RETEX = 'Retexturer (autre couleur ou matière)';
const A8 = article('Objets/Barrique', 'OB-BARR', [Object.assign(dem(RETEX), { precision: 'Je la veux en rouge, en métal' })]);
const A9 = article('Objets/Seau', 'OB-SEAU', [dem(RETEX)]); // sans couleur ni matière : refus clair
for (const d of [A1, A2, A3, A4, A8, A9]) modeleTest(path.join(d, 'modele.glb'));
const interrupted={etat:'en-cours',debut:'2000-01-01T00:00:00Z'};
assert.ok(F.demandee(interrupted));
assert.ok(!F.demandee({...interrupted,pid:process.pid}));
const avant = lireGlb(path.join(A1, 'modele.glb'));
assert.ok(avant.triangles > 4000 && avant.uv && avant.images[0][0] === 64, JSON.stringify(avant));

// --- liste officielle
const cles = F.COMMANDES.map(c => c.cle);
assert.deepStrictEqual(cles, ['upscale', 'alleger', 'photo', 'cartoon', 'peint', 'lowpoly', 'retexturer']);
assert.ok(F.COMMANDES.find(c => c.cle === 'retexturer').outil === 'retexturer', 'retexturer s’exécute (Blender)');
assert.strictEqual(F.commande('REDUIRE la taille (alleger)').cle, 'alleger'); assert.strictEqual(F.commande('inconnu'), null);
const html = fs.readFileSync(path.join(__dirname, '..', '..', 'Tools', 'Catalogue', 'TriCatalogue', 'index.html'), 'utf8');
for (const c of F.COMMANDES) assert.ok(!html.includes(c.libelle) && !html.includes(c.libelle.replace(/é/g, '&eacute;').replace(/è/g, '&egrave;').replace(/à/g, '&agrave;')), 'libellé en dur dans index.html : ' + c.libelle);
cas('commandes officielles : une seule liste (noyau/finitions.js), plus aucun libellé en dur dans index.html');

// --- file
let q = F.file();
assert.deepStrictEqual(q.map(x => x.id).sort(), ['OB-BARR', 'OB-BENNE', 'OB-BIZ', 'OB-CHAISE', 'OB-FANT', 'OB-LAMP', 'OB-SEAU', 'OB-VASE']);
assert.deepStrictEqual(q.find(x => x.id === 'OB-BENNE').demandes.map(d => d.commande), ['lowpoly'], 'la finition déjà faite n’est pas dans la file');
const sortie = []; assert.strictEqual(F.cli(['liste'], x => sortie.push(x)), 0); assert.ok(sortie.join('\n').includes('OB-LAMP'));
cas('liste : la file = les fiches avec une finition « demandee » (la déjà faite et l’article calme n’y sont pas)');

// --- alléger (vrai Blender), copie de l'original
const octets0 = fs.statSync(path.join(A1, 'modele.glb')).size;
let r = F.traiter('OB-LAMP');
assert.strictEqual(r.resultats[0].etat, ET.ETAT_FINITION.FAITE, JSON.stringify(r.resultats[0]));
const apres = lireGlb(path.join(A1, 'modele.glb'));
assert.ok(apres.triangles < avant.triangles * 0.6 && apres.triangles > avant.triangles * 0.3, 'triangles ' + avant.triangles + ' -> ' + apres.triangles);
assert.ok(apres.uv && apres.materiaux === 1 && apres.images.length === 1, 'UV et matériau gardés : ' + JSON.stringify(apres));
const orig = lireGlb(path.join(A1, 'original', 'modele.glb')); assert.strictEqual(orig.triangles, avant.triangles, 'la copie est l’original intact');
assert.strictEqual(fs.statSync(path.join(A1, 'original', 'modele.glb')).size, octets0);
let f = fiche(A1).finitions[0]; assert.strictEqual(f.etat, 'faite'); assert.ok(f.debut && f.fin && f.original[0] === 'original/modele.glb' && f.octets_apres > 0 && !fs.existsSync(path.join(A1, '.finition-en-cours.glb')));
assert.strictEqual(fiche(A1).nom, 'Lampadaire'); assert.strictEqual(fiche(A1).id, 'OB-LAMP');
assert.strictEqual(F.file().filter(x => x.id === 'OB-LAMP').length, 0, 'sortie de la file');
cas('alléger : vrai Blender (' + avant.triangles + ' -> ' + apres.triangles + ' triangles), UV et matériau gardés, original copié intact, fiche « faite »');

// --- copie idempotente : un 2e traitement ne réécrit pas l'original et repart de lui
const mtime = fs.statSync(path.join(A1, 'original', 'modele.glb')).mtimeMs;
const o = JSON.parse(fs.readFileSync(path.join(A1, 'fiche.json'), 'utf8')); o.finitions.push(dem('Réduire la taille (alléger)')); fs.writeFileSync(path.join(A1, 'fiche.json'), JSON.stringify(o));
F.traiter(A1, { ratio: 0.25 });
assert.strictEqual(fs.statSync(path.join(A1, 'original', 'modele.glb')).mtimeMs, mtime, 'copie jamais réécrite');
const apres2 = lireGlb(path.join(A1, 'modele.glb')); assert.ok(apres2.triangles < avant.triangles * 0.35, 'ratio surchargé 0.25 depuis l’original : ' + apres2.triangles);
assert.strictEqual(lireGlb(path.join(A1, 'original', 'modele.glb')).triangles, avant.triangles);
assert.deepStrictEqual(fiche(A1).finitions.map(x => x.etat), ['faite', 'faite']);
cas('copie de l’original idempotente (jamais réécrite) ; ratio surchargé (0.25) appliqué depuis l’original');

// --- low poly via le CLI, une seule demande
const lignes = []; assert.strictEqual(F.cli(['traiter', 'OB-BENNE', '--une'], x => lignes.push(x)), 0, lignes.join('|'));
const lp = lireGlb(path.join(A2, 'modele.glb')); assert.ok(lp.triangles < avant.triangles * 0.3 && lp.uv, 'low poly ' + lp.triangles);
assert.deepStrictEqual(fiche(A2).finitions.map(x => x.etat), ['faite', 'faite']);
assert.ok(lignes[0].startsWith('[faite] Low poly'));
cas('low poly (CLI) : ' + avant.triangles + ' -> ' + lp.triangles + ' triangles, UV gardés');

// --- upscale (vrai Blender ; Real-ESRGAN si l'exe est là, sinon interpolation)
r = F.traiter('OB-CHAISE'); assert.strictEqual(r.resultats[0].etat, 'faite', JSON.stringify(r.resultats[0]));
const up = lireGlb(path.join(A3, 'modele.glb')); assert.deepStrictEqual(up.images[0], [128, 128], JSON.stringify(up));
assert.deepStrictEqual(lireGlb(path.join(A3, 'original', 'modele.glb')).images[0], [64, 64]);
assert.strictEqual(up.triangles, avant.triangles, 'l’upscale ne touche pas au maillage');
const methodeAttendue = F.realesrgan() ? 'ia' : 'interpolation';
assert.strictEqual(r.resultats[0].details.methode, methodeAttendue, JSON.stringify(r.resultats[0].details));
assert.strictEqual(r.resultats[0].details.textures[0].methode, methodeAttendue);
assert.strictEqual(r.resultats[0].details.facteur, 2);
// outil présent mais inutilisable : repli interpolation, taille et original inchangés dans leur contrat
const broken = path.join(DIR, 'broken.exe'); fs.writeFileSync(broken, 'MZ');
const iaEnv = process.env.GROK_REALESRGAN; process.env.GROK_REALESRGAN = broken;
const o3b = fiche(A3); o3b.finitions.push(dem('Monter la qualité (upscale)')); fs.writeFileSync(path.join(A3, 'fiche.json'), JSON.stringify(o3b));
r = F.traiter('OB-CHAISE'); assert.strictEqual(r.resultats[0].etat, 'faite', JSON.stringify(r.resultats[0]));
assert.strictEqual(r.resultats[0].details.methode, 'interpolation', JSON.stringify(r.resultats[0].details));
assert.deepStrictEqual(lireGlb(path.join(A3, 'modele.glb')).images[0], [128, 128]);
assert.deepStrictEqual(lireGlb(path.join(A3, 'original', 'modele.glb')).images[0], [64, 64]);
if (iaEnv === undefined) delete process.env.GROK_REALESRGAN; else process.env.GROK_REALESRGAN = iaEnv;
cas('upscale : texture 64 -> 128 px (' + methodeAttendue + '), repli interpolation si l’outil échoue, maillage identique, original gardé');

// --- retexturer (T-000637) : couleur et matière lues dans la demande de Steve (champ « precision »), vrai Blender
assert.deepStrictEqual(F.lireRetexture('Je la veux en rouge, en métal'), { couleur: '#c62828', matiere: 'metal' });
assert.deepStrictEqual(F.lireRetexture('plutôt #1e56c8 et bois'), { couleur: '#1e56c8', matiere: 'bois' });
assert.deepStrictEqual(F.lireRetexture('une teinte jolie'), { couleur: null, matiere: null });
const avantR = lireGlb(path.join(A8, 'modele.glb'));
r = F.traiter(A8); const rr = r.resultats[0];
assert.strictEqual(rr.etat, 'faite', JSON.stringify(rr));
assert.deepStrictEqual([rr.details.couleur, rr.details.matiere], ['#c62828', 'metal']);
const mo = rr.details.textures[0].moyenne_rvb; assert.ok(mo[0] > mo[1] * 2 && mo[0] > mo[2] * 2, 'la texture est devenue rouge : ' + mo);
const apresR = lireGlb(path.join(A8, 'modele.glb'));
assert.strictEqual(apresR.metal, 1, 'matière métal'); assert.ok(apresR.rugosite < 0.4);
assert.strictEqual(apresR.triangles, avantR.triangles, 'le maillage est intact'); assert.deepStrictEqual(apresR.images[0], avantR.images[0]);
assert.ok(!fs.readFileSync(path.join(A8, 'modele.glb')).equals(fs.readFileSync(path.join(A8, 'original', 'modele.glb'))), 'le modèle a changé, l’original non');
assert.strictEqual(lireGlb(path.join(A8, 'original', 'modele.glb')).metal !== 1, true, 'original intact');
// CLI : --couleur et --matiere priment sur la demande ; sans rien : refus clair, modèle intact
const o8 = fiche(A8); o8.finitions.push(dem(RETEX)); fs.writeFileSync(path.join(A8, 'fiche.json'), JSON.stringify(o8));
const l8 = []; assert.strictEqual(F.cli(['traiter', 'OB-BARR', '--couleur', 'bleu', '--matiere', 'bois'], x => l8.push(x)), 0, l8.join('|'));
const d8 = fiche(A8).finitions[1].details; assert.deepStrictEqual([d8.couleur, d8.matiere], ['#1e56c8', 'bois']);
assert.ok(d8.textures[0].moyenne_rvb[2] > d8.textures[0].moyenne_rvb[0] * 2, 'bleu : ' + d8.textures[0].moyenne_rvb);
const h9 = fs.readFileSync(path.join(A9, 'modele.glb')); r = F.traiter(A9);
assert.strictEqual(r.resultats[0].etat, 'erreur'); assert.match(r.resultats[0].raison, /dis la couleur ou la matière/); assert.ok(fs.readFileSync(path.join(A9, 'modele.glb')).equals(h9), 'modèle intact');
const o9 = fiche(A9); o9.finitions.push(dem(RETEX)); fs.writeFileSync(path.join(A9, 'fiche.json'), JSON.stringify(o9));
r = F.traiter(A9, { couleur: 'chartreuse-fluo' }); assert.deepStrictEqual([r.resultats.length, r.resultats[0].etat], [1, 'erreur']); assert.match(r.resultats[0].raison, /couleur inconnue/); // la première demande de A9 est déjà en erreur : seule la nouvelle est traitée
cas('retexturer : couleur et matière lues dans la demande (« précision ») ou --couleur / --matiere ; texture recolorée, métal réglé, maillage et original intacts ; sans couleur ni matière ou couleur inconnue : refus clair');

// --- style non branché : original copié, erreur claire, modèle intact
const h0 = fs.readFileSync(path.join(A4, 'modele.glb')); r = F.traiter(A4);
assert.strictEqual(r.resultats[0].etat, 'erreur'); assert.match(r.resultats[0].raison, /^non disponible/);
assert.ok(fs.readFileSync(path.join(A4, 'modele.glb')).equals(h0), 'modèle intact'); assert.ok(fs.existsSync(path.join(A4, 'original', 'modele.glb')));
cas('style sans moteur (photoréaliste) : original copié, état erreur « non disponible », modèle intact');

// --- refus
assert.throws(() => F.traiter('OB-INCONNU'), /introuvable/);
assert.throws(() => F.traiter(DIR), /introuvable|refusé/);
const dehors = path.join(DIR, 'dehors'); fs.mkdirSync(dehors); fs.writeFileSync(path.join(dehors, 'fiche.json'), JSON.stringify({ finitions: [dem('Low poly')] }));
assert.throws(() => F.traiter(dehors), /pas dans le Catalogue/); assert.strictEqual(fiche(dehors).finitions[0].etat, 'demandee');
assert.throws(() => F.traiter('OB-BIZ'), /action inconnue/); assert.strictEqual(fiche(A6).finitions[0].etat, 'demandee', 'action inconnue : la demande reste intacte');
assert.throws(() => F.traiter('OB-CALME'), /aucune finition/);
r = F.traiter('OB-FANT'); assert.strictEqual(r.resultats[0].etat, 'erreur'); assert.match(r.resultats[0].raison, /aucun modèle/); assert.ok(!fs.existsSync(path.join(A5, 'original')));
const o4 = JSON.parse(fs.readFileSync(path.join(A3, 'fiche.json'), 'utf8')); o4.finitions.push(dem('Low poly')); fs.writeFileSync(path.join(A3, 'fiche.json'), JSON.stringify(o4));
r = F.traiter(A3, { ratio: 5 }); assert.strictEqual(r.resultats[0].etat, 'erreur'); assert.match(r.resultats[0].raison, /hors limites/);
assert.throws(() => F.cli(['danser']), /commande inconnue/); assert.throws(() => F.cli(['liste', '--partout']), /option inconnue/);
cas('refus : id/chemin inconnu, hors Catalogue, action inconnue (demande intacte), article sans modèle, ratio hors limites, commande/option inconnue');

// --- états officiels et rien hors du temp
assert.deepStrictEqual(ET.ETAT_FINITION.codes, ['demandee', 'en-cours', 'faite', 'erreur']);
for (const x of [A1, A2, A3, A4, A5, A6, A8, A9]) for (const e of fiche(x).finitions) assert.ok(ET.ETAT_FINITION.connu(e.etat), 'état officiel : ' + e.etat);
assert.ok(path.resolve(CATALOGUE).startsWith(os.tmpdir()) && !fs.existsSync(path.join(DIR, 'taches.db')), 'aucune base touchée');
cas('états = etats.js (ETAT_FINITION) ; tout est resté dans le dossier temporaire, aucune base touchée');

fs.rmSync(DIR, { recursive: true, force: true });
console.log(ok + ' cas OK');