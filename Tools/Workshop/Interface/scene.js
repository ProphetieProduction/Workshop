// Scène du Workshop (1920 × 1080) : le montage du spécialiste des personnages (montage/layout.json) monté en code, sans retoucher un pixel.
// Données : postes.js, section « scene » (une ligne par élément). Dessin : SVG dans la caméra de bureau.js (glisser, pincer, zoomer).
// États des bots : travail (la tête hoche ±5° autour du cou) ou sommeil (calque dort + Z) ; absent = poste vide.
// Le champ etat vient de noyau/statut-bots.js : une passe ouverte dans taches.db = au travail (voir noyau/etats.js, STATUT_BOT).
// Ni le rythme, ni un CLI vivant, ni une ambiance ne changent la face (le rythme règle seulement la vitesse du hochement ;
// le CLI a son nuage ☁️ à part).
// Paramètre d'adresse : ?apercu-mode=<mode> (aperçu : ne change pas la vitesse).
'use strict';
// Tab conserve la navigation native du bureau. Échap ferme d'abord le
// contrôle du Workshop qui détient le focus, avant les raccourcis globaux.
// L'accueil et le menu du moteur gardent leurs propres commandes.
window.addEventListener('keydown', e => {
  if (e.defaultPrevented || e.isComposing || e.altKey || e.ctrlKey || e.metaKey) return;
  if (!['Tab','Escape'].includes(e.key) || document.body.classList.contains('en-outil')) return;
  const experience = window.GrokExperience;
  if (experience?.welcome?.dialog?.open || experience?.menuOpen?.()) return;
  if (e.key === 'Tab' || document.querySelector('dialog[open]')) {
    // Le navigateur gère les déplacements ordinaires et l'événement cancel.
    // Aux deux extrémités du panneau, éviter un détour par la barre du navigateur.
    const panneau = e.target.closest?.('dialog[open],#mur,#classeur,#bulle');
    if (panneau) parcourirPanneau(e, panneau);
    e.stopImmediatePropagation();
  } else if (document.querySelector('.langue-liste')) {
    e.preventDefault(); e.stopImmediatePropagation();
    document.querySelector('.langue-ouvrir')?.focus();
    document.querySelector('.langue-ouvrir')?.click();
  } else if (typeof fenetreDuDessus === 'function' && fenetreDuDessus()) {
    e.preventDefault(); e.stopImmediatePropagation();
    fermerFenetreDuDessus();
  } else if ($('wishlist')?.classList.contains('ouvert')) {
    e.preventDefault(); e.stopImmediatePropagation();
    ouvrirWishlist(false);
  }
}, true);
const SCN = (() => {
  const q = new URLSearchParams(location.search);
  const modes = ['pause', 'veille', 'normale', 'marathon', 'ironman'];
  const apercu = modes.includes((q.get('apercu-mode') || '').toLowerCase()) ? q.get('apercu-mode').toLowerCase() : null;
  return { modes, apercu, etats: {}, son: false };
})();
// La scène traite déjà chaque geste au pointerup (bureau.js). Un clic tactile
// de compatibilité pourrait atteindre le panneau qui vient de s'ouvrir.
monde.addEventListener('touchend', e => {
  if (e.cancelable) e.preventDefault();
}, { passive: false });

// Le réglage de l'interface et la préférence système peuvent changer en cours de session.
const preferenceMouvement = matchMedia('(prefers-reduced-motion: reduce)');
function mouvementReduit() { return preferenceMouvement.matches || !!window.GrokExperience?.reduced(); }
function appliquerMouvement() {
  const reduit = mouvementReduit();
  document.documentElement.classList.toggle('scene-statique', reduit);
  if (reduit) { arreterInertie(); cancelAnimationFrame(anim); }
}
preferenceMouvement.addEventListener('change', appliquerMouvement);
for (const type of ['pointerup', 'pointercancel']) monde.addEventListener(type, () => {
  if (mouvementReduit()) arreterInertie();
});
// Même décision pour le double-tap et le retour à la vue d'ensemble.
// La caméra de bureau.js fournit l'interpolation et le bornage des coordonnées.
const deplacementAnime = allerVers;
allerVers = function (wx, wy, s, ms) {
  if (!mouvementReduit()) return deplacementAnime(wx, wy, s, ms);
  cancelAnimationFrame(anim); arreterInertie();
  centrerSur(wx, wy, s);
};

// Le déplacement de la scène reste possible derrière les panneaux.
// Au clavier, garder un accès au bouton de fermeture et revenir à l'objet d'origine.
const originesPanneaux = new WeakMap();
function afficherPanneau(panneau, oui, fermer) {
  if (panneau.hidden !== oui) return;
  if (oui) {
    const origine = document.activeElement;
    originesPanneaux.set(panneau, origine === document.body ? $('titre') : origine);
    panneau.hidden = false;
    fermer.focus();
  } else {
    const rendreFocus = panneau.contains(document.activeElement);
    panneau.hidden = true;
    const origine = originesPanneaux.get(panneau);
    if (rendreFocus) (origine?.getClientRects().length ? origine : $('titre')).focus({ preventScroll: true });
    originesPanneaux.delete(panneau);
  }
}
function parcourirPanneau(e, panneau = e.currentTarget) {
  if (e.key !== 'Tab' || e.altKey || e.ctrlKey || e.metaKey || e.defaultPrevented) return;
  const controles = [...panneau.querySelectorAll('a[href],button,input,textarea,select,[tabindex]')]
    .filter(el => el.tabIndex >= 0 && !el.matches(':disabled') && el.getClientRects().length);
  const premier = controles[0], dernier = controles[controles.length - 1];
  if (e.target === (e.shiftKey ? premier : dernier)) {
    e.preventDefault();
    (e.shiftKey ? dernier : premier).focus();
  }
}
for (const id of ['mur', 'classeur', 'bulle']) $(id).addEventListener('keydown', parcourirPanneau);

// Noms des modes et des réserves : traduits par code (accueil.mode.<code>, accueil.token.<code>), lus à chaque affichage (langue changeable).
const NOMS_MODES = { pause: 'Pause', veille: 'Veille', normale: 'Normale', marathon: 'Marathon', ironman: 'Ironman' };
const nomMode = m => (NOMS_MODES[m] ? lib('accueil.mode.' + m, NOMS_MODES[m]) : m);
const TOKENS_IRONMAN = { 'semaine-grok': 'Semaine Grok', 'points-tripo': 'Points Tripo', promo: 'Promo' }; // étiquettes des réserves de jetons (genie.js JETONS)
const nomToken = (k, poss) => lib('accueil.token.' + k, (poss && poss[k]) || TOKENS_IRONMAN[k] || k);
// Nom du mode venu du serveur (taches.db) : traduit par son code s'il est connu, sinon tel quel.
const nomRythme = r => (r && r.mode && NOMS_MODES[r.mode] ? nomMode(r.mode) : (r && r.nom) || '?');
const COULEURS_MODES = { pause: '#7a7a7a', veille: '#3d7fb8', normale: '#3fa34d', marathon: '#e0a020', ironman: '#d0402f' };

