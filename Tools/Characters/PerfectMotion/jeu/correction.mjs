// Corrections d'une animation : une rotation ajoutée à un os, sur toute l'animation, autour d'un instant ou sur une plage, avec un fondu de 0,15 s.
// Même logique que l'éditeur historique de Perfect Motion (page.html), reprise ici pour le mode pause du jeu.
// correction = { os, rx, ry, rz (degrés), portee: 'tout' | 'ici' | 'plage', ici, t0, t1 (secondes de l'animation d'origine) }

export function poids(c, t, duree) {   // 1 dans la zone, fondu en cosinus de 0,15 s autour
  let a = 0, b = duree;
  if (c.portee === 'ici') { a = c.ici - 0.3; b = c.ici + 0.3; } else if (c.portee === 'plage') { a = Math.min(c.t0, c.t1); b = Math.max(c.t0, c.t1); }
  if (t >= a && t <= b) return 1;
  const d = t < a ? a - t : t - b, f = 0.15;
  return d >= f ? 0 : 0.5 * (1 + Math.cos(Math.PI * d / f));
}

export function appliquer(THREE, clip, liste) {   // modifie le clip (copie) : multiplie la rotation de l'os image par image
  const q = new THREE.Quaternion(), off = new THREE.Quaternion(), id = new THREE.Quaternion(), e = new THREE.Euler();
  for (const c of liste) {
    const piste = clip.tracks.find(p => p.name === c.os + '.quaternion');
    if (c.cles) {   // correction « image par image » (verrou d'un pied ou d'une main) : cles = [[numéro d'image, rotation ajoutée [x,y,z,w]], ...]
      if (piste) for (const [i, a] of c.cles) { if (i * 4 + 3 < piste.values.length) q.fromArray(piste.values, i * 4).multiply(off.fromArray(a)).toArray(piste.values, i * 4); }
      continue;
    }
    if ((!c.rx && !c.ry && !c.rz) || !piste) continue;
    e.set(THREE.MathUtils.degToRad(c.rx), THREE.MathUtils.degToRad(c.ry), THREE.MathUtils.degToRad(c.rz));
    const plein = new THREE.Quaternion().setFromEuler(e);
    for (let i = 0; i < piste.times.length; i++) {
      const w = poids(c, piste.times[i], clip.duration); if (!w) continue;
      off.copy(id).slerp(plein, w); q.fromArray(piste.values, i * 4).multiply(off).toArray(piste.values, i * 4);
    }
  }
  return clip;
}
