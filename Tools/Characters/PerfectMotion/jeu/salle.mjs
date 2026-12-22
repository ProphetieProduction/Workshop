// La grande salle du plateau d'essai : une arène de ligue (Prophétie 2030) entourée de salons sur les trois quarts, baies vitrées sur la ville la nuit.
// Premier jet (27 nov. 2026) : dimensions réelles, éclairage soigné, meubles du Catalogue ; tout le reste est procédural. Navigateur seulement (canvas).
// Repère : Y vers le haut, 1 unité = 1 m, arène au centre (0,0), entrée au sud (z > 0), baies vitrées au nord (z < 0).
// Langue de l'interface (noyau/langue, clés perfectmotion.*) ; sans Langue (tests node) : le texte de repli.
const T = (k, v, repli) => { const L = globalThis.Langue, c = 'perfectmotion.' + k; return L && L.dicts && L.dicts.en && typeof L.dicts.en[c] === 'string' ? L.t(c, v) : (repli !== undefined ? repli : c); };
export const DIM = Object.freeze({
  largeur: 44, profondeur: 34, hauteur: 11,          // x de -22 à 22, z de -17 à 17
  arene: { rayon: 4.9, haut: 0.45, marches: [{ r: 5.4, h: 0.3 }, { r: 5.9, h: 0.15 }] },   // plateau de 9,8 m de diamètre, deux marches
  salons: { rayon: 10.5, angles: [150, 190, 230, 270, 310, 350, 30] },                     // en degrés depuis +x ; 50°–130° (le sud) reste libre : l'entrée
});

const rnd = (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();   // hasard répétable : la salle est toujours la même
const canevas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };

