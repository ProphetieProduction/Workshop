// Visionneuse du Workshop, côté page (script classique : window.VISIONNEUSE). Lecture seule.
// VISIONNEUSE.afficher(el, chemin)   : montre un fichier de Grok_Engine dans el (3D, image, son, texte, zip, autre)
// VISIONNEUSE.parcourir(el, dossier) : liste d'un dossier + visionneuse à côté (SoulForge « Ouvrir un dossier »)
// VISIONNEUSE.arreter(el)            : libère la 3D et le son (à appeler en fermant la fenêtre)
// Formats : .glb/.gltf (model-viewer) ; .fbx (three.js local + FBXLoader, clips en liste, lecture/pause ;
// un .fbx de squelette UE5 sans maillage joue sur un modèle riggé UE5 au choix : corps de base, races, personnages ; ou en squelette seul).
'use strict';
const FUSEAU = undefined; // fuseau de la machine (navigateur)
(function (racine) {
  const B = racine.VISIONNEUSE_BASE || '';
  // Langue de l'interface (noyau/langue) : clés « visionneuse.* » ; sans langue.js chargé, la clé elle-même (jamais de français en dur).
  const T = (k, v) => (racine.Langue ? racine.Langue.t('visionneuse.' + k, v) : 'visionneuse.' + k);
  const LOC = () => (racine.Langue && racine.Langue.code === 'fr' ? 'fr' : 'en');
  // Modèles riggés UE5 (corps de base, races, personnages du Catalogue) : liste du serveur (/api/visionneuse/modeles), lue une fois par page.
  let MODELES = null;
  function listeModeles() { if (!MODELES) MODELES = json(url('modeles', {})).then(o => o.modeles || []).catch(() => []); return MODELES; }
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const url = (action, p) => B + '/api/visionneuse/' + action + '?' + new URLSearchParams(p).toString();
  const taille = n => n == null ? '' : n < 1024 ? n + ' ' + T('octet') : n < 1048576 ? (n / 1024).toFixed(0) + ' ' + T('ko') : (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + ' ' + T('mo');
  const quand = iso => { try { return new Date(iso).toLocaleString(LOC(), { timeZone: FUSEAU, dateStyle: 'medium', timeStyle: 'short' }); } catch (e) { return iso || ''; } };
  const ICONES = { dossier: '📁', modele: '🧊', fbx: '🕺', image: '🖼️', son: '🎵', video: '🎬', texte: '📄', zip: '🗜️', autre: '📦' };
  const VISIBLES = new Set(['modele', 'fbx', 'image', 'son', 'video', 'texte']);
  function sorteDe(nom) {
    const x = String(nom).split('.').pop().toLowerCase();
    if (x === 'glb' || x === 'gltf') return 'modele'; if (x === 'fbx') return 'fbx'; if (x === 'zip') return 'zip';
    if (/^(png|jpe?g|webp|gif|bmp|svg|ico)$/.test(x)) return 'image'; if (/^(wav|mp3|ogg|m4a|flac)$/.test(x)) return 'son'; if (/^(mp4|webm)$/.test(x)) return 'video';
    if (/^(txt|md|json|jsonl|csv|tsv|log|ini|cfg|ya?ml|xml|html?|css|m?js|ts|py|ps1|psm1|bat|cmd|vbs|sh|cs|cpp|hpp?|c|uproject|uplugin|gd|tscn|tres|toml|srt)$/.test(x)) return 'texte';
    return 'autre';
  }
  async function json(u, opt) { const r = await fetch(u, opt); let o = {}; try { o = await r.json(); } catch (e) { /* */ } if (!r.ok) throw new Error(o.erreur || ('HTTP ' + r.status)); return o; }

  // ---------- Nettoyage (3D, son) ----------
  function arreter(el) {
    if (!el) return;
    el._visJeton = (el._visJeton || 0) + 1; // un chargement en cours pour l’ancien contenu abandonne (course entre deux fichiers)
    (el._visArrets || []).forEach(f => { try { f(); } catch (e) { /* */ } });
    el._visArrets = [];
    el.querySelectorAll('audio,video').forEach(m => { try { m.pause(); } catch (e) { /* */ } });
  }
  function surArret(el, f) { (el._visArrets = el._visArrets || []).push(f); }

  function chargerModelViewer() {
    if (racine.customElements && customElements.get('model-viewer')) return Promise.resolve();
    if (!document.querySelector('script[data-vis-mv]')) {
      const s = document.createElement('script'); s.type = 'module'; s.src = B + '/visionneuse/model-viewer.min.js'; s.dataset.visMv = '1'; document.head.appendChild(s);
    }
    return customElements.whenDefined('model-viewer');
  }
  let troisP = null;
  function chargerThree() {
    if (!troisP) {
      const t = B + '/visionneuse/three/';
      troisP = Promise.all([import(t + 'lib/three.module.min.js'), import(t + 'addons/loaders/FBXLoader.js'), import(t + 'addons/loaders/GLTFLoader.js'), import(t + 'addons/controls/OrbitControls.js'), import(t + 'addons/environments/RoomEnvironment.js')])
        .then(([THREE, F, G, O, E]) => ({ THREE, FBXLoader: F.FBXLoader, GLTFLoader: G.GLTFLoader, OrbitControls: O.OrbitControls, RoomEnvironment: E.RoomEnvironment }))
        .catch(e => { troisP = null; throw e; });
    }
    return troisP;
  }

  // ---------- En-tête d'un fichier ----------
  function tete(o) {
    return '<div class="vis-tete"><span class="vis-ic">' + (ICONES[o.sorte] || '📦') + '</span><div class="vis-titre"><b title="' + esc(o.chemin || o.nom) + '">' + esc(o.nom) + '</b>' +
      '<small>' + esc([taille(o.taille), o.modifie ? quand(o.modifie) : '', o.dans ? T('dans', { x: o.dans }) : ''].filter(Boolean).join(' · ')) + '</small></div>' +
      (o.chemin ? '<button type="button" class="vis-bouton vis-explorer" title="' + esc(T('explorerAide')) + '">' + esc(T('explorer')) + '</button>' : '') + '</div>';
  }
  function brancherExplorer(el, chemin) {
    const b = el.querySelector('.vis-explorer'); if (!b) return;
    b.onclick = async () => { b.disabled = true; try { await json(B + '/api/visionneuse/explorer', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chemin }) }); b.textContent = T('ouvertPc'); } catch (e) { b.textContent = '⚠️ ' + e.message; } setTimeout(() => { b.disabled = false; b.textContent = T('explorer'); }, 3000); };
  }

  // ---------- Afficher un fichier du disque ----------
  async function afficher(el, chemin) {
    arreter(el);
    el.classList.add('vis');
    el.innerHTML = '<div class="vis-charge">' + esc(T('lecture')) + '</div>';
    let inf;
    const jeton = el._visJeton;
    try { inf = await json(url('info', { chemin })); } catch (e) { if (el._visJeton === jeton) el.innerHTML = '<div class="vis-erreur">⚠️ ' + esc(e.message) + '</div>'; return; }
    if (el._visJeton !== jeton) return; // un autre fichier a été demandé entre-temps
    if (inf.dossier) return parcourir(el, inf.chemin);
    el.innerHTML = tete(inf) + '<div class="vis-corps"></div>';
    brancherExplorer(el, inf.chemin);
    const corps = el.querySelector('.vis-corps');
    const dossier = inf.chemin.includes('/') ? inf.chemin.slice(0, inf.chemin.lastIndexOf('/')) : '';
    return montrer(el, corps, { sorte: inf.sorte, nom: inf.nom, taille: inf.taille, src: url('fichier', { chemin: inf.chemin }), chemin: inf.chemin, dossier });
  }

  // o : { sorte, nom, taille, src, chemin?, dossier?, zip?, entrees? }
  async function montrer(el, corps, o) {
    try {
      if (o.sorte === 'image') corps.innerHTML = '<div class="vis-image"><img alt="' + esc(o.nom) + '" src="' + esc(o.src) + '"></div>';
      else if (o.sorte === 'son') corps.innerHTML = '<div class="vis-son"><div class="vis-gros">🎵</div><audio controls preload="metadata" src="' + esc(o.src) + '"></audio></div>';
      else if (o.sorte === 'video') corps.innerHTML = '<video class="vis-video" controls preload="metadata" src="' + esc(o.src) + '"></video>';
      else if (o.sorte === 'texte') await vueTexte(corps, o);
      else if (o.sorte === 'modele') await vueGlb(el, corps, o);
      else if (o.sorte === 'fbx') await vueFbx(el, corps, o);
      else if (o.sorte === 'zip' && o.chemin) await vueZip(el, corps, o);
      else corps.innerHTML = '<div class="vis-autre"><div class="vis-gros">📦</div><p>' + esc(T('pasApercu', { x: (o.nom.split('.').pop() || '').toUpperCase() })) + '</p><p class="vis-dim">' + esc(o.nom) + (o.taille != null ? ' · ' + taille(o.taille) : '') + '</p>' + (o.chemin ? '<p>' + esc(T('pasApercuAide')) + '</p>' : '') + '</div>';
    } catch (e) { corps.innerHTML = '<div class="vis-erreur">⚠️ ' + esc(e.message || e) + '</div>'; }
  }

  async function vueTexte(corps, o) {
    const MAX = 1048576;
    corps.innerHTML = '<div class="vis-charge">' + esc(T('lectureTexte')) + '</div>';
    const r = await fetch(o.src, { headers: { Range: 'bytes=0-' + (MAX - 1) } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const buf = await r.arrayBuffer();
    let t = new TextDecoder('utf-8').decode(buf).replace(/^\uFEFF/, '');
    const coupe = (o.taille || 0) > buf.byteLength;
    if (!coupe && /\.json$/i.test(o.nom)) { try { t = JSON.stringify(JSON.parse(t), null, 2); } catch (e) { /* tel quel */ } }
    corps.innerHTML = (coupe ? '<p class="vis-dim">' + esc(T('premierMo', { x: taille(o.taille) })) + '</p>' : '') + '<pre class="vis-texte"></pre>';
    corps.querySelector('pre').textContent = t;
  }

  async function vueGlb(el, corps, o) {
    corps.innerHTML = '<div class="vis-3d"><div class="vis-charge vis-par-dessus">' + esc(T('chargementModele')) + ' ' + (o.taille ? taille(o.taille) : '') + '</div></div><div class="vis-ctl" hidden></div>';
    await chargerModelViewer();
    const boite = corps.querySelector('.vis-3d'), msg = boite.querySelector('.vis-charge');
    const mv = document.createElement('model-viewer');
    mv.setAttribute('camera-controls', ''); mv.setAttribute('touch-action', 'none'); mv.setAttribute('shadow-intensity', '0.8'); mv.setAttribute('exposure', '1');
    mv.setAttribute('interaction-prompt', 'none'); mv.setAttribute('alt', o.nom);
    mv.addEventListener('progress', e => { const p = e.detail && e.detail.totalProgress; if (p != null && p < 1) msg.textContent = o.taille ? T('chargementModeleDe', { p: Math.round(p * 100), x: taille(o.taille) }) : T('chargementModelePct', { p: Math.round(p * 100) }); });
    mv.addEventListener('load', () => {
      msg.remove();
      const anims = mv.availableAnimations || [];
      if (anims.length) {
        const ctl = corps.querySelector('.vis-ctl'); ctl.hidden = false;
        ctl.innerHTML = (anims.length > 1 ? '<select class="vis-clip">' + anims.map(a => '<option>' + esc(a) + '</option>').join('') + '</select>' : '<span>🎬 ' + esc(anims[0]) + '</span>') + '<button type="button" class="vis-bouton vis-jouer">' + esc(T('pause')) + '</button>';
        mv.animationName = anims[0]; mv.play();
        const sel = ctl.querySelector('.vis-clip'); if (sel) sel.onchange = () => { mv.animationName = sel.value; mv.play(); };
        const b = ctl.querySelector('.vis-jouer'); b.onclick = () => { if (mv.paused) { mv.play(); b.textContent = T('pause'); } else { mv.pause(); b.textContent = T('jouer'); } };
      }
    });
    mv.addEventListener('error', () => { msg.textContent = T('modeleIllisible'); });
    mv.src = o.src;
    boite.appendChild(mv);
  }

  // ---------- FBX (three.js) ----------
  const cacheGltf = {};
  function estSqueletteUe5(os) { const n = new Set(os.map(b => b.name)); return n.has('pelvis') && n.has('spine_01') && n.has('upperarm_l'); }
  function garderRepos(obj) { obj.traverse(x => { if (x.isBone || x === obj) x.userData.visRepos = { p: x.position.clone(), q: x.quaternion.clone(), s: x.scale.clone() }; }); }
  function remettreRepos(obj) { obj.traverse(x => { const r = x.userData && x.userData.visRepos; if (r) { x.position.copy(r.p); x.quaternion.copy(r.q); x.scale.copy(r.s); } }); }
  // Retarget par différence au repos, en espace monde : marche même si les axes locaux des os diffèrent (export Blender vs glTF).
  // reposVrai : pour les clips Tripo (Library/Tripo/<Corps>/, avant UE5/Tripo/), dont le vrai repos est le repos du rig v3 (bras pendants, mis en repos par Outils/Animations/recaler_repos.py);
  // la pose gardee dans le fichier FBX est alors celle de la 1re image, pas un repos : on prend la rotation du clip telle quelle (repere monde).
  function adapterClip(THREE, src, clip, cible, reposVrai) {
    const sOs = {}; src.traverse(x => { if (x.isBone) sOs[x.name] = x; });
    let peau = null; cible.traverse(x => { if (x.isSkinnedMesh && !peau) peau = x; });
    if (!peau) throw new Error(T('sansSquelette'));
    peau.skeleton.pose(); cible.updateMatrixWorld(true);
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
    const ratio = h0t ? Math.max(1e-6, h0t.y - solT) / Math.max(1e-6, h0s.y - solS) : 1;
    const fps = 30, n = Math.max(2, Math.ceil(clip.duration * fps) + 1), temps = new Float32Array(n);
    const valeurs = paires.map(() => new Float32Array(n * 4)), posH = new Float32Array(n * 3);
    // Échantillonner aussi la pose finale. La lecture décide ensuite de la boucle.
    const act2 = mixer.clipAction(clip); act2.setLoop(THREE.LoopOnce, 1); act2.clampWhenFinished = true; act2.play();
    const qS = new THREE.Quaternion(), qD = new THREE.Quaternion(), qW = new THREE.Quaternion(), qP = new THREE.Quaternion(), v = new THREE.Vector3(), m = new THREE.Matrix4(), sc = new THREE.Vector3(), pw = new THREE.Vector3();
    for (let f = 0; f < n; f++) {
      const t = Math.min(f / fps, clip.duration); temps[f] = t;
      mixer.setTime(t); src.updateMatrixWorld(true);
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
        hanchesS.getWorldPosition(v).sub(h0s).multiplyScalar(ratio); v.x = 0; v.z = 0; v.add(h0t); // sur place : on garde le haut-bas des hanches, pas l'avance (sinon il sort du cadre)
        const par = hanchesT.t.parent;
        if (par) { par.getWorldPosition(pw); par.getWorldScale(sc); m.compose(pw, monde.get(par.name) || par.getWorldQuaternion(qP), sc).invert(); v.applyMatrix4(m); }
        v.toArray(posH, f * 3);
      }
    }
    mixer.stopAllAction(); mixer.uncacheRoot(src); remettreRepos(src); src.updateMatrixWorld(true);
    const pistes = paires.map((p, i) => new THREE.QuaternionKeyframeTrack(p.t.name + '.quaternion', temps, valeurs[i]));
    if (hanchesT) pistes.push(new THREE.VectorKeyframeTrack(hanchesT.t.name + '.position', temps, posH));
    return new THREE.AnimationClip(clip.name, clip.duration, pistes);
  }

  async function vueFbx(el, corps, o) {
    corps.innerHTML = '<div class="vis-3d"><div class="vis-charge vis-par-dessus">' + esc(T('chargementThree')) + '</div></div><div class="vis-ctl" hidden></div>';
    const boite = corps.querySelector('.vis-3d'), msg = boite.querySelector('.vis-charge'), ctl = corps.querySelector('.vis-ctl');
    const { THREE, FBXLoader, GLTFLoader, OrbitControls, RoomEnvironment } = await chargerThree();
    const larg = () => Math.max(200, boite.clientWidth), haut = () => Math.max(200, boite.clientHeight);
    const rendu = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    rendu.setPixelRatio(Math.min(2, racine.devicePixelRatio || 1)); rendu.setSize(larg(), haut()); rendu.outputColorSpace = THREE.SRGBColorSpace;
    boite.appendChild(rendu.domElement);
    const scene = new THREE.Scene(); scene.background = new THREE.Color(0x23262c);
    const pmrem = new THREE.PMREMGenerator(rendu); scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture; // reflets : un matériau métallique n'est pas noir
    scene.add(new THREE.HemisphereLight(0xffffff, 0x445066, 2.2));
    const soleil = new THREE.DirectionalLight(0xffffff, 2.2); soleil.position.set(2, 4, 3); scene.add(soleil);
    const cam = new THREE.PerspectiveCamera(40, larg() / haut(), 0.01, 10000);
    const ctrl = new OrbitControls(cam, rendu.domElement); ctrl.enableDamping = true;
    let mixer = null, action = null, courant = null, grille = null, enMarche = true, raf = 0;
    const horloge = new THREE.Clock();
    const boucle = () => { if (!enMarche) return; raf = requestAnimationFrame(boucle); const dt = horloge.getDelta(); if (mixer) mixer.update(dt); ctrl.update(); rendu.render(scene, cam); };
    const ro = new ResizeObserver(() => { rendu.setSize(larg(), haut()); cam.aspect = larg() / haut(); cam.updateProjectionMatrix(); }); ro.observe(boite);
    surArret(el, () => { enMarche = false; cancelAnimationFrame(raf); ro.disconnect(); ctrl.dispose(); pmrem.dispose(); rendu.dispose(); rendu.forceContextLoss && rendu.forceContextLoss(); });

    // Textures externes : un .fbx du disque cherche ses images dans son dossier (ou <nom>.fbm) ; un .fbx d'un zip, dans le même zip.
    const gestion = new THREE.LoadingManager();
    gestion.setURLModifier(u => {
      // Une URL déjà réécrite (…/fichier?chemin=…) passe telle quelle ; une texture relative (« x.fbm/peau.jpg ») est résolue par FBXLoader
      // contre /api/visionneuse/ : on la ramène à son nom, cherché à côté du .fbx (ou dans le même zip).
      if (u === o.src || /^(data|blob):/.test(u) || /\/api\/visionneuse\/(fichier|zip-fichier)\?/.test(u)) return u;
      const nom = decodeURIComponent(String(u).split('?')[0].split(/[\\/]/).pop());
      if (o.zip && o.entrees) { const e = o.entrees.find(x => x.nom.split('/').pop().toLowerCase() === nom.toLowerCase()); return e ? url('zip-fichier', { chemin: o.zip, entree: e.nom }) : u; }
      if (o.chemin) return url('fichier', { chemin: (o.dossier ? o.dossier + '/' : '') + nom });
      return u;
    });
    // Texture introuvable (souvent un chemin externe absent) : on retire la carte au lieu d'un maillage noir.
    const ratees = new Set(); gestion.onError = u => ratees.add(u);
    gestion.onLoad = () => { if (!ratees.size) return; fbx && fbx.traverse(x => { if (!x.isMesh) return; [].concat(x.material).forEach(m => { ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'specularMap', 'emissiveMap', 'bumpMap', 'aoMap'].forEach(k => { const tx = m[k]; if (tx && (!tx.image || !tx.image.width)) { m[k] = null; m.needsUpdate = true; } }); }); }); };
    let fbx = null;
    msg.textContent = T('chargementFbx');
    fbx = await new FBXLoader(gestion).loadAsync(o.src, e => { if (e.total) msg.textContent = T('chargementFbxPct', { p: Math.round(e.loaded / e.total * 100), x: taille(e.total) }); });
    garderRepos(fbx);
    const maillages = [], os = []; fbx.traverse(x => { if (x.isMesh) maillages.push(x); if (x.isBone) os.push(x); });
    const clips = fbx.animations || [];
    const squeletteSeul = !maillages.length && os.length > 0;
    const surMannequin = os.length > 0 && estSqueletteUe5(os); // squelette UE5 (avec ou sans maillage) : jouable sur le mannequin Tripo

    function cadrer(obj, pointsOs) {
      const b = new THREE.Box3();
      if (pointsOs) pointsOs.forEach(x => b.expandByPoint(x.getWorldPosition(new THREE.Vector3()))); else b.setFromObject(obj);
      if (b.isEmpty()) b.set(new THREE.Vector3(-1, 0, -1), new THREE.Vector3(1, 2, 1));
      const c = b.getCenter(new THREE.Vector3()), t = b.getSize(new THREE.Vector3()), h = Math.max(t.x, t.y, t.z) || 1;
      cam.near = h / 100; cam.far = h * 100; cam.updateProjectionMatrix();
      cam.position.set(c.x + h * 0.5, c.y + h * 0.15, c.z + h * 2.1); ctrl.target.copy(c); ctrl.update();
      if (grille) scene.remove(grille);
      grille = new THREE.GridHelper(h * 3, 12, 0x5a6270, 0x3a404a); grille.position.y = b.min.y; scene.add(grille);
    }
    const mods = surMannequin ? (await listeModeles()).filter(m => m.ue5 !== false) : [], estModele = m => mods.some(x => x.chemin === m), nomModele = m => (mods.find(x => x.chemin === m) || {}).nom || m;
    async function mannequin(chemin) {
      if (!cacheGltf[chemin]) cacheGltf[chemin] = new GLTFLoader().loadAsync(url('fichier', { chemin }), e => { if (e.total) msg.textContent = T('chargementModeleNomPct', { nom: nomModele(chemin), p: Math.round(e.loaded / e.total * 100) }); }).catch(e => { delete cacheGltf[chemin]; throw e; });
      return cacheGltf[chemin];
    }
    // Par défaut : une animation UE5 joue sur le mannequin ; un fichier sans animation montre son propre maillage.
    const premier = mods.length ? mods[0].chemin : 'squelette';
    let iClip = 0, mode = surMannequin && clips.length ? premier : (maillages.length ? 'fichier' : surMannequin ? premier : 'squelette');
    async function monter() {
      if (mixer) { mixer.stopAllAction(); mixer = null; }
      if (courant) scene.remove(courant);
      msg.hidden = false; boite.appendChild(msg);
      let racineAnim = fbx, clip = clips[iClip] || null, pointsOs = null;
      if (estModele(mode)) {
        msg.textContent = T('chargementModeleNom', { nom: nomModele(mode) });
        const g = await mannequin(mode);
        courant = g.scene; racineAnim = g.scene;
        if (clip) { msg.textContent = T('adaptation'); await new Promise(r => setTimeout(r, 20)); clip = adapterClip(THREE, fbx, clip, g.scene, /Animations\/(UE5|Library)\/Tripo\//.test(decodeURIComponent(o.src || ''))); }
      } else {
        remettreRepos(fbx); courant = new THREE.Group(); courant.add(fbx);
        maillages.forEach(x => { x.visible = mode === 'fichier'; });
        if (mode === 'squelette') { const aide = new THREE.SkeletonHelper(fbx); aide.material.linewidth = 2; courant.add(aide); pointsOs = os; }
      }
      scene.add(courant); courant.updateMatrixWorld(true);
      cadrer(courant, pointsOs);
      if (clip) { mixer = new THREE.AnimationMixer(racineAnim); action = mixer.clipAction(clip); action.play(); }
      msg.hidden = true;
    }
    // Contrôles : clip, lecture/pause, mannequin
    const parts = [];
    if (surMannequin || (maillages.length && os.length)) parts.push('<label>' + esc(T('sur')) + ' <select class="vis-mode">' + (surMannequin ? [...new Set(mods.map(m => m.groupe))].map(g => '<optgroup label="' + esc(g || T('modeles')) + '">' + mods.filter(m => m.groupe === g).map(m => '<option value="' + esc(m.chemin) + '">' + esc(m.nom) + '</option>').join('') + '</optgroup>').join('') : '') + (maillages.length ? '<option value="fichier">' + esc(T('maillageFichier')) + '</option>' : '') + '<option value="squelette">' + esc(T('squeletteSeul')) + '</option></select></label>');
    if (clips.length > 1) parts.push('<select class="vis-clip">' + clips.map((c, i) => '<option value="' + i + '">' + esc(c.name || ('clip ' + (i + 1))) + ' (' + c.duration.toFixed(1) + ' s)</option>').join('') + '</select>');
    else if (clips.length === 1) parts.push('<span class="vis-dim">🎬 ' + esc(clips[0].name || 'animation') + ' · ' + clips[0].duration.toFixed(1) + ' s</span>');
    else parts.push('<span class="vis-dim">' + esc(T('aucuneAnim')) + '</span>');
    if (clips.length) parts.push('<button type="button" class="vis-bouton vis-jouer">' + esc(T('pause')) + '</button>');
    if (squeletteSeul && !surMannequin && clips.length) parts.push('<span class="vis-dim">' + esc(T('squeletteSeulAide')) + '</span>');
    ctl.innerHTML = parts.join(''); ctl.hidden = false;
    const selM = ctl.querySelector('.vis-mode'), selC = ctl.querySelector('.vis-clip'), bJ = ctl.querySelector('.vis-jouer');
    const garde = f => async () => { try { await f(); if (bJ) bJ.textContent = T('pause'); } catch (e) { msg.hidden = false; msg.textContent = '⚠️ ' + (e.message || e); } };
    if (selM) { selM.value = mode; try { const m = localStorage.getItem('vis.mannequin'); if (surMannequin && clips.length && m && selM.querySelector('option[value="' + m + '"]')) { selM.value = m; mode = m; } } catch (e) { /* */ } selM.onchange = garde(async () => { mode = selM.value; try { localStorage.setItem('vis.mannequin', selM.value); } catch (e) { /* */ } await monter(); }); }
    if (selC) selC.onchange = garde(async () => { iClip = +selC.value; await monter(); });
    if (bJ) bJ.onclick = () => { if (!action) return; action.paused = !action.paused; bJ.textContent = action.paused ? T('jouer') : T('pause'); };
    boucle();
    try { await monter(); } catch (e) {
      if (estModele(mode)) { mode = maillages.length ? 'fichier' : 'squelette'; if (selM) selM.value = mode; await monter(); msg.hidden = false; msg.textContent = T('modeleIndispo', { x: e.message || e }); }
      else throw e;
    }
    el.dataset.visPret = '1';
  }

  // ---------- Essayer un modèle (Steve, 25 nov. 2026) : le piloter comme dans un jeu ----------
  // VISIONNEUSE.essayer(el, cheminModele) : le corps riggé UE5 du modèle, avec SES animations (repos, marche, course, saut ; sinon la
  // bibliothèque commune), sur un grand sol. Clic dans la vue (ou le bouton) = piloter : ↑ ↓ avancer / reculer, ← → tourner, Maj courir,
  // Espace sauter ; la souris tourne la caméra (qui suit le modèle). Échap ou clic hors de la vue = rendre le clavier à la page.
  // Pendant le pilotage, les touches sont prises AVANT la page (ex. les flèches du Catalogue ne trient pas).
  const ETAT_ESSAI = Object.freeze({ REPOS: 'repos', MARCHE: 'marche', COURSE: 'course', SAUT: 'saut' }); // machine à états explicite
  async function essayer(el, cheminModele, opt) {
    arreter(el); opt = opt || {}; const jeton = el._visJeton, perime = () => el._visJeton !== jeton;
    el.classList.add('vis');
    el.innerHTML = '<div class="vis-corps"><div class="vis-3d vis-essai" tabindex="0"><div class="vis-charge vis-par-dessus">' + esc(T('chargementThree')) + '</div></div>' +
      '<div class="vis-ctl"><button type="button" class="vis-bouton vis-piloter">' + esc(T('essayer')) + '</button><span class="vis-dim vis-aide">' + esc(T('aidePilote')) + '</span></div></div>';
    const boite = el.querySelector('.vis-3d'), msg = boite.querySelector('.vis-charge'), bP = el.querySelector('.vis-piloter'), aide = el.querySelector('.vis-aide');
    const { THREE, FBXLoader, GLTFLoader, OrbitControls, RoomEnvironment } = await chargerThree();
    if (perime()) return null;
    const larg = () => Math.max(200, boite.clientWidth), haut = () => Math.max(200, boite.clientHeight);
    const rendu = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    rendu.setPixelRatio(Math.min(2, racine.devicePixelRatio || 1)); rendu.setSize(larg(), haut()); rendu.outputColorSpace = THREE.SRGBColorSpace;
    boite.appendChild(rendu.domElement);
    const scene = new THREE.Scene(); scene.background = new THREE.Color(0x23262c);
    const pmrem = new THREE.PMREMGenerator(rendu); scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.add(new THREE.HemisphereLight(0xffffff, 0x445066, 2.2));
    const soleil = new THREE.DirectionalLight(0xffffff, 2.2); soleil.position.set(2, 4, 3); scene.add(soleil);
    const cam = new THREE.PerspectiveCamera(40, larg() / haut(), 0.01, 10000);
    const ctrl = new OrbitControls(cam, rendu.domElement); ctrl.enableDamping = true; ctrl.enablePan = false;
    let enMarche = true, raf = 0, mixer = null, pilote = false;
    const ro = new ResizeObserver(() => { rendu.setSize(larg(), haut()); cam.aspect = larg() / haut(); cam.updateProjectionMatrix(); }); ro.observe(boite);
    const touches = new Set();
    const JEU = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyS', 'KeyA', 'KeyD', 'Space', 'ShiftLeft', 'ShiftRight'];
    let sauter = () => {};
    const prendre = e => { // pendant le pilotage : les touches du jeu ne vont pas à la page
      if (!pilote) return;
      const k = e.code;
      if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); piloter(false); return; }
      if (!JEU.includes(k)) return;
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
      if (e.type === 'keydown') { if (!touches.has(k) && k === 'Space') sauter(); touches.add(k); } else touches.delete(k);
    };
    const dehors = e => { if (pilote && !el.contains(e.target)) piloter(false); };
    const lacher = () => touches.clear();
    window.addEventListener('keydown', prendre, true); window.addEventListener('keyup', prendre, true);
    document.addEventListener('pointerdown', dehors, true); window.addEventListener('blur', lacher);
    surArret(el, () => { enMarche = false; cancelAnimationFrame(raf); ro.disconnect(); ctrl.dispose(); pmrem.dispose(); rendu.dispose(); if (rendu.forceContextLoss) rendu.forceContextLoss();
      window.removeEventListener('keydown', prendre, true); window.removeEventListener('keyup', prendre, true); document.removeEventListener('pointerdown', dehors, true); window.removeEventListener('blur', lacher); });
    function piloter(oui) {
      pilote = !!oui; touches.clear(); boite.classList.toggle('vis-pilote', pilote);
      bP.textContent = pilote ? T('arreterEchap') : T('essayer'); if (pilote) boite.focus({ preventScroll: true });
      if (opt.surPilote) opt.surPilote(pilote);
    }
    bP.onclick = () => piloter(!pilote);
    boite.addEventListener('pointerdown', () => { if (!pilote) piloter(true); });

    // Le modèle et ses animations
    msg.textContent = T('chargementModele');
    const g = await new GLTFLoader().loadAsync(url('fichier', { chemin: cheminModele }), e => { if (e.total) msg.textContent = T('chargementModelePct', { p: Math.round(e.loaded / e.total * 100) }); });
    if (perime()) return null;
    // porteur = ce qu’on déplace et tourne ; perso = le corps dedans (son décalage compense une animation exportée tournée)
    const porteur = new THREE.Group(), perso = g.scene; scene.add(porteur); porteur.add(perso); perso.updateMatrixWorld(true);
    const b0 = new THREE.Box3().setFromObject(perso), hauteur = Math.max(0.1, b0.max.y - b0.min.y);
    perso.position.y -= b0.min.y; // pieds au sol
    // Cap du corps : d’après les hanches (cuisse droite - cuisse gauche), dans le plan du sol. Mesuré au repos, puis sous l’animation.
    const os = {}; perso.traverse(x => { if (x.isBone) os[x.name] = x; });
    const capHanches = () => { const d = os.thigh_r, gch = os.thigh_l; if (!d || !gch) return null; perso.updateMatrixWorld(true);
      const v = d.getWorldPosition(new THREE.Vector3()).sub(gch.getWorldPosition(new THREE.Vector3())); return Math.atan2(v.x, v.z); };
    const capRepos = capHanches();
    const sol = new THREE.GridHelper(hauteur * 60, 60, 0x5a6270, 0x3a404a); scene.add(sol);
    cam.near = hauteur / 100; cam.far = hauteur * 200; cam.updateProjectionMatrix();
    cam.position.set(hauteur * 0.6, hauteur * 0.9, hauteur * 2.6); ctrl.target.set(0, hauteur * 0.55, 0); ctrl.update();
    let L = {}; try { L = await json(url('locomotion', { modele: cheminModele })); } catch (e) { L = {}; }
    mixer = new THREE.AnimationMixer(perso);
    const actions = {}, fbxL = new FBXLoader();
    for (const [etat, cle] of [[ETAT_ESSAI.REPOS, 'repos'], [ETAT_ESSAI.MARCHE, 'marche'], [ETAT_ESSAI.COURSE, 'course'], [ETAT_ESSAI.SAUT, 'saut']]) {
      if (!L[cle]) continue;
      msg.textContent = T('animations', { x: T('etat.' + etat) });
      try {
        const f = await fbxL.loadAsync(url('fichier', { chemin: L[cle] })); garderRepos(f);
        const c = (f.animations || [])[0]; if (!c) continue;
        const a = mixer.clipAction(adapterClip(THREE, f, c, perso));
        if (etat === ETAT_ESSAI.SAUT) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
        actions[etat] = a;
      } catch (e) { /* une animation manquante : le modèle reste jouable sans elle */ }
    }
    if (!actions[ETAT_ESSAI.REPOS] && !actions[ETAT_ESSAI.MARCHE]) aide.textContent = T('aucuneAnimModele');
    else if (L.propres === false) aide.textContent += T('animsCommunes');
    let etat = null, sautFini = true;
    function aller(nv) {
      if (nv === etat) return;
      const a = actions[nv] || actions[ETAT_ESSAI.MARCHE] || actions[ETAT_ESSAI.REPOS], av = etat ? actions[etat] : null;
      etat = nv; if (!a || a === av) return;
      a.enabled = true; a.reset(); a.setEffectiveWeight(1); a.play();
      if (av) av.crossFadeTo(a, nv === ETAT_ESSAI.SAUT ? 0.12 : 0.25, false);
    }
    sauter = () => { if (!actions[ETAT_ESSAI.SAUT] || etat === ETAT_ESSAI.SAUT) return; sautFini = false; aller(ETAT_ESSAI.SAUT); };
    mixer.addEventListener('finished', e => { if (e.action === actions[ETAT_ESSAI.SAUT]) sautFini = true; });
    aller(ETAT_ESSAI.REPOS);
    mixer.update(0.001);
    { const capAnim = capHanches(); if (capRepos !== null && capAnim !== null) perso.rotation.y = capRepos - capAnim; } // l’animation garde le regard du repos
    msg.hidden = true;

    // Boucle : déplacement (le modèle avance vers +Z de son repère), caméra qui suit, états
    const horloge = new THREE.Clock(), pas = new THREE.Vector3();
    let cap = 0;
    const boucle = () => {
      if (!enMarche) return; raf = requestAnimationFrame(boucle);
      const dt = Math.min(0.05, horloge.getDelta());
      const av = touches.has('ArrowUp') || touches.has('KeyW'), ar = touches.has('ArrowDown') || touches.has('KeyS');
      const ga = touches.has('ArrowLeft') || touches.has('KeyA'), dr = touches.has('ArrowRight') || touches.has('KeyD'), vite = touches.has('ShiftLeft') || touches.has('ShiftRight');
      if (ga) cap += 2.4 * dt; if (dr) cap -= 2.4 * dt;
      porteur.rotation.y = cap;
      const sens = av ? 1 : ar ? -0.6 : 0;
      if (sautFini) aller(sens === 0 ? ETAT_ESSAI.REPOS : (vite && sens > 0 ? ETAT_ESSAI.COURSE : ETAT_ESSAI.MARCHE));
      if (actions[etat] && etat !== ETAT_ESSAI.SAUT) actions[etat].timeScale = sens < 0 ? -1 : 1; // reculer : la marche à l'envers
      const vitesse = sens * hauteur * (vite && sens > 0 ? 1.9 : 0.75);
      if (vitesse) {
        pas.set(Math.sin(cap), 0, Math.cos(cap)).multiplyScalar(vitesse * dt);
        porteur.position.add(pas); cam.position.add(pas); ctrl.target.add(pas);
      }
      mixer.update(dt); ctrl.update(); rendu.render(scene, cam);
    };
    boucle();
    el.dataset.visPret = '1';
    // Réglages en direct (SoulForge) : teinte de peau (multipliée sur la texture ; null = d'origine) et taille (1 = d'origine).
    const origines = new Map(); perso.traverse(x => { if (x.isMesh) [].concat(x.material).forEach(m => { if (m && m.color && !origines.has(m)) origines.set(m, m.color.clone()); }); });
    function teinter(hex) { for (const [m, c] of origines) { m.color.copy(c); if (hex) m.color.multiply(new THREE.Color(hex)); m.needsUpdate = true; } }
    function echelle(n) { const k = Math.max(0.5, Math.min(1.5, Number(n) || 1)); porteur.scale.setScalar(k); }
    if (opt.teinte) teinter(opt.teinte); if (opt.taille) echelle(opt.taille);
    return { piloter, teinter, echelle };
  }

  // ---------- .zip ----------
  async function vueZip(el, corps, o) {
    corps.innerHTML = '<div class="vis-charge">' + esc(T('lectureZip')) + '</div>';
    const z = await json(url('zip', { chemin: o.chemin }));
    corps.innerHTML = '<div class="vis-zip"><ul class="vis-liste">' + z.entrees.filter(e => !e.dossier).map(e => {
      const s = sorteDe(e.nom), voir = VISIBLES.has(s);
      return '<li><button type="button" class="vis-ligne' + (voir ? '' : ' vis-gris') + '" data-entree="' + esc(e.nom) + '" ' + (voir ? '' : 'title="' + esc(T('pasApercuType')) + '"') + '><span>' + (ICONES[s] || '📦') + '</span><span class="vis-nom">' + esc(e.nom) + '</span><small>' + taille(e.taille) + '</small></button></li>';
    }).join('') + '</ul><p class="vis-dim">' + esc(T('entreesZip', { n: z.total })) + '</p><div class="vis-sous"></div></div>';
    const sousEl = corps.querySelector('.vis-sous');
    corps.querySelectorAll('[data-entree]').forEach(b => b.onclick = async () => {
      const e = z.entrees.find(x => x.nom === b.dataset.entree), s = sorteDe(e.nom);
      corps.querySelectorAll('.vis-ligne.actif').forEach(x => x.classList.remove('actif')); b.classList.add('actif');
      arreter(sousEl);
      sousEl.innerHTML = tete({ nom: e.nom.split('/').pop(), sorte: s, taille: e.taille, dans: o.nom }) + '<div class="vis-corps"></div>';
      await montrer(sousEl, sousEl.querySelector('.vis-corps'), { sorte: VISIBLES.has(s) ? s : 'autre', nom: e.nom.split('/').pop(), taille: e.taille, src: url('zip-fichier', { chemin: o.chemin, entree: e.nom }), zip: o.chemin, entrees: z.entrees });
    });
    surArret(el, () => arreter(sousEl));
  }

  // ---------- Parcourir un dossier ----------
  async function parcourir(el, dossier, opt) {
    opt = opt || {};
    arreter(el);
    el.classList.add('vis', 'vis-parcours');
    el.innerHTML = '<div class="vis-barre"><button type="button" class="vis-bouton vis-haut" title="' + esc(T('parent')) + '">⬆</button><input class="vis-chemin" spellcheck="false" placeholder="' + esc(T('exChemin')) + '"><button type="button" class="vis-bouton vis-aller">' + esc(T('ouvrir')) + '</button></div>' +
      '<div class="vis-deux"><ul class="vis-liste vis-gauche"><li class="vis-charge">' + esc(T('lecture')) + '</li></ul><div class="vis-droite"><div class="vis-vide">' + esc(T('choisis')) + '</div></div></div>';
    const champ = el.querySelector('.vis-chemin'), liste = el.querySelector('.vis-gauche'), droite = el.querySelector('.vis-droite');
    surArret(el, () => arreter(droite));
    async function aller(d, fichier) {
      liste.innerHTML = '<li class="vis-charge">' + esc(T('lecture')) + '</li>';
      let r; try { r = await json(url('liste', { chemin: d })); } catch (e) { liste.innerHTML = '<li class="vis-erreur">⚠️ ' + esc(e.message) + '</li>'; return; }
      champ.value = r.chemin; el.dataset.dossier = r.chemin; if (opt.surDossier) opt.surDossier(r.chemin);
      el.querySelector('.vis-haut').disabled = r.parent == null;
      el.querySelector('.vis-haut').onclick = () => { if (r.parent != null) aller(r.parent); };
      liste.innerHTML = r.entrees.map(e => '<li><button type="button" class="vis-ligne" data-chemin="' + esc(e.chemin) + '" data-dossier="' + (e.dossier ? 1 : 0) + '"><span>' + (e.dossier ? '📁' : (ICONES[e.sorte] || '📦')) + '</span><span class="vis-nom">' + esc(e.nom) + '</span><small>' + (e.dossier ? '' : taille(e.taille)) + '</small></button></li>').join('') ||
        '<li class="vis-vide">' + esc(T('dossierVide')) + '</li>';
      if (r.total > r.entrees.length) liste.insertAdjacentHTML('beforeend', '<li class="vis-dim">' + esc(T('etPlus', { n: r.total - r.entrees.length })) + '</li>');
      liste.querySelectorAll('.vis-ligne').forEach(b => b.onclick = () => {
        if (b.dataset.dossier === '1') return aller(b.dataset.chemin);
        liste.querySelectorAll('.vis-ligne.actif').forEach(x => x.classList.remove('actif')); b.classList.add('actif');
        afficher(droite, b.dataset.chemin);
      });
      if (fichier) { const b = liste.querySelector('.vis-ligne[data-chemin="' + CSS.escape(fichier) + '"]'); if (b) b.click(); }
    }
    el.querySelector('.vis-aller').onclick = () => aller(champ.value.trim());
    champ.onkeydown = e => { if (e.key === 'Enter') aller(champ.value.trim()); };
    await aller(dossier || '', opt.fichier);
  }

  racine.VISIONNEUSE = { afficher, essayer, parcourir, arreter, sorteDe, url, listeModeles,
    // pour les ateliers qui travaillent l’animation (Perfect Motion) : mêmes pièces que la visionneuse
    chargerThree, adapterClip, garderRepos, remettreRepos, estSqueletteUe5 };
})(typeof window !== 'undefined' ? window : this);