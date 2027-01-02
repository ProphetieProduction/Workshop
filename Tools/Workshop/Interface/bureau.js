// Caméra du Workshop (glisser, pincer, molette, double-tap) + utilitaires de langue.
// Données : postes.js (window.POSTES). Aucune librairie. Utilise workshop.js ($, esc).
'use strict';
const tl = (k, v) => (window.Langue ? window.Langue.t(k, v) : k);
const lib = (k, texte) => { const v = tl(k); return v === k ? (texte === undefined ? k : texte) : v; };
const LOC = () => (window.Langue && window.Langue.code === 'fr' ? 'fr-CA' : 'en-CA');
const P = window.POSTES;
const SC = P.scene && Array.isArray(P.scene.elements) && P.scene.elements.length && Array.isArray(P.scene.toile) ? P.scene : null;
const MW = SC ? SC.toile[0] : (P.monde ? P.monde.largeur : 1920);
const MH = SC ? SC.toile[1] : (P.monde ? P.monde.hauteur : 1080);

function dessinerMonde() {
  if (SC && typeof dessinerScene === 'function') return dessinerScene();
  if (typeof menusScene === 'function') menusScene();
}

// ---------- Caméra ----------
const monde = $('monde'), cameraEl = $('camera');
const cam = { x: 0, y: 0, s: 1 };
const RM = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const vw = () => monde.clientWidth, vh = () => monde.clientHeight;
const sMin = () => Math.min(vw() / MW, vh() / MH);
const sDefaut = () => sMin();
const sMax = () => sDefaut() * 3;
function borner() {
  cam.s = Math.max(sMin(), Math.min(sMax(), cam.s));
  const L = MW * cam.s, H = MH * cam.s;
  cam.x = L <= vw() ? (vw() - L) / 2 : Math.min(0, Math.max(vw() - L, cam.x));
  cam.y = H <= vh() ? (vh() - H) / 2 : Math.min(0, Math.max(vh() - H, cam.y));
}
let repos = 0;
function appliquer() {
  borner();
  cameraEl.style.transform = 'translate3d(' + cam.x.toFixed(1) + 'px,' + cam.y.toFixed(1) + 'px,0) scale(' + cam.s.toFixed(4) + ')';
  cameraEl.classList.add('bouge');
  clearTimeout(repos); repos = setTimeout(auRepos, 200);
}
function auRepos() {
  sauverCamera();
  monde.classList.toggle('loin', cam.s < sDefaut() * 0.6);
  cameraEl.classList.remove('bouge');
}
function centrerSur(wx, wy, s) { cam.s = s; cam.x = vw() / 2 - wx * s; cam.y = vh() / 2 - wy * s; appliquer(); }
function centreMonde() { return { cx: (vw() / 2 - cam.x) / cam.s, cy: (vh() / 2 - cam.y) / cam.s }; }
function sauverCamera() { try { const c = centreMonde(); sessionStorage.setItem('accueil_camera', JSON.stringify({ cx: c.cx, cy: c.cy, f: cam.s / sDefaut() })); } catch (e) { /* rien */ } }
function lireCamera() { try { return JSON.parse(sessionStorage.getItem('accueil_camera') || 'null'); } catch (e) { return null; } }
let anim = 0;
function allerVers(wx, wy, s, ms) {
  cancelAnimationFrame(anim); arreterInertie();
  const a = centreMonde(), s0 = cam.s, t0 = performance.now(); ms = RM ? 0 : (ms || 350);
  const pas = t => {
    const k = ms ? Math.min(1, (t - t0) / ms) : 1, e = 1 - Math.pow(1 - k, 3);
    centrerSur(a.cx + (wx - a.cx) * e, a.cy + (wy - a.cy) * e, s0 + (s - s0) * e);
    if (k < 1) anim = requestAnimationFrame(pas);
  };
  anim = requestAnimationFrame(pas);
}
function zoomA(sx, sy, s) {
  s = Math.max(sMin(), Math.min(sMax(), s));
  const wx = (sx - cam.x) / cam.s, wy = (sy - cam.y) / cam.s;
  cam.s = s; cam.x = sx - wx * s; cam.y = sy - wy * s; appliquer();
}
function vueEnsemble() { allerVers(MW / 2, MH / 2, sMin()); }
function vueDefaut() { return vueEnsemble(); }
function zoomer(f) { zoomA(vw() / 2, vh() / 2, cam.s * f); }