function texBruit(THREE, base, grain, taille = 512) {
  const [c, g] = canevas(taille, taille); g.fillStyle = base; g.fillRect(0, 0, taille, taille);
  for (let i = 0; i < 26000; i++) { const v = (rnd() - 0.5) * grain; g.fillStyle = v > 0 ? 'rgba(255,255,255,' + v + ')' : 'rgba(0,0,0,' + (-v) + ')'; g.fillRect(rnd() * taille, rnd() * taille, 2 + rnd() * 5, 2 + rnd() * 5); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
}
function texMarbre(THREE) {
  const [c, g] = canevas(1024, 1024); g.fillStyle = '#17171c'; g.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 26; i++) {
    g.beginPath(); let x = rnd() * 1024, y = rnd() * 1024; g.moveTo(x, y);
    for (let k = 0; k < 14; k++) { x += (rnd() - 0.35) * 150; y += (rnd() - 0.5) * 90; g.lineTo(x, y); }
    g.strokeStyle = 'rgba(' + (150 + rnd() * 80 | 0) + ',' + (140 + rnd() * 70 | 0) + ',' + (140 + rnd() * 60 | 0) + ',' + (0.05 + rnd() * 0.22) + ')'; g.lineWidth = 0.6 + rnd() * 2.2; g.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
}
function texHorizon(THREE) {   // la ville la nuit, vue des baies : ciel nuit, tours éclairées, lueur de l'eau
  const W = 4096, H = 1024, [c, g] = canevas(W, H);
  const ciel = g.createLinearGradient(0, 0, 0, H); ciel.addColorStop(0, '#04070f'); ciel.addColorStop(0.55, '#0c1630'); ciel.addColorStop(0.8, '#2a2347'); ciel.addColorStop(1, '#3b2a4a');
  g.fillStyle = ciel; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 260; i++) { g.fillStyle = 'rgba(255,255,255,' + (0.15 + rnd() * 0.5) + ')'; g.fillRect(rnd() * W, rnd() * H * 0.45, 1.5, 1.5); }   // étoiles
  const sol = H * 0.86;
  for (let couche = 0; couche < 3; couche++) {
    let x = -50; const ton = [26, 18, 12][couche];
    while (x < W) {
      const w = 50 + rnd() * 140, h = (couche === 0 ? 200 : couche === 1 ? 140 : 90) + rnd() * (couche === 0 ? 480 : 260);
      g.fillStyle = 'rgb(' + ton + ',' + (ton + 4) + ',' + (ton + 14) + ')'; g.fillRect(x, sol - h, w, h);
      const lumiere = couche === 0 ? 0.55 : 0.4;
      for (let yy = sol - h + 12; yy < sol - 8; yy += 14) for (let xx = x + 6; xx < x + w - 8; xx += 11) if (rnd() < lumiere) {
        const r = rnd(); g.fillStyle = r < 0.62 ? 'rgba(255,214,150,' + (0.4 + rnd() * 0.5) + ')' : r < 0.9 ? 'rgba(170,205,255,' + (0.35 + rnd() * 0.5) + ')' : 'rgba(255,90,110,0.7)'; g.fillRect(xx, yy, 5, 7);
      }
      if (couche === 0 && h > 560) { g.fillStyle = '#ff2a3c'; g.fillRect(x + w / 2 - 2, sol - h - 26, 4, 26); }   // balise de tour
      x += w + 6 + rnd() * 24;
    }
  }
  const eau = g.createLinearGradient(0, sol, 0, H); eau.addColorStop(0, 'rgba(120,90,170,0.55)'); eau.addColorStop(1, 'rgba(10,12,28,1)'); g.fillStyle = eau; g.fillRect(0, sol, W, H - sol);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
function texArene(THREE) {     // dessous lumineux discret du plateau : anneaux et octogone sur noir
  const S = 1024, [c, g] = canevas(S, S); g.fillStyle = '#000'; g.fillRect(0, 0, S, S); g.translate(S / 2, S / 2);
  g.strokeStyle = 'rgba(150,120,255,0.9)'; g.shadowColor = '#8a6bff'; g.shadowBlur = 14;
  [150, 260, 380, 470].forEach((r, i) => { g.lineWidth = i === 3 ? 5 : 2.5; g.beginPath(); g.arc(0, 0, r, 0, 6.2832); g.stroke(); });
  g.lineWidth = 3; g.beginPath();
  for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4 + Math.PI / 8; if (k) g.lineTo(Math.cos(a) * 300, Math.sin(a) * 300); else g.moveTo(Math.cos(a) * 300, Math.sin(a) * 300); }
  g.closePath(); g.stroke();
  for (let k = 0; k < 16; k++) { const a = k * Math.PI / 8; g.beginPath(); g.moveTo(Math.cos(a) * 150, Math.sin(a) * 150); g.lineTo(Math.cos(a) * 470, Math.sin(a) * 470); g.lineWidth = 1.2; g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function texBanniere(THREE, ligne1, ligne2) {
  const [c, g] = canevas(1024, 400); g.clearRect(0, 0, 1024, 400); g.textAlign = 'center'; g.shadowColor = '#37e9ff'; g.shadowBlur = 24;
  g.fillStyle = '#c8fbff'; g.font = 'bold 150px sans-serif'; g.fillText(ligne1, 512, 170); g.fillStyle = '#ff6f86'; g.font = '56px sans-serif'; g.fillText(ligne2, 512, 280);
  g.strokeStyle = 'rgba(55,233,255,0.8)'; g.lineWidth = 4; g.strokeRect(20, 20, 984, 360);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function texHalo(THREE) {
  const [c, g] = canevas(128, 128), r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.25, 'rgba(255,255,255,0.35)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

// Reflets du sol et des surfaces polies : une mini-pièce d'éclairage (panneaux chauds, froids, rouges, baie bleue) cuite en carte d'environnement.
export function envClub(THREE, rendu) {
  const s = new THREE.Scene();
  const pan = (col, w, h, x, y, z, ry, rx = 0) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(col), side: THREE.DoubleSide })); m.position.set(x, y, z); m.rotation.set(rx, ry, 0); s.add(m); };
  s.add(new THREE.Mesh(new THREE.BoxGeometry(80, 40, 60), new THREE.MeshBasicMaterial({ color: 0x07080b, side: THREE.BackSide })));
  pan(new THREE.Color(1, 0.82, 0.6).multiplyScalar(5), 22, 8, 0, 19.5, 0, 0, Math.PI / 2);      // plafonnier chaud
  pan(new THREE.Color(0.15, 0.35, 0.9).multiplyScalar(0.55), 60, 18, 0, 8, -29.5, 0);                // baie vitrée bleue au nord
  pan(new THREE.Color(1, 0.1, 0.18).multiplyScalar(4), 3, 14, -39, 6, 0, Math.PI / 2);             // rideaux rouges
  pan(new THREE.Color(1, 0.1, 0.18).multiplyScalar(4), 3, 14, 39, 6, 0, Math.PI / 2);
  pan(new THREE.Color(0.25, 0.9, 1).multiplyScalar(4), 40, 0.6, 0, 2, 29.5, 0);                    // néon froid au sud
  const pm = new THREE.PMREMGenerator(rendu), t = pm.fromScene(s, 0.02).texture; pm.dispose(); return t;
}

