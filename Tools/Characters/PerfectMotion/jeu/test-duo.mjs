// node test-duo.mjs [--dense] — test CPU avec le catalogue local de Perfect Motion.
import { readFileSync, existsSync } from 'node:fs';
import assert from 'node:assert/strict';
import * as THREE from '../../../../Workshop/Core/visionneuse/three/lib/three.module.min.js';
import { GLTFLoader } from '../../../../Workshop/Core/visionneuse/three/addons/loaders/GLTFLoader.js';
import { FBXLoader } from '../../../../Workshop/Core/visionneuse/three/addons/loaders/FBXLoader.js';
import { HAUTEURS } from './jeu.mjs';
import { creerDuo } from './duo.mjs';
import { creerAppui } from './couches.mjs';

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
  const boite = new THREE.Box3().setFromObject(modele);
  const source = new FBXLoader().parse(lire(dossier + 'Animations/idle.fbx'), '');
  V.garderRepos(source);
  const clip = V.adapterClip(THREE, source, source.animations[0], modele, true);
  modele.scale.setScalar(HAUTEURS[nom] / (boite.max.y - boite.min.y));
  modele.position.y = -boite.min.y * modele.scale.y;
  const racine = new THREE.Group();
  racine.add(modele);
  const mixer = new THREE.AnimationMixer(modele);
  mixer.clipAction(clip).play();
  const appui = creerAppui(THREE, { racine, modele, peau });
  return { racine, modele, peau, hauteur: HAUTEURS[nom], jouer(dt) {
    appui.retirer(); mixer.update(dt); appui.appliquer('idle', 0);
  } };
}

const echantillons = process.argv.includes('--dense') ? 173 : 8;

// Mesurer indépendamment dans la pose finale avec les articulations des doigts.
function paume(acteur) {
  const p = n => acteur.peau.skeleton.getBoneByName(n + '_r').getWorldPosition(new THREE.Vector3());
  const main = p('hand'), index = p('index_01'), petit = p('pinky_01');
  const largeur = index.clone().sub(petit);
  const milieu = index.lerp(petit, 0.5);
  const normale = largeur.clone().cross(milieu.clone().sub(main)).normalize();
  const epaisseur = largeur.length() * 0.3;
  return main.lerp(milieu, 0.78).addScaledVector(normale, epaisseur);
}

function sommetsMain(acteur, cote) {
  const { peau, racine } = acteur;
  racine.updateMatrixWorld(true);
  const { skinIndex, position } = peau.geometry.attributes;
  const sommets = [];
  for (let i = 0; i < position.count; i++) {
    const nom = peau.skeleton.bones[skinIndex.getX(i)].name;
    if (!nom.endsWith('_' + cote) || !/^(hand|index|ring|middle|pinky|thumb)/.test(nom)) continue;
    sommets.push(peau.getVertexPosition(i, new THREE.Vector3()).applyMatrix4(peau.matrixWorld));
  }
  return sommets;
}

function verifierPrise(acteur, objet) {
  const inverse = objet.quaternion.clone().invert();
  const rayons = sommetsMain(acteur, 'l').map(p => p.sub(objet.position).applyQuaternion(inverse))
    .filter(p => Math.abs(p.y) <= 0.105).map(p => Math.hypot(p.x, p.z));
  const erreur = Math.abs(Math.min(...rayons) - objet.children[0].geometry.parameters.radiusTop);
  assert.ok(erreur < 0.002, 'écart de la peau avec le manche ' + erreur);
}

