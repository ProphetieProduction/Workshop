// node test-correction.mjs : corrections d'animation (rotation sur une plage, et corrections image par image du verrou)
import * as THREE from '../../../../Workshop/Core/visionneuse/three/lib/three.core.min.js';
import { appliquer, poids } from './correction.mjs';
import assert from 'node:assert/strict';
let n = 0; const ok = (t, f) => { f(); n++; console.log('ok  ' + t); };
const clip = () => new THREE.AnimationClip('c', 1, [new THREE.QuaternionKeyframeTrack('thigh_l.quaternion', [0, 0.5, 1], [0,0,0,1, 0,0,0,1, 0,0,0,1])]);
ok('cles : seules les images nommées changent', () => {
  const c = clip(), r = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
  appliquer(THREE, c, [{ os: 'thigh_l', cles: [[1, r.toArray()]] }]);
  const v = c.tracks[0].values, q = i => new THREE.Quaternion().fromArray(v, i * 4);
  assert.ok(q(0).angleTo(new THREE.Quaternion()) < 1e-9); assert.ok(q(2).angleTo(new THREE.Quaternion()) < 1e-9); assert.ok(Math.abs(q(1).angleTo(new THREE.Quaternion()) - Math.PI / 2) < 1e-6);
});
ok('cles : os absent ou numéro hors clip ignorés sans erreur', () => { const c = clip(); appliquer(THREE, c, [{ os: 'nulle_part', cles: [[0, [0,0,0,1]]] }, { os: 'thigh_l', cles: [[99, [1,0,0,0]]] }]); assert.equal(c.tracks[0].values[3], 1); });
ok('rotation par angles : toujours appliquée (plage « tout »)', () => { const c = clip(); appliquer(THREE, c, [{ os: 'thigh_l', rx: 90, ry: 0, rz: 0, portee: 'tout', ici: 0, t0: 0, t1: 0 }]); assert.ok(Math.abs(new THREE.Quaternion().fromArray(c.tracks[0].values, 4).angleTo(new THREE.Quaternion()) - Math.PI / 2) < 1e-6); });
ok('plage : poids 1 dedans, 0 loin, fondu entre les deux', () => { const c = { portee: 'plage', t0: 1, t1: 2 }; assert.equal(poids(c, 1.5, 5), 1); assert.equal(poids(c, 3, 5), 0); const w = poids(c, 0.925, 5); assert.ok(w > 0.4 && w < 0.6); });
console.log(n + ' tests ok');