// Noms remplacés à l'écran (postes.js scene.ecran) : toutes les sorties passent par esc().
if (SC && SC.ecran) {
  const regles = Object.entries(SC.ecran).map(([a, b]) => [new RegExp('\\b' + a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'g'), b]);
  const esc0 = esc;
  esc = s => esc0(regles.reduce((t, [r, b]) => t.replace(r, b), String(s === undefined || s === null ? '' : s))); // eslint-disable-line no-global-assign
}

const imgScene = (id, suffixe) => '/assets/scene_' + id + (suffixe ? '_' + suffixe : '') + '.webp';
function calqueScene(cls, e, suffixe, extra) { // chargé seulement quand le personnage prend cet état
  return imageScene(cls, imgScene(e.apparence || e.id, suffixe), e, extra).replace(' href=', ' data-src=');
}
function imageScene(cls, href, e, extra) {
  return '<image class="' + cls + '" href="' + esc(href) + '" x="' + e.x + '" y="' + e.y + '" width="' + e.l + '" height="' + e.h + '"' + (extra || '') + '/>';
}
function dessinerScene() {
  const svg = $('mondeSvg');
  let ombres = '', corps = '', dessus = '', zHtml = '';
  SC.elements.forEach((e, i) => {
    if (e.ombre !== false) ombres += imageScene('sc-ombre', e.ombreImage || imgScene(e.id, 'ombre'), e, ' aria-hidden="true"');
    const occupe = e.bot && e.occupe !== false;
    const bcle = occupe ? (e.bot.cle || e.id) : '';
    const cible = e.outil ? ' data-outil="' + esc(e.outil) + '"' : e.action ? ' data-action="' + esc(e.action) + '"' : occupe ? ' data-bot="' + esc(bcle) + '"' : '';
    const nom = occupe ? e.bot.nom : e.etiquette ? lib('accueil.objet.' + (e.outil || e.action || e.id), e.etiquette) : '';
    corps += '<g class="sc-el' + (cible ? ' cliquable' : '') + '" data-el="' + esc(e.id) + '"' + cible + (cible ? ' tabindex="0" role="button" aria-label="' + esc(nom) + '"' : '') + '>' +
      (nom ? '<title>' + esc(nom) + '</title>' : '') + (e.dessin === 'jukebox' ? dessinJukebox(e) : e.dessin === 'babillard' ? dessinBabillard(e) : imageScene('sc-base', e.image || imgScene(e.id), e));
    if (occupe) {
      const piv = e.pivot || [e.l / 2, e.h / 3];
      corps += '<g class="sc-bot dort" data-sbot="' + esc(bcle) + '">' +
        calqueScene('sc-dort', e, 'dort') + calqueScene('sc-corps', e, 'corps') +
        calqueScene('sc-tete', e, 'tete', ' style="transform-origin:' + (e.x + piv[0]).toFixed(1) + 'px ' + (e.y + piv[1]).toFixed(1) + 'px;--i:' + i + '"') + '</g>';
      const z0 = e.zZz || [e.l / 2, e.h / 4], k = (e.echelle || 0.3) * 3.2; // Z plus grands : lisibles à l'échelle de la pièce (l'ancien × 1,5 faisait des Z de 8–16 px, trop discrets)
      // Z dans un calque HTML au-dessus du SVG : transform + opacity animés par le compositeur (aucune repeinture de la scène).
      zHtml += '<div class="sc-zzz" data-zzz="' + esc(bcle) + '" style="left:' + (e.x + z0[0]).toFixed(1) + 'px;top:' + (e.y + z0[1]).toFixed(1) + 'px;transform:scale(' + k.toFixed(4) + ')" aria-hidden="true">';
      for (let j = 0; j < 3; j++) {
        const p0 = (j / 3 + i * 0.13) % 1;
        zHtml += '<span style="animation-delay:' + (-p0 * (SC.zZz || 2.4)).toFixed(3) + 's">z</span>';
      }
      zHtml += '</div>';
      const bu = e.bulle || [e.l / 2, 0];
      // Marqueur CLI : nuage ☁️ (Claude Code ou Grok CLI, l'infobulle nomme l'outil) à droite de la pointe de la bulle (sous le bas de la bulle : une question reste lisible).
      zHtml += '<div class="sc-cli" data-cli="' + esc(e.id) + '" data-bot="' + esc(e.id) + '" style="left:' + (e.x + bu[0] + 46).toFixed(1) + 'px;top:' + (e.y + bu[1] - 2).toFixed(1) + 'px" hidden>☁️</div>';
      // Sceau de validation ✔ (taches.db, table validations) : à GAUCHE de la pointe de la bulle, en miroir du marqueur CLI (à droite) ;
      // la bulle (question ou compte rendu) reste au centre : les trois ne se cachent jamais.
      zHtml += '<button class="sc-val" data-action="validation" data-vbot="' + esc(e.id) + '" style="left:' + (e.x + bu[0] - 46).toFixed(1) + 'px;top:' + (e.y + bu[1] - 2).toFixed(1) + 'px" hidden><b>✔</b><span></span></button>';
      dessus += '<g class="sc-bulle" data-bulle="' + esc(e.id) + '" transform="translate(' + (e.x + bu[0]).toFixed(1) + ' ' + (e.y + bu[1]).toFixed(1) + ')" aria-live="polite"></g>';
      const cp = e.compte || [piv[0], piv[1] + 36];
      dessus += '<g class="sc-compte" data-compte="' + esc(e.id) + '" transform="translate(' + (e.x + cp[0]).toFixed(1) + ' ' + (e.y + cp[1]).toFixed(1) + ')" aria-live="polite"></g>';
    }
    if (e.voyants) {
      corps += '<g class="sc-voyants" aria-hidden="true">' + Object.entries(e.voyants).map(([m, v]) =>
        '<circle class="sc-voyant" data-mode="' + esc(m) + '" cx="' + (e.x + v[0]).toFixed(1) + '" cy="' + (e.y + v[1]).toFixed(1) + '" r="' + (e.rayonVoyant || 5) + '" style="--c:' + (COULEURS_MODES[m] || '#fff') + '"/>').join('') + '</g>';
    }
    corps += '</g>';
  });
  svg.setAttribute('viewBox', '0 0 ' + MW + ' ' + MH);
  svg.setAttribute('width', MW); svg.setAttribute('height', MH);
  svg.innerHTML = '<image class="sc-fond" href="' + esc(SC.fond) + '" x="0" y="0" width="' + MW + '" height="' + MH + '"/>' +
    '<g id="sc-ombres">' + ombres + '</g><g id="sc-elements">' + corps + '</g><g id="sc-dessus">' + dessus + '</g>';
  let calque = document.getElementById('scCalqueZ');
  if (!calque) { calque = document.createElement('div'); calque.id = 'scCalqueZ'; svg.after(calque); }
  calque.style.width = MW + 'px'; calque.style.height = MH + 'px'; calque.innerHTML = zHtml;
  monde.classList.add('scene');
  generationScene++;
  sceneAffichee = false;
  window.workshopSceneEstPrete = false;
  document.getElementById('camera').classList.remove('pret');
  for (const src of sourcesScene()) decoderImageScene(src).catch(() => {});
  if (SC.bord) monde.style.background = SC.bord;
  majComptesRendus();
  menusScene(); boutonSon();
}


