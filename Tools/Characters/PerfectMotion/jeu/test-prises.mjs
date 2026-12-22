// node test-prises.mjs
import assert from 'node:assert/strict';
import * as THREE from '../../../../Workshop/Core/visionneuse/three/lib/three.module.min.js';
import { composerClip, creerPrise } from './prises.mjs';

function acteur(z) {
  const racine=new THREE.Group(), os=new THREE.Object3D();
  racine.position.z=z;
  os.position.y=1;
  racine.add(os);
  return { racine, os, peau:{skeleton:{getBoneByName:()=>os}} };
}
const a=acteur(0), b=acteur(1);
let porteur=1;
const prise=creerPrise(THREE,[a,b],()=>[1,porteur,0.7,0,0,1]);
assert.throws(()=>prise.exporter(), /Empty/);
a.os.position.y+=0.15;
porteur=2;
prise.ajouter(.05);
prise.ajouter(.05);
const t=prise.exporter();
assert.equal(t.images,4);
assert.equal(t.version,2);
const bytes=Buffer.from(t.donnees,'base64');
assert.equal(bytes.length,4*114*4);
const valeur=(i,j)=>bytes.readFloatLE((114*i+j)*4);
assert.equal(valeur(0,0),50);
assert.equal(valeur(0,54),-50);
assert.equal(valeur(1,2),110);
assert.equal(valeur(3,2),115);
assert.equal(valeur(0,109),1);
assert.equal(valeur(1,109),2);
prise.ajouter(65);
assert.equal(prise.images,1801);
assert.throws(()=>creerPrise(THREE,[]));
const seul=creerPrise(THREE,[a]);
seul.ajouter(.1);
assert.equal(seul.exporter().version,1);

const clip=(nom,d,q)=>new THREE.AnimationClip(nom,d,[
  new THREE.QuaternionKeyframeTrack('root.quaternion',[0,d],[...q,...q])
]);
const un=clip('one',1,[0,0,0,1]), deux=clip('two',1,[0,1,0,0]);
const actions=[{vitesse:1},{vitesse:1}];
const suite=composerClip(THREE,actions,[un,deux]);
assert.ok(Math.abs(suite.duration-1.72)<1e-6);
const piste=suite.tracks[0];
const v=piste.createInterpolant().evaluate(.86);
assert.ok(v[1]>.6 && v[3]>.6);
assert.ok(Math.abs(Math.hypot(...v)-1)<.001);
assert.equal(un.tracks[0].values[1],0);
const court=clip('short',.08,[0,1,0,0]);
assert.ok(composerClip(THREE,actions,[court,court]).duration>.08);
deux.tracks[0].name='other.quaternion';
assert.throws(()=>composerClip(THREE,actions,[un,deux]), /Different rigs/);
console.log('OK · 30 Hz · solo / duet · ownership · cut-off · blend · incompatible rigs');