async function verifier(un, deux) {
  const scene = new THREE.Scene();
  const a = await personnage(un), b = await personnage(deux);
  scene.add(a.racine, b.racine);
  const yaw = 1.25;
  a.racine.rotation.y = yaw;
  b.racine.rotation.y = yaw + Math.PI;
  a.racine.position.set(4, 0.15, 2);
  b.racine.position.copy(a.racine.position).addScaledVector(new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)), 0.26 * (a.hauteur + b.hauteur));
  a.jouer(0); b.jouer(0.4);
  const duo = creerDuo(THREE, scene, a, b);
  const pose = () => [a, b].flatMap(acteur => acteur.peau.skeleton.bones.flatMap(o => [...o.position, ...o.quaternion]));
  const image = dt => {
    duo.retirer();
    a.jouer(dt); b.jouer(dt);
    const debut = pose();
    duo.appliquer(dt);
    assert.ok(pose().every(Number.isFinite));
    return debut;
  };
  assert.equal(duo.demarrer('unknown'), false);
  assert.equal(duo.proprietaire, null);
  assert.ok(duo.demarrer('handshake'), un + ' + ' + deux);
  assert.equal(duo.demarrer('pass'), false);
  let ecart = 0;
  for (let i = 1; i <= 73; i++) {
    const avant = image(1 / 30);
    if (i >= 24 && i <= 48) {
      assert.equal(duo.etat, 'handshake');
      if (i === 36) {
        const autre = sommetsMain(b, 'r');
        const contact = sommetsMain(a, 'r').some(p => autre.some(q => p.distanceTo(q) < 0.008));
        assert.ok(contact, 'les mains ne se touchent pas');
      }
      ecart = Math.max(ecart, paume(a).distanceTo(paume(b)));
    }
    duo.retirer();
    assert.deepEqual(pose(), avant, 'la couche a modifié la pose source');
  }
  assert.ok(ecart < 0.001, un + ' + ' + deux + ' écart ' + ecart);
  assert.equal(duo.etat, 'idle');
  assert.equal(scene.children.length, 2);

  assert.ok(duo.demarrer('pass'));
  const objet = scene.children.at(-1);
  image(0.8);
  duo.interrompre();
  assert.equal(duo.proprietaire, 'perso');
  assert.ok(duo.demarrer('pass'));
  image(1.19);
  const position = objet.position.clone(), orientation = objet.quaternion.clone();
  assert.equal(duo.proprietaire, 'perso');
  image(0.02);
  assert.equal(duo.proprietaire, 'partenaire');
  assert.ok(position.distanceTo(objet.position) < 0.005, 'saut lors du transfert');
  assert.ok(orientation.angleTo(objet.quaternion) < 0.01, 'rotation brusque');
  for (const acteur of [a, b]) verifierPrise(acteur, objet);
  duo.interrompre();
  assert.equal(duo.proprietaire, 'partenaire');
  assert.ok(duo.demarrer('pass'));
  for (let i = 0; i < 74; i++) {
    image(1 / 30);
    assert.equal(scene.children.length, 3);
    assert.equal(scene.children.at(-1), objet);
    const porteur = duo.proprietaire === 'perso' ? a : b;
    if (i % 9 === 0) verifierPrise(porteur, objet);
  }
  assert.equal(duo.etat, 'idle');
  assert.equal(duo.proprietaire, 'perso');
  assert.ok(duo.demarrer('handshake'));
  image(0.7);
  b.racine.position.x += 8;
  image(0.05);
  assert.equal(duo.etat, 'idle', 'interrompre si le partenaire se déplace');
  assert.equal(duo.proprietaire, 'perso');
  duo.detruire();
  assert.equal(scene.children.length, 2);
  assert.equal(duo.proprietaire, null);
  assert.equal(duo.demarrer('pass'), false);
  console.log('ok', un, deux, 'écart maximal paumes', (ecart * 1000).toFixed(4), 'mm');
}
await verifier('Homme-base', 'Femme-base');
await verifier('Femme-base', 'Atlas');
await verifier('Homme-hobbit', 'Homme-base');
await verifier('Homme-troll', 'Femme-base');

if (process.argv.includes('--tous')) {
  for (const nom of Object.keys(HAUTEURS)) {
    if (nom !== 'Homme-base' && nom !== 'Homme-hobbit') await verifier(nom, 'Homme-base');
  }
}
