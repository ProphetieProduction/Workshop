// node test-visage.mjs [--catalog] : modèles locaux en lecture seule, sans navigateur.
import assert from 'node:assert/strict';
import * as THREE from '../../../../Workshop/Core/visionneuse/three/lib/three.module.min.js';
import { creerVisage } from './visage.mjs';

function verifierRepli(perso) {
  const v = creerVisage(THREE, perso), g = perso?.peau?.geometry;
  assert.equal(v.disponible, false);
  v.appliquer(1, 'smile', 1); v.retirer(); v.detruire();
  assert.equal(v.centre(), null);
  assert.equal(v.avant(), null);
  assert.equal(perso?.peau?.geometry, g);
}
verifierRepli(null);
verifierRepli({ article: 'Homme-base', peau: new THREE.SkinnedMesh() });

// Surface artificielle échantillonnée devant la tête, avec le nombre de
// sommets attendu. Le reste est hors des zones d'influence.
function mannequin() {
  const modele = new THREE.Group(), geometrie = new THREE.BufferGeometry();
  const os = new THREE.Bone(); os.name = 'head';
  const p = new THREE.Float32BufferAttribute(new Float32Array(19516 * 3), 3);
  const poids = new THREE.Float32BufferAttribute(new Float32Array(p.count * 4), 4);
  let i = 0;
  for (let y = 840; y < 940; y += 2) for (let x = -46; x <= 46; x += 2) {
    p.setXYZ(i, x / 1000, y / 1000, 0.063); poids.setX(i++, 1);
  }
  geometrie.setAttribute('position', p);
  geometrie.setAttribute('skinWeight', poids);
  geometrie.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(p.count * 4), 4));
  const peau = new THREE.SkinnedMesh(geometrie, new THREE.MeshStandardMaterial());
  modele.add(peau, os); peau.bind(new THREE.Skeleton([os]));
  return { article: 'Homme-base', modele, peau };
}

function verifier(perso) {
  const { peau, article } = perso, geomet = peau.geometry, materiau = peau.material;
  const p = geomet.attributes.position, initial = p.array.slice();
  const v = creerVisage(THREE, perso);
  assert.ok(v.disponible, article);
  const debut = v.centre(), avant = v.avant();
  assert.ok(debut.toArray().every(Number.isFinite) && Math.abs(avant.length() - 1) < 1e-6);
  function deplacement(dt, expression, voix) {
    v.retirer();
    assert.equal(peau.geometry, geomet); assert.equal(peau.material, materiau);
    v.appliquer(dt, expression, voix);
    const c = peau.geometry.attributes.position;
    let min = 0, max = 0, n = 0;
    for (let i = 0; i < p.count; i++) {
      const dy = c.getY(i) - p.getY(i);
      assert.ok(Number.isFinite(dy) && Math.abs(dy) < 0.014, article);
      if (dy === 0) continue;
      assert.ok(p.getY(i) > 0.81 && Math.abs(p.getX(i)) < 0.07);
      min = Math.min(min, dy); max = Math.max(max, dy); n++;
    }
    assert.ok(debut.distanceTo(v.centre()) < 1e-7 && avant.distanceTo(v.avant()) < 1e-7);
    return { min, max, n };
  }
  assert.equal(deplacement(1, 'neutral', 0).n, 0);
  const clignement = deplacement(0.87, 'neutral', 0);
  assert.ok(clignement.n > 8 && clignement.min < -0.002 && clignement.max > 0.001, article);
  assert.equal(deplacement(0.18, 'neutral', 0).n, 0);
  assert.ok(deplacement(1, 'smile', 0).max > 0.0035, article);
  assert.ok(deplacement(1, 'angry', 0).min < -0.002, article);
  const faible = deplacement(1, 'neutral', 0.23), fort = deplacement(0.16, 'neutral', 1);
  assert.ok(fort.min < -0.006 && fort.min < faible.min * 2, article);
  const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
  peau.material.onBeforeCompile(shader);
  assert.ok(shader.uniforms.pmVoix.value.x > 0.9);
  assert.match(shader.vertexShader, /pmLocal = position/);
  assert.match(shader.fragmentShader, /vec3 levres/);
  assert.equal(deplacement(1, 'neutral', Number.NaN).n, 0);
  v.appliquer(0.3, 'smile', 1);
  v.detruire(); v.appliquer(1, 'smile', 1); v.detruire();
  assert.equal(v.disponible, false);
  assert.equal(peau.geometry, geomet); assert.equal(peau.material, materiau);
  assert.deepEqual(p.array, initial);
}

const essai = mannequin();
verifier(essai);
verifierRepli({ ...essai, article: 'Atlas' });
essai.peau.geometry.attributes.position.array.fill(0);
verifierRepli(essai);
console.log('OK · smile, brows, blink, speech amplitude, stable camera, restoration and unsupported rigs');

if (process.argv.includes('--catalog')) {
  const { readFileSync } = await import('node:fs');
  const { GLTFLoader } = await import('../../../../Workshop/Core/visionneuse/three/addons/loaders/GLTFLoader.js');
  const { FBXLoader } = await import('../../../../Workshop/Core/visionneuse/three/addons/loaders/FBXLoader.js');
  const { default: { modeles } } = await import('../../../../Workshop/Core/visionneuse/visionneuse.js');
  const { default: { VISIONNEUSE: V } } = await import('../../../../Workshop/Core/visionneuse/visionneuse-client.js');
  globalThis.self = globalThis;
  globalThis.createImageBitmap = async () => ({ width: 1, height: 1 });
  const lire = chemin => new Uint8Array(readFileSync(new URL('../../../../' + chemin, import.meta.url))).buffer;
  let n = 0, autres = 0;
  for (const { article, chemin } of modeles()) {
    const { scene: modele } = await new GLTFLoader().parseAsync(lire(chemin), '');
    let peau;
    modele.traverse(x => { if (x.isSkinnedMesh && !peau) peau = x; });
    const perso = { article, modele, peau };
    if (!chemin.includes('/Base/Humans/')) { verifierRepli(perso); autres++; continue; }
    const fichier = chemin.split('/Body/Game-ready UE5/')[0] + '/Animations/walk.fbx';
    const fbx = new FBXLoader().parse(lire(fichier), '');
    V.garderRepos(fbx);
    const action = V.adapterClip(THREE, fbx, fbx.animations[0], modele, true);
    const mix = new THREE.AnimationMixer(modele);
    mix.clipAction(action).play(); mix.setTime(0.26);
    modele.scale.setScalar(1.72); modele.position.set(-2, 0.04, 3); modele.rotation.y = 0.83;
    verifier(perso);
    const v = creerVisage(THREE, perso);
    const depart = v.centre();
    modele.position.x += 1;
    assert.ok(Math.abs(v.centre().x - depart.x - 1) < 1e-5, article);
    v.detruire(); mix.stopAllAction(); n++;
  }
  assert.ok(n >= 2 && autres >= 2);
  console.log('OK · ' + n + ' animated human bodies, ' + autres + ' unsupported bodies unchanged');
}
