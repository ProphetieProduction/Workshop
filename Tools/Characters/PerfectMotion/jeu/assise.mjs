// Calage dans le repère du fauteuil (+Z vers la table). Les clips restent intacts.
import { CHAINES, resoudre } from './ik.mjs';

const point = os => os.getWorldPosition(os.position.clone());
const rotation = os => os.getWorldQuaternion(os.quaternion.clone());

// L'animation vient de poser les jambes. Reconstituer les rotations locales à partir
// du résultat monde de l'IK, en conservant l'orientation de la semelle debout.
function placer(THREE, jambe, cible, pole, orientation, poids = 1) {
  const [haut, bas, pied] = jambe.os;
  const { q1, q2 } = resoudre(THREE, { a: point(haut), b: point(bas), c: point(pied), cible, pole });
  const cuisse = q1.multiply(rotation(haut)), tibia = q2.multiply(rotation(bas));
  haut.quaternion.slerp(rotation(haut.parent).invert().multiply(cuisse), poids);
  bas.quaternion.slerp(cuisse.invert().multiply(tibia), poids);
  pied.quaternion.slerp(tibia.invert().multiply(orientation), poids);
}

// Mesurer la surface déformée, et non la hauteur du pivot du bassin ou de la cheville.
// Écarter les mains et les mollets, qui peuvent passer sous les cuisses selon le clip.
function mesurer(THREE, peau, hanches, longueur, niveau = -Infinity, bord = Infinity) {
  const { skinIndex, position } = peau.geometry.attributes;
  const noms = peau.skeleton.bones.map(os => os.name);
  const bas = { l: Infinity, r: Infinity, bassin: Infinity, mollet: Infinity };
  const v = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    const nom = noms[skinIndex.getX(i)];
    if (!/^(pelvis|thigh|calf|foot|ball)/.test(nom)) continue;
    peau.getVertexPosition(i, v).applyMatrix4(peau.matrixWorld);
    if (/^(pelvis|thigh)/.test(nom)) {
      if (v.z <= bord && Math.abs(v.z - hanches.z) < longueur * 0.55) bas.bassin = Math.min(bas.bassin, v.y);
    } else {
      const cote = nom.at(-1);
      if (v.y <= niveau) bas.mollet = Math.min(bas.mollet, v.z);
      bas[cote] = Math.min(bas[cote], v.y);
    }
  }
  return bas;
}

