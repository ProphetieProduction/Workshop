// Mode pause de Perfect Motion (le « mode dieu ») : le monde se fige, un panneau s'ouvre à droite, le personnage reste bien visible.
// On clique sur une partie de son corps (genou, pied, dos…) pour la saisir, on glisse pour la plier ou la tourner (aperçu en direct),
// on garde la correction, on enregistre. Même enregistrement que l'éditeur historique (api/enregistrer : « sous » un nouveau nom, ou « remplacer » avec archivage).
// Rien n'est écrit dans le jeu : tout passe par l'objet J que lui donne jeu.mjs.
import { appliquer, poids } from './correction.mjs';
import { TABLE } from './etats.mjs';
import { CHAINES, resoudre, poleActuel } from './ik.mjs';
// Langue de l'interface (noyau/langue, clés perfectmotion.*) ; sans Langue (tests node) : le texte de repli.
const T = (k, v, repli) => { const L = globalThis.Langue, c = 'perfectmotion.' + k; return L && L.dicts && L.dicts.en && typeof L.dicts.en[c] === 'string' ? L.t(c, v) : (repli !== undefined ? repli : c); };


const GROUPES = [['Jambes', /thigh|calf|foot|ball/], ['Bras', /clavicle|upperarm|lowerarm|hand/], ['Colonne', /pelvis|spine/], ['Tête', /neck|head/]];
const NOMS = { thigh: 'Cuisse', calf: 'Genou / tibia', foot: 'Pied', ball: 'Orteils', clavicle: 'Clavicule', upperarm: 'Bras', lowerarm: 'Avant-bras', hand: 'Main', pelvis: 'Bassin', spine: 'Colonne', neck: 'Cou', head: 'Tête', thumb: 'Pouce', index: 'Index', middle: 'Majeur', ring: 'Annulaire', pinky: 'Auriculaire' };
export const lisible = n => { const m = /^([a-z]+?)(_0?(\d+))?(_([lr]))?$/i.exec(n); if (!m) return n; const fem = /^(Cuisse|Clavicule|Main|Colonne)/.test(NOMS[m[1]] || '');
  const b = T('os.' + m[1].toLowerCase(), null, NOMS[m[1]] || m[1]) + (m[3] && !m[5] ? ' ' + m[3] : '');
  if (!m[5]) return b;
  const k = m[5] === 'l' ? 'gauche' : fem ? 'droite' : 'droit', repli = b + ' ' + k;
  return T('os.' + k, { os: b, min: b.charAt(0).toLowerCase() + b.slice(1) }, repli); };

