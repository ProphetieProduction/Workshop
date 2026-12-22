// Test du module Perfect Motion : clips (index.json, paquets bruts), enregistrer « sous » (nouvelle retouche, originale intacte) et
// « remplacer » (originale déplacée aux Archives, marquée éliminée et « remplacée par » au Catalogue ; jamais effacée).
// Animations et Archives d'essai dans %TEMP% ; le vrai Catalogue n'est jamais écrit.   node Tools/Characters/PerfectMotion/test-module.js
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const ENGINE = path.resolve(__dirname, '..', '..', '..');
const VRAIE = path.join(ENGINE, 'Catalog', 'Characters', 'Animations', 'Library', 'fiche.json');
const empreinte = f => { try { return crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex'); } catch (e) { return 'absent'; } };
const avant = empreinte(VRAIE);
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'test-perfectmotion-'));
const ANIM = path.join(DIR, 'Animations'), UE5 = path.join(ANIM, 'UE5'), BRUT = path.join(ANIM, 'Pack brut'), ARCH = path.join(DIR, 'Archives');
fs.mkdirSync(path.join(UE5, 'Tripo'), { recursive: true }); fs.mkdirSync(BRUT, { recursive: true });
fs.writeFileSync(path.join(UE5, 'fiche.json'), JSON.stringify({ nom: 'Animations UE5', jeux: {} }, null, 2));
fs.writeFileSync(path.join(UE5, 'index.json'), JSON.stringify({ clips: [{ clip: 'walk', source: 'Tripo', fichier: 'Tripo/walk.fbx' }, { clip: 'run', source: 'Tripo', fichier: 'Tripo/run.fbx' }, { clip: 'perdu', source: 'Tripo', fichier: 'Tripo/perdu.fbx' }] }));
for (const f of ['walk.fbx', 'run.fbx']) fs.writeFileSync(path.join(UE5, 'Tripo', f), 'x');
fs.writeFileSync(path.join(BRUT, 'fiche.json'), '{"nom":"Pack brut"}'); fs.writeFileSync(path.join(BRUT, 'tout.fbx'), 'x');
Object.assign(process.env, { PERFECTMOTION_ANIMATIONS: ANIM, PERFECTMOTION_ARCHIVES: ARCH });
const M = require('./module.js');
const chunk=JSON.stringify({asset:{version:'2.0'},nodes:[{name:'pelvis'}],buffers:[{byteLength:32}],
  bufferViews:[{buffer:0,byteLength:8},{buffer:0,byteOffset:8,byteLength:24}],
  accessors:[{bufferView:0,componentType:5126,count:2,type:'SCALAR'},{bufferView:1,componentType:5126,count:2,type:'VEC3'}],
  animations:[{samplers:[{input:0,output:1}],channels:[{sampler:0,target:{node:0,path:'translation'}}]}]});
const json=Buffer.from(chunk.padEnd(Math.ceil(chunk.length/4)*4));
const ints=(...n)=>Buffer.from(new Uint32Array(n).buffer);
const glb=Buffer.concat([Buffer.from('glTF'),ints(2,60+json.length,json.length),Buffer.from('JSON'),json,
  ints(32,0x004e4942),Buffer.from(new Float32Array([0,1,0,0,0,0,1,0]).buffer)]).toString('base64');
