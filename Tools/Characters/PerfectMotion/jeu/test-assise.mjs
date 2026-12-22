// node test-assise.mjs [--tous] [--dense] — test CPU avec le catalogue local de Perfect Motion.
import { readFileSync, existsSync } from 'node:fs';
import assert from 'node:assert/strict';
import * as THREE from '../../../../Workshop/Core/visionneuse/three/lib/three.module.min.js';
import { GLTFLoader } from '../../../../Workshop/Core/visionneuse/three/addons/loaders/GLTFLoader.js';
import { FBXLoader } from '../../../../Workshop/Core/visionneuse/three/addons/loaders/FBXLoader.js';
import { HAUTEURS } from './jeu.mjs';
import { MEUBLES, creerFauteuil } from './salle.mjs';
import { creerAppui, creerCouches } from './couches.mjs';
import { creerAssise } from './assise.mjs';

globalThis.self = globalThis.window = globalThis;
await import('../../../../Workshop/Core/visionneuse/visionneuse-client.js');
const V = globalThis.VISIONNEUSE;
const fichier = chemin => new URL('../../../../' + chemin, import.meta.url);
const lire = chemin => new Uint8Array(readFileSync(fichier(chemin))).buffer;
const glb = async chemin => (await new GLTFLoader().register(() => ({
  name: 'sansTextures', loadTexture: () => Promise.resolve(null),
})).parseAsync(lire(chemin), '')).scene;

async function personnage(nom) {
  const base = 'Catalog/Characters/Body/Base/';
  const groupe = ['Humans', 'Races', 'Robots'].find(g => existsSync(fichier(base + g + '/' + nom)));
  const dossier = base + groupe + '/' + nom + '/';
  const modele = await glb(dossier + 'Body/Game-ready UE5/' + nom + '_rig_UE5.glb');
  let peau;
  modele.traverse(o => { if (o.isSkinnedMesh && !peau) peau = o; });
  peau.skeleton.pose();
  modele.updateMatrixWorld(true);
  const boite = new THREE.Box3().setFromObject(modele), clips = {};
  for (const cle of ['idle', 'sit']) {
    const source = new FBXLoader().parse(lire(dossier + 'Animations/' + cle + '.fbx'), '');
    V.garderRepos(source);
    clips[cle] = V.adapterClip(THREE, source, source.animations[0], modele, true);
  }
  modele.scale.setScalar(HAUTEURS[nom] / (boite.max.y - boite.min.y));
  modele.position.y = -boite.min.y * modele.scale.y;
  const racine = new THREE.Group();
  racine.add(modele);
  return { racine, modele, peau, clips };
}

const echantillons = process.argv.includes('--dense') ? 173 : 8;
const sol = 0.15, x = 3, z = -4, yaw = 1.2;
const avant = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
const depart = new THREE.Vector3(x, sol, z).addScaledVector(avant, 0.69);
const sommet = new THREE.Vector3();
function contacts(peau, assise) {
  const { position, skinIndex } = peau.geometry.attributes;
  let minimum = Infinity, appui = Infinity, marge = Infinity;
  for (let i = 0; i < position.count; i++) {
    peau.getVertexPosition(i, sommet).applyMatrix4(peau.matrixWorld);
    const hauteur = sommet.y - sol;
    const profondeur = (sommet.x - x) * avant.x + (sommet.z - z) * avant.z;
    const os = peau.skeleton.bones[skinIndex.getX(i)].name;
    minimum = Math.min(minimum, hauteur);
    if (/^(pelvis|thigh)/.test(os) && profondeur <= assise.bord && profondeur > -0.12) {
      appui = Math.min(appui, hauteur - assise.hauteur);
    }
    if (/^(calf|foot|ball)/.test(os) && hauteur < assise.hauteur - 0.02) {
      marge = Math.min(marge, profondeur - assise.bord);
    }
  }
  return { minimum, appui, marge };
}

