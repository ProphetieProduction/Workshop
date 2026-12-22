// Perfect Motion : le monde jouable. Le personnage choisi se promène dans la grande salle (touches d'Input.json, souris verrouillée, caméra à la troisième personne).
//   H : choisir le personnage    G : gestes (jouer n'importe quelle animation du corps)    P : pause = mode correction (pause.mjs)    E : interagir (s'asseoir)    Échap : rendre la souris
// Machine à états : etats.mjs. Décor : salle.mjs. Touches : entrees.mjs + Input.json. Correction : pause.mjs + correction.mjs. Ce fichier relie le tout.
import { ETAT, TABLE, CLIPS, ESSENTIELS, SAUT_PHYS, cadence, nouvelleMachine } from './etats.mjs';
import { construireSalle, envClub } from './salle.mjs';
import { creerEntrees } from './entrees.mjs';
import { watch } from './replay.mjs';
import { creerPlateau } from './plateau.mjs';
import { creerAssise } from './assise.mjs';
import { creerCouches, creerAppui } from './couches.mjs';
import { STYLES, creerStyles } from './styles.mjs';
import { creerPause } from './pause.mjs';
// Langue de l'interface (noyau/langue, clés perfectmotion.*) ; sans Langue (tests node) : le texte de repli.
const T = (k, v, repli) => { const L = globalThis.Langue, c = 'perfectmotion.' + k; return L && L.dicts && L.dicts.en && typeof L.dicts.en[c] === 'string' ? L.t(c, v) : (repli !== undefined ? repli : c); };


// Hauteur de chaque corps (m). Les GLB de Tripo font tous ~1 m (échelle normalisée) : la vraie taille vient d'ici.
export const HAUTEURS = Object.freeze({
  'Homme-base': 1.80, 'Femme-base': 1.68, 'Homme-colosse': 2.10, 'Femme-colosse': 1.95, 'Homme-gros': 1.75, 'Femme-grosse': 1.65,
  'Homme-maigre': 1.82, 'Femme-maigre': 1.70, 'Homme-vieux': 1.70, 'Femme-vieille': 1.60, 'Homme-elfe': 1.92, 'Femme-elfe': 1.80,
  'Homme-orc': 2.00, 'Femme-orc': 1.88, 'Homme-troll': 2.50, 'Femme-troll': 2.30, 'Homme-nain': 1.35, 'Femme-naine': 1.30,
  'Homme-eveille': 1.80, 'Femme-eveillee': 1.70, 'Homme-hobbit': 1.20, Atlas: 1.90, Optimus: 1.73,
});
const MODE = Object.freeze({ JEU: 'jeu', PAUSE: 'pause', HEROS: 'heros', GESTES: 'gestes' });
const specDeEtat = cle => Object.values(TABLE).find(e => e.cle === cle);

