// Prévisualisation sur la pose animée. Aucun changement de piste, de vitesse ou d'appui.
export const STYLES = Object.freeze([
  { id: 'neutral', label: 'Neutral' }, { id: 'angry', label: 'Angry' },
  { id: 'drunk', label: 'Drunk' }, { id: 'old', label: 'Old' },
]);

export function creerStyles(THREE, modele) {
  const os = {};
  modele.traverse(b => { if (b.isBone) os[b.name] = b; });
  const segments = new Map();
  for (const nom of ['spine_01', 'spine_03', 'spine_05', 'neck_01', 'upperarm_l', 'lowerarm_l', 'upperarm_r', 'lowerarm_r']) {
    if (os[nom]) segments.set(nom, {
      os: os[nom], pose: new THREE.Quaternion(), angles: new THREE.Vector3(), cible: new THREE.Vector3(),
    });
  }
  const repere = new THREE.Quaternion(), parent = new THREE.Quaternion(), rotation = new THREE.Quaternion();
  const euler = new THREE.Euler(), a = new THREE.Vector3(), b = new THREE.Vector3();
  const rad = Math.PI / 180;
  let visible = false, enFondu = false;

  // Indispensable avant chaque mise à jour du mixer et avant d'ouvrir la correction.
  // Three ne réécrit pas les pistes dont la valeur n'a pas changé depuis l'image précédente.
  function retirer() {
    if (visible) for (const s of segments.values()) s.os.quaternion.copy(s.pose);
    visible = false;
  }

  function viser(nom, x, y, z) { segments.get(nom)?.cible.set(x, y, z); }

  function posture(style, course, action) {
    // Le bras gauche avance en +Z. Mesurer la pose évite de présumer le nombre
    // de pas dans un clip ou de déphaser les bras durant le fondu marche/course.
    let pas = 0;
    if (os.hand_l && os.hand_r && os.upperarm_l && os.upperarm_r) {
      const ecart = a.subVectors(os.hand_l.getWorldPosition(a), os.hand_r.getWorldPosition(b)).applyQuaternion(repere).z;
      const largeur = os.upperarm_l.getWorldPosition(a).distanceTo(os.upperarm_r.getWorldPosition(b));
      pas = THREE.MathUtils.clamp(ecart / Math.max(0.001, largeur * (course ? 2 : 1)), -1, 1);
    }
    let dos, torsion, roulis, nuque, bras, ouverture, coude;
    if (style === 'angry') {
      dos = 10; torsion = -7 * pas; roulis = 2 * pas; nuque = -4;
      bras = -6; ouverture = 7; coude = -28;
    } else if (style === 'drunk') {
      const duree = action.getClip().duration;
      const phase = duree > 0 ? 2 * Math.PI * action.time / duree : 0;
      const vague = Math.sin(phase);
      dos = 6 + 4 * Math.cos(phase); torsion = 6 * vague; roulis = 12 * vague + 3 * pas; nuque = 4;
      bras = -5; ouverture = 23; coude = -9;
    } else {
      dos = 21 + 2 * pas * pas; torsion = 4 * pas; roulis = -3 * pas; nuque = -10;
      bras = -17; ouverture = 1; coude = -15;
    }
    for (const nom of ['spine_01', 'spine_03', 'spine_05']) viser(nom, dos / 3, torsion / 3, roulis / 3);
    viser('neck_01', nuque, -torsion * 0.6, -roulis * 0.5);
    const balancier = style === 'old' ? 10 * pas : style === 'angry' ? -8 * pas : 0;
    for (const cote of ['l', 'r']) {
      const signe = cote === 'l' ? 1 : -1;
      viser('upperarm_' + cote, bras + signe * balancier, 0, signe * ouverture - roulis * 0.7);
      viser('lowerarm_' + cote, coude, 0, 0);
    }
    if (course) for (const s of segments.values()) s.cible.multiplyScalar(0.55);
  }

  function appliquer(cle, style, action, dt) {
    const actif = (cle === 'walk' || cle === 'run') && action && style !== 'neutral' && STYLES.some(s => s.id === style);
    if (!actif && !enFondu) return;
    for (const s of segments.values()) s.cible.set(0, 0, 0);
    modele.getWorldQuaternion(repere).invert();
    if (actif) posture(style, cle === 'run', action);
    const fondu = 1 - Math.exp(-dt / 0.055);
    enFondu = false;
    for (const s of segments.values()) {
      s.pose.copy(s.os.quaternion);
      s.angles.lerp(s.cible, fondu);
      if (s.angles.lengthSq() < 1e-4) { s.angles.setScalar(0); continue; }
      // Rotation dans le repère du personnage, convertie dans celui du parent.
      // Les axes locaux diffèrent même entre le bras gauche et le bras droit.
      s.os.parent.getWorldQuaternion(parent).premultiply(repere);
      const { x, y, z } = s.angles;
      rotation.setFromEuler(euler.set(x * rad, y * rad, z * rad)).multiply(parent);
      s.os.quaternion.premultiply(rotation.premultiply(parent.invert()));
      visible = enFondu = true;
    }
  }
  return { retirer, appliquer };
}
