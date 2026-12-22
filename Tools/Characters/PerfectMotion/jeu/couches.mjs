// Les couches sont réversibles : chaque image repart de la pose du mélangeur.
// Le bassin, les jambes et les translations restent sous le contrôle de la locomotion.
const lisser = x => x * x * (3 - 2 * x);
export function creerCouches(THREE, peau) {
  const os = new Map(peau.skeleton.bones.map(b => [b.name, b]));
  const axe = new THREE.Vector3(), q = new THREE.Quaternion(), pivot = os.get('spine_01');
  const avant = new Map();
  let geste = null;
  const bassin = os.get('pelvis'), tete = os.get('head');
  const hauteur = os => os.getWorldPosition(axe).y;
  function garderAppuis(u, pistes) {
    if (!bassin || !tete || !u) return;
    // Un geste debout laisse souvent pendre la main libre. Conserver l'appui
    // de chaque bras assis jusqu'à ce que le poignet quitte les genoux.
    const bas = hauteur(bassin), taille = Math.max(0.1, hauteur(tete) - bas);
    for (const cote of ['l', 'r']) {
      const main = os.get('hand_' + cote);
      if (!main) continue;
      const h = (hauteur(main) - bas) / taille;
      const repos = u * (1 - THREE.MathUtils.smoothstep(h, 0.04, 0.31));
      if (repos > 0) for (const { b } of pistes) {
        if (b.name.endsWith('_' + cote)) b.quaternion.slerp(avant.get(b), repos);
      }
    }
  }
  function conserver(b) {
    if (!avant.has(b)) avant.set(b, b.quaternion.clone());
  }
  function retirer() {
    for (const [b, origine] of avant) b.quaternion.copy(origine);
    avant.clear();
  }
  function jouer(clip) {
    const pistes = [];
    for (const t of clip.tracks) {
      const nom = t.name.replace(/\.quaternion$/, '');
      const b = os.get(nom);
      if (nom === t.name || !b || !/^(spine_|neck_|head$|clavicle_|upperarm_|lowerarm_|hand_|thumb_|index_|middle_|ring_|pinky_)/.test(nom)) continue;
      pistes.push({ b, lecture: t.createInterpolant(), colonne: nom.startsWith('spine_') });
    }
    if (!pistes.length || !(clip.duration > 0)) return false;
    geste = { pistes, temps: 0, duree: clip.duration, nom: clip.name };
    return true;
  }
  function appliquer(dt, racine, assise) {
    if (geste) {
      const g = geste;
      g.temps = Math.min(g.duree, g.temps + dt);
      const fondu = lisser(Math.min(1, g.temps / 0.18, (g.duree - g.temps) / 0.23));
      for (const { b, lecture, colonne } of g.pistes) {
        conserver(b);
        b.quaternion.slerp(q.fromArray(lecture.evaluate(g.temps)).normalize(), fondu * (colonne ? 0.4 - 0.28 * assise : 1));
      }
      garderAppuis(assise, g.pistes);
      if (g.temps >= g.duree) geste = null;
    }
    // Charger l'avant des pieds pendant le transfert de poids, quel que soit le cap du siège.
    if (pivot && assise > 0 && assise < 1) {
      conserver(pivot);
      axe.set(1, 0, 0).applyQuaternion(racine.quaternion)
        .applyQuaternion(pivot.parent.getWorldQuaternion(q).invert());
      pivot.quaternion.premultiply(q.setFromAxisAngle(axe, 0.32 * Math.sin(Math.PI * assise)));
    }
  }
  return { jouer, retirer, appliquer, get nom() { return geste?.nom; },
    arreter() { if (geste) geste.duree = Math.min(geste.duree, geste.temps + 0.23); } };
}

// Caler la semelle déformée plutôt que la boîte du modèle au repos.
// Garder les points extrêmes des pieds limite le coût pour les corps détaillés.
export function creerAppui(THREE, perso) {
  const { peau, modele, racine } = perso;
  const { position, skinIndex } = peau.geometry.attributes;
  const v = new THREE.Vector3(), points = new Map(), baseY = modele.position.y;
  racine.updateMatrixWorld(true);
  for (let i = 0; i < position.count; i++) {
    const os = peau.skeleton.bones[skinIndex.getX(i)];
    if (!/^(foot|ball|calf.*)_[lr]$/.test(os?.name)) continue;
    peau.getVertexPosition(i, v).applyMatrix4(peau.matrixWorld);
    const cle = os.name + ':' + Math.round(v.x * 40) + ':' + Math.round(v.z * 40);
    if (!points.has(cle) || points.get(cle).y > v.y) points.set(cle, { i, y: v.y });
  }
  const indices = Array.from(points.values(), p => p.i);
  let decalage = 0;
  function retirer() { modele.position.y = baseY; }
  function appliquer(cle, u) {
    retirer();
    if (indices.length && (cle === 'idle' || cle === 'walk' || cle === 'run')) {
      racine.updateMatrixWorld(true);
      let min = Infinity;
      for (const i of indices) {
        peau.getVertexPosition(i, v).applyMatrix4(peau.matrixWorld);
        min = Math.min(min, v.y);
      }
      // La course peut quitter le sol. Ne pas la rabattre à chaque foulée.
      const besoin = racine.position.y - min;
      decalage = cle === 'run' ? Math.max(decalage, besoin) : besoin;
    }
    modele.position.y += decalage * (1 - u);
  }
  return { retirer, appliquer };
}