var imagesScene = new Map();
let sceneAffichee = false, sceneDejaAffichee = false, preparationScene = false;
let generationScene = 0, etatSceneRecu = false;
window.workshopSceneEstPrete = false;

function decoderImageScene(src) {
  if (imagesScene.has(src)) return imagesScene.get(src).promesse;
  const o = { im: new Image(), pret: false, promesse: null };
  const essai = () => new Promise((ok, ko) => {
    const im = o.im;
    im.onload = () => {
      im.onload = im.onerror = null;
      if (typeof im.decode === 'function') im.decode().then(ok, ko); else ok();
    };
    im.onerror = () => {
      im.onload = im.onerror = null;
      ko(new Error('Image indisponible : ' + src));
    };
    im.src = src;
  });
  o.promesse = essai().catch(essai).then(() => { o.pret = true; }, err => {
    imagesScene.delete(src);
    throw err;
  });
  imagesScene.set(src, o);
  return o.promesse;
}
function sourcesScene() {
  return [...new Set([...$('mondeSvg').querySelectorAll('image[href]')].map(im => im.getAttribute('href')))];
}
function stylesWorkshopPrets() {
  const l = document.getElementById('styleWorkshop');
  if (!l || (l.sheet && l.media !== 'print')) return Promise.resolve();
  return new Promise(ok => l.addEventListener('load', ok, {once:true}));
}
function changerEtatScene(g, z, st) {
  g.__etatVoulu = st;
  const couches = [...g.querySelectorAll('image')].filter(im => {
    const dort = im.classList.contains('sc-dort');
    return (dort && st === 'dort') || (!dort && (st === 'travail' || st === 'attente'));
  });
  const appliquerEtat = () => {
    g.__attenteEtat = null;
    for (const im of couches) if (im.hasAttribute('data-src')) {
      im.setAttribute('href', im.getAttribute('data-src')); im.removeAttribute('data-src');
    }
    if (!g.classList.contains(st)) { g.classList.remove('travail','dort','attente','absent'); g.classList.add(st); }
    if (z) z.classList.toggle('actif', st === 'dort');
  };
  const sources = couches.map(im => im.getAttribute('href') || im.getAttribute('data-src'));
  if (!sceneAffichee || sources.every(src => imagesScene.get(src)?.pret)) {
    appliquerEtat();
    return;
  }
  if (g.__attenteEtat === st) return;
  g.__attenteEtat = st;
  Promise.all(sources.map(decoderImageScene)).then(() => {
    if (g.isConnected && g.__etatVoulu === st && g.__attenteEtat === st) appliquerEtat();
  }).catch(err => {
    if (g.__attenteEtat === st) g.__attenteEtat = null;
    console.error(err); // conserver le dessin précédent
  });
}
function marquerScenePrete() {
  sceneAffichee = true;
  sceneDejaAffichee = true;
  const camera = document.getElementById('camera');
  const accueil = document.querySelector('[data-grok-welcome="workshop"]');
  // Derrière l'accueil, la salle est déjà opaque ; seul l'accueil disparaît en fondu.
  camera.classList.toggle('sans-fondu', !!accueil && !accueil.hidden);
  camera.classList.add('pret');
}
function signalerScenePrete() {
  window.workshopSceneEstPrete = true;
  window.dispatchEvent(new Event('workshop:scene-prete'));
}
function imagesEcranScene() {
  return new Promise(ok => {
    const t = setTimeout(ok, 1000);
    requestAnimationFrame(() => requestAnimationFrame(() => { clearTimeout(t); ok(); }));
  });
}
let cameraAjustee = false;
async function preparerScene() {
  if (preparationScene || !etatSceneRecu || window.workshopSceneEstPrete) return;
  preparationScene = true;
  try {
    for (;;) {
      const generation = generationScene;
      await Promise.all([stylesWorkshopPrets(), ...sourcesScene().map(decoderImageScene)]);
      if (generation !== generationScene || sourcesScene().some(src => !imagesScene.get(src)?.pret)) continue;
      if (!cameraAjustee) {
        cameraAjustee = true;
        demarrerCamera();
      }
      marquerScenePrete();
      await imagesEcranScene();
      if (generation !== generationScene || !sceneAffichee || sourcesScene().some(src => !imagesScene.get(src)?.pret)) continue;
      signalerScenePrete();
      break;
    }
  } catch (err) {
    console.error(err);
    window.dispatchEvent(new Event('workshop:scene-erreur'));
  } finally {
    preparationScene = false;
  }
}
window.reessayerSceneWorkshop = () => preparerScene();