function verifier(nom, perso, assise) {
  const { racine, modele, peau, clips } = perso;
  const mixer = new THREE.AnimationMixer(modele);
  const idle = mixer.clipAction(clips.idle).play(), sit = mixer.clipAction(clips.sit).play();
  racine.position.copy(depart);
  racine.rotation.y = -0.4;
  sit.setEffectiveWeight(0);
  mixer.update(0.5);
  const pose = () => [racine, ...peau.skeleton.bones].flatMap(os => [...os.position, ...os.quaternion]);
  const initiale = pose();
  const plan = creerAssise(THREE, perso, { x, z, yaw, assise });
  assert.ok(plan);
  assert.deepEqual(pose(), initiale, 'la mesure a changé la pose de départ');
  const arrivee = new THREE.Vector3(plan.x, sol + plan.y, plan.z);
  racine.rotation.y = yaw;
  const pieds = ['foot_l', 'foot_r'].map(n => peau.skeleton.getBoneByName(n));
  let reference;
  const mesures = [];
  for (let i = -1; i < echantillons; i++) {
    const u = i < 0 ? 0.5 : 1;
    idle.setEffectiveWeight(1 - u);
    sit.setEffectiveWeight(u);
    mixer.setTime(i < 0 ? 0.3 : i * clips.sit.duration / echantillons);
    racine.position.lerpVectors(depart, arrivee, u);
    racine.position.y += Math.max(0, plan.y) * 1.8 * u * (1 - u);
    const avantIK = pose();
    plan.appliquer(u, sol);
    racine.updateMatrixWorld(true);
    const mesure = contacts(peau, assise);
    mesures.push(mesure);
    if (u === 1) {
      const positions = pieds.map(o => o.getWorldPosition(new THREE.Vector3()));
      if (!reference) reference = positions;
      positions.forEach((p, k) => assert.ok(p.distanceTo(reference[k]) < 0.001, nom + ' glissement du pied'));
    }
    plan.restaurer();
    assert.deepEqual(pose(), avantIK, 'la correction a altéré le clip');
  }
  mixer.stopAllAction();
  const [milieu, ...boucle] = mesures;
  const pied = Math.min(...boucle.map(m => m.minimum));
  const appui = Math.max(...boucle.map(m => Math.abs(m.appui)));
  const marge = Math.min(...boucle.map(m => m.marge));
  console.log(nom, [assise.hauteur, plan.y, milieu.minimum, pied, appui, marge].map(m => Math.round(m * 1000)).join(' '));
  return { milieu, pied, appui, marge };
}

function verifierDebout(nom, perso) {
  const { racine, modele, peau, clips } = perso;
  racine.position.copy(depart); racine.rotation.y = yaw;
  const appui = creerAppui(THREE, perso);
  const mixer = new THREE.AnimationMixer(modele);
  mixer.clipAction(clips.idle).play();
  const couches = creerCouches(THREE, peau);
  assert.ok(couches.jouer(clips.sit));
  for (const temps of [0, 0.3, 1.2]) {
    mixer.setTime(temps);
    appui.appliquer('idle', 0);
    racine.updateMatrixWorld(true);
    const pied = contacts(peau, { bord: 0, hauteur: 0 }).minimum;
    assert.ok(Math.abs(pied) < 0.005, nom + ' écart au sol au repos ' + pied);
    const pose = () => peau.skeleton.bones.flatMap(b => [...b.position, ...b.quaternion]);
    const avant = pose();
    const piedG = peau.skeleton.getBoneByName('foot_l');
    const p = piedG.getWorldPosition(new THREE.Vector3());
    couches.appliquer(0.1, racine, 0);
    assert.notDeepEqual(pose(), avant);
    assert.deepEqual(piedG.getWorldPosition(new THREE.Vector3()), p);
    couches.retirer(); assert.deepEqual(pose(), avant);
    appui.retirer();
  }
  mixer.stopAllAction();
}

for (const chemin of Object.values(MEUBLES)) assert.ok(existsSync(fichier(chemin)), chemin);
const lounge = creerFauteuil(THREE, await glb(MEUBLES.fauteuil)).assise;
const bloc = creerFauteuil(THREE, null).assise;
assert.ok(Math.abs(lounge.hauteur - 0.4173) < 0.001 && lounge.bord > 0.35);
assert.ok(Math.abs(bloc.hauteur - 0.525) < 0.001 && Math.abs(bloc.bord - 0.45) < 0.001);
const noms = process.argv.includes('--tous') ? Object.keys(HAUTEURS) : ['Homme-base', 'Femme-base', 'Homme-hobbit', 'Homme-troll', 'Atlas'];
console.log('Millimètres | siège, décalage, sol mi-course, sol assis, écart assise, marge mollets');
for (const nom of noms) {
  const perso = await personnage(nom);
  verifierDebout(nom, perso);
  assert.equal(creerAssise(THREE, { ...perso, clips: {} }, { assise: lounge }), null);
  for (const assise of [lounge, bloc]) {
    const { milieu, pied, appui, marge } = verifier(nom, perso, assise);
    assert.ok(milieu.minimum >= -0.005, nom + ' sous le sol à mi-course');
    assert.ok(pied >= -0.002, nom + ' sous le sol assis');
    assert.ok(appui <= 0.025, nom + ' assise hors tolérance');
    assert.ok(marge >= 0, nom + ' mollets dans le siège');
    if (nom === 'Homme-hobbit') assert.ok(pied > 0.2, 'les pieds courts doivent pendre');
    if (assise === lounge && ['Homme-base', 'Femme-base', 'Atlas'].includes(nom)) {
      assert.ok(pied < 0.003, nom + ' sans contact au sol');
    }
  }
}
