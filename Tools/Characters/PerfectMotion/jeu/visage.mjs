// Les rigs Tripo humains n'ont ni paupières, ni mâchoire articulée, ni morphs.
// Repères mesurés sur les surfaces texturées Game-ready UE5 (millèmes d'unité
// du maillage avant skinning, Y en haut, Z vers le nez). Le nombre de sommets
// et la profondeur locale servent à refuser une version non calibrée.
// [sommets, œil gauche image x,y, œil droit x,y, lèvres x,y, profondeur lèvres]
const REPERES = new Map([
  ['Homme-base',    [19516, -20,911, 18,912, -1,869, 63]],
  ['Femme-base',    [19665, -18,907, 24,909,  4,868, 69]],
  ['Femme-colosse', [19516, -18,912, 22,913,  2,874, 65]],
  ['Femme-grosse',  [20826, -23,910, 19,916,  5,874, 69]],
  ['Femme-maigre',  [19620, -14,912, 22,912,  5,874, 63]],
  ['Femme-vieille', [18506, -20,910, 25,912,  2,871, 69]],
  ['Homme-colosse', [18774, -18,926, 20,928, -1,891,102]],
  ['Homme-gros',    [19398, -21,902, 21,903,  0,863, 45]],
  ['Homme-maigre',  [19206, -24,898, 14,898, -4,859, 71]],
  ['Homme-vieux',   [18372, -28,898, 17,898, -4,853, 99]],
]);
const indisponible = Object.freeze({
  disponible: false, appliquer() {}, retirer() {}, detruire() {}, centre: () => null, avant: () => null,
});
const saturer = v => Math.max(0, Math.min(1, v));
function fondu(v) { const t = saturer(v); return t * t * (3 - 2 * t); }
const zone = (x, y, largeur, hauteur) => fondu(1 - Math.hypot(x / largeur, y / hauteur));
const suivre = (v, cible, dt, tau) => cible + (v - cible) * Math.exp(-dt / tau);

// Une seule passe sur les sommets au chargement. Le nez, les oreilles,
// l'arrière de la tête et le cou restent hors des zones d'influence.
function preparer(peau, repere) {
  const [, xg, yg, xd, yd, xb, yb, zb] = repere;
  const { position: p, skinIndex, skinWeight } = peau.geometry.attributes;
  const tetes = peau.skeleton.bones.map(b => /^(head|neck_0[12])$/.test(b.name));
  const points = [], guides = [[xg, yg], [xd, yd], [xb, yb]].map(([x,y]) => ({ x, y, d: Infinity }));
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) * 1000;
    if (y < yb - 39 || y > Math.max(yg, yd) + 30) continue;
    const x = p.getX(i) * 1000, z = p.getZ(i) * 1000;
    if (Math.abs(x - xb) > 52 || z < zb - 35 || z > zb + 22) continue;
    let poids = 0;
    for (let k = 0; k < 4; k++) if (tetes[skinIndex.getComponent(i,k)]) poids += skinWeight.getComponent(i,k);
    const face = fondu((z - zb + 35) / 18) * fondu(poids / 0.48);
    if (!face) continue;
    for (const g of guides) {
      const d = Math.hypot(x - g.x, y - g.y);
      if (d < g.d) Object.assign(g, { d, i, z });
    }
    const gauche = x < (xg + xd) / 2;
    const u = x - (gauche ? xg : xd), v = y - (gauche ? yg : yd);
    const a = x - xb, b = y - yb - a * (yd - yg) / (xd - xg), cote = Math.sign(a);
    const oeil = fondu((16 - Math.abs(u)) / 9) * fondu((12 - Math.abs(v)) / 7);
    const sourcil = zone(u, v - 10, 21, 13);
    const commissure = zone(Math.hypot(a, 6) - 21, b, 22, 17);
    const joue = zone(u, v + 14, 21, 18);
    const bas = fondu((4 - b) / 9) * fondu((38 - Math.abs(a)) / 22) * fondu((b + 39) / 19);
    const levre = zone(a, b - 4, 20, 8);
    if (!(oeil || sourcil || commissure || joue || bas || levre)) continue;
    points.push({
      i, facteur: face / 1000,
      paupiere: -(v + 1) * oeil * 0.94,
      sourireX: Math.tanh(a / 10) * 2.5 * commissure, sourireY: 5.4 * commissure + 2.3 * joue - 0.9 * oeil,
      colereX: -cote * 2.4 * sourcil, colereY: (-2.9 + 0.24 * u * (gauche ? -1 : 1)) * sourcil - 2.9 * commissure,
      voixX: -0.11 * a * bas, voixY: -8.6 * bas + 0.9 * levre, voixZ: -2.4 * bas + 0.7 * levre,
    });
  }
  if (guides.some(g => g.d > 7) || Math.abs(guides[2].z - zb) > 12 || points.length < 40) return null;
  return { points, guides };
}