// Dimensionne un objet du Catalogue à la hauteur voulue (m) et pose sa base sur y=0, centré.
function caler(THREE, o, hauteur) {
  o.updateMatrixWorld(true); const b = new THREE.Box3().setFromObject(o), s = hauteur / Math.max(1e-6, b.max.y - b.min.y);
  const g = new THREE.Group(); o.scale.multiplyScalar(s); g.add(o); g.updateMatrixWorld(true);
  const b2 = new THREE.Box3().setFromObject(g); o.position.set(-(b2.min.x + b2.max.x) / 2, -b2.min.y, -(b2.min.z + b2.max.z) / 2);
  g.traverse(x => { if (x.isMesh) { x.castShadow = true; x.receiveShadow = true; } }); return g;
}

export const MEUBLES = {
  fauteuil: 'Catalog/Props/Furniture/Lounge Armchair/Lounge_Armchair.glb',
  table: 'Catalog/Props/Furniture/Coffee Table/Coffee_Table.glb',
  lampadaire: 'Catalog/Props/Furniture/Indoor Floor Lamp/Indoor_Floor_Lamp.glb',
};

// Repère local du meuble, face vers +Z. Mesure unique avant de placer les exemplaires.
export function creerFauteuil(THREE, modele, cuir) {
  const objet = modele ? caler(THREE, modele, 0.86) : new THREE.Group();
  if (!modele) {
    const a = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.45, 0.9), cuir);
    const d = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.5, 0.18), cuir);
    a.position.y = 0.3; d.position.set(0, 0.62, -0.36); objet.add(a, d);
  }
  const boite = new THREE.Box3().setFromObject(objet);
  const rayon = new THREE.Raycaster(new THREE.Vector3(0, boite.max.y + 0.1, 0), new THREE.Vector3(0, -1, 0));
  const centre = rayon.intersectObject(objet, true)[0];
  if (!centre && modele) return creerFauteuil(THREE, null, cuir);
  return { objet, assise: { hauteur: centre.point.y, bord: boite.max.z } };
}

