// Échantillon de drapé pour le plateau. Aucun article créé dans la garde-robe.
// Grille en mètres, simulation en coordonnées monde, contacts dans le repère du corps.
const COLS = 17, RANGS = 19, N = COLS * RANGS;

function brocart(THREE) {
  const taille = 256, pixels = new Uint8Array(taille * taille * 4);
  for (let y = 0; y < taille; y++) for (let x = 0; x < taille; x++) {
    const bord = Math.min(x, y, taille - 1 - x, taille - 1 - y);
    const losange = Math.abs((x + 4) % 24 - 12) + Math.abs(y - 20);
    const or = bord === 2 || bord === 3 || bord === 8 || (bord > 8 && (losange === 8 || losange <= 2));
    const couleur = or ? [242, 186, 100] : bord < 9 || y < 32 ? [17, 41, 62] : [24, 98, 114];
    const trame = (0.92 + 0.07 * ((x + 2 * y) % 3)) * (0.78 + 0.22 * y / taille);
    const i = 4 * (y * taille + x);
    for (let k = 0; k < 3; k++) pixels[i + k] = Math.round(couleur[k] * trame);
    pixels[i + 3] = 255;
  }
  const map = new THREE.DataTexture(pixels, taille, taille);
  map.colorSpace = THREE.SRGBColorSpace;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

// Profondeur de la peau vue du dos en -Z, recalculée après animation et IK.
// Le voisinage d'une cellule évite les trous entre les sommets échantillonnés.
function dos(THREE, peau, h) {
  const taille = 48, pas = h * 0.017, grille = new Float32Array(taille * taille);
  const indices = [], { skinIndex, position } = peau.geometry.attributes;
  const noms = peau.skeleton.bones.map(b => b.name);
  for (let i = 0; i < position.count; i += 5) {
    if (/^(spine|neck|clavicle|pelvis|upperarm|thigh)/.test(noms[skinIndex.getX(i)])) indices.push(i);
  }
  const v = new THREE.Vector3(), matrice = new THREE.Matrix4();
  let x, y;
  function mesurer(inverse, centre) {
    x = centre.x - 24 * pas;
    y = centre.y - 38 * pas;
    matrice.multiplyMatrices(inverse, peau.matrixWorld);
    grille.fill(Infinity);
    for (const i of indices) {
      peau.getVertexPosition(i, v).applyMatrix4(matrice);
      const a = Math.floor((v.x - x) / pas), b = Math.floor((v.y - y) / pas);
      if (a < 1 || b < 1 || a >= taille - 1 || b >= taille - 1) continue;
      for (let j = b - 1; j <= b + 1; j++) for (let k = a - 1; k <= a + 1; k++) {
        const s = j * taille + k;
        grille[s] = Math.min(grille[s], v.z);
      }
    }
    // Prolonger les reliefs par une pente douce là où un bras rencontre le dos.
    for (let i = taille + 1; i < grille.length; i++)
      grille[i] = Math.min(grille[i], Math.min(grille[i - 1], grille[i - taille]) + pas);
    for (let i = grille.length - taille - 2; i >= 0; i--)
      grille[i] = Math.min(grille[i], Math.min(grille[i + 1], grille[i + taille]) + pas);
  }
  function limite(p) {
    const u = (p.x - x) / pas - 0.5, v = (p.y - y) / pas - 0.5;
    const a = Math.floor(u), b = Math.floor(v);
    if (a < 0 || b < 0 || a >= taille - 1 || b >= taille - 1) return Infinity;
    const i = b * taille + a, melange = THREE.MathUtils.lerp;
    return melange(melange(grille[i], grille[i + 1], u - a),
      melange(grille[i + taille], grille[i + taille + 1], u - a), v - b) - 0.008 * h;
  }
  return { mesurer, limite };
}

export function creerTissu(THREE, { racine, peau, hauteur: h }) {
  const gauche = peau.skeleton.getBoneByName('upperarm_l'), droite = peau.skeleton.getBoneByName('upperarm_r');
  if (!gauche || !droite) return null;
  const surface = dos(THREE, peau, h);
  const geometrie = new THREE.PlaneGeometry(1, 1, COLS - 1, RANGS - 1);
  const positions = geometrie.attributes.position.setUsage(THREE.DynamicDrawUsage);
  const mat = new THREE.MeshStandardMaterial({ map: brocart(THREE), roughness: 0.88, side: THREE.DoubleSide });
  const cape = new THREE.Mesh(geometrie, mat);
  cape.name = 'Short cape';
  cape.castShadow = cape.receiveShadow = true;
  racine.add(cape);

  const vecteurs = n => Array.from({ length: n }, () => new THREE.Vector3());
  const p = vecteurs(N), avant = vecteurs(N), patron = vecteurs(N), attaches = vecteurs(COLS);
  const [g, d, centre, vitesse, local, ecart, origine] = vecteurs(7);
  const inverse = new THREE.Matrix4(), liens = [];
  let dernierPas = 0, detruit = false, assise;

  function lier(i, j, rigidite) {
    liens.push({ i, j, longueur: patron[i].distanceTo(patron[j]), rigidite });
  }
  function couper() {
    const largeur = THREE.MathUtils.clamp(g.distanceTo(d), 0.16 * h, 0.34 * h);
    for (let i = 0; i < N; i++) {
      const u = 2 * (i % COLS) / (COLS - 1) - 1, v = Math.floor(i / COLS) / (RANGS - 1);
      const pli = 0.008 * Math.cos(4 * Math.PI * u);
      patron[i].set(u * (largeur * 0.44 + v * 0.055 * h), -h * v * (0.32 - 0.03 * u * u), h * v * (pli - 0.075));
      if (i < COLS) continue;
      lier(i, i - COLS, 1);
      if (i % COLS) { lier(i, i - 1, 1); lier(i, i - COLS - 1, 0.55); }
      if (i % COLS < COLS - 1) lier(i, i - COLS + 1, 0.55);
      if (i % COLS >= 2) lier(i, i - 2, 0.32);
      if (i >= 2 * COLS) lier(i, i - 2 * COLS, 0.32);
    }
  }
  function contact(i) {
    if (Number.isFinite(assise)) p[i].y = Math.max(p[i].y, assise + 0.008 * h);
    local.copy(p[i]).applyMatrix4(inverse);
    const z = surface.limite(local);
    if (local.z > z) { local.z = z; p[i].copy(local).applyMatrix4(racine.matrixWorld); }
  }
  function integrer(dt, fraction) {
    const inertie = Math.exp(-2.8 * dt) * dt / (dernierPas || dt);
    dernierPas = dt;
    for (let i = 0; i < COLS; i++) p[i].lerpVectors(avant[i], attaches[i], fraction);
    for (let i = COLS; i < N; i++) {
      vitesse.subVectors(p[i], avant[i]).multiplyScalar(inertie).clampLength(0, 8 * dt);
      avant[i].copy(p[i]);
      p[i].add(vitesse);
      p[i].y -= 9.81 * dt * dt;
    }
    for (let tour = 0; tour < 5; tour++) {
      for (const { i, j, longueur, rigidite } of liens) {
        ecart.subVectors(p[i], p[j]);
        const fixe = j < COLS;
        ecart.multiplyScalar((1 - longueur / Math.max(1e-7, ecart.length())) * rigidite * (fixe ? 1 : 0.5));
        p[i].sub(ecart);
        if (!fixe) p[j].add(ecart);
      }
      for (let i = COLS; i < N; i++) {
        // Inextensibilité depuis la couture des épaules, même en cas d'accélération brusque.
        const ancre = p[i % COLS];
        ecart.subVectors(p[i], ancre).clampLength(0, -patron[i].y * 1.10);
        p[i].copy(ancre).add(ecart);
        p[i].y = Math.min(p[i].y, ancre.y + patron[i].y * 0.18);
        contact(i);
      }
    }
  }
  function appliquer(dt, niveauAssise) {
    if (detruit || (dt === 0 && dernierPas)) return;
    assise = niveauAssise;
    racine.updateMatrixWorld(true); // Actualise aussi la matrice de liaison inverse du SkinnedMesh.
    inverse.copy(racine.matrixWorld).invert();
    gauche.getWorldPosition(g).applyMatrix4(inverse);
    droite.getWorldPosition(d).applyMatrix4(inverse);
    centre.lerpVectors(g, d, 0.5);
    surface.mesurer(inverse, centre);
    if (!liens.length) couper();
    for (let i = 0; i < COLS; i++) {
      const u = i / (COLS - 1), a = attaches[i].lerpVectors(d, g, 0.06 + 0.88 * u);
      a.y += h * (0.031 - 0.012 * (2 * u - 1) ** 2);
      a.z = Math.min(a.z - h * 0.025, surface.limite(a));
      a.applyMatrix4(racine.matrixWorld);
      avant[i].copy(p[i]);
    }
    const milieu = attaches[(COLS - 1) / 2];
    if (!dernierPas || dt > 0.15 || milieu.distanceTo(origine) > 0.35 * h) {
      for (let i = 0; i < N; i++) {
        const a = i % COLS;
        p[i].subVectors(patron[i], patron[a]).applyQuaternion(racine.quaternion).add(attaches[a]);
        if (i >= COLS) contact(i);
        avant[i].copy(p[i]);
      }
      dernierPas = 1 / 90;
    } else if (dt > 0) {
      const n = Math.ceil(dt * 90);
      for (let i = 1; i <= n; i++) integrer(dt / n, i / n);
    }
    origine.copy(milieu);
    for (let i = 0; i < N; i++) {
      local.copy(p[i]).applyMatrix4(inverse);
      positions.setXYZ(i, local.x, local.y, local.z);
    }
    positions.needsUpdate = true;
    geometrie.computeVertexNormals();
    geometrie.computeBoundingSphere();
  }
  appliquer(0);
  return {
    appliquer,
    get vertices(){return positions.array;},
    restore(values){
      positions.array.set(values);positions.needsUpdate=true;
      geometrie.computeVertexNormals();geometrie.computeBoundingSphere();
    },
    detruire() {
      if (detruit) return;
      detruit = true;
      cape.removeFromParent();
      geometrie.dispose();
      mat.map.dispose();
      mat.dispose();
    },
  };
}