// Les lèvres sont soudées et peintes sur la même surface. Ombrer la fente
// entre les lèvres pendant leur écartement évite d'étirer une ligne de peau
// couleur chair. Le masque suit le maillage avant le skinning et le relief.
function ombreBouche(THREE, materiau, repere) {
  if (!materiau?.isMeshStandardMaterial) return null;
  const [, xg, yg, xd, yd, xb, yb, zb] = repere;
  const copie = materiau.clone();
  const bouche = new THREE.Vector4(xb, yb, zb, (yd - yg) / (xd - xg));
  const mouvement = new THREE.Vector2();
  copie.onBeforeCompile = (shader,rendu) => {
    materiau.onBeforeCompile(shader,rendu);
    shader.uniforms.pmBouche = { value: bouche };
    shader.uniforms.pmVoix = { value: mouvement };
    shader.vertexShader = 'varying vec3 pmLocal;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\npmLocal = position * 1000.0;');
    shader.fragmentShader = 'varying vec3 pmLocal; uniform vec4 pmBouche; uniform vec2 pmVoix;\n' +
      shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      vec3 levres = pmLocal - pmBouche.xyz;
      if (pmVoix.x > 0.02 && abs(levres.x) < 17.0 && abs(levres.z) < 14.0) {
        float x = levres.x / (14.0 - 2.0 * pmVoix.x);
        float y = levres.y - levres.x * pmBouche.w + 3.7 * pmVoix.x - pmVoix.y * (0.45 + 3.8 * x * x);
        float bord = length(vec2(x, y / (3.8 * pmVoix.x)));
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.12, 0.05, 0.07),
          (1.0 - smoothstep(0.70, 1.1, bord)) * smoothstep(0.02, 0.42, pmVoix.x));
      }`);
  };
  return { copie, mouvement };
}

export function creerVisage(THREE, perso) {
  const peau = perso?.peau, originale = peau?.geometry, repere = REPERES.get(perso?.article);
  const attr = originale?.attributes;
  if (!repere || !perso.modele || !peau?.isSkinnedMesh || !peau.skeleton?.getBoneByName('head') ||
      attr?.position?.count !== repere[0] || !attr.skinIndex || !attr.skinWeight) return indisponible;
  const donnees = preparer(peau, repere);
  if (!donnees) return indisponible;
  const { points, guides } = donnees;
  const copie = originale.clone(), cible = copie.attributes.position.setUsage(THREE.DynamicDrawUsage);
  const base = attr.position, materiau = peau.material;
  const ombre = ombreBouche(THREE, materiau, repere);
  let blink = 0, age = 0, prochain = 1.8, cycle = 0, sourire = 0, colere = 0, voix = 0, detruit = false;
  const intervalles = [3.8, 2.6, 4.5, 3.1];
  function appliquer(dt, expression = 'neutral', amplitude = 0) {
    if (detruit) return;
    dt = Number.isFinite(dt) ? Math.max(0, dt) : 0;
    age += dt;
    if (age > prochain + 0.2) prochain = age + intervalles[cycle++ % intervalles.length];
    const t = age - prochain; blink = fondu(t / 0.065) * fondu((0.2 - t) / 0.115);
    sourire = suivre(sourire, expression === 'smile' ? 1 : 0, dt, 0.105);
    colere = suivre(colere, expression === 'angry' ? 1 : 0, dt, 0.09);
    const niveau = Number.isFinite(amplitude) ? saturer(amplitude) : 0;
    voix = suivre(voix, niveau, dt, niveau > voix ? 0.023 : 0.055);
    draw();
  }
  function restore(values){
    [sourire,colere,voix,blink]=values;
    draw();
  }
  function draw(){
    if (Math.max(blink, sourire, colere, voix) < 0.001) return retirer();
    for (const p of points) {
      const { i, facteur } = p;
      cible.setXYZ(i,
        base.getX(i) + facteur * (sourire * p.sourireX + colere * p.colereX + voix * p.voixX),
        base.getY(i) + facteur * (sourire * p.sourireY + colere * p.colereY + blink * p.paupiere + voix * p.voixY),
        base.getZ(i) + facteur * voix * p.voixZ);
    }
    cible.needsUpdate = true;
    peau.geometry = copie;
    if (ombre) {
      ombre.mouvement.set(voix, sourire - 0.55 * colere);
      peau.material = ombre.copie;
    }
  }
  function retirer() {
    if (peau.geometry === copie) peau.geometry = originale;
    if (ombre && peau.material === ombre.copie) peau.material = materiau;
  }
  function detruire() {
    if (detruit) return;
    retirer(); copie.dispose(); ombre?.copie.dispose(); detruit = true;
  }
  // Les guides suivent la pose de la tête, sans répercuter le battement
  // des paupières ni les mouvements de bouche sur la caméra.
  function guide(n, dz = 0) {
    const i = guides[n].i, p = new THREE.Vector3().fromBufferAttribute(base, i);
    p.z += dz;
    return peau.applyBoneTransform(i, p).applyMatrix4(peau.matrixWorld);
  }
  function centre() {
    if (detruit) return null;
    // SkinnedMesh actualise bindMatrixInverse dans updateMatrixWorld.
    perso.modele.parent?.updateWorldMatrix(true, false);
    perso.modele.updateMatrixWorld(true);
    return guide(0).lerp(guide(1), 0.5).lerp(guide(2), 0.36);
  }
  function avant() {
    if (detruit) return null;
    // SkinnedMesh actualise bindMatrixInverse dans updateMatrixWorld.
    perso.modele.parent?.updateWorldMatrix(true, false);
    perso.modele.updateMatrixWorld(true);
    return guide(0, 0.01).sub(guide(0)).normalize();
  }
  return { appliquer, restore, retirer, detruire, centre, avant, get canaux() { return [sourire,colere,voix,blink]; }, get disponible() { return !detruit; } };
}