// ctx = { THREE, rendu, charger(chemin) -> Promise<GLTF>, dire(texte) }
export async function construireSalle(ctx) {
  const { THREE } = ctx, G = new THREE.Group(); G.name = 'salle';
  const colliders = [], animes = [], interactifs = [], halo = texHalo(THREE);
  const mat = (o) => new THREE.MeshStandardMaterial(o);
  const boite = (w, h, d, m, x, y, z, ombre = true) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = ombre; G.add(o); return o; };
  const lueur = (couleur, x, y, z, taille, force = 1) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo, color: couleur, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: force })); s.position.set(x, y, z); s.scale.setScalar(taille); G.add(s); return s; };
  const { largeur: LX, profondeur: LZ, hauteur: LH } = DIM, X = LX / 2, Z = LZ / 2;

  // --- Sol : béton poli sombre qui reflète ---
  const bruit = texBruit(THREE, '#2b2b2f', 0.09); bruit.repeat.set(10, 8);
  const sol = new THREE.Mesh(new THREE.PlaneGeometry(LX, LZ), mat({ color: 0xffffff, map: bruit, roughness: 0.3, metalness: 0.12, envMapIntensity: 0.7 }));
  sol.rotation.x = -Math.PI / 2; sol.receiveShadow = true; G.add(sol);

  // --- Murs : baie vitrée au nord, panneaux sombres à led sur les côtés, mur sud avec l'entrée ---
  const noir = mat({ color: 0x23252d, roughness: 0.5, metalness: 0.3 }), acier = mat({ color: 0x23262d, roughness: 0.32, metalness: 0.85 });
  const hz = texHorizon(THREE);
  for (const [z, ech, h] of [[-95, 300, 80], [-150, 420, 110]]) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(ech, h), new THREE.MeshBasicMaterial({ map: hz, toneMapped: false, fog: false, color: z === -95 ? 0xffffff : 0x8a8aa8 })); p.position.set(0, h * 0.38, z); G.add(p);
  }
  for (let x = -X; x <= X + 0.01; x += 4) boite(0.18, LH - 1.2, 0.3, acier, x, (LH - 1.2) / 2 + 0.2, -Z + 0.1);   // meneaux
  boite(LX, 0.5, 0.4, acier, 0, LH - 0.4, -Z + 0.1); boite(LX, 0.25, 0.35, acier, 0, 0.12, -Z + 0.1);
  const vitre = new THREE.Mesh(new THREE.PlaneGeometry(LX, LH - 1.1), new THREE.MeshPhysicalMaterial({ color: 0x9fb7d8, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.07 })); vitre.position.set(0, LH / 2 - 0.2, -Z + 0.12); G.add(vitre);
  for (const sg of [-1, 1]) {
    boite(0.5, LH, LZ, noir, sg * (X + 0.25), LH / 2, 0);
    for (let z = -14, i = 0; z <= 14; z += 4.7, i++) { const led = new THREE.Mesh(new THREE.BoxGeometry(0.06, LH - 2.5, 0.12), new THREE.MeshBasicMaterial({ color: i % 2 ? 0x45e3ff : 0x8a6bff, toneMapped: false })); led.position.set(sg * (X - 0.04), LH / 2, z); G.add(led); }
  }
  boite(LX, LH, 0.5, noir, 0, LH / 2, Z + 0.25);
  boite(4.2, 3.4, 0.7, new THREE.MeshBasicMaterial({ color: 0x000000 }), 0, 1.7, Z + 0.2, false);   // l'ouverture de l'entrée (noire : rien derrière), puis son cadre
  boite(0.25, 3.5, 0.8, acier, -2.2, 1.75, Z + 0.2); boite(0.25, 3.5, 0.8, acier, 2.2, 1.75, Z + 0.2); boite(4.7, 0.25, 0.8, acier, 0, 3.55, Z + 0.2);

  // --- Rideaux de velours rouge ---
  const velours = new THREE.MeshPhysicalMaterial({ color: 0x9a0c20, emissive: 0x2a0309, roughness: 0.92, sheen: 1, sheenColor: new THREE.Color(0xff3a4a), sheenRoughness: 0.45, side: THREE.DoubleSide });
  const rideau = (x, z, ry, larg = 2.8) => {
    const g = new THREE.PlaneGeometry(larg, 9.6, 36, 1), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const u = p.getX(i) / larg; p.setZ(i, Math.sin(u * 22) * 0.16 + Math.sin(u * 9) * 0.1); }
    g.computeVertexNormals(); const m = new THREE.Mesh(g, velours); m.position.set(x, 5.4, z); m.rotation.y = ry; m.castShadow = true; G.add(m); return m;
  };
  for (const z of [-11, -3.5, 4, 11.5]) { rideau(-X + 0.7, z, Math.PI / 2); rideau(X - 0.7, z, -Math.PI / 2); }
  for (const x of [-18, -10, 10, 18]) rideau(x, -Z + 0.9, 0, 3.4);       // entre les meneaux de la baie

  // --- Plafond, poutres, anneau lumineux au-dessus de l'arène, colonnes ---
  const plafond = new THREE.Mesh(new THREE.PlaneGeometry(LX, LZ), mat({ color: 0x0b0c0f, roughness: 0.9 })); plafond.rotation.x = Math.PI / 2; plafond.position.y = LH; G.add(plafond);
  for (let x = -20; x <= 20; x += 5) { boite(0.5, 0.9, LZ, acier, x, LH - 0.45, 0); const l = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.04, LZ - 2), new THREE.MeshBasicMaterial({ color: 0xffc27a, toneMapped: false })); l.position.set(x + 0.28, LH - 0.92, 0); G.add(l); }
  const anneau = new THREE.Mesh(new THREE.TorusGeometry(6.2, 0.09, 12, 96), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.88, 0.7).multiplyScalar(2.5), toneMapped: false })); anneau.rotation.x = Math.PI / 2; anneau.position.y = LH - 0.5; G.add(anneau);
  for (const [x, z] of [[-15.5, -11], [-15.5, 0], [-15.5, 11], [15.5, -11], [15.5, 0], [15.5, 11]]) { boite(0.6, LH, 0.6, acier, x, LH / 2, z); colliders.push({ x, z, r: 0.5 }); }

  // --- L'arène : marbre noir, deux marches, plateau de verre éclairé par-dessous, anneau rouge, lueur cyan au pied ---
  const marbre = texMarbre(THREE), mMarbre = mat({ color: 0xffffff, map: marbre, roughness: 0.2, metalness: 0.25, envMapIntensity: 0.6 });
  const A = DIM.arene, cyl = (r, h, m, y) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 96), m); o.position.y = y; o.castShadow = o.receiveShadow = true; G.add(o); return o; };
  for (const mq of [...A.marches].reverse()) cyl(mq.r, mq.h, mMarbre, mq.h / 2);
  cyl(A.rayon, A.haut, mMarbre, A.haut / 2);
  const verre = new THREE.Mesh(new THREE.CylinderGeometry(A.rayon - 0.2, A.rayon - 0.2, 0.03, 96), new THREE.MeshPhysicalMaterial({ color: 0x0c0c12, roughness: 0.05, metalness: 0.3, clearcoat: 1, clearcoatRoughness: 0.03, emissive: 0xffffff, emissiveMap: texArene(THREE), emissiveIntensity: 0.9, envMapIntensity: 0.55 }));
  verre.position.y = A.haut + 0.015; verre.receiveShadow = true; G.add(verre);
  const anneauR = new THREE.Mesh(new THREE.TorusGeometry(A.rayon - 0.28, 0.045, 10, 128), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.1, 0.2).multiplyScalar(2.2), toneMapped: false })); anneauR.rotation.x = Math.PI / 2; anneauR.position.y = A.haut + 0.04; G.add(anneauR);
  const pied = new THREE.Mesh(new THREE.TorusGeometry(A.marches[1].r + 0.02, 0.035, 8, 128), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 0.9, 1).multiplyScalar(2), toneMapped: false })); pied.rotation.x = Math.PI / 2; pied.position.y = 0.04; G.add(pied);
  const lRouge = new THREE.PointLight(0xff1a30, 14, 12, 2); lRouge.position.set(0, A.haut + 0.6, 0); G.add(lRouge);
  const lCyan = new THREE.PointLight(0x37e9ff, 9, 12, 2); lCyan.position.set(0, 0.5, 0); G.add(lCyan);
  const spot = new THREE.SpotLight(0xfff1de, 1800, 40, 0.62, 0.55, 2); spot.position.set(0, LH - 0.6, 0.01); spot.target.position.set(0, 0, 0);
  spot.castShadow = true; spot.shadow.mapSize.set(2048, 2048); spot.shadow.bias = -0.0003; spot.shadow.normalBias = 0.03; G.add(spot, spot.target);

  // --- Bannières holographiques ---
  const bM = new THREE.MeshBasicMaterial({ map: texBanniere(THREE, T('jeu.arene', null, 'ARÈNE'), T('jeu.ligue', null, 'LIGUE OUVERTE · 2031')), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.FrontSide, toneMapped: false });
  for (const [x, z, ry] of [[0, -8.2, 0], [8.2, 0, -Math.PI / 2], [-8.2, 0, Math.PI / 2]]) {
    const b = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 1.8), bM); b.position.set(x, 6.6, z); b.rotation.y = ry; G.add(b);
    animes.push((t) => { b.position.y = 6.6 + Math.sin(t * 0.8 + x) * 0.06; });
  }

  // --- Salons : fauteuils et tables du Catalogue en cercle, sur les trois quarts ---
  const modeles = {}; if (ctx.dire) ctx.dire(T('jeu.meubles', null, 'Chargement des meubles…'));
  await Promise.all(Object.entries(MEUBLES).map(async ([k, c]) => { try { modeles[k] = (await ctx.charger(c)).scene; } catch (e) { modeles[k] = null; } }));
  const cuir = mat({ color: 0x2a1b17, roughness: 0.55 }), marbreTable = mat({ color: 0xffffff, map: marbre, roughness: 0.12, metalness: 0.2 });
  const { objet: fauteuil, assise } = creerFauteuil(THREE, modeles.fauteuil, cuir);
  const table = () => {
    if (modeles.table) return caler(THREE, modeles.table.clone(true), 0.42);
    const g = new THREE.Group(), p = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.5, 0.06, 40), marbreTable), f = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.35, 0.36, 24), acier);
    p.position.y = 0.42; f.position.y = 0.18; g.add(p, f); return g;
  };
  let nBougies = 0;
  for (const deg of DIM.salons.angles) {
    const a = deg * Math.PI / 180, R = DIM.salons.rayon, cx = Math.cos(a) * R, cz = Math.sin(a) * R, tx = -Math.sin(a), tz = Math.cos(a);   // (tx,tz) = tangente
    const t = table(); t.position.set(cx, 0, cz); G.add(t); colliders.push({ x: cx, z: cz, r: 0.75 });
    for (const [rad, tan] of [[1.5, 0], [-0.55, 1.45], [-0.55, -1.45]]) {   // [vers l'extérieur, tangent]
      const px = cx + Math.cos(a) * rad + tx * tan, pz = cz + Math.sin(a) * rad + tz * tan, f = fauteuil.clone(true);
      f.position.set(px, 0, pz); f.rotation.y = Math.atan2(cx - px, cz - pz); G.add(f); colliders.push({ x: px, z: pz, r: 0.55 });
      interactifs.push({ id: 'siege-' + interactifs.length, type: 'siege', nom: 'Fauteuil', verbe: "S'asseoir", x: px, z: pz, yaw: f.rotation.y, rayon: 1.3, assise });   // E : s'asseoir, face à la table
    }
    const bg = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.1, 10), new THREE.MeshBasicMaterial({ color: 0xffd9a0, toneMapped: false })); bg.position.set(cx, 0.5, cz); G.add(bg); lueur(0xffb560, cx, 0.58, cz, 0.55, 0.9);
    if (nBougies++ % 2 === 0) { const l = new THREE.PointLight(0xffa850, 7, 7, 2); l.position.set(cx, 0.8, cz); G.add(l); }
  }
  for (const [x, z] of [[-18, 13], [18, 13], [-18, -13], [18, -13], [0, -14.5]]) {   // lampadaires
    if (modeles.lampadaire) { const l = caler(THREE, modeles.lampadaire.clone(true), 1.75); l.position.set(x, 0, z); G.add(l); } else boite(0.08, 1.7, 0.08, acier, x, 0.85, z);
    colliders.push({ x, z, r: 0.3 }); const pl = new THREE.PointLight(0xff9a55, 9, 9, 2); pl.position.set(x, 1.6, z); G.add(pl); lueur(0xff9a55, x, 1.65, z, 1.2, 0.8);
  }

  // --- Lumière d'ambiance ---
  G.add(new THREE.HemisphereLight(0x6a7ab0, 0x1a1012, 0.55));
  for (const sg of [-1, 1]) for (const z of [-8, 8]) { const l = new THREE.PointLight(0xff2a40, 22, 11, 2); l.position.set(sg * (X - 2.2), 3.5, z); G.add(l); }   // rideaux rouges éclairés
  const nord = new THREE.PointLight(0x4a6ad0, 16, 22, 2); nord.position.set(0, 4, -13); G.add(nord);

  // --- Interface avec le personnage ---
  const hauteurSol = (x, z) => { const d = Math.hypot(x, z); if (d <= A.rayon - 0.05) return A.haut; for (const m of A.marches) if (d <= m.r) return m.h; return 0; };
  const limites = { x0: -X + 1.0, x1: X - 1.0, z0: -Z + 1.2, z1: Z - 0.8 };
  const miseAJour = (dt, t) => { animes.forEach(f => f(t)); lRouge.intensity = 13 + Math.sin(t * 1.3) * 1.2; };
  return { groupe: G, hauteurSol, colliders, interactifs, limites, depart: { x: 0, z: 13, yaw: Math.PI }, miseAJour, spot };
}