// Gestes : 1 doigt/souris = glisser (inertie légère), 2 doigts = pincer, tap < 8 px = clic, double-tap = zoom.
const ptrs = new Map(); let geste = null, inertie = 0, dernierTap = null;
function arreterInertie() { cancelAnimationFrame(inertie); inertie = 0; }
monde.addEventListener('pointerdown', e => {
  if (e.button > 0) return;
  try { monde.setPointerCapture(e.pointerId); } catch (x) { /* rien */ }
  arreterInertie(); cancelAnimationFrame(anim);
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, cible: e.target });
  if (ptrs.size === 1) geste = { type: 'pan', bouge: false, hist: [{ t: performance.now(), x: e.clientX, y: e.clientY }] };
  else if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; geste = { type: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, s0: cam.s, m: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } }; if (typeof annulerGesteFenetre === 'function') annulerGesteFenetre(); }
});
monde.addEventListener('pointermove', e => {
  const p = ptrs.get(e.pointerId); if (!p || !geste) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
  if (geste.type === 'pan') {
    if (!geste.bouge && Math.hypot(e.clientX - p.x0, e.clientY - p.y0) > 8) { geste.bouge = true; monde.classList.add('glisse'); if (typeof annulerGesteFenetre === 'function') annulerGesteFenetre(); }
    if (geste.bouge) { cam.x += dx; cam.y += dy; appliquer(); geste.hist.push({ t: performance.now(), x: e.clientX, y: e.clientY }); if (geste.hist.length > 8) geste.hist.shift(); }
  } else if (geste.type === 'pinch' && ptrs.size >= 2) {
    const [a, b] = [...ptrs.values()]; const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const s = Math.max(sMin(), Math.min(sMax(), geste.s0 * Math.hypot(a.x - b.x, a.y - b.y) / geste.d0));
    const wx = (geste.m.x - cam.x) / cam.s, wy = (geste.m.y - cam.y) / cam.s;
    cam.s = s; cam.x = m.x - wx * s; cam.y = m.y - wy * s; geste.m = m; appliquer();
  }
});
function finPointeur(e) {
  const p = ptrs.get(e.pointerId); if (!p) return; ptrs.delete(e.pointerId);
  if (!geste) return;
  if (geste.type === 'pinch') { // fin d'un pincement : jamais un clic de bureau
    if (ptrs.size === 1) { const q = [...ptrs.values()][0]; geste = { type: 'pan', bouge: true, hist: [{ t: performance.now(), x: q.x, y: q.y }] }; } else if (!ptrs.size) geste = null; return; }
  if (ptrs.size) return;
  monde.classList.remove('glisse');
  if (!geste.bouge && e.type === 'pointerup') tap(p.cible, e.clientX, e.clientY);
  else if (geste.bouge && !RM) {
    const h = geste.hist, a = h[0], b = h[h.length - 1], dt = Math.max(1, b.t - a.t);
    let vx = (b.x - a.x) / dt, vy = (b.y - a.y) / dt; let t0 = performance.now();
    if (performance.now() - b.t < 80 && Math.hypot(vx, vy) > 0.15) {
      const pas = t => { const d = t - t0; t0 = t; cam.x += vx * d; cam.y += vy * d; appliquer(); const f = Math.pow(0.92, d / 16); vx *= f; vy *= f; if (Math.hypot(vx, vy) > 0.02) inertie = requestAnimationFrame(pas); };
      inertie = requestAnimationFrame(pas);
    }
  }
  geste = null;
}
monde.addEventListener('pointerup', finPointeur);
monde.addEventListener('pointercancel', finPointeur);
monde.addEventListener('wheel', e => {
  e.preventDefault(); arreterInertie();
  if (!e.ctrlKey && Math.abs(e.deltaX) > 0.5) { cam.x -= e.deltaX; cam.y -= e.deltaY; appliquer(); return; }
  const k = e.ctrlKey ? 0.01 : 0.0015;
  zoomA(e.clientX, e.clientY, cam.s * Math.exp(-e.deltaY * k));
}, { passive: false });
function tap(cible, x, y) {
  if (typeof consommerTapFenetre === 'function' && consommerTapFenetre()) return;
  const el = cible && cible.closest ? cible.closest('[data-outil],[data-local],[data-action],[data-bot]') : null;
  const maintenant = performance.now();
  if (el) { dernierTap = null; return actionMonde(el); }
  if (dernierTap && maintenant - dernierTap.t < 320 && Math.hypot(x - dernierTap.x, y - dernierTap.y) < 30) {
    dernierTap = null;
    const wx = (x - cam.x) / cam.s, wy = (y - cam.y) / cam.s;
    return allerVers(wx, wy, cam.s >= sMax() * 0.98 ? sMin() : Math.min(sMax(), cam.s * 1.8));
  }
  dernierTap = { t: maintenant, x, y };
}
window.addEventListener('resize', () => { const c = centreMonde(); const f = cam.s / sDefaut(); centrerSur(c.cx, c.cy, f * sDefaut()); });
function demarrerCamera() {
  const c = lireCamera();
  if (c && isFinite(c.cx) && isFinite(c.f)) centrerSur(c.cx, c.cy, c.f * sDefaut());
  else centrerSur(MW / 2, MH / 2, sMin());
}
