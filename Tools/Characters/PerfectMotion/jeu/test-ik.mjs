// node test-ik.mjs : cinématique inverse à deux os (placer un pied ou une main)
import * as THREE from '../../../../Workshop/Core/visionneuse/three/lib/three.core.min.js';
import { resoudre, poleActuel, CHAINES } from './ik.mjs';
import assert from 'node:assert/strict';
let n = 0; const ok = (t, f) => { f(); n++; console.log('ok  ' + t); };
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const jambe = () => ({ a: V(0, 1, 0), b: V(0, 0.55, 0.1), c: V(0, 0.1, 0) });   // hanche à 1 m, genou plié vers l'avant (+z), pied au sol : cuisse ~0,46, jambe ~0,46
const proche = (u, v, e = 1e-3) => assert.ok(u.distanceTo(v) < e, u.toArray().map(x => x.toFixed(3)) + ' ≠ ' + v.toArray().map(x => x.toFixed(3)));

ok('un point atteignable est atteint, et les longueurs d’os ne changent pas', () => {
  const { a, b, c } = jambe(), cible = V(0.2, 0.3, 0.25), r = resoudre(THREE, { a, b, c, cible, pole: V(0, 0, 1) });
  assert.ok(r.atteint); proche(r.c2, cible); assert.ok(Math.abs(a.distanceTo(r.b2) - a.distanceTo(b)) < 1e-6); assert.ok(Math.abs(r.b2.distanceTo(r.c2) - b.distanceTo(c)) < 1e-6);
});
ok('le genou reste du côté du pôle (il ne passe pas derrière)', () => {
  const { a, b, c } = jambe(); for (const cible of [V(0.2, 0.3, 0.25), V(-0.15, 0.45, 0.3), V(0, 0.2, 0.4)]) { const r = resoudre(THREE, { a, b, c, cible, pole: V(0, 0, 1) }); assert.ok(r.b2.z > (a.z + r.c2.z) / 2 - 1e-6, 'genou derrière la ligne hanche-pied : ' + r.b2.z); }
});
ok('trop loin : le membre se tend vers la cible sans la dépasser', () => {
  const { a, b, c } = jambe(), cible = V(0, -2, 0.5), r = resoudre(THREE, { a, b, c, cible, pole: V(0, 0, 1) });
  const portee = a.distanceTo(b) + b.distanceTo(c); assert.ok(!r.atteint); assert.ok(Math.abs(a.distanceTo(r.c2) - portee) < 1e-3, a.distanceTo(r.c2) + ' ' + portee); assert.ok(r.ecart > 0);
  proche(V().subVectors(r.c2, a).normalize(), V().subVectors(cible, a).normalize(), 1e-3);
});
ok('trop près : le membre se replie sans s’inverser', () => {
  const { a, b, c } = jambe(), r = resoudre(THREE, { a, b, c, cible: a.clone().add(V(0, -0.01, 0.01)), pole: V(0, 0, 1) });
  assert.ok(Number.isFinite(r.b2.x + r.b2.y + r.b2.z)); assert.ok(a.distanceTo(r.c2) >= Math.abs(a.distanceTo(b) - b.distanceTo(c)) - 1e-3);
});
ok('les rotations calculées amènent bien le genou et le pied où prévu', () => {
  const { a, b, c } = jambe(), r = resoudre(THREE, { a, b, c, cible: V(0.15, 0.35, 0.2), pole: V(0, 0, 1) });
  proche(V().subVectors(b, a).applyQuaternion(r.q1).add(a), r.b2, 1e-6);                       // la cuisse tournée par q1 mène au nouveau genou
  proche(V().subVectors(c, b).applyQuaternion(r.q2).add(r.b2), r.c2, 1e-5);                   // la jambe tournée par q2 (qui compte q1) mène au nouveau pied
});
ok('cible = position actuelle : aucune rotation', () => {
  const { a, b, c } = jambe(), r = resoudre(THREE, { a, b, c, cible: c.clone(), pole: poleActuel(THREE, a, b, c, V(0, 0, 1)) });
  assert.ok(Math.abs(r.q1.w) > 0.9999 && Math.abs(r.q2.w) > 0.9999, r.q1.w + ' ' + r.q2.w); proche(r.b2, b, 1e-6);
});
ok('poleActuel : suit le pli du membre ; membre droit = repli', () => {
  const { a, b, c } = jambe(); const p = poleActuel(THREE, a, b, c, V(0, 0, -1)); assert.ok(p.z > 0.9, 'plié vers +z : ' + p.toArray());
  const droit = poleActuel(THREE, V(0, 1, 0), V(0, 0.55, 0), V(0, 0.1, 0), V(0, 0, -1)); proche(droit, V(0, 0, -1), 1e-6);
});
ok('les chaînes nomment les bons os (jambes et bras, gauche et droite)', () => { assert.deepEqual(CHAINES.foot_l, ['thigh_l', 'calf_l']); assert.deepEqual(CHAINES.hand_r, ['upperarm_r', 'lowerarm_r']); assert.equal(Object.keys(CHAINES).length, 4); });
console.log(n + ' cas ok');
