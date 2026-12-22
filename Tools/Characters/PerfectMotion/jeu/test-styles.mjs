// node test-styles.mjs [--catalog]   (les GLB et FBX sont locaux et facultatifs)
import assert from 'node:assert/strict';
import * as THREE from '../../../../Workshop/Core/visionneuse/three/lib/three.core.min.js';
import { creerStyles, STYLES } from './styles.mjs';

function os(parent, nom, x, y, z) {
  const b = new THREE.Bone();
  b.name = nom; b.position.set(x, y, z); parent.add(b);
  return b;
}
const racine = new THREE.Group(), modele = new THREE.Group();
racine.add(modele);
const bassin = os(modele, 'pelvis', 0, 1, 0);
const dos = os(bassin, 'spine_01', 0, 0.1, 0);
const tete = os(dos, 'head', 0, 0.5, 0);
bassin.rotation.y = 1.3; dos.rotation.y = -1.3;
const style = creerStyles(THREE, modele);
const action = { time: 0.25, getClip: () => ({ duration: 1 }) };
const position = b => b.getWorldPosition(new THREE.Vector3());
const initial = dos.quaternion.clone();
function image(cle, id, dt = 1 / 60) {
  style.retirer();
  assert.deepEqual(dos.quaternion.toArray(), initial.toArray());
  style.appliquer(cle, id, action, dt);
  return position(tete);
}

for (const cle of ['idle', 'sit', 'geste', 'jump_air']) assert.equal(image(cle, 'old').z, 0);
assert.equal(image('walk', 'neutral').z, 0);
const debut = image('walk', 'old').z;
const stable = image('walk', 'old', 1).z;
assert.ok(debut > 0 && debut < stable);
for (let i = 0; i < 300; i++) assert.ok(Math.abs(image('walk', 'old').z - stable) < 1e-7);
racine.rotation.y = Math.PI / 2;
assert.ok(Math.abs(image('walk', 'old').x - stable) < 1e-7);
racine.rotation.y = 0;
assert.ok(image('walk', 'neutral').z < stable);
assert.equal(image('walk', 'neutral', 1).z, 0);
assert.ok(image('run', 'drunk', 1).x < 0);
action.time = 0.75;
assert.ok(image('run', 'drunk', 1).x > 0);
assert.equal(image('idle', 'drunk', 1).x, 0);
console.log('OK · partial rig, heading, transitions, balance, no accumulation, exact restoration');

if (process.argv.includes('--catalog')) {
  const { readFileSync, readdirSync, existsSync } = await import('node:fs');
  const { FBXLoader } = await import('../../../../Workshop/Core/visionneuse/three/addons/loaders/FBXLoader.js');
  const { GLTFLoader } = await import('../../../../Workshop/Core/visionneuse/three/addons/loaders/GLTFLoader.js');
  const { default: { VISIONNEUSE: V } } = await import('../../../../Workshop/Core/visionneuse/visionneuse-client.js');
  // Le test lit le squelette et le maillage sans décoder les textures dans Node.
  globalThis.self = globalThis;
  globalThis.createImageBitmap = async () => ({ width: 1, height: 1 });
  const base = new URL('../../../../Catalog/Characters/Body/Base/', import.meta.url);
  let n = 0;
  for (const groupe of ['Humans', 'Races', 'Robots']) {
    for (const nom of readdirSync(new URL(groupe + '/', base))) {
      const chemin = f => new URL(groupe + '/' + nom + '/' + f, base);
      if (!existsSync(chemin('Animations/walk.fbx'))) continue;
      const glb = readFileSync(chemin('Body/Game-ready UE5/' + nom + '_rig_UE5.glb'));
      const { scene } = await new GLTFLoader().parseAsync(glb.buffer, '');
      const point = nom => position(scene.getObjectByName(nom));
      for (const cle of ['walk', 'run']) {
        const fbx = new FBXLoader().parse(readFileSync(chemin('Animations/' + cle + '.fbx')).buffer, '');
        V.garderRepos(fbx);
        const clip = V.adapterClip(THREE, fbx, fbx.animations[0], scene, true);
        const mixer = new THREE.AnimationMixer(scene), a = mixer.clipAction(clip).play();
        for (const { id } of STYLES) {
          const rendu = creerStyles(THREE, scene);
          let ecart = 0;
          for (let i = 0; i < 30; i++) {
            mixer.setTime(clip.duration * i / 30);
            const gauche = point('foot_l'), droite = point('foot_r'), main = point('hand_l'), tete = point('head');
            rendu.appliquer(cle, id, a, clip.duration / 30);
            assert.ok(point('foot_l').equals(gauche) && point('foot_r').equals(droite));
            ecart = Math.max(ecart, Math.min(main.distanceTo(point('hand_l')), tete.distanceTo(point('head'))));
            rendu.retirer();
            assert.ok(point('head').equals(tete) && point('hand_l').equals(main));
          }
          assert.ok(id === 'neutral' ? ecart === 0 : ecart > 0.005, nom + ' ' + cle + ' ' + id);
        }
        mixer.stopAllAction();
      }
      n++;
    }
  }
  assert.ok(n >= 2);
  console.log('OK · ' + n + ' bodies × walk/run × ' + STYLES.length + ' styles × 30 samples');
}