// ctx = { THREE, FBXLoader, GLTFExporter, V (VISIONNEUSE), conteneur, charger(chemin) -> Promise<GLTF>, urlFichier(chemin), api(nom, corps), input (rows d'Input.json),
//         modeles [{article, chemin, nom, groupe}], modele { article, chemin }, surModele(m), gestes(article) -> [noms d'animations du corps] }
export async function demarrer(ctx) {
  const { THREE, FBXLoader, V, conteneur } = ctx;
  const etat = { arrete: false, jeton: 0 }; let chargement = true, mode = MODE.JEU, replay=null, starting=false, identity=ctx.acteur?.nom||null;
  const touche = id => { const r = ctx.input.find(x => x.id === id); return r ? r.kb[0].replace('SpaceBar', T('jeu.espace')).replace('LeftShift', T('jeu.maj')) : '?'; };

  // ---------- Rendu ----------
  const rendu = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  rendu.setPixelRatio(Math.min(1.5, devicePixelRatio || 1)); rendu.outputColorSpace = THREE.SRGBColorSpace;
  rendu.toneMapping = THREE.ACESFilmicToneMapping; rendu.toneMappingExposure = 1.0; rendu.shadowMap.enabled = true; rendu.shadowMap.type = THREE.PCFSoftShadowMap;
  rendu.domElement.style.cssText = 'display:block;width:100%;height:100%';
  conteneur.innerHTML = ''; conteneur.appendChild(rendu.domElement); conteneur.style.position = 'relative';
  const hud = document.createElement('div'); hud.style.cssText = 'position:absolute;inset:0;pointer-events:none;font:13px/1.4 system-ui,sans-serif;color:#e8e8ee;text-shadow:0 1px 3px #000;overflow:hidden';
  hud.innerHTML = '<div id="j-etat" style="position:absolute;left:14px;top:12px;font-size:15px"></div>'
    + '<div id="j-aide" style="position:absolute;left:14px;bottom:12px;opacity:.75;font-size:12px"></div>'
    + '<div id="j-invite" style="position:absolute;left:0;right:0;bottom:90px;text-align:center;font-size:17px;display:none"></div>'
    + '<div id="j-charge" style="position:absolute;right:14px;bottom:12px;opacity:.6;font-size:12px"></div>'
    + '<div id="j-toast" style="position:absolute;left:50%;top:18px;transform:translateX(-50%);background:#15171bee;border:1px solid #343a44;padding:8px 14px;border-radius:10px;opacity:0;transition:.25s"></div>'
    + '<div id="j-msg" style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:16px;background:#05060acc"></div>'
    + '<div id="j-menu" style="position:absolute;inset:0;display:none;align-items:center;justify-content:center;pointer-events:auto;background:#05060a99;cursor:pointer"><div style="background:#15171bf0;border:1px solid #343a44;border-radius:14px;padding:22px 30px;text-align:center"><div style="font-size:20px;margin-bottom:8px">Perfect Motion</div><div style="opacity:.85">' + T('jeu.cliquerReprendre') + '</div><div id="j-touches" style="opacity:.7;font-size:12px;margin-top:12px;line-height:1.7"></div></div></div>'
    + '<div id="j-heros" style="position:absolute;inset:0;display:none;pointer-events:auto;background:#05060ae6;overflow:auto;padding:28px 40px"></div>';
  conteneur.appendChild(hud);
  const q = s => hud.querySelector(s);
  const dire = t => { const m = q('#j-msg'); m.style.display = t ? 'flex' : 'none'; m.textContent = t || ''; };
  let tToast = 0; const toast = t => { const e = q('#j-toast'); e.textContent = t; e.style.opacity = 1; clearTimeout(tToast); tToast = setTimeout(() => { e.style.opacity = 0; }, 3500); };
  q('#j-aide').textContent = [touche('MoveForward') + ' ' + touche('MoveLeft') + ' ' + touche('MoveBack') + ' ' + touche('MoveRight') + ' ' + T('jeu.bouger'), touche('Run') + ' ' + T('jeu.courir'), touche('Jump') + ' ' + T('jeu.sauter'), touche('Interact') + ' ' + T('jeu.interagir'), touche('Heroes') + ' ' + T('jeu.personnage'), touche('Gestures') + ' ' + T('jeu.gestes'), touche('Pause') + ' ' + T('jeu.pauseCorriger'), T('jeu.echapSouris')].join(' · ');
  q('#j-touches').innerHTML = ctx.input.map(r => '<div>' + r.kb.join(' / ').replace('SpaceBar', T('jeu.espace')).replace('LeftShift', T('jeu.maj')) + ' — ' + T('jeu.input.' + r.id, null, r.label) + '</div>').join('');
  dire(T('jeu.preparation'));

  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x05060a);
  scene.environment = envClub(THREE, rendu); scene.environmentIntensity = 0.55;
  const cam = new THREE.PerspectiveCamera(58, 1, 0.1, 400);
  const redim = () => { const l = conteneur.clientWidth, h = conteneur.clientHeight; if (l && h) { rendu.setSize(l, h, false); cam.aspect = l / h; cam.updateProjectionMatrix(); } };
  const ro = new ResizeObserver(redim); ro.observe(conteneur); redim();
  const salle = await construireSalle({ THREE, rendu, charger: ctx.charger, dire }); scene.add(salle.groupe);

  // ---------- Le personnage ----------
  const perso = { racine: new THREE.Group(), modele: null, peau: null, mixer: null, actions: {}, clips: {}, base: {}, corr: {}, actuelle: null, hauteur: 1.8, article: null, chemin: null };
  perso.racine.position.set(salle.depart.x, salle.hauteurSol(salle.depart.x, salle.depart.z), salle.depart.z); scene.add(perso.racine);
  const machine = nouvelleMachine(); const finis = new Set(); let plateau, sourceSequence;
  let gesteEnAttente = false, requete = 0, couches, styles, appui;
  let yaw = salle.depart.yaw, siege = null, vy = 0, enAir = false, atterri = false;   // vy : vitesse verticale du saut ; atterri : les pieds viennent de toucher
  const vue = { yaw: 0, pitch: 0.3, dist: 5, libre: null };   // yaw 0 : caméra au sud du personnage, qui regarde vers le nord (-z)
  // Une instance de modèle peut héberger plusieurs actions du même mouvement.
  // Chaque action doit avoir son propre UUID pour garder sa boucle et sa position.
  const cacheClips = new WeakMap();
  async function clipComplet(article, nom, modele, j) {
    const source = ctx.sourceClip(article, nom);
    if (!source) throw new Error(T('srv.clipIntrouvable', { x: article + '/' + nom }));
    if (!cacheClips.has(modele)) cacheClips.set(modele, { clips: new Map(), repos: ctx.copieAuRepos(modele) });
    const { clips: cache, repos } = cacheClips.get(modele);
    if (cache.has(source.id)) return cache.get(source.id).clone();
    const glb = /\.glb$/i.test(source.chemin);
    const f = glb ? await ctx.charger(source.chemin) : await new FBXLoader().loadAsync(ctx.urlFichier(source.chemin));
    if (j !== etat.jeton || etat.arrete) return null;
    let clip = f.animations[0];
    if (glb) libererModele(f.scene);
    if (!clip) throw new Error(T('aucuneAnimFichier'));
    if (!glb) {
      V.garderRepos(f);
      // L'adaptation réinitialise les os. Elle travaille hors du personnage animé et de ses parents.
      clip = V.adapterClip(THREE, f, clip, repos, true);
    }
    clip.name = nom; cache.set(source.id, clip); return clip.clone();
  }
  function extrait(entier, cle) {
    const segment = CLIPS[cle].segment;
    return segment ? THREE.AnimationUtils.subclip(entier, cle, Math.round(segment[0] * 30), Math.round(segment[1] * 30) + 1, 30) : entier;
  }
  async function clipPour(article, cle, modele, j) {
    const entier = await clipComplet(article, CLIPS[cle].nom, modele, j);
    return entier && extrait(entier, cle);
  }
  function creerAction(cle, clip) {
    const def = specDeEtat(cle) || {}, a = perso.mixer.clipAction(clip);
    a.setLoop(def.boucle === false ? THREE.LoopOnce : THREE.LoopRepeat, Infinity); a.clampWhenFinished = def.boucle === false; return a;
  }
  function ajouterClip(cle, clip) { perso.base[cle] = clip; perso.clips[cle] = clip; perso.corr[cle] = []; perso.actions[cle] = creerAction(cle, clip); }
  const lecture = e => cadence(e, perso.hauteur);
  function jouer(e, direct) {
    const def = TABLE[e], cle = def.cle, suiv = perso.actions[cle]; if (!suiv) return;
    const prec = perso.actuelle;
    const marche = a => a === perso.actions.walk || a === perso.actions.run;
    const phase = prec && marche(prec) && marche(suiv) ? prec.time / prec.getClip().duration : 0;
    finis.delete(suiv); suiv.reset().setEffectiveWeight(1).setEffectiveTimeScale(lecture(e)).play();
    if (phase) suiv.time = phase * suiv.getClip().duration;
    if (perso.actuelle && perso.actuelle !== suiv) { if (direct) perso.actuelle.stop(); else { suiv.fadeIn(def.fondu); perso.actuelle.fadeOut(def.fondu); } }
    perso.actuelle = suiv; perso.cleJouee = cle;
  }
  function remplacerClip(cle) {   // la pause remplace le clip par sa version corrigée, au même instant
    const clip = perso.clips[cle], old = perso.actions[cle]; if (!clip) return;
    const etait = old && perso.actuelle === old, t = old ? old.time : 0;
    if (old) { old.stop(); perso.mixer.uncacheAction(old.getClip(), perso.modele); }
    const a = creerAction(cle, clip); perso.actions[cle] = a;
    if (etait) { a.reset().setEffectiveWeight(1).setEffectiveTimeScale(lecture(machine.etat)).play(); a.time = t; perso.actuelle = a; }
  }

  // Clamp the excessively glossy skin from automated scans only at draw time.
  // Shader hooks do not change the GLB parameters used by the exporter.
  function eclairerPeau(peau, article) {
    if (!/^(Homme|Femme)-/.test(article) || !peau.material?.isMeshStandardMaterial) return;
    peau.material.onBeforeCompile = shader => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\nroughnessFactor=max(0.68,roughnessFactor);')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor=0.0;');
    };
  }

  function libererModele(modele) {
    // Les corps de jeu sont chargés séparément, sans partager le cache du studio.
    const ressources = new Set();
    modele.traverse(o => {
      if (!o.isMesh) return;
      ressources.add(o.geometry);
      if (o.skeleton) ressources.add(o.skeleton);
      for (const mat of [o.material].flat()) {
        if (!mat) continue;
        ressources.add(mat);
        for (const v of Object.values(mat)) if (v?.isTexture) ressources.add(v);
      }
    });
    for (const r of ressources) r.dispose();
  }

  async function chargerPartenaire({article,chemin}, playback=false) {
    const j=etat.jeton;
    const {scene:modele}=await ctx.charger(chemin);
    try {
      let peau;
      modele.traverse(o=>{if(o.isSkinnedMesh&&!peau)peau=o;if(o.isMesh){o.frustumCulled=false;o.castShadow=o.receiveShadow=true;}});
      if(!peau)throw Error(T('jeu.sansSquelette'));
      eclairerPeau(peau,article);
      peau.skeleton.pose();modele.updateMatrixWorld(true);
      const bb=new THREE.Box3().setFromObject(modele), hauteur=HAUTEURS[article]||1.8;
      const idle=playback?true:await clipPour(article,'idle',modele,j);
      if(!idle||j!==etat.jeton||etat.arrete){libererModele(modele);return null;}
      modele.scale.setScalar(hauteur/Math.max(0.1,bb.max.y-bb.min.y));
      modele.position.y=-bb.min.y*modele.scale.y;
      const racine=new THREE.Group();racine.add(modele);
      return {article,chemin,hauteur,modele,peau,racine,mixer:new THREE.AnimationMixer(modele),clips:{idle}};
    }catch(e){libererModele(modele);throw e;}
  }

  async function chargerPerso(article, chemin) {
    const j = ++etat.jeton; requete++;
    try { await chargerCorps(article, chemin, j); }
    catch (err) {
      if (j !== etat.jeton || etat.arrete) return;
      chargement = false; dire(''); throw err;
    }
  }
  async function chargerCorps(article, chemin, j) {
    chargement = true; q('#j-menu').style.display = 'none'; dire(T('jeu.chargementDe', { x: article }));
    const g = await ctx.charger(chemin); if (j !== etat.jeton || etat.arrete) return libererModele(g.scene);
    const modele = g.scene; let peau = null;
    modele.traverse(x => { if (x.isSkinnedMesh && !peau) peau = x; if (x.isMesh) { x.castShadow = true; x.receiveShadow = true; x.frustumCulled = false; } });
    if (!peau) throw new Error(T('jeu.sansSquelette')); eclairerPeau(peau,article); peau.skeleton.pose(); modele.updateMatrixWorld(true);
    const bb = new THREE.Box3().setFromObject(modele), hMod = Math.max(0.1, bb.max.y - bb.min.y), hauteur = HAUTEURS[article] || 1.8;
    const prets = {};
    for (const cle of ESSENTIELS) { dire(T('jeu.mouvement', { m: CLIPS[cle].nom, x: article })); const c = await clipPour(article, cle, modele, j); if (!c) return; prets[cle] = c; await new Promise(r => setTimeout(r, 0)); }
    retirerCouches();
    if (siege) {
      const a = siege;
      perso.racine.position.x = a.objet.x + a.rayon * Math.sin(a.objet.yaw + a.ecart);
      perso.racine.position.z = a.objet.z + a.rayon * Math.cos(a.objet.yaw + a.ecart);
    }
    siege = null; vy = 0; atterri = enAir = gesteEnAttente = false; finis.clear();
    perso.racine.position.y = salle.hauteurSol(perso.racine.position.x, perso.racine.position.z);
    plateau?.detruire(); sourceSequence=null;
    if (perso.modele) {
      perso.mixer.stopAllAction();
      perso.racine.remove(perso.modele);
      libererModele(perso.modele);
    }
    modele.scale.setScalar(hauteur / hMod); modele.position.y = -bb.min.y * (hauteur / hMod);
    perso.racine.add(modele); Object.assign(perso, { wannabe:identity, modele, peau, hauteur, article, chemin, mixer: new THREE.AnimationMixer(modele), actions: {}, clips: {}, base: {}, corr: {}, actuelle: null });
    appui = creerAppui(THREE, perso);
    couches = creerCouches(THREE, peau); styles = creerStyles(THREE, modele);
    perso.gesteNom = null; perso.mixer.addEventListener('finished', e => finis.add(e.action));
    for (const [cle, c] of Object.entries(prets)) ajouterClip(cle, c);
    plateau = creerPlateau({ctx,scene,perso,salle,panneau:gestes,T,toast,liberer:libererModele,
      replay:playTake,style:()=>style,
      rafraichir:()=>{if(mode===MODE.GESTES)dessinerGestes();},
      retour:()=>{fermerGestes();prendre();},charger:chargerPartenaire,
      libre:()=>machine.etat===ETAT.REPOS&&!couches.nom&&!gesteEnAttente,
      clip:nom=>clipComplet(article,nom,modele,j),
      lire:(clip,nom)=>demanderGeste(clip.name,false,clip,nom)});
    machine.etat = ETAT.REPOS; machine.depuis = t; jouer(machine.etat, true);
    chargement = false; dire(''); majEtat(); if (mode === MODE.JEU && !verrouille()) q('#j-menu').style.display = 'flex';
    try { if (ctx.acteur) localStorage.setItem('soulforge.preview:' + ctx.acteur.nom, article);
      else localStorage.setItem('pm.heros', chemin); } catch (e) { /* */ }
    // le reste des mouvements arrive en arrière-plan : le jeu est déjà jouable
    const reste = Object.keys(CLIPS).filter(c => !ESSENTIELS.includes(c) && !CLIPS[c].dynamique); let n = 0;
    for (const cle of reste) {
      q('#j-charge').textContent = 'Mouvements ' + n + '/' + reste.length + '…';
      try { const c = await clipPour(article, cle, modele, j); if (!c) return; if (perso.article === article && j === etat.jeton) ajouterClip(cle, c); } catch (e) { /* ce corps n'a pas ce clip : on garde le repli */ }
      n++; await new Promise(r => setTimeout(r, 0));
    }
    q('#j-charge').textContent = '';
  }
  const majEtat = () => { const e = q('#j-etat'); if (e) e.textContent = (perso.wannabe ? perso.wannabe+' / ' : '') + (perso.article || '') + ' · ' + T('jeu.etat.' + machine.etat, null, TABLE[machine.etat].nom)
    + (style === 'neutral' ? '' : ' · ' + T('jeu.style.' + style, null, style))
    + (couches?.nom ? ' + ' + joli(couches.nom) : machine.etat === ETAT.GESTE ? ' · ' + joli(perso.gesteNom) : ''); };

  // ---------- Souris verrouillée, menus ----------
  const verrouille = () => document.pointerLockElement === rendu.domElement;
  const prendre = () => { const p = rendu.domElement.requestPointerLock && rendu.domElement.requestPointerLock(); if (p && p.catch) p.catch(() => {}); };
  const ecouteurs = []; const sur = (c, ty, f, o) => { c.addEventListener(ty, f, o); ecouteurs.push([c, ty, f, o]); };
  sur(document, 'pointerlockchange', () => { if (verrouille()) q('#j-menu').style.display = 'none'; else if (mode === MODE.JEU && !chargement) { en.effacer(); q('#j-menu').style.display = 'flex'; } });
  sur(q('#j-menu'), 'click', () => { q('#j-menu').style.display = 'none'; prendre(); });
  sur(document, 'mousemove', e => { if (!verrouille() || mode !== MODE.JEU) return; vue.yaw -= e.movementX * 0.0025; vue.pitch = Math.max(-0.2, Math.min(1.2, vue.pitch + e.movementY * 0.002)); });
  sur(rendu.domElement, 'wheel', e => { if (mode === MODE.PAUSE) return; e.preventDefault(); vue.dist = Math.max(1.8, Math.min(14, vue.dist * (1 + Math.sign(e.deltaY) * 0.1))); }, { passive: false });
  const saisie = () => document.activeElement && /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName);
  const en = creerEntrees(ctx.input, window, () => !saisie());

  // ---------- Choix du personnage (H) : modèles Crowd + Wannabe (dossier à son nom, étapes qui figent) ----------
  const heros = q('#j-heros'); let ongletHeros = 'personnages';
  let wannabes = [], wannabeSel = ctx.acteur || null, wannabeCharge = false;
  const dossierDe = ch => ch.split('/Essais/')[0].split('/Body/Game-ready UE5/')[0];
  async function chargerWannabes() {
    wannabeCharge = true;
    try {
      const r = await ctx.api('personnages');
      wannabes = (r && r.personnages) || [];
      if (ctx.acteur) {
        wannabes = wannabes.filter(w => w.nom === ctx.acteur.nom);
        wannabeSel = wannabes[0] || null;
      }
    } catch (e) { wannabes = []; toast('⚠ Wannabe : ' + e.message); }
    wannabeCharge = false;
  }
  function modeleJouablePour() {
    return ctx.modeles.find(m=>m.article===heros.querySelector('#pm-body')?.value);
  }
  function panneauEtapes(w) {
    if (!w) return '';
    const mh = (w.metahuman_export && w.metahuman_export.length)
      ? '<div style="opacity:.8;font-size:12px;margin:8px 0 12px">Corps MetaHuman (export éditeur déjà prêt) : ' + w.metahuman_export.map(x => '<code style="color:#c9b896">' + x + '</code>').join(', ') + '</div>'
      : '<div style="opacity:.8;font-size:12px;margin:8px 0 12px">Corps MetaHuman : dépose l’export Unreal dans <code style="color:#c9b896">' + w.chemin + '/corps/Unreal</code> — pas créé en jeu.</div>';
    const rows = (w.etapes || []).map(e => {
      const ok = e.valide;
      return '<div style="display:flex;align-items:center;gap:10px;margin:6px 0;padding:8px 10px;background:#15171b;border:1px solid #343a44;border-radius:10px">'
        + '<span style="width:18px;text-align:center">' + (ok ? '✓' : '·') + '</span>'
        + '<span style="flex:1">' + e.nom + (ok && e.date ? ' <span style="opacity:.55;font-size:12px">(' + e.date + ')</span>' : '') + '</span>'
        + (ok
          ? '<button data-defiger="' + e.id + '" style="background:#262a31;border:1px solid #343a44;border-radius:8px;padding:6px 10px;color:#ece9e2;font:inherit;cursor:pointer">Défiger</button>'
          : '<button data-figer="' + e.id + '" style="background:#7a5320;border:1px solid #a67c3a;border-radius:8px;padding:6px 10px;color:#ece9e2;font:inherit;cursor:pointer">Figer</button>')
        + '</div>';
    }).join('');
    return '<div style="margin-top:18px;max-width:520px"><div style="font-size:16px;margin-bottom:4px">' + w.nom + ' — étapes</div>'
      + mh
      + '<label>Corps d’essai <select id="pm-body" style="font:inherit;padding:10px"><option value="">—</option>'
      + ctx.modeles.map(m=>'<option '+(w.corps_jouable===m.article?'selected ':'')+'value="'+m.article+'">'+m.article+'</option>').join('')
      + '</select></label>'
      + rows
      + '<button data-jouer-wannabe="1" style="margin-top:14px;background:#2a5a3a;border:1px solid #3d7a50;border-radius:8px;padding:10px 16px;color:#ece9e2;font:inherit;cursor:pointer">Jouer avec ' + w.nom + '</button></div>';
  }
  function dessinerHeros() {
    const modeles = (ctx.modeles || []).filter(m => m.ue5 !== false && m.groupe !== 'Animaux');
    const carte = m => '<div data-ch="' + m.chemin + '" style="width:150px;cursor:pointer;text-align:center;border:2px solid ' + (m.chemin === perso.chemin ? '#e8a64a' : '#343a44') + ';border-radius:12px;padding:8px;background:#15171b"><img src="' + ctx.urlFichier(dossierDe(m.chemin) + '/folder.jpg') + '" style="width:130px;height:130px;object-fit:cover;border-radius:8px;background:#0e1013" onerror="this.style.visibility=\'hidden\'"><div style="margin-top:6px">' + (m.nom || m.article).replace(/-/g, ' ') + '</div></div>';
    const onglet = (id, t) => '<button data-onglet="' + id + '" style="background:' + (ongletHeros === id ? '#7a5320' : '#262a31') + ';border:1px solid #343a44;border-radius:8px;padding:8px 16px;color:#ece9e2;font:inherit;cursor:pointer;margin-right:8px">' + t + '</button>';
    let corpsPersos = '';
    if (ongletHeros === 'personnages') {
      const cartes = wannabes.map(w => {
        const nOk = (w.etapes || []).filter(e => e.valide).length, nTot = (w.etapes || []).length;
        const sel = wannabeSel && wannabeSel.nom === w.nom;
        return '<div data-wannabe="' + w.nom + '" style="width:150px;cursor:pointer;text-align:center;border:2px solid ' + (sel ? '#e8a64a' : '#343a44') + ';border-radius:12px;padding:8px;background:#15171b">'
          + '<div style="width:130px;height:130px;border-radius:8px;background:#0e1013;display:flex;align-items:center;justify-content:center;font-size:28px;margin:0 auto">' + w.nom.slice(0, 1) + '</div>'
          + '<div style="margin-top:6px">' + w.nom + '</div>'
          + '<div style="opacity:.65;font-size:11px">' + nOk + '/' + nTot + ' figées</div></div>';
      }).join('');
      corpsPersos = '<div style="display:flex;flex-wrap:wrap;gap:14px;align-items:flex-start">'
        + '<div style="width:150px;border:2px dashed #545b66;border-radius:12px;padding:12px;background:#101218">'
        + '<div style="font-size:13px;margin-bottom:8px">Nouveau Wannabe</div>'
        + '<input id="j-nouveau-nom" type="text" placeholder="Nom" style="width:100%;box-sizing:border-box;margin-bottom:8px;padding:8px;border-radius:8px;border:1px solid #343a44;background:#0e1013;color:#ece9e2;font:inherit">'
        + '<button data-creer-wannabe="1" style="width:100%;background:#7a5320;border:1px solid #a67c3a;border-radius:8px;padding:8px;color:#ece9e2;font:inherit;cursor:pointer">Créer le dossier</button>'
        + '</div>'
        + (wannabeCharge ? '<div style="opacity:.7">Chargement…</div>' : cartes)
        + '</div>'
        + panneauEtapes(wannabeSel);
      if (ctx.acteur) corpsPersos = panneauEtapes(wannabeSel);
    }
    heros.innerHTML = '<div style="font-size:22px;margin-bottom:14px">' + (ctx.acteur ? ctx.acteur.nom : T('jeu.choisirPerso')) + ' <span style="opacity:.6;font-size:13px">' + T('jeu.pourFermer', { k: touche('Heroes') }) + '</span></div><div style="margin-bottom:16px">' + onglet('modeles', T('jeu.modeles')) + onglet('personnages', T('jeu.personnages')) + '</div>'
      + (ongletHeros === 'modeles' ? '<div style="display:flex;flex-wrap:wrap;gap:14px">' + modeles.map(carte).join('') + '</div>' : corpsPersos);
  }
  sur(heros, 'click', async e => {
    const o = e.target.closest('[data-onglet]');
    if (o) {
      ongletHeros = o.dataset.onglet;
      if (ongletHeros === 'personnages') chargerWannabes().then(() => dessinerHeros());
      else dessinerHeros();
      return;
    }
    const c = e.target.closest('[data-ch]');
    if (c) {
      const m = ctx.modeles.find(x => x.chemin === c.dataset.ch); if (!m) return;
      if(ctx.acteur){
        try{ctx.acteur=(await ctx.api('body',{nom:ctx.acteur.nom,body:m.article})).personnage;}
        catch(error){toast(error.message);return;}
      }
      identity=ctx.acteur?.nom||null;
      fermerHeros(); prendre(); if (ctx.surModele) ctx.surModele(m); chargerPerso(m.article, m.chemin).catch(err => { dire(''); toast('⚠ ' + err.message); });
      return;
    }
    const wb = e.target.closest('[data-wannabe]');
    if (wb) { wannabeSel = wannabes.find(x => x.nom === wb.dataset.wannabe) || null; dessinerHeros(); return; }
    if (e.target.closest('[data-creer-wannabe]')) {
      const inp = heros.querySelector('#j-nouveau-nom'); const nom = inp && inp.value.trim();
      if (!nom) { toast('⚠ Donne un nom'); return; }
      ctx.api('personnage', { nom }).then(r => {
        wannabeSel = r.personnage; toast('Dossier Wannabe « ' + r.personnage.nom + ' » créé');
        return chargerWannabes().then(() => { wannabeSel = wannabes.find(x => x.nom === r.personnage.nom) || r.personnage; dessinerHeros(); });
      }).catch(err => toast('⚠ ' + err.message));
      return;
    }
    const fig = e.target.closest('[data-figer]');
    if (fig && wannabeSel) {
      ctx.api('etape', { nom: wannabeSel.nom, etape: fig.dataset.figer, figer: true }).then(r => {
        wannabeSel = r.personnage;
        const i = wannabes.findIndex(x => x.nom === r.personnage.nom); if (i >= 0) wannabes[i] = r.personnage;
        toast(fig.dataset.figer + ' figée'); dessinerHeros();
      }).catch(err => toast('⚠ ' + err.message));
      return;
    }
    const def = e.target.closest('[data-defiger]');
    if (def && wannabeSel) {
      ctx.api('etape', { nom: wannabeSel.nom, etape: def.dataset.defiger, figer: false }).then(r => {
        wannabeSel = r.personnage;
        const i = wannabes.findIndex(x => x.nom === r.personnage.nom); if (i >= 0) wannabes[i] = r.personnage;
        toast(def.dataset.defiger + ' défigée'); dessinerHeros();
      }).catch(err => toast('⚠ ' + err.message));
      return;
    }
    if (e.target.closest('[data-jouer-wannabe]') && wannabeSel) {
      const m = modeleJouablePour(); if (!m) { toast('⚠ Corps jouable introuvable'); return; }
      if(wannabeSel.corps_jouable!==m.article){
        try{wannabeSel=(await ctx.api('body',{nom:wannabeSel.nom,body:m.article})).personnage;}
        catch(error){toast(error.message);return;}
      }
      identity=wannabeSel.nom;
      try {localStorage.setItem('soulforge.preview:'+identity,m.article);} catch {}
      fermerHeros(); prendre(); if (ctx.surModele) ctx.surModele(m);
      chargerPerso(m.article, m.chemin).then(() => toast(wannabeSel.nom + ' · corps jouable ' + m.article + ' (MH = export éditeur)')).catch(err => { dire(''); toast('⚠ ' + err.message); });
    }
  });
  function ouvrirHeros() {
    if(plateau?.enregistre){plateau.openRecord();ouvrirGestes();return;}
    if(plateau?.unsaved&&!confirm(globalThis.Langue?.code==='fr'?'Changer de corps effacera la prise non sauvegardée. Continuer ?':'Changing bodies will discard the unsaved take. Continue?'))return;
    if (mode !== MODE.JEU || chargement) return; mode = MODE.HEROS; plateau.suspendre(); en.effacer(); if (document.exitPointerLock) document.exitPointerLock();
    if (ongletHeros === 'personnages') chargerWannabes().then(() => dessinerHeros());
    else dessinerHeros();
    heros.style.display = 'block'; q('#j-menu').style.display = 'none';
  }
  function fermerHeros() { plateau.reprendre(); heros.style.display = 'none'; mode = MODE.JEU; }

  // ---------- Gestes (G) : jouer n'importe quelle animation du corps, pour la valider en jeu ----------
  const gestes = document.createElement('div'); gestes.id = 'j-gestes'; gestes.style.cssText = 'position:absolute;inset:0;display:none;pointer-events:auto;background:#05060ae6;overflow:auto;padding:28px 40px'; hud.appendChild(gestes);
  const joli = n => n.replace(/_/g, ' ');
  let haut = false, style = 'neutral';
  function dessinerGestes() {
    const noms = [...(ctx.gestes?.(perso.article) || [])].sort();
    gestes.replaceChildren();
    function ajouter(parent, tag, texte, css) {
      const el = document.createElement(tag);
      el.style.cssText = css; el.textContent = texte; parent.appendChild(el); return el;
    }
    const ligne = () => ajouter(gestes, 'div', '', 'display:flex;flex-wrap:wrap;gap:7px;margin:9px 0 22px');
    function bouton(parent, titre, clic, choisi) {
      const b = ajouter(parent, 'button', titre, 'border:1px solid #48505f;border-radius:8px;padding:8px 14px;font:inherit;cursor:pointer;background:#242936;color:#eee');
      if (choisi != null) b.setAttribute('aria-pressed', String(choisi));
      if (choisi) { b.style.background = '#97e9d2'; b.style.color = '#102424'; }
      b.onclick = clic;
      return b;
    }
    const retour = () => { fermerGestes(); prendre(); };
    bouton(gestes, touche('Gestures') + ' · ' + T('jeu.retour', null, 'Resume'), retour).style.float = 'right';
    ajouter(gestes, 'h2', perso.article.replace(/-/g, ' ') + ' · ' + noms.length + ' ' + T('jeu.gestes'), 'margin:0 0 20px');
    if(plateau.menu({ajouter,bouton,ligne}))return;
    ajouter(gestes, 'strong', T('jeu.styles', null, 'Walking and running style'), '');
    const stylesUI = ligne();
    for (const st of STYLES) bouton(stylesUI, T('jeu.style.' + st.id, null, st.label), () => {
      style = st.id; majEtat(); dessinerGestes();
    }, style === st.id).dataset.style = st.id;
    const choix = ligne();
    for (const [partiel, libelle] of [[false, T('jeu.corps', null, 'Full body')], [true, T('jeu.haut', null, 'Upper body')]]) {
      bouton(choix, libelle, () => { haut = partiel; dessinerGestes(); }, haut === partiel).dataset.layer = partiel ? 'upper' : 'full';
    }
    if (couches.nom || gesteEnAttente || machine.etat === ETAT.GESTE) bouton(choix, T('jeu.stop', null, 'Stop gesture'), () => {
      requete++; gesteEnAttente = false; couches.arreter();
      if (machine.etat === ETAT.GESTE) finis.add(perso.actuelle);
      retour();
    });
    ajouter(gestes, 'div', haut ? T('jeu.hautAide', null, 'Keep walking or stay seated. Try a greeting or a phone call.') :
      T('jeu.pleinAide', null, 'Move to cancel. Pause to edit the source motion.'), 'color:#bfcbdd');
    const liste = ligne();
    const favoris = haut ? ['greet_01', 'wave_goodbye_01', 'clap', 'make_a_call_01', 'laugh_02'] : [];
    for (const n of new Set([...favoris.filter(x => noms.includes(x)), ...noms])) {
      const b = bouton(liste, joli(n), () => demanderGeste(n, haut));
      b.dataset.geste = n;
      if (favoris.includes(n)) b.style.borderColor = '#79cebd';
    }
  }
  function ouvrirGestes() { if (mode !== MODE.JEU || chargement) return; mode = MODE.GESTES; plateau.suspendre(); en.effacer(); if (document.exitPointerLock) document.exitPointerLock(); dessinerGestes(); gestes.style.display = 'block'; q('#j-menu').style.display = 'none'; }
  function fermerGestes() { gestes.querySelector(':focus')?.blur();plateau.reprendre(); gestes.style.display = 'none'; mode = MODE.JEU; }
  async function demanderGeste(nom, partiel, brouillon, original) {
    fermerGestes(); prendre(); plateau.separer();
    const id = ++requete;
    gesteEnAttente = false;
    try {
      const brut = brouillon || await clipComplet(perso.article, nom, perso.modele, etat.jeton);
      if (!brut || id !== requete || etat.arrete) return;
      if (partiel) {
        if (!couches.jouer(brut)) throw new Error('No upper body tracks');
        majEtat(); return;
      }
      couches.arreter();
      const old = perso.actions.geste;
      if (old) { finis.delete(old); old.stop(); perso.mixer.uncacheAction(old.getClip(), perso.modele); }
      sourceSequence=original;
      perso.gesteNom = nom; ajouterClip('geste', brut);
      if (machine.etat === ETAT.GESTE) { jouer(ETAT.GESTE, true); majEtat(); }
      else gesteEnAttente = true;
    } catch (err) { if (id === requete) toast('⚠ ' + nom + ' · ' + err.message); }
  }

  // ---------- Pause : le mode correction ----------
  const pause = creerPause({
    THREE, hud, rendu, cam, scene, perso, vue, GLTFExporter: ctx.GLTFExporter, api: ctx.api, toast,
    cleActuelle: () => perso.cleJouee, etatCourant: () => machine.etat, remplacerClip,
    exporterClip: ctx.exporterClip,
    specDe: cle => {
      const spec = cle === 'geste' ? { source: 'tripo', nom: perso.gesteNom } : CLIPS[cle];
      if(cle==='geste'&&sourceSequence)return {...spec,segment:true,id:ctx.sourceClip(perso.article,sourceSequence)?.id};
      return { ...spec, id: ctx.sourceClip(perso.article, spec.nom)?.id };
    },
    apresEnregistrement: async (m, cle, clip, mode) => {
      cacheClips.delete(m);
      await ctx.actualiserClips();
      if (etat.arrete || m !== perso.modele || mode !== 'remplacer' || cle !== 'geste') return;
      // Si G remplace par exemple walk ou jump, la locomotion en profite dès la reprise.
      for (const [k, spec] of Object.entries(CLIPS)) {
        if (spec.nom !== clip.name || !perso.base[k] || perso.corr[k]?.length) continue;
        perso.base[k] = perso.clips[k] = extrait(clip.clone(), k);
        remplacerClip(k);
      }
    },
    demanderReprise: () => reprendre(),
    takes:()=>{reprendre(false);plateau.openRecord();ouvrirGestes();},
  });
  function mettreEnPause() { if (mode !== MODE.JEU || chargement) return; if (siege && machine.etat !== ETAT.ASSIS) return toast(T('jeu.transition', null, 'Finish the seat transition before editing.'));
    requete++; retirerCouches();
    appui.appliquer(perso.cleJouee, siege ? 1 : 0);
    if (!pause.ouvrir()) return toast(T('jeu.rienCorriger')); mode = MODE.PAUSE; plateau.suspendre(); perso.mixer.timeScale = 0; en.effacer(); if (document.exitPointerLock) document.exitPointerLock(); q('#j-menu').style.display = 'none'; }
  function reprendre(lock=true) { if (mode !== MODE.PAUSE) return; pause.fermer();plateau.reprendre(); mode = MODE.JEU; perso.mixer.timeScale = 1; if(lock)prendre(); }

  // ---------- Interactions (E) ----------
  const portee = o => Math.max(1.1, o.rayon * perso.hauteur / 1.8);
  function interactifProche() {
    if (!perso.actions.sit) return null;
    let best = null, bd = Infinity; const p = perso.racine.position;
    for (const o of salle.interactifs || []) {
      const d = Math.hypot(p.x - o.x, p.z - o.z);
      if (o.type === 'siege' && d < portee(o) && d < bd) { bd = d; best = o; }
    }
    return best;
  }

  const lisse = x => x * x * (3 - 2 * x);
  const angle = d => Math.atan2(Math.sin(d), Math.cos(d));
  function preparerSiege(objet) {
    const ancre = creerAssise(THREE, perso, objet);
    if (!ancre) return null;
    const p = perso.racine.position;
    // Rejoindre le bord avant par le côté le plus proche, sans traverser le dossier.
    const dx = p.x - objet.x, dz = p.z - objet.z;
    const ecart = angle(Math.atan2(dx, dz) - objet.yaw);
    const rayon = Math.hypot(dx, dz);
    const trajet = Math.hypot(ecart * (rayon + 0.69) / 2, rayon - 0.69);
    return { objet, ancre, ecart, rayon, depart: yaw, trajet: 0, pose: 0,
      duree: Math.max(0.45, trajet / (1.5 * perso.hauteur / 1.8)) };
  }
  function avancerSiege(st, dt, p) {
    const a = siege, { objet, ancre } = a;
    if (st === ETAT.APPROCHE || st === ETAT.SORTIE) {
      a.trajet = THREE.MathUtils.clamp(a.trajet + (st === ETAT.APPROCHE ? dt : -dt) / a.duree, 0, 1);
      const v = lisse(a.trajet);
      const cap = objet.yaw + a.ecart * (1 - v);
      const r = THREE.MathUtils.lerp(a.rayon, 0.69, v);
      p.x = objet.x + r * Math.sin(cap); p.z = objet.z + r * Math.cos(cap);
      // Suivre la tangente de l'arc, puis pivoter pour présenter le dos au siège.
      const tangente = cap + Math.atan2(-a.ecart * r, 0.69 - a.rayon);
      const direction = st === ETAT.APPROCHE ? tangente : tangente + Math.PI;
      const debut = st === ETAT.APPROCHE ? a.depart : a.capSortie;
      const fin = st === ETAT.APPROCHE ? objet.yaw : a.depart;
      const progression = st === ETAT.APPROCHE ? a.trajet : 1 - a.trajet / a.departSortie;
      const ecartDebut = st === ETAT.APPROCHE ? a.ecart : a.ecart * (1 - lisse(a.departSortie));
      const rayonDebut = THREE.MathUtils.lerp(0.69, a.rayon, Math.abs(a.ecart) < 1e-5 ? 0 : ecartDebut / a.ecart);
      const capInitial = objet.yaw + ecartDebut + Math.atan2(-a.ecart * rayonDebut, 0.69 - a.rayon)
        + (st === ETAT.APPROCHE ? 0 : Math.PI);
      const capMarche = direction + angle(debut - capInitial) * (1 - THREE.MathUtils.smoothstep(progression, 0, 0.35));
      const poidsFin = THREE.MathUtils.smoothstep(progression, 0.56, 1);
      const capFinal = st === ETAT.APPROCHE ? objet.yaw + Math.atan2(-a.ecart * 0.69, 0.69 - a.rayon)
        : objet.yaw + a.ecart + Math.atan2(-a.ecart * a.rayon, 0.69 - a.rayon) + Math.PI;
      yaw = capMarche + (capFinal + angle(fin - capFinal) - capMarche) * poidsFin;
    } else {
      if (st !== ETAT.ASSIS) a.pose = THREE.MathUtils.clamp(a.pose + (st === ETAT.DESCENTE ? dt : -dt) / TABLE[st].duree, 0, 1);
      const u = lisse(a.pose);
      yaw = objet.yaw;
      p.x = THREE.MathUtils.lerp(objet.x + 0.69 * Math.sin(yaw), ancre.x, u);
      p.z = THREE.MathUtils.lerp(objet.z + 0.69 * Math.cos(yaw), ancre.z, u);
      const pas = st === ETAT.DESCENTE && a.entree ? 1 - THREE.MathUtils.smoothstep(a.pose, 0, 0.18) : 0;
      perso.actions.walk.setEffectiveWeight((1 - u) * pas);
      perso.actions.idle.setEffectiveWeight((1 - u) * (1 - pas));
      perso.actions.sit.setEffectiveWeight(u);
    }
    const u = lisse(a.pose);
    p.y = salle.hauteurSol(p.x, p.z) + ancre.y * u + Math.max(0, ancre.y) * 1.8 * u * (1 - u);
  }
  function retirerCouches() {
    plateau?.retirer();
    siege?.ancre.restaurer();
    couches?.retirer();
    styles?.retirer();
    appui?.retirer();
  }

  // ---------- Boucle ----------
  const horloge = new THREE.Clock(); let t = 0; const dir = new THREE.Vector3(), cible = new THREE.Vector3();
  function surTransition(de, vers) {
    if (vers === ETAT.SAUT) { vy = SAUT_PHYS.vitesse; enAir = true; atterri = false; }
    if (de === ETAT.SAUT) { enAir = false; atterri = false; vy = 0; }
    if (vers === ETAT.GESTE) gesteEnAttente = false;
    if (vers === ETAT.SORTIE) { siege.capSortie = yaw; siege.departSortie = Math.max(siege.trajet, 0.001); }
    if (de === ETAT.SORTIE) siege = null;
    if (vers === ETAT.LEVER) siege.entree = false;
    if (vers === ETAT.DESCENTE && de === ETAT.APPROCHE) {
      // Un seul mélange réversible, même si E est pressé au milieu du mouvement.
      const phase = perso.actions.walk.time;
      siege.entree = true;
      perso.mixer.stopAllAction();
      perso.actions.walk.reset().setEffectiveWeight(1).play();
      perso.actions.walk.time = phase;
      perso.actions.idle.reset().setEffectiveWeight(0).play();
      perso.actuelle = perso.actions.sit.reset().setEffectiveWeight(0).play();
      perso.cleJouee = 'sit';
    } else if (TABLE[vers].cle !== 'sit') {
      if (de === ETAT.LEVER) { perso.actions.sit.stop(); perso.actuelle = perso.actions.idle; }
      if (perso.cleJouee !== TABLE[vers].cle || de === ETAT.LEVER) jouer(vers);
    }
    majEtat();
  }
  function endTake(){
    replay?.dispose();replay=null;hud.hidden=false;en.effacer();
    if(mode===MODE.GESTES)dessinerGestes();
    else{plateau.reprendre();q('#j-menu').style.display='flex';}
  }
  async function playTake(id){
    if(replay||starting||plateau.enregistre)return;
    starting=true;plateau.suspendre();en.effacer();
    if(document.pointerLockElement)document.exitPointerLock();
    try{
      const {take}=await ctx.api('takes/'+encodeURIComponent(id));
      replay=await watch({ctx,take,scene,load:chargerPartenaire,release:libererModele,
        hidden:[perso.racine,plateau.partenaire?.racine,plateau.duo?.baton],host:conteneur,done:endTake});
      hud.hidden=true;
    }catch(e){if(mode===MODE.JEU)plateau.reprendre();throw e;}
    finally{starting=false;}
  }
  const showMenu=(text,onClick)=>{
    const b=document.createElement('button');b.textContent=text;
    b.style.cssText='font:inherit;color:#c8fff2;background:#184640;padding:12px 18px;margin:12px 5px;border-radius:8px;border:1px solid #4b9184;cursor:pointer';
    b.onclick=e=>{e.stopPropagation();onClick();};
    q('#j-touches').before(b);
  };
  showMenu('Wannabe',ouvrirHeros);
  showMenu(globalThis.Langue?.code==='fr'?'Gestes':'Motions',ouvrirGestes);
  showMenu(globalThis.Langue?.code==='fr'?'Prises':'Takes',()=>{plateau.openRecord();ouvrirGestes();});
  function boucle() {
    if (etat.arrete) return; requestAnimationFrame(boucle);
    const elapsed=horloge.getDelta(),dt = Math.min(0.05, elapsed);
    if(replay||starting){
      if(replay){replay.tick(elapsed,cam);rendu.render(scene,cam);}
      en.finImage();return;
    }
    if (en.presse('Pause')) { if (mode === MODE.PAUSE) reprendre(); else mettreEnPause(); }
    if (en.presse('Heroes')) { if (mode === MODE.HEROS) { fermerHeros(); prendre(); } else ouvrirHeros(); }
    if (en.presse('Gestures') && mode===MODE.JEU && plateau?.enregistre)plateau.openRecord();
    if (en.presse('Gestures')) { if (mode === MODE.GESTES) { fermerGestes(); prendre(); } else ouvrirGestes(); }
    const enJeu = mode === MODE.JEU && !chargement;
    if (enJeu) t += dt;
    const p = perso.racine.position;
    if (enJeu && perso.modele) {
      retirerCouches();
      const av = (en.tenu('MoveForward') ? 1 : 0) - (en.tenu('MoveBack') ? 1 : 0), dr = (en.tenu('MoveRight') ? 1 : 0) - (en.tenu('MoveLeft') ? 1 : 0);
      const fx = -Math.sin(vue.yaw), fz = -Math.cos(vue.yaw), rx = -fz, rz = fx;
      dir.set(fx * av + rx * dr, 0, fz * av + rz * dr); const veut = dir.lengthSq() > 0;
      const proche = interactifProche(), libres = [ETAT.REPOS, ETAT.MARCHE, ETAT.COURSE];
      const de = machine.etat;
      const interagir = en.presse('Interact'), saut = en.presse('Jump');
      if(veut||interagir||saut) plateau.separer();
      if (interagir && proche && libres.includes(de) && !saut && !gesteEnAttente) {
        try { siege = preparerSiege(proche); }
        catch (err) { toast('⚠ ' + err.message); }
      }
      // Une direction déjà tenue en appuyant sur E ne doit pas annuler l'approche à l'image suivante.
      const nouveauPas = ['MoveForward', 'MoveBack', 'MoveLeft', 'MoveRight'].some(id => en.presse(id));
      const change = machine.pas({ avance: siege && de !== ETAT.SORTIE ? nouveauPas : veut, course: en.tenu('Run'), saut, interagir, geste: gesteEnAttente,
        fini: finis.has(perso.actuelle), atterri, assisPossible: !!siege, place: siege?.trajet === 1,
        pose: siege?.pose, sorti: siege?.trajet === 0 }, t);
      if (change) surTransition(de, machine.etat);
      const st = machine.etat, def = TABLE[st], echelle = perso.hauteur / 1.8;
      const assis = st === ETAT.ASSIS, enSaut = st === ETAT.SAUT_DEBUT || st === ETAT.SAUT || st === ETAT.SAUT_FIN;
      if (siege) avancerSiege(st, dt, p);
      else if (veut && def.vitesse > 0) {   // marcher, courir, ou se déplacer en l'air (vitesse du saut)
        dir.normalize(); const but = Math.atan2(dir.x, dir.z); let d = but - yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); yaw += d * Math.min(1, dt * (enSaut ? 8 : 12));
        p.x += dir.x * def.vitesse * echelle * dt; p.z += dir.z * def.vitesse * echelle * dt;
      }
      const L = salle.limites; p.x = Math.max(L.x0, Math.min(L.x1, p.x)); p.z = Math.max(L.z0, Math.min(L.z1, p.z));
      if (!siege) { const rp = 0.3 * echelle; for (const c of salle.colliders) { const dx = p.x - c.x, dz = p.z - c.z, dd = Math.hypot(dx, dz), m = c.r + rp; if (dd < m && dd > 1e-4) { p.x = c.x + dx / dd * m; p.z = c.z + dz / dd * m; } } }
      const sol = salle.hauteurSol(p.x, p.z);
      if (st === ETAT.SAUT && enAir) {   // trajectoire du saut : montée, sommet, descente ; on atterrit quand les pieds touchent le sol (ou une marche plus haute)
        vy -= SAUT_PHYS.gravite * dt; p.y += vy * dt;
        if (vy < 0 && p.y <= sol) { p.y = sol; enAir = false; atterri = true; }
      } else if (!siege) p.y += (sol - p.y) * Math.min(1, dt * 14);
      const inv = q('#j-invite'); if (assis) { inv.style.display = 'block'; inv.textContent = touche('Interact') + ' — ' + T('jeu.lever', null, 'Stand up'); } else if (proche && libres.includes(st)) { inv.style.display = 'block'; inv.textContent = touche('Interact') + ' — ' + T('jeu.asseoir', null, 'Sit down'); } else inv.style.display = 'none';
    }
    perso.racine.rotation.y = yaw;
    if (enJeu && perso.mixer) { // final layers before capture
      perso.mixer.update(dt);
      const u = siege ? lisse(siege.pose) : 0, nom = couches.nom;
      appui.appliquer(perso.cleJouee, u);
      styles.appliquer(perso.cleJouee, style, perso.actuelle, dt);
      couches.appliquer(dt, perso.racine, u);
      if (siege) siege.ancre.appliquer(u, salle.hauteurSol(p.x, p.z));
      plateau.appliquer(dt,siege && u>0 ? salle.hauteurSol(p.x,p.z)+siege.objet.assise.hauteur : undefined);
      if (nom !== couches.nom) majEtat();
    }
    salle.miseAJour(dt, t); pause.miseAJour(); en.finImage();
    if (mode!==MODE.PAUSE && !vue.libre && plateau?.cadrer(cam)) { /* caméra du plateau */ }
    else if (vue.libre) { cam.position.copy(vue.libre.pos); cam.lookAt(vue.libre.cible); }
    else {
      const dist = vue.dist * (0.6 + perso.hauteur / 1.8 * 0.4), cp = Math.cos(vue.pitch);
      cible.set(p.x, p.y + perso.hauteur * 0.62, p.z);
      cam.position.set(cible.x + Math.sin(vue.yaw) * cp * dist, cible.y + Math.sin(vue.pitch) * dist, cible.z + Math.cos(vue.yaw) * cp * dist);
      cam.position.x = Math.max(-21.3, Math.min(21.3, cam.position.x)); cam.position.z = Math.max(-16.4, Math.min(16.4, cam.position.z)); cam.position.y = Math.max(0.35, Math.min(10.3, cam.position.y));
      cam.lookAt(cible);
    }
    rendu.render(scene, cam);
  }
  boucle();

  const api = {
    perso, machine, vue, scene, cam, rendu, salle, entrees: en, pause, canvas: rendu.domElement, get mode() { return mode; },
    changerModele: (article, chemin) => chargerPerso(article, chemin),
    regarder: (pos, cib) => { vue.libre = pos ? { pos: new THREE.Vector3(...pos), cible: new THREE.Vector3(...cib) } : null; },
    placer: (x, z, ang) => { perso.racine.position.set(x, salle.hauteurSol(x, z), z); if (ang != null) yaw = ang; },
    ouvrirHeros, ouvrirGestes, mettreEnPause, reprendre, replay:playTake,
    get plateau(){return plateau;},
    get style() { return style; }, get gesteHaut() { return couches?.nom; },
    arreter() {
      if (document.exitPointerLock && document.pointerLockElement) document.exitPointerLock();
      replay?.dispose();plateau?.detruire();
      etat.arrete = true; etat.jeton++; ro.disconnect(); en.detruire(); pause.detruire(); ecouteurs.forEach(([c, ty, f, o]) => c.removeEventListener(ty, f, o));
      libererModele(scene); scene.environment?.dispose(); rendu.dispose(); conteneur.innerHTML = '';
    },
  };
  await chargerPerso(ctx.modele.article, ctx.modele.chemin);
  if (ctx.acteur) {
    toast(ctx.acteur.nom + ' · ' + ctx.modele.article);
    conteneur.dataset.wannabe = ctx.acteur.nom;
  }
  return api;
}