// ---------- Babillard du mur (passe BABILLARD-MUR) : liège dessiné en SVG dans la boîte x, y, l, h (dessin 150 × 172) ----------
// Le mur de droite fuit vers le bas à droite (≈ 25°) : le panneau (150 × 100) est cisaillé (skewY) pour coller au mur.
// Pastille .bb-compte : remplie par accueil.js (majMur), cachée quand il n'y a rien.
function dessinBabillard(e) {
  const k = 'bb-' + e.id;
  return '<g class="sc-babillard" transform="translate(' + e.x + ' ' + e.y + ') scale(' + (e.l / 150).toFixed(4) + ' ' + (e.h / 172).toFixed(4) + ')">' +
    '<defs><linearGradient id="' + k + '-cadre" x1="0" x2="1"><stop offset="0" stop-color="#8a5530"/><stop offset="1" stop-color="#4e2c14"/></linearGradient>' +
    '<pattern id="' + k + '-liege" width="7" height="7" patternUnits="userSpaceOnUse"><rect width="7" height="7" fill="#c7925c"/><circle cx="2" cy="2" r=".9" fill="#9a6435"/><circle cx="5.5" cy="5" r=".7" fill="#e0b27c"/></pattern></defs>' +
    '<g transform="matrix(1 0.466 0 1 0 0)">' +
    '<rect x="3" y="6" width="144" height="96" rx="4" fill="#000" opacity=".28"/>' +
    '<rect x="0" y="0" width="144" height="96" rx="4" fill="url(#' + k + '-cadre)" stroke="#24130a" stroke-width="2"/>' +
    '<rect x="7" y="7" width="130" height="82" rx="2" fill="url(#' + k + '-liege)"/>' +
    '<g class="bb-papier">' +
    '<rect x="14" y="13" width="34" height="30" fill="#fffaf0" transform="rotate(-4 31 28)"/><path d="M19 22h22M19 28h18M19 34h20" stroke="#9c7b52" stroke-width="1.6" transform="rotate(-4 31 28)"/>' +
    '<rect x="56" y="11" width="30" height="26" fill="#ffd34d" transform="rotate(3 71 24)"/><path d="M61 19h20M61 25h16" stroke="#8a6a1a" stroke-width="1.6" transform="rotate(3 71 24)"/>' +
    '<rect x="95" y="14" width="34" height="34" fill="#cfe8ff" transform="rotate(-2 112 31)"/><path d="M100 23h24M100 29h20M100 35h22" stroke="#5a7aa0" stroke-width="1.6" transform="rotate(-2 112 31)"/>' +
    '<rect x="20" y="51" width="40" height="30" fill="#ffd6e4" transform="rotate(2 40 66)"/><path d="M25 60h28M25 66h22M25 72h26" stroke="#a0506e" stroke-width="1.6" transform="rotate(2 40 66)"/>' +
    '<rect x="72" y="49" width="52" height="33" fill="#fffaf0" transform="rotate(-3 98 65)"/><path d="M77 58h40M77 64h34M77 70h38" stroke="#9c7b52" stroke-width="1.6" transform="rotate(-3 98 65)"/>' +
    [[31, 14, '#d6336c'], [71, 12, '#2a8a4a'], [112, 15, '#d6336c'], [40, 52, '#4a6fd0'], [98, 50, '#d68a00']].map(p => '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="3.2" fill="' + p[2] + '" stroke="#24130a" stroke-width=".8"/>').join('') +
    '</g>' +
    '<rect x="44" y="-14" width="56" height="13" rx="3" fill="#fffaf0" stroke="#24130a" stroke-width="1.5"/>' +
    '<text x="72" y="-4.5" text-anchor="middle"' + (tl('accueil.scene.babillard').length > 9 ? ' textLength="60" lengthAdjust="spacingAndGlyphs"' : '') + ' style="font:900 9px var(--police,sans-serif);fill:#4a2f45">' + esc(tl('accueil.scene.babillard')) + '</text>' +
    '</g>' +
    '<g class="bb-compte" transform="translate(140 76)" style="display:none"><circle r="15"/><text x="0" y="0">0</text></g>' +
    '</g>';
}

// ---------- Jukebox du bureau (passe JUKEBOX-BUREAU) : dessiné en SVG dans la boîte x, y, l, h de postes.js (dessin 100 × 156) ----------
// Bois chaud et tubes lumineux, éclairé comme le décor. musique.js pose la classe « joue » : tubes qui pulsent et notes qui montent.
function dessinJukebox(e) {
  const k = 'jk-' + e.id;
  return '<g class="sc-jukebox" transform="translate(' + e.x + ' ' + e.y + ') scale(' + (e.l / 100).toFixed(4) + ' ' + (e.h / 156).toFixed(4) + ')">' +
    '<defs><linearGradient id="' + k + '-bois" x1="0" x2="1"><stop offset="0" stop-color="#8a5530"/><stop offset=".55" stop-color="#6b3d1e"/><stop offset="1" stop-color="#3e2310"/></linearGradient>' +
    '<linearGradient id="' + k + '-tube" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd27a"/><stop offset=".5" stop-color="#ff8a5c"/><stop offset="1" stop-color="#e2557f"/></linearGradient>' +
    '<linearGradient id="' + k + '-vitre" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4a3346"/><stop offset="1" stop-color="#1a1218"/></linearGradient>' +
    '<radialGradient id="' + k + '-halo"><stop offset="0" stop-color="#ffb46a" stop-opacity=".55"/><stop offset="1" stop-color="#ffb46a" stop-opacity="0"/></radialGradient></defs>' +
    '<ellipse class="jk-halo" cx="50" cy="70" rx="78" ry="86" fill="url(#' + k + '-halo)"/>' +
    '<ellipse cx="52" cy="153" rx="54" ry="6" fill="#000" opacity=".45"/>' +
    '<path d="M8 152V60Q8 6 50 6Q92 6 92 60V152Z" fill="url(#' + k + '-bois)" stroke="#24130a" stroke-width="2"/>' +
    '<path class="jk-tube" d="M15 150V62Q15 15 50 15Q85 15 85 62V150" fill="none" stroke="url(#' + k + '-tube)" stroke-width="5" stroke-linecap="round"/>' +
    '<path d="M23 64Q23 25 50 25Q77 25 77 64Z" fill="url(#' + k + '-vitre)" stroke="#c9a46a" stroke-width="1.5"/>' +
    '<g class="jk-disque"><circle cx="50" cy="52" r="12" fill="#111"/><circle cx="50" cy="52" r="8.5" fill="none" stroke="#333" stroke-width=".8"/><circle cx="50" cy="52" r="4" fill="#d0402f"/><circle cx="50" cy="52" r="1" fill="#f3e6c8"/></g>' +
    '<path d="M30 40Q36 31 46 29" fill="none" stroke="#fff" stroke-opacity=".25" stroke-width="2" stroke-linecap="round"/>' +
    '<rect x="25" y="68" width="50" height="23" rx="3" fill="#f2e3c0" stroke="#c9a46a" stroke-width="1.2"/>' +
    '<path d="M29 73h18M53 73h18M29 79h18M53 79h18M29 85h18M53 85h18" stroke="#9c7b52" stroke-width="1.4"/>' +
    [32, 41, 50, 59, 68].map((x, i) => '<circle cx="' + x + '" cy="97" r="2.6" fill="' + ['#e2557f', '#ffd27a', '#7fd1c7', '#ffd27a', '#e2557f'][i] + '" stroke="#24130a" stroke-width=".6"/>').join('') +
    '<rect x="24" y="103" width="52" height="38" rx="6" fill="#2a170c" stroke="#c9a46a" stroke-width="1.5"/>' +
    '<path d="M32 106v32M38 106v32M44 106v32M50 106v32M56 106v32M62 106v32M68 106v32" stroke="#c9a46a" stroke-opacity=".75" stroke-width="1.6"/>' +
    '<rect class="jk-lum" x="10" y="72" width="4" height="74" rx="2" fill="url(#' + k + '-tube)"/><rect class="jk-lum" x="86" y="72" width="4" height="74" rx="2" fill="url(#' + k + '-tube)" style="animation-delay:-.8s"/>' +
    '<rect x="5" y="144" width="90" height="10" rx="2" fill="#3a2212" stroke="#24130a" stroke-width="1.5"/><path d="M8 148h84" stroke="#c9a46a" stroke-width="1.2"/>' +
    '<path d="M60 152V60Q60 20 72 12Q92 24 92 60V152Z" fill="#000" opacity=".16"/>' +
    '<g class="jk-notes" aria-hidden="true"><text x="22" y="10">♪</text><text x="52" y="2">♫</text><text x="78" y="12">♪</text></g>' +
    '</g>';
}