// Les os « de torsion » (thigh_twist_02_l…) aident la peau à se plier : quand on clique dessus, on saisit l'os principal (thigh_l).
// Les doigts mènent à la main, les orteils au pied : on saisit le bout du membre, qu'on peut placer.
const principal = n => { n = n.replace(/_twist_0?[0-9]+/, ''); const d = /^(?:thumb|index|middle|ring|pinky)_.*_([lr])$/.exec(n); if (d) return 'hand_' + d[1]; const o = /^ball_([lr])$/.exec(n); return o ? 'foot_' + o[1] : n; };
export function creerPause(J) {
  const { THREE, hud, rendu, cam } = J;
  const css = '<style>.pz{position:absolute;right:0;top:0;bottom:0;width:350px;background:#15171bf2;border-left:1px solid #343a44;overflow:auto;padding:14px 16px;pointer-events:auto;font:13px/1.45 system-ui,sans-serif;color:#ece9e2;display:none}'
    + '.pz h3{margin:14px 0 4px;font-size:13px;color:#e8a64a}.pz .dim{color:#a39f96;font-size:12px}.pz button{background:#262a31;border:1px solid #343a44;border-radius:8px;padding:6px 11px;color:#ece9e2;font:inherit;cursor:pointer}'
    + '.pz button:hover{filter:brightness(1.2)}.pz .ok{background:#2f7d55;border-color:#5cc58a}.pz .acc{background:#7a5320;border-color:#e8a64a}.pz .l{display:flex;gap:6px;align-items:center;margin:3px 0}.pz .l label{width:86px;color:#a39f96}'
    + '.pz .l input[type=range]{flex:1}.pz .v{width:44px;text-align:right}.pz select,.pz input[type=text]{background:#0e1013;border:1px solid #343a44;border-radius:8px;padding:5px 7px;color:#ece9e2;font:inherit}'
    + '.pz .c{display:flex;gap:6px;align-items:center;padding:4px 7px;border:1px solid #343a44;border-radius:8px;margin:3px 0;font-size:12px}.pz .c span{flex:1}</style>';
  const panneau = document.createElement('div'); panneau.className = 'pz';
  panneau.innerHTML = css
    + '<div style="font-size:17px">⏸ Pause · <b id="pz-clip"></b></div><div class="dim" id="pz-corps"></div>'
    + '<div class="dim" style="margin:8px 0">' + T('pz.aide') + '</div>'
    + '<div>' + T('pz.partie') + ' <b id="pz-os">' + T('pz.aucune') + '</b></div>'
    + '<div class="l"><label>' + T('pz.avArr') + '</label><input type="range" id="pz-rx" min="-90" max="90" step="1" value="0"><span class="v" id="pz-rxv">0°</span></div>'
    + '<div class="l"><label>' + T('pz.cote') + '</label><input type="range" id="pz-rz" min="-90" max="90" step="1" value="0"><span class="v" id="pz-rzv">0°</span></div>'
    + '<div class="l"><label>' + T('pz.torsion') + '</label><input type="range" id="pz-ry" min="-90" max="90" step="1" value="0"><span class="v" id="pz-ryv">0°</span></div>'
    + '<div class="l"><label>' + T('pz.moment') + '</label><select id="pz-portee" style="flex:1"><option value="ici">' + T('pz.ici') + '</option><option value="tout">' + T('pz.tout') + '</option><option value="verrou">' + T('pz.verrou') + '</option><option value="verroutout">' + T('pz.verrouTout') + '</option></select></div>'
    + '<div class="l"><label>' + T('pz.instant') + '</label><button id="pz-moins" title="' + T('pz.precedente') + '">◀</button><input type="range" id="pz-t" min="0" max="1" step="0.001" value="0"><button id="pz-plus" title="' + T('pz.suivante') + '">▶</button></div><div class="dim" id="pz-tv" style="text-align:right"></div>'
    + '<div class="l" style="margin-top:8px"><button id="pz-garder" class="acc">' + T('pz.garder') + '</button><button id="pz-raz">' + T('pz.raz') + '</button></div><div id="pz-liste"></div>'
    + '<button id="pz-takes" class="acc">'+(globalThis.Langue?.code==='fr'?'Prises complètes · couches et contacts':'Full takes · layers and contacts')+'</button>'
    + '<h3>' + T('pz.enregistrer') + '</h3><div class="l"><input type="text" id="pz-nom" style="flex:1" placeholder="' + T('pz.nom') + '"><button id="pz-sous" class="ok">' + T('pz.sous') + '</button></div>'
    + '<div class="l"><button id="pz-remplacer" style="flex:1">' + T('pz.remplacer') + '</button></div><div class="dim" id="pz-etat"></div>'
    + '<div style="margin-top:14px"><button id="pz-reprendre" class="ok" style="width:100%;padding:9px">' + T('pz.reprendre') + '</button></div>';
  hud.appendChild(panneau);
  const $ = id => panneau.querySelector('#pz-' + id);

  const marqueur = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffb03a, depthTest: false, transparent: true, opacity: 0.9 }));
  marqueur.renderOrder = 20; marqueur.visible = false; J.scene.add(marqueur);

  let actif = false, cle = null, os = null, glisse = null, attente = null, confirmer = 0;
  const edit = { rx: 0, ry: 0, rz: 0 };
  let ikPendant = [], ik = null;   // ikPendant : les corrections du placement en cours (une par os du membre) ; ik : le placement en train de se faire
  const liste = () => J.perso.corr[cle] || (J.perso.corr[cle] = []);
  const action = () => J.perso.actions[cle];
  const tempsClip = () => { const a = action(); return a ? a.time : 0; };

  const afficherEdit = () => { for (const k of ['rx', 'ry', 'rz']) { $(k).value = edit[k]; $(k + 'v').textContent = Math.round(edit[k]) + '°'; } };
  const courante = () => ({ os, rx: edit.rx, ry: edit.ry, rz: edit.rz, portee: ({ verrou: 'ici', verroutout: 'tout' })[$('portee').value] || $('portee').value, ici: tempsClip(), t0: 0, t1: 0 });
  const aDeLaCorrection = () => edit.rx || edit.ry || edit.rz;

  function reconstruire() {   // clip d'origine + corrections gardées (+ celle en cours) -> le jeu rejoue ce clip, au même instant
    if (!cle || !J.perso.base[cle]) return;
    const t = tempsClip(), clip = J.perso.base[cle].clone(); clip.name = cle;
    appliquer(THREE, clip, liste().concat(ikPendant, os && aDeLaCorrection() ? [courante()] : []));
    J.perso.clips[cle] = clip; J.remplacerClip(cle, t);
    const a = action(); if (a) { a.time = t; J.perso.mixer.update(0); }
    majTemps();
  }
  const planifier = () => { if (attente) return; attente = requestAnimationFrame(() => { attente = null; reconstruire(); }); };
  function majTemps() { const a = action(); if (!a) return; const d = a.getClip().duration; $('t').max = d; $('t').value = a.time; $('tv').textContent = a.time.toFixed(2) + ' / ' + d.toFixed(2) + ' s'; }
  function majListe() {
    const vus = new Set();
    $('liste').innerHTML = liste().map((c, i) => { if (c.grp) { if (vus.has(c.grp)) return ''; vus.add(c.grp); return '<div class="c"><span>' + c.etiquette + ' · ' + T('pz.a', { t: c.ici.toFixed(2) }) + '</span><button data-i="' + i + '">✕</button></div>'; } return '<div class="c"><span>' + lisible(c.os) + ' · ' + [c.rx && T('pz.avarr', { n: c.rx }), c.rz && T('pz.coteN', { n: c.rz }), c.ry && T('pz.torsionN', { n: c.ry })].filter(Boolean).join(', ') + ' · ' + (c.portee === 'tout' ? T('pz.toutCourt') : T('pz.a', { t: c.ici.toFixed(2) })) + '</span><button data-i="' + i + '">✕</button></div>'; }).join('');
  }
  function choisirOs(nom) { if (nom !== os) { edit.rx = edit.ry = edit.rz = 0; ikPendant = []; afficherEdit(); } os = nom; $('os').textContent = nom ? lisible(nom) : T('pz.aucune'); reconstruire(); }

  // ---- saisir une partie du corps : le rayon touche la peau, on prend l'os qui la tire le plus fort au point touché ----
  const rayon = new THREE.Raycaster(), p = new THREE.Vector3(), ndc = new THREE.Vector2();
  // Quel os est le plus près du point touché ? (distance au segment « début de l'os → début de son successeur »). Plus fiable que les poids de la peau,
  // qui sur ces modèles rattachent parfois le pied à un os de jambe. Les os d'aide (torsion, ik, correctifs) sont ignorés.
  const ignore = n => /twist|^ik_|corrective|^root$|interaction|center_of_mass/.test(n);
  const A = new THREE.Vector3(), Tt = new THREE.Vector3(), AP = new THREE.Vector3(), AB = new THREE.Vector3();
  function osLePlusProche(point) {
    J.perso.modele.updateMatrixWorld(true); let best = null, bd = Infinity;
    for (const b of J.perso.peau.skeleton.bones) {
      if (ignore(b.name)) continue; b.getWorldPosition(A);
      const enfant = b.children.find(k => k.isBone && !ignore(k.name));
      if (enfant) enfant.getWorldPosition(Tt); else if (b.parent && b.parent.isBone) { Tt.copy(A).sub(b.parent.getWorldPosition(AB)).setLength(0.05 * J.perso.hauteur).add(A); } else Tt.copy(A);   // un bout de membre : petit segment dans le prolongement
      AB.subVectors(Tt, A); const l2 = AB.lengthSq(), tt = l2 > 1e-12 ? Math.max(0, Math.min(1, AP.subVectors(point, A).dot(AB) / l2)) : 0;
      const bout = /^(foot|ball|hand|thumb|index|middle|ring|pinky)_/.test(b.name), d = AP.copy(A).addScaledVector(AB, tt).distanceTo(point) * (bout ? 0.5 : 1);   // pied et main d'abord : on les saisit pour les placer
      if (d < bd) { bd = d; best = b.name; }
    }
    return best;
  }
  function osSousLeCurseur(e) {
    const r = rendu.domElement.getBoundingClientRect(); ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    rayon.setFromCamera(ndc, cam); const peaux = []; J.perso.modele.traverse(x => { if (x.isSkinnedMesh) { x.computeBoundingSphere(); peaux.push(x); } });
    const hit = rayon.intersectObjects(peaux, false)[0]; if (!hit || !hit.face) return null;
    return principal(osLePlusProche(hit.point));
  }
  const Vec = THREE.Vector3, Quat = THREE.Quaternion;
  function rayonSous(e) { const r = rendu.domElement.getBoundingClientRect(); ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); rayon.setFromCamera(ndc, cam); return rayon.ray; }
  function debuterIk(nom, e) {   // saisir un pied ou une main : on fige la pose actuelle (clip + corrections gardées) et on prépare le plan de glissement
    const noms = CHAINES[nom].concat(nom), bones = noms.map(n => J.perso.modele.getObjectByName(n)); if (bones.some(b => !b) || !bones[0].parent) return false;
    ikPendant = []; edit.rx = edit.ry = edit.rz = 0; afficherEdit(); reconstruire(); J.perso.modele.updateMatrixWorld(true);
    const pos = bones.map(b => b.getWorldPosition(new Vec())), avant = new Vec(0, 0, 1).applyQuaternion(J.perso.racine.getWorldQuaternion(new Quat()));
    const plan = new THREE.Plane().setFromNormalAndCoplanarPoint(cam.getWorldDirection(new Vec()), pos[2]), touche = rayonSous(e).intersectPlane(plan, new Vec());
    const mode = $('portee').value; let echant = null;   // verrou : on lit la pose image par image sur la plage, une fois pour toutes (la glisse ne fait que changer la cible)
    if (mode === 'verrou' || mode === 'verroutout') {
      const a = action(), dur = a.getClip().duration, t0 = a.time, pistes = noms.map(n => a.getClip().tracks.find(p => p.name === n + '.quaternion')), ok = pistes.every(p => p && p.times.length === pistes[0].times.length);
      if (ok) {
        const fen = mode === 'verrou' ? { portee: 'plage', t0: t0 - 0.5, t1: t0 + 0.5 } : { portee: 'tout' }; echant = [];
        pistes[0].times.forEach((t, i) => { const w = poids(fen, t, dur); if (!w) return; a.time = t; J.perso.mixer.update(0); J.perso.modele.updateMatrixWorld(true);
          echant.push({ i, w, pos: bones.map(b => b.getWorldPosition(new Vec())), ql: bones.map(b => b.quaternion.clone()), qw: bones.map(b => b.getWorldQuaternion(new Quat())), qp: bones[0].parent.getWorldQuaternion(new Quat()) }); });
        a.time = t0; J.perso.mixer.update(0); J.perso.modele.updateMatrixWorld(true);
      } else toast(T('pz.verrouImpossible'));
    }
    ik = { echant, nom, bones, pos, qw: bones.map(b => b.getWorldQuaternion(new Quat())), ql: bones.map(b => b.quaternion.clone()), qp: bones[0].parent.getWorldQuaternion(new Quat()), plan,
      decalage: touche ? pos[2].clone().sub(touche) : new Vec(), pole: poleActuel(THREE, pos[0], pos[1], pos[2], nom.startsWith('foot') ? avant : avant.clone().negate()),   // genou vers l'avant, coude vers l'arrière
      grp: 'ik' + Date.now(), ici: tempsClip(), etiquette: T('pz.placer', { x: lisible(nom).toLowerCase() }) };
    return true;
  }
  function calculerIk(e) {
    const touche = rayonSous(e).intersectPlane(ik.plan, new Vec()); if (!touche) return;
    const cible = touche.add(ik.decalage);
    if (ik.echant) {   // verrou : à chaque image de la plage, le bout du membre va vers la même cible du monde (fondu aux bords de la plage), le reste suit
      const sorties = ik.bones.map(b => ({ os: b.name, cles: [], portee: 'ici', ici: ik.ici, grp: ik.grp, etiquette: T('pz.verrouille', { x: ik.etiquette }) })), tmp = new Quat();
      for (const s of ik.echant) {
        const r = resoudre(THREE, { a: s.pos[0], b: s.pos[1], c: s.pos[2], cible: s.pos[2].clone().lerp(cible, s.w), pole: poleActuel(THREE, s.pos[0], s.pos[1], s.pos[2], ik.pole) });
        const w1 = r.q1.clone().multiply(s.qw[0]), w2 = r.q2.clone().multiply(s.qw[1]), nouv = [s.qp.clone().invert().multiply(w1), w1.clone().invert().multiply(w2), w2.clone().invert().multiply(s.qw[2])];
        nouv.forEach((n, j) => sorties[j].cles.push([s.i, tmp.copy(s.ql[j]).invert().multiply(n).toArray()]));
      }
      ikPendant = sorties; planifier(); return;
    }
    const portee = $('portee').value === 'tout' ? 'tout' : 'ici', r = resoudre(THREE, { a: ik.pos[0], b: ik.pos[1], c: ik.pos[2], cible, pole: ik.pole });
    const w1 = r.q1.clone().multiply(ik.qw[0]), w2 = r.q2.clone().multiply(ik.qw[1]), w3 = ik.qw[2].clone();   // nouvelles orientations dans le monde ; le bout (pied, main) garde la sienne
    const nouvelles = [ik.qp.clone().invert().multiply(w1), w1.clone().invert().multiply(w2), w2.clone().invert().multiply(w3)], eul = new THREE.Euler(), deg = THREE.MathUtils.radToDeg;
    ikPendant = ik.bones.map((b, i) => { eul.setFromQuaternion(ik.ql[i].clone().invert().multiply(nouvelles[i]), 'XYZ'); return { os: b.name, rx: deg(eul.x), ry: deg(eul.y), rz: deg(eul.z), portee, ici: ik.ici, t0: 0, t1: 0, grp: ik.grp, etiquette: ik.etiquette }; });
    planifier();
  }
  const sur = (cible, type, f, o) => { cible.addEventListener(type, f, o); return () => cible.removeEventListener(type, f, o); };
  const retirer = [
    sur(rendu.domElement, 'pointerdown', e => {
      if (!actif || e.button !== 0) return; rendu.domElement.setPointerCapture(e.pointerId);
      const nom = osSousLeCurseur(e); ik = null;
      if (nom) { choisirOs(nom); glisse = { type: CHAINES[nom] && !e.shiftKey && debuterIk(nom, e) ? 'ik' : 'os', x: e.clientX, y: e.clientY }; } else glisse = { type: 'orbite', x: e.clientX, y: e.clientY };
    }),
    sur(rendu.domElement, 'pointermove', e => {
      if (!actif || !glisse) return; const dx = e.clientX - glisse.x, dy = e.clientY - glisse.y; glisse.x = e.clientX; glisse.y = e.clientY;
      if (glisse.type === 'orbite') { J.vue.yaw -= dx * 0.006; J.vue.pitch = Math.max(-0.2, Math.min(1.3, J.vue.pitch + dy * 0.005)); return; }
      if (glisse.type === 'ik' && ik) { calculerIk(e); return; }
      const lim = v => Math.max(-90, Math.min(90, v));
      if (e.shiftKey) edit.ry = lim(edit.ry + dx * 0.5); else { edit.rz = lim(edit.rz + dx * 0.5); edit.rx = lim(edit.rx + dy * 0.5); }
      afficherEdit(); planifier();
    }),
    sur(rendu.domElement, 'pointerup', () => { glisse = null; ik = null; }),
    sur(rendu.domElement, 'wheel', e => { if (!actif) return; e.preventDefault(); J.vue.dist = Math.max(1.2, Math.min(14, J.vue.dist * (1 + Math.sign(e.deltaY) * 0.1))); }, { passive: false }),
  ];

  for (const k of ['rx', 'ry', 'rz']) $(k).oninput = () => { edit[k] = +$(k).value; $(k + 'v').textContent = Math.round(edit[k]) + '°'; if (!os) { toast(T('pz.cliquerPartie')); return; } planifier(); };
  const toast = t => J.toast(t);
  $('portee').onchange = () => reconstruire();
  $('t').oninput = () => { const a = action(); if (!a) return; a.time = +$('t').value; J.perso.mixer.update(0); majTemps(); };
  const pas = d => { const a = action(); if (!a) return; const dur = a.getClip().duration; a.time = Math.max(0, Math.min(dur, a.time + d)); J.perso.mixer.update(0); majTemps(); };
  $('moins').onclick = () => pas(-1 / 30); $('plus').onclick = () => pas(1 / 30);
  $('raz').onclick = () => { edit.rx = edit.ry = edit.rz = 0; ikPendant = []; afficherEdit(); reconstruire(); };
  $('garder').onclick = () => {
    if (ikPendant.length) { liste().push(...ikPendant); const e = ikPendant[0].etiquette; ikPendant = []; majListe(); reconstruire(); return toast(T('pz.gardee', { x: e })); }
    if (!os || !aDeLaCorrection()) return toast(T('pz.saisir')); liste().push(courante()); edit.rx = edit.ry = edit.rz = 0; afficherEdit(); majListe(); reconstruire(); toast(T('pz.gardee', { x: lisible(os) })); };
  $('liste').onclick = e => { const b = e.target.closest('button[data-i]'); if (!b) return; const c = liste()[+b.dataset.i]; if (c && c.grp) { const reste = liste().filter(x => x.grp !== c.grp); liste().length = 0; liste().push(...reste); } else liste().splice(+b.dataset.i, 1); majListe(); reconstruire(); };
  $('takes').onclick = () => J.takes();
  $('reprendre').onclick = () => J.demanderReprise();

  async function enregistrer(mode) {
    if (!cle || $('sous').disabled) return;
    if (ikPendant.length) { liste().push(...ikPendant); ikPendant = []; majListe(); }
    if (os && aDeLaCorrection()) { liste().push(courante()); edit.rx = edit.ry = edit.rz = 0; afficherEdit(); majListe(); }
    if (!liste().length) return toast(T('pz.aucuneCorr'));
    const spec = J.specDe(cle), nom = mode === 'sous' ? $('nom').value.trim() : spec.nom; if (!nom) return toast(T('pz.donneNom'));
    const clip = J.perso.base[cle].clone(); appliquer(THREE, clip, liste()); clip.name = nom;
    if (!spec.id || (mode === 'remplacer' && spec.segment)) return;
    const m = J.perso.modele, cleInitiale = cle, modele = J.perso.chemin;
    $('etat').textContent = T('pz.ecriture');
    $('sous').disabled = $('remplacer').disabled = true;
    try {
      const base64 = await J.exporterClip(m, clip);
      const r = await J.api('enregistrer', { source: spec.id, nom, mode, modele, base64, duree: clip.duration, images: Math.round(clip.duration * 30) });
      const message = mode === 'remplacer' ? T('pz.remplacee') : T('pz.enregistree', { x: r.chemin });
      if (actif && J.perso.modele === m && cle === cleInitiale) $('etat').textContent = message;
      else toast(message);
      await J.apresEnregistrement(m, cleInitiale, clip, mode);
    } catch (e) { toast('⚠ ' + e.message); $('etat').textContent = '⚠ ' + e.message; }
    finally { $('sous').disabled = $('remplacer').disabled = false; }
  }
  $('sous').onclick = () => enregistrer('sous');
  $('remplacer').onclick = () => {
    if (Date.now() - confirmer > 5000) { confirmer = Date.now(); $('remplacer').textContent = T('pz.confirmer'); setTimeout(() => { if (Date.now() - confirmer >= 4900) $('remplacer').textContent = T('pz.remplacer'); }, 5000); return; }
    confirmer = 0; $('remplacer').textContent = T('pz.remplacer'); enregistrer('remplacer');
  };

  return {
    get actif() { return actif; },
    ouvrir() {
      if (actif || !J.perso.modele) return false; cle = J.cleActuelle(); if (!cle || !J.perso.actions[cle]) return false;
      actif = true; os = null; ik = null; ikPendant = []; edit.rx = edit.ry = edit.rz = 0; confirmer = 0; afficherEdit(); $('os').textContent = T('pz.aucune'); $('etat').textContent = '';
      const spec = J.specDe(cle); $('clip').textContent = T('jeu.etat.' + J.etatCourant(), null, (TABLE[J.etatCourant()] || {}).nom) + ' (' + (spec.dynamique ? T('jeu.choisiMenu', null, spec.nom) : spec.nom) + ')'; $('corps').textContent = T('pz.anim', { x: J.perso.article, s: spec.source === 'tripo' ? T('pz.propre') : T('pz.commune', { x: spec.lib }) });
      // Un extrait du saut peut être enregistré à part, jamais à la place du cycle complet.
      $('remplacer').style.display = spec.segment ? 'none' : '';
      $('remplacer').textContent = T('pz.remplacer');
      $('nom').value = (spec.segment ? cle : spec.nom) + T('pz.retouche', null, '_retouche'); majListe(); majTemps(); panneau.style.display = 'block'; marqueur.visible = false; return true;
    },
    fermer() { actif = false; glisse = null; panneau.style.display = 'none'; marqueur.visible = false; },
    miseAJour() {
      if (!actif || !os) { marqueur.visible = false; return; }
      const b = J.perso.modele.getObjectByName(os); if (!b) { marqueur.visible = false; return; }
      b.getWorldPosition(marqueur.position); marqueur.scale.setScalar(J.perso.hauteur * 0.022); marqueur.visible = true;
    },
    detruire() { retirer.forEach(f => f()); panneau.remove(); J.scene.remove(marqueur); },
  };
}
