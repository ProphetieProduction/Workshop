// node test-tissu.mjs [--tous] : vêtements en mouvement sur les vrais rigs, sans rendu.
import { existsSync, readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import * as THREE from '../../../../Workshop/Core/visionneuse/three/lib/three.core.min.js';
import { GLTFLoader } from '../../../../Workshop/Core/visionneuse/three/addons/loaders/GLTFLoader.js';
import { FBXLoader } from '../../../../Workshop/Core/visionneuse/three/addons/loaders/FBXLoader.js';
import { HAUTEURS } from './jeu.mjs';
import { creerTissu } from './tissu.mjs';
import { creerAssise } from './assise.mjs';
import { creerFauteuil, MEUBLES } from './salle.mjs';

globalThis.self = globalThis.window = globalThis;
await import('../../../../Workshop/Core/visionneuse/visionneuse-client.js');
const V = globalThis.VISIONNEUSE;
const fichier = chemin => new URL('../../../../' + chemin, import.meta.url);
const lire = chemin => new Uint8Array(readFileSync(fichier(chemin))).buffer;
const glb = async chemin => (await new GLTFLoader().register(() => ({
  name: 'sansTextures', loadTexture: () => Promise.resolve(null),
})).parseAsync(lire(chemin), '')).scene;
const siege = { x: 0, z: 0, yaw: 0.45, assise: creerFauteuil(THREE, await glb(MEUBLES.fauteuil)).assise };

async function verifier(nom) {
  const base = 'Catalog/Characters/Body/Base/';
  const groupe = ['Humans', 'Races', 'Robots'].find(g => existsSync(fichier(base + g + '/' + nom)));
  const dossier = base + groupe + '/' + nom + '/';
  const modele = await glb(dossier + 'Body/Game-ready UE5/' + nom + '_rig_UE5.glb');
  let peau;
  modele.traverse(o => { if (o.isSkinnedMesh && !peau) peau = o; });
  peau.skeleton.pose();
  modele.updateMatrixWorld(true);
  const boite = new THREE.Box3().setFromObject(modele), clips = {};
  for (const cle of ['idle', 'walk', 'run', 'sit']) {
    const src = new FBXLoader().parse(lire(dossier + 'Animations/' + cle + '.fbx'), '');
    V.garderRepos(src);
    clips[cle] = V.adapterClip(THREE, src, src.animations[0], modele, true);
  }
  const hauteur = HAUTEURS[nom], racine = new THREE.Group();
  modele.scale.setScalar(hauteur / (boite.max.y - boite.min.y));
  modele.position.y = -boite.min.y * modele.scale.y;
  racine.add(modele);
  const perso = { modele, racine, peau, hauteur, clips };
  const mixer = new THREE.AnimationMixer(modele);
  mixer.clipAction(clips.idle).play();
  mixer.update(0.1);
  const tissu = creerTissu(THREE, perso);
  const cape = racine.getObjectByName('Short cape');
  const geo = cape.geometry, pos = geo.attributes.position;
  const colonnes = geo.parameters.widthSegments + 1, centre = (colonnes - 1) / 2;
  const sommet = i => new THREE.Vector3().fromBufferAttribute(pos, i);
  const pose = () => peau.skeleton.bones.flatMap(b => [...b.position, ...b.quaternion]);
  const epaule = cote => racine.worldToLocal(peau.skeleton.getBoneByName('upperarm_' + cote).getWorldPosition(new THREE.Vector3()));
  const retard = () => sommet(centre).z - sommet(pos.count - 1 - centre).z;
  const repos = retard();
  let course = -Infinity;
  for (const cle of ['walk', 'run', 'sit']) {
    mixer.stopAllAction();
    mixer.clipAction(clips[cle]).play();
    const assis = cle === 'sit';
    const plan = assis && creerAssise(THREE, perso, siege);
    for (let f = 0; f < 45; f++) {
      const dt = [1 / 30, 1 / 60, 1 / 90][f % 3];
      mixer.update(dt);
      if (assis) {
        racine.position.set(plan.x, plan.y, plan.z);
        racine.rotation.y = siege.yaw;
        plan.appliquer(1, 0);
      } else {
        racine.rotation.y += f < 8 ? 0.12 : 0;
        racine.translateZ(dt * hauteur / 1.8 * (cle === 'walk' ? 1.5 : 4.5));
      }
      const avant = pose();
      tissu.appliquer(dt, assis ? siege.assise.hauteur : undefined);
      assert.deepEqual(pose(), avant);
      const couture = epaule('l').lerp(epaule('r'), 0.5);
      assert.ok(Math.abs(sommet(centre).y - couture.y - hauteur * 0.031) < 1e-5, nom + ' attache');
      for (let i = 0; i < pos.count; i++) {
        const v = sommet(i);
        assert.ok(Number.isFinite(v.lengthSq()), nom + ' instabilité');
        if (i >= colonnes) assert.ok(v.distanceTo(sommet(i - colonnes)) < 0.095 * hauteur, nom + ' étirement ' + cle);
        if (assis) assert.ok(v.y + racine.position.y >= siege.assise.hauteur, nom + ' traversée du fauteuil');
      }
      if (f % 15 === 0) {
        // Comparer à la peau animée, y compris les sommets ignorés par le solveur.
        const inverse = racine.matrixWorld.clone().invert().multiply(peau.matrixWorld);
        const { skinIndex, position } = peau.geometry.attributes, point = new THREE.Vector3();
        const controles = [];
        for (let i = centre; i < pos.count; i += 3 * colonnes) {
          for (const j of [-4, 0, 4]) controles.push(sommet(i + j));
        }
        let nb = 0, penetration = -Infinity;
        for (let i = 0; i < position.count; i++) {
          if (!/^(pelvis|spine|clavicle|neck)/.test(peau.skeleton.bones[skinIndex.getX(i)].name)) continue;
          peau.getVertexPosition(i, point).applyMatrix4(inverse);
          for (const v of controles) {
            if ((point.x - v.x) ** 2 + (point.y - v.y) ** 2 > (hauteur * 0.006) ** 2) continue;
            penetration = Math.max(penetration, v.z - point.z);
            nb++;
          }
        }
        assert.ok(nb > 0 && penetration <= 0, nom + ' traversée dos ' + cle + ' ' + f + ' ' + penetration);
      }
      if (cle === 'run') course = Math.max(course, retard());
      if (assis) plan.restaurer();
    }
  }
  assert.ok(course > repos + hauteur * 0.05, nom + ' inertie');
  const avant = pos.array.slice();
  tissu.appliquer(0);
  assert.deepEqual(pos.array, avant);
  let liberes = 0;
  for (const o of [geo, cape.material, cape.material.map]) o.addEventListener('dispose', () => liberes++);
  tissu.detruire();
  tissu.detruire();
  assert.equal(liberes, 3);
  assert.equal(racine.getObjectByName('Short cape'), undefined);
  console.log('OK · ' + nom);
}

const noms = process.argv.includes('--tous') ? Object.keys(HAUTEURS) : ['Homme-base', 'Femme-base', 'Homme-hobbit', 'Homme-troll', 'Atlas'];
for (const nom of noms) await verifier(nom);
