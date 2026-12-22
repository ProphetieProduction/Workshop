// Les deux bras visent le même point monde. L'animation idle reste la propriétaire
// des poses de départ et de retour, le duo n'écrit aucune piste du catalogue.
import { CHAINES, resoudre } from './ik.mjs';

const DUREE = 2.4;
const RAYON = 0.034;
const point = os => os.getWorldPosition(os.position.clone());
const rotation = os => os.getWorldQuaternion(os.quaternion.clone());

export function temoin(THREE) {
  const objet = new THREE.Group();
  objet.name = 'Perfect Motion · Relay';
  const metal = new THREE.MeshStandardMaterial({ color: 0xdc9253, metalness: 0.7, roughness: 0.26 });
  const verre = new THREE.MeshStandardMaterial({ color: 0x30e9ff, emissive: 0x0d9acc, roughness: 0.18 });
  const manche = new THREE.Mesh(new THREE.CylinderGeometry(RAYON, RAYON, 0.21, 24), verre);
  objet.add(manche);
  const bague = new THREE.CylinderGeometry(RAYON * 1.12, RAYON * 1.12, 0.022, 24);
  for (const signe of [-1, 1]) {
    const bord = new THREE.Mesh(bague, metal);
    bord.position.y = signe * 0.105;
    objet.add(bord);
  }
  return { objet, liberer() {
    objet.removeFromParent();
    manche.geometry.dispose(); bague.dispose(); metal.dispose(); verre.dispose();
  } };
}

// La distance poignet-paume et les axes locaux changent selon le rig.
// Z pointe vers les doigts, Y du petit doigt vers l'index, pouce vers le haut.
function mesurerBras(THREE, acteur, cote) {
  const os = nom => acteur.peau.skeleton.getBoneByName(nom);
  const main = 'hand_' + cote;
  const [haut, bas, poignet] = [...CHAINES[main], main].map(os);
  const index = os('index_01_' + cote), petit = os('pinky_01_' + cote);
  if (!haut || !bas || !poignet || !index || !petit) return null;
  const doigt = point(index).lerp(point(petit), 0.5).sub(point(poignet));
  const largeur = point(index).sub(point(petit));
  const x = largeur.clone().cross(doigt).normalize(), z = doigt.clone().normalize();
  if (!x.lengthSq() || !z.lengthSq()) return null;
  const y = z.clone().cross(x);
  const repere = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  const local = rotation(poignet).invert().multiply(repere);
  const signe = cote === 'r' ? 1 : -1;
  const prise = new THREE.Vector3(signe * (largeur.length() * 0.3 + (cote === 'l' ? RAYON : 0)), 0, doigt.length() * 0.78);
  const longueur = point(haut).distanceTo(point(bas)) + point(bas).distanceTo(point(poignet));
  // Pendant la prise, figer aussi les phalanges distales pour qu'une
  // variation de l'idle ne fasse pas glisser les doigts à travers l'objet.
  const doigts = [];
  for (const nom of ['index', 'middle', 'ring', 'pinky', 'thumb']) {
    for (const numero of ['01', '02', '03']) {
      const phalange = os(nom + '_' + numero + '_' + cote);
      if (!phalange) continue;
      const angle = nom === 'thumb' ? (numero === '01' ? -0.5 : 0) : (numero === '03' ? 0 : 0.29);
      doigts.push({ os: phalange, repos: phalange.quaternion.clone(), angle: signe * angle });
    }
  }
  return { haut, bas, poignet, local, prise, longueur, signe, doigts };
}