const MODELE = 'Catalog/Characters/Crowd/Humans/Homme-base/Essais/v2/Homme-base_rig_UE5.glb';
let ok = 0; const cas = n => { ok++; console.log('ok   ' + n); };
try {
  // Les dossiers Body/Base n'ont ni index.json ni dépendance à l'ancien dossier Animations.
  const modeleBase = 'Catalog/Characters/Body/Base/Humans/Homme-base/Body/Game-ready UE5/Homme-base_rig_UE5.glb';
  const source = 'Body/Base/Humans/Homme-base/Animations/dance_01.fbx';
  const chemin = path.join(DIR, source);
  for (const nom of ['Homme-base', 'Femme-base']) {
    const dir = path.join(DIR, 'Body/Base/Humans', nom);
    fs.mkdirSync(path.join(dir, 'Animations'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'fiche.json'), '{}');
    fs.writeFileSync(path.join(dir, 'Animations/dance_01.fbx'), 'FBX ' + nom);
  }
  process.env.PERFECTMOTION_ANIMATIONS = path.join(DIR, 'absent');
  const base = M.clips().clips;
  assert.deepStrictEqual(base.map(c => c.corps).sort(), ['Femme-base', 'Homme-base']);
  assert.strictEqual(base.find(c => c.id === source).nom, 'dance_01');
  assert.strictEqual(path.resolve(ENGINE, base.find(c => c.id === source).chemin), chemin);
  assert.throws(()=>M.enregistrer({source,modele:modeleBase,mode:'remplacer',base64:Buffer.concat([Buffer.from('glTF'),Buffer.alloc(40)]).toString('base64')}),e=>e.statut===400);
  const options = { source, modele: modeleBase, base64: glb, nom: 'dance_01', mode: 'remplacer' };
  assert.throws(() => M.enregistrer({ ...options, source: 'Body/Base/../fiche.json' }), e => e.statut === 404);
  assert.throws(() => M.enregistrer({ ...options, mode: 'sous' }), e => e.statut === 409);
  const variante = M.enregistrer({ ...options, mode: 'sous', nom: 'Dance test' });
  assert.ok(M.clips().clips.some(c => c.id === variante.id && c.nom === 'Dance_test' && c.corps === 'Homme-base'));
  assert.ok(M.clips().clips.some(c => c.id === source));
  const remp = M.enregistrer(options);
  assert.strictEqual(fs.readFileSync(path.resolve(ENGINE, remp.originale), 'utf8'), 'FBX Homme-base');
  assert.strictEqual(fs.readFileSync(chemin, 'utf8'), 'FBX Homme-base');
  const dossier = path.join(process.env.PERFECTMOTION_ANIMATIONS, 'Retouches');
  const tri = require('../../../Workshop/Core/clips.js');
  tri.poserStatutClip(dossier, 'Homme-base/dance_01.glb', 'retenu', 'test');
  const suivant = M.enregistrer({ ...options, source: remp.id });
  const remplacee = M.clips().clips.find(c => c.id === suivant.id);
  assert.strictEqual(remplacee.remplace, source);
  assert.strictEqual(remplacee.depuis, base.find(c => c.id === source).chemin);
  assert.strictEqual(remplacee.statut, 'a-valider');
  assert.ok(fs.existsSync(path.resolve(ENGINE, suivant.archivee)));
  const danses = M.clips().clips.filter(c => c.nom === 'dance_01');
  assert.strictEqual(danses.length, 2);
  assert.strictEqual(danses.find(c => c.corps === 'Homme-base').id, remp.id);
  assert.strictEqual(danses.find(c => c.corps === 'Femme-base').source, 'Tripo');
  tri.poserStatutClip(dossier, 'Homme-base/dance_01.glb', 'elimine', 'test');
  assert.ok(M.clips().clips.some(c => c.id === source), 'si le GLB est rejeté, le FBX reste disponible');
  cas('Body/Base sans bibliothèque, variantes et remplacements successifs isolés par corps, FBX préservé');
  process.env.PERFECTMOTION_ANIMATIONS = ANIM;
  const r = M.clips();
  assert.deepStrictEqual(r.clips.filter(c => c.article === 'UE5').map(c => c.id), ['UE5/Tripo/walk.fbx', 'UE5/Tripo/run.fbx']);
  assert.ok(r.articles.find(a => a.article === 'Pack brut').brut);
  cas('clips depuis index.json (fichier absent ignoré) ; paquet brut compté, pas listé');

  let s = M.enregistrer({ source: 'UE5/Tripo/walk.fbx', nom: 'walk genou', mode: 'sous', modele: MODELE, base64: glb, duree: 1.2 });
  assert.strictEqual(s.mode, 'sous'); assert.ok(/Retouches\/Homme-base\/walk_genou\.glb$/.test(s.chemin), s.chemin);
  assert.ok(fs.existsSync(path.join(UE5, 'Tripo', 'walk.fbx')), 'l’originale ne bouge pas');
  const ix = JSON.parse(fs.readFileSync(path.join(ANIM, 'Retouches', 'index.json'), 'utf8'));
  assert.strictEqual(ix.clips[0].fichier, 'Homme-base/walk_genou.glb'); assert.ok(fs.existsSync(path.join(ANIM, 'Retouches', 'fiche.json')));
  assert.ok(M.clips().clips.some(c => c.id === 'Retouches/Homme-base/walk_genou.glb'), 'la retouche est un clip comme les autres (le Catalogue la voit)');
  assert.throws(() => M.enregistrer({ source: 'UE5/Tripo/walk.fbx', nom: 'walk genou', mode: 'sous', modele: MODELE, base64: glb }), /existe déjà|already exists/);
  assert.throws(() => M.enregistrer({ source: 'UE5/Tripo/walk.fbx', nom: 'x', mode: 'sous', modele: MODELE, base64: Buffer.from('pas un glb').toString('base64') }), /pas un \.glb|not a \.glb/);
  cas('Enregistrer sous : nouvelle retouche dans Retouches/<Modèle>/ (dossier du modèle, pas son fichier), index tenu ; même nom refusé ; pas un .glb refusé');

  s = M.enregistrer({ source: 'UE5/Tripo/run.fbx', nom: 'run', mode: 'remplacer', modele: MODELE, base64: glb });
  assert.ok(!fs.existsSync(path.join(UE5, 'Tripo', 'run.fbx')), 'l’originale a quitté le Catalogue');
  assert.ok(s.originale && fs.existsSync(path.join(ENGINE, ...s.originale.split('/'))), 'elle est aux Archives');
  const f = JSON.parse(fs.readFileSync(path.join(UE5, 'fiche.json'), 'utf8'));
  assert.strictEqual(f.clips['Tripo/run.fbx'].statut, 'elimine'); assert.strictEqual(f.clips['Tripo/run.fbx'].remplace_par, s.chemin);
  assert.ok(!M.clips().clips.some(c => c.id === 'UE5/Tripo/run.fbx'));
  cas('Enregistrer (remplacer) : l’originale va aux Archives (jamais effacée), éliminée et « remplacée par » au Catalogue');
} catch (e) { console.error('ÉCHEC : ', e); process.exitCode = 1; }
finally {
  assert.strictEqual(empreinte(VRAIE), avant, 'la vraie fiche UE5 ne doit pas bouger');
  if (!process.exitCode) console.log('ok   vraie fiche Catalog/Characters/Animations/Library intacte\n' + (ok + 1) + ' cas ok');
}