export function creerAssise(THREE, perso, siege) {
  const { racine, modele, peau, clips } = perso;
  if (!clips.idle || !clips.sit || !siege?.assise) return null;
  const { hauteur, bord } = siege.assise;
  const jambes = ['l', 'r'].map(cote => {
    const pied = 'foot_' + cote;
    const os = [...CHAINES[pied], pied].map(n => peau.skeleton.getBoneByName(n));
    const orteils = peau.skeleton.getBoneByName('ball_' + cote);
    if (orteils) os.push(orteils);
    return { cote, os, orteils, initial: os.map(o => o?.quaternion.clone()) };
  });

  if (jambes.some(j => j.os.includes(undefined))) return null;

  // Un mélangeur temporaire rétablit les pistes à l'arrêt sans modifier l'action en cours.
  const mixer = new THREE.AnimationMixer(modele);
  const origine = racine.position.clone(), cap = racine.quaternion.clone();
  const avant = new THREE.Vector3(0, 0, 1);
  const jouer = (clip, t = 0) => {
    mixer.stopAllAction();
    mixer.clipAction(clip).play();
    mixer.update(t);
    racine.updateMatrixWorld(true);
  };
  let ancrage;
  try {
    racine.position.set(0, 0, 0);
    racine.quaternion.identity();
    jouer(clips.idle);
    for (const j of jambes) {
      j.plat = rotation(j.os[2]);
      j.bout = j.orteils?.quaternion.clone();
    }
    jouer(clips.sit);
    const hanches = point(jambes[0].os[0]).lerp(point(jambes[1].os[0]), 0.5);
    for (const j of jambes) {
      const [a, b, c] = j.os.map(point);
      j.cuisse = a.distanceTo(b);
      j.tibia = b.distanceTo(c);
      j.hanche = a;
    }
    // Placer le creux du genou devant le rebord. Une petite cuisse impose
    // d'avancer le bassin au lieu de tendre artificiellement la jambe.
    const longueur = Math.min(...jambes.map(j => j.cuisse));
    const profondeur = Math.max(0.08, bord - longueur * 0.73);
    ancrage = new THREE.Vector3(-hanches.x, 0, profondeur - hanches.z);
    let bas = mesurer(THREE, peau, hanches, longueur);
    if (![bas.l, bas.r, bas.bassin].every(Number.isFinite)) return null;
    for (const j of jambes) j.semelle = point(j.os[2]).y - bas[j.cote];
    // Le pli du genou modifie légèrement le dessous de la cuisse et du pied.
    // Reprendre les mesures sur la pose corrigée, une seule fois par interaction.
    const mesurerPose = (limite = Infinity) => {
      for (const j of jambes) {
        const locale = j.cible.clone();
        locale.y -= ancrage.y;
        j.orteils?.quaternion.copy(j.bout);
        placer(THREE, j, locale, avant, j.plat);
      }
      racine.updateMatrixWorld(true);
      return mesurer(THREE, peau, hanches, longueur, hauteur - ancrage.y, limite);
    };
    for (let i = 0; i < 2; i++) {
      ancrage.y = hauteur - bas.bassin;
      for (const j of jambes) {
        const a = j.hanche;
        j.cible = new THREE.Vector3(
          a.x,
          Math.max(j.semelle, a.y + ancrage.y - j.tibia - 0.12 * j.cuisse),
          Math.max(a.z + j.cuisse, bord + 0.32 * j.tibia - ancrage.z)
        );
      }
      bas = mesurerPose();
      for (const j of jambes) j.semelle = point(j.os[2]).y - bas[j.cote];
    }
    // Dans la seconde moitié du clip, le bassin pivote. Dégager aussi
    // l'arrière des mollets à cet instant, en gardant le bassin sur le coussin.
    jouer(clips.sit, clips.sit.duration / 2);
    const milieu = mesurerPose();
    const recul = Math.min(bas.mollet, milieu.mollet);
    ancrage.z = Math.max(ancrage.z, Math.min(bord + 0.01 - recul, bord - hanches.z - 0.06));
    for (const j of jambes) j.cible.y -= Math.min(0, ancrage.y + bas[j.cote], ancrage.y + milieu[j.cote]);
    // Les cuisses volumineuses peuvent dépasser le bord une fois avancées.
    // Seule la peau encore au-dessus du coussin peut porter le poids du corps.
    const limite = bord - ancrage.z;
    const appuiMilieu = mesurer(THREE, peau, hanches, longueur, hauteur - ancrage.y, limite).bassin;
    jouer(clips.sit);
    const appuiDebut = mesurerPose(limite).bassin;
    if (Number.isFinite(appuiMilieu + appuiDebut)) ancrage.y = hauteur - (appuiDebut + appuiMilieu) / 2;
  } finally {
    mixer.stopAllAction();
    // Un os sans piste dans le clip ne sera pas restauré par le mélangeur.
    for (const j of jambes) j.os.forEach((o, i) => o.quaternion.copy(j.initial[i]));
    racine.position.copy(origine);
    racine.quaternion.copy(cap);
    racine.updateMatrixWorld(true);
  }

  const tour = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), siege.yaw);
  ancrage.applyQuaternion(tour);
  ancrage.x += siege.x;
  ancrage.z += siege.z;
  avant.applyQuaternion(tour);
  for (const j of jambes) {
    j.plat.premultiply(tour);
    j.cible.applyQuaternion(tour);
    j.cible.x += ancrage.x;
    j.cible.z += ancrage.z;
  }

  let modifie = false;
  return {
    x: ancrage.x, y: ancrage.y, z: ancrage.z,
    appliquer(u, sol) {
      if (u <= 0) return;
      racine.updateMatrixWorld(true);
      // Prendre progressivement appui, puis tenir les semelles au-dessus du sol
      // même si les deux poses mélangées feraient passer un pied sous le plancher.
      const poids = THREE.MathUtils.smoothstep(u, 0, 0.22);
      for (const j of jambes) {
        j.os.forEach((o, i) => j.initial[i].copy(o.quaternion));
        const cible = point(j.os[2]).lerp(j.cible, 1 - (1 - u) ** 3);
        cible.y = sol + THREE.MathUtils.lerp(j.semelle, j.cible.y, u);
        j.orteils?.quaternion.slerp(j.bout, poids);
        placer(THREE, j, cible, avant, j.plat, poids);
      }
      modifie = true;
    },
    restaurer() {
      if (!modifie) return;
      for (const j of jambes) j.os.forEach((o, i) => o.quaternion.copy(j.initial[i]));
      modifie = false;
    },
  };
}
