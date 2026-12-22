// Cabine 3D de Crazy Threads (Steve, 29 nov. 2026) : les pièces détourées portées par un corps de base du Catalogue (Homme base par défaut).
// Script classique : window.CABINE.ouvrir(el) -> { modele(chemin), habiller(compo), marcher(oui), tourner(oui), arreter() }.
// Méthode : chaque pièce = une « coque », copie du maillage du corps gonflée de quelques millimètres, qui partage son squelette (elle suit
// les animations). La découpe y est projetée de face (et la même de dos), dans une boîte du corps calculée ainsi :
//   - la pièce a la silhouette de la personne de sa photo, de la tête aux pieds : la boîte = sa zone dans la photo, ramenée à l'échelle
//     du mannequin (sommet du crâne et sol alignés, centres alignés) : la pièce tombe où elle était portée ;
//   - sinon : une boîte par emplacement d'après les os (épaules-bassin pour un haut, bassin-chevilles pour un bas…), découpe ajustée dedans.
// Seuls les sommets des os permis pour l'emplacement la reçoivent (jamais un pantalon sur les mains, ni un haut sur le visage).
// Dépend de window.VISIONNEUSE (three.js local r181, adapterClip pour jouer les animations UE5 sur le corps).
'use strict';
(function (racine) {
  const VIS = () => racine.VISIONNEUSE;
  const T = (k, v) => (racine.Langue ? racine.Langue.t('crazythreads.cabine.' + k, v) : k);
  const ETAT = Object.freeze({ REPOS: 'repos', MARCHE: 'marche' }); // machine à états explicite de la cabine
  const OS_SLOT = {
    'sous-vetement-de-base': /^(pelvis|spine_01|thigh)/,
    bas: /^(pelvis|spine_01|thigh|calf)/,
    haut: /^(spine|clavicle|upperarm|lowerarm|neck|pelvis)/,
    robe: /^(spine|clavicle|neck|pelvis|thigh|calf)/,
    manteau: /^(spine|clavicle|upperarm|lowerarm|neck|pelvis|thigh)/,
    souliers: /^(foot|ball|calf)/,
    chapeau: /^head/,
    accessoire: /^(pelvis|spine|neck|clavicle)/,
  };
  const COUCHE = { 'sous-vetement-de-base': 1, bas: 2, souliers: 2, chapeau: 2, haut: 3, robe: 3, manteau: 4.5, accessoire: 5.5 }; // gonflement (x 0,25 % de la taille)
  const ORDRE = ['sous-vetement-de-base', 'bas', 'souliers', 'haut', 'robe', 'manteau', 'chapeau', 'accessoire'];
  const cacheGlb = {}, cacheImg = {};

  async function ouvrir(el) {
    const { THREE, FBXLoader, GLTFLoader, OrbitControls, RoomEnvironment } = await VIS().chargerThree();
    el.innerHTML = '<div class="cab-3d"><div class="cab-msg"></div></div>';
    const boite = el.querySelector('.cab-3d'), msg = boite.querySelector('.cab-msg');
    const dire = t => { msg.textContent = t || ''; msg.hidden = !t; };
    const larg = () => Math.max(200, boite.clientWidth), haut = () => Math.max(200, boite.clientHeight);
    const rendu = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    rendu.setPixelRatio(Math.min(2, racine.devicePixelRatio || 1)); rendu.setSize(larg(), haut()); rendu.outputColorSpace = THREE.SRGBColorSpace;
    boite.appendChild(rendu.domElement);
    const scene = new THREE.Scene(); scene.background = new THREE.Color(0x23262c);
    const pmrem = new THREE.PMREMGenerator(rendu); scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.add(new THREE.HemisphereLight(0xffffff, 0x445066, 1.6));
    const soleil = new THREE.DirectionalLight(0xffffff, 2.0); soleil.position.set(1.5, 4, 3); scene.add(soleil);
    const cam = new THREE.PerspectiveCamera(32, larg() / haut(), 0.01, 1000);
    const ctrl = new OrbitControls(cam, rendu.domElement); ctrl.enableDamping = true; ctrl.enablePan = false; ctrl.autoRotateSpeed = 3;
    const sol = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.MeshStandardMaterial({ color: 0x30343b, roughness: 1 })); sol.rotation.x = -Math.PI / 2; scene.add(sol);
    const ro = new ResizeObserver(() => { rendu.setSize(larg(), haut()); cam.aspect = larg() / haut(); cam.updateProjectionMatrix(); }); ro.observe(boite);
    let enMarche = true, raf = 0, M = null, jeton = 0, compoCourante = {}, etat = null;
    const horloge = new THREE.Clock();
    const boucle = () => { if (!enMarche) return; raf = requestAnimationFrame(boucle); const dt = Math.min(0.05, horloge.getDelta()); if (M && M.mixer) { M.mixer.update(dt); recaler(M); } ctrl.update(); rendu.render(scene, cam); };
    boucle();

    // ---- mannequin : chargement et mesures au repos ----
    async function modele(chemin) {
      const j = ++jeton; dire(T('chargement'));
      if (!cacheGlb[chemin]) cacheGlb[chemin] = new GLTFLoader().loadAsync(VIS().url('fichier', { chemin }), e => { if (e.total && j === jeton) dire(T('chargementPct', { p: Math.round(e.loaded / e.total * 100) })); }).catch(e => { delete cacheGlb[chemin]; throw e; });
      const g = await cacheGlb[chemin]; if (j !== jeton) return;
      if (M) { if (M.mixer) M.mixer.stopAllAction(); scene.remove(M.racine); M.coques.forEach(c => { c.geometry.dispose(); c.material.dispose(); }); }
      const perso = g.scene; perso.position.set(0, 0, 0); perso.rotation.set(0, 0, 0); perso.updateMatrixWorld(true);
      // remettre au repos si le modèle a déjà servi (cache) : la pose du fichier est gardée au premier chargement
      if (!perso.userData.cabRepos) VIS().garderRepos(perso); else VIS().remettreRepos(perso);
      perso.userData.cabRepos = true;
      const racineM = new THREE.Group(); racineM.add(perso); scene.add(racineM); racineM.updateMatrixWorld(true);
      let corps = null; perso.traverse(x => { if (x.isSkinnedMesh && (!corps || x.geometry.attributes.position.count > corps.geometry.attributes.position.count)) corps = x; });
      if (!corps) throw new Error(T('sansSquelette'));
      const b0 = new THREE.Box3().setFromObject(perso); perso.position.y -= b0.min.y; racineM.updateMatrixWorld(true);
      corps.skeleton.update();
      const os = {}; corps.skeleton.bones.forEach(b => { os[b.name] = b; });
      const W = n => (os[n] ? os[n].getWorldPosition(new THREE.Vector3()) : null);
      // repère du corps : droite (du personnage) d'après les cuisses, avant = haut x droite
      const droite = W('thigh_r') && W('thigh_l') ? W('thigh_r').sub(W('thigh_l')).setY(0).normalize() : new THREE.Vector3(-1, 0, 0);
      const avant = new THREE.Vector3(0, 1, 0).cross(droite).normalize(), ecran = droite.clone().negate(); // ecran = droite de celui qui regarde
      const geo = corps.geometry, n = geo.attributes.position.count, P = new Float32Array(n * 2), v = new THREE.Vector3();
      let yMin = Infinity, yMax = -Infinity;
      for (let i = 0; i < n; i++) {
        v.fromBufferAttribute(geo.attributes.position, i); corps.applyBoneTransform(i, v); v.applyMatrix4(corps.matrixWorld);
        P[i * 2] = v.dot(ecran); P[i * 2 + 1] = v.y; if (v.y < yMin) yMin = v.y; if (v.y > yMax) yMax = v.y;
      }
      // os dominant de chaque sommet (pour les zones permises)
      const si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight, dom = new Uint16Array(n);
      for (let i = 0; i < n; i++) { let m = 0, k = 0; for (let c = 0; c < 4; c++) { const w = sw.getComponent(i, c); if (w > m) { m = w; k = si.getComponent(i, c); } } dom[i] = k; }
      const noms = corps.skeleton.bones.map(b => b.name);
      const H = yMax - yMin, sx = n2 => { const p = W(n2); return p ? p.dot(ecran) : 0; }, yy = n2 => { const p = W(n2); return p ? p.y : 0; };
      M = { chemin, racine: racineM, perso, corps, os, P, dom, noms, H, yMin, yMax, ecran, avant, coques: new Map(), mixer: null, actions: {}, sx, yy, cx: sx('pelvis') };
      M.c0 = cap(M); // cap du repos AVANT les animations (adapterClip remet le squelette en pose de liaison, tournée sur ces rigs)
      sol.scale.setScalar(H * 0.45);
      const c = new THREE.Vector3(0, yMin + H * 0.52, 0);
      cam.near = H / 100; cam.far = H * 50; cam.updateProjectionMatrix();
      cam.position.copy(c).addScaledVector(avant, H * 2.3).add(new THREE.Vector3(0, H * 0.05, 0)); ctrl.target.copy(c); ctrl.update();
      dire('');
      await habiller(compoCourante);
      animer(chemin, j);
      return M;
    }

    // ---- animations : repos et marche du modèle (ou bibliothèque commune), sur place ----
    async function animer(chemin, j) {
      let L = {}; try { L = await (await fetch(VIS().url('locomotion', { modele: chemin }))).json(); } catch (e) { L = {}; }
      if (j !== jeton) return;
      const m = M; m.mixer = new THREE.AnimationMixer(m.perso);
      for (const [e, cle] of [[ETAT.REPOS, 'repos'], [ETAT.MARCHE, 'marche']]) {
        if (!L[cle]) continue;
        try { const f = await new FBXLoader().loadAsync(VIS().url('fichier', { chemin: L[cle] })); VIS().garderRepos(f); const clip = (f.animations || [])[0]; if (clip && j === jeton) m.actions[e] = m.mixer.clipAction(VIS().adapterClip(THREE, f, clip, m.perso)); } catch (er) { /* sans cette animation */ }
      }
      if (j !== jeton) return;
      etat = null; aller(voulu);
    }
    // Cap des hanches (cuisse droite - gauche). Les clips Tripo font tourner le corps quelques images après le départ : on mesure
    // sur les 30 premières images de chaque état, en moyenne (la marche balance les hanches), puis on tourne le corps pour qu'il garde
    // le regard du repos (même but que VISIONNEUSE.essayer).
    function cap(m) { const o = m.os; if (!o.thigh_r || !o.thigh_l) return null; m.racine.updateMatrixWorld(true);
      const d = o.thigh_r.getWorldPosition(new THREE.Vector3()).sub(o.thigh_l.getWorldPosition(new THREE.Vector3())); return Math.atan2(d.x, d.z); }
    const enveloppe = a => Math.atan2(Math.sin(a), Math.cos(a));
    function recaler(m) {
      const r = m.recal; if (!r || m.c0 === null) return; const c = cap(m); if (c === null) return;
      const vise = m.perso.rotation.y + enveloppe(m.c0 - c); r.s += Math.sin(vise); r.c += Math.cos(vise);
      if (++r.n >= 30) { m.perso.rotation.y = Math.atan2(r.s, r.c); m.recal = null; }
    }
    let voulu = ETAT.REPOS;
    function aller(nv) {
      voulu = nv; if (!M || !M.mixer || nv === etat) return;
      const a = M.actions[nv], av = etat ? M.actions[etat] : null; etat = nv; if (!a) return;
      a.enabled = true; a.reset(); a.setEffectiveWeight(1); a.play(); if (av && av !== a) av.crossFadeTo(a, 0.3, false);
      M.recal = { n: 0, s: 0, c: 0 };
    }

    // ---- une pièce : boîte, texture, coque ----
    function boiteDe(a, img) {
      const m = M, s = a.silhouette, z = a.zone;
      if (s && s.entier && z) { // place qu'elle avait sur la personne
        const r = s.ratio || 1, k = m.H / (s.h / 100), scx = (s.x + s.w / 2) / 100 * r;
        const x0 = m.cx + (z.x / 100 * r - scx) * k, y1 = m.yMax - (z.y - s.y) / 100 * k;
        return { x0, x1: x0 + z.w / 100 * r * k, y1, y0: y1 - z.h / 100 * k };
      }
      // sinon : boîte de l'emplacement d'après les os, découpe ajustée dedans (proportions gardées)
      const epaules = Math.abs(m.sx('upperarm_l') - m.sx('upperarm_r')) || m.H * 0.22, hanches = Math.abs(m.sx('thigh_l') - m.sx('thigh_r')) || m.H * 0.1;
      const cou = m.yy('neck_01') || m.yMax - m.H * 0.15, bassin = m.yy('pelvis') || m.yMin + m.H * 0.53, cheville = m.yy('foot_l') || m.yMin + m.H * 0.05;
      const B = {
        haut: [epaules * 1.7, cou + m.H * 0.02, bassin - m.H * 0.04, 'haut'], manteau: [epaules * 1.9, cou + m.H * 0.03, bassin - m.H * 0.2, 'haut'],
        robe: [epaules * 1.8, cou + m.H * 0.02, cheville, 'haut'], bas: [hanches * 2.6, bassin + m.H * 0.05, cheville, 'haut'],
        'sous-vetement-de-base': [hanches * 2.4, bassin + m.H * 0.04, bassin - m.H * 0.08, 'haut'], souliers: [hanches * 2.2, cheville + m.H * 0.05, m.yMin, 'bas'],
        chapeau: [m.H * 0.16, m.yMax + m.H * 0.02, m.yMax - m.H * 0.08, 'bas'], accessoire: [m.H * 0.25, bassin + m.H * 0.05, bassin - m.H * 0.1, 'haut'],
      }[a.slot] || [epaules * 1.7, cou, bassin, 'haut'];
      const [bw, yH, yB, ancre] = B, bh = yH - yB, asp = img.width / img.height;
      let w = bw, h = bw / asp; if (h > bh) { h = bh; w = bh * asp; }
      const x0 = m.cx - w / 2;
      return ancre === 'haut' ? { x0, x1: x0 + w, y1: yH, y0: yH - h } : { x0, x1: x0 + w, y0: yB, y1: yB + h };
    }
    // Tissu de la découpe par rangée de pixels : premier et dernier pixel opaque (x), lissés sur quelques rangées ; -1 = rangée vide
    function rangsTissu(img) {
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const cx = c.getContext('2d', { willReadFrequently: true }); cx.drawImage(img, 0, 0);
      const d = cx.getImageData(0, 0, img.width, img.height).data, L = new Float32Array(img.height).fill(Infinity), R = new Float32Array(img.height).fill(-Infinity);
      const C1 = new Float32Array(img.height), C2 = new Float32Array(img.height); // fin de la part gauche, début de la part droite
      for (let j = 0; j < img.height; j++) {
        let dv = -1, vide = 0, gd = 0, gs = -1;
        for (let i = 0; i < img.width; i++) {
          if (d[(j * img.width + i) * 4 + 3] > 128) { if (i < L[j]) L[j] = i; R[j] = i + 1; if (vide > gd && dv >= 0) { gd = vide; gs = dv; } vide = 0; dv = i + 1; }
          else if (dv >= 0) vide++;
        }
        if (gs >= 0 && gd >= 2) { C1[j] = gs; C2[j] = gs + gd; } else { C1[j] = C2[j] = (L[j] + R[j]) / 2; }
      }
      lisser(L, R, 3);
      // resserrer de 8 % (6 px au plus) : le bord de la découpe est adouci et teinté par le fond de la photo ; vu de côté, le flanc du corps l'afficherait
      for (let j = 0; j < img.height; j++) { if (!(R[j] > L[j])) { L[j] = -1; R[j] = -1; continue; } const e = Math.min(6, (R[j] - L[j]) * 0.08); L[j] += e; R[j] -= e; }
      lisser(C1, C2, 3);
      // tissu plein : dans chaque part de chaque rangée, un pixel transparent prend la couleur du pixel opaque le plus proche
      // (bords irréguliers et petits trous du détourage ne laissent plus voir la peau ; la forme vient des rangées et des os)
      const plein = cx.getImageData(0, 0, img.width, img.height), q = plein.data, W = img.width;
      for (let j = 0; j < img.height; j++) {
        if (!(R[j] > L[j])) continue;
        const parts = C2[j] > C1[j] + 1 ? [[L[j], C1[j]], [C2[j], R[j]]] : [[L[j], R[j]]];
        for (const [a0, a1] of parts) {
          const i0 = Math.max(0, Math.floor(a0) - 3), i1 = Math.min(W - 1, Math.ceil(a1) + 3); if (i1 < i0) continue; let der = -1; // part vide après lissage
          const gauche = new Int32Array(i1 - i0 + 1).fill(-1);
          for (let i = i0; i <= i1; i++) { if (d[(j * W + i) * 4 + 3] > 128) der = i; gauche[i - i0] = der; }
          let pro = -1;
          for (let i = i1; i >= i0; i--) {
            if (d[(j * W + i) * 4 + 3] > 128) { pro = i; continue; }
            const g = gauche[i - i0], src = g < 0 ? pro : pro < 0 ? g : (i - g <= pro - i ? g : pro); if (src < 0) continue;
            const o = (j * W + i) * 4, p = (j * W + src) * 4; q[o] = d[p]; q[o + 1] = d[p + 1]; q[o + 2] = d[p + 2]; q[o + 3] = 255;
          }
        }
      }
      const cp = document.createElement('canvas'); cp.width = W; cp.height = img.height; cp.getContext('2d').putImageData(plein, 0, 0);
      return { L, R, C1, C2, plein: cp };
    }
    function normalesSoudees(pos, nor) {
      const cle = i => Math.round(pos.getX(i) * 1e4) + ',' + Math.round(pos.getY(i) * 1e4) + ',' + Math.round(pos.getZ(i) * 1e4);
      const somme = new Map(), n = pos.count, out = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { const k = cle(i), s = somme.get(k) || [0, 0, 0]; s[0] += nor.getX(i); s[1] += nor.getY(i); s[2] += nor.getZ(i); somme.set(k, s); }
      for (let i = 0; i < n; i++) { const s = somme.get(cle(i)), l = Math.hypot(s[0], s[1], s[2]) || 1; out[i * 3] = s[0] / l; out[i * 3 + 1] = s[1] / l; out[i * 3 + 2] = s[2] / l; }
      return out;
    }
    // moyenne glissante des bornes valides (une rangée vide le reste)
    function lisser(L, R, r) {
      const l = Float32Array.from(L), q = Float32Array.from(R);
      for (let j = 0; j < L.length; j++) {
        if (!(q[j] > l[j])) continue; let sl = 0, sr = 0, n = 0;
        for (let k = Math.max(0, j - r); k <= Math.min(L.length - 1, j + r); k++) if (q[k] > l[k]) { sl += l[k]; sr += q[k]; n++; }
        L[j] = sl / n; R[j] = sr / n;
      }
    }
    function charger(url) {
      if (!cacheImg[url]) cacheImg[url] = new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => { delete cacheImg[url]; ko(new Error(url)); }; i.src = url; });
      return cacheImg[url];
    }
    async function coque(a) {
      const m = M, img = await charger(a.url), PAD = 4, parRang = a.slot !== 'accessoire', G = parRang ? rangsTissu(img) : null;
      const cv = document.createElement('canvas'); cv.width = img.width + PAD * 2; cv.height = img.height + PAD * 2; cv.getContext('2d').drawImage(G ? G.plein : img, PAD, PAD);
      const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
      const b = boiteDe(a, img), n = m.dom.length, uv = new Float32Array(n * 2), permis = OS_SLOT[a.slot] || OS_SLOT.haut;
      const okOs = m.noms.map(x => permis.test(x));
      const fu = PAD / cv.width, ku = img.width / cv.width, fv = PAD / cv.height, kv = img.height / cv.height;
      // Ajustement rangée par rangée (sauf accessoires) : à chaque hauteur, la largeur du tissu dans la photo est posée sur la largeur
      // du corps (os permis) à cette hauteur. La pièce se centre sur le corps et couvre les deux jambes, même si la personne de la
      // photo était déhanchée, de trois quarts, ou avait les jambes serrées.
      const NB = 240, bL = new Float32Array(NB).fill(Infinity), bR = new Float32Array(NB).fill(-Infinity);
      const bin = y => Math.max(0, Math.min(NB - 1, Math.floor((y - m.yMin) / m.H * NB)));
      // jambes : chaque jambe reçoit sa moitié du tissu (la jambe droite du personnage est à gauche de l'image)
      const JAMBE = /^(?:thigh|calf|foot|ball)(?:_twist_\d+)?_([lr])$/, cote = m.noms.map(x => { const r = x.match(JAMBE); return r ? (r[1] === "r" ? 0 : 1) : -1; }); // os de torsion compris
      const sL = [new Float32Array(NB).fill(Infinity), new Float32Array(NB).fill(Infinity)], sR = [new Float32Array(NB).fill(-Infinity), new Float32Array(NB).fill(-Infinity)];
      if (parRang) {
        for (let i = 0; i < n; i++) if (okOs[m.dom[i]]) { const k = bin(m.P[i * 2 + 1]), x = m.P[i * 2], c = cote[m.dom[i]]; if (x < bL[k]) bL[k] = x; if (x > bR[k]) bR[k] = x; if (c >= 0) { if (x < sL[c][k]) sL[c][k] = x; if (x > sR[c][k]) sR[c][k] = x; } }
        lisser(bL, bR, 2); lisser(sL[0], sR[0], 2); lisser(sL[1], sR[1], 2);
      }
      for (let i = 0; i < n; i++) {
        if (!okOs[m.dom[i]]) { uv[i * 2] = -1; uv[i * 2 + 1] = -1; continue; }
        const x = m.P[i * 2], y = m.P[i * 2 + 1], v = (y - b.y0) / (b.y1 - b.y0);
        let u = (x - b.x0) / (b.x1 - b.x0);
        if (parRang && v >= 0 && v <= 1) {
          const j = Math.min(img.height - 1, Math.max(0, Math.floor((1 - v) * img.height))), k = bin(y);
          const c = cote[m.dom[i]];
          if (G.L[j] >= 0 && c >= 0 && sR[c][k] > sL[c][k] && sR[1 - c][k] > sL[1 - c][k] && sR[0][k] < sL[1][k] + 1e-6) { // deux jambes séparées à cette hauteur
            const g0 = c === 0 ? G.L[j] : G.C2[j], g1 = c === 0 ? G.C1[j] : G.R[j];
            u = (g0 + (x - sL[c][k]) / (sR[c][k] - sL[c][k]) * (g1 - g0)) / img.width;
          } else if (G.L[j] >= 0 && bR[k] > bL[k] && c >= 0 && G.C2[j] > G.C1[j] + 1) { // cuisses qui se touchent : on enjambe le vide entre les jambes du tissu
            const p1 = Math.max(0, G.C1[j] - G.L[j]), tot = p1 + Math.max(0, G.R[j] - G.C2[j]), t = (x - bL[k]) / (bR[k] - bL[k]) * tot;
            u = (t < p1 ? G.L[j] + t : G.C2[j] + (t - p1)) / img.width;
          } else if (G.L[j] >= 0 && bR[k] > bL[k]) u = (G.L[j] + (x - bL[k]) / (bR[k] - bL[k]) * (G.R[j] - G.L[j])) / img.width;
        }
        uv[i * 2] = fu + u * ku; uv[i * 2 + 1] = fv + v * kv;
      }
      const src = m.corps.geometry, geo = new THREE.BufferGeometry();
      for (const k of ['skinIndex', 'skinWeight']) geo.setAttribute(k, src.attributes[k]);
      if (src.index) geo.setIndex(src.index);
      let nor = src.attributes.normal; if (!nor) { const t = src.clone(); t.computeVertexNormals(); nor = t.attributes.normal; }
      const pos = src.attributes.position.clone(), ech = new THREE.Vector3(); m.corps.matrixWorld.decompose(new THREE.Vector3(), new THREE.Quaternion(), ech);
      const off = m.H * 0.0025 * (COUCHE[a.slot] || 3) / (Math.max(ech.x, ech.y, ech.z) || 1);
      // gonfler le long d'une normale moyennée par position : aux coutures UV un même point existe en double avec des normales
      // différentes, la coque s'y ouvrirait en fentes (lignes de peau à travers le vêtement)
      const lisse = m.normLisse || (m.normLisse = normalesSoudees(pos, nor));
      for (let i = 0; i < pos.count; i++) pos.setXYZ(i, pos.getX(i) + lisse[i * 3] * off, pos.getY(i) + lisse[i * 3 + 1] * off, pos.getZ(i) + lisse[i * 3 + 2] * off);
      geo.setAttribute('position', pos); geo.setAttribute('normal', nor); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      const mat = new THREE.MeshStandardMaterial({ map: tex, color: 0xe6e6e6, alphaTest: 0.5, roughness: 0.9, metalness: 0, polygonOffset: true, polygonOffsetFactor: -(COUCHE[a.slot] || 3), polygonOffsetUnits: -1 });
      const c = new THREE.SkinnedMesh(geo, mat); c.name = 'coque:' + a.slot; c.frustumCulled = false;
      m.corps.parent.add(c); c.position.copy(m.corps.position); c.quaternion.copy(m.corps.quaternion); c.scale.copy(m.corps.scale);
      c.bind(m.corps.skeleton, m.corps.bindMatrix);
      return c;
    }
    // compo : { slot: { id, slot, url (découpe), zone, silhouette } } ; une pièce sans découpe n'est pas portée en 3D
    async function habiller(compo) {
      compoCourante = compo || {}; const m = M; if (!m) return;
      const voulues = new Map(); for (const s of ORDRE) { const a = compoCourante[s]; if (a && a.url) voulues.set(s + ':' + a.id, a); }
      for (const [k, c] of m.coques) if (!voulues.has(k)) { c.parent && c.parent.remove(c); c.geometry.dispose(); c.material.map && c.material.map.dispose(); c.material.dispose(); m.coques.delete(k); }
      for (const [k, a] of voulues) if (!m.coques.has(k)) { try { const c = await coque(a); if (M !== m) return; m.coques.set(k, c); } catch (e) { console.warn('cabine : pièce non portée', a.slot, e && e.message); } }
    }
    function arreter() { enMarche = false; jeton++; cancelAnimationFrame(raf); ro.disconnect(); ctrl.dispose(); pmrem.dispose(); rendu.dispose(); if (rendu.forceContextLoss) rendu.forceContextLoss(); el.innerHTML = ''; }
    return {
      modele, habiller,
      marcher: oui => aller(oui ? ETAT.MARCHE : ETAT.REPOS),
      tourner: oui => { ctrl.autoRotate = !!oui; },
      etat: () => ({ modele: M && M.chemin, coques: M ? [...M.coques.keys()] : [], anim: etat, actions: M ? Object.keys(M.actions) : [], rot: M ? Math.round(M.perso.rotation.y * 57.3) : null, avant: M ? M.avant.toArray().map(x => Math.round(x * 100) / 100) : null }),
      arreter,
    };
  }
  racine.CABINE = { ouvrir, OS_SLOT };
})(window);
