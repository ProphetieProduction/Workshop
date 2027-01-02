// Skeletal animation adapters for authoring tools. No file browser or UI.
(function(racine){
  const B='';
  const T=()=> 'Missing skeleton';
  let troisP;
  const url=(action,params)=>'/grok-3d/'+action+'?'+new URLSearchParams(params);
  function chargerThree() {
    if (!troisP) {
      const t = B + '/grok-3d/three/';
      troisP = Promise.all([import(t + 'lib/three.module.min.js'), import(t + 'addons/loaders/FBXLoader.js'), import(t + 'addons/loaders/GLTFLoader.js'), import(t + 'addons/controls/OrbitControls.js'), import(t + 'addons/environments/RoomEnvironment.js')])
        .then(([THREE, F, G, O, E]) => ({ THREE, FBXLoader: F.FBXLoader, GLTFLoader: G.GLTFLoader, OrbitControls: O.OrbitControls, RoomEnvironment: E.RoomEnvironment }))
        .catch(e => { troisP = null; throw e; });
    }
    return troisP;
  }
  function estSqueletteUe5(os) { const n = new Set(os.map(b => b.name)); return n.has('pelvis') && n.has('spine_01') && n.has('upperarm_l'); }
  function garderRepos(obj) { obj.traverse(x => { if (x.isBone || x === obj) x.userData.visRepos = { p: x.position.clone(), q: x.quaternion.clone(), s: x.scale.clone() }; }); }
  function remettreRepos(obj) { obj.traverse(x => { const r = x.userData && x.userData.visRepos; if (r) { x.position.copy(r.p); x.quaternion.copy(r.q); x.scale.copy(r.s); } }); }
  // Skeleton.pose() traite une racine sous un parent non os comme une racine
  // monde. Le GLB peut porter une rotation sur Armature. Revenir dans le
  // repère du parent, en excluant le placement de la scène dans la cabine.
  function retablirBind(peau, modele) {
    const squelette = peau.skeleton;
    squelette.pose();
    for (const os of squelette.bones) {
      if (!os.parent || os.parent.isBone || os.parent === modele) continue;
      const parent = os.matrix.clone().identity();
      for (let p = os.parent; p && p !== modele; p = p.parent) {
        if (p.matrixAutoUpdate) p.updateMatrix();
        parent.premultiply(p.matrix);
      }
      os.matrix.premultiply(parent.invert());
      os.matrix.decompose(os.position, os.quaternion, os.scale);
    }
    modele.updateWorldMatrix(true, false);
    modele.updateMatrixWorld(true);
    squelette.update();
  }
  // Retarget par différence au repos, en espace monde : marche même si les axes locaux des os diffèrent (export Blender vs glTF).
  // reposVrai : pour les clips Tripo (Library/Tripo/<Corps>/, avant UE5/Tripo/), dont le vrai repos est le repos du rig v3 (bras pendants, mis en repos par Outils/Animations/recaler_repos.py);
  // la pose gardee dans le fichier FBX est alors celle de la 1re image, pas un repos : on prend la rotation du clip telle quelle (repere monde).
  function adapterClip(THREE, src, clip, cible, reposVrai, { sourceTimes = false } = {}) {
    const sOs = {}; src.traverse(x => { if (x.isBone) sOs[x.name] = x; });
    let peau = null; cible.traverse(x => { if (x.isSkinnedMesh && !peau) peau = x; });
    if (!peau) throw new Error(T('sansSquelette'));
    retablirBind(peau, cible);
    const prof = b => { let n = 0; for (let p = b.parent; p; p = p.parent) n++; return n; };
    const paires = peau.skeleton.bones.filter(b => sOs[b.name]).map(b => ({ t: b, s: sOs[b.name] })).sort((a, b) => prof(a.t) - prof(b.t));
    remettreRepos(src); src.updateMatrixWorld(true);
    const mixer = new THREE.AnimationMixer(src);
    // Repos : la pose du fichier avant toute animation (gardée au chargement, voir garderRepos).
    const repos = new Map();
    for (const p of paires) repos.set(p.t.name, { s: p.s.getWorldQuaternion(new THREE.Quaternion()), t: p.t.getWorldQuaternion(new THREE.Quaternion()) });
    const hanchesS = sOs.pelvis, hanchesT = paires.find(p => p.t.name === 'pelvis');
    const h0s = hanchesS.getWorldPosition(new THREE.Vector3()), h0t = hanchesT ? hanchesT.t.getWorldPosition(new THREE.Vector3()) : null;
    const pied = new THREE.Box3().setFromObject(peau); const solT = pied.min.y;
    let solS = Infinity; Object.values(sOs).forEach(b => { solS = Math.min(solS, b.getWorldPosition(new THREE.Vector3()).y); });
    const longueur = os => {
      if (!os.thigh_l || !os.calf_l || !os.foot_l) return 0;
      const p = b => b.getWorldPosition(new THREE.Vector3());
      return p(os.thigh_l).distanceTo(p(os.calf_l)) + p(os.calf_l).distanceTo(p(os.foot_l));
    };
    const jambeS = reposVrai && longueur(sOs);
    const jambeT = jambeS && longueur(Object.fromEntries(paires.map(p => [p.t.name,p.t])));
    const ratio = jambeT ? jambeT / jambeS : h0t ? Math.max(1e-6, h0t.y - solT) / Math.max(1e-6, h0s.y - solS) : 1;
    // Les prises Tripo migrées commencent parfois au deuxième cadre, sans clé à zéro.
    const debut = reposVrai && clip.tracks.length ? Math.min(...clip.tracks.map(t => t.times[0])) : 0;
    const duree = clip.duration - debut;
    // Opt-in for the Tripo witness. Keep the union of authored timestamps,
    // including sparse channels, instead of assuming a nominal frame rate.
    const keys = sourceTimes && reposVrai
      ? [...new Set(clip.tracks.flatMap(track => [...track.times]))].sort((a,b) => a-b)
      : null;
    const fps = 30, n = keys ? keys.length : Math.max(2, Math.ceil(duree * fps) + 1), temps = new Float32Array(n);
    const valeurs = paires.map(() => new Float32Array(n * 4)), posH = new Float32Array(n * 3);
    // Échantillonner aussi la pose finale. La lecture décide ensuite de la boucle.
    const act2 = mixer.clipAction(clip); act2.setLoop(THREE.LoopOnce, 1); act2.clampWhenFinished = true; act2.play();
    const avance = new THREE.Vector3();
    if (hanchesT && reposVrai && duree > 0) {
      mixer.setTime(debut);
      hanchesS.getWorldPosition(h0s);
      if (jambeT) h0t.y = h0s.y * ratio;
      mixer.setTime(clip.duration);
      hanchesS.getWorldPosition(avance).sub(h0s);
      avance.y = 0;
      act2.reset().play();
    }
    const qS = new THREE.Quaternion(), qD = new THREE.Quaternion(), qW = new THREE.Quaternion(), qP = new THREE.Quaternion(), v = new THREE.Vector3(), m = new THREE.Matrix4(), sc = new THREE.Vector3(), pw = new THREE.Vector3();
    for (let f = 0; f < n; f++) {
      const t = keys ? keys[f] - debut : reposVrai ? duree * f / (n - 1) : Math.min(f / fps, duree); temps[f] = t;
      mixer.setTime(keys ? keys[f] : debut + t); src.updateMatrixWorld(true);
      const monde = new Map();
      paires.forEach((p, i) => {
        const r = repos.get(p.t.name);
        p.s.getWorldQuaternion(qS);
        qD.copy(qS).multiply((reposVrai ? r.t : r.s).clone().invert());
        qW.copy(qD).multiply(r.t);
        const par = p.t.parent;
        if (par && monde.has(par.name)) qP.copy(monde.get(par.name)); else if (par) par.getWorldQuaternion(qP); else qP.identity();
        monde.set(p.t.name, qW.clone());
        const loc = qP.clone().invert().multiply(qW);
        loc.toArray(valeurs[i], f * 4);
      });
      if (hanchesT) {
        hanchesS.getWorldPosition(v).sub(h0s);
        // En lecture sur place, retirer la progression linéaire, conserver le transfert de poids.
        if (reposVrai) v.addScaledVector(avance, keys ? (duree ? -t / duree : 0) : -f / (n - 1));
        else { v.x = 0; v.z = 0; }
        v.multiplyScalar(ratio).add(h0t);
        const par = hanchesT.t.parent;
        if (par) { par.getWorldPosition(pw); par.getWorldScale(sc); m.compose(pw, monde.get(par.name) || par.getWorldQuaternion(qP), sc).invert(); v.applyMatrix4(m); }
        v.toArray(posH, f * 3);
      }
    }
    mixer.stopAllAction(); mixer.uncacheRoot(src); remettreRepos(src); src.updateMatrixWorld(true);
    const pistes = paires.map((p, i) => new THREE.QuaternionKeyframeTrack(p.t.name + '.quaternion', temps, valeurs[i]));
    if (hanchesT) pistes.push(new THREE.VectorKeyframeTrack(hanchesT.t.name + '.position', temps, posH));
    return new THREE.AnimationClip(clip.name, duree, pistes);
  }

  racine.GrokRig={url,chargerThree,adapterClip,retablirBind,garderRepos,remettreRepos,estSqueletteUe5};
})(typeof window!=='undefined'?window:this);