// ---------- Bulle au-dessus d'un bot (question ouverte ou compte rendu, venus de taches.db) ----------
// question (facultatif) : { id } de la question ouverte -> la bulle devient un bouton qui ouvre le Babillard sur elle (accueil.js).
function poserBulleScene(cle, texte, question) {
  const g = document.querySelector('.sc-bulle[data-bulle="' + cle + '"]'); if (!g) return;
  const lien = !!(texte && question);
  g.classList.toggle('cliquable', lien);
  if (lien) { g.dataset.action = 'question'; g.dataset.question = question.id || ''; g.setAttribute('tabindex', '0'); g.setAttribute('role', 'button'); g.setAttribute('aria-label', tl('accueil.scene.ouvrirQuestion')); }
  else { delete g.dataset.action; delete g.dataset.question; ['tabindex', 'role', 'aria-label'].forEach(a => g.removeAttribute(a)); }
  if (!texte) { g.innerHTML = ''; return; }
  const t = String(texte), l = Math.min(520, Math.max(80, t.length * 11 + 36));
  g.innerHTML = (lien ? '<rect class="zone" x="' + (-l / 2 - 24) + '" y="-82" width="' + (l + 48) + '" height="92"/>' : '') + // zone de toucher généreuse (iPad)
    '<rect x="' + (-l / 2) + '" y="-58" width="' + l + '" height="44" rx="16"/><path d="M-9 -15 l9 14 l9 -14z"/><text x="0" y="-29">' + esc(t) + '</text>';
}

