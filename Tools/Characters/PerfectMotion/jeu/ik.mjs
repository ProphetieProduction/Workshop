// Placer un pied ou une main directement (cinématique inverse à deux os) : on donne l'endroit où doit aller le bout du membre,
// et on calcule où doit aller le genou (ou le coude) et de combien tourner la cuisse et la jambe (ou le bras et l'avant-bras).
// Pur : ne touche à aucun squelette, seulement des points et des rotations (testé : node test-ik.mjs). L'appelant convertit en corrections d'os.
// a = hanche (ou épaule), b = genou (ou coude), c = pied (ou main), cible = où mettre c, pole = vers où le genou / le coude doit pointer.

export const CHAINES = Object.freeze({   // le bout du membre -> [os du haut, os du milieu]
  foot_l: ['thigh_l', 'calf_l'], foot_r: ['thigh_r', 'calf_r'],
  hand_l: ['upperarm_l', 'lowerarm_l'], hand_r: ['upperarm_r', 'lowerarm_r'],
});

export function resoudre(THREE, { a, b, c, cible, pole }) {
  const l1 = a.distanceTo(b), l2 = b.distanceTo(c), V = THREE.Vector3;
  const versCible = new V().subVectors(cible, a);
  const D = Math.min(l1 + l2 - 1e-4, Math.max(Math.abs(l1 - l2) + 1e-4, versCible.length()));   // le membre ne s'allonge pas et ne se replie pas sur lui-même
  const dir = versCible.lengthSq() > 1e-12 ? versCible.normalize() : new V().subVectors(c, a).normalize();
  const c2 = new V().copy(a).addScaledVector(dir, D);
  const p = new V().copy(pole).addScaledVector(dir, -pole.dot(dir));   // le genou reste du même côté : on ne garde de « pole » que la part perpendiculaire à la direction
  if (p.lengthSq() < 1e-10) { p.set(1, 0, 0).addScaledVector(dir, -dir.x); if (p.lengthSq() < 1e-10) p.set(0, 1, 0).addScaledVector(dir, -dir.y); }
  p.normalize();
  const d1 = (l1 * l1 - l2 * l2 + D * D) / (2 * D), h = Math.sqrt(Math.max(0, l1 * l1 - d1 * d1));
  const b2 = new V().copy(a).addScaledVector(dir, d1).addScaledVector(p, h);
  const q1 = new THREE.Quaternion().setFromUnitVectors(new V().subVectors(b, a).normalize(), new V().subVectors(b2, a).normalize());   // rotation du haut (cuisse / bras)
  const v2 = new V().subVectors(c, b).applyQuaternion(q1);
  const q2 = new THREE.Quaternion().setFromUnitVectors(v2.normalize(), new V().subVectors(c2, b2).normalize()).multiply(q1);          // rotation du bas (jambe / avant-bras), en comptant celle du haut
  return { b2, c2, q1, q2, atteint: c2.distanceTo(cible) < 1e-3, ecart: c2.distanceTo(cible) };
}

// La direction vers laquelle plie le membre actuellement (perpendiculaire à la ligne hanche→pied) ; repli si le membre est droit.
export function poleActuel(THREE, a, b, c, repli) {
  const dir = new THREE.Vector3().subVectors(c, a).normalize(), p = new THREE.Vector3().subVectors(b, a); p.addScaledVector(dir, -p.dot(dir));
  return p.length() > 0.02 * a.distanceTo(b) ? p.normalize() : repli.clone();
}