export function creerDuo(THREE, scene, perso, partenaire) {
  const verticale = new THREE.Vector3(0, 1, 0), retour = new THREE.Quaternion().setFromAxisAngle(verticale, Math.PI);
  const sauvegarde = new Map();
  const garder = os => { if (!sauvegarde.has(os)) sauvegarde.set(os, os.quaternion.clone()); };
  function retirer() {
    for (const [os, q] of sauvegarde) os.quaternion.copy(q);
    sauvegarde.clear();
  }
  let etat = 'idle', temps = 0, bras, porteurs, relais, proprietaire = null, termine = false;

  // Ajouter à l'épaule le décalage poignet-contact donne le centre de la
  // sphère atteignable par la paume. La cible doit appartenir aux deux sphères.
  function centres(paire) {
    return paire.map(b => point(b.haut).add(b.decalage));
  }
  function demarrer(type) {
    if (termine || etat !== 'idle' || !['handshake', 'pass'].includes(type)) return false;
    retirer();
    const paire = type === 'pass' && porteurs ? porteurs : [perso, partenaire].map(acteur => mesurerBras(THREE, acteur, type === 'pass' ? 'l' : 'r'));
    if (paire.some(b => !b || b.longueur < 0.01)) return false;
    if (type === 'pass' && !porteurs) {
      try {
        paire.forEach((b, i) => {
          serrer(b, 1);
          ajusterManche(b, i ? partenaire : perso);
        });
      } finally { retirer(); }
    }
    const cap = rotation(perso.racine);
    const avant = new THREE.Vector3(0, 0, 1).applyQuaternion(cap);
    paire.forEach((b, i) => {
      b.repere = i ? cap.clone().multiply(retour) : cap;
      b.decalage = b.prise.clone().applyQuaternion(b.repere);
      b.pole = new THREE.Vector3(-0.65 * b.signe, -1, -0.25).applyQuaternion(b.repere);
    });
    // Conserver la distance si les deux coudes ont déjà assez de jeu.
    // Sinon rapprocher le partenaire sur l'axe prévu par le plateau.
    const [a, b] = centres(paire), delta = b.sub(a), axe = delta.dot(avant);
    const portee = 0.92 * (paire[0].longueur + paire[1].longueur);
    const disponible = portee ** 2 - delta.addScaledVector(avant, -axe).lengthSq();
    if (disponible <= 0 || axe <= 0) return false;
    const avance = Math.max(0, axe - Math.sqrt(disponible));
    const distance = point(partenaire.racine).sub(point(perso.racine)).dot(avant);
    if (distance - avance < 0.14 * (perso.hauteur + partenaire.hauteur)) return false;
    partenaire.racine.position.addScaledVector(avant, -avance);
    bras = paire;
    if (type === 'pass') {
      porteurs = bras;
      if (!relais) {
        relais = temoin(THREE);
        scene.add(relais.objet);
        proprietaire = 'perso';
      }
      suivreObjet();
    }
    temps = 0;
    etat = type;
    return true;
  }

  // Le pouce, les doigts et l'épaisseur de la paume varient beaucoup d'un
  // corps à l'autre. Caler le cylindre sur la peau avec les doigts refermés.
  function ajusterManche(b, { racine, peau }) {
    racine.updateMatrixWorld(true);
    const inverse = rotation(b.poignet).multiply(b.local).invert(), origine = point(b.poignet);
    const { skinIndex, position } = peau.geometry.attributes;
    const main = peau.skeleton.bones.map(os => /^(hand|index|ring|middle|pinky|thumb).*_l$/.test(os.name));
    const v = new THREE.Vector3();
    let distance = 0;
    for (let i = 0; i < position.count; i++) {
      if (!main[skinIndex.getX(i)]) continue;
      peau.getVertexPosition(i, v).applyMatrix4(peau.matrixWorld).sub(origine).applyQuaternion(inverse);
      const dz = v.z - b.prise.z;
      if (Math.abs(v.y) > 0.105 || Math.abs(dz) > RAYON) continue;
      distance = Math.max(distance, -v.x + Math.sqrt(RAYON ** 2 - dz ** 2));
    }
    if (distance > 0) b.prise.x = -distance;
  }

  function suivreObjet() {
    if (!relais) return;
    const b = porteurs[proprietaire === 'perso' ? 0 : 1];
    const q = rotation(b.poignet).multiply(b.local);
    relais.objet.position.copy(point(b.poignet)).add(b.prise.clone().applyQuaternion(q));
    // Le témoin garde son orientation au passage à la main opposée.
    relais.objet.quaternion.copy(proprietaire === 'perso' ? q : q.multiply(retour));
  }

  function tendre(b, cible, poids) {
    const { haut, bas, poignet } = b;
    const { q1, q2 } = resoudre(THREE, {
      a: point(haut), b: point(bas), c: point(poignet),
      cible: cible.clone().sub(b.decalage), pole: b.pole,
    });
    const brasMonde = q1.multiply(rotation(haut)), coudeMonde = q2.multiply(rotation(bas));
    garder(haut); garder(bas); garder(poignet);
    haut.quaternion.slerp(rotation(haut.parent).invert().multiply(brasMonde), poids);
    bas.quaternion.slerp(brasMonde.invert().multiply(coudeMonde), poids);
    poignet.quaternion.slerp(coudeMonde.invert().multiply(b.repere).multiply(b.local.clone().invert()), poids);
  }

  function serrer(b, prise) {
    if (prise <= 0) return;
    const axe = verticale.clone().applyQuaternion(rotation(b.poignet).multiply(b.local));
    for (const { os, repos, angle } of b.doigts) {
      garder(os);
      os.quaternion.slerp(repos, prise);
      if (angle) os.rotateOnAxis(axe.clone().applyQuaternion(rotation(os).invert()), prise * angle);
    }
  }

  function interrompre() {
    retirer();
    etat = 'idle';
    bras = null;
    suivreObjet();
  }

  function appliquer(dt) {
    if (termine) return;
    let prise = 0;
    if (etat !== 'idle') {
      const precedent = temps;
      temps += dt;
      const u = temps / DUREE;
      const [a, b] = centres(bras), axe = b.clone().sub(a);
      const total = bras[0].longueur + bras[1].longueur;
      if (axe.length() >= 0.99 * total || axe.lengthSq() < 1e-6) return interrompre();
      // Un abaissement perpendiculaire à l'axe préserve la marge de chaque
      // coude même lorsque les deux épaules sont à des hauteurs différentes.
      const marge = Math.sqrt(Math.max(0, 0.99 ** 2 - axe.lengthSq() / total ** 2));
      axe.normalize();
      const bas = axe.clone().multiplyScalar(axe.y).sub(verticale).normalize();
      const cible = a.lerp(b, bras[0].longueur / total);
      const phase = THREE.MathUtils.clamp((u - 0.32) / 0.36, 0, 1);
      const secousse = etat === 'handshake' ? Math.sin(phase * 4 * Math.PI) * Math.sin(phase * Math.PI) : 0;
      cible.addScaledVector(bas, Math.min(0.36 + 0.065 * secousse, marge) * Math.min(bras[0].longueur, bras[1].longueur));
      const poids = THREE.MathUtils.smoothstep(Math.min(u, 1 - u), 0, 0.32);
      prise = THREE.MathUtils.smoothstep(Math.min(u, 1 - u), 0.24, 0.36);
      for (const b of bras) tendre(b, cible, poids);
      if (etat === 'handshake') for (const b of bras) serrer(b, prise);
      if (etat === 'pass' && precedent < DUREE / 2 && temps >= DUREE / 2) {
        proprietaire = proprietaire === 'perso' ? 'partenaire' : 'perso';
      }
      if (u >= 1) etat = 'idle';
    }
    if (relais) {
      porteurs.forEach((b, i) => {
        const tient = proprietaire === (i === 0 ? 'perso' : 'partenaire');
        serrer(b, tient ? 1 : etat === 'pass' ? prise : 0);
      });
      suivreObjet();
    }
  }

  return {
    demarrer, retirer, appliquer, interrompre,
    detruire() {
      interrompre();
      relais?.liberer();
      relais = null; proprietaire = null; termine = true;
    },
    get etat() { return etat; },
    get contact() {
      if (etat === 'idle') return 0;
      const u = temps / DUREE;
      return (etat === 'pass' ? 1 : -1) * THREE.MathUtils.smoothstep(Math.min(u, 1-u), 0, 0.32);
    },
    get baton(){return relais?.objet;},
    get proprietaire() { return proprietaire; },
  };
}