// ---------- Compte rendu sous la tête (geste de Proprietaire, distinct des bulles ❓ au-dessus) ----------
function heureCompte(iso) {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return iso || '';
  return d.toLocaleString(LOC(), { timeZone: 'America/Toronto', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}
function trouverCompte(cle) {
  const L = (typeof bureauEtat !== 'undefined' && bureauEtat && bureauEtat.comptesRendus) || [];
  return L.find(b => b && b.bot === cle) || null;
}
function poserCompteScene(cle, cr) {
  const g = document.querySelector('.sc-compte[data-compte="' + cle + '"]'); if (!g) return;
  if (!cr || !cr.texte) {
    g.innerHTML = ''; g.classList.remove('cliquable', 'ouvert');
    delete g.dataset.action; ['tabindex', 'role', 'aria-label'].forEach(a => g.removeAttribute(a));
    return;
  }
  g.classList.add('cliquable');
  g.dataset.action = 'compte-rendu';
  g.setAttribute('tabindex', '0'); g.setAttribute('role', 'button');
  const detail = ((cr.raison || '') + (cr.quand ? (cr.raison ? ' · ' : '') + heureCompte(cr.quand) : '')).trim();
  g.setAttribute('aria-label', cr.texte + (detail ? ' — ' + detail : ''));
  const ouvert = g.classList.contains('ouvert');
  const t1 = String(cr.texte), t2 = ouvert ? detail : '';
  const l = Math.min(300, Math.max(78, Math.max(t1.length, t2.length) * 9 + 24));
  const h = t2 ? 46 : 28;
  g.innerHTML = '<rect class="zone" x="' + (-l / 2 - 18) + '" y="-12" width="' + (l + 36) + '" height="' + (h + 28) + '"/>' +
    '<path d="M-7 0 l7 -10 l7 10z"/><rect x="' + (-l / 2) + '" y="0" width="' + l + '" height="' + h + '" rx="12"/>' +
    '<text x="0" y="' + (t2 ? 17 : 19) + '">' + esc(t1) + '</text>' +
    (t2 ? '<text class="detail" x="0" y="36">' + esc(t2) + '</text>' : '');
}
function majComptesRendus() {
  if (!SC) return;
  for (const e of SC.elements.filter(x => x.bot)) poserCompteScene(e.id, trouverCompte(e.id));
}
function ouvrirCompteScene(el) {
  const g = el && el.closest ? el.closest('.sc-compte') : el;
  if (!g) return;
  g.classList.toggle('ouvert');
  poserCompteScene(g.dataset.compte, trouverCompte(g.dataset.compte));
}

// ---------- Marqueur CLI : le bot qui utilise Claude Code / Grok CLI en ce moment (observateur, relevé 10 s ; /api/bureau « cli ») ----------
const nCli = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
function cliDe(e) { // { outil, depuis, passe } ou null ; clé du serveur = nom du bot (ou un alias), insensible à la casse
  const noms = [e.bot.cle || e.id, e.id, e.bot.nom].concat(e.bot.alias || []).map(nCli);
  const l = Object.entries((typeof bureauEtat !== 'undefined' && bureauEtat && bureauEtat.cli) || {});
  const x = l.find(([k]) => noms.includes(nCli(k)));
  return x ? x[1] : null;
}
const heureCli = iso => { try { return new Date(iso).toLocaleTimeString(LOC(), { timeZone: 'America/Toronto', hour: '2-digit', minute: '2-digit' }); } catch (x) { return ''; } };
const texteCli = c => tl('accueil.cli.utilise', { outil: c.outil }) + (c.depuis ? ' ' + tl('accueil.cli.depuis', { heure: heureCli(c.depuis) }) : '') + (c.passe ? ' ' + tl('accueil.cli.passeParen', { passe: c.passe }) : '');
function majMarqueursCli(bots) {
  for (const e of bots) {
    const m = document.querySelector('.sc-cli[data-cli="' + e.id + '"]'); if (!m) continue;
    const c = cliDe(e);
    m.hidden = !c;
    if (!c) continue;
    m.title = e.bot.nom + ' · ' + texteCli(c); m.setAttribute('aria-label', m.title);
  }
}
// ---------- Sceau de validation : un bot attend que Proprietaire confirme un livrable (/api/bureau « validations », flux SSE) ----------
function texteValidations(e, l) { return tl('accueil.val.attend', { nom: e.bot.nom }) + ' : ' + l.map(d => d.souhait + ' ' + d.texte + (d.existe === false ? ' (' + tl('accueil.val.cibleAbsente') + ')' : '')).join(' · '); }
function majValidations(bots) {
  for (const e of bots) {
    const m = document.querySelector('.sc-val[data-vbot="' + e.id + '"]'); if (!m) continue;
    const s = statutDe(e.id), l = s.validations || [], n = s.nValidations || l.length;
    m.hidden = !n; if (!n) continue;
    m.querySelector('span').textContent = n > 1 ? ' ' + n : '';
    m.classList.toggle('plusieurs', n > 1);
    m.title = texteValidations(e, l); m.setAttribute('aria-label', m.title);
  }
}

// ---------- États : activité réelle, sinon rythme ----------
function rythmeScene() { // { mode, exc: { qui: mode } } ; aperçu : le mode demandé, sans exception
  if (SCN.apercu) return { mode: SCN.apercu, nom: nomMode(SCN.apercu), apercu: true, exc: {} };
  const r = (typeof bureauEtat !== 'undefined' && bureauEtat && bureauEtat.rythme) || null;
  if (!r || !SCN.modes.includes(r.mode)) return { mode: 'normale', nom: r ? r.nom : '?', inconnu: true, exc: {} };
  const exc = {}; for (const x of r.exceptionsDetail || []) exc[String(x.qui).toLowerCase()] = x.mode;
  return { mode: r.mode, nom: nomRythme(r), exc };
}
var questionBulles = new Set();
function majScene() {
  if (!SC) return;
  const R = rythmeScene(), bots = SC.elements.filter(e => e.bot && e.occupe !== false);
  const res = {};
  for (const e of bots) { // une seule source : s.etat (serveur, taches.db) ; seul le mode test de l'adresse le force
    const k = e.bot.cle || e.id, s = statutDe(k);
    if (s.test) res[k] = { etat: s.etat === 'travaille' ? 'travail' : s.etat === 'attente' ? 'attente' : 'dort', raison: 'test' };
    else if (s.etat === 'travaille') res[k] = { etat: 'travail', raison: (s.enCours || []).length ? 'reel' : 'hors-tache' };
    else if (s.etat === 'attente') {
      const raison = (s.nQuestions || (s.questions || []).length) ? 'question' : 'bloquee';
      res[k] = { etat: raison === 'bloquee' ? 'dort' : 'attente', raison };
    }
    else res[k] = { etat: 'dort', raison: 'calme' };
  }
  SCN.etats = res; SCN.rythme = R;
  const svg = $('mondeSvg');
  svg.style.setProperty('--hoche', ((SC.hochement || {})[R.mode] || 1.5) + 's');
  svg.style.setProperty('--zzz', (SC.zZz || 2.4) + 's'); $('scCalqueZ').style.setProperty('--zzz', (SC.zZz || 2.4) + 's');
  for (const e of bots) {
    const k = e.bot.cle || e.id;
    const g = document.querySelector('.sc-bot[data-sbot="' + k + '"]'); if (!g) continue;
    const st = res[k].etat;
    const z = document.querySelector('.sc-zzz[data-zzz="' + k + '"]');
    changerEtatScene(g, z, st);
    const t = g.parentNode.querySelector('title'), r = res[k].raison;
    if (t) t.textContent = e.bot.nom + ' · ' + tl(st === 'absent' ? 'accueil.etat.absent' : st === 'travail' ? (r === 'hors-tache' ? 'accueil.etat.travailHorsTache' : 'accueil.etat.travail') : r === 'bloquee' ? 'accueil.etat.bloquee' : r === 'question' ? 'accueil.etat.attendReponse' : 'accueil.etat.dort');
  }
  etatSceneRecu = true;
  if (!sceneAffichee) {
    const styles = document.getElementById('styleWorkshop');
    if (sceneDejaAffichee && styles && styles.sheet && styles.media !== 'print' && sourcesScene().every(src => imagesScene.get(src)?.pret)) {
      marquerScenePrete();
      signalerScenePrete();
    } else preparerScene();
  }
  majMarqueursCli(bots);
  majValidations(bots);
  for (const e of bots) { const k = e.bot.cle || e.id, q = res[k].raison === 'question' || (res[k].raison !== 'test' && (statutDe(k).nQuestions || 0) > 0); // une vraie question ouverte garde sa bulle, meme si le bot travaille (Proprietaire 21 nov. 13 h 42)
    if (q) { const s = statutDe(k), n = s.nQuestions || s.questions.length;
      poserBulleScene(k, '❓ ' + (n > 1 ? tl('accueil.scene.nQuestions', { n }) : tl('accueil.scene.questionAttente')), s.questions[0] || { id: '' }); questionBulles.add(k); } // [0] = la plus ancienne
    else if (questionBulles.has(k)) { questionBulles.delete(k); poserBulleScene(k, ''); } }
  document.querySelectorAll('.sc-voyant').forEach(c => c.classList.toggle('allume', c.dataset.mode === R.mode));
  document.querySelectorAll('.sc-el[data-action="rythme"] title').forEach(el => { el.textContent = tl('accueil.rythme.libelle', { nom: R.nom }) + (R.apercu ? ' (' + tl('accueil.rythme.apercu') + ')' : ''); });
  if (!$('bulle').hidden && $('bulle').dataset.cadran) ouvrirCadran(true);
  majComptesRendus();
  ronfler();
}
function noteScene(cle) { // ligne ajoutée à la fiche d'un bot
  const x = SCN.etats[cle]; if (!x) return '';
  const e = SC.elements.find(y => (y.bot && y.bot.cle === cle) || y.id === cle), c = e && e.bot && e.occupe !== false ? cliDe(e) : null;
  if (c) return '<p class="mention">⌨️ ' + esc(texteCli(c)) + '.</p>';
  if (x.raison === 'question') return '<p class="mention">❓ ' + esc(tl('accueil.scene.noteQuestion')) + '</p>';
  if (x.raison === 'bloquee') return '<p class="mention">⚠️ ' + esc(tl('accueil.scene.noteBloquee')) + '</p>';
  return '';
}

// ---------- Cadran : 5 crans ; lecture taches.db (via /api/bureau) ; écriture en appelant Genie (noyau/genie.js), sur geste confirmé ----------
function ouvrirCadran(rafraichir, choix) {
  const R = rythmeScene(), cour = R.mode;
  const r = (typeof bureauEtat !== 'undefined' && bureauEtat && bureauEtat.rythme) || {};
  let h = '<h3>🎚️ ' + esc(tl('accueil.cadran.titre')) + '</h3>';
  const ouverte = r.entree !== false; // cadenas d'entrée des tâches : carré qui se retourne
  h += '<button class="sc-cadenas' + (ouverte ? '' : ' ferme') + '" data-cadenas aria-pressed="' + !ouverte + '" title="' + esc(tl(ouverte ? 'accueil.cadenas.fermerQ' : 'accueil.cadenas.ouvrirQ')) + '"><span class="sc-cadenas-carte"><b>🔓 ' + esc(tl('accueil.cadenas.ouvert')) + '</b><b>🔒 ' + esc(tl('accueil.cadenas.ferme')) + '</b></span></button>';
  h += R.apercu ? '<p class="mention">' + esc(tl('accueil.cadran.apercu', { mode: R.mode })) + '</p>'
    : '<p>' + esc(tl('accueil.cadran.modeActuel')) + ' <b>' + esc(r.nom ? nomRythme(r) : '?') + '</b>' + (r.note ? ' · ' + esc(r.note) : '') + '</p>' + (r.exceptions && r.exceptions.length ? '<p class="mention">' + esc(tl('accueil.rythme.exceptions', { liste: r.exceptions.join(', ') })) + '</p>' : '');
  // Ironman : quelles réserves de tokens brûler (enregistrées avec la vitesse). Cases cochées = choix actuel.
  const tokPoss = (r.tokensPossibles && Object.keys(r.tokensPossibles).length) ? r.tokensPossibles : TOKENS_IRONMAN, tokAct = r.tokens || [];
  const casesTokens = () => '<fieldset class="sc-tokens"><legend>' + esc(tl('accueil.cadran.tokens')) + '</legend>' + Object.keys(tokPoss).map(k =>
    '<label><input type="checkbox" data-token="' + esc(k) + '"' + (tokAct.includes(k) ? ' checked' : '') + '> ' + esc(nomToken(k, tokPoss)) + '</label>').join(' ') + '</fieldset>';
  const tokensChoisis = () => Array.from($('bulle').querySelectorAll('[data-token]')).filter(x => x.checked).map(x => x.dataset.token);
  if (!R.apercu && cour === 'ironman' && !(choix && choix !== cour))
    h += '<p>' + esc(tl('accueil.cadran.tokens')) + ' : <b>' + esc(tokAct.length ? tokAct.map(k => nomToken(k, tokPoss)).join(', ') : tl('accueil.cadran.pasChoisis')) + '</b></p>' + casesTokens() +
      '<div class="actions"><button class="bouton" data-tokens>' + esc(tl('accueil.cadran.enregistrerTokens')) + '</button></div>';
  if (choix && choix !== cour) {
    h += '<div class="sc-confirme"><p><b>' + esc(tl('accueil.cadran.passerQ', { mode: nomMode(choix) })) + '</b></p>' + (choix === 'ironman' ? casesTokens() : '') + '<div class="actions">' +
      '<button class="bouton" data-oui="' + esc(choix) + '">' + esc(tl('accueil.cadran.oui', { mode: nomMode(choix) })) + '</button><button class="bouton bouton-doux" data-non>' + esc(tl('accueil.annuler')) + '</button></div></div>';
  } else {
    h += '<div class="sc-crans" role="radiogroup" aria-label="' + esc(tl('accueil.cadran.aria')) + '">' + SCN.modes.map(m =>
      '<button class="sc-cran' + (m === cour ? ' actif' : '') + '" role="radio" aria-checked="' + (m === cour) + '" data-cran="' + m + '" style="--c:' + COULEURS_MODES[m] + '"><i></i>' + esc(nomMode(m)) + '</button>').join('') + '</div>' +
      '<p class="mention">' + esc(tl('accueil.cadran.note')) + '</p>';
  }
  h += '<div class="actions"><button class="bouton bouton-doux" data-fermer>' + esc(tl('accueil.fermer')) + '</button></div>';
  if (rafraichir && $('bulle').querySelector('.sc-confirme, .sc-tokens')) return; // ne pas effacer une confirmation ou des cases en cours
  ouvrirBulle(h); $('bulle').dataset.cadran = '1';
  const b = $('bulle');
  b.querySelectorAll('[data-cran]').forEach(x => x.onclick = () => { if (x.dataset.cran !== cour) ouvrirCadran(false, x.dataset.cran); });
  b.querySelectorAll('[data-non]').forEach(x => x.onclick = () => ouvrirCadran(false));
  b.querySelectorAll('[data-fermer]').forEach(x => x.onclick = () => fermerBulle());
  b.querySelectorAll('[data-cadenas]').forEach(x => x.onclick = async () => {
    if (R.apercu) { toast(tl('accueil.cadran.toastApercu')); return; }
    x.disabled = true; x.classList.toggle('ferme');
    try {
      const rep = await api('/api/entree', { ouverte: !ouverte });
      if (bureauEtat && rep.rythme) bureauEtat.rythme = rep.rythme;
      toast(tl(ouverte ? 'accueil.cadenas.toastFerme' : 'accueil.cadenas.toastOuvert'));
      setTimeout(() => ouvrirCadran(false), 650);
    } catch (e) { x.classList.toggle('ferme'); toast('⚠️ ' + e.message); x.disabled = false; }
  });
  b.querySelectorAll('[data-tokens]').forEach(x => x.onclick = async () => { // Ironman déjà actif : changer seulement les tokens
    x.disabled = true;
    try {
      const rep = await api('/api/rythme', { mode: 'ironman', tokens: tokensChoisis(), confirme: true, appareil: navigator.userAgent.slice(0, 60) });
      if (bureauEtat && rep.rythme) bureauEtat.rythme = rep.rythme;
      toast('🔥 ' + tl('accueil.cadran.toastTokens', { liste: (rep.rythme && rep.rythme.tokens && rep.rythme.tokens.length) ? rep.rythme.tokens.map(k => nomToken(k, tokPoss)).join(', ') : tl('accueil.cadran.aucun') }));
      $('bulle').querySelector('.sc-tokens').remove(); ouvrirCadran(false);
    } catch (e) { toast('⚠️ ' + e.message); x.disabled = false; }
  });
  b.querySelectorAll('[data-oui]').forEach(x => x.onclick = async () => {
    if (R.apercu) { toast(tl('accueil.cadran.toastApercu')); return ouvrirCadran(false); }
    x.disabled = true;
    try {
      const rep = await api('/api/rythme', Object.assign({ mode: x.dataset.oui, confirme: true, appareil: navigator.userAgent.slice(0, 60) }, x.dataset.oui === 'ironman' ? { tokens: tokensChoisis() } : {}));
      if (bureauEtat && rep.rythme) bureauEtat.rythme = rep.rythme;
      toast('🎚️ ' + tl('accueil.rythme.libelle', { nom: rep.rythme ? nomRythme(rep.rythme) : nomMode(x.dataset.oui) }));
      majScene(); ouvrirCadran(false);
    } catch (e) { toast('⚠️ ' + e.message); x.disabled = false; }
  });
}

// ---------- Menus (zones de postes.js) en haut de l'écran : la scène reste nue ----------
// La pastille « ✦ The Workshop ▾ » (#titre, index.html) EST le bouton du menu de la zone « accueil » : elle est déplacée
// dans #menusScene (premier enfant) ; htmlMenusScene() n'émet donc pas de 2e pilule pour cette zone.
function menusScene() {
  const deja = document.getElementById('menusScene');
  if (deja) { // déjà posé (changement de langue) : libellés seulement, #titre et écouteurs gardés
    [...deja.children].forEach(n => { if (n.id !== 'titre') n.remove(); });
    deja.insertAdjacentHTML('beforeend', htmlMenusScene());
    return;
  }
  const nav = document.createElement('div'); nav.id = 'menusScene';
  const titre = $('titre'); titre.after(nav);
  nav.appendChild(titre); titre.setAttribute('aria-expanded', 'false');
  nav.insertAdjacentHTML('beforeend', htmlMenusScene());
  const fermer = () => nav.querySelectorAll('.menu-scene').forEach(p => { p.hidden = true; }) || nav.querySelectorAll('[data-menu]').forEach(b => b.setAttribute('aria-expanded', 'false'));
  nav.addEventListener('click', e => {
    const m = e.target.closest('[data-menu]');
    if (m) { const p = nav.querySelector('[data-panneau="' + m.dataset.menu + '"]'), ouvert = p.hidden; fermer(); p.hidden = !ouvert; m.setAttribute('aria-expanded', String(ouvert)); return; }
    const l = e.target.closest('.lien-menu, [data-action]'); if (l) { fermer(); titre.focus({ preventScroll: true }); actionMonde(l); }
  });
  document.addEventListener('pointerdown', e => { if (!e.target.closest('#menusScene')) fermer(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') fermer(); });
}
function htmlMenusScene() {
  const bouton = (action, icone, texte) => '<button class="lien-menu" data-action="' + action + '">' + icone + ' <span>' + esc(texte) + '</span></button>';
  const aideTxt = lib('accueil.lien.aide', 'Aide');
  const regTxt = lib('accueil.lien.reglages', document.documentElement.lang.startsWith('fr') ? 'Réglages' : 'Settings');
  const outilsTxt = lib('accueil.zone.outils', 'Tools');
  const piluleOutils = '<button type="button" class="menu-pilule" id="boutonOutils" data-action="outils-suite">🧰 ' + esc(outilsTxt) + '</button>';
  const panneauAccueil = '<div class="menu-scene" data-panneau="accueil" hidden>' +
    bouton('aide', '❔', aideTxt) +
    bouton('launcher-reglages', '⚙️', regTxt) +
    '</div>';
  return piluleOutils + panneauAccueil;
}

// ---------- Petit ronflement (facultatif, coupé par défaut) ----------
let audioCtx = null, ronfleT = 0;
function boutonSon() {
  const b = $('sonRonfle'); if (!b) return;
  const etiq = () => b.setAttribute('aria-label', tl(SCN.son ? 'accueil.son.actifs' : 'accueil.son.coupes'));
  const afficher = () => { b.textContent = SCN.son ? '🔊' : '🔇'; b.setAttribute('aria-pressed', String(SCN.son)); etiq(); };
  if (!b.dataset.lie) {
    b.dataset.lie = '1';
    b.onclick = () => {
      SCN.son = !SCN.son;
      if (SCN.son) { try { audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); audioCtx.resume(); } catch (e) { SCN.son = false; } }
      afficher();
      ronfler();
    };
  }
  afficher();
}
function ronfler() {
  clearTimeout(ronfleT);
  if (!SCN.son || !audioCtx) return;
  const dorment = Object.values(SCN.etats).filter(x => x.etat === 'dort').length;
  if (dorment && !document.hidden && !(typeof outilCourant !== 'undefined' && outilCourant)) {
    const t = audioCtx.currentTime, n = Math.floor(audioCtx.sampleRate * 1.6), buf = audioCtx.createBuffer(1, n, audioCtx.sampleRate), d = buf.getChannelData(0);
    for (let k = 0; k < n; k++) d[k] = (Math.random() * 2 - 1) * (0.6 + 0.4 * Math.sin(k / audioCtx.sampleRate * 2 * Math.PI * 28));
    const src = audioCtx.createBufferSource(), f = audioCtx.createBiquadFilter(), g = audioCtx.createGain();
    src.buffer = buf; f.type = 'lowpass'; f.frequency.value = 380;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.05, t + 0.7); g.gain.linearRampToValueAtTime(0, t + 1.55);
    src.connect(f); f.connect(g); g.connect(audioCtx.destination); src.start(t);
  }
  ronfleT = setTimeout(ronfler, 4200);
}
if (SC) setInterval(() => { if (!document.hidden) majScene(); }, 30000); // filet : le flux SSE redessine déjà à chaque changement de la base
